# Lane "bodies" — progress

## Done (2026-11-30)
- Conventions measured: old `assets/chars/*/base.glb` = Y-up glTF, Draco + EXT_texture_webp,
  26 nodes / 24 bones in cm under an `Armature` node scaled 0.01, Meshy material (emissive = albedo).
  Runtime (`actors.js`) normalises every humanoid to `height` from bone span and grounds on the
  lowest skinned vertex; fighter frame +Z forward. Loader: GLTFLoader + DRACOLoader only.
- `build_bodies.py`: all 11 bodies built -> `assets/cast/<slug>/body.glb` + `assets/cast/bodies.json`.
- `qc_bodies.py`: rest / pose / heat sheets for all 11, every one opened and looked at;
  murmillo EEVEE sun A/B for the normal map.
- `check_three.mjs`: PASS on all 11 (real GLTFLoader on the uncompressed twin).
- `node tools/ingest_assets.mjs gate assets/cast`: GATE PASSED.
- README "Bodies" section written.

## Remaining
- Nothing in this lane's brief. Optional follow-ups are under Open problems.

## Decisions
- Rigged FBX == textured GLB per vertex and per loop (script-checked) -> material copied, no transfer.
- EditBone.transform() NOT used (Blender 5.1 flipped the X+90 armature 180 deg); manual head/tail/roll.
- Normal map kept (sun A/B shows relief). UV gutters dilated 8 px before halving the atlas.
- Stature = bare-head height via X Bot Head-joint ratio 0.8842.
- Weight repairs: pelvis edge-smoothing REJECTED (shreds pteruges: meshes are split at UV seams);
  minotaur cape leg->hips + welded smoothing REJECTED (7-12 % strain cut, no visible gain).
  `REPAIRS = {}` ships Mixamo's weights, limited to 4 and normalised.

## Open problems
- 8 of 11 rigs have reduced finger LOD (41 or 33 bones). Re-rig on Mixamo with Standard (65).
- Minotaur fur mantle shreds in poses; crupellarius hair/beard stretch; skirts stretch between
  thighs in high-knee poses; thraex green texel specks; low-poly fingers facet in close-ups.
- secutor and crupellarius meshes have no helmet.
