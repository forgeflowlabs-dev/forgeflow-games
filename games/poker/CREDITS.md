# Poker - Credits & Attribution

Play chips only: no real money, purchases, ads or paywall anywhere in this game.

- **Game design, rules engine, bot AI, online protocol, code**: ForgeFlow Games (built with Claude). Standard public-domain Texas
  Hold'em rules; no third-party game text, art or code.
- **3D table, felt, rail, cards, chips, lighting**: built in code (three.js geometry + canvas textures). No model or image files.
- **Card faces, card backs (11), felts (6), card-face decks (4)**: drawn procedurally with canvas 2D code written for this game
  (`runtime/3d/pk_table.js`, `runtime/3d/pk_skins.js`; catalogue in `runtime/sim/pk_cosmetics.js`). Suit symbols are Unicode glyphs from the
  player's own system fonts. Nothing downloaded.
- **Sound effects and music**: 100% procedural WebAudio (`runtime/3d/pk_sfx.js`) and the shared procedural board-game music engine
  (`runtime/3d/ffg_boardmusic.js`, theme "poker"). No samples are played.
- **Avatars** (30 people + 10 emblems, 2026-12): original vector portraits composed in code for this game
  (`runtime/3d/pk_avatars.js`, layered SVG shapes; no image files, no third-party art or icon set). Licence: same as the game code.
- **Engine**: [three.js](https://threejs.org) r172 (MIT), loaded from the jsDelivr CDN through the page import map.
- **Online play**: [supabase-js](https://github.com/supabase/supabase-js) v2 (MIT), loaded from esm.sh only when a player opens Play Online;
  uses Supabase Realtime Broadcast + Presence only (no database). The anon key in `pk_online.js` is a public client key by design.
- **Fonts**: system font stacks only (Georgia / Segoe UI / system-ui); no embedded webfonts.
- **Cover**: `thumbnail.png` (existing, live; not regenerated in this pass).
- **Hand evaluation, odds, mental-poker cryptography**: written for this game; the cryptography is textbook commutative (SRA / Pohlig-Hellman)
  encryption over a published 1024-bit safe prime, the same group the sibling Two Card Poker game uses.

## Files in this folder that are NOT used by the game
`assets/audio/*.ogg` (click, select, confirm, hit, victory, defeat, music, menu_music) are the shared starter audio pack copied into every
board game (byte-identical to the copies in checkers, dominoes, mahjong, ...). Poker's `content.json` names them but nothing in the poker
runtime loads them (all audio is procedural). Licence evidence: the Ogg tags of `click.ogg`, `select.ogg`, `hit.ogg` say artist "KenneyG"
(Kenney, CC0); `confirm`, `defeat`, `victory`, `music`, `menu_music` carry no tags and their licence could NOT be established. Because they
are unreferenced they are not a licence exposure in play, but they are served from the CDN folder: delete them (and the `audio`/`sfx`
entries in `content.json`) at the next deploy to be safe. Not done here (live game; no deploys in this pass).
