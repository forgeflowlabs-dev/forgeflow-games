// Persistence: new keys (vs2_*) + the OLD published keys, which are still read and kept in sync.
// `storage` is any object with getItem/setItem (localStorage or a test fake).
import { KEYS, SHIPS, PALETTES, TRAILS } from "./data.js";

export const MAX_LEVEL = 40;
export const xpToNext = (level) => 300 + 120 * (level - 1);
export function levelFromXp(xp) {
  let lvl = 1, left = Math.max(0, xp | 0);
  while (lvl < MAX_LEVEL && left >= xpToNext(lvl)) { left -= xpToNext(lvl); lvl++; }
  return { level: lvl, into: left, need: lvl >= MAX_LEVEL ? 0 : xpToNext(lvl) };
}

export function blankSave() {
  return {
    v: 2, xp: 0, created: 0,
    bests: {},                       // "survival:normal" -> {score,wave,time}
    board: {},                       // local top-10 per "mode:difficulty" (daily: "daily:YYYY-MM-DD")
    daily: {},                       // "2026-12-07" -> {score,wave,time,ship}
    stats: { runs: 0, kills: 0, playtime: 0, bossKills: 0, maxWave: 1, maxMult: 1, bombs: 0, deaths: 0, geoms: 0, pinwheels: 0, bestScore: 0, bossRushClears: 0, dailyPlays: 0 },
    unlocked: { ships: ["delta"], palettes: ["neon"], trails: ["ion"] },
    sel: { ship: "delta", palette: "neon", trail: "ion", mode: "survival", difficulty: "normal" },
    tutorialDone: false, seenHowTo: false, legacy: null,
  };
}

function readInt(storage, key) { try { const n = parseInt(storage.getItem(key), 10); return Number.isFinite(n) && n > 0 ? n : 0; } catch (e) { return 0; } }

/** Load (and migrate from the OLD plain-integer keys when no vs2_save exists). */
export function loadSave(storage) {
  let raw = null;
  try { raw = JSON.parse(storage.getItem(KEYS.save) || "null"); } catch (e) { raw = null; }
  const oldHigh = readInt(storage, KEYS.oldHigh), oldWave = readInt(storage, KEYS.oldMaxWave);
  let migrated = false;
  let save = blankSave();
  if (raw && typeof raw === "object" && raw.v === 2) {
    save = mergeDeep(blankSave(), raw);
  } else if (oldHigh || oldWave) {
    migrated = true;
    save.legacy = { high: oldHigh, maxWave: oldWave };
    if (oldHigh) save.bests["survival:normal"] = { score: oldHigh, wave: Math.max(1, oldWave), time: 0, legacy: true };
    save.stats.bestScore = oldHigh;
    save.stats.maxWave = Math.max(1, oldWave);
    save.xp = Math.min(2400, Math.floor(oldHigh / 200) + oldWave * 60);   // veteran bonus
    save.tutorialDone = true;                                              // not a new player
  }
  // a published high score recorded by an older build that the new save does not know yet
  if (!migrated && raw) {
    if (oldHigh > (save.stats.bestScore || 0) && !save.bests["survival:normal"]) { save.bests["survival:normal"] = { score: oldHigh, wave: Math.max(1, oldWave), time: 0, legacy: true }; }
    if (oldWave > save.stats.maxWave) save.stats.maxWave = oldWave;
  }
  checkUnlocks(save);
  if (migrated) persist(storage, save);
  return { save, migrated };
}

function mergeDeep(base, src) {
  for (const k of Object.keys(src)) {
    if (src[k] && typeof src[k] === "object" && !Array.isArray(src[k]) && base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) mergeDeep(base[k], src[k]);
    else base[k] = src[k];
  }
  return base;
}

export function bestSurvivalScore(save) {
  let b = 0;
  for (const k of Object.keys(save.bests)) if (k.startsWith("survival:") && !k.endsWith(":easy")) b = Math.max(b, save.bests[k].score || 0);
  return Math.max(b, save.legacy ? save.legacy.high || 0 : 0);
}

export function persist(storage, save) {
  try {
    storage.setItem(KEYS.save, JSON.stringify(save));
    // keep the published keys in sync (they only ever go up)
    const high = bestSurvivalScore(save);
    if (high > readInt(storage, KEYS.oldHigh)) storage.setItem(KEYS.oldHigh, String(high));
    if (save.stats.maxWave > readInt(storage, KEYS.oldMaxWave)) storage.setItem(KEYS.oldMaxWave, String(save.stats.maxWave));
    return true;
  } catch (e) { return false; }
}

export function checkUnlocks(save) {
  const lvl = levelFromXp(save.xp).level, out = [];
  for (const s of SHIPS) {
    if (save.unlocked.ships.includes(s.id)) continue;
    const u = s.unlock || {};
    if ((u.level && lvl >= u.level) || (u.orWave && save.stats.maxWave >= u.orWave)) { save.unlocked.ships.push(s.id); out.push({ kind: "ship", id: s.id, name: s.name }); }
  }
  for (const p of PALETTES) if (lvl >= p.level && !save.unlocked.palettes.includes(p.id)) { save.unlocked.palettes.push(p.id); out.push({ kind: "palette", id: p.id, name: p.name }); }
  for (const t of TRAILS) if (lvl >= t.level && !save.unlocked.trails.includes(t.id)) { save.unlocked.trails.push(t.id); out.push({ kind: "trail", id: t.id, name: t.name }); }
  return out;
}

/** XP for a finished run. */
export function runXp(r) {
  const base = r.score / 250 + r.wave * 25 + r.kills * 0.6 + (r.bosses || 0) * 150 + Math.min(600, (r.time || 0) * 0.5);
  return Math.max(10, Math.floor(base * (r.mode === "daily" ? 1.25 : 1)));
}

/** Fold a finished run into the save. run: {mode,difficulty,ship,score,wave,time,kills,bosses,maxMult,bombs,geoms,pinwheels,dailyKey,won}
 *  Returns {newBest, xpGain, levelBefore, levelAfter, unlocks}. */
export function applyRun(save, run) {
  const before = levelFromXp(save.xp).level;
  const key = run.mode + ":" + run.difficulty;
  let newBest = false, rank = 0;
  if (run.mode === "tutorial") { save.tutorialDone = true; return { newBest: false, xpGain: 0, levelBefore: before, levelAfter: before, unlocks: [] }; }
  if (run.mode === "daily") {
    const cur = save.daily[run.dailyKey];
    if (!cur || run.score > cur.score) { save.daily[run.dailyKey] = { score: run.score, wave: run.wave, time: run.time, ship: run.ship }; newBest = true; }
    const keys = Object.keys(save.daily).sort();
    while (keys.length > 30) delete save.daily[keys.shift()];
    save.stats.dailyPlays++;
  } else {
    const cur = save.bests[key];
    const better = run.mode === "bossrush" ? (!cur || run.score > cur.score) : (!cur || run.score > cur.score);
    if (better) { save.bests[key] = { score: run.score, wave: run.wave, time: run.time, won: !!run.won }; newBest = true; }
  }
  if (run.mode !== "tutorial" && run.score > 0) {
    const bk = run.mode === "daily" ? "daily:" + run.dailyKey : key;
    const arr = save.board[bk] || (save.board[bk] = []);
    arr.push({ score: run.score, wave: run.wave, time: Math.floor(run.time || 0), ship: run.ship, ts: run.ts || 0 });
    arr.sort((a, b) => b.score - a.score); if (arr.length > 10) arr.length = 10;
    rank = arr.findIndex((x) => x.score === run.score && x.ts === (run.ts || 0)) + 1;
    const dk = Object.keys(save.board).filter((k) => k.startsWith("daily:")).sort(); while (dk.length > 14) delete save.board[dk.shift()];
  }
  const s = save.stats;
  s.runs++; s.kills += run.kills || 0; s.playtime += run.time || 0; s.bossKills += run.bosses || 0; s.deaths += run.deaths || 0;
  s.bombs += run.bombs || 0; s.geoms += run.geoms || 0; s.pinwheels += run.pinwheels || 0;
  s.bestScore = Math.max(s.bestScore, run.score); s.maxMult = Math.max(s.maxMult, run.maxMult || 1);
  if (run.mode === "survival" || run.mode === "daily") s.maxWave = Math.max(s.maxWave, run.wave);
  if (run.mode === "bossrush" && run.won) s.bossRushClears++;
  const xpGain = runXp(run);
  save.xp += xpGain;
  const unlocks = checkUnlocks(save);
  return { newBest, rank, xpGain, levelBefore: before, levelAfter: levelFromXp(save.xp).level, unlocks };
}

export const DEFAULT_SETTINGS = {
  master: 0.8, music: 0.7, sfx: 0.9,
  quality: "auto",          // auto | high | medium | low
  bloom: true, aberration: true, scanlines: true, vignette: true,
  shake: 1,                 // 0..1
  zoom: 1,                  // camera zoom-out multiplier 0.85..2.2 (wheel, [ ] keys, pinch, or Settings)
  reduceMotion: false, flashSafe: false,
  colorblind: "off",        // off | deut | trit | hc
  aimAssist: -1,            // -1 = automatic (on for touch / gamepad), else 0..1
  deadzone: 0.15, leftHanded: false, showFps: false, popups: true, hints: true,
};
export function loadSettings(storage) {
  let o = {};
  try { o = JSON.parse(storage.getItem(KEYS.settings) || "{}") || {}; } catch (e) { o = {}; }
  return Object.assign({}, DEFAULT_SETTINGS, o);
}
export function saveSettings(storage, s) { try { storage.setItem(KEYS.settings, JSON.stringify(s)); } catch (e) { /* private mode */ } }
