// GENESIS — tasks and movement (CONTRACT.md §8.3). A task is { kind, target, data, waypoints, work }: the agent walks
// its waypoints (analytic segments: position between ticks is interpolated, the sim does nothing meanwhile), works for
// `work` ticks at the goal, and when the work ends the task's effect is applied and the agent decides again.
//
// Paths: inside the settlement's territory the flow field gives the route (both directions, via the tree's common
// ancestor); elsewhere a bounded A*. Segment duration = distance / (walk speed × species × age × health × terrain ×
// road × weather). Every segment wears the cell it enters (roads emerge from traffic).

import { cellInTown, routeStep } from './townwalk.ts';
import type { PCtx } from './ctx.ts';
import type { Settlement } from './state.ts';
import { AgentFlag, AnimState } from '../types.ts';
import { flowPath, findPath } from '../grid/pathfind.ts';
import { PATH_MAX, PHASE, TASK, NEED, NN, NS, SKILL } from './defs.ts';
import { cellPos, distM, spotInCell, stepFactor, walkSpeed } from './world.ts';
import { STORM_BREAK, stormSeverity } from './shelter.ts';
import { itemIdx, pathOptsFor } from './resources.ts';
import { schedule } from './sched.ts';
import { wearRoad } from './roads.ts';
import { boatSwim, shoreBoat } from './missions.ts';
import { libraryEffect } from './knowledge.ts';
import { hashFloat } from '../core/rng.ts';
import { DEATH } from './defs.ts';
import { die } from './lifecycle.ts';
import { tell } from './story.ts';
import { vars, settlementRef } from './util.ts';
// SIM perf push 3 — the peoples' time-lapse (stretched tasks, batched walks: perf/plapse.ts)
import { batch, batchHops, ctxOf, goalCellOf, legOf, mergeArrival, storeIn, stretchFor, wearOf, workTicks } from '../perf/plapse.ts';
import { FIRE_BURN, FIRE_HERE, FLEE_SPRINT, heat } from './danger.ts';
import { fightAnim, fightFace, fightPace } from './battle.ts';
import { BURY } from './burial.ts';
import { THANK, thankAnim } from './kindness.ts';
import { faceOf } from './places.ts';

const _path: number[] = [];
/** the longest a walker goes without waking (ticks): longer legs are walked in parts */
export const MAX_LEG = 120;
const _a = [0, 0, 0];
const _b = [0, 0, 0];

/** the animation a task shows while working */
export function workAnim(kind: number): number {
  switch (kind) {
    case TASK.sleep: case TASK.camp: return AnimState.sleep;
    case TASK.eat: case TASK.drink: return AnimState.eat;
    case TASK.forage: return AnimState.forage;
    case TASK.farm: return AnimState.farm;
    case TASK.dig: case TASK.cutIce: case TASK.collectAir: return AnimState.dig;
    case TASK.chop: return AnimState.chop;
    case TASK.quarry: case TASK.mine: return AnimState.mine;
    case TASK.fish: return AnimState.fish;
    case TASK.hunt: return AnimState.hunt; // (LIVING LAND: stalking, closing on the game)
    case TASK.cook: return AnimState.cook;
    case TASK.tendFire: return AnimState.tend;
    case TASK.craft: case TASK.experiment: case TASK.reverse: case TASK.secrete: case TASK.repair: return AnimState.work;
    case TASK.build: return AnimState.build;
    case TASK.teach: case TASK.preach: return AnimState.teach;
    case TASK.learn: return AnimState.sit;
    case TASK.pray: case TASK.worship: case TASK.offer: return AnimState.pray;
    case TASK.mourn: case TASK.bury: return AnimState.mourn;
    case TASK.socialize: case TASK.court: case TASK.raiseChild: return AnimState.sit;
    case TASK.flee: return AnimState.flee;
    case TASK.bathe: return AnimState.swim;
    case TASK.warm: return AnimState.sit;
    case TASK.store: case TASK.haul: return AnimState.carry;
    case TASK.herd: return AnimState.herd; // (LIVING LAND: with the flock)
    // LIVING LAND: a child at play, at chores (fetching, picking, minding, watching a parent work); a gathering is a dance
    // or a mourning (beginWork: by its kind — people/gatherings.ts gatherAnim)
    case TASK.play: return AnimState.play;
    case TASK.chore: return AnimState.work;
    case TASK.gather: return AnimState.dance;
    case TASK.guard: return AnimState.idle;
    case TASK.heal: return AnimState.heal;
    case TASK.trade: return AnimState.trade;
    case TASK.raid: case TASK.fight: return AnimState.fight;
    case TASK.sail: return AnimState.sail;
    // a ship's ground crew at work on the pad; its crew waiting to board (space/ships.ts)
    case TASK.launch: return AnimState.build;
    case TASK.board: return AnimState.idle;
    // LIVING RELATIONSHIP: hunched in shelter from a storm; waiting out a disaster at a safe distance; praying at a
    // sacred place at a pilgrimage's end
    case TASK.shelter: return AnimState.shelter;
    case TASK.evacuate: return AnimState.sit;
    case TASK.pilgrimage: return AnimState.pray;
    // ARC §3.2: a defiant crowd (beginWork picks curse / hurl by tData)
    case TASK.defy: return AnimState.fist;
    default: return AnimState.idle;
  }
}

export interface TaskSpec {
  kind: number;
  /** goal point (unit vector) and its cell; null = work where you stand */
  goal: number[] | null;
  goalCell: number;
  work: number;
  target?: number;
  data?: number;
  data2?: number;
}

/** begin a task: plan the route and take the first step (or start working at once) */
export function startTask(x: PCtx, s: number, t: TaskSpec): void {
  const A = x.A;
  A.task[s] = t.kind;
  A.tTarget[s] = t.target ?? -1;
  A.tData[s] = t.data ?? -1;
  A.tData2[s] = t.data2 ?? -1;
  A.tWork[s] = Math.max(1, Math.round(t.work));
  // SIM perf push 3 (perf/plapse.ts): at 100x / 1000x a task of the day's work stands for up to k sessions (A.dmg
  // holds the stretch; never written at level 0)
  const kS = stretchFor(x, s, t);
  if (kS > 1) A.dmg[s] = kS;
  else if (A.dmg[s] !== 0) A.dmg[s] = 0;
  // settle where we are now (end of the last segment)
  A.posAt(s, x.tick, _a);
  A.fx[s] = _a[0]; A.fy[s] = _a[1]; A.fz[s] = _a[2];
  A.tx[s] = _a[0]; A.ty[s] = _a[1]; A.tz[s] = _a[2];
  A.t0[s] = x.tick; A.t1[s] = x.tick;
  // out of the shelter, unless staying in the very same one (a second sleep, warming up at home)
  if (A.inside[s] >= 0 && !(t.target === A.inside[s] && (t.kind === TASK.sleep || t.kind === TASK.warm || t.kind === TASK.shelter))) leaveShelter(x, s);
  // (prayer: on the very spot, or those who stood together would pray in one body)
  if (!t.goal || distM(x.p, _a, t.goal) < (t.kind === TASK.pray || t.kind === TASK.worship || t.kind === TASK.offer ? 0.4 : 2.5)) {
    if (t.goal) { A.gx[s] = t.goal[0]; A.gy[s] = t.goal[1]; A.gz[s] = t.goal[2]; A.gcell[s] = A.cell[s]; }
    beginWork(x, s);
    return;
  }
  A.gx[s] = t.goal[0]; A.gy[s] = t.goal[1]; A.gz[s] = t.goal[2];
  A.gcell[s] = goalCellOf(x, t.goal, t.goalCell); // (cellAt(goal); 100x / 1000x: the plan's cell — perf/plapse.ts)
  planRoute(x, s, A.cell[s], t.goalCell);
  A.phase[s] = PHASE.moving;
  nextSegment(x, s);
}

/** waypoints from cell `from` to `to` into the agent's path */
function planRoute(x: PCtx, s: number, from: number, to: number): void {
  const A = x.A;
  const st = x.ps.settlement(A.settlement[s]);
  let ok = false;
  // the home flow field routes through home: right for errands at home, wrong for a caravan's leg or a boat at sea — and
  // for a flight from fire, or an errand whose way home leads through one (the field was built before the flames: the
  // search below goes around burning cells where it can — people/danger.ts)
  const flee = A.task[s] === TASK.flee;
  let hot = flee;
  if (st && st.flow && from !== to && !A.mission[s] && A.boat[s] < 0 && !flee) {
    ok = flowPath(st.flow, from, to, _path);
    if (ok && throughFire(x.p, _path)) { ok = false; hot = true; }
  }
  if (!ok && from !== to) {
    const opts = pathOptsFor(x, A.species[s]);
    if (hot) opts.extra = fireCost(x.p);
    if (A.boat[s] >= 0) opts.swim = Math.max(opts.swim, boatSwim(x, A.boat[s]));
    // short hops need little search; long journeys a bit more (bounded either way)
    opts.maxExpand = 1500;
    // (fix r3 #7) a hunter of a people that does not swim keeps to the land where a way on foot exists (the search with
    // swimming took the short way over open sea: hunters swam kilometres, camped afloat and died of thirst)
    const dry = A.task[s] === TASK.hunt && A.boat[s] < 0 && opts.swim < 1 && !opts.fly && findPath(x.p, from, to, { ...opts, swim: 0 }, _path);
    if (!dry) findPath(x.p, from, to, opts, _path);
  }
  if (from === to) _path.length = 0;
  const n = Math.min(PATH_MAX, _path.length);
  const base = s * PATH_MAX;
  for (let i = 0; i < n; i++) A.path[base + i] = _path[i];
  A.pathLen[s] = n;
  A.pathPos[s] = 0;
}

/** does a route step into flames (where the fire step would turn the walker back: people/danger.ts FIRE_BURN)? */
function throughFire(p: PCtx['p'], path: number[]): boolean {
  for (let i = 0; i < path.length; i++) if (heat(p, path[i]) > FIRE_BURN) return true;
  return false;
}

/** a route's extra cost in a fire: a burning cell costs up to ~13 times its way, so a path goes around the flames */
function fireCost(p: PCtx['p']): (c: number) => number {
  return (c) => { const h = heat(p, c); return h > FIRE_HERE ? 1 + 12 * Math.min(1, h) : 1; };
}

/**
 * (stage 1 TOWN) In their own town people take its ways — from a door to the way, along it, out by a gate: the leg ends at
 * the next corner (written into `goal`; its cell is returned) and the walk goes on from there (people/townwalk.ts). The
 * route's cells inside the town are passed over. -1: an ordinary leg (out in the country, in a hurry, afloat, or at the
 * speeds that batch legs).
 */
function townLeg(x: PCtx, s: number, goal: number[]): number {
  const A = x.A, p = x.p;
  if (A.boat[s] >= 0 || HURRY.has(A.task[s]) || x.info[A.species[s]].def.fly || legOf(x, MAX_LEG, A.task[s]) !== MAX_LEG) return -1;
  // (there already, as most are who ask, or a few steps over the yard)
  { const u = A.gx[s] - _a[0], v = A.gy[s] - _a[1], w = A.gz[s] - _a[2], r = 10 / p.st.radius; if (u * u + v * v + w * w < r * r) return -1; }
  // (a parched or starving body takes the shortest way there is)
  if (A.needs[s * NN + NEED.water] < 0.3 || A.needs[s * NN + NEED.food] < 0.12) return -1;
  const st = x.ps.settlement(A.settlement[s]);
  if (!st || !cellInTown(x, st, A.cell[s])) return -1;
  const base = s * PATH_MAX;
  // the first place of the route outside the town, or its end
  let k = A.pathPos[s];
  while (k < A.pathLen[s]) {
    if (p.f.water[A.path[base + k]] > 0.6) return -1;
    if (!cellInTown(x, st, A.path[base + k])) break;
    k++;
  }
  if (k < A.pathLen[s]) spotInCell(p, A.path[base + k], A.id[s], k + 8, goal);
  else { if (A.pathLen[s] >= PATH_MAX) return -1; goal[0] = A.gx[s]; goal[1] = A.gy[s]; goal[2] = A.gz[s]; if (!cellInTown(x, st, goalCell(x, s))) return -1; }
  const c = routeStep(x, st, s, A.id[s], _a, goal);
  if (c < 0 || p.f.water[c] > 0.6) return -1;
  A.pathPos[s] = k;
  return c;
}
const _c = [0, 0, 0];

/** who runs in a straight line, ways or no ways */
const HURRY: ReadonlySet<number> = new Set([TASK.flee, TASK.evacuate, TASK.shelter, TASK.fight]);

/** at a segment end: walk on, or arrive */
export function nextSegment(x: PCtx, s: number): void {
  const A = x.A;
  const p = x.p;
  // where we are (end of the previous segment)
  _a[0] = A.tx[s]; _a[1] = A.ty[s]; _a[2] = A.tz[s];
  const from = A.cell[s];
  let to: number;
  const goal = _b;
  // (SIM perf push 3: this segment ends at the task's goal point — at 1000x the work then follows without a wake-up)
  let atGoal = false;
  const c = townLeg(x, s, goal);
  if (c >= 0) to = c;
  else if (A.pathPos[s] < A.pathLen[s]) {
    to = A.path[s * PATH_MAX + A.pathPos[s]];
    A.pathPos[s]++;
    if (A.pathPos[s] >= A.pathLen[s] && to === goalCell(x, s)) {
      goal[0] = A.gx[s]; goal[1] = A.gy[s]; goal[2] = A.gz[s];
      atGoal = true;
    } else spotInCell(p, to, A.id[s], A.pathPos[s] + 7, goal);
  } else {
    // final approach to the goal point (it may lie in the current cell, or the path ran out: re-plan once more)
    goal[0] = A.gx[s]; goal[1] = A.gy[s]; goal[2] = A.gz[s];
    to = goalCell(x, s);
    atGoal = true;
    if (to !== from && A.pathLen[s] >= PATH_MAX) {
      planRoute(x, s, from, to);
      if (A.pathLen[s] > 0) { nextSegment(x, s); return; }
    }
    const d0 = distM(p, _a, goal);
    if (d0 < 1.5) { arrive(x, s); return; }
    // no route reached the goal's neighbourhood (across water, up a cliff): work where we stand instead of walking a
    // straight line over whatever lies between
    if (to !== from && !adjacentCells(p, from, to)) { arrive(x, s); return; }
  }
  const d = distM(p, _a, goal);
  const sp = x.info[A.species[s]].def;
  // (PUNCH P22) a townsman whose way leads onto open water — over a lake to the far shore, out to the fishing grounds —
  // takes the town's boat at the water's edge rather than swimming (and leaves it at the far shore, below). A band and a
  // mission's crew carry their own; a bather goes in to swim.
  if (A.boat[s] < 0 && to !== from && p.f.water[to] > 0.6 && !sp.fly && !A.mission[s] && A.task[s] !== TASK.bathe) {
    const st = x.ps.settlement(A.settlement[s]);
    if (st && !st.band) A.boat[s] = shoreBoat(x, st);
  }
  const afloat = A.boat[s] >= 0;
  const swim = afloat ? Math.max(sp.swim, boatSwim(x, A.boat[s])) : sp.swim;
  // a hull glides over deep water as over shallow (a swimmer tires in the deep; a boat does not)
  let k = to === from ? 1 : afloat && p.f.water[to] > 0.6 && !sp.fly ? 1 / swim : stepFactor(p, from, to, swim, !!sp.fly);
  if (k === Infinity) {
    // blocked (the water rose, a cliff): give up the route and work where we stand
    A.pathLen[s] = 0;
    arrive(x, s);
    return;
  }
  const age = A.flags[s] & AgentFlag.child ? 0.75 : A.flags[s] & AgentFlag.elder ? 0.7 : 1;
  // running for their lives: a flight from fire is a sprint (people/danger.ts FLEE_SPRINT; a fire front outruns a walk)
  // (LIVING RELATIONSHIP: out of a disaster's reach and in out of a storm, people hurry — people/shelter.ts)
  const sprint = A.task[s] === TASK.flee ? FLEE_SPRINT : A.task[s] === TASK.evacuate || A.task[s] === TASK.shelter ? 2 : A.task[s] === TASK.fight ? fightPace(A.tData[s]) : A.task[s] === TASK.bury && A.tData[s] === BURY.carry ? 0.7 : 1;
  const speed = sp.speed * speedEffect(x, A.settlement[s]) * sprint, ageF = age * (0.45 + 0.55 * A.health[s]);
  const v = walkSpeed(p, to, speed, ageF) / k;
  let dur = Math.max(1, Math.round(d / Math.max(0.01, v)));
  // SIM perf push 3 (perf/plapse.ts): legs are longer at 100x / 1000x and on land one segment walks on through several
  // waypoints; a stretched task's way is worn once per trip it stands for (at level 0: maxLeg MAX_LEG, wear 1)
  const maxLeg = legOf(x, MAX_LEG, A.task[s]); // (push 3 round 2: a flight from fire walks as at 1x)
  const wear = wearOf(x, s);
  if (maxLeg > MAX_LEG && dur < maxLeg && !afloat && !sp.fly && to !== from && p.f.water[to] <= 0.6) {
    batchHops(x, s, to, goal, dur, speed, ageF, sp.swim, maxLeg, goalCell(x, s), wear);
    if (batch.to !== to) atGoal = batch.atGoal;
    to = batch.to;
    dur = batch.dur;
  }
  // a leg longer than MAX_LEG is walked in parts (the same cell, the same spot: the next part goes on toward it), so
  // the walker is woken on the way — needs are lived on the road and a need turned critical can end the walk (one-cell
  // legs on a coarse world took a weak child 13-23 hours without a single decision)
  if (dur > maxLeg) {
    const f = maxLeg / dur;
    const gx = _a[0] + (goal[0] - _a[0]) * f, gy = _a[1] + (goal[1] - _a[1]) * f, gz = _a[2] + (goal[2] - _a[2]) * f;
    const gl = Math.hypot(gx, gy, gz) || 1;
    goal[0] = gx / gl; goal[1] = gy / gl; goal[2] = gz / gl;
    dur = maxLeg;
    atGoal = false;
    // walk on toward the same waypoint next time
    if (A.pathPos[s] > 0 && to === A.path[s * PATH_MAX + A.pathPos[s] - 1]) A.pathPos[s]--;
  }
  A.fx[s] = _a[0]; A.fy[s] = _a[1]; A.fz[s] = _a[2];
  A.tx[s] = goal[0]; A.ty[s] = goal[1]; A.tz[s] = goal[2];
  A.t0[s] = x.tick; A.t1[s] = x.tick + dur;
  A.heading[s] = bearing(_a, goal);
  const onWater = p.f.water[to] > 0.6 && !sp.fly;
  if (afloat && onWater) {
    A.anim[s] = AnimState.sail;
    A.flags[s] |= AgentFlag.boat;
    if (p.f.precip[to] > 5 && capsize(x, s, to)) return;
  } else {
    A.flags[s] &= ~AgentFlag.boat;
    // (PUNCH P22) a fisher of a town back on land leaves the boat at the shore (fishing.ts fishTask: only a fishing
    // trip puts a settled person in a boat; a mission's crew and a band keep theirs)
    if (afloat && !onWater && A.task[s] !== TASK.fish && !A.mission[s] && !x.ps.settlement(A.settlement[s])?.band) A.boat[s] = -1;
    A.anim[s] = A.task[s] === TASK.flee ? AnimState.flee : A.task[s] === TASK.evacuate || A.task[s] === TASK.shelter || (sprint >= 2 && A.task[s] === TASK.fight) ? AnimState.run : A.task[s] === TASK.bury && A.tData[s] === BURY.carry ? AnimState.bear : A.task[s] === TASK.thank && A.tData[s] === THANK.carry ? AnimState.carry : onWater ? AnimState.swim : sp.fly ? AnimState.fly : A.carryItem(s) >= 0 ? AnimState.carry : AnimState.walk;
    // (LIVING LAND: a hunter home with the kill shoulders the game)
    if (A.anim[s] === AnimState.carry && A.carryItem(s) === itemIdx(x, 'meat')) A.anim[s] = AnimState.carryGame;
  }
  if (to !== A.cell[s]) {
    A.cell[s] = to;
    x.ps.buckets.move(s, to);
    // (a stretched task's way is its trips: each wears it — perf/plapse.ts)
    if (!sp.fly) { wearRoad(x, to); for (let i = 1; i < wear; i++) wearRoad(x, to); }
  }
  // (SIM perf push 3, perf/plapse.ts: at 1000x the work begins where this last leg ends, without a wake-up between)
  if (atGoal && !afloat && mergeArrival(x, A.task[s])) { beginWork(x, s, A.t1[s]); return; }
  schedule(x, s, A.t1[s]);
}

const _cap = [0, 0, 0];
/** a storm at sea: a raft goes over easily, a sailship rarely; the drowned are remembered (taboo on boats, culture.ts) */
export function capsize(x: PCtx, s: number, c: number): boolean {
  const A = x.A;
  const it = x.c.items.list[A.boat[s]];
  const p = it?.id === 'raft' ? 0.05 : it?.tags.includes('ship') ? 0.004 : 0.015;
  if (hashFloat(A.id[s], c, x.tick, 0xb0a7) >= p * Math.min(3, x.p.f.precip[c] / 5)) return false;
  const st = x.ps.settlement(A.settlement[s]);
  // (SIMFIX 0) a townsman in the town's lent boat (fishing.ts fishTask, travel) within a cell of the shore makes land
  if (st && !st.band) {
    if (!A.mission[s]) {
      const g = x.p.grid;
      for (let e = g.nbrStart[c]; e < g.nbrStart[c + 1]; e++) if (x.p.f.water[g.nbr[e]] < 0.4) return false;
    }
    // (SIMFIX 0b) and a rowing boat on the home water rides out rain: only a storm at the shelter break overturns it (the
    // fisher rows in at the first hard rain: shelter.ts stormBreaks) — sf2 seed 1 drowned 4 town fishers in rain
    // (SIMFIX 0c) so does a town's errand over the water — a trade caravan on its raft: sf3 seed 1 drowned 3 traders in
    // rain at storm severity 0.15-0.29 once the towns built rafts (SIMFIX 1). A band's crossing keeps the old odds.
    cellPos(x.p, c, _cap);
    if (stormSeverity(x, _cap, c) < STORM_BREAK) return false;
  }
  if (st) {
    st.recent.drowned = (st.recent.drowned ?? 0) + 1;
    if (st.recent.boatLost === undefined || x.tick - st.recent.boatLost > x.day) {
      st.recent.boatLost = x.tick;
      tell(x.u, x.p, 'boat.lost', vars(x, st, -1, { count: 1 }), st, [settlementRef(x, st)], 1);
    }
  }
  die(x, s, DEATH.drowning);
  return true;
}

/** the cell of the agent's goal point (kept with it; recomputed if an old save has none) */
function goalCell(x: PCtx, s: number): number {
  const A = x.A;
  if (A.gcell[s] < 0) A.gcell[s] = x.p.cellAt([A.gx[s], A.gy[s], A.gz[s]]);
  return A.gcell[s];
}

function adjacentCells(p: PCtx['p'], a: number, b: number): boolean {
  const g = p.grid;
  for (let e = g.nbrStart[a]; e < g.nbrStart[a + 1]; e++) if (g.nbr[e] === b) return true;
  return false;
}

/** the cell an agent stands in, from where its body really is */
export function syncCell(x: PCtx, s: number): void {
  const A = x.A;
  A.posAt(s, x.tick, _a);
  const c = x.p.cellAt(_a);
  if (c !== A.cell[s]) { A.cell[s] = c; x.ps.buckets.move(s, c); }
}

/**
 * Re-book an agent that has drifted more than a cell from its body; true if it moved. A leg books its walker into the
 * leg's far cell when it sets out (nextSegment) and decisions start from that cell — one step ahead of the body at
 * most, which is the walk's own plan (planning from the body instead marooned people in a meteor crater: from its
 * floor every way out is a wall, 4 days for a cell, and they died of thirst under the rim they were booked on). But a
 * flight interrupted and re-planned from its booked cell again and again (people.ts fireCheck) left the body two cells
 * behind: it planned a drink "right here" at the booked cell, beginWork set the true cell, the drink found no water,
 * and a band that had outrun a wildfire died of thirst beside a spring.
 */
export function rebookIfAdrift(x: PCtx, s: number, body: number): boolean {
  const A = x.A;
  if (body === A.cell[s] || adjacentCells(x.p, body, A.cell[s])) return false;
  A.cell[s] = body;
  x.ps.buckets.move(s, body);
  return true;
}

/** the cell an agent's body is in now (its booked cell, A.cell, is the far cell of the leg it walks) */
export function bodyCell(x: PCtx, s: number): number {
  x.A.posAt(s, x.tick, _a);
  return x.p.cellAt(_a);
}

/** reached the goal: start the work phase */
export function arrive(x: PCtx, s: number): void {
  const A = x.A;
  A.posAt(s, x.tick, _a);
  A.fx[s] = _a[0]; A.fy[s] = _a[1]; A.fz[s] = _a[2];
  A.tx[s] = _a[0]; A.ty[s] = _a[1]; A.tz[s] = _a[2];
  A.t0[s] = x.tick; A.t1[s] = x.tick;
  beginWork(x, s);
}

/** start the work phase (`at`: when it begins — now, or at the end of the leg walking there: perf/plapse.ts) */
function beginWork(x: PCtx, s: number, at = x.tick): void {
  const A = x.A;
  A.phase[s] = PHASE.working;
  A.anim[s] = workAnim(A.task[s]);
  // (LIVING LAND: a funeral is mourned, not danced — people/gatherings.ts GATHER_KIND.funeral = 3)
  if (A.task[s] === TASK.gather && A.tData[s] === 3) A.anim[s] = AnimState.mourn;
  // (ARC §4.3: under the covenant's bow — GATHER_KIND.covenant = 4 — half look up, half kneel)
  if (A.task[s] === TASK.gather && A.tData[s] === 4) A.anim[s] = A.id[s] & 1 ? AnimState.pray : AnimState.lookUp;
  // (ARC §3.2: throwing at the storm, else fists and curses by turns)
  if (A.task[s] === TASK.defy) A.anim[s] = A.tData[s] === 2 ? AnimState.hurl : A.id[s] & 1 ? AnimState.curse : AnimState.fist;
  if (A.task[s] === TASK.bury && A.tData[s] === BURY.dig) A.anim[s] = AnimState.dig;
  if (A.task[s] === TASK.thank) A.anim[s] = thankAnim(A.tData[s]);
  // (turned to what they came for: the shrine, the grave — people/places.ts)
  { const h = faceOf(x, s); if (h !== null) A.heading[s] = h; }
  // (a battle: each at their part in it, turned to the enemy — people/battle.ts)
  if (A.task[s] === TASK.fight) { A.anim[s] = fightAnim(A.tData[s], A.id[s]); const h = fightFace(x, s); if (h !== null) A.heading[s] = h; }
  if (at === x.tick) syncCell(x, s);
  // under a roof: sleeping at home, warming up inside
  const k = A.task[s];
  // (occupancy is kept against the building entered, A.inside — not A.home, which findShelter / assignHomes may change
  // while they are in: the count then leaked into the wrong building)
  if ((k === TASK.sleep || (k === TASK.warm && A.tData2[s] === 1)) && A.tTarget[s] >= 0 && (A.inside[s] < 0 || A.inside[s] === A.tTarget[s])) {
    const b = x.ps.building(A.tTarget[s]);
    if (b && b.progress >= 1 && !(b.flags & 2)) {
      A.flags[s] |= AgentFlag.sleepingIndoors;
      // (already in it — sheltered from a storm there, LIVING §3.7 — counted once)
      if (A.inside[s] < 0) { A.inside[s] = b.id; b.occupants++; }
    }
  }
  // (LIVING RELATIONSHIP §3.7: sheltering from a storm under a roof — inside, not asleep: people/shelter.ts)
  if (k === TASK.shelter && A.tTarget[s] >= 0 && A.inside[s] < 0) {
    const b = x.ps.building(A.tTarget[s]);
    if (b && b.progress >= 1 && !(b.flags & 2)) {
      A.inside[s] = b.id;
      b.occupants++;
    }
  }
  // (a stretched task works its k sessions and the trips home they stand for: perf/plapse.ts; tWork at level 0)
  schedule(x, s, at + workTicks(x, s));
}

/** step out of a shelter (occupancy bookkeeping) */
export function leaveShelter(x: PCtx, s: number): void {
  const A = x.A;
  A.flags[s] &= ~AgentFlag.sleepingIndoors;
  const id = A.inside[s];
  A.inside[s] = -1;
  if (id < 0) return;
  const b = x.ps.building(id);
  if (b && b.occupants > 0) b.occupants--;
}

/**
 * Heal occupancy drift (hourly, per settlement): each shelter's count is the members inside it; anyone inside a building
 * that has gone (burnt, ruined, razed) is outside again.
 */
export function recountShelters(x: PCtx, st: Settlement): void {
  const A = x.A;
  const blds = x.ps.of(st.id);
  for (const b of blds) b.occupants = 0;
  for (const m of x.ps.members.get(st.id) ?? []) {
    const id = A.inside[m];
    if (id < 0) continue;
    const b = x.ps.building(id);
    if (!b || b.progress < 1 || b.flags & 2) { A.inside[m] = -1; A.flags[m] &= ~AgentFlag.sleepingIndoors; continue; }
    if (b.settlement === st.id) b.occupants++;
  }
}

/** bearing (0 = north, + east) from a to b */
export function bearing(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let ex = a[2], ez = -a[0];
  let el = Math.hypot(ex, ez);
  if (el < 1e-9) { ex = 1; ez = 0; el = 1; }
  ex /= el; ez /= el;
  const nx = a[1] * ez, ny = a[2] * ex - a[0] * ez, nz = -a[1] * ex;
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const de = dx * ex + dz * ez, dn = dx * nx + dy * ny + dz * nz;
  if (Math.abs(de) + Math.abs(dn) < 1e-14) return 0;
  return Math.atan2(de, dn);
}

/** walking-speed multiplier from what the settlement knows (riding, railways, buoyancy...) */
function speedEffect(x: PCtx, sid: number): number {
  const st = x.ps.settlement(sid);
  if (!st) return 1;
  return Math.min(2.2, libraryEffect(x, st, 'speed'));
}

/** the settlement's store point (its first standing store building, else the centre) */
export function storePoint(x: PCtx, st: Settlement, out: number[]): number {
  const cx = ctxOf(x, st); // (100x / 1000x: the settlement's store buildings, sorted out once — perf/plapse.ts)
  if (cx) return storeIn(cx, st, out);
  for (const b of x.ps.of(st.id)) {
    if (b.progress < 1 || b.damage >= 0.9) continue;
    if (x.c.buildings.list[b.type].provides.includes('store')) {
      out[0] = b.pos[0]; out[1] = b.pos[1]; out[2] = b.pos[2];
      return b.cell;
    }
  }
  out[0] = st.pos[0]; out[1] = st.pos[1]; out[2] = st.pos[2];
  return st.cell;
}

/** skill multiplier for yields: novices 0.6, masters ~1.6 */
export function skillYield(x: PCtx, s: number, skill: number): number {
  return 0.6 + 1.1 * x.A.skills[s * NS + skill];
}

export { SKILL };
