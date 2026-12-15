/**
 * Dungeon Forge — runtime/3d/ffg_pom.js
 * FFG reusable Parallax-Occlusion-Mapping helper for FLAT, WORLD-ALIGNED floors.
 *
 * addFloorPOM(material, opts) patches a THREE.MeshStandardMaterial (via
 * onBeforeCompile) so its map / normalMap / roughnessMap / metalnessMap / aoMap
 * UVs are shifted per-fragment by a steep parallax-occlusion march — giving the
 * flat floor plane a convincing sense of relief that is VIEW-DEPENDENT: the
 * texture slides at grazing angles and is ~untouched top-down.
 *
 * Height source: the LUMINANCE of the albedo map (no separate height texture).
 *
 * Tangent frame (HORIZONTAL floor, normal = world +Y):
 *   tangent   = world +X   bitangent = world +Z   normal = world +Y
 *   V   = normalize(cameraPosition - worldPos)          (surface → eye)
 *   Vts = vec3(V.x, V.z, max(V.y, 0.001))               (z clamped off 0)
 * Total UV shift = (Vts.xy / Vts.z) * depth, marched from ray-height 1 downward
 * over `steps` samples until the sampled height exceeds the ray height, then the
 * last two samples are occlusion-interpolated. Optional soft self-shadow.
 *
 * The helper is instancing-aware (world position is reconstructed through
 * instanceMatrix) and reads `cameraPosition`, a uniform three.js declares and
 * updates automatically for MeshStandardMaterial — so no per-frame JS is needed.
 *
 * Quality gate: if the FFG shell setting quality === 'low' the POM is skipped
 * entirely (the material is returned untouched).
 */
import * as THREE from "three";

export function addFloorPOM(material, opts = {}) {
  const depth = opts.depth != null ? opts.depth : 0.08;   // SUBTLE by default
  const steps = opts.steps != null ? opts.steps : 24;
  const shadow = opts.shadow != null ? opts.shadow : true;

  // ── quality gate ── skip POM on the shell's low-quality setting ────────────
  try {
    const q = JSON.parse(localStorage.ffg_settings || "{}").quality;
    if (q === "low") return material;
  } catch (_) { /* no localStorage / bad JSON → treat as not-low, apply POM */ }

  material.userData.pom = { depth, steps, shadow };

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPomDepth = { value: depth };
    shader.uniforms.uPomSteps = { value: steps };
    shader.uniforms.uPomShadow = { value: shadow ? 1.0 : 0.0 };

    // ── VERTEX: carry a world-space position varying (instancing-aware) ──────
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vWorldPos;"
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        {
          vec4 ffgWP = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            ffgWP = instanceMatrix * ffgWP;
          #endif
          vWorldPos = ( modelMatrix * ffgWP ).xyz;
        }`
      );

    // ── FRAGMENT: POM helper functions ───────────────────────────────────────
    const helpers = `
varying vec3 vWorldPos;
uniform float uPomDepth;
uniform float uPomSteps;
uniform float uPomShadow;

// height = luminance of the albedo map (LOD 0 so the march is derivative-safe)
float ffgHeight( sampler2D hmap, vec2 uv ) {
  vec3 c = textureLod( hmap, uv, 0.0 ).rgb;
  return dot( c, vec3( 0.299, 0.587, 0.114 ) );
}

// steep parallax-occlusion march. Returns the UV *offset* to add to the base uv.
// Vts is the tangent-space view dir (z = up out of the surface, > 0).
vec2 ffgPomOffset( sampler2D hmap, vec2 uv, vec3 Vts ) {
  float steps = max( uPomSteps, 1.0 );
  float layerStep = 1.0 / steps;
  vec2 P = ( Vts.xy / Vts.z ) * uPomDepth;      // full-depth shift vector
  float pl = length( P );
  if ( pl < 1e-5 ) return vec2( 0.0 );          // ~top-down → no parallax
  // clamp grazing-angle blow-up: cap the shift so the effect stays subtle + stable
  float maxLen = uPomDepth * 2.0;
  if ( pl > maxLen ) P *= ( maxLen / pl );
  vec2 dUV = P * layerStep;

  float rayH = 1.0;                             // ray height, from the top down
  vec2 curUV = uv;
  float texH = ffgHeight( hmap, curUV );
  vec2 prevUV = curUV; float prevRayH = rayH; float prevTexH = texH;
  for ( int i = 0; i < 64; i++ ) {
    if ( texH >= rayH ) break;                  // surface rose above the ray → hit
    if ( float( i ) >= steps ) break;
    prevUV = curUV; prevRayH = rayH; prevTexH = texH;
    curUV -= dUV;                               // step along the view ray
    rayH  -= layerStep;
    texH   = ffgHeight( hmap, curUV );
  }
  // occlusion interpolation between the two samples straddling the surface
  float afterH  = rayH - texH;                  // <= 0 at hit
  float beforeH = prevRayH - prevTexH;          // >  0 before hit
  float denom = afterH - beforeH;
  float w = ( abs( denom ) > 1e-6 ) ? ( afterH / denom ) : 0.0;
  w = clamp( w, 0.0, 1.0 );
  vec2 finalUV = mix( curUV, prevUV, w );
  return finalUV - uv;
}

// soft self-shadow: march from the hit toward a fixed overhead-ish light; if the
// heightfield rises above the light ray, darken. Subtle + capped (never black).
float ffgPomShadow( sampler2D hmap, vec2 uv, vec3 Lts ) {
  if ( Lts.z <= 0.0 ) return 1.0;
  float steps = 10.0;
  float layerStep = 1.0 / steps;
  vec2 dUV = ( Lts.xy / Lts.z ) * uPomDepth * layerStep;
  float rayH = ffgHeight( hmap, uv );
  vec2 curUV = uv;
  float sh = 0.0;
  for ( int i = 0; i < 16; i++ ) {
    if ( float( i ) >= steps ) break;
    if ( rayH >= 1.0 ) break;
    curUV += dUV;
    rayH  += layerStep;
    float texH = ffgHeight( hmap, curUV );
    if ( texH > rayH ) sh = max( sh, ( texH - rayH ) * 1.5 );
  }
  return clamp( 1.0 - sh * 0.45, 0.62, 1.0 );
}
`;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      "#include <common>\n" + helpers
    );

    // Pull the REAL chunk source for THIS three.js version and offset every
    // v*MapUv read by pomOff — version-proof, and a no-op for maps compiled out
    // by their own #ifdef when the material doesn't use them.
    const CH = THREE.ShaderChunk;
    const off = (name) => CH[name].replace(/\bv(\w*?)MapUv\b/g, "(v$1MapUv + pomOff)");

    const setup = `
    vec3 ffgV = normalize( cameraPosition - vWorldPos );
    vec3 ffgVts = vec3( ffgV.x, ffgV.z, max( ffgV.y, 0.001 ) );
    vec2 pomOff = ffgPomOffset( map, vMapUv, ffgVts );
    `;

    const shadowBlk = `
    #ifdef USE_MAP
      if ( uPomShadow > 0.5 ) {
        vec3 Lts = normalize( vec3( 0.35, 0.28, 0.9 ) );
        diffuseColor.rgb *= ffgPomShadow( map, vMapUv + pomOff, Lts );
      }
    #endif
    `;

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <map_fragment>", setup + off("map_fragment") + shadowBlk)
      .replace("#include <roughnessmap_fragment>", off("roughnessmap_fragment"))
      .replace("#include <metalnessmap_fragment>", off("metalnessmap_fragment"))
      .replace("#include <normal_fragment_maps>", off("normal_fragment_maps"))
      .replace("#include <aomap_fragment>", off("aomap_fragment"));

    material.userData.pomShader = shader;   // expose uniforms for live tuning / QA
  };

  // keep POM programs distinct from vanilla MeshStandardMaterial programs
  material.customProgramCacheKey = () => "ffgFloorPOM_v1";
  material.needsUpdate = true;
  return material;
}
