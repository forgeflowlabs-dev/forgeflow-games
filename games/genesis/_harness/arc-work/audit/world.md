# AUDIT lane world — notes (art direction)
Shots: _harness/scratch/audit/world/{A,B}.json -> _shots/wA-*, wB-*, wC-* (HEAD 6a784da2, port 5223)
- Town layout: src/sim/people/buildings.ts findSite: golden-angle spiral (a = i*GOLDEN, r = 3+0.5fp+4.2*sqrt(i+1)), every door
  faces the centre point (facing(out, st.pos)). No street / plot / square concept. Seen wA-town50: cubes at random angles on lawn.
- Walls: one segment at a time at angle seg*(2pi/14) on a ring: r18w-22/-24 show lone crenellated wall blocks standing in the woods.
- Walk: legs are driven by wall time (renderer time -> uAnimTime), cadence 0.95 Hz fixed; stance sweep 0.758 m => 1.44 m/s, the
  sim walks 2 m/s at 1x (BASE_WALK 2 m/tick, 1 tick/s): 28 % slide at 1x, at 10x 20 m/s with the same legs. (Paused: see CORRECTION below.)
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
- TREES look shredded in town views: vegetation.ts vOccK (god-view occluder fade) discards 25 cm cells of foliage of trees between the
  camera and its subject; partly faded trees stay as detached floating leaf chips (wC-city-60.png; Mac Ultra r18w-22.jpg = bare trunks + chips).
- wC-city-60.png: late-era town (system 20260, planet 2, pop 120, era 9) = adobe cubes + factory + lighthouse + cooling tower; a stone pier and
  a sailing boat lie on a lawn: dock2.ts: the dock's neighbour cells hold 0.38 and 0.48 m of water on a 4 m/cell slope (a brook).
- Own caution: B shots after a cut used 2 frames: trees and terrain LOD not landed -> do not use them as proof for trees/ground/lake outlines.
- wC-city-250.png: patchwork of fields with hedges = the best mid-height picture; no road reaches the town.
- Sky seam is general: also wB-real-tsunami.png y=234 (step 5-7 levels, wet world), wB-town-dusk.png y~100; strongest at sunset (45 levels).
- Lone wall pieces: 5 of them stand 100+ m out on the plain in wC-rust-town.png; 3-4 in r18w-22/23/24 (Mac).
- wC-city-street.png / wB-real-touch-village.png: street level is the best view of the game (people, clothes, wood behind), but ferns as tall
  as a man and grass tufts grow in the "street"; groundcover.ts reads only `road` (>0.5 = bare), never the buildings.
- wB-real-tornado: rain shafts (vfx.ts:529, meant "soft grey curtains") draw as cream pillars in front of the funnel.
- wB-real-lightning-storm: moody; bolts start in mid-air (y=295, 310) with no cloud contact; ground stays pure black under the flash.
- wB-town-dusk: ground 0.2/255 (black) at 18:36 while walls are orange and sky is 97/255.
- BUG (measured, 4 of 4 babel towns, day 0): the town wall is a SPIRAL, not a ring: distances of the 10 pieces from the centre are
  110,124,138,152,166,180,194,208,222,236 m (+14 m each). buildings.ts:306-307 coreR = farthest building INCLUDING the walls already
  placed, :316 r = coreR + 6 + footprint(4), next piece therefore +14 m. Explains the lone crenellated blocks 100-300 m out.
- CORRECTION (tested: wD-walkpause-a/b.png 12 s apart, the walker does not move): the legs do NOT run in pause. life.ts:200-208 gives people
  and animals a sim-paced clock: frozen in pause, real pace at 1x, capped at real pace above 1x. Foot slide therefore: ~28 % at 1x
  (legs carry 1.44 m/s, bodies walk 2.0), and at 2x-10x the body moves 4-20 m/s on a walk cycle for 1.44 m/s.
- CORRECTION, sky seam ROOT CAUSE FOUND: atmosphere.ts:469 (forest air): `tLayer = muV > 0.02 ? max(0, 18 - camHeight)/muV : 1e9`. Camera higher
  than 18 m near a wood: above elevation 1.15 deg the haze path is 0 m, below it 260 m -> a level line. Predicted y=248.8 (fov 55, pitch 1),
  measured 247 (wB-sunset-coast, wD-sunset). NOT the datum sphere.
- wD-town25.png: a piece of palm trunk hangs in the air in the middle of the village (occluder fade ate crown and foot); one person is sunk
  to the chest (547,358) and one to the hips (775,483), wD-person3 has no legs: people below the drawn ground (LOD lag? see F shots).
- wD-person3: "dig" = both arms overhead with nothing in the hands while a basket floats at the belly (crowds.ts:236 the carried item wins over the tool).
- wD-forest-in.png, wD-sunset.png: the two best pictures of my set. wD-forest-200: palms like a plantation on bare brown soil.
- wD-coast-330: crowns without trunks float over the sandbar (x 150-760 of the crop); island outline is straight segments after 14 frames.
- FLOATING LOGS, cause exact: vegetation.ts:565 dissolves a tree between camera and subject in cells floor(vLocalP*4+0.21), but vLocalP is in the
  tree's UNIT-HEIGHT frame (treegen.ts:58), so a cell is 1/4 of the tree (3 m on a 12 m palm), not the "~25 cm" of the comment (:554).
  Seen in wD-town25, wD-town-dusk (log + loose fronds at 330-560,60-290), wC-city-60, Mac r18w-22. vOccK is a static ramp (0..1 by position),
  so a half-dissolved tree stays so as long as the camera stands still.
- wD-river.png: good water (caustics, soft reflection), but the bank is a ruler-straight line ~60 m long, no reeds, stones or foam.
- wD-town-dusk.png: the best town picture (long orange light, windows lit). (The black ground of wB-town-dusk was my 2-frame artefact: not a finding.)
- wD-town-night.png: the hearth fire (632,262) casts no light on lawn or walls (ground 25 px below 35/30/36, lawn 15/29/17; window ground 10/22/8).
  nightlights.ts update(): the pool (Medium 4, High 8, Ultra 12) goes to the sources nearest the CAMERA, a 2.2 cd window counts like a 16 cd hearth.
- wE-city-60.png (14 frames): pier + boat on the lawn again, so no loading artefact; no path anywhere in an era-9 town of 120 people.
- wE-verdance.png: planets fine from orbit; the flat grey ring of wC-verdance/cinder was my 2-frame artefact.
