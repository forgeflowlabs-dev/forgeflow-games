/* Human-like opponent play + thinking time.   node pk_human.test.cjs [hands=6000] [--ai path/to/pk_ai.js] [--measure]
 *  1. Strength -> aggression: seeded 6-handed tables (every level), every postflop decision of a player holding three of a kind or better
 *     that uses a hole card. Measures how often that player bets or raises on the street (value), how often it checks when checked to
 *     (slow-play), how it plays facing a bet, and the spread of its bet sizes (no identical min-bets with monsters).
 *  2. Style stability: each style's VPIP and aggression over N hands stay inside the band the style declares (PKAI.STYLE_BANDS).
 *  3. Thinking time (pk_pace.js): obvious < ordinary < hard; nothing under 0.4 s except instant folds on "Instant"; nothing over ~9 s;
 *     headless = 0 wait; "Quick" about half of "Normal".
 *  --ai lets the same measurement run against another copy of pk_ai.js (the before / after numbers in the report).
 */
const path = require("path");
const args = process.argv.slice(2);
const aiPath = args.includes("--ai") ? path.resolve(args[args.indexOf("--ai") + 1]) : "./pk_ai.js";
const E = require("./pk_eval.js"), ENG = require("./pk_engine.js"), AI = require(aiPath);
let PACE = null; try { PACE = require("./pk_pace.js"); } catch (e) { PACE = null; }
const HANDS = +(args.find((a) => /^\d+$/.test(a)) || 6000), MEASURE_ONLY = args.includes("--measure");
let failures = 0; const ok = (c, m) => { if (!c) { failures++; console.log("FAIL " + m); } else console.log("pass " + m); };
const pct = (x) => (x * 100).toFixed(1) + "%";

// ---------------------------------------------------------------- 1. strength -> aggression
function strongHand(hole, board) {
  if (board.length < 3) return false; const c = E.catOf(E.scoreN(hole.concat(board)));
  if (c < 3) return false;                                   // three of a kind or better
  return c > E.catOf(E.scoreN(board));                         // ... that a hole card makes (not just the board)
}
function strengthRun(level, hands, seed) {
  const rng = E.mkRng(seed), mix = AI.TABLE_MIX[level], obs = new AI.Observer();
  const R = { streets: 0, aggr: 0, checkedTo: 0, betWhenCheckedTo: 0, facing: 0, raiseFacing: 0, foldFacing: 0, sizes: [], minBets: 0, byCat: {} };
  for (let g = 0; g < hands; g++) {
    const n = 6, k = g % mix.length, pers = []; for (let i = 0; i < n; i++) pers.push(mix[(k + i) % mix.length]);
    const h = ENG.newHand({ players: pers.map((p, i) => ({ id: "p" + i + p, stack: 1000 })), button: g % n, sb: 5, bb: 10, deck: E.newShuffledDeck(rng) });
    const spots = new Map();   // seat|street -> {could, aggr}
    let guard = 0;
    while (!h.over && ++guard < 400) {
      const seat = h.toAct, L = h.legal(seat), st = h.street, potBefore = h.pot();
      const a = AI.decide({ hand: h, seat, hole: h.P[seat].hole, profile: { personality: pers[seat], level }, rng, samples: 60, obs });
      const strong = st !== "preflop" && strongHand(h.P[seat].hole, h.board);
      const e = h.act(seat, a);
      if (strong && L.raise) {
        const key = seat + "|" + st; let sp = spots.get(key); if (!sp) { sp = { aggr: false, cat: E.catOf(E.scoreN(h.P[seat].hole.concat(h.board))) }; spots.set(key, sp); }
        if (e.t === "bet" || e.t === "raise") sp.aggr = true;
        if (L.toCall === 0) { R.checkedTo++; if (e.t === "bet" || e.t === "raise") { R.betWhenCheckedTo++; const frac = (e.to) / Math.max(1, potBefore); R.sizes.push(frac); if (e.to <= h.bb && e.to < 0.4 * potBefore && !e.allIn) R.minBets++; /* a minimum bet that is also tiny for the pot */ } }
        else { R.facing++; if (e.t === "raise") R.raiseFacing++; else if (e.t === "fold") R.foldFacing++; }
      }
    }
    for (const sp of spots.values()) { R.streets++; if (sp.aggr) R.aggr++; const b = R.byCat[sp.cat] = R.byCat[sp.cat] || [0, 0]; b[0]++; if (sp.aggr) b[1]++; }
    obs.record(h);
  }
  R.sizes.sort((a, b) => a - b);
  return R;
}
const CAT = ["high", "pair", "two pair", "trips", "straight", "flush", "full house", "quads", "str flush"];
const strength = {};
for (const level of ["easy", "medium", "hard"]) {
  const R = strengthRun(level, Math.round(HANDS / 3), 9100 + level.length); strength[level] = R;
  const q = (p) => (R.sizes.length ? R.sizes[Math.min(R.sizes.length - 1, Math.floor(p * R.sizes.length))] : 0);
  console.log("\n== " + level + ": three of a kind or better after the flop (" + R.streets + " street spots) ==");
  console.log("  bet or raised on the street: " + pct(R.aggr / R.streets) + "   (no bet/raise = " + pct(1 - R.aggr / R.streets) + ")");
  console.log("  checked to: bet " + pct(R.betWhenCheckedTo / R.checkedTo) + " of " + R.checkedTo + "  (checked = slow-play " + pct(1 - R.betWhenCheckedTo / R.checkedTo) + ")");
  console.log("  facing a bet: raised " + pct(R.raiseFacing / R.facing) + ", folded " + pct(R.foldFacing / R.facing) + " of " + R.facing);
  console.log("  bet size / pot: p10 " + q(0.1).toFixed(2) + "  median " + q(0.5).toFixed(2) + "  p90 " + q(0.9).toFixed(2) + "   distinct sizes " + new Set(R.sizes.map((x) => x.toFixed(2))).size + "   min-bets " + R.minBets);
  console.log("  by hand: " + Object.keys(R.byCat).map((c) => CAT[c] + " " + pct(R.byCat[c][1] / R.byCat[c][0]) + " (" + R.byCat[c][0] + ")").join(", "));
}
if (!MEASURE_ONLY) {
  for (const level of ["easy", "medium", "hard"]) {
    const R = strength[level], ag = R.aggr / R.streets, slow = 1 - R.betWhenCheckedTo / R.checkedTo, q = (p) => R.sizes[Math.floor(p * R.sizes.length)];
    const lo = level === "easy" ? 0.70 : 0.75;
    ok(ag >= lo && ag <= 0.93, level + ": trips or better bets / raises for value on " + pct(ag) + " of streets (target " + Math.round(lo * 100) + "-90%)");
    ok(slow <= 0.25, level + ": checked-to slow-play is the minority, not the default (" + pct(slow) + " <= 25%)");
    ok(R.foldFacing / Math.max(1, R.facing) <= 0.05, level + ": almost never folds trips or better to a bet (" + pct(R.foldFacing / Math.max(1, R.facing)) + ")");
    ok(q(0.5) >= 0.45 && q(0.5) <= 1.0 && q(0.9) - q(0.1) >= 0.2, level + ": value bets sized about half to full pot with natural spread (median " + q(0.5).toFixed(2) + ", p10-p90 " + q(0.1).toFixed(2) + "-" + q(0.9).toFixed(2) + ")");
    ok(R.minBets / Math.max(1, R.betWhenCheckedTo) < 0.03, level + ": no habit of minimum bets with a monster (" + R.minBets + " of " + R.betWhenCheckedTo + ")");
  }
}

// ---------------------------------------------------------------- 2. style stability
if (!MEASURE_ONLY && AI.STYLE_BANDS) {
  const names = Object.keys(AI.PERSONALITIES);
  for (const level of ["easy", "medium", "hard"]) {
    const rng = E.mkRng(4242 + level.length), st = {}; names.forEach((p) => { st[p] = { hands: 0, vpip: 0, bets: 0, calls: 0, chunks: [] }; });
    const N = Math.round(HANDS / 2);
    for (let g = 0; g < N; g++) {
      const k = g % names.length, seating = names.slice(k).concat(names.slice(0, k)), h = ENG.newHand({ players: seating.map((p) => ({ id: p, stack: 1000 })), button: g % seating.length, sb: 5, bb: 10, deck: E.newShuffledDeck(rng) });
      while (!h.over) { const s = h.toAct; h.act(s, AI.decide({ hand: h, seat: s, hole: h.P[s].hole, profile: { personality: seating[s], level }, rng, samples: 40 })); }
      const vp = new Set(); for (const l of h.log) { if (l.street === "preflop") { if (l.t === "call" || l.t === "raise" || l.t === "bet") vp.add(l.seat); } else if (l.t === "bet" || l.t === "raise") st[seating[l.seat]].bets++; else if (l.t === "call") st[seating[l.seat]].calls++; }
      h.P.forEach((q, i) => { const s = st[seating[i]]; s.hands++; if (vp.has(i)) s.vpip++; });
      if ((g + 1) % Math.round(N / 4) === 0) names.forEach((p) => { const s = st[p]; s.chunks.push(s.vpip / s.hands); });
    }
    for (const p of names) {
      const s = st[p], v = s.vpip / s.hands, af = s.bets / Math.max(1, s.calls), B = AI.STYLE_BANDS[p];
      const drift = Math.max(...s.chunks) - Math.min(...s.chunks);
      ok(v >= B.vpip[0] && v <= B.vpip[1] && af >= B.af[0] && af <= B.af[1] && drift < 0.04, level + " " + p + " stays in its style band: VPIP " + pct(v) + " in [" + B.vpip.map(pct).join(", ") + "], aggression " + af.toFixed(2) + " in [" + B.af.join(", ") + "], VPIP drift over the run " + pct(drift));
    }
  }
}

// ---------------------------------------------------------------- 3. thinking time
if (!MEASURE_ONLY && PACE) {
  const rng = E.mkRng(31337), mix = AI.TABLE_MIX.medium, by = { obvious: [], ordinary: [], hard: [] }, cls = { obvious: 0, ordinary: 0, hard: 0 }, quick = [], instant = [];
  let headlessNonZero = 0, tooLong = 0, tooShort = 0, instShort = 0, hardCue = 0, n = 0;
  for (let g = 0; g < 1500; g++) {
    const pers = []; for (let i = 0; i < 6; i++) pers.push(mix[(g + i) % mix.length]);
    const h = ENG.newHand({ players: pers.map((p, i) => ({ id: "q" + i, stack: 600 + ((g * 37 + i * 211) % 1400) })), button: g % 6, sb: 5, bb: 10, deck: E.newShuffledDeck(rng) });
    while (!h.over) {
      const seat = h.toAct, ctx = { hand: h, seat, hole: h.P[seat].hole, profile: { personality: pers[seat], level: "medium" }, rng, samples: 40 };
      const a = AI.decide(ctx), info = ctx.info || null;
      const d = PACE.thinkTime({ hand: h, seat, action: a, info, speed: "normal", rng });
      const dq = PACE.thinkTime({ hand: h, seat, action: a, info, speed: "quick", rng: E.mkRng(g * 7 + seat) }), dn = PACE.thinkTime({ hand: h, seat, action: a, info, speed: "normal", rng: E.mkRng(g * 7 + seat) });
      const di = PACE.thinkTime({ hand: h, seat, action: a, info, speed: "instant", rng });
      const dh = PACE.thinkTime({ hand: h, seat, action: a, info, speed: "normal", rng, headless: true });
      by[d.cls].push(d.ms); cls[d.cls]++; n++; if (d.cls === "hard" && d.cue) hardCue++;
      if (dn.ms > 0) quick.push(dq.ms / dn.ms);
      if (dh.ms !== 0) headlessNonZero++; if (d.ms > 9000) tooLong++; if (d.ms < 400) tooShort++;
      instant.push(di.ms); if (di.ms < 400 && !(a.t === "fold" || a.t === "check") ) instShort++;
      h.act(seat, a);
    }
  }
  const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; }, mn = (a) => Math.min(...a), mx = (a) => Math.max(...a);
  console.log("\n== thinking time (Normal speed, " + n + " decisions) ==");
  for (const k of ["obvious", "ordinary", "hard"]) console.log("  " + k.padEnd(9) + " n=" + String(cls[k]).padStart(5) + "  min " + (mn(by[k]) / 1000).toFixed(2) + " s  median " + (med(by[k]) / 1000).toFixed(2) + " s  max " + (mx(by[k]) / 1000).toFixed(2) + " s");
  console.log("  Quick / Normal ratio median " + med(quick).toFixed(2) + ";  Instant-ish median " + (med(instant) / 1000).toFixed(2) + " s");
  ok(cls.obvious > 0 && cls.ordinary > 0 && cls.hard > 0, "every difficulty class occurs (obvious " + cls.obvious + ", ordinary " + cls.ordinary + ", hard " + cls.hard + ")");
  ok(med(by.obvious) < med(by.ordinary) && med(by.ordinary) < med(by.hard), "median think time obvious < ordinary < hard");
  ok(med(by.obvious) >= 600 && med(by.obvious) <= 1800 && med(by.ordinary) >= 1500 && med(by.ordinary) <= 3500 && med(by.hard) >= 3000 && med(by.hard) <= 7000, "medians sit in their target bands (obvious 0.6-1.8 s, ordinary 1.5-3.5 s, hard 3-7 s)");
  ok(tooShort === 0, "nothing under 0.4 s on Normal (" + tooShort + ")");
  ok(tooLong === 0, "nothing over 9 s (" + tooLong + ")");
  ok(instShort === 0, "Instant-ish: only folds and checks go under 0.4 s (" + instShort + " others did)");
  ok(headlessNonZero === 0, "headless mode waits 0 ms");
  ok(med(quick) > 0.4 && med(quick) < 0.6, "Quick is about half of Normal (median ratio " + med(quick).toFixed(2) + ")");
  ok(hardCue > cls.hard * 0.3, "hard decisions show the thinking cue often (" + hardCue + " of " + cls.hard + ")");
}
console.log("\n" + (failures ? failures + " FAILED" : "ALL PASSED"));
process.exit(failures ? 1 : 0);
