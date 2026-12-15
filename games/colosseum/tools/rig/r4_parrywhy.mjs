// r4_parrywhy — round 4 diagnosis (D1): when, inside the attacker's wind-up, did a persona's
// guard press come, for every parry and block it made?   node tools/rig/r4_parrywhy.mjs --persona=novice --bouts=t2,g1,v1 --seeds=15
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(root);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);
const rows = [];
const orig = M.Combat.prototype.emit;
M.Combat.prototype.emit = function (type, data) {
  const e = orig.call(this, type, data);
  if ((type === "parry" || type === "block") && e.target === "player") {
    const a = this.get(e.attacker), p = this.get("player");
    rows.push({ type, move: e.move, press: +(p._guardPressAt - a._windupStartT).toFixed(3), wu: +(a._activeStartT - a._windupStartT).toFixed(3), held: +p.blockHeldT.toFixed(3), chain: a.chain });
  }
  return e;
};
for (const b of arg("bouts", "t2").split(",")) for (let s = 1; s <= +arg("seeds", 15); s++) {
  const p = arg("cheap") ? CP.makeCheap(arg("cheap"), s, P) : P.makePersona(arg("persona", "novice"), { seed: s, rules: "duel" });
  p.intents = p.intents || new Map(); p.notes = p.notes || [];
  H.runPersonaBout(M, p, b, s, { kit: "ladder" });
}
const by = {}; for (const r of rows) { const k = `${r.type} ${r.move} c${r.chain}`; (by[k] ||= []).push(r); }
const md = (xs) => { const v = xs.slice().sort((a, b) => a - b); return v[v.length >> 1]; };
for (const [k, rs] of Object.entries(by)) console.log(k.padEnd(22), String(rs.length).padStart(4), " press after the wind-up began: med", md(rs.map((r) => r.press)), "| guard held at impact: med", md(rs.map((r) => r.held)), "| wind-up med", md(rs.map((r) => r.wu)), "| presses BEFORE the wind-up", rs.filter((r) => r.press < 0).length);
