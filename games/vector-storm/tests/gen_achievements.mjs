// Regenerates achievements.json from src/data.js (single source of truth).
import fs from "node:fs";
import { ACHIEVEMENTS } from "../src/data.js";
fs.writeFileSync(new URL("../achievements.json", import.meta.url), JSON.stringify(ACHIEVEMENTS.map((a) => ({ slug: a.slug, name: a.name, description: a.description, tier: a.tier })), null, 2) + "\n", "utf8");
console.log("wrote", ACHIEVEMENTS.length);
