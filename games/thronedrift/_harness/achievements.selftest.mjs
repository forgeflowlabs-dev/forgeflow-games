// node games/thronedrift/_harness/achievements.selftest.mjs
// achievements.json (seeded by the portal) must equal the in-game ACH_DEFS, slugs must be unique/well-formed,
// and every slug must be unlocked somewhere in the runtime (so none is dead).
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const json = JSON.parse(fs.readFileSync(path.join(dir, "achievements.json"), "utf8"));
const mod = await import(pathToFileURL(path.join(dir, "runtime/data/achievements.js")).href);
ok(JSON.stringify(json) === JSON.stringify(mod.ACH_DEFS), `achievements.json equals ACH_DEFS (${json.length} entries)`);
ok(new Set(json.map((a) => a.slug)).size === json.length, "slugs are unique");
ok(json.every((a) => /^[a-z0-9_]{3,40}$/.test(a.slug) && a.name && a.description && ["bronze", "silver", "gold", "diamond"].includes(a.tier)), "every entry has slug/name/description/tier");
const files = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (p.endsWith(".js")) files.push(p); } })(path.join(dir, "runtime"));
const src = files.filter((f) => !f.endsWith("achievements.js") || f.endsWith("ffg_achievements.js")).map((f) => fs.readFileSync(f, "utf8")).join("\n");
for (const a of json) ok(new RegExp(String.raw`(?:A|unlock)\("` + a.slug + String.raw`"\)`).test(src), `slug "${a.slug}" is unlocked in game code`);
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
