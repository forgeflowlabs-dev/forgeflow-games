# Stage 1, lane GATE: "Powers obey the rules however they are asked for."

(kept current while the work goes on; diff base af69910f; proof = test files named, run through slot.sh)

## 1. Typed words are gated and priced like the wheel (G1)
- src/sim/god/powers.ts: `gatePower` names the power an act is priced as and returns its row from powers.json (tier, price and free
  come from the data, never from a list here); `runWords` pays each act of a sentence and says which was refused and why;
  `gatePreview` prices a sentence before it is cast. A falling sea is `lower-seas`, a rising one `raise-seas`.
- src/sim/sim.ts, src/sim/types.ts: `CommandResult.gate` / `.look`, the freeform handler calls `runWords`. Deeds an answer fires stay free.
- Proof: tests/gate-words.test.ts (about 140 powers, direct against typed: same refusal, same pool change).

## 2. The text box says the price before Enter
- src/ui/freeform.ts: price chip on each act, the lock sentence of the palette, "In all N worship."; "show me ..." moves the camera (`look`).
- Proof: tests/gate-preview.test.ts; pictures _shots/gate-*.png.

## 3. Misread wishes (G8)
- src/sim/god/freeform-plain.ts (new) is a layer of anchored rules in front of the parser; freeform.ts asks instead of inventing.
- Proof: tests/gate-corpus.test.ts, sentences with hand-written meanings. HONEST LIMIT: the parser was tuned with most of these
  sentences in view. Three lists it had not seen (276 sentences) first read right about 78, 84 and 90 in a hundred by my own count,
  with eight opposite readings, mended since. The corpus rate is no measure of unseen words.

## 4. Wrath survivable by default (G5)
- wrath.ts: terrain.crater, life.kill, settlement.raze are WRATHFUL. At 0.3: death over an area takes a third, a razing fells six in ten
  buildings (the far ones first), a crater takes a fifth of those in the bowl. At 1: as before. Words that say "everyone" or "to the
  ground" mean full wrath.
- mercy.ts (new): a town under a god's act below full wrath loses at most the act's share (a third at 0.3), fire, lava and cold that the
  act set going included. Needed because a default firestorm killed 27 of 30 and a volcano 23 of 30 on one seed. Not for nature,
  full wrath, or the world-enders (moon-fall, supervolcano, impact-winter, ice-age, rogue-flyby, comet).
- disasters.ts freezeDisaster: the weather of a frozen disaster hangs and does nothing (`WeatherSystem.still`), its global changes are
  given back. Cause found: the thunderstorm kept over a frozen tornado went on throwing lightning at the town until all 30 were dead.
- Proof: tests/gate-wrath.test.ts (five seeds).

## 5. Promises bind (G6)
- covenant.ts: 'gentle' refuses before the cast whatever surely kills or brings down houses in a promised town, and any wrath over 0.2
  aimed at it; anything milder is judged by what came of it (one death or one fallen building breaks it). `PROMISED` acts outside the
  wrath law (agent.kill, fire.ignite, life.curse, life.extinct, lava, poured water, dug sea, raised sea) take the `covenant` word too.
  'No flood' also covers poured water, a dug sea and a raised sea. An act already under way when the promise is given cannot break it.
- "Crater, kill and raze count in all four vows": under 'no flood' they are weighed and allowed, because they are not water.
- Proof: tests/gate-vows.test.ts (4 vows x 10 acts).

## 6. Destroy the world (G7)
- worlds.ts: world.erase counts what would be left without the world and its moons before touching anything; world.birth and
  world.moon-fall ask first.
- Proof: tests/gate-worlds.test.ts (every scenario).

## SECOND ROUND (2027-01-02): the eight faults of review-rules.md. Proof: tests/gate-round2.test.ts, gate-wrath.test.ts
1. Nothing done, nothing earned: `CommandResult.idle` (types.ts, god/util.ts). powers.ts and relationship.ts skip price, rest, belief, talk
   and prayers for it. Cure, heal (one, area, miracle), put out fires, clear sky, breed, cull, teach what is known, move a town 30 m,
   invent what exists. One round of four useless spells: faith 0.16 -> 0.43, trust 0.09 -> 0.59 before; 0.16 and 0.09 now.
   A prayer answered by hand when the trouble is over is still heard (relationship.ts), as before.
2. One record a town (mercy.ts): a second act within three days joins it and never starts the count again. Free bolt an hour and a
   crater every six: 7, 6, 0 of 30 left after a day before; at least 18 now.
3. Free lightning aimed at people: once the town has lost its third, light and no harm, fire or fear. Hunger and thirst count. Two days
   11-17 of 30 before, six days 3-9; at least 18 in both now, five seeds.
4. freeform.ts `HURTS` / `DENIED`: a harm denied, warned of, hidden from, held back, quieted or a figure of speech is asked about.
   All 29 sentences of the review bring no harm now. See "Unseen wishes".
5. hand.ts: a person is touched once an hour (slap and stroke apart), the town that looks on is moved once an hour; slaps, and what the
   Hand drops or hurls, belong to the free toll (projectiles.ts); things made in the Hand are priced and rested as a gift (1000 bread 150).
   Thirty people four strokes each: trust 1.00 and 45 worship before, under 0.4 now. Four slaps each: 30 dead before, none now.
   A slap an hour on everyone for five days: nobody left before, at least 18 now. Bound worlds and the player's Hand only.
6. Volcano, ten seeds (20261008, 1-9). Day 3 dead before 11 8 12 6 13 5 6 0 11 9, now 10 8 10 5 6 6 0 10 6 0; day 6 now
   10 9 10 7 9 7 0 10 10 0, and no wave of deaths to day 11. WHY SEED 7 PASSED IT: the town gave up its place, walked off and founded a
   new town, which got a fresh toll. A town given up now hands its record to the next (`heir`).
7. gate-wrath really binds its worlds now (`must`, standing 7, a full pool); all green so.
8. invent-thing: six of the new thing lie in the store of the nearest people, and the words say so. Rogue wave: the line has no boats.
Same kind of hole elsewhere: a prophet made to foretell rain and then rain sent, again and again (3 worship a time), won faith 0.15, trust
   0.10 and four days of talk each time; now once a day a town. Possessing someone over and over: the wonder once an hour. Covenants: one
   at a time, only after a great destruction: no hole found.
Unseen wishes: 60 written and given a meaning before the first run (_harness/scratch/stage1/gate/wishes60.txt), judged by me from one run:
   35 right, 15 not understood, 10 wrong. None of the 10 hurt anyone. Wrong: water the barley (plants barley), make Hesh well (a well),
   bring deer to the woods (wood), set Lune on fire (warm hearths), a rock from the sky (paints rock), cool the burning mountain (raises
   one), let Aru learn to fish (a shoal), hold everything still (a grab), have my prophet say rain will come (rain), bless the newborn (a
   birth). Three were mended after the count (Hesh well, drive the sickness out, stop the houses from burning). The rest stand.

Tests changed for the intended change, with the reason in each: spells helper and spells-use (the healings are cast on hurt people, the
   clearing under a storm), spells-start (a cure needs someone sick), reach-arc (someone is hurt before the healing deed), gate-words (an act
   that did nothing may cost less than its preview), play-wear (the toll record is cleared, the wear alone is measured).
Found, not mine: (a) saved and loaded, a defiant town does not go on the same (arc-defiance "determinism", trust 0.310 against 0.309):
   right until dc56d561, wrong from 61fb4fa3, right again with that checkpoint's relationship.ts and disasters.ts taken back: the new
   seats and door spots (people/places.ts, lane life/town). (b) spells-use "the ruler is not fooled": wrong since 15c0a38d, right with that
   checkpoint's people/tasks.ts and townwalk.ts taken back (lane town, work going on).

## Round 3 (2027-01-02): the classes closed
Words: god/freeform-ask.ts names what is harmless; every other reading (a power added later too) answers `ask` ("This will ... Press
   Enter again to do it.") and does nothing. The same text with that sentence as `sure` is done; stateless, a changed reading asks again.
   Same in sim.parse, the API and ui/freeform.ts (edit, history, Escape, closing drop it; a held key or double click does not count).
   Old saves (no `words` in the header) replay their logged words as they were done.
Favour: god/favour.ts, one look before and after each command of god 0 in a bound world, whatever path the hearts moved by. Failed or
   idle: nothing. Free: by size (gift of 20 is full, under 1 refused), nothing for undoing the god's own sky, wound, sickness or fire
   (3 days), and out of one store per town (most 0.17/0.34/0.35 faith/trust/fear at once, less the more was won, 0.045/0.075/0.07 a day).
Toll: mercy.ts rel.toll, one per town for people and roofs under all free acts (bolts, slaps, throws, lifted houses, fires, hard skies):
   a third of each, nothing back in three quiet days, then a third a week, at most 40 % in 30 days. Full: the act is idle and prolongs
   nothing. Hunger is stayed only if the town was fed when the blows began. Boulders: one an hour; water in their holes counts.
Numbers: old -> new in the final message; tests gate-ask (4), gate-round3 (7), red on 64faeb10.

## Round 4 (2027-01-02): the side doors
mercy.ts `freeAct` is the root: whatever dies inside a free act of god 0 is the toll's, whatever function deals it. rel.owed remembers people
   set down far from home or mauled by a pack made for nothing (Herd.by); fire counts 10 days, pits always. Full: no crater, no pack
   (one at a town at a time), and who would die where they were carried is home again. freeform.ts: DENIED wider; `misspelled` reads
   one or two slips with the nearest known word (freeform-words.ts: real words, never a slip) and always asks. Tests: gate-round4 (6).

## Files of others touched (smallest edits)
sim.ts, types.ts, styles.css, arc.ts (one sentence), people/{hooks,people,lifecycle,commands,shelter,hunt,state}.ts, life/ecology.ts, fields/weather.ts,
world/planet.ts (one optional field), god/{acts,commands,relationship,state}.ts, people/buildings.ts (ruin may be held), god/{gifts,harm,prophets}.ts, app.ts (one line), client/simclient.ts, testsurface.ts, client/arcstub.ts, ui/book.ts (one line),
data/powers.json (the kill-area description). Tests of others changed: omnipotence (life.kill now asks for wrath 1),
freeform-space ("kill everyone" now carries wrath 1).

## Failures seen that come from other lanes (left alone)
- living-relationship "default meteor ... roofs stove in": the base tree has 19 buildings in that town, the new town plan 37; none falls
  (highest damage 0.99). Identical with mercy.ts switched off.
- spells-start "two days of the free ones": under hail the town moves after 44 h and is counted as gone; 21 of 30 live.
- ui-arc-covenant "the offer is silent": the audio table now plays moment.open.

## Player-facing sentences
The complete list is in the final message; in code: freeform-plain.ts, freeform.ts, powers.ts, worlds.ts, people/commands.ts, ui/book.ts.
