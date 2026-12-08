# Grid Rush — credits and asset licences

## Code
- Game code (`runtime/`, `styles/`, `index.html`, tests): original ForgeFlow Games work.
- [three.js](https://threejs.org) r170, loaded from the unpkg CDN — MIT licence. Uses its
  addons `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `OutputPass`, `RoomEnvironment`
  and `BufferGeometryUtils` (all MIT, same package).
- `game_controls.js`: the shared ForgeFlow Games shell (fullscreen / mute / pause) — original.

## 3D models, textures, effects
All generated in code at runtime; no external model or texture files.
- Karts (`runtime/vehicles.js`): procedural extruded hulls, clear-coat paint, glass canopies.
- Road, kerbs, lane markings, barriers, start checker, particle sprite and contact shadow
  (`runtime/materials.js`): canvas-drawn textures.
- Sky dome, bloom, particles, skid marks, speed lines (`runtime/render.js`, `runtime/fx.js`):
  shaders and geometry written for this game.
- Circuit scenery (`runtime/scenery/*.js`): procedural.

## Images
- `circuit-art/*.jpg` (menu circuit thumbnails) and `thumbnail.png` (cover): AI-generated for
  this game by ForgeFlow Games. The cover is regenerated through `pipeline/generate_cover.py`
  (xAI image API); the exact origin of the circuit thumbnails is not recorded in the repo.

## Music
- `music/*.mp3` (arcade-pursuit, eclipse-overdrive, neon-turbine, nightdrive-mainframe,
  vice-highway): **origin not recorded in this repository** (they arrived with the
  baseline snapshot commit `602174773`). The lead should confirm the source/licence
  before the next release note.

## Sound effects
- All SFX are synthesised live with the Web Audio API (`runtime/audio.js`); no sample files.
