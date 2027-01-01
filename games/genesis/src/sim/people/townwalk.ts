// GENESIS — walking in a town (stage 1 TOWN): from a door to the way, along the ways, out by a gate; not straight
// through houses and walls. Stateless: given where a walker stands and where the leg would end, `townStep` names the next
// corner of the route (or nothing: go straight), so a leg is cut short there and the next one starts from it. Each
// corner is nearer the goal along the ways than the last, so a route always ends.

import type { PCtx } from './ctx.ts';
import type { Settlement } from './state.ts';
import { frameAt, toLocal, toWorld, wayDist, wayLength, wayPoint, LANE_HALF, WAY_HALF, type Frame, type TownPlan } from './townplan.ts';
import { outsideOf, SLOT } from './townwall.ts';

interface On { way: number; d: number; s: number; x: number; y: number }
const _t = { d: 0, s: 0, x: 0, y: 0 };
const frames = new WeakMap<TownPlan, Frame>();

function nearest(plan: TownPlan, px: number, py: number): On {
  const o: On = { way: -1, d: Infinity, s: 0, x: 0, y: 0 };
  plan.ways.forEach((w, i) => { wayDist(w, px, py, _t); if (_t.d < o.d) { o.way = i; o.d = _t.d; o.s = _t.s; o.x = _t.x; o.y = _t.y; } });
  return o;
}

/**
 * The way a walker at (px, py) is on. Where two meet, the one further along the route counts (`rg`: the goal's way first,
 * then those it leaves), off the route the one nearer the open place: so a corner once passed is never walked back to.
 */
function standsOn(plan: TownPlan, px: number, py: number, rg: number[]): On {
  const near = nearest(plan, px, py);
  if (near.d > ON) return near;
  let best = near, rank = Infinity;
  plan.ways.forEach((w, i) => {
    wayDist(w, px, py, _t);
    if (_t.d > ON) return;
    const k = rg.indexOf(i), r = k >= 0 ? k : 10 + roots(plan, i).length;
    if (r < rank || (r === rank && _t.d < best.d)) { rank = r; best = { way: i, d: _t.d, s: _t.s, x: _t.x, y: _t.y }; }
  });
  return best;
}
/** a walker this near a way's middle is on it (m) */
const ON = 2.4;

/** the longest a straight run is before the next corner (m) */
const RUN = 45;
const _p = { x: 0, y: 0, h: 0 };

/** the furthest point along way `w` from `s` toward `to` that a straight walk reaches without leaving the way */
function along(plan: TownPlan, wi: number, s: number, to: number, side: number): [number, number] {
  const w = plan.ways[wi], dir = to > s ? 1 : -1, half = (w.from < 0 ? WAY_HALF : LANE_HALF) * 0.55 * side;
  wayPoint(w, s, _p);
  const ax = _p.x, ay = _p.y;
  let end = s;
  for (let q = s + dir * 6; ; q += dir * 6) {
    const last = dir > 0 ? q >= to : q <= to;
    const e = last ? to : q;
    wayPoint(w, e, _p);
    // (the middle of the run still on the way)
    const m = wayDist(w, (ax + _p.x) / 2, (ay + _p.y) / 2, _t).d;
    if (Math.abs(e - s) > 6 && (m > 1.2 || Math.abs(e - s) > RUN)) break;
    end = e;
    if (last) break;
  }
  wayPoint(w, end, _p);
  return [_p.x - Math.sin(_p.h) * half, _p.y + Math.cos(_p.h) * half];
}

/** the ways from way `i` back to the open place */
function roots(plan: TownPlan, i: number): number[] {
  const out = [i];
  while (plan.ways[i].from >= 0 && out.length < 8) { i = plan.ways[i].from; out.push(i); }
  return out;
}

/** the next corner from (ax, ay) to (gx, gy) by the ways, or null: straight on */
export function corner(plan: TownPlan, ax: number, ay: number, gx: number, gy: number, side: number): [number, number] | null {
  const c = nextCorner(plan, ax, ay, gx, gy, side), line = plan.rings[plan.rings.length - 1]?.line;
  // (between two places within the wall nobody goes out by one gate to come back by it, where the goal's way runs on outside)
  if (c && line && outsideOf(line, c[0], c[1]) > -1 && outsideOf(line, ax, ay) < 0 && outsideOf(line, gx, gy) < 0) return [gx, gy];
  return c;
}

function nextCorner(plan: TownPlan, ax: number, ay: number, gx: number, gy: number, side: number): [number, number] | null {
  const ring = plan.rings.length ? plan.rings[plan.rings.length - 1] : null;
  if (ring) {
    const ia = outsideOf(ring.line, ax, ay), ig = outsideOf(ring.line, gx, gy);
    if ((ia < -1.5) !== (ig < -1.5)) {
      // in or out by the gate that is the least way round
      const S = ring.slots;
      let bx = 0, by = 0, nx = 0, ny = 0, bd = Infinity;
      for (let k = 0; k < S.length; k += SLOT) {
        if (S[k + 4] <= 0) continue;
        const d = Math.hypot(S[k] - ax, S[k + 1] - ay) + Math.hypot(S[k] - gx, S[k + 1] - gy);
        if (d >= bd) continue;
        // (out of the ring is to the right of the piece's run, counter-clockwise)
        const a = Math.PI / 2 - S[k + 2];
        bd = d; bx = S[k]; by = S[k + 1]; nx = Math.sin(a); ny = -Math.cos(a);
      }
      if (bd < Infinity) {
        const out: [number, number] = [bx + nx * 5, by + ny * 5], inn: [number, number] = [bx - nx * 5, by - ny * 5];
        if (ia < -1.5) { if (Math.hypot(inn[0] - ax, inn[1] - ay) < 2.5 || ia > -4.5 && Math.hypot(bx - ax, by - ay) < 6) return out; gx = inn[0]; gy = inn[1]; }
        else {
          if (Math.hypot(out[0] - ax, out[1] - ay) < 2.5 || Math.hypot(bx - ax, by - ay) < 5.2) return inn;
          // round the outside of the wall to the gate
          return around(ring.line, ax, ay, out[0], out[1]) ?? out;
        }
      }
    } else if (ia > 1) return around(ring.line, ax, ay, gx, gy);
  }
  const D = Math.hypot(gx - ax, gy - ay);
  if (D < 10 || !plan.ways.length) return D > 2 ? [gx, gy] : null;
  const G = nearest(plan, gx, gy);
  const inPlace = Math.hypot(ax, ay) < plan.open + 0.5, goalInPlace = Math.hypot(gx, gy) < plan.open + 1;
  if (inPlace && goalInPlace) return [gx, gy];
  const rg = goalInPlace ? [] : roots(plan, G.way);
  const A = standsOn(plan, ax, ay, rg);
  // far from every way: straight to it, or on
  if (!inPlace && A.d > 40) return [gx, gy];
  if (!inPlace) {
    if (A.d > ON) {
      // the step from the door to the way (not when the goal itself is nearer than the way)
      if (D < A.d + G.d) return [gx, gy];
      return [A.x, A.y];
    }
    const w = plan.ways[A.way];
    let to: number;
    const k = rg.indexOf(A.way);
    if (k === 0) to = G.s;
    else if (k > 0) to = plan.ways[rg[k - 1]].at;
    else to = 0;
    if (Math.abs(to - A.s) > 2.6) return along(plan, A.way, A.s, to, side);
    if (k === 0) return [gx, gy];
    // onto the lane that leaves here, or off this one's mouth onto the way it left
    if (k > 0) return along(plan, rg[k - 1], 0, Math.min(8, wayLength(plan.ways[rg[k - 1]])), side);
    if (w.from >= 0) {
      const m = w.from, j = rg.indexOf(m), t2 = j === 0 ? G.s : j > 0 ? plan.ways[rg[j - 1]].at : 0;
      if (Math.abs(t2 - w.at) < 2.6) return j === 0 ? [gx, gy] : j > 0 ? along(plan, rg[j - 1], 0, 8, side) : [plan.ways[m].pts[0], plan.ways[m].pts[1]];
      return along(plan, m, w.at, t2, side);
    }
  }
  if (goalInPlace) return [gx, gy];
  // over the open place to the mouth of the way the goal lies on
  const m = plan.ways[rg[rg.length - 1]];
  if (Math.hypot(m.pts[0] - ax, m.pts[1] - ay) > 2.5) return [m.pts[0], m.pts[1]];
  const last = rg.length > 1 ? plan.ways[rg[rg.length - 2]].at : G.s;
  // (a door by the way's very mouth)
  if (rg.length === 1 && last < 5) return [gx, gy];
  return along(plan, rg[rg.length - 1], 0, Math.max(4, last), side);
}

/** outside the ring: the next corner round it when the straight line to (gx, gy) would cut through, else null */
function around(H: number[], ax: number, ay: number, gx: number, gy: number): [number, number] | null {
  let cuts = false;
  for (let k = 1; k < 16 && !cuts; k++) cuts = outsideOf(H, ax + ((gx - ax) * k) / 16, ay + ((gy - ay) * k) / 16) < 0;
  if (!cuts) return null;
  const n = H.length / 2;
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += H[i * 2] / n; cy += H[i * 2 + 1] / n; }
  const aa = Math.atan2(ay - cy, ax - cx), ag = Math.atan2(gy - cy, gx - cx);
  const turn = Math.atan2(Math.sin(ag - aa), Math.cos(ag - aa)) >= 0 ? 1 : -1;
  // the corner of the wall next round on the shorter side, a few metres clear of it
  let best = -1, bd = Infinity;
  for (let i = 0; i < n; i++) {
    const a = Math.atan2(H[i * 2 + 1] - cy, H[i * 2] - cx);
    const d = (Math.atan2(Math.sin(a - aa), Math.cos(a - aa)) * turn);
    if (d > 0.09 && d < bd) { bd = d; best = i; }
  }
  if (best < 0) return null;
  const r = Math.hypot(H[best * 2] - cx, H[best * 2 + 1] - cy) || 1;
  return [H[best * 2] + ((H[best * 2] - cx) / r) * 5, H[best * 2 + 1] + ((H[best * 2 + 1] - cy) / r) * 5];
}

/** a point of st's town: on its open place or near one of its ways, or within its wall */
export function inTown(x: PCtx, st: Settlement, u: ArrayLike<number>): boolean {
  const plan = st.plan;
  if (!plan || st.band || !plan.ways.length) return false;
  const R = x.p.st.radius;
  if (Math.abs(u[0] - plan.at[0]) + Math.abs(u[1] - plan.at[1]) + Math.abs(u[2] - plan.at[2]) > (REACH * 1.7) / R) return false;
  let f = frames.get(plan);
  if (!f || f.R !== R) frames.set(plan, (f = frameAt(x.p, plan.at)));
  toLocal(f, u, _g);
  if (Math.hypot(_g[0], _g[1]) < plan.open + 25) return true;
  if (plan.rings.length) return outsideOf(plan.rings[plan.rings.length - 1].line, _g[0], _g[1]) < 4;
  return plan.ways.some((w) => wayDist(w, _g[0], _g[1], _t).d < 26);
}

const _a = [0, 0], _g = [0, 0];
/** how far (m) from a town's heart its ways are followed */
const REACH = 330;

/**
 * The next corner of a walk in st's town from `a` toward `goal` (unit vectors): written into `goal` and true, or false
 * and `goal` untouched when the walk goes straight on.
 */
export function townStep(x: PCtx, st: Settlement, a: ArrayLike<number>, goal: number[], id: number): boolean {
  const plan = st.plan;
  if (!plan || st.band || !plan.ways.length) return false;
  const R = x.p.st.radius;
  if (Math.abs(a[0] - plan.at[0]) + Math.abs(a[1] - plan.at[1]) + Math.abs(a[2] - plan.at[2]) > (REACH * 1.7) / R) return false;
  let f = frames.get(plan);
  if (!f || f.R !== R) frames.set(plan, (f = frameAt(x.p, plan.at)));
  toLocal(f, a, _a); toLocal(f, goal, _g);
  if (Math.hypot(_a[0], _a[1]) > REACH) return false;
  const c = corner(plan, _a[0], _a[1], _g[0], _g[1], ((id % 7) - 3) / 3);
  if (!c) return false;
  const to = Math.hypot(c[0] - _a[0], c[1] - _a[1]), left = Math.hypot(c[0] - _g[0], c[1] - _g[1]);
  if (left < 1.2 || to < 1.5) return false;
  toWorld(f, c[0], c[1], goal);
  return true;
}
