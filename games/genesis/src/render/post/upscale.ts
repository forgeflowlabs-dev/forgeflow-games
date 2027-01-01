// GENESIS — the upscaler (stage 1, owner-approved trial: `?upscale=1`, OFF by default on every preset).
//
// The world is drawn smaller (0.67 a side: 45 % of the pixels; `?upscalek=0.6` another size) and the full-size picture is
// rebuilt from the frames that came before: each frame's camera is shifted by a fraction of a pixel (Halton 2, 3), so
// over ~18 still frames the small pictures sample every full-size pixel several times. Per full-size pixel:
//   1. this frame's nearest 3 x 3 small pixels, each weighed by how close its (shifted) sample lies;
//   2. last frame's full-size picture where that point was: the camera's motion from the depth buffer (the nearest depth of
//      the 3 x 3, so an edge keeps its background from smearing into it), relative to the planet the camera is at, or to
//      the stars for the sky; read with a 5-tap Catmull-Rom;
//   3. that history held within the colours the 3 x 3 shows now (mean and spread in YCoCg): what moved by itself, or was
//      hidden before, is dropped instead of leaving a ghost;
//   4. mixed by how many frames agree so far (kept in alpha).
// The rest of the chain (bloom, exposure, tone map) runs on the full-size picture; the last pass sharpens instead of FXAA.
// The interface is HTML over the canvas: always full size.
//
// SOURCES (ideas and formulas, written anew here): AMD FidelityFX FSR 1 RCAS and FSR 2 (MIT, (c) 2021-2022 Advanced Micro
// Devices): the sharpening pass, sample weights and jitter length 8 (1 / scale)^2; three.js TRAAPassNode / TAA (MIT,
// (c) three.js authors): closest depth, variance clipping; the 5-tap Catmull-Rom after Jorge Jimenez (SIGGRAPH 2016).

import { HalfFloatType, LinearFilter, Matrix4, RGBAFormat, ShaderChunk, Vector2, WebGLRenderTarget, type PerspectiveCamera, type Texture, type WebGLRenderer } from 'three';
import { FullscreenQuad, passMaterial } from './fsquad.ts';
import { LOGDEPTH_DECODE } from '../shaders/atmosphere.glsl.ts';
import { perfNum, perfSwitch } from '../perfswitch.ts';

export const UPSCALE = perfSwitch('upscale', false);
export const UPSCALE_K = Math.min(1, Math.max(0.4, perfNum('upscalek', 0.67) ?? 0.67));
/** MSAA samples under the upscaler (the jitter is its anti-aliasing) */
export const UPSCALE_MSAA = Math.max(0, perfNum('upscalemsaa', 0) ?? 0);
const SHARP = perfNum('upscalesharp', 0.5) ?? 0.5;

const halton = (i: number, b: number): number => { let f = 1, r = 0; for (let n = i; n > 0; n = Math.floor(n / b)) { f /= b; r += f * (n % b); } return r; };
/** the shifts, in small pixels (-0.5..0.5), of a cycle long enough to visit every full-size pixel ~8 times */
export function jitterCycle(scale: number): [number, number][] {
  const n = Math.max(8, Math.ceil(8 / (scale * scale)));
  return Array.from({ length: n }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);
}

/**
 * Detail that fades by its size in pixels (every procedural surface here: fwidth / dFdx) must fade by the FULL-SIZE pixel:
 * the small picture then holds detail at its own limit and the jitter resolves it. The derivative builtins are scaled for
 * every shader that includes <common> (call before any material is made). A macro does not expand itself again.
 */
export function enableUpscaleDetail(): void {
  if (!UPSCALE || ShaderChunk.common.includes('GENESIS_UPDET')) return;
  const k = UPSCALE_K.toFixed(4);
  ShaderChunk.common = `#ifndef GENESIS_UPDET\n#define GENESIS_UPDET\n#define dFdx(x) (dFdx(x) * ${k})\n#define dFdy(x) (dFdy(x) * ${k})\n#define fwidth(x) (fwidth(x) * ${k})\n#endif\n${ShaderChunk.common}`;
}

const RESOLVE_FRAG = /* glsl */ `
${LOGDEPTH_DECODE}
varying vec2 vUv;
uniform sampler2D tColor;
uniform highp sampler2D tDepth;
uniform sampler2D tHist;
uniform highp sampler2D tExposure;
uniform vec2 uRes;      // the small picture
uniform vec2 uOut;      // the full one
uniform vec2 uJit;      // this frame's shift, small pixels
uniform float uFar;
uniform float uValid;   // 0: no history (a cut, a resize)
uniform float uSkyZ;    // beyond this view depth a point belongs to the stars, not to the planet
uniform mat4 uInvProj;  // unshifted
uniform mat4 uToPrev;   // view -> last frame's clip, by the planet's turning frame
uniform mat4 uToPrevSky;
vec3 sane(vec3 c) { return (any(isnan(c)) || any(isinf(c)) || !(dot(c, c) < 1e18)) ? vec3(0.0) : max(c, 0.0); }
vec3 ycc(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), 0.5 * (c.r - c.b), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 rgb(vec3 y) { float t = y.x - y.z; return vec3(t + y.y, y.x + y.z, t - y.y); }
float gE = 1.0;
// everything is averaged as the eye will see it: a sun glint must not own the mean (Karis 2014)
vec3 squash(vec3 c) { c *= gE; return c / (1.0 + max(c.r, max(c.g, c.b))); }
vec3 unsquash(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-3) / gE; }
vec4 histAt(vec2 uv) {
  vec2 p = uv * uOut, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t12 = (c + w2 / w12) / uOut, t0 = (c - 1.0) / uOut, t3 = (c + 2.0) / uOut;
  vec4 a = texture(tHist, vec2(t12.x, t0.y)) * (w12.x * w0.y), b = texture(tHist, vec2(t0.x, t12.y)) * (w0.x * w12.y),
    m = texture(tHist, t12) * (w12.x * w12.y), d = texture(tHist, vec2(t3.x, t12.y)) * (w3.x * w12.y), e = texture(tHist, vec2(t12.x, t3.y)) * (w12.x * w3.y);
  float s = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return vec4(max((a + b + m + d + e).rgb / s, 0.0), texture(tHist, uv).a);
}
void main() {
  gE = clamp(texelFetch(tExposure, ivec2(0), 0).r, 1e-3, 1e3);
  vec2 q = vUv * uRes, near = floor(q + uJit);
  vec3 sum = vec3(0.0), soft = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0), lo = vec3(1e9), hi = vec3(-1e9);
  float wb = 0.0, ws = 0.0, conf = 0.0, zMin = 1e9;
  ivec2 top = ivec2(uRes) - 1;
  vec2 k = uOut / uRes;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 p = clamp(ivec2(near) + ivec2(i, j), ivec2(0), top);
    vec3 c = ycc(squash(sane(texelFetch(tColor, p, 0).rgb)));
    vec2 d = (near + vec2(float(i), float(j)) + 0.5 - uJit - q) * k;   // in full-size pixels
    float w = exp(-1.1 * dot(d, d));
    sum += c * w; ws += w;
    float wo = exp(-0.5 * dot(d, d)); soft += c * wo; wb += wo;
    conf = max(conf, w);
    m1 += c; m2 += c * c; lo = min(lo, c); hi = max(hi, c);
    float dz = texelFetch(tDepth, p, 0).r;
    zMin = min(zMin, depthIsSky(dz) ? 1e9 : viewZFromLogDepth(dz, uFar));
  }
  vec3 cur = sum / max(ws, 1e-4);
  soft /= wb;
  // (no small pixel near this full-size one: the softest guess is still the 3 x 3's own)
  // where was this point a frame ago
  vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, GENESIS_NDC_NEAR, 1.0);
  vec3 ray = v.xyz / v.w; ray /= max(-ray.z, 1e-6);
  bool sky = zMin > uSkyZ;
  vec4 pc = sky ? uToPrevSky * vec4(ray, 0.0) : uToPrev * vec4(ray * zMin, 1.0);
  vec2 puv = pc.xy / max(pc.w, 1e-6) * 0.5 + 0.5;
  float n = 0.0;
  vec3 o = soft;
  if (uValid > 0.5 && pc.w > 0.0 && all(greaterThanEqual(puv, vec2(0.0))) && all(lessThanEqual(puv, vec2(1.0)))) {
    vec4 h = histAt(puv);
    vec3 hc = ycc(squash(h.rgb));
    float moved = length((puv - vUv) * uOut);   // full-size pixels
    m1 /= 9.0;
    vec3 sd = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
    // at rest the history may keep detail the 3 x 3 cannot show this frame (wider box); in motion it is held tight
    float g = mix(1.9, 1.1, clamp(moved * 2.0, 0.0, 1.0));
    vec3 a = max(m1 - g * sd, lo - sd * (g - 1.0)), b = min(m1 + g * sd, hi + sd * (g - 1.0));
    vec3 ctr = 0.5 * (a + b), ext = 0.5 * (b - a) + 1e-4, dv = hc - ctr, r = abs(dv / ext);
    float over = max(r.x, max(r.y, r.z));
    vec3 held = over > 1.0 ? ctr + dv / over : hc;
    n = h.a * 32.0;
    // what had to be pulled in starts counting afresh, by how far it was out
    n *= 1.0 / (1.0 + max(over - 1.0, 0.0) * mix(3.0, 10.0, clamp(moved, 0.0, 1.0)));
    n = min(n, mix(24.0, 7.0, clamp(moved, 0.0, 1.0)));
    // where little history stands, this frame is taken smoothly (one small pixel's own colour there drew combs along
    // branches in a pan) and with a full frame's weight, however far its nearest sample lies
    float young = 1.0 - smoothstep(1.0, 5.0, n);
    conf = mix(conf, 1.0, young * clamp(moved, 0.0, 1.0));
    o = mix(held, mix(cur, soft, young), conf / (n + conf));
  }
  gl_FragColor = vec4(unsquash(clamp(rgb(o), 0.0, 0.9995)), min(n + conf, 31.0) / 32.0);
}
`;

const SHARP_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tIn;
uniform float uGrain;
uniform float uTime;
uniform float uSharp;
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// RCAS (FSR 1): a cross filter whose negative lobe is as strong as it can be without leaving the cross's own range
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), t = textureSize(tIn, 0) - 1;
  vec3 b = texelFetch(tIn, clamp(p + ivec2(0, -1), ivec2(0), t), 0).rgb, d = texelFetch(tIn, clamp(p + ivec2(-1, 0), ivec2(0), t), 0).rgb,
    e = texelFetch(tIn, clamp(p, ivec2(0), t), 0).rgb, f = texelFetch(tIn, clamp(p + ivec2(1, 0), ivec2(0), t), 0).rgb, h = texelFetch(tIn, clamp(p + ivec2(0, 1), ivec2(0), t), 0).rgb;
  vec3 mn = min(min(b, d), min(f, h)), mx = max(max(b, d), max(f, h));
  vec3 hitMin = min(mn, e) / max(4.0 * mx, 1e-4), hitMax = (1.0 - max(mx, e)) / min(4.0 * mn - 4.0, -1e-4);
  vec3 lobe3 = max(-hitMin, hitMax);
  float lobe = max(-0.1875, min(max(lobe3.r, max(lobe3.g, lobe3.b)), 0.0)) * uSharp;
  vec3 c = (lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  float g = hash(gl_FragCoord.xy + fract(uTime * 13.37) * 1000.0) - 0.5;
  c += g * uGrain * (0.35 + 0.65 * (1.0 - abs(l * 2.0 - 1.0)));
  gl_FragColor = vec4(c, 1.0);
}
`;

export class Upscaler {
  private hist: WebGLRenderTarget[] = [];
  private idx = 0;
  private valid = false;
  private readonly cycle = jitterCycle(UPSCALE_K);
  private frame = 0;
  private jx = 0; private jy = 0;
  private w = 2; private h = 2; private W = 2; private H = 2;
  private readonly proj = new Matrix4();
  /** last frame: unshifted projection x world -> view, for the stars (directions) and the planet's turning frame */
  private readonly prevSky = new Matrix4();
  private readonly prevBody = new Matrix4();
  private prevId = -2;
  private readonly m = new Matrix4();
  private readonly mat = passMaterial(RESOLVE_FRAG, {
    tColor: { value: null }, tDepth: { value: null }, tHist: { value: null }, tExposure: { value: null }, uRes: { value: new Vector2(1, 1) }, uOut: { value: new Vector2(1, 1) },
    uJit: { value: new Vector2() }, uFar: { value: 2e7 }, uValid: { value: 0 }, uSkyZ: { value: 1e8 }, uInvProj: { value: new Matrix4() }, uToPrev: { value: new Matrix4() }, uToPrevSky: { value: new Matrix4() },
  });
  readonly sharpMat = passMaterial(SHARP_FRAG, { tIn: { value: null }, uGrain: { value: 0 }, uTime: { value: 0 }, uSharp: { value: SHARP } });

  setSize(w: number, h: number, W: number, H: number): void {
    if (w === this.w && h === this.h && W === this.W && H === this.H && this.hist.length) return;
    this.w = w; this.h = h; this.W = W; this.H = H;
    for (const t of this.hist) t.dispose();
    this.hist = [0, 1].map((i) => {
      const t = new WebGLRenderTarget(W, H, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
      t.texture.generateMipmaps = false; t.texture.name = `upscale${i}`;
      return t;
    });
    this.valid = false;
  }

  /** the next picture has nothing to do with the last one */
  cut(): void { this.valid = false; }

  /** shift this frame's camera (after its projection is set, before anything reads it) */
  jitter(cam: PerspectiveCamera): void {
    cam.updateProjectionMatrix();
    this.proj.copy(cam.projectionMatrix);
    const [x, y] = this.cycle[this.frame++ % this.cycle.length];
    this.jx = x; this.jy = y;
    // (clip x = P0 x + P8 z, w = -z: the picture moves by -P8 in ndc)
    cam.projectionMatrix.elements[8] -= (2 * x) / this.w;
    cam.projectionMatrix.elements[9] -= (2 * y) / this.h;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  /** put the camera back (picking, the interface) */
  restore(cam: PerspectiveCamera): void { cam.projectionMatrix.copy(this.proj); cam.projectionMatrixInverse.copy(this.proj).invert(); }

  /**
   * the full-size picture from the small one. `world` = the matrix of the planet the camera is at (its turning frame ->
   * camera-relative world) or null in space; `skyZ` = the view depth beyond which nothing belongs to it
   */
  resolve(r: WebGLRenderer, fsq: FullscreenQuad, input: Texture, depth: Texture, exposure: Texture, cam: PerspectiveCamera, planet: number, world: Matrix4 | null, skyZ: number): Texture {
    const u = this.mat.uniforms;
    const view = cam.matrixWorldInverse;
    u.tColor.value = input; u.tDepth.value = depth; u.tExposure.value = exposure;
    u.tHist.value = this.hist[this.idx].texture;
    (u.uRes.value as Vector2).set(this.w, this.h); (u.uOut.value as Vector2).set(this.W, this.H);
    (u.uJit.value as Vector2).set(this.jx, this.jy);
    u.uFar.value = cam.far;
    u.uValid.value = this.valid && planet === this.prevId ? 1 : 0;
    u.uSkyZ.value = world ? skyZ : 0;
    (u.uInvProj.value as Matrix4).copy(this.proj).invert();
    (u.uToPrevSky.value as Matrix4).copy(this.prevSky).multiply(this.m.copy(view).invert());
    if (world) (u.uToPrev.value as Matrix4).copy(this.prevBody).multiply(this.m.multiplyMatrices(view, world).invert());
    this.idx ^= 1;
    const out = this.hist[this.idx];
    fsq.render(r, this.mat, out);
    this.prevSky.multiplyMatrices(this.proj, view);
    if (world) this.prevBody.multiplyMatrices(this.proj, this.m.multiplyMatrices(view, world));
    this.prevId = planet;
    this.valid = true;
    return out.texture;
  }

  dispose(): void { for (const t of this.hist) t.dispose(); this.hist = []; this.mat.dispose(); this.sharpMat.dispose(); }
}
