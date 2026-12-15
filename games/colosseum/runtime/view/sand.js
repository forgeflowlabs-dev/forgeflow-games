// Colosseum — the harena: sand surface, rake marks, footprints and blood.
//
// The arena floor is the most-looked-at surface in the game. A flat untextured
// plane reads as a placeholder no matter how good the building around it is,
// and it is also where the fight's history should accumulate: drag marks,
// scuffed sand where someone turned hard, and blood that stays.
//
// ONE draw call, and per pixel four texture fetches plus the ground shadow
// (presentation spec PD-04, section 5.4):
//
//   * macro    — sand_macro.webp, baked once by tools/bake_sand.py: the base
//                colour of the whole floor (damp/dry patchiness, trodden lanes
//                between the gates, the worn fighting ground, sand banked at
//                the wall) and, in alpha, where rake furrows may show (outer
//                6 m ring only). Replaces two 4-octave noise functions and the
//                full-floor `sin(ring * 96)` that drew concentric target rings.
//   * detail   — sand_detail.webp, tiled every 7 m: grain luminance with the
//                old AO map folded in (one fetch fewer than albedo + AO).
//   * normal   — the tiled relief, unchanged.
//   * damage   — the persistent blood/scuff layer, sampled ONCE and reused for
//                colour and roughness.
//   * ground   — the fight's ground-shadow target (ground_shadow.js): R removes
//                the sun where a fighter's shadow falls, G is the contact
//                darkening under feet, hips and bodies.
//
// The floor mesh is rebuilt here too (buildSandGeometry): a disc with a single
// centre vertex and ANALYTIC normals instead of a RingGeometry whose 128
// slivers met at a 6 cm hole and got noisy computed normals — that pinch was
// the star-burst at the centre of the arena. Height relief is a quarter of what
// it was (max +-2 cm, spec 3.4), so a fighter standing at y = 0 stands ON it.

import * as THREE from "three";
import { ARENA } from "../data/arena_spec.js";

// ---------------------------------------------------------------------------
// Floor shape
// ---------------------------------------------------------------------------

// The relief the old floor had, times 0.25 (spec 3.4 / 5.4). The random
// per-vertex jitter is gone: at a quarter scale it was +-1.5 mm of height and
// all of the normal noise.
const RELIEF = 0.25;

/** Height of the sand surface at world (x, z), metres. Max |h| = 0.02. */
export function sandHeightAt(x, z) {
  return RELIEF * (Math.sin(x * 0.19 + z * 0.11) * 0.045 + Math.sin(x * 0.07 - z * 0.23) * 0.035);
}

function sandSlope(x, z) {
  const c1 = Math.cos(x * 0.19 + z * 0.11) * 0.045, c2 = Math.cos(x * 0.07 - z * 0.23) * 0.035;
  return [RELIEF * (c1 * 0.19 + c2 * 0.07), RELIEF * (c1 * 0.11 - c2 * 0.23)];
}

/**
 * The harena floor: concentric ellipse rings around ONE centre vertex, with
 * normals from the analytic height field (smooth everywhere, so no pinch, no
 * star). Same vertex budget and UV layout as the RingGeometry it replaces
 * (planar: u = x/2a + 0.5, v = -z/2b + 0.5), so the tiled normal map keeps its
 * orientation.
 */
export function buildSandGeometry({ a = ARENA.floor.a, b = ARENA.floor.b, rings = 24, around = 128 } = {}) {
  const n = 1 + rings * around;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const put = (i, x, z) => {
    const y = sandHeightAt(x, z), [dx, dz] = sandSlope(x, z), l = Math.hypot(dx, 1, dz);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    nor[i * 3] = -dx / l; nor[i * 3 + 1] = 1 / l; nor[i * 3 + 2] = -dz / l;
    uv[i * 2] = x / (2 * a) + 0.5; uv[i * 2 + 1] = -z / (2 * b) + 0.5;
  };
  put(0, 0, 0);
  for (let r = 1; r <= rings; r++) {
    const f = r / rings;
    for (let k = 0; k < around; k++) {
      const t = (k / around) * Math.PI * 2;
      put(1 + (r - 1) * around + k, Math.cos(t) * a * f, Math.sin(t) * b * f);
    }
  }
  const idx = [];
  const at = (r, k) => 1 + (r - 1) * around + (k % around);
  // Counter-clockwise seen from above (+y), like the rotated RingGeometry.
  for (let k = 0; k < around; k++) idx.push(0, at(1, k + 1), at(1, k));
  for (let r = 1; r < rings; r++) {
    for (let k = 0; k < around; k++) {
      const p = at(r, k), q = at(r, k + 1), s = at(r + 1, k), t = at(r + 1, k + 1);
      idx.push(p, q, s, q, t, s);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/**
 * Swap the floor mesh colosseum.js built for buildSandGeometry(). Called once
 * at boot, before the first render (the old geometry is never uploaded; it
 * stays in colosseum's disposables).
 */
export function reshapeSand(mesh) {
  if (!mesh || mesh.userData.sandReshaped) return mesh;
  mesh.geometry = buildSandGeometry();
  mesh.userData.sandReshaped = true;
  return mesh;
}

// ---------------------------------------------------------------------------
// Damage layer
// ---------------------------------------------------------------------------

// Stamps drawn per frame (spec 5.1 "Sand history": batch, cap 24). Anything
// over the cap waits for the next frame — a 20 m drag trail lands over four
// frames instead of being dropped.
const STAMPS_PER_FLUSH = 24;
const QUEUE_MAX = 1024;

const SPLAT_VERT = /* glsl */ `
  attribute vec4 aColor;     // premultiplied by the shader, see below
  attribute vec2 aParams;    // x = hardness, y = noise seed
  varying vec2 vUv;
  varying vec4 vColor;
  varying vec2 vParams;
  void main() {
    vUv = uv; vColor = aColor; vParams = aParams;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;
const SPLAT_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vColor;
  varying vec2 vParams;
  // Cheap value noise so a splat has a ragged edge rather than reading as an
  // airbrushed dot; the per-stamp seed stops every stain sharing one outline.
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
               mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
  }
  void main() {
    vec2 d = vUv - 0.5;
    float r = length(d) * 2.0;
    vec2 o = vec2(vParams.y * 17.3, vParams.y * 9.1);
    float n = noise(vUv * 9.0 + o) * 0.42 + noise(vUv * 23.0 + o) * 0.22;
    float a = smoothstep(1.0, vParams.x, r + n * 0.45);
    if (a <= 0.003) discard;
    // Premultiplied: the additive (blood) mesh blends One/One, and the Max
    // (scuff) mesh ignores blend factors entirely, so the falloff has to be in
    // the colour itself or scuffs come out as hard-edged discs.
    gl_FragColor = vec4(vColor.rgb * vColor.a * a, vColor.a * a);
  }
`;

/**
 * A persistent RGBA texture covering the arena ellipse.
 *   .r = blood amount      .g = scuff/disturbance     .b = wetness/darkness
 *
 * splat() QUEUES a stamp; flush() (once per frame, before the scene renders)
 * draws everything queued as instanced quads in ONE renderer.render into the
 * target: blood on an additive mesh, scuffs and wet on a Max mesh. A frame
 * with no new stamp does no render at all. (It used to be one full
 * renderer.render per stamp — a 20 m drag trail was ~95 of them in a frame.)
 */
class DamageLayer {
  /**
   * @param {number} size damage-layer resolution.
   *
   * The layer covers the whole 87 x 55 m harena: 2048 is 4.2 cm per texel,
   * 1024 (what boot asks for) 8.5 cm. Below ~3 texels a stamp's soft edge
   * rasterises into hard squares, so splat() floors the radius at 3 texels.
   */
  constructor(renderer, { size = 2048 } = {}) {
    this.renderer = renderer;
    this.size = size;

    this.rt = new THREE.WebGLRenderTarget(size, size, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    });

    // Unit-square ortho space: (0,0)..(1,1) maps to the arena bounding box.
    this.camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
    this.scene = new THREE.Scene();

    const mk = (equation) => {
      const geo = new THREE.PlaneGeometry(1, 1);
      geo.setAttribute("aColor", new THREE.InstancedBufferAttribute(new Float32Array(STAMPS_PER_FLUSH * 4), 4));
      geo.setAttribute("aParams", new THREE.InstancedBufferAttribute(new Float32Array(STAMPS_PER_FLUSH * 2), 2));
      const mat = new THREE.ShaderMaterial({
        vertexShader: SPLAT_VERT, fragmentShader: SPLAT_FRAG,
        transparent: true,
        blending: THREE.CustomBlending,
        blendEquation: equation,
        blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
        depthTest: false, depthWrite: false,
      });
      const m = new THREE.InstancedMesh(geo, mat, STAMPS_PER_FLUSH);
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
      return m;
    };
    // Blood DEEPENS where it overlaps: additive at ~42 % per stamp, so three
    // or four wounds on one spot saturate into one dark pool (the byte target
    // clamps). Scuffs and wet keep Max so footwork never washes the arena grey.
    this.bloodMesh = mk(THREE.AddEquation);
    this.maxMesh = mk(THREE.MaxEquation);

    this.queue = [];
    this.renders = 0;          // renderer.render calls into the target (probe)
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._z = new THREE.Vector3(0, 0, 1);

    this.clear();

    // Compile both stamp programs NOW (zero instances, nothing drawn) so the
    // first blood of a bout never links a shader mid-fight.
    const prev = renderer.getRenderTarget(), prevAuto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.rt);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(prev);
    renderer.autoClear = prevAuto;
    this.bloodMesh.visible = this.maxMesh.visible = false;
  }

  /** Arena world XZ -> 0..1 texture space. */
  static uvFor(x, z, a = ARENA.floor.a, b = ARENA.floor.b) {
    return [(x / a) * 0.5 + 0.5, (z / b) * 0.5 + 0.5];
  }

  clear() {
    const prev = this.renderer.getRenderTarget();
    // (Leaves the clear colour at transparent black, as it always has — the
    // rest of the frame has been drawn with that clear colour since boot.)
    this.renderer.setRenderTarget(this.rt);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, false, false);
    this.renderer.setRenderTarget(prev);
    this.splats = 0;
    this.queue.length = 0;
  }

  /**
   * Queue one splat (drawn at the next flush()).
   * @param {number} x world X
   * @param {number} z world Z
   * @param {number} radius metres
   * @param {'blood'|'scuff'|'wet'} kind
   * @param {number} strength 0..1
   */
  splat(x, z, radius, kind = "blood", strength = 1, castDir = null) {
    const [u, v] = DamageLayer.uvFor(x, z);
    if (u < -0.05 || u > 1.05 || v < -0.05 || v > 1.05) return false;
    if (this.queue.length >= QUEUE_MAX) return false;

    // FLOOR THE RADIUS AT ~3 TEXELS (see the constructor).
    const texel = (ARENA.floor.a * 2) / this.rt.width;
    radius = Math.max(radius, texel * 3);

    // Radius in texture space differs per axis because the arena is an ellipse
    // mapped to a square — a circular pool must become an ellipse in UV or it
    // comes out stretched on the ground.
    const ru = radius / (ARENA.floor.a * 2);
    const rv = radius / (ARENA.floor.b * 2);

    const s = { u, v, blood: kind === "blood", hard: kind === "scuff" ? 0.15 : 0.45, seed: Math.random() };
    if (kind === "blood") { s.r = strength * 0.42; s.g = 0; s.b = strength * 0.35 * 0.42; }
    else if (kind === "scuff") { s.r = 0; s.g = strength; s.b = 0; }
    else { s.r = 0; s.g = strength * 0.4; s.b = strength; }
    // Blood is CAST, not dropped: stretched ~2.2x along the blow's bearing so
    // a stain records the direction of the hit that made it. atan2(x,z) world
    // bearing maps to the damage layer's u=x, v=z chart as a plain 2D rotation.
    if (castDir !== null && kind === "blood") { s.rot = -castDir; s.su = ru * 2 * 2.2; s.sv = rv * 2 * 0.75; }
    else { s.rot = 0; s.su = ru * 2; s.sv = rv * 2; }
    this.queue.push(s);
    this.splats++;
    return true;
  }

  /** A drag trail — a body being hauled to the Porta Libitinaria. */
  trail(x0, z0, x1, z1, radius = 0.35, kind = "blood", strength = 0.7) {
    const steps = Math.max(2, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (radius * 0.6)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.splat(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, radius * (0.75 + 0.4 * Math.random()), kind, strength);
    }
  }

  /**
   * Draw up to STAMPS_PER_FLUSH queued stamps in one render. Returns how many
   * were drawn. Call once per frame before the scene pass (boot.js does, via
   * ground_shadow.js's Grounding.update).
   */
  flush() {
    if (!this.queue.length) return 0;
    const n = Math.min(STAMPS_PER_FLUSH, this.queue.length);
    let nb = 0, nm = 0;
    const B = this.bloodMesh, M = this.maxMesh;
    const bc = B.geometry.attributes.aColor, bp = B.geometry.attributes.aParams;
    const mc = M.geometry.attributes.aColor, mp = M.geometry.attributes.aParams;
    for (let i = 0; i < n; i++) {
      const s = this.queue[i];
      this._p.set(s.u, s.v, 0);
      this._q.setFromAxisAngle(this._z, s.rot);
      this._s.set(s.su, s.sv, 1);
      this._m.compose(this._p, this._q, this._s);
      if (s.blood) {
        B.setMatrixAt(nb, this._m); bc.setXYZW(nb, s.r, s.g, s.b, 1); bp.setXY(nb, s.hard, s.seed); nb++;
      } else {
        M.setMatrixAt(nm, this._m); mc.setXYZW(nm, s.r, s.g, s.b, 1); mp.setXY(nm, s.hard, s.seed); nm++;
      }
    }
    this.queue.splice(0, n);
    B.count = nb; M.count = nm;
    for (const [mesh, k] of [[B, nb], [M, nm]]) {
      if (!k) continue;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.geometry.attributes.aColor.needsUpdate = true;
      mesh.geometry.attributes.aParams.needsUpdate = true;
    }
    B.visible = nb > 0; M.visible = nm > 0;

    const r = this.renderer;
    const prev = r.getRenderTarget();
    const prevAuto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.camera);
    r.setRenderTarget(prev);
    r.autoClear = prevAuto;
    this.renders++;
    return n;
  }

  get pending() { return this.queue.length; }

  get texture() { return this.rt.texture; }

  dispose() {
    this.rt.dispose();
    for (const m of [this.bloodMesh, this.maxMesh]) { m.geometry.dispose(); m.material.dispose(); m.dispose(); }
  }
}

// ---------------------------------------------------------------------------
// Sand material
// ---------------------------------------------------------------------------

const SAND_PARS = /* glsl */ `
  uniform sampler2D uDamage;
  uniform sampler2D uMacro;
  uniform sampler2D uGround;
  uniform vec2  uArena;          // semi-axes
  uniform vec4  uGroundWin;      // centre x, centre z, 1/span, 1/size
  uniform float uGroundFade;     // fade band at the window edge, uv units
  uniform float uSandGain;       // overall albedo scale (tuned against spec 3.7)
  uniform float uSandSat;        // albedo saturation around its luminance
  uniform float uDetail;         // grain contrast
  uniform vec3  uScuffCol;
  uniform float uTime;
  varying vec3 vWorldPos;
`;

const SAND_FRAG = /* glsl */ `
  vec2 wp = vWorldPos.xz;
  vec2 auv = wp / (uArena * 2.0) + 0.5;

  // --- macro colour (baked) x tiled grain ----------------------------------
  // diffuseColor is (1,1,1) x the detail texel here (map_fragment ran above);
  // the detail map stores grain at half scale (0.5 = 1.0).
  vec4 macro = texture2D(uMacro, auv);
  #ifdef USE_MAP
    float grain = diffuseColor.r * 2.0;
  #else
    float grain = 1.0;
  #endif
  vec3 col = macro.rgb * mix(1.0, grain, uDetail) * uSandGain;
  col = max(mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, uSandSat), 0.0);

  // --- rake furrows: outer ring only (mask in macro.a) ---------------------
  // Lines parallel to the podium wall, ~30 cm apart, faded out by their own
  // screen-space frequency before they can alias into moire.
  float rr = max(length(wp / uArena), 1e-3);
  float toWall = length(wp) * (1.0 / rr - 1.0);
  float ph = toWall * 20.94;                         // 2 pi / 0.30 m
  float aa = 1.0 - smoothstep(0.9, 2.4, fwidth(ph));
  float furrow = 0.5 - 0.5 * cos(ph);
  col *= 1.0 - macro.a * aa * 0.10 * furrow * furrow;

  // --- accumulated damage (one fetch, reused for roughness below) ----------
  vec4 dmg = texture2D(uDamage, auv);

  // Scuffed sand is turned over: slightly darker and less even, not a stain.
  float scuff = clamp(dmg.g, 0.0, 1.0);
  col = mix(col, uScuffCol * uSandGain * 0.88, scuff * 0.5);

  // Blood soaks INTO sand rather than pooling on it, so it is a deep matte
  // oxide brown-red, not a liquid surface. It must never be the brightest
  // thing on the ground.
  float blood = clamp(dmg.r, 0.0, 1.0);
  vec3 bloodCol = mix(vec3(0.230, 0.052, 0.038), vec3(0.092, 0.017, 0.014), blood);
  col = mix(col, bloodCol, smoothstep(0.03, 0.6, blood) * 0.96);

  // --- ground shadow (ground_shadow.js) ------------------------------------
  // R: the fighters' sun shadow, applied to the SUN term only (lights loop,
  // below) — a fighter's shadow is then exactly as dark as the wall's shade
  // and adds nothing inside it. G: contact darkening on all light.
  vec2 guv = (wp - uGroundWin.xy) * uGroundWin.z + 0.5;
  vec2 gt = vec2(uGroundWin.w * 0.75);
  vec4 gs = 0.25 * (texture2D(uGround, guv + vec2(-gt.x, -gt.y)) + texture2D(uGround, guv + vec2(gt.x, -gt.y))
                  + texture2D(uGround, guv + vec2(-gt.x, gt.y)) + texture2D(uGround, guv + vec2(gt.x, gt.y)));
  float gEdge = min(min(guv.x, guv.y), min(1.0 - guv.x, 1.0 - guv.y));
  float gFade = smoothstep(0.0, uGroundFade, gEdge);
  float gsSun = mix(1.0, gs.r, gFade);
  float gsContact = mix(1.0, gs.g, gFade);
  col *= mix(vec3(0.55, 0.52, 0.55), vec3(1.0), gsContact);

  diffuseColor.rgb = col;
`;

const SAND_ROUGH = /* glsl */ `
  // Blood-soaked sand is only SLIGHTLY less rough than dry sand.
  //
  // Dropping roughness to 0.45 here turned every pool into a mirror: the sun's
  // specular lobe blew out through ACES and the blood rendered as a glowing
  // gold puddle — brighter than the sand it was staining. Soaked sand is damp
  // granular material, not standing liquid, so it stays firmly matte.
  roughnessFactor = clamp(1.0 - dmg.r * 0.14 - dmg.b * 0.10, 0.78, 1.0);
`;

// The fighters' cast shadow removes the SUN, nothing else: multiply the one
// directional light's colour by the ground-shadow R channel inside three's own
// lights loop. (The point-light pool, when present, is untouched.)
const DIR_HOOK = "getDirectionalLightInfo( directionalLight, directLight );";

function one(r, g, b, a = 255) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.needsUpdate = true;
  return t;
}

// Spec 5.4 palette, in the same linear space as the old (0.780, 0.648, 0.452).
const DAMP = new THREE.Vector3(0xb0 / 255, 0x94 / 255, 0x68 / 255);

/**
 * Build the sand material and its damage layer.
 * @param {object} opts
 * @param {number} opts.size    damage-layer resolution
 * @param {boolean} opts.textures load the grain/normal/macro textures
 * @param {number} opts.aniso   anisotropy for the tiled textures (integrated: 4)
 * @returns {{material: THREE.Material, damage: DamageLayer}}
 */
export function makeSand(renderer, { size = 2048, textures = true, aniso = 8 } = {}) {
  const damage = new DamageLayer(renderer, { size });

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 1.0, metalness: 0.0, name: "harena",
  });

  // Until the baked macro arrives (or with textures off) the floor is the dry
  // palette colour, not black.
  const macroFallback = one(0xec, 0xe1, 0xc5);
  macroFallback.colorSpace = THREE.SRGBColorSpace;

  mat.userData.uniforms = {
    uDamage: { value: damage.texture },
    uMacro: { value: macroFallback },
    uGround: { value: one(255, 255, 255) },
    uGroundWin: { value: new THREE.Vector4(0, 0, 1 / 24, 1 / 1024) },
    uGroundFade: { value: 1.5 / 24 },
    uArena: { value: new THREE.Vector2(ARENA.floor.a, ARENA.floor.b) },
    // Tuned with tools/rig/sand_tune.mjs against spec 3.7 (sunlit sand hue
    // 32-44, sat 0.22-0.38, value 0.78-0.88; shade hue 200-270) under the
    // four presets as they stand on 2026-11-30.
    uSandGain: { value: 0.86 },
    uSandSat: { value: 1.5 },
    uDetail: { value: 0.8 },
    uScuffCol: { value: DAMP.clone() },
    uTime: { value: 0 },
  };

  if (textures) {
    const load = new THREE.TextureLoader();
    const tile = (t, srgb) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      // ~7 m per tile: fine enough to read as grains underfoot, coarse enough
      // that the mirror symmetry never becomes visible at 87 m across.
      t.repeat.set(ARENA.floor.a * 2 / 7, ARENA.floor.b * 2 / 7);
      t.anisotropy = aniso;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    // Grain (linear data: 0.5 = 1.0) — the old albedo's luminance x sqrt(AO).
    mat.map = tile(load.load("assets/tex/sand_detail.webp"), false);
    mat.normalMap = tile(load.load("assets/tex/sand_arena_normal.webp"), false);
    mat.normalScale = new THREE.Vector2(0.65, 0.65);

    // The macro carries the rake mask in ALPHA over a mostly-transparent
    // interior. An <img> upload can come back premultiplied and lose the RGB
    // under alpha 0, so decode it as an ImageBitmap with premultiplication
    // OFF. ImageBitmaps are uploaded without flipY; the bake writes row 0 at
    // z = -B to match.
    const url = "assets/tex/sand_macro.webp";
    fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status))))
      .then((b) => createImageBitmap(b, { premultiplyAlpha: "none", colorSpaceConversion: "none" }))
      .then((bmp) => {
        const t = new THREE.Texture(bmp);
        t.flipY = false;
        t.premultiplyAlpha = false;
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        t.anisotropy = aniso;
        t.needsUpdate = true;
        mat.userData.uniforms.uMacro.value = t;
      })
      .catch((e) => console.warn("[sand] macro texture failed, flat colour:", e && e.message));
  }

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mat.userData.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorldPos;")
      .replace(
        "#include <worldpos_vertex>",
        "#include <worldpos_vertex>\n  vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;"
      );
    // worldpos_vertex only emits when the material needs it; make sure we always
    // have a world position to work from.
    if (!shader.vertexShader.includes("vWorldPos =")) {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n  vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;"
      );
    }
    const lights = THREE.ShaderChunk.lights_fragment_begin.replace(DIR_HOOK, DIR_HOOK + "\n\t\tdirectLight.color *= gsSun;");
    if (lights === THREE.ShaderChunk.lights_fragment_begin) console.warn("[sand] lights hook not found — fighter shadows will not show on the sand");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + SAND_PARS)
      .replace("#include <map_fragment>", "#include <map_fragment>\n" + SAND_FRAG)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n" + SAND_ROUGH)
      .replace("#include <lights_fragment_begin>", lights);
    mat.userData.shader = shader;
  };
  mat.customProgramCacheKey = () => "colosseum_harena_v2";

  return { material: mat, damage };
}

export { DamageLayer };
