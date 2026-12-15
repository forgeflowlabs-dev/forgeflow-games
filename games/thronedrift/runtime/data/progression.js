// Thronedrift — pure progression data + rules (no THREE / DOM, node-testable):
// difficulty tiers, relics (roguelite draft between waves), run mutators, elite
// affixes, the seeded daily challenge, and hero mastery (meta progression).

// ── seeded RNG (daily challenge + deterministic tests) ─────────────────────
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// ── DIFFICULTY ─────────────────────────────────────────────────────────────
export const DIFFICULTIES = [
  { id: "squire", name: "Squire", color: "#8fd694", desc: "Gentler foes. For learning the drift.", hp: 0.8, count: 0.85, dmg: 0.8, elite: 0.5, speed: 0.95, score: 0.7, reliefHearts: 1 },
  { id: "knight", name: "Knight", color: "#ffd24a", desc: "The intended challenge.", hp: 1, count: 1, dmg: 1, elite: 1, speed: 1, score: 1, reliefHearts: 0 },
  { id: "warlord", name: "Warlord", color: "#ff8a4a", desc: "Tougher, more numerous, more elites.", hp: 1.35, count: 1.2, dmg: 1, elite: 1.6, speed: 1.06, score: 1.6, reliefHearts: 0 },
  { id: "mythic", name: "Mythic", color: "#ff4a7a", desc: "Brutal. Foes hit harder and swarm. Elites everywhere.", hp: 1.8, count: 1.4, dmg: 1.3, elite: 2.4, speed: 1.12, score: 2.6, reliefHearts: 0 },
];
export const diffById = (id) => DIFFICULTIES.find((d) => d.id === id) || DIFFICULTIES[1];

// ── ELITE AFFIXES ──────────────────────────────────────────────────────────
export const AFFIXES = {
  swift: { name: "Swift", color: 0x6af0ff, speed: 1.4, hpMult: 1.0, desc: "moves 40% faster" },
  armored: { name: "Armored", color: 0xc8c8d8, hpMult: 1.6, dr: 0.35, desc: "35% damage reduction" },
  volatile: { name: "Volatile", color: 0xff7a2a, hpMult: 1.15, desc: "explodes on death" },
  vampiric: { name: "Vampiric", color: 0xd02a4a, hpMult: 1.2, desc: "heals when it hits" },
  frenzied: { name: "Frenzied", color: 0xffe14a, hpMult: 1.1, atkRate: 1.5, desc: "attacks 50% faster" },
  splitting: { name: "Splitting", color: 0x7aff8a, hpMult: 1.2, desc: "splits in two on death" },
};
export const AFFIX_IDS = Object.keys(AFFIXES);

/** chance a spawned regular foe is an elite: climbs with realm/level/wave; never on wave 0 of level 0 */
export function eliteChance(realmOrder, levelIdx, waveIdx, diff, extra = 0) {
  if (levelIdx === 0 && waveIdx < 1) return 0;
  const base = 0.025 + realmOrder * 0.012 + levelIdx * 0.02 + waveIdx * 0.012;
  return Math.min(0.4, (base + extra) * diff.elite);
}

// ── RELICS (draft pick between waves; stack up to 3) ──────────────────────
// mod keys feed Champion.mods: dmg, atk (basic rate), spd, cd (cooldown rate), hearts,
// crit, critMult, dashCd, kb, aoe, combo, iframes, thorns, lifesteal (kills/heart),
// gold, shock, burn, frost, berserk, phoenix, waveHeal
export const RARITY = { common: { w: 60, color: "#cfd8e8", name: "Common" }, rare: { w: 28, color: "#6ab4ff", name: "Rare" }, legendary: { w: 12, color: "#ffb02a", name: "Legendary" } };
export const RELICS = [
  { id: "emberheart", name: "Emberheart", icon: "🔥", rarity: "common", desc: "+18% damage", mod: { dmg: 0.18 } },
  { id: "windrunner", name: "Windrunner Boots", icon: "👢", rarity: "common", desc: "+10% move speed, dash recharges 15% faster", mod: { spd: 0.10, dashCd: 0.15 } },
  { id: "hourglass", name: "Hourglass Shard", icon: "⏳", rarity: "common", desc: "Abilities recharge 14% faster", mod: { cd: 0.14 } },
  { id: "quickstrike", name: "Quickstrike Sigil", icon: "⚡", rarity: "common", desc: "+14% attack speed", mod: { atk: 0.14 } },
  { id: "bulwark", name: "Bulwark Plate", icon: "🛡", rarity: "common", desc: "+1 max heart (and heal 1)", mod: { hearts: 1 } },
  { id: "fortune", name: "Fortune's Coin", icon: "🪙", rarity: "common", desc: "+40% score from kills", mod: { gold: 0.4 } },
  { id: "prism", name: "Resonance Prism", icon: "🔷", rarity: "common", desc: "Combo window +1.1s", mod: { combo: 1.1 } },
  { id: "lifeline", name: "Lifeline Charm", icon: "💗", rarity: "common", desc: "Heal 1 extra heart when a wave is cleared", mod: { waveHeal: 1 } },
  { id: "stormring", name: "Stormcaller Ring", icon: "💍", rarity: "rare", desc: "Basic hits have 14% chance to SHOCK", mod: { shock: 0.14 } },
  { id: "cinderbrand", name: "Cinder Brand", icon: "♨", rarity: "rare", desc: "Basic hits have 16% chance to BURN", mod: { burn: 0.16 } },
  { id: "frostsigil", name: "Frost Sigil", icon: "❄", rarity: "rare", desc: "Basic hits have 16% chance to CHILL", mod: { frost: 0.16 } },
  { id: "executioner", name: "Executioner's Edge", icon: "🪓", rarity: "rare", desc: "12% crit chance for 2x damage", mod: { crit: 0.12, critMult: 1.0 } },
  { id: "titan", name: "Titan Gauntlet", icon: "🥊", rarity: "rare", desc: "+60% knockback, +12% area radius", mod: { kb: 0.6, aoe: 0.12 } },
  { id: "ghostcloak", name: "Ghost Cloak", icon: "👻", rarity: "rare", desc: "+0.5s invulnerability after being hit", mod: { iframes: 0.5 } },
  { id: "vampfang", name: "Vampiric Fang", icon: "🦷", rarity: "rare", desc: "Every 12 kills heals 1 heart", mod: { lifesteal: 12 } },
  { id: "thorns", name: "Crown of Thorns", icon: "👑", rarity: "rare", desc: "Foes that hit you take a heavy shove and 14 damage", mod: { thorns: 14 } },
  { id: "berserk", name: "Berserker's Mark", icon: "💢", rarity: "legendary", desc: "Below 40% health: +45% damage, +15% speed", mod: { berserk: 1 } },
  { id: "phoenix", name: "Phoenix Feather", icon: "🪶", rarity: "legendary", desc: "Once per run, a fatal blow revives you at half health in a burst of flame", mod: { phoenix: 1 } },
  { id: "avatar", name: "Avatar's Sigil", icon: "🌟", rarity: "legendary", desc: "+30% damage, +20% attack speed, +10% cooldown speed", mod: { dmg: 0.30, atk: 0.20, cd: 0.10 } },
  { id: "tempest", name: "Tempest Heart", icon: "🌩", rarity: "legendary", desc: "SHOCK 22% + BURN 22% + CHILL 22% on basic hits; +10% damage", mod: { shock: 0.22, burn: 0.22, frost: 0.22, dmg: 0.10 } },
];
export const relicById = (id) => RELICS.find((r) => r.id === id);
export const MAX_STACK = 3;

const SUM_KEYS = ["dmg", "atk", "spd", "cd", "hearts", "crit", "dashCd", "kb", "aoe", "combo", "iframes", "thorns", "gold", "shock", "burn", "frost", "waveHeal", "berserk", "phoenix"];
/** owned = { relicId: count } -> flat stat sheet (all numbers; neutral = zeros) */
export function computeMods(owned = {}) {
  const m = { critMult: 1 };
  for (const k of SUM_KEYS) m[k] = 0;
  m.lifesteal = 0;
  for (const [id, n] of Object.entries(owned)) {
    const r = relicById(id); if (!r || !n) continue;
    const c = Math.min(MAX_STACK, n);
    for (const [k, v] of Object.entries(r.mod)) {
      if (k === "lifesteal") m.lifesteal = m.lifesteal ? Math.min(m.lifesteal, v / (1 + 0.5 * (c - 1))) : v / (1 + 0.5 * (c - 1));
      else if (k === "critMult") m.critMult = 1 + v;
      else m[k] += v * c;
    }
  }
  m.crit = Math.min(0.6, m.crit);
  for (const k of ["shock", "burn", "frost"]) m[k] = Math.min(0.6, m[k]);
  return m;
}

/** draft 3 distinct relics (rarity-weighted; luck shifts weight toward rare/legendary). owned stack-capped relics are excluded. */
export function rollOffer(rng, owned = {}, count = 3, luck = 0) {
  const pool = RELICS.filter((r) => (owned[r.id] || 0) < MAX_STACK);
  const out = [];
  const w = (r) => { const base = RARITY[r.rarity].w; return r.rarity === "common" ? base * Math.max(0.3, 1 - luck) : base * (1 + luck * 1.2); };
  while (out.length < count && pool.length) {
    let tot = 0; for (const r of pool) tot += w(r);
    let x = rng() * tot, pick = pool[0];
    for (const r of pool) { x -= w(r); if (x <= 0) { pick = r; break; } }
    out.push(pick); pool.splice(pool.indexOf(pick), 1);
  }
  return out;
}

// ── MUTATORS (optional risk for score; also the daily challenge's twist) ───
export const MUTATORS = {
  glass: { id: "glass", name: "Glass Cannon", icon: "💎", desc: "You deal +50% damage, but have half the hearts.", score: 1.4, playerDmg: 0.5, heartsMult: 0.5 },
  swarm: { id: "swarm", name: "Swarm", icon: "🐝", desc: "+45% foes, each with 25% less health.", score: 1.25, count: 1.45, hp: 0.75 },
  haste: { id: "haste", name: "Hasteful Foes", icon: "💨", desc: "Foes move 25% faster.", score: 1.3, speed: 1.25 },
  volatile: { id: "volatile", name: "Volatile Dead", icon: "💥", desc: "Every foe explodes when it dies.", score: 1.35, volatile: true },
  famine: { id: "famine", name: "Famine", icon: "🥀", desc: "No heart drops, no wave-clear healing.", score: 1.3, famine: true },
  bloodmoon: { id: "bloodmoon", name: "Blood Moon", icon: "🌑", desc: "Elites appear 2.5x as often.", score: 1.35, elite: 2.5 },
  ironman: { id: "ironman", name: "Ironclad Foes", icon: "⚙", desc: "Foes have +50% health and drop +30% score.", score: 1.2, hp: 1.5 },
};
export const MUTATOR_IDS = Object.keys(MUTATORS);
export function mutatorSheet(ids = []) {
  const s = { score: 1, count: 1, hp: 1, speed: 1, elite: 1, playerDmg: 0, heartsMult: 1, volatile: false, famine: false };
  for (const id of ids) {
    const m = MUTATORS[id]; if (!m) continue;
    s.score *= m.score || 1; s.count *= m.count || 1; s.hp *= m.hp || 1; s.speed *= m.speed || 1; s.elite *= m.elite || 1;
    s.playerDmg += m.playerDmg || 0; s.heartsMult *= m.heartsMult || 1;
    if (m.volatile) s.volatile = true; if (m.famine) s.famine = true;
  }
  return s;
}

// ── DAILY CHALLENGE ────────────────────────────────────────────────────────
export function todayKey(d = new Date()) { return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0"); }
export function dailyChallenge(key = todayKey()) {
  const rng = mulberry32(hashStr("thronedrift:" + key));
  const classes = ["warrior", "archer", "mage"];
  const classId = classes[Math.floor(rng() * 3)];
  const realm = Math.floor(rng() * 5);
  const ids = MUTATOR_IDS.slice();
  const m1 = ids.splice(Math.floor(rng() * ids.length), 1)[0];
  const m2 = ids.splice(Math.floor(rng() * ids.length), 1)[0];
  return { key, seed: Math.floor(rng() * 4294967296), classId, realm, level: 1 + Math.floor(rng() * 3), mutators: [m1, m2], difficulty: "warlord" };
}

// ── HERO MASTERY (meta progression, per class) ─────────────────────────────
export const MASTERY_MAX = 10;
export const masteryXpFor = (lvl) => Math.round(400 * lvl * (1 + lvl * 0.35));   // xp to go from lvl-1 -> lvl
export function masteryLevel(xp) {
  let lvl = 0, need = 0;
  while (lvl < MASTERY_MAX) { need += masteryXpFor(lvl + 1); if (xp < need) break; lvl++; }
  const prev = (() => { let s = 0; for (let i = 1; i <= lvl; i++) s += masteryXpFor(i); return s; })();
  const next = lvl >= MASTERY_MAX ? 0 : masteryXpFor(lvl + 1);
  return { level: lvl, into: xp - prev, next, frac: next ? Math.min(1, (xp - prev) / next) : 1 };
}
/** perks unlocked at each mastery level (all small, additive; applied as extra mods on every run) */
export const MASTERY_PERKS = [
  { lvl: 1, name: "Initiate", desc: "+3% damage", mod: { dmg: 0.03 } },
  { lvl: 2, name: "Steady Hands", desc: "+4% attack speed", mod: { atk: 0.04 } },
  { lvl: 3, name: "Relic Seeker", desc: "Choose a starting relic each run", startRelic: true },
  { lvl: 4, name: "Fleet", desc: "+4% move speed", mod: { spd: 0.04 } },
  { lvl: 5, name: "Hardened", desc: "+1 relic reroll per run", rerolls: 1 },
  { lvl: 6, name: "Focus", desc: "+6% cooldown speed", mod: { cd: 0.06 } },
  { lvl: 7, name: "Lucky", desc: "Relic offers favour rare and legendary", luck: 0.18 },
  { lvl: 8, name: "Veteran", desc: "+5% damage", mod: { dmg: 0.05 } },
  { lvl: 9, name: "Second Wind", desc: "Heal 1 extra heart when a wave is cleared", mod: { waveHeal: 1 } },
  { lvl: 10, name: "Champion", desc: "+1 extra relic reroll, +4% all stats", rerolls: 1, mod: { dmg: 0.04, atk: 0.04, spd: 0.04, cd: 0.04 } },
];
export function masteryBonuses(level) {
  const out = { mods: {}, startRelic: false, rerolls: 0, luck: 0, levelHeal: 0 };
  for (const p of MASTERY_PERKS) {
    if (p.lvl > level) continue;
    if (p.mod) for (const [k, v] of Object.entries(p.mod)) out.mods[k] = (out.mods[k] || 0) + v;
    if (p.startRelic) out.startRelic = true;
    out.rerolls += p.rerolls || 0; out.luck += p.luck || 0; out.levelHeal += p.levelHeal || 0;
  }
  return out;
}
/** xp gained for a finished level/run */
export function runXp({ score = 0, levelsCleared = 0, bossKilled = false, diff = DIFFICULTIES[1], mutScore = 1 } = {}) {
  return Math.round((score * 0.02 + levelsCleared * 120 + (bossKilled ? 400 : 0)) * diff.score * Math.min(2, mutScore));
}
