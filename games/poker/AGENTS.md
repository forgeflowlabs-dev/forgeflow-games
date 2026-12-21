# poker

Texas Hold'em (2 hole cards, 3-card flop, turn, river; no-limit; free play chips only) as a 3D ForgeFlow game. Slug `poker`.
Read `../../CLAUDE.md` (owner's working standard) first, then `DESIGN.md` and `CREDITS.md` here.

## What this is
- Modes: Quick Cash Table vs 1-8 bots, Sit & Go tournament (6 or 9), Play Online by room code (2-9 players,
  hidden cards via mental-poker dealing). Learner helper, tutorial, hand rankings, history, 20 achievements, card backs / felts / decks to unlock.
- No real money, purchases, ads, paywall or currency. Published save key `ffg_pk_save_v1` is never renamed (new fields only; old saves must load).

## Stack and layout
- three.js r172 via import map, ES modules in `runtime/3d/`, pure rules in `runtime/sim/` (UMD, runs in node and browser). No build step.
- `runtime/sim/`: `pk_eval` (hand evaluator), `pk_engine` (betting, side pots), `pk_ai` (bots, advisor), `pk_session` (blinds, busts, prizes),
  `pk_mental` + `pk_netgame` (online dealing + action protocol), `pk_save`, `pk_bank` (free bankroll refills, see DESIGN.md), `pk_cosmetics`, `pk_ach_rules`.
- `runtime/3d/`: `pk_game` (controller), `pk_table` (3D room), `pk_ui` (DOM UI), `pk_online` (lobby + transport + table adapter), `pk_skins` (card-back art
  and deck styles), `pk_sfx`, `pk_achievements` (list; must equal `achievements.json`).

## Run and test
- Serve: `python forgeflow-games/serve_nocache.py 8790` then open `http://localhost:8790/games/poker/`.
- Node (from `runtime/sim`): `node pk_eval.test.cjs`, `node pk_engine.test.cjs [fuzzHands]`, `node pk_mental.test.cjs`, `node pk_save.test.cjs`,
  `node pk_cosmetics.test.cjs`, `node pk_achievements.test.cjs`, `node pk_sim.cjs [hands] [samples] --tourney N`.
- Browser (Playwright, real clicks; use the real GPU, software GL is ~2 fps): `python browser_test.py [hand tourney shots]`,
  `python browser_online_test.py [players] [hands] [live]` (mock transport by default via `?pkmock=1`; `live` uses Supabase Realtime),
  `python browser_extras_test.py [style ach]`. Screenshots go to `_reports/shots`.
- Look / feel (Playwright): `python browser_visual_test.py [shots sharp smoke layout perf menusfx bet] [--tag after]` - card sharpness at DPR 1/2/3
  (edge acutance, must stay >= 0.62), 6-hand smoke with zero console errors, overlap/clip/44 px layout at 390x844, 768x1024, 1920x1080
  (`PK_LAYOUT_SEATS=9,8,6,3`), showdown hand labels clear of the board, frame times, no table sounds on the menu, typed bet amounts.
  Screenshots: `screenshots/modern_2026-12`. 3D cards hidden under a UI element are not measured (that would score the UI, not the card).
- Card sharpness rules learned 2026-12: DOM cards must not inherit a text-shadow (`.pk-lab` labels set one; `.hc` resets it) and projected labels are
  snapped to whole device pixels (pk_table `updateLabels`). Do not rotate hero cards (a 3 degree fan dropped acutance from 1.0 to 0.66).
  Table sounds (deal/flip/chips) play only while `G.inGame` (`sfx.setTableLive`).
- Label layout: seat plates, bet/pot pills and showdown hand labels are pushed off the board and apart by pk_table `settlePlates`
  (board keep-out includes the winning cards' lift); `setLabelTop` keeps them under the status line; 8-9 seats on a phone use compact plates (`.pkm-crowd`).

## Opponents, pacing, avatars (2026-12)
- `pk_ai` postflop: strong hands (three of a kind or better made with a hole card, or equity over the style's threshold) are value-bet by a
  per-style table `STYLE_X` (not the generic `aggr` knob, which made passive styles check sets about half the time). Sizes follow board texture.
  `STYLE_BANDS` = the VPIP / aggression band each style must stay in. `decide` fills `ctx.info` (read by the pacing model only).
- `pk_pace` (sim): opponent thinking time by decision difficulty (obvious / ordinary / hard); `headless` = 0 ms. Game speed is stored under
  `ffg_pk_pace_v1` (relaxed / normal / quick / instant); Space or a tap on the table hurries a player who is thinking.
- `pk_avatars` (3d): 30 people + 10 emblems, ids are SAVED (`ffg_pk_avatar_v1`) and sent online as seat field `av`: never rename or reorder,
  only append. Opponent names follow their portrait. Your low-time warning (amber at 10 s, red + tick + vibration at 5 s) is in `humanAct`.
- Tests: `node pk_human.test.cjs [hands]` (value betting, style bands, thinking time), `python browser_human_test.py` (avatars, low-time warning,
  timing, online avatar exchange, avatar sharpness, picker layout; screenshots in `screenshots/avatars_2026-12`).

## Conventions
- Smallest correct change; fix root causes; do not edit a test to make it pass (say so in the report if a test must change, and why).
- Online: every client runs the same engine; anything that changes engine state must be identical on all clients (no local-only rng use mid-hand).
- Drawing is procedural (canvas / three.js). Do not add image, audio or model files without a licence line in `CREDITS.md`.

## Do not
- Rename `ffg_pk_save_v1` or the prefs key; spend image credits (ask the lead for a cover); deploy or run git write commands unless the lead says so.
- Commit secrets. (The Supabase anon key in `pk_online.js` is a public client key by design.)

## Done means
- Desktop (1280x720) and phone (390x844) checked by measurement for anything a player sees; node tests green; paths changed listed.
