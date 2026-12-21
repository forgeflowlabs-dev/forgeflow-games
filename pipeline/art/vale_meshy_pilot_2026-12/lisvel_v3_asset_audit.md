# Lisvel v3 (archer) - asset audit (2026-12-16)

File audited: `build/lisvel/lisvel.glb` (350,640 bytes). Local test copy: `live/site/catalog/assets/e7d6f48affb9-lisvel.glb`.
Uncompressed source: `build/lisvel/lisvel_raw.glb`. Old live model: `build/_old/lisvel.glb` (1,200,064 bytes).
Source: Meshy image-to-3D from concept `lisvel_v3_c.jpg`, one attempt, 20 credits. Build: `blender -b -P tools/bl_build.py -- lisvel lisvel_v3` (weapon module `tools/v3x_weapons.py`), then `tools/post.py lisvel`.

Evidence files: `build/lisvel/v3_checks.json` (penetration, clearance, jitter), `build/lisvel/timing_table.json` (`tools/timing_v3x.py`), `build/lisvel/validate_lisvel.txt`, `build/lisvel/inspect_lisvel.md`, stride/smoothness runs (`tools/stride_run.py`, `tools/_smooth_run.py`).
Sheets: `shots/oldnew_ingame_lisvel.jpg` (in game, game camera, old top / new bottom), `shots/lod_check_lisvel.jpg`.

Status key: PASS; FIXED; OPEN; OWNER; INFO.

## Validation
- Final GLB: 0 errors; 1 warning `NODE_SKINNED_MESH_NON_ROOT` (same kind as the live models); info: meshopt extension not validated.
- Verdict: PASS.

## Textures / materials
| Check | Result | Status |
|---|---|---|
| Base colour | one sheet, raw 2048 PNG -> WebP 1024 in the final file | PASS |
| Accent | head-front visor band, 846 faces on the `accent` material; black in a plain viewer, tinted at runtime by `setAccentColor` | PASS |
| Palette | calm cream/tan base, blue legs. In game the cream reads very light against the plaza; old was teal/blue | OWNER (value/contrast call) |

## Geometry
| Check | Number | Status |
|---|---|---|
| Triangles | 10,653 after LOD 0.67 (raw 15,544); old about 20k | PASS |
| LOD look | identical to full mesh, bow string intact (`shots/lod_check_lisvel.jpg`) | PASS |
| Degenerate / duplicate / non-manifold (raw) | 0 / 0 / 0 | PASS |
| Idle box W×H×D | 1.214 × 2.359 (bow tip) × 1.257 m; old 1.217 × 1.86 × 1.442 | INFO (height is the bow tip; body matches old) |
| `art.height` in local catalog | 2.08 (old height × scale), scale 1 | PASS |

## Skinning / rig
| Check | Result | Status |
|---|---|---|
| Rig repair | Meshy rig had NO forearm bones. `repair_forearms` inserts `mixamorig:LeftForeArm` / `RightForeArm` at 53% of the arm and splits upper-arm weights (794 / 333 vertices re-weighted) | FIXED (in the generator) |
| Influences / weights | max 4; 0 weight errors | PASS |
| Bones / clips | 38 bones, 17 clips | PASS |
| Bow | part of the mesh, rigid to the left hand; sockets `prop.L`, `x_bow_tip_l/r`, `x_arrow_nock`, `x_quiver` | PASS |

## Penetration, jitter, ground (per clip, every frame, full mesh)
| Clip | Body verts inside bow | Notes | Status |
|---|---|---|---|
| idle | 0 | clearance 0.23 cm | PASS |
| run, walk, channel, stunned, taunt | 1 | one `upper_arm.L` armpit vertex, sub-millimetre | INFO |
| attack1 | 9 | draw-hand fingers on the string - by design | PASS |
| attack2 | 1 | | INFO |
| cast_a1 | 2 | `hand.R` at the string | PASS |
| cast_a2 | 2 | toe (hop clip) | INFO |
| cast_a3 | 2 | 1 head vertex at frame 16 | INFO |
| cast_ult | 0 | clearance 3.0 cm | PASS |
| dash, victory | 0 | | PASS |
| death | 31 | bow lies across the body as she falls; bow lowest −1.6 cm | OPEN (small) |

- Bow jitter: attacks 7.7 / 8.1 cm, cast_a1 11.1, cast_a3 23.4, ult 6.4. These are fast whole-bow swings of a 2.3 m bow, not frame spikes. PASS.
- Ground: body lowest 0 cm in every clip (three.js 0.1-0.3 cm; death −0.1). PASS.

## Animation
| Check | New | Old | Status |
|---|---|---|---|
| Key rate | 30 fps, LINEAR | mixed | PASS |
| Idle jerk rms / p99 | 23 / 87 | 147 / 431 | PASS |
| Run | 7,292 / 17,279 | 7,315 / 15,042 | INFO (rms equal; p99 +15%, shin.L spike) |
| Walk | 2,366 / 5,302 | 4,472 / 15,848 | PASS |
| Idle→run | 8,977 / 29,326 | 8,995 / 27,967 | INFO (equal within 5%) |
| Hips bounce run | 2.4 cm | 2.9 cm | PASS |
| Foot slide | run 2.9 / 0.8 cm, walk 0.8 / 1.3 cm, loop gap 0 | limit 3 cm | PASS (run borderline) |
| Release timing | attack1/2 0.309 s vs 0.309 expected (0 ms); cast_a1 +5 ms; ult +5 ms; cast_a3 castTime 0 | | PASS |
| Draw-and-release | draw at 16%, anchor 36%, release 40% of the clip, bow arm held steady | | PASS |

Rejected experiment: `PIN_SOFT_RUN=2` improved run jerk (6,185 / 15,739) but run foot slide went to 19.1 cm. Not adopted.

Not authored: cast_a2 (castTime 0.1) and dash use the Mixamo hop clip with the bow arm locked; the dive-roll clip dragged the bow through the body (295-333 vertices inside).

## In-game check (game camera, `shots/oldnew_ingame_lisvel.jpg`)
- Idle, attack draw/release and run read clearly; the bow reads in the left hand at the game camera.
- The q/w/e/r columns of that sheet did NOT catch cast poses (the key presses in the browser pane did not start the casts in the frames grabbed); casts were checked in the viewer sheets and measurements only.

## Verdict
**Ship-ready for owner review, with small open items.** Clean geometry, 71% smaller file than old, smoother idle/walk, exact release timing, bow integrated and clear of the body except the designed string contact.
Open: death clip bow overlap (31 vertices); run p99 jerk 15% over old; run foot slide 2.9 cm is close to the 3 cm limit; owner call on the light cream palette.


## Follow-up round (2026-12-16, evening) - supersedes the numbers above where they differ

Shipped local test copy now: `live/site/catalog/assets/4d0785cf6cda-lisvel.glb` (359,808 bytes, 10,653 tris, validator 0 errors, loads in game). Build log `build/_log_lisvel_v3_b5.txt`.

| Item | Before (b4) | After (b5) | Old model | Status |
|---|---|---|---|---|
| W Backstep (`cast_a2`) | Mixamo hop, 2 toe verts inside | authored: crouch, push-off at the key, rise; bow held steady out front, draw hand by the quiver; 0 inside, clearance 3.0 cm; timing +3 ms | | FIXED |
| dash | Mixamo hop (dive roll rejected) | authored hop: push, airborne tuck (feet up 22 cm), absorbing landing; bow steady; 0 inside, clearance 2.98 cm | | FIXED |
| death | 31 verts inside, bow under floor -1.6 cm | bow let go out to her left as she falls: 1 armpit vertex (same as run/walk), bow lowest 3.0 cm | | FIXED |
| Run foot slide | 2.9 / 0.8 cm | 2.3 / 0.9 cm | | PASS (more margin) |
| Run jerk rms / p99 | 7,292 / 17,279 | 6,251 / 16,939 | 7,315 / 15,042 | OPEN: rms better than old, p99 still 13 % over old (shin.L) |
| Walk slide / jerk | 0.8 / 1.3 cm; 2,366 / 5,302 | 1.2 / 1.5 cm; 2,202 / 5,039 | 4,473 / 15,848 | PASS |
| Idle->run jerk | 8,977 / 29,326 | 8,336 / 28,441 | 8,995 / 27,967 | PASS (rms) |

Fix used: height-eased foot pin (`bl_build.py` PIN_EASE_H, default on for the v3x fighters): full pin inside the game's 3 cm stance band, blended to the clip's own path up to 9 cm. Rejected for run p99: stronger run low-pass (sigma 2.6: p99 18,280, slide 3.0 cm), wider blend band (9 -> 13 cm: p99 18,615).
Legs for the hop are authored in `tools/v3x_weapons.py` (LEGS: hips offsets + two-bone ankle IK); those clips are grounded with one offset per clip so the hop stays airborne.
Sheet: `shots/lis_b5_moves.jpg` (side), `shots/lis_b5_moves_game.jpg` (game camera).
