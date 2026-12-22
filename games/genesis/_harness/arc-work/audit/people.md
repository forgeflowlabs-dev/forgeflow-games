# AUDIT lane people — notes (AI and simulation, 2026-12-22, HEAD 6a784da2)
Probes: _harness/scratch/audit/people/*.ts, output in its out/. Machine loaded (load 16-19): CPU ms are upper bounds.
- BATTLE (battle.ts pair, seeds 3/5/7): whole fight in one tick at arrival (war.ts:630 battle, casualties 692); 10 / 5 / 7 dead in one
  tick; agent-minutes in fight pose 0 / 150 / 0; defenders go on crafting, playing, building before and after.
- WAR/CONTACT RANGE (dist.ts): R = 3000 m. babel seeds 1-4 nearest towns 4147 / 2911 / 2538 / 3785 m, neighbours 2942 / 7509 / 6543 / 4859 m;
  war target limit 2400 m (war.ts:543), land route limit 3200 m of path (missions.ts:118): no land route in any of 8 worlds.
  settlement.start-war accepted, then no march in 7.7 days.
- DEATH: die() frees the slot at once; AnimState.dead (types.ts:255) used nowhere in src/sim; no grave building.
- KINDNESS (act.ts, sign.ts; neighbours 1, babel 3): gift 30 bread, food rain, wood, rainbow omen = the SAME task shares as no act for 8 h;
  heal and bless only shift play/sleep; signs sent to the renderer 0.00 % posed. Lightning: flee 64 %, storm: shelter 76-95 %.
- HOARD (hoard.ts neighbours 1, L1): y 1.67: 47 people, 643 wood, 309 sticks, 295 flint, 43 store pits, 11 huts, no hearth.
  planWants (settlement.ts:931) never drops wood/stone/reeds/fiber to 0; planConstruction adds a store when > 75 % full, no cap.
- TRAITS (traits.ts babel 3, 280 adults): top vs bottom third differ by 1-5 points of daylight; aggression none.
- SPACE (space.ts twoworlds-late 1): programme day 0.3, launch day 2.6, contact day 8.1, unattended. Works.
- PROFILE (prof.ts, 600 people, 10 towns): L0 5.2-5.6 ms CPU/tick (178-193 ticks/CPU-s): hydrology 23-28 %, climate 17-19 %, people 33 % incl.
  L1 6.8 ms on the same window (hydrology 51 %: a sea awake); quiet world L0 2.2, L1 1.6-1.8, L2 0.7-1.1. Worst tick 360-840 ms.
- PRAYER HIDDEN (prayhid.ts, 1 day): 57 % (babel 3), 100 % (neighbours 1), 94 % (shore 5) of prayer is done at the centre point of a house, outside
  flag set, drawn inside the walls; piles of 9-36 people on ONE point (stack.ts). Cause: goal null = where the body woke
  (relationship.ts:432 matins, decide.ts:1238 planPray, planDrink 480/485). STATUS fix r4 counted this prayer as the 2 % target met.
- WALK THROUGH HOUSES (clip.ts, through.ts): paths are cell to cell, straight lines inside a town; no door point anywhere in src/sim/people.
- TOWN FULLNESS (crowd.ts): babel 90-person towns: 54-58 people outdoors within 60 m by day, 4-6 at night: good.
- CPU here: opening world 2.3 ms CPU/tick even at 3000x; 50 years = 864 000 ticks: not reachable in this session.
- LONG RUN babel 3, 3000x, 14.4 y: pop 360ish -> 451 (y9) -> 371; towns 4 -> 12; deaths 225: sickness 121, old age 47, childhood fever 34, starvation 13,
  war 3; ONE raid, no war; no new era, 1 discovery; 188 granaries standing + 123 ruined for 371 people; chronicle 935 = 65/y, 219 distinct
  lines, prayers asked / lapsed / deaf 31 %. "kept beeses". CPU 42-91 s a year = 190-410 ticks/CPU-s at "3000x".
- WATER (late.ts, that save, 1x day): 5.2 % of people over 0.6 m deep without a boat, 4.1 % over their heads: a band camping under water.
