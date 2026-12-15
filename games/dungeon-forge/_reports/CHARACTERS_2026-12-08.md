# Dungeon Forge characters, 2026-12-08

Scope: the four heroes (barbarian, knight, rogue, sorceress) and the enemy animation code. Owner feedback: rogue shows the barbarian; wizard walks faster than the animation, feet stuck together with loose texture, and the walk skips/loops.

## What was wrong, per hero

| Hero | Finding | Fix |
|---|---|---|
| Rogue | `assets/chars/meshy/rogue/base.glb` was a byte-for-byte geometry copy of the barbarian (same 36,510 verts, same position hash). The F: source `body_rogue/web/base_draco.glb` and `rig/mixamo_base.glb` are also barbarian-contaminated; only the unrigged `static.glb` / `static_mixamo.fbx` are the real female rogue. | Built a real rogue from `static.glb` (Meshy, ours, no paid step). The Mixamo skeleton was fitted by a landmark warp (`tools` scratch scripts) and skin weights were transferred from the barbarian by nearest neighbour, then smoothed. 29,650 verts, 52 joints, 1024 px JPEG textures, Draco. |
| Sorceress | (a) A flat baked ground plate under the boots (28 small foot-weighted components, 207 tris), which is the "loose texture" under the feet. (b) The bind pose had the ankles only 0.11 m apart (knight 0.33, barbarian 0.29, rogue 0.33), so the feet were stuck together in every clip. | (a) Plate triangles removed, nodes untouched. (b) Legs re-posed in the bind (thigh 5 deg, shin 3 deg outward, foot counter-rotated), skin re-baked, ankle gap 0.318. 27 hem triangles that bridged left and right legs were removed so they do not stretch into a sheet. |
| Knight, barbarian | Rig and mesh were fine. | Clips only (below). |
| All four | Root motion baked into walk/run (hips travel about 1.7 m and 3 m per cycle), loops not closed, so the walk popped back at the seam (the skip). The engine then played the clip at `gs/2.3`, unrelated to the clip's real ground speed (foot slip, "walks faster than the animation"). | `tools/df_retarget_clips.cjs` re-generates every clip per hero from the pristine Mixamo-derived clips: world-space retarget onto each hero's rest pose, hips X/Z root motion stripped (except death and dodge), loops closed for idle/walk/run, per-hero ground speed written to `assets/chars/meshy/gait.json`. `escape.js` now fits `timeScale = groundSpeed / (gait speed * rigScale)` and switches walk to run at the geometric-mean crossover (the sim's 4.4-5.2 u/s is a jog, so the run clip is used). Heroes no longer get the procedural arm relax/swing (the Mixamo arms are correct). |

## Measurements (`tools/char_lab.html`, the game's real Assets/poseRig, 6 s runs at 60 Hz)
Slip is the horizontal speed of the planted (lower) ankle as a percent of ground speed. Hips jump is the largest per-frame hips pop (m). BEFORE = original files served from the backup through browser route interception (live tree untouched) with the old engine formula.

| Hero, speed | BEFORE slip % / hips jump | AFTER slip % / hips jump | feet gap min (before to after, m) |
|---|---|---|---|
| knight 1.5 walk | 167 / 1.39 | 10.4 / 0.008 | 0.14 to 0.25 |
| knight 5.2 run | 479 / 2.47 | 9.5 / 0.013 | 0.18 to 0.31 |
| barbarian 4.4 run | 113 / 2.57 | 14.2 / 0.011 | 0.20 to 0.29 |
| sorceress 1.5 walk | 165 / 1.39 | 13.1 / 0.008 | 0.12 to 0.25 |
| sorceress 5.2 run | 373 / 2.47 | 14.2 / 0.013 | 0.17 to 0.30 |
| rogue 4.4 run | 121 / 2.58 | 15.9 / 0.011 | 0.20 to 0.31 |

All 16 speed/hero rows are in the scratch JSON (m2_before/m2_after). The hips jump of 1.4-2.6 m per frame before is the loop seam plus root motion, i.e. the skip. After, it is under 0.013 m.
Caveat: the remaining 10-18 % slip is partly the metric (ankle point, not the sole) and partly the fixed-cadence limits of the timeScale clamp (0.5-2.4). It is not zero, and I did not measure toe-contact slip.

## Verified by looking
Frame-strip contact sheets in the lab: sorceress walk/run side and feet-front, rogue idle/walk/run/slash1/death, sorceress cast. Arms swing naturally, feet plant, no skip, plate gone, stance wide. The rogue is a distinct dark-haired woman in maroon leather.
Real game: loaded `index.html`, started a run with each of the four skins through `__DF__`, held W then Shift. The gait fit was active for all four (`gait` true; run clip at timeScale 1.2-2.0). No console errors (only a harmless GPU-stall warning and one pre-existing 404 I did not track down).

## Enemy audit (47 GLBs under assets/enemies)
- Quaternius fantasy/scifi enemies: all looping clips (Idle, Walk, Run, Flying, Attack) are closed (loop error under 0.01); only one-shot Death/Jump are open, as expected. No root travel.
- Meshy cultist/ogre/cyborg/sentinel: only walk (1.07 s) and run (0.67 s) clips plus a 0.3 s base clip; loops are closed and hips have no forward travel.
- Code bug fixed (small, targeted): when an attack/hit one-shot ended, `enemies.js` and `escape.js` did `cur.reset().play()`, restarting the walk/idle loop at phase 0 (a visible hitch). It now keeps the loop phase.
- Not done: per-enemy foot-slip tuning. Enemy `timeScale = 0.55 + 0.45 * ratio` is a heuristic and was not measured against clip stride.

## What remains / open
- Walk to run switch restarts at phase 0 (crossfade 0.18 s); phase sync not done, so a small stride hitch can remain when sprinting starts.
- Sorceress: a couple of small translucent purple hem slivers remain near the heels at floor level (seen only from a low camera).
- Rogue weights are transferred, not hand-painted: check the hair/scarf and the elbow in play; the dual-dagger grip (`bones.handL`) was not re-verified.
- `menu.js` still applies `relaxArms` unconditionally to the menu preview (not my file): the menu hero's arms may look wrong; for the lead.
- The mesh files for rogue (1.4 MB) and sorceress (0.5 MB) are not size-tuned. Textures are 1024 JPEG.
- Pre-existing untracked `*.pre_draco.bak` files under `assets/enemies/**` and `assets/chars/meshy_backup_*` are not from this work; I did not delete them.
- Backups: `F:/games/backups/dungeon-forge-chars-20261208/` (`meshy_orig`, `moved_bak`).
- No git commands run, nothing deployed, index.html version not bumped (lead to bump cache-bust).

## Files changed
`assets/chars/meshy/{knight,barbarian,sorceress,rogue}/*` (clips regenerated; sorceress and rogue `base.glb` replaced), `assets/chars/meshy/gait.json` (new), `runtime/3d/assets.js` (gait loading), `runtime/3d/escape.js` (gait-fit locomotion, no hero arm relax, loop-phase keep), `runtime/3d/enemies.js` (loop-phase keep), `tools/df_retarget_clips.cjs` and `tools/char_lab.html` (new), `CREDITS.md`.
