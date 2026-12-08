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
const CP = await import(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "cheap_players.mjs")).href);
const CHEAP = CP.CHEAP_ALL;
// FINISH LANE (2026-12-07): the owner's-eyes critic's own players (tools/rig/own_players.mjs, by way of
// fin_players.mjs), on the DEFAULT difficulty: walk in and mash J, walk in and click, and his honest player.
// Row E2 judges them (the critic's blocker: clicking won 'easy' up to the champions).
// "honesthint" is his honest player reading the minotaur's hint as he meant to (fin_players.mjs: his test for
// a sweep used a move name the event never carries); it is the honest reference of E2, and the same player
// as "honest" on every other bout.
const CRIT = ["mash", "walkclick", "honest", "honesthint"];
const CHEAP_ATTACKS = CP.CHEAP_ATTACKS;
const RETREATERS = CP.CHEAP_RETREATERS;
// spec 8.3's rows for the scripted cheap players, by rank (masher row for every
// one-button script; the audit bot and the turtle keep their own rows)
const CHEAP_CAP = { tiro: 35, gregarius: 10, veteranus: 10, primus: 10, champion: 10, legend: 10 };
const PERSONA_CAP = {
  masher: { tiro: 35, gregarius: 10, veteranus: 5, primus: 0, champion: 0, legend: 0 },
  audit: { tiro: 40, gregarius: 15, veteranus: 5, primus: 2, champion: 0, legend: 0 },
  turtle: { tiro: 30, gregarius: 20, veteranus: 10, primus: 5, champion: 0, legend: 0 },
};
// the named champions and the two bosses (spec 8.3: each loses AND wins >= 20% against the duelist)
const CHAMPION_BOUTS = (L) => L.filter((d) => d.type === "champion" || d.id === "m1" || d.id === "c1").map((d) => d.id);
const VERBS = ["chain", "heavy", "thrust", "kick", "parry", "step"];
const DUEL_TYPES = new Set(["single", "champion", "spectacle", "tertiarius"]);
const RANKS = ["tiro", "gregarius", "veteranus", "primus", "champion", "legend"];
const RANK_LEN = { tiro: [40, 70], gregarius: [50, 80], veteranus: [60, 90], primus: [70, 100], champion: [80, 120], legend: [90, 140] };
const DUELIST_BAND = { t1: [95, 100], tiro: [85, 100], gregarius: [70, 100], veteranus: [50, 65], primus: [40, 55], champion: [30, 45], legend: [20, 35] };
const NOVICE_BAND = { t1: [95, 100], tiro: [40, 100], gregarius: [25, 40], veteranus: [10, 25] };
const PROBES = ["combat", "match", "joust", "attributes", "inventory", "blacksmith", "duel"];
// SHIP PASS (2026-12-01): the beginner under the two safety nets (S3a), on the whole ladder
// (new-fight lane: + the skilled reference on the default difficulty, 'easy')
const SHIP_FAMILIES = ["novice@m3", "novice@easy", "novice@easy+m3", "duelist@easy"];
const CHUNK = 25;
const SET_B = 100;   // set B seeds start after this

// --- cheap players: keys only -> tools/rig/cheap_players.mjs (the standing set: the
// original ten plus the adversarial checker's ten, 2026-12-01) ------------------------
const sha = (file) => { try { return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 16); } catch { return null; } };
const readCard = (f) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString("utf8"));
function slim(r) {
  const keep = ["bout", "seed", "a", "b", "aWon", "bWon", "won", "end", "fightS", "swingsP", "hitsP", "hitsA", "minHostile", "minMain", "idleN", "idleBand",
    "worst3s", "minHp", "firstExhaust", "firstHit", "exchanges", "leadChanges", "side", "mainVerbs", "dmgMain", "dmgAllies", "dmgTaken", "foeMoves",
    // round 4
    "worst3sRaw", "riddenMain", "riddenAny", "maxQuiet", "netThrows", "netThrowsFoe", "netHits", "mainTH", "foeStepTH", "mainTHevaded",
    "foeFeints", "foeHolds", "foeParryMiss", "mainParryMiss", "kickOpenFoe", "kickWhiffFoe", "waves", "resolved", "maxPinnedS", "outsideTicks"];
  const o = {};
  if (r.moves) r.foeMoves = r.moves.foe;
  for (const k of keep) if (r[k] !== undefined) o[k] = r[k];
  return o;
}

// =================================================================================================
if (!isMainThread) {
  const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
  const M = await H.loadRoot(workerData.root);
  const FP = await import(pathToFileURL(path.join(HERE, "fin_players.mjs")).href);
  const sets = {
    committed: await import(pathToFileURL(path.join(HERE, "personas_committed.mjs")).href),
    upgraded: await import(pathToFileURL(path.join(HERE, "personas.mjs")).href),
  };
  const mk = (set, name, seed, no = []) => {
    const p = set === "committed" ? sets.committed.makePersona(name, { seed }) : sets.upgraded.makePersona(name, { seed, rules: "duel", no });
    p.intents = p.intents || new Map(); p.notes = p.notes || [];
    return p;
  };
  // round 4: "upgraded" and every judged family play the KIT LADDER; "starter" is the side table
  const kitOf = (set) => ({ kit: set === "upgraded" ? "ladder" : "starter" });
  // ship pass (S3a): a persona name may carry its difficulty: "novice@easy", "novice@m3", "novice@easy+m3"
  const diffOf = (name) => {
    const at = name.indexOf("@"); if (at < 0) return [name, {}];
    const o = {}; for (const tok of name.slice(at + 1).split("+")) { if (tok === "easy") o.difficulty = "easy"; else if (/^m\d$/.test(tok)) o.mercy = +tok.slice(1); }
    return [name.slice(0, at), o];
  };
  parentPort.on("message", (t) => {
    const out = [];
    const seeds = []; for (let s = t.s0; s < t.s0 + t.n; s++) seeds.push(s);
    if (t.k === "cell") for (const s of seeds) { const [pn, dop] = diffOf(t.persona); out.push(slim(H.runPersonaBout(M, mk(t.set, pn, s), t.bout, s, { ...kitOf(t.set), ...dop }))); }
    else if (t.k === "abl") for (const s of seeds) out.push(slim(H.runPersonaBout(M, mk("upgraded", "duelist", s, [t.verb]), t.bout, s, { kit: "ladder" })));
    else if (t.k === "ai") for (const s of seeds) out.push(slim(H.runAiBout(M, t.a, t.b, s)));
    else if (t.k === "beast") for (const s of seeds) out.push(H.runBeastBout(M, t.bout, s));
    else if (t.k === "cheap") for (const s of seeds) out.push(slim(H.runPersonaBout(M, CP.makeCheap(t.script, s, sets.upgraded), t.bout, s, { kit: "ladder" })));
    // (finish lane) the critic's players, seeded as his own runner seeds them (own_sim_run.mjs: player seed*31, bout seed*1000)
    else if (t.k === "crit") for (const s of seeds) { const r = slim(H.runPersonaBout(M, FP.PLAYERS[t.script](s * 31), t.bout, s * 1000, { kit: "ladder", difficulty: "easy" })); r.seed = s; out.push(r); }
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
  if (mode === "run") { const f = await run(); if (arg("judge")) { judge(f); gate(f); ship(f); } }
  else if (mode === "judge") { judge(String(arg("now"))); gate(String(arg("now"))); ship(String(arg("now"))); }
  else if (mode === "gate") gate(String(arg("now")));
  else if (mode === "ship") ship(String(arg("now")));
  else if (mode === "cells") await cells();
  else { console.log("usage: sim_targets.mjs run|judge|cells (see the header)"); process.exit(2); }

  async function pool(tasks, root) {
    const t0 = Date.now();
    const res = [];
    await new Promise((resolve, reject) => {
      let next = 0, done = 0;
      // the machine is shared (round 4 brief): never more than 8 worker threads
      // (new-fight lane: the lead allows up to 12)
      const n = Math.max(1, Math.min(os.cpus().length - 1, 12, +arg("workers", 8), tasks.length));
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
        if (c.startsWith("crit:")) { const [script, bout] = c.slice(5).split("|"); tasks.push({ k: "crit", script, bout, s0: base, n, c }); continue; }   // (finish-3: the critic's players on 'easy', for tuning)
        if (c.startsWith("cheap:")) { const [script, bout] = c.slice(6).split("|"); tasks.push({ k: "cheap", script, bout, s0: base, n, c }); }
        else if (c.startsWith("ai:")) { const [a, b] = c.slice(3).split("|"); tasks.push({ k: "ai", a, b, s0: base, n, c }); }
        else if (c.startsWith("beast:")) tasks.push({ k: "beast", bout: c.slice(6), s0: base, n, c });
        else if (c.startsWith("abl:")) { const [verb, bout] = c.slice(4).split("|"); tasks.push({ k: "abl", verb, bout, s0: base, n, c }); }
        else if (c.startsWith("c:")) { const [persona, bout] = c.slice(2).split("|"); tasks.push({ k: "cell", set: "committed", persona, bout, s0: base, n, c }); }
        else if (c.startsWith("s:")) { const [persona, bout] = c.slice(2).split("|"); tasks.push({ k: "cell", set: "starter", persona, bout, s0: base, n, c }); }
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
      const sum = (k) => rs.reduce((a, r) => a + (r[k] || 0), 0);
      const raw35 = rs.filter((r) => r.worst3sRaw > 0.35).length;
      const mv = (k) => rs.reduce((a, r) => a + ((r.mainVerbs || {})[k] || 0), 0);
      const blk = rs.reduce((a, r) => a + ((r.side && r.side.foe.block) || 0), 0);
      console.log(`${c.padEnd(26)} ${w}${lb}/${rs.length}  ref ${ref}  len ${med(rs.map((r) => r.fightS))}  exch ${med(rs.map((r) => r.exchanges))}  1st ${med(rs.map((r) => r.firstHit))}  band ${band}%  w3s ${med(rs.map((r) => r.worst3s))} raw>35 ${raw35} ridden ${rs.filter((r) => r.riddenAny).length} quiet>=10 ${rs.filter((r) => r.maxQuiet >= 10).length} net ${sum("netThrows")} par ${mv("parry")}/blk ${blk} step ${mv("dodge")} kick ${mv("kick")} hv ${mv("heavy")} th ${mv("thrust")} aiStep ${sum("foeStepTH")}/${sum("mainTH")} feint ${sum("foeFeints")} hold ${sum("foeHolds")} kOpen ${sum("kickOpenFoe")}`);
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
    const bases = quick ? [1] : [1, 1 + SET_B];
    const stArg = String(arg("starter", "all"));
    const starterPersonas = stArg === "none" ? [] : stArg === "all" ? PERSONAS : stArg.split(",");
    const chunks = (n) => { const r = []; for (const b of bases) for (let s = 0; s < n; s += CHUNK) r.push([b + s, Math.min(CHUNK, n - s)]); return r; };
    const heavyFirst = (b) => (["p3", "l1", "pit", "c3", "k3", "k2", "k1", "p1", "p2"].includes(b) ? 0 : 1);
    const boutsSorted = BOUTS.slice().sort((x, y) => heavyFirst(x) - heavyFirst(y));
    const tasks = [];
    // round 4: the judged ladder is the KIT LADDER ("upgraded"); the starter kit is the side table
    // (S9); the novice as he played before round 4 is printed beside the new one (D8c). The
    // committed personas' table lives in the committed sim's reference card (--ref), not here.
    for (const bout of boutsSorted) for (const persona of [...PERSONAS, "novice_r3", ...SHIP_FAMILIES]) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "cell", set: "upgraded", persona, bout, s0, n });
    if (!quick) for (const bout of boutsSorted) for (const persona of starterPersonas) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "cell", set: "starter", persona, bout, s0, n });
    if (!quick) for (const verb of VERBS) for (const bout of duelBouts) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "abl", verb, bout, s0, n });
    for (const [a, b] of pairs) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "ai", a, b, s0, n });
    for (const bout of BEASTS) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "beast", bout, s0, n });
    for (const script of CHEAP) for (const bout of cheapBouts) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "cheap", script, bout, s0, n });
    for (const script of CRIT) for (const bout of duelBouts) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "crit", script, bout, s0, n });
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
    const card = { what: "sim_targets", round: 4, kit: "ladder", root, seeds, quick, bases, ladder: L, ladderRecs: { upgraded: {}, starter: quick ? null : {} }, abl: {}, ai: [], beasts: {}, cheap: {}, crit: {}, exhaust: null, probes,
      critHash: sha(path.join(HERE, "own_players.mjs")) + "+" + sha(path.join(HERE, "fin_players.mjs")),
      personaHash: { committed: sha(path.join(HERE, "personas_committed.mjs")), upgraded: sha(path.join(HERE, "personas.mjs")) },
      harnessHash: sha(path.join(HERE, "sim_harness.mjs")), cheapHash: sha(path.join(HERE, "cheap_players.mjs")),
      simHash: Object.fromEntries([["combat", "sim"], ["ai", "sim"], ["match", "sim"], ["weapons", "data"], ["roster", "data"]].map(([m, d]) => [m, sha(path.join(root, "runtime", d, `${m}.js`))])) };
    const aiMap = new Map();
    tasks.forEach((t, i) => {
      const out = res[i];
      if (t.k === "cell") (card.ladderRecs[t.set][`${t.persona}|${t.bout}`] ||= []).push(...out);
      else if (t.k === "abl") (card.abl[`${t.verb}|${t.bout}`] ||= []).push(...out);
      else if (t.k === "ai") { const k = `${t.a}|${t.b}`; if (!aiMap.has(k)) aiMap.set(k, { a: t.a, b: t.b, recs: [] }); aiMap.get(k).recs.push(...out); }
      else if (t.k === "beast") (card.beasts[t.bout] ||= []).push(...out);
      else if (t.k === "cheap") (card.cheap[`${t.script}|${t.bout}`] ||= []).push(...out);
      else if (t.k === "crit") (card.crit[`${t.script}|${t.bout}`] ||= []).push(...out);
      else card.exhaust = out;
    });
    const bySeed = (a, b) => a.seed - b.seed;
    for (const set of Object.keys(card.ladderRecs)) if (card.ladderRecs[set]) for (const k of Object.keys(card.ladderRecs[set])) card.ladderRecs[set][k].sort(bySeed);
    for (const o of [card.abl, card.beasts, card.cheap, card.crit]) for (const k of Object.keys(o)) o[k].sort(bySeed);
    card.ai = pairs.map(([a, b]) => { const e = aiMap.get(`${a}|${b}`); e.recs.sort(bySeed); return e; });
    card.hash = crypto.createHash("sha256").update(JSON.stringify([card.ladderRecs, card.abl, card.ai, card.beasts, card.cheap, card.exhaust, card.crit])).digest("hex").slice(0, 16);
    card.wallS = Math.round((Date.now() - t0) / 1000);
    // DETERMINISM: replay a spread of cells on the main thread and compare with the workers' records
    if (!quick) {
      const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
      const M = await H.loadRoot(root);
      const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
      const det = []; let same = 0, n = 0;
      // (ship pass: + the beginner under the safety nets, and same-process repeats in reverse order)
      const dopOf = (name) => { const at = name.indexOf("@"); if (at < 0) return [name, {}]; const o = {}; for (const tok of name.slice(at + 1).split("+")) { if (tok === "easy") o.difficulty = "easy"; else if (/^m\d$/.test(tok)) o.mercy = +tok.slice(1); } return [name.slice(0, at), o]; };
      const cellsDet = [["duelist", "v1"], ["novice", "t2"], ["duelist", "g4"], ["masher", "m1"], ["turtle", "l2"], ["duelist", "p1"], ["novice@easy+m3", "v5"], ["duelist", "c3"]];
      const first = new Map();
      for (const [persona, bout] of cellsDet) for (const sd of [3, 104]) {
        const [pn, dop] = dopOf(persona);
        const p = P.makePersona(pn, { seed: sd, rules: "duel" }); p.intents = p.intents || new Map(); p.notes = p.notes || [];
        const a = JSON.stringify(slim(H.runPersonaBout(M, p, bout, sd, { kit: "ladder", ...dop })));
        first.set(`${persona}|${bout}|${sd}`, a);
        const b = JSON.stringify((card.ladderRecs.upgraded[`${persona}|${bout}`] || []).find((r) => r.seed === sd));
        n++; if (a === b) same++; else det.push(`${persona}|${bout}|${sd}`);
      }
      let rs = 0, rn = 0; const rdiff = [];
      for (const [persona, bout] of cellsDet.slice().reverse()) for (const sd of [104, 3]) {
        const [pn, dop] = dopOf(persona);
        const p = P.makePersona(pn, { seed: sd, rules: "duel" }); p.intents = p.intents || new Map(); p.notes = p.notes || [];
        const a = JSON.stringify(slim(H.runPersonaBout(M, p, bout, sd, { kit: "ladder", ...dop })));
        rn++; if (a === first.get(`${persona}|${bout}|${sd}`)) rs++; else rdiff.push(`${persona}|${bout}|${sd}`);
      }
      card.determinism = { same, n, differ: det, repeat: { same: rs, n: rn, differ: rdiff } };
    }
    const outFile = path.join(HERE, "runs", `tgt_${tag}.json.gz`);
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
    const setNames = C.quick ? ["A"] : ["A", "B"];
    const inSet = (s) => (r) => (s === "A" ? r.seed <= SET_B : r.seed > SET_B);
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
    const tableSets = ["committed", "upgraded", "starter"].filter((k) => C.ladderRecs[k] && Object.keys(C.ladderRecs[k]).length);
    for (const set of tableSets) {
      out.push(`-- ${set} personas: wins of ${C.seeds * setNames.length} (both sets)${R ? "; (committed sim)" : ""}`);
      out.push("          " + L.map((d) => d.id.padStart(5)).join(""));
      for (const p of [...PERSONAS, ...(set === "upgraded" ? ["novice_r3"] : [])]) out.push(`  ${p.padEnd(8)}` + L.map((d) => String(W(recs(C, set, `${p}|${d.id}`))).padStart(5)).join(""));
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
      // spec 8.3: every champion (and the two bosses) wins AND loses at least 20% against the duelist
      const ch = [];
      for (const b of CHAMPION_BOUTS(L)) {
        let cv = "PASS";
        for (const s of setNames) { const pc = pct(recs(C, "upgraded", `duelist|${b}`, s)); cv = worse(cv, pc >= 20 && pc <= 80 ? "PASS" : pc >= 15 && pc <= 85 ? "WITHIN TOLERANCE" : "FAIL"); }
        v = worse(v, cv);
        ch.push(`${b} ${pct(recs(C, "upgraded", `duelist|${b}`)).toFixed(0)}%${cv === "PASS" ? "" : cv === "FAIL" ? "!" : "~"}`);
      }
      parts.push(`champions and bosses, duelist wins (20-80%): ${ch.join(" ")}`);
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
      // the 35% cap (spec 4.7 / 8.3): share of the novice's duel bouts that break it, now v the committed sim
      const brk = (card, set) => { const rs = duelBouts.flatMap((b) => recs(card, set, `novice|${b}`)); return rs.length ? (100 * rs.filter((r) => r.worst3s > 0.35).length) / rs.length : NaN; };
      const bNow = brk(C, "upgraded"), bRef = R ? brk(R, "committed") : NaN;
      if (R && bNow > bRef + 5) v = worse(v, bNow > bRef + 10 ? "FAIL" : "WITHIN TOLERANCE");
      wl.push(`novice duel bouts over the 35% cap ${f1(bNow)}%${R ? ` (committed sim ${f1(bRef)}%)` : ""}`);
      put("T5", v, `novice by rank (t1>=95 tiro>=40 greg 25-40 vet 10-25; tolerance = measured noise ${tol(ladderNoise).toFixed(0)} pts): ${parts.join("; ")}; worst 3 s median % of health${R ? " (committed sim)" : ""}: ${wl.join(", ")}`);
    }

    // --- T6 cheap players ---
    // TARGET MODE, standing set (2026-12-01 fix-up): every cheap script on EVERY duel
    // bout, capped by rank with spec 8.3's masher row (tiro 35%, gregarius and up 10%;
    // +5 points tolerated); the masher, audit bot and turtle personas against their own
    // 8.3 rows at every rank. The brief's T6 ("from veteranus up <= 10%, masher <= 35%
    // at t2-t4") is the upper half of this; the checker showed the lower half hiding.
    {
      let v = "PASS"; const over = []; const vetUp = duelBouts.filter((b) => RANKS.indexOf(rankOf[b]) >= 2);
      const lines = [];
      for (const s of setNames) {
        for (const sc of CHEAP) for (const b of duelBouts) {
          const rs = (C.cheap[`${sc}|${b}`] || []).filter(inSet(s)); if (!rs.length) continue; const pc = pct(rs);
          const cap = CHEAP_CAP[rankOf[b]];
          if (pc > cap) { v = worse(v, pc <= cap + 5 ? "WITHIN TOLERANCE" : "FAIL"); over.push(`${s}:${sc} ${b} ${pc.toFixed(0)}% (cap ${cap})`); }
        }
        for (const set of tableSets) for (const p of Object.keys(PERSONA_CAP)) for (const b of duelBouts) {
          const pc = pct(recs(C, set, `${p}|${b}`, s)); const cap = PERSONA_CAP[p][rankOf[b]];
          if (pc > cap) { v = worse(v, pc <= cap + 5 ? "WITHIN TOLERANCE" : "FAIL"); over.push(`${s}:${set}.${p} ${b} ${pc.toFixed(0)}% (cap ${cap})`); }
        }
      }
      let retreatRuling = 0; const rr = {};
      for (const sc of RETREATERS) for (const k of Object.keys(C.cheap)) if (k.startsWith(sc + "|")) { const n = C.cheap[k].filter((r) => r.won && r.end === "referee").length; if (n) { retreatRuling += n; rr[k] = n; } }
      for (const set of tableSets) for (const d of L) { const n = recs(C, set, `kiter|${d.id}`).filter((r) => r.won && r.end === "referee").length; if (n) { retreatRuling += n; rr[`${set}.kiter|${d.id}`] = n; } }
      if (retreatRuling) v = "FAIL";
      for (const sc of CHEAP) lines.push(`${sc} ` + duelBouts.map((b) => W(C.cheap[`${sc}|${b}`] || [])).join("/"));
      put("T6", v, `cheap players on every duel bout (${duelBouts.join(" ")}), wins of ${C.seeds * setNames.length}; caps tiro 35% / gregarius+ 10% (+5 tolerated); personas by spec 8.3 rows:
      ${lines.join("\n      ")}
      masher ${duelBouts.map((b) => W(recs(C, "upgraded", `masher|${b}`))).join("/")}; audit ${duelBouts.map((b) => W(recs(C, "upgraded", `audit|${b}`))).join("/")}; turtle ${duelBouts.map((b) => W(recs(C, "upgraded", `turtle|${b}`))).join("/")}
      wins on a referee ruling by a retreater (back, backclick, runrecover, kiter): ${retreatRuling}${retreatRuling ? " " + JSON.stringify(rr) : ""}${over.length ? "\n      over the cap: " + over.join(", ") : ""}`);
      const refWins = CHEAP.map((sc) => [sc, duelBouts.reduce((n, b) => n + (C.cheap[`${sc}|${b}`] || []).filter((r) => r.won && r.end === "referee").length, 0)]).filter(([, n]) => n);
      out.push(`  info: cheap wins on the referee's clock: ${refWins.length ? refWins.map(([k, n]) => `${k} ${n}`).join(", ") : "none"}; vet-up bouts ${vetUp.join(" ")}`);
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
        // spec 8.3 "worst 3 s health loss at most 35%": judged as the share of bouts that break it
        const brk = rs.length ? (100 * rs.filter((r) => r.worst3s > 0.35).length) / rs.length : NaN;
        checks.push(["w3s", brk <= 10, brk <= 20]);
        x.brk = brk;
        for (const [k, ok, tolok] of checks) { const vv = ok ? "PASS" : tolok ? "WITHIN TOLERANCE" : "FAIL"; v = worse(v, vv); if (vv !== "PASS") fails.push(`${rk}.${k}${vv === "FAIL" ? "" : "~"}`); }
        parts.push(`${rk}: band ${f1(x.band)}% min ${f1(x.min)} exch ${f1(x.exch)} 1st ${f1(x.first)}s len ${f1(x.len)}s (${RANK_LEN[rk].join("-")}) lead ${f1(x.lead)}% ref ${f1(x.ref)}% over-35%-in-3s ${f1(x.brk)}%`);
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
      // the beasts as PLAYERS meet them (checker 2026-12-01: the kitted Brain hid a collapse):
      // the novice and the duelist, now v the committed sim's committed personas; a drop
      // beyond the two-sample band fails, a rise does not
      if (R) {
        const pb = [];
        for (const b of BEASTS) for (const p of ["novice", "duelist"]) {
          const a = recs(C, "upgraded", `${p}|${b}`), r = recs(R, "committed", `${p}|${b}`);
          if (!a.length || !r.length) continue;
          const n = W(a), N = a.length, rw = W(r), rN = r.length;
          const pp = (n + rw) / (N + rN), z = (n / N - rw / rN) / Math.sqrt(Math.max(1e-9, pp * (1 - pp) * (1 / N + 1 / rN)));
          v = worse(v, z >= -2.0 ? "PASS" : z >= -3.05 ? "WITHIN TOLERANCE" : "FAIL");
          pb.push(`${b} ${p} ${n}/${N} (committed ${rw}/${rN}, z ${z.toFixed(1)})`);
        }
        parts.push(`beasts as the personas meet them (a drop beyond z -2 fails): ${pb.join(", ")}`);
      }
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
      const acc = (100 * nP) / Math.max(1, nP + nB);
      v = worse(v, acc <= 10 ? "PASS" : acc <= 15 ? "WITHIN TOLERANCE" : "FAIL");
      parts.push(`duelist parries ${att}; novice parries ${nP} v blocks ${nB}: accidental parry share ${f1(acc)}% (spec 8.3: <= 10%, judged)`);
      put("T11", v, parts.join("\n      "));
    }

    out.push("");
    const fin = verdicts.map((x) => `${x.id} ${x.v}`).join(" | ");
    out.push(`SUMMARY  ${fin}`);
    console.log(out.join("\n"));
  }

  // ---------------------------------------------------------------------------------------------
  // THE SHIP CHECK (ship pass, 2026-12-01): the lead's rows A-G, on the kit ladder, both seed sets.
  // A row passes only if it passes on BOTH sets. Jousts (j1-j3) are their own sim (sim/joust.js, not
  // persona-driven) and are left out of the per-bout rows; the Pit is judged by survival time.
  function ship(nowFile) {
    const C = readCard(nowFile);
    const out = []; const rows = [];
    const L = C.ladder;
    const rankOf = Object.fromEntries(L.map((d) => [d.id, d.rank]));
    const typeOf = Object.fromEntries(L.map((d) => [d.id, d.type]));
    const duelBouts = L.filter((d) => DUEL_TYPES.has(d.type)).map((d) => d.id);
    const setNames = C.quick ? ["A"] : ["A", "B"];
    const inSet = (s) => (r) => (s === "A" ? r.seed <= SET_B : r.seed > SET_B);
    const recs = (key, s) => { const x = C.ladderRecs.upgraded && C.ladderRecs.upgraded[key]; return x ? (s ? x.filter(inSet(s)) : x) : []; };
    const cheapR = (sc, b, s) => { const x = C.cheap[`${sc}|${b}`] || []; return s ? x.filter(inSet(s)) : x; };
    const W = (rs) => rs.filter((r) => r.won).length;
    const pct = (rs) => (rs.length ? (100 * W(rs)) / rs.length : NaN);
    const share = (rs, f) => (rs.length ? (100 * rs.filter(f).length) / rs.length : NaN);
    const med = (xs) => { const v = xs.filter((x) => x !== null && x !== undefined && isFinite(x)).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
    const f0 = (x) => (x === null || x === undefined || !isFinite(x) ? "-" : (+x).toFixed(0));
    const f1 = (x) => (x === null || x === undefined || !isFinite(x) ? "-" : (+x).toFixed(1));
    const put = (id, ok, text) => { rows.push({ id, ok }); out.push(`${ok === null ? "INFO" : ok ? "PASS" : "FAIL"}  ${id.padEnd(3)} ${text}`); };
    const rankBouts = (rk) => duelBouts.filter((b) => rankOf[b] === rk);
    const byRank = (persona, s) => { const o = { t1: pct(recs(`${persona}|t1`, s)) }; for (const rk of RANKS) o[rk] = pct(rankBouts(rk).flatMap((b) => recs(`${persona}|${b}`, s))); return o; };
    const judged = L.filter((d) => d.type !== "joust").map((d) => d.id);
    let NB = 0;
    for (const d of L) for (const p of ["duelist", "novice"]) { const a = recs(`${p}|${d.id}`, "A"), b = recs(`${p}|${d.id}`, "B"); if (a.length && b.length) NB = Math.max(NB, Math.abs(pct(a) - pct(b))); }
    out.push(`SHIP CHECK  ${C.root}  [${C.hash}]  kit ladder  seeds ${C.seeds} x ${setNames.length} sets${C.quick ? "  (QUICK: set A only, no probes)" : ""}`);
    out.push(`  sim ${JSON.stringify(C.simHash)}  personas ${JSON.stringify(C.personaHash)}  cheap ${C.cheapHash || "-"}  harness ${C.harnessHash}`);
    out.push(`  noise band (duelist and novice kit-ladder cells, set A v set B): up to ${f0(NB)} points; jousts left out (their own sim)`);
    // tables of the new families
    out.push(`-- wins of ${C.seeds * setNames.length} (both sets) on every bout`);
    out.push("              " + L.map((d) => d.id.padStart(5)).join(""));
    for (const p of ["duelist", "duelist@easy", "novice", "novice@m3", "novice@easy", "novice@easy+m3"]) out.push(`  ${p.padEnd(14)}` + L.map((d) => String(W(recs(`${p}|${d.id}`))).padStart(5)).join(""));
    // ---- A ----
    {
      const parts = []; let ok = true;
      if (C.probes) { const bad = Object.entries(C.probes).filter(([, v]) => v.exit !== 0); if (bad.length) ok = false; parts.push(`probes ${Object.entries(C.probes).map(([k, v]) => `${k} ${v.exit}`).join(", ")}${bad.length ? " | failing: " + bad.map(([k, v]) => `${k}: ${(v.fails || []).join(" / ")}`).join("; ") : ""}`); }
      else { ok = false; parts.push("probes not run (quick)"); }
      if (C.determinism) { if (C.determinism.same !== C.determinism.n) ok = false; parts.push(`determinism: main-thread replays ${C.determinism.same}/${C.determinism.n}${C.determinism.repeat ? `, same-process repeats ${C.determinism.repeat.same}/${C.determinism.repeat.n}` : ""}`); if (C.determinism.repeat && C.determinism.repeat.same !== C.determinism.repeat.n) ok = false; }
      else { ok = false; parts.push("determinism not measured"); }
      const capped = []; for (const d of L) { const rs = PERSONAS.flatMap((p) => recs(`${p}|${d.id}`)); const c = rs.filter((r) => !r.resolved).length; if (c && d.type !== "survival") capped.push(`${d.id} ${c}`); if (!rs.length) capped.push(`${d.id} no records`); }
      if (capped.length) ok = false;
      parts.push(`all ${L.length} bouts resolve: ${capped.length ? capped.join(", ") : "yes"}`);
      put("A", ok, parts.join("; "));
    }
    // ---- B ----
    {
      let ok = true; const parts = [];
      for (const s of setNames) {
        const r = byRank("duelist", s);
        if (!(r.t1 >= 95)) ok = false;
        let prev = Infinity, mono = true; for (const rk of RANKS) { if (r[rk] > prev + NB) mono = false; prev = r[rk]; }
        if (!mono) ok = false;
        parts.push(`set ${s}: t1 ${f0(r.t1)} ` + RANKS.map((k) => `${k} ${f0(r[k])}`).join(" ") + (mono ? " (monotonic within noise)" : " (NOT monotonic)"));
      }
      const low = [];
      for (const s of setNames) for (const b of judged) {
        if (b === "pit") continue;
        const v = pct(recs(`duelist|${b}`, s)); if (!(v >= 20)) { ok = false; low.push(`${s}:${b} ${f0(v)}%`); }
      }
      parts.push(`every bout >= 20% (jousts out, the Pit below): ${low.length ? "under: " + low.join(", ") : "met"}`);
      // the Pit by survival: median survival not below the round-4 reference (173 s, checker's re-check)
      const pitMed = med(recs("duelist|pit").map((r) => r.fightS));
      if (!(pitMed >= 173)) ok = false;
      parts.push(`the Pit, duelist median survival ${f0(pitMed)} s (round 4: 173 s; must not fall below)`);
      const ch = [];
      for (const b of CHAMPION_BOUTS(L)) { const v = setNames.map((s) => pct(recs(`duelist|${b}`, s))); if (v.some((x) => x < 15 || x > 85)) ok = false; ch.push(`${b} ${v.map(f0).join("/")}`); }
      parts.push(`champions and bosses 15-85%: ${ch.join(", ")}`);
      put("B", ok, "skilled reference (duelist), normal: " + parts.join("; "));
    }
    // ---- C ----
    {
      let ok = true; const parts = [];
      const need = (fam, bars) => {
        for (const s of setNames) {
          const r = byRank(fam, s);
          const bad = Object.entries(bars).filter(([k, v]) => !(r[k] >= v));
          if (bad.length) ok = false;
          parts.push(`${fam} set ${s}: ` + Object.keys(bars).map((k) => `${k} ${f0(r[k])}${r[k] >= bars[k] ? "" : "!"}`).join(" "));
        }
      };
      need("novice", { t1: 95, tiro: 55, gregarius: 35, veteranus: 12 });
      need("novice@m3", { veteranus: 40 });
      need("novice@easy", { tiro: 80, gregarius: 60, veteranus: 35, primus: 20 });
      const low = [];
      for (const s of setNames) for (const b of judged) { if (b === "pit") continue; const v = pct(recs(`novice@easy+m3|${b}`, s)); if (!(v >= 8)) { ok = false; low.push(`${s}:${b} ${f0(v)}%`); } }
      parts.push(`novice easy at mercy 3, every bout >= 8% (jousts and the Pit out): ${low.length ? "under: " + low.join(", ") : "met"}`);
      put("C", ok, "beginner (novice persona): " + parts.join("; "));
    }
    // ---- D ----
    {
      let ok = true; const over = []; const clock = [];
      const waiters = [...(CP.CHEAP_WAITERS || [])];
      for (const s of setNames) for (const b of duelBouts) {
        if (RANKS.indexOf(rankOf[b]) < 1) continue;
        const du = pct(recs(`duelist|${b}`, s));
        for (const sc of waiters) { const rs = cheapR(sc, b, s); if (!rs.length) continue; const pc = pct(rs); const ck = rs.filter((r) => r.won && r.end === "referee").length; if (pc > du + 10) { ok = false; over.push(`${s}:${sc} ${b} ${f0(pc)}% v duelist ${f0(du)}%`); } if (ck) { ok = false; clock.push(`${s}:${sc} ${b} ${ck}`); } }
        const tu = recs(`turtle|${b}`, s); const pt = pct(tu); const ckt = tu.filter((r) => r.won && r.end === "referee").length;
        if (pt > du + 10) { ok = false; over.push(`${s}:turtle ${b} ${f0(pt)}% v duelist ${f0(du)}%`); } if (ckt) { ok = false; clock.push(`${s}:turtle ${b} ${ckt}`); }
      }
      const tab = [...waiters, "turtle"].map((sc) => `${sc} ` + duelBouts.filter((b) => RANKS.indexOf(rankOf[b]) >= 1).map((b) => `${b} ${W(sc === "turtle" ? recs(`turtle|${b}`) : cheapR(sc, b))}`).join(" "));
      put("D", ok, `waiters (${waiters.join(", ")}, turtle) on every duel bout from gregarius up: <= duelist + 10 points, none on the clock. wins of ${C.seeds * setNames.length}: duelist ${duelBouts.filter((b) => RANKS.indexOf(rankOf[b]) >= 1).map((b) => `${b} ${W(recs(`duelist|${b}`))}`).join(" ")}\n        ${tab.join("\n        ")}${over.length ? "\n        over: " + over.join(", ") : ""}${clock.length ? "\n        clock wins: " + clock.join(", ") : ""}`);
    }
    // ---- E ----
    {
      const ic = setNames.map((s) => pct(cheapR("inclick", "g4", s))), ma = setNames.map((s) => pct(recs("masher|g4", s)));
      put("E", ic.every((x) => x <= 50) && ma.every((x) => x <= 40), `g4: walk-in-and-click ${ic.map(f0).join("/")}% (<= 50), masher ${ma.map(f0).join("/")}% (<= 40); info: duelist ${f0(pct(recs("duelist|g4")))}%, novice ${f0(pct(recs("novice|g4")))}%, t4 inclick ${f0(pct(cheapR("inclick", "t4")))}%`);
    }
    // ---- E2 (finish lane, 2026-12-07): THE CRITIC'S ONE-BUTTON PLAYERS ON THE DEFAULT DIFFICULTY ----
    // His blocker: on 'easy' (the default) mashing J while walking in, or walking in and clicking, won the
    // early ladder and the champions as often as honest play or more. Bars: on every duel bout from
    // veteranus up each wins at most 35%; on every duel bout from gregarius up neither beats his honest
    // player by more than 10 points (honesthint). Both sets. (Bouts the ruler judges as duels: DUEL_TYPES.)
    if (C.crit && Object.keys(C.crit).length) {
      let ok = true; const bad = [];
      const critR = (sc, b, s) => { const x = C.crit[`${sc}|${b}`] || []; return s ? x.filter(inSet(s)) : x; };
      for (const s of setNames) for (const b of duelBouts) {
        const ri = RANKS.indexOf(rankOf[b]); if (ri < 1) continue;
        const hon = pct(critR("honesthint", b, s));
        for (const sc of ["mash", "walkclick"]) {
          const v = pct(critR(sc, b, s));
          if (ri >= 2 && v > 35) { ok = false; bad.push(`${s}:${sc} ${b} ${f0(v)}% (> 35)`); }
          if (v > hon + 10) { ok = false; bad.push(`${s}:${sc} ${b} ${f0(v)}% v honest ${f0(hon)}%`); }
        }
      }
      const tab = CRIT.map((sc) => `${sc.padEnd(10)} ` + duelBouts.map((b) => `${b} ${W(critR(sc, b))}`).join(" "));
      put("E2", ok, `the critic's players on the DEFAULT difficulty ('easy'), wins of ${C.seeds * setNames.length}:\n        ${tab.join("\n        ")}${bad.length ? "\n        over: " + bad.join(", ") : ""}`);
    } else put("E2", false, "the critic's players were not run (an older card)");
    // ---- F ----
    {
      let ok = true; const parts = [];
      const fams = ["duelist", "novice"];
      const q = duelBouts.flatMap((b) => fams.flatMap((p) => recs(`${p}|${b}`))).filter((r) => r.maxQuiet >= 10);
      if (q.length) ok = false;
      const qa = C.ai.flatMap((x) => x.recs).filter((r) => r.maxQuiet >= 10).length;
      if (qa) ok = false;
      const qo = duelBouts.flatMap((b) => ["masher", "audit", "turtle"].flatMap((p) => recs(`${p}|${b}`))).filter((r) => r.maxQuiet >= 10).length;
      parts.push(`10-s stretches with no blow thrown within reach (two hostiles within 4 m): duelist+novice duel bouts ${q.length}, AI pairs ${qa} (both must be 0; info: masher/audit/turtle ${qo})`);
      for (const p of fams) {
        const line = [];
        for (const rk of RANKS) { const v = setNames.map((s) => share(rankBouts(rk).flatMap((b) => recs(`${p}|${b}`, s)), (r) => r.end === "referee")); if (v.some((x) => x > 8)) ok = false; line.push(`${rk} ${v.map(f1).join("/")}`); }
        parts.push(`${p} referee endings % by rank (<= 8): ${line.join(", ")}`);
      }
      put("F", ok, parts.join("; "));
    }
    // ---- S7 length ----
    {
      const len = (rk) => med(rankBouts(rk).flatMap((b) => recs(`duelist|${b}`)).map((r) => r.fightS));
      const v = len("veteranus"), l = len("legend");
      put("S7", v >= 60 && v <= 100 && l <= 140, `duelist duel median length: ${RANKS.map((rk) => `${rk} ${f0(len(rk))} s`).join(", ")} (veteranus 60-100, legend <= 140)`);
    }
    // ---- G (information only) ----
    {
      const parts = [];
      const others = CHEAP.filter((sc) => !(CP.CHEAP_WAITERS || new Set()).has(sc));
      parts.push("other cheap scripts, wins of " + (C.seeds * setNames.length) + " on t1 + duel bouts (" + ["t1", ...duelBouts].join(" ") + "):");
      for (const sc of others) parts.push(`  ${sc.padEnd(13)} ` + ["t1", ...duelBouts].map((b) => W(cheapR(sc, b))).join("/") + `  (clock wins ${duelBouts.reduce((n, b) => n + cheapR(sc, b).filter((r) => r.won && r.end === "referee").length, 0)})`);
      for (const p of ["masher", "audit", "turtle", "kiter"]) parts.push(`  ${p.padEnd(13)} ` + ["t1", ...duelBouts].map((b) => W(recs(`${p}|${b}`))).join("/"));
      if (C.abl && Object.keys(C.abl).length) {
        const allD = duelBouts.flatMap((b) => recs(`duelist|${b}`)); const bw = W(allD), bn = allD.length;
        parts.push(`verb ablation (duelist on t2..l3, full kit ${f1(100 * bw / bn)}%): ` + VERBS.map((v) => { const rs = duelBouts.flatMap((b) => C.abl[`${v}|${b}`] || []); const w = W(rs), n = rs.length; const pp = (w + bw) / (n + bn); const z = (w / n - bw / bn) / Math.sqrt(Math.max(1e-9, pp * (1 - pp) * (1 / n + 1 / bn))); return `no ${v} ${f1(100 * w / n)}% (z ${z.toFixed(1)})`; }).join(", "));
      }
      parts.push("AI pairs at veteranus (a-b wins, referee): " + C.ai.map(({ a, b, recs: rs }) => `${a.slice(0, 5)}-${b.slice(0, 5)} ${rs.filter((r) => r.aWon).length}-${rs.filter((r) => r.bWon).length}${rs.filter((r) => r.end === "referee").length ? " r" + rs.filter((r) => r.end === "referee").length : ""}`).join(", "));
      const nov = duelBouts.flatMap((b) => recs(`novice|${b}`)), du = duelBouts.flatMap((b) => recs(`duelist|${b}`));
      parts.push(`bursts (share of duel bouts losing > 35% in 3 s), raw / after the last-resort rule: novice ${f1(share(nov, (r) => r.worst3sRaw > 0.35))}% / ${f1(share(nov, (r) => r.worst3s > 0.35))}%, duelist ${f1(share(du, (r) => r.worst3sRaw > 0.35))}% / ${f1(share(du, (r) => r.worst3s > 0.35))}%; the rule fired in ${f1(share(duelBouts.flatMap((b) => PERSONAS.flatMap((p) => recs(`${p}|${b}`))), (r) => (r.riddenAny || 0) > 0))}% of persona duel bouts`);
      const lenOf = (p) => RANKS.map((rk) => `${rk} ${f0(med(rankBouts(rk).flatMap((b) => recs(`${p}|${b}`)).map((r) => r.fightS)))}`).join(" ");
      parts.push(`fight lengths (median s): duelist ${lenOf("duelist")}; novice ${lenOf("novice")}; AI pairs ${f0(med(C.ai.flatMap((x) => x.recs).map((r) => r.fightS)))}`);
      const bl = BEASTS.map((b) => `${b} ${W(C.beasts[b] || [])}/${(C.beasts[b] || []).length}`).join(", ");
      parts.push(`beasts (Brain-driven kitted man): ${bl}; as the personas meet them: ` + BEASTS.map((b) => `${b} duelist ${W(recs(`duelist|${b}`))} novice ${W(recs(`novice|${b}`))}`).join(", "));
      put("G", null, parts.join("\n        "));
    }
    // ---- DEF (new-fight lane, 2026-12-01): THE DEFAULT PROFILE. The default difficulty is now 'easy'
    // (Tiro - forgiving): a player with no stored choice gets it. The lead's bars for it: the beginner
    // t1 >= 95, tiro >= 80, gregarius >= 60, veteranus >= 35, primus >= 20; at mercy 3 no bout under 8%;
    // the skilled reference >= 20% on every bout (jousts out, the Pit judged in B). On BOTH sets.
    {
      let ok = true; const parts = [];
      for (const s of setNames) {
        const r = byRank("novice@easy", s); const bars = { t1: 95, tiro: 80, gregarius: 60, veteranus: 35, primus: 20 };
        for (const k of Object.keys(bars)) if (!(r[k] >= bars[k])) ok = false;
        parts.push(`beginner easy set ${s}: ` + Object.keys(bars).map((k) => `${k} ${f0(r[k])}${r[k] >= bars[k] ? "" : "!"}`).join(" ") + ` (champion ${f0(r.champion)} legend ${f0(r.legend)})`);
      }
      const low = []; for (const s of setNames) for (const b of judged) { if (b === "pit") continue; const v = pct(recs(`novice@easy+m3|${b}`, s)); if (!(v >= 8)) { ok = false; low.push(`${s}:${b} ${f0(v)}%`); } }
      parts.push(`beginner easy at mercy 3, every bout >= 8%: ${low.length ? "under: " + low.join(", ") : "met"}`);
      const lowD = []; for (const s of setNames) for (const b of judged) { if (b === "pit") continue; const v = pct(recs(`duelist@easy|${b}`, s)); if (!(v >= 20)) { ok = false; lowD.push(`${s}:${b} ${f0(v)}%`); } }
      for (const s of setNames) { const r = byRank("duelist@easy", s); parts.push(`skilled reference easy set ${s}: t1 ${f0(r.t1)} ` + RANKS.map((k) => `${k} ${f0(r[k])}`).join(" ")); }
      parts.push(`skilled reference easy, every bout >= 20%: ${lowD.length ? "under: " + lowD.join(", ") : "met"}`);
      put("DEF", ok, "THE DEFAULT PROFILE ('easy'): " + parts.join("; "));
    }
    out.push("");
    const bad = rows.filter((r) => r.ok === false).map((r) => r.id);
    out.push(`SHIP CHECK: ${bad.length ? "FAIL (" + bad.join(" ") + ")" : "PASS"}   [${rows.map((r) => `${r.id} ${r.ok === null ? "info" : r.ok ? "pass" : "FAIL"}`).join(" | ")}]`);
    console.log(out.join("\n"));
  }

  // ---------------------------------------------------------------------------------------------
  // THE PLAYER GATE (round 4, 2026-12-01). One PASS / FAIL line per gate of the round-4 brief
  // (D1-D8, S9-S13, probes, determinism, resolution, no bout unwinnable), with the numbers.
  // Every judged family plays the KIT LADDER (sim_harness KIT_PLAN); the starter-kit table is
  // printed beside it. Two independent 100-seed sets (A = 1-100, B = 101-200); a gate passes
  // only if it passes on BOTH sets (and pooled where it is a pooled number). The noise band is
  // the largest A-B difference over the kit ladder's persona cells, in points.
  // Timing honesty, stated: the novice, the duelist and the 18 checker scripts react through
  // a perception delay plus a seeded motor delay of 120 ms + N(0, 60 ms) per decision
  // (personas.mjs jitterPad); the original ten cheap scripts and the masher / turtle / audit
  // read the screen with NO delay (that only makes them stricter). Persona presses of J last a
  // seeded 70-200 ms (novice, duelist, masher); the cheap scripts tap 70 ms unless they hold.
  function gate(nowFile) {
    const C = readCard(nowFile);
    const R = arg("ref") && arg("ref") !== true ? readCard(String(arg("ref"))) : null;
    const out = []; const rows = [];
    const L = C.ladder;
    const rankOf = Object.fromEntries(L.map((d) => [d.id, d.rank]));
    const duelBouts = L.filter((d) => DUEL_TYPES.has(d.type)).map((d) => d.id);
    const setNames = C.quick ? ["A"] : ["A", "B"];
    const inSet = (s) => (r) => (s === "A" ? r.seed <= SET_B : r.seed > SET_B);
    const recs = (set, key, s) => { const x = C.ladderRecs[set] && C.ladderRecs[set][key]; return x ? (s ? x.filter(inSet(s)) : x) : []; };
    const cheapR = (sc, b, s) => { const x = C.cheap[`${sc}|${b}`] || []; return s ? x.filter(inSet(s)) : x; };
    const W = (rs) => rs.filter((r) => r.won).length;
    const pct = (rs) => (rs.length ? (100 * W(rs)) / rs.length : NaN);
    const share = (rs, f) => (rs.length ? (100 * rs.filter(f).length) / rs.length : NaN);
    const med = (xs) => { const v = xs.filter((x) => x !== null && x !== undefined && isFinite(x)).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
    const f0 = (x) => (x === null || x === undefined || !isFinite(x) ? "-" : (+x).toFixed(0));
    const f1 = (x) => (x === null || x === undefined || !isFinite(x) ? "-" : (+x).toFixed(1));
    const z2 = (a, b) => { const n1 = a.length, n2 = b.length; if (!n1 || !n2) return 0; const w1 = W(a), w2 = W(b); const p = (w1 + w2) / (n1 + n2); return (w1 / n1 - w2 / n2) / Math.sqrt(Math.max(1e-9, p * (1 - p) * (1 / n1 + 1 / n2))); };
    const put = (id, ok, text) => { rows.push({ id, ok }); out.push(`${ok === null ? "INFO" : ok ? "PASS" : "FAIL"}  ${id.padEnd(5)} ${text}`); };
    const ATTACKERS = ["masher", "audit", "turtle", "novice", "duelist"];
    const rankBouts = (rk) => duelBouts.filter((b) => rankOf[b] === rk);
    const byRank = (persona, s, set = "upgraded") => { const o = { t1: pct(recs(set, `${persona}|t1`, s)) }; for (const rk of RANKS) o[rk] = pct(rankBouts(rk).flatMap((b) => recs(set, `${persona}|${b}`, s))); return o; };
    let noiseBand = 0;
    for (const d of L) for (const p of PERSONAS) { const a = recs("upgraded", `${p}|${d.id}`, "A"), b = recs("upgraded", `${p}|${d.id}`, "B"); if (a.length && b.length) noiseBand = Math.max(noiseBand, Math.abs(pct(a) - pct(b))); }
    const NB = C.quick ? 10 : noiseBand;
    out.push(`PLAYER GATE  ${C.root}  [${C.hash}]  kit ${C.kit || "starter"}  seeds ${C.seeds} x ${setNames.length} sets${C.quick ? "  (QUICK: PARTIAL, set A only)" : ""}`);
    out.push(`  sim ${JSON.stringify(C.simHash)}  personas ${JSON.stringify(C.personaHash)}  cheap ${C.cheapHash || "-"}  harness ${C.harnessHash}`);
    out.push(`  timing: novice 400 ms, duelist 180 ms, checker scripts 200 ms reaction, each = perception + motor 120 ms + N(0, 60 ms) (seeded, per decision);`);
    out.push(`          masher / turtle / audit / original-ten scripts read the screen with no delay. Persona J presses 70-200 ms (seeded); hold-to-heavy from the sim's DUEL.heavyHold.`);
    out.push(`  noise band (kit ladder persona cells, set A v set B): up to ${f0(noiseBand)} points`);
    // ---- tables ----
    const tab = (set, title, extra = []) => {
      if (!C.ladderRecs[set] || !Object.keys(C.ladderRecs[set]).length) return;
      out.push(`-- ${title}: wins of ${C.seeds * setNames.length} (both sets)`);
      out.push("            " + L.map((d) => d.id.padStart(5)).join(""));
      for (const p of [...PERSONAS, ...extra]) if (Object.keys(C.ladderRecs[set]).some((k) => k.startsWith(p + "|"))) out.push(`  ${p.padEnd(10)}` + L.map((d) => String(W(recs(set, `${p}|${d.id}`))).padStart(5)).join(""));
    };
    tab("upgraded", "KIT LADDER (judged)", ["novice_r3"]);
    tab("starter", "STARTER KIT (side table, S9)");
    const kl = L.map((d) => d.id).join(" ");
    void kl;

    // ---- D1 parry is a read ----
    {
      let ok = true; const bad = [];
      for (const s of setNames) for (const b of duelBouts) {
        const du = pct(recs("upgraded", `duelist|${b}`, s));
        for (const sc of CP.CHEAP_REFLEX || []) { const rs = cheapR(sc, b, s); if (!rs.length) continue; const pc = pct(rs); const clock = rs.filter((r) => r.won && r.end === "referee").length; if (pc > du + 10 || clock) { ok = false; bad.push(`${s}:${sc} ${b} ${f0(pc)}% v duelist ${f0(du)}%${clock ? ` (${clock} on the clock)` : ""}`); } }
      }
      const nov = duelBouts.flatMap((b) => recs("upgraded", `novice|${b}`));
      const nP = nov.reduce((a, r) => a + ((r.mainVerbs || {}).parry || 0), 0), nB = nov.reduce((a, r) => a + ((r.side && r.side.foe.block) || 0), 0);
      const acc = (100 * nP) / Math.max(1, nP + nB);
      if (acc > 15) ok = false;
      const rp = duelBouts.map((b) => `${b} ${W(cheapR("reflexparry", b))}/${W(recs("upgraded", `duelist|${b}`))}`).join(" ");
      put("D1", ok, `reflex parry (reflexparry, parryfish: 200 ms + jitter) <= duelist + 10 on every duel bout, never on the clock; novice accidental-parry share <= 15%: accidental ${f1(acc)}% (${nP} parries / ${nB} blocks); reflexparry/duelist wins of ${C.seeds * setNames.length}: ${rp}${bad.length ? "\n        over: " + bad.join(", ") : ""}`);
    }
    // ---- D2 nobody freezes ----
    {
      let ok = true; const parts = [];
      for (const rk of RANKS) {
        let line = [];
        for (const s of setNames) { const rs = rankBouts(rk).flatMap((b) => ATTACKERS.flatMap((p) => recs("upgraded", `${p}|${b}`, s))); const r = share(rs, (x) => x.end === "referee"); if (r > 8) ok = false; line.push(f1(r)); }
        parts.push(`${rk} ${line.join("/")}%`);
      }
      const aiA = setNames.map((s) => share(C.ai.flatMap((x) => x.recs.filter(inSet(s))), (r) => r.end === "referee"));
      if (aiA.some((x) => x > 15)) ok = false;
      const worstPair = C.ai.map((x) => [x.a + "-" + x.b, share(x.recs, (r) => r.end === "referee")]).sort((a, b) => b[1] - a[1])[0];
      const q10p = duelBouts.flatMap((b) => ATTACKERS.flatMap((p) => recs("upgraded", `${p}|${b}`))).filter((r) => r.maxQuiet >= 10).length;
      const q10a = C.ai.flatMap((x) => x.recs).filter((r) => r.maxQuiet >= 10).length;
      const q10k = duelBouts.flatMap((b) => recs("upgraded", `kiter|${b}`)).filter((r) => r.maxQuiet >= 10).length;
      if (q10p || q10a) ok = false;
      put("D2", ok, `referee endings in persona duel bouts (masher, audit, turtle, novice, duelist) <= 8% at every rank, set A/B: ${parts.join(", ")}; AI v AI ${aiA.map(f1).join("/")}% (<= 15%; worst pair ${worstPair[0]} ${f1(worstPair[1])}%); fights with a 10-s stretch with no blow while two hostiles stand within 4 m: persona duel bouts ${q10p}, AI pairs ${q10a} (must be 0; kiter, info: ${q10k})`);
    }
    // ---- D3 the net ----
    {
      const per = ["duelist", "novice", "audit"].map((p) => { const rs = recs("upgraded", `${p}|g4`); return [p, rs.reduce((a, r) => a + (r.netThrowsFoe || 0), 0) / Math.max(1, rs.length), rs.reduce((a, r) => a + (r.netHits || 0), 0)]; });
      const ok = per.every(([, x]) => x >= 0.5);
      put("D3", ok, `g4 net casts per bout >= 0.5 (retiarius, the persona bouts): ${per.map(([p, x, h]) => `${p} ${x.toFixed(2)} (${h} catches)`).join(", ")}; the net's own rules are probe_combat's`);
    }
    // ---- D4 polearms ----
    {
      let ok = true; const parts = [];
      for (const b of ["t4", "g4"]) {
        const rs = ATTACKERS.flatMap((p) => recs("upgraded", `${p}|${b}`));
        const ref = setNames.map((s) => share(rs.filter(inSet(s)), (r) => r.end === "referee"));
        if (ref.some((x) => x > 10)) ok = false;
        const du = recs("upgraded", `duelist|${b}`);
        const steps = du.reduce((a, r) => a + ((r.mainVerbs || {}).stepSide || 0), 0) / Math.max(1, du.length);
        if (steps > 10) ok = false;
        const cap = b === "g4" ? 35 : 85;
        const ic = setNames.map((s) => pct(cheapR("inclick", b, s))), ma = setNames.map((s) => pct(recs("upgraded", `masher|${b}`, s)));
        if ([...ic, ...ma].some((x) => x > cap)) ok = false;
        parts.push(`${b}: referee ${ref.map(f1).join("/")}% (<=10), duelist side-steps ${f1(steps)}/bout (<=10), inclick ${ic.map(f0).join("/")}% masher ${ma.map(f0).join("/")}% (<=${cap})`);
      }
      put("D4", ok, parts.join("; "));
    }
    // ---- D5 bursts, raw ----
    {
      let ok = true; const parts = [];
      for (const rk of RANKS) {
        const line = setNames.map((s) => share(rankBouts(rk).flatMap((b) => recs("upgraded", `novice|${b}`, s)), (r) => r.worst3sRaw > 0.35));
        const lim = rk === "tiro" || rk === "gregarius" ? 20 : 35;
        if (line.some((x) => x > lim)) ok = false;
        const cl = share(rankBouts(rk).flatMap((b) => recs("upgraded", `novice|${b}`)), (r) => r.worst3s > 0.35);
        parts.push(`${rk} raw ${line.map(f0).join("/")}% (<=${lim}) clamped ${f0(cl)}%`);
      }
      const all = duelBouts.flatMap((b) => PERSONAS.flatMap((p) => recs("upgraded", `${p}|${b}`)));
      const fired = share(all, (r) => (r.riddenAny || 0) > 0);
      if (fired > 5) ok = false;
      const du = duelBouts.flatMap((b) => recs("upgraded", `duelist|${b}`));
      put("D5", ok, `novice duel bouts losing > 35% of health in 3 s, RAW (before the last-resort rule), by rank, set A/B: ${parts.join(", ")}; duelist raw ${f0(share(du, (r) => r.worst3sRaw > 0.35))}% clamped ${f0(share(du, (r) => r.worst3s > 0.35))}%; the last-resort rule ('ridden') fired in ${f1(fired)}% of persona duel bouts (<= 5%)`);
    }
    // ---- D6 verbs ----
    {
      let ok = true; const parts = [];
      const allD = duelBouts.flatMap((b) => recs("upgraded", `duelist|${b}`));
      const bw = W(allD), bn = allD.length;
      if (C.abl && Object.keys(C.abl).length) {
        const al = [];
        for (const verb of VERBS) {
          const rs = duelBouts.flatMap((b) => C.abl[`${verb}|${b}`] || []);
          const w = W(rs), n = rs.length; const p = (w + bw) / (n + bn), z = (w / n - bw / bn) / Math.sqrt(Math.max(1e-9, p * (1 - p) * (1 / n + 1 / bn)));
          if (z > 2) ok = false;
          if (["parry", "step", "kick", "heavy"].includes(verb) && z > -2) ok = false;
          al.push(`no ${verb} ${f1(100 * w / n)}% (z ${z.toFixed(1)})`);
        }
        parts.push(`ablation (full ${f1(100 * bw / bn)}%): ${al.join(", ")} [no verb may raise it beyond z +2; parry, step, kick, heavy must lower it to z <= -2]`);
      } else { ok = false; parts.push("ablation not run"); }
      const tur = []; for (const s of setNames) for (const b of duelBouts) if (RANKS.indexOf(rankOf[b]) >= 1) { const pc = pct(recs("upgraded", `turtle|${b}`, s)); if (pc > 10) { ok = false; tur.push(`${s}:${b} ${f0(pc)}%`); } }
      parts.push(`turtle <= 10% from gregarius up: ${tur.length ? tur.join(" ") : "met"}`);
      // the duelist is the skilled-player reference: at least as good as every one-rule script (z >= -2)
      const worseThan = [];
      for (const b of duelBouts) { const d = recs("upgraded", `duelist|${b}`); for (const sc of CHEAP) { const c = cheapR(sc, b); if (!c.length) continue; const z = z2(c, d); if (z > 2) { ok = false; worseThan.push(`${b} ${sc} ${W(c)} v ${W(d)}`); } } }
      parts.push(`duelist >= every one-rule script on every duel bout (z <= 2): ${worseThan.length ? "beaten by " + worseThan.join(", ") : "met"}`);
      // the AI's side-steps against his thrusts and heavies, by rank (spec 5.2 row x the archetype's multiplier is the table; info beside it)
      const st = RANKS.map((rk) => { const rs = rankBouts(rk).flatMap((b) => recs("upgraded", `duelist|${b}`)); const a = rs.reduce((x, r) => x + (r.foeStepTH || 0), 0), n = rs.reduce((x, r) => x + (r.mainTH || 0), 0); return `${rk} ${a}/${n} = ${f0(100 * a / Math.max(1, n))}%`; });
      parts.push(`AI side-steps begun inside the duelist's thrust / heavy wind-ups: ${st.join(", ")} (table 15/30/45/60/72/80% x archetype)`);
      const uses = ["parry", "dodge", "kick", "heavy", "thrust", "riposte", "chain3"].map((k) => `${k} ${allD.reduce((a, r) => a + ((r.mainVerbs || {})[k] || 0), 0)}`);
      const ai = ["light", "light3", "heavy", "thrust", "kick", "riposte"].map((k) => `${k} ${allD.reduce((a, r) => a + ((r.foeMoves || {})[k] || 0), 0)}`);
      parts.push(`duelist uses: ${uses.join(" ")}; AI against him: ${ai.join(" ")}, kicks that opened his guard ${allD.reduce((a, r) => a + (r.kickOpenFoe || 0), 0)}, feints ${allD.reduce((a, r) => a + (r.foeFeints || 0), 0)}, delayed blows ${allD.reduce((a, r) => a + (r.foeHolds || 0), 0)}`);
      put("D6", ok, parts.join("\n        "));
    }
    // ---- D7 the minotaur ----
    {
      const tu = setNames.map((s) => pct(recs("upgraded", "turtle|m1", s))), pu = setNames.map((s) => pct(cheapR("punisher", "m1", s))), du = setNames.map((s) => pct(recs("upgraded", "duelist|m1", s)));
      const ok = tu.every((x) => x <= 20) && pu.every((x) => x <= 20) && du.every((x) => x >= 35 && x <= 65);
      put("D7", ok, `m1: turtle ${tu.map(f0).join("/")}% punisher ${pu.map(f0).join("/")}% (<= 20), duelist ${du.map(f0).join("/")}% (35-65)`);
    }
    // ---- D8 the novice and the cheap early ladder ----
    {
      let ok = true; const parts = [];
      const NOV = { t1: 95, tiro: 55, gregarius: 35, veteranus: 12 };
      for (const s of setNames) { const r = byRank("novice", s); for (const [k, v] of Object.entries(NOV)) if (!(r[k] >= v)) ok = false; parts.push(`novice set ${s}: ` + Object.keys(NOV).map((k) => `${k} ${f0(r[k])}`).join(" ")); }
      { const r = byRank("novice_r3", null); parts.push(`(novice before round 4, kit ladder: ` + Object.keys(NOV).map((k) => `${k} ${f0(r[k])}`).join(" ") + ")"); }
      const over = [];
      for (const s of setNames) for (const b of duelBouts) {
        const r = RANKS.indexOf(rankOf[b]); if (r < 1) continue;
        const cap = b === "m1" ? 20 : r === 1 ? 25 : 15;
        for (const sc of CHEAP) { const pc = pct(cheapR(sc, b, s)); if (pc > cap) { ok = false; over.push(`${s}:${sc} ${b} ${f0(pc)}%`); } }
        for (const p of ["masher", "audit", "turtle"]) { const pc = pct(recs("upgraded", `${p}|${b}`, s)); if (pc > cap) { ok = false; over.push(`${s}:${p} ${b} ${f0(pc)}%`); } }
      }
      parts.push(`one-rule players from gregarius up (<= 25% gregarius, <= 15% veteranus+, m1 <= 20): ${over.length ? over.join(", ") : "none over"}`);
      put("D8", ok, parts.join("; "));
    }
    // ---- S9 kit ladder: what it is ----
    {
      const H = C.kitPlan ? C.kitPlan : null; void H;
      const du = byRank("duelist", null, "starter"), nv = byRank("novice", null, "starter");
      put("S9", null, `judged on the kit ladder (scutum from gregarius; galea, manica, ocreae from veteranus; lorica from champion; paid from earned purses). Starter kit beside it: duelist ${["t1", ...RANKS].map((k) => `${k} ${f0(du[k])}`).join(" ")}; novice ${["t1", "tiro", "gregarius", "veteranus"].map((k) => `${k} ${f0(nv[k])}`).join(" ")}`);
    }
    // ---- S10 duelist ladder shape ----
    {
      let ok = true; const parts = [];
      const BAND = { t1: [95, 100], tiro: [90, 100], gregarius: [75, 95], veteranus: [50, 75], primus: [40, 65], champion: [30, 55], legend: [15, 40] };
      for (const s of setNames) {
        const r = byRank("duelist", s);
        for (const [k, [lo, hi]] of Object.entries(BAND)) if (!(r[k] >= lo && r[k] <= hi)) ok = false;
        let prev = Infinity, mono = true; for (const rk of RANKS) { if (r[rk] > prev + NB) mono = false; prev = r[rk]; }
        if (!mono) ok = false;
        parts.push(`set ${s}: ` + Object.keys(BAND).map((k) => `${k} ${f0(r[k])}`).join(" ") + (mono ? "" : " (NOT monotonic within noise)"));
      }
      const ch = [];
      for (const b of CHAMPION_BOUTS(L)) { const v = setNames.map((s) => pct(recs("upgraded", `duelist|${b}`, s))); if (v.some((x) => x < 15 || x > 85)) ok = false; ch.push(`${b} ${v.map(f0).join("/")}`); }
      parts.push(`champions and bosses 15-85%: ${ch.join(", ")}`);
      put("S10", ok, `duelist (bands t1>=95 tiro>=90 greg 75-95 vet 50-75 pri 40-65 champ 30-55 leg 15-40; no rank easier than the one before by more than the noise band ${f0(NB)}): ${parts.join("; ")}`);
    }
    // ---- S11 beasts as the personas meet them ----
    {
      let ok = true; const pb = [];
      if (R) for (const b of BEASTS) for (const p of ["novice", "duelist"]) {
        const a = recs("upgraded", `${p}|${b}`), r = (R.ladderRecs.committed || {})[`${p}|${b}`] || [];
        if (!a.length || !r.length) continue;
        const z = z2(a, r); if (z < -2) ok = false;
        pb.push(`${b} ${p} ${W(a)}/${a.length} (committed ${W(r)}/${r.length}, z ${z.toFixed(1)})`);
      } else ok = null;
      put("S11", ok, `beasts as the personas meet them, v the committed sim's personas (a drop beyond z -2 fails): ${pb.join(", ")}`);
    }
    // ---- S12 group bouts ----
    {
      let ok = true; const parts = [];
      for (const b of ["p2", "c3"]) { const v = setNames.map((s) => pct(recs("upgraded", `duelist|${b}`, s))); if (v.some((x) => x < 15)) ok = false; parts.push(`${b} duelist ${v.map(f0).join("/")}% (>= 15)`); }
      const pit = (card, set, p) => med(((card.ladderRecs[set] || {})[`${p}|pit`] || []).map((r) => r.fightS));
      for (const p of ["duelist", "novice"]) {
        const now = pit(C, "upgraded", p), ref = R ? pit(R, "committed", p) : null;
        if (ref !== null && now !== null && now < ref * 0.85) ok = false;
        parts.push(`pit ${p} median survival ${f0(now)} s${ref !== null ? ` (committed sim ${f0(ref)} s)` : ""}`);
      }
      const gl = L.filter((d) => !DUEL_TYPES.has(d.type) && d.type !== "joust" && d.type !== "venatio" && d.type !== "paegniarius").map((d) => `${d.id} ${W(recs("upgraded", `duelist|${d.id}`))}/${W(recs("upgraded", `novice|${d.id}`))}`);
      parts.push(`group bouts duelist/novice wins: ${gl.join(" ")}`);
      put("S12", ok, parts.join("; "));
    }
    // ---- S13 length ----
    {
      const len = (rk) => med(rankBouts(rk).flatMap((b) => recs("upgraded", `duelist|${b}`)).map((r) => r.fightS));
      const v = len("veteranus"), l = len("legend");
      const pc = C.probes && C.probes.combat;
      const ok = v >= 60 && v <= 90 && l >= 90 && l <= 140 && (!C.probes || (pc && pc.exit === 0));
      put("S13", ok, `duelist duel medians: ${RANKS.map((rk) => `${rk} ${f0(len(rk))} s`).join(", ")} (veteranus 60-90, legend 90-140); probe_combat exit ${pc ? pc.exit : "not run"}`);
    }
    // ---- probes, determinism, resolution, unwinnable ----
    if (C.probes) {
      const bad = Object.entries(C.probes).filter(([, v]) => v.exit !== 0);
      put("PRB", !bad.length, `probes: ${Object.entries(C.probes).map(([k, v]) => `${k} ${v.exit}`).join(", ")}${bad.length ? " | failing: " + bad.map(([k, v]) => `${k}: ${(v.fails || []).join(" / ")}`).join("; ") : ""}`);
    } else put("PRB", false, "probes not run (quick)");
    if (C.determinism) put("DET", C.determinism.same === C.determinism.n, `main-thread replays identical to the workers' records: ${C.determinism.same}/${C.determinism.n}${C.determinism.differ.length ? " differ: " + C.determinism.differ.join(" ") : ""}`);
    else put("DET", false, "not measured (quick)");
    {
      const capped = []; for (const d of L) { const rs = PERSONAS.flatMap((p) => recs("upgraded", `${p}|${d.id}`)); const c = rs.filter((r) => !r.resolved).length; if (c && d.type !== "survival") capped.push(`${d.id} ${c}`); if (!rs.length) capped.push(`${d.id} no records`); }
      put("RES", !capped.length, `all ${L.length} bouts play and resolve (no harness cap, every bout has records): ${capped.length ? capped.join(", ") : "met"}`);
    }
    {
      const low = [];
      for (const s of setNames) for (const d of L) { if (d.type === "joust" || d.id === "pit") continue; const v = pct(recs("upgraded", `duelist|${d.id}`, s)); if (v < 15) low.push(`${s}:${d.id} ${f0(v)}%`); }
      put("UNW", !low.length, `no bout unwinnable for the duelist on the kit ladder (>= 15%; jousts are their own sim and not persona-driven, the Pit is judged by survival in S12): ${low.length ? low.join(", ") : "met"}`);
    }
    out.push("");
    const bad = rows.filter((r) => r.ok === false).map((r) => r.id);
    out.push(`PLAYER GATE: ${bad.length ? "FAIL (" + bad.join(" ") + ")" : "PASS"}   [${rows.map((r) => `${r.id} ${r.ok === null ? "info" : r.ok ? "pass" : "FAIL"}`).join(" | ")}]`);
    console.log(out.join("\n"));
  }
}
