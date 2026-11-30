/**
 * Crater Kings — AAA Commander Career, 3 Playable Tank Classes, Tech-Tree Perks,
 * Mutator Contracts, Gold Economy & 6-Mission Conquest Campaign (`runtime/sim/progression.js`).
 */

const PROFILE_KEY = "crater_kings_commander_v1";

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
    cost: 260,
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
    cost: 480,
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
    cost: 180,
    desc: "Direct hits repair your hull for 22% of the damage dealt.",
  }),
  seismic_shock: Object.freeze({
    id: "seismic_shock",
    name: "Seismic Concussion",
    icon: "🌊",
    cost: 220,
    desc: "+55% explosion knockback — blast enemies off ridges or straight into molten lava!",
  }),
  bounty_hunter: Object.freeze({
    id: "bounty_hunter",
    name: "Warlord War-Bonds",
    icon: "👑",
    cost: 200,
    desc: "+30% bonus Gold earned from all combat salvage, Supply Crates, and victory bounties.",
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

export const UPGRADE_TRACKS = Object.freeze({
  armor: Object.freeze({
    id: "armor",
    name: "Composite Reactive Armor",
    shortName: "ARMOR PLATING",
    icon: "🛡",
    desc: "Reinforced ERA glacis blocks & side skirts boost Max HP and reduce splash damage taken.",
    costs: [0, 140, 260, 420, 650],
    hpValues: [100, 118, 136, 158, 185],
    dmgResist: [0.0, 0.04, 0.08, 0.12, 0.17],
    statLabel: (lv) => `${[100, 118, 136, 158, 185][lv - 1]} BASE HP (-${Math.round([0, 4, 8, 12, 17][lv - 1])}% DMG)`,
  }),
  cannon: Object.freeze({
    id: "cannon",
    name: "High-Velocity Rifled Cannon",
    shortName: "CANNON BORE",
    icon: "💥",
    desc: "Chrome-lined thermal barrel & dual muzzle brake increase shell damage & muzzle velocity.",
    costs: [0, 160, 290, 460, 700],
    dmgMult: [1.0, 1.09, 1.18, 1.28, 1.4],
    speedMult: [1.0, 1.03, 1.06, 1.09, 1.12],
    statLabel: (lv) => `+${Math.round(([1.0, 1.09, 1.18, 1.28, 1.4][lv - 1] - 1) * 100)}% SHELL DMG`,
  }),
  engine: Object.freeze({
    id: "engine",
    name: "Twin-Turbine Drive & Treads",
    shortName: "TURBINE DRIVE",
    icon: "⚡",
    desc: "Overclocked gas turbine & combat treads improve turn reposition range & hill-climbing torque.",
    costs: [0, 120, 220, 360, 540],
    fuelMeters: [16, 18, 21, 24, 27],
    climbBonus: [0, 0.08, 0.15, 0.22, 0.3],
    statLabel: (lv) => `${[16, 18, 21, 24, 27][lv - 1]}m BASE FUEL`,
  }),
  systems: Object.freeze({
    id: "systems",
    name: "Fire-Control & Blast Core",
    shortName: "BLAST & TECH",
    icon: "🎯",
    desc: "High-yield HE filler & tactical field kit charges (+Splash Radius & +1 Field Repair/Shield use).",
    costs: [0, 150, 280, 440, 660],
    splashMult: [1.0, 1.06, 1.12, 1.18, 1.25],
    kitCharges: [1, 1, 2, 2, 3],
    statLabel: (lv) => `+${Math.round(([1.0, 1.06, 1.12, 1.18, 1.25][lv - 1] - 1) * 100)}% BLAST · ${[1, 1, 2, 2, 3][lv - 1]}x KITS`,
  }),
});

export const HULL_SKINS = Object.freeze([
  { id: "sunforge", name: "Sunforge Gold", cost: 0, colorHex: "#f59e0b", secondaryHex: "#fef08a", emblem: "chevron" },
  { id: "crimson_vanguard", name: "Crimson Vanguard", cost: 150, colorHex: "#e11d48", secondaryHex: "#fda4af", emblem: "star" },
  { id: "emerald_viper", name: "Desert Cobra", cost: 200, colorHex: "#10b981", secondaryHex: "#a7f3d0", emblem: "diamond" },
  { id: "obsidian_phantom", name: "Obsidian Phantom", cost: 320, colorHex: "#1e293b", secondaryHex: "#38bdf8", emblem: "hex" },
  { id: "sovereign_crown", name: "Sovereign Royal", cost: 550, colorHex: "#eab308", secondaryHex: "#ffffff", emblem: "star" },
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
    title: "OP 5 · CALDERA CRUCIBLE",
    arenaId: "basalt_caldera",
    modeId: "ffa",
    briefing: "Enter the volcanic Basalt Caldera in a 4-way Warlord Free-For-All! Knock rivals into the lava & rack up top damage.",
    rewardGold: 540,
    repairStake: 110,
    parTurns: 6,
    windFixed: null,
    allies: [],
    enemies: [
      { name: "Pyro Colossus", difficulty: "normal", hp: 145, dmgMult: 1.1, colorHex: "#f97316", secondaryHex: "#ffedd5", chassis: "colossus", emblem: "star", armorTier: 3 },
      { name: "Cinder Wolf", difficulty: "hard", hp: 120, dmgMult: 1.1, colorHex: "#ec4899", secondaryHex: "#fce7f3", chassis: "specter", emblem: "diamond", armorTier: 3 },
      { name: "Ash Baron", difficulty: "normal", hp: 130, dmgMult: 1.05, colorHex: "#14b8a6", secondaryHex: "#ccfbf1", chassis: "bastion", emblem: "hex", armorTier: 2 },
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
    gold: 280,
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
      };
    } catch (e) {
      return defaultProfile();
    }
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
    const lvA = Math.max(1, Math.min(5, u.armor || 1));
    const lvC = Math.max(1, Math.min(5, u.cannon || 1));
    const lvE = Math.max(1, Math.min(5, u.engine || 1));
    const lvS = Math.max(1, Math.min(5, u.systems || 1));
    const skin = this.getSkin();
    const cls = this.getTankClass();

    const baseHp = UPGRADE_TRACKS.armor.hpValues[lvA - 1];
    const baseFuel = UPGRADE_TRACKS.engine.fuelMeters[lvE - 1];

    return {
      chassis: cls.id,
      maxHp: Math.round(baseHp * cls.hpMult),
      dmgResist: UPGRADE_TRACKS.armor.dmgResist[lvA - 1],
      dmgMult: UPGRADE_TRACKS.cannon.dmgMult[lvC - 1] * cls.dmgMult,
      speedMult: UPGRADE_TRACKS.cannon.speedMult[lvC - 1],
      fuelMax: Math.round(baseFuel * cls.fuelMult),
      climbBonus: UPGRADE_TRACKS.engine.climbBonus[lvE - 1] + (cls.id === "specter" ? 0.12 : 0),
      splashMult: UPGRADE_TRACKS.systems.splashMult[lvS - 1] * cls.splashMult,
      knockbackMult: cls.knockbackMult * (this.hasPerk("seismic_shock") ? 1.55 : 1.0),
      vampiricPct: this.hasPerk("vampiric_salvage") ? 0.22 : 0,
      rearCritBonus: cls.rearCritBonus || 0,
      kitCharges: UPGRADE_TRACKS.systems.kitCharges[lvS - 1],
      armorTier: lvA,
      cannonTier: lvC,
      engineTier: lvE,
      systemsTier: lvS,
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

  buyWeapon(wid, cost) {
    if (this.isWeaponUnlocked(wid)) return { ok: true };
    if (this.data.gold < cost) return { ok: false, reason: `Need ${cost}G` };
    this.data.gold -= cost;
    this.data.unlockedWeapons.push(wid);
    this.save();
    return { ok: true };
  }

  buyOrEquipSkin(skinId) {
    const sk = HULL_SKINS.find((s) => s.id === skinId);
    if (!sk) return { ok: false };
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

  settleMatchOutcome({
    won,
    isDraw = false,
    difficulty = "normal",
    turnsTaken = 4,
    durationSec = 60,
    damageDealt = 0,
    directHits = 0,
    kills = 0,
    cratesCollected = 0,
    depotsDestroyed = 0,
    campaignMission = null,
    contract = null,
  }) {
    const lines = [];
    let delta = 0;
    const goldPerkMult = this.hasPerk("bounty_hunter") ? 1.3 : 1.0;
    const contractMult = contract ? contract.goldMult || 2.0 : 1.0;

    if (won) {
      this.data.wins += 1;
      this.data.winStreak = (this.data.winStreak || 0) + 1;
      if (this.data.winStreak > (this.data.bestStreak || 0)) {
        this.data.bestStreak = this.data.winStreak;
      }

      const baseBounty = contract
        ? contract.rewardGold
        : campaignMission
        ? campaignMission.rewardGold
        : difficulty === "hard"
        ? 240
        : difficulty === "normal"
        ? 165
        : 115;
      lines.push({
        label: contract
          ? `${contract.title} (${contractMult}x Mutator)`
          : campaignMission
          ? `${campaignMission.title} Bounty`
          : `Victory Bounty (${difficulty.toUpperCase()})`,
        gold: baseBounty,
      });
      delta += baseBounty;

      const par = campaignMission ? campaignMission.parTurns : 4;
      const speedBonus = Math.max(0, Math.round(Math.max(0, 7 - turnsTaken) * 28 + Math.max(0, 95 - durationSec) * 0.65));
      if (speedBonus > 0) {
        lines.push({ label: `⚡ Blitz Speed Bonus (${turnsTaken} Rnds · ${durationSec}s)`, gold: speedBonus });
        delta += speedBonus;
      }

      const combatGold = Math.round(
        (damageDealt * 0.45 + directHits * 20 + kills * 35 + depotsDestroyed * 35) * contractMult
      );
      if (combatGold > 0) {
        lines.push({ label: `🎯 Combat, Crits & Demolition (${damageDealt} DMG)`, gold: combatGold });
        delta += combatGold;
      }

      if (cratesCollected > 0) {
        const crateG = cratesCollected * 55;
        lines.push({ label: `📦 Supply Crates Secured (${cratesCollected}x)`, gold: crateG });
        delta += crateG;
      }

      if (goldPerkMult > 1.0) {
        const perkG = Math.round(delta * (goldPerkMult - 1.0));
        lines.push({ label: `👑 Warlord War-Bonds Perk (+30%)`, gold: perkG });
        delta += perkG;
      }

      if (this.data.winStreak >= 2) {
        const mult = Math.min(0.75, (this.data.winStreak - 1) * 0.2);
        const streakG = Math.round(delta * mult);
        lines.push({ label: `🔥 ${this.data.winStreak}-Win Streak Bonus (+${Math.round(mult * 100)}%)`, gold: streakG });
        delta += streakG;
      }

      let stars = 1;
      if (campaignMission) {
        if (turnsTaken <= par + 1) stars = 2;
        if (turnsTaken <= par) stars = 3;
        const prevStars = this.data.campaignStars[campaignMission.id] || 0;
        if (stars > prevStars) this.data.campaignStars[campaignMission.id] = stars;
        if (campaignMission.index >= this.data.campaignUnlocked && campaignMission.index < CAMPAIGN_MISSIONS.length) {
          this.data.campaignUnlocked = campaignMission.index + 1;
        }
      }

      const before = this.data.gold;
      this.data.gold = Math.max(0, before + delta);
      this.save();
      return { won: true, delta: this.data.gold - before, balance: this.data.gold, streak: this.data.winStreak, stars, lines };
    }

    this.data.winStreak = 0;
    if (!isDraw) this.data.losses += 1;

    const stake = isDraw
      ? 25
      : contract
      ? contract.repairStake
      : campaignMission
      ? campaignMission.repairStake
      : difficulty === "hard"
      ? 95
      : difficulty === "normal"
      ? 65
      : 40;
    lines.push({ label: isDraw ? "Stalemate Field Maintenance" : "Hull Repair & Recovery Cost", gold: -stake });
    delta -= stake;

    const salvage = Math.round((damageDealt * 0.28 + directHits * 12 + depotsDestroyed * 25) * goldPerkMult);
    if (salvage > 0) {
      lines.push({ label: `Battlefield Salvage Recovered (${damageDealt} DMG)`, gold: salvage });
      delta += salvage;
    }

    if (!isDraw && delta > -20) {
      const adj = -20 - delta;
      lines.push({ label: "Emergency Tow Deduction", gold: adj });
      delta = -20;
    }

    const before = this.data.gold;
    this.data.gold = Math.max(0, before + delta);
    this.save();
    return { won: false, delta: this.data.gold - before, balance: this.data.gold, streak: 0, stars: 0, lines };
  }
}
