// GENESIS — physical sky (CONTRACT.md §15.2): per-planet atmosphere model, its precomputed LUTs, and the full-screen
// composite pass that ray-marches single scattering (+ a multiple-scattering LUT) through the planet's air shell.
//
// AtmosphereModel turns PlanetParams.atmosphere into scattering coefficients and keeps four small float LUTs:
//   transmittance (256×64), multiple scattering (32×32, Hillaire 2020), ground sky radiance (16 azimuth slices of
//   32×32, used for water reflections) and L1-SH sky irradiance per sun angle (64×4, terrain/cloud ambient).
// They are recomputed only when the planet's air changes. Its `uniforms` bag is shared BY REFERENCE with the terrain,
// water and cloud materials, so one update reaches every shader of that planet.
//
// The composite pass reconstructs view distance from the logarithmic depth buffer and applies, per pixel:
//   final = L(0..tc) + T(0..tc)·cloud + Tcloud·[ L(tc..ts) + T(0..ts)·scene ]
// with tc the cloud layer (the cloud pass's own per-pixel cloud distance) and ts the scene depth: sky from the surface,
// sunsets, the blue limb from orbit, aerial perspective over terrain and haze in front of clouds — one integral.
// The first composite of a frame also applies the GTAO contact shadows to the scene's ambient share (post/gtao.ts), and
// at night adds the moonlit sky (the sky LUT lit from the moon's direction). Pressure 0 skips the planet (black sky).

import {
  FloatType, GLSL3, HalfFloatType, LinearFilter, Matrix3, Matrix4, NearestFilter, RGBAFormat, ShaderMaterial, Vector2, Vector3,
  Vector4, WebGLRenderTarget, ClampToEdgeWrapping, type IUniform, type Texture, type WebGLRenderer,
} from 'three';
import type { AtmosphereParams } from '../../sim/types.ts';
import { ATMO_PARS, LOGDEPTH_DECODE, SKY_LOOKUP } from '../shaders/atmosphere.glsl.ts';
import { NOISE_GLSL } from '../shaders/noise.glsl.ts';
import { FullscreenQuad, passMaterial } from '../post/fsquad.ts';
import { AO_APPLY_GLSL } from '../post/gtao.ts';
import { perfSwitch } from '../perfswitch.ts';
import { NIGHT_SKY } from './starfield.ts';

/** `?skyseam=0`: the forest haze and the moonlit sky cut off along a level line again */
const SKY_SEAM = perfSwitch('skyseam');
/**
 * `?atmoadapt=0`: every pixel of ground marches the preset's full step count again. The air over a surface 50 m away was
 * integrated in as many steps as the whole sky's path; for an eye in the lower third of the air the steps now follow the
 * path's length (the preset's count from 2.4 km on, never longer steps than it had there).
 */
export const ATMO_ADAPT = perfSwitch('atmoadapt');

/**
 * "drama" factor on Earth's vertical optical depths. A 3 km world has a horizon airmass of only ~7 (Earth: ~38), so
 * at Earth's optical depth a low sun barely reddens: denser air (and a thinner scattering layer, below) restores deep
 * orange sunsets while the noon sky stays blue.
 */
const SKY_DEPTH_SCALE = 1.75;
/** Rayleigh scale height as a fraction of the visible shell: thinner = longer grazing paths = redder low suns */
const RAYLEIGH_H = 0.16;
/** sky irradiance (ambient) scale against the sun, see IRR_FRAG */
const SKY_FILL = 0.66;
const EARTH_TAU_R = [0.0464, 0.108, 0.265];
const EARTH_TAU_O3 = [0.0098, 0.028, 0.0013];

/**
 * `?dusksky=0`: sunsets as before — one yellow from edge to edge. This world's air is a few hundred metres thick, so the
 * long path that separates the colours of a real twilight (gold low toward the sun, rose above it, blue overhead, the
 * dusky rose belt over the far horizon) is missing from its single scattering. The low sun's sky gets that order from
 * this tint, in the picture AND in the sky LUT, so water, ground and ambient light follow. From 20 degrees of sun up it is 1.
 */
export const DUSK_SKY = perfSwitch('dusksky');
const DUSK_GLSL = /* glsl */ `
// mu: elevation over the horizon line (sine), nu: cosine to the sun, muS: sine of the sun's elevation
vec3 duskTint(float mu, float nu, float muS) {
  float k = (1.0 - smoothstep(0.1, 0.34, muS)) * smoothstep(-0.3, -0.1, muS);
  if (k <= 0.0) return vec3(1.0);
  float s = 0.5 + 0.5 * nu;
  float h = clamp(mu, 0.0, 1.0);
  vec3 lowC = mix(vec3(1.02, 0.86, 1.04), vec3(1.14, 0.9, 0.58), s * s);
  vec3 midC = mix(vec3(1.05, 0.86, 1.1), vec3(1.16, 0.78, 0.94), s);
  vec3 c = mix(mix(lowC, midC, smoothstep(0.03, 0.24, h)), vec3(0.82, 0.94, 1.17), smoothstep(0.16, 0.7, h));
  return mix(vec3(1.0), c, k);
}
`;

/**
 * `?skybuf=0`: every sky pixel marches the air itself again. The clear sky is the smoothest thing in the picture and was
 * the dearest per pixel (two LUT reads a step, 16 steps on High, 24 on Ultra, and the steps' jitter left a grain in it).
 * For an eye inside the air it is now marched once per 8 x 8 pixels, in 48 steps, and read back with a bilinear fetch.
 */
export const SKY_BUF = perfSwitch('skybuf');
export const SKY_BUF_DIV = 8;

export interface AtmoUniforms {
  uRg: IUniform<number>;
  uRt: IUniform<number>;
  uBetaR: IUniform<Vector3>;
  uHR: IUniform<number>;
  uBetaMs: IUniform<Vector3>;
  uBetaMe: IUniform<Vector3>;
  uHM: IUniform<number>;
  uMieG: IUniform<number>;
  uBetaO: IUniform<Vector3>;
  uOzone: IUniform<Vector2>;
  uSunE: IUniform<Vector3>;
  uHasAtmo: IUniform<number>;
  uTransLUT: IUniform<Texture | null>;
  uMsLUT: IUniform<Texture | null>;
  uSkyLUT: IUniform<Texture | null>;
  uIrrSH: IUniform<Texture | null>;
}

function lutTarget(w: number, h: number): WebGLRenderTarget {
  const rt = new WebGLRenderTarget(w, h, {
    type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false,
    wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, generateMipmaps: false,
  });
  return rt;
}

// ───────────────────────────── LUT shaders ─────────────────────────────

const TRANS_FRAG = /* glsl */ `
${ATMO_PARS}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5) / vec2(255.0, 63.0);
  float H = sqrt(max(0.0, uRt * uRt - uRg * uRg));
  float rho = H * uv.y;
  float r = sqrt(rho * rho + uRg * uRg);
  float dmin = uRt - r;
  float dmax = rho + H;
  float d = dmin + uv.x * (dmax - dmin);
  float mu = d <= 0.0 ? 1.0 : (H * H - rho * rho - d * d) / (2.0 * r * d);
  mu = clamp(mu, -1.0, 1.0);
  vec3 o = vec3(0.0, r, 0.0);
  vec3 dir = vec3(sqrt(max(0.0, 1.0 - mu * mu)), mu, 0.0);
  float tEnd = raySphere(o, dir, uRt).y;
  vec3 od = vec3(0.0);
  const int N = 48;
  float dt = tEnd / float(N);
  for (int i = 0; i < N; i++) {
    vec3 p = o + dir * ((float(i) + 0.5) * dt);
    od += atmoExtinction(atmoDensity(length(p) - uRg)) * dt;
  }
  gl_FragColor = vec4(exp(-od), 1.0);
}
`;

// Hillaire 2020 multiple-scattering LUT: second-order luminance with an isotropic phase, summed as a geometric series
const MS_FRAG = /* glsl */ `
${ATMO_PARS}
uniform vec3 uGroundAlbedo;
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5) / 31.0;
  float muS = uv.x * 2.0 - 1.0;
  float r = uRg + 1.0 + uv.y * (uRt - uRg - 2.0);
  vec3 sunDir = vec3(sqrt(max(0.0, 1.0 - muS * muS)), muS, 0.0);
  vec3 o = vec3(0.0, r, 0.0);
  vec3 Lsum = vec3(0.0);
  vec3 fms = vec3(0.0);
  const int SQ = 8;
  const int STEPS = 20;
  float isoPhase = 1.0 / (4.0 * ATMO_PI);
  for (int i = 0; i < SQ; i++)
  for (int j = 0; j < SQ; j++) {
    float u = (float(i) + 0.5) / float(SQ);
    float v = (float(j) + 0.5) / float(SQ);
    float ct = 1.0 - 2.0 * u;
    float st = sqrt(max(0.0, 1.0 - ct * ct));
    float ph = 2.0 * ATMO_PI * v;
    vec3 d = vec3(st * cos(ph), ct, st * sin(ph));
    vec2 tg = raySphere(o, d, uRg);
    bool hitsGround = tg.x <= tg.y && tg.x > 0.0;
    float tEnd = hitsGround ? tg.x : raySphere(o, d, uRt).y;
    float dt = tEnd / float(STEPS);
    vec3 T = vec3(1.0);
    vec3 L = vec3(0.0);
    vec3 F = vec3(0.0);
    for (int k = 0; k < STEPS; k++) {
      vec3 p = o + d * ((float(k) + 0.5) * dt);
      float pr = length(p);
      vec3 dens = atmoDensity(pr - uRg);
      vec3 ext = atmoExtinction(dens);
      vec3 sc = uBetaR * dens.x + uBetaMs * dens.y;
      vec3 Ts = sunTransmittance(pr, dot(p / pr, sunDir));
      vec3 stepT = exp(-ext * dt);
      vec3 S = sc * Ts * isoPhase;
      L += T * (S - S * stepT) / max(ext, vec3(1e-9));
      F += T * (sc - sc * stepT) / max(ext, vec3(1e-9));
      T *= stepT;
    }
    if (hitsGround) {
      vec3 gp = o + d * tEnd;
      vec3 gn = normalize(gp);
      float ndl = max(dot(gn, sunDir), 0.0);
      L += T * sunTransmittance(uRg + 1.0, dot(gn, sunDir)) * ndl * uGroundAlbedo / ATMO_PI;
    }
    Lsum += L;
    fms += F * isoPhase;
  }
  float n = float(SQ * SQ);
  // integral over the sphere of (value · isotropic phase) = mean × 4π × 1/(4π)
  vec3 L2 = Lsum / n;
  vec3 f = fms * 4.0 * ATMO_PI / n;
  gl_FragColor = vec4(L2 / max(vec3(1.0) - f, vec3(0.05)), 1.0);
}
`;

// sky radiance seen from sea level: 16 azimuth slices × 32 view zenith (horizon-dense) × 32 sun zenith
const SKY_FRAG = /* glsl */ `
${ATMO_PARS}
${DUSK_GLSL}
uniform vec3 uGroundAlbedo;
void main() {
  float x = gl_FragCoord.x - 0.5;
  float slice = floor(x / 32.0);
  float xi = x - slice * 32.0;
  float u = xi / 31.0;
  float mu = u < 0.25 ? mix(-0.2, 0.0, u / 0.25) : pow((u - 0.25) / 0.75, 2.0);
  float muS = -0.35 + 1.35 * ((gl_FragCoord.y - 0.5) / 31.0);
  float phi = slice / 15.0 * ATMO_PI;
  vec3 up = vec3(0.0, 1.0, 0.0);
  float r = uRg + 2.0;
  vec3 o = up * r;
  vec3 sunDir = vec3(sqrt(max(0.0, 1.0 - muS * muS)), muS, 0.0);
  float smu = sqrt(max(0.0, 1.0 - mu * mu));
  vec3 d = vec3(smu * cos(phi), mu, smu * sin(phi));
  vec2 tg = raySphere(o, d, uRg);
  bool hitsGround = tg.x <= tg.y && tg.x > 0.0;
  float tEnd = hitsGround ? tg.x : raySphere(o, d, uRt).y;
  vec3 L, T, Lm, Tm;
  atmoIntegrate(o, d, sunDir, 0.0, tEnd, 40, 0.5, 1.0, 1e30, L, T, Lm, Tm);
  ${DUSK_SKY ? 'L *= duskTint(mu, dot(d, sunDir), muS);' : ''}
  if (hitsGround) {
    vec3 gn = normalize(o + d * tEnd);
    float ndl = max(dot(gn, sunDir), 0.0);
    L += T * sunTransmittance(uRg + 1.0, dot(gn, sunDir)) * ndl * uGroundAlbedo / ATMO_PI;
  }
  gl_FragColor = vec4(L, 1.0);
}
`;

// L1 SH projection of the sky (upper hemisphere from the sky LUT, lower hemisphere = lit ground) per sun zenith
const IRR_FRAG = /* glsl */ `
${ATMO_PARS}
${SKY_LOOKUP}
uniform vec3 uGroundAlbedo;
void main() {
  float muS = -0.35 + 1.35 * ((gl_FragCoord.x - 0.5) / 63.0);
  int k = int(gl_FragCoord.y);
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 sunDir = vec3(sqrt(max(0.0, 1.0 - muS * muS)), muS, 0.0);
  vec3 groundL = uGroundAlbedo / ATMO_PI * sunTransmittance(uRg + 1.0, muS) * max(muS, 0.0);
  vec3 acc = vec3(0.0);
  const int NT = 16;
  const int NP = 32;
  for (int i = 0; i < NT; i++)
  for (int j = 0; j < NP; j++) {
    float ct = 1.0 - 2.0 * (float(i) + 0.5) / float(NT);
    float st = sqrt(max(0.0, 1.0 - ct * ct));
    float ph = 2.0 * ATMO_PI * (float(j) + 0.5) / float(NP);
    vec3 d = vec3(st * cos(ph), ct, st * sin(ph));
    vec3 L = ct > -0.02 ? skyRadiance(up, d, sunDir) : groundL;
    float y = k == 0 ? 0.282095 : k == 1 ? 0.488603 * d.y : k == 2 ? 0.488603 * d.z : 0.488603 * d.x;
    acc += L * y;
  }
  // × SKY_FILL: the sky's share of the light on every surface (terrain, buildings, trees, people, cloud ambient) is
  // art-directed down by a third against the sun — at the physical value midday read flat and hazy: faint shadows,
  // a weak sun-to-sky ratio (the sky LUT itself, what the eye sees of the sky, is unchanged)
  gl_FragColor = vec4(acc * 4.0 * ATMO_PI / float(NT * NP) * ${SKY_FILL.toFixed(3)}, 1.0);
}
`;

// ───────────────────────────── model ─────────────────────────────

export class AtmosphereModel {
  readonly uniforms: AtmoUniforms;
  readonly groundAlbedo = new Vector3(0.22, 0.22, 0.22);
  /** atmosphere shell thickness (m), aerial-perspective density for geometry */
  thickness = 600;
  has = false;
  private key = '';
  private dirty = true;
  private trans = lutTarget(256, 64);
  private ms = lutTarget(32, 32);
  private sky = lutTarget(512, 32);
  private irr: WebGLRenderTarget;
  private mats: ShaderMaterial[] = [];
  private transMat: ShaderMaterial;
  private msMat: ShaderMaterial;
  private skyMat: ShaderMaterial;
  private irrMat: ShaderMaterial;
  private unitSun = { value: new Vector3(1, 1, 1) };

  constructor() {
    this.irr = new WebGLRenderTarget(64, 4, {
      type: FloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: NearestFilter, depthBuffer: false,
      generateMipmaps: false,
    });
    this.irr.texture.magFilter = LinearFilter;
    this.uniforms = {
      uRg: { value: 3000 }, uRt: { value: 3600 }, uBetaR: { value: new Vector3() }, uHR: { value: 120 },
      uBetaMs: { value: new Vector3() }, uBetaMe: { value: new Vector3() }, uHM: { value: 30 }, uMieG: { value: 0.8 },
      uBetaO: { value: new Vector3() }, uOzone: { value: new Vector2(180, 120) }, uSunE: { value: new Vector3(8, 8, 8) },
      uHasAtmo: { value: 0 }, uTransLUT: { value: this.trans.texture }, uMsLUT: { value: this.ms.texture },
      uSkyLUT: { value: this.sky.texture }, uIrrSH: { value: this.irr.texture },
    };
    // LUT passes see the same coefficients but a UNIT sun (LUTs are per unit illuminance)
    const lutUniforms = (): Record<string, IUniform> => ({ ...this.uniforms, uSunE: this.unitSun, uGroundAlbedo: { value: this.groundAlbedo } });
    this.transMat = passMaterial(TRANS_FRAG, lutUniforms());
    this.msMat = passMaterial(MS_FRAG, lutUniforms());
    this.skyMat = passMaterial(SKY_FRAG, lutUniforms());
    this.irrMat = passMaterial(IRR_FRAG, lutUniforms());
    this.mats.push(this.transMat, this.msMat, this.skyMat, this.irrMat);
  }

  /** set the air from sim params; LUTs are rebuilt on the next update() only if something changed */
  configure(radius: number, a: AtmosphereParams, kind: string): void {
    const key = [radius, a.pressure, a.dust, a.o2, a.co2, a.methane, a.tint?.join(',') ?? '', kind].join('|');
    if (key === this.key) return;
    this.key = key;
    this.dirty = true;
    const u = this.uniforms;
    const p = Math.max(0, a.pressure);
    this.has = p > 0.002;
    u.uHasAtmo.value = this.has ? 1 : 0;
    const thick = Math.max(160, radius * 0.2);
    this.thickness = thick;
    u.uRg.value = radius;
    u.uRt.value = radius + thick;
    u.uHR.value = thick * RAYLEIGH_H;
    u.uHM.value = thick * 0.1;
    u.uOzone.value.set(thick * 0.32, thick * 0.2);
    // pressure thickens the column sub-linearly in look (very dense air saturates to a milky sky)
    const col = Math.pow(p, 0.85);
    let tr = EARTH_TAU_R.map((t) => t * SKY_DEPTH_SCALE * col);
    if (a.tint) {
      // override the spectral shape: the tint colour scatters most (blood-red skies, green skies)
      const s = a.tint[0] + a.tint[1] + a.tint[2] || 1;
      const total = tr[0] + tr[1] + tr[2];
      const shaped = a.tint.map((c) => (c / s) * total * 1.1);
      tr = tr.map((t, i) => t * 0.15 + shaped[i] * 0.85);
    }
    // methane worlds look teal-cyan; CO2-heavy thin air is pale
    if (a.methane > 0.05) tr = [tr[0] * 0.6, tr[1] * 1.15, tr[2] * 1.05];
    u.uBetaR.value.set(tr[0] / u.uHR.value, tr[1] / u.uHR.value, tr[2] / u.uHR.value);
    const dust = Math.max(0, a.dust);
    // (clear-air aerosol a quarter thinner than Earth's typical 0.01: the milky white veil over every view came mostly
    // from Mie; the sun's glow and sunsets keep plenty)
    const tauM = (0.0075 + dust * 0.6) * SKY_DEPTH_SCALE * Math.min(1.5, Math.max(p, dust > 0.05 ? 0.4 : 0));
    const ms = tauM / u.uHM.value;
    u.uBetaMs.value.set(ms, ms, ms);
    // aerosols absorb toward the blue (sea salt, soot, dust): low suns shine through warm haze; dust far more so
    const absorb = [0.06 + dust * 0.25, 0.16 + dust * 0.55, 0.34 + dust * 1.1];
    u.uBetaMe.value.set(ms * (1 + absorb[0]), ms * (1 + absorb[1]), ms * (1 + absorb[2]));
    u.uMieG.value = 0.78 - dust * 0.12;
    const oz = a.o2 > 0.05 ? 0.7 : 0.1;
    u.uBetaO.value.set(
      (EARTH_TAU_O3[0] * SKY_DEPTH_SCALE * col * oz) / u.uOzone.value.y,
      (EARTH_TAU_O3[1] * SKY_DEPTH_SCALE * col * oz) / u.uOzone.value.y,
      (EARTH_TAU_O3[2] * SKY_DEPTH_SCALE * col * oz) / u.uOzone.value.y,
    );
    const alb = kind === 'desert' ? [0.38, 0.24, 0.16] : kind === 'ice' ? [0.7, 0.75, 0.8] : kind === 'barren' || kind === 'moon' ? [0.18, 0.18, 0.18] : [0.2, 0.22, 0.2];
    this.groundAlbedo.set(alb[0], alb[1], alb[2]);
  }

  /** set the sun illuminance colour at this planet (changes every frame with distance, no LUT rebuild) */
  setSun(r: number, g: number, b: number): void {
    this.uniforms.uSunE.value.set(r, g, b);
  }

  update(renderer: WebGLRenderer, fsq: FullscreenQuad): void {
    if (!this.dirty || !this.has) return;
    this.dirty = false;
    const prev = renderer.getRenderTarget();
    fsq.render(renderer, this.transMat, this.trans);
    fsq.render(renderer, this.msMat, this.ms);
    fsq.render(renderer, this.skyMat, this.sky);
    fsq.render(renderer, this.irrMat, this.irr);
    renderer.setRenderTarget(prev);
  }

  dispose(): void {
    this.trans.dispose(); this.ms.dispose(); this.sky.dispose(); this.irr.dispose();
    for (const m of this.mats) m.dispose();
  }
}

// ───────────────────────────── the clear sky, small ─────────────────────────────

const SKYBUF_FRAG = /* glsl */ `
${ATMO_PARS}
${LOGDEPTH_DECODE}
layout(location = 0) out highp vec4 oL;
layout(location = 1) out highp vec4 oT;
varying vec2 vUv;
uniform mat4 uInvProj;
uniform mat3 uCamRot;
uniform vec3 uPlanetPos;
uniform vec3 uSunDir;
void main() {
  vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, GENESIS_NDC_NEAR, 1.0);
  vec3 d = normalize(uCamRot * normalize(v.xyz / v.w));
  vec3 o = -uPlanetPos;
  vec3 L, T, Lm, Tm;
  atmoIntegrate(o, d, uSunDir, 0.0, max(raySphere(o, d, uRt).y, 0.0), 48, 0.5, 1.0, 1e30, L, T, Lm, Tm);
  oL = vec4(L, 1.0);
  oT = vec4(T, 1.0);
}
`;

// ───────────────────────────── composite pass ─────────────────────────────

const COMPOSITE_FRAG = /* glsl */ `
#include <common>
${ATMO_PARS}
${SKY_LOOKUP}
${LOGDEPTH_DECODE}
${NOISE_GLSL}
${AO_APPLY_GLSL}
${DUSK_GLSL}
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform sampler2D tCloud;
uniform sampler2D tCloudAux;  // per pixel: log2(cloud distance + 1) (< 0: none) — where the cloud's light sits
uniform vec3 uMoonDir;         // moonlit sky at night (world frame); uMoonK = moon / sun illuminance per channel
uniform vec3 uMoonK;
uniform sampler2D tSkyL;         // the clear sky's in-scatter and transmittance, 1/8 size (SKYBUF_FRAG)
uniform sampler2D tSkyT;
uniform float uSkyBuf;
uniform vec3 uNightSky;       // the moonless night sky's own radiance at the camera (0 by day)
uniform float uHasCloud;
uniform sampler2D tExposure;  // the adapted exposure (1x1; post): the airglow band shows only to a night-adapted frame
uniform float uHasExposure;
uniform vec2 uCloudRes;
uniform vec2 uCloudShell;
uniform mat4 uInvProj;
uniform mat3 uCamRot;
uniform float uFar;
uniform vec3 uPlanetPos;
uniform vec3 uSunDir;
uniform int uSteps;
uniform float uApScale;
uniform vec3 uApRamp;   // aerial perspective near scale, and the distances (m) over which it ramps up to uApScale
uniform float uCloudHaze; // share of the air's in-scatter in front of a cloud that is kept (art direction, see below)
uniform vec4 uForest;     // inside a wood: x = canopy density at the camera, y = camera height above the ground (m),
                          // z = canopy height (m); 0 density elsewhere (renderer.ts)

vec3 viewDir(vec2 uv) {
  vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, GENESIS_NDC_NEAR, 1.0);
  return normalize(v.xyz / v.w);
}

float sceneDistance(vec2 uv, vec3 vdir) {
  float dz = texture(tDepth, uv).r;
  if (depthIsSky(dz)) return 1e30;
  return viewZFromLogDepth(dz, uFar) / max(-vdir.z, 1e-4);
}

// joint-bilateral upsample of the low-resolution cloud buffer: a 3×3 Gaussian around the low-res texel under the
// pixel, each tap weighted by its distance and by how close its scene depth is to this pixel's (so cloud never bleeds
// across a mountain's silhouette), with no hard 2×2 cell boundaries: cloud bases against the sky lose their 2 px steps
vec4 cloudSample(vec2 uv, float tScene) {
  // the cloud pass resolves at full resolution (its own depth-aware reconstruction): read the pixel as is
  if (all(lessThan(abs(uCloudRes - vec2(textureSize(tDepth, 0))), vec2(0.5)))) return texelFetch(tCloud, ivec2(gl_FragCoord.xy), 0);
  vec2 p = uv * uCloudRes - 0.5;
  vec2 b = floor(p + 0.5);
  vec2 f = p - b;
  float lz = log2(min(tScene, 1e7) + 1.0);
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++) {
    vec2 o = vec2(float(i), float(j));
    vec2 tuv = (b + o + 0.5) / uCloudRes;
    vec4 c = texture(tCloud, tuv);
    vec3 vd = viewDir(tuv);
    float tz = log2(min(sceneDistance(tuv, vd), 1e7) + 1.0);
    vec2 dd = o - f;
    float wg = exp(-dot(dd, dd) * 1.1);
    float w = wg * exp(-abs(tz - lz) * 4.0) + 1e-5;
    acc += c * w;
    wsum += w;
  }
  return acc / wsum;
}

void main() {
  vec3 scene = texture(tScene, vUv).rgb;
  // a NaN / Inf from upstream (degenerate shading on the horizon) is dropped here rather than smeared by every pass after
  if (any(isnan(scene)) || any(isinf(scene)) || !(dot(scene, scene) < 1e18)) scene = vec3(0.0);
  vec3 vdir = viewDir(vUv);
  vec3 d = normalize(uCamRot * vdir);
  float tScene = sceneDistance(vUv, vdir);
  // contact shadows (GTAO, folded in here: the ambient share of the lit scene, before haze and clouds)
  if (uAoOn > 0.5 && tScene < 1e29) scene *= aoFactor(vUv, tScene * max(-vdir.z, 1e-4));
  vec3 o = -uPlanetPos;
  vec2 ts = raySphere(o, d, uRt);
  vec4 cl = vec4(0.0, 0.0, 0.0, 1.0);
  if (uHasCloud > 0.5) cl = cloudSample(vUv, tScene);
  if (ts.x > ts.y || ts.y < 0.0) {
    gl_FragColor = vec4(scene * cl.a + cl.rgb, 1.0);
    return;
  }
  float t0 = max(ts.x, 0.0);
  bool geo = tScene < ts.y;
  float t1 = min(ts.y, tScene);
  // cloud layer distance (where the cloud buffer's light sits along the ray)
  float tc = 1e30;
  if (cl.a < 0.999) {
    // the cloud pass's own (transmittance-weighted) cloud distance; the mid-shell where it has none
    float la = all(lessThan(abs(uCloudRes - vec2(textureSize(tDepth, 0))), vec2(0.5))) ? texelFetch(tCloudAux, ivec2(gl_FragCoord.xy), 0).x : -1.0;
    if (la > 0.0) tc = exp2(la) - 1.0;
    else {
      float r0 = length(o);
      float mid = 0.5 * (uCloudShell.x + uCloudShell.y);
      vec2 cm = raySphere(o, d, mid);
      if (r0 < mid) tc = cm.y; else tc = cm.x > 0.0 ? cm.x : cm.y;
    }
    tc = clamp(tc, t0, t1);
  }
  float jitter = ign(gl_FragCoord.xy);
  vec3 L, T, Lm, Tm;
  float apS = mix(uApRamp.x, uApScale, smoothstep(uApRamp.y, uApRamp.z, t1 - t0));
${SKY_BUF ? 'if (uSkyBuf > 0.5 && !geo && cl.a >= 0.999) { L = texture(tSkyL, vUv).rgb; T = texture(tSkyT, vUv).rgb; Lm = L; Tm = T; } else' : ''} {
${ATMO_ADAPT ? /* glsl */ `  int steps = uSteps;
  if (geo && length(o) < mix(uRg, uRt, 0.35)) steps = clamp(int(ceil(float(uSteps) * sqrt((t1 - t0) / 2400.0))), 4, uSteps);
  atmoIntegrate(o, d, uSunDir, t0, t1, steps, jitter, geo ? apS : 1.0, tc, L, T, Lm, Tm);` : '  atmoIntegrate(o, d, uSunDir, t0, t1, uSteps, jitter, geo ? apS : 1.0, tc, L, T, Lm, Tm);'}
  }
${DUSK_SKY ? /* glsl */ `  if (!geo && length(o) < uRt) {
    vec3 upD = normalize(o);
    float muG0 = -sqrt(max(0.0, 1.0 - (uRg * uRg) / dot(o, o)));
    vec3 dt = mix(duskTint((dot(upD, d) - muG0) / (1.0 - muG0), dot(d, uSunDir), dot(upD, uSunDir)), vec3(1.0), smoothstep(0.4, 1.0, (length(o) - uRg) / (uRt - uRg)));
    L *= dt; Lm *= dt;
  }
` : ''}  // the moonlit sky (night, from inside the air: the sky LUT seen from the surface, lit from the moon's direction)
  if (!geo && dot(uMoonK, uMoonK) > 0.0) {
    float r0 = length(o);
${SKY_SEAM ? /* glsl */ `    // (the sky LUT is an observer's at sea level: its horizon lies at mu = 0, and below that it holds ground. On a
    // 3 km world the horizon of an eye 20 m up already dips 6.6 degrees, of one at 300 m 24: that strip of sky got no
    // moonlight, a black band over the sea. The dip is taken out of the lookup's elevation.)
    if (r0 < uRt) {
      vec3 upM = o / r0;
      float muG = -sqrt(max(0.0, 1.0 - (uRg * uRg) / (r0 * r0)));
      float muV = dot(upM, d);
      float muL = clamp((muV - muG) / (1.0 - muG), 0.0, 1.0);
      vec3 tang = d - upM * muV;
      vec3 dL = upM * muL + tang * sqrt(max(0.0, 1.0 - muL * muL) / max(dot(tang, tang), 1e-8));
      L += skyRadiance(upM, dL, normalize(uMoonDir)) * uMoonK * (1.0 - smoothstep(0.35, 1.0, (r0 - uRg) / (uRt - uRg)));
    }` : `    if (r0 < uRt) L += skyRadiance(o / r0, d, normalize(uMoonDir)) * uMoonK;`}
  }
${NIGHT_SKY ? /* glsl */ `  // the night sky's own light (airglow, unresolved stars): a deep blue a little brighter toward the horizon, so that
  // hills and roofs stand against it; a moonless sky was the same black as the ground
  if (!geo && dot(uNightSky, uNightSky) > 0.0) {
    float r1 = length(o);
    if (r1 < uRt) {
      float muN = dot(o / r1, d);
      float dip = sqrt(max(0.0, 1.0 - (uRg * uRg) / (r1 * r1)));
      L += uNightSky * (0.55 + 0.9 * exp(-max(muN + dip, 0.0) * 3.2)) * (1.0 - smoothstep(0.3, 1.0, (r1 - uRg) / (uRt - uRg)));
    }
  }
` : ''}  // stars drown in a bright sky (contrast): sky pixels fainter than the in-scattered light fade out (the sun stays)
  // (additive, world-events lane: only where nothing was drawn — a moon or a neighbour world beyond the air has depth
  // and stays, seen through the sky's in-scatter like a daytime moon; it was erased with the stars, leaving only a
  // falling moon's glowing fractures hanging in a blue sky)
  if (!geo && tScene > 1e29) {
    float ls = dot(scene, vec3(0.2126, 0.7152, 0.0722));
    float lsky = dot(L, vec3(0.2126, 0.7152, 0.0722));
    ${NIGHT_SKY ? `// (by contrast with the sky behind them: near the moon and its horizon glow the faint ones go, overhead they stay)
    if (ls < 40.0) scene *= clamp(1.0 - lsky / 0.05, 0.0, 1.0) / (1.0 + (lsky * lsky) / (0.006 * 0.006));` : 'if (ls < 40.0) scene *= clamp(1.0 - lsky / 0.008, 0.0, 1.0);'}
  }
${DUSK_SKY ? /* glsl */ `  // a low sun's disc: seen through the whole air it is a red-gold disc the eye can look at; at the overhead sun's radiance
  // its bloom burnt a wide white blot into every sunset
  if (!geo && dot(scene, vec3(0.2126, 0.7152, 0.0722)) >= 40.0 && length(o) < uRt)
    scene *= mix(1.0, 0.006, (1.0 - smoothstep(0.1, 0.34, dot(normalize(o), uSunDir))) * (1.0 - smoothstep(0.5, 1.0, (length(o) - uRg) / (uRt - uRg))));
` : ''}  vec3 col;
  // The cloud shell sits 2–4 Rayleigh scale heights up this small world's air, so seen from inside it nearly the
  // whole sky's in-scatter lies in front of a cloud (on Earth a cumulus deck is a tenth of a scale height up): the
  // clouds came out milky blue-grey. Only uCloudHaze of that haze is kept in front of cloud (clear sky keeps all of it).
  if (cl.a < 0.999) col = mix(Lm * uCloudHaze, Lm, cl.a) + pow(Tm, vec3(uCloudHaze)) * cl.rgb + cl.a * ((L - Lm) + T * scene);
  else col = L + T * scene;
  // inside a wood: the air between the trunks is hazy with the canopy's own light — dust, pollen and moisture lit by
  // green-filtered skylight and the odd sunbeam. Along the part of the ray that stays under the canopy layer, so far
  // trunks fade into a soft green-grey and the open sky above stays clear.
  if (uForest.x > 0.001) {
    vec3 upC = normalize(o);
    float muV = dot(d, upC);
${SKY_SEAM ? /* glsl */ `    // (the chord of the ray inside the canopy's shell, a sphere at the crowns' height: it was 1e9 under an elevation of
    // 1.15 degrees and 0 above it for an eye over the crowns, a level line across the whole sky)
    vec2 sF = raySphere(o, d, length(o) - uForest.y + uForest.z);
    float path = sF.x <= sF.y ? max(0.0, min(sF.y, geo ? t1 : 1e9) - max(sF.x, t0)) : 0.0;
    // (the crowns are ragged: seen from above, the haze comes in over the first 9 m of depth under their height)
    float rN = sqrt(max(dot(o, o) - pow(min(dot(o, d), 0.0), 2.0), 0.0));
    if (uForest.y > uForest.z) path *= smoothstep(0.0, 9.0, length(o) - uForest.y + uForest.z - rN);
    path = 260.0 * (1.0 - exp(-path / 260.0));
    // (what is seen past several hundred metres is seen over open land or water, not between trunks)
    path *= geo ? mix(1.0, 0.15, smoothstep(250.0, 1000.0, t1 - t0)) : 0.15;` : /* glsl */ `    float tLayer = muV > 0.02 ? max(0.0, uForest.z - uForest.y) / muV : 1e9;
    float path = min(min(geo ? t1 - t0 : 1e9, tLayer), 260.0);`}
    float haze = (1.0 - exp(-path * 0.0095 * uForest.x)) * 0.85;
    vec3 Ein = skyIrradiance(upC, upC, uSunDir);
    vec3 Esun = uSunE * sunTransmittance(length(o), dot(upC, uSunDir)) * max(dot(upC, uSunDir), 0.0);
    vec3 inscat = (Ein * 0.11 * vec3(0.78, 1.0, 0.72) + Esun * 0.012 * (1.0 + 2.0 * phaseMie(dot(d, uSunDir), 0.6))) / ATMO_PI;
    col = mix(col, inscat, haze);
  }
  // AIRGLOW: on the night side the upper air glows faintly (the green line of atomic oxygen, the redder OH and sodium
  // below it) in a thin layer above the cloud deck. Straight down it is far below the starlit ground; edge-on, from
  // orbit, the path through the layer is ~15× longer and it draws the thin green band that outlines a night world
  // against space (as from the ISS). Occluded by the ground and by anything drawn in front of the layer.
  {
    float thickA = uRt - uRg;
    float rA = uRg + 0.74 * thickA, rB = uRg + 0.9 * thickA;
    vec2 sB = raySphere(o, d, rB);
    float a = max(sB.x, t0), b = min(sB.y, t1);
    if (b > a) {
      vec2 sA = raySphere(o, d, rA);
      float inner = sA.x <= sA.y ? max(0.0, min(sA.y, b) - max(sA.x, a)) : 0.0;
      float path = (b - a) - inner;
      vec3 pm = o + d * (0.5 * (a + b));
      float nightG = smoothstep(0.1, -0.14, dot(normalize(pm), uSunDir));
      // (tied to the star's light at the world, so the band keeps its place against the night exposure everywhere)
      float sunL = dot(uSunE, vec3(0.2126, 0.7152, 0.0722));
      // (a thin line, as from the ISS: at 2.2e-6 it drew a broad neon-green halo round the night limb)
      // (fix-render r3 #9: as faint as starlight — seen only by an eye adapted to the night side. Where a sunlit limb or
      // the day side sets the exposure (orbit by day ~0.9, a limb view ~1.4) it is below sight: a thin green ring on the
      // night limb of every day-lit orbit view read as a rendering fault. It shows where the frame is exposed for the
      // night (the god's view at night, exposure ~3.5-16))
      float eyeK = uHasExposure > 0.5 ? smoothstep(1.5, 4.0, texture(tExposure, vec2(0.5)).r) : 1.0;
      ${NIGHT_SKY ? /* glsl */ `// (from under it a faint veil the eye sees as grey-blue: it dyed every night sky bottle green)
      vec3 agC = mix(vec3(0.15, 0.22, 0.3), vec3(0.38, 1.0, 0.55), smoothstep(uRg + 0.5 * thickA, rA, length(o)));` : 'const vec3 agC = vec3(0.38, 1.0, 0.55);'}
      col += agC * (1.4e-6 * path * nightG * sunL * eyeK);
    }
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const ATMO_KEYS = ['uRg', 'uRt', 'uBetaR', 'uHR', 'uBetaMs', 'uBetaMe', 'uHM', 'uMieG', 'uBetaO', 'uOzone', 'uSunE', 'uHasAtmo', 'uTransLUT', 'uMsLUT'];

export class AtmospherePass {
  readonly material: ShaderMaterial;
  private skyMat: ShaderMaterial | null = null;
  private skyRT: WebGLRenderTarget | null = null;

  /**
   * after bind() and the camera uniforms: march the clear sky small, if the eye is inside this air (`r0` its distance from
   * the centre); from outside the limb is too sharp for it and the composite marches as before
   */
  sky(r: WebGLRenderer, fsq: FullscreenQuad, w: number, h: number, r0: number): void {
    const u = this.material.uniforms;
    const rg = u.uRg.value as number, rt = u.uRt.value as number;
    const on = SKY_BUF && r0 < rg + (rt - rg) * 0.6;
    u.uSkyBuf.value = on ? 1 : 0;
    if (!on) return;
    const sw = Math.max(16, Math.ceil(w / SKY_BUF_DIV)), sh = Math.max(16, Math.ceil(h / SKY_BUF_DIV));
    if (!this.skyRT) {
      this.skyRT = new WebGLRenderTarget(sw, sh, { count: 2, type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false });
      this.skyRT.textures[0].name = 'skyL'; this.skyRT.textures[1].name = 'skyT';
      this.skyMat = passMaterial(SKYBUF_FRAG, { uInvProj: u.uInvProj, uCamRot: u.uCamRot, uPlanetPos: u.uPlanetPos, uSunDir: u.uSunDir });
      this.skyMat.glslVersion = GLSL3;
    } else this.skyRT.setSize(sw, sh);
    const s = this.skyMat!.uniforms;
    for (const k of ATMO_KEYS) s[k] = u[k];
    fsq.render(r, this.skyMat!, this.skyRT);
    u.tSkyL.value = this.skyRT.textures[0];
    u.tSkyT.value = this.skyRT.textures[1];
  }

  constructor() {
    this.material = passMaterial(COMPOSITE_FRAG, {
      tScene: { value: null }, tDepth: { value: null }, tCloud: { value: null }, tCloudAux: { value: null }, uHasCloud: { value: 0 },
      tExposure: { value: null }, uHasExposure: { value: 0 },
      tAO: { value: null }, uAoRes: { value: new Vector2(1, 1) }, uAoStrength: { value: 0 }, uAoOn: { value: 0 },
      uMoonDir: { value: new Vector3(0, 1, 0) }, uMoonK: { value: new Vector3() }, uNightSky: { value: new Vector3() }, tSkyL: { value: null }, tSkyT: { value: null }, uSkyBuf: { value: 0 },
      uCloudRes: { value: new Vector2(1, 1) }, uCloudShell: { value: new Vector2(3180, 3420) },
      uInvProj: { value: new Matrix4() }, uCamRot: { value: new Matrix3() }, uFar: { value: 2e7 },
      uPlanetPos: { value: new Vector3() }, uSunDir: { value: new Vector3(1, 0, 0) }, uSteps: { value: 16 },
      uApScale: { value: 0.15 }, uApRamp: { value: new Vector3(0.15, 300, 2000) }, uCloudHaze: { value: 1 },
      uForest: { value: new Vector4(0, 0, 18, 0) },
      // per-planet atmosphere uniforms are swapped in by bind()
      uRg: { value: 0 }, uRt: { value: 0 }, uBetaR: { value: new Vector3() }, uHR: { value: 1 }, uBetaMs: { value: new Vector3() },
      uBetaMe: { value: new Vector3() }, uHM: { value: 1 }, uMieG: { value: 0.8 }, uBetaO: { value: new Vector3() },
      uOzone: { value: new Vector2(1, 1) }, uSunE: { value: new Vector3() }, uHasAtmo: { value: 1 },
      uTransLUT: { value: null }, uMsLUT: { value: null }, uSkyLUT: { value: null }, uIrrSH: { value: null },
    });
  }

  /** point this pass at one planet's atmosphere (copies the shared uniform objects' values) */
  bind(model: AtmosphereModel): void {
    const u = this.material.uniforms;
    const m = model.uniforms as unknown as Record<string, IUniform>;
    for (const k of ['uRg', 'uRt', 'uBetaR', 'uHR', 'uBetaMs', 'uBetaMe', 'uHM', 'uMieG', 'uBetaO', 'uOzone', 'uSunE', 'uHasAtmo', 'uTransLUT', 'uMsLUT', 'uSkyLUT', 'uIrrSH']) {
      u[k] = m[k];
    }
  }
}
