# LANE town: towns look like places people made (report, kept current; diff base af69910f)
## 1. Wall: one closed ring with gates — sim done
Was: each piece 14 m further out than the last. Now `src/sim/people/townwall.ts` (ring = hull of the core + 9 m, gates where ways leave, equal pieces, water alone leaves a gap),
`buildings.ts` raiseWall (order, strays taken down and rebuilt, second ring, stakes into stone), `BuildingFlag.gate`. Villages (not towns) still get no wall from a scenario.
## 2. Streets — sim done
`src/sim/people/townplan.ts`: open place, main ways over the real ground, lanes, plots; saved as the optional field `Settlement.plan`; five styles. `buildings.ts` planSite.
Proof 1+2: tests/town-plan.test.ts (5).
## Meteor (tests/living-relationship)
37 buildings was WRONG: my change gave a 30-person village a stone wall. Mended (19 again). In the base tree only ONE granary fell, at damage exactly 1.00. `god/disasters.ts` AIRBURST_HARM core/coreWreck: buildings right under the burst fall.
## 3. Ways — built, pictures pending
`render/life/townways.ts` (town chains, joined to the roads between towns), `roads.ts` (open place as a disc, width and darkness by wear), sim `wearWays`; people: `sim/people/townwalk.ts` (next corner along ways, through gates, round walls; hook in life's `tasks.ts` nextSegment).
## 4. Clean ways and yards, piers at real water — built, pictures pending
`render/life/townground.ts` (used by groundcover.ts and fps-land's vegetation.ts), `buildings.ts` realWater / docks.
## 5. The hoard — built, AFTER runs pending
`sim/people/plenty.ts`. BEFORE, year 10: neighbours 1 pop 114, 32 homes, 274 stores, clay; opening 20260 pop 30, 7 homes, 53 stores, clay.
## 6. Houses — built, pictures pending
stone foot instead of the grey box (`gen/buildinggen.ts` plinth, lane surfaces' file), sizes 0.86-1.16 between neighbours.
## 7. Village things — built, pictures pending
`_harness/village-things.mjs` + `-sheet.py` -> `render/life/things/village.mesh` (461 kB) and `render/gen/scans/things.scan` (3.33 MB; 22 MB on the card). Near <=1,500, far <=250 triangles. Drawn from the BUILDING batches with a surface code of their own (60): no new draw call, material or shadow pass. `render/life/things.ts` thingsOf: what stands where by work and era. tests/town-things.test.ts.
Shared files: scans.ts (+1 group), buildingmat.ts, credits.ts (one entry, one corrected sentence). The pier model is in the pack but not placed.
Origin signs noted in record.json: barrel and well carry "SM_" names of a game engine (only a naming habit, or a sign of a re-upload): the lead should decide.
