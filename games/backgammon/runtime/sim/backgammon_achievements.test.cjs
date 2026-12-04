"use strict";
// Checks achievements.json == backgammon_achievements.js, shape rules, tier spread, and that every slug is actually awarded in the game file.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "..");
const json = JSON.parse(fs.readFileSync(path.join(root, "achievements.json"), "utf8"));
const modSrc = fs.readFileSync(path.join(root, "runtime", "3d", "backgammon_achievements.js"), "utf8");
const gameSrc = fs.readFileSync(path.join(root, "runtime", "3d", "ffg_backgammon3d.js"), "utf8");
const arr = JSON.parse(modSrc.slice(modSrc.indexOf("["), modSrc.lastIndexOf("]") + 1));
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log("FAIL: " + m); } };
const list = Array.isArray(json) ? json : json.achievements;
ok(list.length >= 14 && list.length <= 18, "14-18 entries, got " + list.length);
ok(JSON.stringify(list) === JSON.stringify(arr), "module defs differ from achievements.json");
const seen = new Set(), tiers = { bronze: 0, silver: 0, gold: 0, diamond: 0 };
for (const a of list) {
  ok(/^[a-z0-9_]{3,40}$/.test(a.slug), "slug " + a.slug); ok(!seen.has(a.slug), "dup " + a.slug); seen.add(a.slug);
  ok(a.name && a.name.length <= 40, "name " + a.slug); ok(a.description && a.description.length > 10, "desc " + a.slug);
  ok(["bronze", "silver", "gold", "diamond"].includes(a.tier), "tier " + a.slug); tiers[a.tier]++;
  ok(gameSrc.includes('award("' + a.slug + '")'), "slug never awarded in game: " + a.slug);
}
for (const m of gameSrc.matchAll(/award\("([a-z0-9_]+)"\)/g)) ok(seen.has(m[1]), "game awards a slug that is not in achievements.json: " + m[1]);
ok(tiers.diamond >= 1 && tiers.diamond <= 2, "1-2 diamond, got " + tiers.diamond);
ok(!/autoRoll|auto1/.test(gameSrc), "autoRoll/auto1 must be gone from the game file");
console.log(fail ? fail + " FAILED" : "ACHIEVEMENTS ALL PASSED (" + list.length + " entries; " + JSON.stringify(tiers) + ")");
process.exit(fail ? 1 : 0);
