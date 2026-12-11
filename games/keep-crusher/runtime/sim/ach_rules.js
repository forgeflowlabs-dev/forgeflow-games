/**
 * Keep Crusher - which achievement slugs a moment of play earns. PURE: main.js passes in what happened, this returns slugs;
 * the game then calls ach.unlock(slug) (ui/ffg_achievements.js: remembers it on this device, posts forgeflow:achievement
 * to the portal). Tested one slug at a time in sim/ach_rules.test.mjs.
 */
import { SIEGE_ENGINES, PAYLOAD_TYPES } from '../data/siege_arsenal.js';

export const ENGINE_IDS = Object.keys(SIEGE_ENGINES);
export const PAYLOAD_IDS = Object.keys(PAYLOAD_TYPES);
/** campaign regions -> operation numbers (matches campaign_levels.js regionId) */
export const REGIONS = { greenwood: [1, 2, 3, 4, 5], stormcoast: [6, 7, 8, 9, 10], frostpeak: [11, 12, 13, 14, 15], ironcrown: [16, 17, 18, 19, 20] };
export const STAR_MILESTONES = [[10, 'stars_10'], [25, 'stars_25'], [45, 'stars_45'], [60, 'stars_60']];
export const COMBO_MILESTONES = [[3, 'combo_3'], [8, 'combo_8'], [12, 'combo_12']];
/** battle modes where the player's own launcher / payload choice counts */
const SOLO = ['campaign', 'skirmish', 'architect_test'];

export const ALL = [
  'first_shot', 'first_keystone', 'first_victory', 'payload_ability', 'combo_3', 'combo_8', 'combo_12', 'three_star_op',
  'stars_10', 'stars_25', 'stars_45', 'stars_60', 'region_greenwood', 'region_stormcoast', 'region_frostpeak', 'region_ironcrown',
  'boss_vault', 'iron_king', 'workshop_upgrade', 'all_launchers', 'all_payloads', 'architect_build', 'architect_share'
];

/** the save field this module owns: profile.achStats = { enginesFired: [...], payloadsFired: [...] } (old saves lack it) */
export function normalizeStats(s) {
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  return { enginesFired: arr(s && s.enginesFired), payloadsFired: arr(s && s.payloadsFired) };
}

/** A shot left the launcher. Returns { stats, slugs }; stats is a new object (store it back into the profile). */
export function shot(statsIn, mode, engineId, payloadId) {
  const stats = normalizeStats(statsIn);
  if (!SOLO.includes(mode)) return { stats, slugs: [] };
  const slugs = ['first_shot'];
  if (ENGINE_IDS.includes(engineId) && !stats.enginesFired.includes(engineId)) stats.enginesFired.push(engineId);
  if (PAYLOAD_IDS.includes(payloadId) && !stats.payloadsFired.includes(payloadId)) stats.payloadsFired.push(payloadId);
  if (ENGINE_IDS.every((e) => stats.enginesFired.includes(e))) slugs.push('all_launchers');
  if (PAYLOAD_IDS.every((p) => stats.payloadsFired.includes(p))) slugs.push('all_payloads');
  return { stats, slugs };
}

/** a keystone block shattered (ev.isKeystone) */
export const keystone = (isKeystone) => (isKeystone ? ['first_keystone'] : []);

/** the live combo count just rose to `count` (count includes the x2 weight of a keystone / defender) */
export const combo = (count) => COMBO_MILESTONES.filter(([n]) => count >= n).map(([, s]) => s);

/** a payload ability fired mid-air; `activated` is the sim's answer (a fast-forward tap is not an ability) */
export const ability = (activated) => (activated ? ['payload_ability'] : []);

/** a defender / boss entity fell. entityType = the sim entity type id; only solo siege modes count. */
export function entityDefeated(mode, entityType, isBoss) {
  if (mode !== 'campaign' && mode !== 'skirmish') return [];
  if (!isBoss) return [];
  if (entityType === 'iron_king') return ['iron_king'];
  if (entityType === 'crown_vault') return ['boss_vault'];
  return [];
}

/** a siege was won. */
export const victory = (mode) => (mode === 'campaign' || mode === 'skirmish' ? ['first_victory'] : []);

/** campaignStars = { op_01: 3, ... } (best per op). State-based, so it also credits old saves at load. */
export function progress(campaignStars) {
  const cs = campaignStars || {};
  const star = (n) => Number(cs['op_' + String(n).padStart(2, '0')]) || 0;
  let total = 0, any = false, three = false;
  for (let n = 1; n <= 20; n++) { const s = star(n); total += s; if (s > 0) any = true; if (s >= 3) three = true; }
  const out = [];
  if (any) out.push('first_victory');
  if (three) out.push('three_star_op');
  for (const [n, s] of STAR_MILESTONES) if (total >= n) out.push(s);
  for (const [region, ops] of Object.entries(REGIONS)) if (ops.every((n) => star(n) >= 1)) out.push('region_' + region);
  return out;
}

/** a Siege Workshop purchase finished. kind = engine|payload|upgrade|perk; res = the purchase result. */
export const workshop = (kind, res) => (kind === 'upgrade' && res && res.ok ? ['workshop_upgrade'] : []);

/** the player started a test siege of their own castle */
export const architectTest = (mode) => (mode === 'architect_test' ? ['architect_build'] : []);
/** the player copied a share code */
export const architectShare = () => ['architect_share'];
