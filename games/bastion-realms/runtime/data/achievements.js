// Achievement definitions — checked against the saved profile.
// games/bastion-realms/achievements.json is the SAME list (slug = id; plus points + secret for the portal seeder);
// selftest_ach.mjs fails if they differ or if any entry cannot be earned. Tier -> XP: 5 / 15 / 30 / 60 (bronze/silver/gold/diamond).
import { loadProfile } from '../core/save.js';

export const ACHIEVEMENTS = [
  // ---- bronze: first-time actions
  { id: 'first_blood', name: 'First Blood', desc: 'Slay your first enemy.', tier: 'bronze',
    check: (p) => p.counters.kills >= 1 },
  { id: 'first_win', name: 'Line Held', desc: 'Win any level.', tier: 'bronze',
    check: (p) => p.counters.wins >= 1 },
  { id: 'first_upgrade', name: 'Sharpened Steel', desc: 'Upgrade a tower.', tier: 'bronze',
    check: (p) => p.counters.upgrades >= 1 },
  { id: 'early_call', name: 'Eager Horns', desc: 'Call the next wave early.', tier: 'bronze',
    check: (p) => p.counters.earlyCalls >= 1 },
  { id: 'first_boss', name: 'Giant Felled', desc: 'Defeat a realm boss.', tier: 'bronze',
    check: (p) => p.counters.bossKills >= 1 },
  { id: 'all_towers', name: 'Full Arsenal', desc: 'Build every tower type at least once.', tier: 'silver',
    check: (p) => (p.counters.typesBuilt || []).length >= 8 },
  { id: 'pyro', name: 'Pyromaniac', desc: 'Set 250 enemies ablaze.', tier: 'bronze',
    check: (p) => p.counters.burns >= 250 },
  { id: 'merchant', name: 'War Profiteer', desc: 'Sell 15 towers.', tier: 'bronze',
    check: (p) => p.counters.sold >= 15 },
  { id: 'cash_out', name: 'Cash Out', desc: 'Sell a fully upgraded tower.', tier: 'bronze', secret: true,
    check: (p) => p.counters.soldMaxed >= 1 },
  // ---- silver
  { id: 'flawless', name: 'Flawless Defense', desc: 'Earn 3 stars on any level.', tier: 'bronze',
    check: (p) => Object.values(p.stars).some((s) => s >= 3) },
  { id: 'clear_forest', name: 'Warden of the Hollow', desc: 'Clear Verdant Hollow.', tier: 'silver',
    check: (p) => !!p.wins['0:8'] },
  { id: 'clear_volcanic', name: 'Cinder Sentinel', desc: 'Clear the Cinder Wastes.', tier: 'silver',
    check: (p) => !!p.wins['1:8'] },
  { id: 'cryo', name: 'Deep Freeze', desc: 'Flash-freeze 200 enemies.', tier: 'silver',
    check: (p) => p.counters.freezes >= 200 },
  { id: 'stormcaller', name: 'Stormcaller', desc: 'Hit 300 enemies with chain lightning.', tier: 'silver',
    check: (p) => p.counters.chains >= 300 },
  { id: 'toxicologist', name: 'Toxicologist', desc: 'Deal 500 seconds of poison.', tier: 'silver',
    check: (p) => p.counters.poisonTicks >= 500 },
  { id: 'maxed_all', name: 'Master Builder', desc: 'Fully upgrade every tower type.', tier: 'gold',
    check: (p) => (p.counters.maxedTypes || []).length >= 8 },
  { id: 'against_grain', name: 'Against the Grain', desc: 'Win a Frostmaw Expanse level without building a Frost Obelisk.', tier: 'silver', secret: true,
    check: (p) => p.counters.noFrostWins >= 1 },
  // ---- gold: real skill / progress
  { id: 'clear_tundra', name: 'Frostmaw Bane', desc: 'Clear the Frostmaw Expanse.', tier: 'silver',
    check: (p) => !!p.wins['2:8'] },
  { id: 'clear_ruins', name: 'Gravekeeper', desc: 'Clear the Sunken Ruins.', tier: 'gold',
    check: (p) => !!p.wins['3:8'] },
  { id: 'clear_astral', name: 'Edge of Everything', desc: 'Clear the Astral Isles.', tier: 'gold',
    check: (p) => !!p.wins['4:8'] },
  { id: 'boss_slayer', name: 'Giantbane', desc: 'Defeat all five realm bosses.', tier: 'gold',
    check: (p) => BOSS_TYPES.every((t) => (p.counters.bossTypes || []).includes(t)) },
  { id: 'untouchable', name: 'Untouchable', desc: 'Win 10 levels with 3 stars.', tier: 'gold',
    check: (p) => Object.values(p.stars).filter((s) => s >= 3).length >= 10 },
  { id: 'endless_25', name: 'The Long Watch', desc: 'Reach wave 25 in Endless mode.', tier: 'gold',
    check: (p) => Object.values(p.endlessBest).some((w) => w >= 25) },
  { id: 'close_call', name: 'Photo Finish', desc: 'Win a level with 3 or fewer lives left.', tier: 'gold', secret: true,
    check: (p) => p.counters.closeWins >= 1 },
  // ---- diamond
  { id: 'perfect_biome', name: 'Golden Realm', desc: 'Earn all 27 stars in one realm.', tier: 'diamond',
    check: (p) => [0, 1, 2, 3, 4].some((bi) => {
      let n = 0; for (let li = 0; li < 9; li++) n += p.stars[bi + ':' + li] || 0;
      return n >= 27;
    }) },
  { id: 'conqueror', name: 'Realm Conqueror', desc: 'Win all 45 levels.', tier: 'diamond',
    check: (p) => Object.keys(p.wins).length >= 45 },
];

/** the five realm bosses (enemies with boss:true in data/enemies.js; the test checks this list matches) */
export const BOSS_TYPES = ['mushroom_king', 'magma_dragon', 'frost_behemoth', 'lich_skull', 'astral_wyrm'];

/** the list the portal helper wants: slug = id */
export const ACH_DEFS = ACHIEVEMENTS.map((a) => ({ slug: a.id, name: a.name, description: a.desc, tier: a.tier, ...(a.secret ? { secret: true } : {}) }));

// ---- portal reporting (set by boot.js; the game works the same with no hook) ----
let awardHook = null;
export function setAwardHook(fn) { awardHook = typeof fn === 'function' ? fn : null; }
/** ids the saved profile already shows as earned (boot sends them to the portal helper so an old save is credited) */
export function earnedIds() {
  const p = loadProfile();
  return ACHIEVEMENTS.filter((a) => p.achievements[a.id]).map((a) => a.id);
}

/**
 * Fold one finished level's sim stats into the profile counters (called from game.js onWin / onLose; the caller saves).
 * Types built / maxed come from the sim's own event log, so a tower sold before the end still counts.
 */
export function mergeCounters(p, sim) {
  const s = sim.stats;
  const c = p.counters;
  c.kills += s.kills; c.burns += s.burnsApplied; c.freezes += s.freezeProcs;
  c.chains += s.chainHits; c.poisonTicks += Math.round(s.poisonTicks); c.sold += s.sold;
  c.upgrades = (c.upgrades || 0) + (s.upgrades || 0);
  c.earlyCalls = (c.earlyCalls || 0) + (s.earlyCalls || 0);
  c.bossKills = (c.bossKills || 0) + (s.bossKills || 0);
  c.soldMaxed = (c.soldMaxed || 0) + (s.soldMaxed || 0);
  const union = (a, b) => [...new Set([...(a || []), ...(b || [])])];
  c.bossTypes = union(c.bossTypes, s.bossTypes);
  if (sim.phase === 'won') {
    c.wins += 1;
    if (sim.stars() >= 3) c.flawlessWins += 1;
    if (sim.bi === 2 && !(s.builtTypes || []).includes('frost')) c.noFrostWins = (c.noFrostWins || 0) + 1;
    if (sim.lives >= 1 && sim.lives <= 3) c.closeWins = (c.closeWins || 0) + 1;
  }
  // towers still standing also count (same as before), plus everything built / maxed during the level
  c.typesBuilt = union(union(c.typesBuilt, s.builtTypes), sim.towers.map((t) => t.type));
  c.maxedTypes = union(union(c.maxedTypes, s.maxedTypes), sim.towers.filter((t) => t.level === 2).map((t) => t.type));
}

// Returns newly-earned achievement defs (marks them in the profile; caller saves).
export function evaluateAchievements() {
  const p = loadProfile();
  const fresh = [];
  for (const a of ACHIEVEMENTS) {
    if (!p.achievements[a.id] && a.check(p)) {
      p.achievements[a.id] = true;
      fresh.push(a);
      if (awardHook) { try { awardHook(a); } catch (e) { /* the portal layer must never break a level */ } }
    }
  }
  return fresh;
}
