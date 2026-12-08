// tgt_why — aggregate attack outcomes, stamina and length for persona cells (target-mode fix-up tool).
//   node tools/rig/tgt_why.mjs --cells=novice|v1,masher|t4 [--seeds=20] [--root=<sim>] [--committed]
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, arg("committed") ? "personas_committed.mjs" : "personas.mjs")).href);
const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);
const M = await H.loadRoot(root);
const seeds = +arg("seeds", 20), base = +arg("base", 1);
for (const c of String(arg("cells")).split(",")) {
  const [who, bout] = c.split("|");
  const agg = { me: {}, foe: {} }, mv = { me: {}, foe: {} }; let won = 0, len = 0, w3 = 0, n = 0, ref = 0;
  for (let s = base; s < base + seeds; s++) {
    const p = who.startsWith("cheap:") ? CP.makeCheap(who.slice(6), s, P) : P.makePersona(who, { seed: s, rules: "duel" });
    p.intents = p.intents || new Map(); p.notes = p.notes || [];
    const r = H.runPersonaBout(M, p, bout, s);
    n++; if (r.won) won++; len += r.fightS || 0; w3 += r.worst3s || 0; if (r.end === "referee") ref++;
    for (const sd of ["me", "foe"]) { for (const [k, v] of Object.entries(r.side[sd])) agg[sd][k] = (agg[sd][k] || 0) + v; for (const [k, v] of Object.entries(r.moves[sd])) mv[sd][k] = (mv[sd][k] || 0) + v; }
  }
  const f = (o) => Object.entries(o).map(([k, v]) => `${k} ${(v / n).toFixed(1)}`).join(" ");
  console.log(`${c}: won ${won}/${n} ref ${ref} len ${(len / n).toFixed(0)} s w3s ${(w3 / n).toFixed(2)}\n   me : ${f(agg.me)} | ${f(mv.me)}\n   foe: ${f(agg.foe)} | ${f(mv.foe)}`);
}
