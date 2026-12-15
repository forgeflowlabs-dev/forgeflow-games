/**
 * Poker - No-Limit Texas Hold'em hand engine (pure, deterministic, no DOM / network / Date / Math.random).
 * window.FFG.sim.PKEngine  |  CommonJS for node tests.
 *
 * One Hand = one deal, from posting the blinds to the payout.  Seats are indexes 0..n-1 of `players`, clockwise.
 *
 *   const h = PKEngine.newHand({ players:[{stack:1000},{stack:1000},...], button:0, sb:5, bb:10, ante:0, deck:[...52 ids] });
 *   h.toAct                       seat to act (-1 = nobody: hand over, or waiting for board cards when no deck was given)
 *   h.legal(seat)                 {fold, check, call, callAmt, toCall, raise:{min,max,allInOnly}|null, allInTo, isBet}
 *   h.act(seat, {t:'fold'|'check'|'call'|'raise'|'allin', to?})      (throws on an illegal action)
 *   h.over                        true when the betting is finished; h.settle() then pays the pots
 *
 * Rules implemented (and tested in pk_engine.test.cjs):
 *   - 2..9 players, moving button, small / big blind, optional ante (dead money), blinds and antes may put a short stack all-in.
 *   - Heads-up: the button posts the small blind and acts first before the flop, the big blind acts first after it.
 *   - Burn card before the flop, turn and river (burn positions are fixed so online play can use the same layout).
 *   - Betting: check / bet / call / raise / fold / all-in.  A raise must be at least the size of the previous bet or raise in the
 *     round (the big blind to start).  An all-in for LESS than a full raise is legal but does not re-open the betting for players who
 *     have already acted since the last full raise; they may only call or fold.  An opening all-in below the big blind counts as a bet.
 *   - Side pots: built by layering contributions; eligibility excludes folded players; uncalled chips are returned to their owner (a
 *     pot with a single eligible player).  Odd chips go one at a time to the winners nearest the button's left.
 *   - Showdown: best 5 of 7 (pk_eval).  Split pots divide exactly; chips are conserved (tested by fuzzing).
 *
 * Card layout (also used for online mental-poker dealing):  order o[k] = (button + 1 + k) % n.  Hole card j (0 or 1) of the player
 * o[i] is deck position  i + j*n.  Then burn at 2n, flop 2n+1..2n+3, burn 2n+4, turn 2n+5, burn 2n+6, river 2n+7.
 */
(function (root, factory) {
  const api = factory(typeof module === "object" && module.exports ? require("./pk_eval.js") : (typeof window !== "undefined" ? window.FFG.sim.PKEval : root.PKEval));
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") { window.FFG = window.FFG || {}; window.FFG.sim = window.FFG.sim || {}; window.FFG.sim.PKEngine = api; }
  else if (root) { root.PKEngine = api; }
})(typeof globalThis !== "undefined" ? globalThis : this, function (E) {
  "use strict";

  const STREETS = ["preflop", "flop", "turn", "river"];

  /** deck positions for a hand of n players with the given button */
  function layout(n, button) {
    const order = []; for (let k = 0; k < n; k++) order.push((button + 1 + k) % n);
    const hole = new Array(n); order.forEach((seat, i) => { hole[seat] = [i, i + n]; });
    return { order, hole, burn: [2 * n, 2 * n + 4, 2 * n + 6], flop: [2 * n + 1, 2 * n + 2, 2 * n + 3], turn: [2 * n + 5], river: [2 * n + 7], size: 2 * n + 8 };
  }

  class Hand {
    constructor(cfg) {
      const players = cfg.players, n = players.length;
      if (n < 2 || n > 9) throw new Error("2..9 players");
      this.n = n; this.sb = cfg.sb; this.bb = cfg.bb; this.ante = cfg.ante || 0; this.button = cfg.button % n;
      this.deck = cfg.deck ? cfg.deck.slice() : null; this.lay = layout(n, this.button);
      this.P = players.map((p, i) => ({ i, id: p.id == null ? i : p.id, stack: p.stack, start: p.stack, bet: 0, total: 0, folded: false, allIn: false, hole: null, acted: false, rc: -1, last: null }));
      this.street = "preflop"; this.board = []; this.burned = []; this.currentBet = 0; this.minRaise = this.bb; this.raiseCount = 0; this.lastAggressor = -1; this.preflopRaiser = -1;
      this.toAct = -1; this.over = false; this.awaiting = 0; this.log = []; this.settled = null; this.seq = 0; this.actions = []; this.showdown = false; this.uncontested = false; this._runout = false;
      this.initialChips = this.P.reduce((s, p) => s + p.stack, 0);
      // heads-up: the button is the small blind.  otherwise SB = next seat after the button, BB = the one after.
      if (n === 2) { this.sbSeat = this.button; this.bbSeat = (this.button + 1) % 2; } else { this.sbSeat = (this.button + 1) % n; this.bbSeat = (this.button + 2) % n; }
      if (this.ante > 0) for (const p of this.P) this._pay(p, Math.min(this.ante, p.stack), false);
      this._post(this.sbSeat, this.sb, "sb"); this._post(this.bbSeat, this.bb, "bb");
      this.currentBet = Math.max(0, ...this.P.map((p) => p.bet));
      if (this.deck) this._dealHole();
      this._advanceFrom(this.bbSeat);          // first to act preflop = the seat after the big blind (heads-up: the button / small blind)
    }
    _pay(p, amt, asBet) { amt = Math.min(amt, p.stack); p.stack -= amt; p.total += amt; if (asBet) p.bet += amt; if (p.stack === 0) p.allIn = true; return amt; }
    _post(seat, amt, kind) { const p = this.P[seat], paid = this._pay(p, amt, true); this.log.push({ street: "preflop", seat, t: kind, amt: paid, allIn: p.allIn }); }
    _dealHole() { for (let s = 0; s < this.n; s++) { const [a, b] = this.lay.hole[s]; this.P[s].hole = [this.deck[a], this.deck[b]]; } }
    /** online: supply a player's hole cards when they become known */
    setHole(seat, cards) { this.P[seat].hole = cards.slice(); }

    // ---- queries ----
    live() { return this.P.filter((p) => !p.folded); }
    able() { return this.P.filter((p) => !p.folded && !p.allIn); }
    pot() { return this.P.reduce((s, p) => s + p.total, 0); }
    needsAction(p) { return !p.folded && !p.allIn && (!p.acted || p.bet < this.currentBet); }
    toCall(seat) { return Math.max(0, this.currentBet - this.P[seat].bet); }
    legal(seat) {
      const p = this.P[seat]; if (this.over || this.awaiting || this.toAct !== seat || p.folded || p.allIn) return null;
      const toCall = Math.max(0, this.currentBet - p.bet), callAmt = Math.min(toCall, p.stack), maxTo = p.bet + p.stack;
      const someoneToCall = this.P.some((o) => o !== p && !o.folded && !o.allIn);
      let raise = null;
      if (p.stack > toCall && p.rc !== this.raiseCount && someoneToCall) {
        const minTo = this.currentBet + this.minRaise;
        raise = minTo >= maxTo ? { min: maxTo, max: maxTo, allInOnly: true } : { min: minTo, max: maxTo, allInOnly: false };
      }
      return { fold: true, check: toCall === 0, call: toCall > 0, callAmt, toCall, raise, allInTo: maxTo, isBet: this.currentBet === 0 };
    }
    /** apply an action. returns the log entry. */
    act(seat, a) {
      if (this.over) throw new Error("hand is over"); if (this.awaiting) throw new Error("waiting for board cards");
      if (seat !== this.toAct) throw new Error("not seat " + seat + "'s turn (to act: " + this.toAct + ")");
      const p = this.P[seat], L = this.legal(seat); if (!L) throw new Error("no legal actions"); let t = a.t, entry;
      if (t === "allin") { if (p.stack > L.toCall && L.raise) { t = "raise"; a = { t, to: p.bet + p.stack }; } else t = L.toCall > 0 ? "call" : "check"; }
      const street = this.street;
      if (t === "fold") { p.folded = true; p.acted = true; entry = { street, seat, t: "fold" }; }
      else if (t === "check") { if (L.toCall > 0) throw new Error("cannot check, must call or fold"); p.acted = true; p.rc = this.raiseCount; entry = { street, seat, t: "check" }; }
      else if (t === "call") { if (L.toCall <= 0) throw new Error("nothing to call"); const paid = this._pay(p, L.callAmt, true); p.acted = true; p.rc = this.raiseCount; entry = { street, seat, t: "call", amt: paid, allIn: p.allIn }; }
      else if (t === "raise") {
        if (!L.raise) throw new Error("raise not allowed here"); const to = Math.floor(a.to), maxTo = p.bet + p.stack;
        if (!(to > this.currentBet)) throw new Error("raise must exceed the current bet"); if (to > maxTo) throw new Error("not enough chips");
        if (to < L.raise.min && to !== maxTo) throw new Error("raise below the minimum (" + L.raise.min + ")");
        const inc = to - this.currentBet, wasBet = this.currentBet === 0, paid = this._pay(p, to - p.bet, true), full = inc >= this.minRaise || wasBet;
        if (full) { if (inc >= this.minRaise) this.minRaise = inc; this.raiseCount++; this.lastAggressor = seat; if (street === "preflop") this.preflopRaiser = seat; }
        this.currentBet = to; p.acted = true; p.rc = this.raiseCount;
        entry = { street, seat, t: wasBet ? "bet" : "raise", to, amt: paid, allIn: p.allIn, full, inc };
      } else throw new Error("unknown action " + t);
      p.last = entry.t + (entry.allIn ? "!" : ""); this.log.push(entry); this.actions.push({ seat, a: Object.assign({}, a, { t }) }); this.seq++;
      if (this.live().length === 1) { this.toAct = -1; this.over = true; this.uncontested = true; return entry; }
      this._advanceFrom(seat); return entry;
    }
    _advanceFrom(from) {
      const able = this.able();
      if (able.length === 0 || (able.length === 1 && able[0].bet >= this.currentBet)) { this._roundDone(); return; }   // nobody left who can bet against anybody
      for (let k = 1; k <= this.n; k++) { const s = (from + k) % this.n; if (this.needsAction(this.P[s])) { this.toAct = s; return; } }
      this._roundDone();
    }
    _roundDone() {
      this.toAct = -1;
      if (this.street === "river") { this.over = true; this.showdown = true; return; }
      this._nextStreet(this.able().length <= 1);
    }
    _nextStreet(runout) {
      for (const p of this.P) { p.bet = 0; p.acted = false; p.rc = -1; p.last = null; }
      this.currentBet = 0; this.minRaise = this.bb; this.raiseCount = 0; this.lastAggressor = -1;
      this.street = STREETS[STREETS.indexOf(this.street) + 1];
      const need = this.street === "flop" ? 3 : 1;
      if (this.deck) { this._dealBoard(); this._streetReady(runout); } else { this.awaiting = need; this._runout = runout; }
    }
    _dealBoard() {
      const lay = this.lay, st = this.street, b = st === "flop" ? 0 : st === "turn" ? 1 : 2;
      this.burned.push(this.deck[lay.burn[b]]); for (const pos of lay[st]) this.board.push(this.deck[pos]);
    }
    /** online: the community cards for the current street became known */
    provideBoard(cards) { if (!this.awaiting || cards.length !== this.awaiting) throw new Error("unexpected board cards"); for (const c of cards) this.board.push(c); this.awaiting = 0; this._streetReady(this._runout); }
    _streetReady(runout) {
      if (runout) { if (this.street === "river") { this.over = true; this.showdown = true; this.toAct = -1; return; } this._nextStreet(true); return; }
      this.toAct = -1; this._advanceFrom(this.button);       // postflop the first actor is the first live player left of the button
    }

    // ---- pots ----
    /** side-pot layering. [{amount, eligible:[seats], level}]; adjacent layers with equal eligibility merge. A pot with one eligible seat while others are live = an uncalled bet coming back. */
    pots() {
      const totals = this.P.map((p) => p.total), levels = Array.from(new Set(totals.filter((t) => t > 0))).sort((a, b) => a - b), out = []; let prev = 0;
      for (const L of levels) {
        let amount = 0; for (const t of totals) amount += Math.max(0, Math.min(t, L) - prev);
        const eligible = this.P.filter((p) => !p.folded && p.total >= L).map((p) => p.i);
        if (amount > 0) {
          if (!eligible.length) { if (out.length) out[out.length - 1].amount += amount; }
          else { const last = out[out.length - 1]; if (last && last.eligible.length === eligible.length && last.eligible.every((s, k) => s === eligible[k])) last.amount += amount; else out.push({ amount, eligible, level: L }); }
        }
        prev = L;
      }
      return out;
    }
    /** pay out. needs hole cards for every live player at a showdown. Returns the result (also stored in this.settled). */
    settle() {
      if (!this.over) throw new Error("hand not over"); if (this.settled) return this.settled;
      const pots = this.pots(), payouts = new Array(this.n).fill(0), results = [], live = this.live();
      let scores = null;
      if (!this.uncontested && live.length > 1) {
        if (this.board.length !== 5) throw new Error("board incomplete at showdown");
        scores = new Array(this.n).fill(null);
        for (const p of live) { if (!p.hole) throw new Error("missing hole cards for seat " + p.i); scores[p.i] = E.scoreN(p.hole.concat(this.board)); }
      }
      const fromButton = []; for (let k = 1; k <= this.n; k++) fromButton.push((this.button + k) % this.n);
      for (const pot of pots) {
        let winners;
        if (pot.eligible.length === 1) winners = pot.eligible.slice();
        else { let best = -1; for (const s of pot.eligible) if (scores[s] > best) best = scores[s]; winners = pot.eligible.filter((s) => scores[s] === best); }
        const share = Math.floor(pot.amount / winners.length), odd = pot.amount - share * winners.length, got = {};
        winners.forEach((s) => { got[s] = share; });
        let rem = odd; for (const s of fromButton) { if (rem <= 0) break; if (winners.includes(s)) { got[s]++; rem--; } }
        for (const s of winners) payouts[s] += got[s];
        results.push({ amount: pot.amount, eligible: pot.eligible, winners, share, odd, got, returned: pot.eligible.length === 1 && live.length > 1 });
      }
      for (const p of this.P) p.stack += payouts[p.i];
      const final = this.P.map((p) => p.stack);
      if (final.reduce((a, b) => a + b, 0) !== this.initialChips) throw new Error("chip conservation violated");
      return (this.settled = { pots: results, payouts, final, net: this.P.map((p, i) => final[i] - p.start), scores, showdown: !!scores, uncontested: this.uncontested, winners: Array.from(new Set(results.flatMap((r) => r.winners))) });
    }
    /** deep copy (tests / look-ahead) */
    clone() { const h = Object.create(Hand.prototype); Object.assign(h, this); h.P = this.P.map((p) => Object.assign({}, p, { hole: p.hole && p.hole.slice() })); h.board = this.board.slice(); h.burned = this.burned.slice(); h.log = this.log.slice(); h.actions = this.actions.slice(); h.deck = this.deck && this.deck.slice(); h.settled = null; return h; }
    /** small hash of the PUBLIC state (online desync detection) */
    hash() { let h = 2166136261; const mix = (v) => { h ^= (v | 0) + 0x9e3779b9; h = Math.imul(h, 16777619) >>> 0; }; mix(this.seq); mix(this.toAct + 1); mix(this.currentBet); mix(STREETS.indexOf(this.street)); mix(this.board.length); for (const c of this.board) mix(c + 1); for (const p of this.P) { mix(p.stack); mix(p.bet); mix(p.total); mix(p.folded ? 1 : 2); } return h >>> 0; }
    /** position name of a seat in this hand: BTN SB BB UTG UTG+1 MP HJ CO */
    position(seat) {
      const n = this.n, d = (seat - this.button + n) % n; if (d === 0) return "BTN"; if (n === 2) return "BB"; if (d === 1) return "SB"; if (d === 2) return "BB";
      const rest = n - 3, i = d - 3; if (i === rest - 1) return "CO"; if (i === rest - 2) return "HJ"; if (i === 0) return "UTG"; if (i === 1 && rest >= 5) return "UTG+1"; return "MP";
    }
    /** early / middle / late / blind */
    posGroup(seat) { const p = this.position(seat); return p === "SB" || p === "BB" ? "blind" : p === "BTN" || p === "CO" || p === "HJ" ? "late" : p === "MP" ? "middle" : "early"; }
  }

  const newHand = (cfg) => new Hand(cfg);
  /** play a hand to the end with a policy fn(hand, seat) -> action; returns settle() */
  function playOut(h, policy) { let guard = 0; while (!h.over) { if (h.awaiting) throw new Error("board missing"); const s = h.toAct; h.act(s, policy(h, s)); if (++guard > 3000) throw new Error("runaway hand"); } return h.settle(); }
  /** raise-to amount for "frac of the pot" sizing (after calling), clamped to the player's stack */
  const potSizeRaiseTo = (h, seat, frac) => { const p = h.P[seat], call = Math.max(0, h.currentBet - p.bet), potAfter = h.pot() + call; return Math.min(p.bet + p.stack, h.currentBet + Math.max(1, Math.round(potAfter * frac))); };

  return { Hand, newHand, layout, playOut, potSizeRaiseTo, STREETS };
});
