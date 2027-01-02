// GENESIS — animals on a planet (CONTRACT.md §15.6 "Animals"): the sim's animal MoverBlock drawn with the body
// generator and the animated body material (render/gen/bodygen.ts, render/life/bodymat.ts).
//
//   * Quadrupeds by form (deer with antlers on the stags, horses with manes, cattle, bison with humps, bears, wolves
//     and dogs, boars and pigs with tusks, goats with curled horns, woolly sheep, hares, lizards), birds (songbirds,
//     gulls, vultures that flap-flap-glide; chickens that peck), fish, whales (pitching flukes), rays, hive crawlers.
//   * A fish SHOAL and a locust SWARM are one mover in the sim: they are expanded here into a churning school of a few
//     dozen fish under the water, and a cloud of hundreds of whirring locusts.
//   * Height: on the ground (+ the mover's altitude: flyers), or in the water for swimmers (altitude < 0 is depth
//     below the water surface). Coat colours from the content palettes, varied per animal; cadence by size.

import type { IUniform, Vector3 } from 'three';
import type { PlanetView } from '../../client/worldview.ts';
import type { MoverBlock } from '../../sim/types.ts';
import { AnimState, AnimalFlag } from '../../sim/types.ts';
import { groundHeight } from '../../sim/grid/surface.ts';
import { hashFloat } from '../../sim/core/rng.ts';
import { animalAt, type AnimalLook } from './catalog.ts';
import {
  BIRD_RIG, DUCK_RIG, FISH_RIG, HEX_RIG, INSECT_RIG, PLAN, RAY_RIG, SEAL_RIG, STILL_RIG, birdMesh, fishMesh, hexMesh, insectMesh, quadMesh, quadRig,
  quadSpecFor, rayMesh, sealMesh, shellMesh, skepMesh, type BodyMesh, type Rig,
} from '../gen/bodygen.ts';
import { animalBody, hasAnimal, loadAnimalPack, wayOf } from '../gen/animalmesh.ts';
import { coatOf } from './animalcoats.ts';
import type { BodyMaterialOpts } from './bodymat.ts';
import { BodyBuckets, bodyMatrix, type BodyBucket } from './bodies.ts';

const _mat = new Float32Array(16);
const _a = new Float32Array(3), _b = new Float32Array(3), _c = new Float32Array(3);

/** per animal: animation blend, cached ground / water, and the same decaying-offset motion smoothing as crowds.ts */
interface Track { anim: number; prev: number; at: number; gx: number; gy: number; gz: number; ground: number; water: number; sx: number; sy: number; sz: number; ox: number; oy: number; oz: number;
  /** strides gone, speed (m per real second), and the gait it has: 1 walk, 4 trot, 2 gallop */
  gait: number; v: number; step: number;
  /** the ground under the feet: rise per m eastward and northward, and the feet's mean height over the centre's (drawn, and where it goes to); `known` false until measured here */
  fe: number; fn: number; fh: number; te: number; tn: number; th: number; known: number }

/** the lie of the ground under four feet `half` m from a body's centre: [rise east, rise north (m per m, at most STEEP), mean height] */
const STEEP = 0.8;
export function footing(height: (x: number, y: number, z: number) => number, ux: number, uy: number, uz: number, R: number, half: number, out: number[]): number[] {
  let ex = uz, ez = -ux;
  const el = Math.hypot(ex, ez) || 1;
  ex /= el; ez /= el;
  const nx = uy * ez, ny = uz * ex - ux * ez, nz = -uy * ex;
  const at = (e: number, n: number): number => {
    const x = ux + (ex * e + nx * n) / R, y = uy + (ny * n) / R, z = uz + (ez * e + nz * n) / R, l = Math.hypot(x, y, z);
    return height(x / l, y / l, z / l);
  };
  const a = at(half, 0), b = at(-half, 0), c = at(0, half), d = at(0, -half);
  out[0] = Math.max(-STEEP, Math.min(STEEP, (a - b) / (2 * half)));
  out[1] = Math.max(-STEEP, Math.min(STEEP, (c - d) / (2 * half)));
  out[2] = (a + b + c + d) / 4;
  return out;
}
/** a body of `bodyMatrix` stood on a slope: the back follows the ground and the legs stay upright, as a beast stands on a hill (a turn would lean the legs) */
export function onSlope(m: Float32Array, ux: number, uy: number, uz: number, heading: number, s: number, east: number, north: number): void {
  const c = Math.cos(heading), sn = Math.sin(heading), side = (north * sn - east * c) * s, fore = (north * c + east * sn) * s;
  m[0] += ux * side; m[1] += uy * side; m[2] += uz * side;
  m[8] += ux * fore; m[9] += uy * fore; m[10] += uz * fore;
}
const _foot = [0, 0, 0];

/** a hen's stride (two steps) over its size */
const BIRD_WAY: [number, number, number] = [0.55, 0.55, 0.55];
/** what to build for an animal look (exported for the body lineup page and tests) */
export function bodyFor(look: AnimalLook, lod: number): { body: BodyMesh; opts: BodyMaterialOpts; shadows: boolean } {
  // the common animals: baked bodies (gen/animalmesh.ts), once they are there
  const baked = animalBody(look.form, lod);
  if (baked) {
    const { body, pose } = baked, P = body.rig.pivots;
    return pose
      ? { body, opts: { plan: PLAN.quad, rig: body.rig, pose: [pose.graze[0], pose.graze[1], pose.drop, pose.graze[2]], way: pose.way }, shadows: lod === 0 }
      : { body, opts: { plan: PLAN.bird, rig: body.rig, pose: [1, look.form === 'chicken' ? 0.62 : 0.5, P[7][1], 0], way: BIRD_WAY }, shadows: lod === 0 };
  }
  switch (look.form) {
    case 'bird': case 'gull': case 'chicken': case 'vulture':
      return { body: birdMesh(lod, look.form === 'gull' || look.form === 'vulture'), opts: { plan: PLAN.bird, rig: BIRD_RIG }, shadows: lod === 0 };
    case 'duck': return { body: birdMesh(lod, false, true), opts: { plan: PLAN.bird, rig: DUCK_RIG }, shadows: lod === 0 };
    case 'seal': return { body: sealMesh(lod), opts: { plan: PLAN.fish, rig: SEAL_RIG, freqK: 0.35 }, shadows: lod === 0 };
    case 'bees': return { body: insectMesh(), opts: { plan: PLAN.insect, rig: INSECT_RIG, freqK: 1.6 }, shadows: false };
    // (still things: the material runs at freqK 0, so a shell or a skep never rocks)
    case 'shells': return { body: shellMesh(), opts: { plan: PLAN.insect, rig: STILL_RIG, freqK: 0 }, shadows: false };
    case 'fish': return { body: fishMesh(lod, false), opts: { plan: PLAN.fish, rig: FISH_RIG }, shadows: false };
    case 'whale': return { body: fishMesh(lod, true), opts: { plan: PLAN.fish, rig: FISH_RIG, pitchSwim: true, freqK: 0.25 }, shadows: false };
    case 'locust': return { body: insectMesh(), opts: { plan: PLAN.insect, rig: INSECT_RIG }, shadows: false };
    case 'ray': return { body: rayMesh(), opts: { plan: PLAN.ray, rig: RAY_RIG, freqK: 0.6 }, shadows: lod === 0 };
    // (beasts cast sun shadows from their nearest LOD only, within ~45 m, like the people: a herd at 150 m in every
    // cascade cost ~50 k shadow triangles a frame in a city view)
    case 'crawler': return { body: hexMesh(lod), opts: { plan: PLAN.hex, rig: HEX_RIG }, shadows: lod === 0 };
    default: {
      const rig: Rig = quadRig(quadSpecFor(look.form));
      return { body: quadMesh(look.form, lod), opts: { plan: PLAN.quad, rig }, shadows: lod === 0 };
    }
  }
}

/** distance-readability growth for land beasts (see update): from HERD_D0 metres, (d / HERD_D0)^HERD_K, and at least
 *  HERD_MIN_PX (CSS px, body length) on screen from HERD_NEAR metres out; capped at HERD_MAX */
export const HERD_D0 = 80, HERD_K = 0.7, HERD_MAX = 2.6, HERD_MIN_PX = 9, HERD_NEAR = 60;
/** forms that keep their size at any distance: swimmers, fliers, swarms and shell beds */
const UNSCALED = new Set(['fish', 'whale', 'ray', 'bird', 'gull', 'vulture', 'duck', 'locust', 'bees', 'shells']);

/** mesh length / height the generator builds at, to scale to the content size */
function unitSize(look: AnimalLook): number {
  switch (look.form) {
    case 'bird': case 'gull': case 'chicken': case 'vulture': case 'duck': return 1.0;
    case 'fish': case 'whale': return 1.1;
    // (content sizes of the long and low are lengths, not shoulder heights: a seal's mesh is ~1.1 long; a 1.0
    // crocodile is drawn ~4 m long (its mesh ~5.5 long); a 0.6 desert lizard 0.6 m nose to tail, not a 2.7 m dragon)
    case 'seal': return 1.05;
    case 'croc': return 1.4;
    case 'lizard': return 4.2;
    case 'locust': return 1.0;
    case 'ray': return 2.0;
    case 'crawler': return 1.3;
    default: return 1.0;
  }
}

export class Animals {
  readonly bodies: BodyBuckets;
  private tracks = new Map<number, Track>();
  private lastBlock: MoverBlock | null = null;
  enabled = true;
  /** client-side ambient bird flocks near the camera */
  ambientBirds = true;
  stats = { drawn: 0, flocks: 0, birds: 0 };
  /** body-frame centre of the nearest ambient flock drawn this frame (null none): harness probes frame it */
  flockAt: [number, number, number] | null = null;
  /** drawn animals this frame (id, body-frame position + size) for picking */
  private pickN = 0;
  private pickId = new Int32Array(128);
  private pickP = new Float32Array(128 * 4);
  private lastReal = -1;

  constructor(shared: Record<string, IUniform>) {
    this.bodies = new BodyBuckets(shared, 'animals');
    loadAnimalPack();
  }

  get group() { return this.bodies.group; }

  private bucket(look: AnimalLook, lod: number) {
    const l = look.form === 'locust' || look.form === 'bees' || look.form === 'shells' ? 0 : lod;
    return this.bodies.get(`${look.form}|${l}${hasAnimal(look.form) ? '|b' : ''}`, () => bodyFor(look, l));
  }

  /** the straw skep kept bees live in (one mesh for every kept colony) */
  private skepBucket(): BodyBucket {
    return this.bodies.get('skep', () => ({ body: skepMesh(), opts: { plan: PLAN.insect, rig: STILL_RIG, freqK: 0 }, shadows: true }));
  }

  private colours(look: AnimalLook, id: number): void {
    const coat = look.coats[Math.floor(hashFloat(id, 3) * look.coats.length)] ?? look.coat;
    // wild coats are darker and duller than the content's swatches (herds read as saturated orange toys), and every
    // animal differs a little: lighter or darker, warmer or greyer
    const k = (0.8 + 0.4 * hashFloat(id, 5)) * (look.form === 'gull' || look.form === 'fish' || look.form === 'whale' || look.form === 'locust' ? 0.95 : 0.66);
    const warm = (hashFloat(id, 6) - 0.5) * 0.16;
    const l = coat[0] * 0.2126 + coat[1] * 0.7152 + coat[2] * 0.0722;
    _b[0] = (l + (coat[0] - l) * 0.75) * k * (1 + warm);
    _b[1] = (l + (coat[1] - l) * 0.75) * k;
    _b[2] = (l + (coat[2] - l) * 0.75) * k * (1 - warm);
    // the belly a paler, greyer countershade of the coat
    const bl = look.belly[0] * 0.2126 + look.belly[1] * 0.7152 + look.belly[2] * 0.0722;
    for (let i = 0; i < 3; i++) _c[i] = Math.max(_b[i] * 1.25, (bl + (look.belly[i] - bl) * 0.7) * 0.8);
    _a[0] = _b[0]; _a[1] = _b[1]; _a[2] = _b[2];
  }

  /** screen pixels (CSS) per radian at the view centre (life.ts, from the camera): 0 unknown */
  pxPerRad = 0;

  update(pv: PlanetView, camBody: Vector3, ticksSinceSnap: number, animTime: number, realTime: number, perches?: (x: number, y: number, z: number, r: number, max: number) => number[]): void {
    this.bodies.group.visible = this.enabled;
    if (!this.enabled) return;
    this.bodies.animTime.value = animTime;
    this.bodies.begin();
    const M = pv.animals;
    const R = pv.params.radius;
    const cx = camBody.x, cy = camBody.y, cz = camBody.z;
    const fresh = M !== this.lastBlock;
    this.lastBlock = M ?? null;
    const dtR = this.lastReal < 0 ? 0 : Math.max(0, Math.min(0.25, realTime - this.lastReal));
    this.lastReal = realTime;
    const decay = Math.exp(-dtR / 0.15);
    this.pickN = 0;
    const water = pv.fields.get('water'), surface = pv.fields.get('surface');
    if (M && M.count) {
      for (let i = 0; i < M.count; i++) {
        const id = M.id[i];
        const look = animalAt(M.species[i]);
        let ux = M.pos[i * 3] + M.vel[i * 3] * ticksSinceSnap, uy = M.pos[i * 3 + 1] + M.vel[i * 3 + 1] * ticksSinceSnap, uz = M.pos[i * 3 + 2] + M.vel[i * 3 + 2] * ticksSinceSnap;
        const ul = Math.hypot(ux, uy, uz) || 1;
        ux /= ul; uy /= ul; uz /= ul;
        const range = look.form === 'whale' ? 2500 : look.form === 'locust' ? 900 : look.form === 'bird' || look.form === 'gull' || look.form === 'vulture' ? 500 : 700;
        if (Math.hypot(ux * R - cx, uy * R - cy, uz * R - cz) > range + 150) continue;
        let tr = this.tracks.get(id);
        if (!tr) { tr = { anim: M.anim[i], prev: M.anim[i], at: -1e9, gx: 0, gy: 0, gz: 0, ground: 0, water: 0, sx: -2, sy: 0, sz: 0, ox: 0, oy: 0, oz: 0, gait: hashFloat(id, 17), v: 0, step: 1, fe: 0, fn: 0, fh: 0, te: 0, tn: 0, th: 0, known: 0 }; this.tracks.set(id, tr); }
        if (fresh && tr.sx > -1.5) {
          tr.ox = tr.sx - ux; tr.oy = tr.sy - uy; tr.oz = tr.sz - uz;
          if ((tr.ox * tr.ox + tr.oy * tr.oy + tr.oz * tr.oz) * R * R > 400) tr.ox = tr.oy = tr.oz = 0;
        }
        if (tr.ox !== 0 || tr.oy !== 0 || tr.oz !== 0) {
          tr.ox *= decay; tr.oy *= decay; tr.oz *= decay;
          if ((tr.ox * tr.ox + tr.oy * tr.oy + tr.oz * tr.oz) * R * R < 1e-6) tr.ox = tr.oy = tr.oz = 0;
          ux += tr.ox; uy += tr.oy; uz += tr.oz;
          const sl = Math.hypot(ux, uy, uz) || 1;
          ux /= sl; uy /= sl; uz /= sl;
        }
        // the legs go by the ground covered, in the gait that goes with the speed: a walk, a trot, a gallop (no foot slides, and in a pause none moves)
        const own = look.size * (M.scale[i] || 1), moves = M.anim[i] === AnimState.walk || M.anim[i] === AnimState.run || M.anim[i] === AnimState.flee;
        if (tr.sx > -1.5 && dtR > 0) {
          const m = Math.hypot(ux - tr.sx, uy - tr.sy, uz - tr.sz) * R;
          if (m < 20) {
            tr.v += (m / dtR - tr.v) * Math.min(1, dtR * 6);
            const q = tr.v / Math.sqrt(9.8 * Math.max(0.1, own));
            tr.step = tr.step === 1 ? (q > 0.8 ? 4 : 1) : tr.step === 4 ? (q > 1.7 ? 2 : q < 0.62 ? 1 : 4) : q < 1.4 ? 4 : 2;
            const way = look.form === 'chicken' ? BIRD_WAY : wayOf(look.form);
            tr.gait = (tr.gait + m / (way[tr.step === 1 ? 0 : tr.step === 4 ? 1 : 2] * own)) % 64;
          }
        }
        const show = moves ? tr.step : M.anim[i];
        if (show !== tr.anim) { tr.prev = tr.anim; tr.anim = show; tr.at = realTime; }
        tr.sx = ux; tr.sy = uy; tr.sz = uz;
        if (Math.abs(ux - tr.gx) + Math.abs(uy - tr.gy) + Math.abs(uz - tr.gz) > 0.3 / R || tr.ground === 0) {
          tr.ground = groundHeight(pv.ground, ux, uy, uz);
          tr.water = water && surface ? pv.grid.sample(water, ux, uy, uz) : 0;
          tr.gx = ux; tr.gy = uy; tr.gz = uz;
          if (tr.known === 1) tr.known = 2; // (to be measured afresh where it stands now)
        }
        const aquatic = look.form === 'fish' || look.form === 'whale';
        const swim = aquatic || M.alt[i] < 0;
        // swimmers hang below the water surface (altitude < 0 = depth); everyone else stands on the ground (+ flight)
        let r = swim && tr.water > 0.2 ? tr.ground + tr.water + Math.max(M.alt[i], -tr.water + 0.3) : tr.ground + Math.max(0, M.alt[i]);
        if (look.form === 'whale') r = tr.ground + tr.water - 0.6;
        // a duck on water rides on the surface (its mesh's y 0 is the waterline); a seal in the water swims with its
        // back awash; a shell bed lies on the bottom
        else if ((look.form === 'duck' || look.form === 'seal') && tr.water > 0.15 && M.anim[i] !== AnimState.fly) r = tr.ground + tr.water - (look.form === 'seal' ? 0.18 : 0);
        else if (look.form === 'shells') r = tr.ground;
        const d = Math.hypot(ux * r - cx, uy * r - cy, uz * r - cz);
        if (d > range) continue;
        // (the far LOD from 85 m: a beast is ~14 px long there)
        const lod = d < 45 ? 0 : d < 85 ? 1 : 2;
        // herds must read at gameplay distance (150-400 m: a sheep is 3-6 px there, a speck lost in the grass): land
        // beasts grow slowly past HERD_D0 (x1.4 at 200 m, x1.8 at 300 m, at most x2.6), never within it, so up close
        // every animal keeps its real size
        // (at 140 m a 1.2 m sheep was a 2-3 px speck lost among the shrub dots: past HERD_NEAR a beast is also kept at
        // HERD_MIN_PX on screen — on a large screen that is little or no growth, on a small one more — eased in over 40 m)
        let grow = 1;
        if (d > HERD_NEAR && !UNSCALED.has(look.form)) {
          const byDist = d > HERD_D0 ? Math.pow(d / HERD_D0, HERD_K) : 1;
          const px = this.pxPerRad > 0 ? (look.size * (M.scale[i] || 1) * 1.4 * this.pxPerRad) / d : Infinity;
          const byScreen = 1 + Math.max(0, HERD_MIN_PX / px - 1) * Math.min(1, (d - HERD_NEAR) / 40);
          grow = Math.min(HERD_MAX, Math.max(byDist, byScreen));
        }
        const size = (look.size / unitSize(look)) * (M.scale[i] || 1) * grow;
        const cadence = Math.max(0.35, Math.min(2.5, Math.pow(1.0 / Math.max(0.05, look.size), 0.45))) * (0.9 + 0.2 * hashFloat(id, 7));
        const blend = Math.min(1, (realTime - tr.at) / 0.35);
        // (antlers, a bull moose's palms and a lion's mane are drawn on males only)
        let male = (look.form === 'deer' || look.form === 'moose') && hashFloat(id, 9) < 0.4 || look.form === 'lion' && hashFloat(id, 9) < 0.3 ? 1 : 0;
        let code = 0;
        if (hasAnimal(look.form)) { const c = coatOf(look.id, look.form, id, id >> 6, (M.flags[i] & AnimalFlag.young) !== 0, _a, _b, _c); male = c.bits; code = c.code; }
        else this.colours(look, id);
        if (look.form === 'fish') {
          // a shoal: fish circling the school's centre, all heading round together, at depths
          const n = 26;
          const b = this.bucket(look, lod);
          for (let k = 0; k < n; k++) {
            const a = animTime * 0.35 + (k / n) * Math.PI * 2 + hashFloat(id, k, 1) * 0.6;
            const rr = (0.6 + 0.4 * hashFloat(id, k, 2)) * 4.5;
            const ex = Math.cos(a) * rr, nz = Math.sin(a) * rr;
            const dy = -hashFloat(id, k, 3) * Math.min(3, Math.max(0.5, tr.water - 0.8));
            this.place(ux, uy, uz, ex, nz, R);
            const fr = r + dy;
            bodyMatrix(_mat, _pu[0], _pu[1], _pu[2], fr, Math.atan2(Math.cos(a), -Math.sin(a)), size * (0.8 + 0.4 * hashFloat(id, k, 4)));
            const j = this.bodies.push(b);
            this.bodies.set(b, j, _mat, [AnimState.swim, AnimState.swim, 1, hashFloat(id, k, 5)], _a, _b, _c, [0, 0, cadence * 1.8, 0]);
          }
          continue;
        }
        if (look.form === 'bees') {
          // a bee colony: a few dozen bees working the flowers round it, never more than a couple of metres up (not a
          // locust cloud); kept bees live in a straw skep, and their bees come and go from its door
          const b = this.bucket(look, 0);
          if (look.kept) {
            const sb = this.skepBucket();
            this.place(ux, uy, uz, 0, 0, R);
            bodyMatrix(_mat, _pu[0], _pu[1], _pu[2], tr.ground, hashFloat(id, 2) * 6.28, 0.55);
            const j = this.bodies.push(sb);
            _a[0] = 0.5; _a[1] = 0.4; _a[2] = 0.22; _b[0] = 0.5; _b[1] = 0.4; _b[2] = 0.22; _c[0] = 0.4; _c[1] = 0.32; _c[2] = 0.2;
            this.bodies.set(sb, j, _mat, [AnimState.idle, AnimState.idle, 1, 0], _a, _b, _c, [0, 0, 1, 0]);
            this.colours(look, id);
          }
          if (d > 90) continue;
          const n = d < 30 ? 40 : 18;
          for (let k = 0; k < n; k++) {
            const h1 = hashFloat(id, k, 11), h2 = hashFloat(id, k, 12), h3 = hashFloat(id, k, 13);
            const t = animTime * (0.5 + h1 * 0.7) + h2 * 30;
            const span = 0.6 + 2.2 * h3;
            const ex = Math.sin(t + h2 * 6.28) * span + Math.sin(t * 3.7 + h1 * 9) * 0.15;
            const nz = Math.cos(t * 0.8 + h3 * 6.28) * span + Math.cos(t * 2.9 + h2 * 7) * 0.15;
            const ey = 0.3 + 1.6 * h1 * h1 + Math.sin(t * 2.3 + h3 * 5) * 0.2;
            this.place(ux, uy, uz, ex, nz, R);
            const hd = Math.atan2(Math.cos(t + h2 * 6.28), -Math.sin(t * 0.8 + h3 * 6.28));
            bodyMatrix(_mat, _pu[0], _pu[1], _pu[2], tr.ground + ey, hd, 0.016 * (0.85 + 0.3 * h2));
            const j = this.bodies.push(b);
            this.bodies.set(b, j, _mat, [AnimState.fly, AnimState.fly, 1, h3], _a, _b, _c, [0, 0, 1, 0]);
          }
          continue;
        }
        if (look.form === 'shells') {
          // a shell bed: a scatter of mussel and oyster shells on the bottom of the shallows (seen through clear water)
          if (d > 60) continue;
          const b = this.bucket(look, 0);
          for (let k = 0; k < 24; k++) {
            const a = hashFloat(id, k, 1) * 6.28, rr = Math.sqrt(hashFloat(id, k, 2)) * 1.6;
            this.place(ux, uy, uz, Math.cos(a) * rr, Math.sin(a) * rr, R);
            bodyMatrix(_mat, _pu[0], _pu[1], _pu[2], r + 0.01, hashFloat(id, k, 3) * 6.28, size * (0.7 + 0.6 * hashFloat(id, k, 4)));
            const j = this.bodies.push(b);
            this.bodies.set(b, j, _mat, [AnimState.idle, AnimState.idle, 1, 0], _a, _b, _c, [0, 0, 1, 0]);
          }
          continue;
        }
        if (look.form === 'locust') {
          // a swarm: hundreds of locusts churning in a flattened cloud above the field
          const n = d < 120 ? 520 : d < 400 ? 260 : 120;
          const b = this.bucket(look, 0);
          const span = 18 + 10 * hashFloat(id, 1);
          for (let k = 0; k < n; k++) {
            const h1 = hashFloat(id, k, 11), h2 = hashFloat(id, k, 12), h3 = hashFloat(id, k, 13);
            const t = animTime * (0.6 + h1 * 0.8);
            const ex = Math.sin(t + h2 * 6.28) * span * (0.3 + 0.7 * h3) + Math.sin(t * 2.3 + h1 * 9) * 3;
            const nz = Math.cos(t * 0.9 + h3 * 6.28) * span * (0.3 + 0.7 * h2) + Math.cos(t * 1.7 + h2 * 7) * 3;
            const ey = 1.5 + 7 * h1 * h1 + Math.sin(t * 3.1 + h3 * 5) * 1.2;
            this.place(ux, uy, uz, ex, nz, R);
            const hd = Math.atan2(Math.cos(t + h2 * 6.28), -Math.sin(t * 0.9 + h3 * 6.28));
            bodyMatrix(_mat, _pu[0], _pu[1], _pu[2], tr.ground + ey, hd, 0.07 * (0.8 + 0.4 * h2));
            const j = this.bodies.push(b);
            this.bodies.set(b, j, _mat, [AnimState.fly, AnimState.fly, 1, h3], _a, _b, _c, [0, 0, 1, 0]);
          }
          continue;
        }
        const flying = M.anim[i] === AnimState.fly;
        // what stands on the ground near the camera stands on the slope (upright on a hillside, one pair of legs was in the earth)
        const stands = !flying && lod < 2 && r === tr.ground;
        if (stands) {
          if (tr.known !== 1) {
            footing((x, y, z) => groundHeight(pv.ground, x, y, z), ux, uy, uz, R, Math.max(0.2, own * 0.5), _foot);
            tr.te = _foot[0]; tr.tn = _foot[1]; tr.th = _foot[2] - tr.ground;
            if (tr.known === 0) { tr.fe = tr.te; tr.fn = tr.tn; tr.fh = tr.th; }
            tr.known = 1;
          }
          tr.fe += (tr.te - tr.fe) * (1 - decay); tr.fn += (tr.tn - tr.fn) * (1 - decay); tr.fh += (tr.th - tr.fh) * (1 - decay);
          r += tr.fh;
        } else tr.known = 0;
        bodyMatrix(_mat, ux, uy, uz, r, M.heading[i], size, flying ? 0.05 : 0);
        if (stands) onSlope(_mat, ux, uy, uz, M.heading[i], size, tr.fe, tr.fn);
        // across a band at each LOD switch both meshes are drawn, sharing a dither (no hard cut)
        const pair: [number, number][] = [];
        {
          const E = [45, 170], Bw = [3, 8];
          let l = 0;
          while (l < 2 && d >= E[l] + Bw[l]) l++;
          if (l < 2 && d >= E[l] - Bw[l]) {
            const f = (E[l] + Bw[l] - d) / (2 * Bw[l]), near = f * f * (3 - 2 * f);
            pair.push([l, near], [l + 1, -(1 - near)]);
          } else pair.push([l, 1]);
        }
        for (const [l, fade] of pair) {
          const b = this.bucket(look, l);
          const j = this.bodies.push(b);
          this.bodies.set(b, j, _mat, [tr.anim, tr.prev, blend, M.phase[i] + hashFloat(id, 13)], _a, _b, _c, [male, code, cadence, tr.gait], fade);
        }
        this.addPick(M.group[i], ux * r, uy * r, uz * r, Math.max(0.4, look.size * (M.scale[i] || 1)));
      }
      if (this.tracks.size > M.count * 2 + 256) {
        const live = new Set<number>();
        for (let i = 0; i < M.count; i++) live.add(M.id[i]);
        for (const k of this.tracks.keys()) if (!live.has(k)) this.tracks.delete(k);
      }
    }
    this.stats.flocks = 0; this.stats.birds = 0; this.flockAt = null;
    if (this.ambientBirds) this.birdFlocks(pv, cx, cy, cz, R, animTime, perches);
    this.stats.drawn = this.bodies.end();
  }

  /**
   * Ambient flocks near the camera (client-side, like the cohort crowds: the sim's fauna has few fliers): songbirds
   * over the edges of woods, over towns (sparrows, pigeons) and fields, gulls along the shores — 10 to 40 birds each,
   * wheeling round, drifting, and now and then coming down: onto the roofs of houses near them (perching on the
   * ridges), else to the ground to feed. Placed by a hash of the cells near the camera, so a flock is where it was when
   * the camera comes back.
   */
  private birdFlocks(pv: PlanetView, cx: number, cy: number, cz: number, R: number, animTime: number, perches?: (x: number, y: number, z: number, r: number, max: number) => number[]): void {
    const rc = Math.hypot(cx, cy, cz) || 1;
    const dx = cx / rc, dy = cy / rc, dz = cz / rc;
    const alt = rc - groundHeight(pv.ground, dx, dy, dz);
    if (alt > 450) return;
    const tree = pv.fields.get('tree'), water = pv.fields.get('water'), grass = pv.fields.get('grass');
    if (!tree || !water) return;
    const reach = Math.min(300, 200 + alt * 0.4);
    const P = pv.grid.pos;
    // nearest cells first: the flocks the camera can see are the ones drawn
    const cells = pv.grid.cellsWithin(dx, dy, dz, reach / R).slice().sort((a, b) => (P[b * 3] * dx + P[b * 3 + 1] * dy + P[b * 3 + 2] * dz) - (P[a * 3] * dx + P[a * 3 + 1] * dy + P[a * 3 + 2] * dz));
    // settlements near: their houses draw sparrows and pigeons
    const towns: number[] = [];
    for (const st of pv.settlements) {
      const sx = st.pos[0] * R, sy = st.pos[1] * R, sz = st.pos[2] * R;
      if (Math.hypot(sx - cx, sy - cy, sz - cz) < reach + 250) towns.push(st.pos[0], st.pos[1], st.pos[2]);
    }
    let flocks = 0;
    for (const c of cells) {
      if (flocks >= 8) break;
      const h0 = hashFloat(c, 0xb1d);
      if (water[c] > 0.3) continue;
      const ux = P[c * 3], uy = P[c * 3 + 1], uz = P[c * 3 + 2];
      // the shore (dry land beside water); a wood's edge (trees beside open ground); a town; open grass
      let shore = false, edge = false;
      for (let e = pv.grid.nbrStart[c]; e < pv.grid.nbrStart[c + 1]; e++) {
        const nb = pv.grid.nbr[e];
        if (water[nb] > 0.6) shore = true;
        if ((tree[c] > 0.3) !== (tree[nb] > 0.3)) edge = true;
      }
      let town = false;
      for (let k = 0; k < towns.length; k += 3) if (Math.acos(Math.min(1, ux * towns[k] + uy * towns[k + 1] + uz * towns[k + 2])) * R < 160) { town = true; break; }
      const odds = shore ? 0.32 : town ? 0.3 : edge ? 0.24 : tree[c] > 0.35 ? 0.1 : (grass?.[c] ?? 0) > 0.4 ? 0.07 : 0;
      if (h0 >= odds) continue;
      const look = shore ? GULL : SONGBIRD;
      const g = groundHeight(pv.ground, ux, uy, uz);
      const dist = Math.hypot(ux * g - cx, uy * g - cy, uz * g - cz);
      if (dist > reach + 40) continue;
      flocks++;
      const n = 10 + Math.floor(hashFloat(c, 0xb1e) * (shore ? 22 : 30));
      // a cycle of wheeling (most of it) and coming down: to perch on the roofs if there are houses under the flock,
      // else to feed on the ground
      const period = 70 + 40 * hashFloat(c, 0xb1f);
      const ph = (animTime / period + hashFloat(c, 0xb20)) % 1;
      const down = ph > 0.72;
      const radius = (shore ? 22 : town ? 16 : 14) + 10 * hashFloat(c, 0xb21);
      const drift = animTime * 0.02 + hashFloat(c, 0xb22) * 6.28;
      const ce = Math.cos(drift) * 25, cn = Math.sin(drift) * 25;
      const size = look.size / unitSize(look);
      const b = this.bucket(look, dist < 60 ? 0 : 1);
      let code = 0;
      if (hasAnimal(look.form)) code = coatOf(look.id, look.form, c, c, false, _a, _b, _c).code; else this.colours(look, c);
      this.stats.flocks++;
      this.stats.birds += n;
      this.place(ux, uy, uz, ce, cn, R);
      const fx = _pu[0], fy = _pu[1], fz = _pu[2];
      if (!this.flockAt) this.flockAt = [fx * (g + 15), fy * (g + 15), fz * (g + 15)];
      const roost = down && perches ? perches(fx * g, fy * g, fz * g, 40, 4) : null;
      for (let k = 0; k < n; k++) {
        const h1 = hashFloat(c, k, 0xb23), h2 = hashFloat(c, k, 0xb24), h3 = hashFloat(c, k, 0xb25);
        let e: number, nn: number, y: number, hd: number, anim: number;
        if (roost && roost.length) {
          // on a roof ridge, spaced along it, facing either way
          const q = Math.floor(h1 * (roost.length / 3)) * 3;
          const px = roost[q], py = roost[q + 1], pz = roost[q + 2];
          const pl = Math.hypot(px, py, pz);
          let ex = pz / pl, ez = -px / pl;
          const el = Math.hypot(ex, ez) || 1;
          ex /= el; ez /= el;
          const off = (h2 - 0.5) * 3.2;
          bodyMatrix(_mat, px / pl + (ex * off) / R, py / pl, pz / pl + (ez * off) / R, pl + 0.02, h3 > 0.5 ? 0 : Math.PI, size * (0.85 + 0.3 * h3), 0);
          const j = this.bodies.push(b);
          this.bodies.set(b, j, _mat, [AnimState.idle, AnimState.idle, 1, h1], _a, _b, _c, [0, code, 1.1 + 0.3 * h2, 0]);
          continue;
        }
        if (!down) {
          const a = animTime * (0.32 + 0.06 * h1) + (k / n) * 1.4 + h2 * 0.9;
          const rr = radius * (0.75 + 0.5 * h1);
          e = ce + Math.cos(a) * rr + Math.sin(animTime * 0.7 + h3 * 9) * 2;
          nn = cn + Math.sin(a) * rr + Math.cos(animTime * 0.6 + h2 * 9) * 2;
          // (above the canopy over woods: under the trees a flock at 15 m was hidden in the crowns)
          y = (shore ? 9 : 12) + 10 * h2 + Math.sin(animTime * 0.9 + h1 * 7) * 1.5 + (tree[c] > 0.3 ? 16 + 10 * tree[c] : 0);
          // heading along the circle (tangent): east/north frame, 0 = north, + toward east
          hd = Math.atan2(-Math.sin(a), Math.cos(a));
          anim = AnimState.fly;
        } else {
          e = ce + (h1 - 0.5) * radius * 0.9;
          nn = cn + (h2 - 0.5) * radius * 0.9;
          y = 0;
          hd = h3 * 6.283;
          anim = h3 < 0.5 ? AnimState.graze : AnimState.idle;
        }
        this.place(ux, uy, uz, e, nn, R);
        const gr = down ? groundHeight(pv.ground, _pu[0], _pu[1], _pu[2]) : g;
        bodyMatrix(_mat, _pu[0], _pu[1], _pu[2], gr + y, hd, size * (0.85 + 0.3 * h3), anim === AnimState.fly ? 0.05 : 0);
        const j = this.bodies.push(b);
        this.bodies.set(b, j, _mat, [anim, anim, 1, h1], _a, _b, _c, [0, code, 1.1 + 0.3 * h2, 0]);
      }
    }
  }

  private addPick(herd: number, x: number, y: number, z: number, size: number): void {
    if (this.pickN >= this.pickId.length) {
      const ni = new Int32Array(this.pickId.length * 2); ni.set(this.pickId); this.pickId = ni;
      const np = new Float32Array(this.pickP.length * 2); np.set(this.pickP); this.pickP = np;
    }
    const k = this.pickN++;
    this.pickId[k] = herd;
    this.pickP[k * 4] = x; this.pickP[k * 4 + 1] = y; this.pickP[k * 4 + 2] = z; this.pickP[k * 4 + 3] = size;
  }

  /** the herd of the animal nearest a body-frame ray (sphere of the animal's size, widened with distance) */
  pick(o: ArrayLike<number>, d: ArrayLike<number>, maxT: number, slack: number): { id: number; t: number } | null {
    let best: { id: number; t: number } | null = null;
    let bestScore = Infinity;
    const P = this.pickP;
    for (let k = 0; k < this.pickN; k++) {
      const s = P[k * 4 + 3];
      const l = Math.hypot(P[k * 4], P[k * 4 + 1], P[k * 4 + 2]) || 1;
      const px = P[k * 4] + (P[k * 4] / l) * s * 0.5 - o[0], py = P[k * 4 + 1] + (P[k * 4 + 1] / l) * s * 0.5 - o[1], pz = P[k * 4 + 2] + (P[k * 4 + 2] / l) * s * 0.5 - o[2];
      const t = px * d[0] + py * d[1] + pz * d[2];
      if (t <= 0 || t > maxT) continue;
      const miss = Math.hypot(px - d[0] * t, py - d[1] * t, pz - d[2] * t);
      if (miss > Math.max(s * 0.6, t * slack)) continue;
      const score = t + miss * 4;
      if (score < bestScore) { bestScore = score; best = { id: this.pickId[k], t }; }
    }
    return best;
  }

  /** offset a unit position by (east, north) metres into _pu */
  private place(ux: number, uy: number, uz: number, e: number, n: number, R: number): void {
    let ex = uz, ez = -ux;
    const el = Math.hypot(ex, ez) || 1;
    ex /= el; ez /= el;
    const nx = uy * ez, ny = uz * ex - ux * ez, nz = -uy * ex;
    let px = ux + (ex * e + nx * n) / R, py = uy + (ny * n) / R, pz = uz + (ez * e + nz * n) / R;
    const l = Math.hypot(px, py, pz);
    px /= l; py /= l; pz /= l;
    _pu[0] = px; _pu[1] = py; _pu[2] = pz;
  }

  setShadowCasting(on: boolean): void { this.bodies.setShadowCasting(on); }
  swapDepth(depth: boolean): void { this.bodies.swapDepth(depth); }
  dispose(): void { this.bodies.dispose(); }
}

const _pu = [0, 0, 0];

/** the ambient fliers' looks (catalog songbird / gull) */
const SONGBIRD: AnimalLook = { id: 'songbird', form: 'bird', size: 0.32, coat: [0.12, 0.09, 0.06], belly: [0.45, 0.35, 0.25], coats: [[0.12, 0.09, 0.06], [0.06, 0.055, 0.05], [0.16, 0.11, 0.06]] };
const GULL: AnimalLook = { id: 'gull', form: 'gull', size: 0.45, coat: [0.7, 0.72, 0.74], belly: [0.8, 0.82, 0.84], coats: [[0.7, 0.72, 0.74], [0.55, 0.57, 0.6]] };
