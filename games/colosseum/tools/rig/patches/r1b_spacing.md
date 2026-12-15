# R1b — ship-now spacing patch (committed sim only)

`r1b_spacing.patch` is a unified diff against git HEAD (the live game). It is NOT for the W04b working tree, which has its own
measure (rest floor 1.30 m, attack floor 1.05 m). Measured 2026-11-30.

## What it changes
1. `runtime/sim/combat.js`
   - new `FEEL.hostileSpacing: 1.10` (with a comment on why and on its ceiling);
   - `_separate()`: for two living fighters on DIFFERENT teams, neither a beast, the separation floor is
     `max(a.radius + b.radius, FEEL.hostileSpacing)`. Everything else in the solver is unchanged (same single pass, same
     half-and-half push). Allies keep 0.84 m (shoulder to shoulder), a man and a beast keep 0.78 m.
2. `tools/probe_combat.mjs` — additions only, no existing assertion edited:
   - `FEEL.hostileSpacing < 0.95 x the shortest reach` (the same invariant the radii already carry; 0.95 is the AI's strike trigger);
   - every weapon is swung at the floor: player-driven and Brain-driven attacker, bulk 0 and the heaviest bulk, against all
     12 armatura bodies walking into him guard down (384 cases), each must land; two pressed hostile men stay >= the floor;
   - two allies still separate at their radii; a man and a beast still separate at their radii.
   Committed probe_combat: 34 checks; patched: 39, 0 failed. A floor of 1.15 m fails 2 of them (the sica AI never lands).

## Why 1.10 m
- Swing test (`tools/rig/r1b_swingtest.mjs --root=<export> --sweep=...`, 8 weapons x 12 bodies x press/stand x player/AI x
  2 builds, 5 seeds): every case lands up to 1.12 m; at 1.13 m the Brain-driven sica never lands (its trigger is
  0.95 x 1.18 = 1.121 m). The measured ceiling is therefore 1.12 m.
- 1.10 is used, not 1.12: 1.12 leaves the sica AI 1 mm of trigger, moved more cells (17 vs 14 by >2 of 20), and pinned a man
  for 7.85 s in the survival bouts (committed 4.77 s). 1.05 was also run: no better for the sica-armed thraex in AI v AI
  (murmillo v thraex 40-0 at 1.05, 38-2 at 1.10, 36-4 committed) and pinned 8.65 s.

## Evidence (all from `tools/rig/sim_score.mjs`, harness `tools/rig/sim_harness.mjs`)
- Harness reproduces `probe_duel.mjs --baseline` on the committed export: 840 of 840 records identical (win, ending, fight length,
  minimum distance, worst 3 s).
- Probes on the patched clean export: combat 39/39, match 26/26, joust 14/14, attributes 35/35, inventory 45/45,
  blacksmith 49/49, all exit 0. No existing assertion encodes 0.84 m, so none was changed. (probe_arena needs `three`,
  not present in a scratch export; it is a view probe and untouched by this patch.)
- Spacing, all 33 bouts x 6 committed personas x 20 seeds: closest two hostile men 0.743 m committed -> 0.979 m patched (1v1 bouts:
  exactly 1.100 m every bout; the residue is in 3-10-man pile-ups, single-pass solver, still more than the 0.84 m body width).
  Wall: max ellipse norm 1.003 -> 1.004 (the clamp restores it next tick, as before).
- Win rates. The literal criterion "no cell moves by more than 2 of 20" cannot be met by ANY change that alters a trajectory:
  - two disjoint 20-seed samples of the UNCHANGED committed sim differ by >2 in 14 of 198 cells (up to 5);
  - a 5 mm floor change (0.845 m) moves 4 cells by 3-4;
  - this patch moves 14 cells by >2 at 20 seeds, i.e. as much as re-seeding.
  At 100 seeds per cell (19,800 fights per sim): 193 of 198 cells within 10 points (= 2 of 20). The five beyond are all
  multi-man bouts: masher k1 7 -> 24 % (z 3.3, the only |z| > 3), duelist c3 6 -> 19 % (z 2.8), duelist k1 93 -> 82 %,
  duelist k2 44 -> 56 %, duelist k3 65 -> 78 %. Every 1v1 cell is within 10 points.
- Referee endings: 345 -> 341 (20 seeds), 1712 -> 1723 of 19,800 (100 seeds). Beasts t3/g2/v3/c2 unchanged (6/6/7/0 of 20).
- Median fight length per bout (all personas pooled), 20 seeds: within 15 % everywhere except c3 13.8 -> 17.7 s, k1 15.6 -> 18.9 s
  and t1. t1's pooled median is bimodal (turtle and kiter always go to the 150 s referee), so it flips 69.9 -> 150 on a few
  fights; per persona at 100 seeds t1 medians are 21.8 -> 23.6 (audit), 32.9 -> 35.6 (novice), 31.1 -> 34.4 (duelist).

## What is still wrong (honest list)
- Tutorial referee endings rise for the audit bot (2 -> 9 of 100) and the novice (4 -> 14 of 100); wins unchanged (99-100/100).
  Cause, read from timelines (novice t1 seed 11): the committed tutor's retreat-when-hurt; he kites at 2.7 hp until the 150 s
  ruling (the committed masher already ends 76 of 100 t1 bouts this way). Fights at 1.10 m run a little longer, so the tutor is
  hurt late more often. Not a separation fault; W04b removes that retreat.
- Walking-direction stutter in pile-ups: a brain swaps between two hostiles equidistant from him and its walking direction reverses
  every tick. It predates this patch (committed: longest run 98 ticks, c3) and is not longer with it (longest 68 ticks), but it
  happens more often (88,800 -> 116,031 flips over the ladder) because men are in contact more; the floor now cancels each step,
  so separation-push reversals rose 889 -> 3,438 (longest run 2 -> 17 ticks, about 1-3 cm). Fix belongs in ai.js target choice
  (hysteresis), out of this patch's scope.
- Longest pinned spell (asking to walk, moved < 0.15 m in 2 s): 4.77 s -> 5.17 s (kiter, k3).
- Thraex (sica) AI v AI loses more to sword pairs (v dimachaerus 10 -> 3 of 40); not fixed by a lower floor (see above).

## Apply to a clean export
```
mkdir clean && git -C forgeflow-games archive HEAD games/colosseum/runtime games/colosseum/tools/probe_combat.mjs | tar -x -C clean
cd clean && git apply --check <path>/r1b_spacing.patch && git apply <path>/r1b_spacing.patch
```
or, in a checkout of HEAD at the repo root: `git apply games/colosseum/tools/rig/patches/r1b_spacing.patch`.
Verified: applied to a fresh export, the six probes pass and `sim_score.mjs` gives run hash 436860d4f17e96d6, identical to the
tested copy (the tested copy was LF, a fresh export is CRLF; the code is identical once carriage returns are ignored).
HEAD moved during the work (8fead3948 -> b10628032, the visual upgrade, which ships a new runtime/core/input.js and boot.js;
combat.js and probe_combat.mjs untouched). Re-verified on b10628032: the patch applies, the six probes pass (39/26/14/35/45/49),
and every fight record of the committed sim and of the patched sim is identical to the measurements above (0 differing values
outside the upgraded-audit persona rows, which changed only because that persona was reverted to the bot.js port meanwhile;
new run hashes 4f61cda9c5689cb3 committed, 6c739a49c92bb207 patched).
Re-measure: `node tools/rig/sim_score.mjs --root=<patched export> --tag=x` then
`node tools/rig/r1b_compare.mjs tools/rig/runs/sim3_committed.json tools/rig/runs/sim3_x.json`.
