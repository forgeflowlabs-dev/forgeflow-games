// R1b spacing patch: the "changes nothing else that matters" comparison.
//
//   node tools/rig/r1b_compare.mjs <ref sim3 json> <new sim3 json> [--set=committed]
//
// Both files come from tools/rig/sim_score.mjs (the ref is the committed sim).
// Prints, for the chosen persona set (default: the committed personas):
//   - every ladder cell whose wins moved by more than 2 of 20, and the count
//     of cells per size of move;
//   - per bout: median fight length (all personas pooled) old -> new, and the
//     share change; referee endings old -> new;
//   - spacing over every fight of the set: minimum distance between two
//     hostile men, wall excursion (max ellipse norm), separation push
//     reversals (jitter), longest pinned spell;
//   - AI v AI and beast bouts side by side.
import fs from "node:fs";
const [fa, fb] = process.argv.slice(2).filter((x) => !x.startsWith("--"));
const set = (process.argv.find((x) => x.startsWith("--set=")) || "--set=committed").slice(6);
const A = JSON.parse(fs.readFileSync(fa, "utf8")), B = JSON.parse(fs.readFileSync(fb, "utf8"));
const W = (rs) => rs.filter((r) => r.won).length;
const med = (a) => { const s = a.filter((x) => x !== null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const keys = Object.keys(A.ladder[set]);
const hist = {};
const big = [];
for (const k of keys) {
  const d = W(B.ladder[set][k]) - W(A.ladder[set][k]);
  hist[Math.abs(d)] = (hist[Math.abs(d)] || 0) + 1;
  if (Math.abs(d) > 2) big.push(`${k.replace("|", " ")} ${W(A.ladder[set][k])}->${W(B.ladder[set][k])}`);
}
console.log(`cells ${keys.length}; |move| histogram ` + Object.entries(hist).sort((x, y) => x[0] - y[0]).map(([k, v]) => `${k}:${v}`).join(" "));
console.log(`cells moved by more than 2 of 20 (${big.length}): ${big.join(", ") || "none"}`);
const bouts = A.bouts;
const rows = [];
let refA = 0, refB = 0, out15 = [];
for (const b of bouts) {
  const ra = [], rb = []; let fa_ = 0, fb_ = 0;
  for (const k of keys) if (k.endsWith(`|${b}`)) { ra.push(...A.ladder[set][k]); rb.push(...B.ladder[set][k]); }
  fa_ = ra.filter((r) => r.end === "referee").length; fb_ = rb.filter((r) => r.end === "referee").length;
  refA += fa_; refB += fb_;
  const ma = med(ra.map((r) => r.fightS)), mb = med(rb.map((r) => r.fightS));
  const ch = ma ? (mb - ma) / ma : 0;
  if (Math.abs(ch) > 0.15) out15.push(`${b} ${ma.toFixed(1)}->${mb.toFixed(1)} s`);
  rows.push(`${b.padEnd(4)} median ${ma.toFixed(1).padStart(6)} -> ${mb.toFixed(1).padStart(6)} s (${(ch * 100).toFixed(0).padStart(4)}%)  referee ${String(fa_).padStart(3)} -> ${String(fb_).padStart(3)}`);
}
console.log(rows.join("\n"));
console.log(`median fight length outside 15% on: ${out15.join(", ") || "no bout"}; referee endings total ${refA} -> ${refB}`);
const sp = (J) => {
  let minH = Infinity, maxE = 0, rev = 0, pt = 0, pin = 0, maxPush = 0, outside = 0, big = 0, streak = 0, vf = 0, vs = 0;
  for (const k of keys) for (const r of J.ladder[set][k]) { if (r.minHostile !== null) minH = Math.min(minH, r.minHostile); maxE = Math.max(maxE, r.maxEllipse); rev += r.pushReversals; pt += r.pushTicks; pin = Math.max(pin, r.maxPinnedS); big += r.bigReversals || 0; streak = Math.max(streak, r.maxRevStreak || 0); vf += r.velFlips || 0; vs = Math.max(vs, r.maxVelStreak || 0); maxPush = Math.max(maxPush, r.maxPush); outside += r.outsideTicks; }
  return `min hostile ${minH.toFixed(3)} m, max ellipse ${maxE.toFixed(3)}, ticks outside ${outside}, push ticks ${pt}, push reversals ${rev} (both pushes > 1 cm: ${big}; longest run of flips ${streak} ticks), walking-direction flips ${vf} (longest run ${vs} ticks), max push ${maxPush.toFixed(3)} m, longest pinned ${pin.toFixed(2)} s`;
};
console.log(`spacing ref: ${sp(A)}\nspacing new: ${sp(B)}`);
for (let i = 0; i < A.ai.length; i++) {
  const a = A.ai[i], b = B.ai[i];
  const s = (x) => `${x.recs.filter((r) => r.aWon).length}-${x.recs.filter((r) => r.bWon).length} ref ${x.recs.filter((r) => r.end === "referee").length} min ${Math.min(...x.recs.map((r) => r.minHostile)).toFixed(2)}`;
  console.log(`ai ${(a.a + " v " + a.b).padEnd(26)} ${s(a).padEnd(28)} -> ${s(b)}`);
}
console.log("beasts " + Object.keys(A.beasts).map((k) => `${k} ${W(A.beasts[k])}->${W(B.beasts[k])}`).join("  "));
