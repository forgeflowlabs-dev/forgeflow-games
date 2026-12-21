/**
 * Crater Kings - which achievement slugs a moment of play earns. PURE: main.js passes in what happened, this returns slugs;
 * the game then calls ach.unlock(slug) (ui/ffg_achievements.js: remembers it on this device, posts forgeflow:achievement
 * to the portal for a signed-in player). Tested one slug at a time in sim/ach_rules.test.mjs.
 *
 * Only the player's own play counts: Solo, Campaign, Contract and Online matches. Pass & Play (two people, one seat)
 * and the Proving Grounds tutorial earn nothing here, except the tutorial's own badge.
 */
import { WEAPON_ORDER } from '../data/weapons.js';

export const COUNTED_KINDS = ['solo', 'campaign', 'contract', 'online'];
const LOCAL_CAREER = ['solo', 'campaign', 'contract'];
export const SNIPER_DIST_M = 85;
export const WINS_MILESTONE = 25;
export const CAMPAIGN_OPS = ['op_1', 'op_2', 'op_3', 'op_4', 'op_5', 'op_6'];
export const UPGRADE_TRACK_IDS = ['armor', 'cannon', 'engine', 'systems'];
const TEAM_MODES = ['team_2v2', 'team_3v3'];

export const ALL = [
  'first_shot', 'first_hit', 'first_kill', 'first_win', 'tutorial', 'crate_grab', 'first_upgrade', 'self_hit',
  'rear_crit', 'sniper', 'pit_trap', 'depot_boom', 'ffa_win', 'online_win', 'rust_out', 'last_gasp',
  'win_hard', 'three_star', 'flawless', 'multi_kill', 'all_weapons', 'magma_kill', 'wins_25',
  'crater_king', 'full_armory',
];

/** the save field this module owns (stored under its own key 'crater_kings_ach_v1'; old installs simply lack it) */
export function normalizeStats(s) {
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  return { weaponsFired: arr(s && s.weaponsFired) };
}

/**
 * One resolved volley (the same `report` object for local and online matches).
 * Returns { stats, slugs }; stats is a new object to store back.
 */
export function volley(report, mySeat, kind, modeId, statsIn) {
  const stats = normalizeStats(statsIn);
  const slugs = [];
  if (!report || !COUNTED_KINDS.includes(kind)) return { stats, slugs };
  const teams = TEAM_MODES.includes(modeId);
  const before = (report.tanksBefore || []).find((t) => t && t.seat === mySeat);
  const myTeam = before ? before.team : undefined;
  const isOpp = (seat, team) => seat !== mySeat && (!teams || team !== myTeam);
  const teamOf = (seat) => { const t = (report.tanksBefore || []).find((x) => x && x.seat === seat); return t ? t.team : undefined; };

  for (const l of report.launches || []) {
    if (l.seat !== mySeat) continue;
    slugs.push('first_shot');
    if (WEAPON_ORDER.includes(l.weaponId) && !stats.weaponsFired.includes(l.weaponId)) stats.weaponsFired.push(l.weaponId);
  }
  if (WEAPON_ORDER.every((w) => stats.weaponsFired.includes(w))) slugs.push('all_weapons');

  let kills = 0;
  for (const ev of report.events || []) {
    if (ev.type === 'impact') {
      for (const h of ev.hits || []) {
        if (ev.seat === mySeat && h.isSelf && h.seat === mySeat && h.dmg > 0) slugs.push('self_hit');
        if (ev.seat !== mySeat || h.isSelf || !isOpp(h.seat, h.team)) continue;
        if (h.posthumous) slugs.push('last_gasp');
        if (h.isDirect) {
          slugs.push('first_hit');
          const o = before;
          if (o && Math.hypot((ev.x || 0) - o.x, (ev.z || 0) - (o.z || 0)) >= SNIPER_DIST_M) slugs.push('sniper');
        }
        if (h.armorZone === 'rear') slugs.push('rear_crit');
      }
    } else if (ev.type === 'destroyed') {
      if (ev.seat === mySeat && ev.cause === 'rust') slugs.push('rust_out');
      if (ev.killerSeat === mySeat && isOpp(ev.seat, teamOf(ev.seat))) {
        kills += 1;
        slugs.push('first_kill');
        if (ev.lavaKill || ev.cause === 'lava') slugs.push('magma_kill');
      }
    } else if (ev.type === 'hazard_damage') {
      if (ev.kind === 'fall' && ev.attackerSeat === mySeat && isOpp(ev.seat, teamOf(ev.seat)) && ev.dmg > 0) slugs.push('pit_trap');
    } else if (ev.type === 'structure_destroyed') {
      if (ev.kind === 'fuel_depot' && ev.attackerSeat === mySeat) slugs.push('depot_boom');
    } else if (ev.type === 'crate_pickup') {
      if (ev.seat === mySeat) slugs.push('crate_grab');
    }
  }
  if (kills >= 2) slugs.push('multi_kill');
  return { stats, slugs: [...new Set(slugs)] };
}

/** the player drove onto a supply crate (the sim's answer to checkLiveCratePickup; null = nothing) */
export const crateDriven = (picked, kind) => (picked && COUNTED_KINDS.includes(kind) ? ['crate_grab'] : []);

/** the Proving Grounds tutorial was finished */
export const tutorialDone = () => ['tutorial'];

/**
 * A match ended. info = { kind, modeId, won, isDraw, forfeited, difficulty, hp, maxHp }.
 * `won` must already mean "my seat / my team won".
 */
export function matchEnd(info) {
  const i = info || {};
  if (!COUNTED_KINDS.includes(i.kind) || !i.won || i.isDraw || i.forfeited) return [];
  const slugs = ['first_win'];
  if (i.kind === 'solo' && i.difficulty === 'hard') slugs.push('win_hard');
  if (i.modeId === 'ffa') slugs.push('ffa_win');
  if (i.kind === 'online') slugs.push('online_win');
  if (i.maxHp > 0 && i.hp >= i.maxHp) slugs.push('flawless');
  return slugs;
}

/** profile = CommanderProfile.data. State-based, so it also credits old saves at load. */
export function progress(profile) {
  const p = profile || {};
  const out = [];
  const up = p.upgrades || {};
  if (UPGRADE_TRACK_IDS.some((t) => (up[t] || 1) > 1)) out.push('first_upgrade');
  if (UPGRADE_TRACK_IDS.every((t) => (up[t] || 1) >= 5)) out.push('full_armory');
  const stars = p.campaignStars || {};
  if (Object.values(stars).some((s) => Number(s) >= 3)) out.push('three_star');
  if (CAMPAIGN_OPS.every((id) => Number(stars[id]) > 0)) out.push('crater_king');
  if ((p.wins || 0) >= WINS_MILESTONE) out.push('wins_25');
  return out;
}

export { LOCAL_CAREER };
