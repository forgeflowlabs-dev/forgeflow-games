// Finish lane: for each enemy blow at the player, when the player's roll began relative to the impact, its kind, and the outcome.
import path from "node:path"; import { fileURLToPath } from "node:url";
import { loadRoot, runPersonaBout } from "./sim_harness.mjs";
import { PLAYERS } from "./fin_players.mjs";
const M = await loadRoot(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
if (process.env.FIN_DIFF) Object.assign(M.DIFFICULTY, JSON.parse(process.env.FIN_DIFF));
if (process.env.FIN_DUEL) Object.assign(M.weapons.DUEL, JSON.parse(process.env.FIN_DUEL));
const [pl, bout, n, diff] = [process.argv[2], process.argv[3], +process.argv[4], process.argv[5] || "easy"];
const rows = [];
for (let s = 1; s <= n; s++) {
  const p = PLAYERS[pl](s * 31); let lastRoll = null; const open = new Map();
  const wrap = { observe(o) {
    const now = o.now / 1000;
    for (const e of o.events) {
      if (e.type === "dodge" && e.id === "player") lastRoll = { t: now, step: e.step };
      if (e.type === "swing" && e.id !== "player") open.set(e.id, { t: now, wu: e.windupT, move: e.move });
      if (["hit", "dodged", "block", "kicked"].includes(e.type) && e.target === "player" && open.has(e.attacker)) {
        const sw = open.get(e.attacker); open.delete(e.attacker);
        const rollLead = lastRoll && lastRoll.t >= sw.t - 0.2 ? +(now - lastRoll.t).toFixed(2) : null;
        rows.push({ out: e.type, move: sw.move, wu: +sw.wu.toFixed(2), rollLead, step: rollLead !== null ? lastRoll.step : null, dist: +Math.hypot(o.self.x - o.foes[0].x, o.self.z - o.foes[0].z).toFixed(2) });
      }
    }
    p.observe(o); }, decide: (o, pad) => p.decide(o, pad) };
  runPersonaBout(M, wrap, bout, s * 1000, { kit: "ladder", difficulty: diff });
}
const g = {}; for (const r of rows) { const k = `${r.out} ${r.rollLead === null ? "noroll" : r.step + " lead" + (r.rollLead < 0.25 ? "<.25" : r.rollLead < 0.45 ? "<.45" : r.rollLead < 0.7 ? "<.7" : ">=.7")}`; g[k] = (g[k] || 0) + 1; }
console.log(JSON.stringify(Object.fromEntries(Object.entries(g).sort())));
