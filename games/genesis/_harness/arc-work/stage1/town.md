# LANE town: towns look like places people made (report; diff base af69910f)
## Done
1. **Wall**: `src/sim/people/townwall.ts` one ring, gates where ways leave, water alone leaves a gap; `buildings.ts` raiseWall; `BuildingFlag.gate`.
2. **Streets**: `townplan.ts` open place, main ways, lanes, plots; optional saved field `Settlement.plan`; `townview.ts` sends it to the picture.
3. **Ways seen and walked**: `render/life/townways.ts` + `roads.ts` (trodden earth; photographed cobbles for classical to gunpowder; slabs on every later open place; no centre line on lanes; no lane on a lake's bed), sim `townwalk.ts` (hook in `tasks.ts` townLeg).
4. **Clean ways, piers at real water**: `townground.ts` (used by groundcover.ts, vegetation.ts), `buildings.ts` realWater.
5. **Hoard**: `plenty.ts` (stores follow need; old ones taken apart one at a time).
6. **Houses**: stone foot, sizes 0.86-1.16; earth bank of a round hut lies round its wall, in the colours of the ground.
7. **Village things**: 20 CC BY 4.0 pieces, `_harness/village-things.mjs` + `-sheet.py` -> `render/life/things/village.mesh` (399 kB), `render/gen/scans/things.scan` (2.83 MB, about 22 MB on the card). Near <= 1,500, far <= 250 triangles, inside the building batches (surface code 60): no new draw call. No piece with an "SM_" name; well and piers are ours.
Meteor: `god/disasters.ts` AIRBURST_HARM: buildings right under the burst fall.
## Ten-year runs, year 10 before -> after
neighbours 1: pop 114->115, food 3.9->4.9, stores 274->46, works 11->14, ruins 102->2, ideas 49->59, clay era year 8->5.7.
opening 20260: pop 30->43, stores 53->10, homes 7->11, ideas 38->49, sickness deaths 11->0.
babel 3: pop 453->470, stores 165->78, ruins 167->29. Year 8: babel 4 pop 377->406, stores 251->82; babel 5 pop 448->348 (80 deaths of sickness in years 7-8), stores 203->96.
## Found, not this lane's
Traders starve on the road: `missions.ts` LAND_REACH 3200 -> 9000 m (lane life) sends people days out; when their food is gone they look for food where they stand for 5-8 days until dead (babel 5: 7 dead by day 30; before, no such journeys). `_harness` trace: food 0, task forage, mission trade, 1-2.6 km from home with full stores there.
## Shared files touched
god/materials.ts veinSpotNear (a coarse cell with a house is not full), god/disasters.ts, people/tasks.ts, settlement.ts, spawn.ts, state.ts, snapshot.ts, types.ts, vegetation.ts, groundcover.ts, gen/buildinggen.ts, scans.ts, scanwall.ts (comment), buildingmat.ts, credits.ts.
Tests with changed values: sim-minor P22 (four days, 0.4), living-integration vein (seed 14 -> 9), sim-punch P04 (docks only at real water).
## Cost
townLeg about 3.5 % of a tick at play speed with 360 townspeople (rule: 1 %); off at speeds that batch legs.
