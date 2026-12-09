# Attribution — Wobblesworth's Neighborhood

This game is a single self-contained HTML file. **Three.js** (r160) is loaded at runtime from a CDN
(unpkg, via importmap). The 3D models and sound effects below are **bundled under `./assets`**. All are
used under permissive licenses (CC0 or CC-BY); CC-BY sources are credited here as required.

## 3D models (`./assets/models/*.glb`)
Low-poly cube/world assets — characters, houses, mill, barn, well, bridge, boat, trees, plants,
flowers, mushrooms, crystals, crops, props, clouds, coins:

- **Kenney** — Blocky Characters & various low-poly kits — **CC0** — https://kenney.nl
- **Kenney** — Graveyard Kit — **CC0** — https://kenney.nl (the spooky outskirts night mobs: `mob-skeleton`, `mob-ghost`, `mob-zombie`, `mob-pumpkin`)
- **Quaternius** — Ultimate/Stylized nature & prop packs — **CC0** — https://quaternius.com
- **KUBIKOS / cube village assets** — **CC0** — (cube cottages, mill, well, props)

All model packs above are CC0 (public domain dedication) unless a bundled per-pack `license.txt`
states CC-BY, in which case the author credit above satisfies attribution.

## Sound effects (`./assets/audio/*.ogg`)
`interact · jump · pickup · step · success · win` — short UI/foley one-shots.

- Source: **Kenney** audio packs (Interface / RPG / Impact) — **CC0** — https://kenney.nl

## Music
**No external music files.** The soundtrack is generated procedurally at runtime with the Web Audio
API (a triangle-wave I–V–vi–IV pad plus pentatonic twinkles through a low-pass filter), so it is
original to this game and ships no audio file.

## Ground detail atlas (added 2026-12-08, graphics pass)
`assets/textures/ww_ground_detail.jpg` (1024x1024, ~0.5 MB) — a high-pass-filtered, tileable luminance atlas used as micro-detail on the desert sand and snow ground:
- **R channel** = sand pitting, derived from **ambientCG "Ground054"** (Color map) — **CC0** — https://ambientcg.com/a/Ground054
- **G channel** = snow grain, derived from **ambientCG "Snow005"** (Color map) — **CC0** — https://ambientcg.com/a/Snow005
- **B channel** = sand height, derived from **ambientCG "Ground054"** (Displacement map) — **CC0** (currently unused by the shader)
Source files were downloaded as the free 1K-JPG packs from ambientcg.com; only the processed atlas is shipped. The sky (sun, moon, stars, cirrus), GPU rain/snow/pollen/firefly fields, burst particles and swing trails in `ww_gfx.js` are fully procedural (no assets).

## Textures
**No external texture files** (other than the ground detail atlas above). All surface textures (grass, dirt, wood planks, plaster, roof
shingles, bark, stone, sand) are generated procedurally to a `<canvas>` at runtime.

## UI fonts (`./ui/fonts/*.ttf`)
Vendored locally (no CDN), both licensed under the **SIL Open Font License 1.1** (free to use and embed; license texts in `ui/fonts/OFL-*.txt`):

- **Fredoka** (variable) - (c) 2016 The Fredoka Project Authors - https://github.com/hafontia/Fredoka-One - used for titles, buttons and HUD headings.
- **Nunito** (variable) - (c) The Nunito Project Authors (Vernon Adams, Jacques Le Bailly, Manvel Shmavonyan, Alexei Vanyashin) - https://github.com/googlefonts/nunito - used for body and HUD text.
- Source of the files: the Google Fonts repository (https://github.com/google/fonts, `ofl/fredoka`, `ofl/nunito`).

UI icons are the existing emoji glyphs plus plain CSS shapes - no icon set is bundled.

## Engine / libraries
- **Three.js** r160 — **MIT** — https://threejs.org (loaded from CDN; not bundled)

---
If you redistribute this build, keep this file alongside `index.html`. To fully self-host (no CDN),
vendor `three.module.js`, `GLTFLoader.js`, `SkeletonUtils.js`, and `RoomEnvironment.js` into
`./assets/vendor/` and point the importmap at those relative paths.

## Audio ambience beds (2026-12-08 graphics/audio pass)
- `assets/audio/ww_bed_forest.ogg` - derived from "Forest_Ambience_0.mp3" (OpenGameArt "CC0 Background Ambience", https://opengameart.org/content/cc0-background-ambience), CC0 1.0. Converted to mono Ogg, loudness-normalised, 2 s end-to-start crossfade for a seamless loop.
- `assets/audio/ww_bed_water.ogg` - derived from "VistulaShort.mp3" (OpenGameArt "Nature sounds CC0", https://opengameart.org/content/nature-sounds-cc0), CC0 1.0. 32 s excerpt, mono Ogg, normalised, crossfaded loop.
- Source copies and the original CREDITS.txt: `F:\AssetLibrary\luminascape_pending\nature_audio\`.
- All other new sound (surface footsteps, swing, hit, death, level-up, splash, craft, place, wind, crickets, swamp/dark drone) is synthesised at runtime in `ww_audio.js` (original, no samples).

## Interior furniture (2026-12-08)
`assets/models/fur_*.glb` (bedDouble, tableRound, chair, bookcaseOpen, lampRoundTable, sideTable, pottedPlant, rugRectangle, loungeChair; 94 KB total) - **Kenney Furniture Kit 2.0** - **CC0** - https://kenney.nl/assets/furniture-kit (source: `F:\3d-asset-packs\kenney_furniture-kit\Models\GLTF format\`; the kit's License.txt is copied as `assets/models/fur_LICENSE_Kenney_CC0.txt`). They replace the box-primitive bed/table/lamp inside homes (the primitives are kept hidden, so interactables/chests/NPC placement are unchanged).
