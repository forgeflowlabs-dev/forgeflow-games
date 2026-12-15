// r4_sweep — round 4 tuning helper: run a few persona / cheap cells on one thread with
// in-memory overrides of the sim's exported tables (nothing written to disk), to see what a
// constant does before it is changed in the file. Every override is printed.
//   node tools/rig/r4_sweep.mjs --cells=novice|t2,novice|g1 --seeds=20 --set=ai.DUEL_RANK.tiro.windup=1.8,weapons.DUEL.parryWindow=0.10
// cells: persona|bout (kit ladder), s:persona|bout (starter), cheap:script|bout
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(root);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);
const mods = { ai: M.ai, weapons: M.weapons, combat: { FEEL: M.FEEL } };
for (const kv of (arg("set", "") || "").split(",").filter(Boolean)) {
  const [k, v] = kv.split("="); const parts = k.split(".");
  let o = mods[parts[0]]; for (const q of parts.slice(1, -1)) o = o[q];
  o[parts[parts.length - 1]] = isNaN(+v) ? v : +v;
  console.log(`override ${k} = ${v}`);
}
const seeds = +arg("seeds", 20), s0 = +arg("seedbase", 1);
for (const c of arg("cells").split(",")) {
  const rs = [];
  for (let s = s0; s < s0 + seeds; s++) {
    let p, bout, kit = "ladder";
    if (c.startsWith("cheap:")) { const [sc, b] = c.slice(6).split("|"); p = CP.makeCheap(sc, s, P); bout = b; }
    else { let q = c; if (q.startsWith("s:")) { kit = "starter"; q = q.slice(2); } const [pn, b] = q.split("|"); p = P.makePersona(pn, { seed: s, rules: "duel" }); bout = b; }
    p.intents = p.intents || new Map(); p.notes = p.notes || [];
    rs.push(H.runPersonaBout(M, p, bout, s, { kit }));
  }
  const W = rs.filter((r) => r.won).length, ref = rs.filter((r) => r.end === "referee").length;
  const sum = (f) => rs.reduce((a, r) => a + f(r), 0);
  const med = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : null; };
  console.log(`${c.padEnd(24)} ${W}/${rs.length} ref ${ref} len ${med(rs.map((r) => r.fightS))?.toFixed(0)} raw>35 ${rs.filter((r) => r.worst3sRaw > 0.35).length} par ${sum((r) => r.mainVerbs.parry)}/blk ${sum((r) => r.side.foe.block)} hitsTaken ${sum((r) => r.hitsA)} landed ${sum((r) => r.hitsP)} quiet10 ${rs.filter((r) => r.maxQuiet >= 10).length} step ${sum((r) => r.mainVerbs.dodge)} pmiss ${sum((r) => r.mainParryMiss || 0)}`);
}
