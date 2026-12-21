# fighters_D resume notes (rishal, tunlan, vashil)

## 2026-12-18 resume (agent 2)
- Meshy ledger: meshy/v4/_state.json. Vashil used 61 credits (multi3d 35, remesh 5, rigcheck 1, rig 5, rod 15). Tunlan 0, Rishal 0.
- Checked Meshy task list (tools/_list_tasks.py, free): the 00:51-00:55 12-18 multi3d/remesh/rig tasks are ANOTHER agent's (cobalt steel knight texture prompt), not tunlan. Tunlan chain never submitted (empty log).
- Vashil: RC build/_vashil_v5a/vashil_2k.glb + AUDIT_vashil.md exist. Missing: owner hand/limb inspection per clip, front+side+back.
- Tunlan: concepts/views/final/tunlan_{front,right,back,lamp}.png exist; contact sheet not yet judged.
- Rishal: nothing yet.

## Progress log
- 12-18: Vashil owner inspection done (limbs_vashil_a/b/c.jpg), all pass; appended to AUDIT_vashil.md. Vashil = DONE. Next: tunlan contact sheet.
- 12-18: tunlan ref set judged OK (shots/tunlan_reference_set.jpg, same standard as vashil). Starting Meshy chain: log meshy/v4/_log_chain_tunlan.txt
- 12-18: tunlan Meshy chain done (multi3d, remesh, rigcheck, rig, lamp i23d) -> meshy/v4/tunlan, meshy/v4/tunlan_lamp. Configs added: bl_prop_v5 CFG tunlan, v3x_weapons CFG/AUTH/BASE_CLIPS/LEGS tunlan_v5a, sockets x_lamp/x_gesture_*.
- 12-18 01:20: tunlan prop attach (thumb fix, bl_prop_v5) + build (upright_carry 8 deg, HAT_ABOVE 0.085, brim-safe AUTH keys b1/b2) -> build/tunlan/tunlan_raw.glb. Next: check v3_checks, post (_post_variant_fid.sh tunlan _tunlan_v5a), audit, limb sheets, in-game.
- 12-18 06:00: tunlan_2k v1 audit: clearances all >=3.2 cm; run slide 19/1.6 cm FAIL (left foot skims floor at 6 m/s before touchdown); timing Q/W 33-34 ms late (b3 hold keys eased). Trying LEGMODE=B build -> build/_tunlan_v5b
- 12-18: _tunlan_v5b (LEGMODE=B) worse: run slide 30.6/3.3. Back to A. Trying PIN_BAND=0.14 -> _tunlan_v5c (+ cast_a2 key 0.37)
- 12-18: _tunlan_v5c (PIN_BAND=0.14) PASSES: run slide 1.6/1.1 cm, timing within 1 frame, clearances >=3.2. Candidate = build/_tunlan_v5c/tunlan_2k.glb. Next: limb sheets, in-game panels.
- 12-18: TUNLAN DONE (v5c). AUDIT build/_tunlan_v5c/AUDIT_tunlan.md, limbs_tunlan_a/b, ingame_tunlan_old_rct_zoom.png. NEXT: rishal (not started: no refs, 0 credits) - needs dual-knife v3x extension.
- 12-18 (agent 3, RISHAL): refs done: concepts/views/final/rishal_{front,right,back,knife}.png (xAI 5 calls ~$0.31), contact sheet shots/rishal_reference_set.jpg judged OK (crest, blade visor, reverse-grip glass knives; crimson/cream/grey/gold/rose). Design decision: BOTH knives = rigid parts skinned 100 % to hand.R / hand.L inside the GLB (no engine change: render/vfx/sockets.ts resolves any socket name; catalog already has weapon_r=prop.R, weapon_l=prop.L, knife_tip_r/l). Work dir build/rishal. Old model + splash: build/rishal/ref_old. Next: Meshy chain (log meshy/v4/_log_chain_rishal.txt).
- 12-18 Rishal Meshy chain DONE (meshy/v4/rishal, meshy/v4/rishal_knife/prop.glb). New tool tools/bl_prop_dual.py (two reverse-grip knives) written, not yet run.
- 12-18 Rishal: bl_prop_dual.py run OK (meshy/rishal_v5a/rigged.glb; both fists closed, 0 verts inside handles, rest clearance 8.4/8.8 cm; shots/_v5_rishal_grip_sheet.jpg). v3x_weapons.py extended (CFG rishal_v5a kind "knife", dual: left knife seg["L"], free-arm "shk" keys with knife orientation, carry_from_base, guards/measure wrapped for both sides, sockets prop.R/L x_knife_tip_r/l x_visor_ridge, crit clip). Other fighters' paths unchanged (all new code behind C["dual"]/kind knife). Build script tools/_rishal_variant.sh <dir> (RUN_TARGET 3.26 model = 3.65 game at scale 1.12; stride tool _stride_rishal.py).
- 12-18 Rishal DONE (pending owner look): build/rishal/rishal_2k.glb (= build/_rishal_v4), AUDIT build/rishal/AUDIT_rishal.md. 10,600 tris, 0 open edges, both knives >= 3.55 cm clear in all 18 clips, strikes within 7 ms, run slide 1.7 cm. Local catalog tag rcr. Panels shots/ingame_rishal_old_rcr*.png, limb sheets shots/limbs_rishal_A..D.jpg. bl_prop_dual.py now welds + decimates knives to 1300 (KNIFE_TRIS). bl_build.py: one extra body + wrist guard pass only when V3W.C["dual"]. Credits 61/120.
