// Who gets hit doing what, and from where blows are thrown (W04 finishing pass).
//   node tools/rig/w04b_why.mjs <run.json> [persona,persona] [bout,bout] [outcome,outcome]
// Reads a w04b_score / --baseline file and prints, per cell and per outcome of
// each side's blows: blows per bout, the mean distance they STARTED from, and
// what the other man was doing when they started.
import fs from "node:fs";
import zlib from "node:zlib";
const [file, ps, bs, os] = process.argv.slice(2);
const j = JSON.parse(file.endsWith(".gz") ? zlib.gunzipSync(fs.readFileSync(file)).toString("utf8") : fs.readFileSync(file, "utf8"));
const personas = ps ? ps.split(",") : j.personas, bouts = bs ? bs.split(",") : j.bouts;
const outcomes = os ? os.split(",") : ["landed", "blocked", "whiffed", "clashed", "interrupted"];
for (const p of personas) for (const b of bouts) {
  const rs = j.boutsRecords.filter((r) => r.persona === p && r.bout === b);
  console.log(`${p} ${b}  wins ${rs.filter((r) => r.won).length}/${rs.length}`);
  for (const side of ["A", "P"]) for (const oc of outcomes) {
    const t = { n: 0, dSum: 0, riposte: 0, chained: 0, was: {} };
    for (const r of rs) { const k = r.swingCtx[side][oc]; if (!k) continue; t.n += k.n; t.dSum += k.dSum; t.riposte += k.riposte; t.chained += k.chained; for (const [w, v] of Object.entries(k.was)) t.was[w] = (t.was[w] || 0) + v; }
    if (!t.n) continue;
    console.log(`   ${side === "A" ? "AI     " : "persona"} ${oc.padEnd(11)} ${(t.n / rs.length).toFixed(2)}/bout  from ${(t.dSum / t.n).toFixed(2)} m  ripostes ${(t.riposte / rs.length).toFixed(2)}  chained ${(t.chained / rs.length).toFixed(2)}  other man was: ` +
      Object.entries(t.was).sort((x, y) => y[1] - x[1]).map(([w, v]) => `${w} ${(v / rs.length).toFixed(2)}`).join(", "));
  }
}
