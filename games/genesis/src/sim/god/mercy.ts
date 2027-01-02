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
import { DEATH } from '../people/defs.ts';
import { AgentFlag } from '../types.ts';
import { distM } from '../people/world.ts';
import type { RelState } from './state.ts';
import { relOf, relKey, currentAct } from './regard.ts';
import { deathShare, wrathLaw } from './wrath.ts';
import { REACH } from './reach.ts';
import type { Settlement } from '../people/state.ts';

type Mercy = NonNullable<RelState['mercy']>[string];

/** disasters that end worlds: theirs is no toll to bound */
export const WORLD_ENDERS: ReadonlySet<string> = new Set(['moon-fall', 'supervolcano', 'impact-winter', 'ice-age', 'rogue-flyby', 'comet']);

const OF_THE_BLOW: ReadonlySet<number> = new Set([DEATH.disaster, DEATH.fire, DEATH.cold, DEATH.heat, DEATH.injury, DEATH.suffocation, DEATH.drowning,
  DEATH.starvation, DEATH.thirst]);

/** nothing free may wipe out a town (owner 2026-12-22): the free strokes (lightning, a rebuke of the Hand, what it hurls)
 *  are acts like any other here, and once the toll is used up they do no more harm at all. */
export const FREE_KEY = 'free';
/** the free acts that are the death themselves (DEATH.god): counted, where a strike that is paid for at one named person is not */
const FREE_BLOWS: ReadonlySet<string> = new Set(['miracle.lightning', 'hand.slap', 'thrown']);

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
  all[k] = { act: key, n, may: Math.max(1, Math.floor(n * deathShare(w))), dead: 0, until, at: u.tick, ...(sick ? { sick: true as const } : {}) };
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

/** has this town borne all that may be taken from it for now? */
export function borne(u: Universe, p: Planet, sid: number): boolean {
  const r = recordOf(u, p, sid);
  return !!r && r.dead >= r.may;
}

/**
 * A free blow falls on this person, or (sid −1) on this place, in a bound world: the towns it concerns are held to the free
 * toll. Returns the name of a town that has borne all it can, null when the blow may fall.
 */
export function freeBlow(u: Universe, p: Planet, sid: number, pos: ArrayLike<number> | null, reach = 60): string | null {
  const ps = p.people;
  if (!u.god.bound || !ps) return null;
  const w = Math.min(wrathLaw(u), REACH.wrathFree);
  let name: string | null = null;
  const abroad = pos ? homesOf(u, p, pos, reach) : null;
  for (const st of ps.settlements) {
    if (st.fallen >= 0 || !(st.id === sid || abroad?.has(st.id) || (pos && distM(p, st.pos, pos) <= reach + st.territory + NEAR))) continue;
    hold(u, p, st, w, FREE_KEY, false);
    if (borne(u, p, st.id)) name ??= st.name;
  }
  return name;
}

/** would this death be one more than the act over the town may take? Then it is stayed: hurt to the edge, alive. */
export function stayed(u: Universe, p: Planet, s: number, cause: number): boolean {
  const all = u.god.rel?.mercy;
  const blow = cause === DEATH.god && FREE_BLOWS.has(currentAct()?.what ?? '');
  if (!all || !p.people || !(OF_THE_BLOW.has(cause) || cause === DEATH.disease || blow)) return false;
  const A = p.people.agents;
  const r = recordOf(u, p, A.settlement[s]);
  if (blow && r?.act !== FREE_KEY) return false;
  if (!r || (cause === DEATH.disease && !r.sick)) return false;
  if (r.dead < r.may) { r.dead++; return false; }
  A.health[s] = Math.max(A.health[s], 0.06);
  A.flags[s] &= ~AgentFlag.onFire;
  return true;
}
