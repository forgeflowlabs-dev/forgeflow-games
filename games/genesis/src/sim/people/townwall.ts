// GENESIS — a town's wall: one closed ring round the houses, with a gate where each way goes out (stage 1 TOWN).
//
// The ring is drawn once, when the first piece is wanted: the hull of the town's core buildings and a strip of free
// ground, cut into gates (where the ways cross it) and equal pieces between them; the pieces are built one after the
// other, from the gate of the first way on round. Only real water leaves a gap. (Before, each piece was set 14 m
// further out than the last building — the piece before it included — so a wall was a spiral of lone blocks 100-300 m
// out.) A town that has outgrown a finished ring draws a second one round the whole. Pieces that stand on no ring (an
// older save's) are taken down and built into it.

import type { PCtx } from './ctx.ts';
import type { Building, Settlement } from './state.ts';
import { BuildingFlag } from '../types.ts';
import { standingWater, STANDING_WATER_MAX } from './world.ts';
import { frameAt, toLocal, toWorld, wayDist, wetAt, wayLength, wayPoint, yawOf, type TownPlan, type TownRing, type TownWay } from './townplan.ts';

/** the length (m) of a piece of wall between two gates, about; and of a gate */
export const PIECE_M = 16, GATE_M = 9;
/** how much longer than its share of the ring a piece is drawn, so that it meets its neighbours (m) */
const OVERLAP = 0.7;
/** free ground (m) between the outermost houses and the wall */
const MARGIN = 9;
export const SLOT = 5;
/** the wall drawn is 1.7 × footprint long at scale 1 (render/life/catalog.ts) */
const DRAWN = 1.7;
/** buildings that stand outside a town by their nature: no wall goes round them */
const OUTSIDE = new Set(['wall', 'mine', 'dock', 'shipyard', 'pen', 'launchpad', 'gate', 'airfield', 'aqueduct', 'radio', 'factory', 'refinery', 'wonder', 'observatory']);
/** the age from which a town no longer walls in its new quarters (ERAS: gunpowder): the ring is its old town's */
const OLD_TOWN_ERA = 7;

const _l: number[] = [0, 0];

export const isWall = (x: PCtx, b: Building): boolean => x.c.buildings.list[b.type].function === 'wall';

/** the wall pieces of st that stand or are being built */
export function wallPieces(x: PCtx, st: Settlement): Building[] {
  return x.ps.of(st.id).filter((b) => !(b.flags & BuildingFlag.ruined) && isWall(x, b));
}

/** convex hull (Andrew), counter-clockwise, of x,y pairs */
function hullOf(P: [number, number][]): [number, number][] {
  const a = P.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o: [number, number], p: [number, number], q: [number, number]) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const half = (pts: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of pts) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(a), ...half(a.reverse())];
}

/** metres outside (+) or inside (-) the convex line `H` (x, y in turn, counter-clockwise) */
export function outsideOf(H: number[], px: number, py: number): number {
  let d = Infinity, inside = true;
  const n = H.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = H[i * 2], ay = H[i * 2 + 1], bx = H[j * 2] - ax, by = H[j * 2 + 1] - ay;
    const L2 = bx * bx + by * by || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * bx + (py - ay) * by) / L2));
    const ex = px - ax - bx * t, ey = py - ay - by * t, e = ex * ex + ey * ey;
    if (e < d) d = e;
    if (bx * (py - ay) - by * (px - ax) < 0) inside = false;
  }
  d = Math.sqrt(d);
  return inside ? -d : d;
}

/** the signed distance to the town's outermost ring, or null when it has none */
export function ringTest(plan: TownPlan): ((x: number, y: number) => number) | null {
  if (!plan.rings.length) return null;
  const rings = plan.rings;
  return (px, py) => {
    // (keep off every ring's line; "outside" is outside the last)
    let near = Infinity;
    for (const r of rings) { const d = outsideOf(r.line, px, py); if (Math.abs(d) < Math.abs(near)) near = d; }
    const last = outsideOf(rings[rings.length - 1].line, px, py);
    return Math.abs(near) < 14 ? near : last;
  };
}

/** the buildings a ring goes round, in the plan's frame: x, y, footprint */
function core(x: PCtx, st: Settlement, plan: TownPlan): [number, number, number][] {
  const f = frameAt(x.p, plan.at);
  const all: { x: number; y: number; fp: number; r: number }[] = [];
  for (const b of x.ps.of(st.id)) {
    if (b.flags & BuildingFlag.ruined) continue;
    const def = x.c.buildings.list[b.type];
    if (OUTSIDE.has(def.function)) continue;
    toLocal(f, b.pos, _l);
    all.push({ x: _l[0], y: _l[1], fp: def.footprint, r: Math.hypot(_l[0], _l[1]) });
  }
  if (!all.length) return [[0, 0, plan.open]];
  all.sort((a, b) => a.r - b.r);
  const q = all[Math.min(all.length - 1, Math.floor(all.length * (st.era >= OLD_TOWN_ERA ? 0.55 : 0.85)))].r;
  const reach = st.era >= OLD_TOWN_ERA ? q + 4 : Math.max(q * 1.25 + 8, 34);
  return [[0, 0, plan.open], ...all.filter((b) => b.r <= reach).map((b) => [b.x, b.y, b.fp] as [number, number, number])];
}

/** draw a ring round the town as it stands (it does not build it) */
export function drawRing(x: PCtx, st: Settlement, plan: TownPlan): TownRing {
  const f = frameAt(x.p, plan.at);
  const pts: [number, number][] = [];
  const add = (cx: number, cy: number, r: number) => { for (let k = 0; k < 12; k++) pts.push([cx + Math.cos(k * Math.PI / 6) * r, cy + Math.sin(k * Math.PI / 6) * r]); };
  const inner = plan.rings.length ? plan.rings[plan.rings.length - 1].line : null;
  for (const [cx, cy, fp] of core(x, st, plan)) add(cx, cy, fp * 0.85 + MARGIN);
  // (a second ring stands well clear of the first)
  if (inner) for (let i = 0; i < inner.length; i += 2) { const r = Math.hypot(inner[i], inner[i + 1]) || 1; pts.push([inner[i] * (1 + 22 / r), inner[i + 1] * (1 + 22 / r)]); }
  let H = hullOf(pts);
  // a building the line would cut through is taken inside, or the line goes round it
  for (let round = 0; round < 4; round++) {
    const flat = H.flat();
    let hit = false;
    for (const b of x.ps.buildings) {
      if (b.flags & BuildingFlag.ruined || isWall(x, b)) continue;
      if (Math.abs(b.pos[0] - plan.at[0]) + Math.abs(b.pos[1] - plan.at[1]) + Math.abs(b.pos[2] - plan.at[2]) > 900 / f.R) continue;
      toLocal(f, b.pos, _l);
      const fp = x.c.buildings.list[b.type].footprint * 0.85;
      if (Math.abs(outsideOf(flat, _l[0], _l[1])) < fp + 2.5) { add(_l[0], _l[1], fp + 5); hit = true; }
    }
    // (a main way keeps clear of the wall until it goes out)
    for (const w of plan.ways) {
      if (w.from >= 0) continue;
      const L = wayLength(w);
      let last = 0;
      const q = { x: 0, y: 0, h: 0 };
      for (let s = 0; s <= L; s += 4) { wayPoint(w, s, q); if (outsideOf(flat, q.x, q.y) <= 0) last = s; }
      for (let s = 0; s < last - 12; s += 4) { wayPoint(w, s, q); if (outsideOf(flat, q.x, q.y) > -5) { add(q.x, q.y, 7); hit = true; } }
    }
    if (!hit) break;
    H = hullOf(pts);
  }
  // round to a tenth of a metre, drop slivers
  const line: number[] = [];
  for (const [a, b] of H) {
    const n = line.length;
    if (n && Math.hypot(line[n - 2] - a, line[n - 1] - b) < 1.5) continue;
    line.push(Math.round(a * 10) / 10, Math.round(b * 10) / 10);
  }
  const n = line.length / 2;
  const cum = [0];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; cum.push(cum[i] + Math.hypot(line[j * 2] - line[i * 2], line[j * 2 + 1] - line[i * 2 + 1])); }
  const P = cum[n];
  const at = (s: number): [number, number] => {
    s = ((s % P) + P) % P;
    let i = 0;
    while (i < n - 1 && cum[i + 1] < s) i++;
    const j = (i + 1) % n, L = cum[i + 1] - cum[i] || 1, t = (s - cum[i]) / L;
    return [line[i * 2] + (line[j * 2] - line[i * 2]) * t, line[i * 2 + 1] + (line[j * 2 + 1] - line[i * 2 + 1]) * t];
  };
  // where the ways go through
  const gates: number[] = [];
  const crossing = (w: TownWay): { s: number; along: number } | null => {
    // (the last crossing outward: a way that leaves and comes back has one gate)
    let s0 = 0, found: { s: number; along: number } | null = null;
    const Q = w.pts;
    for (let i = 0; i + 3 < Q.length; i += 2) {
      const L = Math.hypot(Q[i + 2] - Q[i], Q[i + 3] - Q[i + 1]);
      const a = outsideOf(line, Q[i], Q[i + 1]), b = outsideOf(line, Q[i + 2], Q[i + 3]);
      if (a <= 0 && b > 0) {
        const t = a / (a - b), qx = Q[i] + (Q[i + 2] - Q[i]) * t, qy = Q[i + 1] + (Q[i + 3] - Q[i + 1]) * t;
        let best = 0, bd = Infinity;
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n, ax = line[k * 2], ay = line[k * 2 + 1], bx = line[j * 2] - ax, by = line[j * 2 + 1] - ay;
          const L2 = bx * bx + by * by || 1, u = Math.max(0, Math.min(1, ((qx - ax) * bx + (qy - ay) * by) / L2));
          const d = Math.hypot(qx - ax - bx * u, qy - ay - by * u);
          if (d < bd) { bd = d; best = cum[k] + Math.sqrt(L2) * u; }
        }
        found = { s: best, along: s0 + L * t };
      }
      s0 += L;
    }
    return found;
  };
  const far = (s: number) => gates.every((g) => { const d = Math.abs(((s - g) % P + P * 1.5) % P - P / 2); return d > GATE_M * 2.5; });
  const doorsOut = (w: TownWay, along: number) => x.ps.of(st.id).some((b) => {
    if (b.flags & BuildingFlag.ruined || isWall(x, b)) return false;
    toLocal(f, b.pos, _l);
    const d = wayDist(w, _l[0], _l[1]);
    return d.d < 14 && d.s > along + 4;
  });
  // (no way is led through a house)
  const solid: number[] = [];
  for (const b of x.ps.of(st.id)) {
    if (b.flags & BuildingFlag.ruined || isWall(x, b)) continue;
    toLocal(f, b.pos, _l);
    solid.push(_l[0], _l[1], x.c.buildings.list[b.type].footprint * 0.85 + 1.6);
  }
  const clearOf = (pts: number[]): boolean => {
    const t: TownWay = { pts, from: -1, at: 0, to: 0, use: 0, reach: 0 };
    for (let i = 0; i < solid.length; i += 3) if (wayDist(t, solid[i], solid[i + 1]).d < solid[i + 2]) return false;
    return true;
  };
  for (const w of plan.ways) {
    let c = crossing(w);
    if (!c && w.from < 0) {
      // (a main way that gives out right at the wall is led on through a gate, or, with water beyond, ends well before it)
      const L = wayLength(w), e = wayPoint(w, L), o = outsideOf(line, e.x, e.y);
      if (o > -8 && o <= 0) {
        const r = 9 - o, q = [r1(e.x + Math.cos(e.h) * r), r1(e.y + Math.sin(e.h) * r)];
        if (wetAt(x.p, f, q[0], q[1]) <= 0.12 && wetAt(x.p, f, (q[0] + e.x) / 2, (q[1] + e.y) / 2) <= 0.12 && clearOf([e.x, e.y, ...q])) { w.pts.push(...q); c = crossing(w); }
        if (!c) cutWay(w, Math.max(6, L - 10 - o));
      }
    }
    if (!c) continue;
    if (far(c.s) && (w.from < 0 || doorsOut(w, c.along))) {
      gates.push(c.s);
      for (const k of [1, 0.75, 0.5, 0.35, 0.2]) if (square(w, c.along, at(c.s), at(c.s + 1), k, clearOf)) break;
      continue;
    }
    // (a second way beside a gate goes out by that gate)
    if (w.from < 0) {
      const g = gates.slice().sort((a, b) => Math.abs(a - c.s) - Math.abs(b - c.s))[0];
      cutWay(w, Math.max(6, c.along - 12));
      const q = at(g), n1 = at(g + 1), dx = n1[0] - q[0], dy = n1[1] - q[1];
      const more = [r1(q[0] - dy * 6), r1(q[1] + dx * 6), r1(q[0] + dy * 6), r1(q[1] - dx * 6)];
      if (clearOf([...w.pts.slice(-2), ...more])) w.pts.push(...more);
      continue;
    }
    // a lane no one lives on beyond the wall ends short of it
    if (w.from >= 0) cutWay(w, Math.max(6, c.along - 4));
  }
  if (!gates.length) {
    // no way comes this far yet: the longest main way is carried on to a gate of its own
    let bi = -1, bl = -1;
    plan.ways.forEach((w, i) => { const L = wayLength(w); if (w.from < 0 && L > bl) { bl = L; bi = i; } });
    const w = plan.ways[bi];
    const e = w ? wayPoint(w, bl) : { x: Math.cos(plan.head + 2) * plan.open, y: Math.sin(plan.head + 2) * plan.open, h: plan.head + 2 };
    let r = 4;
    while (r < 400 && outsideOf(line, e.x + Math.cos(e.h) * r, e.y + Math.sin(e.h) * r) < 6) r += 4;
    if (w) w.pts.push(Math.round((e.x + Math.cos(e.h) * r) * 10) / 10, Math.round((e.y + Math.sin(e.h) * r) * 10) / 10);
    const c = w ? crossing(w) : null;
    gates.push(c ? c.s : 0);
  }
  gates.sort((a, b) => a - b);
  // gates and the pieces between them, from the first way's gate on round
  const row: (number[] | null)[] = [];
  const u: number[] = [0, 0, 0];
  const put = (a: number, b: number, gate: number) => {
    const p = at(a), q = at(b);
    const cx = (p[0] + q[0]) / 2, cy = (p[1] + q[1]) / 2, L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    toWorld(f, cx, cy, u);
    // only real water leaves a gap
    if (standingWater(x.p, u, 4) > STANDING_WATER_MAX || x.p.f.lava[x.p.cellAt(u)] > 0) { row.push(null); return; }
    row.push([Math.round(cx * 100) / 100, Math.round(cy * 100) / 100, Math.round(yawOf(Math.atan2(q[1] - p[1], q[0] - p[0])) * 1000) / 1000, Math.round((gate ? L : L + OVERLAP) * 10) / 10, gate]);
  };
  const w0 = plan.ways.find((w) => w.from < 0);
  const c0 = w0 ? crossing(w0) : null;
  let first = 0;
  if (c0) gates.forEach((g, i) => { if (Math.abs(g - c0.s) < Math.abs(gates[first] - c0.s)) first = i; });
  for (let k = 0; k < gates.length; k++) {
    const g = gates[(first + k) % gates.length], h = gates[(first + k + 1) % gates.length];
    put(g - GATE_M / 2, g + GATE_M / 2, 1);
    const a = g + GATE_M / 2;
    let len = ((h - GATE_M / 2 - a) % P + P) % P;
    if (gates.length === 1) len = P - GATE_M;
    const m = Math.max(1, Math.ceil(len / (PIECE_M + 2)));
    for (let i = 0; i < m; i++) put(a + (len * i) / m, a + (len * (i + 1)) / m, 0);
  }
  // (one piece alone between two stretches of water is no wall)
  const N = row.length, slots = row.flatMap((r, i) => (!r || (!r[4] && N > 2 && !row[(i + N - 1) % N] && !row[(i + 1) % N]) ? [] : r));
  plan.rev++;
  return { line, slots };
}

const r1 = (v: number): number => Math.round(v * 10) / 10;

/** lead a way squarely through the ring at q (the ring runs on toward q1, counter-clockwise: out is to its right), `s`
 * metres along the way: it does not graze the wall beside its gate */
function square(w: TownWay, s: number, q: [number, number], q1: [number, number], k: number, clear: (pts: number[]) => boolean): boolean {
  const dx = q1[0] - q[0], dy = q1[1] - q[1], l = Math.hypot(dx, dy) || 1, nx = dy / l, ny = -dx / l;
  const a: number[] = [], b: number[] = [];
  let L = 0;
  for (let i = 0; i < w.pts.length; i += 2) {
    if (i) L += Math.hypot(w.pts[i] - w.pts[i - 2], w.pts[i + 1] - w.pts[i - 1]);
    if (L < s - 13 * k || i === 0) a.push(w.pts[i], w.pts[i + 1]);
    else if (L > s + 15 * k) b.push(w.pts[i], w.pts[i + 1]);
  }
  const mid = [r1(q[0] - nx * 7 * k), r1(q[1] - ny * 7 * k), r1(q[0] + nx * 8 * k), r1(q[1] + ny * 8 * k)];
  if (!clear([...a.slice(-2), ...mid, ...b.slice(0, 2)])) return false;
  w.pts = [...a, ...mid, ...b];
  return true;
}

/** shorten a way to `s` metres */
function cutWay(w: TownWay, s: number): void {
  const e = wayPoint(w, s);
  const out: number[] = [];
  let L = 0;
  for (let i = 0; i < w.pts.length; i += 2) {
    if (i) L += Math.hypot(w.pts[i] - w.pts[i - 2], w.pts[i + 1] - w.pts[i - 1]);
    if (L >= s) break;
    out.push(w.pts[i], w.pts[i + 1]);
  }
  out.push(Math.round(e.x * 10) / 10, Math.round(e.y * 10) / 10);
  w.pts = out;
  w.reach = Math.min(w.reach, s);
}

/** which slot of the town's rings each piece stands on; the pieces on none (strays); the free slots, first to build
 * first (the inner ring before the outer) */
export function wallState(x: PCtx, st: Settlement, plan: TownPlan): { strays: Building[]; free: { ring: number; i: number }[]; on: Map<number, { ring: number; i: number }> } {
  const f = frameAt(x.p, plan.at);
  const strays: Building[] = [];
  const on = new Map<number, { ring: number; i: number }>();
  const taken = plan.rings.map(() => new Set<number>());
  for (const b of wallPieces(x, st)) {
    toLocal(f, b.pos, _l);
    let hit = false;
    for (let r = 0; r < plan.rings.length && !hit; r++) {
      const S = plan.rings[r].slots;
      for (let i = 0; i * SLOT < S.length; i++) {
        if (taken[r].has(i) || Math.hypot(S[i * SLOT] - _l[0], S[i * SLOT + 1] - _l[1]) > 1.5) continue;
        taken[r].add(i); on.set(b.id, { ring: r, i }); hit = true;
        break;
      }
    }
    if (!hit) strays.push(b);
  }
  const free: { ring: number; i: number }[] = [];
  plan.rings.forEach((rg, r) => { for (let i = 0; i * SLOT < rg.slots.length; i++) if (!taken[r].has(i)) free.push({ ring: r, i }); });
  return { strays, free, on };
}

export interface WallSite { pos: [number, number, number]; cell: number; rot: number; scale: number; gate: boolean }

/** the ground of a slot, for a wall piece of the given footprint */
export function slotSite(x: PCtx, plan: TownPlan, at: { ring: number; i: number }, footprint: number): WallSite {
  const S = plan.rings[at.ring].slots, k = at.i * SLOT;
  const u = toWorld(frameAt(x.p, plan.at), S[k], S[k + 1]);
  return {
    pos: [u[0], u[1], u[2]], cell: x.p.cellAt(u), rot: S[k + 2],
    scale: Math.round((S[k + 3] / (footprint * DRAWN)) * 1000) / 1000, gate: S[k + 4] > 0,
  };
}

/** the share of the last ring's pieces that stand finished (0 when there is no ring) */
export function ringClosed(x: PCtx, st: Settlement, plan: TownPlan): number {
  if (!plan.rings.length) return 0;
  const r = plan.rings.length - 1;
  const n = plan.rings[r].slots.length / SLOT;
  if (!n) return 0;
  let k = 0;
  const { on } = wallState(x, st, plan);
  for (const [id, s] of on) if (s.ring === r && x.ps.building(id)!.progress >= 1) k++;
  return k / n;
}

/** how many homes stand well outside the town's last ring, and how many homes there are */
export function homesOutside(x: PCtx, st: Settlement, plan: TownPlan): [number, number] {
  const f = frameAt(x.p, plan.at);
  let out = 0, all = 0;
  const line = plan.rings.length ? plan.rings[plan.rings.length - 1].line : null;
  for (const b of x.ps.of(st.id)) {
    if (b.flags & BuildingFlag.ruined || b.progress < 1 || x.c.buildings.list[b.type].function !== 'shelter') continue;
    all++;
    if (!line) continue;
    toLocal(f, b.pos, _l);
    if (outsideOf(line, _l[0], _l[1]) > 3) out++;
  }
  return [out, all];
}

/** a second ring is drawn round a town a third of which lives outside its first (not in the ages that no longer wall
 * in their quarters) */
export function ringOutgrown(x: PCtx, st: Settlement, plan: TownPlan): boolean {
  if (plan.rings.length !== 1 || st.era >= OLD_TOWN_ERA) return false;
  const [out, all] = homesOutside(x, st, plan);
  return out >= 8 && out > all * 0.33;
}
