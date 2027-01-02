// GENESIS — the dead (stage 1, lane life). A dead person used to vanish in the tick they died. Now the body lies where it
// fell until the people of the nearest town carry it, two to a bier and by daylight, to a burying ground at the edge of
// their houses and lay it in the earth: a low mound or a cairn by era and custom, in rows that grow over the years. The
// kin stand by the body, and at the grave for an hour; the funeral of the evening after (people/gatherings.ts) is held
// there. Where nobody is left the body returns to the ground in a few days; old graves sink and are grown over.
//
// PeopleState.bodies and .graves (optional in a save; absent: none), Settlement.ground. Plain records, no dice but
// stateless hashes, a look every ten ticks while there is a body at all.

import type { PCtx } from './ctx.ts';
import type { Settlement } from './state.ts';
import { AgentFlag } from '../types.ts';
import { hash32, hashFloat } from '../core/rng.ts';
import { DEATH, MEMK, TASK } from './defs.ts';
import { cellPos, distM, offsetPoint } from './world.ts';
import { bearing, startTask, type TaskSpec } from './tasks.ts';
import { fireDanger } from './danger.ts';
import { interrupt } from './people.ts';

export interface Body {
  /** the dead person's id */
  id: number;
  pos: [number, number, number];
  heading: number;
  t: number;
  /** the town that will bury them (-1 nobody near) */
  st: number;
  /** who carries them or is on the way to them (agent id, 0 nobody) */
  by: number;
  /** who takes the other end of the bier (agent id; absent: nobody, and one alone drags it) */
  by2?: number;
  /** times the first has waited beside the body for a second */
  w?: number;
  /** 0 lies, 1 carried, 2 laid beside the open grave */
  stage: number;
  species: number;
  /** AgentFlag bits for the figure (child, elder, female) */
  flags: number;
  scale: number;
  tint: number;
  group: number;
  /** the place in the rows kept for them (absent: none yet) */
  k?: number;
}
export interface Grave {
  id: number;
  pos: [number, number, number];
  /** heading of the row */
  dir: number;
  t: number;
  /** 0 a mound ringed with stones, 1 a cairn, 2 a mound with a standing stone, 3 a mound with a low slab */
  kind: number;
  st: number;
}
/** a town's burying ground: the middle of its first row, the heading away from the houses, graves dug so far */
export interface Ground { at: [number, number, number]; dir: number; n: number }

/** at most this many bodies and graves in a world, graves in a town; days an unburied body lies */
export const BODIES_MAX = 90, GRAVES_MAX = 480, TOWN_GRAVES = 64, LIE_DAYS = 3;
/** years until a grave is level ground again */
export const SINK_YEARS = 10;
const PER_ROW = 8, GAP_M = 2.1, ROW_M = 3.3;
/** the parts of TASK.bury (tData): going to the body, carrying it, digging and filling the grave */
export const BURY = { fetch: 1, carry: 2, dig: 3 } as const;
/** how far off a second bearer is called from */
const HELP_M = 220;
/** metres from a bearer to the middle of the bier */
export const BIER_M = 1.2;
const _p = [0, 0, 0], _q = [0, 0, 0];
const r7 = (v: number): number => Math.round(v * 1e7) / 1e7;

/** lifecycle.ts die: agent s is dead at `pos` (their slot is still theirs) */
export function bodyOf(x: PCtx, s: number, cause: number, pos: ArrayLike<number>, scale = 1): void {
  const A = x.A, sp = x.info[A.species[s]];
  const c = x.p.cellAt(pos);
  // (the water keeps its dead, and the lava)
  if (cause === DEATH.drowning || cause === DEATH.suffocation || x.p.f.water[c] > 0.4 || x.p.s.ocean[c] || x.p.f.lava[c] > 0.01 || sp.def.fly) return;
  const bodies = (x.ps.bodies ??= []);
  if (bodies.length >= BODIES_MAX) { const i = bodies.findIndex((b) => b.stage === 0 && !b.by); if (i < 0) return; bodies.splice(i, 1); }
  const pal = A.gear[s] >= 0 && sp.cloth.length ? sp.cloth : sp.skin;
  const age = (x.tick - A.birth[s]) / x.year;
  const grown = age < sp.def.maturity ? 0.5 + 0.5 * Math.min(1, age / Math.max(0.5, sp.def.maturity)) : 1;
  bodies.push({
    id: A.id[s], pos: [r7(pos[0]), r7(pos[1]), r7(pos[2])], heading: Math.round(hashFloat(A.id[s], x.tick, 0xdea) * 628) / 100, t: x.tick,
    st: townFor(x, pos, A.settlement[s]), by: 0, stage: 0, species: A.species[s],
    flags: A.flags[s] & (AgentFlag.child | AgentFlag.elder | AgentFlag.female), scale: Math.round(scale * grown * (0.94 + 0.12 * hashFloat(A.id[s], 0x5ca1e)) * 1000) / 1000,
    tint: pal[hash32(A.id[s], 0x7171) % pal.length] ?? 0, group: A.settlement[s],
  });
}

/** the town that buries whoever lies at pos: their own if near, else the nearest within reach */
function townFor(x: PCtx, pos: ArrayLike<number>, own: number): number {
  let best = -1, bd = Infinity;
  for (const st of x.ps.settlements) {
    if (st.fallen >= 0) continue;
    const d = distM(x.p, st.pos, pos), reach = st.band ? 80 : Math.max(160, st.territory) + 120;
    if (d > reach) continue;
    const v = d * (st.id === own ? 0.2 : 1);
    if (v < bd) { bd = v; best = st.id; }
  }
  return best;
}

/** people.ts, every tick while there are bodies or graves (looks every 10 ticks, the graves once a day) */
export function burialStep(x: PCtx): void {
  const ps = x.ps, A = x.A;
  if (ps.bodies?.length && x.tick % 10 === 3) {
    for (const b of ps.bodies) {
      if (b.by2) { const h = A.slotOf(b.by2); if (!b.by || h < 0 || A.task[h] !== TASK.bury || A.tTarget[h] !== b.id) b.by2 = undefined; }
      if (!b.by) continue;
      const s = A.slotOf(b.by);
      // the bearer was called away, or died: the body lies where they put it down
      if (s >= 0 && A.task[s] === TASK.bury && A.tTarget[s] === b.id) { if (b.stage === 1) carried(x, b, s); continue; }
      b.by = 0;
      b.stage = 0;
    }
    if (x.tick % 60 === 3) ps.bodies = ps.bodies.filter((b) => b.by || x.tick - b.t < LIE_DAYS * x.day);
  }
  if (ps.graves?.length && x.tick % x.day === 37) {
    ps.graves = ps.graves.filter((g) => x.tick - g.t < SINK_YEARS * x.year);
  }
}

/** the body goes with its bearer (kept to the last look for the save and for when it is put down) */
function carried(x: PCtx, b: Body, s: number): void {
  x.A.posAt(s, x.tick, _p);
  b.pos = [r7(_p[0]), r7(_p[1]), r7(_p[2])];
}

/** how pressing it is for agent s to bury someone (decide.ts): only by day, a few at a time, the able grown */
export function buryUtility(x: PCtx, s: number, st: Settlement): number {
  const bodies = x.ps.bodies;
  if (!bodies?.length || x.A.flags[s] & (AgentFlag.child | AgentFlag.elder) || x.A.health[s] < 0.5) return 0;
  return nextBody(x, s, st) ? 1.35 : 0;
}

function nextBody(x: PCtx, s: number, st: Settlement): Body | null {
  const A = x.A, bodies = x.ps.bodies ?? [];
  let busy = 0, best: Body | null = null, bd = Infinity, help: Body | null = null, hd = Infinity;
  A.posAt(s, x.tick, _p);
  for (const b of bodies) {
    if (b.st !== st.id) continue;
    // (someone is with them already: a second goes along, for a bier has two ends)
    if (b.by) { busy++; if (b.stage !== 0 || b.by2 || distM(x.p, _p, b.pos) > HELP_M) continue; const d = distM(x.p, _p, b.pos); if (d < hd) { hd = d; help = b; } continue; }
    if (fireDanger(x.p, x.p.cellAt(b.pos)) > 0) continue;
    const d = distM(x.p, _p, b.pos);
    if (d < bd) { bd = d; best = b; }
  }
  if (help) return help;
  return busy >= Math.max(1, Math.floor((x.ps.members.get(st.id)?.length ?? 0) * 0.15)) ? null : best;
}

/** decide.ts planBury: go to the nearest who lies unburied */
export function buryTask(x: PCtx, s: number, st: Settlement): TaskSpec | null {
  const b = nextBody(x, s, st);
  if (!b) return null;
  if (b.by) b.by2 = x.A.id[s]; else { b.by = x.A.id[s]; b.w = undefined; }
  return { kind: TASK.bury, goal: [b.pos[0], b.pos[1], b.pos[2]], goalCell: x.p.cellAt(b.pos), work: 6, target: b.id, data: BURY.fetch };
}

/** work.ts: a part of the burial is done; true when the next follows at once */
export function buryDone(x: PCtx, s: number, st: Settlement | undefined): boolean {
  const A = x.A, ps = x.ps;
  const i = ps.bodies?.findIndex((q) => q.id === A.tTarget[s] && (q.by === A.id[s] || q.by2 === A.id[s])) ?? -1;
  if (i < 0 || !st) return false;
  const b = ps.bodies![i];
  const stay = (work: number, data: number): true => { startTask(x, s, { kind: TASK.bury, goal: null, goalCell: A.cell[s], work, target: b.id, data }); return true; };
  // the second bearer does as the first: waits by the body, walks behind, digs on the other side, and is done with them
  if (b.by2 === A.id[s]) return A.tData[s] === BURY.dig ? false : stay(8, A.tData[s]);
  const h = b.by2 ? A.slotOf(b.by2) : -1;
  if (A.tData[s] === BURY.fetch) {
    // (the second is on the way, or may still come: a short wait beside the body)
    const here = h >= 0 && (A.posAt(h, x.tick, _p), distM(x.p, _p, b.pos) < 12);
    if (!here && (b.w ?? 0) < (h >= 0 ? 6 : 2)) { b.w = (b.w ?? 0) + 1; return stay(8, BURY.fetch); }
    if (!here) b.by2 = undefined;
  }
  const g = plotFor(x, st, b);
  if (A.tData[s] === BURY.fetch) {
    b.stage = 1;
    if (b.by2) { interrupt(x, h); startTask(x, h, { kind: TASK.bury, goal: side(x, g, 1), goalCell: x.p.cellAt(g.pos), work: 2, target: b.id, data: BURY.carry }); }
    startTask(x, s, { kind: TASK.bury, goal: side(x, g, 1), goalCell: x.p.cellAt(g.pos), work: 2, target: b.id, data: BURY.carry });
    return true;
  }
  if (A.tData[s] === BURY.carry) {
    b.stage = 2;
    b.pos = side(x, g, -0.75);
    b.heading = g.dir;
    if (b.by2 && h >= 0) {
      // (they stand where they were seen to walk, at the other end of the bier; then a spade each)
      interrupt(x, h);
      const q = side(x, g, -1.9);
      A.place(h, q[0], q[1], q[2], x.tick);
      startTask(x, h, { kind: TASK.bury, goal: null, goalCell: A.cell[s], work: 44, target: b.id, data: BURY.dig });
    }
    startTask(x, s, { kind: TASK.bury, goal: null, goalCell: A.cell[s], work: 45, target: b.id, data: BURY.dig });
    return true;
  }
  // in the earth
  ps.bodies!.splice(i, 1);
  const graves = (ps.graves ??= []);
  graves.push(g);
  const own = graves.filter((q) => q.st === st.id);
  if (own.length > TOWN_GRAVES) graves.splice(graves.indexOf(own[0]), 1);
  if (graves.length > GRAVES_MAX) graves.shift();
  st.recent.buried = x.tick;
  return false;
}

/** where the grave of a body laid beside it is being dug (for the picture: reads only) */
export function plotSeen(x: PCtx, b: Body): { pos: number[]; dir: number } {
  // (the body lies 0.75 m to the one side of it, along the row: buryDone)
  return { pos: offsetPoint(b.pos, 0.75, Math.PI / 2 - (b.heading + Math.PI / 2), x.p.st.radius, [0, 0, 0]), dir: b.heading };
}

function side(x: PCtx, g: Grave, m: number): [number, number, number] {
  return offsetPoint(g.pos, Math.abs(m), Math.PI / 2 - (g.dir + (m < 0 ? -Math.PI / 2 : Math.PI / 2)), x.p.st.radius, [0, 0, 0]) as [number, number, number];
}

/** the grave that body b will have: the next place in the town's rows (a people on the move: where they fell) */
function plotFor(x: PCtx, st: Settlement, b: Body): Grave {
  const kind = graveKind(st);
  if (st.band) return { id: b.id, pos: [b.pos[0], b.pos[1], b.pos[2]], dir: b.heading, t: x.tick, kind: 1, st: st.id };
  const gr = groundOf(x, st);
  // (several dig at once: each of the dead has a place of their own from the moment they are lifted)
  const k = (b.k ??= gr.n++) % TOWN_GRAVES;
  const col = k % PER_ROW, row = Math.floor(k / PER_ROW);
  const u = (col - (PER_ROW - 1) / 2) * GAP_M + (hashFloat(st.id, k, 0x96a) - 0.5) * 0.5, v = row * ROW_M + (hashFloat(st.id, k, 0x96b) - 0.5) * 0.6;
  const pos = offsetPoint(gr.at, Math.hypot(u, v), Math.PI / 2 - (gr.dir + Math.atan2(u, v)), x.p.st.radius, [0, 0, 0]);
  return { id: b.id, pos: [r7(pos[0]), r7(pos[1]), r7(pos[2])], dir: Math.round((gr.dir + (hashFloat(st.id, k, 0x96c) - 0.5) * 0.2) * 1000) / 1000, t: x.tick, kind, st: st.id };
}

/** by custom and era: some peoples heap stones, others raise earth; from the bronze age on a stone stands by it */
function graveKind(st: Settlement): number {
  const heap = hashFloat(st.polity >= 0 ? st.polity : st.id, 0x96d) < 0.4;
  return st.era >= 5 ? 3 : st.era >= 3 ? 2 : heap ? 1 : 0;
}

/** is cell c wet, or so low beside water that the next rains may drown it */
function lowGround(x: PCtx, c: number): boolean {
  const f = x.p.f, g = x.p.grid;
  if (f.water[c] > 0.03 || x.p.s.ocean[c]) return true;
  for (let e = g.nbrStart[c]; e < g.nbrStart[c + 1]; e++) {
    const o = g.nbr[e];
    if ((f.water[o] > 0.03 || x.p.s.ocean[o]) && f.surface[o] + f.water[o] > f.surface[c] - 1.5) return true;
  }
  return false;
}

/** the town's burying ground; chosen at the first burial, and anew when houses or the water have come over it */
export function groundOf(x: PCtx, st: Settlement): Ground {
  const bs = x.ps.of(st.id), R = x.p.st.radius;
  const over = (p: ArrayLike<number>, m: number): boolean => bs.some((b) => distM(x.p, b.pos, p) < x.c.buildings.list[b.type].footprint + m);
  const f = x.p.f;
  if (st.ground) {
    const q = offsetPoint(st.ground.at, Math.floor((st.ground.n % TOWN_GRAVES) / PER_ROW) * ROW_M, Math.PI / 2 - st.ground.dir, R, _q);
    if (!over(q, 3) && f.water[x.p.cellAt(q)] <= 0.05) return st.ground;
  }
  let best: Ground | null = null, bv = Infinity;
  for (let a = 0; a < 20; a++) {
    const dir = (a / 20) * Math.PI * 2;
    // the edge of the houses this way
    let edge = 18;
    for (const b of bs) {
      const d = distM(x.p, st.pos, b.pos);
      if (d > edge && Math.cos(bearing(st.pos, b.pos) - dir) > 0.9) edge = d;
    }
    for (const more of [24, 34, 48, 70, 95]) {
      const r = edge + more;
      let v = r * 0.5 + 8 * hashFloat(st.id, a, 0x96e);
      const at = offsetPoint(st.pos, r, Math.PI / 2 - dir, R, [0, 0, 0]);
      const h0 = f.surface[x.p.cellAt(at)];
      for (const u of [-8, 0, 8]) for (const w of [-2, 10, 22]) {
        const q = offsetPoint(at, Math.hypot(u, w), Math.PI / 2 - (dir + Math.atan2(u, w)), R, _q);
        const c = x.p.cellAt(q);
        if (f.water[c] > 0.03 || x.p.s.ocean[c]) v += 60;
        else if (lowGround(x, c)) v += 14;
        v += Math.abs(f.surface[c] - h0) * 1.5 + f.tree[c] * 6 + Math.min(1, f.road[c]) * 12;
        if (st.fields.includes(c)) v += 25;
        if (over(q, 4)) v += 20;
      }
      if (v < bv) { bv = v; best = { at: [r7(at[0]), r7(at[1]), r7(at[2])], dir: Math.round(dir * 1000) / 1000, n: 0 }; }
    }
  }
  if (!best) { const c = cellPos(x.p, st.cell); best = { at: [c[0], c[1], c[2]], dir: 0, n: 0 }; }
  st.ground = best;
  return best;
}

/** the middle of the row in use: where the funeral stands (people/gatherings.ts); null: nobody is buried here yet */
export function graveside(x: PCtx, st: Settlement): { pos: [number, number, number]; cell: number; dir: number } | null {
  const mine = (x.ps.graves ?? []).filter((g) => g.st === st.id);
  const g = mine[mine.length - 1];
  return g && x.tick - g.t < 2 * x.day && x.p.f.water[x.p.cellAt(g.pos)] <= 0.05 ? { pos: [g.pos[0], g.pos[1], g.pos[2]], cell: x.p.cellAt(g.pos), dir: g.dir } : null;
}

/** where kin of the dead mourn now: by the body while it lies, at the grave on the first day; null: at home */
export function mournSpot(x: PCtx, s: number): { goal: number[]; focus: number[] } | null {
  const A = x.A, id = A.id[s];
  for (let k = 7; k >= 0; k--) {
    if (A.memKind[s * 8 + k] !== MEMK.death || x.tick - A.memTick[s * 8 + k] > x.day) continue;
    const who = A.memA[s * 8 + k];
    const at = x.ps.bodies?.find((b) => b.id === who && b.stage !== 1)?.pos ?? x.ps.graves?.find((g) => g.id === who)?.pos;
    if (!at) continue;
    A.posAt(s, x.tick, _p);
    if (distM(x.p, _p, at) > 400) continue;
    const a = hashFloat(id, who, 0x96f) * Math.PI * 2;
    return { goal: offsetPoint(at, 1.7 + 1.2 * hashFloat(id, who, 0x970), a, x.p.st.radius, [0, 0, 0]), focus: at };
  }
  return null;
}

