# LANE town: towns look like places people made (report, kept current; diff base af69910f)
## 1. Wall: one closed ring with gates — sim done
Was: each piece 14 m further out than the last. Now `src/sim/people/townwall.ts` (ring = hull of the core + 9 m, gates where ways leave, equal pieces, water alone leaves a gap),
`buildings.ts` raiseWall (order, strays taken down and rebuilt, second ring, stakes into stone), `BuildingFlag.gate`. Villages (not towns) still get no wall from a scenario.
## 2. Streets — sim done
`src/sim/people/townplan.ts`: open place, main ways over the real ground, lanes, plots; saved as the optional field `Settlement.plan`; five styles. `buildings.ts` planSite.
Proof 1+2: tests/town-plan.test.ts (5).
## Meteor (tests/living-relationship)
37 buildings was WRONG: my change gave a 30-person village a stone wall. Mended (19 again). In the base tree only ONE granary fell, at damage exactly 1.00. `god/disasters.ts` AIRBURST_HARM core/coreWreck: buildings right under the burst fall.
