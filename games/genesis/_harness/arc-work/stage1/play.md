# Stage 1, lane PLAY: playing beats waiting (diff base af69910f)
Status 2027-01-01 20:45 UTC: A, D in and tested; B and C coded and wired, tests being finished; pictures and the final table running.

## A. The talk (G3)
A day adds to a standing's hold only while the god's people have a fresh reason to speak of it. Holds 1/30/150/360 and follower lines unchanged; bank at most 12 days.
- src/sim/god/reach.ts: REACH.talk / talkMax, talkOfPower, reachTalk, reachActed, talkUntil, standing(), ReachView.talk, TownReach.talk. state.ts: ReachState.talk (absent = old save = full), towns[].tf.
- regard.ts endAct calls reachActed; prayers.ts 3 days; prophets.ts 4 / 2; defiance.ts 6.
- ui/reach.ts, living.ts, hud.ts, styles.css. Spec: _spec/POWERS-GROWTH.md 3.2b. Tests: tests/play-talk.test.ts (8).

## D. Repeated wonders wear off
2 whole in 3 days, then 3/4, 1/2, 1/3; whole again after 6 days; other acts always whole. Scales only faith/trust/fear won by seeing.
- reach.ts reachWear, wornNow, REACH.wear; regard.ts witnessAct; state.ts ReachState.worn; ui/reach.ts wornLine. Spec 3.2c. Tests: tests/play-wear.test.ts (6).

## B. Choices: src/sim/god/moments.ts (new), 12 kinds
defiance, two prayers, contact, sick, store (two forms), heir, lost child, word, grave, wrong (two forms), craft, feast. 2-4 answers, free, silence last.
- state.ts RelState.moments; types.ts PlanetSnap.moment, MomentView; worldview.ts; god/index.ts (registers, hourly, snapshot, query).
- ui/decision.ts momentChoice, openMomentOf; ui/shell.ts passes it. Spec 3.6b. Tests: tests/play-moments.test.ts.

## C. Hints and easing
- ui/whispers.ts (new), ui/decision.ts GreatEase, ui/toasts.ts hands events on, ui/shell.ts wires, hud.ts pool(). prayers.ts latePrayer + relationship.ts prayer.answer: a lapsed prayer can be answered by its id for 6 days. Tests: tests/play-hints.test.ts.
