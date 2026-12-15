// xchk_aistep2 — what the AI chooses against the duelist's thrusts, and what happens (checker only)
import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const B = M.Brain.prototype;
const orig = B._chooseDefence;
for (const bout of ["v1", "l2", "g1"]) {
  const k = {}; const res = {};
  B._chooseDefence = function (t, key, tm, dist) { const d = orig.call(this, t, key, tm, dist); if (t.id === "player") { const c = `${tm.id}:${d.kind}`; k[c] = (k[c] || 0) + 1; } return d; };
  const oe = M.Combat.prototype.emit;
  M.Combat.prototype.emit = function (type, data) {
    if (["hit", "block", "parry", "dodged"].includes(type) && data.attacker === "player") { const p = this.fighters.find((f) => f.id === "player"); const mv = p && p._move ? p._move.id : "?"; const c = `${mv}:${type}`; res[c] = (res[c] || 0) + 1; }
    if (type === "dodge" && data.id !== "player") { const p = this.fighters.find((f) => f.id === "player"); const c = `AIstep while P ${p.phase} ${p._move ? p._move.id : ""}`; res[c] = (res[c] || 0) + 1; }
    return oe.call(this, type, data);
  };
  for (let s = 1; s <= 30; s++) H.runPersonaBout(M, P.makePersona("duelist", { seed: s, rules: "duel" }), bout, s);
  M.Combat.prototype.emit = oe;
  console.log(bout, "choices", JSON.stringify(k));
  console.log(bout, "outcomes", JSON.stringify(res));
}
B._chooseDefence = orig;
