# Marund v5a asset audit (2026-12-18, build b11)

Release candidate: build/marund/marund_2k.glb (2,134,108 B), build/marund/marund_4k.glb (6,120,456 B). Catalog height 2.25, scale 1 (local test tag mb3).

## Spend
Meshy 61 credits (multi3d 35, remesh 5, rigcheck 1, rig 5, maul i23d 15). xAI about $0.39 (front x2, back, right edits).

## Geometry / format (verified)
- raw: 11,019 tris, 0 degenerate / duplicate / non-manifold, max 4 influences, 55 bones, height 2.25 m
- 2k (LOD_R 0.92): 10,136 tris, 66 open edges (0.46 m total), 1 non-manifold edge, 20 shells; gltf-transform validate: 0 errors, 1 warning NODE_SKINNED_MESH_NON_ROOT (same as pilot)
- textures 2048 (2k) / 4096 (4k), grade off

## Animation (verified by measurement)
- weapon clearance >= 3.19 cm and 0 vertices inside the body in every clip (cast_a1 3.19, attack2 3.27, attack1 3.34; idle/run/walk 16 cm)
- strike timing within one frame at 30 fps: attack1 0, attack2 0, Q 0, W -21 ms, E +21 ms, R 0
- run: measured ref 3.43 vs catalog 3.35 (plays at 0.977x), foot slide 2.2 / 1.1 cm per step; walk 1.3 / 1.6 cm
- smoothness (jerk rms, lower is better) new vs old: idle 20.7 vs 332, run 6893 vs 19726, walk 2358 vs 6112, idle->run 8051 vs 17604
- grip: Middle and Pinky closed on the shaft (gaps 0.2 / 0.1 cm), thumb wraps; maul length 1.45 m

## Owner hand / limb check (looked at every image)
Sheets: shots/marund_owner_check_0..2.jpg (idle, run x2, attack1 x2, attack2 x2, Q, W x2, E x2, R, leap x2, death x2, victory;
front / side / back at 52 deg + right and left hand close-ups), shots/marund_owner_check_death_0.jpg (new death).
- Right hand closes around the maul shaft in every clip; maul is in the right hand, head block the right way up, strike face leading.
- Left hand: open or loosely curled, attached, facing the right way in all clips.
- Feet, head (dome helmet), beard, apron all attached; nothing floating, twisted or mirrored.
- Fixed in this pass: b9 attack1 windup put the longer maul through the dome (136 verts) -> swings now go out to the right first (b10);
  b10 death left the maul standing upright out of the corpse -> authored death drops it flat beside him (b11, clearance 4.3 cm).

## In game (Edge, High)
shots/ingame_marund_old_mb3.png and _zoom.png (top old, bottom new): idle, run, attack, Q/W/E/R.

## Open / for the owner to judge
- Meshy rigged only thumb, middle and pinky (3-finger hands); the grip reads as a fist at game distance, close up the hand has 3 fingers.
- Run left-foot slide earlier measured 3.1 cm at b8 (limit 3 cm); b11 measures 2.2 cm -> now inside the limit.
- accent (jade windows) has no emissive, same as Sukri.
- attack1 tip speed 37 m/s with a hard stop at impact (heavy smash by design).
