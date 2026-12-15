/* Run: node games/checkers/runtime/sim/checkers_achievements.test.cjs
 * achievements.json == checkers_achievements.js, shape rules, every slug is awarded in the game file,
 * and the achievements module is byte-identical to the shared dominoes copy. */
"use strict";
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "..");
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log("FAIL:", m); } else console.log("ok  :", m); };
(async () => {
  const json = JSON.parse(fs.readFileSync(path.join(root, "achievements.json"), "utf8"));
  const mod = await import(require("url").pathToFileURL(path.join(root, "runtime", "3d", "checkers_achievements.js")).href);
  ok(JSON.stringify(json) === JSON.stringify(mod.ACH_DEFS), "achievements.json equals the in-game ACH_DEFS (" + json.length + " entries)");
  const tiers = { bronze: 0, silver: 0, gold: 0, diamond: 0 }, seen = new Set(); let bad = null;
  for (const a of json) {
    if (!/^[a-z0-9_]{1,40}$/.test(a.slug)) bad = "slug " + a.slug;
    if (!a.name || a.name.length > 40) bad = "name " + a.slug;
    if (!a.description || a.description.length > 240 || !/[.]$/.test(a.description)) bad = "description " + a.slug;
    if (!(a.tier in tiers)) bad = "tier " + a.slug; else tiers[a.tier]++;
    if (Object.keys(a).sort().join() !== "description,name,slug,tier") bad = "fields " + a.slug;
    if (seen.has(a.slug)) bad = "dup " + a.slug; seen.add(a.slug);
  }
  ok(!bad && json.length >= 14 && json.length <= 18, "achievement rows are valid (" + JSON.stringify(tiers) + ")" + (bad ? " -> " + bad : ""));
  const src = fs.readFileSync(path.join(root, "runtime", "3d", "ffg_checkers3d.js"), "utf8");
  const missing = json.filter((a) => !src.includes('A("' + a.slug + '")')).map((a) => a.slug);
  ok(missing.length === 0, "every achievement slug is awarded by the game code" + (missing.length ? " -> missing " + missing.join() : ""));
  const used = [...src.matchAll(/\bA\("([a-z0-9_]+)"\)/g)].map((m) => m[1]).filter((s) => !seen.has(s));
  ok(used.length === 0, "the game code unlocks no slug that is not in achievements.json" + (used.length ? " -> " + used.join() : ""));
  const shared = path.join(root, "..", "dominoes", "runtime", "3d", "ffg_achievements.js");
  if (fs.existsSync(shared)) ok(fs.readFileSync(shared).equals(fs.readFileSync(path.join(root, "runtime", "3d", "ffg_achievements.js"))), "ffg_achievements.js is byte-identical to the shared copy");
  console.log(fail ? "\n" + fail + " FAILED" : "\nACHIEVEMENTS ALL PASSED (" + json.length + " entries)");
  process.exit(fail ? 1 : 0);
})();
