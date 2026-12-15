/**
 * Keep Crusher — 6 Specialized Elemental/Mythic Siege Launchers, 9 Active Payloads,
 * 3 Commander War-Powers (Fury Call-Ins), Campaign Unlock Milestones, Upgrades & Perks
 */

export const SIEGE_ENGINES = {
  trebuchet: {
    id: 'trebuchet',
    name: 'War Trebuchet',
    subtitle: 'Balanced High-Arc Counterweight Engine',
    passiveName: 'Counterweight Loft',
    passiveDesc: 'Smooth high-clearance trajectory ideal for lobbing over outer curtain walls.',
    description:
      'Swings a massive stone-filled counterweight box to loft payloads cleanly over outer curtain walls with smooth accuracy.',
    unlockCost: 0,
    campaignUnlockOp: 1,
    elementalTrait: 'none',
    baseLaunchSpeed: 34.5,
    pitchRangeDeg: [14, 72],
    defaultPitchDeg: 34,
    yawRangeDeg: [-52, 52],
    massBonus: 1.0,
    knockbackMult: 1.0,
    stonePierceMult: 1.0,
    muzzleOffset: [0.45, 5.05, 0]
  },
  dragon_fireball: {
    id: 'dragon_fireball',
    name: 'Dragon-Maw Fireball Launcher',
    subtitle: 'Blazing Alchemical Brazier-Catapult (Unlocked Op 3)',
    passiveName: 'Dragonbreath Corona',
    passiveDesc: 'Imbues EVERY shot with a blazing fireball aura that ignites timber & bursts in flames!',
    description:
      'Cast-bronze dragon-head launcher cradling an eternal magma brazier. Wraps every projectile in roaring dragon-fire for thermal splash & instant ignition!',
    unlockCost: 450,
    campaignUnlockOp: 3,
    elementalTrait: 'dragonfire',
    baseLaunchSpeed: 35.5,
    pitchRangeDeg: [12, 68],
    defaultPitchDeg: 33,
    yawRangeDeg: [-54, 54],
    massBonus: 1.08,
    knockbackMult: 1.15,
    stonePierceMult: 1.12,
    muzzleOffset: [1.05, 3.95, 0]
  },
  catapult: {
    id: 'catapult',
    name: 'Dwarven Torsion Catapult',
    subtitle: 'Wide-Frame Heavy Knockback Hurler (Unlocked Op 5)',
    passiveName: 'Seismic Knockback',
    passiveDesc: '+32% horizontal knockback to topple multi-story watchtowers like dominoes.',
    description:
      'Twisted bronze-bound sinew skeins hurl oversized ordnance with +32% horizontal knockback to topple multi-story towers like dominoes.',
    unlockCost: 550,
    campaignUnlockOp: 5,
    elementalTrait: 'seismic',
    baseLaunchSpeed: 35.6,
    pitchRangeDeg: [10, 64],
    defaultPitchDeg: 31,
    yawRangeDeg: [-56, 56],
    massBonus: 1.22,
    knockbackMult: 1.32,
    stonePierceMult: 1.08,
    muzzleOffset: [0.9, 3.72, 0]
  },
  storm_ballista: {
    id: 'storm_ballista',
    name: 'Stormcaller Siege Ballista',
    subtitle: 'Arcane Lightning Sniper Arbalest (Unlocked Op 8)',
    passiveName: 'Chain-Lightning Arc',
    passiveDesc: 'Blistering 45m/s bolt speed; impacts arc crackling lightning to 3 nearby targets!',
    description:
      'Colossal twin-limb steel siege arbalest charged with storm-runes. Hurls payloads at sniper velocity and arcs chain-lightning across iron & masonry!',
    unlockCost: 850,
    campaignUnlockOp: 8,
    elementalTrait: 'lightning',
    baseLaunchSpeed: 44.5,
    pitchRangeDeg: [4, 58],
    defaultPitchDeg: 20,
    yawRangeDeg: [-52, 52],
    massBonus: 1.1,
    knockbackMult: 1.2,
    stonePierceMult: 1.28,
    barrelPivot: [0.1, 2.25, 0],
    barrelLength: 2.85,
    muzzleOffset: [2.75, 2.75, 0]
  },
  bombard: {
    id: 'bombard',
    name: 'Imperial Bombard Cannon',
    subtitle: 'Ferocious Foundation Breaker (Unlocked Op 10)',
    passiveName: 'Armor-Piercing Shell',
    passiveDesc: '+38% bonus shatter damage against Cut Stone Pillars & Iron Vaults.',
    description:
      'Black-powder siege artillery built to punch straight through lower cut-stone keystones and reinforced iron vaults at blistering speed.',
    unlockCost: 1200,
    campaignUnlockOp: 10,
    elementalTrait: 'armor_pierce',
    baseLaunchSpeed: 43.0,
    pitchRangeDeg: [3, 52],
    defaultPitchDeg: 18,
    yawRangeDeg: [-48, 48],
    massBonus: 1.15,
    knockbackMult: 1.2,
    stonePierceMult: 1.38,
    barrelPivot: [0.2, 2.15, 0],
    barrelLength: 2.78,
    muzzleOffset: [2.78, 2.55, 0]
  },
  hellfire_mortar: {
    id: 'hellfire_mortar',
    name: 'Obsidian Hellfire Mortar',
    subtitle: 'Mythic Volcanic Meteor Artillery (Unlocked Op 15)',
    passiveName: 'Cataclysmic Slag Eruption',
    passiveDesc: 'Primary impacts erupt 3 secondary molten magma meteors onto surrounding towers!',
    description:
      'Forged in Ironcrown Caldera, this runed obsidian siege mortar lobs magma-infused shells that spawn volcanic cluster meteors on impact!',
    unlockCost: 1650,
    campaignUnlockOp: 15,
    elementalTrait: 'hellfire',
    baseLaunchSpeed: 38.0,
    pitchRangeDeg: [18, 75],
    defaultPitchDeg: 42,
    yawRangeDeg: [-55, 55],
    massBonus: 1.28,
    knockbackMult: 1.35,
    stonePierceMult: 1.42,
    preferHighArc: true,
    barrelPivot: [0.1, 2.05, 0],
    barrelLength: 1.98,
    muzzleOffset: [1.55, 3.25, 0]
  }
};

export const PAYLOAD_TYPES = {
  boulder: {
    id: 'boulder',
    name: 'Granite Boulder',
    shortName: 'Boulder',
    abilityName: 'Heavy Spin Slam',
    abilityHint: 'CLICK / SPACE MID-AIR: Steepens downward crush momentum (1.35x stone damage)',
    unlockCost: 0,
    campaignUnlockOp: 1,
    duelCooldown: 0,
    mass: 16.0,
    radius: 0.68,
    baseDamage: 145,
    colorHex: 0x8e9399,
    emissiveHex: 0x000000
  },
  fireball: {
    id: 'fireball',
    name: 'Inferno Fireball Orb',
    shortName: 'Fireball',
    abilityName: 'Meteor Supernova Split',
    abilityHint: 'CLICK / SPACE MID-AIR: Splits into 3 screaming blazing fireballs that explode & ignite!',
    unlockCost: 250,
    campaignUnlockOp: 2,
    duelCooldown: 1,
    mass: 14.0,
    radius: 0.66,
    baseDamage: 155,
    blastRadius: 6.2,
    blastForce: 135,
    colorHex: 0xff6a00,
    emissiveHex: 0xff4500
  },
  cluster: {
    id: 'cluster',
    name: 'Tri-Chain Cluster Shot',
    shortName: 'Tri-Cluster',
    abilityName: 'Whistling Tri-Split',
    abilityHint: 'CLICK / SPACE MID-AIR: Splits into 3 whistling iron balls in a tight fan',
    unlockCost: 0,
    campaignUnlockOp: 1,
    duelCooldown: 1,
    mass: 12.5,
    radius: 0.62,
    baseDamage: 96,
    colorHex: 0x454c56,
    emissiveHex: 0x223344
  },
  drill: {
    id: 'drill',
    name: 'Dwarven Drill-Ram',
    shortName: 'Drill-Ram',
    abilityName: 'Black-Powder Booster Dive',
    abilityHint: 'CLICK / SPACE MID-AIR: Rockets straight forward/down through 2 walls then explodes',
    unlockCost: 350,
    campaignUnlockOp: 6,
    duelCooldown: 1,
    mass: 18.0,
    radius: 0.56,
    baseDamage: 175,
    colorHex: 0x7c4f2b,
    emissiveHex: 0xff6a00
  },
  greek_fire: {
    id: 'greek_fire',
    name: 'Greek Fire Cauldron',
    shortName: 'Greek Fire',
    abilityName: 'Blazing Pitch Rain',
    abilityHint: 'CLICK / SPACE MID-AIR: Rains burning pitch droplets across a wide town strip',
    unlockCost: 500,
    campaignUnlockOp: 4,
    duelCooldown: 1,
    mass: 11.5,
    radius: 0.62,
    baseDamage: 92,
    colorHex: 0x9b4b24,
    emissiveHex: 0x64ff32
  },
  thunder_keg: {
    id: 'thunder_keg',
    name: 'Thunder-Keg Bomb',
    shortName: 'Thunder-Keg',
    abilityName: 'Command Shockwave Detonation',
    abilityHint: 'CLICK / SPACE MID-AIR OR AFTER LANDING: Detonates massive 3D courtyard shockwave',
    unlockCost: 750,
    campaignUnlockOp: 5,
    duelCooldown: 2,
    mass: 15.0,
    radius: 0.66,
    baseDamage: 245,
    blastRadius: 8.6,
    blastForce: 175,
    colorHex: 0x5c221e,
    emissiveHex: 0xff4500
  },
  grapple: {
    id: 'grapple',
    name: 'Grapple-Anchor Flail',
    shortName: 'Grapple Flail',
    abilityName: 'Battlement Snag & Yank',
    abilityHint: 'CLICK / SPACE MID-AIR: Snaps open 3 weighted hooks that yank tall walls outward',
    unlockCost: 950,
    campaignUnlockOp: 9,
    duelCooldown: 1,
    mass: 14.5,
    radius: 0.6,
    baseDamage: 120,
    colorHex: 0x3b4854,
    emissiveHex: 0x38bdf8
  },
  cryo_sphere: {
    id: 'cryo_sphere',
    name: 'Frost-Shatter Cryo-Sphere',
    shortName: 'Cryo-Sphere',
    abilityName: 'Blizzard Flash-Freeze',
    abilityHint: 'CLICK / SPACE MID-AIR: Flash-freezes an 8.5m zone — frozen stone & iron take 2.2x shatter dmg!',
    unlockCost: 1100,
    campaignUnlockOp: 11,
    duelCooldown: 1,
    mass: 13.5,
    radius: 0.64,
    baseDamage: 115,
    freezeRadius: 8.8,
    colorHex: 0x7dd3fc,
    emissiveHex: 0x0ea5e9
  },
  colossus_anvil: {
    id: 'colossus_anvil',
    name: 'Colossus Anvil Drop',
    shortName: 'Colossus Anvil',
    abilityName: '5-Ton Vertical Crush',
    abilityHint: 'CLICK / SPACE MID-AIR: Drops a 5-ton cast-iron Siege Anvil 90° straight down',
    unlockCost: 1500,
    campaignUnlockOp: 14,
    duelCooldown: 2,
    mass: 24.0,
    radius: 0.76,
    baseDamage: 310,
    colorHex: 0x262930,
    emissiveHex: 0xffb703
  }
};

/**
 * Active Commander War-Powers charged during battle by destroying masonry, keystones & dominoes!
 */
export const COMMANDER_WAR_POWERS = {
  flaming_arrows: {
    id: 'flaming_arrows',
    name: 'Flaming Arrow Volley',
    shortName: 'Fire Arrows',
    hotkey: 'Z',
    furyCost: 40,
    unlockOp: 1,
    description: 'Rains 14 blazing longbow arrows onto enemy battlements, igniting timber & powder kegs!'
  },
  seismic_quake: {
    id: 'seismic_quake',
    name: 'Seismic Foundation Tremor',
    shortName: 'Earthquake',
    hotkey: 'V',
    furyCost: 65,
    unlockOp: 4,
    description: 'Ripples a tectonic shockwave under the fortress, cracking keystones & tipping towers!'
  },
  meteor_barrage: {
    id: 'meteor_barrage',
    name: 'Cataclysm Fireball Rain',
    shortName: 'Meteor Rain',
    hotkey: 'B',
    furyCost: 90,
    unlockOp: 7,
    description: 'Calls down 4 screaming volcanic sky-fireballs directly onto surviving garrison targets!'
  }
};

/**
 * Campaign Conquest Progression Milestones:
 * Completing an Operation automatically awards its signature Launcher or Ordnance!
 */
export const CAMPAIGN_UNLOCK_MILESTONES = {
  2: { kind: 'payload', id: 'fireball', label: 'Inferno Fireball Orb' },
  3: { kind: 'engine', id: 'dragon_fireball', label: 'Dragon-Maw Fireball Launcher' },
  4: { kind: 'payload', id: 'greek_fire', label: 'Greek Fire Cauldron' },
  5: { kind: 'engine', id: 'catapult', label: 'Dwarven Torsion Catapult', bonusPayload: 'thunder_keg' },
  // Ops 6-19 used to have reward gaps (6, 7, 12, 13, 16-19) and the Drill-Ram was never awarded
  // by the campaign at all. Every Operation now pays out a reward moment.
  6: { kind: 'payload', id: 'drill', label: 'Dwarven Drill-Ram' },
  7: { kind: 'perk', id: 'xray_weakpoint', label: 'Structural Weakpoint X-Ray Perk' },
  8: { kind: 'engine', id: 'storm_ballista', label: 'Stormcaller Siege Ballista' },
  9: { kind: 'payload', id: 'grapple', label: 'Grapple-Anchor Flail' },
  10: { kind: 'engine', id: 'bombard', label: 'Imperial Bombard Cannon' },
  11: { kind: 'payload', id: 'cryo_sphere', label: 'Frost-Shatter Cryo-Sphere' },
  12: { kind: 'perk', id: 'fireproof_shrapnel', label: 'Incendiary Shrapnel Perk' },
  13: { kind: 'upgrade', id: 'quiver', label: 'Free Reserve Quiver Rack Rank' },
  14: { kind: 'payload', id: 'colossus_anvil', label: 'Colossus 5-Ton Anvil' },
  15: { kind: 'engine', id: 'hellfire_mortar', label: 'Obsidian Hellfire Mortar' },
  16: { kind: 'perk', id: 'salvage_greed', label: 'Royal Salvage Charter Perk' },
  17: { kind: 'perk', id: 'heavy_counterweight', label: 'Lead-Cored Ordnance Perk' },
  18: { kind: 'gold', amount: 900, label: 'Ironcrown War Chest (900 Gold)' },
  19: { kind: 'upgrade', id: 'mass', label: 'Free Forged Payload Mass Rank' },
  20: { kind: 'gold', amount: 2500, label: "Kingslayer's Hoard (2500 Gold)" }
};

export const WORKSHOP_UPGRADES = {
  tension: {
    id: 'tension',
    name: 'Winch Tension & Range',
    description: '+5% max launch velocity & wind resistance per rank.',
    maxLevel: 5,
    baseCost: 200,
    costStep: 180,
    perLevelBonus: 0.05
  },
  mass: {
    id: 'mass',
    name: 'Forged Payload Mass',
    description: '+8% impact momentum & crush damage per rank.',
    maxLevel: 5,
    baseCost: 220,
    costStep: 200,
    perLevelBonus: 0.08
  },
  blast: {
    id: 'blast',
    name: 'Alchemical Blast Radius',
    description: '+8% shockwave, Fireball & Greek Fire spread radius per rank.',
    maxLevel: 5,
    baseCost: 250,
    costStep: 220,
    perLevelBonus: 0.08
  },
  quiver: {
    id: 'quiver',
    name: 'Reserve Quiver Rack',
    description: 'Adds +1 bonus Unlocked Siege Payload to every Campaign & Skirmish quiver.',
    maxLevel: 2,
    baseCost: 650,
    costStep: 950,
    perLevelBonus: 1
  }
};

export const SIEGE_PERKS = {
  xray_weakpoint: {
    id: 'xray_weakpoint',
    name: 'Structural Weakpoint X-Ray',
    description: 'Highlights load-bearing Keystones & volatile Powder Kegs with an amber engineer pulse.',
    cost: 400
  },
  fireproof_shrapnel: {
    id: 'fireproof_shrapnel',
    name: 'Incendiary Shrapnel',
    description: 'Shattered stone & wood splinters from direct hits ignite nearby timber scaffolding.',
    cost: 550
  },
  salvage_greed: {
    id: 'salvage_greed',
    name: 'Royal Salvage Charter',
    description: '+35% Crown Gold from smashed Treasure Chests, Domino Collapses & unused ammo bursts.',
    cost: 600
  },
  heavy_counterweight: {
    id: 'heavy_counterweight',
    name: 'Lead-Cored Ordnance',
    description: '+20% bonus damage against Cut Stone Pillars & Reinforced Iron Vaults.',
    cost: 800
  }
};
