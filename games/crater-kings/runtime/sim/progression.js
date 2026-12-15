/**
 * Crater Kings — AAA Commander Career, 3 Playable Tank Classes, Tech-Tree Perks,
 * Mutator Contracts, Gold Economy & 6-Mission Conquest Campaign (`runtime/sim/progression.js`).
 */

import {
  ECONOMY,
  ECONOMY_VERSION,
  UPGRADE_COSTS,
  UPGRADE_STATS,
  CLASS_COSTS,
  PERK_COSTS,
  WEAPON_COSTS,
  computeTankStats,
  computeMatchPayout,
  convertLegacyGold,
  dayKey,
  powerIndex,
} from "./economy.js";

const PROFILE_KEY = "crater_kings_commander_v1"; // unchanged save key (v12 migrates the contents in place)

export const TANK_CLASSES = Object.freeze({
  bastion: Object.freeze({
    id: "bastion",
    name: "Bastion MBT",
    role: "Balanced MBT · 16m Fuel · Front Glacis",
    cost: 0,
    hpMult: 1.0,
    fuelMult: 1.0,
    dmgMult: 1.0,
    splashMult: 1.0,
    knockbackMult: 1.0,
    desc: "Frontline battle tank with 16m tactical reposition range & sloped front armor.",
  }),
  specter: Object.freeze({
    id: "specter",
    name: "Specter Recon",
    role: "Agile Flanker · 25m Fuel · +18% Rear Crit",
    cost: CLASS_COSTS.specter,
    hpMult: 0.88,
    fuelMult: 1.56,
    dmgMult: 1.05,
    splashMult: 0.95,
    knockbackMult: 1.0,
    rearCritBonus: 0.18,
    desc: "Fast stealth scout with 25m flanking drive range built to circle hills & snipe rear engines.",
  }),
  colossus: Object.freeze({
    id: "colossus",
    name: "Colossus Twin-Gun",
    role: "Heavy Siege · 11m Fuel · +28% HP & Twin Guns",
    cost: CLASS_COSTS.colossus,
    hpMult: 1.28,
    fuelMult: 0.69,
    dmgMult: 1.14,
    splashMult: 1.16,
    knockbackMult: 1.35,
    desc: "Slow-moving 11m-fuel twin-barrel juggernaut with massive armor & earth-shaking blasts.",
  }),
});

export const COMMANDER_PERKS = Object.freeze({
  vampiric_salvage: Object.freeze({
    id: "vampiric_salvage",
    name: "Vampiric Nano-Salvage",
    icon: "🩸",
    cost: PERK_COSTS.vampiric_salvage,
    desc: "Direct hits repair your hull for 12% of the damage dealt.",
  }),
  seismic_shock: Object.freeze({
    id: "seismic_shock",
    name: "Seismic Concussion",
    icon: "🌊",
    cost: PERK_COSTS.seismic_shock,
    desc: "+35% explosion knockback — blast enemies off ridges, into pits or straight into molten lava!",
  }),
  bounty_hunter: Object.freeze({
    id: "bounty_hunter",
    name: "Warlord War-Bonds",
    icon: "👑",
    cost: PERK_COSTS.bounty_hunter,
    desc: "+10% Gold from every match payout (still inside the per-match cap).",
  }),
});

export const MUTATOR_CONTRACTS = Object.freeze([
  {
    id: "contract_hurricane",
    title: "CONTRACT · HURRICANE RAILGUNS",
    arenaId: "frostbite_pass",
    modeId: "quick_duel",
    goldMult: 2.2,
    rewardGold: 240,
    repairStake: 55,
    briefing: "13.5 m/s arctic gale winds across Glacier Bastion! Railguns temporarily unlocked for all tanks.",
    mutators: { galeWind: true, tempUnlockAllWeapons: true, knockbackMult: 1.2 },
    enemies: [
      { name: "Storm Sniper", difficulty: "hard", hp: 130, dmgMult: 1.08, colorHex: "#38bdf8", secondaryHex: "#e0f2fe", chassis: "specter", emblem: "cross", armorTier: 3 },
    ],
  },
  {
    id: "contract_demolition",
    title: "CONTRACT · DEPOT DEMOLITION",
    arenaId: "redrock_rift",
    modeId: "solo",
    goldMult: 2.0,
    rewardGold: 220,
    repairStake: 50,
    briefing: "Canyon packed with volatile Fuel Depots & Concrete Bunkers! Trigger chain-reaction blasts for massive damage.",
    mutators: { extraDepots: true, knockbackMult: 1.35 },
    enemies: [
      { name: "Sapper Hoss", difficulty: "normal", hp: 135, dmgMult: 1.05, colorHex: "#f97316", secondaryHex: "#fde68a", chassis: "colossus", emblem: "hex", armorTier: 3 },
    ],
  },
  {
    id: "contract_magma_brawl",
    title: "CONTRACT · MAGMA KNOCKBACK",
    arenaId: "basalt_caldera",
    modeId: "ffa",
    goldMult: 2.5,
    rewardGold: 310,
    repairStake: 75,
    briefing: "2.2x Shockwave Knockback inside Basalt Caldera! Blast rival warlords off the rim straight into lethal lava!",
    mutators: { knockbackMult: 2.25, extraDepots: true },
    enemies: [
      { name: "Magma Brute", difficulty: "normal", hp: 125, dmgMult: 1.05, colorHex: "#ef4444", secondaryHex: "#fde047", chassis: "colossus", emblem: "star", armorTier: 3 },
      { name: "Cinder Stalker", difficulty: "hard", hp: 115, dmgMult: 1.08, colorHex: "#a855f7", secondaryHex: "#f3e8ff", chassis: "specter", emblem: "diamond", armorTier: 2 },
    ],
  },
]);

const pct = (x) => Math.round((x - 1) * 100);
export const UPGRADE_TRACKS = Object.freeze({
  armor: Object.freeze({
    id: "armor",
    name: "Composite Reactive Armor",
    shortName: "ARMOR PLATING",
    icon: "🛡",
    desc: "More max HP and less splash damage taken.",
    costs: UPGRADE_COSTS.armor,
    hpValues: UPGRADE_STATS.armor.hp,
    dmgResist: UPGRADE_STATS.armor.dmgResist,
    statLabel: (lv) => `${UPGRADE_STATS.armor.hp[lv - 1]} HP · -${Math.round(UPGRADE_STATS.armor.dmgResist[lv - 1] * 100)}% SPLASH`,
  }),
  cannon: Object.freeze({
    id: "cannon",
    name: "High-Velocity Rifled Cannon",
    shortName: "CANNON BORE",
    icon: "💥",
    desc: "More shell damage and slightly faster shells.",
    costs: UPGRADE_COSTS.cannon,
    dmgMult: UPGRADE_STATS.cannon.dmgMult,
    speedMult: UPGRADE_STATS.cannon.speedMult,
    statLabel: (lv) => `+${pct(UPGRADE_STATS.cannon.dmgMult[lv - 1])}% SHELL DMG`,
  }),
  engine: Object.freeze({
    id: "engine",
    name: "Twin-Turbine Drive & Treads",
    shortName: "TURBINE DRIVE",
    icon: "⚡",
    desc: "More driving range per turn and better hill climbing.",
    costs: UPGRADE_COSTS.engine,
    fuelMeters: UPGRADE_STATS.engine.fuel,
    climbBonus: UPGRADE_STATS.engine.climbBonus,
    statLabel: (lv) => `${UPGRADE_STATS.engine.fuel[lv - 1]}m BASE FUEL`,
  }),
  systems: Object.freeze({
    id: "systems",
    name: "Fire-Control & Blast Core",
    shortName: "BLAST & TECH",
    icon: "🎯",
    desc: "Bigger blast radius; Lv.4+ gives a 2nd Field Repair / Shield charge.",
    costs: UPGRADE_COSTS.systems,
    splashMult: UPGRADE_STATS.systems.splashMult,
    kitCharges: UPGRADE_STATS.systems.kitCharges,
    statLabel: (lv) => `+${pct(UPGRADE_STATS.systems.splashMult[lv - 1])}% BLAST · ${UPGRADE_STATS.systems.kitCharges[lv - 1]}x KITS`,
  }),
});

export const HULL_SKINS = Object.freeze([
  { id: "sunforge", name: "Sunforge Gold", cost: 0, colorHex: "#f59e0b", secondaryHex: "#fef08a", emblem: "chevron" },
  { id: "crimson_vanguard", name: "Crimson Vanguard", cost: 150, colorHex: "#e11d48", secondaryHex: "#fda4af", emblem: "star" },
  { id: "emerald_viper", name: "Desert Cobra", cost: 200, colorHex: "#10b981", secondaryHex: "#a7f3d0", emblem: "diamond" },
  { id: "obsidian_phantom", name: "Obsidian Phantom", cost: 320, colorHex: "#1e293b", secondaryHex: "#38bdf8", emblem: "hex" },
  { id: "sovereign_crown", name: "Sovereign Royal", cost: 550, colorHex: "#eab308", secondaryHex: "#ffffff", emblem: "star" },
  // v12 cosmetic gold sinks — looks only, zero combat effect
  { id: "arctic_ghost", name: "Arctic Ghost", cost: 800, colorHex: "#e2e8f0", secondaryHex: "#38bdf8", emblem: "ring" },
  { id: "magma_core", name: "Magma Core", cost: 1200, colorHex: "#7f1d1d", secondaryHex: "#fb923c", emblem: "star" },
  { id: "kings_regalia", name: "King's Regalia", cost: 2000, colorHex: "#4c1d95", secondaryHex: "#fde047", emblem: "chevron" },
  // granted (not sold) to commanders whose v11 save was converted — thanks for playing early
  { id: "veteran_brass", name: "Veteran's Brass", cost: 0, grantOnly: true, colorHex: "#a16207", secondaryHex: "#fef3c7", emblem: "hex" },
]);

export const CAMPAIGN_MISSIONS = Object.freeze([
  {
    id: "op_1",
    index: 1,
    title: "OP 1 · DUST DEVIL OUTPOST",
    arenaId: "redrock_rift",
    modeId: "solo",
    briefing: "Eliminate Raider Scout Jax & detonate the canyon Fuel Depots. Aim directly with your mouse & click to fire.",
    rewardGold: 180,
    repairStake: 35,
    parTurns: 4,
    windFixed: null,
    enemies: [
      { name: "Scout Jax", difficulty: "easy", hp: 90, dmgMult: 0.9, colorHex: "#38bdf8", secondaryHex: "#bae6fd", chassis: "specter", emblem: "ring" },
    ],
    allies: [],
  },
  {
    id: "op_2",
    index: 2,
    title: "OP 2 · TWIN FANG AMBUSH",
    arenaId: "redrock_rift",
    modeId: "team_2v2",
    briefing: "Two Ironfang raiders have pinned you in the canyon! Flank their rear engine decks for 1.4x Critical Damage.",
    rewardGold: 260,
    repairStake: 55,
    parTurns: 5,
    windFixed: null,
    enemies: [
      { name: "Fang Alpha", difficulty: "easy", hp: 82, dmgMult: 0.88, colorHex: "#f43f5e", secondaryHex: "#fecdd3", chassis: "specter", emblem: "diamond" },
      { name: "Fang Beta", difficulty: "normal", hp: 88, dmgMult: 0.92, colorHex: "#fb7185", secondaryHex: "#ffe4e6", chassis: "bastion", emblem: "diamond" },
    ],
    allies: [],
  },
  {
    id: "op_3",
    index: 3,
    title: "OP 3 · GLACIER SNIPER DUEL",
    arenaId: "frostbite_pass",
    modeId: "solo",
    briefing: "Sub-zero blizzards sweep Glacier Bastion. Tap SHIFT for Sniper Sight and take down Deadeye Vex across the ice!",
    rewardGold: 340,
    repairStake: 75,
    parTurns: 5,
    windFixed: null,
    enemies: [
      { name: "Deadeye Vex", difficulty: "normal", hp: 125, dmgMult: 1.05, colorHex: "#0ea5e9", secondaryHex: "#e0f2fe", chassis: "specter", emblem: "cross", armorTier: 2 },
    ],
    allies: [],
  },
  {
    id: "op_4",
    index: 4,
    title: "OP 4 · IRON WALL ASSAULT",
    arenaId: "frostbite_pass",
    modeId: "team_2v2",
    briefing: "Coordinate a 2v2 armored push alongside Captain Kael to crack the Colossus Siege Division holding the eastern ridge.",
    rewardGold: 430,
    repairStake: 90,
    parTurns: 5,
    windFixed: null,
    allies: [
      { name: "Capt. Kael (Ally)", difficulty: "hard", hp: 130, dmgMult: 1.05, colorHex: "#f59e0b", secondaryHex: "#fef08a", chassis: "bastion", emblem: "chevron", armorTier: 2 },
    ],
    enemies: [
      { name: "Colossus-1", difficulty: "normal", hp: 150, dmgMult: 1.05, colorHex: "#6366f1", secondaryHex: "#e0e7ff", chassis: "colossus", emblem: "hex", armorTier: 3 },
      { name: "Bulwark-2", difficulty: "hard", hp: 125, dmgMult: 1.08, colorHex: "#8b5cf6", secondaryHex: "#ede9fe", chassis: "bastion", emblem: "hex", armorTier: 2 },
    ],
  },
  {
    id: "op_5",
    index: 5,
    title: "OP 5 · CALDERA CRUCIBLE", // v12: rivals toned down (was 1.10/1.10/1.05 dmg, one hard bot) — upgrades no longer carry FFA damage races
    arenaId: "basalt_caldera",
    modeId: "ffa",
    briefing: "Enter the volcanic Basalt Caldera in a 4-way Warlord Free-For-All! Knock rivals into the lava & rack up top damage.",
    rewardGold: 540,
    repairStake: 110,
    parTurns: 6,
    windFixed: null,
    allies: [],
    enemies: [
      { name: "Pyro Colossus", difficulty: "normal", hp: 145, dmgMult: 0.95, colorHex: "#f97316", secondaryHex: "#ffedd5", chassis: "colossus", emblem: "star", armorTier: 3 },
      { name: "Cinder Wolf", difficulty: "normal", hp: 120, dmgMult: 1.0, colorHex: "#ec4899", secondaryHex: "#fce7f3", chassis: "specter", emblem: "diamond", armorTier: 3 },
      { name: "Ash Baron", difficulty: "easy", hp: 130, dmgMult: 0.95, colorHex: "#14b8a6", secondaryHex: "#ccfbf1", chassis: "bastion", emblem: "hex", armorTier: 2 },
    ],
  },
  {
    id: "op_6",
    index: 6,
    title: "OP 6 · THE CRATER KING (BOSS)",
    arenaId: "basalt_caldera",
    modeId: "team_2v2",
    briefing: "FINAL BOSS: Destroy Warlord Korgath's giant 240-HP Twin-Barrel Dreadnought & Royal Guard inside the volcanic caldera!",
    rewardGold: 900,
    repairStake: 135,
    parTurns: 6,
    windFixed: null,
    allies: [
      { name: "Vanguard Ace", difficulty: "hard", hp: 150, dmgMult: 1.12, colorHex: "#fbbf24", secondaryHex: "#fef9c3", chassis: "colossus", emblem: "chevron", armorTier: 3 },
    ],
    enemies: [
      { name: "CRATER KING KORGATH", difficulty: "hard", hp: 240, dmgMult: 1.25, colorHex: "#dc2626", secondaryHex: "#fde047", chassis: "colossus", emblem: "star", armorTier: 5, isBoss: true, scale: 1.72 },
      { name: "Royal Praetorian", difficulty: "hard", hp: 125, dmgMult: 1.05, colorHex: "#991b1b", secondaryHex: "#fca5a5", chassis: "specter", emblem: "hex", armorTier: 3 },
    ],
  },
]);

function defaultProfile() {
  return {
    econVersion: ECONOMY_VERSION,
    gold: ECONOMY.startingGold,
    tutorialRewardClaimed: false,
    contractsCleared: [],
    campaignCleared: [],
    paidMatchDay: "",
    paidMatchesToday: 0,
    lastSettledMatchId: null,
    migrationNotice: null,
    totalGoldEarned: 0,
    wins: 0,
    losses: 0,
    winStreak: 0,
    bestStreak: 0,
    upgrades: {
      armor: 1,
      cannon: 1,
      engine: 1,
      systems: 1,
    },
    unlockedClasses: ["bastion"],
    equippedClass: "bastion",
    unlockedPerks: [],
    unlockedWeapons: ["standard", "cluster", "buster"],
    unlockedSkins: ["sunforge"],
    equippedSkin: "sunforge",
    campaignUnlocked: 1,
    campaignStars: {},
  };
}

export class CommanderProfile {
  constructor() {
    this.data = this._load();
  }

  _load() {
    try {
      const raw = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
      if (!raw || typeof raw !== "object") return defaultProfile();
      const merged = this._mergeRaw(raw);
      if ((raw.econVersion || 1) < ECONOMY_VERSION) this._migrateFromV11(merged, raw);
      return merged;
    } catch (e) {
      return defaultProfile();
    }
  }

  /**
   * v11 → v12 (same save key): keep every owned item, level, skin, campaign star and win; convert banked gold by
   * match-effort parity (economy.js convertLegacyGold); mark campaign ops already unlocked as cleared so their
   * one-time first-clear bonus is not paid again; grant the Veteran's Brass livery; show a one-time notice.
   */
  _migrateFromV11(d, raw) {
    const oldGold = Math.max(0, Math.round(Number(raw.gold) || 0));
    const newGold = convertLegacyGold(oldGold);
    d.gold = newGold;
    d.econVersion = ECONOMY_VERSION;
    d.tutorialRewardClaimed = true;
    const cleared = CAMPAIGN_MISSIONS.filter((m) => m.index < (d.campaignUnlocked || 1) || (d.campaignStars || {})[m.id]).map((m) => m.id);
    d.campaignCleared = Array.from(new Set([...(d.campaignCleared || []), ...cleared]));
    const hadProgress = (d.wins || 0) > 0 || Object.values(d.upgrades || {}).some((v) => v > 1) || oldGold !== 280;
    if (hadProgress && !d.unlockedSkins.includes("veteran_brass")) d.unlockedSkins.push("veteran_brass");
    d.migrationNotice = hadProgress
      ? `Economy update: your upgrades, hulls, perks and liveries are kept (now on the new balanced stat curve). Banked gold converted ${oldGold}G → ${newGold}G. Veteran's Brass livery unlocked.`
      : null;
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(d));
    } catch (e) {}
  }

  _mergeRaw(raw) {
    {
      const d = defaultProfile();
      return {
        ...d,
        ...raw,
        gold: Math.max(0, Math.round(Number(raw.gold ?? d.gold))),
        upgrades: { ...d.upgrades, ...(raw.upgrades || {}) },
        unlockedClasses: Array.isArray(raw.unlockedClasses)
          ? Array.from(new Set([...d.unlockedClasses, ...raw.unlockedClasses]))
          : d.unlockedClasses,
        unlockedPerks: Array.isArray(raw.unlockedPerks) ? [...new Set(raw.unlockedPerks)] : [],
        unlockedWeapons: Array.isArray(raw.unlockedWeapons)
          ? Array.from(new Set([...d.unlockedWeapons, ...raw.unlockedWeapons]))
          : d.unlockedWeapons,
        unlockedSkins: Array.isArray(raw.unlockedSkins)
          ? Array.from(new Set([...d.unlockedSkins, ...raw.unlockedSkins]))
          : d.unlockedSkins,
        campaignStars: { ...(raw.campaignStars || {}) },
        contractsCleared: Array.isArray(raw.contractsCleared) ? [...raw.contractsCleared] : [],
        campaignCleared: Array.isArray(raw.campaignCleared) ? [...raw.campaignCleared] : [],
      };
    }
  }

  consumeMigrationNotice() {
    const n = this.data.migrationNotice;
    if (n) {
      this.data.migrationNotice = null;
      this.save();
    }
    return n || null;
  }

  /** Proving Grounds graduation pays once per profile. Returns the gold actually paid (0 on repeats). */
  claimTutorialReward() {
    if (this.data.tutorialRewardClaimed) return 0;
    this.data.tutorialRewardClaimed = true;
    this.data.gold += ECONOMY.tutorialRewardOnce;
    this.data.totalGoldEarned = (this.data.totalGoldEarned || 0) + ECONOMY.tutorialRewardOnce;
    this.save();
    return ECONOMY.tutorialRewardOnce;
  }

  /** Cheapest thing still to buy that adds power (for the hangar "next goal" bar). */
  nextGoal() {
    const opts = [];
    for (const tr of Object.values(UPGRADE_TRACKS)) {
      const lv = this.data.upgrades[tr.id] || 1;
      if (lv < 5) opts.push({ kind: "upgrade", id: tr.id, label: `${tr.shortName} Lv.${lv + 1}`, cost: tr.costs[lv] });
    }
    for (const tc of Object.values(TANK_CLASSES)) {
      if (!this.data.unlockedClasses.includes(tc.id)) opts.push({ kind: "class", id: tc.id, label: tc.name, cost: tc.cost });
    }
    for (const [wid, cost] of Object.entries(WEAPON_COSTS)) {
      if (!this.isWeaponUnlocked(wid)) opts.push({ kind: "weapon", id: wid, label: wid.toUpperCase(), cost });
    }
    if (!opts.length) return null;
    opts.sort((a, b) => a.cost - b.cost);
    const g = opts[0];
    return { ...g, progress: Math.max(0, Math.min(1, this.data.gold / Math.max(1, g.cost))) };
  }

  /** Fraction of all power purchases (4 tracks to Lv.5, hulls, perks, weapons) owned, by gold value. */
  powerProgress() {
    let total = 0;
    let owned = 0;
    for (const tr of Object.values(UPGRADE_TRACKS)) {
      const lv = this.data.upgrades[tr.id] || 1;
      tr.costs.forEach((c, i) => {
        total += c;
        if (i < lv) owned += c;
      });
    }
    for (const tc of Object.values(TANK_CLASSES)) {
      total += tc.cost;
      if (this.data.unlockedClasses.includes(tc.id)) owned += tc.cost;
    }
    for (const pk of Object.values(COMMANDER_PERKS)) {
      total += pk.cost;
      if (this.hasPerk(pk.id)) owned += pk.cost;
    }
    for (const [wid, cost] of Object.entries(WEAPON_COSTS)) {
      total += cost;
      if (this.isWeaponUnlocked(wid)) owned += cost;
    }
    return { owned, total, frac: total ? owned / total : 1 };
  }

  save() {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(this.data));
    } catch (e) {}
  }

  get gold() {
    return this.data.gold;
  }

  addGoldImmediate(amount) {
    this.data.gold = Math.max(0, Math.round(this.data.gold + amount));
    this.save();
    return this.data.gold;
  }

  getSkin() {
    return HULL_SKINS.find((s) => s.id === this.data.equippedSkin) || HULL_SKINS[0];
  }

  getTankClass() {
    return TANK_CLASSES[this.data.equippedClass] || TANK_CLASSES.bastion;
  }

  hasPerk(perkId) {
    return (this.data.unlockedPerks || []).includes(perkId);
  }

  buyOrEquipClass(classId) {
    const cls = TANK_CLASSES[classId];
    if (!cls) return { ok: false };
    if (this.data.unlockedClasses.includes(classId)) {
      this.data.equippedClass = classId;
      this.save();
      return { ok: true, equipped: true };
    }
    if (this.data.gold < cls.cost) return { ok: false, reason: `Need ${cls.cost}G` };
    this.data.gold -= cls.cost;
    this.data.unlockedClasses.push(classId);
    this.data.equippedClass = classId;
    this.save();
    return { ok: true, bought: true };
  }

  buyPerk(perkId) {
    const pk = COMMANDER_PERKS[perkId];
    if (!pk) return { ok: false };
    if (this.hasPerk(perkId)) return { ok: true, already: true };
    if (this.data.gold < pk.cost) return { ok: false, reason: `Need ${pk.cost}G` };
    this.data.gold -= pk.cost;
    this.data.unlockedPerks.push(perkId);
    this.save();
    return { ok: true, bought: true };
  }

  getPlayerTankMods() {
    const u = this.data.upgrades;
    const lv = (k) => Math.max(1, Math.min(5, u[k] || 1));
    const skin = this.getSkin();
    const cls = this.getTankClass();
    const st = computeTankStats(u, cls, this.data.unlockedPerks || []);
    return {
      chassis: cls.id,
      maxHp: st.maxHp,
      dmgResist: st.dmgResist,
      dmgMult: st.dmgMult,
      speedMult: st.speedMult,
      fuelMax: st.fuelMax,
      climbBonus: st.climbBonus + (cls.id === "specter" ? 0.12 : 0),
      splashMult: st.splashMult,
      knockbackMult: st.knockbackMult,
      vampiricPct: st.vampiricPct,
      rearCritBonus: cls.rearCritBonus || 0,
      kitCharges: st.kitCharges,
      armorTier: lv("armor"),
      cannonTier: lv("cannon"),
      engineTier: lv("engine"),
      systemsTier: lv("systems"),
      powerIndex: Math.round(powerIndex(st) * 100) / 100,
      colorHex: skin.colorHex,
      secondaryHex: skin.secondaryHex,
      emblem: skin.emblem,
      unlockedWeapons: [...this.data.unlockedWeapons],
    };
  }

  buyUpgradeTrack(trackId) {
    const tr = UPGRADE_TRACKS[trackId];
    if (!tr) return { ok: false, reason: "Invalid system" };
    const cur = this.data.upgrades[trackId] || 1;
    if (cur >= 5) return { ok: false, reason: "MAX LEVEL" };
    const cost = tr.costs[cur];
    if (this.data.gold < cost) return { ok: false, reason: `Need ${cost}G` };
    this.data.gold -= cost;
    this.data.upgrades[trackId] = cur + 1;
    this.save();
    return { ok: true, newLevel: cur + 1, cost };
  }

  isWeaponUnlocked(wid) {
    return this.data.unlockedWeapons.includes(wid);
  }

  buyWeapon(wid, _uiCost) {
    if (this.isWeaponUnlocked(wid)) return { ok: true };
    const cost = WEAPON_COSTS[wid];
    if (cost == null) return { ok: false, reason: "Unknown weapon" };
    if (this.data.gold < cost) return { ok: false, reason: `Need ${cost}G` };
    this.data.gold -= cost;
    this.data.unlockedWeapons.push(wid);
    this.save();
    return { ok: true };
  }

  buyOrEquipSkin(skinId) {
    const sk = HULL_SKINS.find((s) => s.id === skinId);
    if (!sk) return { ok: false };
    if (sk.grantOnly && !this.data.unlockedSkins.includes(skinId)) return { ok: false, reason: "Veteran reward" };
    if (this.data.unlockedSkins.includes(skinId)) {
      this.data.equippedSkin = skinId;
      this.save();
      return { ok: true, equipped: true };
    }
    if (this.data.gold < sk.cost) return { ok: false, reason: `Need ${sk.cost}G` };
    this.data.gold -= sk.cost;
    this.data.unlockedSkins.push(skinId);
    this.data.equippedSkin = skinId;
    this.save();
    return { ok: true, bought: true };
  }

  /**
   * v12 settlement (economy.js computeMatchPayout). Pays at most once per `matchId`; forfeits and matches shorter
   * than ECONOMY.minVolleysForPay pay 0; losses never cost gold. Campaign / contract first clears add a one-time bonus.
   */
  settleMatchOutcome({
    matchId = null,
    won,
    isDraw = false,
    forfeited = false,
    difficulty = "normal",
    turnsTaken = 4,
    volleysPlayed = null,
    damageDealt = 0,
    directHits = 0,
    kills = 0,
    goldCrates = 0,
    campaignMission = null,
    contract = null,
  }) {
    if (matchId != null && this.data.lastSettledMatchId === matchId) {
      return { won, delta: 0, balance: this.data.gold, streak: this.data.winStreak || 0, stars: 0, lines: [{ label: "Already paid for this match", gold: 0 }], duplicate: true };
    }
    if (matchId != null) this.data.lastSettledMatchId = matchId;

    if (won) {
      this.data.wins += 1;
      this.data.winStreak = (this.data.winStreak || 0) + 1;
      if (this.data.winStreak > (this.data.bestStreak || 0)) this.data.bestStreak = this.data.winStreak;
    } else {
      this.data.winStreak = 0;
      if (!isDraw) this.data.losses += 1;
    }

    const today = dayKey();
    if (this.data.paidMatchDay !== today) {
      this.data.paidMatchDay = today;
      this.data.paidMatchesToday = 0;
    }
    const campaignFirstClear = !!(won && campaignMission && !(this.data.campaignCleared || []).includes(campaignMission.id));
    const contractFirstClear = !!(won && contract && !(this.data.contractsCleared || []).includes(contract.id));

    const pay = computeMatchPayout({
      won,
      isDraw,
      forfeited,
      volleysPlayed: volleysPlayed != null ? volleysPlayed : turnsTaken,
      difficulty: contract ? "hard" : campaignMission ? "normal" : difficulty,
      damageDealt,
      directHits,
      kills,
      goldCrates,
      streakAfter: this.data.winStreak,
      hasBountyPerk: this.hasPerk("bounty_hunter"),
      campaignMission,
      campaignFirstClear,
      contract,
      contractFirstClear,
      paidMatchesToday: this.data.paidMatchesToday,
    });
    if (pay.base > 0) this.data.paidMatchesToday += 1;
    if (campaignFirstClear) this.data.campaignCleared = [...(this.data.campaignCleared || []), campaignMission.id];
    if (contractFirstClear) this.data.contractsCleared = [...(this.data.contractsCleared || []), contract.id];

    let stars = won ? 1 : 0;
    if (won && campaignMission) {
      const par = campaignMission.parTurns;
      if (turnsTaken <= par + 1) stars = 2;
      if (turnsTaken <= par) stars = 3;
      const prevStars = this.data.campaignStars[campaignMission.id] || 0;
      if (stars > prevStars) this.data.campaignStars[campaignMission.id] = stars;
      if (campaignMission.index >= this.data.campaignUnlocked && campaignMission.index < CAMPAIGN_MISSIONS.length) {
        this.data.campaignUnlocked = campaignMission.index + 1;
      }
    }

    const before = this.data.gold;
    this.data.gold = Math.max(0, before + pay.total);
    this.data.totalGoldEarned = (this.data.totalGoldEarned || 0) + pay.total;
    this.save();
    return {
      won: !!won,
      delta: this.data.gold - before,
      balance: this.data.gold,
      streak: this.data.winStreak || 0,
      stars,
      lines: pay.lines,
      capped: pay.capped,
      dailyFactor: pay.dailyFactor,
      paidMatchesToday: this.data.paidMatchesToday,
      nextGoal: this.nextGoal(),
    };
  }
}
