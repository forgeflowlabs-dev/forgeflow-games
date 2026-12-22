# Audit lane: powers / core loop (G)
Probes: _harness/scratch/audit/powers/{powers,free,free2,play}.ts (n=20 worlds, bound for play).
- free text: 60 + 50 sentences on twoTowns. "make it rain on the town/village" FOUNDS A TOWN (freeform.ts:3353); "heal the sick in Aru" gives them wasting-cough (freeform.ts:2556); "make/create X" invents junk materials.
- terrain.crater (tier 0, 5 worship) kills 30/30 of a town at default wrath (not in WRATHFUL, wrath.ts:126).
- opening ends with "Leave them. Come back in a hundred years." -> 1000x.
- powers.ts: all 229 cast once on Aru/Lune (n=20): results q1-q3.jsonl. world.erase on a home world whose only other body is its own moon: throws at god/worlds.ts:277, everyone dead, 0 worlds alive, toast "Cannot read properties of undefined". freeze-disaster on a tornado over a town: 12-19 dead (tornado alone: 0).
- default wrath 0.3, 3 towns of 30: crater ($5, tier 0) 30/30/30 dead; life.kill ($50) 30/30/30; firestorm ($100) 29/0/0; meteor 7/8/5; quake 0/0/0; lightning (free) 3/0/2.
- CRITICAL: opening whisper "give them fire" = idea.teach x2 (ui/opening.ts:693); in a bound (default) new game both are refused at Unknown ("Teach needs 60 worship ... 40 is gathered"), the whisper still says "They know of fire now." Probe fire.ts, n=32: bound seed 20260 no hearth in 16 Cinder days, seed 1 11.2 d; unbound 2.0 / 1.2 d. opening tests run unbound.
- Economy (shore seed 1, 45 days, play.ts): `once` (4 gifts + 4 rains on day 1, all free, then absent) Known on day 20.75, pool 401 = cap; kind (94 acts, 1600 spent) day 21.75; harsh (45 acts) day 26.75. Same natural disasters. Doing nothing is the fastest road.
- barren once: Known day 23.5; babel once: Known day 15.75, tower card day 11.75.
