# LANE town: towns look like places people made (report; diff base af69910f)
## Done
1. **Wall**: `src/sim/people/townwall.ts` one ring, gates where ways leave, water alone leaves a gap; `buildings.ts` raiseWall; `BuildingFlag.gate`.
2. **Streets**: `townplan.ts` open place, main ways, lanes, plots; optional saved field `Settlement.plan`; `townview.ts` sends it to the picture.
3. **Ways seen and walked**: `render/life/townways.ts` + `roads.ts` (trodden earth; photographed cobbles for classical to gunpowder; slabs on every later open place; no centre line on lanes), sim `townwalk.ts` (hook in `tasks.ts` townLeg).
4. **Clean ways, piers at real water**: `townground.ts` (used by groundcover.ts, vegetation.ts), `buildings.ts` realWater.
5. **Hoard**: `plenty.ts` (stores follow need; old ones taken apart one at a time).
6. **Houses**: stone foot, sizes 0.86-1.16; earth bank of a round hut lies round its wall, in the colours of the ground.
7. **Village things**: 20 CC BY 4.0 pieces, `_harness/village-things.mjs` + `-sheet.py` -> `render/life/things/village.mesh` (399 kB), `render/gen/scans/things.scan` (2.83 MB, about 22 MB on the card). Near <= 1,500, far <= 250 triangles, inside the building batches (surface code 60): no new draw call. No piece with an "SM_" name; well and piers are ours.
Meteor: `god/disasters.ts` AIRBURST_HARM: buildings right under the burst fall.
## Ten-year runs, year 10 before -> after
neighbours 1: pop 114->115, food 3.9->4.9, stores 274->46, works 11->14, ruins 102->2, ideas 49->59, clay era year 8->5.7.
opening 20260: pop 30->43, stores 53->10, homes 7->11, ideas 38->49, sickness deaths 11->0.
babel 3: pop 453->470, stores 165->78, ruins 167->29. Year 8: babel 4 pop 377->406, stores 251->82; babel 5 pop 448->348 (80 deaths of sickness in years 7-8), stores 203->96.
## Travellers starved (fixed here, in lane life's files)
Traders left with four kinds of goods in hand and no hand free for food, then looked for food where they stood until they died (babel 5: 7 dead by day 30). `missions.ts`: food before goods, a meal at the host's store; `decide.ts`: who is starved out walks on. Starvation deaths: babel 3 (10 years) 12 -> 0, babel 5 (8 years) 17 -> 0. tests/town-road.test.ts.
Ways keep their edges out of lakes (202 -> 14 of about 4,900 samples), a main way that gives out at the wall gets a gate, no lone wall block between two waters.
## Second round
Draw calls: nothing was added. Both trees, same babel view, 64 frames after the cut: 385 before, 378 now. 207 was counted while the land was still loading. Most are land: about 119 shadow, 73 picture, 50 water (one call per page of 16 patches), then trees 69; buildings 7.
Walking: `townwalk.ts` posts every 6 m and a table of the next post, kept until the lines of the plan change. Choosing the next leg, 360 people, less what it costs without the ways: 33 -> 19 us a tick, 2.0 % -> about 1.1 %. Same walk after a save.
Thirst: a band without a boat, its chosen place beyond a lake, swam at it. `decide.ts` planFollow waits on the bank, `settlement.ts` bandStep gives the place up (tests/town-band.test.ts). An old fault, not the plan's. babel 3, ten years: 0 dead of thirst, 0 starved.
Vein: 24 more worlds (seeds 18-41): mined in 16 before, 16 now: chance.
Paving: `roads.ts` bed of earth in the dirt mesh, stones thinning out over it; flags (fieldstone picture) on late squares, setts (ashlar picture) in late lanes; soil and gravel pictures on earth ways; every end fades.
Dusk: a world bounded by belief refuses `time.set-hour` until 30 follow, without a word, so camera `hour` does nothing. In shots put `{"k":"meta.reach","bound":false}` first.
Ruler (tests/spells-use): still fails, see the hand-back. Walking is not the cause.
Pictures (_shots/): tL-med-60, tL-med-25, tL-med-dusk-60, tL-young-45, tL-young-14, tJ-late-day-60, tJ-late-25.
## Shared files touched
people/missions.ts and decide.ts (travellers' food), god/materials.ts veinSpotNear (a coarse cell with a house is not full), god/disasters.ts, people/tasks.ts, settlement.ts, spawn.ts, state.ts, snapshot.ts, types.ts, vegetation.ts, groundcover.ts, gen/buildinggen.ts, scans.ts, scanwall.ts (comment), buildingmat.ts, credits.ts.
Tests with changed values: sim-minor P22 (four days, 0.4), living-integration vein (seed 14 -> 9), sim-punch P04 (docks only at real water).
## Cost
Walking the ways: see Second round.
