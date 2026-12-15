// Colosseum — sky, sun and atmosphere.
//
// The single most important lighting fact about this building: it is an open
// bowl with a 48 m wall around it, so at any hour except noon a hard diagonal
// of shadow cuts across the sand. Fighters cross from glare into shade and back.
// That moving edge is most of the drama, so the sun is a real directional light
// with a tight shadow frustum around the arena floor (not the whole building —
// a 200 m shadow camera would waste all its texels on empty seating).

import * as THREE from "three";
import { ARENA, caveaLayout } from "../data/arena_spec.js";
import { TAU, lerp } from "../core/util.js";

/** Unit vector toward the sun for a preset ({azimuth, elevation} in radians). */
export function sunDirOf(p) {
  const ce = Math.cos(p.elevation);
  return { x: Math.cos(p.azimuth) * ce, y: Math.sin(p.elevation), z: Math.sin(p.azimuth) * ce };
}

// The building as the sun sees it: the rings a ray from the sand can be
// stopped by, derived from the same spec the meshes are built from
// (colosseum.js: podium inner face, cavea top, attic = cavea top + 3 m, sail
// ring anchored 0.6 m beyond it at attic top + 0.86 x mast height, sagging
// 2.2 m to its inner edge, drawn over the first `coverage` of the ellipse
// angle starting at +x and running through +z).
const OCC = (() => {
  const top = caveaLayout(ARENA).at(-1);
  const f = ARENA.facade, v = ARENA.velarium;
  const outerA = top.endA + 3.0, outerB = top.endB + 3.0;
  const atticTop = f.storeys * f.storeyHeight + f.atticHeight + 0.9;
  const sailA = outerA + 0.6, sailB = outerB + 0.6, sailY = atticTop + v.mastHeight * 0.86;
  return {
    rings: [
      { a: ARENA.floor.a, b: ARENA.floor.b, h: ARENA.podium.height },   // podium cornice
      { a: top.endA, b: top.endB, h: top.endY },                         // cavea top
      { a: outerA, b: outerB, h: atticTop },                             // attic cornice
    ],
    sail: { a: sailA, b: sailB, yOuter: sailY, yInner: sailY - 2.2, inner: v.innerRatio,
      arc: (Math.floor(96 * v.coverage) / 96) * TAU },
  };
})();

/**
 * Is the point (x, y, z) in direct sun? Pure geometry, no renderer: a ray
 * toward the sun against the podium cornice, the cavea top, the attic cornice
 * and the velarium annulus. `sun` is a unit vector toward the sun or a preset
 * ({azimuth, elevation}). Agrees with the shadow map to within the cornice
 * profiles it ignores (well under a metre on the sand).
 *
 * Used by the look probe (tools/rig/look.mjs), the preset rule probe
 * (tools/rig/sunlit_probe.mjs) and, later, the ground shadow, dust colour,
 * light shafts and kill camera.
 */
export function sunlitAt(x, z, sun, y = 0) {
  const d = sun && sun.azimuth !== undefined ? sunDirOf(sun) : sun;
  if (!d || d.y <= 0.005) return false;
  for (const r of OCC.rings) {
    const ia = 1 / (r.a * r.a), ib = 1 / (r.b * r.b);
    const A = d.x * d.x * ia + d.z * d.z * ib;
    const B = 2 * (x * d.x * ia + z * d.z * ib);
    const C = x * x * ia + z * z * ib - 1;
    if (C >= 0) continue;                       // already outside this ring
    const t = (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
    if (y + d.y * t < r.h) return false;        // the wall is in the way
  }
  // Sail: a sagging annulus. Find where the ray meets its surface (height
  // depends on how far out along the sail the ray is; three fixed-point
  // steps converge to millimetres because the sag is shallow).
  const s = OCC.sail;
  let h = (s.yOuter + s.yInner) / 2, rho = 0, px = 0, pz = 0;
  for (let i = 0; i < 3; i++) {
    const t = (h - y) / d.y;
    px = x + d.x * t; pz = z + d.z * t;
    rho = Math.hypot(px / s.a, pz / s.b);
    h = s.yInner + Math.min(1, Math.max(0, (rho - s.inner) / (1 - s.inner))) * (s.yOuter - s.yInner);
  }
  if (rho >= s.inner && rho <= 1) {
    let ang = Math.atan2(pz / s.b, px / s.a);
    if (ang < 0) ang += TAU;
    if (ang <= s.arc) return false;
  }
  return true;
}

/** Procedural sky dome: a vertical gradient plus a sun disc and haze. */
const SKY_VERT = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  varying vec3 vWorld;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uHaze;

  void main() {
    vec3 dir = normalize(vWorld);
    float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);

    // Gradient: horizon haze -> zenith. pow() keeps the band tight near the
    // horizon the way a real hazy Mediterranean sky sits.
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));

    // Sun disc + broad glow. The glow is what sells low-angle light.
    float sd = max(dot(dir, normalize(uSunDir)), 0.0);
    col += uSunColor * pow(sd, 900.0) * 3.0;            // disc
    col += uSunColor * pow(sd, 12.0) * 0.28 * uHaze;    // glow
    col += uSunColor * pow(sd, 3.0) * 0.06 * uHaze;     // wide bloom into haze

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Sky {
  constructor(scene, { radius = 900, timeOfDay = "afternoon" } = {}) {
    this.scene = scene;

    const geo = new THREE.SphereGeometry(radius, 32, 16);
    this.uniforms = {
      uZenith: { value: new THREE.Color(0x3f74c4) },
      uHorizon: { value: new THREE.Color(0xd8cbb0) },
      uSunColor: { value: new THREE.Color(0xffd9a0) },
      uSunDir: { value: new THREE.Vector3(1, 0.5, 0).normalize() },
      uHaze: { value: 1.0 },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.name = "sky";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    scene.add(this.mesh);

    // --- sun ---------------------------------------------------------------
    this.sun = new THREE.DirectionalLight(0xffffff, 3.0);
    this.sun.castShadow = true;
    this.sun.name = "sun";
    // Tight ortho frustum over the arena floor only. 87x55 m of sand needs
    // ~110 m of coverage with a margin for the podium's cast shadow.
    const S = 62;
    this.sun.shadow.camera.left = -S;
    this.sun.shadow.camera.right = S;
    this.sun.shadow.camera.top = S;
    this.sun.shadow.camera.bottom = -S;
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 420;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.035;
    scene.add(this.sun);
    scene.add(this.sun.target);

    // --- fill --------------------------------------------------------------
    // Hemisphere light does the sky-bounce that makes stone read as stone.
    this.hemi = new THREE.HemisphereLight(0x9fb4d4, 0xb59a72, 1.0);
    scene.add(this.hemi);

    this.setShadowQuality("high");
    this.setTimeOfDay(timeOfDay);
  }

  /**
   * Bake the procedural sky into a PMREM environment map.
   *
   * Without this, every metal in the scene (the bronze shields, iron fittings,
   * weapon blades) renders BLACK — a metallic surface has no diffuse response,
   * so with nothing to reflect it returns nothing. It also gives all the stone
   * a correct sky-bounce that no amount of hemisphere light reproduces.
   *
   * Cost is one render of a 256px cube at load, then nothing per frame. Must be
   * re-run when the time of day changes, since the sky is the light source.
   */
  bakeEnvironment(renderer) {
    if (!this._pmrem) {
      // Imported lazily so the module still parses in a headless probe where
      // there is no WebGL context to build a PMREM generator against.
      this._pmrem = new THREE.PMREMGenerator(renderer);
      this._pmrem.compileEquirectangularShader();
    }
    if (this._envRT) this._envRT.dispose();

    // Render the ARENA from its own centre, not just the sky. The old bake
    // hid EVERY mesh, so all metal in the game — helmets, blades, the boss on
    // every scutum — reflected a bare sky gradient while standing inside an
    // amphitheatre of stone and 18,000 people. Only the things that move or
    // would self-reflect are excluded: actors, weapon mounts, crowd, vfx.
    // Half-float, 256 (spec 3.5): an 8-bit cube clipped the sky and the sun
    // at 1.0, so no helmet or blade could ever reflect anything bright enough
    // to bloom. 256 is plenty for a PMREM source (it is blurred anyway), and
    // the size must stay fixed: PMREM's output height is a shader define, so
    // a different size would compile new programs at the first re-bake.
    const cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    const cubeCam = new THREE.CubeCamera(1, 2000, cubeRT);
    const prevFog = this.scene.fog;
    this.scene.fog = null;                 // fog would grey out the whole probe
    const hidden = [];
    const isDynamic = (o) => {
      let p = o;
      while (p) {
        const n = p.name || "";
        if (n === "crowd" || n === "weapon_mount" || n === "equip_mount" ||
            p.isBone || n.endsWith("_mount") || n === "combat-vfx") return true;
        // actor roots carry the fighter/beast names; skinned meshes are bodies
        if (o.isSkinnedMesh) return true;
        p = p.parent;
      }
      return false;
    };
    this.scene.traverse((o) => {
      if ((o.isMesh || o.isInstancedMesh) && o !== this.mesh && o.visible && isDynamic(o)) {
        hidden.push(o); o.visible = false;
      }
    });
    cubeCam.position.set(0, 12, 0);
    cubeCam.update(renderer, this.scene);
    hidden.forEach((o) => { o.visible = true; });
    this.scene.fog = prevFog;

    this._envRT = this._pmrem.fromCubemap(cubeRT.texture);
    cubeRT.dispose();
    this.scene.environment = this._envRT.texture;
    // Per preset (spec 3.2 `env`); 0.75 for a raw preset without one.
    this.scene.environmentIntensity = (this.preset && this.preset.env) ?? 0.75;
    return this._envRT.texture;
  }

  setShadowQuality(q) {
    const size = { low: 0, medium: 1024, high: 2048, ultra: 2048 }[q] ?? 2048;
    if (size === 0) {
      this.sun.castShadow = false;
    } else {
      this.sun.castShadow = true;
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
      this.sun.shadow.mapSize.set(size, size);
    }
    this.sun.shadow.camera.updateProjectionMatrix();
    // A static map (setStaticShadow) has to be redrawn after a size change.
    this.sun.shadow.needsUpdate = true;
  }

  /**
   * Static soft arena shadow (presentation spec 3.3, integrated tier).
   *
   * `on`: the sun's map is NOT redrawn every frame (`shadow.autoUpdate =
   * false`); it is rendered once, soft (VSM blur, radius 4 / 8 samples — the
   * blur runs only when the map is redrawn, one tap per lit pixel after), and
   * redrawn only when refreshShadow() asks: a new preset, a new bout, a gate,
   * lift or barrier moving (ground_shadow.js decides). Only the building casts
   * into it; the fighters' shadows come from the ground-shadow target. The
   * renderer's shadowMap.type must be VSMShadowMap for the soft filter (boot's
   * BUDGET sets it).
   * `off`: the dynamic per-frame map as before.
   */
  setStaticShadow(on, { radius = 4, blurSamples = 8 } = {}) {
    const s = this.sun.shadow;
    this.staticShadow = !!on;
    s.autoUpdate = !on;
    s.needsUpdate = true;
    if (on) {
      s.radius = radius;
      s.blurSamples = blurSamples;
      s.bias = -0.0005;
      s.normalBias = 0.035;
    } else {
      s.radius = 1;
      s.blurSamples = 8;
      s.bias = -0.0008;
      s.normalBias = 0.035;
    }
    return this.staticShadow;
  }

  /** Redraw a static sun shadow map on the next render (harmless when dynamic). */
  refreshShadow() {
    this.sun.shadow.needsUpdate = true;
  }

  /**
   * @param {string|object} tod  key into ARENA.timeOfDay, or a raw preset
   */
  setTimeOfDay(tod) {
    const p = typeof tod === "string" ? ARENA.timeOfDay[tod] : tod;
    if (!p) return;
    this.preset = p;
    this.todKey = typeof tod === "string" ? tod : "custom";

    // Sun direction from azimuth/elevation.
    const ce = Math.cos(p.elevation);
    const dir = new THREE.Vector3(
      Math.cos(p.azimuth) * ce,
      Math.sin(p.elevation),
      Math.sin(p.azimuth) * ce
    ).normalize();

    this.sunDir = dir;
    this.sun.position.copy(dir).multiplyScalar(220);
    this.sun.target.position.set(0, 0, 0);
    this.sun.target.updateMatrixWorld();
    this.sun.shadow.needsUpdate = true;     // a static map follows the new sun
    this.sun.color.set(p.sun);
    this.sun.intensity = p.intensity;

    // Hemisphere = the cool sky fill over a warm sand bounce (spec 3.2). The
    // preset carries both colours and the intensity; a raw preset without
    // them (an old save, a probe) falls back to the previous derivation.
    this.hemi.color.set(p.ambient);
    this.hemi.groundColor.set(p.ground ?? 0xb59a72);
    this.hemi.intensity = p.hemi ?? lerp(0.55, 1.25, Math.min(1, p.elevation / 1.2));
    this.scene.environmentIntensity = p.env ?? 0.75;

    this.uniforms.uSunDir.value.copy(dir);
    this.uniforms.uSunColor.value.set(p.sun);
    this.uniforms.uHorizon.value.set(p.horizon ?? p.fog);
    if (p.zenith !== undefined) this.uniforms.uZenith.value.set(p.zenith);
    else {
      // Zenith deepens as the sun drops.
      const zen = new THREE.Color(0x3f74c4).lerp(new THREE.Color(0x1b2a52), 1 - Math.min(1, p.elevation / 1.2));
      this.uniforms.uZenith.value.copy(zen);
    }
    this.uniforms.uHaze.value = lerp(1.6, 0.7, Math.min(1, p.elevation / 1.2));

    // Scene fog keeps the far side of the cavea from reading as a cutout.
    const near = p.fogNear ?? 120, far = p.fogFar ?? 620;
    if (!this.scene.fog) this.scene.fog = new THREE.Fog(p.fog, near, far);
    this.scene.fog.color.set(p.fog);
    this.scene.fog.near = near;
    this.scene.fog.far = far;

    return p;
  }

  /** sunlitAt() for the current preset's sun. */
  sunlitAt(x, z, y = 0) {
    return this.sunDir ? sunlitAt(x, z, this.sunDir, y) : false;
  }

  /** Exposure the renderer should use for this time of day. */
  exposure() {
    return this.preset ? this.preset.exposure : 1.0;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.scene.remove(this.mesh, this.sun, this.sun.target, this.hemi);
  }
}
