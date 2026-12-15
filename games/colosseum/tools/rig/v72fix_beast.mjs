// v72 fixer (2026-12-09): how late are the player's rolls through a beast's lunge? Reads 'dodged' (beast: true)
// on the player in the hunts, with since = roll start -> contact. Pure reading.
//   node tools/rig/v72fix_beast.mjs [--root=<dir>] [--seeds=12] [--bouts=t3,g2,v3,c2]
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const seeds = +arg("seeds", 12);
const bouts = String(arg("bouts", "t3,g2,v3,c2")).split(",");
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(root);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const FP = await import(pathToFileURL(path.join(HERE, "fin_players.mjs")).href);
// a roller who reads the cat's tell: on each wind-up he rolls (to the side) after a reaction delay drawn
// from 0.15-0.75 s - some early on the tell, some late on the lunge - and otherwise plays the novice
function reader(seed) {
  const inner = P.makePersona("novice", { seed, rules: "duel" }); inner.intents = new Map(); inner.notes = [];
  let a = seed >>> 0; const r = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let seq = -1, at = null;
  return { intents: inner.intents, notes: inner.notes,
    observe(o) { inner.observe(o); const f = o.foes.find((x) => x.alive); if (!f) return;
      if (f.phase === "windup" && (f.swingSeq || 0) !== seq) { seq = f.swingSeq || 0; at = o.now + 150 + r() * 600; } },
    decide(o, pad) { if (at !== null && o.now >= at) { at = null; pad.hold("KeyA", true); pad.tap("Space", 80); return; } pad.hold("KeyA", false); return inner.decide(o, pad); } };
}
const who = [
  { name: "reader@easy", mk: (s) => reader(s * 13), o: { difficulty: "easy" }, seed: (s) => s * 10 },
  { name: "reader", mk: (s) => reader(s * 29), o: {}, seed: (s) => s * 10 },
  { name: "novice@easy", mk: (s) => P.makePersona("novice", { seed: s, rules: "duel" }), o: { difficulty: "easy" }, seed: (s) => s },
  { name: "duelist", mk: (s) => P.makePersona("duelist", { seed: s, rules: "duel" }), o: {}, seed: (s) => s },
  { name: "honest", mk: (s) => FP.PLAYERS.honest(s * 7), o: { difficulty: "easy" }, seed: (s) => s * 100 },
];
const since = [], byWho = {}, rules = {}, moves = {}; let n = 0, nullSince = 0;
for (const w of who) for (const b of bouts) for (let s = 1; s <= seeds; s++) {
  const p = w.mk(s); p.intents = p.intents || new Map(); p.notes = p.notes || [];
  H.runPersonaBout(M, p, b, w.seed(s), { kit: "ladder", ...w.o, onEvent: (e, m) => {
    if (e.type !== "dodged" || e.target !== "player" || !e.beast) return;
    n++;
    if (e.since === null || e.since === undefined) { nullSince++; return; }
    since.push(e.since); (byWho[w.name] = byWho[w.name] || []).push(e.since);
    rules[e.rule] = (rules[e.rule] || 0) + 1; moves[e.move] = (moves[e.move] || 0) + 1;
  } });
}
const q = (xs, k) => { const v = xs.slice().sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(k * v.length))] : null; };
const sum = (o) => ({ n: o.length, p10: q(o, 0.1), p25: q(o, 0.25), p50: q(o, 0.5), p75: q(o, 0.75), p90: q(o, 0.9), le012: o.filter((x) => x <= 0.12).length, le010: o.filter((x) => x <= 0.10).length });
console.log(JSON.stringify({ root, bouts, seeds, dodgedOnPlayer: n, nullSince, all: sum(since), byWho: Object.fromEntries(Object.entries(byWho).map(([k, v]) => [k, sum(v)])), rules, moves }, null, 1));
