# Colosseum: Sands of Glory — Presentation Direction

Written 2026-11-30 by the presentation director (art, lighting, effects, framing, interface).
Read-only pass: nothing in the game was changed, Chrome was not started. This file is the only output.

**How to read the evidence labels**

- **verified** — I read the file or measured the photograph in this session.
- **audit** — taken from `deliverables/audits/colosseum-2026-11-29/audit_text.txt` (measured there, not re-measured).
- **inferred** — follows from code I read, not observed running.
- **estimate** — a GPU cost I could not measure (no browser). Every estimate must be replaced by a `toggles.mjs` number before the item is called done.

Line numbers are from the working tree on 2026-11-30 while fix 1 was still editing `boot.js`, `post.js`, `vfx.js` and `colosseum.js`. They will drift; the identifier next to each one will not.

Photographs are named relative to `deliverables/audits/colosseum-2026-11-29/evidence/`.

**Budget every item is held to (after fix 1):** Intel UHD, 2560x1330 window, ~1400x730 internal picture, display rate held in a duel: about 16 ms of GPU time. The audit measured 16.6 ms for the current look after the five fix-1 changes (audit §3), so today there is no spare time at 60 Hz. This spec therefore *removes* more cost than it adds on the integrated tier; the ledger is in §10.

---

## 1. Why it looks bad today

Causes in order of weight. The first four are in the picture in every single frame, on every GPU.

### 1.1 The grade pass paints every dark pixel orange and removes all blue (verified, measured)

- Photographs: `shots/ab_t2/C_afternoon_full.jpg` (the best-case "afternoon, full resolution" frame), `shots/ab_t2/A_shipped_full.jpg`, `shots/vis2_c3/02_full.jpg`, `report_images/joust.jpg`.
- Measured on those JPEGs: the inside of a closed gate, which is drawn pure black (`gates.js:43`, `MeshBasicMaterial 0x080604`), comes out **RGB (58, 34, 0)** in afternoon, **(58, 34, 0)** in morning and **(71, 42, 0)** at dusk. Share of pixels with a cool hue: **0 %** in all four frames tested; share with a warm hue: **100 %**. The white-marble podium wall measures hue 35°, saturation 0.69-0.88 — mustard. Shaded sand measures hue 18-22° — brown, where real open shade under a blue sky is blue-grey.
- Code: `runtime/view/post.js` `GradeShader` (fragment `main`, ~lines 119-129). It runs on **linear HDR before tone mapping** and does three things that are wrong there:
  1. `c += vec3(uWarmth, uWarmth*0.62, uWarmth*0.18) * (1.0 - luma)` with `uWarmth = 0.055` — adds (0.055, 0.034, 0.010) linear to black.
  2. `c = (c - 0.5) * uContrast + 0.5` — contrast pivots on linear 0.5 (mid-grey is 0.18), so it subtracts ~0.027 from every dark value. Blue goes negative and is clamped to 0; red and green survive.
  3. `uDust` adds a further warm lift that grows through the bout (`boot.js` `post.setDust`, ~line 1462).
  Result after ACES: black becomes saturated orange. Working the pass through by hand for a black input at exposure 1.08 gives about (34, 9, 0) with the dust term at 0 and about (49, 25, 0) with it at 0.3; the photographs measure (58, 34, 0) — the same hue and the same zero blue (the dust level in the photographs is not known).
- This single pass is why the game is one hue. No lighting change can fix it while this pass runs.

### 1.2 Fighters are small, seen from above, against a blank wall and a blank floor (verified)

- Photographs: `shots/ab_t2/C_afternoon_full.jpg`, `shots/ab_t2b/C_afternoon_full.jpg`, `shots/t1_again/03_full.jpg`.
- In those frames the player is about 180 px and the opponent about 230 px of a 665 px frame: **roughly 27-35 % of frame height** (read off the images, not measured by a probe). About 60 % of the frame is empty sand. The sky, the velarium and the rim of the building are never in a fight frame.
- Code: `runtime/view/bout.js` `CombatCamera.update` (~lines 1036-1078): distance `6.2 + sep*0.55` m, height 2.9 m, look-at height 1.15 m, FOV 52° (`boot.js` ~237). From the arena centre the top of the building is 26-30° above the horizon, and this camera's frame tops out about 12° above it, so only stone and crowd can ever be behind the fighters (inferred from the spec dimensions).
- What is behind the fighters in every frame is the podium: a 4 m flat band with no relief, no colour, no banners (`colosseum.js` `_buildPodium`, ~427-459 — three plain rings), and a gate that reads as a black rectangle (`gates.js` `_makeGate`, void box ~83-87).

### 1.3 In two of the four lighting presets the sun never touches the sand (verified by geometry, matches photographs)

- Photographs: `report_images/shipped_first_bout.jpg`, `report_images/shipped_lowres_morning.jpg`, `report_images/blue_panther.jpg` (morning); `report_images/melee7.jpg`, `shots/vis2_c3/02_full.jpg` (dusk).
- I modelled the wall, cavea, podium and velarium shadow analytically from `arena_spec.js` and `colosseum.js` dimensions (attic top 45.4 m at 94 x 78 m; sail at 51.4 m covering the east-south-west 55 % of the ring with its inner edge at 40 x 34 m):

  | Shipped preset (`arena_spec.js:141-152`) | Playable sand in sun | Centre circle (r < 15 m) in sun |
  |---|---|---|
  | morning (az 1.05, el 0.42) — ranks Tiro | 7 % | 0 % |
  | midday (az 0.30, el 1.18) — Gregarius | 79 % | 100 % |
  | afternoon (az -0.85, el 0.62) — Veteranus, Primus | 84 % | 100 % |
  | dusk (az -1.35, el 0.32) — Champion, Legend | 0 % | 0 % |

  The model agrees with the three photographs I can compare it to (morning all shade, afternoon about a third shaded, dusk all shade).
- So a new player's first four bouts and all champion bouts are lit by the hemisphere light and the environment map only: no key, no form shading, no cast shadow. `boot.js` `TOD_BY_RANK` (~592) maps ranks to these presets. Fix 3 is queued for this; §3 gives it the numbers.

### 1.4 Nothing ties a fighter to the ground (verified)

- Photographs: `report_images/floating_feet.jpg`, `shots/pose_t2/on1_1.jpg`, `report_images/shipped_first_bout.jpg`.
- In shade there is no shadow under a fighter at all (the sun is blocked, and there is no contact shadow anywhere in the code — `sky.js` has one directional light and one hemisphere light). In sun the only grounding is the sun shadow map, which covers 124 m (`sky.js` `S = 62`, ~84) — 6 cm per texel at 2048 and 12 cm at the 1024 the integrated budget now uses (`boot.js` `BUDGET`, ~164-171), with a 1-tap filter. A foot is 10 cm wide.
- The sand mesh itself undulates ±9 cm (`colosseum.js` `_buildSand`, ~395-399: 0.045 + 0.035 + 0.012 amplitudes) while every actor is placed at y = 0 (`bout.js` `spawn`, `actor.pos.set(fighter.x, 0, fighter.z)`, ~257). Up to 9 cm of the float/sink is the floor, before any animation error (inferred; the audit measured -17 to +33 cm in total).

### 1.5 The fighters are built from parts that do not belong together (verified)

- Photographs: `report_images/floating_feet.jpg`, `report_images/overlays_off.jpg`, `report_images/strike_frame_tpose.jpg`, `shots/verify/corpse_7.jpg`.
- What is on screen: a textured body; a 35,130-triangle sculpted helmet (audit appendix A); and beside them **untextured primitives** — greaves made from an open cylinder plus a half-sphere (`equipment.js` `makeOcrea`, ~146-175), a skirt that is a cone frustum (`makeSubligaculum`, ~218), a belt that is a cylinder with sphere studs (`makeBalteus`, ~204), flat-coloured through vertex colours on one shared material (`ARMOUR_MAT` roughness 0.44 metalness 0.72, ~29). The shield is a procedural board (`actors.js` `makeScutum`, ~1142). Pure-white leg wraps on the thraex are part of the body texture and blow out.
- Hands are open and flat on every weapon (24 bones, no fingers — audit appendix A).
- Metal has nothing bright to reflect: the environment probe is rendered into an 8-bit cube (`sky.js` `bakeEnvironment`, `new THREE.WebGLCubeRenderTarget(512)`, ~130, no `type`), so the sky and sun clip at 1.0 and no helmet or blade ever produces a highlight strong enough to bloom (inferred from three's default target type).
- Body materials are forced to one roughness, 0.78, metalness 0 (`actors.js` `repairMeshyMaterial`, ~143-162): skin, leather, cloth and painted-on metal all respond to light identically.
- The new cast (bodies with belt, skirt, arm guard and greave modelled in, 65 bones with fingers) removes most of this — but only if the equipment code stops dressing them a second time (§4).

### 1.6 The sand is one flat colour with two visible artefacts (verified)

- Photographs: `shots/ab_t2/A_shipped_full.jpg` and `shots/t1_again/03_full.jpg` (concentric rings across the whole floor); `shots/ab_t2b/C_afternoon_full.jpg` and `games/colosseum/tools/shots/x_armoury.png` (a star-burst at the arena centre).
- Rings: `sand.js` `SAND_FRAG` (~244-246) draws `sin(ring * 96.0)` as perfect concentric ellipses over the entire floor. It reads as a rendering fault, not as raked sand.
- Star: the floor is a `RingGeometry(0.0015, 1, 128, 24)` (`colosseum.js` ~385) — 128 slivers meeting at a 6 cm hole, then `computeVertexNormals()` and a tangent-space normal map on top (inferred cause).
- Colour: one peach tone edge to edge (sunlit sand measured hue 30°, saturation 0.38). No trodden lanes, no darker damp patches that read at fight distance.
- Cost: the audit measured the sand as the most expensive surface per pixel (plain material saved 9.1 ms, 16 %). The shader runs two 4-octave noise functions and samples the damage texture twice (`SAND_FRAG` and `SAND_ROUGH`).

### 1.7 Hit effects are dots and flat shapes (verified)

- Photographs: `report_images/strike_frame_tpose.jpg` (red dots hanging in the air), `report_images/blue_panther.jpg`, `shots/vis2_c3/02_full.jpg` (grey-white balls for dust; a wireframe dome for the net).
- Code: `vfx.js` — one unlit soft-disc material for everything (`MeshBasicMaterial`, ~51-55). Blood is 10-26 discs of 3.5-9 cm thrown in a full circle (`blood`, ~93-111) — not along the blow. Dust is pale discs. Sparks are 8-22 dots; there is no flash. The "weapon arc" is a flat wedge at chest height that allocates a new `BufferGeometry` every swing (`cleaveArc`, ~396-398 before fix 1). The net on a caught fighter is a wireframe hemisphere (`bout.js` `makeNetDome`, ~114-125). Wound marks are 4.5 cm squashed spheres (`makeWoundPatch`, ~106).
- Unlit particles are the same brightness in sun and in shade, which is why blood glows in the morning frames.
- `VFX` is constructed *after* `prewarmShaders()` (`boot.js` ~466 then ~473), so the particle material is never pre-warmed. This matches the audit's "two shader programs still compiled mid-fight at the first hit (74 ms and 196 ms)" (inferred link).

### 1.8 Beasts and the horse are the wrong assets (verified from the files)

- `report_images/blue_panther.jpg`, `report_images/joust.jpg`. Detail and causes in §9.

### 1.9 The interface is system-font text and 1-pixel rectangles at fixed pixel sizes (verified)

- Photographs: `shots/ab_t2/A_shipped_full.jpg` (player bar 205 x 9 px in a 1280-wide capture; opponent name unreadable), `shots/vis_c3/02_crop.jpg` (verdict: a black box with four rows of text), `shots/03_card.jpg`, `shots/02_after_begin.jpg`.
- Code: every size in `hud.js` is a literal pixel value in an inline style (~23-89): health bar 330 x 15 px, opponent bar 9 px, crowd favour **4 px**, guard compass pinned at `left:378px`. Font is Georgia everywhere (`hud.js:24`, `menu.js:52`, `armoury.js:50`). Menus are `rgba` rectangles with a 1 px border (`menu.js` `css.panel`, `css.btn`, ~27-33). `assets/ui/` is empty. The armoury is a fixed `308px 1fr 400px` grid (`armoury.js:53`), which cannot fit a phone.

### 1.10 What is still wrong in the two best frames

**Title screen** (`report_images/title.jpg`, `shots/01_title.jpg`) — the composition and mood are right; keep them. Still wrong: the menu overlay darkens the edges to 94 % black (`menu.js` `_title`, ~149), so most of the arena is invisible; two gate voids show as hard black boxes, one directly behind the logo (`shots/title_qlow.jpg`); the fighter and the tiger are specks; the near-row spectators are grey mannequins; no sky, sun or awning is in the shot; the buttons are flat rectangles.

**Afternoon at full resolution** (`report_images/fullres_afternoon.jpg`, `shots/ab_t2/C_afternoon_full.jpg`) — the sun and the sharpness are right. Still wrong: everything in §1.1 (orange blacks, mustard wall, brown shade); the wall behind the fight is a blank band with a black rectangle in it; fighters are about a third of frame height; primitive greaves and skirt; open hands; the centre star on the sand; the HUD is too small to read.

---

## 2. The target look

**In one paragraph a builder can hold:** hard Mediterranean sun on pale gold sand, with blue-violet shade. Two oiled, bronze-and-leather fighters fill almost half the height of the frame, each standing in his own dark contact shadow with a long sun shadow raking away from him. Behind them, always: a red-and-marble podium wall with hanging banners, striped awnings over white-toga senators, and a wall of crowd that moves. Steel flashes white when it meets a shield; dust comes off every hard step; blood goes where the blade sent it and stays on the sand. The picture has three separated colours at all times — warm light, cool shade, and saturated red — and true blacks.

**Four reference frames (described; these are what screenshots are judged against)**

1. **The duel at fight distance.** Camera 4.6 m back at shoulder height, slightly to the player's right. Player on the left third, seen from behind and to the side, 45 % of frame height; opponent on the right-centre, facing us, 40 %, helmet crest and shield blazon readable. Both pairs of feet and both ground shadows in frame. The sun comes from one side, so each body has a lit side, a shade side and a thin bright rim. Top quarter of the frame: podium cornice, a banner, awning stripes, crowd. Sand is no more than half the frame.
2. **The hit.** A blocked blow: a white-hot flash the size of a hand at the contact point for two frames, 15-20 sparks streaking away along the blade's direction, the shield arm visibly driven back, a puff of dust at the defender's rear foot. A wounding blow: a tight fan of blood leaving the body in the direction of the cut, a brief red mist at the wound, a dark elongated stain appearing on the sand a quarter-second later, a short pale trail still hanging behind the blade.
3. **The kill.** Slow motion, camera low (1.2 m) and side-on, shooting toward the sun so both bodies are rim-lit and the dust is back-lit. The loser falls; a ring of dust lifts where he lands and drifts. The winner stands over him. The upper third of the frame is crowd on its feet with white cloths waving, and sky.
4. **The entrance.** From inside the gate tunnel: dark stone frame, the doors swing open onto blinding sand. The camera walks out behind the fighter and tilts up: the bowl, 18,000 people, the striped velarium against a blue sky, shafts of light through the dust. This is the only place the whole building is shown; it has to land.

---

## 3. Lighting

Lighting is four parts that are always present: **sun key**, **sky fill**, **rim**, **ground shadow**. Light *count* never changes at runtime (doctrine §3: light count is a shader-permutation key): one `DirectionalLight`, one `HemisphereLight`, plus on the discrete tier a fixed pool of four `PointLight`s that sit at intensity 0 when unused.

### 3.1 The rule that makes the presets work

For every preset, the centre circle of the arena (radius 15 m) must be 100 % in direct sun, and between 8 % and 25 % of the playable sand must be in wall shadow so the hard diagonal is in the picture. Sun azimuth stays in the arc where there is no sail overhead (azimuth between -2.8 and -0.1 rad), except midday, where the sun is high enough that the sail's shadow only reaches the east end.

Add to `sky.js` an exported pure function `sunlitAt(x, z)` (ray against the podium cornice ring at 4.0 m, the cavea top ring at 28.96 m, the attic cornice ring at 45.4 m and the sail annulus at 51.4 m — about 25 lines; the prototype I used is described in §1.3). It is used by the ground shadow, the dust colour, the shafts and the kill camera, and by a unit probe that asserts the rule above for all four presets.

### 3.2 Presets — replace the four rows in `ARENA.timeOfDay` (keys unchanged; `TOD_BY_RANK` unchanged)

Starting values. They are tuned against the measured targets in §3.7, not by eye alone.

| Field | morning (Tiro) | midday (Gregarius) | afternoon (Veteranus, Primus) | dusk = golden hour (Champion, Legend) |
|---|---|---|---|---|
| azimuth / elevation (rad) | -2.45 / 0.72 | 0.30 / 1.18 | -0.85 / 0.66 | -1.57 / 0.62 |
| model: sand lit / centre lit | 93 % / 100 % | 79 % / 100 % | 91 % / 100 % | 79 % / 100 % |
| `sun` colour, `intensity` | 0xfff1dc, 3.0 | 0xfffaf0, 3.4 | 0xffe2b8, 3.1 | 0xffa95e, 3.3 |
| `ambient` (hemisphere sky colour) | 0x9fc3f5 | 0xa8c8f2 | 0x8fb0e8 | 0x6f7fd0 |
| `ground` (new: hemisphere ground colour) | 0xc9b089 | 0xd8c095 | 0xcfae7c | 0xb98a5c |
| `hemi` (new: hemisphere intensity, explicit) | 0.85 | 1.00 | 0.90 | 0.75 |
| `env` (new: `scene.environmentIntensity`) | 0.8 | 0.8 | 0.8 | 0.8 |
| `zenith` / `horizon` (new, sky dome) | 0x2f6fd0 / 0xcfe0ee | 0x2b66c8 / 0xdfe6ea | 0x2a5db8 / 0xe6d9bf | 0x27356e / 0xf0a868 |
| `fog` colour, near-far (m) | 0xd5e0e8, 60-420 | 0xdde3e6, 70-480 | 0xdccfb6, 60-420 | 0xd69a72, 50-360 |
| `exposure` | 1.00 | 0.92 | 1.00 | 1.06 |
| `rim` colour, strength (new) | 0xcfe4ff, 0.55 | 0xe6f0ff, 0.45 | 0xffe9c8, 0.60 | 0xffc890, 0.80 |
| `shadowTint` (new, ground-shadow multiply) | 0.42, 0.47, 0.60 | 0.46, 0.49, 0.58 | 0.40, 0.44, 0.58 | 0.36, 0.36, 0.56 |
| `haze` / `shafts` (new, 0-1) | 0.35 / 0.5 | 0.25 / 0 | 0.45 / 0.35 | 0.70 / 0.8 |
| `torches` (new) | off | off | off | on |
| crowd impostor dim (`boot.js` `dim` table) | 1.0 | 1.0 | 1.0 | 0.85 |

Notes:
- "Dusk" becomes a golden hour: the sun is higher than a real one because below about 0.57 rad the wall shadow takes the centre of the sand (model). The colour, the long shadows, the violet shade and the lit torches carry the hour. The old comment block in `arena_spec.js` ("DUSK IS AMBIENT-LIT BY GEOMETRY") is replaced by this rule. This is an owner-taste point; see the decision list.
- `sky.js` `setTimeOfDay` changes: read `ground`, `hemi`, `zenith`, `horizon`, fog near/far from the preset instead of deriving hemisphere intensity and zenith from elevation (~205-213); set `scene.environmentIntensity = p.env`.
- The hemisphere light is the cool fill. If shade does not come out cool after §3.5 lands, raise `hemi` and lower `env` — do not add a light.

### 3.3 Sun shadow

| | Integrated tier | Discrete tier (high / ultra) |
|---|---|---|
| Map | 2048, **static**: `sun.shadow.autoUpdate = false`, `needsUpdate = true` on preset change, at bout start, and on any frame a gate, lift or the joust barrier is moving | 2048 (ultra 4096), dynamic as today |
| Filter | `VSMShadowMap`, `shadow.radius = 4`, `blurSamples = 8` (blur runs only when the map is re-rendered; one tap per lit pixel afterwards). Fallback if VSM light-bleed shows on the seating: `BasicShadowMap`, still static | `PCFSoftShadowMap` as today |
| Casters | Arena only. Fighters, beasts, props: `castShadow = false` | Everything, as today |
| Frustum | unchanged (`S = 62`, near 20, far 420); `bias = -0.0005`, `normalBias = 0.035` | unchanged |
| Per-frame cost | none (no shadow pass) | as today |

Fighters still *receive* the arena shadow on both tiers: walk into the shade and you go blue.

### 3.4 Ground shadow for fighters — new `runtime/view/ground_shadow.js`

One 512 x 512 two-channel render target, redrawn every frame, sampled by the sand shader. It replaces fighter shadow-map casting on the integrated tier and adds contact shadows on every tier.

- **Window:** top-down orthographic, 24 x 24 m, centred on the midpoint of the player and the nearest living foe, snapped to whole texels (4.7 cm) so it does not shimmer. Fade to "no shadow" over the outer 1.5 m.
- **R channel — cast shadow (integrated tier only):** every actor root (bodies, kit, beasts, horse, corpses) is on layer 2. Draw layer 2 with one override material: black, skinned, whose vertex shader moves each world position along the sun ray onto y = 0 (`p.xz -= (L.xz / L.y) * p.y; p.y = 0`, L = direction to the sun). Clear to white first.
- **G channel — contact shadow (all tiers):** one `InstancedMesh` of soft discs drawn with a colour mask into G: per fighter two foot discs (radius 0.16 m, strength 0.55 when the foot bone is within 3 cm of the ground, fading to 0 at 30 cm) and one hip ellipse (0.45 x 0.32 m along facing, strength 0.30). Beasts: one disc per paw (0.12 m) plus a body ellipse sized from the actor's length. Corpses: one 1.7 x 0.6 m ellipse, strength 0.45. Foot bones by name (`LeftFoot|RightFoot|mixamorig.*Foot`), so it works on the old and the new rig.
- **Sand shader** (`sand.js`): add `#include <shadowmask_pars_fragment>`; `float sunVis = getShadowMask();` then, after the damage layer:
  `col *= mix(vec3(1.0), mix(uShadowTint, vec3(1.0), castR), sunVis); col *= mix(vec3(0.55, 0.52, 0.55), vec3(1.0), contactG);`
  Cast shadow only darkens sand that the arena shadow says is in sun, so there is no double shadow inside the wall's shade. Sample with a 4-tap average.
- **`shadowTint` tuning rule:** a fighter's cast shadow on sunlit sand must measure within ±6 % (sRGB value) of wall-shaded sand in the same frame.
- **Sand flatness:** in `colosseum.js` `_buildSand`, multiply the three height terms by 0.25 (max ±2.3 cm). The relief the eye sees comes from the normal map.
- **Not delivered on the integrated tier:** fighters do not shadow each other or themselves. Accepted.

### 3.5 Tone mapping and grade — rewrite the end of the post chain

Keep ACES Filmic and the per-preset exposure. Replace the `GradeShader` pass **and** `OutputPass` with one `FinalPass` (one full-screen pass fewer than today):

1. Integrated tier: FXAA on the HDR input (the existing `fxaa()` function, unchanged).
2. Add bloom (see below).
3. Exposure, ACES Filmic, convert to sRGB — the same chunks `OutputPass` uses.
4. Grade **in display space, after tone mapping**:
   - split tone: `c += vec3(-0.010, 0.0, 0.018) * (1.0 - smoothstep(0.0, 0.45, l)) + vec3(0.015, 0.006, -0.012) * smoothstep(0.55, 1.0, l)` (cool shadows, warm highlights);
   - contrast: `c = mix(c, c*c*(3.0 - 2.0*c), 0.18)`;
   - saturation 1.08 (minus up to 0.30 from `setDanger`, as today);
   - dust: `c = mix(c, uDustColor, uDust * 0.10 * (0.4 + 0.6*l))` — a veil, never a black lift above 0.02;
   - vignette 0.30 (today 0.42) plus the existing punch and danger terms;
   - ±0.5/255 hash dither.
5. **Hard rule, tested:** an input of 0 must leave the pass at or below 6/255 in every channel with `uDust = 0`.

Delete `uWarmth`. The warm bounce it faked now comes from `ground` in the hemisphere light.

**Bloom.**
- Discrete tier: `UnrealBloomPass` as today, threshold raised from 0.86 to 1.0, strength 0.30.
- Integrated tier: replace `UnrealBloomPass` with a three-level chain inside `post.js`: bright-pass + 13-tap downsample to 1/4 resolution, downsample to 1/8 and 1/16, two tent upsamples, added in `FinalPass` at strength 0.22, threshold 1.0, soft knee 0.5. Five small passes over 1/16 + 1/64 + 1/256 + 1/64 + 1/16 of the pixels.
- Only speculars, sparks, the block flash, torch flames and the sun disc may bloom. Sunlit sand must not.

**Environment probe** (`sky.js` `bakeEnvironment`): `new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType })` instead of an 8-bit 512 cube. Bronze and steel then reflect an unclipped sky and sun and can reach bloom. Re-bake only on preset change (as today).

### 3.6 Rim light — in the fighter shader, not a light

A shared patch (`actors.js`, new `applyFighterShading(material)`, `customProgramCacheKey = "ff_fighter_v1"`) on every body, kit, beast and horse material, inserted at `#include <emissivemap_fragment>`:

```
float rimF = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.0);
float rimSide = saturate(dot(normal, uRimDirView) * 0.5 + 0.5);
totalEmissiveRadiance += uRimColor * uRimStrength * rimF * rimSide;
```

`uRimDirView` = the sun direction in view space blended 50 % toward "from behind the subject" `(0, 0.3, -1)`; one shared uniform object updated once per frame from the preset's `rim`. Skin uses strength x 0.6. This guarantees an edge on every fighter in every preset, in sun or shade, at no measurable cost.

### 3.7 Measured targets for lighting and grade (gameplay camera, default settings)

Taken from a screenshot by the look probe (work item PD-00). Today's values in brackets.

| Region | Target | Today |
|---|---|---|
| Closed-gate void / darkest 1 % of the frame | max channel ≤ 20, \|R-B\| ≤ 8 | (58, 34, 0) |
| Sunlit sand | hue 32-44°, sat 0.22-0.38, value 0.78-0.88 | 30°, 0.38, 0.76 |
| Wall-shaded sand, morning/midday/afternoon | hue 200-270°, sat 0.06-0.22, value 0.36-0.50 | 18-22°, 0.20, 0.38-0.47 |
| Wall-shaded sand, golden hour | hue 225-300°, sat 0.10-0.28 | 22°, 0.46 |
| Podium marble in sun | saturation ≤ 0.28 | 0.69-0.88 |
| Cool-hue pixels in the frame (daytime) | ≥ 12 % | 0 % |
| Player torso, lit side / shade side | value ≥ 0.60 / 0.22-0.40 | not measured |
| Fighter cast shadow vs wall shade on sand | within ±6 % value | no cast shadow in shade presets |

### 3.8 Integrated tier: keeps and drops

**Keeps:** sun key with the static soft arena shadow; hemisphere fill; HDR environment reflections; shader rim; ground-shadow target (cast + contact); one-pass FXAA + ACES + grade; three-level bloom; fog; 12 haze sprites; 3 shaft cards; torch flames as emissive sprites.

**Drops:** multisampling (fix 1); the per-frame shadow pass; fighter-on-fighter and self shadows; soft PCF; the five-level bloom; torch point lights; pixel ratio above 1.0 (fix 1); anisotropy 8 on sand (use 4); haze 24 → 12 sprites; crowd cloth sprites 300 → 120.

---

## 4. Fighters

### 4.1 Materials (new cast)

Export every body and every prop as `MeshStandardMaterial` — strip `KHR_materials_specular` and `ior` in the export so three does not build `MeshPhysicalMaterial` (the old bodies arrive that way: reviewer finding, `reviewers/assets-delivery.json`).

Each body ships three maps: albedo 1024² (WebP), normal 1024² (WebP), and an **ORM** 512² (R = baked AO, G = roughness, B = metalness). If the Meshy source has no usable roughness/metal maps (unknown — see §11), paint a four-region mask in Blender (skin / leather / cloth / metal) and bake the ORM from this table:

| Surface | Base colour guide | Roughness | Metalness | Notes |
|---|---|---|---|---|
| Skin (oiled) | from texture; no pure white, max albedo value 0.80 | 0.50-0.58 | 0 | rim x 0.6; this is what gives the sweat sheen in sun |
| Leather (belts, straps, manica backing) | 0x4a3221 - 0x6b4a30 | 0.62-0.72 | 0 | |
| Cloth (skirts, tunics, plumes, wraps) | saturated identity colour; whites capped at 0xd8d2c4 | 0.90-0.95 | 0 | the thraex wraps and eques skirt must not blow out |
| Bronze | 0xc9a063 (worn), 0xe0b76a (polished boss/crest) | 0.32-0.42 | 1.0 | |
| Iron / steel armour | 0x8e9196 | 0.38-0.50 | 1.0 | |
| Blade | 0xc8ccd2, darker fuller | 0.22-0.28 | 1.0 | the brightest glint in the frame |
| Wood (rudis, shafts, shield backs) | 0x7a5a36 | 0.75 | 0 | |

`repairMeshyMaterial` (`actors.js` ~143) is replaced for new-cast bodies by a loader step that keeps the authored maps, applies `applyFighterShading`, and leaves roughness/metalness to the ORM. Keep the old function only for old-format assets still loaded.

### 4.2 Budgets

| Piece | Triangles | Textures |
|---|---|---|
| Body (as delivered) | ≤ 20,000, one draw call | albedo 1024², normal 1024², ORM 512² |
| Helmet | ≤ 3,500 | albedo 512², normal 512², ORM 256² |
| Large shield | ≤ 1,200 | albedo 512² (blazon), normal 256², ORM 256² |
| Small shield | ≤ 800 | same |
| Sword / dagger | ≤ 800 | albedo 256², ORM 256² (no emissive, no separate normal) |
| Polearm | ≤ 900 | same |
| Bought armour piece (manica, greave, cuirass) | ≤ 2,500 (cuirass ≤ 4,000) | albedo 512², normal 512², ORM 256² |
| **Fully kitted fighter** | **≤ 27,000** (today ~86,000 — audit) | |
| Seven-fighter card | ≤ 190,000 (today 1.04 M) | |

Detail that used to be triangles (the 35k helmet, the 34k cuirass) is baked to the normal map from the existing high meshes.

### 4.3 Kit rules — stop dressing the body twice

The new bodies already wear belt, skirt, their arm guard and their greave(s) (see `tools/mixamo_refs/*_front.png`). So:

- `equipment.js` `applyLoadout` (~704-722) must **not** add the procedural loincloth, belt, manica or greaves to a new-cast armatura body. For opponents the visible attachments are only: helmet, shield, weapon(s), and special pieces (net, scissor blade).
- Delete from the shipped path, once the modelled pieces exist: `makeGalea`, `makeManica`, `makeOcrea`, `makeLorica`, `makeBalteus`, `makeSubligaculum` (`equipment.js`), `makeScutum`, `makeGladius`, `makeTrident`, `makeLance` (`actors.js`), and `WEAPON_MESH` mapping hasta → trident and sica → gladius (`bout.js` ~136-142). Keep them only as the fallback when a prop file fails to load.
- Attach by the new skeleton's bone names: helmet on `Head`; shield on `LeftForeArm` with a grip socket (the hand closes on the grip with the finger bones — not on `LeftHand` flat); weapon in `RightHand` with the fingers posed closed by a 3-frame additive "grip" pose authored in Blender (one per grip width: sword, shaft).
- Each weapon file carries two empties, `tip` and `base`, used by the weapon trail and the block flash (§5).
- **The player** must show what he buys (`equipment.js` header: "anything the player buys must SHOW"). None of the eleven bodies is plain enough for that. Request a twelfth **novice** body — bare chest, belt and loincloth only, barefoot — used for the player and, tinted, for the paegniarius tutor (who has no body of his own today and borrows `actorLibs.fighter`). Bought manica, greaves, cuirass and helmet are then modelled attachments on that body. Owner decision; see the list.

### 4.4 Telling the types apart at fight distance (4.6 m, fighter 40-45 % of frame height)

What must read in under a second: **helmet silhouette**, **shield shape and blazon colour**, **weapon shape**, **skirt colour** (already on the body). The fourth column is what the body already carries.

| Type | Helmet (attach) | Shield | Weapon | Already on the body | One-glance read |
|---|---|---|---|---|---|
| Murmillo | broad brim, tall angular fish-fin crest, grille visor, red horsehair | tall curved scutum, **red** with gold wings | gladius | scale arm guard, studded belt, red strip skirt, one bronze greave | big red shield + fin crest |
| Secutor | smooth egg-shaped helm, two small round eye holes, low fin | tall scutum, **black-blue** with silver bolts | gladius | segmented iron arm, dark red skirt, one black greave | faceless smooth helmet |
| Retiarius | none (bare head) | none | trident; net in the left hand; dagger at the belt | shoulder guard, blue-grey loincloth | bare head, trident, net |
| Thraex | broad brim, forward-curving griffin crest, grille | small curved rectangular parmula, **green** | sica (curved) | green skirt, quilted legs, two tall greaves | griffin crest + curved blade |
| Hoplomachus | brimmed, tall feather plume | small round **bronze** shield | spear (and a gladius for his second phase) | yellow quilted skirt, striped sash, padded legs | round bronze shield + spear |
| Provocator | legionary-type, no crest, wide neck guard, round eye grilles | scutum, shorter, **ochre** with a black border | gladius | bronze chest plate, white skirt, one blue greave | chest plate, crestless helmet |
| Dimachaerus | none (long hair) | none | two matching straight short swords | black loincloth, green greaves, wrist wraps | two swords |
| Eques | round brimmed helm, two side feathers | flat round cavalry shield, **white** with red rim | lance mounted; gladius on foot | red tunic, white skirt, boots | red tunic + feathers |
| Scissor | the secutor helm in blackened iron | none | sica in the right hand; **steel tube over the left forearm ending in a crescent blade** | mail shirt, black skirt, black greaves | the arm blade |
| Crupellarius | closed iron pot helm, pierced face | none | gladius | full segmented iron, head to foot | walking iron |
| Minotaur | none (bull head is the body) | none | bronze double axe, 1.05 m (visual for weapon id `spatha`; moveset is the combat designer's call) | fur, belt, torn skirt | it is a minotaur |
| Paegniarius (tutor) | none | small wooden practice board (visual only) | wooden rudis | novice body, undyed loincloth | no metal at all |

Team reading in group fights: allies get a gold cloth armband (a 60-triangle band on `LeftArm`) and a gold pip in the HUD; nothing is added to enemies.

### 4.5 Existing props: keep or rebuild

| Existing | Verdict |
|---|---|
| `assets/props/galea_murmillo.glb` (35,130 tris, 377 KB) | **Keep the design, rebuild the mesh**: decimate to ≤ 3,500 with a normal bake from the current mesh. It is the best-looking object on a fighter today (audit). |
| `assets/props/lorica_musculata.glb` (34,032 tris) | Same: ≤ 4,000 + normal bake. Player-only (bought item). |
| `assets/props/gladius_ornate.glb`, `spatha_ornate.glb` | Keep the meshes. Re-export with 256² maps, drop the near-black emissive map (audit), add `tip`/`base` empties. |
| Procedural greaves, manica, belt, skirt, cuirass, galea | Remove from the shipped look (fallback only). |
| Procedural scutum, parmula, trident, lance, gladius | Rebuild as modelled props (list below). |
| Wireframe net dome | Rebuild (list below). |
| Wound patches (squashed spheres) | Replace with a wound decal: a 12-triangle curved patch with an alpha-tested gash texture, lit, on the same bone anchors. |

### 4.6 Production list

In `asset_requests` of the structured result and repeated in §12.

---

## 5. The sand and the hit

Rules for every effect below:
- Built once in the `VFX` constructor, added to the scene, and **`new VFX(...)` moves above `await prewarmShaders()`** in `boot.js` so every effect material is compiled before the title appears.
- Fixed pools; nothing is allocated, cloned or disposed during a bout. A saturated pool drops the request.
- Acceptance for all of them together: `renderer.info.programs.length` is identical before the first swing and after a full bout (audit test P4), and no frame over 100 ms within 260 ms of any effect.

Split the single particle pool into three instanced pools so each can have the right blending and lighting:

| Pool | Instances | Material | Blending |
|---|---|---|---|
| A — lit soft sprites (dust, blood mist, haze) | 360 (integrated 240) | sprite sheet 4 x 4 soft puffs, 256²; per-instance colour is multiplied on the CPU by the preset's sun colour or its shade colour using `sunlitAt()` at spawn | normal alpha, `depthWrite` off |
| B — streaks (sparks, chips, blood droplets) | 300 | velocity-stretched quads (length = speed x 0.03 s, min 2 cm), per-instance HDR colour | sparks additive; blood normal alpha |
| C — one-shot cards (block flash, impact ring) | 16 | radial flash texture 128² | additive, HDR |

### 5.1 Effects

| Effect | Trigger | What appears | Numbers | Est. cost (integrated) |
|---|---|---|---|---|
| Footfall dust | view-side foot-plant detector: foot bone drops below 3 cm while horizontal speed > 1.5 m/s | pool A, low puff behind the foot | 2 sprites walk / 4 run, 0.12 → 0.35 m over 0.5 s, opacity 0.22 → 0, drift opposite to motion at 0.4 m/s; one 0.14 m "scuff" stamp per plant | < 0.1 ms |
| Lunge / dodge skid | `swing` commit with lunge, `dodge` | pool A, a directional plume from the rear foot | 8-10 sprites in a 50° cone opposite the motion, 1.8 m/s, 0.2 → 0.6 m, 0.7 s | 0.1 ms |
| Body fall | `death` when the hips first pass below 0.45 m (needs fix 2) | pool A ring + lingering cloud | 28 sprites outward at 1.2-2.6 m/s, 0.3 → 0.9 m, 1.6 s; then 6 sprites that hang 3 s; one 1.5 m scuff stamp | 0.2 ms peak |
| Block clang | `block`, `parry`, `clash`, `guard_break`, `shield_break` | pool C flash at the real contact point (attacker's `tip`/`base` segment against the defender's shield or blade socket — not the midpoint between the two men, `bout.js` ~883-888) + pool B sparks | flash 0.30 m (parry 0.42 m), HDR value 6.0, life 50 ms, then a 0.6 m ring at value 1.5 fading over 120 ms; 14 sparks block / 22 parry / 30 guard-break, within a 70° cone around the blade's travel direction reflected off the shield normal, 5-11 m/s, gravity -18, life 0.18-0.35 s, colour 4.0, 3.2, 1.6 fading to 1.0, 0.4, 0.1 | 0.2 ms peak |
| Wounding hit | `hit` | pool B blood droplets in a cone along `e.castDir` (already supplied to the sand stamp, `bout.js` ~858) + pool A red mist + wound decal + the existing directional sand stain | 10 droplets light / 22 heavy, 35° cone, 2.5-6 m/s, 2-4 cm, life 0.5-0.9 s, lit colour 0.30, 0.02, 0.02; mist 1 sprite 0.25 → 0.6 m in 0.18 s, opacity 0.5 → 0; origin at the hit zone's bone (head / torso / arm / leg), not a fixed height | 0.2 ms peak |
| Kill | `death` | hit effect x 2.2 (as today) + the pool on the sand (keep `_pools`) | unchanged, plus a slow 0.5 → 1.4 m stain over 4 s | — |
| Weapon trail | attacker in late wind-up, active, early recovery | a ribbon between the last 8 samples of `tip` and `base` (130 ms at 60 Hz): one pre-allocated 16-vertex strip per armed fighter, pool of 8, one shared additive material with a soft-edged gradient | colour 0xfff2d8, opacity 0.35 at the blade fading to 0 at the tail; heavy attack opacity 0.5 and 10 samples; hidden outside those phases | < 0.1 ms |
| Sand history | existing damage layer | keep blood and scuff stamps; add the footfall and fall stamps above | batch: collect a frame's stamps and draw them as one instanced draw into the damage target (today each stamp is its own `renderer.render`, `sand.js` ~184-190); cap 24 per frame | saves CPU |
| Net | `net_throw`, `net_hit` | a modelled net: bundle in the hand, a spinning disc in flight (alpha-tested rope texture on a 48-triangle disc), a draped mesh over the victim (120 triangles, alpha-tested, lit) | replaces `makeNetDome` | < 0.1 ms |

**Replace** `cleaveArc` (flat ground wedge) with the weapon trail. Keep the ground telegraph exactly as it is (audit: a strength); only its colours move to the UI palette (§8).

### 5.2 Blood default (owner decision)

Recommended default, called **Arena**: directional spray, mist, stains that stay on the sand, wound decals on the body, the pool under a corpse. No dismemberment, no exposed anatomy, no gibs. A Settings row "Blood: Full / Reduced / Off" — Reduced swaps droplets and mist for sand-coloured dust and removes the corpse pool; Off also removes stains and wound decals. Stored in the existing settings object in the save (a new key only; no existing key is renamed).

### 5.3 Dust haze and light shafts

- **Fog** (free, already in every shader): colour and near/far per preset from §3.2. It should grey-blue the far cavea, not tint it tan.
- **Haze sprites** (pool A, reserved): 24 (integrated 12) large sprites, 4-7 m, at 0.5-3 m height within 10-30 m of the fight, opacity 0.04-0.07 x `haze`, drifting at 0.2 m/s; lit colour in sun, shade colour in shade. They must never be closer than 5 m to the camera (fade by distance) so no sprite fills the screen. Est. 0.4 ms (integrated, 12 sprites).
- **Shafts**: 5 (integrated 3) additive cards hung from the attic rim on the sun side, slanting along the sun direction to the shadow edge on the sand, 6-9 m wide; fragment = vertical gradient x one scrolling noise sample; opacity 0.05-0.09 x `shafts`; fade out when the camera is within 8 m. Off at midday. Est. 0.3-0.5 ms.
- **`post.setDust`** keeps rising through a bout but now only drives the veil in §3.5 and the haze sprite opacity (+30 % at full).

### 5.4 Sand surface — `sand.js`, `colosseum.js`

- Bake the slow procedural parts (broad damp/dry patchiness, trodden lanes between the four gates, rake lines) once at load into a 1024 x 640 "macro" texture. The fragment shader then does four fetches — macro, detail albedo, normal, damage — and no noise. Sample the damage texture once and reuse it for colour and roughness. Fold the AO map into the albedo and drop it.
- Rake lines only in the outer 6 m ring by the wall, broken up by noise. No concentric rings across the floor.
- Palette: dry 0xd9c08f, trodden 0xc4a877, damp 0xb09468; overall a paler, less orange sand than today's (0.780, 0.648, 0.452).
- Centre: replace the pinched ring. Either a clipped grid, or keep the ring with inner radius 0.04 and force flat up-normals for r < 3 m.
- Height amplitude x 0.25 (§3.4).
- Est. saving on the integrated tier: 3-4 ms (audit: plain sand saved 9.1 ms at the oversized buffers).

---

## 6. The arena as a place

Everything here is static geometry in a handful of draw calls, placed where the fight camera actually looks: the band from the top of the podium wall to the first crowd tier.

### 6.1 Add

| Item | What | Where | Build | Est. cost |
|---|---|---|---|---|
| **Podium wall** | red-ochre painted dado (bottom 1.2 m), marble panels above, a projecting cornice; shallow pilasters every 6.3 m (36 of them) | `colosseum.js` `_buildPodium` | new 512 x 1024 panel texture (generated), tiled 2.6 m; one instanced box mesh for pilasters | ~0 (same pixels, one more texture) |
| **Banners** | 34 hanging cloth banners, 0.9 x 2.6 m, on the wall between pilasters: deep red with a gold wreath; imperial purple either side of the emperor's box | new `view/dressing.js` | one instanced mesh (8 x 2 segments each), vertex-shader sway, 256 x 512 texture x 2 | 0.1 ms |
| **Awnings** | striped canvas valances on poles over the senators' tier, all round, red/ochre and white | `dressing.js` | one instanced mesh, 40 segments, ~1,000 triangles, slight sway | 0.1 ms |
| **Emperor's box (pulvinar)** | a marble balcony projecting over the north beast gate (theta -PI/2), 12 m wide: four gilded columns, purple canopy with gold fringe, two eagle standards, a throne and three seated figures; a smaller red-canopied editor's box over the south beast gate | `dressing.js`; remove the crowd seats it covers (`crowd.js` seeding, by angle and tier) | Meshy/Blender static mesh ≤ 6,000 triangles + reuse of the crowd people meshes for the figures | 0.15 ms |
| **Braziers and torches** | bronze tripod braziers on the podium cornice every ~14 m (16) and a wall torch each side of the four gates (8). Lit only when `torches` is on: an animated flame sprite (2 x 2 sheet, HDR 4.0) and a baked warm glow on the wall (vertex colour). Discrete tier: the four nearest to the fight drive the four pooled point lights (intensity 0 otherwise) | `dressing.js` | one ≤ 800-triangle prop, instanced; one flame material | 0.1 ms (sprites) |
| **Gates** | closed during a fight: oak plank doors with iron straps and bronze studs, textured; a stone arch surround with voussoirs instead of a flat header; the void is only visible while a gate is open and then shows a tunnel with a warm gradient at the back, not flat black. Portcullis: square iron bars with a lit pen behind | `gates.js` (`_surround`, `_doorLeaf`, void material) | one 512² door texture (generated), geometry stays procedural | ~0 |
| **Crowd reactions** | (a) kill: stand share to 60 % for 3 s, then a wave (exists) plus **white cloths**: 300 (integrated 120) small flickering white quads in the first two tiers for 2.5 s; (b) heavy hit and parry: a 0.4 s ripple of bounce centred on the side nearest the action; (c) low favour: the crowd sits still and the bounce amplitude halves; (d) verdict: cloths again | `crowd.js` (`react`, new `cloths()`), `bout.js` `onEvent` | one instanced mesh, unlit | 0.1 ms while visible |
| **Crowd atlas mipmaps** | the 1360 x 2040 impostor atlas has no mipmaps while cards are 10-30 px tall (reviewer finding) — it sparkles | `crowd.js` `bakeImpostors` | `generateMipmaps = true`, trilinear | slightly cheaper |
| **Near-row spectators** | the front-row figures in the title shot are untextured mannequins: use the baked people on the near tier too, or texture the near mesh from the same atlas | `crowd.js` | — | ~0 |
| **Sand furniture (set dressing, non-colliding, outside the playable ellipse margin)** | a weapon rack and two amphorae by the Porta Triumphalis, a drag-hook and stretcher by the Porta Libitinaria | `dressing.js` | 3 small props ≤ 600 triangles each | ~0 |

Total added: about 12,000 triangles and 7 draw calls; est. 0.4-0.6 ms.

### 6.2 Fix

- Sand (§5.4), gates (above), env probe (§3.5).
- Velarium: keep the 55 % sail. Give it a striped canvas texture and let it transmit light: set `castShadow` true as now, but colour the underside warm so it does not read as a grey lid in the entrance shot.
- Joust barrier (`bout.js` `_buildTilt`, ~697-712): box rails and a flat red plane today → turned posts every 3 m, a plank rail, a painted cloth valance with the banner texture.

### 6.3 Stop drawing

- The exterior from inside the bowl (fix 1 — confirmed present in `colosseum.js` `exteriorHidden`, ~881).
- Hypogeum pit shafts, cages and collars while their trapdoor is closed (`hypogeum.js`): hide the whole lift group until `open()`.
- The sky dome's first-in-frame draw: it is not in a fight frame at all. Draw it last (`renderOrder` high, depth test on, depth write off) so it only fills pixels nothing else covered.
- The full-arena rake rings, the centre pinch, the wireframe net, the ground-wedge cleave arc, closed-gate void boxes, and the second layer of procedural kit on bodies that already wear it.

---

## 7. Camera framing rules

The combat designer owns camera behaviour (fix 4: angle wrap, shoulder offset, 1.3 m spacing). These are the composition requirements that behaviour must satisfy.

**Duel (default)**
- Player figure 42-50 % of frame height; opponent 36-46 %. Today they are roughly 27-35 %.
- Both fighters' feet, their contact shadows and at least the first metre of their sun shadows are in frame.
- Player's centre between 34 % and 42 % of frame width; opponent's between 54 % and 64 %. The opponent's head, weapon hand and shield are never behind the player's body.
- The top of the podium wall crosses the frame between 22 % and 34 % from the top. At least 18 % of the frame height is wall dressing and crowd. Sand is at most 55 % of the frame.
- Starting values that give this at 16:9: FOV 50°, 4.4-5.2 m from the midpoint, camera height 1.55-1.75 m, pitch -4° to -8°, 0.7-0.9 m to the player's right. The camera never goes below 0.6 m and never inside 1.2 m of a body.
- Free mouse-look stays (owner's bar). Looking up must reveal the awning, the rim and the sky; pitch range at least -25° to +35°.

**Group fights:** pull back to at most 8 m and 2.4 m height; keep the player and the nearest three hostiles inside the central 80 % of the width. Player never below 30 % of frame height.

**Beasts:** look-at height 0.7 m, camera height 1.4 m, so the animal is not seen from above (today the panther is a strip on the floor: `report_images/blue_panther.jpg`).

**The hit:** a heavy hit may punch the FOV in by 1.5° for 120 ms. Shake stays translational, capped at 6 cm, with a Settings control (audit backlog). No roll.

**The kill (existing 1.05 s slow motion):** move to side-on (90° ± 20° to the line between the fighters), 3.6 m out, 1.2 m high, looking at the victim's chest. Of the two sides, choose the one that looks toward the sun (`dot(cameraForward.xz, sunDir.xz) > 0.2`) so bodies are rim-lit and the dust is back-lit. Hold for 1.6 s after the body is down. Crowd and sky in the upper third.

**The entrance:** start 3 m inside the gate tunnel at 1.5 m height looking out past the fighter's shoulder; doors open; follow him out 6 m, then rise to 4 m and pitch up +12° to show the bowl, the awning and the sky; settle into the duel frame. 3.5 s in total; any key or tap skips it (ceremony length is the combat designer's).

**The verdict:** camera 3.2 m from the winner, 0.9 m high, pitch +10°, winner on the left third, crowd and sky behind; the interface takes the right third (§8).

**Armoury / paper doll:** three-quarter front, key from the upper left, fighter 75 % of the centre column's height, podium wall in shade behind him. Use the afternoon preset here regardless of rank.

**Phone:** in portrait the same rules apply to height percentages with FOV 62°; in landscape as desktop. The touch layer's stick and buttons occupy the bottom corners, so the fighters' feet must stay above the bottom 22 % of the frame on `html.ffg-touch`.

---

## 8. Interface

### 8.1 Foundations

- **Type**, self-hosted WOFF2 in `assets/ui/fonts/` (both SIL Open Font Licence; add to `CREDITS.md` and the Credits screen): **Cinzel** 700/900 for titles, names, banners and buttons; **EB Garamond** 500 and 500 italic for body text and numbers (`font-variant-numeric: lining-nums tabular-nums`). Fallback: Georgia. Loaded by `@font-face` with `font-display: swap`.
- **Scale unit:** `--u: clamp(9px, 1.15vmin, 18px)` on `#hud`. Every size below is in `u`. At the owner's 2048 x 1064 CSS window `u` = 12.2 px; at 1280 x 665, 9 px; on a phone, 9 px.
- **Palette:** gold `#e2b659` / deep gold `#a8742a`; marble text `#efe6d2`; dim stone `#b9a988`; health crimson `#b3261e` → `#7a1410`; stamina pale gold `#e6d08a` (not green — red/green is the pair colour-blind players lose; stamina and health now differ in brightness and position); exhausted stamina pulses a crimson outline; shield steel `#8fa5bb`; enemy accent crimson; player and ally accent gold; panel base `#17100a`.
- **Panels:** one 9-slice frame image (dark aged bronze edge, tooled dark leather field) used through `border-image`; buttons are a second 9-slice (bronze plaque) with hover = gold edge + 2 % scale, pressed = 1 px down. No element is a bare `rgba` rectangle.
- **Icons:** one SVG sprite file, single-colour, tinted by CSS: twelve armatura helmet emblems, laurel wreath, thumb (up / sideways / down), crossed swords, shield, net, coin, skull, the four attack-direction marks (replace the Unicode ▲ ◀ ▶ ✦ used in `hud.js` ~48-51 and ~303), ally chevron.
- New file `runtime/ui/theme.css`, linked from `index.html`, holding the variables, `@font-face` rules and component classes. `index.html` also gets `<link rel="preload" as="font">` for the two fonts.

### 8.2 HUD (`hud.js` — replace the inline-styled template with class-based markup; keep every `id` and every public method)

| Element | Design | Size |
|---|---|---|
| Player plate, bottom-left (top-left on `html.ffg-touch`, because the touch stick lives bottom-left) | bronze-framed plaque: round armatura emblem; name in Cinzel; health bar with a bevelled crimson fill, quarter ticks, and a **ghost** segment that drains 0.4 s after a hit; stamina bar beneath; a shield icon with a radial fill for shield integrity; a net icon with a radial recharge | emblem 6.5u; name 1.5u; health 34u x 2.0u; stamina 34u x 1.0u; icons 2.6u |
| Opponent plate, top-centre | name in Cinzel between two emblems; epithet in italic; health with ghost; thin stamina; shield icon. Group fights: a row of pips under the bar — crimson per living enemy, gold per living ally | name 2.0u; epithet 1.25u; health 44u x 1.5u (34u on touch); stamina 44u x 0.7u; pips 1.2u |
| Crowd favour, above the opponent plate | a laurel sprig that fills with gold from the centre outward; a thumb icon to its right that turns down under 0.3 and up over 0.7; pulses once on each crowd reaction | 30u x 2.6u (today 300 x 4 px) |
| Guard / attack rosette | the four direction marks around a small shield, anchored to the player plate instead of `left:378px` | 7u |
| Prompt line | Cinzel on a soft dark band, key names in bronze keycaps; on touch the keycaps show the touch button labels | 1.7u |
| Centre banner | Cinzel 900 with the gold gradient, a thin laurel rule under it | main 6.5u (max 96 px); sub 1.6u |
| Damage numbers | three classes: dealt by you — gold; taken by you — crimson, slightly larger; anything else — small grey. Needs `boot.js` to pass who was hit (today `mine: e.attacker === "player"` only, ~518) | 2.4u / 3.4u heavy |
| Threat marks | the SVG direction marks, amber in wind-up, crimson when active; only for attackers whose target is the player or an ally in front of him | 2.6u, 3.2u at screen edge |
| Bout clock | appears for the last 30 s of the referee limit (audit backlog) as a small sand-glass and seconds, top-right | 1.6u |
| Low tier | when post is off, the low-health vignette and hit punch come from a CSS overlay (`radial-gradient` + opacity) so the Low tier keeps danger feedback (audit backlog) | — |

`match.hudState()` (`sim/match.js` ~700) returns one nearest foe and a count today. The pips and marks need two additions: the list of living allies and enemies with team, and each threat's target id. That is a sim/boot change owned by the combat side; the HUD degrades to today's single foe if they are absent.

### 8.3 Bout intro card (new; `menu.js` `showIntroCard`, called from `boot.js` `onState` at ENTRY, replacing the plain `hud.banner` at SALUTE ~540-543)

Letterbox bars slide in (8 % of height each). A red vexillum band across the lower third: left, the player's bust, name, armatura emblem, record; right, the opponent's bust, name, epithet, origin; centre, crossed swords and the bout name; one line beneath for the bout type and purse ("VENATIO · 75 aurei"). Champions add their trait line (the text already in `TRAIT_LINES`). Up for 2.6 s or until skipped. Busts are pre-rendered stills (§12), one per body.

### 8.4 Verdict screen (`menu.js` `_results`, ~377-407)

Full-screen, not a box. The camera holds the §7 verdict shot; the scene behind is dimmed to 55 % on the right third only. Right third: the word (VICTORIA / MISSIO / DEFEAT) in Cinzel 900 at 7u over a gold laurel (victory), a turned thumb (missio) or a broken laurel (defeat); the purse counts up over 0.8 s with a coin tick; stats as two columns with icons (kills, time, flawless); "YOU ARE RAISED TO …" as a wax-seal plaque when ranked up; two plaque buttons. The time from verdict to this screen should not exceed 4 s (today ~9.4 s — reviewer finding; ceremony timing is the combat designer's).

### 8.5 Menus (`menu.js`, `armoury.js`)

- `_shell`: the 9-slice panel, Cinzel title, a laurel rule. Side gradients lightened from 93 % to 70 % black.
- Title: keep the layout. Overlay becomes `radial-gradient(ellipse at 50% 45%, rgba(10,7,4,.20), rgba(6,4,2,.72) 78%)` so the arena is visible; plaque buttons; composition changes in work item PD-13.
- Ludus hub: attribute rows get filled bars and icons; the six destinations become two rows of three plaques with icons on wide screens, one column on narrow.
- The Card: rank headers in order, each bout a plaque with its type icon, opponent emblem, purse, and a lock icon when locked.
- Settings: the controls text is generated from the real bindings (audit: it is wrong today, `menu.js` ~357-364); add Blood, Camera shake, Hold/Toggle block.
- Armoury: grid becomes `minmax(240px, 22vw) 1fr minmax(300px, 28vw)`; under 900 px wide it collapses to the fighter on top and one tabbed panel below. Item rows become cards with a rendered icon of the actual prop, name, price on a coin, and delta bars against what is worn.
- All menus: focusable buttons, arrow-key and Enter navigation, visible focus ring; touch targets at least 44 px (reviewer finding: menus need a mouse).

### 8.6 Art to generate

Listed in §12 (UI block): frames, fills, laurel, thumbs, vexillum band, icon sprite, item icons, busts, fonts.

---

## 9. Beasts and the horse

### 9.1 Panther — the cause is established, not a rendering bug

- **Verified by extracting the file:** the albedo inside `assets/beasts/panther.glb` (and the deployed `panther.glb.pre_draco.bak`) is painted deep blue with cyan stripes and spots — mean colour RGB (6, 19, 52). `CREDITS.md:26` names the source model "Panther - blue - animated". The game is showing the texture correctly.
- **Verified:** its one material carries `KHR_materials_unlit`, so three builds a `MeshBasicMaterial`: the animal ignores the sun, the shade, shadows and the environment. That is why it glows in the all-shade morning bout. `prepScene` / `repairMeshyMaterial` (`actors.js` ~87-162) do not handle unlit materials.
- **First test, 2 minutes, to confirm in the running page:** `node tools/rig/ev.mjs` reading the panther mesh's `material.type` (expect `MeshBasicMaterial`) and drawing `material.map.image` to a canvas (expect the blue sheet). No other hypothesis (colour space, channel order, vertex colour) is needed: the file has no `COLOR_0` and the PNG is plain RGB.
- **Second defect, inferred:** "lies flat" — `bout.js` gives beasts `restClip: "Idle"` (~228) but this file's clip is named `"idle"`; `BEAST_CLIPS.panther` maps `hit → "idle"` and `death → "sits"` (~75). Test: list the actor's clip names and play each from `ev.mjs`.
- **What it needs:**
  1. Stage A (hours, ships with the lighting work): repaint the albedo on the existing UV layout as a **leopard** — tawny coat 0xb8863b, cream belly, black rosettes, amber eyes — which is what a Roman "panther" was and reads far better on sand than a black cat in shade; remove `KHR_materials_unlit` (standard material, roughness 0.75); fix `restClip` and the clip map (`idle`, `walk stealthy` for stalking, `run`, `jump regular` for the attack).
  2. Stage B: the mesh is 1,026 triangles (audit) — replace it with a ≤ 7,000-triangle leopard bound to the same 37-joint skeleton by weight transfer in Blender so the seven clips keep working; hand-author a 0.3 s flinch and a 0.9 s side-fall death on that rig.
  3. The CC-BY attribution on the Credits screen stays (the skeleton and clips are still that author's).

### 9.2 Warhorse

- **Verified:** `assets/mounts/warhorse.glb` has one material ("merged", roughness 0.82), **no textures and no UV set** — only `COLOR_0` vertex colours — and 2,182 triangles (audit). In `report_images/joust.jpg` and `shots/vis2_j1/02_full.jpg` it is a flat brown silhouette with no eye, mane, or tack.
- **Needs:** a new ≤ 8,000-triangle horse mesh with UVs — bay coat, black mane and tail, a white blaze, red saddle cloth with a gold border, bronze-studded breast strap and bridle modelled in — bound to the existing 50-joint skeleton by weight transfer so `Gallop`, `Walk`, `Idle`, `Death` and the rest keep working. Albedo 1024², ORM 512².
- **Rider** (`bout.js` `spawn`, mounted branch ~178-223): there is no seated pose (the code says so) and the lance points down and back (audit). Hand-author two static poses in Blender on the new 65-bone rig: `rider_seat` (thighs gripping the barrel, heels down) and `rider_couch` (lance couched under the right arm, shield forward), blended over the gallop bob. Re-solve the lance attach so the tip points along the horse's heading, 4° down.
- Tilt barrier: §6.2.

### 9.3 Aurochs (file `bison.glb`)

**Verified:** same construction as the horse — vertex colours only, no UVs, one flat material. Not photographed in the audit. Needs the same treatment: ≤ 7,000-triangle aurochs (dark brown-black coat, pale dorsal stripe, long forward horns) bound to the existing 42-joint skeleton.

### 9.4 Tiger

- **Verified:** its material is `alphaMode: BLEND`, so three draws the whole animal in the transparent pass without depth writes; it will sort wrongly against dust, blood and its own limbs. Re-export as `OPAQUE`.
- Its idle is a lying pose, its "hit" is a howl and its "death" is an eating clip (`bout.js` `BEAST_CLIPS.tiger`, ~74; audit). Hand-author a standing idle (from the first walk frame, with breathing), a flinch and a death on its 47-joint rig. Resample the dense animation keys (audit: 2.36 MB of the file).

### 9.5 Lion — missing

**Verified:** `roster.js` (~254) lists the lion with `asset: null`, and `boot.js` (~617-625) falls back to the tiger with a console warning. The Veteranus bout "Numidian Lion" therefore shows a tiger. Needs a lion mesh (≤ 8,000 triangles, maned male) bound to the tiger's skeleton and clips, plus a stage-file entry.

### 9.6 All beasts

`applyFighterShading` (rim), layer 2 (ground shadow), paw contact discs, standard lit materials, and a growl/roar on attack and death (audit: beasts are silent — audio is outside this spec but the events exist).

---

## 10. Ordered work list

Order: what changes the picture most, first; items that touch the same files together. "Cast" = needs the new 65-bone bodies integrated.

GPU cost is for the integrated tier at ~1400 x 730. Negative = saving. **All are estimates** scaled from the audit's toggle run (which was taken with the oversized, multisampled buffers) and must be replaced by `node tools/rig/toggles.mjs` numbers.

| # | Item | Files | Size | Cast | GPU (est.) |
|---|---|---|---|---|---|
| PD-00 | Look probe and reference shots | `boot.js` (`__test.lookProbe`), new `tools/rig/look_stats.py` | S | no | 0 |
| PD-01 | Colour pipeline: one final pass, neutral blacks, tiered bloom, HDR environment probe | `view/post.js`, `view/sky.js`, `boot.js` | M | no | -5 to -7 ms |
| PD-02 | Four presets that all light the fight (the full version of fix 3) + `sunlitAt` | `data/arena_spec.js`, `view/sky.js`, `boot.js` | S-M | no | 0 |
| PD-03 | Grounding: static soft arena shadow, ground-shadow target (cast + contact), flat sand | `view/sky.js`, new `view/ground_shadow.js`, `view/sand.js`, `view/colosseum.js`, `view/bout.js`, `view/actors.js`, `boot.js` | L | no | -2 to -3 ms net |
| PD-04 | Sand surface: macro bake, no rings, no centre star, palette, batched stamps | `view/sand.js`, `view/colosseum.js`, `boot.js` | M | no | -3 to -4 ms |
| PD-05 | Fighter shading and kit rules on the new cast | `view/actors.js`, `view/equipment.js`, `view/props.js`, `view/bout.js`, `boot.js`, `tools/cast/build_bodies.py` | L | **yes** | +0.3 ms; -0.5 ms duel / -3 ms seven-fighter from triangle count |
| PD-06 | Kit production (helmets, shields, weapons, player armour, net) and fitting | `assets/props/*`, `view/props.js` (`DEFS`, `WEAPON_PROPS`), `view/equipment.js`, `data/roster.js` (visual ids only) | XL | **yes** | inside PD-05 |
| PD-07 | The hit: three pooled effect systems, trails, haze, shafts, pre-warm order | `view/vfx.js`, `view/bout.js` (`onEvent`, foot-plant detector), `boot.js`, `assets/vfx/*` | L | sockets | +1.0 to +1.8 ms peak |
| PD-08 | The arena as a place | `view/colosseum.js`, `view/gates.js`, `view/crowd.js`, `view/hypogeum.js`, new `view/dressing.js`, `data/arena_spec.js`, `boot.js` | L | no | +0.4 to +0.6 ms |
| PD-09 | Framing constants and the four set-piece shots (with the combat designer) | `view/bout.js` (`CombatCamera`), `boot.js` (`camRig`) | M | no | 0 |
| PD-10 | HUD rebuild | `ui/hud.js`, new `ui/theme.css`, `index.html`, `assets/ui/*`, `boot.js` (damage-number flags) | L | emblems only | 0 |
| PD-11 | Intro card, verdict screen, menus, armoury | `ui/menu.js`, `ui/armoury.js`, `ui/theme.css`, `boot.js` | L | busts | 0 |
| PD-12 | Beasts and the horse (stage A panther repaint can ship with PD-02) | `assets/beasts/*`, `assets/mounts/warhorse.glb`, `view/actors.js` (`loadBeast`), `view/bout.js` (`BEAST_CLIPS`, mounted spawn), `ui/menu.js` (credits), `CREDITS.md` | M (A: S) | rider poses | +0.2 ms |
| PD-13 | Title screen composition | `ui/menu.js` (`_title`), `boot.js` (`camRig`, showcase actors) | S | yes | 0 |

**Ledger (integrated, estimates):** savings 10-14 ms (PD-01, 03, 04, kit triangles) against additions of 2-3 ms (PD-05, 07, 08, 12). If the measurements hold, a duel lands near 6-9 ms of GPU at 1400 x 730, and the resolution scaler from fix 1 can spend the difference on sharper pixels. If they do not hold, PD-07's haze and shafts and PD-08's cloths are the first things the integrated tier sheds.

### Acceptance checks

Every check has a measurement and a screenshot instruction. Screenshots: `node tools/rig/boot.mjs --url=http://localhost:8788/games/colosseum/index.html --label=<x>`, then `node tools/rig/play.mjs --label=<x> --bout=<id>` (hide the menu with `ev.mjs "__FFG3D__.__test.menu('none')"`), `node tools/rig/watch.mjs --label=<x> --n=10 --interval=1500`. Bouts that cover the four presets: `t2` (morning), `g1` (midday), `v1` (afternoon), `c1` (golden hour); `t3` panther; `c3` seven fighters; `j1` joust. Run on the Intel path and once on the NVIDIA path.

**PD-00 — Look probe.** Add `__FFG3D__.__test.lookProbe()` returning screen rectangles (projected from world points) for: the nearest closed gate's void, a patch of sunlit sand, a patch of wall-shaded sand (both chosen with `sunlitAt`), the podium wall, the player's torso, a fighter's cast shadow. `look_stats.py <jpg> <rects.json>` prints mean RGB, hue, saturation, value per region and the frame's cool-hue share.
- Measure: on the current build it reproduces the numbers in §1.1 within ±6 (gate void about (58, 34, 0); cool share 0 %).
- Look at: nothing yet — this is the instrument.

**PD-01 — Colour pipeline.**
- Measure: gate void max channel ≤ 20 and |R-B| ≤ 8 in all four presets; `post.stats().passes` is one lower than before on both tiers; on Intel, `toggles.mjs` shows the post chain costing at least 4 ms less than the fix-1 baseline; a probe pixel on a helmet in sun reaches > 235 in at least one channel (HDR reflection) while sunlit sand stays < 228.
- Look at: `t2` and `v1` frames beside `shots/ab_t2/A_shipped_full.jpg` and `C_afternoon_full.jpg` — blacks are black, the wall is stone-coloured, the helmet has a hot glint with a small glow, the sand does not glow.

**PD-02 — Presets.**
- Measure: a node probe over `sunlitAt` asserts, for all four presets, centre circle 100 % lit and 8-25 % of playable sand shaded; look-probe targets of §3.7 for sunlit sand, shaded sand and cool-pixel share pass in `t2`, `g1`, `v1`, `c1`; audit test V1.
- Look at: one frame per preset at the fight camera — the fighters have a lit side and a shade side, the shade is blue-violet, the four frames are recognisably four different hours.

**PD-03 — Grounding.**
- Measure: lowest foot bone to sand surface between -0.03 and +0.05 m (audit test A4) — sand part only, with `_buildSand` amplitude ≤ 0.025 m read from the geometry; look-probe "cast shadow vs wall shade" within ±6 %; on Intel, `renderer.info.render` shows no shadow-pass triangles on frames where nothing moves in the arena, and `toggles.mjs` "shadows off" now saves < 1 ms.
- Look at: frames in sun and in wall shade (`v1`, walk the player into the shade) — a dark patch under each foot in both; in sun a soft-edged shadow of the whole figure, with shield and weapon, lying along the sun direction; no second shadow inside the shade; no shadow shimmer in a 10-frame burst; a corpse has a shadow.

**PD-04 — Sand.**
- Measure: `toggles.mjs` "sand: plain material" saving drops below 2 ms on Intel; sunlit-sand probe hue 32-44°, saturation 0.22-0.38; zero `renderer.render` calls into the damage target on frames with no new stamp, and at most one per frame otherwise.
- Look at: `t2` wide frame and a top-down `__test.setCamera` frame — no concentric rings, no star at the centre, visible darker lanes between gates, rake lines only near the wall; blood and scuffs still accumulate (compare with `shots/ab_t2b/C_afternoon_full.jpg`).

**PD-05 — Fighter shading and kit rules.**
- Measure: `bout.stats()` reports ≤ 27,000 triangles per kitted fighter and ≤ 190,000 for `c3`; every fighter material's `type` is `MeshStandardMaterial`; no mesh named `armour_piece`, `galea` (procedural), or the procedural skirt/belt exists under a new-cast body; program count unchanged after a bout.
- Look at: a line-up capture of all eleven types at the fight camera (the method of `tools/shots/AK_roster_lineup.png`) in afternoon and golden hour — skin has a sheen, bronze and iron differ, leather is matt, hands are closed on grips, nothing white is blown out, every fighter has a bright edge on the shade side.

**PD-06 — Kit.**
- Measure: each prop file within its triangle and texture budget (§4.2) by a glTF header script; `tip` and `base` nodes present on every weapon; `verify_equipment.mjs` (extended) reports helmet-to-skull and shield-to-forearm offsets within 1.5 cm across idle, walk, block and three attacks on every body.
- Look at: the same line-up, plus one fight frame per type — each type is named correctly by a person who is shown only the silhouette column of §4.4; no kit intersects the body in idle, guard or any attack strike frame.

**PD-07 — The hit.**
- Measure: audit test P4 (zero shader links after the first swing; zero frames > 100 ms within 260 ms of a swing); `vfx.stats()` pool high-water marks never exceed capacity in `c3`; GPU ms during a 10-hit exchange within +1.8 ms of the idle-fight figure; with Blood = Off, zero blood stamps and zero red particles.
- Look at: a 60 fps burst (`watch.mjs --interval=16 --n=30`) of a block and of a wounding hit — a white flash at the contact point for 2-4 frames, sparks as streaks leaving along the blade's line, blood leaving in the direction of the cut and a stain appearing downstream, dust behind a running foot and a ring where a body lands, a pale trail behind the blade; dust is warm in sun and blue-grey in shade.

**PD-08 — Arena.**
- Measure: triangles added ≤ 14,000 and draw calls added ≤ 8 at the fight camera; GPU +≤ 0.6 ms on Intel; crowd atlas reports mipmaps; hypogeum meshes not drawn while closed (`renderer.info` delta); light count identical in all four presets.
- Look at: duel frames from four camera bearings — in every one the band behind the fighters contains at least a pilaster and a banner or awning; a closed gate is a wooden door, not a black rectangle; the emperor's box is recognisable from the centre; at golden hour the braziers burn; a kill frame shows the crowd standing with white cloths.

**PD-09 — Framing.**
- Measure: a probe projects both fighters' head and feet each frame for a 20 s duel: player height 42-50 % of the frame and opponent 36-46 % in ≥ 90 % of samples; both pairs of feet inside the frame in ≥ 95 %; opponent's head not inside the player's screen rectangle in ≥ 95 %; wall-top line between 22 % and 34 % from the top in ≥ 80 %; audit test A6.
- Look at: ten duel frames against reference frame 1; the kill frame against reference frame 3 (side-on, toward the sun, body down, crowd above); the entrance sequence as six frames against reference frame 4 (sky and velarium visible by frame 4).

**PD-10 — HUD.**
- Measure: at 2048 x 1064 CSS the health bar is ≥ 400 px x ≥ 22 px and the opponent name's cap height ≥ 16 px; at 844 x 390 with `?ffg_touch=1` no HUD element overlaps the touch stick or buttons (bounding-box test) and all text is ≥ 11 px; no inline `px` font sizes remain in `hud.js`; `document.fonts.check` true for both faces; old `hud` method calls (`banner`, `prompt`, `damage`, `pulseStamina`, `update`) still work.
- Look at: a fight frame at 2560 x 1330 and at phone size — every bar and name readable at arm's length, health and stamina distinguishable in a greyscale copy of the frame, a hit shows the ghost segment, a seven-fighter frame shows ally and enemy pips.

**PD-11 — Menus.**
- Measure: every screen navigable with keyboard only (script walks Tab/Enter through title → hub → card → bout → result → hub); armoury usable at 844 x 390 (no horizontal scroll, all buttons ≥ 44 px); time from verdict to the result screen ≤ 4 s; old saves load (load three stored `localStorage` fixtures from before the change and assert rank, gold and equipment).
- Look at: title, hub, card, intro card, verdict (all three outcomes), armoury (three tabs), settings — no bare rectangle anywhere, every item has an icon, the verdict shows the winner on the left with the result on the right.

**PD-12 — Beasts and horse.**
- Measure: no material in a beast or mount file has `KHR_materials_unlit` or `alphaMode: BLEND`; every beast material is a lit standard material at runtime; panther body mean hue at the fight camera 25-45° (tawny) in sun; clip probe: panther idle head height > 0.5 m, death ends with head < 0.25 m; horse and aurochs files have `TEXCOORD_0` and a base-colour texture; "Numidian Lion" loads a file named lion with no fallback warning.
- Look at: `t3` — a leopard standing and stalking, lit like the gladiator next to it, with a shadow; `j1` — a bay horse with tack, the rider seated with knees bent, the lance level and pointing at the opponent; compare with `report_images/blue_panther.jpg` and `report_images/joust.jpg`.

**PD-13 — Title.**
- Measure: the mean value of each outer 20 % strip of the title frame is ≥ 0.14 (today 0.06-0.08, measured on `shots/01_title.jpg`; the centre is 0.29); no gate-void rectangle inside the logo's bounding box; the showcase fighter is ≥ 12 % of frame height.
- Look at: the title beside `report_images/title.jpg` — same mood, but the arena, a shaft of light and the awning are visible, and there is a fighter you can make out.

---

## 11. Not known yet

- Whether the new 20k bodies carry usable normal / roughness / metal maps from Meshy, or albedo only (the FBX files in `tools/mixamo_rigged` were not opened).
- Every GPU figure in §10 — none was measured.
- Whether `VSMShadowMap` bleeds light on the stepped seating; the static basic map is the fallback.
- Whether three's `compileAsync` compiles materials on instanced meshes with `count = 0` (the pre-warm relies on it; test P4 decides).
- How the aurochs and the tiger look in play (not photographed in the audit); the joust was photographed but not played.
- The exact cause of "panther lies flat" (the clip-name mismatch is inferred).
- How the HUD and menus behave on a real phone (the audit did not test touch).
- The clang, whoosh and crowd audio by ear (the audit browser was muted). Sound is outside this spec, but every effect in §5 needs its cue.
- Which body the combat designer assigns to the player and the tutor if the novice body is not approved.

---

## 12. Production list (Meshy / Blender / generated art)

**Bodies**
1. Novice body — bare chest, leather belt, undyed loincloth, barefoot, neutral build; ≤ 20k triangles; rig by weight transfer from the retiarius body (Mixamo upload only if that fails). Player and tutor. *(owner decision)*

**Helmets** (≤ 3,500 triangles, 512² maps)
2. Murmillo helmet — rebuild of the existing galea: broad brim, angular fin crest, grille visor; normal baked from the current 35k mesh.
3. Secutor helmet — smooth egg-shaped iron, two small round eye holes, low rounded fin.
4. Thraex helmet — broad brim, forward-curving griffin-head crest, grille visor, bronze.
5. Hoplomachus helmet — brimmed bronze, tall upright feather plume.
6. Provocator helmet — crestless, wide neck guard, round eye grilles, cheek plates.
7. Eques helmet — round bowl with a narrow brim, two side feathers, visor.
8. Crupellarius helm — closed iron pot with a pierced face plate and riveted bands.
(Scissor reuses 3 with a blackened-iron texture.)

**Shields**
9. Scutum — tall curved rectangle with bronze boss and rim, ≤ 1,200 triangles; four blazon textures: red/gold wings (murmillo), black-blue/silver bolts (secutor), ochre/black border (provocator, shorter variant by scale), plain oxblood (player's first).
10. Parmula — small curved rectangle, green with a bronze rim (thraex; player purchase).
11. Round bronze shield — 0.45 m convex, embossed rim (hoplomachus).
12. Cavalry shield — 0.60 m flat round, white hide face, red rim (eques).
13. Practice board — small plain wooden shield (tutor).

**Weapons** (each with `tip` and `base` empties)
14. Gladius — re-export of `gladius_ornate` at 256² maps, emissive removed; plus a plain-hilt texture variant.
15. Spatha — re-export of `spatha_ornate`, same treatment.
16. Sica — curved single-edged blade, 0.74 m.
17. Rudis — wooden practice sword (new texture on a simplified gladius mesh).
18. Trident (fuscina) — three barbed tines, ash shaft, 1.8 m.
19. Spear (hasta) — leaf blade, butt spike, 2.0 m.
20. Lance (contus) — 2.8 m cavalry lance with a pennant.
21. Dagger (pugio) — worn at the retiarius's belt.
22. Double axe (labrys) — bronze, 1.05 m, for the minotaur.
23. Scissor arm blade — steel forearm tube ending in a crescent blade, rides the left forearm.
24. Net (rete) — three states: hand bundle, flight disc with weighted rim, draped mesh over a victim; rope alpha texture 256².

**Player armour** (attach to the novice body)
25. Manica — segmented iron arm guard: forearm shell + upper-arm lames + shoulder cap, ≤ 2,500 triangles.
26. Ocrea — bronze greave with a knee boss and leather straps (mirrored for the pair).
27. Cuirass — rebuild of `lorica_musculata` at ≤ 4,000 triangles with a normal bake.
28. Ally armband — gold cloth band (60 triangles).
29. Wound decal — curved 12-triangle patch + gash texture 128², three severities.

**Beasts and mounts**
30. Leopard — stage A: repainted albedo on the existing panther UVs; stage B: ≤ 7,000-triangle mesh bound to the existing 37-joint skeleton; authored flinch and death clips.
31. Lion — ≤ 8,000-triangle maned male bound to the tiger skeleton and clips.
32. Tiger — re-export opaque; authored standing idle, flinch, death; animation keys resampled.
33. Warhorse — ≤ 8,000-triangle bay with modelled tack and saddle cloth, UVs, 1024² albedo, bound to the existing 50-joint skeleton.
34. Aurochs — ≤ 7,000-triangle dark bull with long horns, UVs, bound to the existing 42-joint skeleton.
35. Rider poses — `rider_seat`, `rider_couch` on the 65-bone rig (Blender).
36. Grip poses — closed hand on a sword grip and on a shaft, left hand on a shield grip (Blender, additive).

**Arena**
37. Podium wall panel texture — red dado, marble panel, cornice shadow; 512 x 1024, tiles at 2.6 m (generated image + derived normal).
38. Banner textures — deep red with gold wreath; imperial purple with gold eagle; 256 x 512 each.
39. Awning stripe texture — red/ochre and white canvas, 256².
40. Emperor's box — marble balcony, four gilded columns, purple canopy, throne, two eagle standards; ≤ 6,000 triangles; plus the smaller editor's box (≤ 2,500).
41. Brazier — bronze tripod with a fire bowl, ≤ 800 triangles; wall torch bracket ≤ 200.
42. Flame sprite sheet — 2 x 2 frames, 256².
43. Gate door texture — oak planks, iron straps, bronze studs, 512²; tunnel gradient 64 x 256.
44. Sand furniture — weapon rack, two amphorae, stretcher with drag hook; ≤ 600 triangles each.
45. Joust barrier — turned post, plank rail, cloth valance (reuses 38).
46. Velarium canvas texture — striped sailcloth with seams, 512².

**Effects**
47. Soft puff sheet 4 x 4, 256²; radial flash 128²; trail gradient 64 x 16.

**Interface** (`assets/ui/`)
48. Fonts — Cinzel (700, 900) and EB Garamond (500, 500 italic) as WOFF2; SIL OFL; needs the owner's OK to download two font families.
49. Panel frame 9-slice (aged bronze edge, dark tooled leather field), 512²; button plaque 9-slice, 256 x 96.
50. Bar fills — crimson, pale gold, steel; 256 x 32 each, with bevel.
51. Laurel wreath (gold, transparent) 512²; broken laurel; laurel sprig for the favour meter 512 x 64.
52. Thumb emblems — up, sideways, down; 256² each.
53. Vexillum band for the intro card — red cloth with gold fringe, 1024 x 256.
54. Icon sprite (SVG) — twelve armatura helmet emblems (traced from Blender silhouette renders of items 2-8), crossed swords, shield, net, coin, skull, four direction marks, ally chevron, lock, sand-glass.
55. Item icons — one 256² render per weapon, shield and armour piece, from the real props in Blender (consistent lighting; no generated art).
56. Busts — one 512 x 640 portrait per body (twelve), rendered in Blender with the §3 afternoon rig, for the intro card and the opponent plate.
57. Wax-seal plaque for rank-up, 256².

---

## 13. Owner decisions

1. **Blood level.** Recommend the "Arena" default (spray, sand stains, wound marks, corpse pool; no dismemberment) with a Settings choice of Full / Reduced / Off.
2. **Champion bouts at golden hour instead of true dusk.** Recommend yes: the sun stays high enough to light the sand (a real dusk cannot, by the building's geometry), the colour goes deep amber, the shade violet, and the torches are lit.
3. **A twelfth "novice" body for the player and the tutor.** Recommend yes — it is the only way bought armour shows on the player now that the eleven bodies wear their kit. One Meshy generation; rigged by weight transfer in Blender, with a Mixamo upload through the owner's login only if that fails.
4. **The panther becomes a leopard**, and a lion and new horse/aurochs meshes are commissioned. Recommend yes: repaint now (hours), new meshes on the existing skeletons after the fighters are in. Note that the "Numidian Lion" bout shows a tiger today.
5. **Extra Mixamo downloads.** Presentation needs none: the salute, the kneel for missio and the rider poses are short enough to author in Blender. If the owner is logging in for the combat designer's requests anyway, add "Kneeling" and a "Standing Salute" to that batch to save the hand-authoring.
