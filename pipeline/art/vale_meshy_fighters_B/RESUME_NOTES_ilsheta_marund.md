# RESUME NOTES - Ilsheta + Marund (fighters_B)

Order: Marund first (partial work existed), then Ilsheta. Never redo a paid step whose output exists.
Tools: use `tools_m/` (copy of `tools/`; Sukri's files untouched).

## Spend so far
- xAI (state/usage/xai_image.jsonl, 2026-12-18): marund_concept_a 0.04, marund_front 0.07, marund_prop_maul 0.07, marund_front2 0.07, ilsheta_concept_a 0.04 = $0.29
- Meshy: marund 0, ilsheta 0 (meshy/_state.json)

## Marund
- [x] concept_a, front (no maul), front2 (bigger dome = identity of flat concept), prop maul  (concepts/views/)
- [x] back + right views (marund_back.png, marund_right.png; +$0.14) - contact sheet checked OK
- [x] multi3d task 01a287f1-cbb7-7467-be5a-b4c32f694eec SUCCEEDED 35 cr (chain crashed on missing folder AFTER success; recovered free with `meshy_v4.py resume3d`) -> meshy/marund/high.glb, thumbs look right
- [x] (DONE, 61 cr total marund: multi3d 35, remesh 5, rigcheck 1, rig 5, maul i23d 15) remesh/rigcheck/rig/i23d maul: `bash tools_m/chain_rest.sh marund marund_maul concepts/views/marund_prop_maul.png` (log build/_log_marund_meshy2.txt) - if it stops, check meshy/_state.json for SUCCEEDED tasks before re-running any step
- tools_m edits: v3x_weapons.py CFG marund_v5a (kind maul, head_ring accent, maul sockets); meshy_v4.py mkdir + resume3d
- Rig: Meshy gave only Thumb/Middle/Pinky finger chains (no aux palm) -> bl_prop_v5 made tolerant (FP = present fingers)
- Build: `SKIP_PREP=1 bash tools_m/build_fighter.sh marund bN` (prep = rigfix+prop; build; orm; post 2k/4k). b5 = current.
- Keys: AUTH["marund_v5a"] in tools_m/v3x_weapons.py (overhead smash, sweep, Q barge, W slam, E lob, R windup, domefall_leap)
- b6 fixed cast_ult (IK from frame 0 at the measured carry): clearance 14.9 cm. b7 attack/W strike keys at 0.45 (timing within 1 frame).
- b8 = CURRENT: DESPIKE_SKIP=run (despike broke the run foot pin: 17 cm slide -> 3.1/1.5 cm). Build cmd:
  `DESPIKE_SKIP=run SKIP_PREP=1 bash tools_m/build_fighter.sh marund b8` then post with LOD_R=0.92 for 4096 then 2048 (marund.glb = 2k)
- RC: build/marund/marund_2k.glb (2,130,228 B, 10,137 tris), marund_4k.glb. audits: asset_audit_raw.json, timing_table.json (tools_m/timing_fb.py), stride.json, smooth.json, validate_marund_2k.txt (0 errors)
- local catalog tag `mb` (make_b_catalog.py mb marund=marund/marund_2k.glb:2.10:1); compare_shots old done, mb running
- viewer.html: added cam=body (d, ty) for close full-figure; tools_m/closeups_all.py = owner hand/limb sheets
- [ ] audits (asset_audit, timing, stride, smooth), panels (gamecam old/new, close-ups hands front/side/back), audit md

## Ilsheta
- [x] concept_a (has pole + lantern + chimney)
- [ ] everything else

## 2026-12-18 Marund DONE (b11)
- size raised to top 2.25 m, maul 1.45 m: env TOP_Z=2.25 PROP_LEN=1.45 BUTT_Z=0.84 DESPIKE_SKIP=run (SKIP_PREP=1 after prop step)
- b10 out-first swing keys (_MC/_MOUT); b11 authored death (maul drops flat). b8 copies kept in build/marund/_b8
- audit: marund_v5a_asset_audit.md; panels shots/ingame_marund_old_mb3*.png, shots/marund_owner_check_*.jpg
- NEXT: Ilsheta from step 1 (views from concepts ilsheta_concept_a)

## Ilsheta (started 2026-12-18)
- prompts concepts/views/prompts/ilsheta_{front,back,right,pole}.txt; tool: `python tools_m/gen_views.py edit <name> <prompt> <src.png>`
- [x] ilsheta_front.png ($0.07, from concept_a), ilsheta_prop_pole.png ($0.07) - check before back/right
- [x] back + right ($0.14). xAI Ilsheta so far: $0.32. Meshy ilsheta 0.
- [~] Meshy chain started: log build/_log_ilsheta_meshy.txt (if stopped: check meshy/_state.json for SUCCEEDED before re-running; multi3d recover with meshy_v4.py resume3d)
- [x] Meshy chain done: meshy/ilsheta (high, remesh, rigged, thumbs match concept), meshy/ilsheta_pole/prop.glb. Balance now 1994.
- tools_m edits: bl_prop_v5 CFG ilsheta (top 1.90, pole 1.78, butt 0.06, bulge_out); v3x CFG ilsheta_v5a (crook, lantern accent, x_lamp, head_sockets x_chimney_top); AUTH ilsheta_v5a (+crit); bl_build CLIPS crit for ilsheta
- NEXT: `bash tools_m/build_fighter.sh ilsheta b1` (rigfix + prop + build + orm + post) then post LOD_R=0.92
- b1 hung in body guard (pole through coat at rest, WRIST_DEV 32 -> 38.5 deg). WRIST_DEV 60 default for ilsheta -> 10.5 deg, rest clearance 4.4 cm. Prop step done; build with SKIP_PREP=1
- b2 built (checks OK except attack2 flip 35 m/s, cast_ult 1.49 cm) -> b3 re-keyed attack2 + cast_ult
- b3: all clips >= 3 cm; timing ok except ult -36 ms -> b4 lower ult windup key
- b4 = CURRENT Ilsheta build (all clips >= 3 cm, 0 inside; timing within 1 frame incl. crit). stride ok (run ref 3.42, slide 1.4/2.5 cm), smooth ok.
- Black flecks on right fingers/sleeve = AO bake (white AO test clean). FIX: bl_orm two-sided AO (ORM_TWO_SIDED default 1 for ilsheta) -> flecks gone (shots in scratch hands6). tools_m/ao_fill.py written but NOT needed/used (did nothing). ilsheta_orm.png now = two-sided bake.
- Ilsheta catalog plan: height 1.90 scale 1.08 (old 1.72 x 1.19 = 2.05)
- NEXT: final post 4k+2k LOD_R=0.92, owner sheets again, check run (floor guard swung pole 22 deg out in run), in-game panels, audit md
- thumb fix: bl_prop_v5 thumb_oppose (swing thumb base toward shaft): thumb gap 2.6 -> 0.09 cm. prop step re-run; b5 = build with it (SKIP_PREP=1)
- b5 (thumb) ok but attack2 twist flip 44 m/s -> b6 side pinned (1,0,0) in attack2+crit
- b6: attack2 frame-5 flip = bl_build _despike hemisphere bug (slerp across q/-q) -> fixed in tools_m/bl_build.py; b7 rebuild
- b7 attack2 flip = IK elbow branch flip (forearm 180 deg f3-5) -> b8 windup moved toward attack1's
- b8: flip gone, attack2 clr 1.35 -> b9 windup out/up slightly
- b9 = CURRENT Ilsheta (attack2 fixed). next: final post/audits/sheets/in-game/audit md
- audit md written (ilsheta_v5a_asset_audit.md); in-game captures running (compare_shots old + ib)
## 2026-12-18 BOTH DONE. Ilsheta b9 final: panels shots/ingame_ilsheta_old_ib*.png, owner sheets shots/ilsheta_owner_check_*.jpg, audit ilsheta_v5a_asset_audit.md
- Spend total: Meshy 122 credits (61 + 61); xAI Marund ~$0.39 + Ilsheta $0.32
- Note: bl_build _despike hemisphere fix landed AFTER Marund b11 (his despike: RightArm frame 1 in attack1/2, speeds clean)
