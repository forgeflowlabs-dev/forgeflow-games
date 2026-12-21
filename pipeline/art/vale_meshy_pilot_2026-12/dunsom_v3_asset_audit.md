# Dunsom v3 (mage) - asset audit (2026-12-16)

File audited: `build/dunsom/dunsom.glb` (475,480 bytes). Local test copy: `live/site/catalog/assets/adbd099ab08b-dunsom.glb`.
Uncompressed source: `build/dunsom/dunsom_raw.glb`. Old live model: `build/_old/dunsom.glb` (1,170,244 bytes).
Source: Meshy image-to-3D from concept `dunsom_v3_wc.jpg` (concept retried free until clean: lantern hangs from the crook at hand height, hand grips the shaft, chunky, legged, no robe), one Meshy attempt, 20 credits. Build: `blender -b -P tools/bl_build.py -- dunsom dunsom_v3`, then `tools/post.py dunsom`.

Evidence files: `build/dunsom/v3_checks.json`, `build/dunsom/timing_table.json`, `build/dunsom/validate_dunsom.txt`, `build/dunsom/inspect_dunsom.md`, stride/smoothness runs.
Sheets: `shots/oldnew_ingame_dunsom.jpg` (in game, old top / new bottom), `shots/_dun_b8.jpg` (cast poses, viewer), `shots/lod_check_dunsom.jpg`.

Status key: PASS; FIXED; OPEN; OWNER; INFO.

## Validation
- Final GLB: 0 errors; 1 warning `NODE_SKINNED_MESH_NON_ROOT`; info: meshopt not validated. PASS.

## Textures / materials
| Check | Result | Status |
|---|---|---|
| Base colour | WebP 1024 (79.6 KB) | PASS |
| Accent | lantern faces on the `accent` material (runtime tint) | PASS |
| Palette | calm navy/purple robe-coat, tan crook, red boots; no cape, no long robe | PASS |

## Geometry
| Check | Number | Status |
|---|---|---|
| Triangles | 10,458 after LOD 0.67 (raw 15,561) | PASS |
| LOD look | identical to full mesh (`shots/lod_check_dunsom.jpg`) | PASS |
| Degenerate / duplicate / non-manifold (raw) | 0 / 0 / 0 | PASS |
| Idle box W×H×D | 1.415 × 2.257 × 0.913 m; old 1.472 × 2.50 × 0.959 | PASS |
| `art.height` in local catalog | 2.05, scale 1 | PASS |
| Bones | 75 | INFO |

## Weapon (crook + lantern)
| Check | Result | Status |
|---|---|---|
| Segmentation | "second crook" bug (inner shell missed by the mask) fixed by the island rule in `v3x_weapons.segment`: weapon verts 1,205 -> 2,063 | FIXED |
| Fist | finger pieces skinned to aux bones made rigid with the hand (+144 verts); idle clearance 0.18 -> 4.08 cm | FIXED |
| Carry | in 5 cm, up 9 cm; crook foot 0.12 m off the floor at rest; rest width 1.73 m | PASS |
| Sockets | `prop.R`, `x_crook_hook`, `x_crook_foot`, `x_lantern` | PASS |

## Penetration, jitter, ground
- All 17 clips: **0 body vertices inside the crook**. Minimum clearance 1.04 cm (cast_a3), others 2.5-16.9 cm. PASS.
- Weapon lowest ≥3.0 cm in every clip. PASS.
- Body grounded in every clip. PASS.
- Jitter: attacks 4.0 / 4.5 cm, cast_a1 7.0, cast_a2 7.5, cast_a3 3.65, ult 6.0. PASS.

## Animation
| Check | New | Old | Status |
|---|---|---|---|
| Key rate | 30 fps, LINEAR | mixed | PASS |
| Idle jerk rms / p99 | 24 / 103 | 225 / 634 | PASS |
| Run | 6,201 / 15,413 | 6,482 / 16,000 | PASS |
| Walk | 2,287 / 4,981 | 3,021 / 10,363 | PASS |
| Idle→run | 7,609 / 26,343 | 8,909 / 29,835 | PASS |
| Hips bounce run | 2.1 cm | 3.6 cm | PASS |
| Foot slide run | 2.1 / 3.1 cm | limit 3 cm | OPEN (0.1 cm over) |
| Foot slide walk | 4.1 / 4.3 cm | limit 3 cm | **OPEN (fails)** |
| Loop gap | 0 | | PASS |
| Cast timing (95% of hook-tip travel) | attack1/2 0.359 s vs 0.359 (0 ms); cast_a1 0; cast_a2 −27 ms (under one 34 ms frame); ult 0; cast_a3 castTime 0 | | PASS |

Rejected experiment: `PIN_SOFT_WALK=1` made walk slide worse (20.5 / 4.5 cm) and walk jerk worse (8,939 / 31,922). Not adopted.

## In-game check (`shots/oldnew_ingame_dunsom.jpg`)
- Idle, attack and run read clearly at the game camera; one crook, lantern at hand height, hat clear of the crook.
- The q/w/e/r columns did NOT catch cast poses in game (casts not triggered in those frames); casts were checked in the viewer sheet `shots/_dun_b8.jpg` and by measurement.

## Verdict
**Good to go to owner review; one real defect open: walk foot slide 4.1-4.3 cm (limit 3), run 3.1 cm.** Everything else meets or beats the old model: zero crook penetration in all clips, exact cast timing, smoother in every clip, 59% smaller file.


## Follow-up round (2026-12-16, evening) - supersedes the numbers above where they differ

Shipped local test copy now: `live/site/catalog/assets/ee39e5597900-dunsom.glb` (475,248 bytes, 10,458 tris, validator 0 errors). Build log `build/_log_dunsom_v3_b9.txt`. All 17 clips still 0 body vertices inside the crook.

**The walk foot slide was a checker error, not a model fault.** The game measures the walk's planted speed over 0.6-3 m/s (`stride.ts` LOCO.walkRange); our `stride_check.html` searched 1.5-6 m/s (the run's range), so Dunsom's 1.40 m/s walk was clamped to 1.5 and showed 4.1-4.3 cm of slide the game never plays. Measured the game's way the b8 walk slid 1.2 / 1.2 cm. `stride_check.html` now uses the walk range for the walk and also runs the game's run/walk blend test (blendSlipPct, the game drops the walk above 15 %): Dunsom 3.7 %, Lisvel 2.9 %, Ardit 2.5 % - all keep the walk.

| Item | b8 | b9 (shipped) | Old model | Status |
|---|---|---|---|---|
| Run foot slide | 2.1 / 3.1 cm | 1.8 / 2.6 cm | | FIXED (under 3 cm) |
| Walk foot slide (game's range) | 1.2 / 1.2 cm | 1.5 / 1.6 cm | | PASS |
| Run jerk rms / p99 | 6,201 / 15,413 | 6,146 / 15,770 | 6,482 / 16,000 | rms better, p99 +2.3 % (still better than old) |
| Walk jerk | 2,287 / 4,981 | 2,105 / 4,449 | 3,021 / 10,363 | PASS (better) |
| Idle->run jerk | 7,609 / 26,343 | 7,596 / 25,249 | 8,909 / 29,835 | PASS (better) |
| Timing | | attacks 0 ms, cast_a1 0, cast_a2 -27 ms (under one frame), ult 0 | | PASS |

Fix used: height-eased foot pin (`bl_build.py` PIN_EASE_H). Not a strict "everything improved": run p99 rose 2.3 % and walk slide rose 0.3 cm while the failing run slide and every rms number improved.
