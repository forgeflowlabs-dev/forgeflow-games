# VECTOR STORM 2 - build log (resume notes)

Plan: self-contained Three.js rebuild (ES modules in src/, importmap -> jsDelivr three r172, same as other 3D games).
Pure logic (no DOM/THREE) lives in src/{util,data,save,scoring,upgrades,director,enemies,bosses,sim}.js and is node-tested (tests/).
Browser side: src/{grid,shaders,view,audio,input,ui,main,ffg_achievements}.js. Old Phaser game.js + ~40 template *_core.js files, assets/ and research/ were dead baggage and are deleted.

Milestones
- [x] M1 sim + data + tests + bot soak (node). `node --test tests/logic.test.mjs tests/grid.test.mjs` (17 pass), `node --expose-gc tests/soak.mjs` (4 scenarios x 10 simulated minutes, OK). Live achievement slugs kept (25) + 12 new = achievements.json (regen: node tests/gen_achievements.mjs)
- [x] M2 renderer: spring-mass grid, instanced shapes, GPU particles, bloom/aberration/vignette/scanlines, camera.
- [x] M3 audio (procedural), input (kbm/pad/touch), UI (all screens), tutorial.
- [x] M4 browser verification: 1280x800, 1024x768, 375x812, 812x375 (see final report; scripted run in headless Chromium + the Browser pane).
- [x] M5 housekeeping: game_meta.json, CREDITS.md, design.json, thumbnail.png (rendered from the real game), dead files removed, ?v= stamp bumped last.

Debug switches (URL, never grant achievements or submit scores): `?autostart=survival|bossrush|daily|tutorial`, `&wave=N`, `&bot=1`, `&q=low|medium|high`, `&diff=hard`.
Console helper: `__vs.ff(seconds)` fast-forwards the live run with the bot.
Shipped in the folder on purpose: tests/ (node tests + soak), achievements.json (seed rows; do NOT run seed_board_achievements.py without the owner), BUILD_LOG.md.
SDK note: ForgeFlow.gameOver(score) is called for Survival on Normal/Hard/Insane only. The SDK takes one score per game, so Easy, Daily Seed and Boss Rush keep a local top-10 on the device.
