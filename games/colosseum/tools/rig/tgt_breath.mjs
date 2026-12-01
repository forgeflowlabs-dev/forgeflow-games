// tgt_breath — where the AI's stamina goes in a persona bout (target-mode fix-up tool).
// Per tick the AI's stamina change is attributed to what happened that tick: a blow
// started (by move), a blow stopped on his guard, a quick-step, a missed parry tap,
// a clash, or breathing (split by guard up / down). Prints per-bout averages.
//   node tools/rig/tgt_breath.mjs --cells=duelist|v1,novice|g1 [--seeds=15] [--root=<sim>]
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const M = await H.loadRoot(root);
const seeds = +arg("seeds", 15);
const Cp = M.Combat.prototype;
const oUpd = Cp.update, oEmit = Cp.emit;
for (const c of String(arg("cells")).split(",")) {
  const [who, bout] = c.split("|");
  const acc = {}; let ticks = 0, low = 0, guard = 0, n = 0;
  let evs = [];
  Cp.emit = function (type, data) { evs.push({ type, data }); return oEmit.call(this, type, data); };
  Cp.update = function (dt) {
    const ai = this.fighters.filter((f) => !f.isPlayer && !f.isBeast && f.alive && f.team !== 0);
    const before = new Map(ai.map((f) => [f, f.stamina]));
    evs = [];
    const r = oUpd.call(this, dt);
    if (!this.fighters.some((f) => f.isPlayer)) return r;
    for (const f of ai) {
      const d = f.stamina - before.get(f);
      ticks++; if (f.stamina < f.maxStamina * 0.3) low++; if (f.blocking) guard++;
      let k = null;
      for (const e of evs) {
        const x = e.data || {};
        if (e.type === "swing" && x.id === f.id) k = "blow:" + x.move + (x.upgrade ? "+" : "");
        else if (e.type === "block" && x.target === f.id) k = k || "guarded:" + (x.move || "?");
        else if (e.type === "dodge" && x.id === f.id) k = "step";
        else if (e.type === "parry_miss" && x.id === f.id) k = "missedTap";
        else if (e.type === "clash" && (x.a === f.id || x.b === f.id)) k = k || "clash";
        else if (e.type === "guard_break" && x.id === f.id) k = k || "guardBreak";
      }
      if (!k) k = d > 0 ? (f.blocking ? "regen(guard up)" : "regen(guard down)") : d < 0 ? "other-" : null;
      if (k) acc[k] = (acc[k] || 0) + d;
    }
    return r;
  };
  for (let s = 1; s <= seeds; s++) { const p = P.makePersona(who, { seed: s, rules: "duel" }); p.intents ||= new Map(); p.notes ||= []; H.runPersonaBout(M, p, bout, s); n++; }
  Cp.update = oUpd; Cp.emit = oEmit;
  console.log(`${c}: AI guard up ${(100 * guard / ticks).toFixed(0)}% of ticks, below 30% of pool ${(100 * low / ticks).toFixed(0)}%; stamina per bout: ` +
    Object.entries(acc).sort((a, b) => a[1] - b[1]).map(([k, v]) => `${k} ${(v / n).toFixed(0)}`).join(", "));
}
