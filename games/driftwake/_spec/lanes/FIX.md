# Lane FIX — fix stage checkpoint

Started 2026-10-04 (~23:40 CDT) by the first FIX agent (port 8940). No FIX.md
existed. Base: checkpoint commit 874ab0ca (not deployed).

## Status: NOT STARTED — paused at the user's request
The user asked for a status update "before continuing" (same call as lanes
CRIT and ADV). This agent made NO game-source edits, started no server on
8940, opened no browser, and committed nothing. It only read the lane logs
and code and re-ran the five read-only hunt repros (they write no files).

## Environment at start
- No listener on 8930/8931/8932/8940 (Get-NetTCPConnection). CPU 88 %,
  17 chrome / 10 node processes (none mine).
- Integrator battery: scratchpad/battery has 9 logs, newest Oct 1 04:25;
  battery_run1.log ends at "######## qa_enemy_aaa" (no exit line);
  battery_qa_enemy_aaa.log PASS 18 / FAIL 0 (needs 36). 8 scripts exit 0.
  Not yet run: qa_dart, qa_fxwave, qa_pathfinding, qa_flee, qa_density,
  qa_edgefix, qa_boss, qa_bossfix, qa_meshrelease, qa_shrinenet, qa_feelfix,
  qa_questcore, qa_worldact, qa_rewards, qa_ui (+ qa_ownerrepro, qa_questchain
  are not in the BATTERY list).

## Triage (repro re-run 2026-10-04 by this agent, verbatim verdicts)
node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/<x>.mjs
1. hunt_continue_gate -> "VERDICT BUG: the Cold gate is saved but never
   re-raised on CONTINUE in Cold; cold.8 'Cross the Drift' has no portal and
   no waypoint". Code: bossEncounters.js:492 _restoreGate only from setRealm;
   main.js:1536 onContinue. CONFIRMED.
2. hunt_travel_lights -> "VERDICT BUG: cross-realm travel lit the ORIGIN
   shrine (shrine_e) in Sand ... in 3 of 4 sky.solve frame counts". Code:
   progression.js:716 _touchShrines every update (incl. dt 0);
   shrineMenu.js:405-407 enterRealm -> _waitReground -> _place. CONFIRMED.
3. hunt_title_unload -> "VERDICT DATA LOSS: ... (ash 123.5,-45.25 -> cold
   0,0)". Code: main.js:809 _posFor, :814 beforeunload save. CONFIRMED.
4. hunt_slope_sign -> "VERDICT slope term INVERTED ... down=5.223
   flat=8.861 up=12.461". Code: controller.js:483 `-(n.f)*26`; live
   terrain.js:757 delegates to heightfield.js:467 `(-hx/2e, 1, -hz/2e)`.
   CONFIRMED. NOTE: fixing changes surf feel game-wide (trial pars, thrust
   floor, never-reverse clamp, qa_surfspeed) -> flag to owner.
5. hunt_legacy_boons -> "VERDICT NEVER GRANTED: 3 Wardens ... (wallet 0)".
   Code: boons.js:125-129 offers only on live boss:killed first:true;
   progression.js:525 already passes info.legacy. CONFIRMED.
Battery items (3 reports, same gap): CONFIRMED by the listing above.
CRIT playtest: CONFIRMED not started (CRIT.md "NOT STARTED").

## Next (on the user's go-ahead)
1. Fix 1,2,3,5 at the generator, each with its hunt_*.mjs as before/after.
2. Fix 4 (slope sign) only with the owner's OK on the feel change; then
   re-check Sand start, qa_surfspeed, trial pars.
3. Probe-only: qa_boss/qa_bossfix advance quests.main[r] until
   bossUnlocked(r,'realm'); add qa_ownerrepro --local + qa_questchain.
4. Re-run Node suites (questmachine, worldact, rewards unit/ledger/ui,
   ui_node, wiring_node), then resume the battery from qa_enemy_aaa on one
   browser at a time.
