# LANE life: the life that is simulated must be seen (report, kept current)
State: in work. Scratch: `_harness/scratch/stage1/life/`. Port 5235.

## 1. Battles — code in, proof running
Was: a whole battle in ONE tick, 0 minutes of fighting to see, the defenders went on crafting (audit people.md; seed 3: 10 dead in a tick).
Now: `src/sim/people/battle.ts` (new): face, clash in pairs, rout, sack. Same strength, fortune and share rules (moved from war.ts).
