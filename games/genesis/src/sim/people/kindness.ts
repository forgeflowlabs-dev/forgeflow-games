// GENESIS — what people do when the god is kind, or shows a sign (stage 1, lane life). They used to go on with their work
// as if nothing had happened. Now most of those who saw it stop for a while, each by their own heart: some raise their
// arms, some go down on their knees, some run to tell whoever is nearest, after food some carry a basket of it home, and
// a few only look. It moves no belief and no worship of its own (god/regard.ts has weighed the act already).
//
// people/culture.ts witness notes the act (PeopleState.marvels); the next tick of the people answers it.

import type { PCtx } from './ctx.ts';
import type { PeopleState } from './state.ts';
import { AgentFlag, AnimState } from '../types.ts';
import { hashFloat } from '../core/rng.ts';
import { GODS, TASK } from './defs.ts';
import { distM } from './world.ts';
import { startTask } from './tasks.ts';
import { interrupt } from './people.ts';
import { doorSpot, outOfWalls } from './places.ts';
import { BELONG, FAITH, NEED_N } from './needs.ts';

/** an act just seen: where, how far, whether it was a harm, whether it gave food, and whose */
export interface Marvel { pos: [number, number, number]; r: number; kind: 'help' | 'harm' | 'wonder'; food: boolean; god: number }
/** what one does (TASK.thank, tData) */
export const THANK = { arms: 1, kneel: 2, look: 3, tell: 4, carry: 5 } as const;
/** of those who saw it and are free to stop, the share that does */
export const THANK_SHARE = 0.82;

const KEEP = new Set<number>([TASK.flee, TASK.evacuate, TASK.fight, TASK.raid, TASK.sleep, TASK.camp, TASK.sail, TASK.launch, TASK.board, TASK.possessed, TASK.migrate,
  TASK.found, TASK.bury, TASK.defy, TASK.thank, TASK.raiseChild, TASK.follow]);
const _p = [0, 0, 0], _q = [0, 0, 0];

export function noteMarvel(ps: PeopleState, pos: ArrayLike<number>, r: number, kind: 'help' | 'harm' | 'wonder', mag: number, food: boolean, god: number): void {
  // (the god's own body walking by has its own answer: god/seen.ts)
  if (kind !== 'harm' && mag < 0.1) return;
  const l = (ps.marvels ??= []);
  if (l.length < 8) l.push({ pos: [pos[0], pos[1], pos[2]], r, kind, food, god });
}

/** people.ts, the tick after: those who saw it answer */
export function answerMarvels(x: PCtx): void {
  const l = x.ps.marvels ?? [];
  delete x.ps.marvels;
  // (a blow beside a gift is a blow: people/danger.ts and god/regard.ts have that)
  const m = l.some((q) => q.kind === 'harm') ? undefined : l.find((q) => q.kind === 'help') ?? l[0];
  if (!m) return;
  const A = x.A, cell = x.p.cellAt(m.pos);
  for (let s = 0; s < A.hi; s++) {
    if (!A.alive[s] || A.inside[s] >= 0 || A.boat[s] >= 0 || A.mission[s] || KEEP.has(A.task[s])) continue;
    if (A.flags[s] & (AgentFlag.possessed | AgentFlag.sleepingIndoors) || x.u.god.isHeld('agent', A.id[s])) continue;
    A.posAt(s, x.tick, _p);
    if (distM(x.p, _p, m.pos) > m.r) continue;
    const id = A.id[s], h = hashFloat(id, x.tick, 0x7a11);
    if (h > THANK_SHARE) continue;
    const st = x.ps.settlement(A.settlement[s]);
    const g = s * GODS + m.god, love = A.love[g], fear = A.fear[g], k = hashFloat(id, x.tick, 0x7a12);
    const work = 16 + Math.round(18 * hashFloat(id, x.tick, 0x7a13));
    const child = (A.flags[s] & AgentFlag.child) !== 0;
    let data: number = child ? (k < 0.7 ? THANK.arms : THANK.look) : k < 0.34 ? THANK.arms : k < 0.58 ? THANK.kneel : k < 0.8 ? (m.food ? THANK.carry : THANK.tell) : THANK.look;
    // (who fears more than they trust kneels rather than cheers; who trusts looks on less)
    if (data === THANK.arms && fear > love + 0.15) data = THANK.kneel;
    if (data === THANK.look && love > 0.4) data = THANK.arms;
    let goal: number[] | null = null;
    if (data === THANK.tell) goal = nearestTo(x, s) ?? null;
    else if (data === THANK.carry && st && !st.band) goal = doorSpot(x, s, st, 5);
    interrupt(x, s);
    if (!A.alive[s]) continue;
    if (!goal) goal = outOfWalls(x, st, [_p[0], _p[1], _p[2]], 0.6);
    startTask(x, s, { kind: TASK.thank, goal, goalCell: x.p.cellAt(goal), work: data === THANK.carry ? 6 : work, data, data2: cell });
  }
}

/** a step short of the nearest other grown person within 60 m */
function nearestTo(x: PCtx, s: number): number[] | null {
  const A = x.A;
  let best = -1, bd = 60;
  for (const m of x.ps.members.get(A.settlement[s]) ?? []) {
    if (m === s || A.inside[m] >= 0 || A.flags[m] & AgentFlag.child) continue;
    A.posAt(m, x.tick, _q);
    const d = distM(x.p, _p, _q);
    if (d < bd) { bd = d; best = m; }
  }
  if (best < 0) return null;
  A.posAt(best, x.tick, _q);
  const f = Math.max(0, 1 - 1.3 / Math.max(1.3, bd));
  const o = [_p[0] + (_q[0] - _p[0]) * f, _p[1] + (_q[1] - _p[1]) * f, _p[2] + (_q[2] - _p[2]) * f];
  const l = Math.hypot(o[0], o[1], o[2]);
  return [o[0] / l, o[1] / l, o[2] / l];
}

/** work.ts: done; some go and tell whoever is near. True when that follows at once */
export function thankDone(x: PCtx, s: number): boolean {
  const A = x.A, nb = s * NEED_N, was = A.tData[s], cell = A.tData2[s];
  A.needs[nb + FAITH] = Math.min(1, A.needs[nb + FAITH] + 0.1);
  A.needs[nb + BELONG] = Math.min(1, A.needs[nb + BELONG] + 0.1);
  if ((was !== THANK.arms && was !== THANK.kneel) || hashFloat(A.id[s], x.tick, 0x7a14) > 0.4) return false;
  A.posAt(s, x.tick, _p);
  const goal = nearestTo(x, s);
  if (!goal) return false;
  startTask(x, s, { kind: TASK.thank, goal, goalCell: x.p.cellAt(goal), work: 18, data: THANK.tell, data2: cell });
  return true;
}

export function thankAnim(data: number): number {
  return data === THANK.arms ? AnimState.cheer : data === THANK.kneel ? AnimState.pray : data === THANK.tell ? AnimState.teach : data === THANK.carry ? AnimState.carry : AnimState.idle;
}
