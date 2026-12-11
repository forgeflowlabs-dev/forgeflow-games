# Keep Crusher — Credits & Licences

Game design, code, procedural 3D models, procedural textures and all sound (WebAudio synthesis at
runtime, no audio files): ForgeFlow Games.

## Third-party code (vendored in `vendor/`, shipped with the game)

| Library | Version | Licence | Files |
|---|---|---|---|
| three.js | 0.187.0 | MIT (see `vendor/three/LICENSE`) | `vendor/three/build/three.module.js`, `three.core.js`, and the add-ons listed below |
| cannon-es | 0.20.0 | MIT (see `vendor/cannon-es/LICENSE`) | `vendor/cannon-es/dist/cannon-es.js` |

three.js add-ons used (all from `three/examples/jsm`, same MIT licence): `postprocessing/EffectComposer.js`,
`RenderPass.js`, `ShaderPass.js`, `MaskPass.js`, `Pass.js`, `UnrealBloomPass.js`, `OutputPass.js`,
`FXAAPass.js`; `shaders/CopyShader.js`, `LuminosityHighPassShader.js`, `OutputShader.js`, `FXAAShader.js`;
`utils/BufferGeometryUtils.js`.

Development only (not shipped): `ws` (MIT) for the local duel server, `playwright` (Apache-2.0) for tests.

## Images

| File | Source | Notes |
|---|---|---|
| `assets/conquest_map.jpg` | Made by the previous builder for this game (1376x768, no EXIF). | Provenance is not written down anywhere in the project. The size matches an AI image generator's 16:9 output. The lead should confirm where it came from before publishing. |
| `thumbnail.png` (cover, if present) | Generated with xAI image generation through `forgeflow-games/pipeline/generate_cover.py`, re-encoded to a 1280x720 PNG. | Original artwork for this game. |

No third-party image, model, font or audio assets are used. UI fonts are system fonts (Georgia / Segoe UI).
