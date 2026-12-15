# Lane "kit" — progress (2026-11-30: DONE, 18 pieces; see the open problems)

Resume / rebuild (from `games/colosseum`):
1. `python tools/cast/build_kit.py blazons` (shield paintings + net rope texture -> `_work/kit/*.png`)
2. `blender -b --python tools/cast/model_kit.py -- measure` (grip / shield / arm-blade / belt frames, 11 bodies -> `_work/kit/bodies.json`)
3. `blender -b --python tools/cast/model_kit.py -- build [piece ...]` (~2 min a piece, scutum ~5 min: 4 blazon bakes)
4. `python tools/cast/build_kit.py manifest` (body frames + attach conventions into kit.json) and `python tools/cast/build_kit.py gate`
5. bench: `node tools/rig/launch.mjs kit --port=9666 --size=1280x800 --force_high_performance_gpu`,
   `python tools/cast/build_kit.py shots [piece ...]`, `python tools/cast/build_kit.py sheet`, `node tools/rig/close.mjs --port=9666`

## Pieces (all: one primitive, one material, base colour + normal + metallicRoughness 512 WebP, Draco, no emissive; gate PASSED 18/18)
| piece | tris | KB | length / size | users | looked at |
|---|---|---|---|---|---|
| gladius (ornate, plain) | 768 | 121 (+66 plain maps) | 0.72 m, tip 0.63 from grip | murmillo, secutor, provocator, dimachaerus x2, crupellarius (plain), player | turntable, bench x3 bodies, sheet |
| spatha | 767 | 73 | 0.94 m | player | turntable, bench (secutor) |
| sica | 734 | 49 | 0.72 m (curved, tip 0.64) | thraex, scissor | turntable, bench x2, sheet |
| pugio | 476 | 62 | 0.33 m | retiarius (belt) | turntable, belt close-up |
| rudis | 668 | 46 | 0.68 m | paegniarius | turntable, bench, sheet |
| hasta | 452 | 26 | 2.41 m (tip 1.67 / butt 0.74) | hoplomachus, eques | turntable, bench x2, sheet |
| trident | 700 | 44 | 2.03 m (tip 1.58 / butt 0.45) | retiarius | turntable, bench, sheet |
| contus | 744 | 35 | 3.37 m (tip 2.87 / butt 0.50) | eques (tilt) | turntable, bench |
| labrys | 816 | 67 | 1.05 m, head 0.41 wide | minotaur | turntable, bench, sheet |
| scissor_blade | 732 | 66 | 0.48 m | scissor | turntable, bench, sheet |
| scutum (red_wings, blue_bolts, ochre_border, oxblood) | 1,172 | 69 (+112 variant maps) | 0.66 x 1.02 | murmillo, secutor, provocator, player | turntable, bench x3, sheet |
| parmula (green) | 682 | 57 | 0.50 x 0.56 | thraex | turntable, bench, sheet |
| round_bronze | 775 | 78 | 0.45 dia | hoplomachus | turntable, bench, sheet |
| cavalry | 728 | 62 | 0.60 dia | eques | turntable, bench, sheet |
| practice_board | 620 | 59 | 0.40 x 0.50 | paegniarius | turntable, bench, sheet |
| net_bundle / net_disc / net_drape | 440 / 880 / 880 | 47 / 48 / 49 | disc 2.8 m; drape crown->hem 1.38 m | retiarius | turntables, bench (bundle, drape) |
Totals: 1,056 KB of GLB + 178 KB of variant maps.

## Bench (tools/cast/kit_bench.json; 0 page errors on every load)
- Weapons through the body (capsule round blade / shaft, holding hand excluded): 0 in every pose on every carrier,
  except hasta overhand strike 2 RightForeArm vertices (the forearm on the shaft) and labrys guard 3 minotaur Head vertices.
- Shields: left grip -> bar 3-32 mm on all six shield bodies in guard / strike / block. Board penetration first build:
  forearm 12-40 vertices (guard, block) and upper arm 40-209 (r2l strike) on secutor / thraex / murmillo / provocator.
  FIX (model_kit.py): scutum and parmula boards stood 15 mm off and yawed 12 deg (elbow side away) -> 0 vertices
  everywhere except 1 secutor LeftForeArm vertex. Round, cavalry, practice: 0 from the start.
- Trident: left grip 0.12-0.20 m off the shaft (the left hand holds the net; the runtime IK must not pull a net hand).
- Scissor tube: 29-65 LeftHandIndex vertices outside the tube (the bench's hand is open; runtime closes the fist).

## Decisions
- Gladius / spatha rebuilt from the ornate files with a piecewise remap along the blade (hilt 37 % -> 20 % of the
  length, guard and grip narrowed), decimated to <= 800, re-baked; blades take the kit's procedural steel; spatha flipped
  (the file is upside down: pommel at +Y -- the game held it by the blade) and given a leather grip + iron pommel.
- Lengths: gladius 0.72 (blade 0.56; props.js scaled the old one to 0.82 because its hilt was 0.30 m); trident and hasta
  keep cast.js's tip / butt within 0.1 m; contus tip 2.87 (makeLance 2.78).
- Shields stay in the bench / cast.js shield frame (forearm across the board); the grip bar is placed at the measured
  left grip point instead of moving the frame.
- Bench results go to tools/cast/kit_bench.json (kit.json is written by Blender; no two writers on one file).

## Open problems (honest)
- Fight distance (qc/_sheet_kit.jpg): shields, spears, trident and labrys read in under a second. Swords, the sica and
  the scissor's crescent are 2-3 px wide at 4.6 m: they read as thin lines; the steel picks up the sand and reads tan,
  not bright. The net bundle is a small grey tangle at the fight camera.
- The rebuilt gladius keeps the Meshy file's fantasy shape (crossguard with ball ends, ball pommel): not a Roman
  Mainz / Pompeii hilt. A procedural Roman gladius (gladius_hilt() already exists for the rudis) would be one more piece.
- Spatha keeps decimation facets on the blade; its quillons are still the Meshy file's long curved bar (narrowed).
- Shield bosses are 12-sided: facets show in close-ups. Bronze reads uniform / a little brass (as the helmets).
- Net: rope at 9 cm meshes is thick (1.3 cm) for readability; alpha-tested rope thins out with mipmaps -- needs
  alphaToCoverage or a lower cutoff in the runtime; the drape was simulated on a 1.80 m proxy, not on a body.
- The scissor crescent is single-edged but its honed band is shaded on both rims.
- Not done: grip poses (closed fists) are the runtime's layer; the bench shows open hands.
