// LuminaScape - wires the pure rules (ach_rules.js) to the portal achievements api. index.html loads this with a dynamic import()
// so a missing/failed file can never stop the game from starting.
import { createAchievements } from "./ffg_achievements.js";
import { ACH_DEFS } from "./ach_defs.js";
import { createRules } from "./ach_rules.js";
export function createLuminaAchievements() { return createRules(createAchievements({ game: "luminascape", defs: ACH_DEFS })); }
