// r4_issue — which path of the duel brain started each AI blow (round 4, fourth pass debugging)
//   node tools/rig/r4_issue.mjs --cheap=sideanswer --bout=g1 --seed=4 --to=10
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(root);
const AI = await import(pathToFileURL(path.join(root, "runtime/sim/ai.js")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);
const to = +arg("to", 20);
const orig = AI.Brain.prototype._duel;
AI.Brain.prototype._duel = function (t, dist, dt) {
  const cmd = orig.call(this, t, dist, dt);
  const now = this.combat.time;
  if ((cmd.attack || cmd.kick) && now <= to && this.self.canAttack()) {
    const ln = (new Error().stack || "").split("\n");
    console.log(now.toFixed(2), this.self.id.slice(0, 12), "d", dist.toFixed(2), "state", this.D.state, "plan", JSON.stringify(this.D.plan || null), "tvel", Math.hypot(t.vx || 0, t.vz || 0).toFixed(2), t.phase, "path", this._lastPath || "?");
  }
  if (cmd.cancelWhy && now <= to) console.log(now.toFixed(2), "CANCEL", cmd.cancelWhy, "d", dist.toFixed(2), "gapAt", this._gapAt(t, Math.max(0, this.combat._windup(this.self) - this.self.phaseT)).toFixed(2), "strike", this.self._strike.toFixed(2), "left", (this.self._lungeCap - this.self._lungeDone).toFixed(2), t.phase, "tv", (t.vx||0).toFixed(2), (t.vz||0).toFixed(2));
  return cmd;
};
const cheap = arg("cheap");
const p = cheap ? CP.makeCheap(cheap, +arg("seed", 1), P) : P.makePersona(arg("persona", "duelist"), { seed: +arg("seed", 1), rules: "duel" });
p.intents ||= new Map(); p.notes ||= [];
const r = H.runPersonaBout(M, p, arg("bout", "g1"), +arg("seed", 1), { kit: "ladder" });
console.log("END", r.won, r.end, r.fightS);
