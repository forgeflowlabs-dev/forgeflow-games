# Burdam v5a ("Grudge holder", shadehold) - asset audit (2026-12-18)

Release candidate: `build/burdam/burdam.glb` (2,239,152 bytes, 2048 webp base colour; copy `build/_burdam_v5a/burdam_2k.glb`).
Source `build/burdam/burdam_raw.glb`. Old live model `build/_old/burdam.glb`. Local test catalog tag `fa` (`live/site/catalog/schema-1/fa`).
Source art: xAI reference set (`concepts/views/final/b_front|b_right|b_back|b_cleaver.png`, sheet `concepts/views/_sheet_b_cut.jpg`), Meshy multi-image-to-3D meshy-7.5 (a-pose, PBR, no image enhancement), remesh 8000, rig, cleaver by image-to-3D. Meshy 61 credits.
Build: `tools/bl_prop_v5.py burdam` (run 1 output kept) -> `THUMB_LATE=-10,10 tools/bl_build.py burdam burdam_v5a` -> `tools/bl_orm.py burdam` -> `LOD_R=0 tools/post.py burdam`.

## Fixes on the way
| Problem (measured) | Fix | Status |
|---|---|---|
| Thumb stood 4.9 cm off the haft (fingers closed, thumb open) | thumb search in `bl_prop_v5.py`; applied late in `bl_build.py` (`THUMB_LATE`) | PARTLY: 3.8 cm |
| Wrapping the thumb in the prop step changed the fist, the carry search jumped to another pose and cast_ult put the cleaver through the hips (38 verts) | thumb applied after all weapon steps; carry back at arm +33 / forearm -8 (`CARRY_AB` override added for safety) | FIXED |
| Full wrap (thumb base Y -50 / Z +60) tore black slivers at the thumb root | search limited to poses with no flipped faces and edge stretch <= 1.3 | FIXED |
| Meshy rig finger bones | already Mixamo fingers under the hand; `bl_rig_fix` not needed | PASS |

## Geometry / textures
| Check | Result | Status |
|---|---|---|
| Triangles | 10,879 (body 8,000, cleaver 2,879) | PASS |
| Degenerate / duplicate / non-manifold | 0 / 0 / 0 | PASS |
| Open edges (welded) | 147 (1.5 m total), 15 shells | INFO |
| Max influences / weight sums off | 4 / 0 | PASS |
| Textures | base colour 2048 webp, normal, ORM (AO mean 0.646, cloth 60 %) | PASS |
| Colour grade | OFF | PASS |
| Size | idle box 1.58 x 2.20 x 0.77 m; head bone 1.87 m (old 1.78 m) | PASS |

## Weapon, hands, limbs (owner requirement)
- Cleaver in the RIGHT fist, heavy blade up, haft end below the fist. Index/middle/ring/pinky closed round the haft (gaps -0.2 to 0.7 cm, 2 index vertices 2 mm inside). Thumb 3.8 cm off the haft. OPEN (minor, not visible at the game camera).
- 0 body vertices inside the cleaver in all 17 clips; clearance >= 3.11 cm in every clip (lowest dash 3.11, attack2/cast_a3/cast_ult 3.6). PASS.
- Every hand, front / left / back / right at the game pitch, idle, run (4 frames), attack1, attack2, Q, W, E, R, dash, death: `shots/burdam_hands_full1-3.jpg` (whole body), `shots/burdam_hands_handR1-3.jpg`, `shots/burdam_hands_handL1-3.jpg` (singles in `shots/hands_burdam/`). No detached, floating, twisted or mirrored hand, foot, head or prop; the cleaver stays in the fist in every frame including the whole death fall, blade up at rest. PASS. (Edge direction in the chops not separately measured: INFO.)

## Timing (strike vs the game's hit moment, 30 fps)
attack1/attack2 +7 ms, Q +2 ms, E +5 ms, R +5 ms (each within one frame); W instant (no strike). PASS.

## Movement
Run natural ground speed 3.60 m/s vs runRefSpeed 3.45 (game measures 3.64 and plays at 0.95x), foot slide 2.0 / 2.3 cm per step. PASS.

## Look (owner)
- In-game panels (Edge, High, game camera; old top, new bottom: idle, run, attack, Q, W, E, R): `shots/ingame_burdam_old_fa.png`, `shots/ingame_burdam_old_fa_zoom.png`.
- On-screen size about the same as the old. The new red coat reads well; the grey ironstone cleaver is much harder to see at the game camera than the old gold blade (in idle it is almost hidden behind him). OWNER: keep as concept, or brighten the blade / add a light edge accent.
