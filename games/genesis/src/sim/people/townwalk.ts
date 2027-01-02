// GENESIS — walking in a town (stage 1 TOWN): from a door to the way, along the ways, out by a gate; not straight
// through houses and walls. The ways carry POSTS every few metres; which post comes next on the way to which other is
// worked out once for the whole town (and thrown away when its ways change), so a walker's next corner is read from a
// table. It is a question with one answer for a place and a goal: nothing of it is saved, and a world read from a save
// walks the same. Each post is nearer the goal along the ways than the last, so a walk always ends.

import type { PCtx } from './ctx.ts';
import type { Settlement } from './state.ts';
import { frameAt, wayLength, LANE_HALF, WAY_HALF, type Frame, type TownPlan } from './townplan.ts';
import { outsideOf, SLOT } from './townwall.ts';

interface On { way: number; d: number; s: number; x: number; y: number }
const _t = { d: 0, s: 0, x: 0, y: 0 };
/** (Math.hypot is many times slower) */
const hyp = (a: number, b: number): number => Math.sqrt(a * a + b * b);
/** townplan.ts toLocal / toWorld without Math.hypot (the greater part of a leg's cost) */
function local(f: Frame, u: ArrayLike<number>, out: number[]): void {
  const e = f.e, n = f.n, c = f.c, a = u[0], b = u[1], d = u[2];
  const x = a * e[0] + d * e[2], y = a * n[0] + b * n[1] + d * n[2], s = Math.sqrt(x * x + y * y);
  const k = s < 1e-12 ? 0 : (Math.atan2(s, a * c[0] + b * c[1] + d * c[2]) * f.R) / s;
  out[0] = x * k; out[1] = y * k;
}
function world(f: Frame, x: number, y: number, out: number[]): void {
  const r = Math.sqrt(x * x + y * y), e = f.e, n = f.n, c = f.c;
  if (r < 1e-6) { out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; return; }
  const a = r / f.R, cs = Math.cos(a), sn = Math.sin(a) / r;
  const X = c[0] * cs + (e[0] * x + n[0] * y) * sn, Y = c[1] * cs + n[1] * y * sn, Z = c[2] * cs + (e[2] * x + n[2] * y) * sn;
  const l = Math.sqrt(X * X + Y * Y + Z * Z);
  out[0] = X / l; out[1] = Y / l; out[2] = Z / l;
}

/** what is worked out once for a plan as it stands (thrown away when its ways or its wall change, never saved: every
 * number in it follows from the plan alone, so a world read from a save walks as one that never stopped) */
interface Known {
  /** its own number (a walker's memory holds it) */
  no: number;
  rev: number; ways: number; rings: number;
  /** what it was worked out from (shapeOf): the plan's count also goes up when a way is only trodden wider */
  shape: Float64Array;
  /** each way's box (x0 x1 y0 y1) */
  box: Float64Array;
  /** each way's pieces: six numbers each, ax ay bx by length-squared length */
  seg: Float64Array[];
  /** each piece's true length and bearing (wayPoint's own numbers) */
  len: Float64Array[]; head: Float64Array[];
  /** the ways from each back to the open place */
  roots: number[][];
  /** the wall's sides: the unit normal out and its reach (none: no wall) */
  sides: Float64Array;
  /** the gates: x, y and the direction out */
  gates: Float64Array;
  /** the posts: x, y, the way's bearing there and its half width; the first post of each way (and the end) */
  posts: Float64Array; first: Int32Array;
  /** each post's way, and the first post on the same spot */
  wayOf: Int16Array; same: Int16Array;
  /** the table: the post after each (row) on the way to each other way (column; the last: the open place) + 2; 0 = not asked yet */
  next: Int16Array;
  /** whether the run from each post back and on to the 1st .. SPANth after it is straight: 0 not asked yet, 1 no, 2 yes */
  run: Uint8Array;
  /** each post for each of the seven sides: its unit vector and its x, y, its cell (-1: not asked yet) and whether it lies well within the wall */
  vec: Float64Array; cell: Int32Array; well: Uint8Array;
  /** which cells lie in the town: 0 not asked yet, 1 no, 2 yes */
  cells: Uint8Array | null;
  frame: Frame | null;
  /** places people are bound for, as last worked out (a walk asks the same one at every corner) */
  ends: (End | undefined)[];
}
interface End { x: number; y: number; on: On | null; /** metres outside the wall */ out: number }
const NONE = new Float64Array(0), NONE16 = new Int16Array(0);
let made = 0;
const known = new WeakMap<TownPlan, Known>();
/** the town last asked about */
let lastPlan: TownPlan | null = null, lastK: Known | null = null;
/** the lines a plan is made of: its ways, and its wall with the gates */
function shapeOf(plan: TownPlan): Float64Array {
  const o: number[] = [...plan.at, plan.open, plan.ways.length, plan.rings.length];
  for (const w of plan.ways) { o.push(w.from, w.at, w.pts.length); for (const v of w.pts) o.push(v); }
  const r = plan.rings[plan.rings.length - 1];
  if (r) { for (const v of r.line) o.push(v); for (const v of r.slots) o.push(v); }
  return Float64Array.from(o);
}
function knownOf(plan: TownPlan): Known {
  const had: Known | null | undefined = lastPlan === plan ? lastK : known.get(plan);
  if (had && had.rev === plan.rev && had.ways === plan.ways.length && had.rings === plan.rings.length) { lastPlan = plan; lastK = had; return had; }
  const shape = shapeOf(plan);
  if (had && had.shape.length === shape.length && had.shape.every((v, i) => v === shape[i])) { had.rev = plan.rev; lastPlan = plan; lastK = had; return had; }
  const n = plan.ways.length, box = new Float64Array(n * 4), seg: Float64Array[] = [], len: Float64Array[] = [], head: Float64Array[] = [], root: number[][] = [];
  plan.ways.forEach((w, i) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const P = w.pts, m = Math.max(0, P.length / 2 - 1), S = new Float64Array(m * 6), L = new Float64Array(m), H = new Float64Array(m);
    for (let q = 0; q < P.length; q += 2) { x0 = Math.min(x0, P[q]); x1 = Math.max(x1, P[q]); y0 = Math.min(y0, P[q + 1]); y1 = Math.max(y1, P[q + 1]); }
    for (let q = 0; q < m; q++) {
      const bx = P[q * 2 + 2] - P[q * 2], by = P[q * 2 + 3] - P[q * 2 + 1];
      S[q * 6] = P[q * 2]; S[q * 6 + 1] = P[q * 2 + 1]; S[q * 6 + 2] = bx; S[q * 6 + 3] = by; S[q * 6 + 4] = bx * bx + by * by; S[q * 6 + 5] = Math.sqrt(bx * bx + by * by);
      L[q] = Math.hypot(bx, by); H[q] = Math.atan2(by, bx);
    }
    box[i * 4] = x0; box[i * 4 + 1] = x1; box[i * 4 + 2] = y0; box[i * 4 + 3] = y1;
    seg.push(S); len.push(L); head.push(H);
    const out = [i];
    let k = i;
    while (plan.ways[k].from >= 0 && out.length < 8) { k = plan.ways[k].from; out.push(k); }
    root.push(out);
  });
  const posts: number[] = [], first = new Int32Array(n + 1);
  plan.ways.forEach((w, i) => {
    first[i] = posts.length / 4;
    let L = 0;
    for (const l of len[i]) L += l;
    const m = Math.max(1, Math.round(L / POST));
    for (let q = 0; q <= m; q++) { pointAt({ len, head } as Known, plan, i, Math.min(L, q * POST), _p); posts.push(_p.x, _p.y, _p.h, w.from < 0 ? WAY_HALF : LANE_HALF); }
  });
  first[n] = posts.length / 4;
  const ring = plan.rings[plan.rings.length - 1], line = ring?.line, gates: number[] = [];
  // (out of the ring is to the right of the piece's run, counter-clockwise)
  if (ring) for (let k = 0; k < ring.slots.length; k += SLOT) if (ring.slots[k + 4] > 0) { const a = Math.PI / 2 - ring.slots[k + 2]; gates.push(ring.slots[k], ring.slots[k + 1], Math.sin(a), -Math.cos(a)); }
  const sides: number[] = [];
  if (line) for (let i = 0; i < line.length; i += 2) {
    const j = (i + 2) % line.length, bx = line[j] - line[i], by = line[j + 1] - line[i + 1], L = Math.sqrt(bx * bx + by * by);
    if (L > 1e-9) sides.push(by / L, -bx / L, (by * line[i] - bx * line[i + 1]) / L);
  }
  const k: Known = {
    no: ++made, shape, rev: plan.rev, ways: n, rings: plan.rings.length, box, seg, len, head, roots: root, gates: Float64Array.from(gates), sides: Float64Array.from(sides), posts: Float64Array.from(posts), first, wayOf: Int16Array.from({ length: posts.length / 4 }, (_, q) => { let w = 0; while (first[w + 1] <= q) w++; return w; }), same: NONE16, next: new Int16Array((posts.length / 4) * (n + 1)), run: new Uint8Array((posts.length / 4) * 2 * SPAN), vec: NONE, cell: new Int32Array(0), well: new Uint8Array(0), cells: null, frame: null, ends: new Array(512),
  };
  k.same = sameSpots(k.posts);
  k.vec = new Float64Array((posts.length / 4) * 35); k.cell = new Int32Array((posts.length / 4) * 7).fill(-1); k.well = new Uint8Array((posts.length / 4) * 7);
  known.set(plan, k);
  lastPlan = plan; lastK = k;
  return k;
}
/** townwall.ts outsideOf, by the wall's sides: the same within the wall, and as good as the same beyond a metre outside it
 * (only which side of a metre is asked there); 0 without a wall */
function beyond(K: Known, plan: TownPlan, x: number, y: number): number {
  const S = K.sides, n = S.length;
  if (!n) return 0;
  let h = -Infinity;
  for (let i = 0; i < n; i += 3) { const d = S[i] * x + S[i + 1] * y - S[i + 2]; if (d > h) h = d; }
  return h <= 0 || h > 1 ? h : outsideOf(plan.rings[plan.rings.length - 1].line, x, y);
}
/** wayDist / wayPoint of townplan.ts with the sums done once */
function distTo(K: Known, i: number, px: number, py: number, out: { d: number; s: number; x: number; y: number }): { d: number; s: number; x: number; y: number } {
  const S = K.seg[i];
  let best = Infinity, s = 0;
  for (let q = 0; q < S.length; q += 6) {
    const ax = S[q], ay = S[q + 1], bx = S[q + 2], by = S[q + 3], L2 = S[q + 4], L = S[q + 5];
    let t = L2 > 0 ? ((px - ax) * bx + (py - ay) * by) / L2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + bx * t, qy = ay + by * t, d = (px - qx) * (px - qx) + (py - qy) * (py - qy);
    if (d < best) { best = d; out.s = s + L * t; out.x = qx; out.y = qy; }
    s += L;
  }
  out.d = Math.sqrt(best);
  return out;
}
function pointAt(K: Known, plan: TownPlan, i: number, s: number, out: { x: number; y: number; h: number }): void {
  const P = plan.ways[i].pts, L = K.len[i], m = L.length;
  for (let q = 0; q < m; q++) {
    if (s > L[q] && q + 1 < m) { s -= L[q]; continue; }
    const t = L[q] > 0 ? Math.max(0, Math.min(1, s / L[q])) : 0;
    out.x = P[q * 2] + (P[q * 2 + 2] - P[q * 2]) * t; out.y = P[q * 2 + 1] + (P[q * 2 + 3] - P[q * 2 + 1]) * t; out.h = K.head[i][q];
    return;
  }
  out.x = P[0]; out.y = P[1]; out.h = 0;
}
/** is way i's box further than `d` from the point? */
function farther(box: Float64Array, i: number, px: number, py: number, d: number): boolean {
  const o = i * 4, dx = px < box[o] ? box[o] - px : px > box[o + 1] ? px - box[o + 1] : 0, dy = py < box[o + 2] ? box[o + 2] - py : py > box[o + 3] ? py - box[o + 3] : 0;
  return dx * dx + dy * dy > d * d;
}

function nearest(plan: TownPlan, px: number, py: number): On {
  const o: On = { way: -1, d: Infinity, s: 0, x: 0, y: 0 };
  const K = knownOf(plan), box = K.box;
  for (let i = 0; i < K.ways; i++) {
    if (farther(box, i, px, py, o.d)) continue;
    distTo(K, i, px, py, _t);
    if (_t.d < o.d) { o.way = i; o.d = _t.d; o.s = _t.s; o.x = _t.x; o.y = _t.y; }
  }
  return o;
}

/** the same for a place people are bound for or set out from, remembered (the one is the other an hour later) */
function endAt(plan: TownPlan, x: number, y: number): End {
  const K = knownOf(plan), E = K.ends, h = (Math.imul(Math.round(x * 64), 73856093) ^ Math.imul(Math.round(y * 64), 19349663)) >>> 0 & 511;
  const had = E[h];
  if (had && had.x === x && had.y === y) return had;
  return (E[h] = { x, y, on: null, out: beyond(K, plan, x, y) });
}

/** the next corner from (ax, ay) to (gx, gy) by the ways, or null: straight on */
export function corner(plan: TownPlan, ax: number, ay: number, gx: number, gy: number, side: number): [number, number] | null {
  const K = knownOf(plan), ia = endAt(plan, ax, ay).out, ig = endAt(plan, gx, gy).out;
  const c = nextCorner(plan, ax, ay, gx, gy, side, ia, ig);
  // (between two places within the wall nobody goes out by one gate to come back by it, where the goal's way runs on outside)
  if (c && ia < 0 && ig < 0 && beyond(K, plan, c[0], c[1]) > -1) return [gx, gy];
  return c;
}

function nextCorner(plan: TownPlan, ax: number, ay: number, gx: number, gy: number, side: number, ia: number, ig: number): [number, number] | null {
  const K = knownOf(plan), ring = plan.rings.length ? plan.rings[plan.rings.length - 1] : null;
  if (ring) {
    if ((ia < -1.5) !== (ig < -1.5)) {
      // in or out by the gate that is the least way round
      const S = K.gates;
      let bx = 0, by = 0, nx = 0, ny = 0, bd = Infinity;
      for (let k = 0; k < S.length; k += 4) {
        const d = hyp(S[k] - ax, S[k + 1] - ay) + hyp(S[k] - gx, S[k + 1] - gy);
        if (d < bd) { bd = d; bx = S[k]; by = S[k + 1]; nx = S[k + 2]; ny = S[k + 3]; }
      }
      if (bd < Infinity) {
        const out: [number, number] = [bx + nx * 5, by + ny * 5], inn: [number, number] = [bx - nx * 5, by - ny * 5];
        if (ia < -1.5) { if (hyp(inn[0] - ax, inn[1] - ay) < 2.5 || ia > -4.5 && hyp(bx - ax, by - ay) < 6) return out; gx = inn[0]; gy = inn[1]; }
        else {
          if (hyp(out[0] - ax, out[1] - ay) < 2.5 || hyp(bx - ax, by - ay) < 5.2) return inn;
          // round the outside of the wall to the gate
          return around(ring.line, ax, ay, out[0], out[1]) ?? out;
        }
      }
    } else if (ia > 1) return around(ring.line, ax, ay, gx, gy);
  }
  let D = hyp(gx - ax, gy - ay);
  // (on a post: from the post itself, so that the table below and this say the same to the last figure)
  if (Math.abs(D - 10) < 0.2) { const q = onPost(K, ax, ay, side); if (q >= 0) { const c = place(K, q, side)!; _post = -1; D = hyp(gx - c[0], gy - c[1]); } }
  if (D < 10 || !K.ways) return D > 2 ? [gx, gy] : null;
  const end = endAt(plan, gx, gy), G = (end.on ??= nearest(plan, gx, gy));
  const inPlace = hyp(ax, ay) < plan.open + 0.5, goalInPlace = hyp(gx, gy) < plan.open + 1;
  if (inPlace && goalInPlace) return [gx, gy];
  const to = goalInPlace ? -1 : postAt(K, G.way, G.s);
  const from = endAt(plan, ax, ay), A = (from.on ??= nearest(plan, ax, ay)), at = A.d > 1.2 ? -1 : onPost(K, ax, ay, side);
  if (at >= 0) return place(K, nextPost(K, plan, at, to), side) ?? [gx, gy];
  if (inPlace) return place(K, K.first[K.roots[G.way][K.roots[G.way].length - 1]], side);
  // far from every way, or the goal nearer than the way: straight to it
  if (A.d > 40 || D < A.d + G.d) return [gx, gy];
  // from the door to the way
  const p = postAt(K, A.way, A.s), c = place(K, p, side)!;
  return hyp(c[0] - ax, c[1] - ay) > 1.6 ? c : place(K, nextPost(K, plan, p, to), side) ?? [gx, gy];
}

// ───────────────────────────── the posts ─────────────────────────────

/** metres between posts, and how many of them a straight run passes at most before the next corner */
const POST = 6, SPAN = 7;
const _p = { x: 0, y: 0, h: 0 };
/** the post last placed (-1: the last corner was none) */
let _post = -1;

/** the post nearest `s` metres along way i */
function postAt(K: Known, i: number, s: number): number {
  return K.first[i] + Math.min(K.first[i + 1] - K.first[i] - 1, Math.round(s / POST));
}
/** where a walker of `side` (-1..1) passes a post: a little to their own side of the middle */
function place(K: Known, q: number, side: number): [number, number] | null {
  if (q < 0) return null;
  _post = q;
  const P = K.posts, o = q * 4, h = P[o + 3] * 0.55 * side;
  return [P[o] - Math.sin(P[o + 2]) * h, P[o + 1] + Math.cos(P[o + 2]) * h];
}
/** the post a walker of `side` stands on (to a few centimetres), or -1 */
function onPost(K: Known, x: number, y: number, side: number): number {
  const P = K.posts;
  for (let i = 0; i < K.ways; i++) {
    if (farther(K.box, i, x, y, 1.2)) continue;
    for (let q = K.first[i]; q < K.first[i + 1]; q++) {
      const o = q * 4, dx = P[o] - x, dy = P[o + 1] - y;
      if (dx * dx + dy * dy > 1.44) continue;
      const h = P[o + 3] * 0.55 * side, c = [P[o] - Math.sin(P[o + 2]) * h, P[o + 1] + Math.cos(P[o + 2]) * h];
      if (Math.abs(c[0] - x) < 0.06 && Math.abs(c[1] - y) < 0.06) return q;
    }
  }
  return -1;
}
/** two posts on the same spot, where a lane leaves a way, are one: the first */
function sameSpots(P: Float64Array): Int16Array {
  const n = P.length / 4, o = new Int16Array(n);
  for (let q = 0; q < n; q++) { o[q] = q; for (let i = 0; i < q; i++) if (Math.abs(P[i * 4] - P[q * 4]) < 0.13 && Math.abs(P[i * 4 + 1] - P[q * 4 + 1]) < 0.13) { o[q] = i; break; } }
  return o;
}
const gap = (K: Known, a: number, b: number): number => hyp(K.posts[b * 4] - K.posts[a * 4], K.posts[b * 4 + 1] - K.posts[a * 4 + 1]);

/** the post after `a` on the way to post `b` (-1: to the open place): -1 when the goal is next */
function nextPost(K: Known, plan: TownPlan, a: number, b: number): number {
  if (b >= 0) b = K.same[b];
  let q = stepTo(K, plan, a, b);
  // (not to one a step away: on to the one after)
  for (let g = 0; g < 4 && q >= 0 && q !== b && gap(K, a, q) < 2.7; g++) q = stepTo(K, plan, q, b);
  return q;
}
function stepTo(K: Known, plan: TownPlan, a: number, b: number): number {
  if (a === b) return -1;
  const w = K.wayOf[a], wb = b < 0 ? K.ways : K.wayOf[b];
  if (w === wb) return K.same[along(K, a, b)];
  // (bound for another way, it is all one for which post of it)
  const k = a * (K.ways + 1) + wb;
  let v = K.next[k];
  if (v === 0) K.next[k] = v = toWay(K, plan, a, w, wb) + 2;
  return v - 2;
}
/** the longest straight run on a's own way toward post b (the posts between must lie close by the straight line) */
function along(K: Known, a: number, b: number): number {
  const dir = b > a ? 1 : -1;
  for (let n = Math.min(SPAN, Math.abs(b - a)); n > 1; n--) {
    const k = (a * 2 + (dir > 0 ? 1 : 0)) * SPAN + n - 1;
    let v = K.run[k];
    if (v === 0) {
      const P = K.posts, q = a + dir * n, ax = P[a * 4], ay = P[a * 4 + 1], bx = P[q * 4] - ax, by = P[q * 4 + 1] - ay, L = hyp(bx, by) || 1;
      v = 2;
      for (let m = a + dir; v === 2 && m !== q; m += dir) if (Math.abs((P[m * 4] - ax) * by - (P[m * 4 + 1] - ay) * bx) / L > 1.2) v = 1;
      K.run[k] = v;
    }
    if (v === 2) return a + dir * n;
  }
  return a + dir;
}
/** from post a of way w toward another way wb (K.ways: the open place) */
function toWay(K: Known, plan: TownPlan, a: number, w: number, wb: number): number {
  const rg = wb < K.ways ? K.roots[wb] : [], F = K.first, k = rg.indexOf(w);
  // the post this way is left at
  const to = k > 0 ? postAt(K, w, plan.ways[rg[k - 1]].at) : F[w];
  if (a !== to) return K.same[along(K, a, to)];
  // onto the lane that leaves here
  if (k > 0) { const f = F[rg[k - 1]]; return f + 1 < F[rg[k - 1] + 1] ? K.same[f + 1] : f; }
  // off a lane onto the way it left
  const m = plan.ways[w].from;
  if (m >= 0) { const q = postAt(K, m, plan.ways[w].at); return gap(K, a, q) > 3.5 || m === wb ? K.same[q] : stepTo(K, plan, q, wb < K.ways ? F[wb + 1] - 1 : -1); }
  // over the open place to the mouth of the way the goal lies on
  return rg.length ? F[rg[rg.length - 1]] : -1;
}

/** outside the ring: the next corner round it when the straight line to (gx, gy) would cut through, else null */
function around(H: number[], ax: number, ay: number, gx: number, gy: number): [number, number] | null {
  // (both beyond the same side of the wall: nothing between them)
  const m = H.length;
  for (let i = 0; i < m; i += 2) {
    const j = (i + 2) % m, bx = H[j] - H[i], by = H[j + 1] - H[i + 1];
    if (bx * (ay - H[i + 1]) - by * (ax - H[i]) < 0 && bx * (gy - H[i + 1]) - by * (gx - H[i]) < 0) return null;
  }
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
  const r = hyp(H[best * 2] - cx, H[best * 2 + 1] - cy) || 1;
  return [H[best * 2] + ((H[best * 2] - cx) / r) * 5, H[best * 2 + 1] + ((H[best * 2 + 1] - cy) / r) * 5];
}

/** a point of st's town: on its open place or near one of its ways, or within its wall */
export function inTown(x: PCtx, st: Settlement, u: ArrayLike<number>): boolean {
  const plan = st.plan;
  if (!plan || st.band || !plan.ways.length) return false;
  const R = x.p.st.radius;
  if (Math.abs(u[0] - plan.at[0]) + Math.abs(u[1] - plan.at[1]) + Math.abs(u[2] - plan.at[2]) > (REACH * 1.7) / R) return false;
  const f = (knownOf(plan).frame ??= frameAt(x.p, plan.at));
  local(f, u, _g);
  if (hyp(_g[0], _g[1]) < plan.open + 25) return true;
  if (plan.rings.length) return outsideOf(plan.rings[plan.rings.length - 1].line, _g[0], _g[1]) < 4;
  const e = endAt(plan, _g[0], _g[1]);
  return (e.on ??= nearest(plan, _g[0], _g[1])).d < 26;
}

/** the same for a cell's middle, remembered */
export function cellInTown(x: PCtx, st: Settlement, c: number): boolean {
  if (!st.plan || st.band) return false;
  const K = knownOf(st.plan), m = (K.cells ??= new Uint8Array(x.p.grid.count));
  if (m[c] === 0) { const P = x.p.grid.pos; m[c] = inTown(x, st, [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]]) ? 2 : 1; }
  return m[c] === 2;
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
  const f = (knownOf(plan).frame ??= frameAt(x.p, plan.at));
  local(f, a, _a); local(f, goal, _g);
  if (hyp(_a[0], _a[1]) > REACH) return false;
  _post = -1;
  const c = corner(plan, _a[0], _a[1], _g[0], _g[1], ((id % 7) - 3) / 3);
  if (c && c[0] === _g[0] && c[1] === _g[1]) return false;
  if (!c) return false;
  const to = hyp(c[0] - _a[0], c[1] - _a[1]), left = hyp(c[0] - _g[0], c[1] - _g[1]);
  if (left < 1.2 || to < 1.5) return false;
  world(f, c[0], c[1], goal);
  return true;
}

// ───────────────────────────── reading it off ─────────────────────────────

/** what each walker is on, fourteen numbers each: a memory only of what `townStep` has just answered (used while plan,
 * goal and place are the same): 0 the plan's shape (Known.no), 1 who, 2-4 the goal, 5-7 the place, 8-9 the goal in the
 * plan's frame, 10 its post, 11 the post stood on (-1: ask townStep), 12-13 where that is in the plan's frame */
let walks = new Float64Array(14 * 1024);
const SIDE: readonly number[] = [-3, -2, -1, 0, 1, 2, 3].map((v) => v / 3);

/** post q as walkers of side class k pass it: its place in the table, filled */
function fill(x: PCtx, K: Known, plan: TownPlan, q: number, k: number): number {
  const i = q * 7 + k;
  if (K.cell[i] < 0) {
    const c = place(K, q, SIDE[k])!;
    world((K.frame ??= frameAt(x.p, plan.at)), c[0], c[1], _n);
    K.vec[i * 5] = _n[0]; K.vec[i * 5 + 1] = _n[1]; K.vec[i * 5 + 2] = _n[2]; K.vec[i * 5 + 3] = c[0]; K.vec[i * 5 + 4] = c[1];
    K.cell[i] = x.p.cellAt(_n);
    K.well[i] = beyond(K, plan, c[0], c[1]) < -1.5 || !K.sides.length ? 1 : 0;
  }
  return i;
}
const _n = [0, 0, 0];

/** the next corner from `a` toward `goal` for walker s: into `goal`, its cell returned; -1: straight on */
export function routeStep(x: PCtx, st: Settlement, s: number, id: number, a: ArrayLike<number>, goal: number[]): number {
  const plan = st.plan!, K = knownOf(plan), side = id % 7, o = s * 14;
  if (o + 14 > walks.length) { const w = new Float64Array(Math.max(o + 14, walks.length * 2)); w.set(walks); walks = w; }
  const W = walks;
  let i = -1;
  if (W[o] === K.no && W[o + 11] >= 0 && W[o + 1] === id && W[o + 5] === a[0] && W[o + 6] === a[1] && W[o + 7] === a[2] && W[o + 2] === goal[0] && W[o + 3] === goal[1] && W[o + 4] === goal[2]) {
    // on a post, bound for one: the table
    const lx = W[o + 8], ly = W[o + 9], px = W[o + 12], py = W[o + 13];
    if (hyp(px - lx, py - ly) < 10) return -1;
    const q = nextPost(K, plan, W[o + 11], W[o + 10]);
    if (q < 0) return -1;
    i = fill(x, K, plan, q, side);
    if (!K.well[i]) i = -1;
    else {
      const cx = K.vec[i * 5 + 3], cy = K.vec[i * 5 + 4];
      if (hyp(cx - px, cy - py) < 1.5) { W[o + 11] = -1; return -1; }
      if (hyp(cx - lx, cy - ly) < 1.2) return -1;
      W[o + 11] = q; W[o + 12] = cx; W[o + 13] = cy;
    }
  }
  if (i < 0) {
    W[o] = K.no; W[o + 1] = id; W[o + 2] = goal[0]; W[o + 3] = goal[1]; W[o + 4] = goal[2]; W[o + 11] = -1;
    if (!townStep(x, st, a, goal, id)) return -1;
    const q = _post;
    if (q < 0) return x.p.cellAt(goal);
    i = fill(x, K, plan, q, side);
    const e = endAt(plan, _g[0], _g[1]);
    W[o + 8] = _g[0]; W[o + 9] = _g[1]; W[o + 12] = K.vec[i * 5 + 3]; W[o + 13] = K.vec[i * 5 + 4];
    W[o + 11] = (!K.sides.length || e.out < -1.5) && K.well[i] === 1 ? q : -1;
    W[o + 10] = e.on && hyp(_g[0], _g[1]) >= plan.open + 1 ? postAt(K, e.on.way, e.on.s) : -1;
  }
  const v = i * 5;
  W[o + 5] = Math.fround(goal[0] = K.vec[v]); W[o + 6] = Math.fround(goal[1] = K.vec[v + 1]); W[o + 7] = Math.fround(goal[2] = K.vec[v + 2]);
  return K.cell[i];
}
