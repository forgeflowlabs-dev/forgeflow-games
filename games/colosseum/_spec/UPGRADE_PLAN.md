# Colosseum upgrade — plan ledger

Owner, 2026-11-30: "start fix 1 then do all 5 in order. more than this i believe the game needs a
full upgrade - all graphics upgrade, all animations and 3d rendering may need to be redone or fixed;
can use mixamo and blender ... the battle should be FUN - which it ISNT now. it should be like a REAL
gladiator game."

This file is the lead's running ledger: what is done, what is in flight, what is next, and how a
change gets verified and shipped. Update it when a lane lands. It is not deployed (`_spec` is
excluded by `pipeline/deploy_game.py`).

Owner, 2026-11-30, after R1a went live: "keep going - do you see the fighters dont hold weapons
properly, some bodies dont even stand or run with proper animations, the fighting is bland and just
has an ARC, no real swinging, parry or dodge, etc. Review these ideas as well as you work on other
fixes. and of course overall improvement of all visuals and graphics - audience looks terrible for
example".

| Owner's point | Cause on the live cast | Where it is cured |
|---|---|---|
| Weapons not held properly | 24-bone rig with no fingers (flat open hand); fist on the pommel; blade pinned upright by pose layers | New fighters in the game (closed fist under the guard, shield on the forearm) — lane "new fighters in game", pulled forward ahead of the new combat rules |
| Bodies do not stand or run properly | No guard stance, no strafe or back-step clips; forward walk used for everything; one stride speed | Same lane: guard idle, walk, back-step, strafes, run blended from real velocity |
| Fight is bland, "just an arc", no swing / parry / dodge | Attack feedback is a ground wedge; no parry or dodge animation exists; one verb | Same lane (real cuts per direction, block, authored parry beat and quick-steps); then W05 moveset, W08 duel AI, W09 feedback; ground arcs to be toned down in W09 |
| Audience looks terrible | Flat impostor cards of six people in a grid on a blank wall | Lane "audience and arena" (crowd rebuild + PD-08 dressing), started the same day |
| Overall visuals | Orange grade, unlit presets, no contact shadows, flat sand, plain HUD | Fix 3 (PD-01/02) in flight; PD-03/04/05/07/10 follow |

## Sources
- Audit (measured, 2026-11-29): `deliverables/audits/colosseum-2026-11-29/` (report + `audit_text.txt` + evidence).
- Combat direction: `_spec/COMBAT_DIRECTION.md` (work items W01-W14).
- Presentation direction: `_spec/PRESENTATION_DIRECTION.md` (work items PD-00..PD-13).
- Measuring rig (real Chrome, real GPU path): `tools/rig/README.md`.
- New cast pipeline: `tools/cast/README.md`; outputs in `assets/cast/`.

## Releases
- **R1 — the five audit fixes.** Fix 1 render budget · fix 2 kill/death/attacks · fix 3 lighting
  (= PD-01 colour pipeline + PD-02 four presets that light the fight) · fix 4 camera + spacing
  (= camera wrap [done in fix 2], shoulder offset, W03 free mouse-look with soft lock, W04 measure /
  footwork / stamina) · fix 5 timing + input (attack on press, no input leaking through pause/menus).
  Drawing between sim steps moves into W07 (it rewrites the same view update).
- **R2 — the duel release.** New Mixamo cast + W02 move table + W05 moveset/defence rules +
  W06 controls + W07 animation driver + W08 duel AI + W09 feedback; with PD-03 grounding, PD-04 sand,
  PD-05 fighter shading, PD-06 kit, PD-07 hit effects, PD-09 framing. These are coupled and ship together.
- **R3.** W10 wounded/verdict/finisher · W11 archetypes · W12 tutorial · W13 groups + beasts ·
  W14 ladder balance · PD-08 arena dressing · PD-10/11 HUD + menus · PD-12 beasts + horse · PD-13 title.

## STATE — 2026-12-09 (read this first)
**LIVE: v71** (master `22d3b362d`, deployed 2026-12-09, 19 files; live index `boot.js?v=71`; live boot.js /
drama.js / crowd_mood.js / combat.js equal the export). = v70 + the open-list round
(`_spec/lane_results/v71_open_list_2026-12-08.json`) + the owner's CLOSE CALL / crowd request
(`_spec/lane_results/close_call_crowd_2026-12-09.json`: build -> critic -> fix).
 Lead checks on the clean export: 8 probes pass; 33/33 starts 0 errors; bots j1/v1/g4/t3 0 frozen; Intel
 timing g1 20.8/40.9 (med/p99), v1 20.8/21.6, c3 20.8/21.7 on the quiet run (two c3 runs hitched while the
 GPU index read 33-42 ms from other sessions - void).
 OPEN:
  - 'Gladiator - harder': v1 / g4 still walls (novice v1 3/200); ruler SHIP CHECK FAIL (B C D F S7 DEF).
  - easy: walk-and-click g4 56%; slownovice t4 48% (cap 35) after levelledOnRecover=0.
  - body spacing 1.05 m (1.15 breaks the reach rule: needs a re-balance decision); panther tail; joust rider
    old body; back-roll foot slide; probe_moves 16 failures (real clip-rate mismatch in data).
  - crowd gift now ~12-19 aurei per win (was ~3-7 before false boos were removed): economy call for the owner.
  - booing has no arms-down pose (crowd atlas is baked from static models); CLOSE CALL tag is pale.
  - new crowd sounds were measured, never heard.
  - `colosseum-next/` preview objects still on R2: delete only with the owner's OK.

## STATE — 2026-12-08 (history)
**LIVE: v70 = THE NEW FIGHT** (master commit `cf4753021`, deployed 2026-12-08, 20 files; live index serves
`boot.js?v=70`; live boot.js / combat.js / bout.js equal the export; live joust + t2 bot play 0 errors).
 What went in: new duel rules + screen layer + difficulty Tiro/Gladiator + mercy, and the finish lane
 (`_spec/lane_results/new_fight_finish_2026-12-08.json`: critic -> fix -> critic -> fix): joust freeze
 (was live in v69), unhorsed rider left on the sand, lances levelled, anti-mash from veteranus up on easy,
 minotaur over-commit rules, closer opening shot, net man told apart, name field, disarmed-blade marker,
 phone overlaps, measured audio trims, tutor yields.
 Lead checks on the clean export: 8 probes pass (combat 106/106); 33/33 bouts start, 0 errors; bot j1/v1/g4
 0 frozen; Intel timing with armoured fixture g1 20.8/22.4 (med/p99), c3 20.9/40.5, v1 20.8/21.7 ms
 (v1 runs 1 and 3 hitched while the GPU index read 63 ms from other sessions' load - void).
 m1 on easy (cells, set A): novice 26, novice mercy-3 84, walk-and-click 15, mash 5, honest-with-hint 22.
 STILL OPEN (next round):
  - 'Gladiator - harder': beginner walls on t4/g4/v1 (veteranus 0-1%), referee endings 12-18% from primus,
    veteranus median 108 s, c2/l1 17-19% skilled. Full ruler SHIP CHECK still FAIL (B C D F S7; DEF by 1 pt).
  - easy: first card (tiro/gregarius) still won by walk-and-click (g1 172/200); honest no-hint m1 ~5%.
  - bodies / shields / panther tail overlap at 1.05 m centre distance; shield swings wide in horizontal cuts.
  - ~12 s click-to-control; back-roll turn and get-up foot slide not measured on frames.
  - joust rider's old fingerless body (needs art); probe_moves 16 clip-rate failures (failing before v70).
  - t2 via the test hook still showed MASINISSA after t1 (ladder flow reported fixed; not re-seen by lead).
  - the fin3 full ruler died at 4250/10729 tasks; minotaur change judged on cells only.
  - `colosseum-next/` preview objects still on R2: delete only with the owner's OK.
  - wip/colosseum-upgrade push: pre-push hook timed out once under machine load (engine test 240 s); retry.

## STATE — 2026-12-01 (history)
**PAUSED 2026-12-01 at about 89% weekly usage (owner's rule: pause at 90%). NOTHING IS RUNNING.**
 LIVE: v69 (roll on SPACE + opening shot, old rules) - commit `e4d7ccaa7`, verified on the live URL.
 THE NEW FIGHT IS BUILT AS ONE PIECE but is NOT on master and NOT live:
  - where: the shared working tree (uncommitted) = snapshot `wip/colosseum-upgrade` commit `13b1929d6`
    (pushed? see below); a clean export of that snapshot boots with no exceptions and plays t1, v1, c3.
  - what it is: ship-pass rules + their whole screen layer + the owner's roll in sim and view (0.62 s, runs
    the clip's own ground travel, untouchable 0.25 s, at most 2.6 m) + the opening shot + default
    difficulty "Tiro - forgiving" ('easy'; "Gladiator - harder" = 'normal') + "Blow markers" toggle +
    mercy + tutorial driven by match.tutorLesson. Result: `_spec/lane_results/new_fight_integration_2026-12-01.json`.
  - numbers (integrator, two 100-seed sets): DEFAULT profile passes its bars - beginner 100 / 94-95 /
    86-89 / 51-55 / 35-38 by rank, no bout under 8% at mercy 3, skilled reference 90-100% everywhere.
    'normal' is still over several bars (beginner veteranus 0-1%, champion bouts to the referee 22%,
    veteranus median 109 s, p4 15%). probe_combat: 105 of 106 (worst 3-second loss 35.3% vs 35%: one heavy
    on the bare head of the 92-hp dimachaerus; possible under the old step rules too). Other probes pass.
  - PREVIEW: uploaded to the unlisted CDN path `colosseum-next/` (no registry row, live untouched):
    https://forgeflow-games-cdn.isimcha85.workers.dev/colosseum-next/index.html  (same origin as live, so it
    plays on the same save; the two new save fields are additions the live game ignores).
  - NOT DONE: the independent owner's-eyes critic (it had just started when the job was stopped for the
    usage rule - no findings yet); any fix-up; quiet-Intel frame timing of the new fight; committing the new
    fight to master; the live deploy.
 TO RESUME (after the weekly reset on 2026-12-07 04:00 UTC, or when the owner raises the ceiling):
  1. `git status` in games/colosseum: the working tree should equal `wip/colosseum-upgrade` 13b1929d6 for
     runtime/, tools/, _spec/ (index.html and game_controls.js carry someone else's old changes - not ours).
  2. Take the owner's reaction to the preview first. Then run ONE critic agent (brief = the Critic stage of
     workflow script `colosseum-new-fight-integration`), fix what it and the owner name.
  3. probe_combat's last check: cure the single-blow burst at cause (heavy x1.40 on a bare head) or restate
     the bar honestly; do not clamp.
  4. Quiet-Intel timing (g1, c3, v1 with the armoured fixture) on a clean export; commit the new fight to
     master by explicit paths (never the old 2026-10-12 files); deploy as v70; verify live.
  5. Remove the `colosseum-next/` preview objects from R2 when the new fight is live (owner's OK first:
     deleting is destructive).

**HARD STOP (owner, 2026-12-01): "your work must be PAUSED when we hit 90% weekly limit".** Weekly
all-models usage was 81% when he said it. A 15-minute in-session watchdog (cron 4e9d3eba) stops every
workflow at 89%. Budget plan for the remaining points: (1) finish and deploy the live hotfix (roll on
SPACE, opening shot); (2) let the new-fight integrator finish; (3) the critic / fix-up stages only if
usage is still at or under 84% when the integrator returns - otherwise the lead looks himself and puts
the build on the preview slug; (4) at 89%: stop, checkpoint, write what is half-done here, tell him.
**Owner, 2026-12-01 (after asking for proof or termination, then looking):** "i see you definitely DID
fix the animations and characters. continue then - also make sure to upgrade the ui, menu, all design,
etc." and "in the ARMORY the character is still SEVERELY deformed. make sure you review all menus, all
character improvement screens, smith, training, EVERYTHING". Cause of the second: the showcase fighter
outside bouts (title, ludus, armoury/smith/training) was still the OLD cast (before-picture:
deliverables/colosseum-proof/armoury_BEFORE_live_v67.jpg).
**LIVE: v69** (commit `e4d7ccaa7`, deployed 2026-12-01, 6 files) = v68 + the owner's two fixes, view only:
SPACE is a real roll (`roll_fwd`, drawn along the clip's own travel so the feet do not skid) and the
opening shot shows both sides entering, centred above the intro card, then glides to the fight camera.
Old rules untouched. Verified on the live URL: index serves `boot.js?v=69`, live cast.js / bout.js equal the
tested copy (md5), cold boot no exceptions, first-bout opening photographed (both men on screen above the
card), v1 with the rig bot to VICTORIA with no exceptions. Not re-timed on Intel (machine busy; view-only
change). Open: men small in the first ~1.5 s (wide establishing shot); phone joust rider behind the HUD
for ~0.1 s; a whip turn at the start of a back roll; scutum edge dips 8 cm for a few frames. Result file
`_spec/lane_results/hotfix_roll_entry_camera_2026-12-01.json` (has `notes_for_porting`).
(v68 below is what v69 was built on.)
**LIVE: v68** (commit `182e6d3f1`, deployed 2026-12-01 from a clean export of that commit, 73 files).
What v68 adds to v67: the new interface on EVERY screen (title, ludus hub, bout card, settings, credits,
pause, intro card, duel / group / hunt HUD, result screens, armoury, blacksmith, training ground) on one
visual system (`runtime/ui/theme.js`, `icons.js`; bundled Cinzel + EB Garamond; busts / item pictures /
emblems baked from the game's own models by `tools/cast/bake_ui.mjs`), and the showcase fighter outside
bouts is now the new cast (`runtime/view/showcase.js`) wearing the armour the player bought
(`runtime/view/armour.js`, `assets/cast/player_fits.json`: the player has his own bare body, armour is
runtime geometry). Combat rules unchanged (old rules + 1.10 m spacing + tutor mercy).
Verified: on the clean export, 31 screens at 1536x798 + 8 at 844x390 (phone), 0 errors, every picture
looked at by the lead (`tools/rig/shots/ui_v68x_*`); rule probes pass (combat 45, match 26, joust 14,
inventory 45, attributes 35); `?cast=old` boots clean; quiet-Intel timing of c3 (7 fighters, unarmoured
player) median 20.9 / p99 21.6 ms at full scale. ON THE LIVE URL: index serves `boot.js?v=68`, cold boot
no exceptions, first bout by real clicks to VICTORIA no exceptions, armoury / hub / title / smith /
training photographed with a fully armoured save (`deliverables/colosseum-proof/*_v68.jpg`).
ARMOURED-PLAYER TIMING, MEASURED on the live URL on a quiet Intel chip (speed index 2.8-6.2 ms), save
fixture `tools/rig/fixtures/armoured_save.json` (spatha, scutum, galea, manica, ocreae, lorica), full
resolution 2048x1064, no exceptions: g1 duel median 21.0 / p99 21.4 ms; c3 seven fighters 20.9 / 21.8
(one 144 ms spike); v1 20.9 / 21.6. The armour geometry costs nothing visible on the owner's chip.
(Timings taken earlier that day under the sim lane's CPU load were void and are not results.)
Phone fix in v68: the armoury Close button moved left on small screens (it sat under the shell's
fullscreen / sound / pause buttons).

COMBAT RULES - where it stands (2026-12-01, after the target-mode lane: build -> check -> fix -> re-check,
both checkers "not_yet"; full result `_spec/lane_results/duel_rules_target_mode_2026-12-01.json`, the
sim->view contract `_spec/SIM_EVENT_CONTRACT.md`, snapshot on `wip/colosseum-upgrade`):
the candidate IS a duel at veteranus/primus (two men at measure, entries, blocks, parry + riposte,
side-steps, 70-100 s, lead changes) and it runs in the browser (working tree, v1 with the rig bot: 62 s,
no exceptions; the view is not wired to the new moves yet). Eight must-fix defects, each with a located
cause, and the LEAD'S DESIGN DECISIONS for each (made 2026-12-01; the round-4 lane builds them):
 D1 parry is a reaction test (0.19 s window vs a 0.34 s light) -> parry = a read: ~0.12 s window, AI feints
    and delayed blows from veteranus, AI answers a blocker with kick/heavy; personas get 60 ms timing jitter.
 D2 wounded AIs never attack first (entries gated on !survive) -> careful, never passive; passivity boost
    always on; probe: no 10-s stretch without a blow.
 D3 the retiarius never casts his net in duels -> net casting in the duel brain.
 D4 polearm bouts are a side-step dance to the bell; AI kicks connect 0 times -> a step clears a thrust
    only in the last 0.25 s of its wind-up, thrusts track early steps, fix the kick's reach vs the 1.10 m
    floor, stop-hit a man who walks in.
 D5 the "3-second cap" is a damage clamp that makes three checks pass by construction -> cure bursts at
    cause (flinch does not prevent guarding, stagger immunity, low ranks do not press a spent novice);
    judge on RAW damage; the clamp only as a named last resort.
 D6 four of six verbs do not matter -> one job per verb (thrust = stop-hit, heavy = guard break, kick =
    opens a held guard, third light staggers); the duelist persona rewritten as a competent human.
 D7 the minotaur falls to a held guard -> sweeps cannot be parried, blocking them costs dearly, only a
    back-step clears them.
 D8 the novice wall (100/38/9/0 by rank against the live game's 100/87/66/40) and a cheap early ladder
    -> low ranks telegraph (AI wind-up x1.5 tiro, x1.3 gregarius, x1.15 veteranus, carried in windupT) and
    forgive (less whiff-punish, no pressing a spent man); novice persona rests when refused; hold-to-heavy
    220 ms. Bars: novice t1 >= 95, tiro >= 55, gregarius >= 35, veteranus >= 12 on a kit ladder.
 Also: the ruler judges on a KIT LADDER (not the starter kit at every rank), champions 15-85% for the
 duelist, persona beast bouts within noise of the live game, AI-pair balance information only.
 SHIP GATE = "player gate": no blocker a player would hit (unwinnable or free bout above tiro, a fight
 that freezes, a one-button win above gregarius, a beginner wall, a regression, a check passing by
 construction). Not "every band of spec 8.3".

RESULTS OF THOSE TWO LANES (2026-12-01; full results under `_spec/lane_results/`):
 ON SCREEN (`duel_on_screen_2026-12-01.json`; build -> owner's-eyes critic "not_yet" with 5 blockers ->
 fix-up cured 4 in the view): clip per move, wind-up timed to the event, a step layer (planted-foot drift
 median under 1 cm, p95 4-10 cm on attacks and quick-steps), block / parry (sparks, ring, PARRY / PARRIED
 tags) / quick-step / kick or shield bash / flinch / stagger / reel / winded, blood and numbers, camera kick
 and a closer engagement framing, synthesised sounds per event, K / hold = heavy, E = kick, a touch layer,
 HUD additions, 8 tutorial lessons with real keys. 33/33 bouts start, 12 played 60 s, ?cast=old, old save
 and binds: 0 errors. Lead looked: heavy, thrust, chain, kick, back-step, parry strips and a live v1 duel -
 it reads as real fighting. Proof: `tools/rig/shots/duel_onscreen/` (ignored by git; copies of the clip and
 two sheets in the repo-external `deliverables/colosseum-proof/`). Not done: riposte blade 0.41 m off at the
 hit, no phone pass of the fight, audio judged from the cue log only. Its nine notes for the sim:
 `_spec/SIM_NOTES_FROM_SCREEN_LANE.md`.
 RULES ROUND 4 (`duel_rules_round4_2026-12-01.json`, log `lane_results/round4_log.md`; both checks
 "not_yet"): cured freezes (10-s quiet stretches 2574 -> ~0, referee <= 6% per rank), the net (1.2-3 casts
 per g4 bout), the minotaur against a held guard, man-on-beast damage; the skilled reference ladder is
 monotonic and inside its bands (about 100/99/86/75/50/46/30); novice 100/57/33/0 (was 100/25/9/0).
 SIX BLOCKERS LEFT: parry-and-wait wins 85-98% from veteranus to the last boss (my round-4 text "a kick
 whiffs on a man who is not guarding" was a design error); g4 free to walk-in-and-click (91-94%); novice 0%
 at veteranus (cuts do ~6 on a lorica at damageScale 0.62); group bouts p2 / p3 / l1 / c3 at 0-8%; g1 won
 on the clock by counter-punch scripts; probe_combat fails 3 checks.
 THE ROUND-4 SIM IS NOW IN THE SHARED WORKING TREE (copied by the lead; runs with the on-screen layer:
 v1, g4, m1, t1, c3 to a result, no exceptions). Snapshot: `wip/colosseum-upgrade`.

LEAD'S DECISION (2026-12-01): stop chasing every band of spec 8.3 with scripted players - four rounds
did not converge on it. Ship when no ordinary player hits a wall, a free ride or a dead rule. The owner
is an ordinary player: a fight he cannot win is as bad as a bland one. So:
 S1 the kick beats waiting (lands on an unguarded man: shove, flinch that turns a parry into a block,
    stamina; never parryable; the AI kicks a man who waits); S2 the net man is not free (trident is a short
    fork, he gives ground, nets a man walking in); S3 no walls: a DIFFICULTY row (Tiro easier / Gladiator
    normal) + MERCY (each consecutive loss on a bout weakens that opponent, up to 3 steps) + an armour floor
    under the new damage scale + attack tokens in group bouts; S4 the clock never rewards a man who did not
    fight; S5 probes green; S6 the screen lane's nine sim notes; S7 fight length.
 SHIP CHECK = probes + determinism; duelist every bout >= 20% and monotonic; novice normal 95/55/35/12
 (mercy 3: veteranus >= 40), easy 80/60/35/20; no defence-only script beats the duelist by more than 10
 points or wins on the clock; g4 walk-in <= 50%; no 10-s quiet stretch. Everything else is printed as
 information, not gated. Names both halves code to: `_spec/SIM_EVENT_CONTRACT.md`, last section.

**Owner, 2026-12-01 (playing live v68, while the ship pass runs):** "keep working, also note that when a
player hits SPACE, it lunges, id rather it ROLL - we have good rolling animations we can reuse. Also, the
camera at start isnt centered to watch both players enter the arena - these 2 things require a fix".
 - THE ROLL OVERRIDES THE SPEC'S QUICK-STEP. COMBAT_DIRECTION 3/4.5 replaced the dodge roll by a short
   quick-step, and the cast lane wrote `_startDodge` as "never the 2 m roll"; over the live rules' 2.2 m
   in 0.42 s that reads as a lunge. The clip exists and ships: `assets/cast/clips/roll_fwd.glb` (1.17 s,
   root motion removed, ~2.2 m by 0.87 s). DECISION: SPACE is a roll everywhere - on live now (view only,
   live rules untouched) and in the new fight (there the dodge keeps its evade rules but becomes a roll:
   same distance as the step, duration about 0.36 -> 0.55 s with the untouchable window scaled to cover
   the impact; re-measure with the ruler; menu / tutorial words say "roll" again).
 - OPENING SHOT: during entry and salute the camera frames the player's man and his opponent(s), centred,
   above the intro card, then travels smoothly to the fight camera; every bout type; phone too.
 HOTFIX IN FLIGHT: workflow `colosseum-hotfix-roll-and-entry-camera` (build -> owner's-eyes critic ->
 fix-up) in a clean copy of v68 (`scratchpad/hotfix_v69`, served on :8796, preview config `col-hotfix`).
 The lead commits its changed files onto master by blob (the working tree's cast.js / bout.js are the new
 fight's and must not be overwritten), deploys as v69, then PORTS both fixes into the new fight at
 integration (the result's `notes_for_porting`).

SHIP PASS RESULT (2026-12-01; `_spec/lane_results/ship_pass_2026-12-01.json`, `ship_log.md`,
`ship_final_gate.txt`). RULES half: all seven probes pass (combat 104/104); parry-and-wait collapsed
(fanparry 85-98% -> 0-17%; the kick lands on a man who waits and he cannot parry the cut after it); the
net man is not free (walk-in 10-14%, masher 0-1%); group bouts winnable for the skilled reference (p2 55,
p3 47, c3 93, l1 27 - by card changes: one attacker at a time, fewer / weaker waves, c3 three against
three); armour floor x0.60; heavy x1.40, riposte x1.15; difficulty + mercy built (easy: enemy decisions one
rank lower, enemy damage x0.60, player x1.40, wind-ups x1.15; each mercy step enemy hp x0.85, damage
x0.88). STILL OVER THE BARS ON 'normal': beginner gregarius 28-29% (bar 35) and veteranus 0% (bar 12) -
but mercy 3 gives veteranus 47-48% and 'easy' passes every bar (92/88/54/38); some defence-plus-step
scripts still take a champion bout on the clock (up to 39 of 200); 21 bouts with a 10-s quiet stretch;
champion / legend referee endings 12-13.5%; veteranus median 103 s; c2 18%, p4 19% (set B).
SCREEN half: swing_hold (fan and clip hold with the sim; clip on the damage pose within one frame on 49
blows), tempo, levelled jab, kick_whiff, abort, net cast in a duel, unparryable violet fan + hints,
difficulty row, mercy lines, tutorLesson calls, riposte blade 0.40 -> 0.18 m, a phone pass, camera numbers
unchanged. It turned the GROUND FANS back on for hostile blows (lighter; they had been off with the new
cast since 11-30) because the parry lesson and the unparryable cue need them.
LEAD, after both: copied the rules half's files into the shared tree (kept the screen half's
`runtime/sim/inventory.js`, which holds the two new save fields); all seven probes pass there; cold boot
and bot play on t1, v1, g4, m1, p2, c3, t3: no exceptions. Snapshot `wip/colosseum-upgrade` b7c15fed5.
DECISIONS: (1) the DEFAULT difficulty is the forgiving one ("Tiro - forgiving" = 'easy'; "Gladiator -
harder" = 'normal') - the owner is an ordinary player; (2) ground fans stay, subtle, with a settings
toggle "Blow markers"; (3) SPACE is a roll in the new fight too (owner), the sim's dodge following the
clip's own ground travel so it does not skid; (4) the opening shot is ported from the hotfix.

IN FLIGHT: workflow `colosseum-new-fight-integration` (integrate -> owner's-eyes critic who also plays the
first ten minutes with human-like input -> fix-up), one writer in the shared tree: seam checks in real
play, the roll, the opening shot, the two defaults, final ruler numbers for both profiles, proof under
`tools/rig/shots/new_fight/`. AND the live hotfix lane (above; critic said ship with listed flaws -
roll skid, a lens pop, a joust swoop, soot dots - fix-up running). THEN (lead): v69 hotfix to live;
new fight -> look -> clean export -> quiet-Intel timing -> PREVIEW slug -> owner -> live.

Known and open after the interface + showcase lanes (their critics' findings, not yet fixed):
player and the retiarius opponent share one face / body; a shoulder guard is fused into the player's
base body; greaves are smooth; hover-preview of an unbought piece on the 3D fighter is not wired
(`__FFG3D__.showcase` has the API); blades and the inside of the shield read near-black in the 3D view;
the shell's touch overlay (game_controls.js) still sits over menus on a phone; tutorial text on a phone
still names keyboard keys; fighter-select / naming screen does not exist ("Unnamed").

(history) **v67** (commit `8784fa5bc`) = v66 + combat increment A (the tutor cannot kill; tutorial ends in ~30 s
by a real finish instead of the 150 s bell). Verified on the live URL, Intel: first bout to VICTORIA,
median 20.7 / p99 22.5 ms, no exceptions.
Combat increments so far (patches in `tools/rig/patches/`): A LANDED. B quick-step: patch exists, NOT
safe (independent checker: passes the ruler only with a changed test player, fails on a third seed
set; the tutorial/menu text still teaches "roll clear of a swing"; AI evasion would look like blades
passing through a man). C stamina price + walk in guard: not sound (any rule that stops free swings
makes the button-masher walk in and land). D honest AI blows: not sound (crushes players; 15 of 21
archetype pairs are already outside 20-80% on the committed rules). E not attempted.
LESSON: the old rules are a fragile equilibrium — judging each small change by "nothing differs from
the old game" rejects almost everything, and the old game is not a good reference (walk forward and
click wins). The rework has to be judged in TARGET MODE: against the spec's own bands (COMBAT_DIRECTION
8.3) plus sanity rules (no unwinnable bout, archetype pairs 20-80%, no cheap player above 10% from
veteranus up, tutorial safe, novice early game not harder), as one coherent rule set (W04 + W05 + W08),
shipped together with its view/input/tutorial changes. That lane is the next one.

(v66 details follow.) **v66** (commit `11be40cbf`), verified on the live URL on the quiet Intel chip (speed index ~3 ms):
cold boot, real duel to VICTORIA median 21 / p99 21.6 / max 21.7 ms; leopard bout the same; full scale
2048x1064; no exceptions; no kit piece missing.
Live now: render budget · kill/death fixes · colour pipeline + four lit presets · shoulder camera with
mouse-look and a proper lock-on (independent check: 97.6-100% of duel frames within 35 deg, 0% wrong
side) · attack on press, no pause leak · rebuilt audience + podium/banners/awning/boxes/gates ·
projected + contact shadows, new sand, fresh sand each bout · wall winding fix · NEW Mixamo fighters
as default (`?cast=old` = old cast) with Blender helmets and the Blender kit (18 weapons/shields/net,
closed fists, two hands on polearms) · leopard / lion / tiger_opt / aurochs / tacked warhorse ·
thraex skirt fixed · 1.10 m hostile spacing on otherwise-unchanged combat rules.

NOT shippable, uncommitted in the working tree (snapshot branch `wip/colosseum-upgrade`): the combat
rework parts bin ("W04b"): `runtime/sim/combat.js`, `runtime/sim/ai.js`, `runtime/data/weapons.js`,
`tools/probe_combat.mjs`, `tools/probe_attributes.mjs`, `tools/probe_duel.mjs`, `tools/rig/personas*.mjs`,
`tools/rig/sim_score.mjs`, `sim_card.mjs`, `sim_harness.mjs`, `w04b_*`. Master's combat.js = old rules +
spacing patch. NEVER commit the working-tree sim files by accident (stage explicit paths only).
Method for the rework since 2026-11-30: small increments as patches against the COMMITTED sim
(`tools/rig/patches/`), each judged on the whole-ladder ruler `tools/rig/sim_card.mjs` (33 bouts x 6
scripted players x 100 seeds, AI pairs, beasts, 10 cheap players; noise band from two 100-seed samples of
the committed sim: up to 12 wins of 100 per cell, z* = 3.05). First try: "walk in guard" alone is NOT
sound (the button-masher gets much stronger: c1 0 -> 26 of 200, v1 20 -> 52) — it needs the stamina
price on mashing with it. Nothing from the rework has landed yet. THIS IS THE REMAINING BIG ITEM OF THE
OWNER'S BRIEF ("the battle should be FUN ... like a REAL gladiator game").

Open, in rough order of what the owner will notice:
1. The fight is not yet fun: rules unchanged (walk forward and click still wins early bouts in ~10 s;
   no heavy, kick, timing parry; AI does not duel). Rework increments, then W05/W08 (moveset, duel AI),
   W09 feedback (hit effects, sounds, crowd), W10 verdict (mercy/kill).
2. Bodies still touch at 1.10 m; landed blows pass through; leopard overlaps the man in its pounce;
   opponent partly hidden behind a bought tall shield (7-15% of samples).
3. Models: low-poly cats, chunky lion mane; minotaur mantle shreds and he holds his axe one-handed;
   8 rigs have mitten hands; joust rider is the old fingerless body; gladius/spatha keep fantasy hilts.
4. No authored salute / kneel / finisher; retiarius and spear moves partly improvised.
5. Hit effects (PD-07), bout-start freeze, first-hit shader link, golden-hour sand a little pink.
   (HUD + menus PD-10/11 and the showcase fighter: DONE in v68.)
6. Unverified: pointer lock on the CDN / inside the portal iframe; a phone; a 60 Hz display; audio by ear.

Measuring rule learnt the hard way: the Intel chip throttles 10-50x under any other GPU client or CPU
load. Intel timing only on a quiet machine, gated by `tools/rig/gpu_index.js` (quiet = 3-6 ms), A/B
interleaved in one page. Lanes' own Chromes use `--force_high_performance_gpu`. Kill orphaned agent
processes (`find`, node, blender) before measuring. Deploy = clean export of a commit
(`git archive HEAD games/colosseum | tar -x`), acceptance on that export (served on :8795 by the
`col-export` preview config), then `python pipeline/deploy_game.py --game-dir <export> --slug colosseum
--no-portal`, then verify the live URL.

Usage at the v68 deploy: see the lead's last report (38% of the week / 46% Fable at the previous check). Builders and critics on opus; Fable only for the lead.

## Ledger
| Item | State | Evidence / commit |
|---|---|---|
| Fix 2 kill, death, attacks, camera wrap | DONE, committed | `bcb3647e9`; lead re-ran A2 in Chrome: head < 0.5 m at 2.35 s, hit-stop 0, slow-mo 1x at 1.03 s; probes unchanged |
| Fix 1 render budget | DONE, committed, LIVE | `f2f22231c`; lead's run on a clean export, Intel UHD: duel fight median 21.0 / p95 21.2 / p99 21.7 / max 22.2 ms at a 21 ms refresh (was 59.9 / 99.9 / 180 / 200), seven fighters 21.0 / p99 42.1 (was 80.4 / 380); NVIDIA scale 1.0, zero steps. Open: one first-use shader link at the first hit (sand splat / wound material not pre-warmed); ~0.8 s freeze when a bout first starts |
| Deploy R1a (fixes 1 + 2) | LIVE 2026-11-30 | 45 files; CDN index `boot.js?v=63`; cold boot + a real duel on the live URL, Intel path: fight median 20.9 / p99 21.7 ms, no errors |
| New cast: bodies, clips, engine proof | DONE, committed (not wired in) | `f1d6058e5`; 11 bodies, 92 clips; proof.json; open: helmets, mitten hands on 8 rigs, minotaur |
| W01 persona probe + baseline | DONE, committed | `caa8bd6f5`; audit bot on t2 reproduces the audit (37/40 wins, 6.3-22.6 s, 1.01 m apart); independently checked, four probe defects fixed |
| W04 measure / footwork / stamina | BUILT, NOT LANDED (uncommitted; snapshot on `wip/colosseum-upgrade`) | AI v AI: 72-75% of idle time at 1.8-2.7 m (was 5-17%), never under 1.05 m (was 0.84). Checker: unsound to ship — players die in the tutorial, novice collapses from veteranus up, walk-forward players pin the AI at 1.30 m, probe_attributes fails by design, no quick-step. Fix round W04b in flight |
| W04b fix round | BUILT, checker says UNSOUND (uncommitted) | tutorial safe again, quick-step replaces the roll, AI no longer cancels its own blows, AI v AI 73-77% in band. But outside the 7-bout ruler the ladder collapsed (team bout p1 unwinnable; polearms dominant once their thrusts really land), stop-hit fires on the wrong player, retreat-and-click exploit, novice v1 5% |
| Sim round 3 | in flight (opus) | (1) minimal ship-now spacing patch against the COMMITTED sim (`tools/rig/patches/r1b_spacing.patch`), whole-ladder proof; (2) whole-ladder scorecard `tools/rig/sim_score.mjs` and the W04 track fixed against it |
| Audience + arena band | BUILT + critic + fix-up, uncommitted | lead looked at crit2_final frames: packed varied crowd lit by the sun, stairways, marble/red podium, banners, awning, emperor's and editor's boxes with people, oak gates with dark tunnels, braziers at golden hour; crowd 16 draw calls. Intel cost NOT cleanly measured (other rig Chromes on the chip) — measure in acceptance. No Meshy spent |
| colosseum.js ellipseRing winding | FIXED by lead, uncommitted | every ring quad was wound against its normal (stone lit as if facing away); now a,d,c,b. Before/after frames tools/rig/shots/windfix; probe_arena PASS |
| New fighters in the game behind `?cast=new` (driver, grips, kit) + critic + fix-up | in flight | note for integration: the old view computes wind-up itself (bout.js ~597) and misses W04's x1.25 out-of-breath wind-up — use the swing event's windupT |
| Audience + arena band (crowd rebuild, PD-08) + critic + fix-up | in flight | — |
| Cast wave 2: W02 move table · authored clips (thrust, quick-steps, parry, shield punch) · helmets | in flight | — |
| Fix 3 = PD-00 + PD-01 + PD-02 | BUILT, uncommitted (shares boot.js with lanes still in flight) | blacks neutral: darkest 1% (30-48,7-21,0) -> (7-12,2-4,6-8); shade blue-grey; all four presets light the centre (sunlit_probe PASS); post 4 -> 3 passes; Intel duel GPU median 14.85 ms. Lead looked at after_intel frames: large improvement. Open: cool pixels 2-7% (target 12%); blocky shadows on Intel (PD-03 lane); walls lit backwards = winding bug in colosseum.js ellipseRing (reverse vertex order in its three quad() calls — do after the stands lane lands) |
| Fix 4 camera (shoulder rig, W03 mouse-look + soft lock) + fix 5 input | BUILT, uncommitted (same reason) | LMB press-to-wind-up 12-18 ms median (was 117/171); Resume click no longer attacks; target in the middle 60% of screen 100% of frames; no target flipping in groups; new keys colosseum_cam_sens / _invert_y / _assist. NOT verified: pointer lock at the CDN URL and inside the portal iframe (needs allow-pointer-lock) — check on the real site right after the deploy |
| PD-03 grounding + PD-04 sand | in flight | — |
| Helmets (six remaining: Meshy with the 150 credits left, Blender for the rest) | in flight | — |
| W02 move table · 18 authored clips · murmillo helmet | DONE, committed | `8fead3948`; probe_moves fails on 16 honest design mismatches (inputs to sim tuning) |

Known stopgaps to remove when the new cast lands: every attack plays slash1/slash2; procedural
raised-blade victory pose; old death clip (leaps before it falls); finisher clip is a spin.

## Rules for every lane
- Agents never write to git. The lead commits explicit paths only, to master, and pushes.
- Lanes share one working tree: stay inside the files the brief allows; re-read a region right
  before editing a file another lane may be in; small local edits only.
- Old uncommitted changes from 2026-10-12 are not part of this work (draco'd beasts / `_decomp` /
  warhorse, vendored `game_controls.js` v3, `index.html`). Do not commit or deploy them unreviewed.
- A change does not edit the check that judges it; changed assertions are named with the reason.
- Verify by looking at real play in real Chrome (tools/rig), not only by probes. The owner's PC
  draws Chrome on the Intel UHD chip at 50 Hz; that is the strict performance gate.

## Shipping
Deploys upload a folder, not a commit. To ship exactly what was verified:
1. Commit the verified lanes.
2. Export that commit's `games/colosseum` to a clean folder (no in-flight lane edits, no old
   uncommitted files), serve it locally, run the acceptance checks against the export.
3. `python pipeline/deploy_game.py --game-dir <export> --slug colosseum`, then fetch the live URL
   and run a boot check and one bout against the CDN.
Live: https://forgeflow-games-cdn.isimcha85.workers.dev/colosseum/index.html

## Asset production rule (owner, 2026-11-30)
"i have NOT topped up meshy and will not. continue the rest on your own ... use blender where
necessary to fix what can be fixed". Meshy had 150 credits left that day. Spend only what remains
(helmets first); everything else — remaining helmets, shields, weapons, net, leopard repaint, horse and
aurochs textures, arena dressing — is modelled and baked in Blender by script, to the same gates
(one primitive, budgets, close-up look check). Mark Blender-made pieces in their json so they can be
regenerated if credits ever return. Do not ask the owner for credits again.

## Owner decisions (recommendation in brackets; work proceeds on the recommendation unless told otherwise)
1. Drop four-direction attacks and directional guard for light chain / thrust / heavy / kick and a
   timing-only parry, with free mouse-look [yes — it is the owner's own bar: free mouse-look, one click = one attack].
2. Blood level [bloody but whole: spray, sand stains, wound marks; no dismemberment; a Full / Reduced / Off setting].
3. Kill or mercy: the crowd calls it, the player decides within four seconds [yes].
4. Champion bouts at golden hour with torches instead of a true dusk the sun cannot light [yes].
5. A twelfth plain "novice" body for the player and the tutor [yes].
6. Blue panther repainted as a leopard now; lion, horse, aurochs meshes later [yes].
7. Bundle two open-licence fonts (Cinzel, EB Garamond) [yes].
8. One extra Mixamo download batch through the owner's Adobe login (knock-down/get-up, two dodges,
   polearm thrust, stab-down finisher, kneel, salute) [yes, not urgent; R2 ships without it].
