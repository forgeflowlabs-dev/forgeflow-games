// Whole-ladder scorecard (W04 track, "sim3"). One command, deterministic,
// worker threads, any sim root.
//
//   node tools/rig/sim_score.mjs [--root=<folder holding runtime/>] [--ref=<json>] [--tag=name]
//                                [--seeds=20] [--aiseeds=40] [--quiet]
//
// --root   default: this working tree. A committed export made with
//          `git archive HEAD games/colosseum/runtime ... | tar -x -C <scratch>`
//          is measured by exactly the same code.
// --ref    the committed sim's own run of this script (its json). Rules 1, 2,
//          6, 8 compare against it. Default tools/rig/runs/sim3_committed.json.
//          With no ref file the rules that need one print "no ref".
// --tag    writes tools/rig/runs/sim3_<tag>.json (default: "now").
//
// WHAT RUNS
//   ladder    all 33 ladder bouts x six personas x seeds, twice: the COMMITTED
//             personas (tools/rig/personas_committed.mjs, a verbatim copy of
//             git HEAD's personas.mjs; audit = the port of tools/rig/bot.js)
//             and the UPGRADED personas (tools/rig/personas.mjs, rules "w04":
//             novice and duelist upgraded; masher, audit, turtle, kiter as
//             committed). Fresh save, the real Match, keys into the root's
//             own input.js (tools/rig/sim_harness.mjs).
//   ai        the ladder's Brain on both sides, veteranus, every pair of the
//             seven archetypes the roster fields: sword+shield (murmillo),
//             curved sword (thraex), spear (hoplomachus), trident+net
//             (retiarius), two swords (dimachaerus), heavy (crupellarius),
//             boss (minotaur), x aiseeds.
//   beasts    t3 g2 v3 c2 with a Brain-driven kitted man (veteranus,
//             pressure; galea, manica, ocreae, scutum) x seeds.
//   degen     scripted degenerate players pressing keys through input.js on
//             t2, v1, c1 x seeds:
//               back       walks straight away from the man, never attacks
//               backclick  walks away; clicks when he is inside 2 m
//               inclick    walks in; clicks when he is inside 2 m
//               circle     side-steps round him (one direction); clicks inside 2 m
//               guardwalk  holds guard and walks in; never attacks
//               stepcd     walks in, quick-steps whenever the sim allows, clicks inside 2 m
//               stand      presses nothing
//   exhaust   per weapon: seconds until a man who attacks whenever able falls
//             below the exhaustion line, landing on a man who walks into him,
//             and swinging at the air.
//
// RULES (PASS/FAIL each; "worse"/"easier" are for the PLAYER; n = seeds)
//   1  no persona cell on any of the 33 bouts is more than 4 of 20 worse than
//      the committed sim with the committed personas, and none that was
//      winnable there is 0 now. Judged for both persona tables.
//   2  no masher or audit cell easier than committed by more than 1 of 20
//      (t1 is judged by rule 3 instead).
//   3  tutorial: masher, audit, novice 20/20 on t1 (both tables).
//   4  AI v AI: every pair's weaker side wins >= 20%; referee endings <= 2% for
//      sword pairs, <= 10% for pairs with a polearm; minimum distance between
//      the two never under 1.05 m; sword pairs in 1.8-2.7 m >= 70% of the
//      time neither attacks.
//   5  no degenerate player wins more than 10% at v1 or c1, and none wins on a
//      referee ruling on any of t2 v1 c1.
//   6  novice v1 inside 10-25%; novice worst-3-second loss (median over the
//      rank's duel bouts) no worse than committed at every rank. Both tables.
//   7  duelist: win rate over each rank's duel bouts does not rise from one
//      rank to the next harder one; referee endings <= 5% of his duel bouts.
//      Both tables.
//   8  beasts: every bout within 2 of 20 of committed.
//   9  exhaustion within 12 s for every weapon that chains (every weapon but
//      the joust lance on a sim without a move table), landing or not;
//      stated per-weapon bounds: rudis 12.5 s.
// "Duel bouts" are the ladder types single, champion and paegniarius.
// Exit code: 0 when every rule passes, 1 otherwise.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TREE = path.resolve(HERE, "..", "..");
const PERSONAS = ["masher", "audit", "turtle", "kiter", "novice", "duelist"];
const ARCH = { swordShield: "murmillo", curved: "thraex", spear: "hoplomachus", tridentNet: "retiarius", twoSwords: "dimachaerus", heavy: "crupellarius", boss: "minotaur" };
const BEASTS = ["t3", "g2", "v3", "c2"];
const DEGEN = ["back", "backclick", "inclick", "circle", "guardwalk", "stepcd", "stand"];
const DEGEN_BOUTS = ["t2", "v1", "c1"];
const DUEL_TYPES = new Set(["single", "champion", "paegniarius"]);
const EXHAUST_BOUND = { rudis: 12.5 };

// --- degenerate players (keys only, like every persona) ------------------------------
function steer(pad, wx, wz, lookYaw, invertStrafe) {   // personas.mjs / bot.js mapping
  const c = Math.cos(lookYaw), s = Math.sin(lookYaw);
  const mx = -(c * wx - s * wz) * (invertStrafe ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38);
  pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
function makeDegen(kind) {
  return {
    observe() {},
    decide(obs, pad) {
      const p = obs.self;
      let f = null, d = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const dd = Math.hypot(x.x - p.x, x.z - p.z); if (dd < d) { d = dd; f = x; } }
      if (!f) return;
      const wx = (f.x - p.x) / (d || 1), wz = (f.z - p.z) / (d || 1);
      const click = () => { if (d < 2.0 && p.canAttack()) pad.tap("KeyJ"); };
      switch (kind) {
        case "back": steer(pad, -wx, -wz, obs.lookYaw, obs.invertStrafe); break;
        case "backclick": steer(pad, -wx, -wz, obs.lookYaw, obs.invertStrafe); click(); break;
        case "inclick": steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); click(); break;
        case "circle": steer(pad, -wz, wx, obs.lookYaw, obs.invertStrafe); click(); break;
        case "guardwalk": pad.hold("ShiftLeft", true); steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); break;
        case "stepcd": steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); if (p.canAct && p.canAct() && p.stamina >= 22) pad.tap("Space"); click(); break;
        case "stand": break;
        default: throw new Error(`no degenerate script ${kind}`);
      }
    },
  };
}

if (!isMainThread) {
  const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
  const M = await H.loadRoot(workerData.root);
  const committed = await import(pathToFileURL(path.join(HERE, "personas_committed.mjs")).href);
  const upgraded = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
  const mk = (set, name, seed) => {
    const p = set === "committed" ? committed.makePersona(name, { seed }) : upgraded.makePersona(name, { seed, rules: "w04" });
    p.intents = p.intents || new Map(); p.notes = p.notes || [];
    return p;
  };
  parentPort.on("message", (t) => {
    const out = [];
    if (t.k === "cell") for (let s = 1; s <= t.seeds; s++) out.push(H.runPersonaBout(M, mk(t.set, t.persona, s), t.bout, s));
    else if (t.k === "ai") for (let s = 1; s <= t.seeds; s++) out.push(H.runAiBout(M, t.a, t.b, s));
    else if (t.k === "beast") for (let s = 1; s <= t.seeds; s++) out.push(H.runBeastBout(M, t.bout, s));
    else if (t.k === "degen") for (let s = 1; s <= t.seeds; s++) out.push(H.runPersonaBout(M, makeDegen(t.script), t.bout, s));
    else if (t.k === "exhaust") {
      const chains = M.weapons.movesOf ? (w) => M.weapons.movesOf(w).length > 1 : (w) => w.kind !== "lance";
      for (const w of Object.values(M.WEAPONS)) out.push({ ...H.runExhaust(M, w.id, true), air: H.runExhaust(M, w.id, false).at, chains: chains(w) });
    }
    parentPort.postMessage({ t, out });
  });
} else {
  const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
  const root = path.resolve(String(arg("root", TREE)));
  const seeds = +arg("seeds", 20), aiSeeds = +arg("aiseeds", 40);
  const tag = String(arg("tag", "now")).replace(/[^\w.-]/g, "_");
  const refFile = String(arg("ref", path.join(HERE, "runs", "sim3_committed.json")));
  const { LADDER } = await import(pathToFileURL(path.join(root, "runtime", "data", "roster.js")).href);
  const BOUTS = LADDER.map((d) => d.id);
  const ARMKIND = {};   // weapon kind per armatura, from the root's own table
  {
    const wm = await import(pathToFileURL(path.join(root, "runtime", "data", "weapons.js")).href);
    for (const [id, a] of Object.entries(wm.ARMATURAE)) ARMKIND[id] = wm.WEAPONS[a.weapon].kind;
  }
  const archIds = Object.values(ARCH);
  const pairs = [];
  for (let i = 0; i < archIds.length; i++) for (let j = i + 1; j < archIds.length; j++) pairs.push([archIds[i], archIds[j]]);

  // --ladder-only: only the committed-persona ladder (for large-seed win-rate
  // comparisons); prints the table and writes the json, judges no rules.
  const ladderOnly = !!arg("ladder-only");
  // --only=ai,beast,degen,exhaust,cell[:persona+persona][@bout+bout]  quick runs while tuning; rules
  // without their data print n/a, and the OVERALL line says PARTIAL. Not a scorecard.
  const only = arg("only") && arg("only") !== true ? String(arg("only")).split(",") : null;
  const want = (k) => !only || only.some((o) => o.split(/[:@]/)[0] === k);
  const cellSel = only && only.find((o) => o.startsWith("cell"));
  const cellPersonas = cellSel && cellSel.includes(":") ? cellSel.split(":")[1].split("@")[0].split("+") : null;
  const cellBouts = cellSel && cellSel.includes("@") ? cellSel.split("@")[1].split("+") : null;
  const tasks = [];
  if (want("cell")) for (const set of ladderOnly ? ["committed"] : ["committed", "upgraded"]) for (const persona of PERSONAS) for (const bout of BOUTS) {
    if ((cellPersonas && !cellPersonas.includes(persona)) || (cellBouts && !cellBouts.includes(bout))) continue;
    tasks.push({ k: "cell", set, persona, bout, seeds });
  }
  if (!ladderOnly) {
    if (want("ai")) for (const [a, b] of pairs) tasks.push({ k: "ai", a, b, seeds: aiSeeds });
    if (want("beast")) for (const bout of BEASTS) tasks.push({ k: "beast", bout, seeds });
    if (want("degen")) for (const script of DEGEN) for (const bout of DEGEN_BOUTS) tasks.push({ k: "degen", script, bout, seeds });
    if (want("exhaust")) tasks.push({ k: "exhaust" });
  }

  const results = new Map();
  const t0 = Date.now();
  // --from=<sim3 json>: re-judge a saved run against --ref without fighting again.
  const fromFile = arg("from") && arg("from") !== true ? String(arg("from")) : null;
  if (fromFile) {
    const J = JSON.parse(fs.readFileSync(fromFile, "utf8"));
    for (const t of tasks) {
      if (t.k === "cell") results.set(JSON.stringify(t), J.ladder[t.set][`${t.persona}|${t.bout}`]);
      else if (t.k === "ai") results.set(JSON.stringify(t), J.ai.find((x) => x.a === t.a && x.b === t.b).recs);
      else if (t.k === "beast") results.set(JSON.stringify(t), J.beasts[t.bout]);
      else if (t.k === "degen") results.set(JSON.stringify(t), J.degen[`${t.script}|${t.bout}`]);
      else results.set(JSON.stringify(t), J.exhaust);
    }
  } else await new Promise((resolve, reject) => {
    let next = 0;
    const n = Math.max(1, Math.min(os.cpus().length - 2, 14, tasks.length));
    const feed = (w) => { if (next < tasks.length) w.postMessage(tasks[next++]); else w.terminate(); };
    for (let i = 0; i < n; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { root } });
      w.on("message", ({ t, out }) => { results.set(JSON.stringify(t), out); if (results.size === tasks.length) resolve(); feed(w); });
      w.on("error", reject);
      feed(w);
    }
  });
  const get = (t) => results.get(JSON.stringify(t));
  if (ladderOnly) {
    const ladder = { committed: {} };
    for (const persona of PERSONAS) for (const bout of BOUTS) ladder.committed[`${persona}|${bout}`] = get({ k: "cell", set: "committed", persona, bout, seeds });
    const outFile = path.join(HERE, "runs", `sim3_${tag}.json`);
    fs.writeFileSync(outFile, JSON.stringify({ what: "sim3 ladder only (committed personas)", root, seeds, bouts: BOUTS, ladder }));
    console.log(`ladder only: ${PERSONAS.length} personas x ${BOUTS.length} bouts x ${seeds} seeds in ${((Date.now() - t0) / 1000).toFixed(0)} s; wrote ${path.relative(process.cwd(), outFile)}`);
    process.exit(0);
  }
  if (only) {
    const L = [];
    const Wq = (rs) => rs.filter((r) => r.won).length;
    const refq = fs.existsSync(refFile) ? JSON.parse(fs.readFileSync(refFile, "utf8")) : null;
    for (const t of tasks) {
      const rs = get(t);
      if (t.k === "cell") L.push(`${t.set.padEnd(9)} ${t.persona.padEnd(8)} ${t.bout.padEnd(4)} ${Wq(rs)}/${t.seeds}${refq ? ` (ref ${Wq(refq.ladder.committed[`${t.persona}|${t.bout}`])})` : ""}  referee ${rs.filter((r) => r.end === "referee").length}  median ${(rs.map((r) => r.fightS).sort((x, y) => x - y)[rs.length >> 1] || 0).toFixed(1)} s  w3 ${(rs.map((r) => r.worst3s).sort((x, y) => x - y)[rs.length >> 1] * 100).toFixed(0)}%  band ${(rs.reduce((q, r) => q + (r.idleBand || 0) * r.idleN, 0) / Math.max(1, rs.reduce((q, r) => q + r.idleN, 0)) * 100).toFixed(0)}%`);
      else if (t.k === "ai") { const idle = rs.reduce((q, r) => q + r.idleN, 0), band = rs.reduce((q, r) => q + (r.idleBand || 0) * r.idleN, 0); L.push(`ai ${(t.a + " v " + t.b).padEnd(26)} ${rs.filter((r) => r.aWon).length}-${rs.filter((r) => r.bWon).length} referee ${rs.filter((r) => r.end === "referee").length}/${rs.length} min ${Math.min(...rs.map((r) => r.minHostile)).toFixed(2)} band ${idle ? Math.round(100 * band / idle) : "-"}% median ${(rs.map((r) => r.fightS).sort((x, y) => x - y)[rs.length >> 1]).toFixed(1)} s`); }
      else if (t.k === "beast") L.push(`beast ${t.bout} ${Wq(rs)}/${t.seeds}${refq ? ` (ref ${Wq(refq.beasts[t.bout])})` : ""}`);
      else if (t.k === "degen") L.push(`degen ${t.script.padEnd(10)} ${t.bout} ${Wq(rs)}/${t.seeds} by referee ${rs.filter((r) => r.won && r.end === "referee").length}`);
      else L.push("exhaust " + rs.map((e) => `${e.weapon} ${e.at ?? "never"}/${e.air ?? "never"}`).join(", "));
    }
    L.push(`PARTIAL run (--only), not a scorecard; ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    console.log(L.join(String.fromCharCode(10)));
    process.exit(0);
  }
  const ladder = { committed: {}, upgraded: {} };
  for (const set of ["committed", "upgraded"]) for (const persona of PERSONAS) for (const bout of BOUTS) ladder[set][`${persona}|${bout}`] = get({ k: "cell", set, persona, bout, seeds });
  const ai = pairs.map(([a, b]) => ({ a, b, recs: get({ k: "ai", a, b, seeds: aiSeeds }) }));
  const beasts = Object.fromEntries(BEASTS.map((b) => [b, get({ k: "beast", bout: b, seeds })]));
  const degen = {};
  for (const script of DEGEN) for (const bout of DEGEN_BOUTS) degen[`${script}|${bout}`] = get({ k: "degen", script, bout, seeds });
  const exhaust = get({ k: "exhaust" });

  const run = { what: "sim3 whole-ladder scorecard", root, seeds, aiSeeds, bouts: BOUTS, ladder, ai, beasts, degen, exhaust };
  const body = JSON.stringify(run);
  const hash = crypto.createHash("sha256").update(JSON.stringify({ ladder, ai, beasts, degen, exhaust })).digest("hex").slice(0, 16);
  run.hash = hash;
  const outFile = path.join(HERE, "runs", `sim3_${tag}.json`);
  fs.writeFileSync(outFile, JSON.stringify(run));
  const ref = fs.existsSync(refFile) && path.resolve(refFile) !== path.resolve(outFile) ? JSON.parse(fs.readFileSync(refFile, "utf8")) : (path.resolve(refFile) === path.resolve(outFile) ? JSON.parse(body) : null);

  // ---- rules ----------------------------------------------------------------------
  const W = (recs) => recs.filter((r) => r.won).length;
  const rankOf = Object.fromEntries(LADDER.map((d) => [d.id, d.rank]));
  const typeOf = Object.fromEntries(LADDER.map((d) => [d.id, d.type]));
  const ranks = [...new Set(LADDER.map((d) => d.rank))];
  const duelBouts = BOUTS.filter((b) => DUEL_TYPES.has(typeOf[b]));
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const refCell = (p, b) => ref && ref.ladder.committed[`${p}|${b}`];
  const L = [];
  const verdicts = [];
  const rule = (id, ok, text) => { verdicts.push({ id, ok }); L.push(`${ok === null ? "n/a " : ok ? "PASS" : "FAIL"}  ${id}  ${text}`); };
  const pct = (x) => `${Math.round(x * 100)}%`;

  L.push(`SIM3 SCORECARD  root ${root}`);
  L.push(`  seeds ${seeds} (ladder, beasts, degenerate), ${aiSeeds} (AI v AI); ref ${ref ? refFile : "none"}; run hash ${hash}; ${((Date.now() - t0) / 1000).toFixed(0)} s wall`);
  for (const set of ["committed", "upgraded"]) {
    L.push(`\n-- ${set.toUpperCase()} personas: wins of ${seeds} per bout (ref: committed sim, committed personas, in brackets where different)`);
    L.push("          " + BOUTS.map((b) => b.padStart(4)).join(""));
    for (const p of PERSONAS) L.push(`  ${p.padEnd(8)}` + BOUTS.map((b) => { const w = W(ladder[set][`${p}|${b}`]); const r = refCell(p, b) ? W(refCell(p, b)) : null; return (r === null || r === w ? String(w) : `${w}`).padStart(4); }).join(""));
    if (ref) L.push(`  delta   ` + "(rows: now minus ref)");
    if (ref) for (const p of PERSONAS) L.push(`  ${p.padEnd(8)}` + BOUTS.map((b) => { const d = W(ladder[set][`${p}|${b}`]) - W(refCell(p, b)); return (d === 0 ? "." : (d > 0 ? "+" : "") + d).padStart(4); }).join(""));
  }
  L.push("");
  for (const set of ["committed", "upgraded"]) {
    const tagS = set === "committed" ? "[committed personas]" : "[upgraded personas]";
    if (!ref) { rule("1", null, `${tagS} no ref`); continue; }
    const bad = [];
    for (const p of PERSONAS) for (const b of BOUTS) {
      const w = W(ladder[set][`${p}|${b}`]), r = W(refCell(p, b));
      if (w < r - 4 || (r > 0 && w === 0)) bad.push(`${p} ${b} ${w} (${r})`);
    }
    rule("1", bad.length === 0, `${tagS} cells >4 worse or now unwinnable: ${bad.length ? bad.join(", ") : "none"}`);
  }
  if (ref) {
    const bad = [];
    for (const p of ["masher", "audit"]) for (const b of BOUTS) {
      if (b === "t1") continue;
      const w = W(ladder.committed[`${p}|${b}`]), r = W(refCell(p, b));
      if (w > r + 1) bad.push(`${p} ${b} ${w} (${r})`);
    }
    rule("2", bad.length === 0, `masher/audit cells easier by >1: ${bad.length ? bad.join(", ") : "none"}`);
  } else rule("2", null, "no ref");
  for (const set of ["committed", "upgraded"]) {
    const t1 = ["masher", "audit", "novice"].map((p) => [p, W(ladder[set][`${p}|t1`]), ladder[set][`${p}|t1`].filter((r) => r.end === "referee").length]);
    rule("3", t1.every(([, w]) => w === seeds), `[${set}] t1 ` + t1.map(([p, w, rf]) => `${p} ${w}/${seeds} (referee ${rf})`).join(", "));
  }
  {
    const swordKinds = new Set(["sword", "curved", "dual"]);
    const isSwordPair = (a, b) => [a, b].every((x) => swordKinds.has(ARMKIND[x]));
    const lines = []; let ok = true;
    for (const { a, b, recs } of ai) {
      const n = recs.length, wa = recs.filter((r) => r.aWon).length, wb = recs.filter((r) => r.bWon).length, rf = recs.filter((r) => r.end === "referee").length;
      const minD = Math.min(...recs.map((r) => r.minHostile));
      const idle = recs.reduce((s, r) => s + r.idleN, 0), band = recs.reduce((s, r) => s + (r.idleBand || 0) * r.idleN, 0);
      const sword = isSwordPair(a, b);
      const okP = Math.min(wa, wb) >= 0.2 * n && rf <= (sword ? 0.02 : 0.10) * n && minD >= 1.05 - 1e-9 && (!sword || band / idle >= 0.70);
      if (!okP) ok = false;
      lines.push(`     ${okP ? "ok  " : "MISS"} ${(a + " v " + b).padEnd(26)} ${String(wa).padStart(2)}-${String(wb).padEnd(2)} referee ${String(rf).padStart(2)}/${n} (${sword ? "sword, <=2%" : "polearm, <=10%"})  min ${minD.toFixed(2)} m  band ${idle ? pct(band / idle) : "-"}  median ${med(recs.map((r) => r.fightS)).toFixed(1)} s`);
    }
    rule("4", ok, `AI v AI, ${ai.length} pairs x ${aiSeeds} seeds (veteranus)`); L.push(...lines);
  }
  {
    const lines = []; let ok = true;
    for (const script of DEGEN) {
      const row = DEGEN_BOUTS.map((b) => { const rs = degen[`${script}|${b}`]; const w = W(rs), rw = rs.filter((r) => r.won && r.end === "referee").length; if ((b !== "t2" && w > 0.1 * seeds) || rw > 0) ok = false; return `${b} ${w}/${seeds}${rw ? ` (${rw} by referee)` : ""}`; });
      lines.push(`     ${script.padEnd(10)} ${row.join("   ")}`);
    }
    rule("5", ok, `degenerate players (v1, c1 <= 10%; no referee wins on t2 v1 c1)`); L.push(...lines);
  }
  const rankMedianW3 = (cells, p) => Object.fromEntries(ranks.map((rk) => { const xs = []; for (const b of duelBouts) if (rankOf[b] === rk) for (const r of cells[`${p}|${b}`]) xs.push(r.worst3s); return [rk, xs.length ? med(xs) : null]; }));
  for (const set of ["committed", "upgraded"]) {
    const v1 = W(ladder[set]["novice|v1"]);
    const now = rankMedianW3(ladder[set], "novice"), was = ref ? rankMedianW3(ref.ladder.committed, "novice") : null;
    const worse = was ? ranks.filter((rk) => now[rk] !== null && was[rk] !== null && Math.round(now[rk] * 100) > Math.round(was[rk] * 100)) : [];
    rule("6", v1 >= 0.10 * seeds && v1 <= 0.25 * seeds && (was ? worse.length === 0 : true), `[${set}] novice v1 ${v1}/${seeds} = ${pct(v1 / seeds)} (band 10-25%); worst-3 s median by rank ` + ranks.map((rk) => `${rk} ${now[rk] === null ? "-" : pct(now[rk])}${was && was[rk] !== null ? `(${pct(was[rk])})` : ""}`).join(" "));
  }
  for (const set of ["committed", "upgraded"]) {
    const rate = ranks.map((rk) => { let w = 0, n = 0; for (const b of duelBouts) if (rankOf[b] === rk) { const rs = ladder[set][`duelist|${b}`]; w += W(rs); n += rs.length; } return [rk, n ? w / n : null]; }).filter(([, x]) => x !== null);
    let mono = true; for (let i = 1; i < rate.length; i++) if (rate[i][1] > rate[i - 1][1] + 1e-9) mono = false;
    let rf = 0, n = 0; for (const b of duelBouts) { const rs = ladder[set][`duelist|${b}`]; rf += rs.filter((r) => r.end === "referee").length; n += rs.length; }
    rule("7", mono && rf <= 0.05 * n, `[${set}] duelist win rate by rank ${rate.map(([rk, x]) => `${rk} ${pct(x)}`).join(" > ")}; referee ${rf}/${n} = ${pct(rf / n)}`);
  }
  if (ref) {
    const row = BEASTS.map((b) => [b, W(beasts[b]), W(ref.beasts[b])]);
    rule("8", row.every(([, w, r]) => Math.abs(w - r) <= 2), `beasts ` + row.map(([b, w, r]) => `${b} ${w}/${seeds} (${r})`).join("  "));
  } else rule("8", null, "beasts " + BEASTS.map((b) => `${b} ${W(beasts[b])}/${seeds}`).join("  ") + " (no ref)");
  {
    const bad = [];
    const parts = exhaust.map((e) => {
      const bound = EXHAUST_BOUND[e.weapon] || 12;
      const ok = !e.chains || (e.at !== null && e.at <= bound && e.air !== null && e.air <= bound && e.hits > 0);
      if (!ok) bad.push(e.weapon);
      return `${e.weapon} ${e.at ?? "never"}/${e.air ?? "never"}${e.chains ? "" : " (no chain)"}${e.hits ? "" : " NO HITS"}`;
    });
    rule("9", bad.length === 0, `exhaustion s landing/air: ${parts.join(", ")}${bad.length ? "; over bound: " + bad.join(", ") : ""}`);
  }
  // spacing over the whole ladder, for the record
  let minL = Infinity, maxE = 0, rev = 0, pinned = 0;
  for (const set of ["committed"]) for (const k of Object.keys(ladder[set])) for (const r of ladder[set][k]) { if (r.minHostile !== null) minL = Math.min(minL, r.minHostile); maxE = Math.max(maxE, r.maxEllipse || 0); rev += r.pushReversals || 0; pinned = Math.max(pinned, r.maxPinnedS || 0); }
  L.push(`\n  ladder spacing (committed personas): minimum distance between two hostile men ${minL.toFixed(3)} m; max ellipse norm ${maxE.toFixed(3)}; push reversals ${rev}; longest pinned ${pinned.toFixed(2)} s`);
  const pass = verdicts.filter((v) => v.ok !== null).every((v) => v.ok);
  L.push(`\nOVERALL ${pass ? "PASS" : "FAIL"}   (failing rules: ${[...new Set(verdicts.filter((v) => v.ok === false).map((v) => v.id))].join(", ") || "none"})   wrote ${path.relative(process.cwd(), outFile)}`);
  console.log(L.join("\n"));
  process.exit(pass ? 0 : 1);
}
