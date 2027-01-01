// GENESIS — a battle takes its time (stage 1, lane life). A war band's arrival used to be a single roll: the dead dropped
// where they stood in that one tick while the town around them went on crafting. The strength rules, the fortune of the day
// and the shares that fall are the same (war.ts); now they are lived through, on the ground, in 40–120 game minutes:
//
//   face    the band has come: the town's nearest grown people run out to meet it at the edge of the houses, the rest go
//           indoors or watch from far; both sides stand in loose lines and look at each other
//   clash   the lines close and people fight in pairs (two on one where one side is more). Now and then one is wounded and
//           falls back behind the line, or falls; whoever has no one left to fight helps a neighbour; the ground gives way
//           under the weaker side
//   rout    one side breaks and runs, some of the last are caught; the other stops after a few steps
//   sack    a band that won goes in to the stores (war.ts plunder) or takes the town (war.ts conquer), then turns for home
//
// Everything is in the mission (Mission.fight, saved as JSON) and in the agents' own tasks (TASK.fight with a FIGHT role in
// tData), so a game saved in the middle of a battle goes on with it, and every speed step runs the same ticks. The god can
// change it: fighters lost to anything but the fight itself weigh on the outcome, and a peace ends it on the spot.

import type { PCtx } from './ctx.ts';
import type { Mission, Settlement } from './state.ts';
import type { TaskSpec } from './tasks.ts';
import { AgentFlag, AnimState } from '../types.ts';
import { hashFloat } from '../core/rng.ts';
import { DEATH, MEMK, NS, PHASE, SKILL, TASK } from './defs.ts';
import { cellPos, distM, offsetPoint, sunElevation } from './world.ts';
import { die } from './lifecycle.ts';
import { bearing, startTask, storePoint } from './tasks.ts';
import { planShelter } from './shelter.ts';
import { interrupt } from './people.ts';
import { homeward } from './missions.ts';
import { accident } from './knowledge.ts';
import { kinRaided } from './politics.ts';
import { tell } from './story.ts';
import { settlementRef, vars } from './util.ts';
import {
  bandStrength, burnSomething, conquer, defenceStrength, defenders, ensureRelation, grieve, plunder, side, slotsOf,
} from './war.ts';

/** what one does in a fight (TASK.fight, tData): below 10 are the errand codes of missions.ts */
export const FIGHT = { hold: 10, strike: 11, hurt: 12, run: 13, chase: 14, cheer: 15, watch: 16, sack: 17, limp: 18 } as const;
const STAGE = { face: 0, clash: 1, rout: 2, sack: 3 } as const;
/** ticks: the longest the lines wait for each other, the shortest look, the rout, the longest walk to the stores */
const FACE_MAX = 32, FACE_MIN = 9, ROUT_T = 17, SACK_MAX = 24;
/** metres: between two pairs along the line, half the gap while they face each other, half of it as they fight */
const PAIR_M = 2.9, GAP_M = 7, REACH_M = 0.72;
/** at most this many of one side on one enemy */
const GANG = 3;

/** one knot of the fight: the ids of each side in it, its place along the line and across it (m) */
export interface Duel { a: number[]; d: number[]; u: number; v: number }
export interface Fight {
  stage: number;
  /** the tick it began, and the tick this stage began */
  t0: number;
  ts: number;
  /** ticks of the clash */
  len: number;
  /** the middle of the field and the heading (rad, 0 north, + east) from the town's line toward the band's */
  at: [number, number, number];
  dir: number;
  /** ids of each line as it stood at the start: the band's, the town's */
  who: [number[], number[]];
  /** heads the losses are a share of (the band; every grown defender at home), and each side's strength with its fortune */
  n: [number, number];
  s: [number, number];
  /** fallen and wounded so far */
  fell: [number, number];
  hurt: [number[], number[]];
  duels: Duel[];
  won: boolean;
}

/** the fight of a town, if there is one now */
export function fightAt(x: PCtx, sid: number): Mission | undefined {
  for (const m of x.ps.missions) if (m.fight && m.to === sid) return m;
  return undefined;
}

/** a band before a town holds back: it waits for the morning (as long as one can be waited for), and for another band's fight to end */
export function holdsBack(x: PCtx, m: Mission, to: Settlement): boolean {
  return !!fightAt(x, to.id) || (!fightingLight(x, to) && x.tick - m.t0 < 5 * x.day);
}

/** is it light enough to fight by at this town */
export function fightingLight(x: PCtx, to: Settlement): boolean {
  return sunElevation(x.u, x.p, x.tick, to.pos) > -0.02;
}

// ───────────────────────────── the ground ─────────────────────────────

const _p = [0, 0, 0], _q = [0, 0, 0], _s = [0, 0, 0];

/** a point `u` m along the line and `v` m toward the band from the middle of the field */
function on(x: PCtx, f: { at: ArrayLike<number>; dir: number }, u: number, v: number, out: number[] = [0, 0, 0]): number[] {
  const r = Math.hypot(u, v);
  if (r < 1e-6) { out[0] = f.at[0]; out[1] = f.at[1]; out[2] = f.at[2]; return out; }
  // (heading 0 is north, a heading runs clockwise; offsetPoint counts from the east, the other way round)
  return offsetPoint(f.at, r, Math.PI / 2 - (f.dir + Math.atan2(u, v)), x.p.st.radius, out);
}

/** where the band comes from: the last cell of its road that lies 70 m or more from the town's middle */
export function approach(x: PCtx, m: Mission, from: Settlement, to: Settlement): { pos: number[]; dir: number } {
  const path = m.path ?? [];
  for (let i = path.length - 1; i >= 0; i--) {
    cellPos(x.p, path[i], _q);
    if (distM(x.p, _q, to.pos) >= 70) return { pos: [_q[0], _q[1], _q[2]], dir: bearing(to.pos, _q) };
  }
  const dir = bearing(to.pos, from.pos);
  return { pos: offsetPoint(to.pos, 80, Math.PI / 2 - dir, x.p.st.radius, [0, 0, 0]), dir };
}

/** where one of the band stands and waits before the town (missions.ts targetSpot) */
export function bandSpot(x: PCtx, s: number, m: Mission, from: Settlement, to: Settlement): number[] {
  const a = approach(x, m, from, to);
  const id = x.A.id[s];
  return on(x, { at: a.pos, dir: a.dir }, (hashFloat(id, m.id, 0x7a6) - 0.5) * 26, (hashFloat(id, 0x7a7) - 0.3) * 9);
}

/** the field: a clear, dry, level place between the band and the houses, near the way the band came */
function chooseField(x: PCtx, dir: number, to: Settlement): { at: [number, number, number]; dir: number } {
  const f = x.p.f, bs = x.ps.of(to.id).filter((b) => !(b.flags & 2));
  let best: { at: [number, number, number]; dir: number } | null = null, bv = Infinity;
  for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1]) {
    for (const r of [58, 68, 80, 48, 94, 112]) {
      const d = dir + turn;
      const at = offsetPoint(to.pos, r, Math.PI / 2 - d, x.p.st.radius, [0, 0, 0]) as [number, number, number];
      let v = Math.abs(turn) * 6 + Math.abs(r - 60) * 0.12;
      const c0 = x.p.cellAt(at), h0 = f.surface[c0];
      for (const u of [-14, -7, 0, 7, 14]) for (const w of [-8, 5]) {
        on(x, { at, dir: d }, u, w, _s);
        const c = x.p.cellAt(_s);
        if (f.water[c] > 0.15) v += 30;
        if (f.fire[c] > 0.02 || f.lava[c] > 0.01) v += 30;
        v += Math.min(20, Math.abs(f.surface[c] - h0) * 0.8);
        for (const b of bs) {
          const def = x.c.buildings.list[b.type];
          if (distM(x.p, b.pos, _s) < def.footprint * 0.6 + 2) v += 6;
        }
      }
      if (v < bv) { bv = v; best = { at, dir: d }; }
    }
  }
  return best!;
}

// ───────────────────────────── the beginning ─────────────────────────────

/** the shares of a side that fall, from the two strengths (war.ts battle, unchanged) */
function shares(sa: number, sd: number): { won: boolean; a: number; d: number } {
  const won = sa > sd;
  // the loser's share of the strength on the field (0 a rout .. 0.5 an even fight)
  const ratio = Math.min(sa, sd) / Math.max(1e-6, sa + sd);
  const loser = 0.12 + 0.26 * (1 - ratio), winner = 0.04 + 0.16 * ratio;
  return { won, a: won ? winner : loser, d: won ? loser : winner };
}

/** the strengths now: as they were at the start, less whoever was lost to anything but the fight (the god, a fire) */
function strengths(x: PCtx, f: Fight): [number, number] {
  const out: [number, number] = [f.s[0], f.s[1]];
  for (const k of [0, 1] as const) {
    let live = 0;
    for (const id of f.who[k]) if (x.A.slotOf(id) >= 0) live++;
    const lost = f.who[k].length - live - f.fell[k];
    if (lost > 0) out[k] *= Math.max(0, 1 - lost / Math.max(1, k === 0 ? f.n[0] : Math.min(f.n[1], f.who[1].length)));
  }
  return out;
}

/** how many of side k fall, all told */
function quota(x: PCtx, m: Mission, f: Fight, k: 0 | 1, share: number): number {
  return Math.max(0, Math.min(f.n[k], Math.round(f.n[k] * share + hashFloat(m.id, f.t0, k === 0 ? 0xca1 : 0xca2) * 0.99 - 0.25)));
}

/** the band stands before the town: the alarm, the lines, and everyone else out of the way */
export function startFight(x: PCtx, m: Mission, from: Settlement, to: Settlement, walls: number): void {
  const A = x.A;
  const att = slotsOf(x, m), defs = defenders(x, to);
  const sa = bandStrength(x, from, att) * (0.8 + 0.45 * hashFloat(m.id, x.tick, 0xba1));
  const sd = defenceStrength(x, to, defs, false) * walls * (0.8 + 0.45 * hashFloat(m.id, x.tick, 0xba2));
  // the way the band stands now, else the way it came
  let cx = 0, cy = 0, cz = 0, near = 0;
  for (const s of att) { A.posAt(s, x.tick, _p); if (distM(x.p, _p, to.pos) < 220) { cx += _p[0]; cy += _p[1]; cz += _p[2]; near++; } }
  const cl = Math.hypot(cx, cy, cz) || 1;
  _q[0] = cx / cl; _q[1] = cy / cl; _q[2] = cz / cl;
  const dir = near && distM(x.p, _q, to.pos) > 25 ? bearing(to.pos, _q) : approach(x, m, from, to).dir;
  const fld = chooseField(x, dir, to);
  const f: Fight = {
    stage: STAGE.face, t0: x.tick, ts: x.tick, len: 0, at: fld.at, dir: fld.dir, who: [[], []], n: [att.length, defs.length], s: [sa, sd],
    fell: [0, 0], hurt: [[], []], duels: [], won: false,
  };
  // the band's line: whoever is here; the town's: its grown people nearest the field, the sick and the old only when
  // there are too few others, and enough of them for the losses the day will ask
  const dist = (s: number): number => { A.posAt(s, x.tick, _p); return distM(x.p, _p, f.at); };
  const band = att.filter((s) => dist(s) < 260).sort((a, b) => A.id[a] - A.id[b]);
  f.who[0] = (band.length ? band : att).map((s) => A.id[s]);
  const sh = shares(sa, sd);
  const want = Math.min(defs.length, Math.max(Math.ceil(f.who[0].length * 1.5) + 2, quota(x, m, f, 1, sh.d) + 4));
  const rank = (s: number): number => dist(s) + (A.flags[s] & AgentFlag.elder ? 400 : 0) + (A.health[s] < 0.45 || A.disease[s] >= 0 ? 300 : 0) + (A.flags[s] & AgentFlag.possessed ? 1e4 : 0);
  const cand = defs.map((s) => [s, rank(s)] as [number, number]).sort((a, b) => a[1] - b[1] || A.id[a[0]] - A.id[b[0]]);
  f.who[1] = cand.slice(0, want).filter((c) => c[1] < 1e4).map((c) => A.id[c[0]]).sort((a, b) => a - b);
  const pairs = Math.max(f.who[0].length, Math.min(f.who[1].length, Math.ceil(f.who[0].length * 1.25)));
  f.len = Math.round(28 + Math.min(20, pairs * 0.8) + 8 * hashFloat(m.id, x.tick, 0xba3));
  // the pairs, in one loose line (two when there are many): each of the band against one of the town, the rest beside them
  const rows = f.who[0].length > 12 ? 2 : 1, per = Math.ceil(f.who[0].length / rows);
  f.who[0].forEach((id, i) => {
    const row = Math.floor(i / per), col = i % per;
    f.duels.push({
      a: [id], d: [], u: (col - (per - 1) / 2) * PAIR_M + (row ? PAIR_M * 0.5 : 0) + (hashFloat(id, m.id, 0xba4) - 0.5) * 1.4,
      v: (row ? 6.5 : 0) + (hashFloat(id, m.id, 0xba5) - 0.5) * 3.4,
    });
  });
  // the town's people take the enemy nearest their own order along the line, so nobody crosses the field
  const du = f.duels.slice().sort((a, b) => a.v - b.v || a.u - b.u);
  f.who[1].forEach((id, i) => { const q = du[i % Math.max(1, du.length)]; if (q && q.d.length < GANG) q.d.push(id); });
  m.fight = f;
  for (const s of att) if (A.flags[s] & AgentFlag.possessed) continue; else interrupt(x, s);
  const reach = Math.max(120, to.territory);
  for (const s of (x.ps.members.get(to.id) ?? []).slice()) {
    if (A.mission[s] || A.flags[s] & AgentFlag.possessed) continue;
    A.posAt(s, x.tick, _p);
    if (distM(x.p, _p, to.pos) <= reach || f.who[1].includes(A.id[s])) interrupt(x, s);
  }
  tell(x.u, x.p, m.kind === 'raid' ? 'raid.begin' : 'battle.begin', vars(x, from, att[0] ?? -1, { other: to.name, count: att.length }), to, [settlementRef(x, to), settlementRef(x, from)], m.kind === 'raid' ? 1 : 2);
  x.u.emit({ t: 'battle.begin', planet: x.p.id, pos: [f.at[0], f.at[1], f.at[2]], a: f.who[0].length + f.who[1].length, ref: settlementRef(x, to), data: { attacker: from.id, defender: to.id, kind: m.kind } });
}

// ───────────────────────────── what each one does ─────────────────────────────

const has = (l: number[], id: number): boolean => l.includes(id);

/** the role and the place of fighter `id` of side k now (null: none, they are out of it) */
function post(x: PCtx, m: Mission, f: Fight, id: number, k: 0 | 1): { data: number; goal: number[]; face: number } | null {
  const sgn = k === 0 ? 1 : -1, home = f.dir + (k === 0 ? Math.PI : 0); // the way this side looks at the other
  const h = hashFloat(id, m.id, 0xba6);
  if (f.stage === STAGE.rout || f.stage === STAGE.sack) {
    const wins = f.won === (k === 0);
    if (!wins) {
      if (k === 1) return null; // (the beaten of the town: indoors, or out behind the houses)
      return { data: has(f.hurt[0], id) ? FIGHT.limp : FIGHT.run, goal: on(x, f, (h - 0.5) * 44, 95 + 25 * hashFloat(id, 0xba7)), face: f.dir };
    }
    if (f.stage === STAGE.sack) {
      storePoint(x, x.ps.settlement(m.to)!, _q);
      return { data: FIGHT.sack, goal: offsetPoint(_q, 2.5 + 5 * h, hashFloat(id, 0xba8) * Math.PI * 2, x.p.st.radius, [0, 0, 0]), face: home };
    }
    if (has(f.hurt[k], id)) return { data: FIGHT.hurt, goal: on(x, f, (h - 0.5) * 24, sgn * (17 + 7 * h)), face: home };
    // the winners run after them a little way, then stand
    const far = -sgn * (9 + 8 * h);
    const i = f.who[k].indexOf(id), n = f.who[k].length;
    return { data: x.tick - f.ts < 7 ? FIGHT.chase : FIGHT.cheer, goal: on(x, f, (i - (n - 1) / 2) * 2.1, far), face: home };
  }
  if (has(f.hurt[k], id)) return { data: FIGHT.hurt, goal: on(x, f, (h - 0.5) * 24, sgn * (17 + 7 * h)), face: home };
  for (const q of f.duels) {
    const mine = k === 0 ? q.a : q.d;
    const i = mine.indexOf(id);
    if (i < 0) continue;
    const off = i === 0 ? 0 : i === 1 ? 1.25 : -1.25;
    if (f.stage === STAGE.face) return { data: FIGHT.hold, goal: on(x, f, q.u + off * 1.2, sgn * (GAP_M + (i ? 1.6 : 0)) + q.v * 0.5), face: home };
    const foes = k === 0 ? q.d : q.a;
    if (!foes.length) return { data: FIGHT.hold, goal: on(x, f, q.u + off, q.v + sgn * 2.4), face: home };
    return { data: FIGHT.strike, goal: on(x, f, q.u + off, q.v + sgn * (i ? REACH_M * 0.55 : REACH_M)), face: home + (i ? Math.sign(off) * sgn * 0.9 : 0) };
  }
  // no place in the line: just behind it
  const i = f.who[k].indexOf(id), n = f.who[k].length;
  return { data: FIGHT.hold, goal: on(x, f, (i - (n - 1) / 2) * 1.9, sgn * (f.stage === STAGE.face ? GAP_M + 3.5 : 5.5)), face: home };
}

/** send fighter s to their place; whoever is there already turns to the enemy (and shifts the last step) */
function order(x: PCtx, s: number, t: { data: number; goal: number[]; face: number }, work = 16): void {
  const A = x.A;
  startTask(x, s, { kind: TASK.fight, goal: t.goal, goalCell: x.p.cellAt(t.goal), work, data: t.data });
  if (A.alive[s] && A.phase[s] === PHASE.working) settle(x, s, t);
}

function settle(x: PCtx, s: number, t: { goal: number[]; face: number }): void {
  const A = x.A;
  A.posAt(s, x.tick, _p);
  const d = distM(x.p, _p, t.goal);
  if (d > 0.25 && d < 3) {
    A.fx[s] = _p[0]; A.fy[s] = _p[1]; A.fz[s] = _p[2];
    A.tx[s] = t.goal[0]; A.ty[s] = t.goal[1]; A.tz[s] = t.goal[2];
    A.t0[s] = x.tick; A.t1[s] = x.tick + 1;
  }
  A.heading[s] = t.face;
}

/**
 * decide.ts: the part of agent s in a fight under way (null: none). The band and the town's line take their places; the
 * other townsfolk go indoors, and a few of the grown watch from behind the houses.
 */
export function fightTask(x: PCtx, s: number): TaskSpec | null {
  const A = x.A;
  for (const m of x.ps.missions) {
    const f = m.fight;
    if (!f) continue;
    const id = A.id[s];
    if (A.mission[s] === m.id) {
      if (!has(f.who[0], id)) return null;
      const t = post(x, m, f, id, 0);
      return t && spec(x, t);
    }
    if (A.mission[s] || A.settlement[s] !== m.to) continue;
    if (has(f.who[1], id)) { const t = post(x, m, f, id, 1); if (t) return spec(x, t); }
    const st = x.ps.settlement(m.to)!;
    A.posAt(s, x.tick, _p);
    if (distM(x.p, _p, st.pos) > Math.max(120, st.territory) + 40) return null; // (out in the fields: they hear of it later)
    if (f.stage !== STAGE.sack && !(A.flags[s] & AgentFlag.child) && !has(f.who[1], id) && hashFloat(id, m.id, 0xba9) < 0.35) {
      return spec(x, { data: FIGHT.watch, goal: on(x, f, (hashFloat(id, m.id, 0xbaa) - 0.5) * 40, -(27 + 9 * hashFloat(id, 0xbab))), face: f.dir });
    }
    const t = planShelter(x, s, st, 0.5);
    t.work = Math.max(12, Math.min(30, f.ts + (f.stage === STAGE.clash ? f.len : 20) - x.tick));
    return t;
  }
  return null;
}

function spec(x: PCtx, t: { data: number; goal: number[]; face: number }): TaskSpec {
  return { kind: TASK.fight, goal: t.goal, goalCell: x.p.cellAt(t.goal), work: t.data === FIGHT.watch ? 12 : 16, data: t.data };
}

/** the way fighter s looks once at their place (tasks.ts beginWork): at the enemy, at the fight, at the town (null: as they came) */
export function fightFace(x: PCtx, s: number): number | null {
  const A = x.A, id = A.id[s];
  for (const m of x.ps.missions) {
    if (A.mission[s] === m.id && !m.fight) {
      const to = x.ps.settlement(m.to);
      if (!to) return null;
      A.posAt(s, x.tick, _p);
      return bearing(_p, to.pos);
    }
    if (!m.fight) continue;
    const k = has(m.fight.who[0], id) ? 0 : has(m.fight.who[1], id) ? 1 : -1;
    if (k >= 0) return post(x, m, m.fight, id, k as 0 | 1)?.face ?? null;
    if (A.settlement[s] === m.to) return m.fight.dir;
  }
  return null;
}

/** the pose of a fighter at their place (tasks.ts beginWork) */
export function fightAnim(data: number, id: number): number {
  switch (data) {
    case FIGHT.strike: return AnimState.fight;
    case FIGHT.hurt: return AnimState.sit;
    case FIGHT.cheer: return id % 3 === 0 ? AnimState.idle : AnimState.cheer;
    case FIGHT.hold: return id % 4 === 0 ? AnimState.fist : AnimState.idle;
    case FIGHT.watch: return id % 3 === 0 ? AnimState.lookUp : AnimState.idle;
    case 2: case 3: return id % 5 < 2 ? AnimState.sit : AnimState.idle; // (the band before the town, waiting)
    default: return data >= 10 ? AnimState.idle : AnimState.fight; // (a fighter the player drives: god/possess.ts)
  }
}

/** how fast a fighter moves (tasks.ts nextSegment): × a walk */
export function fightPace(data: number): number {
  switch (data) {
    case FIGHT.run: return 3;
    case FIGHT.chase: return 2.6;
    case FIGHT.hurt: return 0.6;
    case FIGHT.hold: case FIGHT.strike: case FIGHT.sack: return 2;
    case FIGHT.watch: case FIGHT.limp: return 1.5;
    default: return 1;
  }
}

// ───────────────────────────── the fight, tick by tick ─────────────────────────────

/** every tick (people.ts), before the missions' hourly step */
export function fightsStep(x: PCtx): void {
  for (const m of x.ps.missions) if (m.fight) fightTick(x, m, m.fight);
}

function live(x: PCtx, f: Fight, k: 0 | 1): number[] {
  const out: number[] = [];
  for (const id of f.who[k]) { const s = x.A.slotOf(id); if (s >= 0) out.push(s); }
  return out;
}

function fightTick(x: PCtx, m: Mission, f: Fight): void {
  const A = x.A;
  const from = x.ps.settlement(m.from), to = x.ps.settlement(m.to);
  // a peace, a town gone: they put down their arms where they are
  if (!from || !to || to.fallen >= 0 || m.phase !== 2) { callOff(x, m, f); return; }
  const dt = x.tick - f.ts;
  if (f.stage === STAGE.face) {
    let there = 0, all = 0;
    if (dt >= FACE_MIN) for (const k of [0, 1] as const) for (const s of live(x, f, k)) { all++; if (A.task[s] === TASK.fight && A.phase[s] === PHASE.working) there++; }
    if ((dt >= FACE_MIN && there >= all * 0.7) || dt >= FACE_MAX) { f.stage = STAGE.clash; f.ts = x.tick; places(x, m, f); }
    return;
  }
  const [sa, sd] = strengths(x, f);
  const sh = shares(sa, sd);
  if (f.stage === STAGE.clash) {
    let moved = false;
    const part = Math.min(1, dt / f.len);
    for (const k of [0, 1] as const) {
      const share = k === 0 ? sh.a : sh.d, wins = sh.won === (k === 0);
      const q = quota(x, m, f, k, share);
      // (the most fall in the clash; the beaten lose the rest of theirs as they run)
      const due = Math.floor(q * (wins ? 0.9 : 0.62) * part + 0.12);
      while (f.fell[k] < due) { if (!fell(x, m, f, k)) break; moved = true; }
      const hq = Math.round((f.n[k] - q) * share);
      const hdue = Math.floor(hq * part + 0.3);
      while (f.hurt[k].length < hdue) { if (!wound(x, f, k)) break; moved = true; }
    }
    // the ground gives way under the weaker side, and the knots shift about
    if (dt > 0 && dt % 6 === 0) {
      const push = (sh.won ? -1 : 1) * 0.45;
      for (const q of f.duels) {
        q.v += push + (hashFloat(q.a[0] ?? q.d[0] ?? 0, x.tick, 0xbac) - 0.5) * 2.4;
        q.u += (hashFloat(q.a[0] ?? q.d[0] ?? 0, x.tick, 0xbad) - 0.5) * 1.5;
      }
      moved = true;
    }
    if (moved) { match(f); places(x, m, f); }
    let a = 0, d = 0;
    for (const q of f.duels) { a += q.a.length; d += q.d.length; }
    if (dt < f.len && a > 0 && d > 0) return;
    // one side breaks
    f.won = a > 0 && (d === 0 || sh.won);
    f.stage = STAGE.rout;
    f.ts = x.tick;
    f.duels = [];
    places(x, m, f);
    return;
  }
  if (f.stage === STAGE.rout) {
    const a = live(x, f, 0).length;
    for (const k of [0, 1] as const) {
      const q = quota(x, m, f, k, k === 0 ? sh.a : sh.d);
      const base = f.won === (k === 0) ? 1 : Math.min(1, 0.62 + 0.38 * (dt / 9));
      while (f.fell[k] < Math.floor(q * base + 0.01)) if (!fell(x, m, f, k)) break;
    }
    if (dt === 7) places(x, m, f); // (the winners stop)
    if (dt < ROUT_T && a > 0) return;
    outcome(x, m, f, from, to, sa);
    return;
  }
  // the sack
  let there = 0;
  const band = live(x, f, 0);
  for (const s of band) if (A.task[s] === TASK.fight && A.tData[s] === FIGHT.sack && A.phase[s] === PHASE.working) there++;
  if (band.length && dt < SACK_MAX && !(dt >= 5 && there >= band.length * 0.6)) return;
  if (band.length) {
    if (m.note === 'conquest') conquer(x, from, to, m);
    else m.note = plunder(x, m, from, to) || 'victory';
  }
  done(x, m, f);
}

/** everyone of both lines to the place they have now */
function places(x: PCtx, m: Mission, f: Fight): void {
  const A = x.A;
  for (const k of [0, 1] as const) for (const s of live(x, f, k)) {
    if (A.flags[s] & AgentFlag.possessed || x.u.god.isHeld('agent', A.id[s])) continue;
    if (k === 0 && A.mission[s] !== m.id) continue;
    const t = post(x, m, f, A.id[s], k);
    if (!t) { if (A.task[s] === TASK.fight) interrupt(x, s); continue; }
    // (a fighter already in the fight at that role a step from the place shifts there without a new beginning)
    A.posAt(s, x.tick, _p);
    if (A.task[s] === TASK.fight && A.tData[s] === t.data && A.phase[s] === PHASE.working && distM(x.p, _p, t.goal) < 3) settle(x, s, t);
    else order(x, s, t);
  }
}

/** whoever has no one left to fight goes to the next knot; empty knots close */
function match(f: Fight): void {
  for (const k of ['a', 'd'] as const) {
    const o = k === 'a' ? 'd' : 'a';
    for (const q of f.duels) {
      if (q[o].length || !q[k].length) continue;
      // the nearest knot where an enemy stands, those with the fewest on him first
      let best: Duel | null = null, bv = Infinity;
      for (const r of f.duels) {
        if (r === q || !r[o].length || r[k].length >= GANG) continue;
        const v = r[k].length * 6 + Math.abs(r.u - q.u) + Math.abs(r.v - q.v);
        if (v < bv) { bv = v; best = r; }
      }
      if (!best) continue;
      // (into a knot where two stand on one: one of those two comes free the other way round next time)
      best[k].push(q[k].shift()!);
    }
  }
  // two on one while a neighbour stands idle: share the enemies out
  for (const q of f.duels) {
    for (const k of ['a', 'd'] as const) {
      const o = k === 'a' ? 'd' : 'a';
      if (q[o].length || !q[k].length) continue;
      const r = f.duels.find((z) => z !== q && z[o].length > 1 && z[k].length > 0);
      if (r) q[o].push(r[o].pop()!);
    }
  }
  f.duels = f.duels.filter((q) => q.a.length || q.d.length);
}

function drop(f: Fight, id: number): void {
  for (const q of f.duels) for (const l of [q.a, q.d]) { const i = l.indexOf(id); if (i >= 0) l.splice(i, 1); }
}

/** the next of side k to fall or be hurt: the weakest of those in the fight (ties by id), slots */
function weakest(x: PCtx, f: Fight, k: 0 | 1, engaged: boolean): number {
  const A = x.A;
  let best = -1;
  for (const s of live(x, f, k)) {
    const id = A.id[s];
    if (has(f.hurt[k], id) || x.u.god.isHeld('agent', id)) continue;
    if (engaged && !f.duels.some((q) => (k === 0 ? q.a : q.d).includes(id) && (k === 0 ? q.d : q.a).length)) continue;
    if (best < 0 || A.health[s] < A.health[best] || (A.health[s] === A.health[best] && id < A.id[best])) best = s;
  }
  return best;
}

function fell(x: PCtx, m: Mission, f: Fight, k: 0 | 1): boolean {
  // (the last two of a side do not fall in the line: they break first)
  let s = weakest(x, f, k, f.stage === STAGE.clash);
  if (s < 0) s = weakest(x, f, k, false);
  if (s < 0) { const hurt = live(x, f, k); if (f.stage !== STAGE.rout || !hurt.length) return false; s = hurt[0]; }
  drop(f, x.A.id[s]);
  f.fell[k]++;
  void m;
  die(x, s, DEATH.war);
  return true;
}

function wound(x: PCtx, f: Fight, k: 0 | 1): boolean {
  const A = x.A;
  // (one in four stays in the line at the least)
  if (live(x, f, k).length - f.hurt[k].length <= Math.max(2, f.who[k].length * 0.25)) return false;
  const s = weakest(x, f, k, true);
  if (s < 0) return false;
  A.health[s] = Math.max(0.15, A.health[s] - 0.25);
  A.remember(s, MEMK.wounded, x.tick, 0);
  drop(f, A.id[s]);
  f.hurt[k].push(A.id[s]);
  return true;
}

// ───────────────────────────── the end ─────────────────────────────

/** the day is decided: the books, the chronicle, and what the winners do */
function outcome(x: PCtx, m: Mission, f: Fight, from: Settlement, to: Settlement, sa: number): void {
  const A = x.A, won = f.won;
  const sh = shares(...strengths(x, f));
  const r = ensureRelation(x, from.polity, to.polity);
  // the cohort's fighters bleed too
  const coLoss = (won === sh.won ? sh.d : sh.a) * 0.5;
  const coDead = Math.round(to.cohort.n[1] * coLoss * 100) / 100;
  to.cohort.n[1] = Math.max(0, to.cohort.n[1] - coDead);
  const deadA = f.fell[0], deadD = f.fell[1];
  const total = deadA + deadD + Math.round(coDead);
  if (r) {
    const ka = side(r, from.polity), kd = side(r, to.polity);
    r.casualties[ka] += deadA;
    r.casualties[kd] += deadD + Math.round(coDead);
    r.score += (won ? 1 : -1) * (ka === 0 ? 1 : -1);
    r.last = x.tick;
    r.grievance[kd] = Math.min(3, r.grievance[kd] + 0.3 + deadD * 0.02);
    r.grievance[ka] = Math.min(3, r.grievance[ka] + deadA * 0.02);
  }
  for (const s of [...live(x, f, 0), ...live(x, f, 1)]) { A.remember(s, MEMK.fought, x.tick, to.id); A.skills[s * NS + SKILL.fight] = Math.min(1, A.skills[s * NS + SKILL.fight] + 0.04); }
  accident(x, from, 'battle', from.cell);
  accident(x, to, 'battle', to.cell);
  const lead = slotsOf(x, m)[0];
  const v = vars(x, from, lead ?? -1, { other: to.name, count: total, dead: deadA, theirs: deadD + Math.round(coDead) });
  let sack = false;
  if (won) {
    sack = true;
    if (m.kind !== 'raid') {
      // a beaten town with no one left to fight is taken
      const home = defenders(x, to);
      if (defenceStrength(x, to, home, false) < sa * 0.25 || home.length < 3) m.note = 'conquest';
      else if (hashFloat(m.id, 0xf13) < 0.4) burnSomething(x, to);
    }
  }
  tell(x.u, x.p, `${m.kind === 'raid' ? 'raid' : 'battle'}.${won ? 'won' : 'lost'}`, v, won ? from : to, [settlementRef(x, from), settlementRef(x, to)], m.kind === 'raid' ? 1 : 2);
  if (m.kind === 'raid') {
    grieve(x, to.polity, from.polity, 0.35);
    // (LIVING HISTORY: a raid among kin, inside one polity — politics.ts)
    if (from.polity === to.polity) kinRaided(x, from, to);
    // a raid is remembered (watch kept, walls raised) and is a lesson in itself: the 'raid' trigger of recipes
    to.recent.raided = x.tick;
    accident(x, to, 'raid', to.cell);
    accident(x, from, 'raid', from.cell);
  }
  x.u.emit({ t: 'battle', planet: x.p.id, pos: [f.at[0], f.at[1], f.at[2]], a: total, ref: settlementRef(x, to), data: { attacker: from.id, defender: to.id, won, dead: total, kind: m.kind } });
  if (to.besieged === m.id) to.besieged = -1;
  if (sack && live(x, f, 0).length) { f.stage = STAGE.sack; f.ts = x.tick; places(x, m, f); return; }
  m.note = won ? m.note || 'victory' : 'defeat';
  done(x, m, f);
}

/** the band turns for home and the town comes out again */
function done(x: PCtx, m: Mission, f: Fight): void {
  delete m.fight;
  homeward(x, m, m.note);
  release(x, m, f);
}

function callOff(x: PCtx, m: Mission, f: Fight): void {
  delete m.fight;
  release(x, m, f);
}

function release(x: PCtx, m: Mission, f: Fight): void {
  const A = x.A;
  for (const k of [0, 1] as const) for (const s of live(x, f, k)) if (A.task[s] === TASK.fight) interrupt(x, s);
  for (const s of (x.ps.members.get(m.to) ?? []).slice()) if (A.task[s] === TASK.fight && !A.mission[s]) interrupt(x, s);
}
