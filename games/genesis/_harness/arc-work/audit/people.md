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
- LONG RUN opening (default new world) 20260, 3000x, 50 y in 569 s: pop 30 -> 25 (y6) -> 37 (y22) -> 55 (y50); 3 towns of 12-26; clay y5, bronze y21,
  second town y24, 50 people y31, iron y49; deaths 51 events; no war, no battle; 11 animal kinds died out; 104 standing stores (57 granaries,
  47 pits) for 55 people in 17 homes; food 0.4-2.1 days a head, tools + tablets + coin 46-105 a head. Chronicle 10.8/y.
- LONG RUN neighbours 1, 12.9 y: 80 -> 116 -> 104; famine -> secession -> war -> 4 battles, 11 dead -> tribute (y12): the best story seen.
  238 store pits standing + 104 ruined for 104 people. Food 0 days in the capital, 4 831 other units in store.
- ECONOMY ROOT: planJobs (settlement.ts ~905) adds building / metal / glass crafts unconditionally and 8 % "practice" an hour per known craft.
- opening seed 1, 40.4 y: 30 -> 57 (y20) -> 45 (y24) -> 64; 3 towns 18-28; bronze y21; 0 wars; 15 kinds extinct; 163 stores standing vs 22 homes.
- neighbours 2, 14.4 y: 80 -> 115; 4 towns; 157 stores vs 26 homes; no war. Stores / homes: babel 188 / 117, neighbours 1 255 / 33, opening 20260 104 / 17.
- KIND PLAY (kind.ts, 18 kindnesses in 6 days): all hearts "quiet" until day 4+ (faith 0.86, trust 0.91 at day 2), then 93 % devoted; in the 3 h after
  the next food rain 2.7 of 43 / 6.6 of 99 have their arms up, praying 0.7-1.7 %.
- CHRONICLE: prayers 25-31 % of lines; opening 20260: 45 town-years "prayed for food, and nothing came", in 40 the same town also danced a harvest
  feast; discoveries: 72 of 94 / 80 of 119 use the 4 stock sentences; "golden age" of a 30-person camp in year 2.
- SPIKES (late babel save, 1x): p50 2.0, p99 47 ms, worst 134 ms CPU a tick; the hour tick :01 costs 50 ms.
