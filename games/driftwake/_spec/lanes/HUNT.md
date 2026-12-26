# Lane HUNT — code bug hunter checkpoint (Node only, no browser, no source edits)

Started 2026-10-04 by the first HUNT agent. No HUNT.md existed at start.
Base commit: 874ab0ca (meaning layer checkpoint). Repros: _harness/hunt_*.mjs.
Run each: node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/hunt_<x>.mjs

## Read end to end so far
progression.js, questSystem.js, questData.js, events.js, main.js diff + menu
flow, input.js diff, boonPick.js, ending.js, introCard.js, interact.js,
shrineMenu.js 1-560, boons.js, relics.js, shop.js, modifiers.js, bounties.js,
trials.js 290-640, caches.js open/save, bossEncounters diff, controller diff,
hud.update, portal enter logic, ffg_shell.js menu/pause/restart.

## Proven (repro + verbatim output)
1. LEAD 1 slope sign INVERTED in controller.js:483 (not the probe).
   hunt_slope_sign.mjs (real controller + real Heightfield.prototype.normalAt
   on a 0.30 plane): "VERDICT slope term INVERTED: heading downhill brakes
   below the flat baseline, heading uphill accelerates above it  down=5.223
   flat=8.861 up=12.461". Pre-existing (not in the meaning-layer diff).
   trials.js replays the grade at its WORSE sign, so trials stay gold-able.

2. Cross-realm FAST TRAVEL lights the ORIGIN shrine in the DESTINATION realm.
   hunt_travel_lights.mjs (real shrineMenu click->travel, progression, quest,
   shrine.js; enterRealm in main.js order with sky.solve spanning N frames):
   N=0,1,2 -> "sandShrineE_litAfterTravel":true, "activations":["sand:shrine_e(first)"],
   "echoLines":["sand:shrine_e 'Brasswell Anchor'"], "sandRingLit":1; N=3 -> false.
   "VERDICT BUG: ... in 3 of 4 sky.solve frame counts". Cause: progression
   .update(0) runs _touchShrines in frozen frames (main.js:1273) while
   _waitReground holds the player at the origin anchor after realm:entered.
   (Harness note: microtasks must be drained with setImmediate; 2 Promise
   ticks fabricated a leak at N=3 — fixed before the final run.)
3. CONTINUE in Cold after the Cold realm boss died, before stepping through:
   gate never re-raised. hunt_continue_gate.mjs: RUN1 portalOpen true, saved
   bossGates.cold; RUN2 {"savedRealm":"cold","calledEnterRealm":false,
   "step":"cold.8","directorSeesGate":true,"portalOpen":false,"questWaypoint":null};
   sand->cold round trip -> portalOpen=true. "VERDICT BUG".
- boonPick.update ignores input.panel: a queued offer can open in the SAME
  frame ending.start froze time -> non-LIFO freeze restore -> S.freezeTime
  left TRUE after both close (narrow timing).
- hud.update builds two template strings per frame (lead 3) — confirm alloc.

4. LEAD 2 Math.random: hunt_random.mjs -> identical enemies.spawn("rimeImp",30,0,3)
   twice: yaw 1.4063 vs 0.8586, orbitR 6.6268 vs 4.0718, strafeT 3.2265 vs
   3.3685; sites hit: enemies.js:846/859/860/861, encounters.js:830/915/946/
   952/958, combatData.js:860. Pre-existing combat code.
5. LEAD 3 alloc: hunt_hud_alloc.mjs -> {"hudUpdate_B_per_call":95.1,
   "hudReadoutTemplateStrings_B_per_call":95.1,"integerCompareControl_B_per_call":0,
   "minimapUpdate_B_per_call":15.1,"performanceNowAlone_B_per_call":15.1}.
   Both lines pre-existing (parent commit hud.js:146/151, minimap.js:113).
6. LEAD 4 overlap (STATIC CSS lower bound; browser NOT RUN): hunt_overlap_css.mjs
   -> toast [146,239.8] over boss frame [118,170.8] by 24.8 px; dialogue
   [178,240] over toast by 61.8 px (same z 56, dialogue later in DOM).
7. LEAD 5 pulse: hunt_ending_pulse.mjs -> every shrine visual input identical
   before and at 0/25/50/75/100% of the flyover; "grep -ci pulse shrine.js -> 0".

8. Freeze race (narrow timing, alignment PINNED in the repro): hunt_freeze_race.mjs
   -> same frame: {"freezeTime":true,"boonPickOpen":true,"panel":"ending"};
   Esc: {"freezeTime":false,"boonPickOpen":true} (world runs under the modal);
   Digit1: {"freezeTime":true,"boonPickOpen":false,"anyModalOpen":false,"panel":null}
   "VERDICT BUG ... S.freezeTime is stuck TRUE". Cause: boonPick.update gates
   on anyModalOpen/shell/overlay but not input.panel; each module restores its
   own _freezeBefore (non-LIFO).

9. Title-screen unload overwrites the saved realm/position (pre-existing
   main.js:814 beforeunload + :809 _posFor): hunt_title_unload.mjs ->
   saved {"pos":{"x":123.5,"z":-45.25,"realm":"ash"}}; after title unload
   {"pos":{"x":0,"z":0,"realm":"cold"}}; "CONTINUE resumes at: {x:0,z:0,
   realm:cold}"; "VERDICT DATA LOSS".

10. Legacy (v1-v3) save with Wardens already dead never gets those boons or
   their first-kill glass: hunt_legacy_boons.mjs -> {"loadedSchema":3,
   "bossesKilled":["cold:mini","cold:realm","sand:mini"],"boonStates":{all
   "locked"},"boonPending":[],"wakeGlass":0}; "VERDICT NEVER GRANTED: 3 Wardens".

## Checked, NOT bugs (with evidence)
- caches.js relicFor vs relics.js relicFor: scratchpad relicmap.mjs ->
  "MAPPINGS AGREE: true" (all 12 realm/source pairs).
- Undying Wake / Brass Buckle completeness: grep of every health-lowering
  write in src (non-UI) -> only enemies.js:1957 (_hurtPlayer), which is wrapped.
- alive[] usage in meaning-layer files: every use pairs with hp<=0 or an id
  match (questSystem:806/814, bounties:450, progression:1070).
- Quickened Spikes key: spellSystem COOLDOWN {4:10} = Digit4 spikes -> 8 s.
- main.js autosave heartbeat uses game dt (main.js:1298) -> no title-screen save.
- Dialogue/toast queues bounded (QUEUE_MAX 6).

## Leads status
All 5 leads reproduced (1 inverted sign confirmed in controller, not probe).

## STATUS: DONE (this pass). Nothing in flight. No game source edited, nothing
committed. Files NOT read end to end this pass: worldMap.js, journal.js (only
close/update/ui:open), compass.js, toasts.js, beacon.js (set/setRealm only),
caches.js placement, trials.js build, storyText.js.

## Next
repros for the 3 suspects; leads 2-5; remaining files: journal, worldMap,
questTracker, compass, dialogue, toasts, minimap diff, spellHits/spellSystem/
vortex/portal diffs, beacon.js.
