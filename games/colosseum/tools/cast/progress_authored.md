# Lane "authored-clips" — progress (2026-11-30)

Resume: `blender -b --python tools/cast/author_clips2.py -- [clip ...]` (from games/colosseum; ~2 s per
clip, all 18 in ~40 s), then the bench: `node tools/rig/launch.mjs authored --port=9777 --size=1280x800
--force_high_performance_gpu`, `node tools/cast/author_qc.mjs [clip ...] --bodies=a,b,c --sheets=first|all
[--mount=xbot]`, bigger single looks `node tools/cast/author_look.mjs <clip> <body> <t,..> <cam,..>`,
`node tools/rig/close.mjs --port=9777`. After any `build_clips.py` run: `author_clips2.py -- --merge-only`
(its write_manifest() rebuilds manifest.json from its own list and drops these entries).

## Done
- [x] author_core.py (library: loads build_clips.py minus its main() so the writer/measurements are shared;
      FK on the X Bot rest, two-bone IK with mocap-derived elbow/knee hinge axes, per-frame search of elbow
      swivel / forearm twist / hand roll inside the mocap joint bands, eased tracks, foot-path planner).
- [x] author_clips2.py: 18 clips -> assets/cast/clips/<name>.glb, assets/cast/clips/authored.json (records +
      xbot_weapon_mount), additive merge into manifest.json (110 clips). The 92 existing GLBs: SHA-256
      unchanged (checked against hashes taken before the first write).
- [x] author_qc.mjs / author_look.mjs: bench measurements on real bodies + contact sheets qc/authored_*.jpg.
- [x] thrust_1h_shield, step_left/right/back/in (+ _2h trident-guard and _1h no-shield variants),
      parry_beat, shield_punch, thrust_spear_overhand, guard_2h_polearm, thrust_2h_polearm.

## Not done
- yield_kneel, victory_salute, finisher_stab_down (item 6, "if time remains"): not started.

## Decisions
- Legs are NOT mocap: the S&S "attack (3)" lunge spins (hips yaw -396 deg) and travels 2.4 m, the fast
  strafe is a skipping gallop already in motion. Feet are planned paths solved with leg IK, so a planted
  foot is exactly still in the world (bench slide 0.002-0.035 m). Upper body = the guard idle frame 0.
- Weapon frame = the bench's attach rule (blade = knuckle line made perpendicular to hand->Middle1, grip
  0.075 along + 0.028 palm), not the raw knuckle line (8-16 deg apart): the designed blade is the seen blade.
- Joint-range proxy for "human": each bone's swing/twist band over every non-death S&S / great-sword / axe
  clip (p1..p99 for elbow, wrist, knee; min..max for shoulder, hip): `_work/authored/ranges.json`.
- Thrust: front foot slides 0.15 m, rear heel up, hips +0.21 m (the guard is a deep stance, both legs at
  92 % reach: a full lunge step would drop the hips 13-17 cm), shield swings 10 cm left to open the lane.
  Ground travel 0.18 m peak, 0 at the end (snaps back in place).
- strike_t of authored attacks = fastest tip inside the designed blow (+-0.1 s), clip-wide pick kept as
  strike.fastest_any_t; strike.contact_t = tip at 97 % of full reach; thrusts get strike.in_front=true with
  in_front_rule (build_clips' slash rule needs >= 50 % peak speed at the most-ahead frame; a thrust stops there).
- Quick-steps are bounds (1.4-1.9 m in 0.36 s cannot be walked from a 0.85 m guard stance): trail foot
  pushes, both feet off ~0.1-0.2 s, lead lands, trail lands on its guard spot at 0.36 s, settle to 0.6 s.

## Open problems
- Two-handed trident: on real bodies the front hand is 0.17-0.25 m off the shaft (X Bot: 0.00 guard,
  <= 0.08 thrust). Not the attach: re-seating the weapon on the authoring frame (--mount=xbot) leaves it
  0.20 m off; it is each body's arm proportions moving the left hand. Runtime needs left-hand IK to the shaft.
- thrust_spear_overhand: elbow flexes to 126 deg (18 deg past any shipped clip) and the wrist sits at the
  mocap's extreme while the hand is above the head; reads as an overhand stab but is the least natural clip.
- viewer.js fitGround() bug (not fixed, prove/helmets lanes own the file): it zeroes the fighter position
  but refreshes only S.body's matrices, so the previous clip's root motion + lift leak into the fit
  (alternating 0.019 / 0.000 on murmillo). author_qc.mjs refreshes the fighter first.
- build_clips.py write_manifest() drops authored entries (re-merge with --merge-only).
