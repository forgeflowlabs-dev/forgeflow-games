/**
 * Pirate's Cove - achievement rules (pure: no DOM, no three.js). ffg_openseas3d.js (and covenet.js for the Cove Arena) call these at the
 * moments the game already has; each unlock is filed through the achievements api (runtime/3d/ffg_achievements.js: local copy + portal
 * report for signed-in players, idempotent). Cumulative goals (ships sunk, islands plundered) live in that api's own counters.
 *
 *   sunk(info)               a ship went down to the player        info = { boss, level, hostile, rammed, squall, night }
 *   landed()                 the player went ashore
 *   foe()                    a pirate ashore went down (not a Dread Captain)
 *   landBoss(night)          a Dread Captain went down
 *   chest()                  a treasure chest was opened
 *   plundered(idx, all)      island idx has no live pirates and no unopened chest; all = indexes of every island
 *   bought(kind)             'hull' | 'cannon' | 'rigging' | 'crew' | 'repair' | 'map' bought at Tortuga
 *   dug()                    the treasure-map hoard was dug up
 *   weapon(w)                the ashore weapon was switched to 'flintlock' | 'cutlass'
 *   charged()                a charged attack was unleashed ashore
 *   playerSunk()             the player's ship was sunk (sandbox, not the arena)
 *   arenaWin()               the player won a Cove Arena match
 *   tick(s)                  a few times a second; s = { level, gold }
 */
export const HARD_LEVEL = 5;                       // ships of level 5-7 show as "Hard" (red) - diffOf() in ffg_openseas3d.js
export const GOAL = { sink10: 10, sink50: 50, isle3: 3, isle10: 10, gold: 1000, lv3: 3, lv5: 5, lv8: 8 };
export const ALL = ["first_sink", "first_landing", "first_pirate", "first_chest", "first_upgrade", "first_crew", "flintlock", "charged", "level_3",
  "ram_sink", "sink_10", "level_5", "isle_3", "map_dug", "squall", "gold_1000", "sunk", "sink_50", "level_8", "hard_sink", "captain", "isle_10",
  "arena_win", "rammed_boss", "dreadmaw", "isle_all"];

export function createRules(ach) {
  return {
    sunk(i) {
      i = i || {};
      ach.unlock("first_sink");
      if (i.boss) {
        ach.unlock("dreadmaw");
        if (i.rammed) ach.unlock("rammed_boss");
        return;                                    // the Dreadmaw is not one of the ordinary ships
      }
      const n = ach.bump("sunk");
      if (n >= GOAL.sink10) ach.unlock("sink_10");
      if (n >= GOAL.sink50) ach.unlock("sink_50");
      if (i.rammed) ach.unlock("ram_sink");
      if (i.squall) ach.unlock("squall");
      if (i.hostile && (i.level | 0) >= HARD_LEVEL) ach.unlock("hard_sink");
    },
    landed() { ach.unlock("first_landing"); },
    foe() { ach.unlock("first_pirate"); },
    landBoss(night) { ach.unlock("first_pirate"); if (night) ach.unlock("captain"); },
    chest() { ach.unlock("first_chest"); },
    plundered(idx, all) {
      ach.setMax("isle_" + idx, 1);
      const n = (all || []).filter((x) => ach.get("isle_" + x) > 0).length;
      if (n >= GOAL.isle3) ach.unlock("isle_3");
      if (n >= GOAL.isle10) ach.unlock("isle_10");
      if (all && all.length && n >= all.length) ach.unlock("isle_all");
    },
    bought(kind) {
      if (kind === "hull" || kind === "cannon" || kind === "rigging") ach.unlock("first_upgrade");
      else if (kind === "crew") ach.unlock("first_crew");
    },
    dug() { ach.unlock("map_dug"); },
    weapon(w) { if (w === "flintlock") ach.unlock("flintlock"); },
    charged() { ach.unlock("charged"); },
    playerSunk() { ach.unlock("sunk"); },
    arenaWin() { ach.unlock("arena_win"); },
    tick(s) {
      if (!s) return;
      if (s.level >= GOAL.lv3) ach.unlock("level_3");
      if (s.level >= GOAL.lv5) ach.unlock("level_5");
      if (s.level >= GOAL.lv8) ach.unlock("level_8");
      if (s.gold >= GOAL.gold) ach.unlock("gold_1000");
    },
  };
}
