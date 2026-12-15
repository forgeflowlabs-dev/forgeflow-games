# Neon Veil v2 - build log (resumable)

## State (2026-12-07)
Rebuild complete and verified in headless Chromium (software GL). NOT deployed, NOT committed.

## Layout
src/sim (pure, node-tested) | src/render | src/audio | src/input | src/ui | src/app.ts | src/main.ts
tests/: sim.test.ts, save.test.ts (old-save fixture), soak.test.ts. `npm test` = 18 pass.
Legacy v1 kept: src-restored/, root index.html + assets/index-*.js (live until deploy replaces it).

## Commands
npm run dev (8795) | npm test | npm run typecheck | npm run soak | npm run package -> deploy/
Deploy (lead): from forgeflow-games/  python pipeline/deploy_game.py --game-dir "games/neon-veil/deploy" --slug neon-veil

## Decisions
- Multiplayer = honest Bot Match (no netcode, no fake players).
- Audio fully procedural; v1 mp3s not shipped (origin unknown).
- Saves: new neonveil_save_v2; settings still written to neonveil_settings (superset); callsign neonveil_callsign.
- game_controls.js: neon-veil profile set to "native" (own touch UI). GAME_CONFIG.slug set in index.dev.html so the profile applies on any host. The canonical copy pipeline/templates/shared/game_controls.js still needs the same one-line change (outside this folder).

## Open items
- Browser pane tab cap was full (other agents' tabs); verification used headless Playwright Chromium instead.
- Debug hook window.__nv left in production build.
- Hangar framing and menu title overlap on narrow phones are acceptable but not perfect.
