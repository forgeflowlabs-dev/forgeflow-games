# surfaces (ground, bark, leaves, walls and roofs as photographs) — report, kept current
Started 2027-01-01 21:45. Switch: `?scans=0` = drawn by noise alone, as before; `?scans=1`.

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
