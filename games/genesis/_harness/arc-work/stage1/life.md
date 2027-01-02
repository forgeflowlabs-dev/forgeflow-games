# LANE life: the life that is simulated must be seen (report, kept current)
State: items 1-7 and the second round in the tree. Tests: `tests/life-hidden.test.ts` (10), `tests/life-look.test.ts` (5). Scratch: `_harness/scratch/stage1/life/`; long jobs run from a still copy (`snap.sh` there). Port 5235.
Pictures: `_shots/life{B,C,D,P}-*.png`.

## 1. Battles
Was: a whole battle in ONE tick, no fighting to see, the defenders went on crafting.
Now: `src/sim/people/battle.ts` (new): face, clash in pairs, rout, sack; `Mission.fight` (optional, saved). Same strength, fortune and share rules (moved from war.ts).
20 to 25 staged battles: before 7.64 dead each (4.60 attackers, 3.04 defenders), after 7.60 (4.40, 3.20); decided after 63-97 minutes (before 0); 1465 person-minutes of fighting to see (before 62). Saved in the middle and loaded: same world (hash).
Over two days (10 battles, second campaigns included): 12.7 dead before, 15.2 after; defenders 5.5 -> 8.1. Too few battles to call; not explained.
Pictures: lifeB-face0, lifeB-clash0, lifeB-rout0. (Second round: staged victories and a sack, below.)

## 2. The dead
`src/sim/people/burial.ts`, `src/render/life/graves.ts` (new). A body lies where it fell, is carried by day to the town's ground, gets a mound or cairn by era. Limits: 90 bodies, 480 graves a world, 64 a town; a body returns to the ground after 3 days, a grave sinks after 10 years.
Staged battles: the dead are carried and buried within about two days. Funerals begin 4 hours before sunset (were at sunset, in the dark); 86 % of mourner minutes now by day, 6 at once.
The ground avoids low land by water and moves when flooded (first choice was drowned by rain in one run).
Redone after the first pictures: mounds were too tall, smooth and level on a slope; now low, uneven, lying on the slope; the fallen lie along the slope too.
Pictures: lifeC-fallen, lifeC-carried, lifeC-ground (older mounds), lifeC-ground-near (final). 

## 3. Hidden prayer
`src/sim/people/places.ts` (new): door spots, half circles, free spots. Inside house walls before -> after: babel 3 50 -> 0 %, neighbours 1 90 -> 0 %, shore 5 70 -> 0 %. Most people at prayer on one point, babel 3: 29 -> 5. Picture: lifeD-matins.

## 4. War and contact range
LAND_REACH 9000, WAR_REACH 8000, RAID_REACH 5000; two people with a gift seek an unknown neighbour they can walk to (culture.ts).
6 worlds over 3 years: contacts before 2, after 2; trips of first contact 0 -> 1; raids and wars 0 -> 0; people wiped out none. So range alone does NOT bring contact or war in 3 years: of 15 pairs of towns in 5 worlds 1 has a way by land, 6 by sea, 8 none (dist.log). Measured before the last edit (the next reachable town is tried when the nearest has no way).

## 5. Movement and work
Legs follow the ground covered (crowds.ts strideOf); separate poses for forage, farm, mine, cook, heal, trade, tend fire; tools and loads in hand; ground height refreshed. Pictures: lifeP-poses, lifeP-poses-side, lifeP-poses-60.

## 6. Answer to kindness
`src/sim/people/kindness.ts` (new): babel 3, food on a town of 92: 64 answer (35 arms lifted, 5 kneel, 16 look up, 8 tell others). Before: 0. Picture: lifeD-thanks.

## 7. Movements
`_harness/bake-moves.mjs` -> `src/render/gen/moves.ts`: 20 CC0 clips (Quaternius Universal Animation Library, Mesh2Motion) as a float texture read in bodymat.ts; credits.ts names them. No Mixamo.

## Cost
My own sim functions are about 0.5 % of the run (profile, babel 3, 5300 ticks, no battle or burial rush singled out). Whole tree against the start of the stage, median of 5 stretches on a busy machine: babel 3 1483 -> 1593 ms per 1000 ticks, neighbours 1 902 -> 1017; other lanes' work is in that too, not separated. Frame time not measured (software renderer).

## Second round
Save fault (arc-defiance determinism): `people.ts onLightning` struck `buckets.head[c]`, whoever came into the cell LAST; that order is in no save. Now one of those present by the dice, in id order. Not places.ts: its spots only moved people together. Before: runs part at tick 461; after: none in 1800 ticks.
1. Clothes: a FAULT, not the era: people without gear got a skin-coloured tint from the sim and were drawn in robes of it, and distant figures were coloured up again. `src/render/life/wardrobe.ts` (new): hides, then undyed wool and linen, dyes from era 2 and for rank, tailored later; skin and hair by person; same at every distance.
2. Battle: spears with a real head, axes, clubs (new), swords, round shields in the side's colour, drawn to 60 m (before 30); the band that marches wears its colour, defenders their own clothes. Procedural, not the SDK shield (4K maps, a mesh of its own).
3. The dead: wrapped, on a bier between two (`Body.by2`, optional); one alone drags it after a wait. It follows the slope.
4. Robes: the hem gives way to the stride, is caught up at a run, and the leg shows below it.
5. Pictures (looked at; 5, 15, 60 m): lifeP-poses-5, lifeP-poses, lifeP-poses-60, lifeB-clash-5, -15, -45, lifeB-sack-15, lifeC-bier-5, lifeC-dig-6, lifeC-funeral-9; the old ones as before-life*. The battle cameras are new: the old one pointed at a field the town no longer stands by. lifeP-* and -45 are from before the last colour step. A grave being dug shows its heap of earth.
6. WebGL warnings: `render/uploadsched.ts` (lane fps-water) kept sending changes to buffers that a load had deleted. Found by reading (the only code that binds a remembered buffer); the 14 lines did not come back in runs without the mend either, so the cure is proven by the test, not by the page. Mend: deleted buffers are noted and skipped.
7. Contact: the sea search gave up after 9000 cells; with 30000, 13 of the 14 pairs have a way (before 7). A town with a boat sends two explorers (mean 7 days, up to 7500 m); they meet on landing. Same 6 worlds, 3 years: contacts 2 -> 8 (babel 3: 4, neighbours 1: 1, neighbours 7: 1, babel 11: 2, shore worlds have one town), wars 0. Sack: 30 against a town of 30 wins (3 to 5 dead) and goes in.
Docks on dry land, grey slabs: old save; in fresh saves the dock stands in the water.
Cost: no more draw calls. Vertices a person, with the hidden parts: lod 0 +10 %, lod 1 +19 %, lod 2 194 -> 271, lod 3 (beyond 60 m) 100 -> 108; hidden ones leave the shader before posing, parts always drawn +1 to 3 %. Tick, CPU profile babel 3 over 5300 ticks: contact, routes and trade planning +17 ms of 18300 (0.1 %).
Not mine, still failing: living-integration "no pinned meter": healing a town where nobody is ill counts as nothing since e4957b94 (last good 196a1601), so the third prophecy is not fulfilled.
New sentence: "A boat left {settlement} along the coast with {agent} and one other, to see who lives beyond it."
Files of others: render/uploadsched.ts, data/events.json, sim/people/snapshot.ts, render/gen/bodygen.ts, render/life/catalog.ts.
Last test run: 43 of 43 (look, hidden, arc-defiance, determinism, society); wider run of 22 files 243 of 244, the one above. Seen, not touched: relationship.ts lightningFear clears its list per cell, so only the last neighbour cell is frightened.
