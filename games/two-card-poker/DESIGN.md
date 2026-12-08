# Two Card Poker - design

Original ForgeFlow Games design. Chips-only: **play chips, no real money**, no ads, no paywall, no purchasable currency.
The felt, cards, chips, dealer and every sound are drawn or synthesised in code; no casino brand, name or art is used.

## Modes

| Mode | What it is |
|---|---|
| Dealer Table | Ante, look at your two cards, Play (one more Ante) or Fold. Optional Pair Plus side bet. |
| Heads-Up Duel (vs AI) | Match chips, ante, bet round, one-card swap, bet round, showdown. Easy / Medium / Hard. |
| Hot-seat | The Duel for two people on one device, with a "pass the device" shield so hidden cards stay hidden. |
| Online | The Duel against a friend by room code (`ffg_online` / `ffg_netplay`, Supabase Realtime relay). |

## Hand ranking (best to worst)

Straight Flush > Pair > Flush > Straight > High Card, and within a class by the high card then the low card
(a Pair by its rank). The owner's order is "pair > flush > straight > high card"; Straight Flush is added on top as the
optional extra. Ace is high, and A-2 is the lowest straight. Counts over the 1326 two-card hands:
Straight Flush 52 (1 in 25.5), Pair 78 (1 in 17), Flush 260 (1 in 5.1), Straight 156 (1 in 8.5), High Card 780 (1 in 1.7).

Note for honesty: with two cards a straight (156) is *rarer* than a flush (260), so by pure rarity a straight should
beat a flush. The default "Classic" order follows the owner (flush above straight); Settings has a "By rarity"
ruleset that swaps them. The odds table in the cheat sheet is computed live from the evaluator, not typed in.

## Dealer Table rules and payouts

- The dealer qualifies with **Queen-high or better** (any pair, flush, straight or straight flush also qualifies). Dealer qualifies 67.42 % of hands.
- Ante and Play pay only against a qualified dealer. Dealer does not qualify: the Ante pays 1:1 and the Play bet is returned.
- Dealer qualifies: your hand beats it, Ante and Play both pay 1:1; it beats you, both lose; a tie is a push.
- **Ante bonus**: when you Play with a Pair, the Ante pays an extra 1:1 (win or lose to the dealer's hand, it is paid on the play).
- **Pair Plus** (optional, independent of the dealer): Straight Flush 5:1, Pair 3:1, Flush 1:1, Straight push, High Card loses.
- Bets 5 to 500 per spot. Play always equals the Ante.

Exact analysis (computed exactly over every player hand against every possible dealer hand in `tcp_core.js`, cross-checked by a brute-force pass in `tcp_core.test.cjs`):

| | Value |
|---|---|
| Optimal strategy | Fold only the 432 hands that are Jack-high or lower (high card); Play everything else |
| House edge, Ante+Play, optimal play | 4.481 % of the Ante (2.676 % of money wagered) |
| Always Play | 5.970 % of the Ante |
| Pair Plus house edge | 1.961 % |

Why an ante bonus: without it the optimal-play edge was 10.4 % of the Ante, far too punishing for a game with free chips;
the bonus brings it to a normal table-game number. `tcp_sim.cjs` plays 2,000,000 rounds and checks the result against
these numbers (4 sigma); the committed run in `_reports/sim_results.json` passed (sim 4.568 % vs 4.481 %, z = -0.77).
The in-game Advisor shows the exact expected value of Play versus Fold (-1.00 Ante).

## Heads-Up Duel: why this design

Standard Two Card Poker is a house game; the duel needed a real player-versus-player poker structure that still fits two
cards. Chosen: **ante, 2 hole cards, bet round, one optional swap (drop one card, draw one unseen card), bet round, showdown.**

- With only two cards and a plain bet round there is almost nothing to decide; the swap creates a real decision (keep a
  made pair, draw to a flush, or throw a bad card) and information (the opponent sees *that* you swapped, not what).
- Two betting rounds give bluffs and value bets a place: a stand-pat after a raise says "I am made", a swap says "I was not".
- Rules: strict alternation, at most 3 raises per round, bet sizes Min / half pot / pot / all-in, bets capped at the shorter stack. A match is 1,000 chips each; the winner takes all.
- AI (`tcp_core.js`): an equity table (1326 x 1326, hand versus the top-q opponent range), exact EV for the swap over the 50 unseen cards,
  and three levels (`AI_LEVELS`). Facing a bet it narrows the opponent's range by bet size (floor 42 %), calls when equity beats pot odds plus a margin, and also
  defends at a minimum-defence rate (`defend` 0.35 / 0.5 / 0.6 for Easy / Medium / Hard) so it is not bluffed off every hand. Easy is noisy and never narrows; Medium narrows by half; Hard narrows fully and bluffs ~12 %.
  The first version folded far too often (Hard vs Hard folded 74 % of the bets it faced). After the retune (`tcp_sim.cjs`, 40,000 hands each, pair of identical levels):
  Easy folds to 28 % of bets, Medium 42 %, Hard 56 % (a Hard-vs-Hard mirror is the tightest case; heads-up with ante-only stakes, a pot-size bet needs roughly 50 % folds to break even on bluffs).
  Ladder, antes won per hand by the first-named level: Hard v Easy +0.415, Medium v Easy +0.137, Hard v Medium +0.151, Hard v Hard -0.010 (zero within noise).

## Online: hidden information and its honest limits

Two cards are never sent in the clear. The deal is **mental poker** (Shamir-Rivest-Adleman commutative encryption):
each card is a quadratic residue modulo a hard-coded 1024-bit safe prime, locked by the host and then re-locked and shuffled by the guest.
Each player strips only their own lock from the other's cards. The swap's dropped index is committed with SHA-256 and revealed at showdown; at
showdown both reveal keys and each side audits the whole deck. `tcp_mental.test.cjs` covers round trips, commutation,
three full audited hands, wire secrecy, cheat detection and a shuffle chi-square.

Limits, stated plainly:
- 1024-bit is **casual-play strength**, not casino-grade. It protects against the relay and a casual peer, not a determined cryptanalyst.
- A player can quit or stall; after a timeout the other player is awarded the pot. We cannot force an unwilling player to reveal.
- Fold hands are not audited (nothing is revealed); a showdown audits the full deal and a failed audit voids the hand to the honest player.
- The relay sees only locked values and public actions, never cards. The showdown reveals keys, so discarded cards also become visible to both.
- Online hands award the same duel achievements locally (first win, lucky swap, bluff, straight flush, pair); they are self-reported, there is no server check.

## Economy (chips are free)

Start 1,000. Daily free top-up to 1,000 if below. Below 5 chips the house lends a free 500. Saved under `ffg_tcp_save_v1`
(preferences `ffg_tcp_prefs1`); these keys are not to be renamed. Achievements are awarded at the Dealer Table, the vs-AI Duel and online hands (not hot-seat).

## Presentation

Felt table (canvas-painted ellipse and padded rail), stacked chips with throw/stack animation, dealt and flipped cards,
a stylised procedural dealer and AI opponents, DOM HUD with the "play chips, no real money" tag, advisor, cheat sheet
(with a hand checker), rules slides, stats, settings (audio, reduced motion, 4-colour deck, ruleset, felt, advisor), keyboard,
gamepad and touch, and a phone layout. Music: procedural lounge-jazz score `poker` in `ffg_boardmusic.js`; effects in `tcp_sfx.js`.

## Files

`runtime/sim/` pure rules + protocol + save (UMD, node tests, Monte-Carlo sim, headless-browser test); `runtime/3d/` table, UI,
game controller, online wrapper, SFX, achievements; shared kernel/shell/net copied from the other board games.
