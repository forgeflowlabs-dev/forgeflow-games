// Finish lane: the training bout ends by the tutor YIELDING (no death event, kills 0). node fin_t1check.mjs [n]
import path from "node:path"; import { fileURLToPath } from "node:url";
import { loadRoot, runPersonaBout } from "./sim_harness.mjs";
import { PLAYERS } from "./fin_players.mjs";
const M = await loadRoot(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
const n = +(process.argv[2] || 10); const tally = { yield: 0, death: 0, won: 0 };
const em = M.Combat.prototype.emit; M.Combat.prototype.emit = function (type, data) { if (type === "yield") tally.yield++; if (type === "death") tally.death++; return em.call(this, type, data); };
for (let s = 1; s <= n; s++) {
  const p = PLAYERS.honest(s * 31);
  const wrap = { observe(o) { p.observe(o); }, decide: (o, pad) => p.decide(o, pad) };
  const r = runPersonaBout(M, wrap, "t1", s * 1000, { kit: "ladder", difficulty: "easy" });
  if (r.won) tally.won++;
}
console.log(JSON.stringify({ n, ...tally }));
