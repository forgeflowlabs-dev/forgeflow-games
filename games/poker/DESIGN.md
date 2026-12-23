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
- `pk_save.js` bankroll balance (`chips`, `escrow` while seated), stats, `cos` look choices. `pk_cosmetics.js` catalogue + unlock rules.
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
`save.stats` (hands played, wins, showdown wins, streak, tournaments, pot size, pass-and-play hands; the mode was removed 2026-12-16, old counts still load). Choice lives in `save.cos`; a locked or unknown choice falls
back to the first free one. Old saves are marked as "already told" so an update does not flood toasts.

## Achievements (20, `achievements.json` == `pk_achievements.js` == DB seed)
Awarded through `ffg_achievements.js` (`ach.unlock(slug)`: kept in localStorage `ffg_ach_poker` for guests, posts `forgeflow:achievement` to the portal,
re-sends everything on `forgeflow:identity` signedIn). Rules in `pk_ach_rules.js`. `hotseat_hand` ("Pass the Phone") can no longer be earned now that Pass & Play is gone (owner to choose a replacement).

## Known limits
- Bots never play online; online needs at least two humans. Online players who bust leave the table (no spectating).
- No rake, no real-money anything, by design.

## Table layout (v2, 2026-12-14): big DOM cards
- The hero's two hole cards and the five community cards are **DOM cards** (`pk_ui.js`: `setHero`, `setBoard`), not 3D meshes, so they stay large and sharp on every
  viewport: corner rank+suit AND a big centre rank+suit, deck colours from `pk_skins.DECK_STYLE` (classic / four-colour / noir / parchment), card back from `backPreview`.
  3D still draws the table, seats' face-down cards, chips, dealer button and the opponents' showdown cards; the bottom seat's 3D cards are hidden (the DOM cards replace them).
- Layout modes (`ui.setLayout(w,h)`): `m-wide` (landscape, h >= 520), `m-port` (portrait), `m-land` (landscape phone: action dock in a right-hand column, `table.layout` gets a right pad).
  Card sizes come from the viewport (`--hw` hero card width, `--bw` board card width, `--k` text scale) so they never fall below 64 px / 46 px wide.
- The table camera is fitted to the band left free by the HUD and the hero panel (`relayout()` in `pk_game.js`); the hero panel overlays the lower rim of the table.
- Hero panel = plate (left) + cards + live hand label (right). Sit out lives in the pause menu.
- Showdown: the winner's best five are lit (board cards in DOM, hole cards in 3D / DOM for the hero), the rest dimmed; every revealed hand gets a label with mini cards + its name.

## Free play-money bankroll (2026-12-16)
- Rules live in `runtime/sim/pk_bank.js` (pure, injectable clock): first visit of each local calendar MONTH raises the balance to 10,000 if lower
  (never reduces); first visit of each DAY raises a balance under 2,000 to 2,000. A grant needs a strictly later day / month stamp than the ledger,
  so no double grant and a clock that goes backwards does nothing. Chips are play money: never sold, never cashed out, no real prizes, no ads
  (`PKBank.grant` is the reserved hook for a later bonus; nothing calls it).
- Storage: the balance stays `chips` in the published save `ffg_pk_save_v1`; the refill ledger is the NEW key `ffg_pk_bank_v1`
  `{v,lastDay,lastMonth,daily,monthly,rev}`. An old save has no ledger, so its first visit is "first of the month": balance = max(old balance, 10,000).
- Flow: cash buy-in comes out of the bankroll (held as `escrow`) and the chips on the table return to it when you leave; a tournament charges its
  buy-in, starts everyone on 1,500 tournament chips and pays prizes into the bankroll; online rooms use their own fixed free stacks and never touch
  the bankroll (guarded by `pk_bank.test.cjs`). The old "rescue to 500 under 40 chips" and "top-up to 1,000" are gone from the game (the
  functions stay in `pk_save.js` only because `pk_save.test.cjs` covers them).
- Tournament buy-ins are 500 / 1,000 / 2,000 (owner 2026-12-22: at 50 / 100 / 250 one day's chips lasted all day). A 2,000 daily top-off buys four of the cheapest.
- Account copy: signed-in players sync `{pk_bank}` through the portal's existing `forgeflow:save` / `forgeflow:load` (table `game_saves`, slot 1).
  The balance is client-written there (same trust level as the local save); nothing is pushed until the account read has answered.
- UI: menu bankroll card (4th slot of the mode grid, Claim button while a refill waits), bankroll in the cash / tournament pickers and the table
  header info line, and one "Out of chips" screen (`pk_ui.chipsOut`).
