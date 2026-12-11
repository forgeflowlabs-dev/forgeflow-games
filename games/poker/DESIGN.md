# Poker - design

## Rules implemented
No-limit Texas Hold'em, 2-9 players: dealer button, small/big blind (cash fixed; tournament schedule with antes), preflop/flop/turn/river,
fold / check / bet / call / raise / all-in with minimum-raise and short all-in rules (a short all-in does not reopen raising), side pots (layered
by contribution), uncalled bets returned, split pots with odd chips going to the first seat left of the button, best five of seven, showdown
order. Hand categories 0-8 (high card ... straight flush), 7,462 distinct five-card classes.

## Modules (all pure ones are UMD: node + browser)
- `pk_eval.js` evaluator + deck/rng. `pk_engine.js` one hand: `newHand`, `act`, `legal`, `settle`, `hash`, `provideBoard`/`setHole` for online (no deck).
- `pk_ai.js` seven personalities (rock, TAG, LAG, maniac, calling station, bluffer, shark) x three levels (Monte-Carlo equity, position, pot odds,
  opponent model `Observer`); `advise()` powers the learner helper. `pk_session.js` seats, button, blinds, busts, places, prizes (integer, add up exactly).
- `pk_save.js` bankroll (daily top-up to 1,000, free rescue), stats, `cos` look choices. `pk_cosmetics.js` catalogue + unlock rules.
  `pk_ach_rules.js` which achievement a play earns. `pk_skins.js` card-back art + deck colours.

## Online
- Transport: Supabase Realtime Broadcast + Presence, channel `ffg:poker:<CODE>` (no database). Host creates a room (4-letter code), others join, host picks
  blinds and starting chips and presses Start; seat order = host first, then join order. `?pkmock=1` swaps in a same-origin BroadcastChannel transport for tests.
- Dealing (`pk_mental.js`): commutative SRA encryption over a 1024-bit safe prime. Every player locks and shuffles in turn; hole cards are unlocked by the
  other players in a fixed order so only the owner can read them; board cards are stripped by everyone, last reader broadcasts. After each hand every key is
  revealed and the whole deal is audited (shuffle chain, every hop, 52 distinct cards, dealt = broadcast); a cheater is named. Casual strength, not
  gambling-grade; chips are free.
- Betting (`pk_netgame.js`): every action carries the engine sequence number and a hash of the public table state after it; a mismatch cancels the hand.
  Clocks: 30 s to act locally, 40 s wait for remote (then check/fold), 45 s to deal, 30 s audit. A void hand moves no chips.
- A player who leaves (bye frame or gone from presence >4 s) folds, and their seat is out from the next hand. Online chips are table-only; bankroll untouched.

## Cosmetics
11 card backs, 6 felts, 4 card decks (classic, four-colour, noir, parchment), all procedural. Free ones from the start; the rest unlock from milestones in
`save.stats` (hands played, wins, showdown wins, streak, tournaments, pot size, pass-and-play hands). Choice lives in `save.cos`; a locked or unknown choice falls
back to the first free one. Old saves are marked as "already told" so an update does not flood toasts.

## Achievements (20, `achievements.json` == `pk_achievements.js` == DB seed)
Awarded through `ffg_achievements.js` (`ach.unlock(slug)`: kept in localStorage `ffg_ach_poker` for guests, posts `forgeflow:achievement` to the portal,
re-sends everything on `forgeflow:identity` signedIn). Rules in `pk_ach_rules.js`. Pass-and-play awards only `hotseat_hand`.

## Known limits
- Bots never play online; online needs at least two humans. Online players who bust leave the table (no spectating).
- No rake, no real-money anything, by design.
