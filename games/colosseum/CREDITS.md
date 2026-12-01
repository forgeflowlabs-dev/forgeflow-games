# Colosseum: Sands of Glory — Credits & Licences

## Architecture, crowd, sky, VFX
100% procedural, generated at runtime from the real dimensions of the Flavian
Amphitheatre (`runtime/data/arena_spec.js`). No third-party geometry.

## Animated animals — Sketchfab, CC-BY 4.0
**Attribution is required by licence**, and the licence is only satisfied by
attribution the player can actually reach. The two models whose parts SHIP in
the build — Tiger (as the tiger and the lion) and Panther (as the leopard) — are
therefore named, with their authors, directly on the in-game Credits screen
(`runtime/ui/menu.js`); pointing at this file was not enough, because this file
is not part of the deployed payload.

The remaining rows are evaluation history, kept so the audit trail survives:
Lion and Leopard were rejected (the "leopard" is an anthropomorphic beast-man,
and the lion ships 8 primitives with no attack or run clip), Cheetah has an
animated bounding box that collapses to zero, and the Elephant was never
staged. None of the four are in `assets/`.

| Model | Author | Source |
|---|---|---|
| Lion | Paleo Modelist ([victory_](https://sketchfab.com/victory_)) | [sketchfab.com/3d-models/lion-c1c05eb659b94906b29c4637515f8467](https://sketchfab.com/3d-models/lion-c1c05eb659b94906b29c4637515f8467) |
| Leopard Animated | [anpapa3](https://sketchfab.com/anpapa3) | [sketchfab.com/3d-models/leopard-animated-63697b76b3c944ffae5b6fbdd003fc68](https://sketchfab.com/3d-models/leopard-animated-63697b76b3c944ffae5b6fbdd003fc68) |
| Tiger | Blender Artist ([moizmuhammad373](https://sketchfab.com/moizmuhammad373)) | [sketchfab.com/3d-models/tiger-67bbedd727a047869ef7c7b608445484](https://sketchfab.com/3d-models/tiger-67bbedd727a047869ef7c7b608445484) |
| Cheetah | [planeta-elefante](https://sketchfab.com/planeta-elefante) | [sketchfab.com/3d-models/cheetah-8d3ba32a2ff34acc9b5c590bc06cb561](https://sketchfab.com/3d-models/cheetah-8d3ba32a2ff34acc9b5c590bc06cb561) |
| Panther - blue - animated | [nolanfa](https://sketchfab.com/nolanfa) | [sketchfab.com/3d-models/panther-blue-animated-59a67c581a11429581036740b44f6e02](https://sketchfab.com/3d-models/panther-blue-animated-59a67c581a11429581036740b44f6e02) |
| Elephant animated | [theogilat](https://sketchfab.com/theogilat) | [sketchfab.com/3d-models/elephant-animated-with-transition-animation-466a15d0875b4b60bca2661c155711d5](https://sketchfab.com/3d-models/elephant-animated-with-transition-animation-466a15d0875b4b60bca2661c155711d5) |

All of the above are licensed **CC Attribution 4.0**
(<http://creativecommons.org/licenses/by/4.0/>).
Full upstream manifest: `F:\AssetLibrary\luminascape_pending\animated_replacements\CREDITS.txt`.

## Characters
The default cast (`assets/cast`): bodies generated in-house, rigged with Adobe
Mixamo, animated with Mixamo motion plus clips authored in-house
(`tools/cast/README.md`). The old cast (`?cast=old`, `assets/chars`): Meshy
auto-rigged humanoids from the ForgeFlow shared character set (generated
in-house; see `reference_meshy_char_rig_calibration`).

## Weapons, shields, the net (`assets/props/kit`)
Modelled, baked and exported in-house in Blender by script (`tools/cast/model_kit.py`,
`kit.json` marks each piece `blender-procedural`). The gladius and spatha are rebuilt
from the in-house generated `gladius_ornate.glb` / `spatha_ornate.glb`. No third-party
asset, so no attribution obligation.

## Surfaces / PBR materials
The `.webp` material sets under `assets/tex` are generated in-house by
`pipeline/art/gen_pbr_materials.py`: an xAI base image per material, with the
normal, roughness and AO maps derived locally with numpy/scipy. No third-party
texture is shipped, so nothing here carries an attribution obligation — this
entry exists so the absence is recorded rather than merely assumed.

## Audio
- **Music** — the owner's own Suno generations (`F:\Music`). Tracks are selected
  from albums verified unclaimed by any other ForgeFlow title, per the
  no-duplicate-music rule.
- **Cornu, buccina and crowd** — synthesised at runtime in WebAudio. No library
  on disk contains Roman brass or arena crowd material (verified by regex over
  6,481 audio filenames), so these are built, not sourced.
- **Impacts / UI** — Kenney CC0 one-shots (`impact-sounds`, `interface-sounds`,
  `rpg-audio`; 282 files).

## Engine
[three.js](https://threejs.org/) r172 — MIT.

## Beasts and the horse, rebuilt 2026-11-30 (lane "beasts", `tools/cast/build_beasts.py`)
Derived files: what was kept from the source and what was made in-house. The licences above still apply to
the kept parts, so the in-game Credits screen names nolanfa (panther -> leopard) and moizmuhammad373
(tiger -> tiger_opt and lion), and says the horse and the aurochs are Quaternius CC0 (no obligation, named
anyway). These five files are what the game loads since 2026-11-30 (`runtime/data/roster.js` BEAST_ROSTER
`asset`, `runtime/view/bout.js` BEAST_FILES / MOUNT_FILES); the old `tiger.glb`, `panther.glb`, `bison.glb`
and `warhorse.glb` are no longer loaded. (The "Lion" row of the Sketchfab table above is evaluation history:
the shipped lion is made from the Tiger, not from that model.)

| File | Source (licence) | Kept | Made in-house |
|---|---|---|---|
| `assets/beasts/leopard.glb` | "Panther - blue - animated", nolanfa (CC-BY 4.0) | mesh, UVs, skeleton, skin, all 7 clips | leopard base colour (painted by script), lit material, facing node, 3 authored clips (stand_idle, flinch, death_side) |
| `assets/beasts/tiger_opt.glb` | "Tiger", moizmuhammad373 (CC-BY 4.0) | mesh, UVs, texture, skeleton, skin, all 7 clips (keys reduced) | opaque (alpha cut-out) lit material, facing node, 3 authored clips |
| `assets/beasts/lion.glb` | "Tiger", moizmuhammad373 (CC-BY 4.0) | skeleton, skin, body mesh, UV layout, all 7 clips | lion coat (repainted from the tiger's fur grain), modelled mane (locks) and tail tuft, 3 authored clips |
| `assets/mounts/warhorse_tex.glb` | Horse, Quaternius animated animal pack (CC0) | skeleton, skin, all 13 clips | smoothed body, UV layout, painted bay coat, modelled Roman tack |
| `assets/beasts/aurochs.glb` | Cow, Quaternius animated animal pack (CC0) | skeleton, skin, all 13 clips | smoothed body, lengthened horns, UV layout, painted aurochs coat |

## Fonts

- **Cinzel** — Copyright 2020 The Cinzel Project Authors (https://github.com/NDISCOVER/Cinzel). SIL Open Font License 1.1. `assets/ui/fonts/cinzel-latin.woff2`, licence text `assets/ui/fonts/OFL-Cinzel.txt`.
- **EB Garamond** — Copyright 2017 The EB Garamond Project Authors (https://github.com/octaviopardo/EBGaramond12). SIL Open Font License 1.1. `assets/ui/fonts/ebgaramond-latin.woff2`, `ebgaramond-italic-latin.woff2`, licence text `assets/ui/fonts/OFL-EBGaramond.txt`.

Both bundled with the game (latin subsets), approved by the owner 2026-12-01.
