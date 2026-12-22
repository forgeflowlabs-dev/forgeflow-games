# AUDIT lane world — notes (art direction)
Shots: _harness/scratch/audit/world/{A,B}.json -> _shots/wA-*, wB-*, wC-* (HEAD 6a784da2, port 5223)
- Town layout: src/sim/people/buildings.ts findSite: golden-angle spiral (a = i*GOLDEN, r = 3+0.5fp+4.2*sqrt(i+1)), every door
  faces the centre point (facing(out, st.pos)). No street / plot / square concept. Seen wA-town50: cubes at random angles on lawn.
- Walls: one segment at a time at angle seg*(2pi/14) on a ring: r18w-22/-24 show lone crenellated wall blocks standing in the woods.
- Walk: legs are driven by wall time (renderer time -> uAnimTime), cadence 0.95 Hz fixed; stance sweep 0.758 m => 1.44 m/s, the
  sim walks 2 m/s at 1x (BASE_WALK 2 m/tick, 1 tick/s): 28 % slide at 1x, at 10x 20 m/s with the same legs. Paused: legs go on.
- Night (Mac r18w-22..24): only windows glow; no light on ground/walls from lamps; ziggurat reads untextured pale blue.
