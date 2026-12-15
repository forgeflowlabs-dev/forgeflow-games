// node fightrep.mjs runs/<label>_play.json — one line: the FIGHT window of a play run
// (frame median/p90/p99/max, share > 50/100 ms, GPU timer, script work, game-time
// vs real-time, render scale range, bakes/links/geometry growth, exceptions).
import fs from "node:fs";
import { stats } from "./cdp.mjs";
const f = process.argv[2];
const J = JSON.parse(fs.readFileSync(f, "utf8")); const S = J.snap;
const st = S.ev.filter((e) => e[1] === "match");
const t = (n) => (st.find((e) => e[2] === n) || [null])[0];
const a = t("fight"), b = t("verdict") ?? J.tEnd;
if (!a) { console.log(f, "no fight window", J.timeline.map((x) => x.state).join(">")); process.exit(0); }
const iv = []; for (let i = 1; i < S.raf.length; i++) if (S.raf[i] > a && S.raf[i] <= b) iv.push(S.raf[i] - S.raf[i - 1]);
const off = S.raf.length - S.work.length; const work = [];
for (let i = 0; i < S.work.length; i++) { const tt = S.raf[i + off]; if (tt > a && tt <= b) work.push(S.work[i]); }
const g = S.gpuMs.filter((x) => x[0] > a && x[0] <= b).map((x) => x[1]);
const s = stats(iv) || {}, gs = stats(g) || {}, ws = stats(work) || {};
const dprs = S.ev.filter((e) => e[1] === "dpr" && e[0] > a && e[0] <= b).map((e) => e[2]);
const dpr0 = [...S.ev.filter((e) => e[1] === "dpr" && e[0] <= a)].pop();
const geos = S.ev.filter((e) => e[1] === "geometries" && e[0] > a && e[0] <= b).map((e) => e[2]);
const links = (S.links || []).filter((x) => x > a && x <= b).length;
// game time vs real time over the fight: the timeline's own sim-time samples
const tl = J.timeline.filter((x) => x.t != null);
const fi = tl.find((x) => x.state === "fight"), vi = tl.find((x) => x.state === "verdict");
const ratio = fi && vi ? +((vi.t - fi.t) / (vi.at - fi.at)).toFixed(3) : null;
console.log(`${f.split(/[\/]/).pop().replace("_play.json", "").padEnd(18)} fight ${((b - a) / 1000).toFixed(1)}s n=${s.n} med ${s.median} p90 ${s.p90} p99 ${s.p99} max ${s.max} >50 ${(100 * iv.filter((x) => x > 50).length / iv.length).toFixed(1)}% >100 ${(100 * iv.filter((x) => x > 100).length / iv.length).toFixed(1)}% | gpu med ${gs.median} p95 ${gs.p95} | work med ${ws.median} p95 ${ws.p95} | game/real ${ratio} | scale ${dpr0 ? dpr0[2] : "?"}->${dprs.join(",") || "="} | links ${links} geos ${geos.join(",")} | exc ${J.exceptions.length}`);
