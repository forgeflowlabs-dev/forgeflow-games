// GENESIS — the plan of a town (CONTRACT.md §8.5, stage 1 TOWN): what makes a settlement read as a place people made.
//
//   - an OPEN PLACE at its heart, with the hearth and later the shrine, the temple, the market and the well round it;
//   - WAYS: one to four main ways traced step by step over the real ground (they follow the slope, keep out of water and
//     go round what stands already) toward the water, the fields and the next town, and side lanes off them;
//   - PLOTS along the ways: houses in small clusters, the door to the way and the yard behind; the workshops together,
//     the stores together, the pens at the edge;
//   - the WALL: one closed ring round the town with a gate where each way goes out (townwall.ts).
//
// The plan is drawn once (when a people settles, or the first time an older save's town plans a building: then round the
// buildings that stand), saved with the settlement, and grows with it. Everything here is deterministic: positions come
// from the ground, the settlement's id and its people's seed. All plan coordinates are metres in the local frame of the
// place the plan was drawn about: x east, y north.

import type { PCtx } from './ctx.ts';
import type { Settlement } from './state.ts';
import type { Planet } from '../world/planet.ts';
import { BuildingFlag } from '../types.ts';
import { hashFloat } from '../core/rng.ts';
import { newHit } from '../grid/icogrid.ts';
import { curvedSurface } from '../grid/surface.ts';
import { cellPos, distM, waterDepthAt } from './world.ts';

/** how a town is laid out */
export const TOWN_STYLES = ['green', 'street', 'shore', 'lanes', 'grid'] as const;
const GREEN = 0, STREET = 1, SHORE = 2, LANES = 3, GRID = 4;

export interface TownWay {
  /** the line, x and y in turn (m); it starts at the open place's edge or on the way it leaves */
  pts: number[];
  /** the way it leaves (-1: the open place) and how far along that one (m) */
  from: number;
  at: number;
  /** where a main way leads: 0 nowhere in particular (a lane), 1 water, 2 fields, 3 the next town, 4 the country */
  to: number;
  /** how trodden it is, 0..1 (daily) */
  use: number;
  /** how far along it people have reason to go, m (the last door on it; daily) */
  reach: number;
}

export interface TownRing {
  /** the line it follows: a convex polygon, x and y in turn, counter-clockwise */
  line: number[];
  /** pieces in building order, five numbers each: x, y, yaw (rad, 0 = north, the piece runs along it), length (m), gate (1) */
  slots: number[];
}

export interface TownPlan {
  /** the point it was drawn about */
  at: [number, number, number];
  style: number;
  /** radius of the open place, m */
  open: number;
  /** bearing (rad from east toward north) of the head of the place: the temple's side */
  head: number;
  ways: TownWay[];
  /** where the workshops, the stores and the pens gather: a way's index and metres along it, in turn */
  craft: [number, number];
  stores: [number, number];
  pens: [number, number];
  /** how many times it has been drawn larger */
  grown: number;
  rings: TownRing[];
  /** counts up when the ways change (the views' cache key) */
  rev: number;
}

/** half width (m) kept free of buildings: a main way, a lane */
export const WAY_HALF = 1.9, LANE_HALF = 1.3;
/** a building drawn is this much wider than its footprint says (render/life/catalog.ts: 1.7 × footprint across) */
const DRAWN_HALF = 0.85;
const STEP = 7;
/** metres of a main way at first, and what it grows by, and the longest */
const MAIN_LEN = 112, GROW_LEN = 56, MAIN_MAX = 280;
const GROWN_MAX = 5;

// ───────────────────────────── the local frame ─────────────────────────────

export interface Frame { c: [number, number, number]; e: [number, number, number]; n: [number, number, number]; R: number }

export function frameAt(p: Planet, c: ArrayLike<number>): Frame {
  let ex = c[2], ez = -c[0];
  let el = Math.hypot(ex, ez);
  if (el < 1e-9) { ex = 1; ez = 0; el = 1; }
  ex /= el; ez /= el;
  return {
    c: [c[0], c[1], c[2]], e: [ex, 0, ez],
    n: [c[1] * ez, c[2] * ex - c[0] * ez, -c[1] * ex], R: p.st.radius,
  };
}

/** local metres -> unit vector */
export function toWorld(f: Frame, x: number, y: number, out: number[] = [0, 0, 0]): number[] {
  const r = Math.hypot(x, y);
  if (r < 1e-6) { out[0] = f.c[0]; out[1] = f.c[1]; out[2] = f.c[2]; return out; }
  const a = r / f.R, cs = Math.cos(a), sn = Math.sin(a) / r;
  const ux = (f.e[0] * x + f.n[0] * y) * sn, uy = f.n[1] * y * sn, uz = (f.e[2] * x + f.n[2] * y) * sn;
  const X = f.c[0] * cs + ux, Y = f.c[1] * cs + uy, Z = f.c[2] * cs + uz;
  const l = Math.hypot(X, Y, Z) || 1;
  out[0] = X / l; out[1] = Y / l; out[2] = Z / l;
  return out;
}

/** unit vector -> local metres */
export function toLocal(f: Frame, u: ArrayLike<number>, out: number[] = [0, 0]): number[] {
  const x = u[0] * f.e[0] + u[2] * f.e[2], y = u[0] * f.n[0] + u[1] * f.n[1] + u[2] * f.n[2];
  const d = u[0] * f.c[0] + u[1] * f.c[1] + u[2] * f.c[2];
  const s = Math.hypot(x, y);
  if (s < 1e-12) { out[0] = 0; out[1] = 0; return out; }
  const k = (Math.atan2(s, d) * f.R) / s;
  out[0] = x * k; out[1] = y * k;
  return out;
}

const _hit = newHit();
const _w: number[] = [0, 0, 0];
const _l: number[] = [0, 0];

/** height (m) of the ground at local (x, y) */
export function groundAt(p: Planet, f: Frame, x: number, y: number): number {
  toWorld(f, x, y, _w);
  return curvedSurface(p.ground(), p.grid.locate(_w[0], _w[1], _w[2], _hit), _w[0], _w[1], _w[2]);
}

export function wetAt(p: Planet, f: Frame, x: number, y: number): number {
  toWorld(f, x, y, _w);
  return waterDepthAt(p, _w);
}

/** bearing (rad from east toward north) -> yaw (0 = north, + toward east) */
export function yawOf(bearing: number): number {
  let a = Math.PI / 2 - bearing;
  a -= Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
  return a;
}
const round1 = (v: number): number => Math.round(v * 10) / 10;
const wrap = (a: number): number => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

// ───────────────────────────── the ways ─────────────────────────────

/** what stands or is planned near the plan, in its frame: x, y, clear radius (m) in turn */
function standing(x: PCtx, f: Frame, reach: number): number[] {
  const out: number[] = [];
  for (const b of x.ps.buildings) {
    if (b.flags & BuildingFlag.ruined) continue;
    if (Math.abs(b.pos[0] - f.c[0]) + Math.abs(b.pos[1] - f.c[1]) + Math.abs(b.pos[2] - f.c[2]) > (reach * 1.8) / f.R) continue;
    toLocal(f, b.pos, _l);
    if (Math.hypot(_l[0], _l[1]) > reach) continue;
    // (a wall is a thing a way goes through)
    if (x.c.buildings.list[b.type].function === 'wall') continue;
    out.push(_l[0], _l[1], x.c.buildings.list[b.type].footprint * DRAWN_HALF);
  }
  return out;
}

/** distance (m) from (px, py) to a way's line, and how far along the way that is */
export function wayDist(w: TownWay, px: number, py: number, out: { d: number; s: number; x: number; y: number } = { d: 0, s: 0, x: 0, y: 0 }): { d: number; s: number; x: number; y: number } {
  let best = Infinity, s = 0;
  const P = w.pts;
  for (let i = 0; i + 3 < P.length; i += 2) {
    const ax = P[i], ay = P[i + 1], bx = P[i + 2] - ax, by = P[i + 3] - ay;
    const L2 = bx * bx + by * by;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * bx + (py - ay) * by) / L2)) : 0;
    const qx = ax + bx * t, qy = ay + by * t;
    // (squared until the end: this is asked for every leg of every walk in a town)
    const d = (px - qx) * (px - qx) + (py - qy) * (py - qy);
    const L = Math.sqrt(L2);
    if (d < best) { best = d; out.s = s + L * t; out.x = qx; out.y = qy; }
    s += L;
  }
  out.d = Math.sqrt(best);
  if (best === Infinity) { out.d = Math.hypot(px - P[0], py - P[1]); out.s = 0; out.x = P[0]; out.y = P[1]; }
  return out;
}

export function wayLength(w: TownWay): number {
  let s = 0;
  for (let i = 0; i + 3 < w.pts.length; i += 2) s += Math.hypot(w.pts[i + 2] - w.pts[i], w.pts[i + 3] - w.pts[i + 1]);
  return s;
}

/** the point `s` metres along a way and its bearing there */
export function wayPoint(w: TownWay, s: number, out: { x: number; y: number; h: number } = { x: 0, y: 0, h: 0 }): { x: number; y: number; h: number } {
  const P = w.pts;
  let i = 0;
  for (; i + 3 < P.length; i += 2) {
    const dx = P[i + 2] - P[i], dy = P[i + 3] - P[i + 1], L = Math.hypot(dx, dy);
    if (s <= L || i + 5 >= P.length) {
      const t = L > 0 ? Math.max(0, Math.min(1, s / L)) : 0;
      out.x = P[i] + dx * t; out.y = P[i + 1] + dy * t; out.h = Math.atan2(dy, dx);
      return out;
    }
    s -= L;
  }
  out.x = P[0]; out.y = P[1]; out.h = 0;
  return out;
}

interface TraceOpts {
  len: number;
  /** a point to make for (local m), or null: hold the heading */
  goal: [number, number] | null;
  /** 0 straight .. 1 wandering */
  wander: number;
  salt: number;
  /** ways it must keep clear of (indices), with the point it leaves from excepted */
  others: TownWay[];
  own: TownWay | null;
  /** metres to keep from the other ways */
  apart: number;
}

const _d = { d: 0, s: 0, x: 0, y: 0 };
const _pt = { x: 0, y: 0, h: 0 };

/** how far (m) to each side of a way's middle the ground should be dry */
const SHORE_OFF = [-7, -5, -3, 3, 5, 7];

/** trace a way over the ground from (x0, y0) at bearing h: 7 m steps, each the best of nine headings (gentle ground,
 * the goal ahead, no water, round what stands, clear of the other ways). Returns its points (at least the first). */
function trace(x: PCtx, f: Frame, x0: number, y0: number, h: number, stand: number[], o: TraceOpts): number[] {
  const p = x.p;
  const pts = [round1(x0), round1(y0)];
  let px = x0, py = y0, z = groundAt(p, f, px, py);
  const n = Math.max(1, Math.round(o.len / STEP));
  const h0 = h;
  let straight = 0;
  for (let i = 0; i < n; i++) {
    let best = Infinity, bx = 0, by = 0, bh = h, bz = 0;
    const want = o.goal ? Math.atan2(o.goal[1] - py, o.goal[0] - px) : h0;
    const gd = o.goal ? Math.hypot(o.goal[0] - px, o.goal[1] - py) : 1e9;
    if (gd < STEP * 1.5) break;
    const swing = o.wander * 0.34 * Math.sin(i * 0.62 + hashFloat(o.salt, 0x3a1) * 6.283) + o.wander * 0.2 * (hashFloat(o.salt, i, 0x3a2) - 0.5);
    for (let k = -4; k <= 4; k++) {
      const a = h + k * 0.13;
      const qx = px + Math.cos(a) * STEP, qy = py + Math.sin(a) * STEP;
      let cost = 0.35 * (k / 4) * (k / 4) + 1.5 * (1 - Math.cos(wrap(a - (want + swing))));
      if (wetAt(p, f, qx, qy) > 0.12) cost += 60;
      // (its edges too: a way along a shore was drawn half under the lake)
      else for (const side of SHORE_OFF) if (wetAt(p, f, qx - Math.sin(a) * side, qy + Math.cos(a) * side) > 0.02) cost += 2;
      if (cost < best) {
        const qz = groundAt(p, f, qx, qy);
        const g = Math.abs(qz - z) / STEP;
        cost += g < 0.06 ? 0 : (g - 0.06) * 9 + (g > 0.45 ? 40 : 0);
        for (let j = 0; j < stand.length; j += 3) {
          const need = stand[j + 2] + WAY_HALF + 0.5;
          const d = Math.hypot(stand[j] - qx, stand[j + 1] - qy);
          const dm = Math.hypot(stand[j] - (px + qx) / 2, stand[j + 1] - (py + qy) / 2);
          const near = Math.min(d, dm);
          if (near < need) cost += 30; else if (near < need + 3) cost += 0.5;
        }
        for (const w of o.others) {
          if (w === o.own && i < 4) continue;
          wayDist(w, qx, qy, _d);
          if (_d.d < o.apart) cost += _d.d < o.apart * 0.45 ? 20 : 4 * (1 - _d.d / o.apart);
        }
        if (cost < best) { best = cost; bx = qx; by = qy; bh = a; bz = qz; }
      }
    }
    // nothing but water, a cliff, a wall of houses or another way ahead: it ends here
    if (best > 19) break;
    // (long straight runs are kept as one segment: few points)
    const turn = Math.abs(wrap(bh - h));
    if (turn < 0.02 && straight > 0 && straight < 3) { pts[pts.length - 2] = round1(bx); pts[pts.length - 1] = round1(by); straight++; }
    else { pts.push(round1(bx), round1(by)); straight = 1; }
    px = bx; py = by; h = bh; z = bz;
  }
  return pts;
}

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

/** the bearing along which the ground through (0, 0) is levelest, 0..π, and how much gentler it is than across (0..1) */
function lieOfLand(p: Planet, f: Frame): { along: number; bias: number; up: number } {
  const z0 = groundAt(p, f, 0, 0);
  let lo = Infinity, hi = 0, along = 0, up = 0, uz = -Infinity;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI, c = Math.cos(a), s = Math.sin(a);
    let g = 0;
    for (const r of [30, 65]) {
      const za = groundAt(p, f, c * r, s * r) - z0, zb = groundAt(p, f, -c * r, -s * r) - z0;
      g += Math.abs(za) + Math.abs(zb);
      if (za > uz) { uz = za; up = a; }
      if (zb > uz) { uz = zb; up = a + Math.PI; }
    }
    if (g < lo) { lo = g; along = a; }
    if (g > hi) hi = g;
  }
  return { along, bias: hi > 1.5 ? 1 - lo / hi : 0, up };
}

/** draw the plan of st about its present centre (round the buildings that stand there) */
export function drawPlan(x: PCtx, st: Settlement): TownPlan {
  const p = x.p;
  const f = frameAt(p, st.pos);
  const seed = (st.langSeed ^ Math.imul(st.id, 0x9e37)) >>> 0;
  const rnd = (k: number) => hashFloat(seed, k, 0x70a7);
  const stand = standing(x, f, 340);
  const land = lieOfLand(p, f);
  // what the ways make for: the water, the fields, the next town
  const goals: { a: number; q: [number, number]; to: number; d: number }[] = [];
  const goal = (u: ArrayLike<number>, to: number) => {
    const q = toLocal(f, u, [0, 0]);
    const d = Math.hypot(q[0], q[1]);
    if (d > 25) goals.push({ a: Math.atan2(q[1], q[0]), q: [q[0], q[1]], to, d });
  };
  let waterD = Infinity;
  if (st.res?.water.length) {
    goal(cellPos(p, st.res.water[0]), 1);
    waterD = goals.length ? goals[0].d : 0;
  }
  const farm = st.fields.length ? st.fields : (st.res?.fertile ?? []).slice(0, 3);
  if (farm.length) {
    const m = [0, 0, 0];
    for (const c of farm) { const q = cellPos(p, c); m[0] += q[0]; m[1] += q[1]; m[2] += q[2]; }
    const l = Math.hypot(m[0], m[1], m[2]) || 1;
    goal([m[0] / l, m[1] / l, m[2] / l], 2);
  }
  let nb: Settlement | null = null, nd = 4000;
  for (const o of x.ps.settlements) {
    if (o === st || o.fallen >= 0 || o.band) continue;
    const d = distM(p, o.pos, st.pos);
    if (d < nd) { nd = d; nb = o; }
  }
  if (nb) goal(nb.pos, 3);
  // the lay-out: the ground first (a slope or a ridge makes a street, a near shore a quay), then the people's own way,
  // then the age (straight streets are an idea of the later ages, and never everyone's)
  let style = [GREEN, LANES, STREET][Math.floor(hashFloat(st.langSeed, 0x57ee1) * 3)];
  if (waterD < 130 && rnd(1) < 0.7) style = SHORE;
  else if (land.bias > 0.45) style = STREET;
  else if (st.era >= 5 && land.bias < 0.3 && hashFloat(st.langSeed, 0x57ee2) < 0.45) style = GRID;
  const open = round1(style === GREEN ? 13 + 5 * rnd(2) : style === STREET ? 9 + 2 * rnd(2) : 10.5 + 3 * rnd(2));
  // the bearings of the main ways
  let axis = style === SHORE && goals.length ? goals[0].a + Math.PI / 2 : land.bias > 0.2 ? land.along : rnd(3) * Math.PI * 2;
  if (style !== SHORE && land.bias <= 0.2 && goals.length) axis = goals[goals.length - 1].a;
  const bend = (rnd(4) - 0.5) * 0.7;
  const dirs = style === STREET ? [axis, axis + Math.PI + bend]
    : style === SHORE ? [axis, axis + Math.PI + bend * 0.6]
    : style === GREEN ? [axis, axis + 2.1 + bend * 0.6, axis - 2.1 + bend * 0.5]
    : style === LANES ? [axis, axis + Math.PI + bend * 0.7, axis + 1.57 + bend * 0.5]
    : [axis, axis + Math.PI, axis + Math.PI / 2, axis - Math.PI / 2];
  const mains: { a: number; goal: [number, number] | null; to: number }[] = dirs.map((a) => ({ a: wrap(a), goal: null, to: 4 }));
  // each thing they go to takes the way that leaves nearest its bearing, or gets a way of its own
  for (const g of goals.sort((a, b) => b.to - a.to)) {
    let bi = -1, bd = Infinity;
    mains.forEach((m, i) => { const d = Math.abs(wrap(m.a - g.a)); if (m.to === 4 && d < bd) { bd = d; bi = i; } });
    if (bi >= 0 && bd < 0.75) { if (style !== GRID) mains[bi].a = wrap(mains[bi].a + wrap(g.a - mains[bi].a) * 0.7); mains[bi].to = g.to; mains[bi].goal = style === GRID ? null : g.q; continue; }
    if (mains.every((m) => Math.abs(wrap(m.a - g.a)) > 0.8) && mains.length < 5) mains.push({ a: g.a, goal: g.q, to: g.to });
  }
  const plan: TownPlan = { at: [st.pos[0], st.pos[1], st.pos[2]], style, open, head: 0, ways: [], craft: [0, 60], stores: [0, 24], pens: [0, 90], grown: 0, rings: [], rev: 1 };
  mains.forEach((m, i) => {
    // (a way to the water ends at the water; the others go on into the country)
    const pts = trace(x, f, Math.cos(m.a) * (open - 1), Math.sin(m.a) * (open - 1), m.a, stand, {
      len: MAIN_LEN, goal: m.goal, wander: style === GRID ? 0 : 0.6 + 0.4 * rnd(20 + i), salt: seed + 40 + i, others: plan.ways, own: null, apart: 20,
    });
    if (pts.length >= 6) plan.ways.push({ pts, from: -1, at: 0, to: m.to, use: 0, reach: 0 });
  });
  addLanes(x, f, plan, seed, stand, 0);
  // the head of the place: uphill where there is a hill, between two ways
  plan.head = Math.round(gapNear(plan, land.up) * 1000) / 1000;
  // the quarters: the stores by the way to the fields, the pens at its end, the workshops on another way, a little out
  if (plan.ways.length) {
    const idx = (to: number) => plan.ways.findIndex((w) => w.from < 0 && w.to === to);
    const fw = Math.max(0, idx(2) >= 0 ? idx(2) : idx(4));
    plan.stores = [fw, 20 + Math.round(8 * rnd(5))];
    plan.pens = [fw, Math.round(Math.min(95, wayLength(plan.ways[fw]) - 6))];
    let cw = -1;
    plan.ways.forEach((w, i) => { if (w.from < 0 && i !== fw && (cw < 0 || wayLength(w) > wayLength(plan.ways[cw]) + 20)) cw = i; });
    if (cw < 0) cw = fw;
    plan.craft = [cw, Math.round(Math.min(48 + 22 * rnd(6), Math.max(20, wayLength(plan.ways[cw]) - 8)))];
  }
  return plan;
}

/** the bearing at the middle of a gap between the main ways' mouths, nearest to `a` */
function gapNear(plan: TownPlan, a: number): number {
  const m = plan.ways.filter((w) => w.from < 0).map((w) => Math.atan2(w.pts[1], w.pts[0])).sort((p, q) => p - q);
  if (!m.length) return a;
  let best = a, bd = Infinity;
  for (let i = 0; i < m.length; i++) {
    const b = i + 1 < m.length ? m[i + 1] : m[0] + 2 * Math.PI;
    if (b - m[i] < 0.9) continue;
    // (a wide gap has room anywhere but near its two ways)
    const lo = m[i] + 0.5, hi = b - 0.5;
    const t = [a, a + 2 * Math.PI, a - 2 * Math.PI].map((v) => clamp(v, lo, hi)).sort((p, q) => Math.abs(wrap(p - a)) - Math.abs(wrap(q - a)))[0];
    const d = Math.abs(wrap(t - a));
    if (d < bd) { bd = d; best = wrap(t); }
  }
  return best;
}

/** side lanes off the main ways, from `s0` metres along them on: alternately left and right, along the slope */
function addLanes(x: PCtx, f: Frame, plan: TownPlan, seed: number, stand: number[], s0: number): void {
  const grid = plan.style === GRID;
  const gap = plan.style === STREET ? 52 : plan.style === GREEN ? 44 : plan.style === LANES ? 37 : 40;
  const mains = plan.ways.map((w, i) => ({ w, i })).filter(({ w }) => w.from < 0);
  for (const { w, i } of mains) {
    const L = wayLength(w);
    let side = hashFloat(seed, i, 0x1a4e) < 0.5 ? 1 : -1;
    for (let k = 0; ; k++) {
      const s = 24 + k * gap + (grid ? 0 : (hashFloat(seed, i, k, 0x1a4f) - 0.5) * gap * 0.35);
      if (s > L - 4) break;
      if (s < s0) { side = -side; continue; }
      wayPoint(w, s, _pt);
      const x0 = _pt.x, y0 = _pt.y, h = _pt.h;
      for (const sd of grid ? [side, -side] : [side]) {
        const a = h + sd * (grid ? Math.PI / 2 : 1.25 + 0.5 * hashFloat(seed, i, k, 0x1a50));
        const pts = trace(x, f, x0, y0, a, stand, {
          len: (plan.style === STREET ? 46 : 58) + 34 * hashFloat(seed, i, k, 0x1a51 + sd), goal: null, wander: grid ? 0 : 0.8, salt: seed + i * 97 + k * 7 + sd, others: plan.ways, own: w, apart: 27,
        });
        if (pts.length >= 6 || Math.hypot(pts[pts.length - 2] - x0, pts[pts.length - 1] - y0) > 26) plan.ways.push({ pts, from: i, at: round1(s), to: 0, use: 0, reach: 0 });
      }
      side = -side;
    }
  }
}

/** the town has filled its plan: its main ways go further out, with lanes off the new part. False when it is as large
 * as a plan gets, or nothing could be added (water or cliffs all round). */
export function growPlan(x: PCtx, st: Settlement, plan: TownPlan): boolean {
  if (plan.grown >= GROWN_MAX) return false;
  plan.grown++;
  const f = frameAt(x.p, plan.at);
  const seed = (st.langSeed ^ Math.imul(st.id, 0x9e37)) >>> 0;
  const stand = standing(x, f, 460);
  const before = plan.ways.length;
  let longer = false, from = Infinity;
  for (let i = 0; i < before; i++) {
    const w = plan.ways[i];
    if (w.from >= 0) continue;
    const L = wayLength(w);
    from = Math.min(from, L);
    if (L >= MAIN_MAX) continue;
    wayPoint(w, L, _pt);
    const ex = w.pts[w.pts.length - 2], ey = w.pts[w.pts.length - 1];
    const pts = trace(x, f, ex, ey, _pt.h, stand, { len: GROW_LEN, goal: null, wander: plan.style === GRID ? 0 : 0.7, salt: seed + 400 + i * 11 + plan.grown, others: plan.ways.filter((o) => o !== w && o.from !== i), own: null, apart: 24 });
    if (pts.length > 2) { w.pts.push(...pts.slice(2)); longer = true; }
  }
  if (longer) addLanes(x, f, plan, seed + plan.grown * 13, stand, from - 6);
  plan.rev++;
  return longer || plan.ways.length > before;
}

/** the plan of st, drawn now if it has none (a new town, or one of an older save), or if its heart moved */
export function planOf(x: PCtx, st: Settlement): TownPlan {
  const pl = st.plan;
  if (pl && distM(x.p, pl.at, st.pos) < 1) return pl;
  return (st.plan = drawPlan(x, st));
}

// ───────────────────────────── plots ─────────────────────────────

export type PlotClass = 'home' | 'civic' | 'hearth' | 'well' | 'craft' | 'store' | 'pen' | 'works';

export function plotClass(fn: string): PlotClass {
  switch (fn) {
    case 'shelter': case 'habitat': return 'home';
    case 'hearth': return 'hearth';
    case 'well': return 'well';
    case 'temple': case 'market': case 'library': case 'school': case 'idol': return 'civic';
    case 'kiln': case 'furnace': case 'forge': case 'oven': case 'workshop': case 'mill': return 'craft';
    case 'store': return 'store';
    case 'pen': return 'pen';
    default: return 'works';
  }
}

export interface Plot { x: number; y: number; /** yaw of the door */ rot: number; score: number }

/** a place to stand between the way's edge and the front wall (m), nearest and furthest */
const SETBACK = [1.2, 3.4];
/** a cluster of houses, and the gap of garden and trees before the next (m along the way) */
const CLUSTER = 34, CLUSTER_GAP = 11;

/**
 * Where a building of `cls` and footprint `fp` could stand, best first (a pure function of the plan and what stands: the
 * caller checks ground, water, fields and clearance in this order and takes the first that is free).
 * `mine`: what stands already in the plan's frame: x, y, footprint, class index (0 home, 1 other) in turn.
 */
export function plots(x: PCtx, st: Settlement, plan: TownPlan, cls: PlotClass, fp: number, mine: number[], inRing: ((x: number, y: number) => number) | null): Plot[] {
  const out: Plot[] = [];
  const seed = (st.id * 131 + st.langSeed) >>> 0;
  const half = fp * DRAWN_HALF;
  const jit = (a: number, b: number, c: number) => hashFloat(seed, a * 4096 + b, c, 0x9107);
  if (cls === 'hearth' || cls === 'well' || cls === 'civic') {
    // on the open place, or round it with the door to its middle
    const rs = cls === 'hearth' ? [2.5, 5, 7.5] : cls === 'well' ? [plan.open - 2.5, plan.open - 4.5, plan.open + 3] : [plan.open + half + 0.6, plan.open + half + 5, plan.open + half + 12];
    const want = cls === 'hearth' ? plan.head : cls === 'well' ? plan.head + 2.4 : plan.head;
    rs.forEach((r, ri) => {
      const n = cls === 'civic' ? 40 : 16;
      for (let k = 0; k < n; k++) {
        const a = plan.head + (k / n) * 2 * Math.PI;
        const X = Math.cos(a) * r, Y = Math.sin(a) * r;
        if (!offWays(plan, X, Y, half, cls !== 'hearth')) continue;
        // (a big civic building takes the head of the place, a small one stands beside it)
        const off = Math.abs(wrap(a - want));
        out.push({ x: X, y: Y, rot: yawOf(a + Math.PI), score: ri * 9 + off * (fp > 6 ? 6 : 3) + jit(k, ri, 1) });
      }
    });
    if (cls !== 'civic') return out.sort((a, b) => a.score - b.score || a.x - b.x || a.y - b.y);
  }
  // along the ways, on both sides
  const anchor = cls === 'craft' ? plan.craft : cls === 'store' ? plan.stores : cls === 'pen' ? plan.pens : null;
  const A = { x: 0, y: 0, h: 0 }, S = { x: 0, y: 0, h: 0 }, C = { x: 0, y: 0, h: 0 };
  if (plan.ways.length) {
    wayPoint(plan.ways[Math.min(plan.stores[0], plan.ways.length - 1)], plan.stores[1], S);
    wayPoint(plan.ways[Math.min(plan.craft[0], plan.ways.length - 1)], plan.craft[1], C);
    if (anchor) wayPoint(plan.ways[Math.min(anchor[0], plan.ways.length - 1)], anchor[1], A);
  }
  const rows = cls === 'home' || cls === 'civic' ? 1 : 2;
  const pt = { x: 0, y: 0, h: 0 };
  plan.ways.forEach((w, wi) => {
    const L = wayLength(w);
    const s0 = w.from < 0 ? plan.open : plan.open + w.at;
    const wayHalf = w.from < 0 ? WAY_HALF : LANE_HALF;
    for (let s = w.from < 0 ? 2 : 6; s <= L + 1; s += 3) {
      wayPoint(w, s, pt);
      for (const side of [1, -1]) {
        for (let row = 0; row < rows; row++) {
          const j = jit(wi * 512 + Math.round(s), side + 2, 7 + row);
          const back = wayHalf + SETBACK[0] + (SETBACK[1] - SETBACK[0]) * j + half + (row ? 2 * half + 4 : 0);
          const nx = -Math.sin(pt.h) * side, ny = Math.cos(pt.h) * side;
          const X = pt.x + nx * back, Y = pt.y + ny * back;
          if (!offWays(plan, X, Y, half, true)) continue;
          const path = s0 + s;
          let score = path + j * 7 + row * 9;
          if (anchor) score = Math.hypot(X - A.x, Y - A.y) + j * 5 + row * 5;
          else if (cls === 'works') score = 60 + Math.abs(path - 95) + j * 8 + row * 6;
          else if (cls === 'home') {
            // houses keep company: beside a house on the same way, with a gap of gardens and trees after every few
            const cl = ((s + 13 * (wi % 3) + (side > 0 ? 0 : 19)) % (CLUSTER + CLUSTER_GAP) + CLUSTER + CLUSTER_GAP) % (CLUSTER + CLUSTER_GAP);
            if (cl > CLUSTER) score += 46;
            let near = 0;
            for (let k = 0; k < mine.length; k += 4) {
              if (mine[k + 3] !== 0) continue;
              const d = Math.hypot(mine[k] - X, mine[k + 1] - Y);
              if (d < half + mine[k + 2] * DRAWN_HALF + 5.5) near++;
            }
            score -= Math.min(2, near) * 11;
            // the quarters of the workshops and the stores, and the head of the place, are left to them
            if (Math.hypot(X - C.x, Y - C.y) < 20) score += 38;
            if (Math.hypot(X - S.x, Y - S.y) < 13) score += 38;
            if (Math.abs(wrap(Math.atan2(Y, X) - plan.head)) < 0.55 && Math.hypot(X, Y) < plan.open + 22) score += 60;
          }
          if (inRing) { const r = inRing(X, Y); if (Math.abs(r) < half + 5) continue; if (r > 0) score += 30; }
          // (steep ground costs: a level plot before a tilted one)
          if (score < 400) out.push({ x: X, y: Y, rot: yawOf(Math.atan2(-ny, -nx)) + (plan.style === GRID ? 0 : (jit(wi * 512 + Math.round(s), side + 2, 11) - 0.5) * 0.16), score });
        }
      }
    }
  });
  return out.sort((a, b) => a.score - b.score || a.x - b.x || a.y - b.y);
}

/** a building of drawn half-width `half` at (px, py) stands clear of every way (and, `place`, of the open place) */
export function offWays(plan: TownPlan, px: number, py: number, half: number, place: boolean): boolean {
  if (place && Math.hypot(px, py) < plan.open + half - 0.5 && half > 1.6) return false;
  for (const w of plan.ways) {
    // (cheap: the way's own box is not kept, its points are few)
    wayDist(w, px, py, _d);
    if (_d.d < half + (w.from < 0 ? WAY_HALF : LANE_HALF) + 0.4) return false;
  }
  return true;
}

// ───────────────────────────── use ─────────────────────────────

/** the way a building's door gives on: the nearest one within reach, or -1 (the open place counts as none) */
export function wayOfDoor(plan: TownPlan, px: number, py: number, out: { d: number; s: number; x: number; y: number }): number {
  let bi = -1, bd = 40;
  const t = { d: 0, s: 0, x: 0, y: 0 };
  plan.ways.forEach((w, i) => {
    wayDist(w, px, py, t);
    if (t.d < bd) { bd = t.d; bi = i; out.d = t.d; out.s = t.s; out.x = t.x; out.y = t.y; }
  });
  return bi;
}

/**
 * The ways' wear: a way is trodden by those who live on it and on the lanes that leave it, over weeks (`now`: a town that
 * is set down established has its ways worn already). Returns true when a view should be told.
 */
export function wearWays(x: PCtx, st: Settlement, plan: TownPlan, now = false): boolean {
  const f = frameAt(x.p, plan.at);
  const doors = plan.ways.map(() => 0), far = plan.ways.map(() => 0);
  const o = { d: 0, s: 0, x: 0, y: 0 };
  for (const b of x.ps.of(st.id)) {
    if (b.flags & BuildingFlag.ruined || b.progress < 0.5) continue;
    const def = x.c.buildings.list[b.type];
    if (def.function === 'wall') continue;
    toLocal(f, b.pos, _l);
    if (Math.hypot(_l[0], _l[1]) < plan.open + def.footprint * DRAWN_HALF + 2) continue;
    const i = wayOfDoor(plan, _l[0], _l[1], o);
    if (i < 0) continue;
    doors[i] += def.function === 'shelter' ? 1 : 1.4;
    far[i] = Math.max(far[i], o.s + 3);
  }
  // (a way that only led into the country leads to the town that was founded on its side since)
  if (!plan.ways.some((w) => w.to === 3)) {
    let nb: Settlement | null = null, nd = 4000;
    for (const s of x.ps.settlements) { if (s === st || s.fallen >= 0 || s.band) continue; const d = distM(x.p, s.pos, st.pos); if (d < nd) { nd = d; nb = s; } }
    if (nb) {
      toLocal(f, nb.pos, _l);
      const a = Math.atan2(_l[1], _l[0]);
      let bi = -1, bd = 0.9;
      plan.ways.forEach((w, i) => { if (w.from >= 0 || w.to !== 4) return; const d = Math.abs(wrap(Math.atan2(w.pts[w.pts.length - 1], w.pts[w.pts.length - 2]) - a)); if (d < bd) { bd = d; bi = i; } });
      if (bi >= 0) plan.ways[bi].to = 3;
    }
  }
  // the lanes' people walk the main way they leave
  plan.ways.forEach((w, i) => { if (w.from >= 0 && doors[i] > 0) { doors[w.from] += doors[i] * 0.8; far[w.from] = Math.max(far[w.from], w.at); } });
  const people = x.ps.members.get(st.id)?.length ?? 0;
  let changed = false;
  plan.ways.forEach((w, i) => {
    // (the way to the water, the fields or the next town is walked to its end)
    const leads = w.from < 0 && w.to > 0 && w.to < 4 && people > 0;
    const d = doors[i] + (leads ? 3 : 0);
    const want = people > 0 && d > 0 ? 1 - Math.exp(-(d + 0.5) / (w.from < 0 ? 9 : 5)) : 0;
    const reach = d > 0 ? round1(leads ? wayLength(w) : Math.min(wayLength(w), far[i])) : 0;
    const use = now ? want : clamp(w.use + (want > w.use ? 0.045 : -0.02), 0, Math.max(want, w.use));
    const u = Math.round((want < w.use ? Math.max(use, want) : Math.min(use, want)) * 1000) / 1000;
    if (Math.abs(u - w.use) > 1e-6 || reach !== w.reach) { changed = true; w.use = u; w.reach = Math.max(reach, u > 0.02 && !now ? Math.min(w.reach, wayLength(w)) : reach); }
  });
  if (changed) plan.rev++;
  return changed;
}

/** what stands of st, in the plan's frame: x, y, footprint, 0 home / 1 other */
export function standingOf(x: PCtx, st: Settlement, plan: TownPlan): number[] {
  const f = frameAt(x.p, plan.at);
  const out: number[] = [];
  for (const b of x.ps.of(st.id)) {
    if (b.flags & BuildingFlag.ruined) continue;
    const def = x.c.buildings.list[b.type];
    if (def.function === 'wall') continue;
    toLocal(f, b.pos, _l);
    out.push(_l[0], _l[1], def.footprint, def.function === 'shelter' ? 0 : 1);
  }
  return out;
}
