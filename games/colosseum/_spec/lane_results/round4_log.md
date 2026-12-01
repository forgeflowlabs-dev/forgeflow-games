# Round 4 — the eight defects, by the lead's decisions (scratch copy `_work/sim_r4/colosseum`)

Started 2026-12-01. Every edit and run in this copy; the shared tree read-only.

## 0. The copy, proved faithful
- Copied `runtime/` and `tools/` (without rig/shots, rig/profiles, mixamo_*, _retiarius_bad_*, cast/qc, cast/_work,
  tools/shots, rig/traces; rig/runs only the reference cards). 210 .js/.mjs files byte-identical (sha1).
- Probes, both trees: combat (101 checks, 1 fail: "fights do not drag" 110.6 s), match, joust, attributes,
  inventory, blacksmith, duel — output md5 identical tree to tree.
- Ruler spot run (`sim_targets cells`, 50 seeds, duelist|v1 novice|g1 cheap:inclick|t4 ai:murmillo|crupellarius
  masher|t4 duelist|m1): byte-identical output in both trees, and equal to the cells of the reference card
  `xchk2_abc.json.gz` (duelist v1 31/50, novice g1 10/50, masher t4 50/50, duelist m1 43/50, inclick t4 50,
  murmillo-crupellarius 10-0 referee 40).
- BEFORE card: `xchk2_abc.json.gz` (hash c020c965341b23fb) is hash-identical in sim files (combat 826b8125…,
  ai 7269c8ee…, match c9bcc489…), personas and harness to the copy as made, so it is reused as the "before"
  (judge: `xchk2_abc_judge.txt`). The new ruler was ALSO run on a pristine snapshot of the as-found sim
  (`tools/rig/roots/before/runtime`) for the kit-ladder "before": `runs/tgt_r4_before.json.gz`.

## 1. The ruler (round 4)
- KIT LADDER (S9): `sim_harness.kitLadder/kitInventory`: purses from the real `Inventory.settle` of a first-
  attempt win of every earlier bout (rank order), bought in order scutum (gregarius+), galea, manica, ocreae
  (veteranus+), lorica (champion+). Result: t1-t4 starter; g1-g5, k1 scutum; v1..m1 +galea+manica+ocreae;
  c1.. +lorica. Every judged family plays it; the starter kit is a side table.
- TIMING JITTER (D1d): `personas.jitterPad`: perception (stated delay − 120 ms) + motor 120 ms + N(0, 60 ms) per
  decision, seeded, order kept. Novice 400 ms, duelist 180 ms, the 18 checker scripts 200 ms. The original ten
  cheap scripts, masher, turtle, audit read with no delay (stricter). Printed in the gate header.
- PRESS LENGTH (D8d): novice, duelist, masher press J for a seeded 70-200 ms (`pad.tap(code, ms)`).
- RAW v CLAMPED bursts (D5): hit events carry `raw` (before the last-resort rule); Meter `worst3sRaw`,
  `riddenMain/riddenAny`.
- STALLS / NETS / STEPS: `maxQuiet` (longest stretch with no blow by anyone while two hostile men stand within
  4 m), `netThrows/netHits`, `foeStepTH/mainTH` (AI quick-steps begun inside the main man's thrust/heavy wind-up),
  `stepSide`, feints, delayed blows, kick outcomes.
- STANDING SET: the second checker's eight scripts (maxthrust kickthrust stepinheavy reflexparry feintbait
  blockchain sideanswer hitrun) moved into `cheap_players.mjs` (28 scripts). `CHEAP_REFLEX` = reflexparry, parryfish.
- PLAYER GATE (`sim_targets.mjs gate`): PASS/FAIL per D1-D8, S9-S13, probes, determinism (main-thread replays of
  12 cells v the workers' records), resolution, no bout under 15% for the duelist. Both seed sets. ≤ 8 workers.
- Novice before round 4 kept as `novice_r3` and printed beside the new one (D8c).
- New diagnosis tools: `r4_why.mjs` (damage both ways by move and state), `r4_kicks.mjs`, `r4_aidef.mjs`
  (AI defence choices), `r4_parrywhy.mjs` (when a guard press came inside the wind-up), `r4_sweep.mjs`
  (in-memory overrides of the sim's tables on a few cells), `r4_dbg.mjs` (a persona's key operations).

## 2. Bugs with a located cause (hypothesis -> falsifier -> result; single-fight timelines first)
- D2 WOUNDED / PASSIVE AIs. H: ai.js gates every entry on `!survive` and the passivity boost too, so two men wait
  to the bell. Falsifier: the reflexparry g1 timeline still shows no blow from 60 s to 180 s after the change.
  Change: survive enters at 0.5x its rate; a quiet clock (last blow THROWN by either man) ramps an entry from 4 s
  to certain at 8 s in every state (before the winded hold, which used to return first). Result: reflexparry g1
  seed 1 now ends by a kill at 61.8 s; murmillo v crupellarius seed 21 ends at 154.8 s by a kill; turtle m1
  quiet-10s bouts 21/30 -> 1/30. New probe assertion "nobody freezes" (7 pairs x 3 ranks x 6 seeds, < 10 s).
- D3 NET. H: `_duel` never sets `cmd.net`. Change: the duel brain casts from 1.6-3.1 m on a man stepping in
  (0.35/look), on a man open in recovery or reel (0.6 x punish), else 0.012/look, with 14-24 s between his casts.
  Result: g4 casts/bout duelist 7.5, novice 2.8, audit 1.6 (committed sim about 1.4); first version (no gap) was
  15.6/bout and caught the duelist every time — gap added.
- D4b KICKS. H (brief): the kick cannot reach past the 1.10 m floor. FALSIFIED: `r4_kicks.mjs` shows the polearm
  kicks land (t4: 29 thrown, 19 land, 8 interrupted by the duelist's blows; g4 22/10/7) and the secutor's kick
  opens the turtle's guard 115/115 at v1. The kicks "never connected" against the duelist because he rarely
  holds a guard. The real defect was the payoff: the kicker's 0.70 s recovery outlasted the 0.70 s reel and the
  1.0 m stumble carried the man out of reach (turtle v1: 25/30 wins on the clock). Change (D6): the kick no
  longer ends the chain (light may follow 0.12 s into its recovery), the kicked stumble is 0.30 m, the AI follows
  its own opened guard with the light. Turtle v1 25/30 -> 0/20.
- D7 MINOTAUR. Change: his sweeps cannot be parried; a guard that meets one pays the heavy's guard price, is
  pushed 1.2 m and lets 25% through; a back-step on the read clears every blow of his (lights included; side-steps
  never). Turtle m1 30/30 -> 0/30 at once. The punisher (zero-delay whiff punisher) still won 17-19/20 because a
  man with no reaction time out-walks any fixed lunge; giant's stride x2.2, reach x1.2, recover x1.4 and the
  spec's jump attack (side-step only, 0.9 s tell; most of his entries from 2.8-6 m once his sweeps whiff twice)
  -> punisher 0-1/20. Duelist m1 still 0/20 (open, see section 5).

## 3. Design changes (the lead's decisions)
- D1: DUEL.parryWindow 0.12; AI feints from veteranus (start a heavy, cancel at 40-55%) at feintHeavy
  0.12/0.20/0.28/0.35; delayed blows (`cmd.delay`, AI-only; hold at 30% of the wind-up for 0.10-0.25 s, event
  `swing_hold`, shown in windupT from then) at hold 0.15/0.22/0.28/0.32; the guard read (4 of his last 6 blows at
  the man blocked or parried -> kick / heavy entries, scaled by guardRead tiro 0.3, greg 0.6, vet+ 1).
  holdAt was 0.6 first: a reading hand commits ~0.24 s before the impact, so a stop shown at 60% beat the read
  as well as the reflex (duelist m1 timeline) -> 0.30.
- D4: a step clears a thrust/heavy/kick only if begun in the last 0.25 s of its wind-up; thrust/heavy turn with
  their man (full turn rate) until 0.15 s before release, then locked; a polearm thrust that lands on a man
  closing at >= 0.5 m/s staggers him 0.45 s and pushes him 0.8 m ("impaled"); the AI times its own steps on the
  read (vet+: 0.07-0.22 s before the impact; lower ranks spread to 0.52 s, so they are often tracked); AI
  defensive steps need only 10% of the pool after them (0.30 starved them: a secutor stepped 0-1% of thrusts).
- D5: a flinch no longer keeps the guard down; stagger immunity 0.8 s after any stagger or reel; heavy punishes
  of a reel only from veteranus (heavyPunish); a spent man is pressed only from veteranus (pressSpent); the 3-s
  rule is a last resort at 42% (was soft 22% / half / cap 34%), event 'ridden'.
- D6: thrust = stop-hit (interrupts any wind-up before its commit point; dmg 0.80); heavy beats a held guard down
  (stagger 0.60 s, no guard 1.10 s, 35% through); kick opens a held guard for the light (see D4b), whiffs on an
  unguarded man (event kick_whiff; a polearm's butt-strike still lands); third light staggers (kept). Whiffs:
  +0.35 s to the committed window (was 0.15; recovery still +0.15) so a whiff punish is real for a 180 ms hand;
  an evaded thrust/heavy/kick over-commits 0.50 s (was 0.35). The duelist persona rewritten (see personas.mjs).
- D8: AI wind-up multiplier by rank (Brain sets f._rankWindup): tutor 1.5, tiro 1.9, gregarius 1.75, veteranus
  1.15, primus 1.05, champion/legend 1.0 (the brief's 1.5/1.3 put a light at 0.42-0.51 s, exactly where a 400 ms
  hand lands inside the 0.12 s window: novice "accidental" parries 68% at t2, 76% at g1 — `r4_parrywhy`: his press
  came 0.43 s into a 0.50 s wind-up, held 0.03 s at the impact); whiff punish x0.3 tiro, x0.5 gregarius; tiro /
  gregarius stand 0.30 / 0.15 m closer; heavyHold 0.22 s; the novice rests on 'refused'.

## 4. Persona: the duelist rewritten (D6)
Competent human: 180 ms (jittered), parries on a read aimed mid-window (60 ms before impact, after the motor
delay), steps thrusts/heavies 160 ms before impact, back-steps the giant's sweeps / side-steps his jump, kicks a
guard held > 1 s then cuts, heavies a reeling or spent man, thrust as a stop-hit on slow wind-ups, ripostes,
chains a landed light, covers and gives ground after a blocked blow, against a spear: walks in behind a shield,
or parries the slow point bare-handed, then fights inside. Bugs found on the way (timelines): re-pressing J every
look while the motor delay ran held the key into a heavy (fixed: one press per blow); the read aims were in
seconds against a ms clock (fixed). First tables were poor (v1 0-5%) until those two bugs were out.

## 5. Tuning log
(see below; one lever at a time, cells of 20 seeds set A unless stated)
- L1 duelist read-timing units (bug, not a lever): aims were seconds against a ms clock. Duelist v1 0-5% -> 60-75%.
- L2 H: the duelist whiffs ~15 blows a bout because it starts lights from the reach limit against a man who
  gives ground (r4_why: 15 whiffs/bout at p4, each punished). Falsifier: p4/l2/l3 do not rise with a 0.18 m
  safety margin. Result: v1 60->80, p4 5->60, l2 0->25, l3 0->15, g5 50->65, c4 45->75 (20 seeds). Kept.
- L3 H: champions' hp multipliers make the secutor walls (Verus, Flamma, Commodus) unwinnable. Verus 1.2->1.05,
  Flamma 1.35->1.1, Commodus 1.5->1.15: p4 1->3, l2 1->2, l3 0->0 of 20 BEFORE L2 — FALSIFIED as the cause
  (kept as stated S10 tuning; the cause was L2). Spiculus 1.2->1.4 and parry share x1.6 (his spec trait): v5
  100% -> 90% of 20.
- L4 minotaur (D7): long sweep of attempts (giant stride/reach, recover x1.4, chain cap 1, breaks x1.8, the
  over-commit on an evaded sweep, hp 195->140, his blows x1.3). Duelist m1 0/20 -> 3-5/16 (19-31%); circle
  25-31%; turtle 0; punisher 0-2/16. Cause of the duelist's losses (r4_stepwhy): every sweep costs an 18-26
  stamina back-step; when he has not got it, he is hit. Not at the 35-65% band; see the final rows.
- L5 cheap scripts at g1 (D8): FAILED to cure so far. r4_why: every script wins by thrusting into the thraex's
  recovery after his light whiffs or is blocked; the gregarius thraex (sica, no thrust) throws ~20-34 lights a
  bout and lands 0-4. Tried: aborting an out-ranged blow (judgment column `abort`), a "backer" read (thrust,
  or a quick-step in for a sica), lights following their man to the release, a telegraphed blow stepping
  further in proportion, AI walking out of a far heavy, the stop-hit thrust answer, fast (un-telegraphed)
  answers, no telegraph time interruptible. maxheavy 18->5, maxthrust 20->9, circle 19->12, reflexparry 20->11
  of 20; punisher and sideanswer stay 20/20 at g1; punisher v1 9 -> 1 of 20.
- L6 accidental parry (D1) v the telegraph (D8a): r4_parrywhy shows the 400 ms novice's press lands mid-window
  whenever the AI light winds up 0.42-0.55 s. tiro 1.9 / gregarius 1.75 (light >= 0.57 s) put his press before
  the window (blocks); veteranus 1.15 (0.39 s) still catches it. See the final row.
- L7 D2 stalls in the quick card (turtle and audit at primus+: 614 persona duel bouts with a 10-s quiet).
  r4_brainlog: the AI sat in state "enter" with a winded hold that returned before ENTER ever ran, and the
  pressed-winded step-out (18 stamina) kept him winded for ever (Commodus stepped back every ~3 s for 30 s).
  Fix: the quiet clock clears the winded hold once he has breath for a blow; one pressed step-out per 3 s.
  Falsifier: turtle l3/c1/v5/p4 still show quiet>=10. Result: 0 of 20 in each (was 18-98 of 100).
- L8 S11 beasts: FALSIFIED causes (r4_sweep on novice g2/t3, 30 seeds): guard-stance footwork near beasts
  (beastStance 0: no change), the committed window, the chain gap, the recovery length, the light's lunge and
  range — none moves novice g2 off 1-4/30. Discriminating test: the SAME round-4 novice persona on the
  committed sim root wins g2 19/40 (novice_r3 25/40, committed novice 27/40); on the candidate root 1-2/20,
  and the as-found candidate (roots/before) the same 1-2/20. So the collapse is in the candidate sim's man-v-
  beast path, not the persona or the kit; not located within this lane. Beast hp x0.75 lifts novice g2 to
  8/30 only. Left open (no number changed).
- L9 S13 lengths: DUEL.damageScale 0.62 -> 0.74 (H: fights too long because blows too light. Falsifier: duelist
  v1 median stays > 100 s). Duelist v1 116 -> 92 s, l2 145 -> 128, l3 138 -> 125 (16 seeds); win rates
  within noise; novice raw bursts slightly up.
- L10 telegraph cap (D8a): the multiplier adds at most 0.25 s (DUEL.telegraphMax): a gregarius trident poke
  was 1.29 s. Gregarius cheap players unchanged by it (g4 still free: the retiarius out-traded; see final).
- L11 polearm through a guard (D4c): a spear thrust blocked by a man closing on it pushes him 0.8 m (no
  stagger); netted men are always punished. g4 masher / turtle / inclick still 19-20/20 (FALSIFIED as the cure).
- L12 m1 (D7) more: giant softShare 1 (every clicker's recovery gets the sweep), giantDamage sweep 1.3/1.8/2.2,
  hp 140/120/110, no clash with the giant (reverted: circle 10 -> 12/20, duelist 5 -> 3/20). Kept: hp 140, x1.3,
  softShare 1. The duelist takes ~4 sweeps a bout (his back-step stamina runs out) and the clickers trade.
- Probes: probe_match 'every ladder match resolves' restated for the tertiarius (two 180-s engagements: 420 s
  bound; v4 resolves at 309 s); probe_combat feint check restated (feints and the new aborts counted apart) +
  new assertion that every abort is of a blow whose man is beyond its reach (0 inside).

## 6. Where it stands (full ruler, `runs/tgt_r4_final.json.gz`, hash 58c19ddd96f72b48, gate `runs/r4_final_gate.txt`)
Two 100-seed sets on the kit ladder, 8 workers, 3313 s. Noise band between the sets: up to 16 points per cell.
PLAYER GATE: FAIL. Pass: D3 (net), DET (12/12 replays identical), RES (33 bouts resolve). Fail: D1 D2 D4 D5 D6
D7 D8 S10 S11 S12 S13 PRB UNW — numbers per gate in the structured result and in the gate file. Before (the
as-found sim on the same ruler, `runs/r4_before_gate.txt`): only nothing passed (RES failed on v4).
Regression to name: DUEL.damageScale 0.74 (L9) shortened fights but raised bursts: the last-resort rule fires in
11.5% of persona duel bouts (4.2% on the quick card at 0.62) and the novice's raw gregarius burst share is 37-41%.

## 7. FOURTH PASS (after the third checker's not_yet; same scratch copy, shared tree still read-only)
Standing set: the third checker's nine scripts (delayparry guardmash kickloop backstepper stophit restkite
turtlekick heavyreel nethover) moved into `cheap_players.mjs` (CHEAP_XCHK3, verbatim; 37 scripts). delayparry
and guardmash join CHEAP_REFLEX (the D1 "never more than duelist + 10, never on the clock" rows); backstepper,
restkite and nethover join CHEAP_RETREATERS. New diagnosis tools: `r4_issue.mjs` (which brain path started each
AI blow, and every abort with its predicted gap), `r4_burst.mjs` (probe_combat's 3-s burst duels, worst window).

Findings verified first (single-fight timelines, before any change):
- F1 inclick g4: REAL, but the mechanism is not the telegraph. The trident thrust is natively 0.74 s
  (0.40 x 0.72/0.39); the player's 0.40 s thrust lands inside its committed wind-up, and on the NEXT tick the
  bind rule fired ("clash P/retiar" after every HIT) and erased the retiarius's blow. Inside the point the spent
  netman could neither shove nor step out (the duel reserve 0.25 of his pool).
- F2 turtle g4: REAL as stated: kick opens at 8.80, the follow-up thrust (0.74 s, after a 0.42 s gap) lands at
  9.96, past kickNoGuard 1.0 s -> "block".
- F4 gregarius free: REAL, and a located bug: `_planEntry` picked "thrust" for the thraex's sica (no THRUST
  line); the sim turned it into a light thrown from the thrust's commit distance (0.4 m too far).

Levers (H = hypothesis, F = falsifier, R = result; 25-seed cells unless stated):
- L13 BIND AFTER A LANDED HIT (bug). H: a blade that already landed on a man cannot bind his blow; the clash
  erased the slower man's committed blow. F: inclick g4 timeline still shows clash after HIT. R: trades now
  happen (retiarius lands; P loses 17-30 hp a bout); inclick g4 still 24/25 (a second cause, L15/L16).
- L14 THE KICK OPENS THE GUARD FOR THE BLOW THAT FOLLOWS IT. H: the guaranteed light met a raised guard because
  kickNoGuard < kick gap + follow-up wind-up. Change: the kicked man's guard stays down until the kicker's
  chained follow-up (started inside the kick's chain window) has struck. F: turtle g4 still wins. R: turtle g4
  25/25 -> 0/25.
- L15 THE LEVELLED POINT (D4c). H: the spear's stop-hit could not stop anything because the trident's thrust
  winds up 0.74 s. Change: a polearm thrust from guard at a man walking onto it (>= 0.5 m/s, within strike +
  0.25 m) winds up x0.45 (trident 0.33 s), lunges <= 0.30 m and recovers x0.55; the shove inside the point is
  thrown untelegraphed and needs only the kick's price; the step out needs the answering-step reserve; a
  polearm butt-strike that drives a man back is followed by the point. Both sides get the rule (a player with
  a spear too). R: see the table below.
- L16 HE JUDGES WHERE HIS MAN WILL BE (judgment, R.abort). H: the slow ranks' blows whiff on men who walk out
  during the telegraph and are punished in the committed window. Change: abort judged on the gap at the impact
  (walk x wind-up left, or the rest of a quick-step), the same judgment holds a blow back before it starts;
  aborts count toward the backer read; abort 0.95/0.9/0.95/0.97/1.0 from gregarius up (was 0.8/0.75/...).
  F: punisher / backstepper g1 unchanged. R: partial (punisher g1 20 -> 15/25; backstepper 17 -> 20/25;
  sideanswer now goes to the referee 20/25 and wins there on hp).
- L17 THE SICA HAS NO POINT (bug, F4). H: planned "thrust" from a curved blade = a light from too far. Change:
  `_cls()` maps a pointless thrust to the light everywhere (commit range, stamina, reach judgment); the entry
  picks the thrust only for a blade with a THRUST line. R: small on its own (see table).
- L18 HE VARIES HIS RHYTHM (D1b). H: veteranus wind-ups cluster at 0.34-0.46 s, so a fixed 300 ms guard parries
  by rhythm. Change: from veteranus up every opener's wind-up is longer by U(0, tempo) s (0.14/0.16/0.18/0.20),
  in windupT from the first frame (the fan fills to the real impact) and committed like the telegraph. F:
  delayparry v1 stays >= 40%. R: delayparry v1 10/25 -> 8-9/25 (still over the 15% cap).
- L19 MAN-ON-BEAST ZONE AND WEIGHT (S11, the checker's located cause). Change: a man's blow on a beast rolls its
  zone on the COMMANDED line (a neutral click is the HIGH cut, as in the committed game) and carries the move's
  weight relative to the light (kick = its flat 4). R: novice g2 12/25, t3 8/25, v3 13/25 (committed 25/50,
  15/50, 30/50) — inside the noise band of the committed sim.
- L20 QUIET CLOCK MEASURES FIGHTING (stricter metric, named). The brain's passivity clock, sim_harness maxQuiet
  and probe_combat's "nobody freezes" count a blow only if it was started within its reach of a hostile (strike
  + lunge + 0.3 m; a net within its range + 0.3 m).
- L21 damageScale 0.74 -> 0.62 (revert of L9). H: the probe's 42% worst burst is one blow: a heavy on a bare head
  (26 x 0.74 x 1.6 x 1.4 = 43 of a dimachaerus' 92). F: r4_burst still shows a single blow at the cap. R: the
  single-blow overkill is gone; the worst window is now a tiro secutor's full 3-chain on a tiro dimachaerus in
  his kick-whiff recovery (5.9 + 15.2 + 17.5 = 42% of 92): still at the cap (see D5).
- probe_combat abort assertion RESTATED (equally strict): an abort is good only if the man will be beyond the
  blow's reach at the impact on his current motion (the sim measures it on the cancel event, `beyondAtImpact`).
  The brain's abort margin is 0.12 m (one tick of a step's travel) so the two can never disagree.
- L22 THE RETIARIUS EVADES (archetype, D4). H: a bare trident guard (x1.5 price, 25% leak) emptied him in four
  blocks. Change: ARCHETYPE.retiarius guardMult 0.5, sidestepAdd 0.25 (as the dimachaerus); the levelled jab
  costs x0.6 of a thrust. R: no change on inclick g4 (24/25); falsified as the cure on its own.
- L23 THE POINT MEETS A MAN PRESSING IN. Change: a spearman in guard meets a man pressing in on him (>= 0.5 m/s,
  between the haft and his thrust's commit range, not mid-blow) with the levelled jab, once per look at the
  polearm stop-hit rate (tiro x0.33, tutor 0: DUELAI.poleStopByRank), not reserve-gated; he steps out only
  when the jab is not available or the man is inside the haft (no second step inside 1 s); an impaled man is
  an opening at >= the polearm stop-hit rate; the butt-strike inside the point is untelegraphed; impaleStagger
  0.45 -> 0.70 (it must outlast the jab's recovery). R: masher g4 21 -> 15/30, heavyspam 22 -> 14/25,
  slownovice 22 -> 10/25; inclick g4 STILL 28-30/30. r4_why: inclick deals 94/bout v the netman's 65; 22 of it
  is thrusts into an IDLE retiarius at the rest floor; inside 1.46 m his point does half (7 v 13). The footrace
  (1.9 m/s in v 1.5 back) and his stamina (thrust 23 of 97, step 18-26) leave him unable to restore range. NOT
  CURED. Cost: novice t4 4/25 -> 0/25 before the tiro scaling, 6-8/30 after.
- L24 THE GIANT IS NOT BOUND; HIS KICK IS FOLLOWED (D7, bugs). (a) the bind cancelled the minotaur's sweep each
  time a man swung into it (circle m1 26-28/30 at hp 100-115): a man's blade that meets his sweep is now beaten
  aside (the man rebounds, the sweep comes on). (b) his chain cap of one swallowed the cut after his own kick:
  he stepped away from every guard he had kicked open (turtle m1 30/30 to the referee). R: turtle m1 30/30
  referee -> 0/30 referee (0 wins); circle 28 -> 4/30 at hp 140. Then hp 140 -> 105 (sweep 140/120/115/100/95/
  80: duelist 6/4/8/15/18/22 of 30; circle 4/5/-/-/13/21; punisher 0/1/1/5/8/17): 105 picked between.
- L25 ARCHETYPE CHAIN ONLY FROM VETERANUS (D5/D8). The thraex's chain of three applied from gregarius (a full
  sica chain = 42% of a 100-hp beginner). Now from veteranus; the no-guard read's extra blow also.
- L26 CHAMPION / CARD WEIGHTS (S10 tuning, stated as tuning — not a cure). match.js lets a ladder opponent carry
  hpMult (as a champion does). c1 Iron Gaul 1.0 -> 1.35 (duelist 90/70/30% at 1.0/1.25/1.5); Priscus 1.25 ->
  2.0 (87/67/53% at 1.25/1.7/2.0); Flamma 1.1 -> 1.25 (66/43/27% at 1.1/1.25/1.4). Roster comments corrected:
  the round-4 hp CUTS of Verus/Flamma/Commodus are stated as tuning, not as the cure of the 0-5% (that was L2).
- L18b tempo on answers (cmd.fast) too: FALSIFIED and reverted (delayparry v1 9 -> 17 of 30, novice parries up).
- L18c tempo tiro 0.10 / gregarius 0.12; veteranus 0.30, primus 0.30, champion 0.26, legend 0.24 (from 0.14-0.20);
  parryWindow 0.12 -> 0.10. R: delayparry v1 9-10/30 (30-33%, cap 15%); reflexparry v5 6-10/30; novice v4
  accidental parries 45/76 -> 25/78; novice v1 unchanged (36/63).
- L27 NOVICE VETERANUS WALL: in-memory sweeps (r4_sweep, 20 seeds) of veteranus read 0.65/0.35/0.30, parry
  0.08, riposte 0.40, whiff 0.6, punish 0.5, wind-up x1.3: novice v1 and v4 0/20 in EVERY variant. r4_why
  (novice v1, 20 seeds): he deals 45/bout, takes 122; 37 of the 122 are ripostes off parries of his blows, 26
  punishes of his recoveries. The secutor wears lorica (torso x0.38) and 130 hp. NOT CURED: none of the
  forgiveness levers of the decision moves it.
- Group bouts (S12/UNW): r4_waves — the duelist reaches wave 2 of 5 in p3 (two gregarii at once), wave 0 in p2
  and c3. Not worked on this pass.
- L28 polearm butt-strike on a guard drives the man kickPush (0.8 m) back: FALSIFIED (turtle g4 63 -> 64/100,
  inclick g4 91 -> 91/100), REVERTED. L29 the point after his own butt-strike is a levelled jab: FALSIFIED (same
  cells within 3 points), REVERTED. Cause seen (turtle g4 seed 2): the man walks back inside the haft during the
  0.74 s follow-up, so the point lands at half (7 hp).
- Event-only (after the card): the swing event's recoverT now carries the levelled jab's x0.55 and the giant's
  x1.4 (for the view; no reader in the sim, personas or harness — grep). probe_combat output identical after it.

## 8. Fourth pass — where it stands (full ruler `runs/tgt_r4p4_final.json.gz`, gate `runs/r4p4_final_gate.txt`)
Two 100-seed sets, 8 workers, ~58 min; noise band up to 15 points. PASS: D3, D7, DET 12/12, RES. FAIL: D1 D2 D4 D5
D6 D8 S10 S12 S13 PRB UNW (numbers in the gate file). The third checker's nine scripts on its own seeds 301-400
(xchk3_cheap.mjs): delayparry g1 52 -> 26, v1 44 -> 32; stophit g4 84 -> 0; turtlekick g4 83 -> 7; restkite g1
72 -> 54; backstepper g1 89 -> 82 (and v1 20% with 19 clock wins, c1 15% all on the clock); heavyreel g4 93 -> 69,
m1 40%.
