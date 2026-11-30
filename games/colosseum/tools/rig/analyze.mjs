// node analyze.mjs runs/<file>.json [--from=ms] [--to=ms] [--hitch=60]
// Frame-pacing report from a recorder snapshot: intervals, CPU-side frame work,
// GPU time, sim steps per frame, resolution changes, and what was happening at
// each hitch.
import fs from "node:fs";
import { stats } from "./cdp.mjs";
const f = process.argv[2];
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? +a.slice(k.length + 3) : d; };
const J = JSON.parse(fs.readFileSync(f, "utf8"));
const S = J.snap || J;
const from = arg("from", 0), to = arg("to", Infinity), hitchMs = arg("hitch", 60);

const raf = S.raf; const iv = [], ivT = [];
for (let i = 1; i < raf.length; i++) if (raf[i] >= from && raf[i] <= to) { iv.push(raf[i] - raf[i - 1]); ivT.push(raf[i]); }
// `work` and `steps` start when the tail hook was installed (after the game object existed).
const off = raf.length - S.work.length;
const work = [], steps = [];
for (let i = 0; i < S.work.length; i++) { const t = raf[i + off]; if (t >= from && t <= to) { work.push(S.work[i]); steps.push(S.steps[i]); } }
const gpu = (S.gpuMs || []).filter((g) => g[0] >= from && g[0] <= to).map((g) => g[1]);
const med = stats(iv)?.median || 16.7;
const count = (a, fn) => a.filter(fn).length;
const hist = {}; for (const s of steps) hist[s] = (hist[s] || 0) + 1;
const dur = iv.reduce((a, b) => a + b, 0);
const rep = {
  file: f, window: [from, to === Infinity ? "end" : to], seconds: +(dur / 1000).toFixed(1),
  frameInterval: stats(iv), fpsMean: +(1000 * iv.length / dur).toFixed(1),
  refreshGuessHz: +(1000 / (stats(iv)?.min && med ? Math.min(med, stats(iv).p90) : med)).toFixed(1),
  framesOver: { "25ms": count(iv, (x) => x > 25), "33ms": count(iv, (x) => x > 33.4), "50ms": count(iv, (x) => x > 50), "100ms": count(iv, (x) => x > 100), "250ms": count(iv, (x) => x > 250) },
  pctTimeInFramesOver50ms: +(100 * iv.filter((x) => x > 50).reduce((a, b) => a + b, 0) / dur).toFixed(1),
  cpuFrameWorkMs: stats(work), gpuFrameMs: stats(gpu),
  simStepsPerFrame: hist,
  longTasks: (S.long || []).filter((l) => l[0] >= from && l[0] <= to).length,
};
console.log(JSON.stringify(rep, null, 1));

const evs = (S.ev || []).filter((e) => e[0] >= from && e[0] <= to);
const dpr = evs.filter((e) => e[1] === "dpr");
if (dpr.length) console.log("resolution scale changes: " + dpr.map((e) => `${(e[0] / 1000).toFixed(1)}s→${e[2]}`).join("  "));
const other = evs.filter((e) => ["programs", "textures", "geometries", "match"].includes(e[1]));
if (other.length) console.log("counter/state changes: " + other.map((e) => `${(e[0] / 1000).toFixed(1)}s ${e[1]}=${e[2]}`).join(" | "));

console.log(`--- hitches (frame > ${hitchMs} ms), with what the recorder saw around each:`);
let shown = 0;
for (let i = 0; i < iv.length && shown < 40; i++) {
  if (iv[i] <= hitchMs) continue;
  const t1 = ivT[i], t0 = t1 - iv[i];
  const near = (S.ev || []).filter((e) => e[0] >= t0 - 40 && e[0] <= t1 + 40).map((e) => `${e[1]}:${e[2]}`);
  const lf = (S.loaf || []).filter((l) => l.s < t1 && l.s + l.d > t0).map((l) => `loaf ${l.d}ms[${l.scripts.map((s) => `${s.src}${s.fn ? ":" + s.fn : ""} ${s.d}`).join("; ")}]`);
  const wi = i - (iv.length - work.length);
  console.log(`  t=${(t1 / 1000).toFixed(2)}s  ${iv[i].toFixed(0)}ms  cpuWork=${wi >= 0 && work[wi] !== undefined ? work[wi] : "?"}  ${near.join(",")}  ${lf.join(" ")}`);
  shown++;
}
