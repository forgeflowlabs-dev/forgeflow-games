# Ervet v5a ("Glass blade", shadehold) - asset audit (2026-12-18)

Release candidate: `build/ervet/ervet.glb` (1,945,864 bytes, 2048 webp; copy `build/_ervet_v5a/ervet_2k.glb`).
Source `build/ervet/ervet_raw.glb`. Old live model `build/_old/ervet.glb`. Local test catalog tag `fb` (Burdam + Ervet).
Source art: xAI views `concepts/views/final/e_front|e_right|e_back|e_sword.png`, Meshy multi-image-to-3D meshy-7.5 (a-pose, PBR, no image enhancement), remesh 8000, rig (Mixamo fingers present, no rig fix), sword by image-to-3D. Meshy 61 credits.
Build: `tools/bl_prop_v5.py ervet` -> `tools/bl_build.py ervet ervet_v5a` -> `tools/bl_orm.py ervet` -> `LOD_R=0 tools/post.py ervet`.

## Fixes on the way (6 builds)
| Problem (measured) | Fix | Status |
|---|---|---|
| Sword gripped edge-out: the 31 cm crossguard came within 0-1 cm of the upper arm in every swing; R and death went into the body | Edge forward (a normal sword grip); guard placed from the prop's widest slice | FIXED |
| Blade used as the accent: the whole low-poly blade turned flat dark | Accent moved to the crystal pommel | FIXED |
| The 16 cm crystal pommel hit the forearm cuff in wind-ups (0.0-0.3 cm) | Fist moved down the grip (0.21 -> 0.17); part below the fist shortened 20 -> 11 cm; wind-ups re-keyed with the blade cocked back over the shoulder instead of straight up in line with the raised forearm (a 90 deg wrist bend); R ends with the blade level overhead | FIXED |
| Post step flipped the 71 pommel triangles ("inside-out shell" test on a face subset): 23 winding flips | `tools/surface_post.mjs` skips the accent primitive | FIXED (0 flips) |

## Geometry / textures
| Check | Result | Status |
|---|---|---|
| Triangles | 10,987 (body 8,000, sword 2,987) | PASS |
| Degenerate / duplicate / non-manifold / winding flips | 0 / 0 / 0 / 0 | PASS |
| Open edges (welded) | 127 (1.49 m), all from the Meshy sword prop | INFO |
| Max influences / weight sums off | 4 / 0; 83 bones, 17 clips | PASS |
| Textures | 2048 webp base colour, normal, ORM (AO mean 0.636) | PASS |
| Colour grade | OFF | PASS |
| Size | idle box 1.15 x 2.26 x 0.62 m (old 1.45 x 2.12 x 0.78); head bone 1.83 m (old 1.83); grounded in all clips | PASS |

## Weapon, hands, limbs (owner requirement)
- Greatsword in the RIGHT fist, point up at rest, pommel down, edge forward. Index/middle/pinky closed on the grip (0.1-0.3 cm); ring 3.3 cm (at full bend, Meshy glove shape); thumb across the grip (4 vertices up to 1.2 cm into the leather, hidden inside the fist). OPEN (minor): ring gap.
- Sword to body clearance at least 3.5 cm in all 17 clips, 0 body vertices inside the sword (idle 3.57, run 5.03, attacks 3.63, Q 3.58, W 3.63, E 4.12, R 3.63, death 6.43, dash 3.58). PASS.
- Every hand, front / left / back / right at the game pitch, idle, run (4 frames), attack1, attack2, Q, W, E, R, dash, death: `shots/ervet_hands_full1-3.jpg`, `shots/ervet_hands_handR1-3.jpg`, `shots/ervet_hands_handL1-3.jpg` (singles in `shots/hands_ervet/`). The sword stays in the fist in every frame including the whole death fall; no detached, floating, twisted or mirrored hand, foot, head or prop. The left hand is open and empty. PASS. (Some right-hand close-ups at yaw 90 in idle/run show the skirt: the camera is inside the body there, not a defect.)

## Timing (strike vs the game's hit moment, 30 fps)
attack1/attack2 +7 ms, Q (Heavy Arc) 0 ms, E (Shatter) 0 ms, R (Whole Again) +5 ms (each within one frame); W (Glass Guard) no strike. PASS.

## Movement
Run natural ground speed 3.11 m/s, the game measures 3.09 and plays it at 1.12x (runRefSpeed 3.45), foot slide 1.3 / 0.9 cm per step. PASS. Walk slide 62-69 cm at the 3.45 ref: INFO (walk is not used at move speed).

## Look (owner)
- In-game panels (Edge, High, game camera; old top, new bottom: idle, run, attack, Q, W, E, R): `shots/ingame_ervet_old_fb.png`, `shots/ingame_ervet_old_fb_zoom.png`.
- Same height on screen, slimmer than the old one. Blue-steel armour with a violet glass sword and purple cloth, against the old pink-and-teal. OWNER: judge the colour change and the slimmer build.
- Clips: the base clips are Mixamo-free plus authored sword keys. In the in-game Q/E/R columns the capture moment is mostly the recovery pose: INFO.
