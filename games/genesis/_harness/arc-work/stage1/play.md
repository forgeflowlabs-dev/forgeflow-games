# Stage 1, lane PLAY: playing beats waiting (diff base af69910f)
Status 2027-01-02 02:00 UTC: A, D, B, C done and tested. After the 23:14 restart only the last ticket (pictures and small tests) had to be run again.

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

## Numbers
Day on which Known is reached (audit script, n 20; before -> after A and D; "once" = six free acts on day 1, then nothing):
| | once | kind | harsh | mixed | free |
|---|---|---|---|---|---|
| shore 1 | 20.75 -> never in 45 | 21.75 -> 21.75 | 26.75 -> 25.75 | 23.75 -> 21.75 | 21.75 -> 21.75 |
| shore 2 | 20.75 -> never in 45 | 21.75 -> 21.75 (A only) | 22.75 -> 24.75 | not run | 21.75 -> not rerun |
| barren 20260 | 23.5 -> never in 45 | never (extinct day 11) | never | 26.5 -> 23.5 | never |
| babel | 15.75 -> 15.75 * | 16.75 | 16.75 -> 16.75 | 17.75 -> 16.75 | not finished |
* the script also answers the tower card on day 11.75, which is an act. With no answer the count stops at 26 of 30 on day 13.7 and stands. Cells with one number: before only.
Same bolt a day, 8 days, faith/fear: 0.87/0.95 -> 0.73/0.90 (test), belief8 0.91/0.99 -> 0.82/0.91 (seed 5), 0.88/0.96 -> 0.79/0.93 (seed 7). Varied acts 0.81/0.52 -> 0.81/0.52.
Choices in 60 days (before: 0): shore 1 13, shore 2 10, barren 20260 11, babel 14, neighbours 15. Cost of the hourly look: 0.37 ms in babel with 390 people, 0.42 % of the tick at most.

## Words
Every card word and Chronicle line: MOMENT_WORDS in src/sim/god/moments.ts. Hints: WHISPERS in src/ui/whispers.ts. God's card: nextLine, talkLine, talkTitle, wornLine, WORN_TITLE in src/ui/reach.ts. Settings: 'Slow down for great moments' note.

## Found and fixed while looking at the pictures
- The hint shared the class gn-whisper with the opening's whispers: the hint was invisible and the opening's card was restyled. Now gn-hintline, with a test.
- The card covered the worship panel at 888x500: it now stands beside it. Long town names no longer cut the card titles. An answer was told twice in the news: now once (app.ts, one line).
- tests/ui-arc-covenant: 'the offer is silent' was moved by lane sound's ordered cue for covenant.offered, not by the moments. The cue belongs there (a question put to the god has one soft sound); assertion updated.

## Settings
'Slow down for great moments' existed before and is on by default (unchanged). It changes real-time speed only. Holds stay [0, 1, 30, 150, 360] days.

## Pictures (_shots/): play-hint-888, play-hint-1280, play-answer-888, play-town-888. Card, hint and god's card.
