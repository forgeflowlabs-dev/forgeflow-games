# neon-veil

Short project rules for agents (keep this lean).

## What this is
- Neon Veil: a neon sky dogfighter (TypeScript + Three.js + Vite). Campaign, Free Dogfight, Ring Run, Survival, Daily. Single game only - nothing else lives in this folder.
- Multiplayer is an honest "Bot Match" (AI pilots), not netcode.

## Layout
- `src/sim/` pure simulation (three math only, no DOM/WebGL): flight, weapons, AI, missions, save. Node-testable.
- `src/render/` Three.js view, post, city, hulls, FX. `src/audio/` procedural audio. `src/input/` kbd/mouse/gamepad/touch. `src/ui/` HUD + screens + CSS.
- `src/app.ts` state machine; `src/main.ts` entry; `index.dev.html` is the Vite entry (built to `index.html` by `npm run package`).
- `src-restored/` and root `index.html` + `assets/index-*.js` are the LEGACY v1 (kept for reference/rollback; not typechecked).

## Commands
- `npm run dev` (port 8795) - `npm test` - `npm run typecheck` - `npm run soak` - `npm run package` (clean `deploy/`).
- Deploy (lead only), from `forgeflow-games/`: `python pipeline/deploy_game.py --game-dir "games/neon-veil/deploy" --slug neon-veil`

## Do not
- Invent paths or claim files exist without checking.
- Rename published save keys (`neonveil_settings`, `neonveil_callsign`); new data goes in `neonveil_save_v2`.
- Ship audio/image files whose origin is unknown; list every asset in CREDITS.md.
- Deploy / push / spend without explicit ask.
