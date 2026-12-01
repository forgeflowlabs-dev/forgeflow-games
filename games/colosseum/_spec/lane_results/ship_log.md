# Ship pass — the rules half (scratch root `_work/sim_r4/colosseum`), 2026-12-01

Every lever: hypothesis (H), falsifier (F), result (R). Numbers are from this session's own runs.
Probe runs are `node tools/probe_combat.mjs` in the scratch root; cells are `tools/rig/sim_targets.mjs cells`.

## S6 — what the screen needs from the sim (built first, exact)
- Parried man pushed off line: `_reel(attacker, t, target, "parried", DUEL.parryStumble=0.50)` (the parrier
  is the `from`). 0.50 m, not the reel's 1.0 m, so the riposte (0.22 s, 0.60 m lunge) still reaches; checked
  on the ruler's riposte counts (see the cells below).
- Unguarded kick lands in every phase but a read step (also into a wind-up): shove 0.8 m, flinch 0.25 s,
  15 stamina, 4 damage, event `kicked {guarded:false}`; the kick no longer interrupts a wind-up (a blow
  in flight beats a kick). `kick_whiff` only when the kick reached nobody (`_beginSwingRecover`).
- `refused {id, what, move}` (both refusal sites; `_pressedMove`).
- `react {id, kind, why, dur, side, by}`: every react emit now carries `dur`; `t` is the timestamp.
- Catervarii clock reads `REFEREE_S`.
- Guard held + attack pressed: the blow is thrown; a guard already held when the blow started does not
  cancel it (`f._swingGuardHeld`); a NEW guard press in the wind-up is still the feint.
- `match.tutorLesson(kind, seconds)` ("guard" | "heavy" | "thrust" | null) -> `Brain.setLesson`. Guard: the
  tutor holds a plain covering guard at measure and does not attack. Heavy / thrust: his entries are that
  blow, at twice his entry rate.
- Tutor below the student's mercy line keeps offering blows (entries at half rate; never while his own
  riposte window is open), pulled to half damage (`_mercyNow`), never below 1 hp as before. He throws
  single blows (nothing out of his own swing's recovery).
- Harness: the buffered step is gated on its real price (DUEL.stepStamina, stepStaminaRepeat inside
  stepRepeatWindow), as boot.js does.

## S5 — probes
- Abort assertion RESTATED (stricter, named): every abort is REPLAYED (same duel, same seed, that one abort
  vetoed) and the blow's real outcome at its impact is read. Good = whiff or evaded; hit / blocked /
  leaked / clash = it would have reached him (bad). Interrupted / feinted / bout over = undecided, counted
  and printed. (Measuring the man's position after the abort is no judge: he stops giving ground the
  moment the blow is gone — tried first: 31 of 50 "bad".)
  - H1: aborts are judged too early (a walk extrapolated over 0.4-0.9 s). F: bad aborts unchanged when
    judged at the commit point. R: 10 of 50 -> 3 of 32 bad. Kept.
  - H2: the rest are men who turn back in. F: unchanged when the man must already be beyond reach and
    walking away at >= 0.3 m/s. R: 1 of 5 bad (a clash: the man stop-hit the heavy). Kept.
  - H3: an aborted heavy invites the stop-hit thrust that brings the man back in. Heavies are not aborted.
    R: 0 bad. probe line passes.
- Worst 3 s (was 37.3%, 42.0% once kicks landed):
  - H4 (lead's cause): a tiro chain landing on a man who cannot defend. Located: the third blow was a
    PUNISH started out of the attacker's own recovery, which the sim continues as light3 past the rank's
    chain of 2. Cure: no path starts a blow out of his own swing's recovery once his chain is at its rank's
    length (`_chainMax`, in `_issue`); the cut after his own kick excepted. R: 42.0 -> 40.1%.
  - H5: the next worst was ONE heavy on a bare head (gladius 26 x 0.62 x 1.6 x 1.4 = 36 of a 92-hp
    dimachaerus). The heavy's absolute damage is put back to the spec's own (4.7: heavy 22.5 on 100 hp):
    MOVE_CLASSES.heavy.dmg 1.60 -> 1.40 (x0.62 = 0.868 of weapon damage). R: 40.1 -> 37.2%.
  - H6: then a veteranus chain plus an immediate punish (four blows in 3.5 s, 37.2%). Cure (behaviour, not
    damage): a man who has lost DUELAI.burstEase of his health in the last 3 s is not given a new blow
    (bar a riposte) until the window passes. 0.24 -> R 37.2% (the 4th blow came at 23.7% recent); 0.20 ->
    R 35.1%.
  - H7: the 35.1% was a tiro secutor's 1.0 s heavy on a tiro dimachaerus who "walked away" from it; traced:
    walking back never escapes a heavy whose telegraphed lunge follows him (1.4 m). Cures: (a) a slow heavy
    with no other answer is stepped or guarded, (b) "away" from a heavy only when its lunge cannot follow,
    (c) a slow telegraphed heavy is timed like a veteran's step (the telegraph is for readability).
    R: 34.4%. Passes.

## S1 — the kick beats waiting (single-fight timelines first: tools/rig/ship_why.mjs, r4_issue.mjs)
- Built: an unguarded kick lands (see S6); `swing.unparryable` on kicks and every blow of the giant; the AI
  reads a WAITER (`Brain._waiter`: inside measure and no blow of his own for DUELAI.waiterAfter 3 s, or two of
  the last three blows at him parried) and against one a DUEL_RANK.waiterKick share of its entries
  (tiro .20, gregarius .60, veteranus .75, primus .85, champion .90, legend .95) are a kick, a feint into
  the kick (ranks that feint), or the heavy on a held guard; any landed kick is followed by the cut; the AI
  answers a kick by trading into it (in light range), stepping it on the read, or walking out of it.
- Duelist persona: steps a kick on the read (or walks out), follows any landed kick of its own; its parry
  aim corrected to the sim's 0.10 s window (PARRY_AIM 60 -> 50; it read 0.12 s).
- H8: fanparry still won v5 85% (40 seeds) after the build. r4_issue (4 seeds): 67 of Spiculus's blows were
  STOP-HITS of fanparry walking in to its ring — drawn, parried, riposted. Cure: a waiter who walks in gets
  the kick instead of the stop-hit cut (waiterKick share). F: fanparry v5 stays > duelist + 10.
  R (40 seeds): fanparry v5 85 -> 8%, l3 8 -> 0%, g1 68 -> 45%; duelist v5 75 -> 70%.
- fanstep (new defence-only script: fanparry + side-steps every unparryable blow on the read) v5 60% with
  34 of 40 bouts going to the bell: a stamina war it wins on the clock -> S4.

## S2 — the net man (g4), cells of 40 seeds (novice / inclick / duelist wins)
- Built: trident `fork` (no half damage inside the haft: `hafted()`), its blows at the gladius-scale price
  (thrust 16 x POLEARM 1.15 = 18.4; DEVIATION: at 16 a trident masher never tires, against T9's 25 s bound),
  retiarius `footBack` (guard-stance back speed), the walk-in net (DUELAI.netWalkBand 2.5-5 m, cast when the
  man will be inside the mesh at its landing), and the catch followed by the trident (a located bug:
  FEEL.netHitRecover 0.35 s was ADDED to his weapon's 1.27 s recovery with the blade locked, 1.62 s against
  the mesh's 1.6 s — he never could follow a catch).
- Factorial (footBack x fork x walk-in net 0/0.8): the FORK dominates. With it the novice 0-1/40 and inclick
  1-5/40 at every footBack; without it inclick 20-34/40. footBack mostly costs the duelist (1.5 -> 2.0:
  30 -> 13/40 with the fork). The walk-in net adds little on top.
- H9: the levelled jab (0.33 s) inside the haft is what kills a novice once the fork removes the haft.
  The jab now needs the man still out at the point (>= 55% of reach) for every polearm. F: novice g4 stays 0.
  R: unchanged (0/40) — FALSIFIED as the cause. Kept (a levelled point is a thing of range).
- H10: the jab's rate. poleStop gregarius 0.5 / 0.2 x net 0.8 / 0.3: novice 0/40 in all four — FALSIFIED.
- Located instead: with the catch fixed, every net that lands is a thrust (~15 hp); with the fork the novice
  never gets the inside advantage the haft gave him (he deals 42 a bout, not 61). The beginner IS a
  walk-in player who covers half the time: every S2 lever that stops inclick stops him. Interim setting:
  footBack 1.85 (walking speed of a gregarius-kit man, 1.73 m/s, against his 1.74), walk-in net 0.6.
- Probe RESTATED (S2, equally strict, named): "a polearm deals half damage inside 55% of its reach" was
  measured with the trident; the haft rule is now the hasta's, so the check measures the hasta (target held
  on the attack floor: the hasta's 55% is 1.29 m, inside the 1.30 m rest floor) and a NEW check asserts the
  fork strikes at full damage inside. R: hasta 13.7 -> 6.9 inside; trident 15.3 / 15.3.
- Trident price: x1.15 (18.4) and x1.25 never spent / 36.8 s, x1.3 32.2 s, x1.4 (22.4) 23.0 s landing,
  32.9 s at the air -> FORK_THRUST 1.4 (the 25 s polearm bound of probe_combat holds).

## S3c — group bouts (cells of 40 seeds, duelist)
- Built: Match sets combat._tokenCap (tiro-veteranus bouts 1, primus up 2); a holder of the token on the
  player keeps it for his exchange (until he is hit, steps out past 3.2 m, or 6 s); nobody claims it from
  behind the player in a group; the trade, the stop-hit answer and the net now need the token too.
- R: v2 13 -> 28/40; p2 0, p3 0, l1 1, c3 2/40 — unchanged. Located: p2's two lorica secutores (260 hp)
  take ~10 a blow from a gladius; the duelist deals 56 and takes 108 before dying at ~60 s. Even with cap 1
  (0/40) or both at 0.6 hp (0/40) the card is lost: each time he hurts one, the other (fresh) takes the
  token. p3/l1: he reaches the third wave (two gregarii at once) and dies there. -> card numbers (below).

## S3a — the safety nets
- Built: Match({difficulty, mercy}); Brain({decisionDrop}) takes its DECISION columns (DUEL_RANK guard,
  parry, sidestep, kick, punish, read, guardRead, feint, feintHeavy, hold, pressSpent, heavyPunish, whiff,
  waiterKick; RANK riposte, stopHit, sidestep, cover, stepOut; SKILL punish, blockChance, dodgeChance) from
  a rank that many lower (never below tiro, tutor untouched); speed (latency, telegraph, tempo) and chain
  stay its own. Enemy `_dmgOut`, player `_dmgOut`, enemy `_diffWindup`; mercy n: hp x0.88^n, damage x0.9^n,
  decisions one rank lower from step 2. Normal with mercy 0 consumes no extra rng and multiplies by 1.
- First cells (40 seeds): novice v1 normal 0, mercy 3 13/40, easy 2/40; easy+m3 v5 33/40, g5 35/40.

## S4 — the clock
- Built: a side that started fewer than one blow per 12 s of the engagement (REFEREE_BLOW_EVERY; swings,
  ripostes, kicks and net casts count) cannot be given the ruling; if the player did not fight he loses it;
  if he fought and the foe did not, he takes it (unless he ran). Catervarii: the player must have fought.

## Tuning after the first quick ruler (`runs/tgt_ship_q1.json.gz`, set A, 40 seeds; gate `runs/ship_q1_gate.txt`)
Quick card: A n/a, B FAIL (champion 23, legend 13; p2 0, p3 0, c3 3, c4 0, l1 3), C FAIL (greg 26, vet 0;
m3 vet 26; easy greg 37 vet 7), D FAIL (fanstep clock wins, c4 +20), E PASS (inclick 10, masher 3),
F FAIL (duelist referee 10-31% from primus up; 8 quiet stretches), S7 FAIL (vet 122 s, legend 155 s).
- H11: the duelist's top-end collapse is the waiter read firing on a counter-fighter. Variants (40 seeds,
  c4/l2/l3/c1/v4): riposte 1.3: no change; no armour floor: worse (to the bell); no waiter kicks: l2 7 -> 16,
  l3 3 -> 11; heavy 1.6: c1 only. R: partly the waiter read, mostly fights too long against 1.4-2.0x champions.
- Champion hp (roster, S10/B tuning, stated as tuning): Priscus 2.0 -> 1.0, Flamma 1.25 -> 0.9, Commodus
  1.15 -> 0.6, Iron Gaul (c1 card) 1.35 -> 1.2, Spiculus 1.4 -> 1.2, Tetraites skill veteranus -> gregarius
  and 1.15 -> 1.0 (the gregarius champion was 0 of 200 for the beginner); v1 secutor card hpMult 0.8.
- Riposte 1.0 -> 1.15 (the duelist's main damage; probe burst still under 35% with the chain ease below).
- H12: fanstep's clock wins: a stepped kick only cost the AI a break. Short break after an evaded kick at a
  waiter (x0.3); ripostes no longer clear the waiter read (a riposte is the parry's answer); stepped kicks
  count with parries as "answering, never starting"; a waiter out of kick reach is not cut with a stop-hit
  (only against a man seen parrying/stepping, or the player: between two AIs it lengthened fights 86.8 ->
  94.5 s); a waiter who keeps backing out of the kick is closed on with a quick-step. R (30 seeds):
  fanstep l2 21 -> 0/30 (all lost at the bell), c4 21 -> 7/30, fanparry c4 18 -> 4/30.
- H13 (S5 kept): a thraex chain of three on a murmillo's bare torso = 35.9% after the riposte change; the
  burst ease now also stops a chain's next blow, at 18% (was 20%). probe_combat: 104 checks, 0 failed;
  AI v AI mean 89.6 s.
- waiterAfter 3.0 -> 4.0 ("about 3 s"): at 3.0 the duelist (steps in every 2.2-4.6 s) lost l2 7 -> 2 of 30;
  at 4.5 15 of 30; the waiters 0-6 of 30 either way. Tried and REVERTED: the duelist persona stepping in
  every 1.4-2.8 s (it lost more: l2 2, p4 4 of 30).
- Group cards (S3c, B): p2 the bridge lets one man at a time (card tokenCap 1) and its two secutores at
  hpMult 0.5 (0 of 40 at every setting with full health: two lorica men cannot be cut down in 180 s); p3 3
  waves of tiro men one at a time (was 5 gregarius waves); l1 4 waves of tiro men one at a time (was 8);
  c3 three against three (secutor primus, murmillo and thraex veteranus; was four with a champion);
  survival waves at most 2 men, 30% health back between waves (was 3 and 18%).
  R (30 seeds): p2 0 -> 15, p3 0 -> 13, l1 1 -> 10, c3 0 -> 27 (of 30).
- Easy / mercy numbers: easy enemy damage 0.75 -> 0.60, player damage 1.2 -> 1.4, wind-ups 1.10 -> 1.15;
  mercy hp 0.88 -> 0.85, damage 0.90 -> 0.88 per step.
- H14 (beginner at veteranus, normal): a readable, forgiving veteranus row (windup 1.35, punish 0.5, read
  0.5, whiff 0.7) left the novice at 0/30 on v1, v4 and v5 — FALSIFIED, not adopted. v1's secutor at 0.8 hp:
  0/30. Not cured (see the report).
- H15 (beginner at g4): the retiarius keeping his distance inside even with the fork (AI side), with the
  walk-in net at 0.3 and footBack 1.75: novice 0-2/30 — FALSIFIED. The fork's full damage inside is what
  beats him (factorial above). Not cured at normal; easy g4 77-93%.

## Final ruler (`runs/tgt_ship_final.json.gz`, hash d792ec5139879a14, 10017 tasks in 8115 s, 8 workers;
## ship rows `runs/ship_final_gate.txt`; two 100-seed sets; noise band up to 13 points)
- A PASS: every probe exits 0 (combat 104 checks); determinism 16/16 replays, 16/16 same-process repeats;
  all 33 bouts resolve.
- B FAIL: duelist by rank A 100/96/80/74/35/42/41, B 100/91/82/73/33/48/38 (set B not monotonic: champion
  48 over primus 33 by 15 > 13); under 20%: c2 (the aurochs, a beast bout, unchanged rules) 18/18%, p4 B
  19%; the Pit median survival 156 s (< round 4's 173 s); champions 19-81% (inside 15-85).
- C FAIL: normal gregarius 29/28 (35), veteranus 0/0 (12); mercy 3 veteranus 47/48 (40) PASS; easy tiro
  92/94, gregarius 89/87, veteranus 54/53, primus 37/39 PASS; easy at mercy 3, no bout under 8% PASS.
- D FAIL: over the duelist + 10 only turtle g4 B 59% v 47%; clock wins remain (fanstep c1 23+16 of 200,
  delayparry v1 9+10, fanparry c1 9+10, others 1-8).
- E PASS: inclick g4 10/14%, masher 1/0%.
- F FAIL: 21 duelist+novice duel bouts with a 10-s quiet stretch (AI pairs 0); duelist referee endings
  champion 13.5/12.5%, legend 11.5/12.0% (8).
- S7 FAIL by 3 s: veteranus median 103 s (60-100); legend 126 s (<= 140) met.
