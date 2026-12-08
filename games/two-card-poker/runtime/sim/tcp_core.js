/**
 * Two Card Poker - pure rules core (deterministic, no DOM, no network, no Date, no Math.random).
 * Works as a classic <script> (window.FFG.sim.TCP), as CommonJS (node tests/sims) and as an ES-module-friendly global.
 *
 *  cards     : id 0..51, rank = 2 + id % 13 (14 = Ace), suit = floor(id / 13)  (0 spades, 1 hearts, 2 diamonds, 3 clubs)
 *  hands     : exactly 2 cards. Categories (weakest -> strongest, "classic" ruleset = owner order):
 *              High card < Straight < Flush < Pair < Straight flush
 *              ("rarity" ruleset swaps Straight and Flush, because a 2-card straight (156 of 1326) is rarer than a flush (260)).
 *  dealer    : Ante + Play (Play = 1 x Ante) vs a dealer who qualifies with Queen-high or better, plus the Pair Plus side bet.
 *  duel      : heads-up chips game: ante, bet round, one-card swap, bet round, showdown (betting state machine + AI).
 *  mental    : see tcp_mental.js for the commutative-encryption dealing used online.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.TCP = api; }
  else if (root) { root.TCP = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---------- cards ----------
  const SUITS = ["spades", "hearts", "diamonds", "clubs"], SUIT_CH = ["S", "H", "D", "C"];
  const RANK_CH = { 2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "T", 11: "J", 12: "Q", 13: "K", 14: "A" };
  const RANK_NAME = { 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine", 10: "Ten", 11: "Jack", 12: "Queen", 13: "King", 14: "Ace" };
  const RANK_PLURAL = { 2: "Twos", 3: "Threes", 4: "Fours", 5: "Fives", 6: "Sixes", 7: "Sevens", 8: "Eights", 9: "Nines", 10: "Tens", 11: "Jacks", 12: "Queens", 13: "Kings", 14: "Aces" };
  const rankOf = (id) => 2 + (id % 13), suitOf = (id) => Math.floor(id / 13);
  const cardId = (rank, suit) => suit * 13 + (rank - 2);
  const cardName = (id) => RANK_NAME[rankOf(id)] + " of " + SUITS[suitOf(id)][0].toUpperCase() + SUITS[suitOf(id)].slice(1);
  const cardCode = (id) => RANK_CH[rankOf(id)] + SUIT_CH[suitOf(id)];

  // ---------- seeded RNG (mulberry32) + shuffle ----------
  function mkRng(seed) {
    let a = seed >>> 0;
    const f = function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    f.int = (n) => Math.floor(f() * n);
    return f;
  }
  function shuffle(arr, rng) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  const freshDeck = () => Array.from({ length: 52 }, (_, i) => i);
  const newShuffledDeck = (rng) => shuffle(freshDeck(), rng);

  // ---------- hand evaluation ----------
  const HC = 0, ST = 1, FL = 2, PR = 3, SF = 4;           // category ids (NOT strengths)
  const CAT_NAME = ["High Card", "Straight", "Flush", "Pair", "Straight Flush"];
  const STRENGTH = { classic: [0, 1, 2, 3, 4], rarity: [0, 2, 1, 3, 4] };   // category id -> strength
  const RULESETS = ["classic", "rarity"];

  function evalRaw(a, b) {
    const ra = rankOf(a), rb = rankOf(b), hi = Math.max(ra, rb), lo = Math.min(ra, rb), suited = suitOf(a) === suitOf(b);
    if (ra === rb) return { cat: PR, hi, lo, suited: false };
    const adj = hi - lo === 1 || (hi === 14 && lo === 2);
    const top = hi === 14 && lo === 2 ? 1 : hi;           // A-2 is the lowest straight
    if (adj && suited) return { cat: SF, hi: top, lo: 0, suited };
    if (adj) return { cat: ST, hi: top, lo: 0, suited };
    if (suited) return { cat: FL, hi, lo, suited };
    return { cat: HC, hi, lo, suited };
  }
  function evalHand(a, b, ruleset) {
    const r = evalRaw(a, b), st = STRENGTH[ruleset || "classic"][r.cat];
    r.strength = st; r.score = st * 10000 + r.hi * 100 + r.lo; r.name = handName(r);
    return r;
  }
  function handName(r) {
    switch (r.cat) {
      case PR: return "Pair of " + RANK_PLURAL[r.hi];
      case SF: return "Straight Flush, " + (r.hi === 1 ? "Ace-Two" : RANK_NAME[r.hi] + "-high");
      case ST: return "Straight, " + (r.hi === 1 ? "Ace-Two" : RANK_NAME[r.hi] + "-high");
      case FL: return "Flush, " + RANK_NAME[r.hi] + "-" + RANK_NAME[r.lo].toLowerCase();
      default: return RANK_NAME[r.hi] + "-" + RANK_NAME[r.lo].toLowerCase() + " high";
    }
  }
  const handScore = (h, ruleset) => evalHand(h[0], h[1], ruleset).score;
  function compareHands(h1, h2, ruleset) { const a = handScore(h1, ruleset), b = handScore(h2, ruleset); return a > b ? 1 : a < b ? -1 : 0; }
  function dealerQualifies(h, ruleset) { const e = evalHand(h[0], h[1], ruleset); return e.cat !== HC || e.hi >= 12; }   // Queen-high or better

  // all 1326 hands, indexed by (a<b) pair
  const ALL_HANDS = []; for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) ALL_HANDS.push([a, b]);
  const HAND_INDEX = new Int16Array(52 * 52).fill(-1); ALL_HANDS.forEach((h, i) => { HAND_INDEX[h[0] * 52 + h[1]] = i; HAND_INDEX[h[1] * 52 + h[0]] = i; });
  const handIdx = (a, b) => HAND_INDEX[a * 52 + b];

  // ---------- tables (cached per ruleset) ----------
  const _cache = {};
  function scoreTable(ruleset) { const k = "s" + ruleset; if (_cache[k]) return _cache[k]; const t = new Int32Array(1326); ALL_HANDS.forEach((h, i) => { t[i] = handScore(h, ruleset); }); return (_cache[k] = t); }

  /** category counts / probabilities over all 1326 two-card hands */
  function oddsTable(ruleset) {
    const counts = [0, 0, 0, 0, 0]; ALL_HANDS.forEach((h) => { counts[evalRaw(h[0], h[1]).cat]++; });
    const order = [SF, PR, FL, ST, HC].sort((x, y) => STRENGTH[ruleset || "classic"][y] - STRENGTH[ruleset || "classic"][x]);
    return order.map((c) => ({ cat: c, name: CAT_NAME[c], count: counts[c], prob: counts[c] / 1326, oneIn: counts[c] ? 1326 / counts[c] : Infinity }));
  }

  // ---------- Dealer table: payouts ----------
  const ANTE_BONUS = { [PR]: 1 };                                 // extra profit per Ante paid whenever you PLAY with this category (even if the dealer beats you)
  const PAIR_PLUS = { [SF]: 5, [PR]: 3, [FL]: 1, [ST]: 0 };       // profit per unit bet; 0 = push (bet returned); High card loses
  /** one dealer round. ante/play/pp are chip amounts; play = 0 when folded. Returns the player's net chip change. */
  function resolveDealer(player, dealer, bets, ruleset) {
    const ante = bets.ante || 0, play = bets.play || 0, pp = bets.pp || 0, folded = !(play > 0);
    const pe = evalHand(player[0], player[1], ruleset), de = evalHand(dealer[0], dealer[1], ruleset), q = dealerQualifies(dealer, ruleset);
    let main = 0, outcome;
    if (folded) { main = -ante; outcome = "fold"; }
    else if (!q) { main = ante; outcome = "dnq"; }
    else if (pe.score > de.score) { main = ante + play; outcome = "win"; }
    else if (pe.score < de.score) { main = -ante - play; outcome = "lose"; }
    else { main = 0; outcome = "tie"; }
    let bonus = 0; if (!folded && ANTE_BONUS[pe.cat]) { bonus = ante * ANTE_BONUS[pe.cat]; main += bonus; }
    let side = 0, sideOutcome = pp ? "lose" : null;
    if (pp) { const pay = PAIR_PLUS[pe.cat]; if (pay === undefined) side = -pp; else if (pe.cat === HC) side = -pp; else { side = pp * pay; sideOutcome = pay ? "win" : "push"; } }
    return { main, bonus, side, net: main + side, outcome, sideOutcome, player: pe, dealer: de, dealerQualified: q };
  }

  /** exact EV (in antes) of Play and Fold for every player hand, and the house edge under optimal play / always-play / never-fold. */
  function dealerAnalysis(ruleset) {
    const key = "d" + (ruleset || "classic"); if (_cache[key]) return _cache[key];
    const S = scoreTable(ruleset), Q = new Uint8Array(1326);
    ALL_HANDS.forEach((h, i) => { Q[i] = dealerQualifies(h, ruleset) ? 1 : 0; });
    const evPlay = new Float64Array(1326), pWin = new Float64Array(1326), pLose = new Float64Array(1326), pTie = new Float64Array(1326), pNq = new Float64Array(1326);
    for (let i = 0; i < 1326; i++) {
      const [a, b] = ALL_HANDS[i]; let w = 0, l = 0, t = 0, nq = 0, n = 0;
      for (let j = 0; j < 1326; j++) {
        const [c, d] = ALL_HANDS[j]; if (c === a || c === b || d === a || d === b) continue; n++;
        if (!Q[j]) { nq++; continue; }
        if (S[i] > S[j]) w++; else if (S[i] < S[j]) l++; else t++;
      }
      pWin[i] = w / n; pLose[i] = l / n; pTie[i] = t / n; pNq[i] = nq / n;
      evPlay[i] = nq / n * 1 + (w / n) * 2 - (l / n) * 2 + (ANTE_BONUS[evalRaw(a, b).cat] || 0);   // in antes; Play bet = 1 ante
    }
    let optimal = 0, alwaysPlay = 0, folds = 0; const fold = new Uint8Array(1326);
    for (let i = 0; i < 1326; i++) { optimal += Math.max(evPlay[i], -1); alwaysPlay += evPlay[i]; if (evPlay[i] < -1) { fold[i] = 1; folds++; } }
    // Fold/Play classes: the weakest hand classes that should fold
    const foldClasses = []; const seen = {};
    for (let i = 0; i < 1326; i++) { if (!fold[i]) continue; const r = evalRaw(ALL_HANDS[i][0], ALL_HANDS[i][1]); const k = r.hi + "-" + r.lo + (r.suited ? "s" : "o"); if (!seen[k]) { seen[k] = 1; foldClasses.push({ hi: r.hi, lo: r.lo, suited: r.suited, cat: r.cat }); } }
    // average amount wagered under optimal play (ante + play when playing)
    let wagered = 0; for (let i = 0; i < 1326; i++) wagered += fold[i] ? 1 : 2;
    const res = { evPlay, evFold: -1, fold, folds, pWin, pLose, pTie, pNq, foldClasses, edgePerAnte: -optimal / 1326, edgeAlwaysPlay: -alwaysPlay / 1326, edgePerWagered: -(optimal / 1326) / (wagered / 1326), avgWagered: wagered / 1326, dealerQualifyProb: 0 };
    let nq = 0; for (let j = 0; j < 1326; j++) nq += Q[j]; res.dealerQualifyProb = nq / 1326;
    return (_cache[key] = res);
  }
  /** best decision for a given hand: {play:boolean, evPlay, evFold, ...} (EV in antes) */
  function advise(h, ruleset) {
    const A = dealerAnalysis(ruleset), i = handIdx(h[0], h[1]);
    return { play: A.evPlay[i] >= -1, evPlay: A.evPlay[i], evFold: -1, pWin: A.pWin[i], pLose: A.pLose[i], pTie: A.pTie[i], pDealerNoQualify: A.pNq[i] };
  }
  /** Pair Plus: exact EV per unit bet and probability table */
  function pairPlusAnalysis(ruleset) {
    const counts = [0, 0, 0, 0, 0]; ALL_HANDS.forEach((h) => { counts[evalRaw(h[0], h[1]).cat]++; });
    let ev = 0; const rows = [SF, PR, FL, ST, HC].map((c) => { const pay = c === HC ? -1 : PAIR_PLUS[c]; ev += counts[c] * pay; return { cat: c, name: CAT_NAME[c], count: counts[c], pay, prob: counts[c] / 1326 }; });
    return { rows, edge: -ev / 1326 };
  }

  // ---------- Duel: heads-up betting state machine ----------
  const DUEL_DEFAULT = { stack: 1000, ante: 10, maxRaises: 3 };
  const other = (s) => 1 - s;
  function cloneDuel(s) { return JSON.parse(JSON.stringify(s)); }
  /** start a hand. stacks = [s0, s1]; button = seat that acts SECOND in round 1 (seat 1-button acts first). */
  function duelNew(stacks, button, cfg) {
    const c = Object.assign({}, DUEL_DEFAULT, cfg || {}), st = stacks.slice(), contrib = [0, 0];
    for (let i = 0; i < 2; i++) { const a = Math.min(c.ante, st[i]); st[i] -= a; contrib[i] = a; }
    const s = { cfg: c, stacks: st, contrib, bets: [0, 0], pot: contrib[0] + contrib[1], button, phase: "bet1", toAct: other(button), acted: [false, false], raises: 0, lastRaise: c.ante * 2, swapped: [null, null], lastActor: null, folded: null, log: [], over: false, showdown: false };
    // if someone is already all-in from the ante, skip straight to swap
    if (st[0] === 0 || st[1] === 0) { s.phase = "swap"; s.toAct = other(button); s.swapOrder = [s.toAct, other(s.toAct)]; }
    return s;
  }
  const toCall = (s, seat) => Math.max(0, s.bets[other(seat)] - s.bets[seat]);
  function effectiveMax(s, seat) { return Math.min(s.bets[seat] + s.stacks[seat], s.bets[other(seat)] + s.stacks[other(seat)]); }
  /** legal actions for seat: [{t:'fold'|'check'|'call'|'bet'|'swap'|'stand', to?, label}] */
  function duelOptions(s, seat) {
    if (s.over || s.toAct !== seat) return [];
    if (s.phase === "swap") return [{ t: "swap", label: "Swap one card" }, { t: "stand", label: "Stand pat" }];
    const out = [], need = toCall(s, seat), maxTo = effectiveMax(s, seat);
    if (need > 0) { out.push({ t: "fold", label: "Fold" }); out.push({ t: "call", to: Math.min(s.bets[seat] + need, s.bets[seat] + s.stacks[seat]), label: need >= s.stacks[seat] ? "Call all-in" : "Call" }); }
    else out.push({ t: "check", label: "Check" });
    if (s.raises < s.cfg.maxRaises && s.stacks[seat] > need && maxTo > s.bets[other(seat)]) {
      const ob = s.bets[other(seat)], minTo = Math.min(maxTo, ob + (need > 0 ? s.lastRaise : s.cfg.ante * 2)), potAfterCall = s.pot + need;
      const cand = [minTo, ob + Math.round(potAfterCall / 2), ob + potAfterCall, maxTo], seen = {}, allIn = s.bets[seat] + s.stacks[seat];
      cand.map((x) => Math.max(minTo, Math.min(maxTo, x))).sort((a, b) => a - b).forEach((to) => {
        if (seen[to]) return; seen[to] = 1;
        out.push({ t: "bet", to, label: to === allIn ? "All-in" : (need > 0 ? "Raise to " : "Bet ") + to });
      });
    }
    return out;
  }
  function endRound(s) {
    s.acted = [false, false]; s.raises = 0; s.lastRaise = s.cfg.ante * 2;
    s.bets = [0, 0];
    if (s.phase === "bet1") { s.phase = "swap"; s.toAct = other(s.lastActor == null ? other(s.button) : s.lastActor); s.swapOrder = [s.toAct, other(s.toAct)]; }
    else { s.phase = "done"; s.showdown = true; s.over = true; s.toAct = -1; }
  }
  /** apply an action; returns a NEW state. Throws on an illegal action. */
  function duelAct(state, seat, act) {
    const s = cloneDuel(state);
    if (s.over) throw new Error("hand is over");
    if (s.toAct !== seat) throw new Error("not your turn");
    const t = act.t;
    if (s.phase === "swap") {
      if (t !== "swap" && t !== "stand") throw new Error("swap or stand");
      s.swapped[seat] = t === "swap"; s.lastActor = seat; s.log.push({ seat, t });
      if (s.swapped[0] !== null && s.swapped[1] !== null) {
        // round 2 betting (skipped if someone is all-in)
        s.phase = "bet2"; s.toAct = other(seat); s.acted = [false, false]; s.bets = [0, 0]; s.raises = 0;
        if (s.stacks[0] === 0 || s.stacks[1] === 0) { s.phase = "done"; s.showdown = true; s.over = true; s.toAct = -1; }
      } else s.toAct = other(seat);
      return s;
    }
    const opts = duelOptions(s, seat), need = toCall(s, seat);
    if (t === "fold") { if (need <= 0) throw new Error("cannot fold when free to check"); s.folded = seat; s.over = true; s.toAct = -1; s.log.push({ seat, t }); s.lastActor = seat; return s; }
    if (t === "check") { if (need > 0) throw new Error("must call or fold"); s.acted[seat] = true; s.log.push({ seat, t }); s.lastActor = seat; if (s.acted[0] && s.acted[1]) endRound(s); else s.toAct = other(seat); return s; }
    if (t === "call") {
      if (need <= 0) throw new Error("nothing to call");
      const pay = Math.min(need, s.stacks[seat]); s.stacks[seat] -= pay; s.bets[seat] += pay; s.contrib[seat] += pay; s.pot += pay; s.acted[seat] = true; s.log.push({ seat, t, amt: pay }); s.lastActor = seat; endRound(s); return s;
    }
    if (t === "bet") {
      const ok = opts.find((o) => o.t === "bet" && o.to === act.to); if (!ok) throw new Error("illegal bet size " + act.to);
      const add = act.to - s.bets[seat]; s.lastRaise = Math.max(s.cfg.ante * 2, act.to - s.bets[other(seat)]);
      s.stacks[seat] -= add; s.bets[seat] += add; s.contrib[seat] += add; s.pot += add; s.raises++; s.acted[seat] = true; s.acted[other(seat)] = false; s.log.push({ seat, t, to: act.to }); s.lastActor = seat; s.toAct = other(seat);
      // opponent cannot respond with more if they are all-in: they can only call/fold, which duelOptions handles via stacks
      return s;
    }
    throw new Error("unknown action " + t);
  }
  /** settle a finished hand. hands = [[a,b],[c,d]] for showdown (ignored for folds). returns {stacks, winner:-1 tie|0|1, pot, reason} */
  function duelSettle(s, hands, ruleset) {
    if (!s.over) throw new Error("hand not over");
    const stacks = s.stacks.slice(); let winner, reason;
    if (s.folded != null) { winner = other(s.folded); stacks[winner] += s.pot; reason = "fold"; }
    else {
      const c = compareHands(hands[0], hands[1], ruleset);
      if (c === 0) { winner = -1; const half = Math.floor(s.pot / 2); stacks[0] += half; stacks[1] += s.pot - half; reason = "tie"; }
      else { winner = c > 0 ? 0 : 1; stacks[winner] += s.pot; reason = "showdown"; }
    }
    return { stacks, winner, pot: s.pot, reason, net: [stacks[0] - (s.stacks[0] + s.contrib[0]), stacks[1] - (s.stacks[1] + s.contrib[1])] };
  }

  // ---------- Duel AI ----------
  let _eq = null;
  function eqTables(ruleset) {
    const key = "e" + ruleset; if (_cache[key]) return _cache[key];
    const S = scoreTable(ruleset), M = new Int8Array(1326 * 1326);
    for (let i = 0; i < 1326; i++) {
      const [a, b] = ALL_HANDS[i];
      for (let j = 0; j < 1326; j++) { const [c, d] = ALL_HANDS[j]; M[i * 1326 + j] = (c === a || c === b || d === a || d === b) ? 2 : (S[i] > S[j] ? 1 : S[i] < S[j] ? -1 : 0); }
    }
    const eq = new Float64Array(1326);
    for (let i = 0; i < 1326; i++) { let s = 0, n = 0; for (let j = 0; j < 1326; j++) { const m = M[i * 1326 + j]; if (m === 2) continue; n++; s += m === 1 ? 1 : m === 0 ? 0.5 : 0; } eq[i] = s / n; }
    const ranked = Array.from({ length: 1326 }, (_, i) => i).sort((x, y) => eq[y] - eq[x]);   // strongest first
    return (_cache[key] = { M, eq, ranked });
  }
  /** equity of hand i against the strongest `q` fraction of opponent hands (q = 1 -> uniform random) */
  function equityVsTop(i, q, ruleset) {
    const T = eqTables(ruleset), lim = Math.max(30, Math.round(q * 1326)); let s = 0, n = 0;
    for (let k = 0; k < lim; k++) { const j = T.ranked[k], m = T.M[i * 1326 + j]; if (m === 2) continue; n++; s += m === 1 ? 1 : m === 0 ? 0.5 : 0; }
    return n ? s / n : 0.5;
  }
  const AI_LEVELS = {
    easy:   { name: "Easy",   defend: 0.35, margin: 0.0,  bluff: 0.04, noise: 0.14, narrow: 0.0, swapEps: 0.02, valueBet: 0.62 },
    medium: { name: "Medium", defend: 0.5, margin: 0.03, bluff: 0.08, noise: 0.06, narrow: 0.5, swapEps: 0.004, valueBet: 0.58 },
    hard:   { name: "Hard",   defend: 0.6, margin: 0.05, bluff: 0.12, noise: 0.02, narrow: 1.0, swapEps: 0.0, valueBet: 0.56 },
  };
  /** AI swap choice: returns {swap:boolean, drop:0|1}. Evaluates the exact average equity over the 50 unseen cards. */
  function aiSwap(hand, level, ruleset, rng) {
    const L = AI_LEVELS[level] || AI_LEVELS.medium, T = eqTables(ruleset), cur = T.eq[handIdx(hand[0], hand[1])];
    let best = { v: cur, drop: -1 };
    for (let drop = 0; drop < 2; drop++) {
      const keep = hand[1 - drop]; let s = 0, n = 0;
      for (let c = 0; c < 52; c++) { if (c === hand[0] || c === hand[1]) continue; s += T.eq[handIdx(keep, c)]; n++; }
      const v = s / n + (L.noise ? (rng() - 0.5) * L.noise : 0); if (v > best.v + L.swapEps) best = { v, drop };
    }
    return best.drop < 0 ? { swap: false, drop: -1 } : { swap: true, drop: best.drop };
  }
  /** AI betting decision. ctx = {state, seat, hand, level, ruleset, rng, oppSwapped}. returns an option object from duelOptions. */
  function aiDecide(ctx) {
    const { state: s, seat, hand, level, ruleset, rng } = ctx, L = AI_LEVELS[level] || AI_LEVELS.medium, opts = duelOptions(s, seat);
    if (!opts.length) return null;
    if (s.phase === "swap") { const w = aiSwap(hand, level, ruleset, rng), o = opts.find((x) => x.t === (w.swap ? "swap" : "stand")); return w.swap ? Object.assign({}, o, { drop: w.drop }) : o; }
    const i = handIdx(hand[0], hand[1]), need = toCall(s, seat), potNow = s.pot;
    const frac = need > 0 ? need / Math.max(1, potNow - need) : 0;          // how big the bet in front of us is, relative to the pot before it
    let q = 1;
    if (need > 0) q = Math.max(0.42, 0.9 - 0.3 * frac * L.narrow - 0.05 * s.raises * L.narrow);
    if (s.phase === "bet2" && ctx.oppSwapped === false) q = Math.max(0.35, q - 0.1 * L.narrow); // stood pat: probably strong
    if (s.phase === "bet2" && ctx.oppSwapped === true) q = Math.min(1, q + 0.1 * L.narrow);
    let e = equityVsTop(i, q, ruleset) + (L.noise ? (rng() - 0.5) * L.noise : 0);
    const call = opts.find((o) => o.t === "call"), check = opts.find((o) => o.t === "check"), fold = opts.find((o) => o.t === "fold"), bets = opts.filter((o) => o.t === "bet");
    const pick = (frac2) => { if (!bets.length) return null; const target = s.bets[1 - seat] + (potNow + need) * frac2; return bets.reduce((b, o) => (Math.abs(o.to - target) < Math.abs(b.to - target) ? o : b), bets[0]); };
    if (need > 0) {
      const odds = need / (potNow + need);
      if (e > 0.82 && bets.length && rng() < 0.7) return pick(e > 0.92 ? 1.0 : 0.6);
      if (e > odds + L.margin) return call;
      if (bets.length && rng() < L.bluff * 0.4 * L.narrow && e < 0.4) return pick(0.75);   // rare bluff-raise
      if (e > 0.3 && call && rng() < L.defend / (1 + frac)) return call;             // minimum-defence: never fold so often that a bluff always works
      return fold;
    }
    if (e > L.valueBet + (s.phase === "bet2" ? 0.0 : 0.02) && bets.length) { if (rng() < 0.82) return pick(e > 0.85 ? 0.9 : e > 0.7 ? 0.55 : 0.35); return check; }
    if (e < 0.4 && bets.length && rng() < L.bluff) return pick(0.55);                      // bluff
    return check;
  }

  /** a reasonable timeout move for a human who ran out the clock: check if free, otherwise fold; stand pat on swap */
  function safeMove(s, seat) { const o = duelOptions(s, seat); return o.find((x) => x.t === "check") || o.find((x) => x.t === "stand") || o.find((x) => x.t === "fold") || o[0]; }

  return {
    SUITS, SUIT_CH, RANK_CH, RANK_NAME, RANK_PLURAL, CAT_NAME, HC, ST, FL, PR, SF, STRENGTH, RULESETS, PAIR_PLUS, ANTE_BONUS, DUEL_DEFAULT, AI_LEVELS, ALL_HANDS,
    rankOf, suitOf, cardId, cardName, cardCode, mkRng, shuffle, freshDeck, newShuffledDeck,
    evalHand, handName, handScore, compareHands, dealerQualifies, handIdx, oddsTable,
    resolveDealer, dealerAnalysis, advise, pairPlusAnalysis,
    duelNew, duelOptions, duelAct, duelSettle, toCall, safeMove, eqTables, equityVsTop, aiSwap, aiDecide,
  };
});
