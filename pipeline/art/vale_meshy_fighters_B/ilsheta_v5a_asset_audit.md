# Ilsheta v5a asset audit (2026-12-18, build b9)

Release candidate: build/ilsheta/ilsheta_2k.glb (1,511,140 B), build/ilsheta/ilsheta_4k.glb (3,801,232 B).
Model top (glass chimney) 1.90 m; proposed catalog height 1.90, scale 1.08 (old in game: 1.72 x 1.19 = 2.05) - local test tag ib.

## Spend
Meshy 61 credits (multi3d 35, remesh 5, rigcheck 1, rig 5, pole i23d 15). xAI $0.32 (concept 0.04, front, pole, back, right edits 0.07 each).

## Geometry / format (verified)
- raw: 11,051 tris, 0 degenerate / duplicate, 9 non-manifold edges (pole prop surface), max 4 influences, 74 bones, 5-finger hands
- 2k (LOD_R 0.92): 10,164 tris, 108 open edges (1.8 m), 14 non-manifold edges, 12 shells; gltf-transform validate: 0 errors, 1 warning NODE_SKINNED_MESH_NON_ROOT (same as pilot)
- sockets: x_lamp (lantern, on the hand), x_chimney_top (top of the glass chimney, on the head); crit clip added

## Animation (verified by measurement)
- weapon clearance >= 3.0 cm, 0 body vertices inside the pole in every clip (death 3.04, idle 3.53, cast_ult 3.90, attack2 4.27)
- strike timing within one frame: attack1 0, attack2 0, crit 0, Q +21 ms (= 1 frame), W 0, E 0 (instant), R +4 ms
- run: measured ref 3.42 vs catalog 3.35 (plays 0.98x), foot slide 1.4 / 2.5 cm per step; walk 1.3 / 1.3 cm
- smoothness (jerk rms) new vs old: idle 23.6 vs 333, run 6853 vs 14170, walk 2350 vs 5419, idle->run 8113 vs 13645
- grip: Index / Middle / Ring / Pinky on the shaft (0.02-0.22 cm), thumb 0.09 cm (closed by a new base swing), pole 10.5 deg off vertical at carry, rest clearance 4.4 cm

## Faults found and fixed in this pass
- pole through the coat at rest (38.5 deg tilt, build hung in the body guard): wrist allowance 32 -> 60 deg for Ilsheta (tools_m/bl_prop_v5.py)
- thumb 2.6 cm off the shaft: flexion only slid it along the shaft; new "thumb_oppose" swing at the thumb base (bl_prop_v5.py)
- black flecks on right fingers and sleeve: some body faces are wound inward and baked black AO; two-sided AO bake (tools_m/bl_orm.py, on for Ilsheta)
- attack2 one-frame pole flip (44 m/s): IK elbow-branch flip at the windup; windup keys moved (b8/b9). Also fixed a real hemisphere bug in bl_build _despike (slerp across q / -q)
- cast_ult 1.49 cm from the hood and 36 ms early: keys moved (b3/b4)

## Owner hand / limb check (looked at every image)
Sheets: shots/ilsheta_owner_check_0..2.jpg (idle, run x2, attack1 x2, attack2 x2, crit x2, Q, W, E, R x2, death x2, victory, taunt;
front / side / back at 52 deg + right and left hand close-ups).
- Right hand holds the pole in every clip, thumb closed, lantern hangs outward from the bracket, pole the right way up.
- Left hand open and attached in all clips; free-hand throws (Q, E) and the raised hand (R) face the right way.
- Head, hood, glass chimney, feet, coat attached; nothing floating, twisted or mirrored. Death: pole falls with her.

## Open / for the owner to judge
- small dark marks remain on the INSIDE of the right cuff in some poses (close-up only; not visible at game camera)
- Meshy's fingers have pointed tips (model shape), visible only close up
- size: catalog scale 1.08 proposed to match the old figure's height in game
