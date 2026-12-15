// Critic lane (2026-12-07). node own_sim_run.mjs <plan> [--seeds=N] [--threads=8]
// plan "honest":   each bout, N players, up to 5 tries with mercy carried as boot.js carries it (loss -> +1, max 3)
// plan "break":    breaker players, one try each, mercy 0
// plan "hard":     honest on 'normal', tries with mercy
// Writes shots/own/sim_<plan>.json and prints a table.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import path from "node:path"; import fs from "node:fs"; import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
if (!isMainThread) {
  const { loadRoot, runPersonaBout } = await import("./sim_harness.mjs");
  const { PLAYERS } = await import("./own_players.mjs");
  const M = await loadRoot(ROOT);
  parentPort.on("message", (job) => {
    if (job === "quit") process.exit(0);
    const out = [];
    let mercy = 0;
    for (let k = 0; k < job.tries; k++) {
      const pl = PLAYERS[job.player](job.seed * 31 + k);
      const r = runPersonaBout(M, pl, job.bout, job.seed * 1000 + k, { kit: "ladder", difficulty: job.diff, mercy });
      out.push({ try: k + 1, mercy, won: r.won, end: r.end, fightS: r.fightS, hitsP: r.hitsP, hitsA: r.hitsA, swingsP: r.swingsP, st: pl.stats && { ...pl.stats, unparry: undefined } });
      if (r.won) break;
      if (job.mercyOn) mercy = Math.min(3, mercy + 1);
    }
    parentPort.postMessage({ job, out });
  });
} else {
  const plan = process.argv[2] || "honest";
  const N = +(process.argv.find((x) => x.startsWith("--seeds="))?.split("=")[1] || 20);
  const TH = Math.min(10, +(process.argv.find((x) => x.startsWith("--threads="))?.split("=")[1] || 8));
  const jobs = [];
  const HB = ["t2", "t3", "t4", "g1", "g4", "v1", "p4", "c1", "l2"];
  if (plan === "honest") for (const b of HB) for (let s = 1; s <= N; s++) jobs.push({ bout: b, player: "honest", diff: "easy", seed: s, tries: 5, mercyOn: true });
  if (plan === "hard") for (const b of ["t2", "g1", "v1"]) for (let s = 1; s <= N; s++) jobs.push({ bout: b, player: "honest", diff: "normal", seed: s, tries: 5, mercyOn: true });
  if (plan === "break") for (const pl of ["mash", "holdguard", "standtap", "rollaway", "walkclick"]) for (const b of ["t2", "t4", "g1", "g4", "v1", "p4"]) for (let s = 1; s <= N; s++) jobs.push({ bout: b, player: pl, diff: "easy", seed: s, tries: 1, mercyOn: false });
  if (plan === "break2") { for (const pl of ["mash", "walkclick"]) for (const b of ["v4", "v5", "c1", "l2", "m1", "g3", "p1", "v2"]) for (let s = 1; s <= N; s++) jobs.push({ bout: b, player: pl, diff: "easy", seed: s, tries: 1, mercyOn: false });
    for (const pl of ["mash", "walkclick", "honest"]) for (const b of ["t2", "t4", "g1", "g4", "v1"]) for (let s = 1; s <= N; s++) jobs.push({ bout: b, player: pl, diff: "normal", seed: s + 100, tries: 1, mercyOn: false }); }
  if (plan === "honest2") for (const b of ["v4", "v5", "c1", "l2", "m1", "g3", "p1", "v2", "k1"]) for (let s = 1; s <= N; s++) jobs.push({ bout: b, player: "honest", diff: "easy", seed: s + 500, tries: 1, mercyOn: false });
  if (plan === "honest3") for (const b of ["v4", "v2", "m1", "k2", "p2", "p3", "c3"]) for (let s = 1; s <= N; s++) jobs.push({ bout: b, player: "honest", diff: "easy", seed: s + 900, tries: 5, mercyOn: true });
  const results = []; let next = 0, live = 0;
  await new Promise((done) => {
    for (let i = 0; i < TH; i++) {
      const w = new Worker(fileURLToPath(import.meta.url)); live++;
      const feed = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else { w.postMessage("quit"); } };
      w.on("message", (m) => { results.push(m); feed(); });
      w.on("exit", () => { if (--live === 0) done(); });
      w.on("error", (e) => { console.error("worker", e); });
      feed();
    }
  });
  fs.mkdirSync(path.join(HERE, "shots", "own"), { recursive: true });
  fs.writeFileSync(path.join(HERE, "shots", "own", `sim_${plan}.json`), JSON.stringify(results));
  const groups = new Map();
  for (const r of results) { const k = `${r.job.player} ${r.job.diff} ${r.job.bout}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  for (const [k, rs] of [...groups].sort()) {
    const first = rs.filter((r) => r.out[0].won).length;
    const byTry = [1, 2, 3, 4, 5].map((t) => rs.filter((r) => r.out.length >= t && r.out[t - 1]).length ? `${rs.filter((r) => r.out[t - 1] && r.out[t - 1].won).length}/${rs.filter((r) => r.out[t - 1]).length}` : "-");
    const ever = rs.filter((r) => r.out.some((o) => o.won)).length;
    const lens = rs.flatMap((r) => r.out.map((o) => o.fightS));
    const wonLens = rs.flatMap((r) => r.out.filter((o) => o.won).map((o) => o.fightS));
    const ends = {}; for (const r of rs) for (const o of r.out) ends[o.end] = (ends[o.end] || 0) + 1;
    const refWins = rs.flatMap((r) => r.out).filter((o) => o.won && o.end === "referee").length;
    console.log(`${k.padEnd(24)} first-try ${first}/${rs.length}  per-try ${byTry.join(" ")}  won-within-5 ${ever}/${rs.length}  median fight ${med(lens)} s (won ${med(wonLens)})  ends ${JSON.stringify(ends)} refWins ${refWins}`);
  }
}
