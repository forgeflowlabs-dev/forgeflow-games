/* AI simulation.   node pk_sim.cjs [hands=100000] [samples=24] [--tourney N] [--quick]
 *  A. Stat table: every personality at one table (reset to 100 BB each hand), VPIP / PFR / 3-bet / aggression / showdown / bb per 100 at all three levels.
 *     Checks: chip conservation every hand, no crash, no illegal action from the AI, sanity ranges per personality.
 *  B. Sessions: cash tables with rebuying bots and full tournaments (6 and 9 players) driven only by the AI; chips conserved, prizes add up.
 */
const E = require("./pk_eval.js"), ENG = require("./pk_engine.js"), AI = require("./pk_ai.js"), SES = require("./pk_session.js");
const args = process.argv.slice(2); const num = (i, d) => (args[i] && !args[i].startsWith("--") ? +args[i] : d);
const HANDS = num(0, 100000), SAMPLES = num(1, 24), TOURNEYS = args.includes("--tourney") ? +args[args.indexOf("--tourney") + 1] : 40;
let failures = 0; const ok = (c, m) => { if (!c) { failures++; console.log("FAIL " + m); } else console.log("pass " + m); };
const t0 = Date.now(); const lap = () => ((Date.now() - t0) / 1000).toFixed(0) + "s";
const names = Object.keys(AI.PERSONALITIES);

function statTable(level, hands, seed) {
  const rng = E.mkRng(seed), bb = 10, st = {}; names.forEach((p) => { st[p] = { hands: 0, vpip: 0, pfr: 0, threeBetChance: 0, threeBet: 0, bets: 0, calls: 0, sawFlop: 0, showdown: 0, net: 0, folds: 0 }; });
  const obs = new AI.Observer(); let illegal = 0, consErr = 0, crashes = 0;
  for (let g = 0; g < hands; g++) {
    // rotate the seating so position effects average out
    const order = names.slice(); const k = g % order.length; const seating = order.slice(k).concat(order.slice(0, k));
    const n = seating.length, button = g % n;
    const h = ENG.newHand({ players: seating.map((p) => ({ id: p, stack: 100 * bb })), button, sb: 5, bb: 10, deck: E.newShuffledDeck(rng) });
    try {
      let guard = 0;
      while (!h.over) {
        const seat = h.toAct, p = seating[seat], a = AI.decide({ hand: h, seat, hole: h.P[seat].hole, profile: { personality: p, level }, rng, samples: SAMPLES, obs });
        if (!a) { illegal++; break; }
        try { h.act(seat, a); } catch (e) { illegal++; console.log("illegal AI action", p, JSON.stringify(a), e.message, h.street, JSON.stringify(h.legal(seat))); const L = h.legal(seat); h.act(seat, L.check ? { t: "check" } : { t: "fold" }); }
        if (++guard > 400) { console.log("runaway hand"); break; }
      }
      const r = h.settle(); if (r.final.reduce((x, y) => x + y, 0) !== h.initialChips) consErr++;
      // stats
      const vp = new Set(), pf = new Set(); let raised = 0; const flopSeen = new Set(h.P.filter((q) => !q.folded).map((q) => q.i)); let postBets = {}, postCalls = {};
      let raisesSoFar = 0; const facedOpen = new Set();
      for (const l of h.log) {
        if (l.street === "preflop") {
          if (l.t === "raise" || l.t === "bet") { if (raisesSoFar === 1) { st[seating[l.seat]].threeBet++; } raisesSoFar++; pf.add(l.seat); vp.add(l.seat); }
          else if (l.t === "call") vp.add(l.seat);
          if ((l.t === "raise" || l.t === "call" || l.t === "fold") && raisesSoFar === 1 && !facedOpen.has(l.seat)) { facedOpen.add(l.seat); st[seating[l.seat]].threeBetChance++; }
        } else if (l.t === "bet" || l.t === "raise") st[seating[l.seat]].bets++; else if (l.t === "call") st[seating[l.seat]].calls++;
      }
      h.P.forEach((q, i) => { const s = st[seating[i]]; s.hands++; if (vp.has(i)) s.vpip++; if (pf.has(i)) s.pfr++; if (h.street !== "preflop" || (h.board.length > 0 && !q.folded)) { if (h.board.length >= 3 && !q.folded) s.sawFlop++; } if (r.showdown && !q.folded) s.showdown++; s.net += r.net[i]; });
      obs.record(h);
    } catch (e) { crashes++; if (crashes < 4) console.log("CRASH", e.stack); }
  }
  return { st, illegal, consErr, crashes };
}
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : "-");
const results = {};
for (const level of ["easy", "medium", "hard"]) {
  const n = Math.round(HANDS / 3); const R = statTable(level, n, 1000 + level.length * 17); results[level] = R;
  console.log("\n== level " + level + "  (" + n + " hands, " + SAMPLES + " samples, " + lap() + ") ==");
  console.log("personality      VPIP   PFR   3bet  AF    WTSD%  bb/100");
  for (const p of names) { const s = R.st[p]; console.log(p.padEnd(14), pct(s.vpip, s.hands).padStart(6), pct(s.pfr, s.hands).padStart(6), pct(s.threeBet, s.threeBetChance).padStart(5), (s.bets / Math.max(1, s.calls)).toFixed(2).padStart(5), pct(s.showdown, s.sawFlop).padStart(6), (s.net / 10 / s.hands * 100).toFixed(1).padStart(7)); }
  ok(R.crashes === 0, level + ": no crashes in " + n + " hands"); ok(R.illegal === 0, level + ": the AI never produced an illegal action"); ok(R.consErr === 0, level + ": chips conserved in every hand");
}
// sanity ranges (medium level = the reference)
{
  const S = results.medium.st, v = (p) => S[p].vpip / S[p].hands, f = (p) => S[p].pfr / S[p].hands, af = (p) => S[p].bets / Math.max(1, S[p].calls);
  ok(v("rock") < 0.20 && f("rock") < 0.15, "rock is tight: VPIP " + (v("rock") * 100).toFixed(1) + "% PFR " + (f("rock") * 100).toFixed(1) + "%");
  ok(v("station") > 0.30 && f("station") < 0.14 && af("station") < 0.9, "calling station is loose and passive: VPIP " + (v("station") * 100).toFixed(1) + "% PFR " + (f("station") * 100).toFixed(1) + "% AF " + af("station").toFixed(2));
  ok(v("maniac") > 0.45 && f("maniac") > 0.30 && af("maniac") > 1.2, "maniac is loose and aggressive: VPIP " + (v("maniac") * 100).toFixed(1) + "% PFR " + (f("maniac") * 100).toFixed(1) + "% AF " + af("maniac").toFixed(2));
  ok(v("tag") > 0.12 && v("tag") < 0.30 && f("tag") / v("tag") > 0.55, "TAG is tight-aggressive: VPIP " + (v("tag") * 100).toFixed(1) + "% PFR " + (f("tag") * 100).toFixed(1) + "%");
  ok(v("lag") > 0.24 && v("lag") < 0.48 && f("lag") / v("lag") > 0.55, "LAG is loose-aggressive: VPIP " + (v("lag") * 100).toFixed(1) + "% PFR " + (f("lag") * 100).toFixed(1) + "%");
  ok(v("rock") < v("tag") && v("tag") < v("lag") && v("lag") < v("maniac"), "VPIP ordering rock < TAG < LAG < maniac");
  ok(af("maniac") > af("tag") && af("tag") > af("station"), "aggression ordering maniac > TAG > station");
  const bluffs = S.bluffer.bets / Math.max(1, S.bluffer.calls); ok(bluffs > af("tag") * 0.8, "bluffer bets at least as often as a TAG (AF " + bluffs.toFixed(2) + ")");
}

// ---------- B. sessions ----------
function tourney(size, level, seed) {
  const rng = E.mkRng(seed), pers = AI.castTable(size, level, rng), seats = pers.map((p, i) => ({ id: "t" + i, name: SES.randomName(rng), stack: SES.TOURNEY.startStack, persona: p, level }));
  const s = SES.create({ mode: "tourney", rng, seats, buyIn: 100, pool: 100 * size }); const obs = new AI.Observer(); let hands = 0;
  while (!s.over && hands < 2500) {
    const { hand, map } = s.startHand(); let guard = 0;
    while (!hand.over) { const seat = hand.toAct, si = map[seat], me = s.seats[si]; const a = AI.decide({ hand, seat, hole: hand.P[seat].hole, profile: { personality: me.persona, level: me.level }, rng, samples: SAMPLES, obs }); hand.act(seat, a); if (++guard > 400) throw new Error("runaway"); }
    const sum = s.finishHand(hand); obs.record(hand); hands++; if (s.chipsInPlay() !== s.chipTotal) throw new Error("tournament chips not conserved at hand " + hands);
  }
  return { s, hands };
}
{
  let bad = 0, unfinished = 0, hs = [], prizeBad = 0; const wins = {};
  for (let k = 0; k < TOURNEYS; k++) {
    const size = k % 2 ? 9 : 6, level = ["easy", "medium", "hard"][k % 3];
    try {
      const { s, hands } = tourney(size, level, 5000 + k); hs.push(hands); if (!s.over) { unfinished++; continue; }
      const places = s.seats.map((x) => x.place).sort((a, b) => a - b); if (JSON.stringify(places) !== JSON.stringify(Array.from({ length: size }, (_, i) => i + 1))) bad++;
      const prize = s.seats.reduce((a, x) => a + (x.prize || 0), 0); if (prize !== 100 * size) prizeBad++;
      if (s.chipsInPlay() !== size * SES.TOURNEY.startStack) bad++; wins[s.seats[s.winner].persona] = (wins[s.seats[s.winner].persona] || 0) + 1;
    } catch (e) { bad++; console.log("tourney error", e.message); }
  }
  ok(bad === 0, TOURNEYS + " AI tournaments (6 and 9 players, all levels): unique places 1..N, winner holds every chip, chips conserved every hand");
  ok(prizeBad === 0, "prize pools always add up exactly");
  ok(unfinished === 0, "every tournament finished (hands per tournament: min " + Math.min(...hs) + ", avg " + Math.round(hs.reduce((a, b) => a + b, 0) / hs.length) + ", max " + Math.max(...hs) + ")");
  console.log("tournament wins by personality:", JSON.stringify(wins));
}
{
  // cash session: 6 handed, busted bots rebuy, 6000 hands; chips (excluding rebuys) conserved
  const rng = E.mkRng(77), pers = AI.castTable(6, "medium", rng); const seats = pers.map((p, i) => ({ id: "c" + i, name: SES.randomName(rng), stack: 1000, persona: p, level: "medium", kind: "bot" }));
  const s = SES.create({ mode: "cash", rng, seats, sb: 5, bb: 10, cashBuyIn: 1000, persona: { pool: AI.TABLE_MIX.medium } }); let bad = 0, busts = 0;
  for (let g = 0; g < Math.min(HANDS / 10, 6000); g++) {
    const before = s.chipsInPlay(), { hand, map } = s.startHand(); while (!hand.over) { const seat = hand.toAct, me = s.seats[map[seat]]; hand.act(seat, AI.decide({ hand, seat, hole: hand.P[seat].hole, profile: { personality: me.persona, level: me.level }, rng, samples: SAMPLES })); }
    const sum = s.finishHand(hand); busts += sum.busted.length; const refill = s.seats.filter((x) => x.fresh).length; s.seats.forEach((x) => { x.fresh = false; });
    if (s.chipsInPlay() !== s.chipTotal) bad++;
  }
  ok(bad === 0, "cash session: chip totals reconcile with the bots' rebuys through " + Math.min(HANDS / 10, 6000) + " hands (" + busts + " busts)");
}
console.log("\n" + (failures ? failures + " FAILED" : "ALL PASSED") + " (" + lap() + ")");
process.exit(failures ? 1 : 0);
