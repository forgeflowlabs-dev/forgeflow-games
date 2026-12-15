// Finish lane: trace AI ripostes (distance at swing, at strike, outcome) for a critic player on a bout.
import path from "node:path"; import { fileURLToPath } from "node:url";
import { loadRoot, runPersonaBout } from "./sim_harness.mjs";
import { PLAYERS } from "./fin_players.mjs";
const M = await loadRoot(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
if (process.env.FIN_DIFF) Object.assign(M.DIFFICULTY, JSON.parse(process.env.FIN_DIFF));
if (process.env.FIN_DUEL) Object.assign(M.weapons.DUEL, JSON.parse(process.env.FIN_DUEL));
const [pl, bout, n, mvName] = [process.argv[2], process.argv[3], +process.argv[4], process.argv[5] || "riposte"];
let shown = 0;
for (let s = 1; s <= n; s++) {
  const tr = new Map();
  const p = PLAYERS[pl](s * 31);
  const wrap = { observe(o) {
    for (const f of o.foes) {
      if (f._move && f._move.id === mvName && (f.phase === "windup" || f.phase === "active")) {
        const k = f.swingSeq; const d = Math.hypot(o.self.x - f.x, o.self.z - f.z);
        if (!tr.has(k)) tr.set(k, { d0: d.toFixed(2), ph0: o.self.phase, strike: f._strike.toFixed(2), cap: f._lungeCap.toFixed(2) });
        const r = tr.get(k); if (f.phase === "active" && !r.dA) { r.dA = d.toFixed(2); r.phA = o.self.phase; r.done = f._lungeDone.toFixed(2); r.push = (o.self._pushT || 0).toFixed(2); }
      }
      const oc = f._outcome; if (oc && oc.move === mvName && tr.has(oc.seq) && !tr.get(oc.seq).out) tr.get(oc.seq).out = oc.kind;
    }
    p.observe(o); }, decide: (o, pad) => p.decide(o, pad) };
  runPersonaBout(M, wrap, bout, s * 1000, { kit: "ladder", difficulty: "easy" });
  for (const [k, r] of tr) if (shown++ < 25) console.log(s, k, JSON.stringify(r));
}
