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

9. CORRECTION to 1 (2026-12-22, second look at ROUND21): removals do not add up, so the split is a RANGE.
   Full 98.5; P (scene=0&shadows=0, water still on) 64.6; without water, scene and shadows <= 16.7. So water costs 28.2 when removed
   from the full picture but >= 47.9 when it is the only thing left; the ground (with contact shadows, which stop when the
   scene is empty) costs 14.4 (98.5 - 64.6 - 15.8 - 3.7) to ~34. Ground + water together = 62.3 ms = 63 % of the frame.
10. ESTIMATED gain of the geometry fixes at 1686x963 (proportional to the counted work, NOT measured): shadow triangles 18.0 -> 4.0 M =
   up to 12 ms of 15.8; water fragment runs 2.50 -> 1.73 M (-31 %) = 9-15 ms; ground lattice x2 (-24 %) = 3-8 ms. Total 24-35 ms:
   98.5 -> 63-74 ms = 13.5-16 fps. At 2720x1194 the same fixes give about 116-138 ms (7-9 fps); with a 0.67 upscaler on
   top about 60-69 ms (15-17 fps).
11. RE-RUN BY THE LEAD (quiet machine, 20:12-20:22 UTC): bypass.ts (6 of 6 locked powers work when typed, pool 40/40), fire.ts (bound: refused on 2 of 2
   seeds; unbound: hearth day 2.0 / 1.2), gentle.ts (7 of 7 harmful acts allowed, 30 of 30 dead twice, vow b = -1 = unbroken), battle.ts 3 pair (10 dead
   in tick 4889, 0 fight minutes, defenders craft / chore / build), dist.ts (no land route in babel 1, 2, neighbours 1, 3).
12. SPEED TEST: the two tests skipped under load were run on the quiet box. 1000x: skipped again (calibration 4.98 ns/element: this box is ~2.3x slower than
   the one the floors were set on). 1x: FAILED its floor. Controlled comparison, same box, four processes at once, HEAD against the commit that set the
   floors (792c3da5): 1x idle 462/502/682 vs 516/540/695, 1x monsoon 173/179/181 vs 181/195/200, 1000x idle 619/1555/1620 vs 1391/1697/1805, 1000x monsoon
   254/359/387 vs 186/324/526 ticks per CPU second. So no regression beyond ~10 % (within this noise); the floor test cannot
   judge on this machine and its excuse rule misses the case.

13. BENCH LINKS PRACTISED (bench-e2e.mjs, SwiftShader, Low, 640x360; frame times meaningless there). First version was WRONG in three steps and was corrected
   before it was sent: poi:'town' looks for the cell with the most road, and babel has no road on day 0, so steps landed in different
   places (62-78 m, two of them without a building in view); hide=life also hides buildings, so the label is now 'nolife'; speed=1000 in babel fell to 10x during the step
   (the tower's decision card eases the speed), so the fast steps now run in twoworlds-late. The camera now targets settlement 1 of planet 0, which is the same site in
   babel (43 buildings, era 3) and twoworlds-late (63 buildings, era 10) at seed 307987276.
