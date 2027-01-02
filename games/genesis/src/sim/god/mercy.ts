// The bound on what one act of the god takes from a town (stage 1, gate lane, audit G5; owner: "wrath survivable by
// default"). The wrath law (god/wrath.ts) scales the blow itself; what a blow sets going — a storm of fire that walks
// through the houses, lava at the doors, the cold after — it does not reach, and one default firestorm took 27 of 30. So
// a town under an act sent below full wrath is held to the act's share (wrath.ts deathShare: about a third at the default
// 0.3, everyone at 1): once so many have died of it, the next whom it would kill is left burned or broken, and lives.
//
// Nature's disasters, full wrath and the world-enders hold nobody. A strike at one named person (agent.kill) never asks.
// Hunger and thirst count too while the record stands: a well under ash and a day spent fleeing kill as surely as the blow
// (review 2027-01-02: sixteen died of thirst six days after one default volcano). Age, war, beasts, and sickness unless
// the act is one, are neither counted nor stayed.
// A town has ONE record (god.rel.mercy, optional in the save), done with three days after the last act on it is over: a
// second act in that time joins it. It may raise the share, never begin the count again (a 5-worship crater between free
// strokes of lightning used to, and 7 of 30 were left after a day).

import type { Universe } from '../world/universe.ts';
import type { Planet } from '../world/planet.ts';
import { DEATH, NEED } from '../people/defs.ts';
import { interrupt } from '../people/people.ts';
import { leaveShelter } from '../people/tasks.ts';
import { makeCtx } from '../people/ctx.ts';
import { AgentFlag, BuildingFlag } from '../types.ts';
import { distM } from '../people/world.ts';
import type { RelState } from './state.ts';
import { relOf, relKey, currentAct } from './regard.ts';
import { currentWrath, deathShare } from './wrath.ts';
import { REACH } from './reach.ts';
import type { Settlement } from '../people/state.ts';

type Mercy = NonNullable<RelState['mercy']>[string];

/** disasters that end worlds: theirs is no toll to bound */
export const WORLD_ENDERS: ReadonlySet<string> = new Set(['moon-fall', 'supervolcano', 'impact-winter', 'ice-age', 'rogue-flyby', 'comet']);

const OF_THE_BLOW: ReadonlySet<number> = new Set([DEATH.disaster, DEATH.fire, DEATH.cold, DEATH.heat, DEATH.injury, DEATH.suffocation, DEATH.drowning,
  DEATH.starvation, DEATH.thirst]);

/** the free acts that are the death themselves (DEATH.god): counted, where a strike that is paid for at one named person is not */
const FREE_BLOWS: ReadonlySet<string> = new Set(['miracle.lightning', 'hand.slap', 'thrown']);
/** the free acts that break walls themselves (a fire that follows them is counted by the days, see tolled) */
const FREE_BREAKS: ReadonlySet<string> = new Set([...FREE_BLOWS, 'hand.grab', 'fire.ignite', 'weather.paint']);

/**
 * Nothing free may wipe out a town (owner 2026-12-22): what the player's free acts take, people and roofs, is one toll per
 * town (god.rel.toll, optional in the save): at most a third of each. Once it is full they do no more harm at all. It
 * empties slowly: nothing in the first three quiet days, then a third of it a week, and never more than `most` of the town
 * in `days` days, however the sieges are spread. Only a blow that falls counts as unrest: one that is turned aside does not.
 */
export const TOLL = { share: 1 / 3, quiet: 3, week: 1 / 3, most: 0.4, days: 30 };

/** how near a town must lie to an act to be under it (m beyond the act's own reach and the town's land) */
const NEAR = 300;
const AFTER_DAYS = 3;

/**
 * The record over a town now. A town that had to be given up is the same people under a new name: the one they found next
 * goes on under the old one's record (review 2027-01-02: a volcano drove thirty out after it had taken its ten, and then
 * took nine of the twenty-nine who settled two kilometres off). Who founds a second town out of them keeps none of it.
 */
function recordOf(u: Universe, p: Planet, sid: number): Mercy | undefined {
  const all = u.god.rel?.mercy;
  if (!all || sid < 0) return undefined;
  const k = relKey(p.id, sid), own = all[k];
  if (own && own.until > u.tick) return own;
  const st = p.people?.settlement(sid);
  if (!st) return undefined;
  for (const o of p.people!.settlements) {
    const q = o.id !== sid && (o.fallen >= 0 || o.id === st.parent) ? all[relKey(p.id, o.id)] : undefined;
    if (!q || q.until <= u.tick || (st.founded >= 0 ? st.founded < (q.at ?? 0) : st.id < o.id)) continue; // (founded −1: still on the road)
    const first = o.fallen >= 0 && q.heir === undefined;
    all[k] = first ? { ...q } : { act: q.act, n: q.n, may: 0, dead: 0, until: q.until, at: q.at ?? u.tick };
    if (first) q.heir = sid;
    return all[k];
  }
  return undefined;
}

/** one town under an act at wrath `w` */
function hold(u: Universe, p: Planet, st: Settlement, w: number, key: string, sick: boolean): void {
  const all = (relOf(u).mercy ??= {});
  const k = relKey(p.id, st.id);
  const until = u.tick + Math.round(AFTER_DAYS * p.st.dayHours * 60);
  const r = recordOf(u, p, st.id);
  if (r && r.act === key) { r.until = Math.max(r.until, until); return; }
  if (r) {
    // (a town of those who left a burning one took no share of its own, and takes none while that is still counted)
    if (r.may > 0) r.may = Math.max(r.may, Math.max(1, Math.floor(r.n * deathShare(w))));
    r.act = key;
    r.until = Math.max(r.until, until);
    if (sick) r.sick = true;
    return;
  }
  for (const q of Object.keys(all)) if (all[q].until <= u.tick) delete all[q];
  const n = p.people!.members.get(st.id)?.length ?? 0;
  // (what free blows took of it in these days is part of the same misfortune, as a second act's toll is)
  const t = tollOf(u, p, st.id, false), lately = tolled(u, p, t) ? t! : null, of = lately ? Math.max(n, lately.n) : n;
  all[k] = { act: key, n: of, may: Math.max(1, Math.floor(of * deathShare(w))), dead: lately ? Math.round(lately.dead) : 0, until, at: u.tick, ...(sick ? { sick: true as const } : {}) };
}

/** whose people are there, however far from home (a herdsman, a caravan): a blow on them is a blow on their town */
function homesOf(u: Universe, p: Planet, pos: ArrayLike<number>, reach: number): Set<number> {
  const A = p.people!.agents, out = new Set<number>(), at = [0, 0, 0];
  for (let s = 0; s < A.hi; s++) {
    if (!A.alive[s] || A.settlement[s] < 0 || out.has(A.settlement[s])) continue;
    A.posAt(s, u.tick, at);
    if (distM(p, at, pos) <= reach) out.add(A.settlement[s]);
  }
  return out;
}

/**
 * An act of the god at wrath `w` lies over this place (centre and reach in m): the towns under it are held to its share,
 * counted from how many they are when it first comes. `key` is the act (regard.ts ActCtx.key).
 */
export function holdTowns(u: Universe, p: Planet, pos: ArrayLike<number>, reach: number, w: number | null, key: string, sick = false): void {
  if (w === null || w >= 1 || !p.people) return;
  const abroad = homesOf(u, p, pos, reach);
  for (const st of p.people.settlements) {
    if (st.fallen >= 0 || !(abroad.has(st.id) || distM(p, st.pos, pos) <= reach + st.territory + NEAR)) continue;
    hold(u, p, st, w, key, sick);
  }
}

type Toll = NonNullable<RelState['toll']>[string];
const dayOf = (p: Planet): number => Math.max(60, p.st.dayHours * 60);
const roofsOf = (p: Planet, sid: number): number => p.people!.of(sid).filter((b) => b.progress >= 1 && !(b.flags & BuildingFlag.ruined)).length;
const may = (n: number): number => Math.max(1, Math.floor(n * TOLL.share));
const most = (n: number): number => Math.max(1, Math.floor(n * TOLL.most));

/** the free toll of a town as it stands now (made when `make`). Who leaves a town takes the share of its toll along. */
function tollOf(u: Universe, p: Planet, sid: number, make: boolean): Toll | undefined {
  const all = u.god.rel?.toll, st = sid >= 0 ? p.people?.settlement(sid) : undefined;
  if (!st || (!all && !make)) return undefined;
  const k = relKey(p.id, sid), day = dayOf(p), n = Math.max(1, p.people!.members.get(sid)?.length ?? 0);
  let t = all?.[k];
  if (!t && all) for (const o of p.people!.settlements) {
    const q = o.id !== sid && (o.fallen >= 0 || o.id === st.parent) ? all[relKey(p.id, o.id)] : undefined;
    if (!q || u.tick - q.from > TOLL.days * day || (st.founded >= 0 ? st.founded < q.from : st.id < o.id)) continue; // (founded −1: still on the road)
    const bn = Math.max(1, roofsOf(p, sid));
    t = all[k] = { ...q, n, dead: (may(n) * q.dead) / may(q.n), all: (most(n) * q.all) / most(q.n), bn, down: (may(bn) * q.down) / may(q.bn), downAll: (most(bn) * q.downAll) / most(q.bn) };
    break;
  }
  if (t) {
    // what has been forgiven since the last look: the quiet days beyond the first three
    const calm = t.hit + TOLL.quiet * day, since = Math.max(t.at, calm);
    if (u.tick > since) {
      const k2 = ((u.tick - since) / day / 7) * TOLL.week;
      t.dead = Math.max(0, t.dead - may(t.n) * k2);
      t.down = Math.max(0, t.down - may(t.bn) * k2);
    }
    t.at = u.tick;
    if (u.tick - t.from <= TOLL.days * day) return t;
    // a new month: counted from how many they are now, with what is still borne
    Object.assign(t, { dead: Math.min(t.dead, may(n)), all: 0, n, bn: Math.max(1, roofsOf(p, sid)), downAll: 0, from: u.tick });
    return t;
  }
  if (!make) return undefined;
  const made = (relOf(u).toll ??= {});
  for (const q of Object.keys(made)) if (u.tick - made[q].from > 2 * TOLL.days * day) delete made[q];
  return (made[k] = { n, dead: 0, all: 0, bn: Math.max(1, roofsOf(p, sid)), down: 0, downAll: 0, hit: -1e9, at: u.tick, from: u.tick });
}

const roomFor = (t: Toll): boolean => t.dead + 1 <= may(t.n) + 1e-6 && t.all + 1 <= most(t.n) + 1e-6;
const roomForRoof = (t: Toll): boolean => t.down + 1 <= may(t.bn) + 1e-6 && t.downAll + 1 <= most(t.bn) + 1e-6;
/** does what a free blow set going still lie over this town (its fire, its wounds)? */
const tolled = (u: Universe, p: Planet, t: Toll | undefined): boolean => !!t && u.tick - t.hit <= AFTER_DAYS * dayOf(p);

/**
 * A free blow falls on this person, or (sid −1) on this place, in a bound world: it joins the free toll of the towns it
 * concerns. Returns the name of a town that has borne all it can (nothing is counted then), null when the blow may fall.
 */
export function freeBlow(u: Universe, p: Planet, sid: number, pos: ArrayLike<number> | null, reach = 60): string | null {
  const ps = p.people;
  if (!u.god.bound || !ps) return null;
  const under: Settlement[] = [];
  const abroad = pos ? homesOf(u, p, pos, reach) : null;
  for (const st of ps.settlements) {
    if (st.fallen >= 0 || !(st.id === sid || abroad?.has(st.id) || (pos && distM(p, st.pos, pos) <= reach + st.territory + NEAR))) continue;
    const t = tollOf(u, p, st.id, true)!, r = recordOf(u, p, st.id);
    if (!roomFor(t) || (r && r.dead >= r.may)) return st.name;
    under.push(st);
  }
  for (const st of under) {
    const t = tollOf(u, p, st.id, true)!;
    if (!tolled(u, p, t)) { if (hungry(p, st.id)) t.lean = true; else delete t.lean; }
    t.hit = u.tick;
  }
  return null;
}

/** did this town go hungry or thirsty before the blows came? Then hunger is its own, and no toll holds it off. */
function hungry(p: Planet, sid: number): boolean {
  const A = p.people!.agents, m = p.people!.members.get(sid) ?? [], N = A.needs.length / A.alive.length;
  let f = 0, w = 0;
  for (const s of m) { f += A.needs[s * N + NEED.food]; w += A.needs[s * N + NEED.water]; }
  return m.length > 0 && Math.min(f, w) / m.length < 0.35;
}

/** the Hand's boulder left a hole here */
export function pitLeft(u: Universe, p: Planet, pos: ArrayLike<number>, radius: number): void {
  if (!u.god.bound || !p.people) return;
  for (const st of p.people.settlements) {
    if (st.fallen >= 0 || distM(p, st.pos, pos) > radius + st.territory + NEAR) continue;
    const t = tollOf(u, p, st.id, true)!;
    t.pits = [...(t.pits ?? []), [pos[0], pos[1], pos[2], Math.round(radius * 2 + 2 * p.edgeM)]].slice(-24);
  }
}

/** may the Hand lift one more house of this town? (it is counted as gone until it is set down whole: roofBack) */
export function roofTaken(u: Universe, p: Planet, sid: number): string | null {
  if (!u.god.bound || !p.people || sid < 0) return null;
  const t = tollOf(u, p, sid, true);
  if (!t) return null;
  if (!roomForRoof(t)) return p.people.settlement(sid)!.name;
  t.down++; t.downAll++; t.hit = u.tick;
  return null;
}
export function roofBack(u: Universe, p: Planet, sid: number): void {
  const t = u.god.bound ? tollOf(u, p, sid, false) : undefined;
  if (t) { t.down = Math.max(0, t.down - 1); t.downAll = Math.max(0, t.downAll - 1); }
}

/** is this moment a free act of the player's own (a cast under free wrath, a thing the Hand let fall)? */
function freeAct(): boolean {
  const act = currentAct();
  if (!act || act.god !== 0 || act.natural || !FREE_BREAKS.has(act.what)) return false;
  if (act.what === 'thrown') return act.key.startsWith('pr'); // (a storm's throw has the storm's key)
  const w = currentWrath();
  return w === null || w <= REACH.wrathFree;
}

/** remember that a free act put this person in danger */
function owe(u: Universe, p: Planet, s: number, far: boolean, days: number): void {
  const A = p.people!.agents, all = (relOf(u).owed ??= {}), id = A.id[s];
  for (const k of Object.keys(all)) if (all[k].until <= u.tick) delete all[k];
  const was = all[id], sid = was?.far && was.p === p.id ? was.s : A.settlement[s];
  if (sid < 0) return;
  if (far) tollOf(u, p, sid, true); // (the town as it is before it is carried off)
  all[id] = { s: sid, p: p.id, until: u.tick + Math.round(days * dayOf(p)), ...(far || was?.far ? { far: far ? u.tick : was!.far } : {}) };
}

/** the Hand set someone down (or a possessed one is sent) here: away from their town's land it is the god who must answer */
export function setDown(u: Universe, p: Planet, s: number, at: ArrayLike<number>): void {
  if (!u.god.bound || !p.people) return;
  const o = u.god.rel?.owed?.[p.people.agents.id[s]], sid = o?.far !== undefined && o.p === p.id && o.until > u.tick ? o.s : p.people.agents.settlement[s], st = p.people.settlement(sid);
  if (!st || distM(p, st.pos, at) <= st.territory + NEAR) return;
  owe(u, p, s, true, 10);
}

/** a pack made for nothing hurt someone */
export function mauled(u: Universe, p: Planet, s: number, by: number | undefined): void {
  if (u.god.bound && p.people && by !== undefined && by > u.tick) owe(u, p, s, false, AFTER_DAYS);
}

/** days a pack made for nothing is the god's; then it is as wild as any */
const PACK_DAYS = 30;
/** may a pack be made here for nothing? The name of a town that still has one, or has borne enough (`full`) */
export function packStays(u: Universe, p: Planet, pos: ArrayLike<number>): { town: string; full: boolean } | null {
  if (!u.god.bound || !p.people) return null;
  const near = p.people.settlements.filter((st) => st.fallen < 0 && distM(p, st.pos, pos) <= PACK_NEAR + st.territory);
  for (const st of near) {
    const t = tollOf(u, p, st.id, false);
    if (t && !roomFor(t)) return { town: st.name, full: true };
    for (const h of p.people.herds) if ((h.by ?? 0) > u.tick && h.count >= 0.5 && distM(p, st.pos, p.grid.pos.subarray(h.cell * 3, h.cell * 3 + 3)) <= PACK_NEAR + st.territory) return { town: st.name, full: false };
  }
  return null;
}
const PACK_NEAR = 2000;
export function packMade(u: Universe, p: Planet, id: number): void {
  const h = p.people?.herd(id);
  if (h && u.god.bound) h.by = u.tick + Math.round(PACK_DAYS * dayOf(p));
}

/** would this wall be one more than free acts may bring down? Then it stands, cracked. */
export function roofStayed(u: Universe, p: Planet, sid: number, why: string, pos: ArrayLike<number>): boolean {
  if (!u.god.bound || sid < 0) return false;
  const act = currentAct(), free = freeAct();
  if (act) { if (!free) return false; } else if (why !== 'fire' && why !== 'flood') return false;
  const t = tollOf(u, p, sid, free);
  // (the water that gathers in the hole of a boulder is the boulder's doing, however late it comes)
  const pit = why === 'flood' && !act;
  if (pit && !t?.pits?.some((q) => distM(p, q, pos) <= q[3])) return false;
  if (!t || (!free && !pit && (!tolled(u, p, t) || recordOf(u, p, sid)))) return false; // (a fire a paid act set is that act's own)
  if (!roomForRoof(t)) return true;
  t.down++; t.downAll++;
  return false;
}

/** would this death be one more than the act over the town may take? Then it is stayed: hurt to the edge, alive. */
export function stayed(u: Universe, p: Planet, s: number, cause: number): boolean {
  if (!p.people) return false;
  const A = p.people.agents, act = u.god.bound && freeAct();
  if (!act && !u.god.rel?.mercy && !u.god.rel?.toll) return false;
  const blow = cause === DEATH.god && FREE_BLOWS.has(currentAct()?.what ?? '');
  const ill = cause === DEATH.disease, hunger = cause === DEATH.starvation || cause === DEATH.thirst;
  const o = owedOf(u, p, s);
  if (!(act || OF_THE_BLOW.has(cause) || ill || blow || (o && cause === DEATH.predator))) return false;
  const sid = o?.s ?? A.settlement[s], r = recordOf(u, p, sid), t = tollOf(u, p, sid, act);
  // the free toll takes whoever dies: in a free act, whatever in it deals the death; of the danger one put them in (carried
  // off, mauled by its pack); of what it left behind (its fire, the hole of its boulder, a house lifted away); and for three
  // days after the last blow that fell, of what came of it. Never sickness, nor the hunger of a town that could not feed
  // itself before: nobody is kept alive by lightning. Under a paid act what follows is that act's.
  const left = !!t && ((cause === DEATH.fire && u.tick - t.hit <= FIRE_DAYS * dayOf(p)) || (cause === DEATH.drowning && !!t.pits?.some((q) => distM(p, q, at(u, p, s)) <= q[3]))
    || (cause === DEATH.cold && t.downAll > 0 && A.home[s] < 0));
  const mine = !!t && (act || (!!o && !ill && (!hunger || !!o.far)) || (!r && !ill && !(hunger && t.lean) && (left || tolled(u, p, t))));
  const its = !!r && (act || blow || !ill || !!r.sick);
  if (!mine && !its) return false;
  if ((!mine || roomFor(t!)) && (!its || r!.dead < r!.may)) {
    if (mine) { t!.dead++; t!.all++; if (act || o) t!.hit = u.tick; }
    if (its) r!.dead++;
    if (o) delete u.god.rel!.owed![A.id[s]];
    return false;
  }
  A.health[s] = Math.max(A.health[s], 0.06);
  A.flags[s] &= ~AgentFlag.onFire;
  if (o?.far) wayHome(u, p, s, o.s);
  else if (act) owe(u, p, s, false, AFTER_DAYS); // (what it was spared now it is not to die of tomorrow)
  return true;
}

const FIRE_DAYS = 10;
const _at = [0, 0, 0];
const at = (u: Universe, p: Planet, s: number): number[] => { p.people!.agents.posAt(s, u.tick, _at); return _at; };

/** the danger a free act put this person in, while it lasts (back on their town's land for half a day they are out of it) */
function owedOf(u: Universe, p: Planet, s: number): { s: number; far?: number } | null {
  const A = p.people!.agents, all = u.god.rel?.owed, o = all?.[A.id[s]];
  if (o && o.p === p.id && o.until > u.tick) {
    const st = p.people!.settlement(o.s);
    if (o.far === undefined || u.tick - o.far < dayOf(p) / 2 || !st || distM(p, st.pos, at(u, p, s)) > st.territory + NEAR) return o;
    delete all![A.id[s]];
  }
  // (one the player walks about answers to the player too)
  if (A.flags[s] & AgentFlag.possessed && u.god.possession.some((q) => q.agent === A.id[s] && q.god === 0)) {
    const st = p.people!.settlement(A.settlement[s]);
    if (st && u.god.bound && distM(p, st.pos, at(u, p, s)) > st.territory + NEAR) { tollOf(u, p, st.id, true); return { s: st.id, far: u.tick }; }
  }
  return null;
}

/** carried off to where they would die, from a town that has borne enough: they come home, more dead than alive */
function wayHome(u: Universe, p: Planet, s: number, sid: number): void {
  const x = makeCtx(u, p), A = x.A, st = p.people!.settlement(sid);
  if (!st) return;
  if (A.inside[s] >= 0) leaveShelter(x, s);
  A.place(s, st.pos[0], st.pos[1], st.pos[2], u.tick);
  A.cell[s] = p.cellAt(st.pos);
  x.ps.buckets.move(s, A.cell[s]);
  const N = A.needs.length / A.alive.length;
  A.health[s] = Math.max(A.health[s], 0.3);
  for (const k of [NEED.food, NEED.water, NEED.warmth]) A.needs[s * N + k] = Math.max(A.needs[s * N + k], 0.3);
  interrupt(x, s);
  if (u.god.rel?.owed) delete u.god.rel.owed[A.id[s]];
}
