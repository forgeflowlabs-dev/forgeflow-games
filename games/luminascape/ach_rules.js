/**
 * LuminaScape - achievement rules (pure: no DOM, no three.js). index.html calls these through its _ach() helper at the moments the game
 * already has (a brush stroke, a river/road/fence drawn, an event triggered, a world saved ...) and once a second with a snapshot of the
 * world (tick). Each unlock is filed through the achievements api (ffg_achievements.js: local copy + portal report, idempotent).
 */
export const SCULPT_MODES = ["raise", "lower", "flatten", "smooth"];
export const EVENTS = ["tsunami", "volcano", "earthquake", "blizzard"];
export const BIOME_IDS = ["meadow", "highlands", "amazon", "serengeti", "sahara", "alaska"];
export const GOAL = { strokes: 50, ponds: 3, undo: 10, erased: 25, trees: 50, buildings: 25, animals: 40, world: 300, guide10: 10, guide50: 50, nature: 3 };
export const SEASON_ON = 0.85;                       // SEASON.w[i] (eased 0..1 weight) at or above this = that season is showing
export const NIGHT_ELEV = -0.3;                      // sun elevation (sin of the day phase) at or below this = night
export const STORM_ON = 0.6;                         // weather.storm (eased 0..1) at or above this = a real storm
export const ALL = ["first_sculpt", "first_paint", "first_river", "first_road", "first_fence", "first_tree", "first_animal", "first_building",
  "second_thoughts", "ponds_3", "strokes_50", "forest_50", "guide_10", "night", "storm", "named_world", "clean_slate", "metropolis_25",
  "menagerie_40", "guide_50", "seasons_all", "climates_all", "nature_3", "world_300", "guide_all", "apocalypse"];

export function createRules(ach) {
  const seen = (prefix, ids) => ids.filter((id) => ach.get(prefix + id) > 0).length;
  return {
    stroke(mode) {
      if (SCULPT_MODES.includes(mode)) ach.unlock("first_sculpt");
      else if (mode === "paint") ach.unlock("first_paint");
    },
    strokeEnd() { if (ach.bump("strokes") >= GOAL.strokes) ach.unlock("strokes_50"); },
    river() { ach.unlock("first_river"); },
    road() { ach.unlock("first_road"); },
    fence() { ach.unlock("first_fence"); },
    pond() { if (ach.bump("ponds") >= GOAL.ponds) ach.unlock("ponds_3"); },
    named() { ach.unlock("named_world"); },
    undo() { if (ach.bump("undo") >= GOAL.undo) ach.unlock("second_thoughts"); },
    erased(n) { if (n > 0 && ach.bump("erased", n) >= GOAL.erased) ach.unlock("clean_slate"); },
    event(kind) {
      if (!EVENTS.includes(kind)) return;
      ach.setMax("ev_" + kind, 1);
      const n = seen("ev_", EVENTS);
      if (n >= GOAL.nature) ach.unlock("nature_3");
      if (n >= EVENTS.length) ach.unlock("apocalypse");
    },
    // s = { trees, buildings, animals, total, species, speciesTotal, biome, season: [w0..w3], elev, storm }
    tick(s) {
      if (!s) return;
      if (s.trees >= 1) ach.unlock("first_tree");
      if (s.trees >= GOAL.trees) ach.unlock("forest_50");
      if (s.buildings >= 1) ach.unlock("first_building");
      if (s.buildings >= GOAL.buildings) ach.unlock("metropolis_25");
      if (s.animals >= 1) ach.unlock("first_animal");
      if (s.animals >= GOAL.animals) ach.unlock("menagerie_40");
      if (s.total >= GOAL.world) ach.unlock("world_300");
      if (s.species >= GOAL.guide10) ach.unlock("guide_10");
      if (s.species >= GOAL.guide50) ach.unlock("guide_50");
      if (s.speciesTotal > 0 && s.species >= s.speciesTotal) ach.unlock("guide_all");
      if (s.elev <= NIGHT_ELEV) ach.unlock("night");
      if (s.storm >= STORM_ON) ach.unlock("storm");
      if (BIOME_IDS.includes(s.biome)) { ach.setMax("biome_" + s.biome, 1); if (seen("biome_", BIOME_IDS) >= BIOME_IDS.length) ach.unlock("climates_all"); }
      if (Array.isArray(s.season)) {
        for (let i = 0; i < 4; i++) if (s.season[i] >= SEASON_ON) ach.setMax("season_" + i, 1);
        if ([0, 1, 2, 3].every((i) => ach.get("season_" + i) > 0)) ach.unlock("seasons_all");
      }
    },
  };
}
