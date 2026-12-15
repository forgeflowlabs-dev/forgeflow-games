## IG robot lane (port 5401) — cross-lane notes
* IG edited README.md with the Edit tool on ONE line pair only (the bossframe "paw slam 659 m / breath cone / ridge charge"
  sentence -> DOUBLE STAMP / AUGER BLAST / PLOUGH RUN). UX owns the rest of README (its IG lines 12 / 441 were already fixed).
* IG edited public/game_meta.json description: IRON GULLY "a pale ridge-backed beast" -> "a snow-clearance walker ...".
* IG edited _spec/GATEKEEPERS.md lines ~99 and ~541 (IRON GULLY wording only), CONTRACT §1/§2/§10 IRON GULLY rows + lines 212/585.
* hazardview.ts: IG added a `frost` owner!=='titan' branch (brine slush decal + slush lumps + spray dots); titan frost untouched.
* tsc currently reports `_harness/scratch/fin/BAL/tags.ts(1,12): error TS1375` (BAL scratch file, not IG).
* IG: the bootcheck shader warning 'X4000 use of potentially uninitialized variable (f_paint)' seen in UX chrome logs after 16:18 came from IG's hazardview frost paint() early return; restructured (single return) at 16:33 — re-verify with bootcheck.

## UX lane (port 5402) — cross-lane notes / requests
* RULE (item 1): BANISH is now REFUSED on a card the titan owns (`upgrades/draft.ts banishOwned`; banishCard returns null,
  no charge / list / tally / rng change). UI: the ✕ corner is greyed + struck through (tooltip STR.draft.banishOwned) and a
  press flashes `CAN'T BANISH — YOU OWN IT` on the card. The alternative (banish frees the slot) was rejected: it turns
  every BANISH charge into a 9th/10th card, and scrapping needs an un-apply path. Written up in FEATURES_V2 §7.7 rule 4 + 7.
* REQUEST → owner of `_harness/probe_evolutions.ts` (Gate/merge; UX does not own it): section 12's assert
  "banish refill while full keeps 3 cards, none new" banished an OWNED card, which is now refused, so the live probe exits 1:
  `FAIL  banish refill while full keeps 3 cards, none new (complaint_department,slow_drip_permit,rubble_brunch → null)`
  (`fin/UX/p2_evolutions.txt`, "RESULT: 2469 checks passed, 1 failed"). Replacement block (an assert for a changed rule,
  replaced not deleted — list it in the probe header): `fin/UX/probe_evolutions_request.txt`. It asserts (a) BANISH on an
  owned card is refused with charge / banished / tally / offer / rng untouched, (b) the refill rule on the unowned SHARES-A-SLOT
  half while full (3 cards, none new, one charge spent). A temp copy with the block ran at 17:1x on the shared tree:
  "RESULT: 2472 checks passed, 0 failed" (`fin/UX/p2_evolutions_patched.txt`; temp file deleted).
* REQUEST → owner of `src/ui/styles.css` (item 5, not a UX file): the `LEVEL UP` stamp `.bt-lvflash` sits at `top: 0` of the
  HUD status card, so it lands on the card's header row (titan nameplate + LV). Measured in Chrome (ux_chrome.py B, BRIARWICK
  GRID-EAST): as shipped 3620 px² over the header row (190 px² over the name); with
  `.bt-lvflash { top: auto; bottom: 100%; }` (the stamp stands on the card's top edge instead) 0 px² / 0 px²
  (`fin/UX/chrome/B1_levelup_asis*.png`, `B2_levelup_patched*.png`). hud.ts's lvFlash animation only moves opacity/transform,
  so the patch is those two properties in the `.bt-lvflash` rule (styles.css ~line 320).
* Item 5, burst words: fx.ts HUD-rect avoidance was built and REJECTED (A/B in Chrome, 3 titans × 3 maps: words over a HUD
  panel 0/1203 without it vs 22/1214 with it — no observed problem to fix). fx.ts == HEAD. Diff kept: fin/UX/fx_hudrects_REJECTED.diff.
* Item 3 camera: MERGE's per-link cap is in the tree; verified in Chrome (ux_chrome.py D): link>8-only frames add 0 trauma
  (16 such frames in a 26-link cascade), total 0.48 per cascade.
* Item 6: VOLT-KITE colourway 2 SLEET now takes a steel hide / slate saddle / teal-slate sails when the unlock palette is light
  (`titans/models.ts buildVoltkite`, `light` branch only); canonical + SODIUM LAMP renders byte-identical (tt pal0/pal1 PNGs).
* tsc: 0 errors outside `_harness/scratch/`; the only errors are in `_harness/scratch/fin/BAL/*.orig/.new.ts` scratch copies.

## IG lane (IRON GULLY robot, port 5401) -- 2026-09-29
- Files touched: src/ai/bossview.ts, src/data/bosses.ts (IG strings; default subtitle now "CRACK THE SPINNER - BUILD FRACTURE"), src/audio/sfx.ts (IG cues + shared 'breath' blast cue), src/render/projectileview.ts (steel road plate), src/render/hazardview.ts (boss frost = brine slush + auger spray), _spec/CONTRACT.md IG rows, _spec/FEATURES_V2.md 10.1 IG row, README IG lines. src/ai/bosses/irongully.ts NOT changed.
- For GATE / other lanes: tsc --noEmit fails ONLY on _harness/scratch/fin/BAL/{bot_draft.new.ts,parkade6.orig.ts} (tsconfig includes _harness scratch) -- BAL lane should move/rename them (.txt) before the gate.
- Creature words left in files IG does not own: src/ai/bosses/irongully.ts header/beak() comments (sim file, frozen by task), src/core/config.ts comments "paw slam"/"paw rings" (lines ~73-77, 457-465), CONTRACT.md line ~817 "IRON GULLY breath" (orchestrator decision text). Suggest a comment-only pass by the owner of those files.

## BAL lane (difficulty + fairness, no dev server) -- 2026-09-29 ~22:40
- Files changed: src/core/config.ts (ENEMY_DMG_RANK_MUL Size IV-V 1.8 -> 2.4 + comment only), src/ai/bosses/parkade6.ts (rig parks while the till is out), src/ai/bosses/caisson4.ts (TROLLEY.inR 0.3: trolley rail offset toward the rig), _harness/bot_draft.ts (BUILD SLOTS read). src/ai/director.ts + src/data/enemies.ts end byte-identical to HEAD (every temporary BALTMP env switch removed; `grep -rn BALTMP src _harness/*.ts` = 0). tsc --noEmit: 0 errors. The IG tsc note is resolved (BAL scratch copies renamed .txt).
- Final battery (BAL/final/SUMMARY.txt): GATE 2 fresh PASS, full PASS; probe_boss3 PASS (MOLO open-till 44.4 %); probe_ai PASS; city/combat/econ/titan/upgrades/ult/map/meta/endless/icons exit 0; probe_balance P-human B11 82/96 (B1 19/21/21/21).
- REQUEST -> owner of _harness/probe_gatekeepers.ts: case 7 `SWITCHBOARD-5: engagedS stays 0 ... (10/12) - voltkite/lockwater 3.67 | briarwick/lockwater 1.70` now FAILS. Traced: the engagement is by PROXIMITY (dist 4.96 -> 3.85 H <= band 4.5 + margin 0.5), no titan damage (last hit 131-150 s earlier), no add hits. atGate() builds the fixture titan with the gate bot's drafts, so the case depends on the build: with the slot-aware draft BRIAR draws Curfew in Effect (moveSpeed x0.88, a ONE-OFF the slot code never scores) + Oversize Load x2 (moveSpeed 1.034 vs 1.25) and SWITCHBOARD-5 catches the avoider; the HEAD draft passes 12/12. Suggest the case-7 fixture pin the titan's move stats (or its build) so it measures the fatigue clock, not the loot stream. BAL did not bend the draft to dodge it.
- probe_evolutions 1 failed is the UX banishOwned assert already requested above (identical line).

## GATE (port 5178) -- 2026-09-29 ~23:50 (evidence: fin/GATE/STATUS.txt, fin/GATE/r2/)
- Lane items finished by Gate: IRON GULLY creature words -> machine wording, COMMENTS + one helper name only
  (irongully.ts header, beak() -> nozzle(), 2 inline comments; config.ts 6 comment lines; CONTRACT line 817). Sim ids
  (coneBreath / pawSlam / tags / kind 'frost') unchanged. Proof: probe_boss3 output byte-identical to BAL/final/boss3.txt;
  probe_ai identical except the two wall-clock "sim ms/tick" lines. probe_evolutions replacement + .bt-lvflash rule were
  already in the tree (applied before this Gate run) and verified: evolutions 2472/0.
- probe_gatekeepers case 7 still FAILS (10/12). Traced (r2/t7b2.log, t7v2.log): the fixture runner, boxed into a pocket
  at a map edge, spends its dash charges along a heading within ~3 deg of the bearing TO SWITCHBOARD-5 (briar 5.6 H ->
  3.6 H; volt -> 3.68 H), so rule a (proximity) engages it. rig speed scales with titanWalk (titanMaxSpeed x moveSpeed),
  so BAL's "slower titan" reading is not the mechanism. A dash-away guard was tried and did NOT fix it (volt 3.67 same,
  briar 1.70 -> 4.20) -> REVERTED; probe_gatekeepers.ts == HEAD. Engagement here only speeds the fatigue clock (player-
  favourable), so no fairness harm; needs a runner that escapes pockets (fixture) -- left failing, reported.
- Chrome battery could not run validly: a trivial WebGL page with NO game code gets 0.2-0.8 fps rAF headed (0.0 headless),
  a tiny shader compile 126-18189 ms (r2/raf_env.py; GATE STATUS). Box-wide GPU/compositor starvation from other sessions.
- Gate committed + pushed 3d38ebae (ls-remote verified). Open: case-7 fixture runner (pocket escape), probe_city timing on a loaded box, Chrome battery re-run on a quiet box, IG plough read at Size IV when the titan stands on the blade.

## critic (port 5403) -- 2026-09-30
* ENV: the Chrome starvation Gate hit is the D3D11 ANGLE path, not CPU. Trivial WebGL rAF (fin/critic/env2.py): d3d11 0.0-1.0 fps
  (HIGH priority / headless / no-vsync all ~0), --use-angle=gl 0.0, **--use-angle=vulkan 9-14**, swiftshader 50. The real game on
  vulkan + --disable-gpu-vsync + ?quality=0: rAF 21-36 fps, sim ~0.9x realtime (fin/critic/b_vk0.txt) vs swiftshader 1.2-1.9 fps.
  Chrome batteries can run today by swapping `--use-angle=d3d11` -> `--use-angle=vulkan` in common.FLAGS (critic does it in-process only).
* critic results (fin/critic/STATUS.txt, runs/*, model_*/, drafts_*/, briar_look*/): VOLT-KITE died to IRON GULLY (boss 63 %), BRIARWICK LV1 lash
  (6.9 m) never reaches standing shooters (fire from 8-12 m), root coils only on 40+ HP foes for 0.36-0.6 s (0 rooted events at Size I),
  ARTERIAL BYPASS evo card: the 'AB' clip photo covers its desc text; Size I STENCIL-1 dry moat is 3 m (0.6 H) - walk-outs overshoot into the ring.
