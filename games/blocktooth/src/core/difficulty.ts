// BLOCKTOOTH — DIFFICULTY (owner feedback 2026-12-14: "the game is TOO easy ... need more challenge").
//
// One table drives every difficulty lever. The sim reads it through diffOf(w): a pure lookup on the world's
// difficulty id (set once at createWorld from RunOptions.difficulty; never changes mid-run), so determinism is
// untouched: same seed + same difficulty = same run, bit for bit. ONLINE VS never reads it (diffOf returns the
// neutral all-1 profile when w.mode === 'vs'): rivals, not a difficulty setting, are the VS threat.
//
// Levers (the owner's list, plus the ideas that fit this game):
//   dmgTaken   × EVERY hostile hit on the titan (hurtTitan; boss, gatekeeper and DoT included). The owner's own idea.
//   bossDmg    × boss + gatekeeper attacks on top of dmgTaken (the set-piece fights get meaner than the street).
//   enemyHp    × HP of every enemy at spawn.        bossHp  × HP of the city boss and the gatekeepers.
//   aggression enemy weapons recharge this much faster (cooldown clocks tick × aggression); tells keep their
//              windup, so every shot stays as readable as before — you just meet more of them per minute.
//   spawn      × the director's spawn budget (more bodies per wave) and × the per-kind alive caps (sqrt of it);
//              the world cap CITY.maxEnemies and the perf budget never move.
//   heal       × every heal (street food, regen-on-rubble, vents, lifesteal, rank-up top-up).  regen × passive regen.
//   healDrop   × the chance a kill / smashed building drops street food ("fewer healing drops").
//   wound      share of every hit that becomes a WOUND: the titan's HP ceiling drops by it and no heal, regen or
//              pickup can lift HP above the ceiling. Only a level-up mends part of it (mendLevel of what is left) and a
//              MASS BREACH (rank-up) mends mendRank of it: damage that cannot be repaired between waves, only by
//              growing. Capped at woundMax of max HP.
//   surge      ESCALATING THREAT WAVES: every surgeEveryS seconds (after surgeFirstS) HALVARD declares a RESPONSE SURGE for
//              surgeLenS seconds: the spawn budget runs × (surgeMul + surgeStep × surges so far, capped) and a veteran
//              escort (4× HP heavies) rides in with it. The banner names the level. Never during a gatekeeper / city boss
//              fight or the finale (their own pressure rules apply there).
//   elites     extra RAMROD breach-dozers (the director's repeat logic): elites = how many per run.
//   veteranP   chance a regular heavy spawn is a VETERAN (marked, 4× HP) on top of the surge escorts.
//
// The numbers are tuned by measurement (probe_balance --difficulty, player-like policy, 4 titans × 3 cities):
// Casual ≈ 90 % clears, Normal 40–60 %, Hard 15–30 %, Nightmare < 10 %. See README "Difficulty".

import type { World } from './types.ts';

export const DIFFICULTY_IDS = ['casual', 'normal', 'hard', 'nightmare'] as const;
export type DifficultyId = (typeof DIFFICULTY_IDS)[number];
export const DEFAULT_DIFFICULTY: DifficultyId = 'normal';

export interface DifficultyDef {
  id: DifficultyId;
  /** × all hostile damage to the titan */
  dmgTaken: number;
  /** × boss + gatekeeper attack damage, on top of dmgTaken */
  bossDmg: number;
  enemyHp: number;
  bossHp: number;
  /** enemy weapon cooldown clocks tick × this */
  aggression: number;
  /** × director spawn budget (per-kind caps × sqrt) */
  spawn: number;
  heal: number;
  regen: number;
  healDrop: number;
  /** share of damage taken that becomes an unhealable wound (0 = off) */
  wound: number;
  /** wound ceiling (share of max HP) */
  woundMax: number;
  /** share of the remaining wound a level-up mends / a MASS BREACH mends */
  mendLevel: number;
  mendRank: number;
  /** response surges: 0 = off */
  surgeEveryS: number;
  surgeFirstS: number;
  surgeLenS: number;
  surgeMul: number;
  surgeStep: number;
  surgeMax: number;
  /** extra RAMROD count (the base game fields one) and veteran chance */
  elites: number;
  veteranP: number;
}

/** All 1 / off: ONLINE VS, and the identity the tests compare against. */
export const NEUTRAL_DIFFICULTY: Readonly<DifficultyDef> = Object.freeze({
  id: 'normal' as DifficultyId,
  dmgTaken: 1, bossDmg: 1, enemyHp: 1, bossHp: 1, aggression: 1, spawn: 1, heal: 1, regen: 1, healDrop: 1,
  wound: 0, woundMax: 0, mendLevel: 0, mendRank: 0,
  surgeEveryS: 0, surgeFirstS: 0, surgeLenS: 0, surgeMul: 1, surgeStep: 0, surgeMax: 1,
  elites: 0, veteranP: 0,
});

// STARTING POINTS — replaced by the measured values below once tuned (see the tuning log in README "Difficulty").
export const DIFFICULTIES: Readonly<Record<DifficultyId, Readonly<DifficultyDef>>> = Object.freeze({
  casual: Object.freeze({
    ...NEUTRAL_DIFFICULTY, id: 'casual' as DifficultyId,
    dmgTaken: 0.9, enemyHp: 0.9, aggression: 0.92, spawn: 0.92, heal: 1.25, regen: 1.3, healDrop: 1.3,
  }),
  normal: Object.freeze({
    ...NEUTRAL_DIFFICULTY, id: 'normal' as DifficultyId,
    dmgTaken: 1.4, bossDmg: 1.1, enemyHp: 1.1, aggression: 1.1, spawn: 1.12, heal: 0.9, regen: 0.9, healDrop: 0.8,
    wound: 0.25, woundMax: 0.3, mendLevel: 0.06, mendRank: 0.5,
    surgeEveryS: 110, surgeFirstS: 150, surgeLenS: 18, surgeMul: 1.7, surgeStep: 0.12, surgeMax: 2.4,
    elites: 0, veteranP: 0.04,
  }),
  hard: Object.freeze({
    ...NEUTRAL_DIFFICULTY, id: 'hard' as DifficultyId,
    dmgTaken: 1.6, bossDmg: 1.18, enemyHp: 1.15, bossHp: 1.08, aggression: 1.12, spawn: 1.2, heal: 0.8, regen: 0.75, healDrop: 0.65,
    wound: 0.35, woundMax: 0.38, mendLevel: 0.05, mendRank: 0.4,
    surgeEveryS: 90, surgeFirstS: 120, surgeLenS: 20, surgeMul: 1.9, surgeStep: 0.15, surgeMax: 2.8,
    elites: 1, veteranP: 0.08,
  }),
  nightmare: Object.freeze({
    ...NEUTRAL_DIFFICULTY, id: 'nightmare' as DifficultyId,
    dmgTaken: 2.35, bossDmg: 1.25, enemyHp: 1.35, bossHp: 1.12, aggression: 1.3, spawn: 1.4, heal: 0.65, regen: 0.55, healDrop: 0.5,
    wound: 0.45, woundMax: 0.45, mendLevel: 0.04, mendRank: 0.3,
    surgeEveryS: 70, surgeFirstS: 90, surgeLenS: 22, surgeMul: 2.2, surgeStep: 0.2, surgeMax: 3.4,
    elites: 2, veteranP: 0.14,
  }),
});

/** EARLY EASE: the multipliers above are the full-grown values; a Size I titan (140 HP) cannot absorb them, so every
 *  multiplier is blended toward 1 by this share at each Size (index = rank): Size I feels 35 % of the setting, Size II 70 %,
 *  Size III+ all of it. (First measurement, 24 runs each: Normal killed 3 of 24 titans before 4 minutes at the raw values.) */
export const EARLY_EASE: readonly number[] = [0.35, 0.7, 1, 1, 1];

const MUL_KEYS = ['dmgTaken', 'bossDmg', 'enemyHp', 'bossHp', 'aggression', 'spawn', 'heal', 'regen', 'healDrop', 'surgeMul'] as const;
function eased(d: Readonly<DifficultyDef>, k: number): Readonly<DifficultyDef> {
  const o = { ...d } as DifficultyDef;
  for (const key of MUL_KEYS) o[key] = 1 + (d[key] - 1) * k;
  o.wound = d.wound * k;
  o.veteranP = d.veteranP * k;
  return Object.freeze(o);
}
/** DIFFICULTIES blended by EARLY_EASE: EASED[id][rank], built once. */
const EASED: Readonly<Record<DifficultyId, readonly Readonly<DifficultyDef>[]>> = Object.freeze(
  Object.fromEntries(DIFFICULTY_IDS.map((id) => [id, EARLY_EASE.map((k) => eased(DIFFICULTIES[id], k))])) as Record<DifficultyId, Readonly<DifficultyDef>[]>);

/** Is `v` one of the four ids? (sanitising a saved / URL value) */
export function isDifficultyId(v: unknown): v is DifficultyId {
  return typeof v === 'string' && (DIFFICULTY_IDS as readonly string[]).includes(v);
}

/** Coerce anything into a DifficultyId (default Normal). */
export function difficultyOf(v: unknown): DifficultyId {
  return isDifficultyId(v) ? v : DEFAULT_DIFFICULTY;
}

/** The profile the sim reads: the world's difficulty, or the neutral profile in ONLINE VS. */
export function diffOf(w: World): Readonly<DifficultyDef> {
  if (w.mode === 'vs') return NEUTRAL_DIFFICULTY;
  const t = EASED[w.difficulty] ?? EASED.normal;
  return t[w.titan.rank] ?? t[t.length - 1];
}

/** Max HP share that is walled off by wounds right now (0 when off). */
export function woundFrac(w: World): number {
  const f = w.titan.wound;
  return f > 0 ? f : 0;
}

/** The HP ceiling heals and regen respect: max HP less the wound. */
export function hpCeiling(w: World): number {
  const T = w.titan;
  return Math.max(1, T.maxHp * (1 - woundFrac(w)));
}

/** The response-surge level in force at time t (0 = none): used by the director, HUD and probes. */
export function surgeLevel(w: World): number {
  const n = w.director.data.surgeN;
  const end = w.director.data.surgeEndT;
  return n !== undefined && end !== undefined && w.t < end ? n : 0;
}
