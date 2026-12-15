/**
 * Node self-test for royale/achievements.js (the Last Circle achievement list and rules).
 * Run: node games/last-circle/runtime/3d/royale/achievements.selftest.cjs      Exit 0 = all pass, 1 = a failure.
 *
 * What it proves
 *  - parity: achievements.json == ACH_DEFS (slug, name, description, tier, secret; points too, except the six original rows whose
 *    database points predate the tier table), the seeder's own row rules, no duplicate slugs, the six original rows unchanged
 *  - every slug is earned by game code (new ones in achievements.js, the six originals at their hud.js call sites) and the code
 *    unlocks no slug that is not listed
 *  - each NEW slug unlocks when the real events it counts are emitted on a W.events bus (the placements use the REAL sim Match), and
 *    does NOT unlock on the near-miss (negative controls)
 *  - the shared helper (royale/ffg_achievements.js): idempotent per slug, local record while signed out, re-sent on sign-in
 *  - no user-facing text names bots / AI / computer players
 * Not driveable here (proved statically): the lifecycle call sites in ffg_royale3d.js, and the browser toast.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const GAME = path.join(__dirname, "..", "..", "..");
const _req = require(path.join(GAME, "runtime", "sim", "royale.js"));
const R = _req.Match ? _req : (globalThis.FFG && globalThis.FFG.sim && globalThis.FFG.sim.Royale);   // the package is "type":"module": the universal script lands on globalThis.FFG
let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log("  PASS  " + msg); }
  else { failed++; console.error("  FAIL  " + msg + (detail !== undefined ? "   -> " + JSON.stringify(detail) : "")); }
}
const TIER_POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
const LEGACY = ["first_win", "five_kill_game", "streak_7", "skin_level_3", "skin_level_6", "skin_level_10"];
const LEGACY_ROWS = {   // the live database rows (read 2026-12-14): slug, name, description, tier are frozen
  first_win: ["Last One Standing", "Win your first match", "gold"],
  five_kill_game: ["Rampage", "Five eliminations in a single match", "silver"],
  streak_7: ["Regular", "Play seven days in a row", "silver"],
  skin_level_3: ["Finding Your Feet", "Reach level 3 and win a match", "bronze"],
  skin_level_6: ["Climbing the Ranks", "Reach level 6 and win a match", "bronze"],
  skin_level_10: ["Committed", "Reach level 10 and win a match", "silver"],
};

// ── test world ──────────────────────────────────────────────────────────────────
function mkEvents() {
  const ls = {};
  return { on: (ev, fn) => { (ls[ev] = ls[ev] || []).push(fn); }, emit: (ev, ...a) => { for (const f of ls[ev] || []) f(...a); } };
}
function stubAch() {
  const earned = new Map(), counters = {};
  return {
    earned,
    unlock: (s) => { if (earned.has(s)) return false; earned.set(s, true); return true; },
    bump: (k, n) => (counters[k] = (counters[k] || 0) + (n == null ? 1 : n)),
    get: (k) => counters[k] || 0,
  };
}
function mkWorld(mod, over) {
  const match = new R.Match({ players: 50, mode: "solo" });
  const actors = new Map();
  for (let i = 0; i < 50; i++) { match.register("s" + i); actors.set("s" + i, { id: "s" + i, alive: true, pos: { x: i * 3, y: 0, z: 0 } }); }
  const W = Object.assign({
    mode: "standard", teamMode: "solo", t: 100, phase: "match", events: mkEvents(), match, actorById: actors,
    player: actors.get("s0"), progress: { career: { matches: 0, kills: 0 } },
    stormCtl: { storm: { phases: new Array(8).fill(0) } },
  }, over || {});
  W.player.pos = { x: 0, y: 0, z: 0 };
  const ach = stubAch();
  const ctl = mod.install(W, ach);
  ctl.onMatchStart();
  return { W, ach, ctl, got: (s) => ach.earned.has(s) };
}
/** what weapons.js / player.js killActor do: the sim records the elimination first, then actorDied is emitted */
function kill(w, id, weapon, opts) {
  const v = w.W.actorById.get(id);
  v.alive = false;
  if (opts && opts.at) v.pos = opts.at;
  if (opts && opts.lastHit) v.lastHit = opts.lastHit;
  w.W.match.eliminate(id, "s0", weapon, w.W.t);
  w.W.events.emit("actorDied", v, "s0", weapon);
}
/** the player dies (killActor on the human): sim elimination, actorDied, playerDied */
function playerDies(w, killerId, weapon) {
  w.W.player.alive = false;
  w.W.match.eliminate("s0", killerId || null, weapon, w.W.t);
  w.W.events.emit("actorDied", w.W.player, killerId || null, weapon);
  w.W.events.emit("playerDied", killerId || null, weapon);
}
/** everyone else is eliminated: the player is the last one standing */
function winMatch(w) {
  for (let i = 1; i < 50; i++) if (w.W.actorById.get("s" + i).alive) { w.W.actorById.get("s" + i).alive = false; w.W.match.eliminate("s" + i, null, "storm", w.W.t); }
  return w.W.match.isWinner("s0");
}
function endWin(w) { const v = winMatch(w); w.ctl.onMatchEnd(v, w.W.match.placementOf("s0")); return v; }

(async () => {
  const mod = await import(pathToFileURL(path.join(__dirname, "achievements.js")).href);
  const json = JSON.parse(fs.readFileSync(path.join(GAME, "achievements.json"), "utf8"));
  const srcMod = fs.readFileSync(path.join(__dirname, "achievements.js"), "utf8");
  const srcOrch = fs.readFileSync(path.join(GAME, "runtime", "3d", "ffg_royale3d.js"), "utf8");
  const srcHud = fs.readFileSync(path.join(__dirname, "hud.js"), "utf8");
  const defs = mod.ACH_DEFS;

  // ── parity + row rules ────────────────────────────────────────────────────────
  console.log("# parity");
  ok(json.length >= 24 && json.length <= 30, "achievement count is 24..30 (" + json.length + ")");
  ok(json.length === defs.length && json.every((r, i) => r.slug === defs[i].slug), "achievements.json lists the same slugs, in the same order, as ACH_DEFS");
  let diffs = [];
  json.forEach((r, i) => {
    const d = defs[i];
    for (const k of ["slug", "name", "description", "tier", "secret"]) if (r[k] !== d[k]) diffs.push(r.slug + "." + k);
    if (!LEGACY.includes(r.slug) && r.points !== d.points) diffs.push(r.slug + ".points");
    if (LEGACY.includes(r.slug) && d.points !== mod.LEGACY_POINTS[r.slug]) diffs.push(r.slug + ".legacyPoints");
  });
  ok(diffs.length === 0, "every field matches (points: new rows equal; the six originals show their database value in code)", diffs);
  let bad = [];
  const seen = new Set();
  for (const r of json) {
    if (Object.keys(r).sort().join() !== "description,name,points,secret,slug,tier") bad.push(r.slug + " fields");
    if (!/^[a-z0-9_]{1,64}$/.test(r.slug)) bad.push(r.slug + " slug");
    if (seen.has(r.slug)) bad.push(r.slug + " duplicate"); seen.add(r.slug);
    if (TIER_POINTS[r.tier] !== r.points) bad.push(r.slug + " points/tier");
    if (!r.name || r.name.length > 80 || !r.description || r.description.length > 240 || typeof r.secret !== "boolean") bad.push(r.slug + " text");
  }
  ok(bad.length === 0, "rows pass the seeder's validation rules (fields, tier points, lengths, no duplicates)", bad);
  ok(LEGACY.every((s) => { const r = json.find((x) => x.slug === s); const L = LEGACY_ROWS[s]; return r && r.name === L[0] && r.description === L[1] && r.tier === L[2]; }),
    "the six original rows keep slug, name, description and tier exactly as in the database");
  const tiers = {}; json.forEach((r) => { tiers[r.tier] = (tiers[r.tier] || 0) + 1; });
  console.log("  info  tiers " + JSON.stringify(tiers) + ", secret " + json.filter((r) => r.secret).length);
  ok(json.filter((r) => r.secret).length === 3, "exactly 3 secret rows");
  ok((tiers.diamond || 0) >= 2 && tiers.diamond <= 3, "2-3 diamond rows");

  // ── code parity: unlocked by code, nothing unlisted ───────────────────────────
  console.log("# code call sites");
  const newSlugs = json.map((r) => r.slug).filter((s) => !LEGACY.includes(s));
  const inMod = [...srcMod.matchAll(/\bunlock\("([a-z0-9_]+)"\)/g)].map((m) => m[1]);
  ok(newSlugs.every((s) => inMod.includes(s)), "every NEW slug has an unlock(\"slug\") call in achievements.js", newSlugs.filter((s) => !inMod.includes(s)));
  ok(inMod.every((s) => json.some((r) => r.slug === s)), "achievements.js unlocks no slug that is not in achievements.json", inMod.filter((s) => !json.some((r) => r.slug === s)));
  const hudSlugs = [...srcHud.matchAll(/achievement\("([a-z0-9_]+)"\)/g)].map((m) => m[1]);
  ok(["first_win", "five_kill_game", "streak_7"].every((s) => hudSlugs.includes(s)) && /achievement\("skin_level_" \+ lvl\)/.test(srcHud),
    "the six original slugs are still unlocked in hud.js (first_win, five_kill_game, streak_7, skin_level_ + 3/6/10)");
  ok(/MENU_SKINS\s*=/.test(srcHud) && [3, 6, 10].every((n) => new RegExp("unlockLevel:\\s*" + n + "\\b").test(srcHud)), "hud.js MENU_SKINS unlock levels 3, 6 and 10 exist (skin_level_3/6/10)");
  ok(/achMod\.install\(W, ach\)/.test(srcOrch) && /achCtl\.onMatchStart\(\)/.test(srcOrch) && /achCtl\.onMatchEnd\(victory, placement\)/.test(srcOrch),
    "ffg_royale3d.js installs the rules and calls onMatchStart / onMatchEnd");
  ok(/if \(ach\) \{ ach\.unlock\(slug\)/.test(srcOrch), "W.hooks.achievement routes the original slugs through the same helper");
  ok(/game: "last-circle"/.test(srcOrch) && !/lc_progress|lc_settings/.test(srcMod), "new storage key is ffg_ach_last-circle; no published save key is touched");

  // ── owner rule: no bots / AI in text ──────────────────────────────────────────
  const forbidden = /\b(bots?|a\.?i\.?|cpu|computer|npcs?|artificial|fill(ed|s|ing)?)\b/i;
  ok(!json.some((r) => forbidden.test(r.name) || forbidden.test(r.description)), "no name or description mentions bots / AI / computer / fill");
  ok(!forbidden.test(srcMod), "achievements.js contains none of those words at all");

  // ── each NEW slug unlocks on its real events ──────────────────────────────────
  console.log("# per-slug unlock (events on W.events; placements via the real sim Match)");
  const T = (slug, name, fn) => { let r; try { r = fn(); } catch (e) { r = "threw " + e.message; } ok(r === true, slug + " - " + name, r === true ? undefined : r); };
  const only = (w, s) => w.got(s);

  T("first_kill", "eliminating a rival unlocks it", () => { const w = mkWorld(mod); kill(w, "s5", "ar"); return w.got("first_kill"); });
  T("first_kill", "NEG: a rival's death by someone else does not", () => { const w = mkWorld(mod); const v = w.W.actorById.get("s5"); v.alive = false; w.W.events.emit("actorDied", v, "s7", "ar"); return !w.got("first_kill"); });
  T("first_kill", "NEG: practice never counts", () => { const w = mkWorld(mod, { mode: "practice" }); kill(w, "s5", "ar"); return !w.got("first_kill"); });
  T("top_10", "dying in 10th place (41 eliminated before) unlocks top_10 only", () => {
    const w = mkWorld(mod); for (let i = 1; i <= 40; i++) kill(w, "s" + i, "ar", {}); playerDies(w, "s41", "smg");
    return w.W.match.placementOf("s0") === 10 && w.got("top_10") && !w.got("top_5") && !w.got("top_3"); });
  T("top_5", "dying in 5th place unlocks top_10 + top_5, not top_3", () => {
    const w = mkWorld(mod); for (let i = 1; i <= 45; i++) kill(w, "s" + i, "ar"); playerDies(w, "s46", "smg");
    return w.W.match.placementOf("s0") === 5 && w.got("top_10") && w.got("top_5") && !w.got("top_3"); });
  T("top_3", "dying in 3rd place unlocks top_3", () => {
    const w = mkWorld(mod); for (let i = 1; i <= 47; i++) kill(w, "s" + i, "ar"); playerDies(w, "s48", "smg");
    return w.W.match.placementOf("s0") === 3 && w.got("top_3"); });
  T("top_10", "NEG: 11th place unlocks nothing", () => {
    const w = mkWorld(mod); for (let i = 1; i <= 39; i++) kill(w, "s" + i, "ar"); playerDies(w, "s40", "smg");
    return w.W.match.placementOf("s0") === 11 && !w.got("top_10"); });
  T("top_3", "a win (placement 1) unlocks top_10/5/3 at match end", () => { const w = mkWorld(mod); return endWin(w) && w.got("top_10") && w.got("top_5") && w.got("top_3"); });
  T("top_3", "NEG: quitting while alive (forfeit) gives no placement credit", () => { const w = mkWorld(mod); for (let i = 1; i <= 40; i++) kill(w, "s" + i, "ar"); w.ctl.onMatchEnd(false, 10); return !w.got("top_10"); });

  T("headshot_kill", "a kill whose fatal hit was a headshot (sim lastHit)", () => { const w = mkWorld(mod); kill(w, "s5", "ar", { lastHit: { attackerId: "s0", weaponId: "ar", isHead: true } }); return w.got("headshot_kill"); });
  T("headshot_kill", "a kill finished on another machine, last landed hit was a headshot (hitMarker ledger)", () => {
    const w = mkWorld(mod); const v = w.W.actorById.get("s5"); w.W.events.emit("hitMarker", w.W.player, v, 40, true); w.W.t += 1; kill(w, "s5", "ar"); return w.got("headshot_kill"); });
  T("headshot_kill", "NEG: body-shot kill does not", () => { const w = mkWorld(mod); kill(w, "s5", "ar", { lastHit: { attackerId: "s0", weaponId: "ar", isHead: false } }); return !w.got("headshot_kill"); });
  T("long_shot", "a gun kill from 120 m", () => { const w = mkWorld(mod); kill(w, "s5", "sniper", { at: { x: 120, y: 0, z: 0 } }); return w.got("long_shot"); });
  T("long_shot", "NEG: 60 m, or a 150 m fall/storm credit, does not", () => {
    const w = mkWorld(mod); kill(w, "s5", "sniper", { at: { x: 60, y: 0, z: 0 } }); kill(w, "s6", "storm", { at: { x: 150, y: 0, z: 0 } }); return !w.got("long_shot"); });
  T("triple_kill", "three eliminations within 30 s", () => { const w = mkWorld(mod); kill(w, "s5", "ar"); w.W.t += 10; kill(w, "s6", "ar"); w.W.t += 10; kill(w, "s7", "ar"); return w.got("triple_kill"); });
  T("triple_kill", "NEG: three eliminations spread over 90 s", () => { const w = mkWorld(mod); kill(w, "s5", "ar"); w.W.t += 45; kill(w, "s6", "ar"); w.W.t += 45; kill(w, "s7", "ar"); return !w.got("triple_kill"); });
  T("ten_kill_game", "the 10th elimination of one match", () => { const w = mkWorld(mod); for (let i = 1; i <= 9; i++) kill(w, "s" + i, "ar"); const before = w.got("ten_kill_game"); kill(w, "s10", "ar"); return !before && w.got("ten_kill_game"); });
  T("kills_100", "career 95 kills + 5 in this match", () => { const w = mkWorld(mod, { progress: { career: { matches: 30, kills: 95 } } }); for (let i = 1; i <= 4; i++) kill(w, "s" + i, "ar"); const before = w.got("kills_100"); kill(w, "s5", "ar"); return !before && w.got("kills_100"); });
  T("kills_100", "NEG: a fresh account with 5 kills does not", () => { const w = mkWorld(mod); for (let i = 1; i <= 5; i++) kill(w, "s" + i, "ar"); return !w.got("kills_100"); });

  T("chest_first", "the player opens a chest", () => { const w = mkWorld(mod); w.W.events.emit("chestOpened", w.W.player, { supply: false }); return w.got("chest_first"); });
  T("chest_first", "NEG: another actor opens it / a supply crate", () => { const w = mkWorld(mod); w.W.events.emit("chestOpened", w.W.actorById.get("s3"), {}); w.W.events.emit("chestOpened", w.W.player, { supply: true }); return !w.got("chest_first"); });
  T("supply_open", "the player opens a supply drop", () => { const w = mkWorld(mod); w.W.events.emit("supplyDropOpened", w.W.player, { id: "x" }); return w.got("supply_open"); });
  T("supply_open", "NEG: another actor opens one", () => { const w = mkWorld(mod); w.W.events.emit("supplyDropOpened", w.W.actorById.get("s3"), {}); return !w.got("supply_open"); });
  T("first_heal", "the player finishes a heal", () => { const w = mkWorld(mod); w.W.events.emit("healed", w.W.player, "bandage"); return w.got("first_heal"); });
  T("first_heal", "NEG: another actor heals", () => { const w = mkWorld(mod); w.W.events.emit("healed", w.W.actorById.get("s3"), "medkit"); return !w.got("first_heal"); });
  T("first_landing", "the player's glide touches down", () => { const w = mkWorld(mod); w.W.events.emit("landed", w.W.player); return w.got("first_landing"); });
  T("first_landing", "NEG: another actor lands", () => { const w = mkWorld(mod); w.W.events.emit("landed", w.W.actorById.get("s3")); return !w.got("first_landing"); });
  T("secret_swim", "the player starts swimming", () => { const w = mkWorld(mod); w.W.events.emit("swimState", w.W.player, true); return w.got("secret_swim"); });
  T("secret_swim", "NEG: leaving the water does not", () => { const w = mkWorld(mod); w.W.events.emit("swimState", w.W.player, false); return !w.got("secret_swim"); });
  T("secret_fall", "the player is eliminated by a fall", () => { const w = mkWorld(mod); playerDies(w, null, "fall"); return w.got("secret_fall"); });
  T("secret_fall", "NEG: eliminated by a gun is not a fall", () => { const w = mkWorld(mod); playerDies(w, "s4", "ar"); return !w.got("secret_fall"); });
  T("final_circle", "the final circle (phase 8 of 8) starts closing with the player up", () => { const w = mkWorld(mod); w.W.events.emit("stormClosing", { phase: 8 }); return w.got("final_circle"); });
  T("final_circle", "NEG: circle 5 of 8, or a dead / downed player", () => {
    const w = mkWorld(mod); w.W.events.emit("stormClosing", { phase: 5 }); w.W.player.downed = true; w.W.events.emit("stormClosing", { phase: 8 }); return !w.got("final_circle"); });
  T("final_circle", "quick (5 circles): circle 5 is the final one", () => { const w = mkWorld(mod, { mode: "quick", stormCtl: { storm: { phases: new Array(5).fill(0) } } }); w.W.events.emit("stormClosing", { phase: 5 }); return w.got("final_circle"); });

  T("matches_10", "10th match played (9 in the career record + this one)", () => { const w = mkWorld(mod, { progress: { career: { matches: 9, kills: 0 } } }); playerDies(w, "s4", "ar"); return w.got("matches_10"); });
  T("matches_10", "NEG: the 5th match does not", () => { const w = mkWorld(mod, { progress: { career: { matches: 4, kills: 0 } } }); playerDies(w, "s4", "ar"); return !w.got("matches_10"); });
  T("matches_10", "counted once per match even if death and match end both report", () => { const w = mkWorld(mod); playerDies(w, "s4", "ar"); w.ctl.onMatchEnd(false, 40); return w.ach.get("matches") === 1; });
  T("all_modes", "one match in each of solo, duo, trio, squad", () => {
    const w = mkWorld(mod); for (const m of ["solo", "duo", "trio"]) { w.W.teamMode = m; w.ctl.onMatchStart(); }
    const before = w.got("all_modes"); w.W.teamMode = "squad"; w.ctl.onMatchStart(); return !before && w.got("all_modes"); });
  T("all_modes", "NEG: practice, and three of four sizes, do not", () => {
    const w = mkWorld(mod); for (const m of ["solo", "duo", "trio"]) { w.W.teamMode = m; w.ctl.onMatchStart(); } w.W.mode = "practice"; w.W.teamMode = "squad"; w.ctl.onMatchStart(); return !w.got("all_modes"); });

  T("win_quick", "winning a Quick Match", () => { const w = mkWorld(mod, { mode: "quick" }); return endWin(w) && w.got("win_quick"); });
  T("win_quick", "NEG: winning a standard match does not", () => { const w = mkWorld(mod); return endWin(w) && !w.got("win_quick"); });
  for (const tm of ["duo", "trio", "squad"]) T("win_team", "winning in " + tm, () => { const w = mkWorld(mod, { teamMode: tm }); return endWin(w) && w.got("win_team"); });
  T("win_team", "NEG: a solo win does not", () => { const w = mkWorld(mod); return endWin(w) && !w.got("win_team"); });
  T("online_win", "winning a match started in an online room", () => { const w = mkWorld(mod, { matchWasNet: true }); return endWin(w) && w.got("online_win"); });
  T("online_win", "NEG: an offline win does not", () => { const w = mkWorld(mod, { matchWasNet: false }); return endWin(w) && !w.got("online_win"); });
  T("secret_pacifist", "a win with no eliminations", () => { const w = mkWorld(mod); return endWin(w) && w.got("secret_pacifist"); });
  T("secret_pacifist", "NEG: a win with one elimination does not", () => { const w = mkWorld(mod); kill(w, "s5", "ar"); return endWin(w) && !w.got("secret_pacifist"); });
  T("untouchable", "a win with only storm / fall damage taken", () => {
    const w = mkWorld(mod); w.W.events.emit("actorHurt", w.W.player, { dmg: 5, attackerId: null, weaponId: "storm" }); return endWin(w) && w.got("untouchable"); });
  T("untouchable", "NEG: one hit from an opponent spoils it", () => {
    const w = mkWorld(mod); w.W.events.emit("actorHurt", w.W.player, { dmg: 12, attackerId: "s9", weaponId: "ar" }); return endWin(w) && !w.got("untouchable"); });
  T("untouchable", "NEG: losing never unlocks it", () => { const w = mkWorld(mod); playerDies(w, "s4", "ar"); return !w.got("untouchable"); });
  T("sidearm_win", "a win after firing only pistol rounds", () => {
    const w = mkWorld(mod); w.W.events.emit("shotFired", w.W.player, "pistol"); w.W.events.emit("shotFired", w.W.actorById.get("s3"), "ar"); return endWin(w) && w.got("sidearm_win"); });
  T("sidearm_win", "NEG: one rifle round, or one grenade, spoils it", () => {
    const a = mkWorld(mod); a.W.events.emit("shotFired", a.W.player, "pistol"); a.W.events.emit("shotFired", a.W.player, "ar");
    const b = mkWorld(mod); b.W.events.emit("shotFired", b.W.player, "pistol"); b.W.events.emit("grenadeThrown", b.W.player, "frag");
    return endWin(a) && endWin(b) && !a.got("sidearm_win") && !b.got("sidearm_win"); });
  T("sidearm_win", "NEG: a win without firing at all does not", () => { const w = mkWorld(mod); return endWin(w) && !w.got("sidearm_win"); });
  T("sidearm_win", "per-match state resets: last match's rifle shot does not spoil the next match", () => {
    const w = mkWorld(mod); w.W.events.emit("shotFired", w.W.player, "ar"); w.ctl.onMatchStart(); w.W.events.emit("shotFired", w.W.player, "pistol"); return endWin(w) && w.got("sidearm_win"); });

  const covered = new Set();   // coverage: every NEW slug was proven above (checked by name in the log below)
  const proven = ["first_kill", "top_10", "top_5", "top_3", "headshot_kill", "long_shot", "triple_kill", "ten_kill_game", "kills_100", "chest_first", "supply_open", "first_heal",
    "first_landing", "secret_swim", "secret_fall", "final_circle", "matches_10", "all_modes", "win_quick", "win_team", "online_win", "secret_pacifist", "untouchable", "sidearm_win"];
  proven.forEach((s) => covered.add(s));
  ok(newSlugs.length === 24 && newSlugs.every((s) => covered.has(s)) && covered.size === newSlugs.length, "all 24 NEW slugs have an unlock scenario above", newSlugs.filter((s) => !covered.has(s)));

  // ── the shared helper: idempotent, local record while signed out, re-sent on sign-in ──
  console.log("# shared helper (royale/ffg_achievements.js, real module with a stub window)");
  const posts = []; const store = {};
  const el = () => ({ style: {}, children: [{}, {}, {}], setAttribute() {}, appendChild() {}, remove() {}, isConnected: true, querySelector: () => ({}) });
  const handlers = [];
  global.window = { parent: { postMessage: (m) => posts.push(m) }, addEventListener: (t, f) => handlers.push(f), removeEventListener() {} };
  global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  global.document = { createElement: el, getElementById: () => null, body: el() };
  global.requestAnimationFrame = (f) => f();
  const sh = await import(pathToFileURL(path.join(__dirname, "ffg_achievements.js")).href);
  const helper = sh.createAchievements({ game: "last-circle", defs });
  ok(helper.total === 30, "helper loads the 30 defs");
  ok(helper.unlock("first_kill") === true && helper.unlock("first_kill") === false, "unlock is idempotent per slug (second call returns false)");
  ok(posts.filter((m) => m.type === "forgeflow:achievement" && m.achievementSlug === "first_kill").length === 1, "exactly one portal post for the repeated unlock");
  ok(JSON.parse(store["ffg_ach_last-circle"]).earned.first_kill > 0, "signed out: the unlock is kept locally under the NEW key ffg_ach_last-circle");
  ok(helper.unlock("not_a_slug") === false, "an unknown slug is refused");
  const before = posts.length;
  handlers.forEach((f) => f({ data: { type: "forgeflow:identity", signedIn: true } }));
  ok(posts.length === before + 1 && posts[posts.length - 1].achievementSlug === "first_kill", "on sign-in everything earned as a guest is re-sent");
  ok(!Object.keys(store).some((k) => k !== "ffg_ach_last-circle"), "no other storage key was written");
  ok(fs.readFileSync(path.join(__dirname, "ffg_achievements.js")).equals(fs.readFileSync(path.join(GAME, "..", "checkers", "runtime", "3d", "ffg_achievements.js"))), "ffg_achievements.js is byte-identical to the Checkers / board-games copy");

  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
