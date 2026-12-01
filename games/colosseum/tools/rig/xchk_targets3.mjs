// sim_targets — the duel rules judged in TARGET MODE (duel_rules lane, 2026-12-01).
//
// sim_card.mjs judges a change against the committed game ("nothing worse than
// the old rules"). The old rules are a fragile equilibrium and a bad reference
// (walk forward and click wins), so the rework is judged here against the
// design's own targets instead (COMBAT_DIRECTION 8.3, 4.10, 5.2, the brief's
// T1-T11). sim_card stays available for the "versus committed" reading.
//
//   node tools/rig/sim_targets.mjs run   --root=<folder holding runtime/> --tag=<name> [--seeds=100] [--quick]
//        Plays everything on TWO independent seed sets (1..seeds and 101..100+seeds)
//        and writes tools/rig/runs/tgt_<tag>.json.gz. --quick: upgraded personas,
//        AI pairs, cheap players and beasts on set A only (no committed table, no
//        ablation, no probes): a tuning run, it prints PARTIAL.
//   node tools/rig/sim_targets.mjs judge --now=<card> [--ref=<card of the committed sim>]
//        Prints PASS / WITHIN TOLERANCE / FAIL for T1-T11 with the numbers, for each
//        seed set and for both together; the verdict of a target is the worse of the
//        two sets. With --ref, also the committed-sim reading of each number.
//   node tools/rig/sim_targets.mjs run ... --judge [--ref=<card>]   both in one go.
//   node tools/rig/sim_targets.mjs cells --root=<r> --cells=duelist|v1,novice|g1,cheap:inclick|v1,ai:murmillo|thraex,abl:kick|v1
//        a partial run for tuning (set A, upgraded personas), prints wins per cell.
//
// WHAT RUNS (every fight a pure function of root, kind, arguments and seed; nothing stubbed:
// sim_harness.mjs drives the root's own Match / Input / Brain)
//   ladder    all 33 bouts x six personas: the COMMITTED personas (personas_committed.mjs,
//             git HEAD, verbatim) and the UPGRADED ones (personas.mjs, rules "duel").
//   ablation  the upgraded duelist with one verb removed, on the duel bouts t2..l3.
//   ai        the ladder Brain on both sides at veteranus, 21 archetype pairs.
//   beasts    t3 g2 v3 c2 with a Brain-driven kitted man.
//   cheap     ten cheap players through the real input path on t1 and every duel bout.
//   exhaust   per weapon, seconds until a man attacking whenever able is spent.
//   probes    combat, match, joust, attributes, inventory, blacksmith of that root.
//
// THE NOISE BAND. Each number is measured on two independent 100-seed sets. The band
// stated for a family is the largest difference between the two sets over its cells
// (wins of 100). A target "WITHIN TOLERANCE" is either the brief's stated tolerance or,
// where the brief states none, a miss no larger than that measured band.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TREE = path.resolve(HERE, "..", "..");
const PERSONAS = ["masher", "audit", "turtle", "kiter", "novice", "duelist"];
const ARCH = ["murmillo", "thraex", "hoplomachus", "retiarius", "dimachaerus", "crupellarius", "minotaur"];
const POLE = new Set(["hoplomachus", "retiarius"]);
const SWORD = new Set(["murmillo", "thraex", "dimachaerus", "crupellarius", "minotaur"]);
const BEASTS = ["t3", "g2", "v3", "c2"];
const CHEAP = ["inclick", "heavyspam", "punisher", "backclick", "bladestand", "guardwalk", "circle", "stepcd", "back", "stand"];
const CHEAP_ATTACKS = new Set(["inclick", "heavyspam", "punisher", "backclick", "bladestand", "circle", "stepcd"]);
const RETREATERS = new Set(["back", "backclick"]);
const VERBS = ["chain", "heavy", "thrust", "kick", "parry", "step"];
const DUEL_TYPES = new Set(["single", "champion", "spectacle", "tertiarius"]);
const RANKS = ["tiro", "gregarius", "veteranus", "primus", "champion", "legend"];
const RANK_LEN = { tiro: [40, 70], gregarius: [50, 80], veteranus: [60, 90], primus: [70, 100], champion: [80, 120], legend: [90, 140] };
const DUELIST_BAND = { t1: [95, 100], tiro: [85, 100], gregarius: [70, 100], veteranus: [50, 65], primus: [40, 55], champion: [30, 45], legend: [20, 35] };
const NOVICE_BAND = { t1: [95, 100], tiro: [40, 100], gregarius: [25, 40], veteranus: [10, 25] };
const PROBES = ["combat", "match", "joust", "attributes", "inventory", "blacksmith"];
const CHUNK = 25;
const SET_B = 100;   // set B seeds start after this

// --- cheap players: keys only (same scripts as sim_card.mjs, plus the T6 list) --------------
function steer(pad, wx, wz, lookYaw, invertStrafe) {
  const c = Math.cos(lookYaw), s = Math.sin(lookYaw);
  const mx = -(c * wx - s * wz) * (invertStrafe ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38);
  pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
function stopMove(pad) { for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) pad.hold(k, false); }
function makeCheap(kind) {
  return {
    observe() {},
    decide(obs, pad) {
      const p = obs.self;
      let f = null, d = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const dd = Math.hypot(x.x - p.x, x.z - p.z); if (dd < d) { d = dd; f = x; } }
      if (!f) return;
      const wx = (f.x - p.x) / (d || 1), wz = (f.z - p.z) / (d || 1);
      const st = (x, z) => steer(pad, x, z, obs.lookYaw, obs.invertStrafe);
      const click = (key = "KeyJ") => { if (d < 2.0 && p.canAttack()) pad.tap(key); };
      switch (kind) {
        case "back": st(-wx, -wz); break;                       // retreat
        case "backclick": st(-wx, -wz); click(); break;          // retreat-and-click
        case "inclick": st(wx, wz); click(); break;              // walk in and click from 2 m
        case "circle": st(-wz, wx); click(); break;              // circle strafe
        case "guardwalk": pad.hold("ShiftLeft", true); st(wx, wz); break;   // guard and walk
        case "stepcd": st(wx, wz); if (p.canAct && p.canAct() && p.stamina >= 26) pad.tap("Space"); click(); break;   // step on cooldown
        case "stand": break;
        case "heavyspam": st(wx, wz); click("KeyK"); break;      // walk in, spam the heavy
        case "punisher": {                                       // whiff punisher
          const fr = f.isBeast && f.beast ? f.beast.reach : f.weapon.reach;
          const busy = f.phase === "windup" || f.phase === "active";
          const open = f.phase === "recover" || f.phase === "stagger" || f.disarmed;
          if (busy && d < fr + 0.9) st(-wx, -wz);
          else if (open) { st(wx, wz); click(); }
          else if (d > fr + 0.7) st(wx, wz);
          else if (d < fr + 0.35) st(-wx, -wz);
          else st(-wz, wx);
          break;
        }
        case "bladestand": {
          const blade = (obs.ground || []).find((g) => obs.foes.some((x) => x.alive && x.id === g.owner));
          if (blade) {
            const bd = Math.hypot(blade.x - p.x, blade.z - p.z);
            if (bd > 0.12) st((blade.x - p.x) / bd, (blade.z - p.z) / bd); else stopMove(pad);
          } else st(wx, wz);
          click();
          break;
        }
        default: throw new Error(`no cheap player ${kind}`);
      }
    },
  };
}

const sha = (file) => { try { return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 16); } catch { return null; } };
const readCard = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString("utf8"));
function slim(r) {
  const keep = ["bout", "seed", "a", "b", "aWon", "bWon", "won", "end", "fightS", "swingsP", "hitsP", "hitsA", "minHostile", "minMain", "idleN", "idleBand",
    "worst3s", "minHp", "firstExhaust", "firstHit", "exchanges", "leadChanges", "side", "mainVerbs", "dmgMain", "dmgAllies", "dmgTaken", "foeMoves"];
  const o = {};
  if (r.moves) r.foeMoves = r.moves.foe;
  for (const k of keep) if (r[k] !== undefined) o[k] = r[k];
  return o;
}

// =================================================================================================
if (!isMainThread) {
  const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
  const M = await H.loadRoot(workerData.root);
  const sets = {
    committed: await import(pathToFileURL(path.join(HERE, "personas_committed.mjs")).href),
    upgraded: await import(pathToFileURL(path.join(HERE, "personas.mjs")).href),
  };
  const mk = (set, name, seed, no = []) => {
    const p = set === "upgraded" ? sets.upgraded.makePersona(name, { seed, rules: "duel", no }) : sets.committed.makePersona(name, { seed });
    p.intents = p.intents || new Map(); p.notes = p.notes || [];
    return p;
  };
  parentPort.on("message", (t) => {
    const out = [];
    const seeds = []; for (let s = t.s0; s < t.s0 + t.n; s++) seeds.push(s);
    if (t.k === "cell") for (const s of seeds) out.push(slim(H.runPersonaBout(M, mk(t.set, t.persona, s), t.bout, s)));
    else if (t.k === "abl") for (const s of seeds) out.push(slim(H.runPersonaBout(M, mk("upgraded", "duelist", s, [t.verb]), t.bout, s)));
    else if (t.k === "ai") for (const s of seeds) out.push(slim(H.runAiBout(M, t.a, t.b, s)));
    else if (t.k === "beast") for (const s of seeds) out.push(H.runBeastBout(M, t.bout, s));
    else if (t.k === "cheap") for (const s of seeds) out.push(slim(H.runPersonaBout(M, makeCheap(t.script), t.bout, s)));
    else if (t.k === "exhaust") {
      for (const w of Object.values(M.WEAPONS)) {
        if (w.kind === "lance") continue;
        const land = H.runExhaust(M, w.id, true), air = H.runExhaust(M, w.id, false);
        out.push({ weapon: w.id, kind: w.kind, at: land.at, air: air.at, hits: land.hits, swings: land.swings, airSwings: air.swings });
      }
    }
    parentPort.postMessage({ t, out });
  });
} else {
  const mode = process.argv[2];
  const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
  if (mode === "run") { const f = await run(); if (arg("judge")) judge(f); }
  else if (mode === "judge") judge(String(arg("now")));
  else if (mode === "cells") await cells();
  else { console.log("usage: sim_targets.mjs run|judge|cells (see the header)"); process.exit(2); }

  async function pool(tasks, root) {
    const t0 = Date.now();
    const res = [];
    await new Promise((resolve, reject) => {
      let next = 0, done = 0;
      const n = Math.max(1, Math.min(os.cpus().length - 1, +arg("workers", 15), tasks.length));
      const feed = (w) => { if (next < tasks.length) { const i = next++; w.postMessage({ ...tasks[i], i }); } else w.terminate(); };
      for (let i = 0; i < n; i++) {
        const w = new Worker(fileURLToPath(import.meta.url), { workerData: { root } });
        w.on("message", ({ t, out }) => {
          res[t.i] = out; done++;
          if (done % 250 === 0) process.stderr.write(`  ${done}/${tasks.length} tasks, ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
          if (done === tasks.length) resolve();
          feed(w);
        });
        w.on("error", reject);
        feed(w);
      }
    });
    return res;
  }

  async function ladderOf(root) {
    const { LADDER } = await import(pathToFileURL(path.join(root, "runtime", "data", "roster.js")).href);
    return LADDER.map((d) => ({ id: d.id, rank: d.rank, type: d.type, allies: !!(d.allies || d.ally), beasts: !!(d.beasts && d.beasts.length), factions: !!d.factions }));
  }

  async function cells() {
    const root = path.resolve(String(arg("root", TREE)));
    const seeds = +arg("seeds", 100), s0 = 1 + +arg("seedbase", 0);
    const tasks = [];
    for (const c of String(arg("cells")).split(",")) {
      for (let s = 0; s < seeds; s += CHUNK) {
        const n = Math.min(CHUNK, seeds - s), base = s0 + s;
        if (c.startsWith("cheap:")) { const [script, bout] = c.slice(6).split("|"); tasks.push({ k: "cheap", script, bout, s0: base, n, c }); }
        else if (c.startsWith("ai:")) { const [a, b] = c.slice(3).split("|"); tasks.push({ k: "ai", a, b, s0: base, n, c }); }
        else if (c.startsWith("beast:")) tasks.push({ k: "beast", bout: c.slice(6), s0: base, n, c });
        else if (c.startsWith("abl:")) { const [verb, bout] = c.slice(4).split("|"); tasks.push({ k: "abl", verb, bout, s0: base, n, c }); }
        else if (c.startsWith("c:")) { const [persona, bout] = c.slice(2).split("|"); tasks.push({ k: "cell", set: "committed", persona, bout, s0: base, n, c }); }
        else { const [persona, bout] = c.split("|"); tasks.push({ k: "cell", set: "upgraded", persona, bout, s0: base, n, c }); }
      }
    }
    const res = await pool(tasks, root);
    const agg = {};
    tasks.forEach((t, i) => { (agg[t.c] ||= []).push(...res[i]); });
    for (const [c, rs] of Object.entries(agg)) {
      const w = c.startsWith("ai:") ? rs.filter((r) => r.aWon).length : rs.filter((r) => r.won).length;
      const lb = c.startsWith("ai:") ? `-${rs.filter((r) => r.bWon).length}` : "";
      const ref = rs.filter((r) => r.end === "referee").length;
      const med = (xs) => { const v = xs.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
      const band = (() => { let i = 0, b = 0; for (const r of rs) { i += r.idleN || 0; b += (r.idleBand || 0) * (r.idleN || 0); } return i ? Math.round(100 * b / i) : "-"; })();
      console.log(`${c.padEnd(26)} ${w}${lb}/${rs.length}  referee ${ref}  len ${med(rs.map((r) => r.fightS))}  exch ${med(rs.map((r) => r.exchanges))}  1st ${med(rs.map((r) => r.firstHit))}  band ${band}%  w3s ${med(rs.map((r) => r.worst3s))}`);
    }
    console.log("PARTIAL run (cells), not a scorecard");
  }

  async function run() {
    const root = path.resolve(String(arg("root", TREE)));
    const seeds = +arg("seeds", 100);
    const quick = !!arg("quick");
    const tag = String(arg("tag", "now")).replace(/[^\w.-]/g, "_");
    const L = await ladderOf(root);
    const BOUTS = L.map((d) => d.id);
    const duelBouts = L.filter((d) => DUEL_TYPES.has(d.type)).map((d) => d.id);
    const cheapBouts = ["t1", ...duelBouts];
    const pairs = [];
    for (let i = 0; i < ARCH.length; i++) for (let j = i + 1; j < ARCH.length; j++) pairs.push([ARCH[i], ARCH[j]]);
    const bases = quick ? [1] : [1, 1 + SET_B, 1 + 2 * SET_B];   // xchk: third independent set C = 201..300
    const chunks = (n) => { const r = []; for (const b of bases) for (let s = 0; s < n; s += CHUNK) r.push([b + s, Math.min(CHUNK, n - s)]); return r; };
    const heavyFirst = (b) => (["p3", "l1", "pit", "c3", "k3", "k2", "k1", "p1", "p2"].includes(b) ? 0 : 1);
    const boutsSorted = BOUTS.slice().sort((x, y) => heavyFirst(x) - heavyFirst(y));
    const tasks = [];
    for (const set of quick ? ["upgraded"] : ["committed", "upgraded"]) for (const bout of boutsSorted) for (const persona of PERSONAS)
      for (const [s0, n] of chunks(seeds)) tasks.push({ k: "cell", set, persona, bout, s0, n });
    if (!quick) for (const verb of VERBS) for (const bout of duelBouts) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "abl", verb, bout, s0, n });
    for (const [a, b] of pairs) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "ai", a, b, s0, n });
    for (const bout of BEASTS) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "beast", bout, s0, n });
    for (const script of CHEAP) for (const bout of cheapBouts) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "cheap", script, bout, s0, n });
    tasks.push({ k: "exhaust", s0: 0, n: 0 });

    const t0 = Date.now();
    let probes = null;
    if (!quick) {
      probes = {};
      for (const p of PROBES) {
        const f = path.join(root, "tools", `probe_${p}.mjs`);
        if (!fs.existsSync(f)) { probes[p] = { exit: null, tail: "no such probe in this root" }; continue; }
        const r = spawnSync(process.execPath, [f], { cwd: root, encoding: "utf8", timeout: 600000 });
        const lines = (r.stdout || "").trim().split("\n");
        probes[p] = { exit: r.status, tail: lines.slice(-2).join(" | "), fails: lines.filter((x) => /^\s*FAIL/.test(x)).slice(0, 12) };
      }
    }
    const res = await pool(tasks, root);
    const card = { what: "sim_targets", root, seeds, quick, bases, ladder: L, ladderRecs: { committed: quick ? null : {}, upgraded: {} }, abl: {}, ai: [], beasts: {}, cheap: {}, exhaust: null, probes,
      personaHash: { committed: sha(path.join(HERE, "personas_committed.mjs")), upgraded: sha(path.join(HERE, "personas.mjs")) },
      harnessHash: sha(path.join(HERE, "sim_harness.mjs")), simHash: Object.fromEntries(["combat", "ai", "match"].map((m) => [m, sha(path.join(root, "runtime", "sim", `${m}.js`))])) };
    const aiMap = new Map();
    tasks.forEach((t, i) => {
      const out = res[i];
      if (t.k === "cell") (card.ladderRecs[t.set][`${t.persona}|${t.bout}`] ||= []).push(...out);
      else if (t.k === "abl") (card.abl[`${t.verb}|${t.bout}`] ||= []).push(...out);
      else if (t.k === "ai") { const k = `${t.a}|${t.b}`; if (!aiMap.has(k)) aiMap.set(k, { a: t.a, b: t.b, recs: [] }); aiMap.get(k).recs.push(...out); }
      else if (t.k === "beast") (card.beasts[t.bout] ||= []).push(...out);
      else if (t.k === "cheap") (card.cheap[`${t.script}|${t.bout}`] ||= []).push(...out);
      else card.exhaust = out;
    });
    const bySeed = (a, b) => a.seed - b.seed;
    for (const set of Object.keys(card.ladderRecs)) if (card.ladderRecs[set]) for (const k of Object.keys(card.ladderRecs[set])) card.ladderRecs[set][k].sort(bySeed);
    for (const o of [card.abl, card.beasts, card.cheap]) for (const k of Object.keys(o)) o[k].sort(bySeed);
    card.ai = pairs.map(([a, b]) => { const e = aiMap.get(`${a}|${b}`); e.recs.sort(bySeed); return e; });
    card.hash = crypto.createHash("sha256").update(JSON.stringify([card.ladderRecs, card.abl, card.ai, card.beasts, card.cheap, card.exhaust])).digest("hex").slice(0, 16);
    card.wallS = Math.round((Date.now() - t0) / 1000);
    const outFile = path.join(HERE, "runs", `xchk_${tag}.json.gz`);
    fs.writeFileSync(outFile, zlib.gzipSync(JSON.stringify(card)));
    console.log(`targets card ${tag}: ${tasks.length} tasks in ${card.wallS} s; run hash ${card.hash}; wrote ${path.relative(process.cwd(), outFile)}`);
    return outFile;
  }

  // ---------------------------------------------------------------------------------------------
  function judge(nowFile) {
    const C = readCard(nowFile);
    const R = arg("ref") && arg("ref") !== true ? readCard(String(arg("ref"))) : null;
    const out = [];
    const verdicts = [];
    const VORD = { PASS: 0, "WITHIN TOLERANCE": 1, FAIL: 2, "NOT MEASURED": 3 };
    const worse = (a, b) => (VORD[a] >= VORD[b] ? a : b);
    const put = (id, v, text) => { verdicts.push({ id, v }); out.push(`${v.padEnd(16)} ${id}  ${text}`); };
    const L = C.ladder;
    const rankOf = Object.fromEntries(L.map((d) => [d.id, d.rank]));
    const typeOf = Object.fromEntries(L.map((d) => [d.id, d.type]));
    const duelBouts = L.filter((d) => DUEL_TYPES.has(d.type)).map((d) => d.id);
    const setNames = C.quick ? ["A"] : ["A", "B", "C"];
    const inSet = (s) => (r) => (s === "A" ? r.seed <= SET_B : s === "B" ? (r.seed > SET_B && r.seed <= 2 * SET_B) : r.seed > 2 * SET_B);
    const recs = (card, set, key, s) => { const x = card.ladderRecs[set] && card.ladderRecs[set][key]; return x ? (s ? x.filter(inSet(s)) : x) : []; };
    const W = (rs) => rs.filter((r) => r.won).length;
    const pct = (rs) => (rs.length ? (100 * W(rs)) / rs.length : NaN);
    const med = (xs) => { const v = xs.filter((x) => x !== null && x !== undefined && isFinite(x)).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
    const f1 = (x) => (x === null || x === undefined || !isFinite(x) ? "-" : (+x).toFixed(1));
    const bandVerdict = (v, [lo, hi], tol) => (v >= lo && v <= hi ? "PASS" : v >= lo - tol && v <= hi + tol ? "WITHIN TOLERANCE" : "FAIL");
    // the measured noise: largest A-B difference over a family of cells (wins of 100)
    const noise = (cellsAB) => { let m = 0; for (const [a, b] of cellsAB) if (a.length && b.length) m = Math.max(m, Math.abs(pct(a) - pct(b))); return m; };

    out.push(`SIM TARGETS  ${C.root}  [${C.hash}]  seeds ${C.seeds} x ${setNames.length} sets${C.quick ? "  (QUICK: PARTIAL)" : ""}`);
    out.push(`  sim files ${JSON.stringify(C.simHash)}; personas ${JSON.stringify(C.personaHash)}${R ? `\n  ref ${R.root} [${R.hash}]` : ""}`);

    // --- tables ---
    const tableSets = C.quick ? ["upgraded"] : ["committed", "upgraded"];
    for (const set of tableSets) {
      out.push(`-- ${set} personas: wins of ${C.seeds * setNames.length} (both sets)${R ? "; (committed sim)" : ""}`);
      out.push("          " + L.map((d) => d.id.padStart(5)).join(""));
      for (const p of PERSONAS) out.push(`  ${p.padEnd(8)}` + L.map((d) => String(W(recs(C, set, `${p}|${d.id}`))).padStart(5)).join(""));
      if (R && R.ladderRecs[set]) for (const p of ["novice", "duelist"]) out.push(`  ${("(" + p.slice(0, 5) + ")").padEnd(8)}` + L.map((d) => String(W(recs(R, set, `${p}|${d.id}`))).padStart(5)).join(""));
    }
    const ladderNoise = noise(L.flatMap((d) => PERSONAS.map((p) => [recs(C, "upgraded", `${p}|${d.id}`, "A"), recs(C, "upgraded", `${p}|${d.id}`, "B")])));
    if (!C.quick) out.push(`  noise band (upgraded ladder cells, set A v set B): up to ${ladderNoise.toFixed(0)} points`);
    const tol = (x) => (C.quick ? 10 : Math.max(5, x));

    // --- T1 probes ---
    if (C.probes) {
      const bad = Object.entries(C.probes).filter(([, v]) => v.exit !== 0);
      put("T1", bad.length ? "FAIL" : "PASS", `probes: ${Object.entries(C.probes).map(([k, v]) => `${k} exit ${v.exit} (${v.tail.replace(/\s+/g, " ").slice(0, 60)})`).join("; ")}${bad.length ? "\n      failing lines: " + bad.map(([k, v]) => `${k}: ${v.fails.join(" / ")}`).join("\n      ") : ""}`);
    } else put("T1", "NOT MEASURED", "quick run: probes not run");

    // --- T2 tutorial ---
    {
      let v = "PASS"; const lines = [];
      const attackers = ["masher", "audit", "turtle", "novice", "duelist"];
      for (const s of setNames) {
        for (const set of tableSets) for (const p of attackers) {
          const rs = recs(C, set, `${p}|t1`, s); const real = rs.filter((r) => r.won && r.end === "kill").length;
          const pc = (100 * real) / rs.length;
          const vv = pc >= 100 ? "PASS" : pc >= 95 ? "WITHIN TOLERANCE" : "FAIL"; v = worse(v, vv);
          if (vv !== "PASS") lines.push(`${s}:${set}.${p} ${real}/${rs.length} by a finish`);
        }
        for (const sc of CHEAP) {
          const rs = (C.cheap[`${sc}|t1`] || []).filter(inSet(s));
          if (CHEAP_ATTACKS.has(sc)) { const real = rs.filter((r) => r.won && r.end === "kill").length; const pc = (100 * real) / rs.length; const vv = pc >= 100 ? "PASS" : pc >= 95 ? "WITHIN TOLERANCE" : "FAIL"; v = worse(v, vv); if (vv !== "PASS") lines.push(`${s}:cheap.${sc} ${real}/${rs.length}`); }
        }
      }
      // nobody killed by the tutor: any persona or cheap player who lost t1 by a death
      let deaths = 0;
      for (const set of tableSets) for (const p of PERSONAS) deaths += recs(C, set, `${p}|t1`).filter((r) => !r.won && r.end === "kill").length;
      for (const sc of CHEAP) deaths += (C.cheap[`${sc}|t1`] || []).filter((r) => !r.won && r.end === "kill").length;
      if (deaths) v = "FAIL";
      const dw = (set) => PERSONAS.map((p) => `${p} ${recs(C, set, `${p}|t1`).filter((r) => r.won && r.end === "kill").length}`).join(" ");
      put("T2", v, `t1 won by a finish (both sets, of ${C.seeds * setNames.length}): upgraded ${dw("upgraded")}${C.quick ? "" : "; committed " + dw("committed")}; cheap ${CHEAP.filter((x) => CHEAP_ATTACKS.has(x)).map((x) => `${x} ${(C.cheap[`${x}|t1`] || []).filter((r) => r.won && r.end === "kill").length}`).join(" ")}; players killed by the tutor: ${deaths}${lines.length ? "; short: " + lines.join(", ") : ""}`);
    }

    // --- T3 no bout unwinnable ---
    {
      let v = "PASS"; const miss = [];
      for (const s of setNames) for (const d of L) {
        const du = pct(recs(C, "upgraded", `duelist|${d.id}`, s));
        if (du < 15) { const vv = du >= 15 - tol(ladderNoise) / 2 ? "WITHIN TOLERANCE" : "FAIL"; v = worse(v, vv); miss.push(`${s}:${d.id} duelist ${du.toFixed(0)}%`); }
        if (["tiro", "gregarius", "veteranus"].includes(d.rank)) {
          const nv = pct(recs(C, "upgraded", `novice|${d.id}`, s));
          if (nv < 3) { v = worse(v, nv >= 1 ? "WITHIN TOLERANCE" : "FAIL"); miss.push(`${s}:${d.id} novice ${nv.toFixed(0)}%`); }
          if (R) for (const set of ["upgraded", "committed"]) {
            if (!R.ladderRecs[set] || !C.ladderRecs[set]) continue;
            const rv = pct(recs(R, set, `novice|${d.id}`)), nn = pct(recs(C, set, `novice|${d.id}`, s));
            if (rv >= 20 && nn < 8) { v = worse(v, nn >= 6 ? "WITHIN TOLERANCE" : "FAIL"); miss.push(`${s}:${d.id} ${set} novice ${nn.toFixed(0)}% (committed sim ${rv.toFixed(0)}%)`); }
          }
        }
      }
      put("T3", v, `duelist >= 15% and novice >= 3% (to veteranus) on every bout; novice cells the committed sim let win 20%+ stay >= 8%${R ? "" : " (no --ref: that clause not judged)"}: ${miss.length ? miss.join(", ") : "all met"}`);
    }

    // --- T4 duelist ladder ---
    const rankRate = (card, persona, s, set = "upgraded", src = null) => {
      const res = {};
      const pick = (ids) => ids.flatMap((b) => (src ? (src[`${b}`] || []).filter(s ? inSet(s) : () => true) : recs(card, set, `${persona}|${b}`, s)));
      res.t1 = pct(pick(["t1"]));
      for (const rk of RANKS) { const ids = duelBouts.filter((b) => rankOf[b] === rk); res[rk] = pct(pick(ids)); }
      return res;
    };
    {
      let v = "PASS"; const parts = [];
      for (const s of setNames) {
        const r = rankRate(C, "duelist", s);
        let mono = true, prev = Infinity;
        for (const rk of RANKS) { if (r[rk] > prev + 1e-9) mono = false; prev = r[rk]; }
        let sv = "PASS";
        for (const k of ["t1", ...RANKS]) { const vv = bandVerdict(r[k], DUELIST_BAND[k === "t1" ? "t1" : k], mono ? 10 : 0); sv = worse(sv, vv); }
        if (!mono) sv = worse(sv, "FAIL");
        v = worse(v, sv);
        parts.push(`set ${s}: ` + ["t1", ...RANKS].map((k) => `${k} ${r[k].toFixed(0)}`).join(" ") + (mono ? " (monotonic)" : " (NOT monotonic)"));
      }
      if (R) { const r = rankRate(R, "duelist", null); parts.push(`committed sim: ` + ["t1", ...RANKS].map((k) => `${k} ${r[k].toFixed(0)}`).join(" ")); }
      put("T4", v, `duelist, duel bouts by rank (bands t1>=95 tiro>=85 greg>=70 vet 50-65 pri 40-55 champ 30-45 leg 20-35, +-10 if monotonic): ${parts.join("; ")}`);
    }

    // --- T5 novice ---
    {
      let v = "PASS"; const parts = [];
      for (const s of setNames) {
        const r = rankRate(C, "novice", s);
        let sv = "PASS";
        for (const k of ["t1", "tiro", "gregarius", "veteranus"]) sv = worse(sv, bandVerdict(r[k], NOVICE_BAND[k], k === "t1" ? 0 : tol(ladderNoise)));
        v = worse(v, sv);
        parts.push(`set ${s}: ` + ["t1", "tiro", "gregarius", "veteranus"].map((k) => `${k} ${r[k].toFixed(0)}`).join(" "));
      }
      // worst 3 s: median over the duel bouts of each rank, now v the committed sim
      const w3 = (card, rk) => med(duelBouts.filter((b) => rankOf[b] === rk).flatMap((b) => recs(card, "upgraded", `novice|${b}`).map((r) => r.worst3s)));
      const w3t1 = (card) => med(recs(card, "upgraded", "novice|t1").map((r) => r.worst3s));
      const wl = [`t1 ${f1(100 * w3t1(C))}${R ? ` (${f1(100 * w3t1(R))})` : ""}`];
      for (const rk of ["tiro", "gregarius", "veteranus"]) {
        const a = w3(C, rk), b = R ? w3(R, rk) : null;
        wl.push(`${rk} ${f1(100 * a)}${R ? ` (${f1(100 * b)})` : ""}`);
        if (R && a > b + 0.03) v = worse(v, a > b + 0.06 ? "FAIL" : "WITHIN TOLERANCE");
      }
      if (R && w3t1(C) > w3t1(R) + 0.03) v = worse(v, "FAIL");
      put("T5", v, `novice by rank (t1>=95 tiro>=40 greg 25-40 vet 10-25; tolerance = measured noise ${tol(ladderNoise).toFixed(0)} pts): ${parts.join("; ")}; worst 3 s median % of health${R ? " (committed sim)" : ""}: ${wl.join(", ")}`);
    }

    // --- T6 cheap players ---
    {
      let v = "PASS"; const over = []; const vetUp = duelBouts.filter((b) => RANKS.indexOf(rankOf[b]) >= 2);
      const lines = [];
      for (const s of setNames) {
        for (const sc of CHEAP) for (const b of vetUp) {
          const rs = (C.cheap[`${sc}|${b}`] || []).filter(inSet(s)); const pc = pct(rs);
          if (pc > 10) { v = worse(v, pc <= 15 ? "WITHIN TOLERANCE" : "FAIL"); over.push(`${s}:${sc} ${b} ${pc.toFixed(0)}%`); }
        }
        for (const set of tableSets) for (const p of ["masher", "audit"]) for (const b of vetUp) {
          const pc = pct(recs(C, set, `${p}|${b}`, s));
          if (pc > 10) { v = worse(v, pc <= 15 ? "WITHIN TOLERANCE" : "FAIL"); over.push(`${s}:${set}.${p} ${b} ${pc.toFixed(0)}%`); }
        }
        for (const set of tableSets) for (const b of duelBouts.filter((x) => rankOf[x] === "tiro")) {
          const pc = pct(recs(C, set, `masher|${b}`, s));
          if (pc > 35) { v = worse(v, pc <= 40 ? "WITHIN TOLERANCE" : "FAIL"); over.push(`${s}:${set}.masher ${b} ${pc.toFixed(0)}% (cap 35)`); }
        }
      }
      let retreatRuling = 0;
      for (const sc of RETREATERS) for (const k of Object.keys(C.cheap)) if (k.startsWith(sc + "|")) retreatRuling += C.cheap[k].filter((r) => r.won && r.end === "referee").length;
      for (const set of tableSets) for (const d of L) retreatRuling += recs(C, set, `kiter|${d.id}`).filter((r) => r.won && r.end === "referee").length;
      if (retreatRuling) v = "FAIL";
      for (const sc of CHEAP) lines.push(`${sc} ` + vetUp.map((b) => W(C.cheap[`${sc}|${b}`] || [])).join("/"));
      put("T6", v, `cheap players, duel bouts from veteranus up (${vetUp.join(" ")}), wins of ${C.seeds * setNames.length}: ${lines.join("; ")}; masher ${vetUp.map((b) => W(recs(C, "upgraded", `masher|${b}`))).join("/")}, audit ${vetUp.map((b) => W(recs(C, "upgraded", `audit|${b}`))).join("/")}; masher at tiro ${duelBouts.filter((x) => rankOf[x] === "tiro").map((b) => `${b} ${W(recs(C, "upgraded", `masher|${b}`))}`).join(" ")}; wins on a referee ruling by retreating (back, backclick, kiter): ${retreatRuling}${over.length ? "\n      over the cap: " + over.join(", ") : ""}`);
      const early = ["t2", "t4", "g1", "g4", "g5"].filter((b) => C.cheap[`inclick|${b}`]);
      out.push(`  info: cheap players below veteranus (wins of ${C.seeds * setNames.length}): ` + CHEAP.map((sc) => `${sc} ${early.map((b) => W(C.cheap[`${sc}|${b}`] || [])).join("/")}`).join("; ") + ` (${early.join(" ")})`);
    }

    // --- T7 archetypes ---
    {
      let v = "PASS"; const lines = []; const bad = [];
      const aiNoise = noise(C.ai.map((x) => [x.recs.filter(inSet("A")).map((r) => ({ won: r.aWon })), x.recs.filter(inSet("B")).map((r) => ({ won: r.aWon }))]));
      for (const { a, b, recs: rs0 } of C.ai) {
        let sv = "PASS";
        for (const s of setNames) {
          const rs = rs0.filter(inSet(s));
          const wa = rs.filter((r) => r.aWon).length, wb = rs.filter((r) => r.bWon).length, n = rs.length, rf = rs.filter((r) => r.end === "referee").length;
          const boss = a === "minotaur" || b === "minotaur";
          const weak = (100 * Math.min(wa, wb)) / n;
          const floor = boss ? 15 : 20;
          sv = worse(sv, weak >= 20 ? "PASS" : weak >= floor ? "WITHIN TOLERANCE" : "FAIL");
          const pole = POLE.has(a) || POLE.has(b);
          const rcap = pole ? 10 : 2;
          if ((100 * rf) / n > rcap) sv = worse(sv, "FAIL");
        }
        const wa = rs0.filter((r) => r.aWon).length, wb = rs0.filter((r) => r.bWon).length, rf = rs0.filter((r) => r.end === "referee").length;
        if (sv !== "PASS") bad.push(`${a} v ${b} ${wa}-${wb} ref ${rf}`);
        lines.push(`${a.slice(0, 5)}-${b.slice(0, 5)} ${wa}-${wb}${rf ? ` r${rf}` : ""}`);
        v = worse(v, sv);
      }
      put("T7", v, `AI pairs at veteranus (weaker side >= 20%, 15% with the minotaur; referee <= 2% swords, <= 10% polearm pairs), of ${C.seeds * setNames.length}, measured noise up to ${aiNoise.toFixed(0)} pts: ${lines.join(", ")}${bad.length ? "\n      outside: " + bad.join(", ") : ""}`);
    }

    // --- T8 shape of a duel ---
    {
      let v = "PASS"; const parts = []; const fails = [];
      const shape = (rs) => {
        let idle = 0, band = 0;
        for (const r of rs) { idle += r.idleN || 0; band += (r.idleBand || 0) * (r.idleN || 0); }
        return {
          band: idle ? (100 * band) / idle : NaN, min: Math.min(...rs.map((r) => (r.minHostile ?? r.minMain ?? 9))),
          exch: med(rs.map((r) => r.exchanges)), first: med(rs.map((r) => r.firstHit)), len: med(rs.map((r) => r.fightS)),
          lead: rs.length ? (100 * rs.filter((r) => (r.leadChanges || 0) >= 1).length) / rs.length : NaN,
          ref: rs.length ? (100 * rs.filter((r) => r.end === "referee").length) / rs.length : NaN, n: rs.length,
        };
      };
      for (const rk of RANKS) {
        const ids = duelBouts.filter((b) => rankOf[b] === rk);
        const rs = ids.flatMap((b) => recs(C, "upgraded", `duelist|${b}`));
        const x = shape(rs);
        const checks = [
          ["band", x.band >= 70, x.band >= 60], ["min", x.min >= 1.05, x.min >= 1.0], ["exch", x.exch >= 8 && x.exch <= 16, x.exch >= 6 && x.exch <= 18],
          ["first", x.first >= 6 && x.first <= 15, x.first >= 4 && x.first <= 18], ["len", x.len >= RANK_LEN[rk][0] && x.len <= RANK_LEN[rk][1], x.len >= RANK_LEN[rk][0] - 10 && x.len <= RANK_LEN[rk][1] + 10],
          ["ref", x.ref <= 2, x.ref <= 4],
        ];
        if (RANKS.indexOf(rk) >= 2) checks.push(["lead", x.lead >= 50, x.lead >= 40]);
        for (const [k, ok, tolok] of checks) { const vv = ok ? "PASS" : tolok ? "WITHIN TOLERANCE" : "FAIL"; v = worse(v, vv); if (vv !== "PASS") fails.push(`${rk}.${k}${vv === "FAIL" ? "" : "~"}`); }
        parts.push(`${rk}: band ${f1(x.band)}% min ${f1(x.min)} exch ${f1(x.exch)} 1st ${f1(x.first)}s len ${f1(x.len)}s (${RANK_LEN[rk].join("-")}) lead ${f1(x.lead)}% ref ${f1(x.ref)}%`);
      }
      const sw = C.ai.filter((x) => SWORD.has(x.a) && SWORD.has(x.b));
      const ai = shape(sw.flatMap((x) => x.recs));
      const aiChecks = [["band", ai.band >= 70, ai.band >= 60], ["min", ai.min >= 1.05, ai.min >= 1.0], ["exch", ai.exch >= 8 && ai.exch <= 16, ai.exch >= 6 && ai.exch <= 18], ["first", ai.first >= 6 && ai.first <= 15, ai.first >= 4 && ai.first <= 18], ["lead", ai.lead >= 50, ai.lead >= 40], ["ref", ai.ref <= 2, ai.ref <= 4]];
      for (const [k, ok, tolok] of aiChecks) { const vv = ok ? "PASS" : tolok ? "WITHIN TOLERANCE" : "FAIL"; v = worse(v, vv); if (vv !== "PASS") fails.push(`ai.${k}${vv === "FAIL" ? "" : "~"}`); }
      parts.push(`AI v AI sword pairs (veteranus): band ${f1(ai.band)}% min ${f1(ai.min)} exch ${f1(ai.exch)} 1st ${f1(ai.first)}s len ${f1(ai.len)}s lead ${f1(ai.lead)}% ref ${f1(ai.ref)}%`);
      put("T8", v, `duelist v same-rank AI on duel bouts, both sets (tolerance used: band 60%, min 1.00, exch 6-18, first 4-18 s, len +-10 s, lead 40%, ref 4%):\n      ${parts.join("\n      ")}${fails.length ? "\n      missing: " + fails.join(", ") : ""}`);
    }

    // --- T9 exhaustion ---
    {
      const ex = C.exhaust || [];
      let v = "PASS";
      // stated per-weapon bounds (T9 allows them where the design needs them):
      // a polearm man pokes from range once every ~2 s and must keep his point
      // up — landing 25 s, at the air 32 s (duel_rules_log.md D5/D6).
      const BOUND = { hasta: [25, 32], trident: [25, 32] };
      for (const e of ex) { const [bl, ba] = BOUND[e.weapon] || [12, 12]; const over = Math.max((e.at ?? 99) - bl, (e.air ?? 99) - ba); v = worse(v, over <= 0 ? "PASS" : over <= 1.5 ? "WITHIN TOLERANCE" : "FAIL"); }
      put("T9", v, `seconds to spent, landing / at the air (<= 12; polearms stated 25 / 32; +1.5 s tolerated): ${ex.map((e) => `${e.weapon} ${e.at ?? "never"}/${e.air ?? "never"}`).join(", ")}`);
    }

    // --- T10 team, crowd, beasts ---
    {
      let v = "PASS"; const parts = [];
      const groupBouts = L.filter((d) => !DUEL_TYPES.has(d.type) && d.type !== "joust" && d.type !== "venatio" && d.type !== "paegniarius");
      const lines = [];
      for (const d of groupBouts) {
        const du = W(recs(C, "upgraded", `duelist|${d.id}`)), nv = W(recs(C, "upgraded", `novice|${d.id}`));
        lines.push(`${d.id} duelist ${du} novice ${nv}`);
      }
      parts.push(`group bouts (wins of ${C.seeds * setNames.length}; winnable = T3): ${lines.join(", ")}`);
      const allyBouts = L.filter((d) => d.allies && !DUEL_TYPES.has(d.type));
      const al = [];
      for (const d of allyBouts) {
        for (const p of ["duelist", "novice"]) {
          const rs = recs(C, "upgraded", `${p}|${d.id}`);
          const mine = rs.reduce((s, r) => s + (r.dmgMain || 0), 0), ally = rs.reduce((s, r) => s + (r.dmgAllies || 0), 0);
          const sh = mine + ally > 0 ? (100 * ally) / (mine + ally) : NaN;
          if (p === "duelist") v = worse(v, sh >= 35 ? "PASS" : sh >= 30 ? "WITHIN TOLERANCE" : "FAIL");
          al.push(`${d.id} ${p} ${f1(sh)}%`);
        }
      }
      parts.push(`allies' share of the player's side damage (>= 35%, judged on the duelist): ${al.join(", ")}`);
      const bl = [];
      for (const b of BEASTS) {
        const n = W(C.beasts[b] || []), N = (C.beasts[b] || []).length;
        if (R && R.beasts && R.beasts[b]) {
          const rN = R.beasts[b].length, rw = W(R.beasts[b]);
          const p = (n + rw) / (N + rN), z = Math.abs(n / N - rw / rN) / Math.sqrt(Math.max(1e-9, p * (1 - p) * (1 / N + 1 / rN)));
          v = worse(v, z <= 2.0 ? "PASS" : z <= 3.05 ? "WITHIN TOLERANCE" : "FAIL");
          bl.push(`${b} ${n}/${N} (committed ${rw}/${rN}, z ${z.toFixed(1)})`);
        } else bl.push(`${b} ${n}/${N}`);
      }
      parts.push(`beasts, Brain-driven kitted man (within noise: |z| <= 2; 3.05 = the measured two-sample band of sim_card): ${bl.join(", ")}`);
      // T3 for the group bouts
      for (const s of setNames) for (const d of groupBouts) {
        if (pct(recs(C, "upgraded", `duelist|${d.id}`, s)) < 15) v = worse(v, "FAIL");
        if (["tiro", "gregarius", "veteranus"].includes(d.rank) && pct(recs(C, "upgraded", `novice|${d.id}`, s)) < 3) v = worse(v, "FAIL");
      }
      put("T10", v, parts.join("\n      "));
    }

    // --- T11 verbs ---
    {
      let v = "PASS"; const parts = [];
      const allD = duelBouts.flatMap((b) => recs(C, "upgraded", `duelist|${b}`));
      const sumV = (k) => allD.reduce((s, r) => s + ((r.mainVerbs || {})[k] || 0), 0);
      const foeMv = (k) => allD.reduce((s, r) => s + ((r.foeMoves || {})[k] || 0), 0);
      const foeParries = allD.reduce((s, r) => s + ((r.side && r.side.me.parry) || 0), 0);
      const foeEvades = allD.reduce((s, r) => s + ((r.side && r.side.me.evaded) || 0), 0);
      const duelUse = { chain: sumV("chain2") + sumV("chain3"), heavy: sumV("heavy"), thrust: sumV("thrust"), kick: sumV("kick"), parry: sumV("parry"), step: sumV("dodge"), riposte: sumV("riposte") };
      const aiUse = { light: foeMv("light"), chain: foeMv("light3"), heavy: foeMv("heavy"), thrust: foeMv("thrust"), kick: foeMv("kick"), riposte: foeMv("riposte"), parry: foeParries, evade: foeEvades };
      for (const [k, n] of Object.entries(duelUse)) if (!n) v = worse(v, "FAIL");
      for (const [k, n] of Object.entries(aiUse)) if (!n) v = worse(v, "FAIL");
      parts.push(`used by the duelist over ${allD.length} duel bouts: ${Object.entries(duelUse).map(([k, n]) => `${k} ${n}`).join(", ")}`);
      parts.push(`used by the AI against him: ${Object.entries(aiUse).map(([k, n]) => `${k} ${n}`).join(", ")}`);
      if (C.abl && Object.keys(C.abl).length) {
        const base = allD; const bw = W(base), bn = base.length;
        const al = [];
        for (const verb of VERBS) {
          const rs = duelBouts.flatMap((b) => C.abl[`${verb}|${b}`] || []);
          const w = W(rs), n = rs.length;
          const p = (w + bw) / (n + bn), z = (w / n - bw / bn) / Math.sqrt(Math.max(1e-9, p * (1 - p) * (1 / n + 1 / bn)));
          v = worse(v, z <= -2 ? "PASS" : z < 0 ? "WITHIN TOLERANCE" : "FAIL");
          al.push(`no ${verb} ${(100 * w / n).toFixed(1)}% (z ${z.toFixed(1)})`);
        }
        parts.push(`ablation, duelist on the duel bouts t2..l3 (${bn} bouts; full kit ${(100 * bw / bn).toFixed(1)}%): ${al.join(", ")}  [measurably hurts = z <= -2]`);
      } else { v = worse(v, "NOT MEASURED"); parts.push("ablation not run (quick)"); }
      // spec 8.3 extras
      const att = allD.reduce((s, r) => s + ((r.mainVerbs || {}).parry || 0), 0);
      const novG = ["t2", "t4", "g1", "g4", "g5", "v1"].flatMap((b) => recs(C, "upgraded", `novice|${b}`));
      const nP = novG.reduce((s, r) => s + ((r.mainVerbs || {}).parry || 0), 0), nB = novG.reduce((s, r) => s + ((r.side && r.side.foe.block) || 0), 0);
      parts.push(`info: duelist parries ${att}; novice parries ${nP} v blocks ${nB} (accidental parry share ${f1((100 * nP) / Math.max(1, nP + nB))}%, spec <= 10%)`);
      put("T11", v, parts.join("\n      "));
    }

    out.push("");
    const fin = verdicts.map((x) => `${x.id} ${x.v}`).join(" | ");
    out.push(`SUMMARY  ${fin}`);
    console.log(out.join("\n"));
  }
}
