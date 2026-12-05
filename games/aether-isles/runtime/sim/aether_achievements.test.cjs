"use strict";
// Checks achievements.json == aether_achievements.js, shape rules, tier mix, and that every slug is actually awarded in the game file.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "..");
const json = JSON.parse(fs.readFileSync(path.join(root, "achievements.json"), "utf8"));
const modSrc = fs.readFileSync(path.join(root, "runtime", "3d", "aether_achievements.js"), "utf8");
const gameSrc = fs.readFileSync(path.join(root, "runtime", "3d", "ffg_aether3d.js"), "utf8");
const arr = JSON.parse(modSrc.slice(modSrc.indexOf("["), modSrc.lastIndexOf("]") + 1));
const shared = fs.readFileSync(path.join(root, "runtime", "3d", "ffg_achievements.js"));
const dom = path.join(root, "..", "dominoes", "runtime", "3d", "ffg_achievements.js");
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log("FAIL: " + m); } };
const list = Array.isArray(json) ? json : json.achievements;
ok(list.length >= 14 && list.length <= 18, "14-18 entries, got " + list.length);
ok(JSON.stringify(list) === JSON.stringify(arr), "module defs differ from achievements.json");
if (fs.existsSync(dom)) ok(Buffer.compare(shared, fs.readFileSync(dom)) === 0, "ffg_achievements.js is not byte-identical to the dominoes copy");
const tiers = { bronze: 0, silver: 0, gold: 0, diamond: 0 }, seen = new Set();
for (const a of list) {
  ok(/^[a-z0-9_]{3,40}$/.test(a.slug), "slug " + a.slug); ok(!seen.has(a.slug), "dup " + a.slug); seen.add(a.slug);
  ok(a.name && a.name.length <= 40, "name " + a.slug); ok(a.description && a.description.length > 10, "desc " + a.slug);
  ok(Object.prototype.hasOwnProperty.call(tiers, a.tier), "tier " + a.slug); tiers[a.tier]++;
  ok(gameSrc.includes('award("' + a.slug + '")'), "slug never awarded in game: " + a.slug);
}
ok(tiers.bronze >= 4 && tiers.bronze <= 6 && tiers.silver >= 4 && tiers.silver <= 6 && tiers.gold >= 3 && tiers.gold <= 5 && tiers.diamond >= 1 && tiers.diamond <= 2, "tier mix " + JSON.stringify(tiers));
console.log(fail ? fail + " FAILED" : "ACHIEVEMENTS ALL PASSED (" + list.length + " entries; " + JSON.stringify(tiers) + ")");
process.exit(fail ? 1 : 0);
