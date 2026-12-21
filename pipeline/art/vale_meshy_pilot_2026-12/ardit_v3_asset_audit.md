# Ardit v3 - formal asset audit (2026-12-16)

File audited: `build/ardit/ardit.glb` (705,704 bytes; it ships to the local test copy as `live/site/catalog/assets/77af3f93bb31-ardit.glb`).
Uncompressed source: `build/ardit/ardit_raw.glb`. Old live model for comparison: `build/_old/ardit.glb`.

How the numbers were made (each tool's output is saved next to the GLB):
- `tools/asset_audit.py`: geometry, skinning and texture numbers -> `build/ardit/asset_audit_raw.json`.
- `tools/audit_run.py` + `model_audit.html` (three.js as the game loads it): idle box, materials, clip ground contact -> `build/_audit_ardit_v3b.json`.
- `tools/v3_weapons.measure`: penetration, clearance and jitter per clip -> `build/ardit/v3_checks.json`.
- `tools/_smooth_run.py`: smoothness -> `build/_smooth_after.json`.
- `tools/timing_table.py`: strike timing -> `build/ardit/timing_table.json`.
- `gltf-transform validate` (bundles the KhronosGroup glTF-Validator) -> `build/ardit/validate_*.txt`.
- `gltf-transform inspect` -> `build/ardit/inspect_ardit.md`.
- In-game shots at the game camera -> `shots/CMP_ardit_v3b_old_vs_new.jpg`, `shots/_v3b_grey.png`, `shots/_v3b_thumb48.png`.

Status key: PASS; FIXED (it was ours and is fixed in the generator); OPEN (ours, not yet fixed); OWNER (the owner's call); INFO.

## Validation (verbatim)

The KhronosGroup glTF-Validator, run through `gltf-transform validate`.

**Final `ardit.glb`:**
- ERROR: "No errors found."
- WARNING `NODE_SKINNED_MESH_NON_ROOT` (/nodes/76): "Node with a skinned mesh is not root. Parent transforms will not affect a skinned mesh."
- INFO `UNSUPPORTED_EXTENSION` (/extensionsUsed/0): "Cannot validate an extension as it is not supported by the validator: 'EXT_meshopt_compression'."
- HINT: "No hints found."

**Raw `ardit_raw.glb`:**
- No errors.
- The same `NODE_SKINNED_MESH_NON_ROOT` warning.
- INFO `UNUSED_OBJECT`, /meshes/0/primitives/1/attributes/TEXCOORD_0: "This object may be unused." This is the untextured accent primitive. The optimiser drops it in the final file.

**Old live `ardit.glb`, for reference:**
- No errors.
- 2 × `NODE_SKINNED_MESH_NON_ROOT`.
- 1 × `MESH_PRIMITIVE_GENERATED_TANGENT_SPACE`.

Verdict: PASS. The one warning is the same kind the live model already has and is harmless in three.js, because the skinned mesh and armature share an identity parent.

## Textures

| Check | Result | Number | Status |
|---|---|---|---|
| Resolution / format | one base-colour sheet, WebP | 1024×1024, 173.6 KB (5.59 MB VRAM incl. mips) | PASS (brief: one 1024 sheet) |
| Power of two | yes | 1024² | PASS |
| Mipmaps / filtering | sampler min LINEAR_MIPMAP_LINEAR, mag LINEAR, wrap REPEAT | same as old | PASS (anisotropy is set by the game renderer, not the file) |
| Colour space | base colour sRGB (three.js `mapCS: srgb`) | - | PASS |
| UV range | all UVs inside 0-1 | 0 of 11,555 out of range | PASS |
| UV seams / texel density | Meshy auto-unwrap; no seam visible in game-camera shots | close-ups only at the game camera, no checker render | INFO (not checker-tested) |
| Baked lighting in albedo | the albedo is flattened and recoloured by our pipeline | mean value 0.669, saturation 0.643 (Meshy source 0.602 / 0.409) | PASS |
| Normal map | none (old had one) | - | INFO: at a 31 m / 26° camera the normal map is not readable; it saves 1 texture |
| Roughness / metalness | constant: body rough 1.0, metal 0; accent rough 0.25 | same values as the old body | PASS |
| Emissive / accent | the GLB accent emissive is #000000, but the game overrides it at runtime | `actors.ts` `setAccentColor`: `m.emissive.copy(c)`, `emissiveIntensity = glow` | PASS (not a defect: the game drives the accent glow) |
| Alpha mode | OPAQUE on both materials | - | PASS |
| Double-sided | both materials double-sided | - | INFO (same as old; it hides Meshy back-face holes at a small cost) |

## Geometry

| Check | Result | Number | Status |
|---|---|---|---|
| Triangles | 10,503 after the adopted LOD (full mesh was 15,566) | old 20,569 | PASS (inside the brief's 7-10.5k) |
| Degenerate / duplicate faces | none | 0 / 0 | PASS |
| Non-manifold edges | 2 after the LOD simplify (full mesh 0) | 2 | INFO (not visible at any camera checked) |
| Normals | none zero-length | 0 | PASS |
| Symmetry (mirror distance, rest) | asymmetric by design: shield left, spear right | p50 3.3 cm, p95 15.9 cm | INFO |
| Pivot / units / axes | feet at y=0, metres, y-up, faces +Z | mesh min y -0.0; idle ground -0.1/+0.1 cm | PASS |
| Size (idle box W×H×D) | was 2.53 × 2.895 × 1.13 m | now 1.866 × 2.351 × 0.992 m; old 1.621 × 2.419 × 0.737 | FIXED height (−3%); width still +15% over old (the shield and spear sit outside the body) |
| `art.height` (bars, aim point) | set in the local catalog | 2.35; scale 1; collisionRadius 0.68 kept | FIXED |
| Skinned bounds / culling | the three.js bounds come from the bind pose; the scene bbox covers the weapons | - | INFO (no pop seen in game shots) |
| LOD | ADOPTED 2026-12-16 as the shipped mesh (tools/post.py, simplify ratio 0.67, error 0.002) | 10,503 tris; identical to the full mesh close up and at the game camera (`shots/lod10k_check_ardit.jpg`); validator: 0 errors | PASS |

## Skinning

| Check | Result | Number | Status |
|---|---|---|---|
| Influences per vertex | at most 4 | 0 vertices over 4 | PASS |
| Weights normalised | yes | 0 vertices off by more than 0.01 | PASS |
| Bones | 76 (Mixamo-style 65 + root, prop and socket bones) | old 34 | INFO |
| Weapon weight leaks / stress poses | every clip, every frame measured (full mesh, before the LOD) | 0 body vertices inside the shield or spear in all 17 clips; run shield clearance min 4.69 cm (was 3.59); spear clearance min 2.27 cm | PASS |
| Shield in the run, side view | the 20 deg cant alone did NOT fix it: the torso lean tipped the shield up to 37 deg into a flat ramp | `upright_shield` (tools/v3_weapons.py) keeps it upright: run tilt 37.2 -> 5.6 deg, walk 12.6 -> 1.9 deg; renders `shots/side_run_upright_ardit.jpg` | FIXED |
| Weapon jitter | spear-tip jitter | idle 0.07 cm, run 0.18, attacks 6.4/7.1, worst cast_a3 16.4 | PASS (the worst is the fast slam arc, not a spike) |
| Ground contact | body lowest per clip | grounded (min −0.0 cm); death −0.7 cm (old −1.6) | PASS |
| Weapons vs floor | weapon lowest | ≥3.1 cm in all clips; death −0.1 cm | PASS (death −0.1 cm is under 1 mm) |

## Animation

| Check | Result | Number | Status |
|---|---|---|---|
| Key rate / interpolation | every track LINEAR at 30 fps | 1,309 LINEAR, 0 STEP (old: 401 LINEAR + 55 STEP; walk 15 fps) | FIXED |
| Run smoothness (jerk rms / p99, mean of 16 joints at 60 Hz) | smoother than old | 4,522 / 10,795 (old 5,796 / 14,208) | PASS |
| Walk smoothness | smoother than old | 2,036 / 4,542 (old 2,802 / 9,782) | PASS |
| Idle | calmer | 27 (old 125) | PASS |
| Hips bounce in run | lower | 2.6 cm (old 4.1) | PASS |
| Foot slide / loop gap | run 1.3 / 0.8 cm, walk 0.8 / 1.0 cm; gap 0 | limit 3 cm | PASS |
| Idle→run blend, spear tip | the tip snaps harder than old in the 0.1 s game crossfade | spear-tip jerk 7,176 vs old 3,146 | OPEN |
| Run airborne phase | both feet leave the ground in the run (flight phase) | lowest point up to 13.3 cm mid-stride (old 0.5) | INFO: normal for a run; the old run never left the ground |
| Strike timing | see the table below | attacks 1 frame early | OPEN (small) |

Strike timing (strike frame = 95% of strike travel; the game maps 40% of the attack clip to windup ÷ attackSpeed):

| Clip | Strike in game | Expected | Difference |
|---|---|---|---|
| attack1 | 0.352 s | 0.391 s | −39 ms (one clip frame) |
| attack2 | 0.352 s | 0.391 s | −39 ms (one clip frame) |
| cast_a1 | 0.153 s | 0.150 s | +3 ms |
| cast_a2 | 0.273 s | 0.300 s | −27 ms |
| cast_a3 | 0.250 s | 0.250 s | 0 |
| cast_ult | 0.350 s | 0.350 s | 0 |

## Shadows, light, readability, performance

| Check | Result | Number | Status |
|---|---|---|---|
| Cast / receive shadow | set by the game per actor, not the file | shadow visible and attached under the feet in all shots | PASS |
| Acne / peter-panning | none seen at the game camera | - | PASS (visual) |
| Selection ring / bars | the ring sits around the feet; the bars clear the head | bars floor = 2.35 + 0.35 m | PASS (shots) |
| Greyscale value | the new model is lighter overall and has less contrast against the plaza floor than old | head-third luma 0.56 vs feet 0.50 (old 0.46 / 0.51) | OWNER: lightest values are at the head as the brief asks, but the pale armour reads less against the stone floor than the old dark kit |
| Thumbnail (48 px) | readable: shield, crest and spear show | `shots/_v3b_thumb48.png` | PASS |
| Draw calls / materials | 2 primitives, 2 materials, 1 texture | old 2 / 2 / 3 textures | PASS |
| File size | 566 KB after the LOD (was 705.7 KB) | old 1,195 KB | PASS (−53%) |
| GPU time | not measured on its own | - | INFO (not measured) |

## Open items (ours)

1. **Idle→run spear-tip snap** is 2.3× the old model's.
   - Cause: in the 0.1 s game crossfade, the spear's idle angle is far from its run angle.
   - Fix candidate: a closer idle hand pose.
2. **Width 1.87 m vs old 1.62.**
   - The body matches; the extra width is the shield and spear.
   - The next step is to bring the shield in closer, at the cost of clearance; today the clearance minimum is 3.6 cm.
3. **Attack strike one clip frame early** (−39 ms).
4. ~~LOD~~ closed: the 10.5k mesh passed the look check and is the local test copy (`live/site/catalog/assets/6b2812481e21-ardit.glb`).
5. ~~Shield side view~~ closed by `upright_shield` (see Skinning).


## Follow-up round (2026-12-16, evening) - supersedes the numbers above where they differ

Shipped local test copy now: `live/site/catalog/assets/9b8f022fab47-ardit.glb` (566,156 bytes, 10,503 tris, validator 0 errors). Build log `build/_log_ardit_v3_m.txt`.

| Item | Before | After | Old model | Status |
|---|---|---|---|---|
| Idle->run spear-tip jerk (rms / p99) | 7,180 / 30,726 | 3,063 / 13,278 | 3,146 / 11,632 | FIXED (rms at old level; p99 14 % over old) |
| Cause / fix | run hips mean 24.8 deg off the idle; the game cuts into run phase 0 with a 0.1 s crossfade | `bl_build.py` RUN_UPPER_MATCH (ardit_v3 = 1.0): spine counter-rotated by the mean hips delta, legs keep the run lean (x0.6 tried: 4,605) | | |
| Strike timing attack1 / attack2 | -39 / -39 ms | 0 / 0 ms | | FIXED (`v3_weapons.py` thrust key SKA = 0.48; 0.46 left attack2 one frame early) |
| cast_ult timing | 0 ms | -29 ms (one 29 ms frame) | | OPEN (small): moving the attack keys changed the ult's authored path (reproduced: same build with the old keys gives 0 ms); cause not found. Ult key moved to SKA to bring it back within one frame |
| Penetration | 0 in all 17 clips | 0 in all 17 clips; run shield clearance 4.29 cm | | PASS |
| Run / walk jerk | 4,549 / 10,813; 2,059 / 4,623 | 4,571 / 10,766; 2,059 / 4,623 | 5,796 / 14,208 | PASS |
| Foot slide | run 1.3 / 0.8, walk 0.8 / 1.0 cm | unchanged | | PASS |

Open items now: width 1.87 m vs 1.62 (unchanged); ult one frame early.
