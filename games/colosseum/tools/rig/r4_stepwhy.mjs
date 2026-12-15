// r4_stepwhy — round 4 diagnosis: for every AI blow at the player, did he step, when (relative to
// the blow's impact), which kind of step, and what happened.  node tools/rig/r4_stepwhy.mjs --bout=m1 --seeds=8
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const rows = [];
let cur = null, lastStep = null;
const orig = M.Combat.prototype.emit;
M.Combat.prototype.emit = function (type, data) {
  const e = orig.call(this, type, data);
  const pl = this.get("player");
  if (type === "dodge" && e.id === "player") lastStep = { t: this.time, kind: e.step, st: pl.stamina };
  if (type === "swing" && e.id !== "player" && !e.upgrade) { if (cur) rows.push(cur); cur = { move: e.move, t0: this.time, wu: e.windupT, out: "whiff", d0: Math.hypot(this.get(e.id).x - pl.x, this.get(e.id).z - pl.z), pph: pl.phase, pst: Math.round(pl.stamina) }; lastStep = null; }
  if (type === "swing_hold" && cur && e.id !== "player") cur.hold = e.extra;
  if (cur && (type === "hit" || type === "block" || type === "parry" || type === "dodged") && e.target === "player" && e.attacker !== "player") {
    const a = this.get(e.attacker); cur.out = type; cur.impact = a._activeStartT;
    cur.step = lastStep ? `${lastStep.kind} ${(lastStep.t - a._activeStartT).toFixed(2)}` : "no step";
    rows.push(cur); cur = null;
  }
  return e;
};
for (let s = 1; s <= +arg("seeds", 8); s++) { const p = P.makePersona(arg("persona", "duelist"), { seed: s, rules: "duel" }); p.intents = new Map(); p.notes = []; H.runPersonaBout(M, p, arg("bout", "m1"), s, { kit: "ladder" }); }
const by = {};
for (const r of rows) { const st = r.step ? (r.step === "no step" ? "no step" : r.step.split(" ")[0] + (+r.step.split(" ")[1] < -0.25 ? " early" : +r.step.split(" ")[1] > 0 ? " late" : " read")) : "-"; const k = `${r.move} -> ${r.out} | ${st}${r.hold ? " | held" : ""} | P ${r.pph}`; by[k] = (by[k] || 0) + 1; }
for (const [k, v] of Object.entries(by).sort((a, b) => b[1] - a[1])) console.log(String(v).padStart(4), k);
