# LANE life: the life that is simulated must be seen (report, kept current)
State: items 1-7 in the tree. Tests: `tests/life-hidden.test.ts` (8). Scratch: `_harness/scratch/stage1/life/`; long jobs run from a still copy (`snap.sh` there). Port 5235.
Pictures: `_shots/life{B,C,D,P}-*.png`.

## 1. Battles
Was: a whole battle in ONE tick, no fighting to see, the defenders went on crafting.
Now: `src/sim/people/battle.ts` (new): face, clash in pairs, rout, sack; `Mission.fight` (optional, saved). Same strength, fortune and share rules (moved from war.ts).
20 to 25 staged battles: before 7.64 dead each (4.60 attackers, 3.04 defenders), after 7.60 (4.40, 3.20); decided after 63-97 minutes (before 0); 1465 person-minutes of fighting to see (before 62). Saved in the middle and loaded: same world (hash).
Over two days (10 battles, second campaigns included): 12.7 dead before, 15.2 after; defenders 5.5 -> 8.1. Too few battles to call; not explained.
Pictures: lifeB-face0, lifeB-clash0, lifeB-rout0. No staged siege or town taken: in all staged battles the attackers lost.

## 2. The dead
`src/sim/people/burial.ts`, `src/render/life/graves.ts` (new). A body lies where it fell, is carried by day to the town's ground, gets a mound or cairn by era. Limits: 90 bodies, 480 graves a world, 64 a town; a body returns to the ground after 3 days, a grave sinks after 10 years.
Staged battles: the dead are carried and buried within about two days. Funerals begin 4 hours before sunset (were at sunset, in the dark); 86 % of mourner minutes now by day, 6 at once.
The ground avoids low land by water and moves when flooded (first choice was drowned by rain in one run).
Redone after the first pictures: mounds were too tall, smooth and level on a slope; now low, uneven, lying on the slope; the fallen lie along the slope too.
Pictures: lifeC-fallen, lifeC-carried, lifeC-ground (older mounds), lifeC-ground-near (final). No usable picture of a funeral: night, flood, then a willow in the way.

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
