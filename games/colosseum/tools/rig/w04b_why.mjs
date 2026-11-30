// Who gets hit doing what (W04 finishing pass).
//   node tools/rig/w04b_why.mjs <run.json> [persona,persona] [bout,bout]
// Reads a w04b_score / --baseline file and prints, per cell: of the blows each
// side LANDED, what the man who was hit was doing when the blow started.
import fs from "node:fs";
const [file, ps, bs] = process.argv.slice(2);
const j = JSON.parse(fs.readFileSync(file, "utf8"));
const personas = ps ? ps.split(",") : j.personas, bouts = bs ? bs.split(",") : j.bouts;
for (const p of personas) for (const b of bouts) {
  const rs = j.boutsRecords.filter((r) => r.persona === p && r.bout === b);
  const sum = { P: {}, A: {} };
  for (const r of rs) for (const s of ["P", "A"]) for (const [k, v] of Object.entries(r.landedOn[s])) sum[s][k] = (sum[s][k] || 0) + v;
  const fmt = (o) => Object.entries(o).filter(([k]) => k !== "n").map(([k, v]) => `${k} ${(v / rs.length).toFixed(2)}`).join("  ");
  console.log(`${p.padEnd(8)}${b.padEnd(4)} wins ${rs.filter((r) => r.won).length}/${rs.length}\n    AI's hits/bout ${(sum.A.n / rs.length).toFixed(2)}: ${fmt(sum.A)}\n    persona's hits/bout ${(sum.P.n / rs.length).toFixed(2)}: ${fmt(sum.P)}`);
}
