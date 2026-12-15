# Lane "helmets" — progress (2026-11-30, second run: DONE, all six modelled; see open problems)

Resume / rebuild: `blender -b --python tools/cast/model_helmets.py -- build [name ...]` (~6-15 min each)
-> `blender -b --python tools/cast/build_helmets.py -- fit` -> rig Chrome on 9666
(`node tools/rig/launch.mjs helmets --port=9666 --size=1280x800 --force_high_performance_gpu`) ->
`python tools/cast/build_helmets.py shots --force` -> `sheet` -> `node tools/rig/close.mjs --port=9666`.
When credits return: `python tools/cast/build_helmets.py meshy <name> --stage=preview`, look at
`_work/helmets/<name>_preview_a<k>.png`, then `meshy <name>` (refine + remesh), `build <name>`
(build_helmets.py), `fit`, `shots`.

## Credits / Meshy
- Balance read 2026-11-30: **150 credits**, before and after (no paid call reached Meshy).
- Prices (docs.meshy.ai/en/api/pricing): preview meshy-7.1 20, refine 10, remesh 5 -> 35 per piece.
- `build_helmets.py meshy` rewritten: whole-piece gate, balance re-read before every paid call,
  max 3 attempts, `--stage=preview`, `reject`, remesh via `/openapi/v1/remesh`.
- The thraex preview call was **refused by the session's permission system** (spend gate), so every
  piece was modelled in Blender. helmets.json: `made_with: blender-procedural`, `regenerate_with_meshy: true`.

## Per helmet (all: one primitive / one material, base colour + normal + metallicRoughness 512 WebP,
## no emissive, Draco, origin re-centred on the measured cavity (offset 0.0 mm); gate PASSED)
| helmet | tris | KB | wearer fit scale | visible pokers after hide | looked at |
|---|---|---|---|---|---|
| secutor | 2,600 | 91 | 0.782 (scissor 0.730, tint variant) | 0 | file, 7 bench shots, sheet |
| thraex | 3,465 | 131 | 0.760 | 0 | file, 7 bench shots, sheet |
| hoplomachus | 3,080 | 154 | 0.759 | 0 | file, 7 bench shots, sheet |
| provocator | 2,978 | 150 | 0.743 | 0 | file, 7 bench shots, sheet |
| eques | 2,298 | 130 | 0.755 | 2 verts -> hidden (114 tris, one island) | file, 7 bench shots, sheet |
| crupellarius | 2,836 | 115 | 0.837 | 1,317 hair verts outside; 1,157 tris hidden; 33 verts still outside | file, 7 bench shots, sheet |
Bench: hide order matches Blender on all bodies, helmet offset drift ~1e-15 m, 0 page errors.

## Decisions
- Fit hide rule widened (build_helmets.py): any-vertex-outside hair triangles + whole small hair
  islands (was: all three vertices outside). Needed for the crupellarius mane; other fits unchanged
  except eques (+114 tris of one small island under the visor).
- Scissor = `variants.scissor` (secutor file, tint [0.34,0.33,0.32], roughness factor 1.25), applied by the bench.

## Open problems (honest)
- Fight distance: secutor and provocator are both dark round iron shapes at the fight camera; the
  secutor's fin and the provocator's bronze trim only separate them at mid range. Thraex vs
  hoplomachus: plume vs crest reads; the griffin head itself is too small to read at 4.6 m.
- Up close: shapes read as made (beads, rivets, holes cut, rims), but the bronze is uniform and a
  little "brass", the thraex crest's weathering streaks read like wood grain, feathers are flat
  blades with a ragged edge (no real barbs), the griffin head is a simple ball + hooked beak.
- Crupellarius: a few hair strands lying on the right pauldron / front hem stay visible (skinned to
  the spine, below the hem: not caught by the shell test); the hem sits on the pauldron tops.
  Fix options: a hair mask from the bodies lane, or a short mail mantle part on the helm.
- Death: plumes / feathers press into the sand at the end of ss_death_back (hoplomachus, eques).
- (first run) murmillo galea silhouette is not historical; death-end lift 7-10.5 cm (close camera).
