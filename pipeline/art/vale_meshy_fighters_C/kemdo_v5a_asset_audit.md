# Kemdo v5a (grovehunter, glaive) - asset audit (2026-12-18)

Release candidate: `build/_kemdo_v5a/kemdo_2k.glb` (1,916,424 bytes, 2048 webp, meshopt). Uncompressed `build/kemdo/kemdo_raw.glb`.
Old live model `build/_old/kemdo.glb`. Local test catalog tag `rcc` (`live/site/catalog/schema-1/rcc`), art.height 2.12, scale 1.
Source: xAI reference set (`concepts/final/kemdo_{front,right,back,glaive}.png`), Meshy multi-image-to-3D (meshy-7.5, 4k, PBR,
a-pose, no image enhancement), remesh 8000, rig (Mixamo fingers present: no rig fix needed), glaive by image-to-3D.
Meshy credits 61 (multi3d 35, remesh 5, rig check 1, rig 5, glaive 15). xAI cost: not in a ledger I could read (first agent).
Build: `GFRAC=0.36 GRIP_BACK=1.0 tools/bl_prop_v5.py kemdo` -> `RUN_TARGET=3.45 PIN_BAND=0.12 tools/bl_build.py kemdo kemdo_v5a`
(log `build/_kemdo_v5a/_log_build_b11.txt`) -> `tools/bl_orm.py kemdo` -> `LOD_R=0.9 tools/post.py kemdo`.

## Fixes made in this round (found by the new all-clips hand/limb check `tools/limb_audit.py`)
| Problem (seen / measured) | Fix | Status |
|---|---|---|
| Grip: fingers stayed straight, the shaft hooked on the fingertips (index knuckle flex 0 deg) | shaft placed deeper in the hand (`GRIP_BACK` 0.33 -> 1.0): knuckles now flex 74-90 deg round the shaft, 0 vertices inside | FIXED |
| Death: arm locked at its carry, the glaive stood straight up out of the fallen body | authored death keys: the glaive goes down with her and lies along the ground at her right | FIXED |
| Run foot slide 3.4 cm per step (limit 3) | foot pin band 9 -> 12 cm, run speed target 3.45: slide 2.5 / 0.8 cm | FIXED |
| b6 attack keys whipped the glaive (top jitter 75-89 cm in a frame) | re-built with the new grip; jitter now 9-32 cm (largest in E Vent slam) | FIXED |

## Geometry / textures
| Check | Result | Status |
|---|---|---|
| Triangles (RC) | 10,071 (body 7,200, glaive 2,489, lens accent 382) | PASS |
| Open edges (welded) / non-manifold | 3 (5 cm total) / 0; 49 winding-flip edges; 8 tiny tris | PASS (INFO) |
| Raw: degenerate / duplicate / max influences / weight sums | 2 / 0 / 4 / 0 off; 72 bones, 17 clips | PASS |
| Textures | 2048 base colour + normal + baked ORM (AO mean 0.655, cloth 44 %) | PASS |
| Idle box W x H x D | 1.51 x 2.41 x 0.75 m (old 1.34 x 2.52 x 0.61) | PASS |
| Sockets | x_blade_tip, x_lens, x_vent_chest + standard; catalog maker refused nothing | PASS |

## Weapon, hands and limbs (owner requirement) - images `shots/limbs_kemdo_rc_<clip>.jpg`
Each sheet: full body front / side / back at a raised camera + the right hand front / side / back, for idle, run (2 frames),
attack1 (3 frames), attack2, Q, W, E, R (3 frames) and death (2 frames).
- Right hand: closed round the shaft in every clip; fingers wrap the front of the shaft; correct hand (right, as the old model). PASS
- Thumb: stays straight (Meshy's thumb bone does not curl onto the shaft with the X-axis flex). Visible only in close-ups. OPEN (owner, minor)
- Left hand: open and relaxed, attached, in every clip. PASS
- Glaive orientation: blade and lens at the top in idle / run; blade leads in the thrusts; lens raised and tipped at the target in R. PASS
- Head, feet, limbs: no detached, floating, twisted or mirrored part found in any sheet. PASS
- Glaive vs body: 0 body vertices inside in all 17 clips; nearest 3.49 cm (R). Glaive lowest 3.8 cm (death). PASS

## Timing (catalog windup 0.25; Q 0.25, R 0.25; W, E castTime 0)
attack1 / attack2 0 ms, Q +5 ms, R 0 ms off the game's impact moment (one frame = 21-38 ms). PASS

## Movement (`build/_kemdo_v5a/audit.json`)
| Check | New | Old | Status |
|---|---|---|---|
| Run ground speed vs runRefSpeed 3.45 | 3.43 m/s (plays at 1.003x) | 2.85 | PASS |
| Run foot slide per step | 2.5 / 0.8 cm | 12.1 / 10.5 | PASS |
| Jerk rms idle / run / walk / idle->run | 22 / 7,780 / 2,365 / 8,700 | 126 / 8,422 / 4,331 / 10,647 | PASS |
| Hips bounce run | 2.4 cm | 4.6 cm | PASS |

## Look (owner)
- In game (Edge, High, game camera; old top, new bottom: idle, run, attack, Q, W, E, R): `shots/ingame_kemdo_old_rcc.png`, zoom `shots/ingame_kemdo_old_rcc_zoom.png`. The new model loads and animates in the game.
- The catalog says "the burning-glass lens of her glaive angled up at the sun". The new lens is a small glowing orange orb under the blade; the old one was a large round mirror. OWNER: is the smaller lens acceptable?
- Glaive is carried leaning outward to her right (about 30 deg off vertical) because of the grip's wrist angle. OWNER (look).

## Rebuild 2026-12-18 (current RC) - supersedes the numbers above where they differ
Found while building Ulkro: the attack / cast clips started and ended 12-28 cm away from the idle hand (the shoulder was not at rest when
the attacks were authored), and the despike safety pass could swing the weapon alone. Rebuilt with both fixed (`CARRY_IDLE=1`) and W held in
the carry from 0.93 (the 24 fps export dropped its last frame). Previous RC kept at `build/_diag/kemdo_2k_rc.glb`.
- RC `build/_kemdo_v5a/kemdo_2k.glb` 1,914,248 bytes, 10,070 tris, **0 open edges** (was 3), 0 non-manifold.
- Start / end of every attack and cast within 1-5 cm of idle (was 12-28). Largest glaive-tip back-and-forth 0.13 m (was 0.19).
- Glaive vs body: 0 inside, nearest 3.50 cm (R). Timing: attack1 0, attack2 0, Q +5, W 0, E 0, R 0 ms.
- Run 3.43 m/s vs 3.45, slide 2.5 / 0.8 cm. Limbs `shots/limbs_kemdo_rc_<clip>.jpg`, in game `shots/ingame_kemdo_old_rcc(_zoom).png` - re-checked, grip and limbs as before.
