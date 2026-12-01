// r4_aidef — round 4 diagnosis: what the AI decides against the main man's blows, by class
//   node tools/rig/r4_aidef.mjs --persona=duelist --bouts=v1,l2 --seeds=10
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const tab = {};
const orig = M.Brain.prototype._chooseDefence;
M.Brain.prototype._chooseDefence = function (t, key, tm, dist) {
  const r = orig.call(this, t, key, tm, dist);
  if (t.id === "player") { const s = this.self; const k = `${this.skillName} ${s.armaturaId} v ${tm.id}: ${r.kind}${r.kind === "none" ? (s.stamina < 30 ? " (low stamina " + Math.round(s.stamina) + ")" : "") : ""}`; tab[k] = (tab[k] || 0) + 1; }
  return r;
};
for (const b of arg("bouts", "v1").split(",")) for (let s = 1; s <= +arg("seeds", 10); s++) { const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href); const p = arg("cheap") ? CP.makeCheap(arg("cheap"), s, P) : P.makePersona(arg("persona", "duelist"), { seed: s, rules: "duel" }); p.intents = new Map(); p.notes = []; H.runPersonaBout(M, p, b, s, { kit: "ladder" }); }
for (const [k, v] of Object.entries(tab).sort()) console.log(String(v).padStart(5), k);
