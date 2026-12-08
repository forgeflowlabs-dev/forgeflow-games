"use strict";
// achievements.json (read by pipeline/seed_board_achievements.py) must equal the JS list, have unique slugs, valid tiers,
// and every slug must be awarded by the game code.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "..");
const json = JSON.parse(fs.readFileSync(path.join(root, "achievements.json"), "utf8"));
const jsSrc = fs.readFileSync(path.join(root, "runtime", "3d", "tcp_achievements.js"), "utf8");
const gameSrc = fs.readFileSync(path.join(root, "runtime", "3d", "tcp_game.js"), "utf8");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL " + m); } };
const m = jsSrc.match(/ACH_DEFS\s*=\s*(\[[\s\S]*?\n\]);/); ok(!!m, "ACH_DEFS literal found");
const js = m ? JSON.parse(m[1]) : [];
ok(JSON.stringify(js) === JSON.stringify(json), "JS list equals achievements.json");
const slugs = json.map((a) => a.slug); ok(new Set(slugs).size === slugs.length, "slugs unique");
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug), "slug format " + a.slug);
  ok(["bronze", "silver", "gold", "diamond"].includes(a.tier), "tier " + a.slug);
  ok(a.name && a.description, "text " + a.slug);
  ok(new RegExp('award\\("' + a.slug + '"\\)').test(gameSrc), "awarded in game code: " + a.slug);
}
console.log(`achievements: ${pass} passed, ${fail} failed (${json.length} slugs)`); process.exit(fail ? 1 : 0);
