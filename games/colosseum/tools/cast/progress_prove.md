# Lane "prove" — progress (DONE 2026-11-30)

Resume: `node tools/rig/launch.mjs cast --port=9444 --size=1280x800 --force_high_performance_gpu`, then
`node tools/cast/proof.mjs measure|shots|report|one ...` (see the header of proof.mjs). measure skips bodies
already in proof.json (--force to redo); shots skip existing jpgs (--force). Close: `node tools/rig/close.mjs --port=9444`.

## Done
- [x] viewer.html + viewer.js test bench (game's vendored three r172; GLTFLoader + DRACOLoader as actors.js),
      URL params + window.__CAST__ API (README "Prove").
- [x] proof.mjs driver; proof.json: 11 bodies x 11 clips at 60 Hz (raw + ground-fit), timing, payload.
- [x] Screens qc/proof_*.jpg (guard full/head/hand/fight x 11; strike x2, block, strafe, both deaths for
      murmillo, thraex, retiarius, minotaur, secutor, dimachaerus; 3 extra looks) + qc/_sheet_*.jpg. All looked at.
- [x] FIX in build_bodies.py (step 3b, fix_hand_roll): reduced-finger rigs' hand bones re-rolled to the X Bot
      roll (25-41 deg on the 41-bone rigs). Rebuilt all 11 (--twin), gate PASSED, check_three PASS,
      rebuild byte-identical; bench re-measured: strike tips now match the 65-bone rigs.
- [x] probes/hand_twist.js, probes/palm_roll.js (page probes behind the fix).
- [x] README: Bodies step 3b + "Prove" section with integration notes.

## Decisions
- Measured soles with skinned foot vertices (not only bones); planted windows from manifest foot_plants.
- Damage frame recommendation = cone_t (tip closest to dead ahead), not manifest strike_t (fastest tip).
- Ground: constant per-body lift from the guard idle, computed at load (fitGround) — not baked anywhere.
- Did NOT change build_clips.py (strike_t/center_t, gs overhead): a 92-clip Blender rebuild while another
  lane times frames, and the choice of damage frame is the runtime lane's; numbers are in proof.json.
- Did NOT re-run verify_clips.py --transfer (it renders); the roll change moves no joint position except
  finger joints around the hand axis; twist re-measured directly in three.js instead (0.0 deg after).

## Open problems (for the next lanes)
- No helmets in any human mesh; minotaur mantle shreds + horns into the ground in deaths; axe-pack guard idle is
  arms-wide; great-sword pack on a trident; gs_attack_overhead / gs_attack_l2r strike frames off-axis;
  eques and minotaur still out of the foot band after the lift (IK); 1.5x+ speed-ups needed for sim windups.
