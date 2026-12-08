// Critic-2 lane: does the kit an ordinary player buys help him? The own2 "human" on easy, one try,
// with three kits: starter (gladius, nothing else), ladder (the ruler's kit for the bout), mine (what the
// critic bought by real clicks: gladius, scutum, galea, manica, ocreae = 16 kg).
// node own2_kit_run.mjs [--seeds=30] [--threads=6]
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import path from "node:path"; import fs from "node:fs"; import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const MINE = [["shield", "shield", "scutum"], ["armour", "helmet", "galea"], ["armour", "arm", "manica"], ["armour", "legs", "ocreae"]];
if (!isMainThread) {
  const { loadRoot, runPersonaBout } = await import("./sim_harness.mjs");
  const { PLAYERS2 } = await import("./own2_players.mjs");
  const M = await loadRoot(ROOT);
  class MineInv extends M.Inventory { constructor() { super(); this.gold = 1e6; for (const [kind, slot, id] of MINE) { this.buy(kind, id); this.equip(slot, id); } this.gold = 200; } }
  const M2 = { ...M, Inventory: MineInv };
  parentPort.on("message", (job) => {
    if (job === "quit") process.exit(0);
    const pl = PLAYERS2.human(job.seed * 31);
    const r = job.kit === "mine" ? runPersonaBout(M2, pl, job.bout, job.seed * 1000, { difficulty: "easy" })
      : runPersonaBout(M, pl, job.bout, job.seed * 1000, { kit: job.kit === "ladder" ? "ladder" : undefined, difficulty: "easy" });
    parentPort.postMessage({ job, won: r.won, fightS: r.fightS, end: r.end });
  });
} else {
  const N = +(process.argv.find((x) => x.startsWith("--seeds="))?.split("=")[1] || 30);
  const TH = Math.min(10, +(process.argv.find((x) => x.startsWith("--threads="))?.split("=")[1] || 6));
  const jobs = [];
  for (const kit of ["starter", "ladder", "mine"]) for (const b of ["t4", "g1", "g4", "v1"]) for (let s = 1; s <= N; s++) jobs.push({ kit, bout: b, seed: s + 7000 });
  const res = []; let next = 0, live = 0;
  await new Promise((done) => { for (let i = 0; i < TH; i++) { const w = new Worker(fileURLToPath(import.meta.url)); live++;
    const feed = () => w.postMessage(next < jobs.length ? jobs[next++] : "quit");
    w.on("message", (m) => { res.push(m); feed(); }); w.on("exit", () => { if (--live === 0) done(); }); w.on("error", (e) => console.error(e)); feed(); } });
  fs.writeFileSync(path.join(HERE, "shots", "own2", "sim_kit.json"), JSON.stringify(res));
  const g = {}; for (const r of res) { const k = `${r.job.kit} ${r.job.bout}`; (g[k] = g[k] || []).push(r); }
  for (const [k, rs] of Object.entries(g)) console.log(k.padEnd(14), `won ${rs.filter((r) => r.won).length}/${rs.length}`);
}
