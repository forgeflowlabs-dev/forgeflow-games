"use strict";
// Checks achievements.json == elysium_achievements.js, shape rules, and that every slug is actually awarded in the game file.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "..");
const json = JSON.parse(fs.readFileSync(path.join(root, "achievements.json"), "utf8"));
const modSrc = fs.readFileSync(path.join(root, "runtime", "3d", "elysium_achievements.js"), "utf8");
const gameSrc = fs.readFileSync(path.join(root, "runtime", "3d", "ffg_elysium3d.js"), "utf8");
const arr = JSON.parse(modSrc.slice(modSrc.indexOf("["), modSrc.lastIndexOf("]") + 1));
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log("FAIL: " + m); } };
const list = Array.isArray(json) ? json : json.achievements;
ok(list.length >= 14 && list.length <= 18, "14-18 entries, got " + list.length);
ok(JSON.stringify(list) === JSON.stringify(arr), "module defs differ from achievements.json");
const seen = new Set();
for (const a of list) {
  ok(/^[a-z0-9_]{3,40}$/.test(a.slug), "slug " + a.slug); ok(!seen.has(a.slug), "dup " + a.slug); seen.add(a.slug);
  ok(a.name && a.name.length <= 40, "name " + a.slug); ok(a.description && a.description.length > 10, "desc " + a.slug);
  ok(["bronze", "silver", "gold", "diamond"].includes(a.tier), "tier " + a.slug);
  const awarded = gameSrc.includes('award("' + a.slug + '")') || (a.slug === "wins_10" || a.slug === "wins_50") && gameSrc.includes('award("' + a.slug + '")');
  ok(awarded, "slug never awarded in game: " + a.slug);
}
ok(/if \(resigned < 0\) award\("realm_complete"\)/.test(gameSrc), "realm_complete must be guarded by resigned < 0 (resign must not unlock it)");
ok(!/award\("realm_sovereign"\)[^;]*;/.test(gameSrc.replace(/youWin && resigned < 0/g, "")) || /youWin && resigned < 0\) \{ award\("realm_sovereign"/.test(gameSrc), "realm_sovereign must require a non-resigned win");
console.log(fail ? fail + " FAILED" : "ACHIEVEMENTS ALL PASSED (" + list.length + " entries)");
process.exit(fail ? 1 : 0);
