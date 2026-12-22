# LEAD — re-analysis of the owner's Mac files (2026-12-22). Every number is from the named file unless marked ESTIMATE.

1. FRAME BUDGET, Ultra, M5, 1686x963, landing 59.7 m, fixes on = 98.5 ms (ROUND21, 3 repeats, medians):
   water 28.2 (water=0) · shadows 15.8 (shadows=0) · trees+cover+life in view 3.7 (hide=) · everything that is not ground /
   trees / water / shadows <= 16.7 (scene=0&shadows=0&water=0 sits ON the 60 Hz cap, so only an upper bound) · the rest,
   ~34+ ms by subtraction, is the GROUND surface (raster + cached shading + 4x MSAA). MSAA itself 13.3 (msaa=0), spread over
   all of these. So after the cache the ground is still the largest item, then water.
2. RESOLUTION: 98.5 -> 41.8 at half per axis. Two-point split: 22.9 fixed + 46.6 ms per megapixel (range over repeats 22.4-23.0 /
   45.3-46.6). CAVEAT: at half resolution the LOD also drops triangles (25 M -> 14 M; shadow 17.6 -> 10.1 M), so part of the
   'per pixel' cost is geometry. ESTIMATES from it, Ultra on the M5: site frame 888x500 dpr 1: 44 ms (23 fps); dpr 2: 106 ms (9.5);
   MacBook's own Retina size 2720x1194: 174 ms (5.7 fps); 1440p 195 ms; 4K 409 ms (2.4 fps). maxDpr is 2 on Ultra.
3. THE hide= TEST UNDERCOUNTS TREES: with hide=veg,cover,life shadow triangles stay 17.56 M (fartrees 7.95 + trees 1.93 = 56 %): hidden
   trees still cast. True cost of trees = 3.7 + their share of the 15.8 ms shadow pass: NOT measured. Need shadow-only switches.
4. COVERAGE HOLE: of ~163 Mac perf reports (rounds 14-22) all but 2 are ONE view: babel landing, 60 m, day 1, 1x, Ultra, no buildings
   and no people in the 'tris by layer' lines. No busy town, forest, storm, night with lamps, late era, 100x / 1000x, no
   other preset since the fixes. The 2 others are accidents in ROUND22 (steps 6 and 12).
5. MOVING CAMERA = CPU-BOUND: ROUND22 step 6 (camera went 13 m -> 13.7 km -> back; ground and shadows OFF): main 36.7 ms/frame = 56 % of
   wall, 70 long tasks = 6.5 s of 15 s, worst frame 234 ms; 9189 patches built (40-111 a frame, preset budget 24);
   post|bufferData 16.6 ms/frame (max 137), uploads|bufferSubData 7.6 ms/frame (max 88). One recording only, but it is
   the zoom every player does first.
6. PRESETS were compared once, before the fixes (ROUND9): Ultra 1.6 fps, High 3.8 (same resolution: 2.4x), Medium 3.5, Low 6.2;
   Ultra in a 600x363 window 9.0. Not re-measured since: unknown what High gives today.
7. The lighter-preset OFFER the owner approved on 2026-11-15 does not exist in src/ (grep in app.ts, main.ts, ui/).
8. CDN (checked live 2026-12-22): brotli on (main script 3.33 MB -> 1.06 MB on the wire, 3.4 s from here). On the PREVIEW prefixes
   (genesis-next / -preview, the links the owner and the friend used) all 11 .js files are `no-store`: every visit downloads and
   compiles again. workers/games-cdn/src/index.js:85 gives `immutable` only to the prefix `genesis/` (the release address). Low.
