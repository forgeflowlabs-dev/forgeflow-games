// xchk_aistep — does the AI side-step the duelist's thrusts/heavies at its rank rate? (checker, not the ruler)
import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
for (const bout of ["t2", "g1", "v1", "p4", "c4", "l2"]) {
  const tally = { thrust: 0, heavy: 0, kick: 0, aiSteps: 0, aiStepsInWindup: 0, evaded: 0, blocked: 0, parried: 0, hit: 0, aiGuardHeldLong: 0, aiKicks: 0 };
  const origEmit = M.Combat.prototype.emit;
  M.Combat.prototype.emit = function (type, data) {
    const out = origEmit.call(this, type, data);
    if (type === "swing" && data.id === "player" && !data.upgrade && ["thrust", "heavy", "kick"].includes(data.move)) { tally[data.move]++; this._xw = { t: this.time, move: data.move }; }
    if (type === "swing" && data.id === "player" && data.upgrade) { tally.heavy++; this._xw = { t: this.time, move: "heavy" }; }
    if (type === "swing" && data.id !== "player" && data.move === "kick") tally.aiKicks++;
    if (type === "dodge" && data.id !== "player") { tally.aiSteps++; const p = this.fighters.find((f) => f.id === "player"); if (p && p.phase === "windup") tally.aiStepsInWindup++; }
    if (type === "dodged" && data.attacker === "player") tally.evaded++;
    if (type === "block" && data.attacker === "player") tally.blocked++;
    if (type === "parry" && data.attacker === "player") tally.parried++;
    if (type === "hit" && data.attacker === "player") tally.hit++;
    return out;
  };
  for (let s = 1; s <= 30; s++) H.runPersonaBout(M, P.makePersona("duelist", { seed: s, rules: "duel" }), bout, s);
  M.Combat.prototype.emit = origEmit;
  console.log(bout, JSON.stringify(tally));
}
