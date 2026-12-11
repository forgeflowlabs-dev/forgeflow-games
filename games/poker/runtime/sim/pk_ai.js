/**
 * Poker - AI opponents (pure; every random choice goes through the injected rng so sims are reproducible).
 * window.FFG.sim.PKAI | CommonJS.
 *
 * An opponent = a PERSONALITY (how it likes to play: tight / loose x passive / aggressive) x a SKILL level (how well it reads the spot).
 * Decision inputs: preflop hand-strength chart (percentile of the 169 starting hands), position, stack depth in big blinds, pot odds,
 * Monte-Carlo equity against opponent ranges that are narrowed by what they did, draw detection (outs), bluff / semi-bluff
 * frequencies per personality, bet-size variety, short-stack push/fold, and (hard) simple opponent modelling.
 *
 *   PKAI.decide({hand, seat, hole, profile:{personality, level}, rng, samples, stats}) -> {t, to?}
 *   PKAI.advise(hand, seat, hole, rng)   -> learner helper: strength label, equity, pot odds, outs, plain-English suggestion
 */
(function (root, factory) {
  const isNode = typeof module === "object" && module.exports;
  const api = factory(isNode ? require("./pk_eval.js") : (typeof window !== "undefined" ? window.FFG.sim.PKEval : root.PKEval));
  if (isNode) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKAI = api; }
  else if (root) { root.PKAI = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function (E) {
  "use strict";

  // ---------- preflop chart: the 169 starting hands ranked (Chen score, ties by high card) -> percentile of all 1326 combos ----------
  const CLASS_PCT = new Float32Array(52 * 52), CLASS_CHEN = new Float32Array(52 * 52);
  function chen(r1, r2, suited) {
    const hi = Math.max(r1, r2), lo = Math.min(r1, r2), pts = (r) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r === 10 ? 5 : r / 2);
    let s = pts(hi);
    if (hi === lo) return Math.max(5, s * 2);
    if (suited) s += 2;
    const gap = hi - lo - 1; s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
    if (gap <= 1 && hi < 12) s += 1;
    return Math.ceil(s * 2) / 2 + (suited ? 0.2 : 0) + lo * 0.01 + hi * 0.001;       // small deterministic tie-break toward connected / higher hands
  }
  (function build() {
    const classes = [];   // {hi,lo,suited,n,score}
    for (let hi = 2; hi <= 14; hi++) for (let lo = 2; lo <= hi; lo++) { if (hi === lo) classes.push({ hi, lo, suited: false, n: 6, score: chen(hi, lo, false) }); else { classes.push({ hi, lo, suited: true, n: 4, score: chen(hi, lo, true) }); classes.push({ hi, lo, suited: false, n: 12, score: chen(hi, lo, false) }); } }
    classes.sort((a, b) => b.score - a.score || b.hi - a.hi || b.lo - a.lo);
    let cum = 0; const pct = new Map();
    for (const c of classes) { pct.set(c.hi + "-" + c.lo + (c.suited ? "s" : "o"), (cum + c.n / 2) / 1326); c.pct = (cum + c.n / 2) / 1326; cum += c.n; }
    for (let a = 0; a < 52; a++) for (let b = 0; b < 52; b++) { if (a === b) continue; const ra = E.rankOf(a), rb = E.rankOf(b), su = E.suitOf(a) === E.suitOf(b); const hi = Math.max(ra, rb), lo = Math.min(ra, rb); const k = hi + "-" + lo + (hi === lo ? "o" : su ? "s" : "o"); CLASS_PCT[a * 52 + b] = pct.get(k); CLASS_CHEN[a * 52 + b] = classes.find((c) => c.hi === hi && c.lo === lo && c.suited === (hi !== lo && su)).score; }
    build.classes = classes;
  })();
  const startPct = (a, b) => CLASS_PCT[a * 52 + b];
  /** "AKs" / "QJo" / "TT" label for a hole hand */
  function handLabel(a, b) { const ra = E.rankOf(a), rb = E.rankOf(b), hi = Math.max(ra, rb), lo = Math.min(ra, rb), ch = E.RANK_CH; return ch[hi] + ch[lo] + (hi === lo ? "" : E.suitOf(a) === E.suitOf(b) ? "s" : "o"); }

  // ---------- personalities ----------
  // open: percent of hands raised first-in by position group; limp: chance to limp a hand in the limp band (limpTo percentile);
  // callOpen: percentile called vs one raise; threeBet / fourBet: percentile re-raised; bluff3: chance to 3-bet-bluff a hand in the band (threeBet..bluff3Band)
  // aggr: chance to bet/raise when the hand is worth it; valueThr: equity wanted to bet for value; callMargin: extra equity over pot odds needed to call (negative = loose)
  // bluff / semi: bluff and semi-bluff frequency; cbet: continuation bet frequency; slow: slow-play chance; sizes: bet sizes as fractions of the pot; openSize: raise size in big blinds
  const PERSONALITIES = {
    rock:    { name: "The Rock",        tag: "Tight and passive",     blurb: "Waits for premium hands. When the Rock bets big, believe it.",       open: { early: 0.06, middle: 0.08, late: 0.15, blind: 0.10 }, limp: 0.0, limpTo: 0, callOpen: 0.07, threeBet: 0.025, fourBet: 0.012, bluff3: 0, bluff3Band: 0, aggr: 0.40, valueThr: 0.68, callMargin: 0.07, bluff: 0.02, semi: 0.15, cbet: 0.45, slow: 0.20, defend: 0.05, sizes: [0.5, 0.66, 1.0], openSize: 3.0, icon: "rock" },
    maniac:  { name: "The Maniac",      tag: "Loose and aggressive",  blurb: "Raises everything and never slows down. Let it bluff into you.",     open: { early: 0.40, middle: 0.48, late: 0.62, blind: 0.55 }, limp: 0.03, limpTo: 0.7, callOpen: 0.45, threeBet: 0.22, fourBet: 0.09, bluff3: 0.35, bluff3Band: 0.55, aggr: 0.92, valueThr: 0.42, callMargin: -0.04, bluff: 0.50, semi: 0.90, cbet: 0.90, slow: 0.02, defend: 0.5, sizes: [0.75, 1.0, 1.5, 2.5], openSize: 4.0, icon: "maniac" },
    station: { name: "Calling Station", tag: "Loose and passive",     blurb: "Calls with almost anything and rarely raises. Value bet, never bluff.", open: { early: 0.16, middle: 0.22, late: 0.32, blind: 0.30 }, limp: 0.55, limpTo: 0.45, callOpen: 0.42, threeBet: 0.03, fourBet: 0.02, bluff3: 0, bluff3Band: 0, aggr: 0.14, valueThr: 0.74, callMargin: -0.11, bluff: 0.02, semi: 0.10, cbet: 0.25, slow: 0.05, defend: 0.85, sizes: [0.33, 0.5], openSize: 2.5, icon: "station", openRaiseProb: 0.30 },
    tag:     { name: "Tight-Aggressive", tag: "Tight and aggressive", blurb: "A solid regular: fewer hands, played hard, with good position play.", open: { early: 0.12, middle: 0.16, late: 0.29, blind: 0.30 }, limp: 0.0, limpTo: 0, callOpen: 0.13, threeBet: 0.055, fourBet: 0.028, bluff3: 0.20, bluff3Band: 0.11, aggr: 0.72, valueThr: 0.58, callMargin: 0.02, bluff: 0.16, semi: 0.62, cbet: 0.72, slow: 0.08, defend: 0.35, sizes: [0.33, 0.5, 0.66, 1.0], openSize: 2.5, icon: "tag" },
    lag:     { name: "Loose-Aggressive", tag: "Loose and aggressive", blurb: "Plays lots of hands and puts on pressure with position.",              open: { early: 0.20, middle: 0.27, late: 0.44, blind: 0.42 }, limp: 0.0, limpTo: 0, callOpen: 0.24, threeBet: 0.10, fourBet: 0.05, bluff3: 0.30, bluff3Band: 0.20, aggr: 0.80, valueThr: 0.52, callMargin: 0.0, bluff: 0.30, semi: 0.78, cbet: 0.80, slow: 0.05, defend: 0.45, sizes: [0.5, 0.66, 1.0, 1.25], openSize: 3.0, icon: "lag" },
    bluffer: { name: "The Bluffer",     tag: "Tricky and fearless",   blurb: "Fires big with nothing. Fights back and it often folds.",              open: { early: 0.16, middle: 0.22, late: 0.36, blind: 0.34 }, limp: 0.0, limpTo: 0, callOpen: 0.20, threeBet: 0.08, fourBet: 0.04, bluff3: 0.38, bluff3Band: 0.26, aggr: 0.64, valueThr: 0.62, callMargin: 0.05, bluff: 0.52, semi: 0.72, cbet: 0.80, slow: 0.10, defend: 0.2, sizes: [0.75, 1.2, 1.8], openSize: 3.0, icon: "bluffer", bluffRaise: 0.18 },
    shark:   { name: "The Shark",       tag: "Balanced and adaptive", blurb: "Mixes value and bluffs, studies how you play, punishes leaks.",       open: { early: 0.14, middle: 0.19, late: 0.34, blind: 0.34 }, limp: 0.0, limpTo: 0, callOpen: 0.16, threeBet: 0.07, fourBet: 0.035, bluff3: 0.25, bluff3Band: 0.15, aggr: 0.74, valueThr: 0.56, callMargin: 0.01, bluff: 0.24, semi: 0.70, cbet: 0.74, slow: 0.07, defend: 0.40, sizes: [0.33, 0.5, 0.66, 1.0, 1.4], openSize: 2.5, icon: "shark", adaptive: true },
  };
  const LEVELS = {
    easy:   { name: "Easy",   noise: 0.14, samples: 60,  oddsUse: 0.72, posAware: 0.35, adapt: false, narrow: 0.5, silly: 0.07, pushScale: 0.8 },
    medium: { name: "Medium", noise: 0.065, samples: 150, oddsUse: 0.93, posAware: 0.8,  adapt: false, narrow: 0.85, silly: 0.02, pushScale: 1.0 },
    hard:   { name: "Hard",   noise: 0.02, samples: 320, oddsUse: 1.0,  posAware: 1.0,  adapt: true,  narrow: 1.0, silly: 0.0,  pushScale: 1.1 },
  };
  /** which personalities sit at the table for each skill level (cycled with the rng) */
  const TABLE_MIX = { easy: ["station", "maniac", "rock", "station", "tag", "bluffer", "maniac", "rock", "station"], medium: ["tag", "lag", "station", "rock", "maniac", "bluffer", "tag", "lag", "station"], hard: ["tag", "lag", "shark", "bluffer", "rock", "tag", "shark", "lag", "maniac"] };

  // ---------- opponent stats (Observer): VPIP / PFR / aggression / fold-to-bet, fed hand by hand ----------
  class Observer {
    constructor() { this.s = new Map(); }
    get(id) { let o = this.s.get(id); if (!o) { o = { hands: 0, vpip: 0, pfr: 0, bets: 0, calls: 0, foldsToBet: 0, facedBet: 0, sawShowdown: 0 }; this.s.set(id, o); } return o; }
    /** feed a finished hand (a settled Hand) */
    record(h) {
      for (const p of h.P) { this.get(p.id).hands++; }
      const vp = new Set(), pf = new Set(); const faced = new Map();
      for (const l of h.log) {
        const id = h.P[l.seat].id;
        if (l.street === "preflop") { if (l.t === "call" || l.t === "raise" || l.t === "bet") vp.add(id); if (l.t === "raise" || l.t === "bet") pf.add(id); }
        else { if (l.t === "bet" || l.t === "raise") this.get(id).bets++; else if (l.t === "call") this.get(id).calls++; }
      }
      // fold to bet: a fold on a street where a bet/raise was in front of the folder
      const open = {}; for (const l of h.log) { if (l.street === "preflop" && (l.t === "sb" || l.t === "bb")) continue; if (l.t === "bet" || l.t === "raise") open[l.street] = true; if (l.t === "fold" && open[l.street] && l.street !== "preflop") { const o = this.get(h.P[l.seat].id); o.foldsToBet++; } if ((l.t === "fold" || l.t === "call") && open[l.street] && l.street !== "preflop") this.get(h.P[l.seat].id).facedBet++; }
      vp.forEach((id) => { this.get(id).vpip++; }); pf.forEach((id) => { this.get(id).pfr++; });
      if (h.showdown) h.live().forEach((p) => { this.get(p.id).sawShowdown++; });
    }
    vpip(id) { const o = this.s.get(id); return o && o.hands >= 8 ? o.vpip / o.hands : null; }
    pfr(id) { const o = this.s.get(id); return o && o.hands >= 8 ? o.pfr / o.hands : null; }
    foldToBet(id) { const o = this.s.get(id); return o && o.facedBet >= 6 ? o.foldsToBet / o.facedBet : null; }
    agg(id) { const o = this.s.get(id); return o && o.calls + o.bets >= 8 ? o.bets / Math.max(1, o.calls) : null; }
  }

  // ---------- equity (Monte Carlo) ----------
  const _rem = new Int8Array(52), _board = new Array(5), _tmp7 = new Array(7);
  /**
   * equity of `hole` against `opps` random opponents whose starting hands are limited to the top `widths[i]` fraction of starting hands.
   * returns win-share in 0..1 (ties split).
   */
  function equity(hole, board, widths, samples, rng) {
    const nOpp = widths.length; if (!nOpp) return 1;
    let m = 0; const dead = new Uint8Array(52); hole.forEach((c) => { dead[c] = 1; }); board.forEach((c) => { dead[c] = 1; });
    for (let c = 0; c < 52; c++) if (!dead[c]) _rem[m++] = c;
    const need = 5 - board.length; let share = 0, done = 0; const oppScore = new Array(nOpp);
    for (let it = 0; it < samples; it++) {
      let pos = 0;   // [0,pos) already drawn this sample
      const swap = (i, j) => { const t = _rem[i]; _rem[i] = _rem[j]; _rem[j] = t; };
      const oppHole = [];
      let ok = true;
      for (let o = 0; o < nOpp; o++) {
        let tries = 0, a, b;
        for (;;) {
          const i = pos + ((rng() * (m - pos)) | 0); swap(pos, i); const j = pos + 1 + ((rng() * (m - pos - 1)) | 0); swap(pos + 1, j);
          a = _rem[pos]; b = _rem[pos + 1];
          if (widths[o] >= 1 || startPct(a, b) <= widths[o] || ++tries > 14) break;
        }
        oppHole.push(a, b); pos += 2;
      }
      for (let k = 0; k < need; k++) { const i = pos + ((rng() * (m - pos)) | 0); swap(pos, i); pos++; }
      const bd = board.slice(); for (let k = 0; k < need; k++) bd.push(_rem[2 * nOpp + k]);
      const hs = E.scoreN(hole.concat(bd)); let beaten = 1, tied = 1;
      for (let o = 0; o < nOpp; o++) { const s = E.scoreN([oppHole[2 * o], oppHole[2 * o + 1]].concat(bd)); if (s > hs) { beaten = 0; tied = 0; break; } if (s === hs) tied++; }
      share += beaten ? 1 / tied : 0; done++;
    }
    return share / done;
  }
  /** cards that would lift the hand into a straight / flush (or better) from something weaker. returns {outs, flush, straight} */
  function countOuts(hole, board) {
    if (board.length < 3 || board.length > 4) return { outs: 0, flush: false, straight: false };
    const have = hole.concat(board), s0 = E.scoreN(have), c0 = E.catOf(s0), b0 = E.catOf(E.scoreN(board.length >= 5 ? board : board.concat(board.length === 3 ? [] : []))); let outs = 0, fl = 0, st = 0;
    const used = new Set(have);
    for (let c = 0; c < 52; c++) {
      if (used.has(c)) continue; const s1 = E.scoreN(have.concat([c])), c1 = E.catOf(s1);
      if (c1 >= 4 && c1 > c0 && c1 > E.catOf(E.scoreN(board.concat([c])) )) { outs++; if (c1 === 5 || c1 === 8) fl++; else st++; }
    }
    return { outs, flush: fl >= 6, straight: st >= 6, c0, b0 };
  }

  // ---------- helpers ----------
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function pickWeighted(arr, rng) { return arr[Math.floor(rng() * arr.length)]; }
  /** map a desired raise-to onto a legal raise action (or call / check when raising is not possible) */
  function raiseTo(h, seat, L, to) {
    if (!L.raise) return L.check ? { t: "check" } : L.call ? { t: "call" } : { t: "fold" };
    const p = h.P[seat]; to = Math.round(clamp(to, L.raise.min, L.raise.max));
    if (p.stack > 0 && (p.bet + p.stack - to) <= Math.max(h.bb, 0.18 * h.pot())) to = L.raise.max;    // do not leave a crumb behind: just shove
    return to >= L.raise.max ? { t: "raise", to: L.raise.max } : { t: "raise", to };
  }
  const potFrac = (h, seat, frac) => { const p = h.P[seat], call = Math.max(0, h.currentBet - p.bet), pot = h.pot() + call; return h.currentBet + Math.max(h.minRaise, Math.round(pot * frac)); };
  const betFrac = (h, seat, frac) => Math.max(h.bb, Math.round(h.pot() * frac));

  /** how wide an opponent's range is (fraction of starting hands), from what they did this hand + what we have seen from them */
  function oppWidth(h, o, level, obs, adaptOn) {
    let w = 0.55, pre = null;
    for (const l of h.log) if (l.seat === o.i && l.street === "preflop") { if (l.t === "raise" || l.t === "bet") pre = "raise"; else if (l.t === "call" && pre !== "raise") pre = pre || "call"; }
    if (pre === "raise") w = h.preflopRaiser === o.i ? 0.22 : 0.30; else if (pre === "call") w = h.bbSeat === o.i ? 0.5 : 0.40;
    else if (o.i === h.bbSeat) w = 0.62;
    if (adaptOn && obs) { const v = obs.vpip(o.id), pf = obs.pfr(o.id); if (pre === "raise" && pf != null) w = clamp(pf * 1.1, 0.08, 0.7); else if (v != null && pre !== "raise") w = clamp(w * (v / 0.3) * 0.6 + w * 0.4, 0.2, 0.9); }
    // aggression on later streets narrows the range
    let narrow = 1; for (const l of h.log) if (l.seat === o.i && l.street !== "preflop") { if (l.t === "raise") narrow *= 0.55; else if (l.t === "bet") narrow *= 0.72; else if (l.t === "call") narrow *= 0.9; }
    narrow = 1 - (1 - narrow) * level.narrow;
    return clamp(w * (narrow < 1 ? Math.max(0.12, narrow) + 0.25 * (1 - narrow) : 1) , 0.06, 1);
  }

  /** is `seat` last to act among live players after the flop */
  function inPosition(h, seat) { let me = -1, maxI = -1; const order = []; for (let k = 1; k <= h.n; k++) order.push((h.button + k) % h.n); order.forEach((s, i) => { if (h.P[s].folded) return; if (s === seat) me = i; maxI = Math.max(maxI, i); }); return me === maxI; }

  function preflopStats(h) { let raises = 0, limps = 0, lastRaiseTo = h.bb, raiseSeat = -1; for (const l of h.log) { if (l.street !== "preflop") continue; if (l.t === "raise" || l.t === "bet") { raises++; lastRaiseTo = l.to; raiseSeat = l.seat; } else if (l.t === "call" && raises === 0) limps++; } return { raises, limps, lastRaiseTo, raiseSeat }; }

  /** short-stack push/fold: the percentile of hands to shove with at `bbs` big blinds (rough Nash-style table, scaled by position and heads-up) */
  function pushPct(bbs, group, headsUp) {
    const base = bbs <= 3 ? 0.80 : bbs <= 5 ? 0.55 : bbs <= 7 ? 0.40 : bbs <= 9 ? 0.30 : bbs <= 12 ? 0.22 : bbs <= 15 ? 0.15 : 0.0;
    const g = group === "late" ? 1.35 : group === "blind" ? 1.15 : group === "middle" ? 0.9 : 0.75;
    return clamp(base * g * (headsUp ? 1.6 : 1), 0, 1);
  }

  // ---------- the decision ----------
  /** ctx: {hand, seat, hole:[a,b], profile:{personality, level}, rng, samples?, obs?} -> action */
  function decide(ctx) {
    const h = ctx.hand, seat = ctx.seat, hole = ctx.hole, rng = ctx.rng, P = PERSONALITIES[ctx.profile.personality] || PERSONALITIES.tag, LV = LEVELS[ctx.profile.level] || LEVELS.medium;
    const L = h.legal(seat); if (!L) return null; const me = h.P[seat];
    const samples = ctx.samples || LV.samples, obs = ctx.obs || null, adaptOn = LV.adapt && P.adaptive !== false;
    const group = h.posGroup(seat), opps = h.P.filter((p) => !p.folded && p.i !== seat), nOpp = opps.length, bbs = me.stack / h.bb, headsUp = nOpp === 1;
    const checkOrFold = () => (L.check ? { t: "check" } : { t: "fold" });
    const callIt = () => (L.call ? { t: "call" } : { t: "check" });
    const noise = (LV.noise ? (rng() - 0.5) * 2 * LV.noise : 0);
    // sloppy low-level players sometimes just do something odd
    if (LV.silly && rng() < LV.silly) { if (L.toCall > 0 && L.toCall <= me.stack * 0.15) return callIt(); if (L.check) return { t: "check" }; }
    const pctRaw = startPct(hole[0], hole[1]), pct = clamp(pctRaw + noise * 0.4, 0, 1);

    // ================= preflop =================
    if (h.street === "preflop") {
      const ps = preflopStats(h), pos = h.position(seat), late = group === "late", ip = pos === "BTN" || pos === "CO";
      const posBoost = 1 + LV.posAware * ((ip ? 1.18 : late ? 1.08 : group === "early" ? 0.88 : 1) - 1);     // skilled players open wider in position and tighter early
      // push / fold with a short stack
      if (bbs <= 12 && !(ps.raises === 0 && bbs > 9 && pct < 0.1)) {
        const pp = pushPct(bbs * (P === PERSONALITIES.maniac ? 1.6 : 1), group, headsUp) * LV.pushScale * (P.open.late / 0.29);
        if (ps.raises === 0) { if (pct <= pp) return L.raise ? raiseTo(h, seat, L, L.raise.max) : callIt(); return checkOrFold(); }
        // facing a raise / shove: call when the hand is strong enough for the price
        const price = L.toCall / Math.max(1, h.pot() + L.toCall), need = clamp(pp * 0.8, 0.04, 0.5) * (1 - price * 0.6);
        if (pct <= need) return L.toCall >= me.stack * 0.6 ? callIt() : (L.raise && pct < 0.04 ? raiseTo(h, seat, L, L.raise.max) : callIt()); return checkOrFold();
      }
      if (ps.raises === 0) {
        // first in (limpers may be in front)
        const openPct = clamp(P.open[group] * posBoost * (headsUp ? 1.9 : 1) * (nOpp <= 2 ? 1.25 : 1) * (1 - Math.min(0.5, ps.limps * 0.06)), 0.02, 0.9);
        const size = (P.openSize + rng() * 1.0 - 0.3 + ps.limps) * h.bb;
        if (L.check && pos === "BB") { if (pct <= openPct * 0.7 && L.raise && rng() < (P.openRaiseProb == null ? 0.8 : P.openRaiseProb)) return raiseTo(h, seat, L, size * 1.1 + ps.limps * h.bb); return { t: "check" }; }
        if (pct <= openPct && (P.openRaiseProb == null || rng() < P.openRaiseProb || pct < 0.06)) { if (L.raise) return raiseTo(h, seat, L, size); return callIt(); }
        if (P.limp > 0 && pct <= P.limpTo && rng() < P.limp * (L.toCall <= h.bb ? 1 : 0)) return callIt();
        if (pct <= openPct) return L.call ? callIt() : { t: "check" };     // station: would play it, just does not raise
        if (pos === "SB" && L.toCall <= h.bb / 2 + 0.1 && pct <= openPct * 1.25) return callIt();
        const loose = P.bluff * 0.22 * LV.posAware * (ip ? 1.4 : 0.6);       // occasional wide steal in late position
        if (late && L.raise && pct <= openPct * 1.6 && rng() < loose) return raiseTo(h, seat, L, size);
        return checkOrFold();
      }
      if (ps.raises === 1) {
        // facing a single raise
        const raiseSize = ps.lastRaiseTo / h.bb, tighten = clamp(1.25 - raiseSize / 14, 0.55, 1.1), oppSeat = ps.raiseSeat;
        let w = 1; if (adaptOn && obs) { const o = h.P[oppSeat], pf = obs.pfr(o.id); if (pf != null) w = clamp(pf / 0.14, 0.6, 1.8); }
        const three = P.threeBet * posBoost * tighten * Math.sqrt(w), call = P.callOpen * posBoost * tighten * (L.toCall <= h.bb * 1.5 ? 1.2 : 1) * (nOpp > 1 ? 1 : 1);
        const price = L.toCall / Math.max(1, h.pot() + L.toCall);
        if (L.raise && pct <= three) { const to = Math.min(L.raise.max, ps.lastRaiseTo * (ip ? 3 : 3.8) + ps.limps * h.bb); return raiseTo(h, seat, L, to); }
        if (L.raise && P.bluff3 > 0 && pct > three && pct <= P.bluff3Band * posBoost && rng() < P.bluff3 * 0.5 * LV.posAware) { const to = ps.lastRaiseTo * (ip ? 3 : 3.8); return raiseTo(h, seat, L, to); }
        if (pct <= call) return callIt();
        // an actual price check: a cheap call with a hand that has the equity (pot odds)
        if (rng() < LV.oddsUse && price < 0.28 && pct <= call * 1.6 + P.callMargin * -0.5) return callIt();
        if (L.check) return { t: "check" };
        return { t: "fold" };
      }
      // facing a 3-bet or more
      const fb = P.fourBet * (1 + (late ? 0.2 : 0)), price = L.toCall / Math.max(1, h.pot() + L.toCall);
      if (L.raise && pct <= fb) return raiseTo(h, seat, L, Math.min(L.raise.max, ps.lastRaiseTo * 2.3));
      if (pct <= P.callOpen * 0.5 + fb * 0.5 && price < 0.45) return callIt();
      if (L.raise && P.bluff3 > 0 && pct <= P.bluff3Band * 0.35 && rng() < P.bluff3 * 0.25 * LV.posAware) return raiseTo(h, seat, L, Math.min(L.raise.max, ps.lastRaiseTo * 2.3));
      if (L.toCall >= me.stack * 0.55 && pct <= fb * 1.4) return callIt();
      return checkOrFold();
    }

    // ================= postflop =================
    const board = h.board, ip = inPosition(h, seat), widths = opps.map((o) => oppWidth(h, o, LV, obs, adaptOn));
    let eq = equity(hole, board, widths, samples, rng) + noise;
    const outs = board.length < 5 ? countOuts(hole, board) : { outs: 0 }, draw = outs.outs >= 8, strongDraw = outs.outs >= 12;
    const potNow = h.pot(), facing = L.toCall > 0, wasAggr = h.preflopRaiser === seat;
    let bluffMult = 1, valueShift = 0;
    if (adaptOn && obs && nOpp === 1) { const f = obs.foldToBet(opps[0].id), ag = obs.agg(opps[0].id); if (f != null) { if (f > 0.55) bluffMult = 1.5; else if (f < 0.3) { bluffMult = 0.4; valueShift = -0.04; } } if (ag != null && ag > 1.8 && P.name !== "The Rock") valueShift -= 0.02; }
    const multiway = nOpp - 1;
    // multiway pots: need more to bet, bluff much less
    const valueThr = P.valueThr + valueShift + 0.04 * multiway;
    const spr = me.stack / Math.max(1, potNow);

    if (!facing) {
      // ---- we may check or bet ----
      const canBet = !!L.raise; if (!canBet) return { t: "check" };
      const dryBoard = board.length >= 3 && new Set(board.map(E.suitOf)).size >= 3 && Math.max(...board.map(E.rankOf)) - Math.min(...board.map(E.rankOf)) > 5;
      if (eq >= valueThr) {
        if (eq > 0.88 && !multiway && dryBoard && rng() < P.slow && h.street !== "river") return { t: "check" };      // slow-play a monster on a dry board
        const prob = clamp(P.aggr + (eq - 0.7) * 0.5, 0.1, 0.97) * (LV.posAware > 0.5 && ip ? 1.06 : 1);
        if (rng() < prob) {
          const big = eq > 0.85, sizes = P.sizes.filter((s) => (big ? s >= 0.5 : s <= 1.0)); const f = pickWeighted(sizes.length ? sizes : P.sizes, rng);
          return raiseTo(h, seat, L, betFrac(h, seat, f));
        }
        return { t: "check" };
      }
      // semi-bluff a draw
      if (draw && board.length < 5 && rng() < P.semi * (strongDraw ? 1.1 : 0.85) * (multiway ? 0.6 : 1) * bluffMult) return raiseTo(h, seat, L, betFrac(h, seat, pickWeighted(P.sizes.filter((s) => s <= 1.0), rng) || 0.6));
      // continuation bet / pure bluff
      const cbet = wasAggr && h.street === "flop" ? P.cbet * (multiway ? 0.45 : 1) * (dryBoard ? 1.15 : 0.8) : 0;
      const bluffP = Math.max(cbet, P.bluff * (headsUp ? 1 : 0.35) * (ip ? 1.1 : 0.85) * (h.street === "river" ? 0.9 : 1)) * bluffMult;
      // balanced: only bluff with hands that cannot win a showdown (low equity), more often on later streets with big sizes
      if (eq < 0.40 && rng() < bluffP) { const f = pickWeighted(P.sizes, rng); return raiseTo(h, seat, L, betFrac(h, seat, f)); }
      // thin value / protection with medium hands in position
      if (eq > 0.5 && eq < valueThr && rng() < P.aggr * 0.35 && !multiway) return raiseTo(h, seat, L, betFrac(h, seat, 0.33));
      return { t: "check" };
    }

    // ---- facing a bet ----
    const price = L.toCall / (potNow + L.toCall), betFraction = L.toCall / Math.max(1, potNow - L.toCall);
    const margin = P.callMargin + (LV.oddsUse < 1 ? (rng() - 0.5) * 0.12 * (1 - LV.oddsUse) * 4 : 0) + 0.015 * multiway;
    const allInCall = L.toCall >= me.stack;
    // value raise
    if (L.raise && !allInCall && eq >= Math.max(0.78, valueThr + 0.12) && rng() < clamp(P.aggr + 0.1, 0.1, 0.95)) {
      const f = pickWeighted(P.sizes.filter((s) => s >= 0.66), rng) || 1; return raiseTo(h, seat, L, potFrac(h, seat, f));
    }
    // semi-bluff raise with a big draw
    if (L.raise && !allInCall && draw && board.length < 5 && eq < 0.62 && rng() < P.semi * (strongDraw ? 0.5 : 0.28) * bluffMult && spr > 0.7) return raiseTo(h, seat, L, potFrac(h, seat, 0.9));
    // pure bluff raise (bluffer)
    if (L.raise && !allInCall && P.bluffRaise && eq < 0.25 && !multiway && rng() < P.bluffRaise * bluffMult && h.street !== "preflop") return raiseTo(h, seat, L, potFrac(h, seat, 1.0));
    // implied odds for draws
    const impl = draw && board.length < 5 ? Math.min(0.08, (outs.outs / 47) * 0.4) : 0;
    const needEq = price + margin - (allInCall ? 0.03 : 0) - impl;
    if (eq >= needEq) return callIt();
    // minimum defence: do not fold so much that any bet shows a profit
    const mdfShare = P.defend * clamp(1 - betFraction * 0.7, 0.1, 1) * (adaptOn ? 1.15 : 1);
    if (!allInCall && eq >= needEq - 0.09 && rng() < mdfShare) return callIt();
    return { t: "fold" };
  }

  /** the learner helper (shown to a human when Hints are on). returns plain-English facts, not secret information */
  function advise(h, seat, hole, rng) {
    rng = rng || (() => Math.random()); const L = h.legal(seat), me = h.P[seat], opps = h.P.filter((p) => !p.folded && p.i !== seat);
    const out = { pct: startPct(hole[0], hole[1]), label: handLabel(hole[0], hole[1]), street: h.street, toCall: L ? L.toCall : 0, potOdds: 0, equity: null, outs: 0, hand: null, suggestion: "", reason: "" };
    const pot = h.pot(); out.potOdds = L && L.toCall > 0 ? L.toCall / (pot + L.toCall) : 0;
    if (h.board.length >= 3) { const s = E.scoreN(hole.concat(h.board)); out.hand = E.describe(s); const o = countOuts(hole, h.board); out.outs = o.outs; }
    if (h.street === "preflop") {
      out.equity = equity(hole, [], opps.map(() => 0.7), 900, rng);
      const tier = out.pct <= 0.04 ? "a premium hand" : out.pct <= 0.12 ? "a strong hand" : out.pct <= 0.25 ? "a playable hand" : out.pct <= 0.45 ? "a marginal hand" : "a weak hand";
      out.tier = tier; const pos = h.posGroup(seat);
      if (L && L.toCall > h.bb * 1.01) { out.suggestion = out.pct <= 0.04 ? "Raise" : out.pct <= 0.14 ? "Call" : "Fold"; out.reason = label2(out) + " is " + tier + ". Facing a raise you need a strong hand; the price is " + Math.round(out.potOdds * 100) + "% of the pot."; }
      else { const open = pos === "late" ? 0.30 : pos === "early" ? 0.14 : 0.2; out.suggestion = out.pct <= open ? "Raise" : (L && L.check ? "Check" : out.pct <= open * 1.3 ? "Call" : "Fold"); out.reason = label2(out) + " is " + tier + (pos === "late" ? ", and late position is a good place to open." : pos === "early" ? ", but you act early so be selective." : "."); }
    } else {
      out.equity = equity(hole, h.board, opps.map((o) => 0.6), 1500, rng);
      if (L && L.toCall > 0) { const need = out.potOdds; out.suggestion = out.equity >= need + 0.03 ? (out.equity > 0.75 ? "Raise" : "Call") : out.outs >= 8 && out.equity + 0.08 >= need ? "Call (drawing)" : "Fold"; out.reason = "You win about " + Math.round(out.equity * 100) + "% of the time against a typical hand. You need " + Math.round(need * 100) + "% to break even on this call."; }
      else { out.suggestion = out.equity > 0.6 ? "Bet" : out.equity > 0.4 ? "Check or small bet" : "Check"; out.reason = "You win about " + Math.round(out.equity * 100) + "% of the time against a typical hand."; }
    }
    return out;
  }
  const label2 = (o) => o.label;

  /** evenly-seeded personalities for a table of `n` bots at a level (rng shuffles the cast) */
  function castTable(n, level, rng) { const mix = TABLE_MIX[level] || TABLE_MIX.medium; const start = Math.floor(rng() * mix.length); const out = []; for (let i = 0; i < n; i++) out.push(mix[(start + i) % mix.length]); return out; }

  return { PERSONALITIES, LEVELS, TABLE_MIX, Observer, equity, countOuts, startPct, handLabel, chen: (a, b) => CLASS_CHEN[a * 52 + b], decide, advise, castTable, pushPct, oppWidth, inPosition, raiseTo };
});
