// Colosseum — grounding: the fighters' shadows on the sand, the contact
// darkness under their feet, and the static arena shadow (presentation spec
// PD-03, sections 3.3 and 3.4).
//
// Why: on the integrated GPU the whole 124 m arena was re-rendered into a
// 1024 shadow map EVERY frame and sampled with a 1-tap filter — 12 cm texels
// under a 10 cm foot, so a fighter's shadow was a staircase of blocks, and in
// wall shade nothing tied him to the floor at all.
//
// Now, on that tier:
//   * the arena (wall, seating, sail, gates) is drawn into the sun's map ONCE
//     per change (preset, bout, a gate / lift / barrier moving), soft (VSM);
//     the per-frame shadow pass is gone;
//   * the fighters' sun shadow is a small top-down target around the fight —
//     1024 x 1024 over 24 x 24 m (2.3 cm texels, 4x multisampled), redrawn
//     every frame by projecting each actor's own skinned geometry along the
//     sun ray onto the sand — and the sand shader removes the SUN term where
//     it lands, so a fighter's shadow is exactly as dark as the wall's shade
//     and adds nothing inside it;
//   * soft contact discs (feet, hips, paws, bodies) go into the same target's
//     G channel on EVERY tier.
// On the discrete tier the dynamic PCF-soft map stays as it was (fighters cast
// into it, self-shadow included); only the contact discs are added.
//
// Casters are found without any plumbing in the fighter view: every visible
// top-level scene object that carries a skinned mesh (bout actors of both
// casts, beasts, the horse with its rider, a dismounted rider, corpses, the
// title showcase), plus weapons dropped on the sand. BoutView.actors (read,
// never written) says which of them are beasts, mounts or dead.

import * as THREE from "three";
import { reshapeSand } from "./sand.js";

const SPAN = 24;                 // metres covered by the target (spec 3.4)
const FADE = 1.5;                // fade to "no shadow" over the outer 1.5 m
const MAX_DISCS = 96;

// Bones, by name, on every rig in the game: the old 24-bone bodies
// (LeftFoot/LeftHand/Hips/Head), the new mixamo cast (mixamorigLeftFoot ...),
// the Bip01 beasts (Bip01_L_Foot_032, Bip01_L_Hand_020, Bip01_Pelvis_01 ...)
// and the animal-pack mounts. Fingers, toes and end-nubs are not limb ends.
const LIMB_RE = /(foot|hand|paw|hoof)/i;
const LIMB_EXCL = /(nub|end|finger|thumb|index|middle|ring|pinky|toe)/i;
const FOOT_RE = /foot|hoof|paw/i;
const HIPS_RE = /(hips|pelvis)/i;
const HEAD_RE = /head/i;
const HEAD_EXCL = /(end|nub|front|top)/i;

const PROJ_VERT = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  uniform vec3 uSun;            // unit vector toward the sun
  void main() {
    #include <begin_vertex>
    #include <skinbase_vertex>
    #include <skinning_vertex>
    vec4 wp = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      wp = instanceMatrix * wp;
    #endif
    wp = modelMatrix * wp;
    // Slide every point along the sun ray down to the sand plane.
    wp.xz -= uSun.xz * (max(wp.y, 0.0) / uSun.y);
    wp.y = 0.0;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const PROJ_FRAG = /* glsl */ `
  void main() { gl_FragColor = vec4(0.0, 1.0, 1.0, 1.0); }   // x dst: R -> 0
`;

const DISC_VERT = /* glsl */ `
  attribute float aStrength;
  varying vec2 vUv;
  varying float vS;
  void main() {
    vUv = uv; vS = aStrength;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;
const DISC_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying float vS;
  void main() {
    float r2 = dot(vUv - 0.5, vUv - 0.5) * 4.0;
    float f = max(1.0 - r2, 0.0);
    f *= f;
    gl_FragColor = vec4(1.0, 1.0 - vS * f, 1.0, 1.0);        // x dst: G only
  }
`;

// Multiply blending: dst = dst * src. The cast pass writes (0,1,1,1), the
// discs (1,g,1,1), so each touches one channel and order does not matter.
const MULTIPLY = {
  transparent: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  depthTest: false, depthWrite: false,
};

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

export class GroundShadow {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {object} opts
   * @param {boolean} opts.cast    draw the fighters' sun shadow (integrated / low)
   * @param {number}  opts.size    target resolution
   * @param {number}  opts.samples multisampling of the target
   */
  constructor(renderer, { cast = true, size = 1024, samples = 4 } = {}) {
    this.renderer = renderer;
    this.cast = cast;
    this.size = size;
    this.rt = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.UnsignedByteType, format: THREE.RGBAFormat,
      depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
      samples,
    });
    this.rt.texture.name = "ground_shadow";

    // Under the sand, looking UP: screen +x = world +x, screen +y = world +z,
    // so the texture is u = (x - cx)/span + 0.5, v = (z - cz)/span + 0.5.
    const h = SPAN / 2;
    this.cam = new THREE.OrthographicCamera(-h, h, h, -h, 1, 120);
    this.cam.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)));
    this.cam.position.set(0, -50, 0);
    this.cam.updateMatrixWorld(true);

    this.sun = new THREE.Vector3(0.4, 0.8, 0.4).normalize();
    this.projMat = new THREE.ShaderMaterial({
      name: "ground_shadow_cast",
      uniforms: { uSun: { value: this.sun } },
      vertexShader: PROJ_VERT, fragmentShader: PROJ_FRAG,
      side: THREE.DoubleSide, fog: false, ...MULTIPLY,
    });

    const dgeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    dgeo.setAttribute("aStrength", new THREE.InstancedBufferAttribute(new Float32Array(MAX_DISCS), 1));
    this.discMat = new THREE.ShaderMaterial({
      name: "ground_shadow_contact",
      vertexShader: DISC_VERT, fragmentShader: DISC_FRAG,
      side: THREE.DoubleSide, fog: false, ...MULTIPLY,
    });
    this.discs = new THREE.InstancedMesh(dgeo, this.discMat, MAX_DISCS);
    this.discs.frustumCulled = false;
    this.discs.count = 0;
    this.nDisc = 0;

    // Render list: a private scene whose children array is pointed at the
    // casters for the duration of one render. The casters keep their real
    // parents (nothing is re-parented, no events fire); matrixWorld is
    // brought up to date per root first, so this scene must not update it.
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this._list = [];
    this._swapped = [];          // [mesh, material] pairs restored after render
    this._hidden = [];           // meshes hidden for the pass
    this._info = new WeakMap();  // root -> rig info (bones, running ankle height)
    this.centre = new THREE.Vector2(0, 0);
    this.active = false;
    this.cleared = false;
    this.stats = { casters: 0, discs: 0, castMeshes: 0, ms: 0 };
  }

  /** Bind the target to the sand material's uniforms. */
  attach(sandMaterial) {
    const u = sandMaterial.userData.uniforms;
    u.uGround.value = this.rt.texture;
    u.uGroundWin.value.set(0, 0, 1 / SPAN, 1 / this.size);
    u.uGroundFade.value = FADE / SPAN;
    this.uniforms = u;
  }

  setSun(dir) {
    // Never let the projection run away at a grazing sun.
    this.sun.copy(dir);
    if (this.sun.y < 0.18) { this.sun.y = 0.18; }
    this.sun.normalize();
  }

  _rig(root, model) {
    let info = this._info.get(root);
    if (info && info.model === model) return info;
    const limbs = [], feet = [];
    let hips = null, head = null;
    (model || root).traverse((o) => {
      if (!o.isBone) return;
      const n = o.name;
      if (LIMB_RE.test(n) && !LIMB_EXCL.test(n)) { limbs.push(o); if (FOOT_RE.test(n)) feet.push(o); }
      if (!hips && HIPS_RE.test(n)) hips = o;
      if (!head && HEAD_RE.test(n) && !HEAD_EXCL.test(n)) head = o;
    });
    info = { model, limbs, feet, hips, head, ankle: Infinity };
    this._info.set(root, info);
    return info;
  }

  _disc(x, z, rx, rz, yaw, strength) {
    if (this.nDisc >= MAX_DISCS || strength <= 0.01) return;
    _q.setFromAxisAngle(_up, yaw);
    _m.compose(_v2.set(x, 0, z), _q, _s.set(rx * 2, 1, rz * 2));
    this.discs.setMatrixAt(this.nDisc, _m);
    this.discs.geometry.attributes.aStrength.setX(this.nDisc, strength);
    this.nDisc++;
  }

  /**
   * One frame. `casters`: [{ root, model, kind: 'fighter'|'beast'|'mount'|'corpse'|'prop' }].
   * `focus`: [x, z] to centre the window on, or null.
   */
  update(casters, focus, dt = 1 / 60) {
    const t0 = performance.now();
    const r = this.renderer;
    if (!casters.length || !focus) {
      if (!this.cleared) this._clear();
      this.active = false;
      this.stats = { casters: 0, discs: 0, castMeshes: 0, ms: 0 };
      return;
    }

    // Window centre snapped to whole texels so the raster grid never slides
    // under a still shadow (no shimmer while the camera or the window moves).
    const texel = SPAN / this.size;
    const cx = Math.round(focus[0] / texel) * texel, cz = Math.round(focus[1] / texel) * texel;
    this.centre.set(cx, cz);
    this.cam.position.set(cx, -50, cz);
    this.cam.updateMatrixWorld(true);
    if (this.uniforms) this.uniforms.uGroundWin.value.set(cx, cz, 1 / SPAN, 1 / this.size);

    // Contact discs (all tiers) and the caster list (cast tiers).
    this.nDisc = 0;
    const list = this._list; list.length = 0;
    let castMeshes = 0;
    const relax = 0.02 * dt;              // running ankle height relaxes 2 cm/s
    for (const c of casters) {
      c.root.updateMatrixWorld(true);
      if (c.kind === "prop") { if (this.cast) list.push(c.root); continue; }
      const info = this._rig(c.root, c.model);
      if (this.cast) list.push(c.root);

      if (c.kind === "corpse") {
        // One 1.7 x 0.6 m ellipse along the body (hips -> head), strength 0.45.
        if (info.hips && info.head) {
          _v.setFromMatrixPosition(info.hips.matrixWorld); _v2.setFromMatrixPosition(info.head.matrixWorld);
          const yaw = Math.atan2(_v2.x - _v.x, _v2.z - _v.z);
          this._disc((_v.x + _v2.x) / 2, (_v.z + _v2.z) / 2, 0.30, 0.85, yaw, 0.45);
        } else {
          _v.setFromMatrixPosition(c.root.matrixWorld);
          this._disc(_v.x, _v.z, 0.6, 0.6, 0, 0.4);
        }
        continue;
      }
      // Ankle height of this rig when planted = the lowest its feet have been.
      let lowest = Infinity;
      for (const b of info.feet.length ? info.feet : info.limbs) { _v.setFromMatrixPosition(b.matrixWorld); if (_v.y < lowest) lowest = _v.y; }
      if (isFinite(lowest)) info.ankle = Math.min(isFinite(info.ankle) ? info.ankle + relax : lowest, lowest);
      const ankle = Math.max(0, Math.min(0.25, isFinite(info.ankle) ? info.ankle : 0.08));

      const quad = c.kind === "beast" || c.kind === "mount";
      const rad = quad ? (c.kind === "mount" ? 0.14 : 0.12) : 0.16;
      const str = quad ? 0.5 : 0.55;
      for (const b of info.limbs) {
        _v.setFromMatrixPosition(b.matrixWorld);
        const lift = _v.y - ankle;
        // Full strength within 3 cm of planted, gone by 30 cm (spec 3.4).
        const k = 1 - THREE.MathUtils.smoothstep(lift, 0.03, 0.30);
        this._disc(_v.x, _v.z, rad, rad, 0, str * k);
      }
      if (quad) {
        if (info.hips && info.head) {
          _v.setFromMatrixPosition(info.hips.matrixWorld); _v2.setFromMatrixPosition(info.head.matrixWorld);
          const len = Math.max(1.0, _v.distanceTo(_v2) * 1.5);
          const yaw = Math.atan2(_v2.x - _v.x, _v2.z - _v.z);
          this._disc((_v.x + _v2.x) / 2, (_v.z + _v2.z) / 2, c.kind === "mount" ? 0.36 : 0.28, len / 2, yaw, 0.3);
        }
      } else if (info.hips) {
        _v.setFromMatrixPosition(info.hips.matrixWorld);
        // Hip ellipse 0.45 x 0.32 m, strength 0.30, fading as the hips leave
        // the ground plane's neighbourhood (a rider's hips are 1.3 m up).
        const e = c.root.matrixWorld.elements;
        const yaw = Math.atan2(e[8], e[10]);
        const k = 1 - THREE.MathUtils.smoothstep(_v.y, 1.2, 1.6);
        this._disc(_v.x, _v.z, 0.225, 0.16, yaw, 0.30 * k);
      }
    }
    this.discs.count = this.nDisc;
    this.discs.instanceMatrix.needsUpdate = true;
    this.discs.geometry.attributes.aStrength.needsUpdate = true;
    list.push(this.discs);

    // Cast pass: every visible mesh that casts a shadow draws itself with the
    // projection material; everything else in those subtrees sits it out.
    const sw = this._swapped, hid = this._hidden;
    sw.length = 0; hid.length = 0;
    if (this.cast) {
      for (const root of list) {
        if (root === this.discs) continue;
        root.traverseVisible((o) => {
          if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite)) return;
          const m = o.material;
          const wire = m && (Array.isArray(m) ? m.some((x) => x.wireframe) : m.wireframe);
          if (o.isMesh && o.castShadow && !wire) { sw.push(o, m); o.material = this.projMat; castMeshes++; }
          else { hid.push(o); o.visible = false; }
        });
      }
    }

    const prevRT = r.getRenderTarget(), prevAuto = r.autoClear;
    const cc = r.getClearColor(_cc), ca = r.getClearAlpha();
    this.scene.children = list;
    r.autoClear = false;
    r.setRenderTarget(this.rt);
    r.setClearColor(0xffffff, 1);
    r.clear(true, false, false);
    r.render(this.scene, this.cam);
    r.setRenderTarget(prevRT);
    r.setClearColor(cc, ca);
    r.autoClear = prevAuto;
    this.scene.children = [];

    for (let i = 0; i < sw.length; i += 2) sw[i].material = sw[i + 1];
    for (const o of hid) o.visible = true;
    sw.length = 0; hid.length = 0;

    this.active = true;
    this.cleared = false;
    this.stats = { casters: casters.length, discs: this.nDisc, castMeshes, ms: +(performance.now() - t0).toFixed(3) };
  }

  _clear() {
    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const cc = r.getClearColor(_cc), ca = r.getClearAlpha();
    r.setRenderTarget(this.rt);
    r.setClearColor(0xffffff, 1);
    r.clear(true, false, false);
    r.setRenderTarget(prevRT);
    r.setClearColor(cc, ca);
    this.cleared = true;
  }

  dispose() {
    this.rt.dispose();
    this.projMat.dispose();
    this.discMat.dispose();
    this.discs.geometry.dispose();
    this.discs.dispose();
  }
}
const _cc = new THREE.Color();

/**
 * Everything PD-03 adds, behind one per-frame call so boot.js stays a few
 * lines: the flattened, star-free floor; the batched damage stamps; the static
 * arena shadow on the integrated tier; the ground-shadow target.
 */
export class Grounding {
  /**
   * @param {object} o
   * @param {THREE.WebGLRenderer} o.renderer
   * @param {THREE.Scene} o.scene
   * @param {import('./sky.js').Sky} o.sky
   * @param {object} o.colosseum  built Colosseum (parts.sand, group, exteriorHidden)
   * @param {THREE.Material} o.sandMaterial
   * @param {object} o.sandDamage DamageLayer
   * @param {object} o.gates
   * @param {object} o.hypogeum
   * @param {object} o.budget     boot's BUDGET ({ name })
   * @param {string} o.quality
   * @param {() => object} o.getBout  current BoutView or null
   * @param {() => object} o.getShowcase  { player, beast } title actors
   */
  constructor(o) {
    Object.assign(this, o);
    reshapeSand(this.colosseum.parts.sand);

    const shadowsOn = this.renderer.shadowMap.enabled && this.sky.sun.castShadow;
    // Static arena shadow + projected fighter shadows on the integrated
    // budget; projected shadows alone where there is no sun shadow at all
    // (Low); the discrete tiers keep the dynamic map and get contact only.
    this.staticShadow = this.budget && this.budget.name === "integrated" && shadowsOn;
    this.castProjected = this.staticShadow || !shadowsOn;
    if (this.staticShadow) this.sky.setStaticShadow(true);
    this.ground = new GroundShadow(this.renderer, {
      cast: this.castProjected, size: 1024, samples: this.quality === "low" ? 0 : 4,
    });
    this.ground.attach(this.sandMaterial);

    this._casters = [];
    this._restore = [];
    this._bakedSig = null;
    this._lastBake = -1e9;
    this._boutIds = new WeakMap();
    this._boutSeq = 0;
    this._skinned = new WeakMap();
    this.bakes = 0;
    this.stats = {};
  }

  _hasSkin(o) {
    let v = this._skinned.get(o);
    if (v === undefined) {
      v = false;
      o.traverse((c) => { if (c.isSkinnedMesh) v = true; });
      this._skinned.set(o, v);
    }
    return v;
  }

  /** Visible actors on the sand, classified from the bout's records. */
  _collect(bout) {
    const out = this._casters; out.length = 0;
    const recs = new Map();
    if (bout && bout.actors) {
      for (const rec of bout.actors.values()) {
        const f = rec.fighter || {};
        const kind = rec.mounted ? "mount" : f.isBeast ? (f.alive === false ? "corpse" : "beast") : (f.alive === false ? "corpse" : "fighter");
        if (rec.actor && rec.actor.root) recs.set(rec.actor.root, { kind, model: rec.actor.model });
        // A rider thrown from the saddle lives at the scene root from then on.
        if (rec.rider && rec.rider.root) recs.set(rec.rider.root, { kind: f.alive === false ? "corpse" : "fighter", model: rec.rider.model });
      }
    }
    for (const c of this.scene.children) {
      if (!c.visible || c === this.colosseum.group) continue;
      const r = recs.get(c);
      if (r) { out.push({ root: c, model: r.model, kind: r.kind }); continue; }
      if ((c.isGroup || c.type === "Object3D") && this._hasSkin(c)) {
        const sc = this.getShowcase && this.getShowcase();
        const model = sc && ((sc.player && sc.player.root === c && sc.player.model) || (sc.beast && sc.beast.root === c && sc.beast.model));
        out.push({ root: c, model: model || null, kind: sc && sc.beast && sc.beast.root === c ? "beast" : "fighter" });
      }
    }
    // Weapons lying on the sand cast too (no contact disc).
    if (bout && bout._ground) for (const m of bout._ground.values()) if (m.visible && m.parent) out.push({ root: m, model: null, kind: "prop" });
    return out;
  }

  _focus(bout, casters) {
    if (!casters.length) return null;
    if (bout && bout.actors && bout.actors.size) {
      let pl = null;
      for (const [id, rec] of bout.actors) if (rec.role === "player" || id === "player") { pl = rec; break; }
      if (pl && pl.actor) {
        const p = pl.actor.root.position;
        let best = null, bd = Infinity;
        for (const rec of bout.actors.values()) {
          if (rec === pl || !rec.fighter || rec.fighter.alive === false) continue;
          if (pl.fighter && rec.fighter.team !== undefined && rec.fighter.team === pl.fighter.team) continue;
          const q = rec.actor.root.position, d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
          if (d < bd) { bd = d; best = q; }
        }
        // Midpoint of the player and the nearest living foe, unless the foe
        // is so far that the player would leave the window.
        if (best && bd < 18 * 18) return [(p.x + best.x) / 2, (p.z + best.z) / 2];
        return [p.x, p.z];
      }
    }
    let x = 0, z = 0;
    for (const c of casters) { x += c.root.position.x; z += c.root.position.z; }
    return [x / casters.length, z / casters.length];
  }

  /** What the sun's static map depends on. Anything here changing = redraw. */
  _signature(bout) {
    const d = this.sky.sunDir || _v.set(0, 1, 0);
    let s = `${d.x.toFixed(4)},${d.y.toFixed(4)},${d.z.toFixed(4)}|${this.sky.sun.castShadow ? 1 : 0}|${this.sky.sun.shadow.mapSize.x}|${this.colosseum.exteriorHidden ? 1 : 0}`;
    if (bout) {
      let id = this._boutIds.get(bout);
      if (!id) { id = ++this._boutSeq; this._boutIds.set(bout, id); }
      s += `|b${id}|${bout._tilt ? 1 : 0}`;
    }
    // Gates and lifts by their RESTING state only: while one moves the map is
    // left alone (see update()), and the new resting position gets one
    // redraw. Redrawing during the motion cost a ~12 ms GPU spike every few
    // frames on the Intel UHD (measured: 32 redraws in a 6.7 s entry).
    const G = this.gates && this.gates.gates;
    if (G) for (const k in G) s += `|${G[k].state}`;
    const H = this.hypogeum;
    if (H && H.lifts) { s += `|${H.group.visible ? 1 : 0}`; for (const l of H.lifts) s += `,${l.state}`; }
    return s;
  }

  _moving() {
    const G = this.gates && this.gates.gates;
    if (G) for (const k in G) if (G[k].state === "opening" || G[k].state === "closing") return true;
    const H = this.hypogeum;
    if (H && H.lifts) for (const l of H.lifts) if (l.state === "opening" || l.state === "closing") return true;
    return false;
  }

  /** Static map: hide every dynamic caster from it for the one redraw. */
  _bake() {
    const keep = new Set([this.colosseum.group]);
    const bout = this.getBout && this.getBout();
    if (bout && bout._tilt) keep.add(bout._tilt);
    const occupants = new Set();
    if (this.hypogeum && this.hypogeum.lifts) for (const l of this.hypogeum.lifts) if (l.occupant) occupants.add(l.occupant);
    const R = this._restore;
    // Geometry only — the sun itself has a castShadow flag too.
    const geo = (o) => o.isMesh || o.isLine || o.isPoints;
    const off = (o) => { if (geo(o) && o.castShadow) { o.castShadow = false; R.push(o); } };
    for (const c of this.scene.children) {
      if (keep.has(c)) {
        // Inside the building only skinned things (a beast riding a lift up)
        // and whatever hangs off a bone are dynamic.
        c.traverse((o) => {
          if (!geo(o) || !o.castShadow) return;
          if (o.isSkinnedMesh || occupants.has(o)) { off(o); return; }
          for (let p = o.parent; p; p = p.parent) if (p.isBone || occupants.has(p)) { off(o); return; }
        });
      } else c.traverse(off);
    }
    this.sky.refreshShadow();
    this.bakes++;
  }

  /** Once per frame, after the sim and camera, before the scene renders. */
  update(dt = 1 / 60) {
    // Put back what the last bake hid (the bake has rendered by now).
    for (const o of this._restore) o.castShadow = true;
    this._restore.length = 0;

    const t0 = performance.now();
    const drawn = this.sandDamage.flush();
    const bout = this.getBout && this.getBout();

    if (this.sky.sunDir) this.ground.setSun(this.sky.sunDir);
    const casters = this._collect(bout);
    this.ground.update(casters, this._focus(bout, casters), dt);

    let baked = false;
    if (this.staticShadow) {
      const sig = this._signature(bout);
      // Never while a gate or lift is moving (the doors' shadow holds its
      // old position for those ~3 s); the resting position gets one redraw.
      // A new sun or a new bout always redraws at once.
      const first = this._bakedSig === null || sig.split("|", 4).join("|") !== this._bakedSig.split("|", 4).join("|");
      if (sig !== this._bakedSig && (first || !this._moving()) && t0 - this._lastBake >= 100) {
        this._bake();
        this._bakedSig = sig;
        this._lastBake = t0;
        baked = true;
      }
    }
    this.stats = {
      static: this.staticShadow, projected: this.castProjected, baked, bakes: this.bakes,
      stamps: drawn, stampRenders: this.sandDamage.renders, pending: this.sandDamage.pending,
      ...this.ground.stats, cpuMs: +(performance.now() - t0).toFixed(3),
    };
  }
}
