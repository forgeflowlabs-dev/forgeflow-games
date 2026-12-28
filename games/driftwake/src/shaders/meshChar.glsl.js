/**
 * The GLB mesh character's shader stages: beauty vertex + fragment, the shadow
 * cascade vertex and the depth prepass vertex.
 *
 * Whole shader STAGES, not `lib/` chunks (ARCHITECTURE.md §1) — plain string
 * exports imported by `character/meshChar.js`. The one registered piece is
 * `lib/meshSkin`, because all four programs here must place a vertex at
 * literally the same world position (ARCHITECTURE.md §5).
 *
 * ---------------------------------------------------------------------------
 * WHY THE GLB'S OWN MATERIAL CANNOT BE USED
 *
 * This scene has no Three lights: the sun, the sky SH, the cascades and the
 * spell pool all live in hand-written GLSL. A stock MeshStandardMaterial
 * evaluates Three's light uniforms — all zero here — and renders BLACK. So the
 * loader keeps only the GLB's three textures (baseColor / normal /
 * metallicRoughness, WebP 1024) and this fragment relights them with the SAME
 * stack the procedural figure uses: `sunShadow` from `lib/shadowLookup`,
 * `skyIrradiance`/`skySpecular`/`aerial` from `lib/atmosphere`, the wrapped
 * diffuse + back-scatter pair from `lib/shading`, and the pooled spell lights.
 * That shared downstream code is what makes the new rider sit in the same
 * light as the field instead of looking pasted on.
 *
 * The baseColor texture is tagged sRGB by GLTFLoader, so the hardware decodes
 * it to linear at sample time — consistent with the everything-linear rule
 * (ARCHITECTURE.md §6) even though `THREE.ColorManagement` is disabled, because
 * texture internal formats are not colour management.
 *
 * ---------------------------------------------------------------------------
 * HANDEDNESS
 *
 * Nothing here builds a basis from a bearing. `cotangentFrame` is the same
 * chirality-neutral screen-space construction `char.glsl.js` uses (two cross
 * products of derivatives of the same world position), and the normal map is
 * applied through it because the Draco-compressed geometry carries no authored
 * tangents.
 */

import { PREPASS_VS_VARYINGS, PREPASS_EMIT } from "./prepass.glsl.js";

/**
 * The four varyings the beauty pair shares. Four interpolant vectors against
 * the measured MAX_VARYING_VECTORS of 30 (ARCHITECTURE.md §4.1).
 */
const BEAUTY_VARYINGS = /* glsl */`
vec3 vWorld;      // world position, metres
vec3 vNormal;     // skinned surface normal, unit
vec2 vUV;         // the GLB's authored UVs
float vViewDist;  // distance(world, uCameraPos)
`;


const VS_VARYINGS = BEAUTY_VARYINGS.replace(/^(\w)/gm, "out $1");
const FS_VARYINGS = BEAUTY_VARYINGS.replace(/^(\w)/gm, "in $1");

// -----------------------------------------------------------------------------
//  Vertex stages
// -----------------------------------------------------------------------------

/** Beauty. @type {string} */
export const MESH_CHAR_VERTEX = /* glsl */`
#include "lib/meshSkin"

in vec3 position;
in vec3 normal;
in vec2 uv;
in vec4 skinIndex;
in vec4 skinWeight;

uniform mat4 uViewProj;
uniform vec3 uCameraPos;

in vec4 aDye;      // rgb what this part is dyed, a what it is made of (see meshChar.js)

${VS_VARYINGS}
out vec4 vDye;
out vec3 vBind;

void main() {
    vec3 world = meshSkinPoint(position, skinIndex, skinWeight);
    vDye = aDye;
    vBind = position;
    vWorld = world;
    vNormal = meshSkinNormal(normal, skinIndex, skinWeight);
    vUV = uv;
    vViewDist = distance(world, uCameraPos);
    gl_Position = uViewProj * vec4(world, 1.0);
}
`;

/**
 * Shadow-cascade vertex stage. The identical skinning path through the shared
 * include; only the projecting matrix differs (ARCHITECTURE.md §5).
 * @type {string}
 */
export const MESH_CHAR_DEPTH_VERTEX = /* glsl */`
#include "lib/meshSkin"

in vec3 position;
in vec4 skinIndex;
in vec4 skinWeight;

uniform mat4 lightViewProjection;

void main() {
    vec3 world = meshSkinPoint(position, skinIndex, skinWeight);
    gl_Position = lightViewProjection * vec4(world, 1.0);
}
`;

/**
 * Depth-prepass vertex stage. Same skinning path again. `vMask = 0` — the
 * rider contributes no specular/SSR mask, exactly like the procedural body.
 * @type {string}
 */
export const MESH_CHAR_PREPASS_VERTEX = /* glsl */`
#include "lib/meshSkin"

in vec3 position;
in vec4 skinIndex;
in vec4 skinWeight;

uniform mat4 viewProjection;

${PREPASS_VS_VARYINGS}
${PREPASS_EMIT}

void main() {
    vec3 world = meshSkinPoint(position, skinIndex, skinWeight);
    prepassEmit(viewProjection * vec4(world, 1.0), 0.0);
}
`;

// -----------------------------------------------------------------------------
//  Fragment stage
// -----------------------------------------------------------------------------

/**
 * The rider's body. The baked texture is one near-black charcoal, so it is used
 * for what it does hold (folds, seams, stitching, which bits are copper) and the
 * colour comes from the dye: hood and mantle, tunic, sleeves, leather, trousers.
 */
const BODY_SURFACE = /* glsl */`
    vec3 base = texture(baseColorMap, vUV).rgb;
    float roughness = clamp(texture(metalRoughMap, vUV).g, 0.06, 1.0);
    float metallic = 0.0;
    float glow = 0.0;
    float tl = dot(base, vec3(0.2126, 0.7152, 0.0722));
    float fold = pow(clamp(tl / 0.021, 0.10, 3.2), 0.62);
    vec3 albedo = vDye.rgb * fold;
    float leather = smoothstep(0.35, 0.65, vDye.a);
    roughness = mix(max(roughness, 0.78), 0.46, leather);
    // copper in the texture becomes brass fittings, pale piping becomes silver thread
    float warm = smoothstep(1.22, 1.7, base.r / max(base.b, 1e-4)) * smoothstep(0.022, 0.06, tl);
    albedo = mix(albedo, vec3(0.86, 0.58, 0.26) * clamp(0.45 + tl * 4.0, 0.45, 1.0), warm);
    metallic = warm * 0.75;
    roughness = mix(roughness, 0.34, warm);
    float pale = smoothstep(0.085, 0.20, tl) * (1.0 - warm);
    albedo = mix(albedo, vec3(0.34, 0.36, 0.35), pale * 0.6);

    // Straps the model does not have: a belt, a strap over one shoulder, and cuffs
    // at the wrist and boot top. Cut from the standing shape, so they ride the body.
    vec3 b3 = vBind;
    float bpx = max(fwidth(b3.y), 1e-4);
    float torso = 1.0 - smoothstep(0.19, 0.21, abs(b3.x));
    float belt = threadLine(abs(b3.y - 0.045), 0.026, bpx) * torso;
    float sd = (b3.y - 0.24 - b3.x * 1.15) * 0.656;
    float strap = threadLine(abs(sd), 0.021, bpx) * torso * step(0.045, b3.y) * (1.0 - smoothstep(0.42, 0.45, b3.y));
    float hide = max(belt, strap);
    albedo = mix(albedo, vec3(0.034, 0.019, 0.011) * (0.7 + 0.3 * fold), hide);
    roughness = mix(roughness, 0.40, hide);
    float edgeY = max(threadLine(abs(abs(b3.y - 0.045) - 0.023), 0.0022, bpx) * torso, 0.0);
    edgeY = max(edgeY, threadLine(abs(abs(sd) - 0.018), 0.0018, bpx) * strap);
    vec2 bk = abs(vec2(b3.x, b3.y - 0.045));
    float buckle = step(0.0, b3.z) * threadLine(abs(max(bk.x * 0.9, bk.y) - 0.026), 0.006, bpx);
    float cuff = threadLine(abs(b3.y + 0.470), 0.0055, bpx) * step(abs(b3.x), 0.30);
    cuff = max(cuff, threadLine(abs(abs(b3.x) - 0.475), 0.0055, max(fwidth(b3.x), 1e-4)) * step(0.3, b3.y));
    float fit = max(max(edgeY * 0.8, buckle), cuff);
    albedo = mix(albedo, vec3(0.80, 0.54, 0.24), fit);
    metallic = mix(metallic, 0.75, fit);
    roughness = mix(roughness, 0.34, fit);

    // ------------------------------------------------------ normal mapping
    vec3 dp1 = dFdx(world);
    vec3 dp2 = dFdy(world);
    vec3 nm = texture(normalMap, vUV).xyz * 2.0 - 1.0;
    nm.xy *= 1.6;
    N = normalize(cotangentFrame(N, dp1, dp2, dFdx(vUV), dFdy(vUV)) * nm);
`;

/** The cape: woven outside, warm lining, a brass band and the wake along its hem. */
const CAPE_SURFACE = /* glsl */`
    vec2 cm = (vUV - vec2(0.5, 0.0)) * vec2(0.62, 1.0);        // about metres
    float px = max(fwidth(cm.x) + fwidth(cm.y), 1e-5);
    float side = (0.5 - abs(vUV.x - 0.5)) * 0.62, hem = 1.0 - vUV.y;
    float rimD = min(side, hem);                               // metres in from the edge
    float lining = dot(vNormal, V) < 0.0 ? 1.0 : 0.0;
    vec3 albedo = mix(vec3(0.013, 0.062, 0.082), vec3(0.150, 0.046, 0.017), lining);
    // threads, faded out before they can shimmer
    float th = 1.0 - smoothstep(0.0016, 0.004, px);
    albedo *= 1.0 + 0.25 * th * sin(cm.x * 1500.0) * sin(cm.y * 1500.0);
    // wear: lighter where it has been rubbed and salted, darker under the hood
    float wear = sin(cm.x * 23.0 + 1.7 * sin(cm.y * 9.0)) * sin(cm.y * 17.0 + 2.1 * sin(cm.x * 13.0));
    albedo *= 1.0 + 0.16 * wear + 0.55 * smoothstep(0.62, 1.0, vUV.y);
    albedo *= mix(0.55, 1.0, smoothstep(0.0, 0.30, vUV.y));
    float roughness = 0.84;
    float metallic = 0.0;
    float brass = max(threadLine(abs(rimD - 0.041), 0.0042, px), threadLine(rimD, 0.007, px));
    albedo = mix(albedo, vec3(0.80, 0.54, 0.24), brass * 0.9);
    metallic = brass * 0.65;
    roughness = mix(roughness, 0.36, brass);
    float glow = threadLine(abs(rimD - 0.024), 0.0042, px);
    // his mark: three waves inside a ring
    vec2 e = cm - vec2(0.0, 0.36);
    float el = length(e);
    float mark = threadLine(abs(el - 0.078), 0.0038, px);
    for (int k = 0; k < 3; k++) {
        float y = e.y - (float(k) * 0.030 - 0.028) + 0.013 * sin(e.x * 44.0 + float(k) * 0.9);
        mark = max(mark, threadLine(abs(y) * 0.86, 0.0036, px) * (1.0 - smoothstep(0.056, 0.060, el)));
    }
    glow = max(glow, mark * (1.0 - lining));
    // at speed the light soaks in from the hem, so it still reads from far behind
    glow = max(glow, uWakeGlow * (0.42 * (1.0 - smoothstep(0.0, 0.10, rimD)) + 0.10 * smoothstep(0.45, 1.0, vUV.y)));
    albedo = mix(albedo, vec3(0.16, 0.34, 0.38), glow * 0.8);
`;

/**
 * Textured PBR-lite over the port's shared lighting stack.
 *
 * @param {{spellLights?: boolean}} [opts] mirrors `charFragment` — a parameter
 *   rather than a `#define` because the include resolver runs before the
 *   preprocessor (see char.glsl.js).
 * @returns {string}
 */
export function meshCharFragment(opts) {
    const spells = !!(opts && opts.spellLights);
    const cape = !!(opts && opts.cape);
    return /* glsl */`
#include "lib/shading"
#include "lib/atmosphere"
#include "lib/shadowLookup"
${spells ? '#include "lib/spellLights"' : "// lib/spellLights not registered — term omitted"}

${FS_VARYINGS}

uniform float uWakeGlow;          // 0 standing .. 1 full ride: how hard the trim burns
${cape ? "" : `
uniform sampler2D baseColorMap;   // sRGB-tagged: hardware-decoded to linear
uniform sampler2D normalMap;      // tangent space, +Y up
uniform sampler2D metalRoughMap;  // glTF packing: .g roughness, .b metallic
in vec4 vDye;
in vec3 vBind;                    // where this point sits on the standing body
`}
// NB: sssStrength is declared by lib/shading, not here.

layout(location = 0) out vec4 outColor;

const vec2 RIDER_FILL = vec2(1.5, 2.6);    // under dust or smoke, over snow
const vec2 RIDER_RIM = vec2(0.62, 1.35);
const vec3 WAKE_COL = vec3(0.30, 0.86, 1.00);

/// A drawn line: full at its middle, fading (not widening) once thinner than a pixel.
float threadLine(float d, float halfW, float px) {
    return clamp((halfW + px * 0.5 - d) / px, 0.0, 1.0) * min(1.0, 2.0 * halfW / px);
}

/// Karis' analytic split-sum environment BRDF — the same correction
/// char.glsl.js carries, for the same reason: fresnelSchlickRough alone turns
/// every rough silhouette pixel into 20% of the whole sky.
vec3 envBRDFApprox(vec3 f0, float roughness, float NdotV) {
    vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
    vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
    vec4 r = vec4(roughness) * c0 + c1;
    float a004 = min(r.x * r.x, exp2(-9.28 * NdotV)) * r.x + r.y;
    return f0 * (-1.04 * a004 + r.z) + (1.04 * a004 + r.w);
}

/// Screen-space cotangent frame (Mikkelsen) — no authored tangents survive the
/// Draco round trip, and this is the identical construction the fabric uses.
mat3 cotangentFrame(vec3 N, vec3 dp1, vec3 dp2, vec2 duv1, vec2 duv2) {
    vec3 dp2perp = cross(dp2, N);
    vec3 dp1perp = cross(N, dp1);
    vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
    vec3 Bv = dp2perp * duv1.y + dp1perp * duv2.y;
    float invmax = inversesqrt(max(max(dot(T, T), dot(Bv, Bv)), 1e-12));
    return mat3(T * invmax, Bv * invmax, N);
}

void main() {
    vec3 world = vWorld;
    vec3 V = normalize(uCameraPos - world);
    vec3 L = uSunDir;   // toward the sun, world space, right-handed Y-up

    // Face the viewer, as the fabric does: the material renders double-sided
    // (hood interior, sleeve openings), and for those thin shells the flipped
    // normal is also physically the right answer.
    vec3 N = normalize(vNormal);
    if (dot(N, V) < 0.0) N = -N;
    vec3 geoN = N;

${cape ? CAPE_SURFACE : BODY_SURFACE}
    // ------------------------------------------------------------ lighting
    float NdotL = dot(N, L);
    float NdotV = clamp(dot(N, V), 1e-4, 1.0);
    float noiseRot = shadowIGN(gl_FragCoord.xy) * 6.28318530718;

    float shadow = 1.0;
    if (NdotL > -0.4) {
        shadow = sunShadow(world, geoN, vViewDist, noiseRot);
    }

    vec3 sun = uSunColor;
    vec3 diffColor = albedo * (1.0 - metallic);

    // Wrapped, like the fabric: clothing is not opaque at fibre scale and a
    // hard terminator on a sleeve reads as painted plastic.
    float diff = wrapDiffuse(NdotL, 0.18);
    vec3 color = diffColor * INV_PI * sun * diff * shadow;

    // A sliver of through-fibre back-scatter — the subsurface character look,
    // kept far below the robe's thin-layer value because these garments are
    // opaque and a warm sun through blue cloth desaturates (char.glsl.js).
    float back = backScatter(N, L, V, 0.4, 4.0, 1.0);
    color += sun * diffColor * back * 0.06 * sssStrength * mix(0.35, 1.0, shadow);

    // --- specular ----------------------------------------------------------
    vec3 f0 = mix(vec3(0.04), albedo, metallic);
    if (NdotL > 0.0) {
        vec3 H = normalize(V + L);
        float NdotH = clamp(dot(N, H), 0.0, 1.0);
        float VdotH = clamp(dot(V, H), 0.0, 1.0);
        float D = distributionGGX(NdotH, roughness);
        float Vis = visSmithGGXCorrelated(NdotV, max(NdotL, 1e-4), roughness);
        vec3 F = fresnelSchlick(VdotH, f0);
        color += sun * D * Vis * F * NdotL * shadow;
    }

    // --- ambient ------------------------------------------------------------
    // skyIrradiance() folds uAmbientIntensity in (lib/atmosphere). SNOW BOUNCE:
    // a figure on an 85%-albedo field is lit from below almost as much as from
    // above — leaving it out is what makes composited characters look cut out.
    vec3 irradiance = skyIrradiance(N);
    float up = clamp(-N.y * 0.5 + 0.5, 0.0, 1.0);
    irradiance += skyIrradiance(vec3(0.0, 1.0, 0.0)) * 0.40 * up;
    color += diffColor * INV_PI * irradiance;

    // Ambient specular at a roughness-selected mip; the ambient slider is not
    // folded into skySpecular, so it is applied here (as char.glsl.js does).
    vec3 R = reflect(-V, N);
    // [LANE WORLD] The rider must read against whatever is behind him. Both terms
    // are shares of the light in that part of the sky, so they hold in every
    // realm and at every exposure: a soft fill from the camera's side that never
    // lets cloth fall to black, and a rim that draws the edge of cloak and board.
    vec3 behind = skyIrradiance(-V) * INV_PI;
    float bl = dot(behind, vec3(0.2126, 0.7152, 0.0722));
    // under a red sky a red fill only camouflages him: there his light is paler
    // and cooler than anything else in view, and most of it goes to the edge
    float smoky = smoothstep(1.35, 2.1, behind.r / max(behind.g, 1e-5));
    behind = mix(behind, bl * vec3(1.04, 1.0, 1.02), smoky * 0.85);
    // his own colours carry the fill; a small floor keeps the darkest leather off black
    vec3 cloth = (diffColor + f0 * metallic * 0.6) * 0.92 + 0.012;
    // a blue sky means snow underfoot: far more light comes back up at him
    float snowy = smoothstep(0.0, 0.30, (behind.b - behind.r) / max(behind.b, 1e-5));
    color += cloth * behind * mix(RIDER_FILL.x, RIDER_FILL.y, snowy) * (1.0 - 0.25 * smoky) * (0.40 + 0.60 * NdotV) * (0.75 + 0.25 * N.y);
    float edge = pow(1.0 - NdotV, 2.6);
    float toSun = pow(clamp(dot(-V, L), 0.0, 1.0), 2.0);
    color += behind * edge * (mix(RIDER_RIM.x, RIDER_RIM.y, snowy) + 1.1 * smoky) * (0.65 + 0.35 * N.y);
    color += sun * edge * (0.035 + 0.11 * toSun) * clamp(dot(N, L) * 0.6 + 0.6, 0.0, 1.0) * mix(0.35, 1.0, shadow);

    color += skySpecular(R, roughness) * envBRDFApprox(f0, roughness, NdotV)
           * uAmbientIntensity;

    // the wake in the thread: a share of the light around him, so it neither
    // vanishes on snow nor blinds in the smoke
    color += WAKE_COL * glow * (0.10 + 0.55 * uWakeGlow) * (0.35 + 3.2 * bl);
${spells ? `
    // --- spell light --------------------------------------------------------
    // The caster stands INSIDE the thing they cast; for most framings the sun
    // is behind the figure and the pool is the dominant source. Non-snow
    // response, same call the fabric makes.
    if (spellLightCount > 0.5) {
        color += spellLightingSurface(world, N, V, diffColor, f0, roughness, 0.35);
    }
` : ""}
    // ------------------------------------------------------ aerial perspective
    color = aerial(color, world);

    outColor = vec4(color, 1.0);
}
`;
}
