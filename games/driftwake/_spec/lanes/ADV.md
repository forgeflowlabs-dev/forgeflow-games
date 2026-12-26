# Lane ADV — adversarial verifier checkpoint

Started 2026-10-04 by the first ADV agent (port 8932). No ADV.md existed.
Edits NO game source. Commits nothing.

## Status: PAUSED at the user's request (static review done, no probes run)
The user asked for a status update "before continuing". This agent read the
lane logs, the acceptance probe and its run logs, and reported. It did NOT
start a server on 8932, open a browser, or write/run any new probe.
(Same call as lane CRIT, which also paused.)

## State observed (2026-10-04 ~23:16 CDT)
- No listener on 8921/8923/8924/8925/8930/8931/8932; CPU 85 %; 0 chrome,
  10 node processes (not mine).
- `find src -newer scratchpad/meaning_run3.log` -> no files: the source tree
  is the one run 3 tested. Checkpoint commit 874ab0ca (not deployed).
- Integrator battery run 1 STOPPED mid qa_enemy_aaa (last line
  "PASS sand:dustMage", file time Oct 1 04:25); 8 of its scripts finished.
  QUEST §10's "36/36 enemy gauntlet, boss probes, existing gates" = NOT PROVEN.

## Static findings (from reading qa_meaning.py / qa_meaning_page.js / run logs)
1. A11 save->reload: bounties, lore and savedTrials are read from the
   localStorage blob, not the live systems -> "dead bounties restored" is
   not tested by A11 (blob unchanged across a reload). Boons/relics compared
   as ID lists only; no damage / leash measured after CONTINUE. rerolls 0 on
   both sides; no shop purchase made (only trail.frost from the trial).
2. A2b/A2c accept scripted kills: run 1 PASSED with "boltKills": 0,
   "scriptedKills": 5 (ding 57.25 s). Runs 2/3 did get 5 real kills.
3. A4 "not before" = 12 test-mode samples over ~6 game-s while cold.4 was
   open, plus 6 normal samples. Never sampled during cold.1-3 or for the
   REALM boss before cold.6.
4. A5 after-pick sample had an extra "splash" 2.1681 hit on the QA target
   (dealt 15.06 -> 18.43 = x1.22); the check filters to the spikes tag
   (15.056 -> 16.2605 = x1.08). Source of the splash not proven.
5. A6b measures the bolt's leash set at cast (40 -> 48), not distance flown.
6. NEW RUN after a real save and "intro shows once" across NEW RUN: Node
   only (qa_ui_node N1/N2, qa_rewards_unit, qa_questmachine C5,
   qa_worldact_node "new run"). No integrated (main.js) check.
7. Lane W's reload proof (caches/trial best/bounty dead) ran on W's own page
   wiring before integration; INT patched the lane pages afterwards.

## Next (when resumed)
1. Node probe (own): boss gate sampled every frame from cold.1 to cold.4 and
   cold.5 to cold.6 with TEST on (never armed), then armed after.
2. Node ledger (own): Rime Edge / Glacial Guard / Frostglass Lens on real
   SpellHits damage, character.hpMax, bolt travel distance.
3. Node: progression save -> new Progression load -> CONTINUE path; compare
   LIVE systems (bounties.isKilled, journal lore, mods fields), then
   newGame() resets every section; intro arms on new, not on continue.
4. Browser (one, port 8932): fresh save, real bolt kills only, first ding,
   fast travel same/cross realm, NEW RUN after a save.
