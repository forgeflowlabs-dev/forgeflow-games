# Nurrow v5a (shaftlight, reverse-grip snuffer blade) - asset audit (2026-12-18)

Release candidate: `build/_nurrow_v5a/nurrow_2k.glb` (1,576,428 bytes, 2048 webp, meshopt). Uncompressed `build/nurrow/nurrow_raw.glb`.
Old live model `build/_old/nurrow.glb`. Local test catalog tag `rcn` (asset `59eee7c982d5-nurrow.glb`, height 2.13 = 1.97 x 1.08).
Source: xAI references `concepts/final/nurrow_{front,right,back,blade}.png`; Meshy multi-image-to-3D (meshy-7.5, 4k, PBR, a-pose,
no image enhancement), remesh, rig, blade by image-to-3D. Meshy credits 61 (multi3d 35, remesh 5, rig check 1, rig 5, blade 15).
Build: `CURL=coupled GRIP_BACK=1.0 tools/bl_prop_v5.py nurrow` -> `PIN_BAND=0.12 SWING_UP=1 RUN_TARGET=3.55 tools/bl_build.py nurrow nurrow_v5a`
-> `tools/bl_orm.py nurrow` -> `LOD_R=0.9 tools/post.py nurrow`.

## Problems found and fixed
| Problem (seen / measured) | Fix | Status |
|---|---|---|
| Meshy rig has a MITTEN hand (only thumb + middle finger bones); the prop tool crashed (no index / pinky chain) | tool reads the knuckle row from the mesh and works with the bones present | FIXED |
| Handle went on the BACK of the hand (palm side guessed from straight fingertips) | palm side from hand anatomy when the fingers are straight | FIXED |
| Fingers swung shut at the knuckle until the tips touched (hook, no wrap); thumb 1.1 cm inside the handle | fist-like closing (all three joints together), thumb opened until clear: fingers 32/32/18 deg, thumb clear by 2 mm | FIXED (loose grip, see owner) |
| Hat brim inside the pommel in the wind-ups of attack2, E, R, crit | wind-ups re-keyed out and forward of the 0.7 m brim | FIXED |
| Death: pommel in the upper arm / shoulder (fist raised to shoulder) | fist kept low, blade let go flat as she lands | FIXED |
| Run too slow (3.27 m/s vs 3.55 ref: plays 1.09x) | stride lengthened x1.10: 3.58 m/s, plays 0.994x | FIXED |
| Strike timing measured on the pommel (reverse grip) and W on the blade (W is a left-hand dart) | timing measured on the blade point and on the left hand | FIXED (tool) |

## Geometry / textures
| Check | Result | Status |
|---|---|---|
| Triangles (RC) | 10,006 (body 7,206, blade + accent 2,800) | PASS |
| Open edges / non-manifold (welded RC) | 12 (6 cm total) / 4; 19 winding-flip edges | PASS (INFO) |
| Raw: degenerate / duplicate / max influences / weights off | 0 / 0 / 4 / 0; 48 bones | PASS |
| Textures | 2048 base colour + normal + baked ORM | PASS |
| Idle box W x H x D (unscaled) | 0.53 x 1.90 x 0.57 m | PASS |
| Sockets / clips | x_hat_rim, x_dart_hand, x_blade_tip + standard; crit clip present; catalog maker refused nothing | PASS |

## Weapon, hands and limbs (owner requirement) - `shots/limbs_nurrow_rc_<clip>.jpg` (idle, run, attack1, attack2, crit, Q, W, E, R, death)
- Right hand: on the handle in every clip, reverse grip (bell pommel up, blade down past the fist), correct hand (right). PASS
- Grip tightness: the mitten fingers bend about 30 deg per joint, touching the handle; a loose fist, not a tight one. OPEN (owner, close-ups)
- Left hand: attached, open; throws overhand in W (Lullaby Dart). PASS
- Blade vs body: 0 body vertices inside in all 18 clips; nearest 3.43 cm (W). Blade never under the floor (lowest 13 cm in death). PASS
- Hat, head, legs: no detached, floating, twisted or mirrored part found in any sheet. PASS

## Timing (windup 0.25 / attackSpeed; Q 0.1, W 0.25, E 0.15, R 0.25)
attack1 +8, attack2 +8, crit +7, Q -12, W 0, E 0, R 0 ms (each within one frame). PASS

## Movement (`build/_nurrow_v5a/audit.json`)
| Check | New | Old | Status |
|---|---|---|---|
| Run ground speed vs runRefSpeed 3.55 | 3.58 m/s (0.994x) | 3.26 | PASS |
| Run foot slide per step | 1.5 / 1.0 cm | 5.8 / 5.8 | PASS |
| Jerk rms idle / run / walk / idle->run | 23 / 8,092 / 2,552 / 9,097 | 234 / 10,109 / 4,319 / 9,892 | PASS |
| Hips bounce run | 2.1 cm | 2.2 cm | PASS |

## Look (owner)
- In game (Edge, High; old top, new bottom: idle, run, attack, Q, W, E, R): `shots/ingame_nurrow_old_rcn.png`, zoom `shots/ingame_nurrow_old_rcn_zoom.png`.
- The old hat is a large pale straw hat that reads clearly from the game camera; the new one is dark navy with gold moths and reads much darker and smaller from above. OWNER: is the darker look acceptable?
- The grip is loose (see above).

## Rebuild 2026-12-18 (current RC) - supersedes the numbers above where they differ
Found while building Ulkro: attacks / casts started and ended 14-23 cm away from the idle hand (shoulder not at rest when authoring), giving
0.21-0.22 m blade-tip snaps at the ends of Q and W. Rebuilt with the shoulder fix (`CARRY_IDLE=1`) and the fixed despike; W's fist moved
7 cm further out (first try came 2.87 cm off the upper arm). Previous RC kept at `build/_diag/nurrow_2k_rc.glb`.
- RC `build/_nurrow_v5a/nurrow_2k.glb` 1,574,644 bytes, 10,006 tris, 12 open edges (0.06 m total, same as before), 4 non-manifold.
- Start / end within 0-12 cm of idle (R start 12 cm is the largest; was 14-23). Largest blade-tip back-and-forth 0.11 m (was 0.22).
- Blade vs body: 0 inside, nearest 3.21 cm (W). Timing: attack 8, Q -12, W 0, E 0, R 0, crit 7 ms (all within one frame).
- Run 3.58 m/s vs 3.55, slide 1.5 / 1.0 cm. Limbs `shots/limbs_nurrow_rc_<clip>.jpg`, in game `shots/ingame_nurrow_old_rcn(_zoom).png` - re-checked.
