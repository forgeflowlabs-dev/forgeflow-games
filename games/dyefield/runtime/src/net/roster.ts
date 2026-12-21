// DYEFIELD — ONLINE roster (CONTRACT_ONLINE §O4.5 step 2, §O7.1). THREE-free, DOM-free.
//
// Runner ids equal roster indexes. TEAMS / DUEL: each human's side comes from resolveTeams() — the ONE function the room
// lobby also draws its team lists with, so what the lobby shows is exactly what the match uses (owner 2026-12-21: "we both
// are ORANGE but when the game starts they are switched to blue"). Two policies:
//   'balance' (quick match, and the default): humans split so the human counts differ by ≤ 1 (each human's crew preference
//             honoured while balance allows, lowest slots first);
//   'picks'   (code rooms): a human's pick (crew 1 | 2) is honoured up to the side's size (4, DUEL 1), lowest slot first, so
//             friends may stack on one crew; AUTO (crew 0) and any overflow go to the side with fewer humans (tie → SUNCREW).
// SUNCREW ids 0..3, GULF CREW ids 4..7, bots fill each side to 4.
// FFA: one runner per crew; each human keeps its FFA colour first-come by slot (a taken colour → the lowest free one);
// humans take ids 0.., bots the remaining crews in ascending crew order. Bot names are random handles from the match seed
// (core/match/handles.ts; never a human's name), bot kits from the mixed lineup. EVERY entry is built bot: true
// (the BotDirector then has a brain for every runner, ready for a takeover); the host marks the human-driven ones with
// BotDirector.setHuman.

import { hash32 } from '../core/rng.ts';
import { FFA_CREWS_MAX, TEAM_GULF, TEAM_SUN, type TeamId } from '../core/types.ts';
import { TEAM_SIZE, type BotSkill, type RosterEntry } from '../core/match/roster.ts';
import { randomHandles } from '../core/match/handles.ts';
import { WEAPONS } from '../core/data.ts';
import { sanitizeName, type WireMember, type WireSeat } from './proto.ts';

/** the mixed bot lineup of view/players.ts mixedBotKits (copied: the net core is THREE-free) */
export function mixedKits(humanKit: string): string[] {
  const all = WEAPONS.kits.map((k) => k.id);
  const mates = all.filter((k) => k !== humanKit);
  while (mates.length < 3) mates.push(all[mates.length % all.length] ?? humanKit);
  const rivals = [...all];
  while (rivals.length < 4) rivals.push(all[rivals.length % all.length] ?? humanKit);
  return [...mates.slice(0, 3), ...rivals.slice(0, 4)];
}

/** how a room places humans on the two crews: 'balance' (quick match) or 'picks' (code rooms) — see the header */
export type TeamPolicy = 'balance' | 'picks';

/** humans per side: DUEL 1, TEAMS 4 */
export const sideSize = (mode: 'teams' | 'ffa' | 'duel'): number => (mode === 'duel' ? 1 : TEAM_SIZE);

/** a member's crew pick: 1 SUNCREW | 2 GULF CREW | 0 AUTO (anything else is AUTO) */
export const crewPick = (crew: unknown): 0 | 1 | 2 => (crew === 1 ? 1 : crew === 2 ? 2 : 0);

/**
 * TEAMS / DUEL: the crew (1 | 2) each human plays on, by slot. `members` are the humans the match is built for (the host
 * passes the connected humans the Room assigned; the lobby passes its connected members) — only the first 2 × side size by
 * slot take part, exactly as buildOnlineRoster. Deterministic: the same members give the same sides on every device.
 */
export function resolveTeams(members: readonly Pick<WireMember, 'slot' | 'crew'>[], mode: 'teams' | 'ffa' | 'duel', policy: TeamPolicy = 'balance'): Map<number, TeamId> {
  const perSide = sideSize(mode);
  const hs = [...members].sort((a, b) => a.slot - b.slot).slice(0, perSide * 2);
  // 'balance' caps each side at half the humans (rounded up); 'picks' only at the side's size
  const cap = policy === 'picks' ? perSide : Math.ceil(hs.length / 2);
  const out = new Map<number, TeamId>();
  const cnt = [0, 0, 0];
  const deferred: number[] = [];
  for (const m of hs) {
    const pref = crewPick(m.crew);
    if (pref && cnt[pref] < cap) { out.set(m.slot, pref as TeamId); cnt[pref]++; } else deferred.push(m.slot);
  }
  for (const slot of deferred) {
    let s = cnt[1] <= cnt[2] ? 1 : 2;
    if (cnt[s] >= perSide) s = 3 - s;
    out.set(slot, s as TeamId);
    cnt[s]++;
  }
  return out;
}

/**
 * The lobby's team picker (code rooms): may `slot` switch to `side`? Refused only when the side already holds its full size
 * of OTHER humans who picked it (AUTO players there would move over). `members` = the room's connected members.
 */
export function canPickSide(members: readonly Pick<WireMember, 'slot' | 'crew'>[], mode: 'teams' | 'ffa' | 'duel', slot: number, side: 1 | 2): boolean {
  const pickers = members.filter((m) => m.slot !== slot && crewPick(m.crew) === side).length;
  return pickers < sideSize(mode);
}

export interface OnlineRoster { roster: RosterEntry[]; seats: WireSeat[] }

const validKit = (k: string): string => (WEAPONS.kits.some((x) => x.id === k) ? k : 'mist-rasp');

/** random player handles for the seats bots fill (owner 2026-10-13: never a fixed pool), none equal to a human's name */
function botNames(humans: readonly string[], seed: number): string[] {
  return randomHandles(seed, 12, humans);
}

/** the roster + seats for `members` (connected humans, any order) */
export function buildOnlineRoster(members: readonly WireMember[], mode: 'teams' | 'ffa' | 'duel', seed: number, skill: BotSkill, policy: TeamPolicy = 'balance'): OnlineRoster {
  // DUEL: one runner a side (two humans, or a human and one bot); the sim plays it as TEAMS
  const perSide = sideSize(mode);
  const hs = [...members].sort((a, b) => a.slot - b.slot).slice(0, perSide * 2);
  const names = hs.map((m) => sanitizeName(m.name, hash32(seed, m.slot)));
  const pool = botNames(names, seed);
  const kits = mixedKits(validKit(hs[0]?.kit ?? 'mist-rasp'));
  let botIx = 0;
  const nextBot = (): { name: string; kit: string } => {
    const k = botIx++;
    return { name: pool[k % pool.length], kit: kits[k % kits.length] };
  };
  const roster: RosterEntry[] = [];
  const seats: WireSeat[] = [];
  if (mode === 'ffa') {
    const taken = new Set<number>();
    const crewOf: number[] = [];
    for (const m of hs) {
      let c = Number.isInteger(m.color) && m.color >= 1 && m.color <= FFA_CREWS_MAX ? m.color : 1;
      if (taken.has(c)) { c = 1; while (taken.has(c) && c <= FFA_CREWS_MAX) c++; }
      taken.add(c);
      crewOf.push(c);
    }
    hs.forEach((m, i) => {
      roster.push({ id: i, name: names[i], team: crewOf[i] as TeamId, kit: validKit(m.kit), bot: true, skill });
      seats.push({ slot: m.slot, runner: i });
    });
    for (let c = 1; c <= FFA_CREWS_MAX && roster.length < FFA_CREWS_MAX; c++) {
      if (taken.has(c)) continue;
      const b = nextBot();
      roster.push({ id: roster.length, name: b.name, team: c as TeamId, kit: b.kit, bot: true, skill });
    }
    return { roster, seats };
  }
  // TEAMS / DUEL: the sides resolveTeams gives (the lobby shows the same)
  const sideOf = resolveTeams(hs, mode, policy);
  const side = hs.map((m) => sideOf.get(m.slot) ?? TEAM_SUN);
  for (const team of [TEAM_SUN, TEAM_GULF]) {
    const mine = hs.map((m, i) => ({ m, i })).filter((x) => side[x.i] === team);
    for (const { m, i } of mine) {
      seats.push({ slot: m.slot, runner: roster.length });
      roster.push({ id: roster.length, name: names[i], team, kit: validKit(m.kit), bot: true, skill });
    }
    while (roster.length < (team === TEAM_SUN ? perSide : perSide * 2)) {
      const b = nextBot();
      roster.push({ id: roster.length, name: b.name, team, kit: b.kit, bot: true, skill });
    }
  }
  return { roster, seats };
}

/** CONTRACT_ONLINE §O7.1: the bot runner a late joiner takes — TEAMS on the side with fewer humans (tie → SUNCREW), FFA
 *  the first bot; −1 when every runner is human-held */
export function lateJoinRunner(roster: readonly RosterEntry[], humanRunners: ReadonlySet<number>, mode: 'teams' | 'ffa' | 'duel'): number {
  if (mode === 'ffa') { for (const e of roster) if (!humanRunners.has(e.id)) return e.id; return -1; }
  const cnt = [0, 0, 0];
  for (const id of humanRunners) { const t = roster[id]?.team; if (t === 1 || t === 2) cnt[t]++; }
  const order = cnt[1] <= cnt[2] ? [TEAM_SUN, TEAM_GULF] : [TEAM_GULF, TEAM_SUN];
  for (const t of order) for (const e of roster) if (e.team === t && !humanRunners.has(e.id)) return e.id;
  return -1;
}
