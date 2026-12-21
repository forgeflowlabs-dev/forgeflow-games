# Sukri v5a (lampglass, "Rim wanderer") - asset audit (2026-12-17)

Release candidates: `build/sukri/sukri_2k.glb` (1,583,520 bytes, 2048 webp) and `build/sukri/sukri_4k.glb` (3,589,172 bytes, 4096 webp).
Uncompressed source `build/sukri/sukri_raw.glb`. Old live model `old/sukri.glb`. Local test catalog tag `b1` (`live/site/catalog/schema-1/b1`), art.height 1.72, scale 1.
Source: xAI reference set (front + right + back views, staff prop separately; `shots/sukri_reference_set.jpg`), Meshy multi-image-to-3D (meshy-7.5, 4k, PBR), remesh 8000, rig, staff by image-to-3D. Meshy credits 61; xAI $0.40.
Build: `tools/bl_rig_fix.py sukri` -> `tools/bl_prop_v5.py sukri` -> `RUN_TARGET=3.5 tools/bl_build.py sukri sukri_v5a` (log `build/_log_sukri_b5.txt`) -> `tools/bl_orm.py sukri` -> `LOD_R=0.9 tools/post.py sukri`.

Status key: PASS; FIXED; OPEN; OWNER; INFO.

## Fixes made on the way
| Problem (measured) | Fix | Status |
|---|---|---|
| Meshy SmartRig gave no Mixamo finger bones; fingers skinned to aux chains under a palm bone hanging off the FOREARM (would not follow the wrist); `bl_prop_v5` crashed `IndexError` in `krow()` | `tools/bl_rig_fix.py`: palm re-parented under `mixamorig:<S>Hand`, chains renamed Thumb/Index/Middle/Ring/Pinky by rest geometry (thumb = root nearest wrist, index = nearest thumb tip). Original kept as `meshy/sukri/rigged_meshy.glb` | FIXED |
| Dunsom's crook keys (reused in b1) threw the staff 1.6 m in one frame in cast_a1: top speed 49.8 m/s, jitter 131 cm | Sukri's own AUTH keys (Q underhand toss and E overhand throw with the free hand, W hook reach + haul back, R raise + plant): cast_a1 top speed 2.67 m/s, jitter 0.81 cm | FIXED |
| Run stride 2.98 m/s vs runRefSpeed 3.4 (short legs); the fit only tried shorter strides | +10 % leg swing, then cadence: loop 17 -> 16 frames. Band re-measure hid the speed-up (one more slow edge frame enters the 3 cm stance band); time scaling is exact, so v/c is used | FIXED |

## Validation / geometry / textures
| Check | Result | Status |
|---|---|---|
| glTF-Validator (2K) | 0 errors; 1 warning `NODE_SKINNED_MESH_NON_ROOT` (same as pilot); meshopt not validated | PASS |
| Triangles | 10,033 after LOD 0.9 (raw 11,118: body 8,000, staff 2,805, cup 313) | PASS |
| Degenerate / duplicate / non-manifold (raw) | 2 / 0 / 2 | INFO |
| Max influences / weight sums | 4 / 0 off | PASS |
| Bones / clips | 90 / 17 | INFO |
| Idle box W×H×D | 1.08 × 1.78 × 0.61 m (old 1.42 × 1.64 × 0.74) | PASS |
| ORM | AO mean 0.663; cloth 39 %, leather 55 % (Dunsom 41 / 52 %) | PASS |
| Accent | `accent` material on the glowing cup (286 faces) | PASS |
| Sockets | standard + `x_cup`, `x_cord`, `x_staff_top` (catalog maker refused nothing) | PASS |

## Weapon (staff)
- 0 body vertices inside the staff in all 17 clips. Clearance ≥ 3.5 cm in every clip except victory 2.72 cm (Mixamo clip, arm locked). Victory: OPEN (0.3 cm under the 3 cm target).
- Staff lowest ≥ 3.3 cm in every clip. PASS. Body grounded in every clip. PASS.
- Grip: 4 fingers closed round the shaft (gaps 0.03-2.7 cm, 0 inside); thumb straight, 5 vertices inside the handle. OWNER (minor look).
- Orientation at the game camera: crook + glowing cup at the top, cup hanging outward; reads as the concept. PASS.

## Timing (catalog: attack windup 0.23 / speed; Q 0.25, W 0.15, E 0.25, R 0.4)
| Clip | Strike in game | Expected | Diff |
|---|---|---|---|
| attack1 / attack2 | 0.365 s | 0.365 s | 0 ms |
| cast_a1 (Q, key) | 0.271 s | 0.25 s | +21 ms (= 1 frame) |
| cast_a2 (W, haul) | 0.150 s | 0.15 s | 0 ms |
| cast_a3 (E, key) | 0.271 s | 0.25 s | +21 ms (= 1 frame) |
| cast_ult (R, plant) | 0.405 s | 0.40 s | +5 ms |
All within one frame. PASS.

## Movement / smoothness (`build/sukri/stride.json`, `smooth.json`)
| Check | New | Old | Status |
|---|---|---|---|
| Run natural ground speed | 3.41 m/s (catalog 3.4; plays at 0.991×) | | PASS |
| Foot slide run / walk per step | 2.3 / 1.1 cm; 2.5 / 1.7 cm | limit 3 cm | PASS |
| Jerk rms idle / run / walk / idle→run | 24 / 7,189 / 2,422 / 8,383 | 451 / 12,981 / 8,122 / 13,019 | PASS |
| Hips bounce run | 2.6 cm | 2.4 cm | PASS |
| Loop gap | 0 | | PASS |

## Look (owner)
- Panels: `shots/ingame_sukri_old_b1.png`, `shots/ingame_sukri_old_b1_zoom.png` (Edge, game camera; old top, new bottom: idle, run, attack, Q, W, E, R), close-ups `shots/sukri_close_panel.jpg`, `shots/sukri_close_panel2.jpg`.
- The new Sukri is a realistic stocky wanderer (head bone 1.31 m, hips 0.85 m); the old was chibi (head 1.16, hips 0.51, huge hood). At the top-down camera the new one covers less screen than the old one. A catalog `scale` of ~1.1 would be the cheap knob if the owner wants more presence. OWNER.
- Cast poses are hard to tell apart at the game camera (same for the old model). INFO.
