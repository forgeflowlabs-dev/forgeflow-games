// r4_brainlog — round 4 debugging: the AI brain's state each N seconds and every entry it plans
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const from = +arg("from", 0), to = +arg("to", 60);
const oPlan = M.Brain.prototype._planEntry;
M.Brain.prototype._planEntry = function (t, dist, press) { const p = oPlan.call(this, t, dist, press); const now = this.combat.time; if (now >= from && now <= to) console.log(now.toFixed(2), "PLAN", JSON.stringify(p), "dist", dist.toFixed(2), "st", Math.round(this.self.stamina)); return p; };
const oDuel = M.Brain.prototype._duel; let next = from;
M.Brain.prototype._duel = function (t, dist, dt) { const c = oDuel.call(this, t, dist, dt); const now = this.combat.time; if (now >= next && now <= to) { next = now + +arg("every", 1); console.log(now.toFixed(2), "state", this.D.state, "winded", !!this._winded, "quiet", (now - (this._lastBlowT ?? 0)).toFixed(1), "st", Math.round(this.self.stamina), "cmd", JSON.stringify(c)); } return c; };
const p = P.makePersona(arg("persona", "turtle"), { seed: +arg("seed", 1), rules: "duel" }); p.intents = new Map(); p.notes = [];
H.runPersonaBout(M, p, arg("bout", "l3"), +arg("seed", 1), { kit: "ladder" });
