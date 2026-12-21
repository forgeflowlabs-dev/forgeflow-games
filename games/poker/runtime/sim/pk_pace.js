/**
 * Poker - how long an opponent takes to act (pure; window.FFG.sim.PKPace | CommonJS).
 * A person's pause depends on how hard the decision is, not on a uniform random wait:
 *   obvious  (fold trash to a raise, check with nothing, open-fold, a premium raise before the flop, the only action there is)  ~0.6-1.8 s
 *   ordinary (most calls, routine bets)                                                                                         ~1.5-3.5 s
 *   hard     (big river decisions, facing an all-in or a big bet with a medium-strong hand, close pot odds, bluff spots)        ~3-7 s
 * plus small natural jitter, a little quicker when most of the table has folded, quicker again for a fold straight after a fold.
 *
 *   PKPace.thinkTime({ hand, seat, action, info, speed, rng, headless }) -> { ms, cls, cue }
 *     info = the `ctx.info` that PKAI.decide fills in;  speed = "relaxed" | "normal" | "quick" | "instant";  headless = tests / sims: 0 ms
 *     cue  = show the "thinking" dots on the seat (hard decisions, and long ordinary ones)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKPace = api; }
  else if (root) root.PKPace = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const SPEEDS = ["relaxed", "normal", "quick", "instant"];
  const SPEED_MUL = { relaxed: 1.3, normal: 1, quick: 0.5, instant: 0.2 };
  /** the pace of the rest of the hand (deals, reveals, chip moves) for each setting */
  const TABLE_MUL = { relaxed: 1.25, normal: 1, quick: 0.6, instant: 0.35 };
  const BANDS = { obvious: [600, 1700], ordinary: [1500, 3300], hard: [3000, 6600] };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  /** obvious / ordinary / hard */
  function classify(h, seat, a, info) {
    info = info || {}; const L = h.legal(seat) || {}, t = a && a.t, pre = h.street === "preflop", pct = info.pct != null ? info.pct : 0.5;
    if (!L.raise && L.check) return "obvious";                                              // nothing to decide
    if (info.kind === "forced") return "obvious";
    const toCall = L.toCall || 0, pot = h.pot(), bigBet = toCall > 0 && toCall >= 0.6 * Math.max(1, pot - toCall), allIn = toCall > 0 && toCall >= h.P[seat].stack;
    const raisesPre = pre ? h.log.filter((l) => l.street === "preflop" && (l.t === "raise" || l.t === "bet")).length : 0;
    if (pre) {
      if (t === "fold" && (pct > 0.3 || (raisesPre >= 1 && pct > 0.18))) return "obvious";     // trash, or a weak hand facing a raise
      if (t === "check" && pct > 0.25) return "obvious";                                     // big blind, nothing to defend
      if ((t === "raise" || t === "bet") && pct <= 0.05 && raisesPre === 0) return "obvious";  // a premium hand opens
      if ((allIn || bigBet) && pct > 0.03 && pct < 0.3) return "hard";                       // a shove or a big 3-bet against a decent hand
      if (raisesPre >= 2 && pct < 0.25) return "hard";
      return "ordinary";
    }
    const eq = info.eq != null ? info.eq : 0.5;
    if (t === "check" && toCall === 0 && (info.kind === "trash" || eq < 0.25)) return "obvious";   // checked to with nothing
    if (t === "fold" && (info.kind === "trash" || (info.need != null && eq < info.need - 0.18))) return "obvious";
    if ((allIn || bigBet) && eq >= 0.3 && eq <= 0.8) return "hard";                          // a big bet or all-in against a medium-strong hand
    if (info.close) return "hard";                                                           // pot odds are close
    if (h.street === "river" && (bigBet || ((t === "bet" || t === "raise") && pot >= 20 * h.bb))) return "hard";   // big river decisions
    if ((info.kind === "bluff" || info.kind === "semibluff") && h.street !== "flop") return "hard";
    if (info.kind === "trap" || info.kind === "slowplay") return "hard";                     // deciding to trap takes a moment too
    return "ordinary";
  }

  function thinkTime(o) {
    const h = o.hand, seat = o.seat, a = o.action || {}, rng = o.rng || Math.random, speed = SPEED_MUL[o.speed] != null ? o.speed : "normal";
    const cls = classify(h, seat, a, o.info);
    if (o.headless) return { ms: 0, cls, cue: false };
    const B = BANDS[cls], r = rng();
    // a skewed spread inside the band (most pauses in the lower-middle, a few long ones), then a little jitter
    let ms = B[0] + (B[1] - B[0]) * Math.pow(r, 1.35);
    ms *= 0.93 + rng() * 0.14;
    // most of the table already out: players act a bit quicker;  a fold straight after another fold is quicker still
    const folded = h.P.filter((p) => p.folded).length, n = h.P.length;
    ms *= 1 - 0.22 * clamp(folded / Math.max(1, n - 1), 0, 1);
    const last = h.log.length ? h.log[h.log.length - 1] : null;
    if (a.t === "fold" && last && last.t === "fold") ms *= 0.8;
    let floor = 450;
    if (speed === "instant") { ms = a.t === "fold" || a.t === "check" ? 180 + rng() * 120 : 420 + rng() * 260 + (cls === "hard" ? 300 : 0); floor = a.t === "fold" || a.t === "check" ? 150 : 400; }
    else ms *= SPEED_MUL[speed];
    ms = clamp(Math.round(ms), floor, 9000);
    const cue = speed !== "instant" && (cls === "hard" ? rng() < 0.85 : cls === "ordinary" && ms > 2600 && rng() < 0.5);
    return { ms, cls, cue };
  }
  const normSpeed = (s) => (SPEEDS.includes(s) ? s : "normal");
  return { thinkTime, classify, SPEEDS, SPEED_MUL, TABLE_MUL, BANDS, normSpeed };
});
