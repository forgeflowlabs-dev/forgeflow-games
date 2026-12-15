// Finish lane (2026-12-07): a quick parallel sweep for tuning (NOT the ruler; the ruler is sim_targets.mjs).
// node fin_sweep.mjs --players=mash,walkclick,honest,novice,duelist --bouts=t2,g1,v1 --diff=easy --seeds=20 [--mercy=0]
//   [--knobs='{"DIFFICULTY":{"easyEnemyDamage":0.8},"DUELAI":{...},"DUEL":{...}}'] [--threads=10] [--seedbase=0]
// Players: the critic's own_players.mjs (mash, walkclick, honest, holdguard, standtap, rollaway) and the
// ruler's personas (novice, duelist, masher, audit, turtle, kiter) with rules "duel".
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
if (!isMainThread) {
  const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
  const M = await H.loadRoot(ROOT);
  const K = workerData.knobs || {};
  if (K.DIFFICULTY) Object.assign(M.DIFFICULTY, K.DIFFICULTY);
  if (K.DUELAI) Object.assign(M.ai.DUELAI, K.DUELAI);
  if (K.DUEL) Object.assign(M.weapons.DUEL, K.DUEL);
  if (K.ARCHETYPE) for (const [r, o] of Object.entries(K.ARCHETYPE)) Object.assign(M.ai.ARCHETYPE[r], o);
  if (K.CHAMP) for (const [id, o] of Object.entries(K.CHAMP)) Object.assign(M.CHAMPIONS.find((c) => c.id === id), o);
  // K.BOUT { v4: { "tertiarius.hpMult": 0.8, "opponents.0.hpMult": 0.85 } }
  if (K.BOUT) for (const [id, o] of Object.entries(K.BOUT)) { const d = M.LADDER.find((x) => x.id === id); for (const [k, v] of Object.entries(o)) { const ps = k.split("."); let t = d; for (const q of ps.slice(0, -1)) t = t[q]; t[ps[ps.length - 1]] = v; } }
  if (K.DUEL_RANK) for (const [r, o] of Object.entries(K.DUEL_RANK)) Object.assign(M.ai.DUEL_RANK[r], o);
  const CP = await import(pathToFileURL(path.join(HERE, "fin_players.mjs")).href);
  const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
  parentPort.on("message", (j) => {
    if (j === "quit") process.exit(0);
    let pl;
    if (CP.PLAYERS[j.player]) pl = CP.PLAYERS[j.player](j.seed * 31);
    else { pl = P.makePersona(j.player, { seed: j.seed, rules: "duel" }); pl.intents = pl.intents || new Map(); pl.notes = pl.notes || []; }
    const r = H.runPersonaBout(M, pl, j.bout, CP.PLAYERS[j.player] ? j.seed * 1000 : j.seed, { kit: "ladder", difficulty: j.diff, mercy: j.mercy });
    parentPort.postMessage({ j, won: r.won, end: r.end, fightS: r.fightS, worst3sRaw: r.worst3sRaw });
  });
} else {
  const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  const players = arg("players", "mash,walkclick,honest,novice").split(",");
  const bouts = arg("bouts", "t2,g1,t4,v1").split(",");
  const diffs = arg("diff", "easy").split(",");
  const N = +arg("seeds", 20), base = +arg("seedbase", 0), mercy = +arg("mercy", 0);
  const TH = Math.min(10, +arg("threads", 10));
  const knobs = JSON.parse(arg("knobs", "{}"));
  const jobs = [];
  for (const diff of diffs) for (const p of players) for (const b of bouts) for (let s = 1; s <= N; s++) jobs.push({ player: p, bout: b, diff, seed: base + s, mercy });
  const res = []; let next = 0, live = 0;
  await new Promise((done) => {
    for (let i = 0; i < Math.min(TH, jobs.length); i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { knobs } }); live++;
      const feed = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else w.postMessage("quit"); };
      w.on("message", (m) => { res.push(m); feed(); });
      w.on("exit", () => { if (--live === 0) done(); });
      w.on("error", (e) => console.error(e));
      feed();
    }
  });
  const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
  console.log(`knobs ${JSON.stringify(knobs)} seeds ${N} mercy ${mercy}`);
  for (const diff of diffs) {
    console.log(`  ${diff.padEnd(10)}` + bouts.map((b) => b.padStart(10)).join(""));
    for (const p of players) {
      const row = bouts.map((b) => { const rs = res.filter((r) => r.j.player === p && r.j.bout === b && r.j.diff === diff); const w = rs.filter((r) => r.won).length; return `${w}/${rs.length} ${Math.round(med(rs.map((r) => r.fightS)) || 0)}s`.padStart(10); });
      console.log(`  ${p.padEnd(10)}` + row.join(""));
    }
  }
}
