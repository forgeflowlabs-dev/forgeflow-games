# AUDIT lane world — notes (art direction)
Shots: _harness/scratch/audit/world/{A,B}.json -> _shots/wA-*, wB-*, wC-* (HEAD 6a784da2, port 5223)
- Town layout: src/sim/people/buildings.ts findSite: golden-angle spiral (a = i*GOLDEN, r = 3+0.5fp+4.2*sqrt(i+1)), every door
  faces the centre point (facing(out, st.pos)). No street / plot / square concept. Seen wA-town50: cubes at random angles on lawn.
- Walls: one segment at a time at angle seg*(2pi/14) on a ring: r18w-22/-24 show lone crenellated wall blocks standing in the woods.
- Walk: legs are driven by wall time (renderer time -> uAnimTime), cadence 0.95 Hz fixed; stance sweep 0.758 m => 1.44 m/s, the
  sim walks 2 m/s at 1x (BASE_WALK 2 m/tick, 1 tick/s): 28 % slide at 1x, at 10x 20 m/s with the same legs. Paused: legs go on.
- Night (Mac r18w-22..24): only windows glow; no light on ground/walls from lamps; ziggurat reads untextured pale blue.
- town.ts probe (babel 307987276, day 0): all 4 towns = the SAME 43 buildings (16 houses, 10 wall pieces, temple, library, tower,
  mine...), 38-42 of 43 doors point at the centre point, road field 0.00 at every building; footprints cover ~1 % of the 200-300 m
  circle (walls and mine far out). At 15 h 27 of 91 people have the hoe swing (dig), 16 the hammer (work). Walk 1.63-3.03 m/s, median 2.0.
- One 'dig' hoe swing = forage, dig, farm, quarry, mine, cut ice (tasks.ts:41-43); one 'work' hammering = craft, cook, HEAL,
  trade, tend fire, chore, repair (tasks.ts:46,61,64,65) and crowds.ts:241 gives 60 % of them a hammer: a healer hammers the sick.
- Default new game (barren opening), UI lane shots a11/a12/b00 (888x500 medium): people not visible, brown blur, hexagonal pond.
- public/thumbnail.png: late-era town, spiral layout, box with exposed plinth on the hill (x 435,y 80).
- B shots (lookdev seed 20260, medium 888x500): BUG horizontal seam across the sky in wB-sunset-coast.png at y=247 (x=60: (183,156,125) -> (141,110,84)
  in 1 px), above the real sea horizon at y=325; also faint in wB-forest-in, wB-coast-low. clouds.ts:869 `sg = raySphere(o,d,uRg-2)` = the cloud ray
  stops at the DATUM sphere, while on a dry world land and sea lie below the datum -> all clouds cut off along a level line.
- wB-real-miracles.png: lakes as a parallelogram and a pointed shard; the green around the town has a hexagon outline; ward dome ok.
- wB-river.png: river = thin white line in a knife-cut V valley. wB-forest-in/200 = bare blurry brown hills, no tree (forest POI has no trees).
- wB-real-tornado.png: thin transparent funnel, flat disc of dark blades under the cloud, rain = cream-coloured pillars.
- wB-herd.png: bison ok in silhouette, no eyes/hair detail, legs thin, feet hover? on snow.
