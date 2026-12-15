# Lane "clips" — progress

Resume: every script is idempotent per item (inventory caches per FBX in `_work/inventory`,
sheets per group in `_work/cells/<group>/meta.json`, clips per name in `_work/clips/<name>.json`,
skipped when the GLB is newer than its FBX and build_clips.py). Re-run the same command.

## Done
- [x] 1. Inventory — `inventory_clips.py` -> `clip_inventory.json` (250 FBX, 7 packs).
      Pro_Sword_and_Shield_Pack == Sword_and_Shield_Pack by pose content (49/49), + draw sword 1/2.
- [x] 2. Runtime read (read-only): logical clips today idle/walk/run/slash1/slash2/parry/hit/death/
      finisher/thrust/cleave; phases windup/active/recover per weapon; dirs high/left/right/thrust;
      stagger; dodge 0.42 s; entry walk; salute (plays parry); verdict (plays cleave).
- [x] 3. Contact sheets (22 groups + 2 close-ups) rendered and read; strike paths measured
      (`analyze_strikes.py` exploration; final numbers come from build_clips.py in clip axes).
- [x] Rest-frame compatibility measured: limb directions transfer at 0.0 deg (README).
- [x] 4./5. `build_clips.py` -> 92 clips + `manifest.json` (README "Clips" documents the format).
- [x] 6. Verified: `verify_clips.py` (retiarius 65, secutor 41, minotaur 65 + transfer on all 11),
      `--writer` (2-8 mm vs FBX), `--all` on thraex (key pose of all 92 clips looked at),
      `check_clips_three.mjs` PASS on retiarius / secutor / provocator twins (real three.js),
      three.js vs Python evaluator: identical to 0.1 mm.

## Remaining (for the runtime lane, not this one)
- Drop tracks whose bone is absent (24 on 41-bone, 32 on 33-bone bodies) before clipAction.
- Scale the Hips track by body hips / 1.0427; apply root_motion / root_yaw to the fighter.

## Decisions
- Own GLB writer (no exporter): rotation tracks on all 65 bones + Hips translation only,
  int16-normalised quaternions, keys reduced on the 30 fps grid (0.25 deg body / 0.6 deg fingers / 2 mm).
- Root = Translate(travel) * RotY(yaw) in the start frame; smoothed trend pinned to the exact
  start/end values (no residual twist or offset left in the clip).
- Turn clip names from the MEASURED hips yaw sign. Strike = fastest blade-tip moment with the
  tip >= 0.35 m in front of the hips (tip = 0.8 m along the fist's knuckle line).
- "sword and shield attack (4)" rejected: traced, its tip never passes 0.6 m forward (sword raised
  and lowered, no cut). S&S light L->R is the rising cut slash (3).

## Open problems
- 8 of 11 bodies have reduced finger skeletons (41 / 33 bones) — bodies lane / Mixamo re-rig.
- Soles 1-3 cm (minotaur 3-6 cm) below y=0 in standing frames on the real bodies; death end
  poses push limbs/horns into the ground (thraex -0.15 m, minotaur horns -0.39/-0.67 m).
- Per clip ~60 % of the bytes is glTF JSON (65 samplers/accessors/nodes): 3.4 MB for 92 clips.
- No thrust, net cast, dodge/sidestep, knock-down/get-up, parry, shield bash, victory, salute,
  dual-wield, mounted clips in these packs (full list: final report "gaps").
