/**
 * ASCENDANT - achievement rules (pure: no DOM, no Three.js, safe to import from Node).
 *
 * Two inputs decide every slug:
 *   stats  what the save file does not keep: stages cleared without a death, stages cleared under par,
 *          each stage's orb total, and which kinds of death the player has had.
 *          Stored by net/achievements.js under localStorage key 'ascendant_ach_v1'.
 *   view   what the save file already keeps (Save.stage / Save.worldCleared / Save.totals), copied into a plain object.
 *
 * evaluate(stats, view) returns EVERY slug that is true right now. Unlocking is idempotent downstream, so the
 * caller can run it after any event and it also credits what an older save has already earned.
 */
import { WORLDS, ALL_STAGE_IDS } from './index.js';

/** The six death causes a stage can really produce (fx/impacts.js CAUSE_STYLE; 'manual' is a dev kill and never counts). */
export const DEATH_CAUSES = ['lava', 'void', 'spike', 'laser', 'crush', 'saw'];

export const ALL = [
  'first_clear', 'first_orb', 'first_death', 'clears_5', 'deaths_50', 'world_neon', 'floor_is_lava', 'stubborn',
  'world_foundry', 'world_spire', 'world_temple', 'clean_clear', 'under_par', 'full_orbs_stage', 'orbs_40', 'every_way',
  'world_rainbow', 'clean_world', 'par_5', 'full_orbs_5', 'clean_5',
  'all_orbs', 'all_par',
];

export function emptyStats() {
  return { v: 1, cleanStages: [], parStages: [], coinTotals: {}, causes: [] };
}

const isStageId = (s) => typeof s === 'string' && ALL_STAGE_IDS.indexOf(s) !== -1;
const uniq = (a) => Array.from(new Set(a));

/** Accepts anything (missing, old, hand-edited) and returns well-formed stats. */
export function normalizeStats(raw) {
  const s = emptyStats();
  if (!raw || typeof raw !== 'object') return s;
  if (Array.isArray(raw.cleanStages)) s.cleanStages = uniq(raw.cleanStages.filter(isStageId));
  if (Array.isArray(raw.parStages)) s.parStages = uniq(raw.parStages.filter(isStageId));
  if (Array.isArray(raw.causes)) s.causes = uniq(raw.causes.filter((c) => DEATH_CAUSES.indexOf(c) !== -1));
  if (raw.coinTotals && typeof raw.coinTotals === 'object') {
    for (const id of Object.keys(raw.coinTotals)) {
      const n = raw.coinTotals[id];
      if (isStageId(id) && Number.isInteger(n) && n > 0 && n < 1000) s.coinTotals[id] = n;
    }
  }
  return s;
}

/* ------------------------------------------------------------------ stat updates (return a new stats object) */
function clone(stats) {
  const s = normalizeStats(stats);
  return s;
}

/** A stage was entered or an orb was taken: learn how many orbs the stage holds. */
export function noteCoinTotal(stats, stageId, total) {
  const s = clone(stats);
  if (isStageId(stageId) && Number.isInteger(total) && total > 0 && total < 1000) s.coinTotals[stageId] = total;
  return s;
}

/** A stage was entered: if the saved best time already beats par, credit it (older saves). */
export function noteBest(stats, stageId, best, par) {
  const s = clone(stats);
  if (isStageId(stageId) && typeof best === 'number' && best > 0 && typeof par === 'number' && par > 0 && best <= par &&
      s.parStages.indexOf(stageId) === -1) s.parStages.push(stageId);
  return s;
}

/** A stage was cleared. summary = Game.onFinish's summary: {stageId, deaths, underPar, coinTotal}. */
export function noteClear(stats, summary) {
  let s = clone(stats);
  if (!summary || !isStageId(summary.stageId)) return s;
  const id = summary.stageId;
  if (summary.deaths === 0 && s.cleanStages.indexOf(id) === -1) s.cleanStages.push(id);
  if (summary.underPar === true && s.parStages.indexOf(id) === -1) s.parStages.push(id);
  s = noteCoinTotal(s, id, summary.coinTotal);
  return s;
}

/** The player died. Only real stage causes are remembered. */
export function noteDeath(stats, cause) {
  const s = clone(stats);
  if (DEATH_CAUSES.indexOf(cause) !== -1 && s.causes.indexOf(cause) === -1) s.causes.push(cause);
  return s;
}

/* ------------------------------------------------------------------ the rules */
/**
 * @param {object} stats  normalized stats
 * @param {{cleared:string[], orbs:Object<string,number>, deaths:Object<string,number>, totalDeaths:number,
 *          worldCleared:Object<string,boolean>}} view
 * @returns {string[]} every slug that is true now
 */
export function evaluate(stats, view) {
  const s = normalizeStats(stats);
  const v = view || {};
  const cleared = Array.isArray(v.cleared) ? v.cleared.filter(isStageId) : [];
  const orbs = v.orbs || {};
  const deaths = v.deaths || {};
  const worldCleared = v.worldCleared || {};
  const out = [];
  const add = (slug, cond) => { if (cond) out.push(slug); };

  const orbTotal = ALL_STAGE_IDS.reduce((n, id) => n + (orbs[id] | 0), 0);
  const stageFull = (id) => s.coinTotals[id] > 0 && (orbs[id] | 0) >= s.coinTotals[id];
  const fullStages = ALL_STAGE_IDS.filter(stageFull);
  const clean = s.cleanStages;

  add('first_clear', cleared.length >= 1);
  add('first_orb', orbTotal >= 1);
  add('first_death', (v.totalDeaths | 0) >= 1);
  add('clears_5', cleared.length >= 5);
  add('deaths_50', (v.totalDeaths | 0) >= 50);
  add('world_neon', worldCleared.neon === true);
  add('floor_is_lava', s.causes.indexOf('lava') !== -1);
  add('stubborn', ALL_STAGE_IDS.some((id) => (deaths[id] | 0) >= 25));

  add('world_foundry', worldCleared.foundry === true);
  add('world_spire', worldCleared.spire === true);
  add('world_temple', worldCleared.temple === true);
  add('clean_clear', clean.length >= 1);
  add('under_par', s.parStages.length >= 1);
  add('full_orbs_stage', fullStages.length >= 1);
  add('orbs_40', orbTotal >= 40);
  add('every_way', DEATH_CAUSES.every((c) => s.causes.indexOf(c) !== -1));

  add('world_rainbow', worldCleared.rainbow === true);
  add('clean_world', WORLDS.some((w) => w.stages.every((id) => clean.indexOf(id) !== -1)));
  add('par_5', s.parStages.length >= 5);
  add('full_orbs_5', fullStages.length >= 5);
  add('clean_5', clean.length >= 5);

  add('all_orbs', fullStages.length === ALL_STAGE_IDS.length);
  add('all_par', ALL_STAGE_IDS.every((id) => s.parStages.indexOf(id) !== -1));
  return out;
}
