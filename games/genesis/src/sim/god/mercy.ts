// The bound on what one act of the god takes from a town (stage 1, gate lane, audit G5; owner: "wrath survivable by
// default"). The wrath law (god/wrath.ts) scales the blow itself; what a blow sets going — a storm of fire that walks
// through the houses, lava at the doors, the cold after — it does not reach, and one default firestorm took 27 of 30. So
// a town under an act sent below full wrath is held to the act's share (wrath.ts deathShare: about a third at the default
// 0.3, everyone at 1): once so many have died of it, the next whom it would kill is left burned or broken, and lives.
//
// Nature's disasters, full wrath and the world-enders hold nobody. A strike at one named person (agent.kill) never asks.
// What people die of anyway — age, hunger, thirst, war, beasts, and sickness unless the act is one — is neither counted
// nor stayed.
// Kept in the save (god.rel.mercy, optional): one record a town, done with three days after the act is over.

import type { Universe } from '../world/universe.ts';
import type { Planet } from '../world/planet.ts';
import { DEATH } from '../people/defs.ts';
import { AgentFlag } from '../types.ts';
import { distM } from '../people/world.ts';
import { relOf, relKey } from './regard.ts';
import { deathShare } from './wrath.ts';

/** disasters that end worlds: theirs is no toll to bound */
export const WORLD_ENDERS: ReadonlySet<string> = new Set(['moon-fall', 'supervolcano', 'impact-winter', 'ice-age', 'rogue-flyby', 'comet']);

const OF_THE_BLOW: ReadonlySet<number> = new Set([DEATH.disaster, DEATH.fire, DEATH.cold, DEATH.heat, DEATH.injury, DEATH.suffocation, DEATH.drowning]);

/** how near a town must lie to an act to be under it (m beyond the act's own reach and the town's land) */
const NEAR = 300;
const AFTER_DAYS = 3;

/**
 * An act of the god at wrath `w` lies over this place (centre and reach in m): the towns under it are held to its share,
 * counted from how many they are when it first comes. `key` is the act (regard.ts ActCtx.key): a second act takes its own.
 */
export function holdTowns(u: Universe, p: Planet, pos: ArrayLike<number>, reach: number, w: number | null, key: string, sick = false): void {
  if (w === null || w >= 1 || !p.people) return;
  const ps = p.people;
  const until = u.tick + Math.round(AFTER_DAYS * p.st.dayHours * 60);
  for (const st of ps.settlements) {
    if (st.fallen >= 0 || distM(p, st.pos, pos) > reach + st.territory + NEAR) continue;
    const R = relOf(u);
    const all = (R.mercy ??= {});
    const k = relKey(p.id, st.id);
    const r = all[k];
    if (r && r.until > u.tick && r.act === key) { r.until = Math.max(r.until, until); continue; }
    const n = ps.members.get(st.id)?.length ?? 0;
    // (those who leave the burning town to found another have had their blow already: the same act takes no second share)
    const from = st.parent >= 0 ? all[relKey(p.id, st.parent)] : undefined;
    const may = from?.act === key ? 0 : Math.max(1, Math.floor(n * deathShare(w)));
    // (a second act while the first still burns: what the first had left to take is not taken as well)
    all[k] = { act: key, n, may, dead: 0, until, ...(sick ? { sick: true as const } : {}) };
  }
}

/** would this death be one more than the act over the town may take? Then it is stayed: hurt to the edge, alive. */
export function stayed(u: Universe, p: Planet, s: number, cause: number): boolean {
  const all = u.god.rel?.mercy;
  if (!all || !p.people || !(OF_THE_BLOW.has(cause) || cause === DEATH.disease)) return false;
  const A = p.people.agents;
  const r = all[relKey(p.id, A.settlement[s])];
  if (!r || (cause === DEATH.disease && !r.sick)) return false;
  if (r.until <= u.tick) { delete all[relKey(p.id, A.settlement[s])]; return false; }
  if (r.dead < r.may) { r.dead++; return false; }
  A.health[s] = Math.max(A.health[s], 0.06);
  A.flags[s] &= ~AgentFlag.onFire;
  return true;
}
