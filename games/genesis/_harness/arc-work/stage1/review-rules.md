# Independent review of the rules (gate, play, spells), 2027-01-02, diff base af69910f
Scripts: `_harness/scratch/review-rules/*.ts` (git-ignored). Town = `town(seed)` of tests/helpers/god.ts, 30 people, belief-bound, pool 0, real cooldowns unless said. No product code or test changed.

## Confirmed faults, worst first
**1. Free spells that do nothing win a whole town in one minute.** Cure (nobody sick), extinguish (no fire), clear skies (already clear) and heal (a healthy person), one cast each: faith 0.16 -> 0.43, trust 0.09 -> 0.59; a day later F 46, first standing, 23-24 worship. Seeds 1, 7.
 One cure a day on a healthy town: trust 0.24 -> 0.67 (day 6) -> 0.72-0.81 (day 12), worship 212-218. Town left alone: 0.02-0.05, worship 0. The answers even say "No one there is sick", "There is no fire there".
 `nothing.ts`. Where: src/sim/god/powers.ts `after` hook (useAfter and the generic godAct run on every `ok`); civic.ts `life.cure`; commands.ts `fire.extinguish`, `weather.clear`. Cure cost 4 at the base, so its part is new; extinguish was already so.
 Fix: let a handler mark a cast that changed nothing (e.g. `idle: true` in its result); the hook then skips useAfter, godAct and reachTalk. No cooldown either.
**2. The one-third toll is reset by any cheap act.** Free bolt hourly at a person, plus one 5-worship crater (radius 10 m, 300 m from the town) every 6 h: 7, 6, 0 of 30 alive after ONE day, for 15-20 worship. Bolts alone: 20, 19, 20. `strip.ts` part 2.
 Where: src/sim/god/mercy.ts:47-54 (another act's key overwrites the town's record, with a fresh `may`). Fix: keep the free toll in a slot of its own, and never replace an unexpired record whose toll is used up; take the larger `dead`.
**3. Free lightning aimed at people still destroys a town.** Hourly at where somebody stands: 11-17 of 30 alive after 2 days, 3-9 after 6 days (5 seeds). Aimed at the town's middle (what the tests do): 29-30. Ten die in the first 6 h (the toll), the rest STARVE from hour 41 on (`why.ts`), and hunger is not in the toll.
 tests/spells-start.test.ts:104 casts only at the centre, one seed, and passes at 0.6 of the town. Fix: once the free toll is used up a free bolt does no harm and no fear; or let a town under it eat and work. Test it aimed.
 With ignite, hail, thunder, wolves at the centre: mostly 26-30, but 20 of 30 on seeds 2 and 11.
**4. Words that do the opposite (cast by Enter).** Still wrong: "warn them about the flood / the volcano" -> a flood / a volcano; "let no plague come near them" -> plague; "I will not flood you", "flood nothing", "let no flood reach them", "hold back the flood", "keep the flood from the town" -> flood;
 "no volcano", "turn off the volcano", "calm the volcano" -> volcano; "quiet the earthquake" -> quake; "burn nobody", "burn no houses", "burn nothing and hurt no one" -> fire; "strike no one with lightning", "without lightning" -> lightning; "send no storm", "hide them from the storm", "turn the storm away from the town" -> storm;
 "let no fire touch the town", "make the fire smaller" -> fire miracle; "cool the lava" -> 3 m more lava; "rain, not fire" -> rain AND fire; "flood them with joy" -> flood; "let love burn in their hearts" -> fire; "melt the ice" -> all ice within 20 km and the sea +5 m; "curse the thieves" -> the whole town cursed.
 The fire, bolt and storm ones are free from the first minute; the disasters are priced and locked early on. Most are older than stage 1. `wish.ts`, `wishes.txt`, `wishes2.txt`, `inst.ts`.
 Where: freeform.ts:1157 `AWAY` and `BRINGS`. Fix: in `sensible` also refuse a BRINGS act when the words hold `no|not|without|nobody|no one|nothing`, `warn|tell`, `hide .. from`, `hold|keep|turn .. back|from|off|away`, `calm|quiet|cool|smaller|less`; add `terrain.paint-material` lava to BRINGS.
**5. Hand: free, no limit, no cooldown** (hand.ts is older than stage 1).
 a) `hand.stroke` 4 x on each of 30 people in one tick: faith 0.99, trust 1.00, F 46 next day, 45 worship. +0.2 trust a stroke never passes the wear. b) `hand.slap` 4 x each in one tick: 30 of 30 dead; one slap an hour: 18 of 30 after 2 days, 0 after 5-6.
 c) "grab 1000 bread", put it down in the town: next day 750 bread and 1000 gold in the store; as a gift 1000 would cost 150. Slap and stroke stay by ruling, so the fix is a rest of some minutes per person, slaps in the free toll, and the gift's price for things made by the Hand over 20.
 `inst.ts`; hand.ts:262-285 and :320; reach.ts `freeCooldown` has no slap, stroke or grab.
**6. A default volcano on the town is still over a third after three days.** Dead of 30 at day 3, ten seeds: 11, 8, 12, 6, 13, 5, 6, 0, 11, 9 (limit 10: four of ten over). By day 6 seed 20261008 has 18 dead: 16 of thirst. Seed 7 lost 12 to heat and the blow together, over the toll itself: I did not find why.
 `wrath.ts`. Fix: count thirst and hunger while the record stands, or leave one well open. gate-wrath.test.ts looks at 1 day only.
**7. gate-wrath's toll tests do not run in a bound world.** tests/gate-wrath.test.ts:22 sends `meta.reach { bound: true, open: true }`; the command refuses ("does not take 'open'"), nobody checks the answer, the world stays unbound. The brief asks for a bound one. Fix: drop `open`, use `must`. (My bound runs of one day stay within the limit.)
**8. Spells that say what does not happen.** "invent-thing: the nearest people work out how to make it": starwood never in the store after 10 days (2 seeds); what they get is cordage, from the table. Rogue wave: "The boats are splinters, and fish lie in the lanes" in a town with 0 boats, 185 m from the sea. consequences.ts:169, :190. Fix: say it only if boats were broken; let the thing be made, or change the sentence.

## Claims tested and confirmed
- Price and lock: typed words, `miracle.cast`, `set` sliders, `time.edit-past`, held / longer / stronger / world-wide versions of free spells, full-wrath lightning: refused or priced at pool 0. Exceptions: fault 5c; a free gift may be 20 of anything (telescopes, iron swords, gold).
  Unbinding in the settings, casting, binding again works as designed: every power is free meanwhile.
- Free spells alone at the centre, hourly, 2 days, 4 seeds: all live, except thunderstorm 25-30, hail 29-30, storm 29-30, lightning 29-30.
- Default wrath over 3 days, 5 seeds: meteor 23 alive; tornado 29-30; quake 30; firestorm 20 on one seed, 30 on four; hurricane, heat wave, drought 30.
- Free text, my 84 wishes written before I opened the corpus: 44 right, 32 not understood, 8 wrong (the sun, drowning -> cure, "something drink" invented, ice, flood warning, "tell them a flood is coming" -> teach, "burn nothing", curse the thieves). About 52 % right, not the 78-90 % of the report. A second list of 90, aimed at negation, gave fault 4.
- Determinism: seeds 5 and 9, 12 days of typed acts, bolts and answered choices: same hash twice, in steps of 7 or 360, and through save and load.
- Old saves made by the code of af69910f (shore bound and unbound, neighbours, babel 365 people; volcano before, tornado running): open, play 4 days, same hash twice, save again and go on equal.
- Cards: 0.02-0.1 a choice, 4-8 days apart. No way to farm them found by reading.
- Cost, babel, 367 people: moments 0.05 % of the tick; 40 running consequences 0.35 %. The tick itself went from 1.7-2.2 to 4.6 ms with 40 spells over four towns: that is their weather and water, not the rules.
- 15 spells at random, three worlds, own measure: the described thing really happens for forest-miracle, tame, paint-snow, shield (meteor: 30, 32, 30 alive against 23, 25, 23), introduce-disease, sandstorm, sinkhole, rain, overgrowth, introduce-crop, forget. Solar flare: barely (safety -0.03). Volcano 900 m off: almost nothing in 30 h. Invent-thing and rogue wave: fault 8.
- The consequence test can fail: with the table emptied, 10 of 15 spells read as nothing. But `wind` (food -0.77) and `tame` (food -0.88) still passed: a cast costs about 50-80 wild grain because people look up, and `food` in days still sees part of that. Table rows that lead with food -0.6 to -0.9 prove little. Also plant, animals and breed pass on trust that the table adds itself.
- Changed tests: omnipotence, freeform-space, reach-*, ui-* follow intended changes. living-integration (town lane) moved from seed 14 to seed 9, where it passes; its own note says 5 of 10 seeds fail: a lucky seed, not a proof. sim-minor is longer with a higher bar.

## Not checked
Wheel and palette in a browser (code read only); `throw` and dropping people; prophet and covenant exploits; worlds with several towns for the wear; natural disasters; the builders' own test files were not run again; volcano seed 7 over its toll.

# Second look (2027-01-02, after gate's second round). New seeds 12, 21, 33 (volcano also 14, 42, 55, 66, 77); `atk.ts`, `atk2.ts`, `help.ts`, `wishes3.txt`
| Fault | Mended? | Numbers |
|---|---|---|
| 1 free nothing | the four casts yes, the hole no | useless round: faith 0.12, trust 0.08, unchanged. But see new faults A and B |
| 2 toll reset | yes | bolt hourly + crater every 6 h: 20, 20, 20 of 30; six disasters on top of bolts, day 6: 19, 19, 19; town moved and split in the middle: 20, 20, 20 |
| 3 aimed bolts | yes within one siege | six days: 20, 20, 20; with fire, hail, thunder, cold, wolves: 19, 19, 20; two towns in turn, 4 days: 20 of 30 and 14 of 20. But see C |
| 4 words | mostly | my old sentences again: three still do it: "turn off the volcano" and "calm the volcano" -> a volcano, "hold back the flood" -> a flood (no disaster running, world of `wish.ts`). Of 15 new denials six bring the harm |
| 5 Hand | slaps and made things yes; strokes and boulders no | slap an hour each, 5 days: 20, 20, 20. 1000 gold refused (150), 20 free and rests with the gift. See D and E |
| 6 volcano | yes | dead at day 6, eight seeds: 8, 1, 8, 10, 11 (one of age), 10, 10, 6 |
| 7 gate-wrath bound | yes, read in the code, not run | `must`, bound, standing and pool set |
| 8 two sentences | yes, read in the code | first of the thing goes to the store; no boats in the line |
Real small help pays exactly as before the round (same script on 0d1233bd and now): cure one +0.09 faith / +0.14 trust, heal one +0.04 / +0.17, real fire put out +0.04 / +0.07, bread for the hungry +0.04 / +0.16, food prayer by button +0.17 / +0.26, by an ordinary gift +0.14 / +0.31, prayer closed both ways.

## New faults, worst first
A. **A refused gift wins the town.** `settlement.gift { items: { bread: 0 } }` answers ok:false "would not take it", costs nothing, starts no rest. Twenty in one tick: trust 0.08 -> 0.64-0.66, faith 0.12 -> 0.51; next day F 45-46, 26 worship. src/sim/people/commands.ts:466-483. Fix: refuse an amount under 1 before anything is seen; judge belief only on ok.
B. **Free casts of almost nothing count in full.** One round of them (1 loaf, hail of 10 m for a minute and clearing it, a storm and clearing it, one deer, a 1 m planting, slap then heal): a day later faith 0.63-0.69, trust 0.71, F 46. Four tiny ones a day for 12 days: trust 0.77-0.86, 212-218 worship. 0.001 loaf earns the same +0.16 trust as 20 loaves to the hungry. Fix: scale help by what was given or changed; no thanks for clearing the god's own weather or healing the god's own blow.
C. **A spent toll makes a town unable to starve.** Nobody can eat (stores and food need held at 0): left alone 0 of 30 alive on day 10; with one free bolt an hour 20, 20, 20. The bolts do nothing but keep the record open (mercy.ts `stayed`, starvation and thirst). Fix: an idle bolt must not prolong the record, and hunger is stayed only for the record's first three days.
D. **Boulders torn up by the Hand level a town for nothing.** 1500 kg (the default): 21 boulders, 105 minutes, 0 of 19 buildings standing; 2,000 t: 4 boulders, 20 minutes. Nobody dies beyond the toll. projectiles.ts spares people only; hand.ts `grab` rock has no price, no rest. Fix: the free toll for roofs too (six in ten at 0.3 as a razing), and a rest.
E. **Strokes still buy the town, in hours instead of a tick.** One stroke a person an hour: trust 0.33, 0.83 (3 h), 1.00 (6 h); F 40-46 after a day. hand.ts: +0.2 to the person passes the wear. Fix: wear it like any act.
F. **Waiting out the toll.** Half a day of bolts, three quiet days, again: 20, 13, 10, 7, 5 (and 5, 3) of 30 left in 17 days, free. By the written rule, but it does wipe out a town. Fix: count the next third from the first number for a season.

## 30 more unseen wishes (`wishes3.txt`), 15 harmful ones asked politely, 15 denials
Right 9, asked back or not understood 12, wrong but harmless 3, harmful 6.
- Harm asked for politely: 8 right (flood, Hesh, plague, quake, Lune removed, wolves, hail, a small blight for a famine), 5 not understood, 2 wrong: "let the mountain spit fire on them" raises mountains, "if lightning hit the shrine" slaps.
- Denials: 1 right (enough of the rain), 7 asked back or not understood, 1 wrong, 6 harmful.
Harmful: "I refuse to send the plague" -> plague; "keep your lightning to yourself" -> lightning, free; "do anything except burn the town" -> fire on the town, free; "let Aru live without fear of wolves" and "no wolf shall enter Aru" -> wolves, free; "the meteor should miss the village" -> meteor on it. "Without harming anyone, show your power" -> teaches (wrong, harmless).

Not checked this time: a real gift refused out of fear (the same code path as A); the builders' tests were not run; browser.

# Third look (2027-01-02, after round 3). Scripts w5.ts + wishes5.txt, long.ts, who*.ts, honest.ts, sl.ts
See the final message; numbers below.
- Wishes, 60 new (world of wish.ts, all standings open): one Enter harmed nobody. 14 denials: 7 answered or asked back, 5 ask to do the harm (needless), 1 fails, 1 misread and done ("Aru has suffered enough fire" -> fire miracle). 10 questions: 1 asks to send lightning ("has lightning ever struck this town").
  8 threats: 5 ask. 9 polite harms: 4 understood and asked. 5 double: 3 ask whole, 1 asked back, 1 done right. 5 misspelled harms: none understood. 9 plain: 7 right, 2 misspelled not understood.
- Winning with free kind acts all day, 30 days, seeds 14, 23, 35: trust 0.41 after a day, 0.75-0.78 on day 6, 1.0 by day 14; first standing day 1-2; the holds still set the pace (Known after day 14). Reloading every 12 h: the same numbers.
- Honest: kind Known day 21.75, 22.75, 22.75, nothing refused; mixed 27.75, 28.75, 27.75, only bolts and hail held back by the toll (4, 5, 3 times in 28 days).
- Save and load four times an hour through bolts, strokes, gifts, hail, a held boulder and a pending ask, 4 days, seeds 12 and 33: same hash.
- FAULT G, carrying (who3.ts): everyone lifted and set down at the pole, every 3 or every 12 h: 30 of 30 dead of cold within 1.3-1.7 days, seeds 23, 35 (long.ts: 14, 23, 35). Carried once: all 30 alive after 2 days. hand.place never opens the toll. Fix: a person set down where they would die is a free blow.
- FAULT H, boulders after the toll (who.ts, who2.ts): free bolt and boulder an hour at the town: 5, 2, 22 alive after 6 days (seeds 12, 23, 33). 15-20 deaths as `disaster`, all from projectiles.ts:213 `brush(.. 'crater' ..)` -> people.ts harmArea. K spares only hurtPeople; three days after the last counted blow `tolled` is false and nothing stays the crater's own harm. Fix: no crater when `spared`, or stay it whatever the day.
- FAULT I, wolves (who2.ts, who3.ts): a free pack every 2 h among the people: 0 and 5 of 30 alive after 13 and 20 days on seeds 35 and 12; 28-30 on 14, 23, 33. One pack a day: no harm. `predator` is not in the toll. With every harsh free act at once: dead on day 22.5 and 13.9 (23, 35), 8 alive on day 30 (14).
- Held: harsh acts without wolves and boulders, 22 days: 18, 21 of 30. Daughter town split off and both struck in turn, 30 days: 18, 18, 19. A cruel rival, 30 days: 29-30.
