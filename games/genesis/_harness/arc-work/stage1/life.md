# LANE life: the life that is simulated must be seen (report, kept current)
State: items 1-7 in the tree and proven by test and number; last pictures and the war-range measure running. Long jobs run from a still copy (`_harness/scratch/stage1/life/snap.sh`). Scratch: `_harness/scratch/stage1/life/`. Port 5235. Tests: `tests/life-hidden.test.ts`.

## 1. Battles
Was: a whole battle in ONE tick, no fighting to see, the defenders went on crafting.
Now: `src/sim/people/battle.ts` (new): face, clash in pairs, rout, sack; `Mission.fight` (optional, saved). Same strength, fortune and share rules (moved from war.ts).
25 staged battles before: 7.64 dead each (4.60 attackers, 3.04 defenders). After (20 battles, seeds 3 5 7 9): 7.60 dead (4.40 + 3.20), 5.7 wounded, decided after 63-97 min, 1465 person-minutes of fighting to see (62 before).

## 2. The dead
`src/sim/people/burial.ts` (new), `src/render/life/graves.ts` (new). A body lies where it fell, is carried by day to the town's ground, gets a mound or cairn by era; mourners stand there.
Limits: 90 bodies, 480 graves a world, 64 a town; a body returns to the ground after 3 days, a grave sinks after 10 years.
Staged battle with 8 dead: first carried after ~150 min, all 8 buried within two days, a funeral of 9 stood by.

## 3. Hidden prayer
`src/sim/people/places.ts` (new): door spots, half circles; each on a spot of their own.

## 4. War and contact range
LAND_REACH 9000, WAR_REACH 8000, RAID_REACH 5000 (war.ts, missions.ts); two people with a gift seek an unknown neighbour (culture.ts).

## 5. Movement and work
Legs follow the ground covered (crowds.ts strideOf); separate poses for forage, farm, mine, cook, heal, trade, tend fire; tools and loads in hand; ground height refreshed.

## 6. Answer to kindness
`src/sim/people/kindness.ts` (new): babel 3, food on a town of 92: 64 answer (35 arms lifted, 5 kneel, 16 look up, 8 tell others). Before: 0.

## 7. Movements
`_harness/bake-moves.mjs` -> `src/render/gen/moves.ts` (52 KB source): 20 CC0 clips (Quaternius Universal Animation Library, Mesh2Motion) as a float texture; bodymat.ts reads it; credits.ts names them. No Mixamo used.
