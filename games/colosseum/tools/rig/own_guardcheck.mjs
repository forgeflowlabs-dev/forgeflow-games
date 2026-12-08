// Critic lane: with the honest player, what happens to each enemy blow at the player (hit / block / parry / dodged / miss),
// and the enemy wind-up lengths, per bout on a difficulty. node own_guardcheck.mjs v1 easy 20
import path from "node:path"; import { fileURLToPath } from "node:url";
import { loadRoot, runPersonaBout } from "./sim_harness.mjs";
import { honest } from "./own_players.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const M = await loadRoot(path.resolve(HERE, "../.."));
const [bout, diff, n] = [process.argv[2] || "v1", process.argv[3] || "easy", +(process.argv[4] || 20)];
const wind = [], res = {}; let guardedHits = 0;
for (let s = 1; s <= n; s++) {
  const pl = honest(s * 31);
  const seen = new Map();
  const wrap = { stats: pl.stats, observe(o) { for (const e of o.events) {
      if (e.type === "swing" && e.id !== "player" && e.team !== 0) { wind.push(e.windupT); seen.set(e.id, e); }
      if (e.target === "player" && ["hit", "block", "parry", "dodged", "kicked"].includes(e.type)) { res[e.type] = (res[e.type] || 0) + 1; if (e.type === "hit" && o.self.blocking) guardedHits++; }
      if (e.type === "whiff" && e.target === "player") res.whiff = (res.whiff || 0) + 1;
    } pl.observe(o); }, decide: (o, pad) => pl.decide(o, pad) };
  runPersonaBout(M, wrap, bout, s * 1000, { kit: "ladder", difficulty: diff });
}
wind.sort((a, b) => a - b); const q = (x) => wind[Math.floor(x * (wind.length - 1))].toFixed(2);
console.log(bout, diff, "enemy windupT p10/p50/p90", q(0.1), q(0.5), q(0.9), "n", wind.length, "outcomes at player", JSON.stringify(res), "hits while guard held", guardedHits);
