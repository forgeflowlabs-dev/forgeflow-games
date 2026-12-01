# tools/cast — the new gladiator cast

Two lanes write here: **bodies** (`build_bodies.py`, `qc_bodies.py`, `check_three.mjs` ->
`assets/cast/<slug>/body.glb`, `assets/cast/bodies.json`) and **clips** (this section ->
`assets/cast/clips/*.glb`, `assets/cast/clips/manifest.json`). Progress / resume notes:
`progress_bodies.md`, `progress_clips.md`. `qc/` (renders) and `_work/` (scratch) are gitignored.

## Pinned conventions (both lanes depend on these)

- Skeleton: Mixamo `mixamorig:*` (three.js sanitises to `mixamorigHips` ...). Bodies keep the
  Mixamo auto-rig **joint frames exactly as the FBX importer reads them** (no automatic bone
  orientation, no re-roll). That is what lets one clip drive every body (see below).
- glTF: metres, +Y up, the fighter faces **+Z**, his left is **+X**. Node `Armature` is identity,
  `mixamorig:Hips` is its child. Body origin is on the ground under the hips, soles at y = 0.
- X Bot hips height (hips joint above the toe joints, T-pose) = `hips_ref_height_m` = **1.0427 m**
  (bodies.json measures 1.0431 m to the mesh floor; 0.4 mm apart).

## Bodies

### Commands (from `games/colosseum`; `blender` as below)

| step | command | output |
|---|---|---|
| build | `blender -b --python tools/cast/build_bodies.py -- [slug ...] [--force] [--twin]` | `assets/cast/<slug>/body.glb`, `assets/cast/bodies.json`, `_work/<slug>_build.json` (+ `_work/<slug>_twin.glb` with `--twin`) |
| QC | `blender -b --python tools/cast/qc_bodies.py -- [slug ...] [--sun]` | `qc/<slug>_rest.png`, `qc/<slug>_pose.png`, `qc/<slug>_heat.png` (+ `qc/<slug>_sun.png`), `_work/<slug>_qc.json` |
| real three.js | `node tools/cast/check_three.mjs [slug ...]` (needs `--twin` build) | console table, PASS/FAIL |
| draw-call gate | `node tools/ingest_assets.mjs gate assets/cast` | must say GATE PASSED |

No slug = all eleven. A slug is skipped when its body.glb is newer than both input files,
`build_bodies.py` and `cast_common.py`. One Blender process builds all eleven in ~4 min
(~20 s/body, mostly the UV-gutter pass). `CAST_NO_REPAIR=1` skips weight repairs (A/B only).
Per-body settings (stature, texture size, normal map on/off, WebP quality) live in `cast_common.py`.

### Inputs

- `tools/mixamo_rigged/<slug>/<slug>.fbx` — Mixamo auto-rig: geometry, skeleton, weights, no textures.
- `tools/mixamo_meshes/<slug>.glb` — the same mesh with its material (2048 base colour + 2048
  normal map; no roughness/metal map in any source). **Measured identical per vertex and per loop
  for all eleven** (same vertex order, max UV difference 0.0, positions within 3e-7 m), so the
  material is copied straight across — no surface transfer. The build re-checks this and stops
  on a mismatch rather than guessing.
- `X Bot.fbx` (Sword_and_Shield_Pack) — reference for stature and for hips scaling.

### What the build does

1. Imports the FBX; bakes the armature (X +90 deg object rotation) and mesh transforms into the
   data — both objects end with identity matrices. Head/tail/roll are moved by hand:
   `EditBone.transform()` in Blender 5.1 flipped this armature 180 deg about X (measured).
   Joint frames are only rotated rigidly, never re-oriented (one exception: the hand roll in 3b),
   so one clip fits every body.
2. Origin on the ground under the hips, soles at 0. Facing checked from the toe bones.
3. One uniform scale per body to its stature (`cast_common.STATURE`), measured as a BARE-HEAD
   height: the Head joint is put at the X Bot's Head-joint/crown ratio (0.8842) of the stature,
   so crests and horns ride on top. Build (proportions) untouched.
3b. Hand roll (reduced-finger rigs only, `fix_hand_roll`): RightHand / LeftHand are re-rolled about
   their own axis to the X Bot's hand roll. Mixamo had rolled them 25-41 deg on the six 41-bone rigs
   (mesh palms flat within ~10 deg), so every clip turned those fists ~30 deg off the animation and
   blade tips landed 0.3 m low. Rest frame only; mesh and weights unchanged. Measured by lane
   "prove" (see Prove below); `bodies.json -> hand_roll_fix_deg` records the change per body.
4. Weights: drop influences < 1 %, limit to 4, normalise. Source had up to 9 influences
   (120-846 vertices over 4 per body); shipped: max 4, sums 1 +- 2e-4 after Draco, 0 unweighted.
5. One material: metallic 0, roughness 0.8, no emissive, base colour + normal map at 1024 WebP
   q82, double-sided (as the source). Before halving, every texel outside the UV islands is
   filled from the nearest island texels (8 px dilation) so mips and the downscale do not pull
   in gutter colour.
6. GLB: Draco (pos 14 / normal 10 / uv 12 / joints+weights 12 bit), `EXT_texture_webp`.

The normal map is kept: an EEVEE hard-sun A/B on murmillo (`qc/murmillo_sun.png`, left on /
right off) shows visible relief on the scale manica, belt studs and abs; it costs ~150-170 KB.

### Output conventions (what the runtime lane must know)

- glTF metres, +Y up, faces **+Z**, his left **+X** (verified in three.js on every body: the toe joint
  is ahead of the ankle and the sole reaches 0.18-0.26 m in front of it). Node `Armature` (identity) -> `mixamorig:Hips` (rest
  rotation identity, translation (0, hips, 0)) + the skinned mesh node `<slug>_body`.
- Skeleton root `mixamorig:Hips`; GLTFLoader sanitises names by dropping `:` ->
  `mixamorigHips`, `mixamorigRightHand`, ... (verified, all eleven). `skin.skeleton` is not set.
- Bind pose = the T-pose rest: skinned rest vertices reproduce the mesh to < 2.1e-6 m in three.js.
- Bodies are already their real size. The current `Actor` re-normalises every body to
  `height: 1.82` from the bone span; doing that to these would erase the per-body statures and
  shrink the minotaur — use scale 1 (or `bodies.json`).
- Hips scale for clips: `bodies.json -> hips_height_m / 1.0427`.
- `extensionsRequired`: `KHR_draco_mesh_compression`, `EXT_texture_webp` — both already handled
  by `runtime/view/actors.js` (DRACOLoader wired; GLTFLoader reads WebP natively). Nothing else
  (no KTX2, no meshopt) — only Draco is vendored under `assets/vendor`.
- `repairMeshyMaterial()` in actors.js will still run on these: it forces metalness 0 /
  roughness 0.78 and clears emissive — harmless here (the file already says 0 / 0.8 / none).
- Bone regexes in the runtime such as `/RightHand|Hand_R|mixamorig.*RightHand/i` also match
  `mixamorigRightHandIndex1`...; they only work because traversal reaches the hand before its
  fingers. Match `mixamorigRightHand` exactly.
- Finger LOD differs per body (see below): bind clip tracks only for bones that exist.

### Per body (measured from the shipped file by qc_bodies.py)

| slug | stature m | mesh height m | hips m | bones | tris | KB |
|---|---|---|---|---|---|---|
| murmillo | 1.80 | 1.806 | 0.984 | 65 | 20,709 | 584 |
| secutor | 1.80 | 1.849 | 1.013 | 41 | 19,840 | 487 |
| thraex | 1.74 | 1.789 | 1.009 | 41 | 20,447 | 574 |
| hoplomachus | 1.76 | 1.755 | 0.999 | 41 | 20,377 | 597 |
| provocator | 1.78 | 1.769 | 0.971 | 33 | 20,612 | 547 |
| retiarius | 1.73 | 1.752 | 0.952 | 65 | 20,740 | 514 |
| dimachaerus | 1.77 | 1.764 | 1.006 | 41 | 20,712 | 389 |
| crupellarius | 1.85 | 1.858 | 1.051 | 41 | 20,300 | 709 |
| eques | 1.75 | 1.745 | 0.953 | 41 | 20,255 | 539 |
| scissor | 1.82 | 1.813 | 0.926 | 33 | 20,174 | 540 |
| minotaur | 2.30 | 2.388 | 1.076 | 65 | 20,578 | 685 |

Total 6.16 MB for eleven; one primitive / one material each (draw-call gate passed).

### QC — what was looked at, and what is still wrong

Every body: `qc/<slug>_rest.png` (front, back, head close-up, right hand from above),
`qc/<slug>_pose.png` (X Bot clips transferred with three.js semantics: `sword and shield block
idle` mid-clip, `sword and shield slash` at its fastest sword-hand frame, last frame of `sword
and shield death`, right hand in the guard grip) and `qc/<slug>_heat.png` (same poses coloured
by edge strain). All eleven were opened and looked at. The slash pose was checked against the
X Bot posed natively by the same clip (`_work/truth_xbot.png`): same high-knee lunge.

- **Finger rigs are not all 65-bone.** Only murmillo, retiarius and minotaur have five finger
  chains; their fingers are modelled separately and each is led by its own bones. secutor,
  thraex, hoplomachus, dimachaerus, crupellarius, eques have 41 bones (thumb + index chain: the
  part-fused fingers curl together as a mitten); provocator and scissor have 33 (index chain
  only — the thumb stays rigid with the palm). The fix is a Mixamo re-rig of those eight with
  Skeleton LOD = Standard (65); not scriptable here.
- **Grip close-ups are low-poly.** In the guard grip the fists close, but the fingers facet and
  retiarius' fingertips look pinched. Fine at gameplay distance, visible in a close camera.
- **Skirts stretch between the thighs** when one knee comes high (slash lunge, death): that many
  edges per pose (507-1,937) more than double in length (`_work/<slug>_qc.json -> edge_strain`), mostly
  Hips/UpLeg-led. Textured, it reads as cloth draped over the raised thigh (murmillo close-up
  A/B). A pelvis weight-smoothing pass was tried and REJECTED: the meshes are split at every
  UV seam (~10k real points, 2,600-3,400 UV islands), so edge-based smoothing treated each
  pteruges strip separately and tore them apart. Any future smoothing must use welded topology
  (`welded_edges()` in build_bodies.py does that).
- **Minotaur fur mantle shreds** in every pose (1,390-1,527 edges > 2x per pose;
  spikes visible at the end of the death clip). Moving the mantle's leg weight to the hips +
  welded smoothing reduced > 1.5x edges by only 7-12 % with no visible change, so it is NOT
  shipped (`REJECTED_REPAIRS`). Needs hand weight-painting or spring bones for the mantle.
- **crupellarius**: long hair and beard lie on the chest and stretch between Head and Spine2
  when the head turns (Spine2/Head lead the strain list). This mesh also has no helmet — bare
  face and hair, unlike the roster's "encased in iron".
- **secutor** has no helmet in the mesh either (bare face, mohawk).
- **thraex**: small green texel specks on the thumb and pauldron. They are in the 2048 source
  (smaller); halving the atlas makes them bigger. Gutter padding did not remove them, so they
  come from a neighbouring island's texels, not the gutter.
- **eques**: the sleeveless tunic's shoulder corners stay boxy when the arm is raised.
- **dimachaerus**: a skirt flap juts out at the end of the death clip.
- Not checked here: in-game frame cost, the bodies under the game's own lights, and the
  runtime swap — that is the next lane's job.

## Clips

### Build / check commands (from `games/colosseum`)

| step | command | output |
|---|---|---|
| inventory | `blender -b --python tools/cast/inventory_clips.py -- [--force]` | `tools/cast/clip_inventory.json` |
| contact sheets | `blender -b --python tools/cast/render_sheets.py -- [group ...]` then `python tools/cast/compose_sheets.py` | `qc/sheet_<group>.png` |
| strike paths | `blender -b --python tools/cast/analyze_strikes.py -- [name ...]` | `_work/strikes.json` (exploration only) |
| build | `blender -b --python tools/cast/build_clips.py -- [clip ...] [--force]` | `assets/cast/clips/<clip>.glb`, `manifest.json` |
| re-measure only | `blender -b --python tools/cast/build_clips.py -- [clip ...] --analyze` | re-samples the FBX and rewrites `_work/clips/<clip>.json` + `manifest.json`; **never writes a GLB** (92 GLBs hash-identical before/after, 2026-11-30) |
| manifest only | `blender -b --python tools/cast/build_clips.py -- --manifest-only` | rewrites `manifest.json` from the caches + `authored.json` (no sampling) |
| verify on a body | `blender -b --python tools/cast/verify_clips.py -- <slug> [--writer] [--transfer] [--all]` then `python tools/cast/compose_sheets.py verify_<slug>` / `verify_all_<slug>` | `qc/verify_<slug>.png`, `qc/verify_all_<slug>_p*.png`, `_work/verify_<slug>.json` |
| real three.js | `node tools/cast/check_clips_three.mjs [slug]` | console table, PASS/FAIL |

`blender` = `"C:\Program Files\Blender Foundation\Blender 5.1\blender.exe"`. Every step is
idempotent and resumable (per-FBX / per-group / per-clip caches in `_work/`).

### Sources

Seven Mixamo packs on the X Bot skeleton (`F:\games\forgeflow-games-assets\_downloaded\mixamo\animations`).
`Pro_Sword_and_Shield_Pack` is `Sword_and_Shield_Pack` again (49/49 clips pose-identical by
content hash, bytes differ) plus `draw sword 1/2`; it is only used for `draw sword 2`.

### File format — `assets/cast/clips/<name>.glb`

- Armature-only GLB: `Armature` (identity) -> 65 bone nodes with the X Bot rest TRS. No mesh, no skin.
- One animation named like the file, 30 fps grid, LINEAR.
- **Rotation track on every bone** (65), absolute local rotations — exactly what three.js writes
  into `bone.quaternion`. int16-normalised (`normalized: true`; GLTFLoader de-normalises).
  Keys are reduced on the 30 fps grid: a key is dropped only if interpolating its neighbours
  stays within 0.25 deg (body), 0.6 deg (fingers); first and last keys always kept.
- **One translation track: `mixamorig:Hips`**, metres for the X Bot (within 2 mm). The runtime
  scales it by `body hips height / hips_ref_height_m` (`bodies.json` -> `hips_height_m`).
- **No scale tracks**, no other translation tracks.
- **Ground travel is removed** (vertical hips motion kept) and stored in the manifest; turn
  clips also have their heading removed. Reconstruction:
  `source = Translate(root_motion.xz_m * hipsScale) * RotY(root_yaw.rad) * clip`.
  Loops: travel = straight line start->end (sway stays in the clip). One-shots: travel =
  hips path smoothed (sigma 0.12 s). Applied only when the travel peak exceeds 0.10 m.
- **Loops close exactly**: per-bone error between last and first key is spread linearly over
  the clip (`loop_close_fix_deg`, max 1.96 deg), then last key == first key.
- **One-shots end on their real last pose** — nothing is resampled from a looping action.
  `first_last_pose_delta_deg`: deaths 106-160 deg; attacks that the source itself returns to
  guard read 0.1 deg (verified frame by frame against the FBX, see Verification).

### `assets/cast/clips/manifest.json`

Top level: `units`, `up`, `forward`, `left`, `fps`, `hips_ref_height_m`, `yaw_convention`,
`root_motion_convention`, `total_kb`, `by_class` (weapon class -> action -> [clip names]),
`clips` (name -> record). Record fields:

| field | meaning |
|---|---|
| `file`, `action`, `weapon_classes` | path, logical action, classes it serves |
| `seconds`, `fps`, `frames`, `loop` | timing (`seconds` == three.js clip.duration) |
| `hips_ref_height_m` | scale the hips track by body_hips / this |
| `hips_height_range_m` | min/max hips height inside the clip (X Bot metres) |
| `root_motion` | `{applied, hz, xz_m:[[x,z]...], total_m, peak_m}` — x>0 = his left, z>0 = forward, in his facing at t=0 |
| `root_yaw` | turn clips only: `{applied, hz, rad:[...], total_rad}`, + = turning to his left (three.js rotation.y sign) |
| `hips_yaw_total_deg` | measured hips heading change of the SOURCE (spinning attacks read +-360; information only) |
| `strike` | attacks/kicks: `{limb, strike_t, windup_end_t, recovery_start_t, strikes:[{t, speed_mps, tip_fwd_left_up_m, tip_dir_fwd_left_up}], max_fwd_reach_m}` |
| `foot_plants` | `{left:[[t0,t1]...], right:[...]}` toe joint within 4 cm of its standing height and slower than 0.35 m/s |
| `sole_low_min_m` | lowest toe joint relative to standing height over the clip (X Bot) |
| `first_last_pose_delta_deg`, `loop_close_fix_deg` | end-pose evidence (see above) |
| `kb`, `source` | file size; `{pack, file, fps, frames, trim_s}` |

Added 2026-11-30 (lane "moves", `strike_extras()` / `foot_contacts()` in build_clips.py; all measured in the
shipped in-place clip with the same analytic tip, ground travel removed, bearing of the tip from the fighter's
origin, + = his left):

| field | meaning |
|---|---|
| `strike.cone_t` | the proof lane's damage frame (bench `cone_t`): inside [windup_end_t - 0.15, recovery_start_t + 0.15] the frame whose tip (>= 0.35 m ahead) is closest to dead ahead; kicks: the toe's furthest reach. Matches the bench within a frame (ss_attack_r2l 0.633 both) |
| `strike.cone_bearing_deg`, `cone_tip_fwd_left_up_m`, `cone_speed_mps` | at cone_t |
| `strike.reach_t`, `reach_fwd_m`, `reach_bearing_deg`, `reach_tip_up_m`, `reach_speed_mps`, `reach_lockout` | the blade's furthest reach toward a man dead ahead: max tip distance ahead among frames within 15 deg of ahead that are still cutting (>= 50 % of the fastest in-front tip speed) or locked out (>= 97 % of the window's furthest reach: thrusts, kicks). Differs from cone_t where the whole arc is "ahead" (gs_attack_spin 0.8 -> 1.167 s, tip 0.74 -> 1.41 m) |
| `strike.in_front` | cone bearing within the sim cone (35.5 deg) AND reach_t exists. A strike clip with in_front false is `rejected` automatically |
| `strike.side`, `side_dir_fwd_left_up` | l2r / r2l / overhead / straight: dominant direction the tip moves RELATIVE TO THE HIPS across cone_t (+-2 frames); kicks straight |
| `strike.travel_at_strike_m`, `travel_at_cone_m`, `travel_at_reach_m`, `travel_end_m` | ground travel [x his left, z forward] (X Bot m) at those moments |
| `strike.start_offset_1p5x_s` | per weapon of the clip's classes: clip start that keeps the wind-up at <= 1.5x for the sim's CURRENT `weapon.windup` (damage tick = (ceil(windup*60)+1)/60 s). Per-move offsets are in moves.js |
| `strike.strike_cones[]` | combos: cone/reach/side/in_front per `strikes[]` event (window: halfway to the neighbours) |
| `foot_contacts` | `{left|right: {land:[t], lift:[t], planted_whole_clip}}` from foot_plants: land = a plant opens (not at 0), lift = it closes (not at the end) |
| `rejected` | reason the clip is not an attack in front of the body; kept in `clips` (the GLB exists), left out of `by_class`. gs_attack_overhead (proof lane) |

`write_manifest()` also keeps every record of `authored.json` (tools/cast/author_clips2.py), so a
build_clips.py run never drops another lane's clips (an --analyze run 9 s after that lane's merge did once).

**Strike timing** is measured, not authored: the blade tip is `mid(Hand, Middle1) + 0.8 m` along
the fist's knuckle line (Pinky1 -> Index1 — the axis a gripped hilt lies on). `strike_t` = the
fastest tip moment while the tip is >= 0.35 m in front of the hips (a wind-up whips the tip
behind the back faster than the cut itself, so speed alone picks the wind-up). `windup_end_t`
/ `recovery_start_t` = where tip speed crosses 30 % of the strike speed before / after it.
`strikes` lists every in-front speed peak >= 60 % of the best, 0.3 s apart (combos have 2-3).
Kicks use the toe joint. Runtime use: `timeScale = strike_t / sim_windup` aligns the blow with
the sim's damage tick, as `STRIKE_FRAC` does today.

### Why one clip fits every body (measured)

All eleven bodies are Mixamo auto-rigs. Their rest joint frames differ from the X Bot's by up to
18 deg (shoulders), 20-27 deg (feet), 30-50 deg (fingers) — but those frames follow each bone's
own direction. Copying the X Bot's local rotations onto murmillo / secutor / minotaur (Blender,
`_work` probe) and onto the shipped `body.glb` of retiarius / secutor / minotaur (`verify_clips.py
--transfer`) gives the X Bot's limb directions to **0.0 deg** on every arm, leg and foot segment, on all
eleven shipped bodies (4 clips, every frame); Spine->Spine2 <= 0.8 deg; only Spine2->Head
differs (2.5-11 deg on ten bodies, 16.6 deg on the minotaur: each body's own neck/head joint
placement). This holds only while bodies keep the FBX joint frames — re-run `--transfer` after
any change to `build_bodies.py`.

Known retarget residue (measured on the real bodies, `_work/verify_<slug>.json`): with X Bot
joint angles and the hips scaled by hips height, soles sit 1.5-4.6 cm below y = 0 in standing /
striking frames (minotaur 7.7 cm) because each body's thigh:shin ratio differs from the X Bot's;
death end poses put a limb 5-15 cm into the ground (minotaur's horns 39 / 67 cm). The runtime
needs a ground snap or two-bone leg IK on planted feet (`foot_plants` gives the plant windows).

Bone counts: murmillo, retiarius, minotaur 65; secutor, thraex, hoplomachus, dimachaerus,
crupellarius, eques 41 (thumb + index); provocator, scissor 33 (index only). Clips always carry
65 tracks; on the smaller rigs three.js leaves 24-32 finger tracks unbound (one console warning
each per binding) — the runtime should drop tracks whose bone is absent before `clipAction`.

### Verification (what was looked at)

- `verify_clips.py`: evaluates body.glb + clip.glb with three.js semantics in its own parser,
  drives the imported real body to that pose and renders it. Its RightHand position for
  retiarius / ss_attack_r2l @0.6 s equals real three.js (`check_clips_three.mjs`) to 0.1 mm.
- `--writer`: rebuilding the X Bot from 10 GLBs (+ root motion/yaw added back) matches the
  source FBX at every joint and frame within 2-8 mm (key reduction + int16).
- `check_clips_three.mjs`: all clips load in three.js GLTFLoader, 65 rotation + 1 position
  track, no scale tracks, unit quaternions (error < 3e-5), duration == manifest.
- Renders: `qc/verify_retiarius.png`, `qc/verify_secutor.png`, `qc/verify_minotaur.png`
  (three strike frames, block hold, strafe mid-step, last frame of both deaths) and
  `qc/verify_all_thraex_p1..p4.png` (key pose of all clips on a 41-bone body).

## Prove — test bench, measurements, integration notes (lane "prove")

Bench: `tools/cast/viewer.html` + `viewer.js` at
`http://localhost:8788/games/colosseum/tools/cast/viewer.html?body=murmillo&clip=ss_attack_r2l&t=0.633&pause=1`
(params: `body clip t pause weapon=gladius|spatha|trident|none shield=scutum|parmula|none
cam=fight|full|head|hand|side|wide rm=0|1 fit=1 ts clean=1`). Same vendored three r172 and
GLTFLoader + DRACOLoader setup as `runtime/view/actors.js`. `window.__CAST__`: `ready, load(slug, gear),
play(clip,{fade,loop}), setTime(s), pause(b), measure(clip,{hz}), info(), restCheck(), fitGround(guardClip),
setLift(m), equip({weapon,shield}), show({weapon,shield}), cam(preset), render()`.

Driver: `tools/cast/proof.mjs` (CDP, the rig's own Chrome on port 9444):
`node tools/rig/launch.mjs cast --port=9444 --size=1280x800 --force_high_performance_gpu`, then
`node tools/cast/proof.mjs measure [slug..] [--force]` -> `proof.json`; `shots [slug..] [--force]` ->
`qc/proof_*.jpg` (768x480); `report` (offline: playback speeds + payload into `proof.json`);
`one <slug> <clip> <t> <cam> <name>`; `node tools/rig/close.mjs --port=9444`.
Per body it measures 11 clips (guard idle, walk, both strafes, the class's first three attacks,
block hold, a hit, both deaths) at 60 Hz with the real skinned vertices (`SkinnedMesh.getVertexPosition`).

### Integration notes for the runtime lane

- **Bone names (three.js)**: `mixamorigHips, mixamorigSpine, mixamorigSpine1, mixamorigSpine2, mixamorigNeck,
  mixamorigHead, mixamorigHeadTop_End, mixamorig{Left,Right}{Shoulder,Arm,ForeArm,Hand},
  mixamorig{Left,Right}Hand{Thumb,Index,Middle,Ring,Pinky}{1..4}, mixamorig{Left,Right}{UpLeg,Leg,Foot,ToeBase,Toe_End}`.
  41-bone rigs lack every `Middle/Ring/Pinky` (24); 33-bone rigs also lack `Thumb` (32). Match names
  exactly (`/^mixamorigRightHand$/`), never by substring.
- **Binding**: drop tracks whose node is absent before `clipAction` (no warnings then); clone the clip
  per body and multiply `mixamorigHips.position` values by `hips_height_m / 1.0427` (bodies.json /
  manifest). Body scale stays 1 (do NOT run Actor's 1.82 m re-normalisation on these).
- **Ground**: with that scale the soles sit 1-3 cm under y = 0 when standing (minotaur 3.5-10 cm).
  A constant per-body lift = minus the lowest foot-vertex height over the guard idle (computed at load,
  ~1 ms: `fitGround()` in viewer.js; measured values in `proof.json -> ground_fit_lift_m`, 0.012-0.035 m)
  puts every planted sample of the non-death clips in -3..+5 cm on 9 of 11 bodies (eques 13/1101 samples
  out, minotaur 100/1119 out: needs foot IK). Deaths still put a limb 4-15 cm into the sand (minotaur
  horns 0.4 m): fade the lift to 0 and/or let the corpse sink in decals; the minotaur needs IK or its own death.
- **Ground travel**: fighter position += `Translate(xz_m[k] * hipsScale)` in the facing at clip start
  (x>0 = his left, z>0 = forward); loops add `total_m` per completed cycle. Turn clips: also `RotY(root_yaw.rad)`.
  Sim-driven movement should instead play walk/strafe at `timeScale = sim speed / (|total_m| * hipsScale / seconds)`.
- **Sword attach (right fist)**: solve in the bind pose, not with fixed Euler angles: the hand bone's
  frame differs per body (65-bone rigs 2-14 deg from the X Bot, by their own knuckles). Bind-pose world
  frame: grip point = RightHand + 0.075 m toward the fingers + 0.028 m palm-side (-Y in the T-pose);
  blade (+Y of the weapon) = knuckle line Pinky1 -> Index1 (rigs without a pinky: +Z, thumbs-forward
  T-pose); cutting edge (+X) = toward the fingertips. Holder local = inverse(boneBindWorld) * desired,
  boneBindWorld = inverse(skeleton.boneInverses[i]). Per-body results: `proof.json -> bodies.<slug>.info.attach`.
  **Grip height**: `props.js` puts the grip origin 0.06 L above the pommel; on `gladius_ornate` /
  `spatha_ornate` that is the pommel itself (measured cross-guard 0.30 / 0.43 m above the bottom), so the
  fist holds the sword by its end. The bench lowers the prop by 0.191 m (gladius) / 0.311 m (spatha) so
  the fist sits 6 cm under the guard (looked at: `qc/proof_*_guard_hand.jpg`).
- **Shield attach (left forearm)**: bind-pose frame centred 55 % along LeftForeArm -> LeftHand, 0.075 m out of
  the back of the forearm; face normal = back of the forearm (+Y in the T-pose), long axis = thumb side (+Z).
  Reads as a held scutum/parmula in guard, block and strafe on every shield body.
- **Strike timing**: the manifest `strike_t` is the fastest tip moment, not the moment the blade is in
  front. With the sword attached, `ss_attack_r2l` at `strike_t` has the tip 34-38 deg right of dead ahead
  (the sim cone is +-35.5 deg); it is dead ahead one frame later. Use `proof.json -> clips[].attack.cone_t`
  (tip closest to dead ahead inside the swing window) as the damage frame. Bad strike frames:
  `gs_attack_l2r` (+60..+74 deg at strike_t, ahead at 0.97 s) and `gs_attack_overhead` (blade overhead /
  behind at strike_t; in front only at 1.43-1.53 s and slowly, 3-10 m/s): do not use it as an attack.
- **Playback speed**: `timeScale = cone_t / (sim windup + 2/60)`: 0.93-3.5x across the roster
  (`proof.json -> timing.rows`). Above ~1.5x the wind-up reads as a jerk; start the clip at
  `start_offset_for_1p5x_s` (0-0.8 s into the lead-in) and play at <= 1.5x.
- **Payload** (GLB bytes on disk): a bout of two fighters = 1.0-1.4 MB of bodies + 0.6-1.25 MB of core
  clips (18-35 clips) = 1.8-2.6 MB; all class clips 2.8-3.8 MB. Seven fighters (murmillo, secutor, thraex,
  hoplomachus, retiarius, dimachaerus, minotaur): 3.8 MB bodies + 1.8 MB core clips (49) = 5.7 MB;
  every clip 7.3 MB. Manifest 291 KB (35 KB gzip). Clips gzip to ~1/3 if the host compresses .glb.

### What the bench showed (all opened and looked at: `qc/proof_*.jpg`, sheets `qc/_sheet_*.jpg`)

- 0 console errors / exceptions, 0 NaN bone matrices, bone world scale within 1.3e-4 of 1, every clip on
  every body (121 measured runs). Facing +Z and his left +X confirmed in the bind pose on all eleven.
- Every attack moves the sword hand 0.80-1.43 m forward (hand path 1.5-4.9 m in the swing window).
- Both deaths end with the head at 0.10-0.15 m (minotaur 0.22-0.26 m) and stay there after the clip ends.
- Hand roll fix (build step 3b) verified: on the 41-bone rigs the r2l strike tip rose from 1.08-1.20 m to
  1.44-1.49 m (65/33-bone rigs: 1.45-1.47 m) and the overhead strike bearing went from -32..-39 deg to
  -14..-17 deg (others -15..-17); `qc/_sheet_handroll_ab.jpg`, `qc/_sheet_handroll_strike_ab.jpg`.
  Rebuild is byte-identical run to run. `qc/<slug>_pose.png` from qc_bodies.py predate this fix.
- Not fixed here (needs a person or another lane): no helmets on any human mesh (murmillo, secutor,
  thraex, hoplomachus, provocator, eques, crupellarius should wear a galea); the minotaur's fur mantle
  shreds (spikes in deaths) and its death ends horns-down 0.4 m into the sand; the axe-pack guard idle
  (dimachaerus, crupellarius, scissor) holds the arms out wide with an empty open off-hand; the
  great-sword pack on the retiarius reads as a staff, not a trident (no thrust in these packs);
  33-bone thumbs stick out of the fist (provocator, scissor); thraex green texel specks.

## Helmets (lane "helmets")

Script: `tools/cast/build_helmets.py` (one file, two runtimes). Outputs `assets/props/helmets/<name>.glb`,
`assets/props/helmets/helmets.json`; Meshy task ids and balance log in `assets/props/helmets/_gen_state.json`;
scratch in `_work/helmets/`; renders and screens in `qc/helmet_*`.

| step | command (from `games/colosseum`) | output |
|---|---|---|
| Meshy status / balance | `python tools/cast/build_helmets.py status` | console |
| generate (credit-gated, resumable) | `python tools/cast/build_helmets.py meshy [name ...] [--dry-run]` | `_work/helmets/<name>_high.glb`, state file |
| build | `blender -b --python tools/cast/build_helmets.py -- build [name ...]` | `<name>.glb`, `helmets.json -> helmets.<name>`, `qc/helmet_<name>_file.png` |
| fit | `blender -b --python tools/cast/build_helmets.py -- fit [slug ...] [--proof]` | `helmets.json -> fits` (`--proof`: the murmillo helmet on every wearer -> `proof_fits_murmillo`) |
| look at any GLB | `blender -b --python tools/cast/build_helmets.py -- look <file.glb> <out.png>` | 2x2 sheet, 768 px |
| bench shots | `node tools/rig/launch.mjs helmets --port=9666 --size=1280x800 --force_high_performance_gpu`, then `python tools/cast/build_helmets.py shots [slug ...] [--proof] [--force]`, `python tools/cast/build_helmets.py sheet`, `node tools/rig/close.mjs --port=9666` | `qc/helmet_<name>_{front,34,guard,strike,death,death_close,death_head}.jpg`, `qc/helmet_proof_murmillo_on_<slug>_*.jpg`, `qc/_sheet_helmets.jpg`, `helmets.json -> bench / bench_proof` |

**Credit gate** (`meshy [name ...] [--stage=preview|all]`, `reject <name> <why>`): prices from
docs.meshy.ai/en/api/pricing (2026-11-30): preview meshy-7.1 20, refine 10, remesh 5 = 35 per piece.
A piece starts only if the live balance covers its whole remaining cost; the balance is re-read
before every paid call (another lane may share the account); at most 3 previews per piece;
`--stage=preview` stops after the preview so it can be looked at; remesh to ~3,300 triangles is
Meshy's `/openapi/v1/remesh`. Balance on 2026-11-30: **150**. In the second run the first paid
call was refused by the session's permission system (0 credits spent), so all six were modelled.

**Modelled helmets** (`tools/cast/model_helmets.py`, Blender 5.1 headless):
`blender -b --python tools/cast/model_helmets.py -- build [name ...]` (model + bake + export + look,
~6 min each on CPU), `-- low <name> <out.png>` (game mesh only, seconds). Each helmet is a list of
shaped parts: shell surfaces with real thickness at every open edge (Solidify rim-only), brims, neck
guard, cheek plates, visors with cut octagonal grille / eye holes, eye rings, beads, bands, crest,
fin, griffin head, feathers. A high copy (subdivided, rivets added, procedural hammer / scratch /
feather bump in the shader) is baked onto the game mesh at 1024 then halved: base colour (local AO in
the recesses, pointiness-worn edges, streaks, rust in the seams for iron, patina for bronze), tangent
normal, and a metallicRoughness map (G roughness, B metal; feathers metal 0). The file is re-centred
on the measured cavity before export. helmets.json marks these `made_with: "blender-procedural"`,
`regenerate_with_meshy: true`. The scissor wears the secutor file blackened (`variants.scissor`:
tint multiply + roughness factor; the bench applies it, `?body=scissor&helmet=scissor`).

**Build**: source = `assets/props/galea_murmillo.glb` (murmillo) or the Meshy refine download. Weld
(2e-4) -> drop a display stand (a welded loose part touching the bottom, < 25 % of width and depth; the
galea had one, 308 vertices) -> measure the head cavity (95th-percentile up-ray hit = inside of the dome;
the crest base leaves a hole, so the max is wrong) -> normalise -> Blender Collapse-decimate of the
welded mesh to <= 3,380 tris -> new Smart-UV layout -> Cycles bake of albedo (emission trick) and
tangent normal from the full mesh at 1024, halved to 512 -> one Principled material (metal/rough factors
from PRESENTATION 4.1: bronze 1.0/0.38, iron 1.0/0.46, no emissive) -> GLB with Draco 14/10/12/12 and
WebP q82, like the bodies. Rebuild is byte-identical. The brief suggested Meshy's remesh endpoint; it
costs credits, and the bake carries the detail a plain decimate loses (`qc/helmet_murmillo_file.png`).

**File convention**: metres, +Y up, the face toward +Z, origin = centre of the head cavity (0.115 m
below the inside of the dome, centred on the inner wall ring), scale 1 = a 0.23 m-wide head (inner
width 0.242 m at the origin level). Re-measured on the shipped file: scale 1.002, origin within 0.4 mm.

**Fit**: from the shipped `body.glb` (Draco decoded by Blender; bind frames from the skin's
inverseBindMatrices). Head vertices = Head weight >= 0.5 of the total and above the Neck joint. Skull
crown = highest head vertex 2.5-4 cm off the midline plus the sagitta of a 9 cm skull (ignores a
mohawk). Width/depth = 1-99 % extents of the band 2-13 cm under the crown. Scale = (width + 12 mm) /
cavity width (or depth), crown 4 mm under the dome. A head vertex "pokes" when the segment from the
head's vertical axis out to it crosses the helmet; the scale may grow 3 x 2.5 % for that, then poking
triangles are hidden instead. `fits[slug].local` = the transform relative to the **mixamorigHead bind
frame** (`inverse(skeleton.boneInverses[head])`): position, quaternion (x, y, z, w), uniform scale.
Attach a holder with it to the Head bone.

**Hair and scalp** (body.glb is never edited): `fits[slug].hide` drops triangles whose three vertices
are Head-dominant (>= 0.5), above the Neck joint and above `y_above_m` (bind-pose mesh y: the lowest
level at which 72 horizontal rays from the head axis all hit the helmet, + 1 cm) -> `runs_above`; plus
`runs_poke` (hair and beard sticking out through the shell: a triangle goes when any of its vertices
is outside the shell and at least two are Head- or Head+Neck-skinned (`hair`: (Head + Neck) >= 0.5,
above neck_y - 8 cm); plus every small loose island (<= 4,000 vertices, mostly head/neck-skinned)
with a vertex outside -- whole hair cards, not torn strands). Runs are
`[firstTriangle, count]` in the decoded index buffer; the bench recomputes the rule from the skin and
gets the same set as Blender on all seven bodies (`bench*.<slug>.info.hide.order_matches_blender`).

**Bench** (viewer.html / viewer.js, additive): `?helmet=<name>[&helmetProof=1][&env=1][&helmetGuard=0]`,
`__CAST__.helmet(name,{proof})`, `helmetInfo()`, `helmetProbe()`, `show_helmet(b)`, cameras `helmFront`,
`helm34`, `helmLeft`. `env=1` adds a stand-in for the game's arena PMREM probe (sky, stone tiers, sand;
intensity 0.75): without one every metal renders black. Ground guard `helmetSettle()`: when the
helmet's lowest point is under 5 mm it pitches <= 20 deg about the helmet X axis, then lifts the rest
(larger pitches were tried and rejected: the shell uncovered the hidden scalp).

## Moves (lane "moves", W02) — `runtime/data/moves.js`

The move table the sim and the animation driver both read. **Generated, never hand-edited.**

| step | command | output |
|---|---|---|
| table | `node tools/cast/build_moves.mjs [--print]` | `runtime/data/moves.js`, `_work/moves/report.json` |
| probe | `node tools/probe_moves.mjs` | per-class table, warnings, failures; exit 1 on a failure |
| look | `node tools/rig/launch.mjs cast --port=9444 --size=1280x800 --force_high_performance_gpu`, `node tools/cast/qc_moves.mjs [class ...]`, `python tools/cast/compose_moves.py`, `node tools/rig/close.mjs --port=9444` | `qc/moves_<class>.jpg`, `_work/moves/qc/measure.json` |

Inputs (read-only): `assets/cast/clips/manifest.json`, `assets/cast/bodies.json`, `runtime/data/weapons.js`
(WEAPONS, ARMATURAE, FOOTWORK, mobility — imported live), the clip GLBs (`clip_pose.mjs`, a no-three.js GLB
pose sampler, for chain pose distances). Design: `_spec/COMBAT_DIRECTION.md` 4.1-4.5 (the `SPEC`, `STEP`
tables at the top of build_moves.mjs). Every human choice is in `PICKS` / `OTHER` with its measured reason.

### How a row is computed (attacks)
1. **Sim wind-up** = spec 4.4 gladius value x `weapon.windup / 0.39`; recovery x `weapon.recover / 1.01`.
   **Damage tick** = `(ceil(windup * 60) + 1) / 60` s (view/bout.js: the sim resolves ceil(windup/dt)+1 ticks after the edge).
2. **Damage frame** (`damageClipT`) = manifest `reach_t` (else `cone_t`) of the clip or of the combo blow `event`.
3. **Fit**: rate = damageClipT / tick. Above 1.15x (spec 4.4: within +-15 % of the clip's natural strike time)
   the lead-in is trimmed (`startOffset`), never past the swing start (`swingStartClipT` = manifest windup_end_t);
   below 0.75x the first pose is held (`hold`). `entry` says which: fit / trim / trim-capped / combo-entry /
   chain / chain-skip / chain-match.
4. **Chains**: a blow that continues the previous blow's take (`chain`, same clip) plays the previous blow's
   tail at `chainRecoveryRate` (0.6-1.6x, solved so this wind-up runs near 1x) up to `chainCutClipT` and goes on
   from there: pose jump 0. If that still needs > 1.35x it skips ahead (`chain-skip`, `chainSkipClip`). A blow from
   another clip (`chain-match`) enters its lead-in at the pose nearest the previous blow's cut (search over the
   tail rate and the entry, wind-up <= 1.35x). `chainFlow[]` records the pose distance at every hand-over
   (mean / max local-rotation angle over 18 body bones, hips height).
5. **Lunge**: `clipTravel` = forward root travel over the PLAYED wind-up (startOffset -> damage frame, X Bot m);
   per body x hips scale (`clipTravelByBody`); `lungeCapByBody` = min(spec 4.1 design, 1.3 x travel) (spec 4.3.3);
   `lungeOverTravelByBody` = cap / travel (the slide budget, 0.5-1.3; null when the clip travels < 2 cm).
   `curve` = 9 samples (0..1) of that travel over the wind-up (combat.js `lungeCurve` takes it as `move.curve`);
   null for in-place clips. `clipTravelLateral` = sideways step in the same span (the sim lunge is straight).
6. **Recovery**: the clip from the damage frame to its end (`recoveryClipEnd`; for a combo blow not continued,
   the next blow's earliest start), cut where the legs have moved 0.25 m from the damage-frame position
   (4.1: attack floor 1.05 -> rest floor 1.30 m; `recoveryClipEndFull` is the uncut end), played at
   `recoveryRate` (0.6-1.6x) over active + recovery; `blendToGuardAfter` = sim s after the tick where the driver
   blends to guard. `recoveryTravel` = root travel left in the shown recovery (the sim's ease-out owns it).
7. **Feet**: `feet[]` = foot lift / land events inside the played wind-up, in sim s from the wind-up start.
8. **Reach check**: `tipFwdAtDamage` (analytic 0.8 m blade, X Bot), `tipFwdWeaponEst` (+ this weapon's blade,
   estimated as reach - 0.55 m, an upper bound), `opponentAtDamage` = 0.92 x strike range (where the sim's
   lunge stops, 4.3.3). The bench measures the same with the real props: `_work/moves/qc/measure.json`.

Polearm classes (spear_shield, trident_net): light 1/2/3 are `{alias: "thrust"}` — weapons.js resolveMove
sends every polearm blow to the thrust class. Paired blades chain four: light1, light2, light2b, light3.
`missing: true` rows name the clip another lane is authoring (`clip`) and play `standIn` until it lands;
probe_moves lists a missing name that has appeared in the manifest as LANDED.

### Other rows
Locomotion (`walk_*`, `strafe_*`, `run`, `injured_walk*`): `naturalSpeed` (X Bot m/s = |root total| / seconds),
`naturalSpeedByBody`, `simSpeedByArmatura` (weapons.js FOOTWORK x the armatura's load factor
`mobility().moveSpeed / 4.4`; injured x 0.75), `rateByArmatura` = sim / natural = the playback rate that keeps
feet planted. Quick-steps (`step_*`, all missing): sim speed = spec 4.2 distance x `dodgeDistance / 3.6` / 0.36 s;
the stand-in is the locomotion clip whose rate is nearest 1x on every armatura of the class (own family first
if it fits 0.75-1.5x). Turns: `turnRad`, `naturalTurnRate` vs `simTurnRateByArmatura` (mobility().turnRate).
Everything else: `clip`, `clipSeconds`, `loop`, `feetLand`. `MOVES_META.footworkFromClips` = the unloaded stance
speeds the clips imply (spec 4.2 says W02 confirms or corrects them): median / min / max / `fitAll` /
`inBand` (the range that puts every class's clip inside 0.75-1.5x; null = no single value does).

### What the table and the renders say (2026-11-30)
- Damage frames on the real bodies with the real props (`qc/moves_*.jpg`): lights 1/2, riposte, kicks and
  most heavies put the tip within 0.16 m of an opponent standing at 0.92 x strike range, dead ahead, arm extended.
  Short (> 0.2 m): S&S heavy overhead (0.40 m, 17 deg right: both Mixamo overheads end ~0.87 m ahead), axe-family
  light 2 (0.26-0.36 m), axe thrust stand-in (backhand, 0.27-0.35), minotaur light 3 / thrust stand-in
  (0.27 / 0.41), every polearm row (0.48-0.88 m: the polearm strike ranges are far beyond what any clip reaches).
- Axe-family clips are almost in place: lunge caps 0-0.27 m against the 0.55-0.95 m design (threat range shrinks).
- The authored thrust_1h_shield steps only 0.16 m before its lock-out: thrust lunge cap 0.19 m vs 0.90 design.
- Probe failures are design mismatches, not tooling: stance / run speeds vs clip speeds (see footworkFromClips),
  quick-step speed (5 m/s) beyond any stand-in, great-sword heavy spin travelling 2.0-2.3 m vs the 0.95 m cap.

## Authored clips (lane "authored-clips")

What the packs lack (thrusts, quick-steps, parry beat, shield punch, a trident guard), made by
`author_clips2.py` (+ library `author_core.py`) and proven by `author_qc.mjs` / `author_look.mjs` in the
bench. Progress, decisions, open problems: `progress_authored.md`. Bench numbers: `authored_qc.json`.

| step | command (from `games/colosseum`) | output |
|---|---|---|
| build | `blender -b --python tools/cast/author_clips2.py -- [clip ...]` | `assets/cast/clips/<clip>.glb`, `assets/cast/clips/authored.json`, merged `manifest.json`, `_work/authored/<clip>_report.json` |
| re-merge | `blender -b --python tools/cast/author_clips2.py -- --merge-only` (after any `build_clips.py` run) | `manifest.json` |
| measure + look | `node tools/cast/author_qc.mjs [clip ...] --bodies=a,b,c --sheets=first [--mount=xbot] --port=9777` | `authored_qc.json`, `qc/authored_<clip>[__<body>].jpg` |

- Same file contract as the Mixamo clips (the writer and measurements ARE build_clips.py's, loaded as a
  library): 65 rotation tracks + Hips translation, ground travel in the manifest, `"authored": true`.
- Every clip starts and ends exactly on a guard: `ss_guard_idle` frame 0 (shield classes), `ax_guard_idle`
  frame 0 (`*_1h`), `guard_2h_polearm` frame 0 (`*_2h`, `thrust_2h_polearm`).
- Weapon frame: authored in the bench's attach frame (viewer.js attachRule). `authored.json ->
  xbot_weapon_mount` gives it as a bone-local transform under each hand; because clip rotations are
  absolute on every bone, it points the weapon where the clip designed it on every body.
- Thrusts: use `strike.contact_t` (tip at 97 % of reach, in the cone) as the damage frame.
- Two-handed trident: the front hand lands 0.17-0.25 m off the shaft on real bodies (arm proportions);
  the runtime needs left-hand IK to the shaft line.

## Runtime (lane "runtime") — the new cast in the game, behind `?cast=new`

`runtime/view/cast.js` loads the bodies, clips and helmets above and drives them with `CastActor`
(same surface as the old `Actor`, plus `drive(fighter, dt)`); `?cast=old` or no parameter keeps the old cast.
State, resume commands, what still uses old assets, stand-ins and open problems: `progress_runtime.md`.
In-game measuring bench (the game's own Combat + BoutView stepped tick by tick): `ingame.mjs` /
`ingame_page.js` -> `ingame.json`, `ingame_report.mjs` (acceptance lines), `ingame_sheet.py` (contact sheets
`qc/_ingame_<slug>.jpg`).

## Kit (lane "kit") — weapons, shields, the net

Scripts: `model_kit.py` (Blender 5.1: model + bake + export + turntable, reuses `model_helmets.py` / `build_helmets.py`
helpers), `build_kit.py` (system Python: blazon paintings, net rope texture, gate), `kit_bench.py` (bench driver).
Outputs: `assets/props/kit/<piece>.glb`, texture variants `assets/props/kit/<piece>__<variant>_{basecolor,mr}.webp`,
`assets/props/kit/kit.json` (per piece: file, triangles, kb, lengths, grip / tip / base / guard / pommel, hand holds,
shaft line, shield grip bar and back surface, variants, weapon ids, users; `bodies.<slug>`: the measured mount frames);
bench measurements `tools/cast/kit_bench.json`; looks `qc/kit_<piece>.jpg`, `qc/kit_bench_<piece>.jpg`, `qc/_sheet_kit.jpg`.

| step | command (from `games/colosseum`) |
|---|---|
| paintings + rope texture | `python tools/cast/build_kit.py blazons` |
| measure the 11 bodies | `blender -b --python tools/cast/model_kit.py -- measure` -> `_work/kit/bodies.json` |
| build (all or some) | `blender -b --python tools/cast/model_kit.py -- build [piece ...]` (~2 min each, scutum ~5) |
| game mesh only | `blender -b --python tools/cast/model_kit.py -- low <piece> <out.png>` |
| body frames + conventions into kit.json | `python tools/cast/build_kit.py manifest` |
| gate | `python tools/cast/build_kit.py gate` (= `node tools/ingest_assets.mjs gate assets/props/kit`) |
| bench | rig Chrome on 9666, `python tools/cast/build_kit.py shots [piece ...]`, `python tools/cast/build_kit.py sheet` |

Pieces (all `made_with: blender-procedural`, one primitive, one MeshStandardMaterial, base colour + normal +
metallicRoughness 512 WebP, no emissive, Draco): swords `gladius` (rebuilt from `gladius_ornate.glb`, variants
`ornate` / `plain`; also the dimachaerus's second blade), `spatha` (rebuilt from `spatha_ornate.glb`), `sica`, `pugio`,
`rudis`; polearms `hasta`, `trident`, `contus`; heavy `labrys`, `scissor_blade`; shields `scutum` (variants
`red_wings` murmillo, `blue_bolts` secutor, `ochre_border` provocator, `oxblood` player), `parmula` (thraex),
`round_bronze` (hoplomachus), `cavalry` (eques), `practice_board` (tutor); net `net_bundle`, `net_disc`, `net_drape`
(alpha-tested rope texture, MASK cutoff 0.4, COLOR_0 tints the lead weights).

**Attach convention (the runtime drops each file in with NO per-weapon offset)**
- Weapons (and the net bundle, and a second sword): origin = the centre of the fist's grip; +Y along the blade /
  shaft toward the point; +X toward the fingertips = the edge; +Z = X x Y. Mount the file under the hand's grip
  frame exactly as `solveGrip` in `runtime/view/cast.js` / `attachRule("sword")` in viewer.js already builds it
  (hand joint + 0.075 m toward Middle1 + 0.028 m palm-side; +Y = knuckle line Pinky1 -> Index1 made perpendicular
  to the fingers; +X = toward the fingers). Left hand: the same rule with the left bones (`attachRuleKit("lgrip")`).
  The guard's underside is at y = +0.042..0.048 and the pommel below y = 0, so the fist sits UNDER the guard;
  `seatSword` / the bench's 0.191 / 0.311 m shift must NOT be applied to kit files.
- Polearms: same frame; the right (rear) hand at the origin; the shaft is the local Y axis (radius in kit.json);
  the left (front) hand belongs ON that line at y = 0.25..0.85 (typical 0.45) -- pull the left grip point onto
  the line (the authored two-handed clips leave it 0.17-0.25 m off on real bodies).
- Labrys: right hand at the origin, the left fist under it at y = -0.19..-0.08.
- Shields: origin = the forearm contact = the bench's shield frame (55 % LeftForeArm -> LeftHand, 0.075 m out of the
  back of the forearm); +Z out of the face; +Y up the long axis (thumb side); +X toward the elbow. The grip bar /
  hand loop is at (-0.18, 0, -0.108) along Y (measured left grip point on the six shield bodies: x -0.165..-0.196,
  z -0.099..-0.117); `back_surface` in kit.json describes the board's back for clearance tests.
- Scissor arm blade: origin = the LeftHand joint; +Y = LeftForeArm -> LeftHand; +Z = the back of the forearm
  (T-pose +Y); +X = Y x Z; parent LeftForeArm. Inner tube radii are in kit.json (`tube.inner_rx_rz`).
- Dagger at the belt: `kit.json -> bodies.<slug>.belt_dagger` (bone-local position + quaternion under mixamorigHips).
- Net disc: centre, flat in XZ, +Y up. Net drape: origin = the crown of the head (proxy 1.80 m), upright, turned with
  the fighter, scale by victim height / 1.80. Textures REPEAT; consider `alphaToCoverage` for distance.
- Variants: load the WebP with `flipY = false`; base colour `SRGBColorSpace`, metal/rough `NoColorSpace`; set
  `material.map` / `metalnessMap` + `roughnessMap` on a clone of the file's material.

**Bench** (viewer.js, additive): `?kit=1` (the type's full kit; any part overridable by `weapon`, `shield`, `offhand`,
`belt`, `arm`, `blazon`, `wvar`, `drape=1`); names the old stand-in maps do not know resolve to the kit without
`kit=1`. `__CAST__.kit({...})`, `kitProbe()` (body vertices through the blade / shaft / board, left grip -> bar,
left grip -> shaft line, hand outside the scissor tube), `kitInfo()`; cameras `lhand`, `shieldBack`, `kitWide`.
Scutum and parmula boards stand 15 mm off the arm and are yawed 12 deg (elbow side away) inside the file: that took
board penetration by the left arm from 12-209 vertices to 0-1 (kit_bench.json). Cameras also `lhip` (dagger).
What was looked at and what is still wrong: `progress_kit.md`.

## Beasts (lane "beasts") — leopard, tiger, lion, warhorse, aurochs

Script: `tools/cast/build_beasts.py` (Blender + system Python), helpers `beast_glb.py` (GLB surgery, Draco via
Blender's `extern_draco.dll`, key reduction, pose comparison), `beast_paint.py` (texel rasteriser + 3D
procedural paint), `beast_author.py` (authored cat clips), `beast_bench.js` (bench). Outputs
`assets/beasts/{leopard,tiger_opt,lion,aurochs}.glb`, `assets/mounts/warhorse_tex.glb`, `assets/beasts/beasts.json`;
scratch `_work/beasts/`; renders `qc/beast_<species>_*.jpg`. Progress / open problems: `progress_beasts.md`.

| step | command (from `games/colosseum`) |
|---|---|
| sources from git HEAD | `python tools/cast/build_beasts.py src` |
| everything | `python tools/cast/build_beasts.py all [species ...]` |
| one stage | `blender -b --python tools/cast/build_beasts.py -- prep <species>`; `python tools/cast/build_beasts.py paint|assemble|check|look <species>` |
| bench | rig Chrome on its port, then `python tools/cast/build_beasts.py shots [species] --port=N` |

**How a file is made**: the output is assembled from the SOURCE glTF JSON — nodes, skin (inverse bind matrices)
and clips are the source's — with a new Draco primitive, one lit material and a WebP base colour. Blender only
supplies geometry (UVs, smoothed bodies, mane/tack/horn edits, their weights) and an AO bake; new geometry is
modelled on the standing pose and taken back to bind space by inverting the skin per vertex. Animation keys go
through a tolerance reduction (0.12 deg / 0.035 % of size, translations measured in the parent's space), int16
rotations, two shared bufferViews. `check` compares every clip with the source at 20 times (rotation of each
joint's skinning motion and joint world position).

**Conventions for the runtime**: all five face **+Z** (cats via a `<species>_facing` root node); the Actor's
bone-span sizing still applies (`length_m` in beasts.json). Clip maps per species are in `beasts.json ->
species.<s>.clip_map` (the cats use the authored `stand_idle` / `flinch` / `death_side`).
Bench: `viewer.html?beast=<file>&beastSpecies=<s>&beastClip=<clip>&beastT=<s>&cam=beastFight|beastClose|beastSide`,
`window.__CAST__.beast` (`load`, `play`, `setTime`, `probe`, `render(cam)`); the game's material repair is
emulated unless `beastRepair=0`.

## Showcase (lane "showcase", 2026-12-01) — the player's man between bouts

`runtime/view/showcase.js` (+ `buildShowcaseActor`, `CastActor.standEasy / idleTime / drill / idleClip` and the
`live: false` option in `runtime/view/cast.js`; wired in `runtime/boot.js` as `showcase`). Under the new cast the
title / ludus / armoury fighter is the player's own cast body, clips and kit, built by the same rules a bout uses
(`slugFor`, `castClassFor`, `kitPlan(isPlayer)`, helmet only with a galea), rebuilt whenever the loadout changes
(polled every 0.25 s + `syncHeldGear`). He is not in `_LIVE` (no bout fighter sees him). `?cast=old` = the old
showcase exactly as before; if the cast cannot build him, the old man stands in (`fallback`).

Camera: title, bout list, settings, credits, result card = boot's wide camRig orbit (he is small, the mood shot);
ludus hub and armoury = hero shot, lens on the sun side, he turns his sword side toward it, framed head to feet
in the widest strip of the viewport no panel covers (measured with `elementFromPoint`, 64 columns x 3 rows);
SMITH = knees-up close-up; TRAINING = wider, a cut then a block as it opens. 1.1 s glides between shots; drag in
the free strip turns him. The title tiger is hidden while the lens is on him.

Stance: `ss_idle_relaxed` looks round over its shoulder from 1.5 to 2.7 s, so the showcase plays only its first
1.3 s to and fro (`IDLE_WINDOWS`); other idles as authored.

API for the menus — `window.__FFG3D__.showcase`: `focus("hub"|"arms"|"smith"|"training"|null)`,
`preview(id | {kind,id} | null)` (an unbought item on him), `hover(item|null)` (debounced preview),
`drill("cut"|"block")`, `rotate(rad)`, `setFreeRect({left,right}|null)` (px; declare the free strip instead of
measuring), `setIdle({name,from,to,rate}|null)` (test), `state()`.

Rig: `tools/rig/showcase_tour.mjs` (every screen x sizes, fresh or `--kit`, `--cast=old`; waits on the glide by
state), `showcase_burst.mjs`, `showcase_pose.mjs` (single frames of candidate stance clips), `showcase_sheet.py`.

### The player's own body and armour (fix-up after the critic, 2026-12-01)

The critic found that armour he buys did not show: the bodies wear their armour baked in, and the old rule
(his matched armatura's body, else the murmillo) could only show a whole matched kit — a manica or ocreae
alone changed nothing, the lorica turned him into the bare-chested secutor, and a fresh player wore a scale
shoulder and a greave he did not own. Now (bouts and showcase alike, `cast.js playerOwnBody / slugFor`):

- **One body of his own**: `PLAYER_BODY = "retiarius"` (belt, loincloth, five-finger hands; the only body
  with no greaves, sleeve or cuirass — its one leftover is the small galerus on the LEFT shoulder, fused
  into the mesh: one welded piece, `tools/rig/galerus_probe.js`, so it cannot be dropped cleanly).
  Without `assets/cast/player_fits.json` the old rule holds.
- **Galea**: the murmillo's crested galea (the shop's picture) fitted to this body by
  `blender -b --python tools/cast/fit_player_helmets.py -- retiarius` → `assets/cast/player_fits.json` (all seven
  helmets, build_helmets' own fit + scalp/hair hide; crown taken as the stature — the bodies' bare-head
  convention — because the curls fooled the crown search; no poke-growth, the curls are hidden instead).
- **Manica, ocreae, lorica** are real geometry made at runtime on that body (`runtime/view/armour.js`):
  slab-wise convex hulls of the body's own vertices give the envelope, the piece is modelled a few mm out
  (iron lames with rolled edges and rivets; bronze greaves with shin ridge, knee boss and calf straps; ~1,100
  overlapping bronze scales on a leather backing up to a collar), and each vertex takes the skin weights of its
  six nearest body vertices, so it moves with the skin in every clip. Built once per body (~70-250 ms each),
  shared; diagnostics `__FFG3D__.cast.playerArmour`, `__FFG3D__.cast.armourDiag`.
- **Pose between bouts** (CastActor layers the showcase switches on; never in `sim` mode, eased off for a
  drill): `shieldRest` — the shield upright at his left side, face out (a scutum across the chest hid him
  for half of every idle cycle); `bladeRest` — a one-handed blade low at his right side (it crossed his face
  and visor); `lookAt` — head and neck turn toward the lens (the idle glanced over his shoulder). A
  spearman with a shield lets go of the shaft with his left fist for it.
- Framing also keeps his feet above a low panel in the free strip (`_lowPanelTop`: the armoury's
  pointer-events:none mobility bar stood over his shins), and a strip down to 6 % of the width is used
  before falling back to the centre (at 1280x720 the ludus card leaves ~11 %).

Rig: `showcase_armour.mjs` (buy/equip step by step, photograph each, `--close` for chest/legs/back looks),
`showcase_kit.mjs` (one kit, one screen, `--eval`).
