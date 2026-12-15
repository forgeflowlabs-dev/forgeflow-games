// Siegeheart achievements — checked against the saved profile.
// games/siegeheart/achievements.json is the SAME list (slug = id; plus points + secret for the portal seeder);
// selftest_ach.mjs fails if they differ or if any entry cannot be earned. Tier -> XP: 5 / 15 / 30 / 60 (bronze/silver/gold/diamond).
import { loadProfile } from '../core/save.js';

export const ACHIEVEMENTS = [
  // ---- bronze: first-time actions
  { id: 'first_scrap', name: 'First Scrap', desc: 'Destroy your first enemy.', tier: 'bronze',
    check: (p) => p.counters.kills >= 1 },
  { id: 'first_hold', name: 'The Keep Holds', desc: 'Win any level.', tier: 'bronze',
    check: (p) => p.counters.wins >= 1 },
  { id: 'first_upgrade', name: 'Better Iron', desc: 'Upgrade a tower.', tier: 'bronze',
    check: (p) => p.counters.upgrades >= 1 },
  { id: 'early_call', name: 'Sound the Horn', desc: 'Call the next assault early.', tier: 'bronze',
    check: (p) => p.counters.earlyCalls >= 1 },
  { id: 'untouched', name: 'Not One Stone', desc: 'Win a level with the Keep above 90% health.', tier: 'bronze',
    check: (p) => Object.values(p.stars).some((s) => s >= 3) },
  { id: 'skewer', name: 'Skewer Sergeant', desc: 'Hit 400 enemies with piercing bolts.', tier: 'bronze',
    check: (p) => p.counters.pierces >= 400 },
  { id: 'merchant', name: 'Scrap Merchant', desc: 'Sell 15 towers.', tier: 'bronze',
    check: (p) => p.counters.sold >= 15 },
  { id: 'cash_out', name: 'Cash Out', desc: 'Sell a fully upgraded tower.', tier: 'bronze', secret: true,
    check: (p) => p.counters.soldMaxed >= 1 },
  // ---- silver
  { id: 'first_boss', name: 'Titan Toppled', desc: 'Defeat a world boss.', tier: 'silver',
    check: (p) => p.counters.bossKills >= 1 },
  { id: 'clear_colosseum', name: 'Champion of the Sands', desc: 'Clear the Ancient Colosseum.', tier: 'silver',
    check: (p) => !!p.wins['0:8'] },
  { id: 'clear_gothic', name: 'Dawn After the Siege', desc: 'Clear the Gothic Castle.', tier: 'silver',
    check: (p) => !!p.wins['1:8'] },
  { id: 'clear_sky', name: 'Lord of the High Air', desc: 'Clear the Floating Sky Citadel.', tier: 'silver',
    check: (p) => !!p.wins['2:8'] },
  { id: 'demolition', name: 'Demolitionist', desc: 'Detonate 150 rune traps.', tier: 'silver',
    check: (p) => p.counters.runeBlasts >= 150 },
  { id: 'stormlord', name: 'Stormlord', desc: 'Strike 300 enemies with chain lightning.', tier: 'silver',
    check: (p) => p.counters.chains >= 300 },
  { id: 'mason', name: 'Miracle Mason', desc: 'Repair 200 Keep HP with Holy Beacons.', tier: 'silver',
    check: (p) => p.counters.repairs >= 200 },
  { id: 'all_towers', name: 'Full Garrison', desc: 'Build every tower type at least once.', tier: 'silver',
    check: (p) => (p.counters.typesBuilt || []).length >= 8 },
  { id: 'rune_storm', name: 'Rune Storm', desc: 'Detonate 20 rune traps in a single level.', tier: 'silver', secret: true,
    check: (p) => p.counters.runeStorms >= 1 },
  // ---- gold: real skill / progress
  { id: 'clear_crystal', name: 'Facet Breaker', desc: 'Clear the Crystal Fortress.', tier: 'gold',
    check: (p) => !!p.wins['3:8'] },
  { id: 'clear_dwarven', name: 'The Forge Falls Silent', desc: 'Clear the Dwarven Mountain Hold.', tier: 'gold',
    check: (p) => !!p.wins['4:8'] },
  { id: 'pristine', name: 'Walls Unbroken', desc: 'Win a level in the Floating Sky Citadel or later without a single enemy reaching the Keep.', tier: 'gold',
    check: (p) => p.counters.pristineWins >= 1 },
  { id: 'maxed_all', name: 'Master of Works', desc: 'Fully upgrade every tower type.', tier: 'gold',
    check: (p) => (p.counters.maxedTypes || []).length >= 8 },
  { id: 'ten_perfect', name: 'Unbreakable', desc: 'Win 10 levels with 3 stars.', tier: 'gold',
    check: (p) => Object.values(p.stars).filter((s) => s >= 3).length >= 10 },
  { id: 'endless_25', name: 'The Eternal Watch', desc: 'Reach wave 25 in Endless mode.', tier: 'gold',
    check: (p) => Object.values(p.endlessBest).some((w) => w >= 25) },
  { id: 'close_call', name: 'Last Stone Standing', desc: 'Win a level with the Keep at a quarter of its health or less.', tier: 'gold', secret: true,
    check: (p) => p.counters.closeWins >= 1 },
  // ---- diamond
  { id: 'golden_world', name: 'Immaculate Realm', desc: 'Earn all 27 stars in one world.', tier: 'diamond',
    check: (p) => [0, 1, 2, 3, 4].some((wi) => {
      let n = 0; for (let li = 0; li < 9; li++) n += p.stars[wi + ':' + li] || 0;
      return n >= 27;
    }) },
  { id: 'conqueror', name: 'Warden of All Realms', desc: 'Win all 45 levels.', tier: 'diamond',
    check: (p) => Object.keys(p.wins).length >= 45 },
];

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
  c.kills += s.kills; c.pierces += s.pierceHits; c.runeBlasts += s.runeBlasts;
  c.chains += s.chainHits; c.repairs += Math.round(s.repairs); c.sold += s.sold;
  c.upgrades = (c.upgrades || 0) + (s.upgrades || 0);
  c.earlyCalls = (c.earlyCalls || 0) + (s.earlyCalls || 0);
  c.bossKills = (c.bossKills || 0) + (s.bossKills || 0);
  c.soldMaxed = (c.soldMaxed || 0) + (s.soldMaxed || 0);
  if (s.runeBlasts >= 20) c.runeStorms = (c.runeStorms || 0) + 1;
  const union = (a, b) => [...new Set([...(a || []), ...(b || [])])];
  if (sim.phase === 'won') {
    c.wins += 1;
    if (sim.stars() >= 3) c.flawlessWins += 1;
    const f = sim.bastionHp / sim.bastionMax;
    if (f > 0 && f <= 0.25) c.closeWins = (c.closeWins || 0) + 1;
    if (sim.wi >= 2 && s.breaches === 0) c.pristineWins = (c.pristineWins || 0) + 1;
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
