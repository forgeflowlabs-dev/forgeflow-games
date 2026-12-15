// W04 finishing pass: the whole ruler in one run, with a scorecard.
//
//   node tools/rig/w04b_score.mjs [--tag=name] [--personas=old] [--seeds=40] [--quiet] [--brief]
//        [--set=RANK.tiro.riposte=0.4,RHYTHM.breakBase=1.2,...]
// --set tries a value WITHOUT editing the game: it overwrites fields of the
// tables ai.js exports (RANK, RHYTHM, SKILL, STYLE) and combat.js / weapons.js
// export (FEEL, MEASURE, FOOTWORK, STAMINA) inside the worker threads only.
// It is for sweeps while tuning; a number is real only once it is in the source
// and the run is repeated without --set. The scorecard prints what was set.
//
// Runs, in parallel worker threads (the fights are independent and each is
// deterministic, so the order they run in cannot change a number):
//   - the persona table: six personas x t1 t2 g1 v1 p4 c1 l2 x seeds, exactly
//     the fights `probe_duel.mjs --baseline` runs (same runBout, same seeds);
//   - AI against AI on the five weapon pairs (probe_duel.mjs --ai);
//   - the four beast bouts with a Brain-driven kitted player (w04b_beasts.mjs).
// Writes tools/rig/runs/w04b_<tag>.json in the --baseline file format (so
// w04b_compare.mjs reads it) and prints each finishing criterion (B..I of the
// task) against the pre-W04 baseline in tools/rig/baselines.
//
// It judges nothing by itself: it prints the numbers and marks each line
// ok / MISS so a run can be read at a glance. Exit code is always 0.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOUTS = ["t1", "t2", "g1", "v1", "p4", "c1", "l2"];
const PERSONAS = ["masher", "audit", "turtle", "kiter", "novice", "duelist"];
const BEASTS = ["t3", "g2", "v3", "c2"];
const DT = 1 / 60;

if (!isMainThread) {
  const { runBout, runAiBout } = await import("../probe_duel.mjs");
  const { Match, STATE } = await import("../../runtime/sim/match.js");
  const { Inventory } = await import("../../runtime/sim/inventory.js");
  const { LADDER } = await import("../../runtime/data/roster.js");
  const aiMod = await import("../../runtime/sim/ai.js");
  const { Brain } = aiMod;
  {
    const combatMod = await import("../../runtime/sim/combat.js");
    const weaponsMod = await import("../../runtime/data/weapons.js");
    const tables = { HOLD: aiMod.HOLD, RANK: aiMod.RANK, RHYTHM: aiMod.RHYTHM, SKILL: aiMod.SKILL, STYLE: aiMod.STYLE, FEEL: combatMod.FEEL,
      MEASURE: weaponsMod.MEASURE, FOOTWORK: weaponsMod.FOOTWORK, STAMINA: weaponsMod.STAMINA, MOVE_CLASSES: weaponsMod.MOVE_CLASSES, WEAPONS: weaponsMod.WEAPONS };
    for (const kv of (workerData && workerData.set) || []) {
      const [path_, val] = kv.split("=");
      const keys = path_.split(".");
      let o = tables[keys[0]];
      if (!o) throw new Error(`--set: no table ${keys[0]}`);
      for (const k of keys.slice(1, -1)) { o = o[k]; if (o === undefined) throw new Error(`--set: bad path ${path_}`); }
      const last = keys[keys.length - 1];
      if (!(last in o)) throw new Error(`--set: ${path_} does not exist`);
      o[last] = Number(val);
    }
  }
  const beast = (id, seed) => {
    const def = LADDER.find((d) => d.id === id);
    const inv = new Inventory();
    inv.gold = 5000;
    for (const a of ["galea", "manica", "ocreae"]) inv.buy("armour", a);
    inv.buy("shield", "scutum");
    inv.equip("helmet", "galea"); inv.equip("arm", "manica"); inv.equip("legs", "ocreae"); inv.equip("shield", "scutum");
    const m = new Match({ def, inventory: inv, seed });
    m.start();
    let pBrain = null, t = 0;
    while (t < 300 && m.state !== STATE.DONE) {
      let cmd = {};
      if (m.state === STATE.FIGHT) {
        if (!pBrain) pBrain = new Brain(m.player, { skill: "veteranus", style: "pressure", seed: seed * 31, combat: m.combat });
        cmd = pBrain.update(DT);
      }
      m.update(DT, cmd);
      t += DT;
    }
    return { won: !!(m.verdict && m.verdict.playerWon), done: m.state === STATE.DONE };
  };
  parentPort.on("message", (task) => {
    let out;
    if (task.kind === "cell") {
      out = [];
      for (let s = 1; s <= task.seeds; s++) out.push(runBout({ persona: task.persona, bout: task.bout, seed: s, rules: task.rules }));
    } else if (task.kind === "ai") {
      out = [];
      for (let s = 1; s <= task.seeds; s++) out.push(runAiBout({ a: task.a, b: task.b, skill: "veteranus", seed: s }));
    } else {
      out = [];
      for (let s = 1; s <= 30; s++) out.push(beast(task.bout, s));
    }
    parentPort.postMessage({ task, out });
  });
} else {
  const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
  const seeds = +arg("seeds", 40);
  const rules = arg("personas") === "old" ? "pre_w04" : "w04";
  const tag = String(arg("tag", "now"));
  const sets = arg("set") && arg("set") !== true ? String(arg("set")).split(",") : [];
  const { aggregate, printTables, AI_PAIRS } = await import("../probe_duel.mjs");

  const tasks = [];
  for (const persona of PERSONAS) for (const bout of BOUTS) tasks.push({ kind: "cell", persona, bout, seeds, rules });
  for (const [a, b] of AI_PAIRS) tasks.push({ kind: "ai", a, b, seeds });
  for (const bout of BEASTS) tasks.push({ kind: "beast", bout });
  const results = new Map();
  const t0 = Date.now();
  await new Promise((resolve, reject) => {
    let next = 0, live = 0;
    const n = Math.max(1, Math.min(os.cpus().length - 2, 12, tasks.length));
    const feed = (w) => { if (next < tasks.length) { live++; w.postMessage(tasks[next++]); } else w.terminate(); };
    for (let i = 0; i < n; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { argv: process.argv.slice(2), workerData: { set: sets } });
      w.on("message", ({ task, out }) => { results.set(JSON.stringify(task), out); live--; feed(w); if (results.size === tasks.length) resolve(); });
      w.on("error", reject);
      feed(w);
    }
  });

  const cells = [], all = [];
  for (const persona of PERSONAS) for (const bout of BOUTS) {
    const recs = results.get(JSON.stringify({ kind: "cell", persona, bout, seeds, rules }));
    all.push(...recs); cells.push(aggregate(recs));
  }
  const ai = AI_PAIRS.map(([a, b]) => aggregate(results.get(JSON.stringify({ kind: "ai", a, b, seeds }))));
  const beasts = Object.fromEntries(BEASTS.map((b) => [b, results.get(JSON.stringify({ kind: "beast", bout: b }))]));

  const file = path.join(HERE, "runs", `w04b_${tag.replace(/[^\w.-]/g, "_")}.json`);
  fs.writeFileSync(file, JSON.stringify({
    what: "W04 finishing pass: persona table + AI against AI + beast bouts", seeds: `1..${seeds}`, bouts: BOUTS, personas: PERSONAS, personaRules: rules,
    aggregates: cells,
    boutsRecords: all.map((r) => { const { dist, ...rest } = r; const { hist, ...d } = dist; return { ...rest, dist: d }; }),
    ai, beasts: Object.fromEntries(BEASTS.map((b) => [b, beasts[b].filter((r) => r.won).length])),
  }, null, 1));

  if (!arg("quiet")) printTables(cells);

  // ---- the scorecard -------------------------------------------------------
  const pre = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(HERE, "baselines", "duel_baseline_2026-11-30_pre_w04.json.gz"))).toString("utf8"));
  const recsOf = (j, p, b) => j.filter((r) => r.persona === p && r.bout === b);
  const W = (p, b) => recsOf(all, p, b).filter((r) => r.won).length;
  const W0 = (p, b) => recsOf(pre.boutsRecords, p, b).filter((r) => r.won).length;
  const A = (p, b) => cells.find((c) => c.persona === p && c.bout === b);
  const A0 = (p, b) => pre.aggregates.find((c) => c.persona === p && c.bout === b);
  const ref = (p, b) => A(p, b).ends.referee || 0;
  const L = [];
  const line = (okay, s) => L.push(`  ${okay ? "ok  " : "MISS"} ${s}`);
  L.push(`\nSCORECARD (${rules === "w04" ? "upgraded" : "OLD"} personas, ${seeds} seeds; "pre" = the pre-W04 baseline file)${sets.length ? "  *** TRIAL VALUES, NOT IN THE SOURCE: " + sets.join(", ") + " ***" : ""}`);
  L.push(" B  the tutorial is safe");
  for (const p of ["masher", "audit", "novice"]) {
    const rs = recsOf(all, p, "t1");
    const low = Math.min(...rs.map((r) => r.minHpFrac.P));
    line(W(p, "t1") === seeds && ref(p, "t1") === 0, `${p} t1 ${W(p, "t1")}/${seeds}, referee ${ref(p, "t1")}, median ${A(p, "t1").fightS.median} s, lowest student health ${(low * 100).toFixed(0)}%, pulled blows ${rs.reduce((s, r) => s + (r.pulled || 0), 0)}`);
  }
  L.push(" C  early game: novice not harder than pre, masher / audit not easier; novice v1 in 10-25%; novice worst 3 s loss no worse than pre");
  for (const b of ["t1", "t2", "g1"]) line(W("novice", b) >= W0("novice", b), `novice ${b} ${W("novice", b)}/${seeds} (pre ${W0("novice", b)})`);
  for (const p of ["masher", "audit"]) for (const b of ["t2", "g1"]) line(W(p, b) <= W0(p, b), `${p} ${b} ${W(p, b)}/${seeds} (pre ${W0(p, b)})`);
  line(W("novice", "v1") >= 4 && W("novice", "v1") <= 10, `novice v1 ${W("novice", "v1")}/${seeds} = ${(100 * W("novice", "v1") / seeds).toFixed(1)}% (band 10-25%, pre ${W0("novice", "v1")})`);
  for (const b of BOUTS) {
    const now = A("novice", b).worst3s.P, was = A0("novice", b).worst3s.P;
    line(now.median <= was.median + 1e-9, `novice ${b} worst 3 s loss median ${Math.round(now.median * 100)}% (pre ${Math.round(was.median * 100)}%), max ${Math.round(now.max * 100)}% (pre ${Math.round(was.max * 100)}%)`);
  }
  L.push(" D  no masher / audit cell easier than pre");
  for (const p of ["masher", "audit"]) line(BOUTS.every((b) => W(p, b) <= W0(p, b) || b === "t1"), `${p}: ` + BOUTS.map((b) => `${b} ${W(p, b)}(${W0(p, b)})`).join("  "));
  L.push(" E  spacing: duelist in 1.8-2.7 m while neither attacks >= 70%; AI v AI sword pairs >= 70% (aim 75%); minimum distance >= 1.05 m");
  for (const b of BOUTS) {
    const c = A("duelist", b);
    line(c.distIdle.share18to27 >= 0.70, `duelist ${b} in band ${Math.round(c.distIdle.share18to27 * 100)}%  idle median ${c.distIdle.medianOfBouts} m  min ${c.minDist.min} m  wins ${W("duelist", b)}/${seeds} (pre ${W0("duelist", b)})  median ${c.fightS.median} s  exchanges ${c.exchanges.median}  referee ${c.ends.referee || 0}`);
  }
  for (const p of ["masher", "audit", "novice"]) L.push(`       ${p} idle-distance median by bout: ` + BOUTS.map((b) => `${b} ${A(p, b).distIdle.medianOfBouts}`).join("  ") + `   in band %: ` + BOUTS.map((b) => Math.round(A(p, b).distIdle.share18to27 * 100)).join(" "));
  const minAll = Math.min(...cells.map((c) => c.minDist.min), ...ai.map((c) => c.minDist.min));
  line(minAll >= 1.05 - 1e-9, `minimum distance over every fight ${minAll} m`);
  ai.forEach((c, i) => {
    const sword = i < 3;
    const refs = c.ends.referee || 0;
    const okay = sword ? c.distIdle.share18to27 >= 0.70 && refs / c.n <= 0.02 : refs <= [5, 16][i - 3];
    line(okay, `${c.persona} ${c.bout}: in band ${Math.round(c.distIdle.share18to27 * 100)}%  min ${c.minDist.min} m  referee ${refs}/${c.n}${sword ? " (<= 2%)" : ` (W04: ${[5, 16][i - 3]})`}  median ${c.fightS.median} s  exchanges ${c.exchanges.median}  first-named won ${Math.round(c.winRate * 100)}%`);
  });
  L.push(" H  beast bouts, Brain-driven kitted player, 30 seeds (pre: t3 10, g2 9, v3 8, c2 0; within one)");
  const preBeast = { t3: 10, g2: 9, v3: 8, c2: 0 };
  for (const b of BEASTS) { const w = beasts[b].filter((r) => r.won).length; line(Math.abs(w - preBeast[b]) <= 1, `${b} ${w}/30 (pre ${preBeast[b]})`); }
  L.push(" other rows (not criteria): " + ["turtle", "kiter", "duelist"].map((p) => `${p} ` + BOUTS.map((b) => `${b} ${W(p, b)}(${W0(p, b)})`).join(" ")).join("  |  "));
  L.push(`\n  wrote ${path.relative(process.cwd(), file)}  (${((Date.now() - t0) / 1000).toFixed(1)} s wall)`);
  if (arg("brief")) {
    const wl = (p) => BOUTS.map((b) => `${b} ${W(p, b)}(${W0(p, b)})`).join(" ");
    const w3 = BOUTS.map((b) => `${b} ${Math.round(A("novice", b).worst3s.P.median * 100)}(${Math.round(A0("novice", b).worst3s.P.median * 100)})`).join(" ");
    console.log(`${sets.join(",") || "source"} [${rules}]\n  novice ${wl("novice")}\n  masher ${wl("masher")}\n  audit  ${wl("audit")}\n  duelist ${wl("duelist")}\n  novice w3 median ${w3}\n  t1 referee m/a/n ${ref("masher", "t1")}/${ref("audit", "t1")}/${ref("novice", "t1")}` +
      `  duelist band ${BOUTS.map((b) => Math.round(A("duelist", b).distIdle.share18to27 * 100)).join(" ")} ref ${BOUTS.map((b) => A("duelist", b).ends.referee || 0).join(" ")}\n  ai band ${ai.map((c) => Math.round(c.distIdle.share18to27 * 100)).join(" ")} ref ${ai.map((c) => c.ends.referee || 0).join(" ")}  beasts ${BEASTS.map((b) => beasts[b].filter((r) => r.won).length).join(" ")} (10 9 8 0)`);
    process.exit(0);
  }
  console.log(L.join("\n"));
  process.exit(0);
}
