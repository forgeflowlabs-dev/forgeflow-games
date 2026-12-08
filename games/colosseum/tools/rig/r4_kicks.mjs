// r4_kicks — round 4 diagnosis (D4b / D6): every AI kick in a set of persona bouts, with the
// distance and the target's guard at the swing, and what became of it.
//   node tools/rig/r4_kicks.mjs --persona=duelist --bouts=v1,g4,t4 --seeds=10 [--root=.]
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(root);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);
const tally = {};
const origEmit = M.Combat.prototype.emit;
let cur = null;
M.Combat.prototype.emit = function (type, data) {
  const e = origEmit.call(this, type, data);
  if (type === "swing" && e.move === "kick" && e.id !== "player") {
    const k = this.get(e.id), p = this.get("player");
    cur = { id: e.id, seq: k.swingSeq, d: Math.hypot(k.x - p.x, k.z - p.z), guard: p.blocking, pPhase: p.phase, out: "whiff/none", weapon: k.weaponId };
    (tally[cur.bout = this._bout] ||= []).push(cur);
  }
  if (cur && (type === "kicked" || type === "hit" || type === "dodged" || type === "kick_whiff" || type === "clash" || type === "interrupt") && (e.attacker === cur.id || e.a === cur.id || e.target === cur.id)) {
    if (type === "kicked") cur.out = e.guarded ? "OPENED guard" : "unguarded shove";
    else if (type === "hit" && e.attacker === cur.id && e.move === "kick") cur.out = "hit";
    else if (type === "dodged" && e.attacker === cur.id) cur.out = "evaded";
    else if (type === "hit" && e.target === cur.id) cur.out = "kicker hit (" + e.move + ")";
    else if (type === "kick_whiff") cur.out = "whiff (unguarded)";
    else cur.out = type;
    cur = null;
  }
  return e;
};
for (const bout of arg("bouts", "v1").split(",")) for (let s = 1; s <= +arg("seeds", 10); s++) {
  const persona = arg("cheap") ? CP.makeCheap(arg("cheap"), s, P) : P.makePersona(arg("persona", "duelist"), { seed: s, rules: "duel" });
  persona.intents = persona.intents || new Map(); persona.notes = persona.notes || [];
  const origUpd = M.Combat.prototype.update;
  M.Combat.prototype.update = function (dt) { this._bout = bout; return origUpd.call(this, dt); };
  H.runPersonaBout(M, persona, bout, s, { kit: arg("kit", "ladder") });
  M.Combat.prototype.update = origUpd;
}
for (const [b, ks] of Object.entries(tally)) {
  const by = {}; for (const k of ks) by[k.out] = (by[k.out] || 0) + 1;
  const dd = ks.map((k) => k.d).sort((a, b) => a - b);
  console.log(`${b}: ${ks.length} AI kicks; outcomes ${JSON.stringify(by)}; distance at the swing median ${dd[dd.length >> 1]?.toFixed(2)} (min ${dd[0]?.toFixed(2)} max ${dd[dd.length - 1]?.toFixed(2)}); target guarding at the swing ${ks.filter((k) => k.guard).length}`);
}
