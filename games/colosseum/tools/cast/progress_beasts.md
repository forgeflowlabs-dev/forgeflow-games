# Lane "beasts" — progress (2026-11-30: all five built, checked, looked at; see open problems)

Rebuild everything (from `games/colosseum`, ~6 min): `python tools/cast/build_beasts.py src` (sources from git HEAD)
-> `python tools/cast/build_beasts.py all` (Blender prep -> paint -> assemble -> check -> Blender QC renders).
Bench: `node tools/rig/launch.mjs beasts --port=9777 --size=1280x800 --force_high_performance_gpu`,
`python tools/cast/build_beasts.py shots`, `node tools/rig/close.mjs --port=9777`. A rebuild is reproducible
(second full run wrote the same sizes to the byte-count shown below).

| file | tris | KB (source KB) | clips | max joint error vs source (20 samples/clip) | looked at |
|---|---|---|---|---|---|
| assets/beasts/leopard.glb | 1,026 | 331 (787) | 7 source + 3 authored | 0.27 deg | qc renders, strips, 8 bench shots |
| assets/beasts/tiger_opt.glb | 4,650 | 600 (4,310) | 7 + 3 authored | 0.39 deg | strips, 8 bench shots |
| assets/beasts/lion.glb | 7,994 | 559 (4,310) | 7 + 3 authored | 0.39 deg | qc renders, 8 bench shots |
| assets/mounts/warhorse_tex.glb | 8,002 | 391 (1,045) | 13 | 0.45 deg | qc renders, 7 bench shots |
| assets/beasts/aurochs.glb | 6,600 | 296 (306) | 13 | 0.36 deg | qc renders, 8 bench shots |

All: one primitive / one material (`ingest_assets.mjs gate` PASSED on a folder of only these five), Draco,
WebP, lit metallic-roughness, no KHR_materials_unlit, no BLEND (tiger/lion MASK for the ruff/whisker cards),
joint world positions within 0.25 % of model size of the source at every sample. 0 bench page errors.

## Done
- Leopard: panther mesh/UVs/skin/clips kept; base colour painted in 3D (broken-ring rosettes, spots, cream
  under-parts, ringed tail with black tip, dark ear backs, amber eyes on the eye islands, pink-grey nose) + AO.
- Tiger: own texture kept, MASK not BLEND, lit, animation 130,759 -> 13,542 keys (incl. authored clips).
- Lion: tiger body + skin + clips; procedural tawny coat (tiger fur grain kept, stripes in-painted out),
  199 modelled mane locks + 10-lock tail tuft, inverse-skinned from the standing pose, weighted to neck/head/chest.
- Warhorse: smoothed body (CC subdivide + collapse), new UVs, bay coat with black points, blaze; modelled tack:
  red cloth + gold border + turned hem, padded four-horned saddle with bronze tips, girth, breast strap with
  3 phalerae + 6 studs, bridle (cheek/crown, browband, noseband), bronze bit rings, reins to the pommel.
- Aurochs: smoothed body, horns stretched 1.5x and curled forward/up, dark coat, eel stripe, mealy muzzle,
  pale horns with black tips.
- Cats face +Z now (a `<species>_facing` node): the source panther faced +X and the tiger -X while the
  Actor assumes +Z (horse/aurochs/humans) -- they walked sideways in the game.
- Authored for the cats (the sources have no standing idle, flinch or death): `stand_idle`, `flinch`, `death_side`.

## Open problems (honest)
- Lion mane up close reads as layered flat blades (pine-cone shingles), not hair; fine at fight distance.
  Belly keeps two faint grey blotches where the widest tiger stripes were in-painted.
- Leopard mesh is the source's 1,026 triangles: faceted hips/legs visible at close range (task: keep mesh).
- Authored death_side: animals end on their side with the upper legs lifted (reads dead, a little stiff);
  Blender renders do not show the roll (it is on the facing node, which Blender imports as a separate action) --
  judged in three.js only.
- Aurochs `Death` (source clip) ends 0.31 m below the sand; warhorse `Death` 0.075 m (source clips; the game
  grounds once at spawn).
- Horse legs got thinner from the subdivision (Quaternius legs were already thin).
- The game's `repairMeshyMaterial` forces metalness 0 / roughness 0.78: the horse's bronze loses its metal.
