/* node tcp_core.test.cjs  -  exhaustive rules tests (no framework; exits 1 on failure) */
const T = require("./tcp_core.js");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL:", m); } };
const eq = (a, b, m) => ok(a === b, m + " (got " + a + ", want " + b + ")");
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, m + " (got " + a + ", want " + b + ")");

// ---- independent reference evaluator (different code path: sorts, string keys) ----
function ref(a, b) {
  const r = [2 + (a % 13), 2 + (b % 13)].sort((x, y) => y - x), s = [Math.floor(a / 13), Math.floor(b / 13)];
  const suited = s[0] === s[1], pair = r[0] === r[1];
  const adj = r[0] - r[1] === 1 || (r[0] === 14 && r[1] === 2);
  if (pair) return "P";
  if (suited && adj) return "SF"; if (adj) return "ST"; if (suited) return "FL"; return "HC";
}
const NAME = ["HC", "ST", "FL", "P", "SF"].map((x, i) => x);
const CATKEY = { 0: "HC", 1: "ST", 2: "FL", 3: "P", 4: "SF" };
const hands = T.ALL_HANDS; eq(hands.length, 1326, "1326 combos");
const counts = { HC: 0, ST: 0, FL: 0, P: 0, SF: 0 };
for (const [a, b] of hands) {
  const e = T.evalHand(a, b, "classic"), e2 = T.evalHand(b, a, "classic");
  eq(CATKEY[e.cat], ref(a, b), "category of " + T.cardCode(a) + T.cardCode(b));
  eq(e.score, e2.score, "order independence"); counts[ref(a, b)]++;
}
eq(counts.SF, 52, "52 straight flushes"); eq(counts.P, 78, "78 pairs"); eq(counts.FL, 260, "260 flushes"); eq(counts.ST, 156, "156 straights"); eq(counts.HC, 780, "780 high card");
eq(counts.SF + counts.P + counts.FL + counts.ST + counts.HC, 1326, "partition");

// ---- ordering ----
const H = (r1, s1, r2, s2) => [T.cardId(r1, s1), T.cardId(r2, s2)];
const sc = (h, rs) => T.handScore(h, rs || "classic");
ok(sc(H(2, 0, 2, 1)) > sc(H(14, 0, 9, 0)), "lowest pair beats the best non-adjacent flush"); ok(sc(H(14, 0, 14, 1)) > sc(H(5, 0, 4, 1)), "pair beats straight");
ok(sc(H(13, 0, 9, 0)) > sc(H(14, 0, 13, 1)), "flush beats straight (classic)");
ok(sc(H(14, 0, 13, 1)) > sc(H(14, 0, 12, 1)), "straight beats high card");
ok(sc(H(5, 0, 4, 0)) > sc(H(2, 0, 2, 1)), "straight flush beats any pair");
ok(sc(H(13, 0, 9, 0), "rarity") < sc(H(14, 0, 13, 1), "rarity"), "rarity ruleset: straight beats flush");
ok(sc(H(2, 0, 2, 1), "rarity") > sc(H(14, 0, 13, 1), "rarity"), "rarity: pair still beats straight");
// A-2 is the lowest straight, K-A the highest
ok(sc(H(14, 0, 2, 1)) < sc(H(3, 0, 2, 1)), "A-2 straight is the lowest straight"); ok(sc(H(14, 0, 13, 1)) > sc(H(13, 0, 12, 1)), "A-K straight highest");
eq(T.evalHand(...H(14, 0, 2, 1)).cat, T.ST, "A-2 offsuit is a straight"); eq(T.evalHand(...H(14, 0, 3, 1)).cat, T.HC, "A-3 is not a straight");
// tie-breaks
ok(sc(H(14, 0, 9, 1)) > sc(H(14, 0, 8, 1)), "high card: second card breaks ties"); ok(sc(H(14, 0, 9, 1)) === sc(H(14, 2, 9, 3)), "suits never break ties");
ok(sc(H(12, 0, 7, 0)) > sc(H(12, 0, 6, 0)), "flush: second card breaks ties"); ok(sc(H(9, 0, 3, 0)) > sc(H(8, 0, 6, 0)), "flush: high card first");
ok(sc(H(7, 0, 7, 1)) > sc(H(6, 0, 6, 1)), "higher pair wins");
// every pair of classes: score strictly monotone with a reference comparator over all hands
function refCmp(a, b, rs) { const o = rs === "rarity" ? ["HC", "FL", "ST", "P", "SF"] : ["HC", "ST", "FL", "P", "SF"]; const ca = ref(...a), cb = ref(...b); if (ca !== cb) return o.indexOf(ca) - o.indexOf(cb); const f = (h) => { const r = [2 + h[0] % 13, 2 + h[1] % 13].sort((x, y) => y - x); if (ca === "ST" || ca === "SF") return [r[0] === 14 && r[1] === 2 ? 1 : r[0], 0]; return r; }; const x = f(a), y = f(b); return x[0] !== y[0] ? x[0] - y[0] : x[1] - y[1]; }
let bad = 0, rng = T.mkRng(42);
for (const rs of ["classic", "rarity"]) for (let k = 0; k < 40000; k++) { const a = hands[rng.int(1326)], b = hands[rng.int(1326)]; const r = refCmp(a, b, rs), t = T.compareHands(a, b, rs); if (Math.sign(r) !== t) bad++; }
eq(bad, 0, "40k random head-to-head comparisons match the reference comparator in both rulesets");

// ---- odds table ----
const odds = T.oddsTable("classic"); eq(odds.map((o) => o.count).join(","), "52,78,260,156,780", "odds counts in rank order"); near(odds.reduce((s, o) => s + o.prob, 0), 1, 1e-12, "probabilities sum to 1");
eq(T.oddsTable("rarity").map((o) => o.name).join(","), "Straight Flush,Pair,Straight,Flush,High Card", "rarity order");

// ---- dealer qualify ----
let q = 0; for (const [a, b] of hands) { const r = ref(a, b), hi = Math.max(2 + a % 13, 2 + b % 13), want = r !== "HC" || hi >= 12; eq(T.dealerQualifies([a, b], "classic"), want, "qualify " + T.cardCode(a) + T.cardCode(b)); if (want) q++; }
near(T.dealerAnalysis("classic").dealerQualifyProb, q / 1326, 1e-12, "qualify probability");
ok(T.dealerQualifies(H(11, 0, 10, 1)), "J-T offsuit is a straight so the dealer qualifies"); ok(!T.dealerQualifies(H(11, 0, 9, 1)), "J-9 offsuit (J-high) does not qualify"); ok(T.dealerQualifies(H(12, 0, 2, 1)), "Q-2 offsuit (Queen-high) qualifies");

// ---- resolveDealer payouts ----
const R = (p, d, bets) => T.resolveDealer(p, d, bets, "classic");
const PAIR = H(9, 0, 9, 1), FLUSH_ = H(13, 0, 4, 0), HIQ = H(12, 0, 5, 1), LOW = H(8, 0, 3, 1), SFH = H(10, 0, 9, 0);
let r = R(FLUSH_, LOW, { ante: 10, play: 10 }); eq(r.outcome, "dnq", "dealer 8-3 does not qualify"); eq(r.main, 10, "ante pays 1:1, play pushes");
r = R(FLUSH_, HIQ, { ante: 10, play: 10 }); eq(r.outcome, "win", "flush beats Q-5"); eq(r.main, 20, "win pays ante + play 1:1");
r = R(LOW, HIQ, { ante: 10, play: 10 }); eq(r.outcome, "lose", "8-3 loses to Q-5"); eq(r.main, -20, "lose ante + play");
r = R(H(12, 0, 5, 1), H(12, 2, 5, 3), { ante: 10, play: 10 }); eq(r.outcome, "tie", "equal hands tie"); eq(r.main, 0, "tie pushes everything");
r = R(LOW, HIQ, { ante: 10, play: 0 }); eq(r.outcome, "fold", "fold"); eq(r.main, -10, "fold loses ante only");
r = R(PAIR, HIQ, { ante: 10, play: 10 }); eq(r.bonus, 10, "ante bonus on a pair"); eq(r.main, 30, "pair beats Q-5: 20 + 10 bonus");
r = R(PAIR, H(14, 1, 14, 2), { ante: 10, play: 10 }); eq(r.main, -10, "pair loses to aces: -20 + 10 bonus");
r = R(PAIR, H(14, 1, 14, 2), { ante: 10, play: 0 }); eq(r.bonus, 0, "no ante bonus when folded");
r = R(SFH, LOW, { ante: 10, play: 10, pp: 5 }); eq(r.side, 25, "Pair Plus SF pays 5:1"); eq(R(PAIR, LOW, { ante: 10, play: 10, pp: 5 }).side, 15, "Pair Plus pair 3:1");
eq(R(FLUSH_, LOW, { ante: 10, play: 10, pp: 5 }).side, 5, "Pair Plus flush 1:1"); eq(R(H(14, 0, 13, 1), LOW, { ante: 10, play: 10, pp: 5 }).side, 0, "Pair Plus straight pushes");
eq(R(HIQ, LOW, { ante: 10, play: 10, pp: 5 }).side, -5, "Pair Plus high card loses"); eq(R(HIQ, LOW, { ante: 10, play: 0, pp: 5 }).side, -5, "Pair Plus settles even when you fold");
eq(R(PAIR, HIQ, { ante: 10, play: 10, pp: 5 }).net, 30 + 15, "net = main + side");

// ---- exact dealer analysis vs brute force through the PUBLIC evaluators (independent of the Int32 score table) ----
{
  const A = T.dealerAnalysis("classic"); let maxd = 0;
  for (let i = 0; i < 1326; i += 7) {            // every 7th hand (190 hands) x all 1225 dealer hands
    const p = hands[i]; let ev = 0, n = 0;
    for (let j = 0; j < 1326; j++) { const d = hands[j]; if (d[0] === p[0] || d[0] === p[1] || d[1] === p[0] || d[1] === p[1]) continue; n++; const x = T.resolveDealer(p, d, { ante: 1, play: 1 }, "classic"); ev += x.net; }
    maxd = Math.max(maxd, Math.abs(ev / n - A.evPlay[i]));
  }
  ok(maxd < 1e-12, "analysis EV equals brute-force resolveDealer EV (max diff " + maxd + ")");
  near(A.edgePerAnte, 0.0448093083, 1e-9, "house edge per ante (optimal play) = 4.4809%"); near(A.edgePerWagered, 0.0267644, 1e-6, "edge per unit wagered 2.676%");
  ok(A.folds === 432, "432 of 1326 hands fold"); let allHC = true; for (let i = 0; i < 1326; i++) if (A.fold[i]) { const e = T.evalHand(hands[i][0], hands[i][1]); if (e.cat !== T.HC || e.hi > 11) allHC = false; if (!(A.evPlay[i] < -1)) allHC = false; } ok(allHC, "only J-high-or-lower high-card hands fold, and each has EV(play) < EV(fold)");
  let allPlay = true; for (let i = 0; i < 1326; i++) if (!A.fold[i] && A.evPlay[i] < -1) allPlay = false; ok(allPlay, "every played hand has EV(play) >= EV(fold)");
  // threshold statement: Q-high or better always plays; J-high plays only with a kicker >= ?
  let qAlways = true; for (let i = 0; i < 1326; i++) { const e = T.evalHand(hands[i][0], hands[i][1]); if ((e.cat !== T.HC || e.hi >= 12) && A.fold[i]) qAlways = false; } ok(qAlways, "Queen-high or better never folds");
  const adv = T.advise(H(13, 0, 2, 1)); ok(adv.play, "K-2 plays"); ok(!T.advise(H(8, 0, 3, 1)).play, "8-3 folds");
  const pp = T.pairPlusAnalysis("classic"); near(pp.edge, 0.0196078, 1e-6, "Pair Plus edge 1.96%");
}

// ---- seeded shuffle ----
{ const d1 = T.newShuffledDeck(T.mkRng(7)), d2 = T.newShuffledDeck(T.mkRng(7)), d3 = T.newShuffledDeck(T.mkRng(8)); eq(d1.join(), d2.join(), "same seed same deck"); ok(d1.join() !== d3.join(), "different seed different deck"); eq(d1.slice().sort((a, b) => a - b).join(), T.freshDeck().join(), "a shuffle is a permutation"); }

// ---- duel state machine ----
{
  let s = T.duelNew([1000, 1000], 1, {}); eq(s.pot, 20, "antes posted"); eq(s.toAct, 0, "seat 1-button acts first");
  eq(T.duelOptions(s, 1).length, 0, "no options out of turn"); ok(T.duelOptions(s, 0).some((o) => o.t === "check"), "can check"); ok(!T.duelOptions(s, 0).some((o) => o.t === "fold"), "cannot fold for free");
  let threw = false; try { T.duelAct(s, 1, { t: "check" }); } catch (e) { threw = true; } ok(threw, "acting out of turn throws");
  const bet = T.duelOptions(s, 0).find((o) => o.t === "bet"); eq(bet.to, 20, "min bet is two antes");
  s = T.duelAct(s, 0, bet); eq(s.pot, 40, "bet in pot"); eq(s.toAct, 1, "turn passes"); const o1 = T.duelOptions(s, 1).map((o) => o.t); ok(o1.includes("fold") && o1.includes("call"), "facing a bet: fold/call");
  const st1 = s; s = T.duelAct(s, 1, { t: "call" }); eq(s.phase, "swap", "after the call comes the swap"); eq(s.toAct, 0, "swap starts with the player who did not act last"); eq(s.pot, 60, "pot 60");
  s = T.duelAct(s, 0, { t: "swap" }); eq(s.toAct, 1, "second swapper"); s = T.duelAct(s, 1, { t: "stand" }); eq(s.phase, "bet2", "round 2"); eq(s.toAct, 0, "round 2 starts with the first swapper (strict alternation)");
  s = T.duelAct(s, 0, { t: "check" }); s = T.duelAct(s, 1, { t: "check" }); ok(s.over && s.showdown, "check-check ends the hand");
  const res = T.duelSettle(s, [H(14, 0, 14, 1), H(3, 0, 9, 2)], "classic"); eq(res.winner, 0, "aces win"); eq(res.stacks[0] + res.stacks[1], 2000, "chips conserved"); eq(res.net[0], 30, "winner nets the other's contribution");
  let f = T.duelAct(T.duelAct(T.duelNew([1000, 1000], 0), 1, { t: "bet", to: 20 }), 0, { t: "fold" }); const fr = T.duelSettle(f, null, "classic"); eq(fr.winner, 1, "fold: bettor wins"); eq(fr.stacks[1], 1010, "folder loses only the ante");
  // all-in short stack
  let a = T.duelNew([100, 1000], 1); const allin = T.duelOptions(a, 0).filter((o) => o.t === "bet").pop(); eq(allin.to, 90, "bet capped at the short stack (after ante)"); a = T.duelAct(a, 0, allin); a = T.duelAct(a, 1, { t: "call" }); a = T.duelAct(a, 0, { t: "stand" }); a = T.duelAct(a, 1, { t: "stand" }); ok(a.over, "all-in runs out to showdown after the swap"); eq(a.pot, 200, "pot is 2x the short stack");
  const rs = T.duelSettle(a, [H(2, 0, 2, 1), H(3, 0, 3, 1)], "classic"); eq(rs.stacks[0] + rs.stacks[1], 1100, "chips conserved on all-in");
  const tie = T.duelSettle(a, [H(14, 0, 13, 1), H(14, 2, 13, 3)], "classic"); eq(tie.winner, -1, "tie"); eq(tie.stacks[0] + tie.stacks[1], 1100, "tie splits and conserves");
}
// ---- random self-play: every AI action is legal, chips are conserved, hands always finish ----
{
  const rngA = T.mkRng(2024); let hands_ = 0, total = 0;
  let stacks = [1000, 1000], button = 0, over = 0;
  for (let n = 0; n < 6000; n++) {
    if (stacks[0] < 20 || stacks[1] < 20) stacks = [1000, 1000];
    const deck = T.newShuffledDeck(rngA), hh = [[deck[0], deck[1]], [deck[2], deck[3]]], repl = [deck[4], deck[5]];
    let s = T.duelNew(stacks, button), guard = 0; const sw = [null, null];
    while (!s.over) {
      if (++guard > 40) { ok(false, "hand did not terminate"); break; }
      const seat = s.toAct, lv = ["easy", "medium", "hard"][(seat + n) % 3];
      const act = T.aiDecide({ state: s, seat, hand: hh[seat], level: lv, ruleset: "classic", rng: rngA, oppSwapped: s.swapped[1 - seat] });
      if (!act) { ok(false, "AI returned nothing"); break; }
      if (s.phase === "swap" && act.t === "swap") { ok(act.drop === 0 || act.drop === 1, "swap carries the card to drop"); hh[seat] = [hh[seat][1 - act.drop], repl[seat]]; }
      try { s = T.duelAct(s, seat, act); } catch (e) { ok(false, "illegal AI action " + JSON.stringify(act) + " " + e.message); break; }
    }
    const res = T.duelSettle(s, hh, "classic"); const tot = res.stacks[0] + res.stacks[1]; if (tot !== stacks[0] + stacks[1]) { ok(false, "chips not conserved"); break; }
    stacks = res.stacks; button = 1 - button; hands_++; total += s.pot;
  }
  eq(hands_, 6000, "6000 AI hands played to completion with legal actions and conserved chips");
}
console.log("tcp_core.test: " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
