// Neon Veil - pure tuning data. No DOM, no rendering. All "magic numbers" live here.

export type WeaponId = 'cannon' | 'rocket' | 'rail' | 'flak' | 'emp' | 'mine' | 'shield' | 'decoy';
export const SLOT_WEAPONS: WeaponId[] = ['cannon', 'rocket', 'rail', 'flak', 'emp', 'mine'];

export interface WeaponDef {
  id: WeaponId;
  name: string;
  blurb: string;
  damage: number;
  rate: number; // shots per second
  speed: number; // projectile m/s (0 = hitscan)
  life: number; // seconds
  ammo: number; // -1 infinite
  splash: number;
  homing: number; // rad/s turn rate (0 none)
  lockRange: number;
  lockCone: number; // radians half-angle
  lockTime: number; // seconds to latch
  heat: number; // cannon heat per shot (0..1 scale)
  color: number;
  unlockLevel: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  cannon: { id: 'cannon', name: 'PULSE CANNON', blurb: 'Rapid plasma bolts. Overheats if held down.', damage: 9, rate: 11, speed: 330, life: 1.5, ammo: -1, splash: 0, homing: 0, lockRange: 0, lockCone: 0, lockTime: 0, heat: 0.035, color: 0x00f0ff, unlockLevel: 1 },
  rocket: { id: 'rocket', name: 'HUNTER ROCKET', blurb: 'Hold your aim on a target to lock, then fire. Homing.', damage: 62, rate: 1.6, speed: 150, life: 6, ammo: 8, splash: 14, homing: 2.3, lockRange: 520, lockCone: 0.38, lockTime: 1.0, heat: 0, color: 0xff7a2b, unlockLevel: 1 },
  rail: { id: 'rail', name: 'RAILGUN', blurb: 'Instant piercing slug. Slow reload, huge damage.', damage: 85, rate: 0.7, speed: 0, life: 0, ammo: 10, splash: 0, homing: 0, lockRange: 900, lockCone: 0, lockTime: 0, heat: 0, color: 0xff2bd6, unlockLevel: 2 },
  flak: { id: 'flak', name: 'FLAK BURST', blurb: 'Shell that detonates near targets. Great against groups.', damage: 34, rate: 2.2, speed: 230, life: 2.2, ammo: 24, splash: 20, homing: 0, lockRange: 0, lockCone: 0, lockTime: 0, heat: 0, color: 0xffe566, unlockLevel: 4 },
  emp: { id: 'emp', name: 'EMP PULSE', blurb: 'Short-range shockwave: disables weapons and locks for a few seconds.', damage: 8, rate: 0.35, speed: 0, life: 0, ammo: 3, splash: 130, homing: 0, lockRange: 0, lockCone: 0, lockTime: 0, heat: 0, color: 0x9a6bff, unlockLevel: 5 },
  mine: { id: 'mine', name: 'PROXIMITY MINE', blurb: 'Drops behind you and detonates near enemies.', damage: 95, rate: 1.2, speed: 0, life: 40, ammo: 5, splash: 26, homing: 0, lockRange: 0, lockCone: 0, lockTime: 0, heat: 0, color: 0xff3b6b, unlockLevel: 3 },
  shield: { id: 'shield', name: 'AEGIS SHIELD', blurb: 'Full damage block for a few seconds. Recharges.', damage: 0, rate: 0, speed: 0, life: 3.2, ammo: -1, splash: 0, homing: 0, lockRange: 0, lockCone: 0, lockTime: 0, heat: 0, color: 0x37f3ff, unlockLevel: 1 },
  decoy: { id: 'decoy', name: 'DECOY FLARE', blurb: 'Drops a flare that pulls incoming missiles away.', damage: 0, rate: 1, speed: 0, life: 4, ammo: 6, splash: 0, homing: 0, lockRange: 0, lockCone: 0, lockTime: 0, heat: 0, color: 0xfff3a0, unlockLevel: 1 },
};

export interface HullDef {
  id: string;
  name: string;
  role: string;
  blurb: string;
  maxSpeed: number;
  boostSpeed: number;
  minSpeed: number;
  accel: number;
  pitchRate: number; // rad/s
  yawRate: number;
  rollRate: number;
  grip: number; // how fast velocity aligns to nose (1/s)
  hp: number;
  shield: number;
  energy: number; // afterburner pool
  radius: number;
  damageMul: number;
  ammoMul: number;
  unlockLevel: number;
  bonus: string;
  /** enemy-only hulls are never offered in the hangar */
  enemyOnly?: boolean;
}

export const HULLS: Record<string, HullDef> = {
  wraith: { id: 'wraith', name: 'WRAITH', role: 'Interceptor', blurb: 'Balanced delta-wing. Forgiving, quick, a fine first love.', maxSpeed: 105, boostSpeed: 175, minSpeed: 34, accel: 60, pitchRate: 1.7, yawRate: 1.0, rollRate: 3.0, grip: 3.4, hp: 100, shield: 90, energy: 100, radius: 3.0, damageMul: 1, ammoMul: 1, unlockLevel: 1, bonus: 'Balanced' },
  viper: { id: 'viper', name: 'VIPER', role: 'Skirmisher', blurb: 'Needle-thin knife fighter. Turns on a coin, breaks if you look at it.', maxSpeed: 112, boostSpeed: 190, minSpeed: 38, accel: 78, pitchRate: 2.1, yawRate: 1.25, rollRate: 3.8, grip: 4.2, hp: 72, shield: 70, energy: 110, radius: 2.6, damageMul: 0.95, ammoMul: 0.9, unlockLevel: 3, bonus: 'Tightest turns' },
  bulwark: { id: 'bulwark', name: 'BULWARK', role: 'Gunship', blurb: 'Armoured twin-boom brawler. Slow to turn, hard to kill, carries extra ammo.', maxSpeed: 88, boostSpeed: 142, minSpeed: 28, accel: 44, pitchRate: 1.25, yawRate: 0.75, rollRate: 2.2, grip: 2.6, hp: 190, shield: 150, energy: 90, radius: 3.8, damageMul: 1.1, ammoMul: 1.6, unlockLevel: 6, bonus: '+60% ammo, heavy armour' },
  phantom: { id: 'phantom', name: 'PHANTOM', role: 'Sniper', blurb: 'Flying-wing stealth hull. Fast lock, rail and EMP loadout, thin armour.', maxSpeed: 100, boostSpeed: 168, minSpeed: 34, accel: 56, pitchRate: 1.55, yawRate: 0.95, rollRate: 2.8, grip: 3.2, hp: 82, shield: 120, energy: 100, radius: 3.0, damageMul: 1.25, ammoMul: 1.2, unlockLevel: 10, bonus: '+25% damage, faster lock' },
  tempest: { id: 'tempest', name: 'TEMPEST', role: 'Raider', blurb: 'Overpowered engines bolted to a bullet. Longest afterburner, mines and rockets.', maxSpeed: 118, boostSpeed: 215, minSpeed: 40, accel: 92, pitchRate: 1.6, yawRate: 0.9, rollRate: 3.1, grip: 3.0, hp: 105, shield: 80, energy: 170, radius: 3.2, damageMul: 1, ammoMul: 1.3, unlockLevel: 14, bonus: 'Huge afterburner' },
  // enemy-only
  drone: { id: 'drone', name: 'OUTLAW DRONE', role: 'Drone', blurb: '', maxSpeed: 92, boostSpeed: 150, minSpeed: 30, accel: 50, pitchRate: 1.5, yawRate: 0.9, rollRate: 2.6, grip: 3.0, hp: 60, shield: 20, energy: 60, radius: 3.0, damageMul: 0.7, ammoMul: 1, unlockLevel: 99, bonus: '', enemyOnly: true },
  raider: { id: 'raider', name: 'OUTLAW RAIDER', role: 'Raider', blurb: '', maxSpeed: 104, boostSpeed: 168, minSpeed: 34, accel: 60, pitchRate: 1.7, yawRate: 1.0, rollRate: 3.0, grip: 3.3, hp: 90, shield: 50, energy: 80, radius: 3.0, damageMul: 0.85, ammoMul: 1, unlockLevel: 99, bonus: '', enemyOnly: true },
  ace: { id: 'ace', name: 'ACE', role: 'Ace', blurb: '', maxSpeed: 112, boostSpeed: 188, minSpeed: 36, accel: 74, pitchRate: 2.0, yawRate: 1.2, rollRate: 3.6, grip: 3.9, hp: 150, shield: 110, energy: 110, radius: 3.0, damageMul: 1, ammoMul: 1.4, unlockLevel: 99, bonus: '', enemyOnly: true },
  gunship: { id: 'gunship', name: 'WARDEN GUNSHIP', role: 'Boss', blurb: '', maxSpeed: 70, boostSpeed: 110, minSpeed: 20, accel: 30, pitchRate: 0.7, yawRate: 0.55, rollRate: 1.2, grip: 2.0, hp: 1400, shield: 600, energy: 60, radius: 14, damageMul: 1, ammoMul: 3, unlockLevel: 99, bonus: '', enemyOnly: true },
  freighter: { id: 'freighter', name: 'FREIGHTER', role: 'Freighter', blurb: '', maxSpeed: 34, boostSpeed: 34, minSpeed: 18, accel: 10, pitchRate: 0.2, yawRate: 0.3, rollRate: 0.2, grip: 1.2, hp: 520, shield: 250, energy: 0, radius: 16, damageMul: 0, ammoMul: 0, unlockLevel: 99, bonus: '', enemyOnly: true },
  leviathan: { id: 'leviathan', name: 'LEVIATHAN', role: 'Capital', blurb: '', maxSpeed: 14, boostSpeed: 14, minSpeed: 8, accel: 3, pitchRate: 0.05, yawRate: 0.08, rollRate: 0.02, grip: 1.0, hp: 4200, shield: 1800, energy: 0, radius: 70, damageMul: 1, ammoMul: 9, unlockLevel: 99, bonus: '', enemyOnly: true },
  turret: { id: 'turret', name: 'FLAK TOWER', role: 'Turret', blurb: '', maxSpeed: 0, boostSpeed: 0, minSpeed: 0, accel: 0, pitchRate: 0, yawRate: 0, rollRate: 0, grip: 1, hp: 240, shield: 0, energy: 0, radius: 9, damageMul: 0.6, ammoMul: 9, unlockLevel: 99, bonus: '', enemyOnly: true },
};

export const PLAYER_HULLS = Object.values(HULLS).filter((h) => !h.enemyOnly).map((h) => h.id);

export type DifficultyId = 'easy' | 'normal' | 'hard' | 'ace';
export interface DifficultyDef {
  id: DifficultyId;
  name: string;
  think: number; // seconds between AI decisions
  aimError: number; // radians
  turnScale: number; // fraction of hull turn rate AI may use
  fireDiscipline: number; // 0..1 chance per window to actually shoot
  missileUse: number; // 0..1
  decoyUse: number; // 0..1
  coverUse: number; // 0..1
  lockTimeMul: number;
  enemyHpMul: number;
  enemyDamageMul: number;
  playerDamageTakenMul: number;
  maxAttackers: number;
  xpMul: number;
}
export const DIFFICULTY: Record<DifficultyId, DifficultyDef> = {
  easy: { id: 'easy', name: 'EASY', think: 0.55, aimError: 0.11, turnScale: 0.6, fireDiscipline: 0.45, missileUse: 0.15, decoyUse: 0.0, coverUse: 0, lockTimeMul: 1.8, enemyHpMul: 0.75, enemyDamageMul: 0.6, playerDamageTakenMul: 0.6, maxAttackers: 1, xpMul: 0.8 },
  normal: { id: 'normal', name: 'NORMAL', think: 0.35, aimError: 0.06, turnScale: 0.8, fireDiscipline: 0.7, missileUse: 0.4, decoyUse: 0.25, coverUse: 0.15, lockTimeMul: 1.25, enemyHpMul: 1, enemyDamageMul: 1, playerDamageTakenMul: 1, maxAttackers: 2, xpMul: 1 },
  hard: { id: 'hard', name: 'HARD', think: 0.22, aimError: 0.03, turnScale: 0.95, fireDiscipline: 0.88, missileUse: 0.7, decoyUse: 0.55, coverUse: 0.5, lockTimeMul: 1, enemyHpMul: 1.2, enemyDamageMul: 1.2, playerDamageTakenMul: 1.15, maxAttackers: 3, xpMul: 1.4 },
  ace: { id: 'ace', name: 'ACE', think: 0.12, aimError: 0.012, turnScale: 1.05, fireDiscipline: 1, missileUse: 0.95, decoyUse: 0.85, coverUse: 0.85, lockTimeMul: 0.8, enemyHpMul: 1.45, enemyDamageMul: 1.4, playerDamageTakenMul: 1.35, maxAttackers: 4, xpMul: 2 },
};

export const WORLD = {
  bounds: 760, // half-extent
  floor: 4,
  ceiling: 420,
  collisionDamage: 0.22, // of hp per (speed/maxSpeed)
  bounce: 0.5,
  shieldRegenDelay: 3.2,
  shieldRegenRate: 14,
  respawnDelay: 3,
  maxProjectiles: 420,
  maxShips: 40,
  crateRespawn: 22,
  crateRadius: 9,
  ringRadius: 16,
  boostDrain: 28,
  boostRegen: 14,
  heatCool: 0.28,
  overheatLock: 1.6,
};

export type SkyId = 'sunset' | 'night' | 'storm';

export const UPGRADE_SLOTS = ['engine', 'weapons', 'armor'] as const;
export type UpgradeSlot = (typeof UPGRADE_SLOTS)[number];
export const UPGRADE_MAX = 4;
export const UPGRADE_INFO: Record<UpgradeSlot, { name: string; per: string }> = {
  engine: { name: 'ENGINE', per: '+4% speed, +6% afterburner pool' },
  weapons: { name: 'WEAPONS', per: '+5% damage, +6% ammo' },
  armor: { name: 'ARMOR', per: '+8% hull, +8% shield' },
};

export const PAINTS: { id: string; name: string; hex: number; unlockLevel: number }[] = [
  { id: 'cyan', name: 'Veil Cyan', hex: 0x18e8ff, unlockLevel: 1 },
  { id: 'magenta', name: 'Outlaw Magenta', hex: 0xff2bd6, unlockLevel: 1 },
  { id: 'lime', name: 'Acid Lime', hex: 0x9dff3a, unlockLevel: 2 },
  { id: 'amber', name: 'Sodium Amber', hex: 0xffb02b, unlockLevel: 4 },
  { id: 'violet', name: 'Deep Violet', hex: 0x8a5bff, unlockLevel: 7 },
  { id: 'crimson', name: 'Crimson', hex: 0xff3050, unlockLevel: 9 },
  { id: 'ice', name: 'Ice White', hex: 0xdff6ff, unlockLevel: 12 },
  { id: 'gold', name: 'Ace Gold', hex: 0xffd24a, unlockLevel: 16 },
];
export const TRAILS: { id: string; name: string; hex: number; unlockLevel: number }[] = [
  { id: 'cyan', name: 'Cyan', hex: 0x30f0ff, unlockLevel: 1 },
  { id: 'pink', name: 'Hot Pink', hex: 0xff4fd8, unlockLevel: 1 },
  { id: 'lime', name: 'Lime', hex: 0xa6ff4a, unlockLevel: 3 },
  { id: 'orange', name: 'Afterburn', hex: 0xff8a2a, unlockLevel: 5 },
  { id: 'violet', name: 'Ultraviolet', hex: 0xa070ff, unlockLevel: 8 },
  { id: 'white', name: 'Starlight', hex: 0xffffff, unlockLevel: 13 },
];

export const MAX_LEVEL = 30;
