// v72 fixer (2026-12-09): WHEN DOES THE CROWD GRUMBLE AND BOO? Plays harness bouts (the real Match / Input /
// Brain) and reads, per bout:
//   - the AI's own rhythm: the gaps between its blows (per rank, per difficulty), and the gaps between ANY two
//     blows (the old "quiet" clock);
//   - how long the men spend OUT OF MEASURE and not closing (the new stall clock's input);
//   - every crowd cue the bout raised (murmur / boo / boo_end / swell / chant), from whatever runtime --root holds.
// Personas: the honest ones (novice@easy, novice, duelist, duelist@easy, walkclick, walkclick@normal) and the
// deliberate ones (kite12: the duelist who walks off for 12 s from fight time 15 s - his pursuer catches him and
// fights him; run12: the duelist who, from 15 s to 27 s, plays the critic's rollaway (rolls away from him whenever
// it can, steering off) - a real 12 s run-away; rollaway: rolls away forever;
// farguard12: walks off and holds his guard far from the foe for 12 s).
//   node tools/rig/v72fix_mood.mjs [--root=<dir holding runtime/>] [--seeds=20] [--bouts=t2,g1] [--who=a,b] [--out=<json>]
// Pure reading: it changes nothing in the game.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const seeds = +arg("seeds", 20);
const bouts = String(arg("bouts", "t2,t4,g1,g4,v1,m1")).split(",");
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(root);
// --mood='{"exchange":3}': try other crowd thresholds without editing the game (the same module instance the
// Match uses; tuning only - the shipped numbers are the ones in runtime/sim/crowd_mood.js)
if (arg("mood")) { const CM = await import(pathToFileURL(path.join(root, "runtime", "sim", "crowd_mood.js")).href); Object.assign(CM.MOOD, JSON.parse(arg("mood"))); }
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const FP = await import(pathToFileURL(path.join(HERE, "fin_players.mjs")).href);

const MOVE = ["KeyW", "KeyA", "KeyS", "KeyD"];
function steer(pad, wx, wz, yaw, inv) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const mx = -(c * wx - s * wz) * (inv ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38); pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
// a persona that plays `inner` except in [t0, t1) s of fight, when it does `alt` (another persona): the deliberate
// run-away / stand-off the crowd should boo. kite = walks off; run = the critic's rollaway (rolls away from him
// whenever it can, steering off); farguard = walks off holding the guard.
function kiteAlt(guard) {
  return { observe() {}, decide(o, pad) {
    let f = null, bd = 1e9;
    for (const x of o.foes) { if (!x.alive) continue; const d = Math.hypot(x.x - o.self.x, x.z - o.self.z); if (d < bd) { bd = d; f = x; } }
    if (!f) return;
    // away from him, bent toward the arena's centre so the wall does not pin him, and sideways (he circles off)
    let ax = o.self.x - f.x, az = o.self.z - f.z; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    const cl = Math.hypot(o.self.x, o.self.z) || 1; const k = Math.min(1, cl / 22);
    let wx = ax * (1 - k) - (o.self.x / cl) * k * 0.9, wz = az * (1 - k) - (o.self.z / cl) * k * 0.9;
    wx += -az * 0.6; wz += ax * 0.6;
    steer(pad, wx, wz, o.lookYaw, o.invertStrafe);
    pad.hold("ShiftLeft", guard);
  } };
}
function shirker(inner, alt, { t0 = 15, t1 = 27 } = {}) {
  let was = false, start = null;
  return {
    observe(o) { if (start === null) start = o.now; inner.observe(o); alt.observe(o); },
    decide(o, pad) {
      const t = (o.now - start) / 1000;
      const on = t >= t0 && t < t1;
      if (on !== was) pad.releaseAll();
      was = on;
      return on ? alt.decide(o, pad) : inner.decide(o, pad);
    },
    intents: inner.intents || new Map(), notes: inner.notes || [],
  };
}
const duel = (s) => { const p = P.makePersona("duelist", { seed: s, rules: "duel" }); p.intents = p.intents || new Map(); p.notes = p.notes || []; return p; };
const nov = (s) => { const p = P.makePersona("novice", { seed: s, rules: "duel" }); p.intents = p.intents || new Map(); p.notes = p.notes || []; return p; };
const WHO = {
  "novice@easy": { mk: nov, o: { difficulty: "easy" }, seed: (s) => s, honest: true },
  "novice": { mk: nov, o: {}, seed: (s) => s, honest: true },
  "duelist": { mk: duel, o: {}, seed: (s) => s, honest: true },
  "duelist@easy": { mk: duel, o: { difficulty: "easy" }, seed: (s) => s, honest: true },
  "walkclick": { mk: (s) => FP.PLAYERS.walkclick(s * 31), o: { difficulty: "easy" }, seed: (s) => s * 1000, honest: true },
  "walkclick@normal": { mk: (s) => FP.PLAYERS.walkclick(s * 31), o: {}, seed: (s) => s * 1000, honest: true },
  "kite12": { mk: (s) => shirker(duel(s), kiteAlt(false)), o: {}, seed: (s) => s, honest: false },
  "kite12@easy": { mk: (s) => shirker(nov(s), kiteAlt(false)), o: { difficulty: "easy" }, seed: (s) => s, honest: false },
  "run12": { mk: (s) => shirker(duel(s), FP.PLAYERS.rollaway(s * 17)), o: {}, seed: (s) => s, honest: false },
  "run12@easy": { mk: (s) => shirker(nov(s), FP.PLAYERS.rollaway(s * 17)), o: { difficulty: "easy" }, seed: (s) => s, honest: false },
  "farguard12": { mk: (s) => shirker(duel(s), kiteAlt(true)), o: {}, seed: (s) => s, honest: false },
  "rollaway": { mk: (s) => FP.PLAYERS.rollaway(s * 17), o: { difficulty: "easy" }, seed: (s) => s * 1000, honest: false },
};
const who = String(arg("who", "novice@easy,duelist,walkclick")).split(",");

const rows = [];
for (const w of who) for (const b of bouts) for (let s = 1; s <= seeds; s++) {
  const W = WHO[w]; if (!W) throw new Error(`no persona ${w}`);
  const p = W.mk(s);
  let match = null, hooked = false;
  const foeSw = [], anySw = [], cues = [], peaks = { run: 0, stand: 0, runWin: 0 };
  let t0 = null;
  const r = H.runPersonaBout(M, p, b, W.seed(s), { kit: "ladder", ...W.o, onEvent: (e, m) => {
    match = m;
    if (!hooked && m.mood) {
      hooked = true;
      const orig = m.mood._cue.bind(m.mood);
      m.mood._cue = (kind, data = {}) => { cues.push({ kind, t: +m.mood.t.toFixed(2), ...data }); return orig(kind, data); };
      // the clocks' peaks (whole bout, and inside the deliberate personas' 15-27 s window)
      const ot = m.mood.tick.bind(m.mood);
      m.mood.tick = (dt, C, pl) => { ot(dt, C, pl); const mo = m.mood; peaks.run = Math.max(peaks.run, mo.runT ?? 0); peaks.stand = Math.max(peaks.stand, mo.standT ?? mo.quietT ?? 0);
        if (mo.t >= 15 && mo.t < 30) peaks.runWin = Math.max(peaks.runWin, mo.runT ?? 0); };
    }
    if (m.state !== "fight") return;
    const T = m.combat.time;
    if ((e.type === "swing" && !e.upgrade) || e.type === "net_throw") {
      anySw.push(T);
      const f = m.combat.get(e.id);
      if (f && m.player && f.team !== m.player.team) foeSw.push(T);
    }
  } });
  // the gaps (fight time); the opening gap counts from the fight's start (t=0)
  const gaps = (xs) => { const g = []; let prev = 0; for (const x of xs) { g.push(+(x - prev).toFixed(2)); prev = x; } return g; };
  const def = M.LADDER.find((d) => d.id === b);
  rows.push({ who: w, honest: W.honest, bout: b, rank: def.rank, diff: W.o.difficulty || "normal", seed: s, won: r.won, fightS: r.fightS,
    foeGaps: gaps(foeSw), anyGaps: gaps(anySw), firstBlow: anySw.length ? +anySw[0].toFixed(2) : null,
    cues, peaks: { run: +peaks.run.toFixed(2), stand: +peaks.stand.toFixed(2), runWin: +peaks.runWin.toFixed(2) }, counts: match && match.mood ? match.mood.counts : null, avg: match && match.mood ? +match.mood.average().toFixed(3) : null,
    gift: match && match.mood && r.won ? match.mood.gift(def.purse || 0) : null });
}
const q = (xs, k) => { const v = xs.slice().sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(k * v.length))] : null; };
const sum = (o) => ({ n: o.length, p50: q(o, 0.5), p90: q(o, 0.9), p99: q(o, 0.99), max: o.length ? Math.max(...o) : null });
const byKey = (f) => { const m = new Map(); for (const r of rows) { const k = f(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
const out = { root, seeds, bouts, who,
  aiGapsByRankDiff: Object.fromEntries([...byKey((r) => `${r.rank}|${r.diff}`)].map(([k, rs]) => [k, { foe: sum(rs.flatMap((r) => r.foeGaps)), any: sum(rs.flatMap((r) => r.anyGaps)) }])),
  aiGapsByBoutDiff: Object.fromEntries([...byKey((r) => `${r.bout}|${r.diff}`)].map(([k, rs]) => [k, { foe: sum(rs.flatMap((r) => r.foeGaps)), any: sum(rs.flatMap((r) => r.anyGaps)) }])),
  perWho: Object.fromEntries([...byKey((r) => r.who)].map(([k, rs]) => {
    const c = (kind) => rs.reduce((a, r) => a + r.cues.filter((x) => x.kind === kind).length, 0);
    const wins = rs.filter((r) => r.won);
    return [k, { bouts: rs.length, boutsWithBoo: rs.filter((r) => r.cues.some((x) => x.kind === "boo")).length, boos: c("boo"), murmurs: c("murmur"),
      boutsWithMurmur: rs.filter((r) => r.cues.some((x) => x.kind === "murmur")).length,
      swells: c("swell"), swellsWithin3s: rs.reduce((a, r) => { const s = r.cues.filter((x) => x.kind === "swell").map((x) => x.t); let n = 0; for (let i = 1; i < s.length; i++) if (s[i] - s[i - 1] < 3) n++; return a + n; }, 0),
      chants: c("chant"), firstCueT: q(rs.flatMap((r) => r.cues.filter((x) => x.kind === "murmur" || x.kind === "boo").map((x) => x.t).slice(0, 1)), 0),
      avgMood: +(rs.reduce((a, r) => a + (r.avg || 0), 0) / rs.length).toFixed(3), wins: wins.length,
      giftMean: +(wins.reduce((a, r) => a + (r.gift || 0), 0) / Math.max(1, wins.length)).toFixed(1) }];
  })),
  booSamples: rows.filter((r) => r.cues.some((x) => x.kind === "boo" || x.kind === "murmur")).slice(0, 12).map((r) => ({ who: r.who, bout: r.bout, seed: r.seed, cues: r.cues.filter((x) => x.kind !== "swell" && x.kind !== "chant") })),
};
const o = arg("out"); if (o) fs.writeFileSync(o, JSON.stringify({ ...out, rows }, null, 1));
console.log(JSON.stringify(out, null, 1));
