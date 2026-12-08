// sim_card — the whole-ladder ruler at 100 seeds, with a measured noise band.
// Lane B (2026-11-30): "land the combat rework one sound increment at a time".
//
// Why a second ruler next to sim_score.mjs: at 20 seeds two samples of the
// UNCHANGED game differ by up to 9 of 20 in a cell, so sim_score's fixed
// "4 of 20" margins judge noise. This card runs 100 seeds per win-rate cell
// and judges an increment against the committed sim with a band MEASURED from
// two independent 100-seed samples of the committed sim itself.
//
//   node tools/rig/sim_card.mjs run   --root=<folder holding runtime/> --tag=<name>
//                                     [--seeds=100] [--seedbase=0] [--aiseeds=100] [--upgraded=1]
//        writes tools/rig/runs/card_<tag>.json.gz. Seeds are seedbase+1 .. seedbase+seeds.
//   node tools/rig/sim_card.mjs band  --a=<card A> --b=<card B> --tag=<name>
//        A and B: the committed sim with seedbase 0 and seedbase 100. Writes
//        runs/band_<tag>.json: the band and every null comparison it came from.
//   node tools/rig/sim_card.mjs judge --ref=<card> --band=<band json> --now=<card> [--inc=N]
//        prints the verdict lines for the general soundness rules and the
//        increment's own rules (--inc), exit 0 = every judged rule passes.
//
// WHAT RUNS (every fight a pure function of root, kind, arguments and seed)
//   ladder   33 bouts x six personas x seeds, the COMMITTED personas
//            (personas_committed.mjs = git HEAD personas.mjs, verbatim) and, with
//            --upgraded=1 (default), the W04 personas (personas.mjs, rules "w04").
//            The persona files' hashes are stored; judge refuses a mismatch.
//   ai       the ladder Brain on both sides (veteranus), 21 archetype pairs x aiseeds.
//   beasts   t3 g2 v3 c2, a Brain-driven kitted man, x seeds.
//   cheap    scripted cheap players through the real input path on t2 v1 m1 c1:
//              back, backclick, inclick, circle, guardwalk, stepcd, stand  (sim_score's)
//              heavyspam   walks in and spams the heavy key (K)
//              punisher    steps back on his wind-up, cuts while he recovers
//              bladestand  walks in and clicks; once the foe's blade is on the
//                          sand, stands on it and clicks whenever he comes close
//   exhaust  per weapon, seconds until a man who attacks whenever able falls
//            below the exhaustion line, landing and at the air. Covers EVERY
//            weapon a man fights with on foot (all but the joust lance),
//            whether or not it chains: polearms included.
//
// THE BAND (judge): every comparison is a difference of two win proportions,
// z = (p_now - p_ref) / sqrt(p(1-p)(1/n1 + 1/n2)), p pooled. The band z* is the
// largest |z| seen between the two committed samples over every cell of every
// family (ladder cells, persona rows, referee totals, AI pairs, beasts, cheap
// players). A cell is "beyond the band" when |z| > z*. The band is also given in
// wins of 100 (largest raw difference A v B) for reading.
//
// JUDGE RULES (every increment; --inc=N adds that increment's own rules)
//   G1  no persona cell worse beyond the band, on DECISIVE wins (alive, foes dead
//       before the bell). G1s prints the strict all-wins reading next to it, with
//       each failing cell split into clock wins and decisive wins.
//   G2  no persona worse over the whole ladder beyond the band (decisive wins).
//   G3  masher / audit not EASIER beyond the band, on ALL wins, per cell (t1 aside)
//       and over the whole ladder.
//   G4  beasts within the band.   G5  no bout without a decisive win that had one;
//       no cell with 4+ decisive wins now at 0 (the null itself goes 3 -> 0).
//   G6  referee endings and clock endings (fight ran to the 150 s ruling, whatever
//       the label) not up beyond the band.
// Why decisive wins for "worse": on the committed sim the kiter, who never swings,
// "wins" 48 of 100 free-for-alls on the 150 s ruling, and the masher 14 of 100
// survival bouts because a hurt AI runs from him for two minutes. A change that
// ends those rulings is judged by G6 (and shown by G1s), not counted as a loss.
// Verdicts are confirmed on a second, independent sample (--seedbase=100 against
// the committed B card) or on both pooled (merge), with the same z*.
//
// THE STEPPED SET (added 2026-11-30, lane C, increment B "quick-step"; a ruler change, named):
//   ladder.stepped holds the personas in STEPPED (today: the audit bot) played with ONE
//   upgrade: the dodge key is pressed as a timed quick-step instead of at the sight of the
//   wind-up. The audit bot (a port of tools/rig/bot.js) presses Space the moment it sees a
//   wind-up; with the 3.6 m roll that carried it out of the blow, with a 1.9 m step it does
//   not (the step's 0.28 s of i-frames are spent before the blow lands). Upgraded: it holds
//   the press, makes no new attack press while it waits, and steps when the telegraph shows
//   the blow about to land (the same moment the AI now steps); a blow that ends or is
//   cancelled clears the wait; against a beast it steps at once (the beast timing rule).
//   Nothing else about the persona changes. Run on every card (--stepped=0 to leave it out);
//   older cards without it still judge (the set is skipped). judge --rollRelied=audit moves
//   the committed/upgraded audit rows from G1/G2 to the info line G1r (still printed in full)
//   and judges the stepped audit in their place: for an increment that removes the roll only.
//
//   node tools/rig/sim_card.mjs merge --a=<card> --b=<card> --tag=<name>   pool two samples
//   node tools/rig/sim_card.mjs run --root=<sim> --cells=masher|c1,u:novice|v1,cheap:inclick|c1,ai:a|b,beast:t3
//        a PARTIAL run for tuning (prints wins per cell, writes nothing).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TREE = path.resolve(HERE, "..", "..");
const PERSONAS = ["masher", "audit", "turtle", "kiter", "novice", "duelist"];
const ARCH = { swordShield: "murmillo", curved: "thraex", spear: "hoplomachus", tridentNet: "retiarius", twoSwords: "dimachaerus", heavy: "crupellarius", boss: "minotaur" };
const BEASTS = ["t3", "g2", "v3", "c2"];
const CHEAP = ["back", "backclick", "inclick", "circle", "guardwalk", "stepcd", "stand", "heavyspam", "punisher", "bladestand"];
const CHEAP_BOUTS = ["t2", "v1", "m1", "c1"];
const DUEL_TYPES = new Set(["single", "champion", "paegniarius"]);
const CHUNK = 25;   // seeds per worker task
const PERSONA_FILES = { committed: "personas_committed.mjs", upgraded: "personas.mjs" };
const STEPPED = ["audit"];   // personas whose dodge leaned on the 3.6 m roll (see the header)
const SETS = ["committed", "upgraded", "stepped"];
const personasOf = (card, set) => PERSONAS.filter((p) => card.ladder[set] && card.ladder[set][`${p}|${card.bouts[0]}`]);

// The stepped upgrade: a persona's Space press becomes a quick-step timed to the blow.
function stepTimed(p) {
  let held = false;
  return {
    intents: p.intents, notes: p.notes,
    observe: (o) => p.observe(o),
    decide(obs, pad) {
      const proxy = {
        hold: (c, on) => pad.hold(c, on),
        tap: (c) => {
          if (c === "Space") { held = true; return; }
          if ((c === "KeyJ" || c === "KeyK") && held) return;   // no new blow while waiting to step
          pad.tap(c);
        },
      };
      p.decide(obs, proxy);
      if (!held) return;
      const me = obs.self;
      let f = null, bd = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const d = Math.hypot(x.x - me.x, x.z - me.z); if (d < bd) { bd = d; f = x; } }
      if (!f || f.phase !== "windup") { held = false; return; }
      const left = obs.windupOf(f) - f.phaseT;
      const act = f.isBeast && f.beast ? f.beast.active : f.weapon.active;
      if (f.isBeast || left <= Math.max(0.05, 0.28 - act - 0.03)) {
        held = false;
        if (me.canAct() && me.stamina >= 22) pad.tap("Space");
      }
    },
  };
}

// --- cheap players (keys only, like every persona) -------------------------------------
function steer(pad, wx, wz, lookYaw, invertStrafe) {   // personas.mjs / bot.js mapping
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
        case "back": st(-wx, -wz); break;
        case "backclick": st(-wx, -wz); click(); break;
        case "inclick": st(wx, wz); click(); break;
        case "circle": st(-wz, wx); click(); break;
        case "guardwalk": pad.hold("ShiftLeft", true); st(wx, wz); break;
        case "stepcd": st(wx, wz); if (p.canAct && p.canAct() && p.stamina >= 22) pad.tap("Space"); click(); break;
        case "stand": break;
        case "heavyspam": st(wx, wz); click("KeyK"); break;
        case "punisher": {
          // Hover just outside his reach; on his wind-up walk straight back; while
          // he recovers (or staggers, or has lost his blade) walk in and cut.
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

// --- statistics -------------------------------------------------------------------------
function zOf(w1, n1, w2, n2) {   // w1/n1 (now) minus w2/n2 (ref), pooled two-proportion z
  if (!n1 || !n2) return 0;
  const p1 = w1 / n1, p2 = w2 / n2, p = (w1 + w2) / (n1 + n2);
  const v = p * (1 - p) * (1 / n1 + 1 / n2);
  if (v <= 0) return 0;
  return (p1 - p2) / Math.sqrt(v);
}
const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 16);
const readCard = (f) => JSON.parse(f.endsWith(".gz") ? zlib.gunzipSync(fs.readFileSync(f)).toString("utf8") : fs.readFileSync(f, "utf8"));

// =========================================================================================
if (!isMainThread) {
  const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
  const M = await H.loadRoot(workerData.root);
  const sets = {
    committed: await import(pathToFileURL(path.join(HERE, PERSONA_FILES.committed)).href),
    upgraded: await import(pathToFileURL(path.join(HERE, PERSONA_FILES.upgraded)).href),
  };
  const mk = (set, name, seed) => {
    const p = set === "upgraded" ? sets.upgraded.makePersona(name, { seed, rules: "w04" }) : sets.committed.makePersona(name, { seed });
    p.intents = p.intents || new Map(); p.notes = p.notes || [];
    return set === "stepped" ? stepTimed(p) : p;
  };
  parentPort.on("message", (t) => {
    const out = [];
    const seeds = []; for (let s = t.s0; s < t.s0 + t.n; s++) seeds.push(s);
    if (t.k === "cell") for (const s of seeds) out.push(slim(H.runPersonaBout(M, mk(t.set, t.persona, s), t.bout, s)));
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
  if (mode === "run") await run();
  else if (mode === "band") band();
  else if (mode === "judge") judge();
  else if (mode === "merge") merge();
  else { console.log("usage: sim_card.mjs run|band|judge ... (see the header)"); process.exit(2); }

  // -------------------------------------------------------------------------------------
  async function run() {
    const root = path.resolve(String(arg("root", TREE)));
    const seeds = +arg("seeds", 100), seedbase = +arg("seedbase", 0), aiSeeds = +arg("aiseeds", 100);
    const upgraded = String(arg("upgraded", "1")) !== "0";
    const stepped = String(arg("stepped", "1")) !== "0";
    const tag = String(arg("tag", "now")).replace(/[^\w.-]/g, "_");
    const { LADDER } = await import(pathToFileURL(path.join(root, "runtime", "data", "roster.js")).href);
    const BOUTS = LADDER.map((d) => d.id);
    const archIds = Object.values(ARCH);
    const pairs = [];
    for (let i = 0; i < archIds.length; i++) for (let j = i + 1; j < archIds.length; j++) pairs.push([archIds[i], archIds[j]]);
    const tasks = [];
    // --cells=masher|c1,duelist|t1[,cheap:inclick|c1][,ai:murmillo|thraex][,beast:t3]  a PARTIAL run for
    // tuning: committed personas only, prints wins per cell, writes nothing. Not a scorecard.
    const cellsArg = arg("cells") && arg("cells") !== true ? String(arg("cells")).split(",") : null;
    if (cellsArg) {
      const chunksP = (n) => { const r = []; for (let s = 0; s < n; s += CHUNK) r.push([seedbase + 1 + s, Math.min(CHUNK, n - s)]); return r; };
      for (const c of cellsArg) {
        for (const [s0, n] of chunksP(c.startsWith("ai:") ? aiSeeds : seeds)) {
          if (c.startsWith("cheap:")) { const [script, bout] = c.slice(6).split("|"); tasks.push({ k: "cheap", script, bout, s0, n, c }); }
          else if (c.startsWith("ai:")) { const [a, b] = c.slice(3).split("|"); tasks.push({ k: "ai", a, b, s0, n, c }); }
          else if (c.startsWith("beast:")) tasks.push({ k: "beast", bout: c.slice(6), s0, n, c });
          else if (c.startsWith("u:")) { const [persona, bout] = c.slice(2).split("|"); tasks.push({ k: "cell", set: "upgraded", persona, bout, s0, n, c }); }
          else if (c.startsWith("s:")) { const [persona, bout] = c.slice(2).split("|"); tasks.push({ k: "cell", set: "stepped", persona, bout, s0, n, c }); }
          else { const [persona, bout] = c.split("|"); tasks.push({ k: "cell", set: "committed", persona, bout, s0, n, c }); }
        }
      }
      const res = await pool(tasks, root);
      const agg = {};
      tasks.forEach((t, i) => { (agg[t.c] ||= []).push(...res[i]); });
      for (const [c, rs] of Object.entries(agg)) {
        const w = c.startsWith("ai:") ? rs.filter((r) => r.aWon).length : rs.filter((r) => r.won).length;
        const clock = rs.filter((r) => r.end === "referee" || r.fightS >= 149.9).length;
        console.log(`${c.padEnd(24)} ${w}/${rs.length}  clock endings ${clock}`);
      }
      console.log("PARTIAL run (--cells), not a scorecard");
      return;
    }
    const chunks = (n) => { const r = []; for (let s = 0; s < n; s += CHUNK) r.push([seedbase + 1 + s, Math.min(CHUNK, n - s)]); return r; };
    // heavy multi-man bouts first so the long tasks do not finish last
    const order = (b) => (["p3", "l1", "pit", "c3", "k3", "k2", "k1", "p1", "p2"].includes(b) ? 0 : 1);
    const boutsSorted = BOUTS.slice().sort((x, y) => order(x) - order(y));
    for (const set of upgraded ? ["committed", "upgraded"] : ["committed"]) for (const bout of boutsSorted) for (const persona of PERSONAS)
      for (const [s0, n] of chunks(seeds)) tasks.push({ k: "cell", set, persona, bout, s0, n });
    if (stepped) for (const bout of boutsSorted) for (const persona of STEPPED)
      for (const [s0, n] of chunks(seeds)) tasks.push({ k: "cell", set: "stepped", persona, bout, s0, n });
    for (const [a, b] of pairs) for (const [s0, n] of chunks(aiSeeds)) tasks.push({ k: "ai", a, b, s0, n });
    for (const bout of BEASTS) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "beast", bout, s0, n });
    for (const script of CHEAP) for (const bout of CHEAP_BOUTS) for (const [s0, n] of chunks(seeds)) tasks.push({ k: "cheap", script, bout, s0, n });
    tasks.push({ k: "exhaust", s0: 0, n: 0 });

    const t0 = Date.now();
    const res = await pool(tasks, root);
    const card = { what: "sim_card", root, seeds, seedbase, aiSeeds, bouts: BOUTS, ladder: { committed: {}, upgraded: upgraded ? {} : null, ...(stepped ? { stepped: {} } : {}) }, ai: [], beasts: {}, cheap: {}, exhaust: null,
      personaHash: Object.fromEntries(Object.entries(PERSONA_FILES).map(([k, f]) => [k, sha(path.join(HERE, f))])),
      harnessHash: sha(path.join(HERE, "sim_harness.mjs")) };
    const aiMap = new Map();
    tasks.forEach((t, i) => {
      const out = res[i];
      if (t.k === "cell") (card.ladder[t.set][`${t.persona}|${t.bout}`] ||= []).push(...out);
      else if (t.k === "ai") { const k = `${t.a}|${t.b}`; if (!aiMap.has(k)) aiMap.set(k, { a: t.a, b: t.b, recs: [] }); aiMap.get(k).recs.push(...out); }
      else if (t.k === "beast") (card.beasts[t.bout] ||= []).push(...out);
      else if (t.k === "cheap") (card.cheap[`${t.script}|${t.bout}`] ||= []).push(...out);
      else card.exhaust = out;
    });
    for (const set of Object.keys(card.ladder)) if (card.ladder[set]) for (const k of Object.keys(card.ladder[set])) card.ladder[set][k].sort((x, y) => x.seed - y.seed);
    card.ai = pairs.map(([a, b]) => { const e = aiMap.get(`${a}|${b}`); e.recs.sort((x, y) => x.seed - y.seed); return e; });
    for (const k of Object.keys(card.beasts)) card.beasts[k].sort((x, y) => x.seed - y.seed);
    for (const k of Object.keys(card.cheap)) card.cheap[k].sort((x, y) => x.seed - y.seed);
    const payload = JSON.stringify({ ladder: card.ladder, ai: card.ai, beasts: card.beasts, cheap: card.cheap, exhaust: card.exhaust });
    card.hash = crypto.createHash("sha256").update(payload).digest("hex").slice(0, 16);
    card.wallS = Math.round((Date.now() - t0) / 1000);
    const outFile = path.join(HERE, "runs", `card_${tag}.json.gz`);
    fs.writeFileSync(outFile, zlib.gzipSync(JSON.stringify(card)));
    console.log(`card ${tag}: ${tasks.length} tasks in ${card.wallS} s; run hash ${card.hash}; wrote ${path.relative(process.cwd(), outFile)}`);
    console.log(summary(card).join("\n"));
  }


  // merge --a=<card> --b=<card> --tag=x : one card of both samples (seeds A + seeds B), for a
  // pooled 200-seed judgement. Same z* applies (z is standardised for the sample size).
  function merge() {
    const A = readCard(String(arg("a"))), B = readCard(String(arg("b")));
    if (JSON.stringify(A.personaHash) !== JSON.stringify(B.personaHash) || A.root !== B.root) throw new Error("merge needs two samples of the same root and persona files");
    if (A.seedbase + A.seeds > B.seedbase) throw new Error("samples overlap");
    const C = { ...A, seeds: A.seeds + B.seeds, aiSeeds: A.aiSeeds + B.aiSeeds, seedbase: `${A.seedbase}+${B.seedbase}`, merged: [A.hash, B.hash] };
    C.ladder = {}; for (const set of Object.keys(A.ladder)) { if (!A.ladder[set] || !B.ladder[set]) { C.ladder[set] = null; continue; } C.ladder[set] = {}; for (const k of Object.keys(A.ladder[set])) C.ladder[set][k] = [...A.ladder[set][k], ...B.ladder[set][k]]; }
    C.ai = A.ai.map((x, i) => ({ a: x.a, b: x.b, recs: [...x.recs, ...B.ai[i].recs] }));
    C.beasts = {}; for (const k of Object.keys(A.beasts)) C.beasts[k] = [...A.beasts[k], ...B.beasts[k]];
    C.cheap = {}; for (const k of Object.keys(A.cheap)) C.cheap[k] = [...A.cheap[k], ...B.cheap[k]];
    C.hash = A.hash + "+" + B.hash;
    const tag = String(arg("tag", "merged")).replace(/[^\w.-]/g, "_");
    const f = path.join(HERE, "runs", `card_${tag}.json.gz`);
    fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(C)));
    console.log(`merged ${A.hash} + ${B.hash} -> ${path.relative(process.cwd(), f)} (${C.seeds} seeds)`);
  }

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
          if (done % 200 === 0) process.stderr.write(`  ${done}/${tasks.length} tasks, ${((Date.now() - t0) / 1000).toFixed(0)} s
`);
          if (done === tasks.length) resolve();
          feed(w);
        });
        w.on("error", reject);
        feed(w);
      }
    });
    return res;
  }

  // -------------------------------------------------------------------------------------
  function W(rs) { return rs.filter((r) => r.won).length; }
  // A CLOCK ENDING: the fight ran to the 150 s ruling (the summa rudis cue, or a
  // multi-man bout whose last death came at the bell). A win there is a ruling on
  // remaining health, not a fight won: the kiter that never swings "wins" 48 of 100
  // free-for-alls this way on the committed sim. Decisive wins (WK) exclude them.
  function isClock(r) { return r.end === "referee" || (r.fightS !== null && r.fightS >= 149.9); }
  function WK(rs) { return rs.filter((r) => r.won && !isClock(r)).length; }
  function families(A, B) {   // every comparable proportion: [family, key, wNow, nNow, wRef, nRef]
    const rows = [];
    for (const set of SETS) {
      if (!A.ladder[set] || !B.ladder[set]) continue;
      const rowSum = {}, rowKill = {};
      for (const k of Object.keys(A.ladder[set])) {
        const a = A.ladder[set][k], b = B.ladder[set][k];
        rows.push([`ladder.${set}`, k, W(a), a.length, W(b), b.length]);
        rows.push([`kill.${set}`, k, WK(a), a.length, WK(b), b.length]);
        const p = k.split("|")[0];
        rowSum[p] ||= [0, 0, 0, 0]; rowSum[p][0] += W(a); rowSum[p][1] += a.length; rowSum[p][2] += W(b); rowSum[p][3] += b.length;
        rowKill[p] ||= [0, 0, 0, 0]; rowKill[p][0] += WK(a); rowKill[p][1] += a.length; rowKill[p][2] += WK(b); rowKill[p][3] += b.length;
      }
      for (const [p, s] of Object.entries(rowSum)) rows.push([`row.${set}`, p, ...s]);
      for (const [p, s] of Object.entries(rowKill)) rows.push([`rowkill.${set}`, p, ...s]);
      { let ca = 0, cb = 0, na = 0, nb = 0; for (const k of Object.keys(A.ladder[set])) { ca += A.ladder[set][k].filter(isClock).length; cb += B.ladder[set][k].filter(isClock).length; na += A.ladder[set][k].length; nb += B.ladder[set][k].length; } rows.push([`clock.${set}`, "all", ca, na, cb, nb]); }
      let ra = 0, na = 0, rb = 0, nb = 0;
      for (const k of Object.keys(A.ladder[set])) { const a = A.ladder[set][k], b = B.ladder[set][k]; ra += a.filter((r) => r.end === "referee").length; na += a.length; rb += b.filter((r) => r.end === "referee").length; nb += b.length; }
      rows.push([`referee.${set}`, "all", ra, na, rb, nb]);
    }
    for (let i = 0; i < A.ai.length; i++) { const a = A.ai[i].recs, b = B.ai[i].recs; rows.push(["ai", `${A.ai[i].a}|${A.ai[i].b}`, a.filter((r) => r.aWon).length, a.length, b.filter((r) => r.aWon).length, b.length]); }
    for (const k of Object.keys(A.beasts)) rows.push(["beast", k, W(A.beasts[k]), A.beasts[k].length, W(B.beasts[k]), B.beasts[k].length]);
    for (const k of Object.keys(A.cheap)) if (B.cheap[k]) rows.push(["cheap", k, W(A.cheap[k]), A.cheap[k].length, W(B.cheap[k]), B.cheap[k].length]);
    return rows;
  }

  function band() {
    const A = readCard(String(arg("a"))), B = readCard(String(arg("b")));
    if (JSON.stringify(A.personaHash) !== JSON.stringify(B.personaHash)) throw new Error("persona files differ between the two samples");
    const rows = families(A, B).map(([fam, key, w1, n1, w2, n2]) => ({ fam, key, a: w1, na: n1, b: w2, nb: n2, d: w1 - w2, z: +zOf(w1, n1, w2, n2).toFixed(3) }));
    let zmax = 0, worst = null, dmax = 0, dworst = null;
    for (const r of rows) {
      if (Math.abs(r.z) > zmax) { zmax = Math.abs(r.z); worst = r; }
      if (!/^(row|rowkill|referee|clock)\./.test(r.fam) && Math.abs(r.d) > dmax) { dmax = Math.abs(r.d); dworst = r; }
    }
    const byFam = {};
    for (const r of rows) { const f = r.fam; byFam[f] ||= { n: 0, zmax: 0, dmax: 0, beyond2: 0 }; byFam[f].n++; byFam[f].zmax = Math.max(byFam[f].zmax, Math.abs(r.z)); if (!/^(row|rowkill|referee|clock)\./.test(f)) byFam[f].dmax = Math.max(byFam[f].dmax, Math.abs(r.d)); if (Math.abs(r.z) > 2) byFam[f].beyond2++; }
    const out = { what: "sim_card band", a: { root: A.root, seedbase: A.seedbase, hash: A.hash }, b: { root: B.root, seedbase: B.seedbase, hash: B.hash }, zStar: +zmax.toFixed(3), worst, rawMaxWins: dmax, rawWorst: dworst, byFam, rows };
    const tag = String(arg("tag", "committed")).replace(/[^\w.-]/g, "_");
    const f = path.join(HERE, "runs", `band_${tag}.json`);
    fs.writeFileSync(f, JSON.stringify(out, null, 1));
    console.log(`BAND (two independent samples of the same sim: seeds ${A.seedbase + 1}-${A.seedbase + A.seeds} v ${B.seedbase + 1}-${B.seedbase + B.seeds})`);
    console.log(`  z* = ${out.zStar} (largest |z| over ${rows.length} comparisons; worst ${worst.fam} ${worst.key} ${worst.a}/${worst.na} v ${worst.b}/${worst.nb})`);
    console.log(`  largest raw difference in one cell: ${dmax} wins of 100 (${dworst.fam} ${dworst.key} ${dworst.a} v ${dworst.b})`);
    for (const [fam, s] of Object.entries(byFam)) console.log(`  ${fam.padEnd(20)} ${String(s.n).padStart(4)} comparisons  max |z| ${s.zmax.toFixed(2)}  max |d| ${s.dmax}  |z|>2: ${s.beyond2}`);
    console.log(`  wrote ${path.relative(process.cwd(), f)}`);
  }

  // -------------------------------------------------------------------------------------
  function summary(c) {
    const L = [];
    const B = c.bouts;
    for (const set of SETS) {
      if (!c.ladder[set]) continue;
      L.push(`-- ${set} personas: wins of ${c.seeds} per bout`);
      L.push("          " + B.map((b) => b.padStart(4)).join(""));
      for (const p of personasOf(c, set)) L.push(`  ${p.padEnd(8)}` + B.map((b) => String(W(c.ladder[set][`${p}|${b}`])).padStart(4)).join(""));
    }
    L.push("-- AI v AI (veteranus)");
    for (const { a, b, recs } of c.ai) {
      const idle = recs.reduce((s, r) => s + r.idleN, 0), band = recs.reduce((s, r) => s + (r.idleBand || 0) * r.idleN, 0);
      L.push(`  ${(a + " v " + b).padEnd(26)} ${recs.filter((r) => r.aWon).length}-${recs.filter((r) => r.bWon).length} referee ${recs.filter((r) => r.end === "referee").length} min ${Math.min(...recs.map((r) => r.minHostile)).toFixed(2)} band ${idle ? Math.round(100 * band / idle) : "-"}%`);
    }
    L.push("-- beasts " + BEASTS.map((b) => `${b} ${W(c.beasts[b])}/${c.beasts[b].length}`).join("  "));
    L.push("-- cheap players (wins, by referee)");
    for (const s of CHEAP) L.push(`  ${s.padEnd(10)} ` + CHEAP_BOUTS.map((b) => { const rs = c.cheap[`${s}|${b}`]; return `${b} ${String(W(rs)).padStart(3)} (${rs.filter((r) => r.won && r.end === "referee").length})`; }).join("  "));
    L.push("-- exhaustion s landing/air: " + c.exhaust.map((e) => `${e.weapon} ${e.at ?? "never"}/${e.air ?? "never"}`).join(", "));
    return L;
  }

  function judge() {
    const ref = readCard(String(arg("ref"))), now = readCard(String(arg("now")));
    const bandJ = JSON.parse(fs.readFileSync(String(arg("band")), "utf8"));
    const inc = +arg("inc", 0);
    const zs = bandJ.zStar;
    if (JSON.stringify(ref.personaHash) !== JSON.stringify(now.personaHash)) throw new Error("persona files differ between ref and now: not comparable");
    if (ref.seeds !== now.seeds || ref.seedbase !== now.seedbase) throw new Error("ref and now must use the same seeds");
    const L = []; const verdicts = [];
    const rule = (id, ok, text) => { verdicts.push({ id, ok }); L.push(`${ok === null ? "info" : ok ? "PASS" : "FAIL"}  ${id}  ${text}`); };
    const rows = families(now, ref);   // [fam, key, wNow, nNow, wRef, nRef]
    const z = (r) => zOf(r[2], r[3], r[4], r[5]);
    const fmt = (r) => `${r[1]} ${r[2]} (${r[4]}, z ${z(r).toFixed(1)})`;
    L.push(`SIM CARD JUDGE  now ${now.root} [${now.hash}]  ref ${ref.root} [${ref.hash}]`);
    L.push(`  band z* = ${zs} (from ${bandJ.a.hash} v ${bandJ.b.hash}; raw: up to ${bandJ.rawMaxWins} wins of 100 in one cell)`);
    L.push(...summary(now).map((x) => "  " + x));
    // deltas table
    for (const set of SETS) {
      if (!now.ladder[set] || !ref.ladder[set]) continue;
      L.push(`  -- ${set} personas, now minus ref (wins of ${now.seeds}); * beyond the band`);
      L.push("            " + now.bouts.map((b) => b.padStart(5)).join(""));
      for (const p of personasOf(now, set)) L.push(`    ${p.padEnd(8)}` + now.bouts.map((b) => { const a = now.ladder[set][`${p}|${b}`], r = ref.ladder[set][`${p}|${b}`]; const d = W(a) - W(r); const zz = zOf(W(a), a.length, W(r), r.length); return ((d === 0 ? "." : (d > 0 ? "+" : "") + d) + (Math.abs(zz) > zs ? "*" : "")).padStart(5); }).join(""));
    }
    // G1 no persona worse beyond the band on any bout (both tables)
    // G1 / G2 judge DECISIVE wins (the player alive, his foes dead before the bell).
    // Wins on the 150 s ruling are judged by G6 (clock endings not up) and listed here
    // as G1s (strict, all wins) so nothing is hidden.
    // --rollRelied=<persona,...>: that persona's committed / upgraded rows leaned on the 3.6 m roll
    // (see THE STEPPED SET); they move to the info line G1r and the stepped set is judged instead.
    const rollRelied = arg("rollRelied") && arg("rollRelied") !== true ? String(arg("rollRelied")).split(",") : [];
    if (rollRelied.length && !(now.ladder.stepped && ref.ladder.stepped && rollRelied.every((p) => personasOf(now, "stepped").includes(p))))
      throw new Error("--rollRelied needs the stepped set (with those personas) in both cards");
    const relied = (r) => rollRelied.length > 0 && /^(kill|ladder|row|rowkill)\.(committed|upgraded)$/.test(r[0]) && rollRelied.includes(r[1].split("|")[0]);
    if (rollRelied.length) {
      const moved = rows.filter((r) => relied(r) && (r[0].startsWith("kill.") || r[0].startsWith("rowkill.")) && z(r) < -zs);
      rule("G1r", null, `[roll-relied ${rollRelied.join(", ")}: committed / upgraded rows NOT judged by G1/G2, the stepped set is] beyond the band: ${moved.length ? moved.map((r) => r[0] + " " + fmt(r)).join(", ") : "none"}`);
    }
    const worse = rows.filter((r) => r[0].startsWith("kill.") && z(r) < -zs && !relied(r));
    rule("G1", worse.length === 0, `no persona cell worse than the band (decisive wins): ${worse.length ? worse.map((r) => r[0].slice(5) + " " + fmt(r)).join(", ") : "none"}`);
    const worseAll = rows.filter((r) => r[0].startsWith("ladder.") && z(r) < -zs);
    rule("G1s", null, `strict reading, all wins incl. the 150 s ruling: ${worseAll.length ? worseAll.map((r) => { const set = r[0].slice(7); const a = now.ladder[set][r[1]], b = ref.ladder[set][r[1]]; return `${set} ${fmt(r)} [clock wins ${a.filter((x) => x.won && isClock(x)).length} (${b.filter((x) => x.won && isClock(x)).length}), decisive ${WK(a)} (${WK(b)})]`; }).join(", ") : "none beyond the band"}`);
    const rowWorse = rows.filter((r) => r[0].startsWith("rowkill.") && z(r) < -zs && !relied(r));
    rule("G2", rowWorse.length === 0, `no persona worse over the whole ladder beyond the band (decisive wins): ` + rows.filter((r) => r[0].startsWith("rowkill.")).map((r) => `${r[0].slice(8)} ${r[1]} ${((r[2] / r[3] - r[4] / r[5]) * 100).toFixed(1)} pts (z ${z(r).toFixed(1)})`).join("; "));
    rule("G2s", null, `all wins by persona: ` + rows.filter((r) => r[0].startsWith("row.")).map((r) => `${r[0].slice(4)} ${r[1]} ${((r[2] / r[3] - r[4] / r[5]) * 100).toFixed(1)} pts (z ${z(r).toFixed(1)})`).join("; "));
    const easier = rows.filter((r) => r[0] === "ladder.committed" && /^(masher|audit)\|/.test(r[1]) && !r[1].endsWith("|t1") && z(r) > zs);
    const easierRow = rows.filter((r) => r[0] === "row.committed" && /^(masher|audit)$/.test(r[1]) && z(r) > zs);
    rule("G3", easier.length === 0 && easierRow.length === 0, `masher / audit not easier beyond the band (all wins; cells and whole ladder): ${easier.length || easierRow.length ? [...easier, ...easierRow].map(fmt).join(", ") : "none"}`);
    const beasts = rows.filter((r) => r[0] === "beast");
    rule("G4", beasts.every((r) => Math.abs(z(r)) <= zs), `beasts within the band: ${beasts.map(fmt).join("  ")}`);
    // G5 no bout unwinnable
    const unw = [], clockOnly = [], g5r = [];
    for (const set of SETS) {
      if (!now.ladder[set] || !ref.ladder[set]) continue;
      const PS = personasOf(now, set);
      for (const b of now.bouts) {
        const tn = PS.reduce((s, p) => s + WK(now.ladder[set][`${p}|${b}`]), 0), tr = PS.reduce((s, p) => s + WK(ref.ladder[set][`${p}|${b}`]), 0);
        // (The bout total is a sum over six personas; the stepped set holds one, so its bout
        // total IS a cell and only the cell clause below applies to it.)
        if (set !== "stepped" && tr > 0 && tn === 0) unw.push(`${set} ${b} (${tr} decisive wins before)`);
        const tna = PS.reduce((s, p) => s + W(now.ladder[set][`${p}|${b}`]), 0), tra = PS.reduce((s, p) => s + W(ref.ladder[set][`${p}|${b}`]), 0);
        if (tra > 0 && tna === 0 && tr === 0) clockOnly.push(`${set} ${b} (${tra} wins before, every one on the 150 s ruling)`);
        for (const p of PS) { const w = WK(now.ladder[set][`${p}|${b}`]), r = WK(ref.ladder[set][`${p}|${b}`]); if (r >= 4 && w === 0) (set !== "stepped" && rollRelied.includes(p) ? g5r : unw).push(`${set} ${p} ${b} 0 decisive (${r})`); }
      }
    }
    rule("G5", unw.length === 0, `no bout unwinnable; no cell with 4+ decisive wins of 100 now at 0 (two samples of the committed sim go 3 -> 0): ${unw.length ? unw.join(", ") : "none"}`);
    if (rollRelied.length) rule("G5r", null, `[roll-relied, not judged by G5] cells at 0: ${g5r.length ? g5r.join(", ") : "none"}`);
    rule("G5c", null, `bouts that were only ever won on the 150 s ruling and now are not won at all: ${clockOnly.length ? clockOnly.join(", ") : "none"}`);
    const refRows = rows.filter((r) => r[0].startsWith("referee.") || r[0].startsWith("clock."));
    rule("G6", refRows.every((r) => z(r) <= zs), `referee / clock endings not up beyond the band: ${refRows.map((r) => `${r[0]} ${r[2]}/${r[3]} (${r[4]}/${r[5]}, z ${z(r).toFixed(1)})`).join("; ")}`);
    // info: count of 2-sigma-worse cells now v the null count
    const nullBeyond = bandJ.rows.filter((r) => r.fam.startsWith("kill.") && r.z < -2).length;
    const nowBeyond = rows.filter((r) => r[0].startsWith("kill.") && z(r) < -2).length;
    const nowBetter = rows.filter((r) => r[0].startsWith("kill.") && z(r) > 2).length;
    rule("I1", null, `ladder cells (decisive wins) beyond 2 sigma: worse ${nowBeyond}, better ${nowBetter} (two samples of the committed sim: ${nullBeyond} one way, ${bandJ.rows.filter((r) => r.fam.startsWith("kill.") && r.z > 2).length} the other)`);
    // info: cheap players moved
    const cheapMoved = rows.filter((r) => r[0] === "cheap" && Math.abs(z(r)) > zs);
    rule("I2", null, `cheap players beyond the band: ${cheapMoved.length ? cheapMoved.map(fmt).join(", ") : "none"}`);
    const aiMoved = rows.filter((r) => r[0] === "ai" && Math.abs(z(r)) > zs);
    rule("I3", null, `AI pairs beyond the band: ${aiMoved.length ? aiMoved.map(fmt).join(", ") : "none"}`);
    // novice early + v1, for every increment (the brief's guard on the slow player)
    for (const set of ["committed", "upgraded"]) {
      if (!now.ladder[set]) continue;
      const cells = ["t1", "t2", "g1", "v1"].map((b) => { const a = now.ladder[set][`novice|${b}`], r = ref.ladder[set][`novice|${b}`]; return `${b} ${W(a)} (${W(r)})`; });
      rule("I4", null, `[${set}] novice ${cells.join(", ")}`);
    }
    // ---- increment rules -----------------------------------------------------------------
    const aiLines = () => now.ai.map(({ a, b, recs }) => {
      const idle = recs.reduce((s, r) => s + r.idleN, 0), bnd = recs.reduce((s, r) => s + (r.idleBand || 0) * r.idleN, 0);
      return { a, b, wa: recs.filter((r) => r.aWon).length, wb: recs.filter((r) => r.bWon).length, n: recs.length, rf: recs.filter((r) => r.end === "referee").length, band: idle ? bnd / idle : null, min: Math.min(...recs.map((r) => r.minHostile)) };
    });
    const SWORD = new Set(["murmillo", "thraex", "dimachaerus", "crupellarius", "minotaur"]);
    if (inc === 4 || inc === 6) {
      const ai = aiLines();
      const out = ai.filter((x) => Math.min(x.wa, x.wb) < 0.2 * x.n);
      rule(`INC${inc}a`, out.length === 0, `every archetype pair inside 20-80%: ${out.length ? out.map((x) => `${x.a} v ${x.b} ${x.wa}-${x.wb}`).join(", ") : "all"}`);
    }
    if (inc === 5) {
      const ex = now.exhaust;
      const over = ex.filter((e) => e.at === null || e.at > 12 || e.air === null || e.air > 12);
      rule("INC5a", over.length === 0, `spent within 12 s, every weapon incl. polearms (landing/air): ${ex.map((e) => `${e.weapon} ${e.at ?? "never"}/${e.air ?? "never"}`).join(", ")}`);
      const walkers = ["masher", "inclick", "heavyspam"];
      const lines = [];
      let ok = true;
      for (const b of now.bouts) {
        const rank = b[0];
        if (["t1", "t2", "t3", "t4", "j1"].includes(b)) continue;
        const a = now.ladder.committed[`masher|${b}`], r = ref.ladder.committed[`masher|${b}`];
        if (W(a) > W(r) && z(["", "", W(a), a.length, W(r), r.length]) > 0) { ok = false; lines.push(`masher ${b} ${W(a)} (${W(r)})`); }
      }
      for (const s of ["inclick", "heavyspam"]) for (const b of ["v1", "m1", "c1"]) { const a = now.cheap[`${s}|${b}`], r = ref.cheap[`${s}|${b}`]; if (W(r) > 0 && W(a) >= W(r)) { ok = false; lines.push(`${s} ${b} ${W(a)} (${W(r)})`); } }
      rule("INC5b", ok, `walk-forward-and-click players win less from the second rank up: ${lines.length ? "not less: " + lines.join(", ") : "all less or both 0"}`);
      const nov = ["t1", "t2", "g1"].map((b) => { const a = now.ladder.committed[`novice|${b}`], r = ref.ladder.committed[`novice|${b}`]; return [b, W(a), W(r), zOf(W(a), a.length, W(r), r.length)]; });
      rule("INC5c", nov.every(([, , , zz]) => zz >= -zs), `novice early game not harder beyond the band: ${nov.map(([b, w, r, zz]) => `${b} ${w} (${r}, z ${zz.toFixed(1)})`).join(", ")}`);
      const v1 = W(now.ladder.committed["novice|v1"]);
      rule("INC5d", v1 >= 10 && v1 <= 25, `novice v1 inside 10-25%: ${v1}/${now.seeds}`);
    }
    if (inc === 6) {
      const ai = aiLines().filter((x) => SWORD.has(x.a) && SWORD.has(x.b));
      rule("INC6b", ai.every((x) => x.band >= 0.70), `AI v AI sword pairs in 1.8-2.7 m >= 70% of idle time: ${ai.map((x) => `${x.a} v ${x.b} ${Math.round(x.band * 100)}%`).join(", ")}`);
      const bad = [];
      for (const s of CHEAP) for (const b of ["v1", "c1"]) { const w = W(now.cheap[`${s}|${b}`]), r = W(ref.cheap[`${s}|${b}`]); if (w > 10 && !(r > 10 && w <= r)) bad.push(`${s} ${b} ${w} (${r})`); }
      rule("INC6c", bad.length === 0, `no cheap player above 10% at v1 / c1 unless it was there, then not higher: ${bad.length ? bad.join(", ") : "none"}`);
    }
    const pass = verdicts.filter((v) => v.ok !== null).every((v) => v.ok);
    L.push(`\nVERDICT ${pass ? "PASS" : "FAIL"}  (failing: ${verdicts.filter((v) => v.ok === false).map((v) => v.id).join(", ") || "none"})`);
    console.log(L.join("\n"));
    process.exit(pass ? 0 : 1);
  }
}

// Keep the per-fight record small: the card stores 50k fights.
function slim(r) {
  const keep = ["bout", "seed", "a", "b", "aWon", "bWon", "won", "end", "fightS", "swingsP", "hitsP", "hitsA", "minHostile", "minMain", "idleN", "idleBand", "worst3s", "minHp", "maxPinnedS", "firstExhaust", "maxVelStreak", "velFlips"];
  const o = {};
  for (const k of keep) if (r[k] !== undefined) o[k] = r[k];
  return o;
}
