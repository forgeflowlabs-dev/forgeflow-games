# fighters_C resume notes (kemdo, nurrow, odrum, ulkro)

## State at takeover (2026-12-18, second agent)
- Concepts (xAI) DONE for all four: `concepts/final/<fid>_{front,right,back,<prop>}.png`. Do not regenerate.
- Kemdo Meshy DONE (61 credits, `meshy/v4/_state.json`): body multi3d 35 + remesh 5 + rigcheck 1 + rig 5 + glaive i23d 15.
  Kemdo's Meshy rig already has Mixamo finger bones (checked: mixamorig:RightHandIndex1.. under RightHand) -> bl_rig_fix not needed for kemdo.
- Kemdo prop attached: `meshy/kemdo_v5a/rigged.glb` (bl_prop_v5). Built b6: `build/_kemdo_v5a/kemdo_2k.glb` (1,898,596 B).
- Kemdo shots: in-game panel `shots/ingame_kemdo_old_rcc*.png`, close-ups `shots/kemdo_v5_close_panel.jpg`.
- Nurrow / Odrum / Ulkro: no Meshy spend yet (texture prompts only in meshy/v4/<fid>/).

## Pipeline (per fighter)
1. `tools/meshy_v4.py` multi3d / remesh / rigcheck / rig / i23d (see B's chain.sh; this folder uses meshy/v4/<fid>/)
2. (if no Mixamo fingers) `tools/bl_rig_fix.py` (copied from B; path adjusted to meshy/v4)
3. `blender -b -P tools/bl_prop_v5.py -- <fid>` -> meshy/<fid>_v5a/rigged.glb
4. `blender -b -P tools/bl_build.py -- <fid> <fid>_v5a` -> build/<fid>/<fid>_raw.glb
5. `tools/bl_orm.py`, `tools/post.py` -> build/<fid>/<fid>.glb ; copy to build/_<fid>_v5a/<fid>_2k.glb
6. audits: timing_table, stride/smooth, model_audit, `tools/limb_audit.py` (new: all clips, F/S/B + hand F/S/B), compare_shots (Edge)

## Log
- 2026-12-18 kemdo: limb audit (new tool) of b6 showed the fingers straight, shaft hooked on the fingertips -> FIX:
  bl_prop_v5 GRIP_BACK=1.0 (shaft deeper in the hand, MCP flex 74-90 deg), GFRAC=0.36 (env added). Death clip had the
  glaive standing straight up out of the fallen body -> FIX: AUTH["kemdo_v5a"]["death"] keys in v3x_weapons (glaive laid
  out to her right). Current RC = b9: build/_kemdo_v5a/kemdo_2k.glb (1,916,420 B). Repro:
  `GFRAC=0.36 GRIP_BACK=1.0 blender -b -P tools/bl_prop_v5.py -- kemdo` -> `blender -b -P tools/bl_build.py -- kemdo kemdo_v5a`
  -> `blender -b -P tools/bl_orm.py -- kemdo` -> `LOD_R=0.9 python tools/post.py kemdo` -> copy to build/_kemdo_v5a/kemdo_2k.glb
- kemdo b9 audits done: build/_kemdo_v5a/{audit.json,timing_table.json,asset_audit_raw.json,topo.json,v3_checks.json};
  limb sheets shots/limbs_kemdo_b9_<clip>.jpg; in-game Edge shots cmp_kemdo_rcc_* + shots/ingame_kemdo_old_rcc(_zoom).png
- Tools added: tools/limb_audit.py (F/S/B + hand F/S/B per clip), tools/audit_all.py (model/stride/smooth/asset in Edge)
- NEXT: kemdo audit md (kemdo_v5a_asset_audit.md), then nurrow (Meshy chain not started; needs v3x CFG/AUTH for nurrow_v5a)
- KEMDO DONE (RC b11, 1,916,424 B): kemdo_v5a_asset_audit.md. b11 = b9 + RUN_TARGET=3.45 PIN_BAND=0.12 (run slide 3.4 -> 2.5 cm). Open: thumb straight, lens size (owner).
- v3x_weapons: CFG + AUTH + BASE_C + LEGS added for nurrow_v5a / odrum_v5a / ulkro_v5a (untested until each build); n0 centroid fallback; accent region "any".
- tools/bl_rig_fix.py copied from B (path meshy/v4/<fid>). tools/stride_cmp.py added.
- NURROW Meshy chain started 2026-12-18 (log meshy/_run_nurrow.log; tools/chain_body.sh; state meshy/v4/_state.json). If stopped: check _state.json, do NOT redo SUCCEEDED steps.
- NURROW Meshy DONE (61 cr; balance 2116; batch 122). Rig = MITTEN (only Thumb + Middle finger chains). bl_prop_v5 patched:
  mitten chains, krow from mesh PCA, anatomical palm side when tips straight, CURL=coupled (fist-like 1:1:0.6 closing),
  thumb opened if it starts inside the shaft. Trials: CURL=coupled GRIP_BACK=1.0 -> Middle [32,32,18], thumb 1.1 cm INSIDE;
  GRIP_BACK=0.6 -> Middle [28,26,15], thumb clear 2.3 mm. Renders shots/_v5_nurrow_grip_c<gb>_<i>.png, sheet shots/_nurrow_curl_cmp.jpg
  NEXT: pick grip, then `blender -b -P tools/bl_build.py -- nurrow nurrow_v5a` (v3x CFG/AUTH for nurrow already written).
- nurrow grip chosen: CURL=coupled GRIP_BACK=1.0 (Middle [32,32,18], thumb [-42,22,-2] clear 2.1 mm). Build started.
- nurrow b1 built: head(hat) inside pommel in wind-ups (attack2/cast_a3/cast_ult/crit), death upper arm; run 3.27 m/s. b2: re-keyed wind-ups, SWING_UP=1 (allows leg swing up to x1.10), RUN_TARGET 3.55
- nurrow b2: all clips clear except death (upper arm). b3: Kemdo's death keys; run 3.57 m/s with SWING_UP
- nurrow b3: death still upper arm (frame 7). b4: early death key tipping pommel out
- nurrow b4 worse (shoulder; cause: Kemdo death key raises the fist to shoulder height). b5: fist kept low
- nurrow b5 build CLEAN (all clips 0 inside, min 3.43 cm cast_a2; run 3.57). Next: orm/post/stage/audits
- nurrow: v3x checks now also write butt_path + free_hand_path; timing_v3x measures nurrow on blade point / left hand. Rebuilding b5 (same keys) for the paths.
- nurrow RC staged build/_nurrow_v5a/nurrow_2k.glb; running audits
- NURROW DONE: nurrow_v5a_asset_audit.md, RC build/_nurrow_v5a/nurrow_2k.glb 1,576,428 B. Open: loose mitten grip, dark hat (owner).
- ODRUM Meshy chain started (log meshy/_run_odrum.log). If stopped: check meshy/v4/_state.json, never redo SUCCEEDED.
- ODRUM Meshy DONE 61 cr (my ledger); account balance 1869 (other agents also spending on this account: balance fell 157 between my nurrow and odrum runs). Full finger rig.
- odrum grip: CURL=coupled GRIP_BACK=1.0 -> fingers 34-56 deg closed round the shaft, thumb straight (0.4 mm). Build b1 started (RUN_TARGET 3.35 SWING_UP PIN_BAND 0.12)
- odrum b1: AUTH None keys != idle carry (hand 43 cm off; kemdo 12 cm) -> thigh in ladle at clip start + whip. Fix CARRY_IDLE=1 in v3x (None = idle clip carry hand). b2 building.
- odrum b2: CARRY_IDLE had no effect (rest = carry already). Real cause: arms-in moved the arm 29 cm in (forearm +52) -> idle ladle inside thigh (-100 before body guard), AUTH clips start inside. b3: CFG in_max 0.10 caps arms-in
- odrum b3: arms-in capped (in 10 cm): idle 8 cm clear, jitter down; still attack1/2/Q/R into body: the 0.79 m lower shaft behind the fist drives into belly when the ladle tips forward. b4: GFRAC 0.22 (grip low on the shaft like a sling-staff)
- odrum b4 (GFRAC .22): idle/run clear; strikes put lower shaft into own upper arm. b5: release keys fist further out/forward, shaft steeper
- odrum b5: all clear except Q (thigh at the end). b6: extra Q key 0.84
- odrum b6: all clear but Q 0.72 cm; timing late 95-170 ms (follow-through kept carrying the cup forward). b7: follow-through keys hold the release reach, Q 0.84 key out
- odrum b7: timing all within 1 frame; Q clearance 0.02 cm, R 2.89 cm. v3x checks now report _near_who (closest part <3 cm). b8 = same keys, diagnostic
- odrum b8 diag: Q near end thigh 0.02 cm (guard swing 41 deg), R follow upper arm 2.89. b9: Q keyed like attack1 (no 0.84 key), R follow steeper/out
- odrum b9 CLEAN: all clips >= 3.57 cm, 0 inside, timing within 1 frame. Finalizing.
- odrum RC staged build/_odrum_v5a/odrum_2k.glb 1,845,608 B; audits + limbs + in-game done; NEXT: review images, write odrum audit md, then ulkro
- ODRUM DONE: odrum_v5a_asset_audit.md. Open: thumb straight, wrap ribbons at grip, upright carry (owner).
- ULKRO Meshy chain started (log meshy/_run_ulkro.log). If stopped: check meshy/v4/_state.json, never redo SUCCEEDED.
- ULKRO Meshy DONE 61 cr (batch 244, balance 1808)
- ulkro grip: rig has only 3 finger chains (low-poly hand, ~100 verts); CURL=coupled GRIP_BACK=1.0 (+finger roots count as palm): Middle/Ring 46-48 deg, pinky 2 mm in (5 verts). ORPHAN=1 found 0 orphan verts (no-op). Keys re-written (odrum lessons), in_max 0.10. b1 build started RUN_TARGET 3.5
- ulkro rig 1 has NO foot/toe bones (and no Spine1, no index): build crashed in legs setup. Backed up to meshy/v4/ulkro/_rig1. Trying ONE paid re-rig (5 cr) on the same remesh.
- ulkro re-rig (5 cr, ulkro total 66) gave the SAME skeleton (no feet). Next: local foot-bone fix tool.
- ulkro rig is SCRAMBLED, not just missing feet: right foot verts skinned to Bone_011/012 under the RIGHT FOREARM, LeftLeg bone ends 30 cm out at the side, finger chain = Bone_028.. Meshy auto-rig failure on this remesh (re-rig same input = same). Trying remesh 9000 + rig (10 cr; ulkro would be 76).
- ulkro remesh 9000 + rig (10 cr; ulkro 76): still scrambled. Diagnosis: the real arm skin is on Bone_023-027 / 028-032 chains parented to the HEAD (duplicates of the mixamo arm chain), feet on Bone_011/012 + 016/017 parented to the FOREARMS, hood on Bone_021/022/033-036. Writing tools/bl_rig_fix_C.py to merge them onto the mixamo bones and add Foot/ToeBase bones.
- 2026-12-18 ulkro RIG REPAIR (tools/bl_rig_fix_C.py, local, free): Meshy rigged ulkro 3x (two remeshes) with the same scrambled
  skeleton: no Foot/Toe bones, foot skin on bones under the FOREARMS, arm skin on duplicate chains under the HEAD, left hip
  joint at the pelvis front-centre. The tool adds Foot/ToeBase/Toe_End per leg, mirrors the sane right hip, moves every aux
  weight to the nearest mixamo bone (Head measured to HeadTop_End with 19 cm reach above the head base = hood; >9 cm from
  everything above 0.9 m = quiver -> Spine2), deletes aux bones. Original kept: meshy/v4/ulkro/rigged_meshy.glb; first rig in _rig1/.
  ulkro Meshy spend now 76 cr (61 + re-rig 5 + remesh 5 + rig 5). The active remesh is now the 9000 one (01a28b30...).
  NEXT: bl_prop_v5 (CURL=coupled GRIP_BACK=1.0) -> bl_build b1 -> audits.
- ulkro grip on repaired rig: GRIP_BACK=0.5 chosen by sweep (0.5/0.7/0.85/1.0): Middle 0.1 mm, Ring 0.6 mm onto the shaft; pinky 4.3 mm in (5 verts), thumb 2.8 cm off. 0.85+ crumples the index-side finger into spikes. Building b1.
- ulkro b1: all clips >=3 cm except R 0.21 cm (return, upper arm); timing attack1 +63, Q +150, R -33. b2 keys: follow-throughs hold release, R lower gather + wide return key at 0.86.
- ulkro b2: attack1 0 ms, R -15 ms 3.89 cm fixed; Q +175 ms, 2.88 cm, frame-4 spike. b3: Q top tilt r 0.05, shallower draw.
- ulkro b4 finding: despike re-keyed only the upper arm (Q frame 4) and swung the 1.95 m dart with it: 0.65 m tip flick (odrum RC has the same, 0.46 m). Fixed in tools/bl_build.py _despike: children keep their rotation. Rebuilding ulkro b5.
- ulkro ROOT CAUSE of wind-up flicks: authored clips kept the base clip's SHOULDER while idle has it at rest -> frame 0/end 16 cm off idle, thrower in thigh, guard fought it. Fixed (CARRY_IDLE=1 now resets the shoulder too; authoring holds the shoulder at rest). b6 keys: early lift-out key 0.10 + late return key 0.88 (U_CARRY_AX). Diagnostics: NO_GUARD=1, GUARD_WHO=1 env in v3x body_guard.
- ulkro b8 = BUILD OF RECORD (CARRY_IDLE=1 PIN_BAND=0.12 SWING_UP=1 RUN_TARGET=3.5): all clips >=3.32 cm, none inside/near,
  timing 0/0/0/+3/+5/-15 ms, run 3.44 m/s. Exported-GLB dart-tip reversals <=0.17 m (was 0.65). Early key axis "carry" token.
  ODRUM RC finding: its exported Q has a 0.58 m tip flick (despike bug, now fixed in bl_build) + the shoulder carry mismatch.
  Plan: after ulkro audits, rebuild odrum with CARRY_IDLE=1 and re-audit (owner bar: no flicks).
- ulkro RC staged: post LOD_LOCK=1 LOD_R=0.9 (plain simplify opened 54 seam cracks), 10,928 tris, 0 open edges, 2 non-manifold.
- ulkro b9: (0.93 carry hold) added to every authored clip but death: 24 fps export truncates the fractional last frame (W ended 20 cm, R 15 cm off idle). FINDING for all RCs: kemdo/nurrow/odrum attacks start+end 11-28 cm off the idle fist (shoulder carry mismatch).
- ulkro b9 = BUILD OF RECORD: >=3.32 cm, timing ok, start/end <=3 cm from idle, tip reversals <=0.17 m. Finalizing (orm, post LOD_LOCK=1 LOD_R=0.9, stage, audits).
- odrum b9 build dir backed up to build/_diag/odrum_b9 (RC in build/_odrum_v5a untouched). Testing odrum b10 = same flags with the shoulder + despike fixes.
- odrum b10 CLEAN and better than the RC: >=4.11 cm, timing 0/0/5/5/0/5 ms, start/end <=4 cm from idle (was 17-20), tip reversals <=0.11 m (was 0.58), run 3.26. Replacing RC (old RC kept build/_diag/odrum_2k_b9.glb).
- kemdo/nurrow build dirs + RCs backed up in build/_diag. Testing CARRY_IDLE=1 rebuilds (kemdo: RUN_TARGET 3.45 PIN_BAND 0.12; nurrow: SWING_UP RUN_TARGET 3.55 PIN_BAND 0.12).
- nurrow CARRY_IDLE test: W 2.87 cm off the upper arm (<3), R start 12 cm -> NOT adopted; nurrow RC b5 kept (build/nurrow restored from _diag/nurrow_rcbuild; test in _diag/nurrow_cidle). kemdo CARRY_IDLE+W hold CLEAN (>=3.5 cm, timing ok, start/end <=5 cm) -> finalizing as new kemdo RC (old RC _diag/kemdo_2k_rc.glb).
- nurrow c2 (CARRY_IDLE + W fist r 0.57) CLEAN: >=3.21 cm, timing ok, tip reversals <=0.11 (RC had 0.22), start/end <=12 cm (RC 14-23). ADOPTED; finalizing kemdo + nurrow RCs.
- odrum b10 RC audits done + reviewed (limbs/panels fine); odrum_v5a_asset_audit.md updated. Kemdo (rcc) + nurrow (rcn) RC audits running.
- odrum b10 RC audits done + reviewed (limbs/panels fine); odrum_v5a_asset_audit.md updated. Kemdo (rcc) + nurrow (rcn) RC audits running.
- ALL FOUR RCs final 2026-12-18 17:2x: kemdo 1,914,248 / nurrow 1,574,644 / odrum 1,843,676 / ulkro 1,810,440. Audit mds updated. Only the final report remains.
