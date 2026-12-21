# Hesmi v5a ("stone fists", shadehold) - asset audit (2026-12-18)

Release candidate: `build/hesmi/hesmi.glb` (1,537,376 bytes, 2048 webp; copy `build/_hesmi_v5a/hesmi_2k.glb`).
Source `build/hesmi/hesmi_raw.glb`. Old live model `build/_old/hesmi.glb`. Local test catalog tag `fc` (Burdam + Ervet + Hesmi).
Source art: xAI views `concepts/views/final/h_front2|h_right|h_back.png`; Meshy multi-image-to-3D meshy-7.5 (a-pose, PBR, no image enhancement), remesh 8000, rig (Thumb + Middle finger chains, no rig fix), 6 Meshy animation-library actions on her own rig (195 Right Upper Hook, 193 Left Hook, 389 Grip and Throw Down, 127 Charged Ground Slam, 255 Angry Ground Stomp, 261 Push and Walk Forward). Meshy 64 credits (35 + 5 + 1 + 5 + 6 x 3), ledger `meshy/v4/_state.json`.
Build: `tools/bl_fist.py hesmi` (closes the open gauntlets into fists, bakes the rest pose) -> `tools/bl_build.py hesmi hesmi_v5a` (HESMI path: no weapon method) -> `tools/bl_orm.py hesmi` -> `LOD_R=0 tools/post.py hesmi`.

## Fixes on the way (13 builds)
| Problem (measured) | Fix | Status |
|---|---|---|
| No punch clips in the clip pack | Meshy library actions (free list, 3 cr each) mapped to attack1/2 and Q/W/E/R | FIXED |
| Meshy rig hands open (mitten gauntlets) | `bl_fist.py`: middle + thumb chains curled, flex sign taken from the geometry, baked as rest | FIXED (75 knuckle-crease faces fold; hidden in the fist) |
| Left hook strike put 0.43 m BEHIND her (frame chosen where the fist stops, after the swing-through) | Hook strike = the fist's furthest point ahead of the hips | FIXED |
| Strikes off 0.4 after the 30 fps Bezier pass (cast_a2 +18 ms on a 0.1 s cast) | Retime, then measure on the grounded 30 fps clip and warp again until within half a frame | FIXED |
| Accent: violet cracks are thin texture lines, 0 faces matched | Accent = the three back shards (142 faces) | FIXED |
| Left guard fist 0.34 cm from the hood (attack1), right fist 2.0 cm (recall), 1.1 cm (dash) | Fist guard: upper arm swung away from the body centre line, spread over +-3 frames; head turned from pass 6 | attack1 3.51, recall 4.88 FIXED; dash 2.6 OPEN |

## Geometry / textures
| Check | Result | Status |
|---|---|---|
| Triangles | 8,000 (one shell) | PASS |
| Open / non-manifold / winding-flip / degenerate edges | 0 / 0 / 0 / 0 (`tools/glb_topo_audit.mjs`) | PASS |
| Post inside-out flips | 0 | PASS |
| Bones / clips | 55 source bones + sockets; 15 clips (idle, idle_lobby, run, attack1, attack2, cast_a1-a3, cast_ult, death, recall, victory, channel, stunned, dash) | PASS |
| Sockets in catalog | shard_mid, fist_r, fist_l, rack_top, weapon_r/l, accent material: all present (`make_rc_catalog.py fc` accepted) | PASS |
| Textures | 2048 webp base colour + normal, 1024 ORM (AO mean 0.640) | PASS |
| Colour grade | OFF | PASS |
| Size | idle box 0.84 x 2.30 x 0.75 m (old 1.60 x 2.22 x 1.04); grounded in all clips (lowest vertex -0.5..0.1 cm) | PASS (owner: see Look) |

## Hands, limbs (owner requirement)
- Both hands are closed stone fists, right hand right, left hand left, knuckles forward; no held prop. The shard rack is part of the back mesh.
- Sheets, front / left / back / right at the game pitch, idle, run, attack1, attack2, Q, W, E, R, dash, death: `shots/hands_hesmi_<clip>.jpg` (singles in `shots/hands_hesmi/`). No detached, floating, twisted or mirrored hand, foot, head or body part in any frame; death lies flat with both fists attached. PASS.
- Fist to head/neck/torso clearance (`tools/bl_fist_clear.py`, every frame): idle 31.8, run 5.6, attack1 3.51, attack2 23.4, Q 7.7, W 11.0, E 24.1, R 24.0, death 21.9, recall 4.88, victory 8.1, stunned 6.6 cm. PASS. Dash 2.6 cm (the roll tucks the hood onto the right gauntlet for about 2 frames): OPEN, below the 3 cm bar.

## Timing (strike vs the game's hit moment, 30 fps, `tools/bl_hesmi_timing.py`)
attack1 -5 ms, attack2 -11 ms, Q Plant Shard -5 ms, W Shoulder the Stone +4 ms, E Stand Firm (instant) 0 ms, R Felled Shard +5 ms; each within one frame. PASS.

## Movement
Run natural ground speed 3.58 m/s, the game measures 3.59 and plays it at 0.93x (runRefSpeed 3.35), foot slide 1.2 / 1.1 cm per step. PASS. No walk clip (not in her catalog entry).

## Look (owner)
- In-game panels (Edge, High, game camera; old top, new bottom: idle, run, attack, Q, W, E, R): `shots/ingame_hesmi_old_fc.png`, `shots/ingame_hesmi_old_fc_zoom.png`. The new model loads and plays every clip in the local game (0 console errors). On screen she reads smaller and darker than the old bright teal/purple model.
- OWNER: the new Hesmi is much narrower than the old one (idle box width 0.84 vs 1.60 m) and changes colours from the old teal hood / purple wraps to moss green, taupe and slate stone with violet cracks. The back shards (accent) render dark until the game tints them.
- Attack clips come from a boxing set: she fights from a side-on guard (chest turned about 50 deg) and the right uppercut steps forward in place (root motion dropped, back foot trails). INFO.
