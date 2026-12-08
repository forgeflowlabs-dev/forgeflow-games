// Finish lane: how close two hostile men's centres come while either of them is ROLLING (and a beast in its pounce
// to the man), over bouts played by the critic's honest player. node fin_rollgap.mjs [n]
import path from "node:path"; import { fileURLToPath } from "node:url";
import { loadRoot, runPersonaBout } from "./sim_harness.mjs";
import { PLAYERS } from "./fin_players.mjs";
const M = await loadRoot(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
const n = +(process.argv[2] || 10);
const out = {};
for (const bout of ["t4", "v1", "g4", "t2", "t3", "g2"]) {
  let roll = Infinity, rollTicks = 0, under12 = 0, pounce = Infinity, pTicks = 0;
  for (let s = 1; s <= n; s++) {
    const p = PLAYERS.honest(s * 31);
    const wrap = { observe(o) {
      const all = [o.self, ...o.foes];
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j]; if (!a.alive || !b.alive || a.team === b.team) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (!a.isBeast && !b.isBeast && ((a.phase === "dodge" && a._roll) || (b.phase === "dodge" && b._roll))) { rollTicks++; roll = Math.min(roll, d); if (d < 1.2) under12++; }
        if ((a.isBeast || b.isBeast)) { const bst = a.isBeast ? a : b; if (bst.phase === "windup" || bst.phase === "active") { pTicks++; pounce = Math.min(pounce, d); } }
      }
      p.observe(o); }, decide: (o, pad) => p.decide(o, pad) };
    runPersonaBout(M, wrap, bout, s * 1000, { kit: "ladder", difficulty: "easy" });
  }
  out[bout] = { rollTicks, minRollGap: isFinite(roll) ? +roll.toFixed(3) : null, rollTicksUnder1_2m: under12, pounceTicks: pTicks, minPounceGap: isFinite(pounce) ? +pounce.toFixed(3) : null };
}
console.log(JSON.stringify(out, null, 1));
