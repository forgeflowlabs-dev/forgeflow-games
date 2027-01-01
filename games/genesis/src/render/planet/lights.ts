// GENESIS — sun shadows near the surface: cascaded shadow maps in one depth atlas (CONTRACT.md §15.2, §15.9).
//
// Why custom instead of three's CSM addon: every planet is lit by its own sun direction (a system view shows several
// terminators at once), so the terrain shader evaluates the star itself (RE_Direct with a per-planet IncidentLight,
// tinted per fragment by the transmittance LUT) instead of through three's DirectionalLights. The shadow term is then
// ours too: N cascades (by quality) fitted to view-depth slices with stable bounding spheres snapped to texels, rendered
// into the quadrants of one DepthTexture with hardware comparison (sampler2DShadow → bilinear PCF per tap).
// Casters are the primary planet's terrain patches (layer 1), drawn with per-LOD depth materials that share the
// terrain's displacement and geomorph, so shadows match the drawn ground exactly.

import {
  DepthTexture, FloatType, LessEqualCompare, LinearFilter, Matrix4, OrthographicCamera, PerspectiveCamera, RedFormat,
  UnsignedByteType, Vector3, Vector4, WebGLRenderTarget, type Frustum, type IUniform, type Object3D, type WebGLRenderer,
} from 'three';

export const SHADOW_GLSL = /* glsl */ `
#ifndef GENESIS_SHADOW
#define GENESIS_SHADOW
uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowMat[4];
uniform vec4 uShadowSplits;
uniform vec4 uShadowBias;
uniform float uShadowOn;
uniform float uShadowCount;
uniform float uShadowTexel;   // 1 / atlas size
float shadowTap(vec3 sc, vec4 tile) {
  vec2 uv = clamp(sc.xy, tile.xy, tile.zw);
  return texture(uShadowMap, vec3(uv, sc.z));
}
float sunShadow(vec3 posView, vec3 nView) {
  if (uShadowOn < 0.5) return 1.0;
  float z = -posView.z;
  int k = z < uShadowSplits.x ? 0 : z < uShadowSplits.y ? 1 : z < uShadowSplits.z ? 2 : 3;
  if (float(k) >= uShadowCount) return 1.0;
  float bias = k == 0 ? uShadowBias.x : k == 1 ? uShadowBias.y : k == 2 ? uShadowBias.z : uShadowBias.w;
  mat4 M = k == 0 ? uShadowMat[0] : k == 1 ? uShadowMat[1] : k == 2 ? uShadowMat[2] : uShadowMat[3];
  vec4 sc4 = M * vec4(posView + nView * bias, 1.0);
  vec3 sc = sc4.xyz / sc4.w;
  vec2 o = vec2(float(k - (k / 2) * 2), float(k / 2)) * 0.5;
  vec4 tile = vec4(o + uShadowTexel * 1.5, o + 0.5 - uShadowTexel * 1.5);
  if (sc.z >= 1.0 || sc.z <= 0.0) return 1.0;
  float r = uShadowTexel * 1.4;
  float s = shadowTap(sc, tile) * 0.36;
  s += shadowTap(sc + vec3(-r, -r * 0.4, 0.0), tile) * 0.16;
  s += shadowTap(sc + vec3(r, r * 0.4, 0.0), tile) * 0.16;
  s += shadowTap(sc + vec3(-r * 0.4, r, 0.0), tile) * 0.16;
  s += shadowTap(sc + vec3(r * 0.4, -r, 0.0), tile) * 0.16;
  // fade out over the last 12 % of the final cascade
  float last = uShadowCount < 1.5 ? uShadowSplits.x : uShadowCount < 2.5 ? uShadowSplits.y : uShadowCount < 3.5 ? uShadowSplits.z : uShadowSplits.w;
  return mix(s, 1.0, smoothstep(last * 0.88, last, z));
}
#endif
`;

export interface ShadowUniforms {
  uShadowMap: IUniform<DepthTexture>;
  uShadowMat: IUniform<Matrix4[]>;
  uShadowSplits: IUniform<Vector4>;
  uShadowBias: IUniform<Vector4>;
  uShadowOn: IUniform<number>;
  uShadowCount: IUniform<number>;
  uShadowTexel: IUniform<number>;
}

import { perfSwitch, perfSwitchNote } from '../perfswitch.ts';
import { standardDepth } from '../shaders/revz.ts';

const SH_STRIP = !perfSwitch('shcolour', false);
/**
 * PERF s27 `?shcache=1` (default OFF): the far cascades (2, 3) keep last frame's atlas tile while nothing they hold can
 * have moved by more than a quarter texel: the light box (centre, radius) is the same, the sun turned less than
 * 0.25 texel / SH_CACHE_H (a caster 100 m above its receiver moves its shadow by H x angle), no terrain patch was built
 * (`casterSig`), and at most SH_CACHE_AGE frames passed (ships / god effects, which cast into every cascade). Animals
 * and crowds are not drawn into cascades >= 2 (Renderer.perCascade). A kept tile is read with the matrix it was drawn
 * with, so the receivers sample exactly the old depth at the right place.
 */
/** stage 1 `?shsnap=0` = the shadow maps' texel grid slides with the camera (and the light lags a frame), as before */
const SH_SNAP = perfSwitch('shsnap');
export const SH_CACHE = perfSwitch('shcache', false);
const SH_CACHE_H = 100;
const SH_CACHE_AGE = 6;
const _corners: Vector3[] = Array.from({ length: 8 }, () => new Vector3());
const _c = new Vector3();
const _ls = new Vector3();
const _up = new Vector3();
const _bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const _tile = new Matrix4();
const _anchor = new Vector3();
const _m = new Matrix4();

export class SunShadows {
  readonly uniforms: ShadowUniforms;
  private rt: WebGLRenderTarget;
  private cams: OrthographicCamera[] = [];
  size: number;
  cascades = 0;
  splits = [0, 0, 0, 0];
  /** world size of one shadow texel per cascade (m) */
  readonly texel = [0, 0, 0, 0];
  /** PERF s27 `?shcache=1`: per cascade, the light matrix (proj x view), sun, box and frame of the last draw */
  private shPV = [new Matrix4(), new Matrix4(), new Matrix4(), new Matrix4()];
  private shSun = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  private shBox = [new Vector4(), new Vector4(), new Vector4(), new Vector4()];
  private shAge = [1e9, 1e9, 1e9, 1e9];
  private shSig = [NaN, NaN, NaN, NaN];
  private shKeep = [false, false, false, false];
  /** set by the Renderer each frame: changes whenever a caster appeared (patches built) */
  casterSig = 0;
  /** cascades kept this frame (stats) */
  kept = 0;
  private keptSum = 0;
  private shFrames = 0;
  /** per cascade: the bounding sphere of its view slice (world space; PERF F6 caster culling) */
  readonly radii = [0, 0, 0, 0];
  readonly centers = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];

  constructor(size = 2048) {
    this.size = size;
    this.rt = this.makeTarget(size);
    const mats = [new Matrix4(), new Matrix4(), new Matrix4(), new Matrix4()];
    this.uniforms = {
      uShadowMap: { value: this.rt.depthTexture as DepthTexture }, uShadowMat: { value: mats },
      uShadowSplits: { value: new Vector4(1e9, 1e9, 1e9, 1e9) }, uShadowBias: { value: new Vector4() },
      uShadowOn: { value: 0 }, uShadowCount: { value: 0 }, uShadowTexel: { value: 1 / size },
    };
    for (let i = 0; i < 4; i++) {
      const c = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
      c.layers.set(1);
      c.matrixAutoUpdate = false;
      this.cams.push(c);
    }
  }

  private makeTarget(size: number): WebGLRenderTarget {
    const dt = new DepthTexture(size, size, FloatType);
    dt.compareFunction = LessEqualCompare;
    dt.minFilter = LinearFilter;
    dt.magFilter = LinearFilter;
    // the colour attachment is required by the framebuffer but never written (colorWrite = false)
    const t = new WebGLRenderTarget(size, size, { depthTexture: dt, format: RedFormat, type: UnsignedByteType, depthBuffer: true });
    t.texture.name = 'shadowAtlas';
    return t;
  }

  /** allocate the depth atlas on the GPU now, so samplers bound to it are valid before the first shadow pass */
  init(renderer: WebGLRenderer): void {
    const prev = renderer.getRenderTarget();
    standardDepth(renderer, true);
    renderer.setRenderTarget(this.rt);
    this.stripColour(renderer);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear(true, true, false);
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(prev);
    standardDepth(renderer, false);
  }

  /**
   * PERF s14 memory cut #2: the atlas's R8 colour attachment (16 MB at 4096², required by three's framebuffer setup,
   * never written: casters draw with colorWrite off) is detached and freed once the framebuffer exists; the atlas is
   * depth-only (complete in WebGL2). `?shcolour=1` keeps it. Called with this.rt bound.
   */
  private stripped: WebGLRenderTarget | null = null;
  private stripColour(renderer: WebGLRenderer): void {
    if (!SH_STRIP || this.stripped === this.rt) return;
    this.stripped = this.rt;
    try {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const fb = (renderer.properties.get(this.rt) as { __webglFramebuffer?: WebGLFramebuffer }).__webglFramebuffer;
      const tex = (renderer.properties.get(this.rt.texture) as { __webglTexture?: WebGLTexture }).__webglTexture;
      if (!fb || !tex) return;
      renderer.state.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        // (put it back: never leave the atlas incomplete)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        return;
      }
      // the texture's storage goes back to the driver at once: respecify it as 1x1 (three still owns the object)
      renderer.state.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, null);
      renderer.state.bindTexture(gl.TEXTURE_2D, null as unknown as WebGLTexture);
    } catch { /* keep the colour attachment */ }
  }

  setSize(size: number): void {
    if (size === this.size) return;
    this.shAge.fill(1e9);
    this.rt.dispose();
    this.size = size;
    this.rt = this.makeTarget(size);
    this.uniforms.uShadowMap.value = this.rt.depthTexture as DepthTexture;
    this.uniforms.uShadowTexel.value = 1 / size;
  }

  /**
   * Fit `count` cascades to the camera between `near` and `far` (view depth, m) for a sun travelling along `sunDir`
   * (world, pointing TO the sun). `casterReach` extends each light box toward the sun to catch distant casters.
   * `anchor`: a point fixed to the ground (the planet's centre, world = camera-relative): the texel grid hangs on it.
   * plan() only works it out (stage 1: the casters are culled and their lists uploaded before any pass, and the terrain
   * tiles baked between still read the maps of the frame before with ITS matrices); commit() gives it to the shaders.
   */
  fit(camera: PerspectiveCamera, sunDir: Vector3, count: number, near: number, far: number, casterReach: number, anchor?: Vector3): void {
    this.plan(camera, sunDir, count, near, far, casterReach, anchor);
    this.commit();
  }
  private readonly next = { count: 0, splits: new Vector4(), bias: new Vector4(), mat: [new Matrix4(), new Matrix4(), new Matrix4(), new Matrix4()] };
  commit(): void {
    const u = this.uniforms, n = this.next;
    u.uShadowCount.value = n.count;
    u.uShadowOn.value = n.count > 0 ? 1 : 0;
    if (!n.count) return;
    u.uShadowSplits.value.copy(n.splits);
    u.uShadowBias.value.copy(n.bias);
    for (let k = 0; k < n.count; k++) u.uShadowMat.value[k].copy(n.mat[k]);
  }
  plan(camera: PerspectiveCamera, sunDir: Vector3, count: number, near: number, far: number, casterReach: number, anchor?: Vector3): void {
    this.cascades = Math.max(0, Math.min(4, count));
    const u = this.next;
    u.count = this.cascades;
    if (!this.cascades) return;
    // practical split scheme (λ = 0.75 toward logarithmic)
    const lambda = 0.75;
    const bounds: number[] = [near];
    for (let i = 1; i <= this.cascades; i++) {
      const f = i / this.cascades;
      const log = near * Math.pow(far / near, f);
      const lin = near + (far - near) * f;
      bounds.push(lambda * log + (1 - lambda) * lin);
    }
    const sp = u.splits;
    sp.set(bounds[1], bounds[2] ?? 1e9, bounds[3] ?? 1e9, bounds[4] ?? 1e9);
    for (let i = 0; i < 4; i++) this.splits[i] = bounds[i + 1] ?? 1e9;
    const tanY = Math.tan((camera.fov * Math.PI) / 360);
    const tanX = tanY * camera.aspect;
    const half = this.size / 2;
    for (let k = 0; k < this.cascades; k++) {
      const z0 = bounds[k], z1 = bounds[k + 1];
      // frustum slice corners in view space → world
      let idx = 0;
      for (const z of [z0, z1]) {
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
          _corners[idx++].set(sx * tanX * z, sy * tanY * z, -z).applyMatrix4(camera.matrixWorld);
        }
      }
      // stable bounding sphere: centre on the slice axis, radius from the far corners (rotation invariant)
      const zc = Math.min(z1, 0.5 * (z0 + z1) * (1 + tanX * tanX + tanY * tanY));
      _c.set(0, 0, -zc).applyMatrix4(camera.matrixWorld);
      let r = 0;
      for (const p of _corners) r = Math.max(r, p.distanceTo(_c));
      r = Math.ceil(r * 1.02 * 16) / 16;
      this.radii[k] = r;
      this.centers[k].copy(_c);
      const cam = this.cams[k];
      // light basis
      _up.set(0, 1, 0);
      if (Math.abs(sunDir.y) > 0.95) _up.set(1, 0, 0);
      const eye = _ls.copy(sunDir).multiplyScalar(r + casterReach).add(_c);
      cam.position.copy(eye);
      cam.up.copy(_up);
      // (stage 1: lookAt() reads the position out of matrixWorld, which these cameras only update below: the light came
      // from where LAST frame's box stood, so its direction swung, and every shadow with it, whenever the view turned)
      if (SH_SNAP) { cam.updateMatrix(); cam.updateMatrixWorld(true); }
      cam.lookAt(_c);
      cam.updateMatrix();
      cam.updateMatrixWorld(true);
      // snap the centre to whole texels in light space (no shimmering while the camera moves)
      const texel = (2 * r) / half;
      this.texel[k] = texel;
      const inv = _m.copy(cam.matrixWorld).invert();
      const lc = _ls.copy(_c).applyMatrix4(inv);
      // (stage 1: light space starts at the box itself, so its centre was always (0, 0) and nothing was ever snapped:
      // the grid slid over the ground with the camera and every shadow edge crawled. It hangs on the ground now.)
      if (SH_SNAP && anchor) {
        _anchor.copy(anchor).applyMatrix4(inv);
        lc.x = _anchor.x + Math.round((lc.x - _anchor.x) / texel) * texel;
        lc.y = _anchor.y + Math.round((lc.y - _anchor.y) / texel) * texel;
      } else {
        lc.x = Math.round(lc.x / texel) * texel;
        lc.y = Math.round(lc.y / texel) * texel;
      }
      cam.left = lc.x - r; cam.right = lc.x + r; cam.bottom = lc.y - r; cam.top = lc.y + r;
      cam.near = 0.5; cam.far = r * 2 + casterReach;
      cam.updateProjectionMatrix();
      // view-space position → atlas tile [0,1]: tile × bias × proj × lightView × cameraWorld
      _tile.makeTranslation((k % 2) * 0.5, Math.floor(k / 2) * 0.5, 0).multiply(new Matrix4().makeScale(0.5, 0.5, 1));
      // PERF s27 `?shcache=1`: keep the far cascade's tile (and read it with the matrix it was drawn with)
      const keep = SH_CACHE && k >= 2 && this.shAge[k] < SH_CACHE_AGE && this.shSig[k] === this.casterSig
        && this.shBox[k].w === r && Math.abs(this.shBox[k].x - _c.x) + Math.abs(this.shBox[k].y - _c.y) + Math.abs(this.shBox[k].z - _c.z) < 0.25 * texel
        && Math.acos(Math.min(1, this.shSun[k].dot(sunDir))) * SH_CACHE_H < 0.25 * texel;
      this.shKeep[k] = keep;
      if (keep) { this.shAge[k]++; u.mat[k].copy(_tile).multiply(_bias).multiply(this.shPV[k]).multiply(camera.matrixWorld); }
      else {
        this.shAge[k] = 0; this.shSig[k] = this.casterSig;
        this.shBox[k].set(_c.x, _c.y, _c.z, r); this.shSun[k].copy(sunDir);
        this.shPV[k].multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      u.mat[k].copy(_tile).multiply(_bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse).multiply(camera.matrixWorld);
      }
      // normal-offset bias ≈ 1.5 texels of this cascade
      (['x', 'y', 'z', 'w'] as const).forEach((key, i) => { if (i === k) u.bias[key] = texel * 1.5; });
    }
  }

  /** the light box of cascade k as a frustum (world space) — for leaving out casters it cannot see (batched terrain is
   * one object, so three's per-object culling no longer does it) */
  cascadeFrustum(k: number, out: Frustum): Frustum {
    const c = this.cams[k];
    _m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    return out.setFromProjectionMatrix(_m);
  }

  /**
   * render the casters (layer 1) into the atlas; `swap(true)` must switch casters to depth materials. `perCascade(k)`
   * runs before cascade k is drawn (and with −1 after the last) so the caller can leave out casters that cascade
   * cannot use — ground near the camera in the far cascades (those pixels read cascade 0), casters smaller than a
   * texel — instead of drawing the whole view's geometry once per cascade.
   */
  /**
   * link the casters' depth programs (the depth twins `swap(true)` puts on) against the atlas, as render() would draw
   * them, without drawing: for the load-time warm-up (Renderer.warmUp). The twins are switched back before it returns
   * (three reads the materials synchronously); resolves when the browser has linked them.
   */
  warm(renderer: WebGLRenderer, scene: Object3D, swap: (depth: boolean) => void): Promise<Object3D> {
    const cam = this.cams[0];
    if (!cam) return Promise.resolve(scene);
    const prevTarget = renderer.getRenderTarget();
    swap(true);
    standardDepth(renderer, true);
    try {
      renderer.setRenderTarget(this.rt);
      return renderer.compileAsync(scene, cam);
    } finally {
      swap(false);
      renderer.setRenderTarget(prevTarget);
      standardDepth(renderer, false);
    }
  }

  render(renderer: WebGLRenderer, scene: Object3D, swap: (depth: boolean) => void, perCascade?: (k: number) => void): void {
    if (!this.cascades) return;
    const prevTarget = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    swap(true);
    // (reversed-Z main pass: the cascades keep standard depth — shaders/revz.ts — so the atlas is what it was)
    standardDepth(renderer, true);
    renderer.setRenderTarget(this.rt);
    this.stripColour(renderer);
    this.rt.scissorTest = false;
    this.rt.viewport.set(0, 0, this.size, this.size);
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0xffffff, 1);
    // (s27 `?shcache=1`: each drawn tile clears itself, a kept one keeps its depth)
    if (!SH_CACHE) renderer.clear(true, true, false);
    renderer.autoClear = false;
    const half = this.size / 2;
    this.kept = 0;
    for (let k = 0; k < this.cascades; k++) {
      if (SH_CACHE && this.shKeep[k]) { this.kept++; continue; }
      this.rt.viewport.set((k % 2) * half, Math.floor(k / 2) * half, half, half);
      this.rt.scissor.copy(this.rt.viewport);
      this.rt.scissorTest = true;
      renderer.setRenderTarget(this.rt);
      if (SH_CACHE) renderer.clear(true, true, false);
      perCascade?.(k);
      renderer.render(scene, this.cams[k]);
    }
    perCascade?.(-1);
    if (SH_CACHE) { this.keptSum += this.kept; if ((++this.shFrames & 63) === 0) { perfSwitchNote('shcache', `1(kept ${(this.keptSum / 64).toFixed(2)}/frame)`); this.keptSum = 0; } }
    this.rt.scissorTest = false;
    renderer.autoClear = prevAuto;
    renderer.setClearColor(0x000000, 1);
    swap(false);
    renderer.setRenderTarget(prevTarget);
    standardDepth(renderer, false);
  }

  dispose(): void {
    this.rt.dispose();
  }
}
