/* Engine tests: blinds, betting state machine, min-raise, short all-in (no re-open), side pots, split pots, odd chips, uncalled bets,
 * and a random fuzz (default 20000 hands; pass a number) with chip conservation and an independent side-pot oracle.
 *   node pk_engine.test.cjs [fuzzHands]
 */
const E = require("./pk_eval.js"), ENG = require("./pk_engine.js");
let failures = 0; const ok = (c, m) => { if (!c) { failures++; console.log("FAIL " + m); } else console.log("pass " + m); };
const throws = (fn) => { try { fn(); return false; } catch (e) { return true; } };
const C = E.parseCards;
/** a deck whose first cards are the given hole cards (in the engine's deal layout) and board, rest filled */
function rig(n, button, holes, board) {
  const lay = ENG.layout(n, button), deck = new Array(52).fill(-1);
  holes.forEach((h, seat) => { deck[lay.hole[seat][0]] = h[0]; deck[lay.hole[seat][1]] = h[1]; });
  const b = board, take = (pos, c) => { deck[pos] = c; };
  lay.flop.forEach((p, i) => take(p, b[i])); take(lay.turn[0], b[3]); take(lay.river[0], b[4]);
  const used = new Set(deck.filter((x) => x >= 0)); let nxt = 0; for (let i = 0; i < 52; i++) if (deck[i] < 0) { while (used.has(nxt)) nxt++; deck[i] = nxt; used.add(nxt); }
  return deck;
}
const H = (s) => C(s);

// ---------- blinds and order ----------
{
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 1000 }], button: 0, sb: 5, bb: 10, deck: E.newShuffledDeck(E.mkRng(1)) });
  ok(h.sbSeat === 0 && h.bbSeat === 1, "heads-up: the button posts the small blind");
  ok(h.toAct === 0, "heads-up: the button (small blind) acts first before the flop");
  ok(h.P[0].bet === 5 && h.P[1].bet === 10 && h.pot() === 15, "heads-up blinds posted");
  h.act(0, { t: "call" }); ok(h.toAct === 1 && h.legal(1).check, "heads-up: BB gets the option after a limp");
  h.act(1, { t: "check" }); ok(h.street === "flop" && h.board.length === 3 && h.toAct === 1, "heads-up: the big blind acts first after the flop");
  const h3 = ENG.newHand({ players: [{ stack: 1000 }, { stack: 1000 }, { stack: 1000 }], button: 0, sb: 5, bb: 10, deck: E.newShuffledDeck(E.mkRng(2)) });
  ok(h3.sbSeat === 1 && h3.bbSeat === 2 && h3.toAct === 0, "3-handed: SB next to the button, UTG = the button");
  const h6 = ENG.newHand({ players: Array.from({ length: 6 }, () => ({ stack: 1000 })), button: 4, sb: 5, bb: 10, deck: E.newShuffledDeck(E.mkRng(3)) });
  ok(h6.sbSeat === 5 && h6.bbSeat === 0 && h6.toAct === 1, "6-handed: button 4, SB 5, BB 0, UTG 1");
  ok(h6.position(4) === "BTN" && h6.position(5) === "SB" && h6.position(0) === "BB" && h6.position(1) === "UTG" && h6.position(3) === "CO", "position names");
  const lay = ENG.layout(6, 4); ok(lay.order[0] === 5 && lay.hole[5][0] === 0 && lay.hole[5][1] === 6 && lay.flop[0] === 13 && lay.river[0] === 19 && lay.size === 20, "deck layout (SB first, two rounds, burn before each street)");
  const dk = E.newShuffledDeck(E.mkRng(9)), hh = ENG.newHand({ players: Array.from({ length: 4 }, () => ({ stack: 500 })), button: 2, sb: 5, bb: 10, deck: dk });
  ok(hh.P[3].hole[0] === dk[0] && hh.P[3].hole[1] === dk[4] && hh.P[0].hole[0] === dk[1], "cards are dealt one at a time starting left of the button");
  const burns = []; let g = 0; while (!hh.over && g++ < 50) { const s = hh.toAct; hh.act(s, hh.legal(s).check ? { t: "check" } : { t: "call" }); burns.push(hh.burned.length); }
  ok(hh.board.length === 5 && hh.burned.length === 3 && hh.burned[0] === dk[8] && hh.board[0] === dk[9] && hh.board[3] === dk[13] && hh.board[4] === dk[15], "three burn cards, flop / turn / river taken in order");
}
// ---------- min raise ----------
{
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 1000 }, { stack: 1000 }], button: 0, sb: 5, bb: 10, deck: E.newShuffledDeck(E.mkRng(5)) });
  let L = h.legal(0); ok(L.raise.min === 20 && L.toCall === 10, "opening min raise is to 2 x BB");
  ok(throws(() => h.act(0, { t: "raise", to: 15 })), "raise below the minimum is rejected");
  h.act(0, { t: "raise", to: 30 }); ok(h.minRaise === 20 && h.currentBet === 30, "raise to 30 -> raise size 20");
  L = h.legal(1); ok(L.raise.min === 50, "next minimum re-raise is to 50 (current 30 + last raise 20)");
  h.act(1, { t: "raise", to: 100 }); ok(h.minRaise === 70, "re-raise to 100 -> raise size 70");
  L = h.legal(2); ok(L.raise.min === 170, "min re-raise to 170");
  ok(throws(() => h.act(2, { t: "check" })), "cannot check facing a bet");
  ok(throws(() => h.act(0, { t: "fold" })), "cannot act out of turn");
  h.act(2, { t: "fold" }); h.act(0, { t: "call" }); ok(h.street === "flop", "round closes when everyone has matched");
  ok(h.legal(1).raise.min === 10 && h.legal(1).isBet, "postflop minimum bet is one big blind");
  h.act(1, { t: "raise", to: 40 }); ok(h.log[h.log.length - 1].t === "bet" && h.minRaise === 40, "an opening raise postflop is logged as a bet");
  ok(h.legal(0).raise.min === 80, "min raise postflop = bet + bet size");
}
// ---------- short all-in does not reopen ----------
{
  // A raises to 100, B (stack 130) shoves for 130 (a raise of only 30 < 90): A may not re-raise, C (not yet acted) may.
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 130 }, { stack: 1000 }], button: 2, sb: 5, bb: 10, deck: E.newShuffledDeck(E.mkRng(7)) });
  ok(h.sbSeat === 0 && h.bbSeat === 1 && h.toAct === 2, "setup: button 2, SB 0, BB 1 (short stack)");
  h.act(2, { t: "raise", to: 100 });                        // button A raises to 100 (raise size 90)
  ok(h.minRaise === 90, "min raise is 90");
  h.act(0, { t: "call" });                                   // SB calls
  h.act(1, { t: "allin" });                                  // BB shoves 130 (raise of 30: short)
  ok(h.currentBet === 130 && h.minRaise === 90 && h.P[1].allIn, "short all-in raises the bet to 130 but not the minimum raise");
  ok(h.toAct === 2, "action returns to the original raiser");
  const L = h.legal(2); ok(L.raise === null && L.call && L.callAmt === 30, "the raiser can only call or fold after a short all-in");
  h.act(2, { t: "call" });
  const L0 = h.legal(0); ok(L0 && L0.raise === null, "the caller who already acted cannot raise either");
}
{
  // a player who has NOT acted can raise after a short all-in; and a full raise reopens for everyone
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 2000 }, { stack: 70 }, { stack: 5000 }], button: 3, sb: 5, bb: 10, deck: E.newShuffledDeck(E.mkRng(8)) });
  // order: BTN 3, SB 0, BB 1, UTG 2 (stack 70)
  ok(h.toAct === 2, "UTG first");
  h.act(2, { t: "allin" });                                  // UTG all-in for 70 (raise of 60)
  ok(h.minRaise === 60 && h.raiseCount === 1, "a full all-in raise sets the minimum raise to 60");
  const L3 = h.legal(3); ok(L3.raise.min === 130, "button may re-raise to 130");
  h.act(3, { t: "raise", to: 130 }); ok(h.minRaise === 60 && h.raiseCount === 2, "full raise re-opens");
  ok(h.legal(0).raise !== null, "the small blind, who has not acted, may raise");
  h.act(0, { t: "call" }); ok(h.legal(1).raise !== null, "the big blind, who has not acted, may raise");
  h.act(1, { t: "allin" });                                  // BB shoves 1000 total
  ok(h.toAct === 3 && h.legal(3).raise !== null, "after a big shove (a full raise) the earlier raiser may re-raise");
}
{
  // an all-in below the big blind as the opening bet postflop counts as a bet (others may raise, by at least the big blind)
  const h = ENG.newHand({ players: [{ stack: 500 }, { stack: 18 }, { stack: 500 }], button: 0, sb: 5, bb: 10, deck: E.newShuffledDeck(E.mkRng(11)) });
  h.act(0, { t: "call" }); h.act(1, { t: "call" }); h.act(2, { t: "check" });
  ok(h.street === "flop" && h.toAct === 1, "flop: SB first");
  h.act(1, { t: "allin" }); ok(h.currentBet === 8 && h.minRaise === 10 && h.log[h.log.length - 1].t === "bet", "short opening all-in is a bet of 8; the minimum raise stays one big blind");
  ok(h.legal(2).raise.min === 18, "the next player may raise, to at least 18");
}
// ---------- side pots with known winners ----------
{
  // A 100 all-in (best hand), B 300 all-in (second), C calls 300 (worst), D folded after posting 20 (BB)
  const holes = [H("As Ah"), H("Kc Kd"), H("Qc Qd"), H("7h 2c")];
  const deck = rig(4, 3, holes, H("2d 5h 9s 3c Jd"));
  const h = ENG.newHand({ players: [{ stack: 100 }, { stack: 300 }, { stack: 1000 }, { stack: 1000 }], button: 3, sb: 10, bb: 20, deck });
  // BTN 3, SB 0 (stack 100), BB 1 (300), UTG 2
  h.act(2, { t: "raise", to: 300 }); h.act(3, { t: "fold" }); h.act(0, { t: "allin" }); h.act(1, { t: "call" });
  while (!h.over) { const s = h.toAct; h.act(s, { t: "check" }); }
  const r = h.settle(), pots = r.pots;
  ok(pots.length === 2 && pots[0].amount === 100 * 3 && pots[1].amount === 400, "main pot 300 (100 x 3), side pot 400 (200 x 2): " + JSON.stringify(pots.map((p) => p.amount)));
  ok(pots[0].winners[0] === 0 && pots[1].winners[0] === 1, "A wins the main pot, B wins the side pot");
  ok(r.payouts[0] === 300 && r.payouts[1] === 400 && r.payouts[2] === 0 && r.net[2] === -300 && r.net[3] === 0, "payouts 300 / 400 / 0 / 0; dealer net: " + JSON.stringify(r.net));
  ok(h.P.reduce((a, p) => a + p.stack, 0) === 2400, "chips conserved: " + h.P.reduce((a, p) => a + p.stack, 0));
}
{
  // folded player's chips go into the pot but they can't win; uncalled bet returned
  const deck = rig(3, 0, [H("Ac Ad"), H("Kc Kd"), H("2h 3c")], H("4s 9d Jc 8h 6s"));
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 50 }, { stack: 1000 }], button: 0, sb: 5, bb: 10, deck });
  h.act(0, { t: "raise", to: 200 }); h.act(1, { t: "call" }); h.act(2, { t: "fold" });
  ok(h.over && h.board.length === 5, "SB(50) all-in call, BB folded: no one can bet against A, the board runs out");
  while (!h.over) { const s = h.toAct; h.act(s, { t: "check" }); }
  const r = h.settle();
  ok(r.pots.length === 2, "pots: main (eligible A,B) + the uncalled part (A only): " + JSON.stringify(r.pots.map((p) => [p.amount, p.eligible, p.returned])));
  ok(r.pots[1].returned === true && r.pots[1].amount === 150 && r.pots[1].winners[0] === 0, "A's uncalled 150 comes back to A");
  ok(r.pots[0].amount === 50 + 50 + 10 && r.pots[0].winners[0] === 0, "main pot 110 = 50 + 50 + BB's 10 (dead money), won by A's aces");
  ok(r.net[0] === 60 && r.net[1] === -50 && r.net[2] === -10, "net result: " + JSON.stringify(r.net));
}
// ---------- split pots and odd chips ----------
{
  // board plays: both split.  pot 101: 51 to the winner nearest left of the button
  const deck = rig(3, 0, [H("2c 3d"), H("2h 3s"), H("7c 8d")], H("As Ks Qs Js Ts"));
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 1000 }, { stack: 1000 }], button: 0, sb: 5, bb: 10, deck });
  h.P[0].total += 0; // nothing special: odd pot comes from an ante-less 3 way where one folds
  h.act(0, { t: "call" }); h.act(1, { t: "call" }); h.act(2, { t: "check" });
  // flop: SB bets 1? make pot odd: SB bets 7, BB calls, UTG(button) folds -> pot 30 + 14 = 44 (even), use a fold of a dead blind instead
  h.act(1, { t: "raise", to: 11 }); h.act(2, { t: "call" }); h.act(0, { t: "call" });
  while (!h.over) { const s = h.toAct; h.act(s, { t: "check" }); }
  const r = h.settle(); ok(r.pots[0].winners.length === 3 && r.payouts.reduce((a, b) => a + b, 0) === 63, "three-way split of the board (63): " + JSON.stringify(r.payouts));
  ok(r.payouts[1] === 21 && r.payouts[2] === 21 && r.payouts[0] === 21, "63 splits evenly");
}
{
  const deck = rig(3, 1, [H("2c 3d"), H("2h 3s"), H("7c 8d")], H("As Ks Qs Js Ts"));
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 1000 }, { stack: 1000 }], button: 1, sb: 5, bb: 10, deck });
  h.act(1, { t: "fold" }); h.act(2, { t: "call" }); h.act(0, { t: "check" });
  h.act(2, { t: "raise", to: 10 }); h.act(0, { t: "call" }); while (!h.over) { const s = h.toAct; h.act(s, { t: "check" }); }
  // seat 1 folded: pot = 20 + 20 + (nothing from 1 except none) ; make an odd pot by forcing a dead blind: seat 1 posted nothing -> pot 40 even.
  const r = h.settle(); ok(r.payouts[2] + r.payouts[0] === 40 && r.payouts[2] === 20, "even split without remainder: " + JSON.stringify(r.payouts));
}
{
  // true odd chip: ante 1, three players, one folds preflop (ante dead): pot = 1+1+1 + blinds ... craft: heads-up with ante 1 and 0-chip rounding
  const deck = rig(3, 0, [H("2c 3d"), H("2h 3s"), H("7c 8d")], H("As Ks Qs Js Ts"));
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 1000 }, { stack: 1000 }], button: 0, sb: 5, bb: 10, ante: 1, deck });
  h.act(0, { t: "fold" }); h.act(1, { t: "call" }); h.act(2, { t: "check" });
  while (!h.over) { const s = h.toAct; h.act(s, { t: "check" }); }
  const r = h.settle(); // pot = 3 antes + 10 + 10 = 23: split 11 + 12, extra chip to the first winner left of the button (seat 1)
  ok(r.pots[0].amount === 23 && r.payouts[1] === 12 && r.payouts[2] === 11, "odd chip goes to the first winner left of the button: " + JSON.stringify(r.payouts));
  ok(r.payouts.reduce((a, b) => a + b, 0) === 23, "split pot adds up to the pot");
}
{
  // button position changes who gets the odd chip
  const deck = rig(3, 1, [H("2c 3d"), H("2h 3s"), H("7c 8d")], H("As Ks Qs Js Ts"));
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 1000 }, { stack: 1000 }], button: 1, sb: 5, bb: 10, ante: 1, deck });
  h.act(1, { t: "fold" }); h.act(2, { t: "call" }); h.act(0, { t: "check" });
  while (!h.over) { const s = h.toAct; h.act(s, { t: "check" }); }
  const r = h.settle(); ok(r.payouts[2] === 12 && r.payouts[0] === 11, "with the button on seat 1, seat 2 is first to the left: " + JSON.stringify(r.payouts));
}
{
  // best 5 of 7 with kickers and a straight on the board
  const deck = rig(2, 0, [H("Ah 4c"), H("Qd 2c")], H("Ks Kd 7h 7c 9s"));
  const h = ENG.newHand({ players: [{ stack: 100 }, { stack: 100 }], button: 0, sb: 1, bb: 2, deck });
  h.act(0, { t: "allin" }); h.act(1, { t: "call" }); const r = h.settle();
  ok(r.winners.length === 1 && r.winners[0] === 0 && r.scores[0] > r.scores[1], "two pair on the board: the Ace kicker beats the Queen kicker");
  const deck2 = rig(2, 0, [H("Ah 4c"), H("Ad 2c")], H("Ks Kd 7h 7c 9s")), h2 = ENG.newHand({ players: [{ stack: 100 }, { stack: 100 }], button: 0, sb: 1, bb: 2, deck: deck2 });
  h2.act(0, { t: "allin" }); h2.act(1, { t: "call" }); const r2 = h2.settle();
  ok(r2.winners.length === 2 && r2.payouts[0] === 100 && r2.payouts[1] === 100, "equal best five (K K 7 7 A): the pot is split");
}
// ---------- all-in preflop run-out, blinds all-in, antes ----------
{
  const deck = rig(4, 0, [H("2c 3d"), H("As Ah"), H("Kc Kd"), H("Qc Qd")], H("2h 9s 9d 4c 6c"));
  const h = ENG.newHand({ players: [{ stack: 500 }, { stack: 500 }, { stack: 500 }, { stack: 500 }], button: 0, sb: 5, bb: 10, deck });
  h.act(3, { t: "allin" }); h.act(0, { t: "fold" }); h.act(1, { t: "allin" }); h.act(2, { t: "allin" });
  ok(h.over && h.board.length === 5 && h.toAct === -1, "everyone all-in: the board runs out and the hand is over");
  const r = h.settle(); ok(r.winners.length === 1 && r.winners[0] === 1 && r.payouts[1] === 1500, "aces win the three-way all-in pot of 1500: " + JSON.stringify(r.payouts));
}
{
  const deck = rig(3, 0, [H("2c 3d"), H("As Ah"), H("Kc Kd")], H("2h 9s 9d 4c 6c"));
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 3 }, { stack: 8 }], button: 0, sb: 5, bb: 10, ante: 2, deck });
  ok(h.P[1].allIn && h.P[2].allIn && h.P[1].total === 3 && h.P[2].total === 8, "short stacks go all-in posting blinds/antes: " + JSON.stringify(h.P.map((p) => p.total)));
  ok(!h.over && h.toAct === 0 && h.legal(0).callAmt === 6, "the only player with chips must still call the 6 to see a showdown");
  h.act(0, { t: "call" }); ok(h.over && h.board.length === 5, "after the call the board runs out with no more betting");
  const r = h.settle(); ok(r.payouts.reduce((a, b) => a + b, 0) === h.pot(), "payouts equal the pot");
}
{
  const h = ENG.newHand({ players: [{ stack: 1000 }, { stack: 1000 }, { stack: 1000 }], button: 0, sb: 5, bb: 10, deck: E.newShuffledDeck(E.mkRng(21)) });
  h.act(0, { t: "fold" }); h.act(1, { t: "fold" }); ok(h.over && h.uncontested, "everyone folds: BB wins uncontested");
  const r = h.settle(); ok(r.payouts[2] === 15 && r.net[2] === 5 && r.net[1] === -5, "BB wins the small blind: " + JSON.stringify(r.net));
}
{
  // online flow: no deck, board supplied later
  const h = ENG.newHand({ players: [{ stack: 100 }, { stack: 100 }], button: 0, sb: 1, bb: 2 });
  h.setHole(0, H("As Ah")); h.setHole(1, H("Kc Kd"));
  h.act(0, { t: "call" }); h.act(1, { t: "check" }); ok(h.awaiting === 3 && h.toAct === -1, "without a deck the engine waits for the flop");
  ok(throws(() => h.act(1, { t: "check" })), "no action while waiting for board cards");
  h.provideBoard(H("2h 7s 9d")); ok(h.toAct === 1, "flop supplied: BB acts first");
  h.act(1, { t: "check" }); h.act(0, { t: "check" }); h.provideBoard(H("3c")); h.act(1, { t: "check" }); h.act(0, { t: "check" }); h.provideBoard(H("4d"));
  h.act(1, { t: "check" }); h.act(0, { t: "check" }); const r = h.settle(); ok(h.over && r.winners[0] === 0, "online-style hand settles with supplied cards");
}
{
  const a = ENG.newHand({ players: [{ stack: 100 }, { stack: 100 }], button: 0, sb: 1, bb: 2, deck: E.newShuffledDeck(E.mkRng(3)) }), b = ENG.newHand({ players: [{ stack: 100 }, { stack: 100 }], button: 0, sb: 1, bb: 2, deck: E.newShuffledDeck(E.mkRng(4)) });
  ok(a.hash() === b.hash(), "public-state hash ignores the hidden cards");
  a.act(0, { t: "call" }); ok(a.hash() !== b.hash(), "hash changes after an action"); b.act(0, { t: "call" }); ok(a.hash() === b.hash(), "same actions -> same hash");
  const c = a.clone(); c.act(1, { t: "check" }); ok(a.toAct === 1 && c.street === "flop", "clone is independent");
}
// ---------- fuzz ----------
{
  const N = +process.argv[2] || 20000; const rng = E.mkRng(987654321); let hands = 0, shows = 0, splits = 0, sideH = 0, odd = 0, allins = 0, maxActs = 0;
  const bad = (m, h) => { failures++; console.log("FAIL fuzz: " + m); };
  // independent oracle: peel the smallest contribution layer by layer, give each layer to the best live hand among those who paid into it
  function oracle(h, scores) {
    const tot = h.P.map((p) => p.total), pay = new Array(h.n).fill(0), left = tot.slice(), layers = [];
    const fromBtn = []; for (let k = 1; k <= h.n; k++) fromBtn.push((h.button + k) % h.n);
    for (;;) {
      const pos = left.filter((x) => x > 0); if (!pos.length) break; const m = Math.min(...pos);
      let amount = 0, elig = []; for (let i = 0; i < h.n; i++) if (left[i] > 0) { amount += m; left[i] -= m; if (!h.P[i].folded) elig.push(i); }
      if (!elig.length) { layers.length ? (layers[layers.length - 1].amount += amount) : null; continue; }   // dead money from players who folded above everyone else: joins the pot below
      const last = layers[layers.length - 1];
      if (last && last.elig.join() === elig.join()) last.amount += amount; else layers.push({ amount, elig });   // same eligibility = the same pot
    }
    for (const { amount, elig } of layers) {
      let w; if (elig.length === 1 || !scores) w = elig.slice(0, 1); else { const b = Math.max(...elig.map((i) => scores[i])); w = elig.filter((i) => scores[i] === b); }
      const share = Math.floor(amount / w.length); let rem = amount - share * w.length; w.forEach((i) => { pay[i] += share; });
      for (const s of fromBtn) { if (rem > 0 && w.includes(s)) { pay[s]++; rem--; } }
    }
    return pay;
  }
  for (let g = 0; g < N; g++) {
    const n = 2 + Math.floor(rng() * 8), bb = [2, 10, 20, 100][Math.floor(rng() * 4)], sb = Math.max(1, Math.floor(bb / 2)), ante = rng() < 0.25 ? Math.floor(bb / 4) : 0;
    const players = Array.from({ length: n }, () => ({ stack: rng() < 0.35 ? Math.floor(rng() * bb * 6) + 1 : Math.floor(rng() * bb * 120) + bb }));
    const h = ENG.newHand({ players, button: Math.floor(rng() * n), sb, bb, ante, deck: E.newShuffledDeck(rng) }); let acts = 0; const total0 = h.initialChips;
    const checkInv = () => {
      const stackSum = h.P.reduce((a, p) => a + p.stack, 0), totSum = h.P.reduce((a, p) => a + p.total, 0);
      if (stackSum + totSum !== total0) bad("conservation mid-hand", h); for (const p of h.P) { if (p.stack < 0 || p.bet < 0 || p.total < p.bet) bad("negative or inconsistent chips", h); if (p.allIn !== (p.stack === 0 && p.total > 0)) { if (!(p.stack === 0)) bad("allIn flag", h); } }
    };
    checkInv();
    while (!h.over) {
      const seat = h.toAct; if (seat < 0 || seat >= n) { bad("no actor but hand not over (street " + h.street + ")", h); break; }
      const L = h.legal(seat); if (!L) { bad("actor has no legal action", h); break; }
      const r = rng(); let act;
      if (L.toCall > 0) act = r < 0.28 ? { t: "fold" } : r < 0.7 || !L.raise ? { t: "call" } : r < 0.95 ? { t: "raise", to: L.raise.min + Math.floor(rng() * (L.raise.max - L.raise.min + 1)) } : { t: "allin" };
      else act = r < 0.55 || !L.raise ? { t: "check" } : r < 0.92 ? { t: "raise", to: L.raise.min + Math.floor(rng() * (L.raise.max - L.raise.min + 1)) } : { t: "allin" };
      const streetBefore = h.street, liveAble = h.able().map((p) => p.i), totalsBefore = h.P.map((p) => p.total);
      try { h.act(seat, act); } catch (e) { bad("legal action threw: " + e.message + " " + JSON.stringify(act) + " L=" + JSON.stringify(L), h); break; }
      if (act.t === "allin") allins++;
      checkInv(); acts++;
      if (h.street !== streetBefore && !h.over) {   // a betting round just closed: everyone still able to act matched everybody else
        const liveNow = h.live(); const maxTot = Math.max(...h.P.filter((p) => !p.folded && !p.allIn).map((p) => p.total), 0);
        for (const p of liveNow) { if (!p.allIn && p.total !== maxTot) bad("round closed with unequal contributions " + JSON.stringify(h.P.map((q) => [q.total, q.folded, q.allIn])), h); if (p.allIn && p.total > maxTot && h.able().length > 0) { /* all-in bigger than the callers: legal */ } }
      }
      if (acts > 500) { bad("runaway", h); break; }
    }
    maxActs = Math.max(maxActs, acts);
    if (!h.over) continue;
    const r = h.settle(); hands++;
    // pot accounting
    const potSum = r.pots.reduce((a, p) => a + p.amount, 0), paid = r.payouts.reduce((a, b) => a + b, 0);
    if (potSum !== paid || paid !== h.pot()) bad("pots " + potSum + " payouts " + paid + " total " + h.pot(), h);
    if (r.final.reduce((a, b) => a + b, 0) !== total0) bad("final stacks do not add up", h);
    const ora = oracle(h, r.scores); if (ora.some((v, i) => v !== r.payouts[i])) bad("oracle disagrees " + JSON.stringify(ora) + " vs " + JSON.stringify(r.payouts), h);
    if (r.pots.length > 1) sideH++; if (r.showdown) shows++; if (r.pots.some((p) => p.winners.length > 1)) splits++; if (r.pots.some((p) => p.odd > 0)) odd++;
    // a folded player never wins anything; eligible players only
    for (const p of r.pots) for (const w of p.winners) { if (h.P[w].folded) bad("folded player won a pot", h); if (!p.eligible.includes(w)) bad("winner not eligible", h); }
    // best-hand check against brute force for showdowns
    if (r.showdown) for (const p of r.pots) { if (p.eligible.length < 2) continue; const best = Math.max(...p.eligible.map((s) => E.bestOf(h.P[s].hole.concat(h.board)))); for (const w of p.winners) if (E.bestOf(h.P[w].hole.concat(h.board)) !== best) bad("winner does not hold the best hand", h); for (const s of p.eligible) if (E.bestOf(h.P[s].hole.concat(h.board)) === best && !p.winners.includes(s)) bad("tied best hand missing from winners", h); }
  }
  ok(hands >= N * 0.99, "fuzz: " + hands + " hands played to a payout (shows " + shows + ", with side pots " + sideH + ", split pots " + splits + ", odd chips " + odd + ", all-in actions " + allins + ", longest hand " + maxActs + " actions)");
}
console.log(failures ? "\n" + failures + " FAILED" : "\nALL PASSED");
process.exit(failures ? 1 : 0);
