/**
 * Ember Sanctum - portal achievements.  games/ember-sanctum/achievements.json is the SAME list (plus points + secret for the seeder);
 * ember_achievements.test.mjs fails if they differ.  Tier -> XP: 5 / 15 / 30 / 60 (bronze/silver/gold/diamond).
 *
 * The shipped game is a built bundle (source: F:\GrokUI\projects\default, outside this repo), so nothing in the bundle is edited.
 * This module attaches to the running game (window.__emberSanctum) and wraps a few of its own methods:
 *   - the game's own local achievements (meta.achievements, 20 of them) are mirrored 1:1 - the slug IS the game's own id; the game
 *     already shows its own toast for those, so they are filed quietly;
 *   - six more are detected from game events the bundle already has (see attach()).
 * Filing: ffg_achievements.js posts {type:"forgeflow:achievement", achievementSlug} to the portal (signed-in players only, idempotent),
 * keeps a local copy for guests under localStorage "ffg_ach_ember-sanctum" and re-sends it when the player signs in.
 * Nothing the game saves is renamed or changed.
 */
import { createAchievements } from "./ffg_achievements.js";

export const ACH_DEFS = [
 {
  "slug": "first_blood",
  "name": "First Spark",
  "description": "Defeat your first foe.",
  "tier": "bronze"
 },
 {
  "slug": "hundred",
  "name": "Kindling",
  "description": "Defeat 100 foes in total.",
  "tier": "bronze"
 },
 {
  "slug": "relic5",
  "name": "Collector",
  "description": "Hold 5 relics at once.",
  "tier": "bronze"
 },
 {
  "slug": "legend",
  "name": "Touched by Legend",
  "description": "Take a Legendary relic.",
  "tier": "bronze"
 },
 {
  "slug": "daily",
  "name": "Dawn Challenger",
  "description": "Complete a Daily Challenge level.",
  "tier": "bronze"
 },
 {
  "slug": "dodge50",
  "name": "Slippery",
  "description": "Dodge 50 times in one run.",
  "tier": "bronze"
 },
 {
  "slug": "runs_25",
  "name": "Regular",
  "description": "Start 25 runs.",
  "tier": "bronze"
 },
 {
  "slug": "duelist",
  "name": "Duelist",
  "description": "Win a Duel of Champions.",
  "tier": "bronze"
 },
 {
  "slug": "relic10",
  "name": "Hoarder",
  "description": "Hold 10 relics at once.",
  "tier": "silver"
 },
 {
  "slug": "elite5",
  "name": "Elite Hunter",
  "description": "Slay 5 elite foes in one run.",
  "tier": "silver"
 },
 {
  "slug": "boss_any",
  "name": "Warden Slayer",
  "description": "Defeat any Realm Warden.",
  "tier": "silver"
 },
 {
  "slug": "combo4",
  "name": "Full Blaze",
  "description": "Reach the maximum x4.0 combo.",
  "tier": "silver"
 },
 {
  "slug": "heat3",
  "name": "Oathbound",
  "description": "Clear a level on Heat 3 or higher.",
  "tier": "silver"
 },
 {
  "slug": "mastery5",
  "name": "Seasoned",
  "description": "Reach Mastery 5 with any class.",
  "tier": "silver"
 },
 {
  "slug": "rush_win",
  "name": "Rush Champion",
  "description": "Win an Ember Rush score race.",
  "tier": "silver"
 },
 {
  "slug": "last_win",
  "name": "Last One Standing",
  "description": "Win a Last Sanctum match.",
  "tier": "silver"
 },
 {
  "slug": "flawless",
  "name": "Untouched",
  "description": "Clear a level without taking damage.",
  "tier": "silver"
 },
 {
  "slug": "reborn",
  "name": "Back From the Ashes",
  "description": "Rise again after a fatal blow.",
  "tier": "silver"
 },
 {
  "slug": "thousand",
  "name": "Wildfire",
  "description": "Defeat 1,000 foes in total.",
  "tier": "gold"
 },
 {
  "slug": "heat5",
  "name": "Ashen Oath",
  "description": "Clear a level on Heat 5.",
  "tier": "gold"
 },
 {
  "slug": "daily7",
  "name": "Weekly Ritual",
  "description": "Complete 7 Daily Challenges.",
  "tier": "gold"
 },
 {
  "slug": "mastery10",
  "name": "Grandmaster",
  "description": "Reach Mastery 10 with any class.",
  "tier": "gold"
 },
 {
  "slug": "online",
  "name": "Rival Online",
  "description": "Win an online duel.",
  "tier": "gold"
 },
 {
  "slug": "class_trio",
  "name": "Three Banners",
  "description": "Defeat a Realm Warden with each of the three champions.",
  "tier": "gold"
 },
 {
  "slug": "boss_all",
  "name": "Sanctum Sealed",
  "description": "Defeat all five Wardens.",
  "tier": "diamond"
 },
 {
  "slug": "ashen_sovereign",
  "name": "Ashen Sovereign",
  "description": "Defeat a Realm Warden on Heat 5.",
  "tier": "diamond"
 }
];

/** The game's own achievement ids (rogue.js ACHIEVEMENTS) - same string is the portal slug. */
export const NATIVE_IDS = ["first_blood", "hundred", "thousand", "combo4", "relic5", "relic10", "legend", "elite5", "boss_any", "boss_all",
  "flawless", "heat3", "heat5", "daily", "daily7", "mastery5", "mastery10", "duelist", "online", "dodge50"];
export const CLASS_IDS = ["warrior", "mage", "rogue"];
export const RUNS_GOAL = 25;
export const MAX_HEAT = 5;

/** Wrap game[name]; `after(result, args, ctx)` runs after the original, `before(args)` returns ctx captured first. Never breaks the game. */
function wrap(obj, name, before, after) {
  const orig = obj && obj[name];
  if (typeof orig !== "function") return false;
  obj[name] = function () {
    let ctx;
    try { ctx = before ? before.call(this, arguments) : undefined; } catch (e) { /* never break the game */ }
    const res = orig.apply(this, arguments);
    try { after.call(this, res, arguments, ctx); } catch (e) { try { console.warn("[ember-ach]", name, e); } catch (_) { /* */ } }
    return res;
  };
  return true;
}

/** Attach to a running EmberSanctumGame. Returns the achievements api (unlock/has/list/...). */
export function attach(game, ach) {
  const quiet = (slug) => ach.unlock(slug, true);       // the game shows its own toast for its own achievements
  const loud = (slug) => ach.unlock(slug, false);       // the new ones get the portal-style toast

  // 1. the game's own achievements -> same slug (the game calls ui2.achievementToast(def) at the moment of unlock)
  wrap(game.ui2, "achievementToast", null, function (res, args) {
    const a = args[0];
    if (a && NATIVE_IDS.includes(a.id)) quiet(a.id);
  });

  // 2. Warden defeated (realm run won) with each champion / on max Heat
  wrap(game, "_endRun", function (args) { return { pvp: !!game.pvp, classId: game.classId, heat: game.heat | 0 }; }, function (res, args, ctx) {
    if (!ctx || ctx.pvp || args[0] !== true) return;
    if (CLASS_IDS.includes(ctx.classId)) {
      ach.bump("warden_" + ctx.classId, 1);
      if (CLASS_IDS.every((c) => ach.get("warden_" + c) > 0)) loud("class_trio");
    }
    if (ctx.heat >= MAX_HEAT) loud("ashen_sovereign");
  });

  // 3. PVP match finished: Ember Rush / Last Sanctum won (Duel is the game's own "duelist" / "online")
  wrap(game, "_endPvp", function () { const p = game.pvp; return p && !p.over ? { p, mode: p.mode } : null; }, function (res, args, ctx) {
    if (!ctx || !ctx.p.over || args[0] !== true) return;
    if (ctx.mode === "rush") loud("rush_win");
    else if (ctx.mode === "last") loud("last_win");
  });

  // 4. the Heart of the Sanctum revive actually fired
  wrap(game, "_rlTryRevive", null, function (res) { if (res === true) loud("reborn"); });

  // 5. play count: every run start is counted by the game itself in meta.runsStarted
  const runsCheck = () => { if (((game.meta && game.meta.runsStarted) | 0) >= RUNS_GOAL) loud("runs_25"); };
  wrap(game, "_rlStartRun", null, runsCheck);

  // 6. credit what an existing save already earned (quietly): the game's own list, and the run counter
  const earned = (game.meta && game.meta.achievements) || {};
  for (const id of NATIVE_IDS) if (earned[id]) quiet(id);
  if (((game.meta && game.meta.runsStarted) | 0) >= RUNS_GOAL) quiet("runs_25");
  return ach;
}

/** Browser boot: wait for the bundle to create the game, then attach once. */
export function boot() {
  const ach = createAchievements({ game: "ember-sanctum", defs: ACH_DEFS });
  window.__emberAch = ach;
  let tries = 0;
  const t = setInterval(() => {
    const g = window.__emberSanctum;
    if (g && g.ui2 && g.meta) { clearInterval(t); try { attach(g, ach); } catch (e) { console.warn("[ember-ach] attach failed", e); } }
    else if (++tries > 240) clearInterval(t);          // give up after ~2 minutes
  }, 500);
}

if (typeof window !== "undefined" && typeof document !== "undefined" && !window.__EMBER_ACH_TEST__) boot();
