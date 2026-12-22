# render lane notes (audit 2026-12-22)
- Read: PERF.md s19-s28, MAC-ROUND21/22 full reports, renderer.ts, lights.ts, chunks.ts, vegetation.ts, ocean.ts.
- TRACED: chunks.updateBounds hMax includes waterLevel, hMin = sea bed; groundFloorNear = deepest bed -> every sea patch looks a
  ~120 m tall shadow caster -> no cascade culls it. fartrees shadow 7.95M / scene 1.99M = 4.0 = every far tree in all 4 cascades.
- TRACED: no view-frustum culling for trees / far trees / cover (frustumCulled=false, buckets by distance band only).
- TRACED: water sheet draws the SAME patch geometry as the terrain (WATER_SHARE), 1216 tris a patch incl. 192 skirt tris.
- REPORTED (MAC-ROUND8/10): revz=1 was SLOWER on the M5 in 3 of 3 pairs (467-485 vs 717-767 ms) and zpre=1&revz=1 667 vs 550-566. PERF.md
  s27 says "never timed on the Mac": wrong. Those runs were with the old live terrain shader; re-bench, do not count on it.
- TRACED: terrain vertex = 45 floats = 180 B in 13 separate attributes; the shadow twin still reads 132 B + ~30 texelFetch a vertex.
- TRACED: bench.ts focus default is off (bfocus=1 turns it on); BENCH.md table is stale there.
- TRACED: buildings are culled per instance per pass (bldbatch.prepareDraws); people / animals / roads / trees / cover are not.
- MEASURED (node, real ChunkLOD, all-sea world, alt 60 tilt 66 fov 50 1686x963: `_harness/scratch/audit/render/waterraster.mjs`):
  1438 patches, water triangle mean 1.47 px; the 4x MSAA rasteriser runs the water fragment 2.26 x a pixel (5.49 lanes with 2x2 helpers);
  lattice step x4: 1.39 (2.13); x8: 1.21 (1.57). Alt 20: 1.92 (4.14), alt 300: 2.23 (5.38).
- MEASURED (`casters.mjs`, real ChunkLOD + SunShadows.fit + renderer's perCascade arguments): bed at -120 m, sun 26 deg: 2.80
  cascades a patch (Mac 3.02); bed at the water level: 1.89 and 1054 patches instead of 1438. A bed under > 15 m needs none.
- MEASURED (`horizon.mjs`): 8-27 % of the selected patches lie wholly beyond the sea's horizon.
- MEASURED (browser, GL draws stubbed, Ultra 1686x963, the bench landing; `count.mjs --views=land`, out-land.json): 2091 patches, alt 59.7, scene
  terrain 2.54 / fartrees 1.99 / trees 0.62 M, shadow 7.75 / 7.94 / 2.32 M = the Mac's numbers. Of 76,394 far trees 15,165 (20 %) are in view, near
  758 of 3716. Terrain caster draws a cascade 1072 / 1438 / 1775 / 2089 (floor -182..-206 m); 3675 of 6374 (58 %) are bed with >= 15 m of
  water over every cell. Water 1877 patches, 1.062 M px, triangle mean 1.55 px, 2.35 fragment runs a pixel under MSAA (5.64 lanes with helpers).
  Deep bed >= 15 m: 1151 of 2091 scene patches = 1.40 M triangles, 0.49 M px, 2.9 runs a pixel.
- MEASURED (same probe, ?source=lookdev seed 20260, Ultra 1686x963, `count.mjs --tag=look`, out-look.json / report-look-*.txt). "needed" = instances whose
  sphere (r 14 m) meets the cascade's light box and whose shadow can pass the near split:
  view    alt  scene M  tree tris drawn / in view  shadow M  tree casters drawn / needed  terrain caster draws now / fixed
  town    74   6.07     3.81 / 0.34                18.33     12.70 / 1.08                 4609 / 3686
  forest  152  10.49    7.58 / 2.07                31.07     22.75 / 4.74                 6842 / 5370
  city    86   4.32     1.92 / 0.84                14.16     7.57 / 2.30                  5399 / 2803
  fixed = receiver floor clamped to 15 m under the water + no caster under >= 15 m of water.
  Terrain fragment runs a pixel under 4x MSAA: 2.20 town, 2.60 forest, 2.21 city (mean triangle 2.05 / 1.49 / 2.33 px); twice the lattice step: 1.68 / 1.94 / 1.70.
  Heap: terrain pages 316-454 MB, used 803 MB.
- TRACED: GTAO (Ultra: full res, 3 slices x 2 x 6 taps + 5 shadow taps + 16-tap blur) runs over the opaque depth, so over the sea bed under every water
  pixel, and is then thrown away there (aoFactor's depth weight). scene=0 leaves an empty depth: GTAO exits at once, so the Mac's "<= 16.7 ms for all post"
  does NOT contain GTAO.
- MEASURED (land2.log, bench landing again): tree casters drawn 10.26 M, needed 1.16 M (near 0.50, far 0.66); terrain caster draws 6374 -> 2351 with the two
  sea-bed rules (= 7.75 -> 2.86 M). Shadow 18.0 -> about 4.0 M triangles. Water over >= 5 m of depth: 1243 patches, 0.627 M px (59 % of the water),
  runs a pixel 2.16 (5.10 lanes) -> step x4 1.39 (2.11) -> x8 1.21 (1.56). Shore water: 634 patches, 0.466 M px, 2.46 (5.97) -> x2 1.83 (3.44).
- Bench links checked with the game's own parser (`benchcheck.mjs`): no errors, all variants kept. NOT run on a Mac.
