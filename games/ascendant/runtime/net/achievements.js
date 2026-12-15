/**
 * ASCENDANT - runtime/net/achievements.js
 * Glue between the game and the portal's achievement bridge (ffg_achievements.js: local record for guests,
 * 'forgeflow:achievement' post for signed-in players, re-send on sign-in, idempotent per slug).
 *
 * Game.js calls four hooks; each is wrapped in safe() there and again here, so achievements can never break play:
 *   onStageLoaded(stageId, {coinTotal, par})   learn the stage's orb total; credit older saves
 *   onCoin(stageId, total)                      an orb was banked
 *   onDeath(cause)                              a real death
 *   onClear(summary)                            the clear summary from Game.onFinish
 *
 * Own storage key: 'ascendant_ach_v1' (stats the save file does not keep). The published save key
 * 'ascendant.save.v1' is untouched. Standalone / signed out / no portal: the module still records locally.
 */
import { Save } from '../core/save.js';
import { ACH_DEFS } from '../data/achievement_defs.js';
import * as R from '../data/ach_rules.js';
import { WORLDS, ALL_STAGE_IDS } from '../data/index.js';

const STATS_KEY = 'ascendant_ach_v1';

function readStats() {
  try {
    if (typeof localStorage === 'undefined') return R.emptyStats();
    return R.normalizeStats(JSON.parse(localStorage.getItem(STATS_KEY) || 'null'));
  } catch (e) { return R.emptyStats(); }
}
function writeStats(s) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch (e) { /* private mode */ }
}

/** Plain-object snapshot of what the save already knows (read-only: Save.stage would create empty records, so use stageIds). */
function viewOf(save) {
  const have = new Set(save.stageIds());
  const cleared = [], orbs = {}, deaths = {};
  for (const id of ALL_STAGE_IDS) {
    if (!have.has(id)) continue;
    const rec = save.stageCopy(id);
    if (rec.cleared) cleared.push(id);
    orbs[id] = rec.coins.length;
    deaths[id] = rec.deaths;
  }
  const worldCleared = {};
  for (const w of WORLDS) worldCleared[w.id] = !!save.worldCleared(w.id);
  return { cleared, orbs, deaths, totalDeaths: save.totals().deaths, worldCleared };
}

export const Ach = {
  _tracker: null,       // ffg_achievements instance (browser) or a test double {unlock}
  _stats: null,
  _save: Save,

  /** Tests inject {unlock(slug), save, stats}. Browser play never calls this. */
  _configure(opts) {
    if (opts.tracker) this._tracker = opts.tracker;
    if (opts.save) this._save = opts.save;
    this._stats = opts.stats ? R.normalizeStats(opts.stats) : null;
    return this;
  },

  _ensure() {
    if (!this._stats) this._stats = readStats();
    if (!this._tracker && typeof window !== 'undefined') {
      /* loaded lazily so Node (no window) never touches the DOM module */
      return import('./ffg_achievements.js').then((m) => {
        if (!this._tracker) this._tracker = m.createAchievements({ game: 'ascendant', defs: ACH_DEFS });
      });
    }
    return null;
  },

  _apply(nextStats) {
    this._stats = nextStats;
    writeStats(nextStats);
    const t = this._tracker;
    if (!t) return [];
    const slugs = R.evaluate(nextStats, viewOf(this._save));
    for (const s of slugs) t.unlock(s);
    return slugs;
  },

  _run(update) {
    try {
      const wait = this._ensure();
      const go = () => this._apply(update(this._stats));
      if (wait && typeof wait.then === 'function') { wait.then(go).catch(() => {}); return []; }
      return go();
    } catch (e) { return []; }
  },

  onStageLoaded(stageId, info) {
    info = info || {};
    const rec = this._save.stageIds().indexOf(stageId) !== -1 ? this._save.stageCopy(stageId) : null;
    return this._run((s) => R.noteBest(R.noteCoinTotal(s, stageId, info.coinTotal), stageId, rec && rec.best, info.par));
  },
  onCoin(stageId, total) { return this._run((s) => R.noteCoinTotal(s, stageId, total)); },
  onDeath(cause) { return this._run((s) => R.noteDeath(s, cause)); },
  onClear(summary) { return this._run((s) => R.noteClear(s, summary)); },
};

export default Ach;
