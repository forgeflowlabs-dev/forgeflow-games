"use strict";
// Checks achievements.json == warboard_chess_achievements.js, shape rules, tier spread, and that every slug is actually awarded in the game file.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "..");
const json = JSON.parse(fs.readFileSync(path.join(root, "achievements.json"), "utf8"));
const modSrc = fs.readFileSync(path.join(root, "runtime", "3d", "warboard_chess_achievements.js"), "utf8");
const gameSrc = fs.readFileSync(path.join(root, "runtime", "3d", "ffg_chess3d.js"), "utf8");
const arr = JSON.parse(modSrc.slice(modSrc.indexOf("["), modSrc.lastIndexOf("]") + 1));
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log("FAIL: " + m); } };
const list = Array.isArray(json) ? json : json.achievements;
ok(list.length >= 14 && list.length <= 18, "14-18 entries, got " + list.length);
ok(JSON.stringify(list) === JSON.stringify(arr), "module defs differ from achievements.json");
const seen = new Set(), tiers = {};
for (const a of list) {
  ok(Object.keys(a).sort().join() === "description,name,slug,tier", "keys " + a.slug);
  ok(/^[a-z0-9_]{3,40}$/.test(a.slug), "slug " + a.slug); ok(!seen.has(a.slug), "dup " + a.slug); seen.add(a.slug);
  ok(a.name && a.name.length <= 40, "name " + a.slug); ok(a.description && a.description.length > 10, "desc " + a.slug);
  ok(["bronze", "silver", "gold", "diamond"].includes(a.tier), "tier " + a.slug); tiers[a.tier] = (tiers[a.tier] || 0) + 1;
  ok(gameSrc.includes('award("' + a.slug + '")'), "slug never awarded in game: " + a.slug);
}
// every award("...") in the game is a defined slug
for (const m of gameSrc.matchAll(/award\("([a-z0-9_]+)"\)/g)) ok(seen.has(m[1]), "award of undefined slug " + m[1]);
// the shared module is the same file the other board games ship
const shared = path.join(root, "..", "dominoes", "runtime", "3d", "ffg_achievements.js");
if (fs.existsSync(shared)) ok(fs.readFileSync(shared).equals(fs.readFileSync(path.join(root, "runtime", "3d", "ffg_achievements.js"))), "ffg_achievements.js differs from the dominoes copy");
console.log("tiers", JSON.stringify(tiers));
console.log(fail ? fail + " FAILED" : "ACHIEVEMENTS ALL PASSED (" + list.length + " entries)");
process.exit(fail ? 1 : 0);
