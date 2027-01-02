// GENESIS — an airless world seen from space (stage 1, 2027-01-02): `?moonmap=0` = as before.
//
// The opening's first picture is the barren world from ~8 km up. The sim's ground is a 56 m lattice: from there every
// crater was a soft thumb print a few pixels wide, nothing stood between 70 m craters and the grain, and the relief
// (+-180 m on a 3 km world, thirty times the Moon's) drew an angular outline. Here the world's impact history is drawn
// once into a cube map, in the order the craters fell: the SIM'S OWN craters (its generator's random stream replayed:
// same places, same sizes, checked against the ground before use) with crisp rims, terraced walls and flat floors, and
// between them thousands the lattice cannot hold, N(>r) ~ r^-1.75 down to 24 m (craterField in terrainmat.ts goes on below).
//   map (RGBA16F cube): slope east, slope north, height (m), brightness factor (fresh walls, haloes, rays).
// The terrain shader reads it once a texel (the tile cache keeps the result) and takes it over from the real ground with
// the distance: nothing of it is left 1,200 m from the eye, all of it at 4,500 m. Only the primary world, only while it
// has no air: with the first breath the map is let go and the ground is shaded as ever.

import {
  BufferGeometry, CustomBlending, AddEquation, Float32BufferAttribute, GLSL3, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter,
  LinearMipmapLinearFilter, Mesh, NoBlending, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, RGBAFormat, RGFormat, ShaderMaterial,
  Color, Vector3, Vector4, WebGLCubeRenderTarget, type IUniform, type WebGLRenderer,
} from 'three';
import { Rng } from '../../sim/core/rng.ts';
import { randomDir } from '../../sim/world/gen.ts';
import type { IcoGrid } from '../../sim/grid/icogrid.ts';
import { NOISE_GLSL } from '../shaders/noise.glsl.ts';
import { perfSwitch } from '../perfswitch.ts';

export const MOONMAP = perfSwitch('moonmap');

/** data/planetkinds.json relief.craters, relief.craterMax of the cratered kinds (tests/fps-land-moonmap.test.ts holds them equal) */
export const IMPACTS: Record<string, [number, number]> = { barren: [16, 0.3], moon: [22, 0.34] };
/** the smallest crater of the map (m) and the share of ground each size range (x e) covers */
const R_MIN = 24, COVER = 0.3;
/** instance: direction, radius (m) | level of the ground it fell on (m), age 0 old .. 1 young, random, sim's own */
const STRIDE = 8;

export interface Impacts { data: Float32Array; count: number; /** the sim's craters were found in the ground */ own: boolean; rays: Vector4[]; mean: number }

/** the sim generator's craters in their order (world/planet.ts generateRelief 2): x y z radius(rad) each */
export function replayImpacts(seed: number, kind: string, grid: IcoGrid): Float32Array | null {
  const K = IMPACTS[kind];
  if (!K) return null;
  const n = Math.round((K[0] * grid.count) / 1000), rng = new Rng(seed ^ 0x9e11ef), d = [0, 0, 0], out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    randomDir(rng, d);
    out.set([d[0], d[1], d[2], K[1] * Math.pow(rng.float(), 2.6) + grid.meanEdgeAngle * 1.3], i * 4);
  }
  return out;
}

const _cc = new Color();
const _e = new Vector3(), _n = new Vector3(), _u = new Vector3(), _p = new Vector3();
/** how deep the ground lies inside a crater against its rim, in parts of the depth the sim dug (1: untouched) */
export function craterInGround(list: Float32Array, i: number, grid: IcoGrid, surface: ArrayLike<number>, radius: number): number {
  const o = i * 4, a = list[o + 3], D = 2 * a * radius;
  _u.set(list[o], list[o + 1], list[o + 2]);
  _e.set(Math.abs(_u.y) < 0.9 ? 0 : 1, Math.abs(_u.y) < 0.9 ? 1 : 0, 0).cross(_u).normalize(); _n.crossVectors(_u, _e);
  const ring = (r: number): number => {
    let s = 0;
    for (let k = 0; k < 12; k++) {
      _p.copy(_u).addScaledVector(_e, Math.tan(r) * Math.cos(k * Math.PI / 6)).addScaledVector(_n, Math.tan(r) * Math.sin(k * Math.PI / 6)).normalize();
      s += surface[grid.nearestCell(_p.x, _p.y, _p.z)];
    }
    return s / 12;
  };
  const depth = D * (D < 400 ? 0.1 : 0.1 * Math.pow(400 / D, 0.45)) * 0.95 * 1.28;
  return (ring(a) - ring(a * 0.35)) / depth;
}

const sst = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** depth (m) and rim height (m) of a crater: the GLSL below says the same */
function craterDepth(r: number, age: number): number { return 2 * r * (r < 200 ? 1 : Math.pow(200 / r, 0.85)) * (0.07 + 0.085 * age); }
/** [premultiplied height, cover] at t radii from the centre, as the splat shader draws it */
function profile(r: number, level: number, age: number, t: number): [number, number] {
  const D = craterDepth(r, age), H = 0.26 * D, cx = sst(150, 400, r);
  if (t >= 1) return [H * (Math.pow(t, -3.2) - 0.05), 0];
  const a = 1 - sst(0.72, 1, t), bowl = (1 - cx) * t * t + cx * sst(0.5, 1, t);
  return [level * a + (bowl * (D + H) - D), a];
}

/** the whole impact history of a world, oldest first */
export function makeImpacts(seed: number, kind: string, grid: IcoGrid, radius: number, surface: ArrayLike<number>, ash: ArrayLike<number> | null): Impacts {
  let mean = 0;
  for (let c = 0; c < grid.count; c++) mean += surface[c] / grid.count;
  const sim = replayImpacts(seed, kind, grid);
  let own = false;
  const list: { x: number; y: number; z: number; r: number; t: number; own: number }[] = [];
  if (sim) {
    const n = sim.length / 4, last = Math.min(60, n);
    let s = 0;
    for (let i = n - last; i < n; i++) s += Math.min(1.5, craterInGround(sim, i, grid, surface, radius));
    own = s / last > 0.35;
    // (one the later impacts, the lava plains or the god have levelled is left out)
    if (own) for (let i = 0; i < n; i++) if (craterInGround(sim, i, grid, surface, radius) > 0.22) list.push({ x: sim[i * 4], y: sim[i * 4 + 1], z: sim[i * 4 + 2], r: sim[i * 4 + 3] * radius, t: i / n, own: 1 });
  }
  const rng = new Rng((seed ^ 0x51ab7e5) >>> 0), d = [0, 0, 0], rMax = own ? 170 : radius * 0.13;
  const A = 4 * Math.PI * radius * radius, n = Math.min(24000, Math.round((COVER * A) / (Math.PI * R_MIN * R_MIN)));
  for (let i = 0; i < n; i++) {
    randomDir(rng, d);
    const r = R_MIN * Math.pow(Math.max(rng.float(), 1e-9), -1 / 1.75), t = rng.float();
    if (r > rMax) continue;
    // the lava plains drowned what was there before them
    if (ash && t < 0.72 && ash[grid.nearestCell(d[0], d[1], d[2])] > 0.03) continue;
    list.push({ x: d[0], y: d[1], z: d[2], r, t, own: 0 });
  }
  list.sort((a, b) => a.t - b.t);
  // the level each one fell on: the earlier, larger ones under its middle, in their order (as the GPU lays them)
  const data = new Float32Array(list.length * STRIDE), bins = new Map<number, number[]>(), S = 320;
  const key = (x: number, y: number, z: number): number => (Math.floor(x / S) + 64) * 16384 + (Math.floor(y / S) + 64) * 128 + Math.floor(z / S) + 64;
  const rays: { v: Vector4; s: number }[] = [];
  const binS = Math.max(1, radius / 18000);
  list.forEach((c, i) => {
    const px = c.x * radius / binS, py = c.y * radius / binS, pz = c.z * radius / binS, age = Math.min(1, Math.max(0, 0.15 + 0.85 * Math.pow(c.t, 2.2)));
    let h = 0;
    for (const j of bins.get(key(px, py, pz)) ?? []) {
      const b = j * STRIDE, rb = data[b + 3];
      if (rb < c.r * 1.2) continue;
      const t = Math.acos(Math.min(1, data[b] * c.x + data[b + 1] * c.y + data[b + 2] * c.z)) * radius / rb;
      if (t > 1.8) continue;
      const [p, a] = profile(rb, data[b + 4], data[b + 5], t);
      h = h * (1 - a) + p;
    }
    data.set([c.x, c.y, c.z, c.r, h, age, rng.float(), c.own], i * STRIDE);
    if (c.r > 60) {
      const e = (c.r * 1.8) / binS, seen = new Set<number>(), m = Math.ceil((2 * e) / S) + 1;
      for (let ix = 0; ix <= m; ix++) for (let iy = 0; iy <= m; iy++) for (let iz = 0; iz <= m; iz++) {
        const k = key(px - e + (2 * e * ix) / m, py - e + (2 * e * iy) / m, pz - e + (2 * e * iz) / m);
        if (seen.has(k)) continue;
        seen.add(k);
        const q = bins.get(k); if (q) q.push(i); else bins.set(k, [i]);
      }
    }
    // the youngest good-sized ones throw rays
    if (c.t > 0.9 && c.r > 65 && c.r < 330) rays.push({ v: new Vector4(c.x, c.y, c.z, c.r), s: c.t + 0.1 * rng.float() });
  });
  rays.sort((a, b) => b.s - a.s);
  // (well apart: two systems over each other are a white blot)
  const pick: Vector4[] = [];
  for (const q of rays) if (pick.length < RAYS && pick.every((p) => p.x * q.v.x + p.y * q.v.y + p.z * q.v.z < 0.72)) pick.push(q.v);
  return { data, count: list.length, own, rays: pick, mean };
}
const RAYS = 12;

/** GL's cube faces: the direction of a texel is major + s x + t y */
const FACES: [number[], number[], number[]][] = [
  [[0, 0, -1], [0, -1, 0], [1, 0, 0]], [[0, 0, 1], [0, -1, 0], [-1, 0, 0]], [[1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[1, 0, 0], [0, 0, -1], [0, -1, 0]], [[1, 0, 0], [0, -1, 0], [0, 0, 1]], [[-1, 0, 0], [0, -1, 0], [0, 0, -1]],
];

const SPLAT_VERT = /* glsl */ `
in vec3 position;
in vec4 aI;
in vec4 aJ;
uniform vec3 uS, uT, uM;
uniform float uRad;
out vec3 vP;
flat out vec4 vI;
flat out vec4 vJ;
void main() {
  vec3 e1 = normalize(cross(abs(aI.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), aI.xyz)), e2 = cross(aI.xyz, e1);
  vP = aI.xyz + (e1 * position.x + e2 * position.y) * tan(min(2.4 * aI.w / uRad, 1.1));
  vI = aI; vJ = aJ;
  gl_Position = vec4(dot(vP, uS), dot(vP, uT), 0.0, dot(vP, uM));
}`;
const SPLAT_FRAG = /* glsl */ `
precision highp float;
${NOISE_GLSL}
in vec3 vP;
flat in vec4 vI;
flat in vec4 vJ;
uniform float uRad;
out vec4 o;
void main() {
  vec3 d = normalize(vP), dv = d - vI.xyz;
  float r = vI.w, age = vJ.y;
  // no crater is a compass circle: the rim wanders by a few hundredths, the larger the more (slumps and older scars)
  float cx = smoothstep(150.0, 400.0, r);
  float wob = snoise(d * uRad / (r * 0.9) + vJ.z * 40.0) * 0.045 + snoise(d * uRad / (r * 0.3) + vJ.z * 90.0) * (0.012 + 0.02 * cx);
  float t = 2.0 * asin(min(1.0, 0.5 * length(dv))) * uRad / r * (1.0 + wob);
  if (t > 2.4) discard;
  float D = 2.0 * r * (r < 200.0 ? 1.0 : pow(200.0 / r, 0.85)) * (0.07 + 0.085 * age), H = 0.26 * D;
  float h, a, f;
  float young = smoothstep(0.72, 0.97, age);
  if (t < 1.0) {
    a = 1.0 - smoothstep(0.72, 1.0, t);
    float ter = smoothstep(0.5, 1.0, t);
    // large ones: a flat floor, walls slumped into terraces, a central peak
    float tq = ter * 2.0 + 0.35 * snoise(d * uRad / (r * 0.35) + vJ.z * 23.0);
    ter = mix(ter, (floor(tq) + smoothstep(0.3, 1.0, fract(tq))) / 2.0, 0.34 * smoothstep(250.0, 500.0, r) * smoothstep(0.03, 0.25, ter) * (1.0 - smoothstep(0.75, 0.95, ter)) * smoothstep(-0.5, 0.4, snoise(d * uRad / (r * 0.6) + vJ.z * 71.0)));
    float bowl = mix(t * t, ter, cx);
    h = vJ.x * a + bowl * (D + H) - D;
    float pk = max(0.0, 1.0 - t * (1.0 + 0.5 * wob * 20.0) / 0.17);
    h += D * 0.42 * pk * smoothstep(260.0, 420.0, r);
    h += snoise(d * uRad / 55.0) * 2.2 * cx * (1.0 - smoothstep(0.4, 0.6, t));
    f = young * mix(0.35, 1.0, smoothstep(0.3, 0.9, t));
  } else {
    float k = 1.0 - smoothstep(1.7, 2.4, t);
    // the thrown blanket: radial ridges on it, older small scars half buried under it
    float rg = snoise(normalize(dv) * 7.0 + vJ.z * 17.0) * smoothstep(1.02, 1.25, t);
    h = H * (pow(t, -3.2) - 0.05) * (1.0 + 0.35 * rg) * k;
    a = 0.55 * (1.0 - smoothstep(1.0, 1.7, t)) * smoothstep(0.3, 0.8, age) * smoothstep(1.0, 1.06, t);
    h += vJ.x * a;
    f = young * (0.9 * exp(-(t - 1.0) * 2.6)) * k * (1.0 + 0.4 * rg);
    // (the halo is laid over what is there)
    o = vec4(h, f, 0.0, a);
    return;
  }
  o = vec4(h, f * a + f * (1.0 - a) * 0.8, 0.0, a);
}`;

const MAP_VERT = /* glsl */ `
in vec3 position;
uniform vec3 uS, uT, uM;
out vec3 vP;
void main() { vP = uM + uS * position.x + uT * position.y; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const MAP_FRAG = /* glsl */ `
precision highp float;
precision highp samplerCube;
${NOISE_GLSL}
in vec3 vP;
uniform samplerCube tH;
uniform float uRad, uStep;
uniform vec4 uRay[${RAYS}];
out vec4 o;
void main() {
  vec3 up = normalize(vP);
  vec3 e1 = cross(vec3(0.0, 1.0, 0.0), up);
  float pole = length(e1);
  e1 = pole > 1e-5 ? e1 / pole : vec3(1.0, 0.0, 0.0);
  vec3 e2 = cross(up, e1);
  float s = uStep / uRad;
  vec2 c = textureLod(tH, up, 0.0).rg;
  vec2 g = vec2(textureLod(tH, up + e1 * s, 0.0).r - textureLod(tH, up - e1 * s, 0.0).r, textureLod(tH, up + e2 * s, 0.0).r - textureLod(tH, up - e2 * s, 0.0).r) / (2.0 * uStep);
  // (the compass has no east at the two poles)
  g *= smoothstep(0.004, 0.02, pole);
  vec3 P = up * uRad;
  // rays: thin streaks out of the youngest craters, to a dozen radii and more, broken and braided, none of them straight
  float ray = 0.0;
  for (int i = 0; i < ${RAYS}; i++) {
    vec4 q = uRay[i];
    if (q.w <= 0.0) continue;
    float ca = dot(up, q.xyz);
    if (ca < 0.2) continue;
    float t = acos(min(ca, 1.0)) * uRad / q.w, far = 12.0 + 9.0 * fract(q.x * 91.7);
    if (t < 0.9 || t > far) continue;
    vec3 a = up - q.xyz * ca; a /= max(length(a), 1e-5);
    vec3 b = a + 0.05 * vec3(snoise(P / (q.w * 2.2)), snoise(P / (q.w * 2.2) + 9.0), 0.0);
    float st = pow(max(0.0, 0.5 + 0.5 * snoise(b * 5.3 + q.z * 31.0)), 5.0) * 1.9 + pow(max(0.0, 0.5 + 0.5 * snoise(b * 14.0 + q.z * 57.0)), 6.0) * 1.6;
    float fade = (1.0 - smoothstep(far * 0.35, far, t)) * pow(t, -0.4);
    ray += 2.4 * st * fade * (0.65 + 0.5 * snoise(P / (q.w * 0.55) + 4.0)) + 0.9 * exp(-(t - 0.9) * 1.5);
  }
  // the old dust: large soft provinces, mottled by what smaller impacts turned over
  float tone = 0.76 + 0.13 * snoise(P / 900.0) + 0.09 * snoise(P / 260.0 + 7.0) + 0.06 * snoise(P / 90.0 + 3.0) + 0.05 * snoise(P / 34.0);
  // steep walls shed their dust
  tone *= 1.0 + 0.22 * smoothstep(0.18, 0.5, length(g));
  o = vec4(g, c.r, tone * (1.0 + 0.75 * clamp(c.g, 0.0, 1.0) + 1.7 * (1.0 - exp(-max(ray, 0.0)))));
}`;

/** One world's map. The owner (planetview.ts) makes it when the world is the primary one and airless, and drops it. */
export class AirlessMap {
  target: WebGLCubeRenderTarget | null = null;
  readonly impacts: Impacts;
  /** metres a texel at a face's middle */
  texel = 1;
  private size = 0;
  private radius: number;

  constructor(seed: number, kind: string, grid: IcoGrid, radius: number, surface: ArrayLike<number>, ash: ArrayLike<number> | null) {
    this.radius = radius;
    this.impacts = makeImpacts(seed, kind, grid, radius, surface, ash);
  }

  /** draw it (again when the picture has outgrown it): true when the map is new */
  update(r: WebGLRenderer, renderH: number): boolean {
    const size = renderH > 620 ? 1024 : 512;
    if (this.target && this.size >= size) return false;
    this.target?.dispose();
    this.size = size;
    this.texel = (2 * this.radius) / size;
    const H = new WebGLCubeRenderTarget(size, { type: HalfFloatType, format: RGFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false });
    const out = new WebGLCubeRenderTarget(size, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false });
    out.texture.name = 'airless';
    const I = this.impacts;
    const ig = new InstancedBufferGeometry();
    ig.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    ig.setIndex([0, 1, 2, 0, 2, 3]);
    const a = new Float32Array(I.count * 4), b = new Float32Array(I.count * 4);
    for (let i = 0; i < I.count; i++) { a.set(I.data.subarray(i * STRIDE, i * STRIDE + 4), i * 4); b.set(I.data.subarray(i * STRIDE + 4, i * STRIDE + 8), i * 4); }
    ig.setAttribute('aI', new InstancedBufferAttribute(a, 4)); ig.setAttribute('aJ', new InstancedBufferAttribute(b, 4));
    ig.instanceCount = I.count;
    const face = (): Record<string, IUniform> => ({ uS: { value: new Vector3() }, uT: { value: new Vector3() }, uM: { value: new Vector3() }, uRad: { value: this.radius } });
    const base = { glslVersion: GLSL3, depthTest: false, depthWrite: false, toneMapped: false } as const;
    const splat = new ShaderMaterial({ ...base, vertexShader: SPLAT_VERT.replace('in vec3 position;', ''), fragmentShader: SPLAT_FRAG, uniforms: face(), side: 2, transparent: true,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
    const map = new ShaderMaterial({ ...base, vertexShader: MAP_VERT.replace('in vec3 position;', ''), fragmentShader: MAP_FRAG, blending: NoBlending,
      uniforms: { ...face(), tH: { value: H.texture }, uStep: { value: this.texel * 0.8 }, uRay: { value: Array.from({ length: RAYS }, (_, i) => I.rays[i] ?? new Vector4()) } } });
    const fg = new BufferGeometry();
    fg.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const ms = new Mesh(ig, splat), mm = new Mesh(fg, map);
    ms.frustumCulled = false; mm.frustumCulled = false;
    const prev = r.getRenderTarget(), prevFace = r.getActiveCubeFace(), ac = r.autoClear, ca = r.getClearAlpha(), cc = r.getClearColor(_cc);
    r.autoClear = false;
    r.setClearColor(0x000000, 0);
    const pass = (m: Mesh, t: WebGLCubeRenderTarget, clear: boolean): void => {
      const u = (m.material as ShaderMaterial).uniforms;
      for (let f = 0; f < 6; f++) {
        (u.uS.value as Vector3).fromArray(FACES[f][0]); (u.uT.value as Vector3).fromArray(FACES[f][1]); (u.uM.value as Vector3).fromArray(FACES[f][2]);
        if (t === out && f === 5) { out.texture.generateMipmaps = true; }
        r.setRenderTarget(t, f);
        if (clear) r.clear(true, false, false);
        r.render(m, cam);
      }
    };
    pass(ms, H, true);
    pass(mm, out, false);
    r.setRenderTarget(prev, prevFace);
    r.autoClear = ac;
    r.setClearColor(cc, ca);
    H.dispose(); splat.dispose(); map.dispose(); ig.dispose(); fg.dispose();
    this.target = out;
    return true;
  }

  dispose(): void { this.target?.dispose(); this.target = null; }
}

/** terrain fragment: the map lies where a world with air has its cloud cover (the two never meet; the shader is at 16 textures) */
export const AIRLESS_PARS = MOONMAP ? /* glsl */ `
uniform vec4 uAirless;    // share of the far picture (0: off), texel (m), planet-light on the night side (irradiance), 0
float airlessFar(float camDist) { return uAirless.x * smoothstep(1200.0, 4500.0, camDist); }
` : '';
/** evalTerrain: the far picture over the ground's own */
export const AIRLESS_SURFACE = MOONMAP ? /* glsl */ `
  if (airless && uAirless.x > 0.0) {
    float fk = airlessFar(camDist) * (1.0 - smoothstep(0.02, 0.2, max(max(snow, ice), max(max(lava, road), vegTotal)))) * (1.0 - smoothstep(-0.2, 0.2, uw));
    if (fk > 0.002) {
      vec4 am = textureLod(uCloudCov, up, log2(max(fw * 0.5 / uAirless.y, 1.0)));
      vec3 ae = cross(vec3(0.0, 1.0, 0.0), up);
      ae = normalize(ae + vec3(1e-6, 0.0, 0.0));
      // the ground's own slope gives way by most: its craters are in the map, crisp
      s.microG = mix(s.microG, ae * am.x + cross(up, ae) * am.y + (Nb - up) * 0.72, fk);
      // grain: what a pixel can hold, whatever its size (two octaves cross-faded by the footprint)
      float go = log2(max(fw, 0.5) * 2.6), gf = fract(go), gs = exp2(-floor(go));
      float grain = mix(snoise(P * gs), snoise(P * gs * 0.5), gf);
      float mare = smoothstep(0.015, 0.16, ash + 0.02 * m1);
      vec3 ac2 = mix(uRegolith, uRegolith * vec3(0.44, 0.44, 0.47), mare) * am.w * (1.0 + 0.05 * grain);
      col = mix(col, ac2, fk);
      s.microG += fk * 0.05 * grain * ae;
      bump *= 1.0 - fk; macro *= 1.0 - fk;
      ao = mix(ao, 1.0, fk);
    }
  }
` : '';
/** lighting: what the map's craters throw at a low sun, over hundreds of metres near the terminator */
export const AIRLESS_SHADOW = MOONMAP ? /* glsl */ `
    if (uAirless.x > 0.0 && muS > -0.08 && muS < 0.5) {
      // (right at the limb a pixel spans whole craters: one height says nothing there)
      float fk = airlessFar(length(vViewPosition)) * (1.0 - smoothstep(0.34, 0.5, muS)) * smoothstep(0.05, 0.2, dot(upB, normalize(transpose(uBodyToView) * vViewPosition)));
      if (fk > 0.01) {
        float lod = log2(max(length(fwidth(Pb)) * 0.5 / uAirless.y, 1.0));
        float h0 = textureLod(uCloudCov, upB, lod).z + 1.0;
        vec3 sT = normalize(uSunDirBody - upB * muS);
        float te = muS / sqrt(1.0 - muS * muS), occ = 0.0, st = 16.0 * (0.8 + 0.5 * gn_hash12(gl_FragCoord.xy));
        for (int i = 0; i < 11; i++) {
          float h = textureLod(uCloudCov, normalize(upB * uRadius + sT * st), lod + st * 0.0012).z;
          occ = max(occ, (h - h0 - st * te - st * st / (2.0 * uRadius)) / (1.5 + 0.02 * st + 0.1 * tFw));
          st *= 1.5;
        }
        sunCol *= 1.0 - fk * clamp(occ, 0.0, 1.0);
      }
    }
` : '';
/** ambient: a neighbour world's light on the night side, from one side, so its craters just show */
export const AIRLESS_NIGHT = MOONMAP ? /* glsl */ `
    if (uAirless.z > 0.0) {
      vec3 pl = normalize(vec3(0.0, 0.55, 0.0) - uSunDirBody * 0.8 + cross(uSunDirBody, vec3(0.0, 1.0, 0.0)) * 0.45);
      skyE += vec3(0.8, 0.9, 1.1) * (uAirless.z * (0.12 + 0.88 * max(dot(nB, pl), 0.0)) * smoothstep(0.1, -0.15, dot(upB, uSunDirBody)));
    }
` : '';
/** terrain and shadow-caster vertex: from orbit the relief is drawn flatter about the mean ground (x: by how much, y: that radius) */
export const AIRLESS_VERT_PARS = MOONMAP ? 'uniform vec2 uAirlessV;' : '';
export const AIRLESS_VERT = MOONMAP ? /* glsl */ `
  if (uAirlessV.x > 0.0) tPos *= 1.0 - uAirlessV.x * (1.0 - uAirlessV.y / length(tPos));
` : '';
