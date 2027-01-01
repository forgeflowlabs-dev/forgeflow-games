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

## Files of others touched (smallest edits)
sim.ts, types.ts, styles.css, arc.ts (one sentence), people/{hooks,people,lifecycle,commands,shelter}.ts, fields/weather.ts,
world/planet.ts (one optional field), god/{acts,commands,relationship,state}.ts, client/arcstub.ts, ui/book.ts (one line),
data/powers.json (the kill-area description). Tests of others changed: omnipotence (life.kill now asks for wrath 1),
freeform-space ("kill everyone" now carries wrath 1).

## Failures seen that come from other lanes (left alone)
- living-relationship "default meteor ... roofs stove in": the base tree has 19 buildings in that town, the new town plan 37; none falls
  (highest damage 0.99). Identical with mercy.ts switched off.
- spells-start "two days of the free ones": under hail the town moves after 44 h and is counted as gone; 21 of 30 live.
- ui-arc-covenant "the offer is silent": the audio table now plays moment.open.

## Player-facing sentences
The complete list is in the final message; in code: freeform-plain.ts, freeform.ts, powers.ts, worlds.ts, people/commands.ts, ui/book.ts.
