# surfaces (ground, bark, leaves, walls and roofs as photographs) — report, kept current
Started 2027-01-01 21:45. ON by default; `?scans=0` = drawn by noise alone, as before.

## 1. What today's pictures were
There were none to replace, except the leaves: ground, bark, walls and roofs are noise worked out per pixel.
| surface | pictures | reads a pixel | work |
|---|---|---|---|
| ground (terrainmat / groundfloor) | 0 | 0 in the surface function; 3 (the tile cache) where a tile shows it | 40-125 noise values a texel, once per tile or per pixel near the eye |
| bark (vegetation.ts) | 0 | 0 | 2 noises |
| leaves (leaftex.ts) | one painted 512x512 atlas, 4 tiles of 256 px, 1.3 MB | 2 of the same place | |
| walls, roofs (buildingmat.ts) | 0 | 0 | 2-12 noises / cell searches |
So "pictures replace pictures" became "one read replaces 5 to 20 noise values".

## 2. What was built
- `_harness/surfaces.json` (the list: private scan + CC0 piece per layer, sha256), `_harness/fetch-surfaces.mjs` (fetch, check, bake, compress, pack; refuses when git
  would not ignore the private output), `_harness/surfaces-bake.py` (one layer), `_harness/surfaces-leaves.py` (foliage atlas from photographed leaves and twigs).
- A layer is the scan divided by its own mean: the game's biome colours are multiplied by it, so from 200 m and from orbit a world looks as before. Patches
  wider than a quarter of the tile are evened out (else the repeat shows). The scan's height is laid into the brightness; the game takes the bump from it.
- `src/render/gen/scans.ts` (loader), `scans.worker.ts` (Basis transcoder of three.js, Apache 2.0), `scanpack.ts` (file format). Private packs (`private/*.scan`) when
  the build machine has them, else the CC0 ones in `src/render/gen/scans/`. Starts after the 12th frame, one layer a frame goes up in the uploads slot. Without texture
  formats, packs or network the drawn surfaces stay.
- Ground: `src/render/planet/scanground.ts`, used by `terrainmat.ts` evalTerrain and `groundfloor.ts`; tiles are baked anew when the pictures arrive (`tcache.ts`).
- Bark: `treegen.ts` gives stems coordinates (layer, turns, length), `vegetation.ts` one read for the two noises. Leaves: `leaftex.ts` leafUniform.
- Walls and roofs: `src/render/life/scanwall.ts` (table surface id -> picture, for lane town), one call in `buildingmat.ts` surfaceOf.
- `src/ui/credits.ts`: Basis Universal (Apache 2.0) and Poly Haven (CC0). Player-facing words: only these two entries.
- Edits in other lanes' files: `tcache.ts` (tiles go stale when the ground pack arrives; the bake hands on the pixel's two axes), `renderer.ts`
  (one line starts the loader), `groundcover.ts` (shared leaf uniform), `buildingmat.ts` (one block in surfaceOf). Lane town already builds on the loader ('things').

## 3. Which picture went where
Own = Quixel Megascans from the owner's stores, only in `private/` (git-ignored); CC0 = Poly Haven, in the repository, used by a build without `private/`.
| layer | own | CC0 |
|---|---|---|
| turf / straw | lawn_grass_sbykrmp0 / grass_dried_olrhw0 | leafy_grass / withered_grass |
| needles / leaves | pine_forest_floor_wjxsbax / (CC0 in both sets, the scan had no clear leaves) | forrest_ground_03 / dry_decay_leaves |
| soil / gravel | dark_soil_scmlbap0 / gravel_on_soil_okosdmp0 | farm_soil / rocky_trail |
| sand / snow | rippled_sand_vd3lecfs / windswept_snow_uephfgudy | aerial_beach_01 / snow_02 |
| cliff / stone | icelandic_cliff_tdwlcc1l / raw_granite_rock_tk3kfb0ew | rock_face_03 / worn_rock_natural_01 |
| bark oak, pine, birch, smooth | vmcjdbyfw, sf4nfh0b, ugblaadn, wf4ifbhn | bark_brown_02, pine_bark, japanese_sycamore, fever_tree_bark |
| plaster, mud, mudbrick | ubqnfetaw, vcekefjlw, tkvjcaocw | clay_plaster, medieval_wall_01, castle_brick_07 |
| fieldstone, ashlar, planks | tf5kff3l, te4sfjrl, tjtkfjkfw | stacked_stone_wall, rustic_stone_wall, weathered_planks |
| thatch, tiles, shingles, slate | tlogdeocw, tfrneges, tmllfixn, tbjjcgor | thatch_roof_angled, clay_roof_tiles_02, roof_slates_02, grey_roof_tiles_02 |
| cobbles (packed, no user yet) | tlimejvew | cobblestone_floor_01 |
| leaf atlas | - | leaves of island_tree_01, shrub_03, twigs of fir_tree_01 (both sets) |
The stores' entry.json files still say "until Epic confirms"; the coordinator passed on that the owner has the permission.

## 4. Cost (measured: `window.__SCANS__`, file sizes)
| | download | graphics memory |
|---|---|---|
| own set | ground 6.90, bark 2.58, walls 6.49, leaves 0.39, transcoder 0.53 = **16.9 MB** | **75.5 MB** (25 layers + atlas) |
| CC0 set (in the repository 14.8 MB) | 15.3 MB | 75.5 MB |
Before: 0 MB download, 1.4 MB (painted atlas; kept, far crowns take their colours from it). Lane town's 'things' come on top (2.8 MB / 22.4 MB).
My share was ~15 MB / ~90 MB: download 1.9 MB over, memory 14 MB under.
Reads a pixel: ground from a tile 3, as before; ground drawn live or baked 1 read a picture (2 in a patch border, at most 2 pictures of one kind blended, rock 2);
bark 1 where there were 2 noises; leaves 2, as before; walls and roofs 1 where there were cell searches. The old drawing used NO pictures there,
so "no more reads than today" holds for tile ground and leaves only; elsewhere arithmetic was traded for a read. **Frame time is NOT measured**: this machine renders
in software. Check on a real card: `?scans=0` against default, at 2 m in a village and in a forest.
