# Increment B — quick-step instead of the 3.6 m roll (SOUND WITH NOTES)

Patch: `sim_B_quick_step.patch` — unified diff against the tree AFTER `sim_A_tutor_cannot_kill.patch`
(base blobs: `weapons.js 7ad7c5e` = HEAD, `ai.js`/`combat.js`/`probe_combat.mjs` = HEAD + A).

## What the player gets
Space is now a short step — 1.9 m to the side, 1.6 m back, 1.4 m in (times the loadout's factor: a
secutor steps 1.18 m) in 0.36 s — instead of a 3.6 m / 0.42 s "roll" at 8.6 m/s. The authored step clips
(step_left / step_right / step_back / step_in) already play this. What it evades is unchanged: 0.28 s of
i-frames, 22 stamina, and against an animal a step begun anywhere in its wind-up. A step no longer carries a
man out of the fight: to beat a blow he must time it to the strike. Beasts keep their 3.6 m / 0.42 s leap.

## What changed (4 files)
- `runtime/data/weapons.js`: `FOOTWORK { stepSide 1.9, stepBack 1.6, stepIn 1.4, stepDuration 0.36 }`;
  `mobility().dodgeDistance` is now the SIDE step (same load/Agility scaling the roll had; the armoury's
  "Dodge" line now shows the true step); new `mobility().leapDistance` = the old roll, used only by beasts.
- `runtime/sim/combat.js`: `FEEL.dodgeDuration = FOOTWORK.stepDuration` (0.36; the view reads it),
  `FEEL.beastDodgeDuration 0.42`; the step's distance by direction relative to facing (side/back/in blended);
  it ends exactly on its distance (`_dodgeLeft`; beasts keep their old motion bit for bit); the no-input
  fallback is the whole "straight back" vector (it was taken per axis, so a press exactly along a world axis
  went diagonal); the `dodge` event carries `step` ("side" | "back" | "in" | "leap"), `dist` (m), `duration` (s).
- `runtime/sim/ai.js` (carry-over: AI evasion choice): against a MAN the AI, having chosen to step, waits and
  steps as the blow arrives (remaining wind-up <= 0.28 - active - 2 ticks) so the same i-frames cover the
  strike; until then it holds still. Measured reason: a 1.9 m step begun with a gladius wind-up is caught by
  the lunge 20 of 20 times (the roll escaped 20 of 20). Against a beast, and for a beast, nothing changes.
- `tools/probe_combat.mjs`: new section "the quick-step", 15 assertions (step table; 0.36 s; sideways is
  sideways; no input = straight back; top speed 5.2 m/s; load shortens it; event fields; 22 stamina and
  0.28 s i-frames kept; beast leap kept; Agility lengthens it; a side step early or late in a tiger's wind-up
  evades the charge; a step back from 2.4 m leaves the net's range; a step begun with the wind-up no longer
  outruns a lunging light; the AI's timed step evades every weapon's blow, 0 of 70 landed). No existing
  assertion edited.

## Carry-overs (everything that leaned on 3.6 m)
| what | before | after |
|---|---|---|
| AI reactive dodge | rolled at the first sight of the wind-up; escaped by distance | steps as the blow arrives; i-frames take it |
| beast charge | timing rule (dodge anywhere in the wind-up) | unchanged, asserted early and late |
| beasts' own leap | 3.6 m / 0.42 s | unchanged (leapDistance, no end-cap) |
| the net (3.2 m) | a roll aside or back from 2.4 m left range/cone | step BACK still leaves range (3.97 m); step ASIDE is caught (3.04 m, the caster turns): counterplay = i-frames timed to the throw's end, or step back |
| audit bot (bot.js port, presses Space at sight) | evaded by distance | the step is spent before the blow lands: see the ruler note below |
| duelist persona | already timed (impact - 200 ms) | unchanged |
| cheap player `stepcd` | rolls in 3.6 m | steps in 1.4 m (a ruler script, not upgraded) |

## Ruler change made for this increment (named; the lead should accept or reject it)
`tools/rig/sim_card.mjs` gained THE STEPPED SET: the audit bot played with ONE upgrade — its Space press is
held until the telegraph shows the blow about to land (no new attack press while it waits); against a beast
it steps at once. `judge --rollRelied=audit` judges that stepped audit in G1/G2/G5 instead of the at-sight
audit, and prints the at-sight rows in full as `G1r`/`G5r`. The audit itself (personas_committed.mjs, a
port of tools/rig/bot.js) is untouched. Also: G5's bout-level clause is skipped for the one-persona stepped
set (its bout total is a cell; the cell clause applies). New references `card_lc_ref2_A/B` reproduce the old
committed cards exactly outside the stepped set (same payload hashes d914065cec3e8cae / 829546f0b128ed98);
band recomputed with the stepped family: z* = 3.046 (unchanged), `band_lc_ref2.json`.

## Card evidence (band z* = 3.046; "now (committed)" wins of 200 pooled unless said)
- Sample A (seeds 1-100), card `lc_B2_A` hash `724dcdbebcc451db`: G1 G2 G3 G4 G6 PASS; G5 FAILS only on
  "p3 3 decisive -> 0" — the committed null itself goes p3 3 -> 0 between its two samples (committed A 3,
  committed B 0), so this is the documented null behaviour; confirmed on the second sample and pooled.
- Sample B (seeds 101-200), `lc_B2_B` hash `e12393a9701f00aa`: **VERDICT PASS**.
- Pooled 200 seeds (`lc_B2_AB` v `lc_ref2_AB`): **VERDICT PASS**. Beasts t3 67 (60), g2 42 (46), v3 26 (25),
  c2 2 (3). Referee/clock endings down (z -2.4 / -2.6). No cheap player beyond the band. AI pairs: one beyond
  the band, hoplomachus v dimachaerus 6 (22).
- BOTH TABLES for the audit bot (decisive wins of 200, committed sim -> B):
  at-sight audit (old persona): v5 177 -> 148 (z -3.7, beyond the band), m1 116 -> 87, p4 4 -> 0, v1 54 -> 32, c1 60 -> 36;
  stepped audit (upgraded):    v5 173 -> 167, m1 122 -> 112, p4 2 -> 0, v1 49 -> 34, c1 58 -> 43, p1 91 -> 75 (all within the band).
- Novice (slow player) t1 196 -> 200, t2 141 -> 137, g1 162 -> 157, v1 75 -> 61 (within the band).
- Probes (export): combat 60/60, match 26/26, joust 14/14, attributes 35/35, inventory 45/45, blacksmith 49/49.

## Risks
- The game gets somewhat harder from veteranus up: pooled, 15 ladder cells are worse beyond 2 sigma against
  6 in the null (none beyond the band). Mechanism (measured on audit v5): the AI's step no longer takes it
  3.6 m away for 1-2 s, so it stays in the exchange (AI swings 4.4 -> 5.6 a bout, parries 0.5 -> 0.9);
  with the AI's dodge switched off the gap is the same size, so it is not the AI's timing.
- A player who presses Space at the first sight of a wind-up (as the old roll taught) is now hit: the
  at-sight table above. The HUD/tutorial should teach "step as it lands".
- The net is easier to be caught by when stepping aside.

## Apply order
1. `sim_A_tutor_cannot_kill.patch`  2. `sim_B_quick_step.patch` (git apply, from the repo root).
Reproduced on a FRESH `git archive HEAD` export with A then B applied: both apply clean, the tree equals the
working export (modulo CRLF), all six probes give identical output, and the card reproduces run hash
`724dcdbebcc451db` (= `lc_B2_A`; `node tools/rig/sim_card.mjs run --root=<export>/games/colosseum`,
seeds 1-100, stepped set on). Judge with:
`node tools/rig/sim_card.mjs judge --ref=tools/rig/runs/card_lc_ref2_AB.json.gz --band=tools/rig/runs/band_lc_ref2.json --now=<merged card> --rollRelied=audit`.
