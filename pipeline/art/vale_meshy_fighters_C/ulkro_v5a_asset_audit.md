# Ulkro v5a (shaftlight, spear-thrower) - asset audit (2026-12-18)

Release candidate: `build/_ulkro_v5a/ulkro_2k.glb` (1,810,440 bytes, 2048 webp, meshopt). Uncompressed `build/ulkro/ulkro_raw.glb`.
Old live model `build/_old/ulkro.glb`. Local test catalog tag `rcu` (height 2.06).
Source: xAI references `concepts/final/ulkro_*`; Meshy multi-image-to-3D (meshy-7.5, PBR, a-pose, no image enhancement),
remesh, rig, thrower by image-to-3D. Meshy credits 76 (first chain 61 + re-rig 5 + second remesh 5 + rig 5, see rig repair).
Build: `tools/bl_rig_fix_C.py ulkro` -> `CURL=coupled GRIP_BACK=0.5 tools/bl_prop_v5.py ulkro` ->
`CARRY_IDLE=1 PIN_BAND=0.12 SWING_UP=1 RUN_TARGET=3.5 tools/bl_build.py ulkro ulkro_v5a` -> `tools/bl_orm.py ulkro` ->
`LOD_LOCK=1 LOD_R=0.9 tools/post.py ulkro`. Nine builds (b1-b9); log in RESUME_NOTES.md.

## Problems found and fixed
| Problem (measured) | Fix | Status |
|---|---|---|
| Meshy rigged her with a scrambled skeleton, the same three times (two remeshes): no foot bones, the feet skinned to bones under the FOREARMS, the arm skin on duplicate chains under the HEAD, left hip joint at the front-centre of the pelvis | new local repair `tools/bl_rig_fix_C.py`: Foot/Toe bones added, hips mirrored, every stray weight moved to the nearest real bone (hood to the head, quiver rigid on the chest), stray bones deleted | FIXED (feet, legs, arms, hood and quiver follow the right bones in every clip) |
| Grip on the new mesh: the index-side finger bent 94 deg without reaching the shaft (crumpled spikes) | handle seated shallower (GRIP_BACK 0.5, chosen by a 4-value sweep) | FIXED (two fingers on the shaft at 0.1 / 0.6 mm) |
| Every attack / cast started and ended 16 cm away from the idle hand, the thrower in her thigh (the authoring kept the base clip's shoulder; the game's idle has it at rest) | carry read and authored with the shoulder at rest | FIXED (start / end within 3 cm of idle) - same bug in Kemdo / Nurrow / Odrum, see report |
| The despike safety pass re-keyed the upper arm alone and swung the 1.95 m thrower with it: 0.65 m tip flick in Q | despike keeps the child bones' rotation | FIXED (tool) |
| Wind-ups swept the thrower's tail through her thigh; returns grazed the upper arm (2.0 cm) | early lift-out key (carry orientation held), wide return key, carry hold at 0.93 | FIXED |
| The 24 fps export drops the fractional last frame: W ended 20 cm, R 15 cm off the idle hand | carry reached by 0.93 and held | FIXED |
| attack1 63 ms, Q 150-175 ms late; R 33 ms early; R 0.21 cm off the upper arm | follow-throughs hold the release; Q top tilt 0.05; R lower gather, wide return | FIXED |
| The plain LOD simplify opened 54 seam cracks (0.66 m) on the closed mesh | simplify with locked borders (`LOD_LOCK=1`) | FIXED |

## Geometry / textures
| Check | Result | Status |
|---|---|---|
| Triangles (RC) | 10,928 | PASS |
| Open edges / non-manifold (welded RC) | 0 / 2; 95 winding-flip edges | PASS (2 non-manifold edges, Nurrow's RC has 4) |
| Raw: max influences / bones / clips | 4 / 62 / 17 | PASS |
| Textures | 2048 base colour + normals + baked 1024 ORM (webp) | PASS |
| Idle box W x H x D (unscaled) | 1.39 x 2.10 x 0.65 m (old 1.37 x 2.02 x 0.54) | PASS |
| Sockets | x_dart_tip, x_quiver + standard | PASS |

## Weapon, hands and limbs (owner requirement) - `shots/limbs_ulkro_rc_<clip>.jpg` (front / side / back + hand close-ups)
- Right hand closes round the thrower in every clip, point always up / forward; correct hand per the old model. PASS
- Thumb hangs off the shaft (2.8 cm), the pinky sits 4 mm into the handle (5 verts), the hand is low-poly and looks rough in close-ups. OPEN (owner, close-ups only)
- Wrist cocked hard (about 90 deg) in the overhead wind-ups (attack1 0.2, R) - reads stiff in close-ups, fine at game distance. OPEN (owner)
- Thrower vs body: 0 body vertices inside in all 17 clips; nearest 3.32 cm (attack1). PASS
- Legs, feet, hood, quiver, left arm: attached and facing the right way in idle, run, every attack / spell, dash and death. PASS
- Lore puts the thrower on her LEFT arm; the build keeps the right, as the old model does. OWNER

## Timing (windup 0.21; Q 0.3, W 0.1, E 0.2, R 0.2)
attack1 0, attack2 0, Q 0, W +3, E +5, R -15 ms (each within one frame). PASS

## Motion (exported clips, measured on the dart-tip socket)
Start / end hand within 0-3 cm of idle in every attack and cast. Largest back-and-forth of the tip 0.17 m (E wind-up). PASS

## Movement (`build/_ulkro_v5a/audit.json`)
| Check | New | Old | Status |
|---|---|---|---|
| Run ground speed vs runRefSpeed 3.5 | 3.45 m/s (plays at 1.017x) | 3.11 | PASS |
| Run foot slide per step | 2.0 / 0.9 cm | 7.9 / 7.9 | PASS |
| Jerk rms idle / run / walk / idle->run | 21 / 7,006 / 2,403 / 8,338 | 102 / 7,699 / 4,337 / 8,334 | PASS (idle->run equal to old) |
| Hips bounce run | 2.3 cm | 3.0 cm | PASS |

## Look (owner)
- In game (Edge, High; old top, new bottom): `shots/ingame_ulkro_old_rcu.png`, zoom `shots/ingame_ulkro_old_rcu_zoom.png`.
