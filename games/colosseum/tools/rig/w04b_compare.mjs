// Compare duel-probe baseline files side by side (W04 finishing pass).
//
//   node tools/rig/w04b_compare.mjs label=file.json[.gz] label2=file2.json ...
//        [--personas=masher,audit,...] [--bouts=t1,t2,...] [--full]
//
// For every persona x bout cell it prints, per file: wins/n, referee stops,
// median fight seconds, idle-distance median, share of idle samples in the
// 1.8-2.7 m band, minimum distance, and the persona's worst 3 s health loss
// (median / max). Reads the files written by `probe_duel.mjs --baseline`
// (plain or gzipped). Read-only; prints text.

import fs from "node:fs";
import zlib from "node:zlib";

const args = process.argv.slice(2);
const opt = (k) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3).split(",") : null; };
const files = args.filter((a) => !a.startsWith("--")).map((a) => { const i = a.indexOf("="); return { label: a.slice(0, i), file: a.slice(i + 1) }; });
if (!files.length) { console.error("usage: node tools/rig/w04b_compare.mjs label=file.json ..."); process.exit(2); }

const load = (f) => {
  const raw = fs.readFileSync(f);
  return JSON.parse(f.endsWith(".gz") ? zlib.gunzipSync(raw).toString("utf8") : raw.toString("utf8"));
};
const data = files.map((f) => ({ ...f, j: load(f.file) }));
const personas = opt("personas") || data[0].j.personas;
const bouts = opt("bouts") || data[0].j.bouts;
const cell = (j, p, b) => j.aggregates.find((a) => a.persona === p && a.bout === b);
const wins = (j, p, b) => {
  const recs = (j.boutsRecords || []).filter((r) => r.persona === p && r.bout === b);
  if (recs.length) return recs.filter((r) => r.won).length;
  const a = cell(j, p, b); return a ? Math.round(a.winRate * a.n) : null;
};
const pc = (x) => (x === null || x === undefined ? "-" : Math.round(x * 100));
const lp = (s, n) => String(s).padStart(n);
const rp = (s, n) => String(s).padEnd(n);

console.log("cells: wins/n (ref = referee stoppages) | fight s median | idle dist median m | % idle in 1.8-2.7 m | min dist | worst 3 s loss of the persona, median/max %");
for (const p of personas) {
  console.log(`\n${p}`);
  console.log("  " + rp("bout", 5) + data.map((d) => rp(d.label, 46)).join(" | "));
  for (const b of bouts) {
    const cols = data.map((d) => {
      const a = cell(d.j, p, b);
      if (!a) return rp("-", 46);
      const s = `${lp(wins(d.j, p, b), 2)}/${a.n} ref${lp(a.ends.referee || 0, 2)} ${lp(a.fightS.median, 6)}s d${lp(a.distIdle.medianOfBouts ?? "-", 5)} ${lp(pc(a.distIdle.share18to27), 3)}% min${lp(a.minDist.min, 5)} w3 ${lp(pc(a.worst3s.P.median), 2)}/${lp(pc(a.worst3s.P.max), 3)}`;
      return rp(s, 46);
    });
    console.log("  " + rp(b, 5) + cols.join(" | "));
  }
}
if (args.includes("--full")) {
  console.log("\nattack shares of the persona (landed/blocked/parried/evaded+whiffed %), attacks per bout, AI attacks per bout, exchanges median");
  for (const p of personas) for (const b of bouts) {
    const cols = data.map((d) => {
      const a = cell(d.j, p, b); if (!a) return "-";
      const o = a.attacks.P, n = (o.n || 0) - (o.cancelled || 0) || 1;
      const oa = a.attacks.A, na = (oa.n || 0) - (oa.cancelled || 0);
      return rp(`${pc(o.landed / n)}/${pc(o.blocked / n)}/${pc(o.parried / n)}/${pc(((o.evaded || 0) + (o.whiffed || 0)) / n)} P${(n / a.n).toFixed(1)} AI${(na / a.n).toFixed(1)} fnt${((oa.cancelled || 0) / a.n).toFixed(1)} ex${a.exchanges.median}`, 44);
    });
    console.log("  " + rp(p, 8) + rp(b, 4) + cols.join(" | "));
  }
}
