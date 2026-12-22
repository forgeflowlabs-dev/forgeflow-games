/*
 * FFG runtime - 3d/lc_near_shadow.js  (ES module)
 *
 * THE SHARP NEAR SHADOW (owner 2026-12-21: better graphics on HIGH and ULTRA, desktop only). The sun's one map covers 440-560 m, 10.7-13.7 cm a
 * texel: a shadow at the player's feet is a blur. This adds a second map over the ground in front of the camera, about 2 cm a texel, and blends it
 * into the first one.
 *
 * HOW: a second DirectionalLight that gives NO light and only carries the map. three.js does the rest for every lit material there is (plain,
 * patched, instanced, batched, skinned): it culls the casters against this map's own box, hands both maps and matrices to every program, and keys
 * programs on the number of shadow lights - so the tiers without it (medium, low, touch) keep their programs, and going to and from HIGH works
 * like any other light change. Two shader chunks are changed while it is in force, inside "#if NUM_DIR_LIGHT_SHADOWS == 2": the second light is
 * skipped as a light, and the sun's shadow becomes near map x weight + far map x (1 - weight); where one of the two weighs nothing it is not read.
 *
 * THE BOX is placed when the map is drawn (shadow.updateMatrices), from the camera of the frame: it lies ahead of the camera, and its centre moves
 * in whole texels along the map's own two axes, so a still edge falls on the same texels while you walk and turn. shadow.intensity is the map's
 * strength: 0 = skipped (not drawn, not read): gliding / high up, the menu, and the quality ladder's step "near", all without a new program.
 *
 * INSTANCED FIELDS: one InstancedMesh can hold every pine of the map, and three can only draw or skip it whole. For this map each such caster is
 * stood in for by a mesh of the same geometry holding just the instances whose bounds touch the box (see _cull).
 */
import * as THREE from "three";

// half size of the box (m) and map size: 1.95 cm a texel on both
export const NEAR_BOX = { high: { ext: 20, size: 2048 }, ultra: { ext: 30, size: 3072 } };
const LEAD = 0.6;                   // the box's centre lies this share of its half size ahead of the camera
const DOWN = 80;                    // m of depth below the box's centre (above it: as far as the sun's own map looks)
const BIAS = 0.02, NORMAL_BIAS = 0.032;     // m (0.02: faint stripes on a two-sided board 17 degrees off the sun)
const GLIDE = [14, 24], HIGH = [60, 80];    // m above the ground: full strength / none, gliding and on foot (a tall roof)

// ── the two chunks ──────────────────────────────────────────────────────────────────────────────────────────────────
const PARS = /* glsl */`
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2
	// lc_near_shadow.js: map 1 is the near one of the same sun
	float lcSunShadow() {
		vec3 c = vDirectionalShadowCoord[ 1 ].xyz;
		vec2 e = abs( c.xy * 2.0 - 1.0 );
		float w = c.z > 0.0 && c.z < 1.0 ? directionalLightShadows[ 1 ].shadowIntensity * ( 1.0 - smoothstep( 0.78, 0.97, max( e.x, e.y ) ) ) : 0.0;
		float s = 1.0;
		if ( w < 1.0 ) s = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
		if ( w > 0.0 ) s = mix( s, getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, 1.0, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] ), w );
		return s;
	}
#endif`;
const LIT = [["\t\tdirectionalLight = directionalLights[ i ];", "\t\t#if ! ( NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 1 )\n\t\tdirectionalLight = directionalLights[ i ];"],
  [/(\t\tdirectLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap[^\n]*\n)(\t\t#endif\n\t\tRE_Direct\([^\n]*\n)/,
    "\t\t#if NUM_DIR_LIGHT_SHADOWS == 2\n\t\tdirectLight.color *= ( directLight.visible && receiveShadow ) ? lcSunShadow() : 1.0;\n\t\t#else\n$1\t\t#endif\n$2\t\t#endif\n"]];
const CH = THREE.ShaderChunk, ORIG = { pars: CH.shadowmap_pars_fragment, lit: CH.lights_fragment_begin };
const PATCHED = (() => {
  let lit = ORIG.lit;
  for (const [a, b] of LIT) { const n = lit.replace(a, b); if (n === lit) return null; lit = n; }     // another three.js: leave its shaders alone
  return { pars: ORIG.pars + PARS, lit };
})();
function chunks(on) {
  const c = on ? PATCHED : ORIG;
  CH.shadowmap_pars_fragment = c.pars; CH.lights_fragment_begin = c.lit;
}

const _f = new THREE.Vector3(), _c = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
/** the root o hangs from; `shown`: null if it or anything above it is hidden */
const top = (o, shown) => { for (;;) { if (shown && !o.visible) return null; if (!o.parent) return o; o = o.parent; } };
const fade = (v, [a, b]) => 1 - Math.min(1, Math.max(0, (v - a) / (b - a)));

export class LCNearShadow {

  constructor(W, kernel) {
    this.W = W; this.kernel = kernel;
    this.tier = null; this.active = true;
    this.frames = 0;                                            // maps drawn (read by the gates)
    this.ok = !!PATCHED;
    const l = this.light = new THREE.DirectionalLight(0x000000, 0), s = l.shadow;
    l.name = "lc-near-shadow"; l.castShadow = true;
    s.intensity = 0;
    // three asks a shadow map whether it wants drawing, then to place itself, once per pass: both answered here, for the frame's own camera
    Object.defineProperty(s, "autoUpdate", { get: () => this._wanted(), set() {} });
    s.updateMatrices = () => { this._place(); this._cull(); };
    Object.defineProperty(s, "needsUpdate", { get: () => false, set: () => this._uncull() });      // (three clears it when the map is drawn)
    // the instanced casters' stand-ins (see _cull): under the light, shown only while its map is drawn
    this.pen = new THREE.Group(); this.pen.name = "lc-near-shadow-instances"; this.pen.visible = false; l.add(this.pen);
    this.stands = new Map(); this._list = []; this._muted = []; this._at = new THREE.Vector3(1e9, 0, 0); this._age = 0;
  }

  /** In force for `tier` ("high" | "ultra") or out of the scene (null). `active` false (the ladder's step) keeps everything but draws and reads nothing. */
  apply(tier, active) {
    const q = this.ok && NEAR_BOX[tier] ? tier : null, l = this.light, s = l.shadow, c = s.camera;
    this.active = active !== false;
    if (!q || q !== this.tier) this._drop();
    if (q !== this.tier) {
      this.tier = q;
      chunks(!!q);
      if (s.map) { s.map.dispose(); s.map = null; }
      if (q) {
        const b = NEAR_BOX[q];
        s.mapSize.set(b.size, b.size);
        c.left = c.bottom = -b.ext; c.right = c.top = b.ext;
        s.normalBias = NORMAL_BIAS;
        this.kernel.scene.add(l);                               // after the sun: map 1
      } else if (l.parent) l.parent.remove(l);
    }
    if (!this.active) s.intensity = 0;
    return q;
  }

  _strength() {
    const W = this.W, cam = this.kernel.camera, f = W._camFocus || W.player;
    if (!this.active || !W._sunOff || !W.map || W.phase === "menu") return 0;
    const p = cam.position, h = p.y - (W.map.groundAt ? W.map.groundAt(p.x, p.z) : 0);
    return fade(h, f && f.gliding ? GLIDE : HIGH);               // (the "drop" phase outlasts your own landing)
  }

  _wanted() {
    const s = this.light.shadow;
    s.intensity = this._strength();
    if (!s.intensity && this.stands.size && this.W.phase === "menu") this._drop();      // the match is gone: hold nothing of it
    return s.intensity > 0 || !s.map;                           // (the first time always: the map is allocated behind the loading screen, not on landing)
  }

  _place() {
    const s = this.light.shadow, c = s.camera, cam = this.kernel.camera, b = NEAR_BOX[this.tier], off = this.W._sunOff || this.kernel.sun.position;
    const up = off.length(), step = b.ext * 2 / b.size;
    cam.getWorldDirection(_f); _f.y = 0;
    if (_f.lengthSq() > 1e-6) _f.normalize();
    _c.copy(cam.position).addScaledVector(_f, b.ext * LEAD); _c.y -= 2;
    // the map's axes (as three's lookAt makes them), the centre in whole texels along the two that lie in the map
    _z.copy(off).normalize(); _x.crossVectors(_up, _z).normalize(); _y.crossVectors(_z, _x);
    const u = Math.round(_c.dot(_x) / step) * step, v = Math.round(_c.dot(_y) / step) * step, d = Math.round(_c.dot(_z));
    _c.set(0, 0, 0).addScaledVector(_x, u).addScaledVector(_y, v).addScaledVector(_z, d);
    const far = up + DOWN;
    if (c.far !== far) { c.near = 1; c.far = far; c.updateProjectionMatrix(); }
    s.bias = -BIAS / (far - 1);
    c.position.copy(_c).addScaledVector(_z, up);
    _m.makeBasis(_x, _y, _z); c.quaternion.setFromRotationMatrix(_m);
    c.updateMatrixWorld();
    _m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    s._frustum.setFromProjectionMatrix(_m);
    s.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(_m);
    this.centre = _c.clone();
    this.frames++;
  }

  /** The instanced casters: a mesh none of whose instances touches the box sits this map out, one with some of them in it is drawn by its stand-in
   *  (same geometry, material and depth material, only those instances). Picked again when the box has moved 1 m, or every 20th map. */
  _cull() {
    if (this._at.distanceToSquared(this.centre) > 1 || ++this._age >= 20) {
      this._at.copy(this.centre); this._age = 0;
      this._list.length = 0;
      this.kernel.scene.traverseVisible((o) => { if (o.isInstancedMesh === true && o.castShadow === true && o.count > 1) this._list.push(o); });
      for (const [o, st] of this.stands) if (top(o) !== this.kernel.scene) { this.pen.remove(st.im); st.im.dispose(); this.stands.delete(o); }
      for (const o of this._list) this._pick(o);
    } else for (const o of this._list) { const st = this.stands.get(o); if (!st || st.ver !== o.instanceMatrix.version || st.of !== o.count) this._pick(o); }
    for (const o of this._list) {
      const st = this.stands.get(o), n = st.im.count;
      if (n === o.count || o.castShadow !== true || top(o, true) !== this.kernel.scene) { st.im.visible = false; continue; }
      st.im.visible = n > 0; st.im.material = o.material; st.im.customDepthMaterial = o.customDepthMaterial; st.im.matrixWorld.copy(o.matrixWorld);
      o.castShadow = false; this._muted.push(o);
    }
    this.pen.visible = true;
  }

  _uncull() {
    for (const o of this._muted) o.castShadow = true;
    this._muted.length = 0;
    this.pen.visible = false;
  }

  _pick(o) {
    let st = this.stands.get(o);
    if (st && st.im.instanceMatrix.count < o.count) { this.pen.remove(st.im); st.im.dispose(); st = null; }
    if (!st) {
      const im = new THREE.InstancedMesh(o.geometry, o.material, o.instanceMatrix.count);
      im.castShadow = true; im.receiveShadow = false; im.frustumCulled = false; im.matrixAutoUpdate = im.matrixWorldAutoUpdate = false; im.raycast = () => {};
      im.name = "lc-near:" + o.name;
      st = { im, ver: -1, of: 0 };
      this.stands.set(o, st); this.pen.add(im);
    }
    const im = st.im, g = o.geometry, c = this.light.shadow.camera, src = o.instanceMatrix.array, dst = im.instanceMatrix.array;
    im.geometry = g; im.instanceColor = o.instanceColor;       // (the same depth program as its original)
    if (!g.boundingSphere) g.computeBoundingSphere();
    const lim = c.right + 1.5;                                  // the metre until the next pick, and the wind
    let n = 0;
    for (let i = 0; i < o.count; i++) {
      _m.fromArray(src, i * 16).premultiply(o.matrixWorld);
      _f.copy(g.boundingSphere.center).applyMatrix4(_m).sub(this.centre);
      const r = g.boundingSphere.radius * _m.getMaxScaleOnAxis() + lim;
      if (Math.abs(_f.dot(_x)) > r || Math.abs(_f.dot(_y)) > r) continue;
      for (let k = 0; k < 16; k++) dst[n * 16 + k] = src[i * 16 + k];
      n++;
    }
    im.count = n; im.instanceMatrix.needsUpdate = true;
    st.ver = o.instanceMatrix.version; st.of = o.count;
  }

  _drop() {
    this._uncull();
    for (const st of this.stands.values()) { this.pen.remove(st.im); st.im.dispose(); }
    this.stands.clear(); this._list.length = 0; this._at.set(1e9, 0, 0);
  }

}

export default LCNearShadow;
