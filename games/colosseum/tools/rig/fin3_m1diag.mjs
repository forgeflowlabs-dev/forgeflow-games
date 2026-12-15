// Finish-3 lane: why does clicking beat honest play against the minotaur (m1, easy)? Per player, sums of
// damage by who/move/the giant's phase at impact, over N seeds. node fin3_m1diag.mjs [--n=40] [--bout=m1] [--diff=easy]
import path from "node:path"; import { fileURLToPath } from "node:url";
import * as H from "./sim_harness.mjs"; import * as FP from "./fin_players.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const M = await H.loadRoot(root);
const N = +arg("n", 40), bout = arg("bout", "m1"), diff = arg("diff", "easy");
for (const pl of String(arg("players", "mash,walkclick,honest,honesthint")).split(",")) {
  const T = { wins: 0, pDmg: {}, gDmg: {}, pHits: {}, gHits: {}, gPhase: {}, swingsP: 0, blocks: 0, evaded: 0 };
  for (let s = 1; s <= N; s++) {
    const r = H.runPersonaBout(M, FP.PLAYERS[pl](s * 31), bout, s * 1000, { kit: "ladder", difficulty: diff, onEvent: (e, m) => {
      if (m.state !== "fight") return;
      if (e.type === "hit") {
        const mv = e.move || "?"; const amt = e.damage ?? e.dmg ?? 0;
        if (e.attacker === "player") { T.pDmg[mv] = (T.pDmg[mv] || 0) + amt; T.pHits[mv] = (T.pHits[mv] || 0) + 1;
          const g = m.combat.fighters.find((f) => f.id !== "player"); const go = g && g._outcome && g._outcome.seq === g.swingSeq ? g._outcome.kind : "-"; const ph = g ? g.phase + ":" + go : "?"; T.gPhase[ph] = (T.gPhase[ph] || 0) + amt; }
        else if (e.target === "player") { T.gDmg[mv] = (T.gDmg[mv] || 0) + amt; T.gHits[mv] = (T.gHits[mv] || 0) + 1; }
      }
      if (e.type === "swing" && e.id === "player") T.swingsP++;
      if ((e.type === "block" || e.type === "guard_break") && e.target === "player") T.blocks++;
      if (e.type === "evade" && e.id === "player") T.evaded++;
    } });
    if (r.won) T.wins++;
  }
  const r0 = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v / N)]));
  console.log(pl.padEnd(11), `won ${T.wins}/${N}`, "per bout: player dmg", JSON.stringify(r0(T.pDmg)), "hits", JSON.stringify(r0(T.pHits)), "| giant phase at player's hit", JSON.stringify(r0(T.gPhase)), "| giant dmg", JSON.stringify(r0(T.gDmg)), "hits", JSON.stringify(r0(T.gHits)), "| swings", Math.round(T.swingsP / N));
}
