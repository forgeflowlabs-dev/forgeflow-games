# Lane "moves" (W02) — progress (2026-11-30)

Resume: `node tools/cast/build_moves.mjs --print` (table), `node tools/probe_moves.mjs` (probe), QC:
`node tools/rig/launch.mjs cast --port=9444 --size=1280x800 --force_high_performance_gpu` ->
`node tools/cast/qc_moves.mjs` -> `python tools/cast/compose_moves.py` -> `node tools/rig/close.mjs --port=9444`.
Manifest fields: `blender -b --python tools/cast/build_clips.py -- --analyze` (never writes a GLB).
README section "Moves" + the added rows of the manifest table document every field.

## Done
- [x] 1. Manifest: build_clips.py `strike_extras()` -> cone_t (proof lane's frame, matches the bench), reach_t
      (damage frame used by the table), in_front, side, travel at strike/cone/reach/end, start_offset_1p5x_s per
      weapon, per-blow cones for combos; `foot_contacts` (land/lift events) on every clip; `rejected` (explicit:
      gs_attack_overhead; automatic when in_front is false) and by_class skips rejected clips. `--analyze` and
      `--manifest-only` modes. 92 GLBs sha256-identical before/after every run (_work/moves/glb_sha_before.txt).
      Old manifest fields bit-identical after re-analysis (determinism check against the pre-change caches).
- [x] write_manifest keeps authored.json records (my first --analyze run had dropped the authoring lane's
      thrust_1h_shield from the manifest 9 s after their merge; restored with --manifest-only, cause fixed).
- [x] 2. `runtime/data/moves.js` from `tools/cast/build_moves.mjs` (+ `tools/cast/clip_pose.mjs`): 9 classes, every
      spec slot, imports in node with no three.js.
- [x] 3. `qc/moves_<class>.jpg` x 9 (side + fight camera at the damage frame, opponent post at 0.92 x strike range,
      sim cone lines) — all nine opened and looked at; real-prop tip / elbow numbers in _work/moves/qc/measure.json.
- [x] 4. `tools/probe_moves.mjs` — runs; FAILS with 16 design-level failures (listed below), 124 warnings.
- [x] 5. README "Moves".

## Decisions
- Damage frame = reach_t (furthest reach toward a man dead ahead, cutting or locked out), not cone_t: on
  overheads/spins the frame closest to dead ahead is the top of the arc (gs_attack_spin tip 0.74 m vs 1.41 m).
- Trim the lead-in to 1.15x (spec 4.4 +-15 %), 1.35x where a chain continues a take; never past the swing start.
- Chains from one take where the packs have one (S&S slash (2), great-sword slash (2), axe combo ver. 2): pose
  jump 0 at the hand-over. Order chosen by measured pose distance (minotaur r2l -> combo: 16.6 deg vs 38 the other way).
- S&S light 3 = the lunging cut, not the combo's own overhead (traced: overhead ends 0.89 m ahead, 25 deg right).
- Recovery shown until the legs move 0.25 m (the sim's ease-out from the attack floor to the rest floor).
- Quick-step stand-ins chosen by speed fit across families (own family first when it fits 0.75-1.5x).

## Open problems (design, for W04 / W05 / authoring)
- Stance speeds vs clips: walk fwd 1.9 m/s is 1.6-1.8x the axe / great-sword walk clips. Clip-implied fit-all:
  forward 1.61 (1.605-1.617 puts every class in band), strafe 1.32-1.54, back 1.21-1.50. Run: no single value
  (S&S run 0.64x for the loaded secutor, 0.75x provocator) -> a jog clip or per-class run speed.
- Quick-step at 1.9 m / 0.36 s (~5 m/s) exceeds every stand-in for the retiarius and paegniarius; the authored
  step clips must cover it.
- Great-sword heavy (spin) travels 2.0-2.3 m to its reach frame vs the 0.95 m heavy lunge (ratio 0.42-0.47).
- Reach: S&S heavy overhead, axe light 2, every polearm row end 0.26-0.88 m short of 0.92 x strike range.
- Axe-family attacks are in place: lunge caps 0-0.27 m vs 0.55-0.95 design.
- thrust_1h_shield (authored) steps 0.16 m to lock-out: thrust lunge cap 0.19 m vs 0.90 design. Its manifest
  record predates the lock-out rule (reach_t 0.40 vs lock-out 0.43-0.45): re-run author_clips2.py to refresh.
- Missing: thrust_spear_overhand, thrust_2h_polearm, step_*, parry_beat, shield_punch (being authored);
  NOT being authored: thrust_1h (free-hand thrust), guard raise/lower + relaxed idle + 180 turn for the axe pack.
- S&S chain light 2 -> light 3 (lunge) 34 deg pose jump; dual light 1 -> 2 27.5; minotaur 1 -> 2 16.6.
