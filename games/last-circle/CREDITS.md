# Last Circle — Asset Credits

## 3D models (via Poly Pizza)
- "Pine Tree" by Quaternius — CC0 — https://poly.pizza/m/gX8WmgkeEm
- "Birch Tree" by Quaternius — CC0 — https://poly.pizza/m/k6cozoNfLH
- "Bush" by Quaternius — CC0 — https://poly.pizza/m/92EytlU1El
- "Car" by iloem — CC-BY 3.0 (https://creativecommons.org/licenses/by/3.0) — https://poly.pizza/m/Uap8uBrkU8
- "Container Red" by Quaternius — CC0 — https://poly.pizza/m/vzzCNUB6Zn
- "Barrel" by Kenney — CC0 — https://poly.pizza/m/hTJs1zFzFz
- Palm / broadleaf tree / rocks / treasure chest — Poly Pizza CC0 packs (shared with Pirate's Cove; see that game's credits)
- "Pickaxe" by Kenney — CC0 — https://poly.pizza/m/UHZH2OoWCS
- "Shotgun Double Barrel" by CreativeTrio — CC0 — https://poly.pizza/m/k0fA37Awl8
- "Low poly Pistol" by TARgamSC — CC-BY 3.0 (https://creativecommons.org/licenses/by/3.0) — https://poly.pizza/m/p5Tax9l7mu
- Player characters (soldier / athlete / drifter / wraith / juggernaut / viper), all weapons (pistol / SMG / AR / shotgun / sniper / grenade launcher), items (medkit / bandage / shield potions), crystal deco, and all locomotion + armed + emote animations: AI-generated with Meshy on the owner's account — original to this game

## Cars (assets/props/cars_cc/) - r5/cars, owner 2026-12-07 ("yes credit line is fine, bring the cars back")
Parked cars, service vehicles and wrecks on all three maps. Every model below is CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/), downloaded from Sketchfab on 2026-12-08/09; built into cars.glb (near / far / lowest detail) and cars_low.glb (LOW / phones) by F:/lc_p23/r5/cars/tools. Modified: decimated / atlased / recoloured (merged into one 1024 px texture atlas, 512 px for LOW; per-car muted paint tint; decals and number plates dropped).
- "Generic passenger car pack" by Comrade1280 - CC-BY 4.0 - https://sketchfab.com/3d-models/generic-passenger-cars-pack-20f9af9b8a404d5cb022ac6fe87f21f5 - modified: decimated / atlased / recoloured (sedan, wagon, hatchback, compact, minivan, offroad, pickup, SUV)
- "Generic civil service vehicles pack" by Comrade1280 - CC-BY 4.0 - https://sketchfab.com/3d-models/generic-civil-service-vehicles-pack-8ff2a13f30914932a70c7950cfa58465 - modified: decimated / atlased / recoloured (police car, taxi, post van, utility truck)
- "Abandoned Generic Sedan 1 - Game Ready" by Rashad Ibrahimli - CC-BY 4.0 - https://sketchfab.com/3d-models/abandoned-generic-sedan-1-game-ready-6a2169dafc254f399387a679305bb1bf - modified: decimated / atlased / recoloured
- "Crashed Abandoned Car - Game Ready" by Rashad Ibrahimli - CC-BY 4.0 - https://sketchfab.com/3d-models/crashed-abandoned-car-game-ready-66ef51a84c9843dda53bf0b4b9020011 - modified: decimated / atlased / recoloured
(The older "Car" by iloem and the Kenney Car Kit cars above are no longer drawn: maps.js WORLD_CARS draws these models in their place.)

## Town kit (assets/props/city/, assets/props/cars/) — look + feel wave 4, intake lane ART-B
Buildings, street props, cars, furniture and wall modules are repacked offline (geometry only, meshopt-compressed, positions snapped to a 0.5 mm grid, tangents dropped; palette PNGs recoloured for the slate / red-brick / sand variants). The models themselves are unchanged third-party CC0 art. Source and licence record: `cc0-city/SOURCES.json` + the `LICENSE-kenney-*.txt` files of each kit.
- Kenney "City Kit (Suburban)" 20 — CC0 — https://kenney.nl/assets/city-kit-suburban (building-type-*, fence, planter; also its colormap)
- Kenney "City Kit (Commercial)" 2.1 — CC0 — https://kenney.nl/assets/city-kit-commercial (buildings, skyscrapers, low-detail skyline; also its colormap)
- Kenney "City Kit (Roads)" — CC0 — https://kenney.nl/assets/city-kit-roads (street lights, construction barrier; also its colormap)
- Kenney "Car Kit" 3.1 — CC0 — https://kenney.nl/assets/car-kit (sedan, SUV, taxi, police, van, hatchback, truck, delivery; traffic cone, crate; also its colormap)
- Kenney "Furniture Kit" 2.0 — CC0 — https://kenney.nl/assets/furniture-kit (furniture + wall / door / floor modules)
- Kenney "Graveyard Kit" 5.0 — CC0 — https://kenney.nl/assets/graveyard-kit (park bench; also its colormap)
- Quaternius via Poly Pizza — CC0 — "Fire Hydrant" https://poly.pizza/m/DKkMQbEklp, "Dumpster" https://poly.pizza/m/PKsbolkZSr, "Traffic Barrier" https://poly.pizza/m/cM3aJPU9NS, "Crate" https://poly.pizza/m/3OEFd1AWfa, "Shipping Container" https://poly.pizza/m/dQXRtm5GbO
- Quaternius via Poly Pizza — CC0 — "Shelf Tall" https://poly.pizza/m/TDgvIuorcX (assets/props/city/furniture/shelfTall.glb, Wave 8 interior kit)
- Quaternius via Poly Pizza — CC0 — "Shelf Large" https://poly.pizza/m/3FmjkLClVE (assets/props/city/furniture/shelfLarge.glb, Wave 8 interior kit)
- Quaternius via Poly Pizza — CC0 — "Pallet" https://poly.pizza/m/MwOFAOgOhg (assets/props/city/furniture/pallet.glb, Wave 8 interior kit; uses the already-shipped palettes/quaternius_atlas.png, byte-identical, no new texture)
- Wave 8 furnished interiors: the 31 Kenney "Furniture Kit" 2.0 pieces the houses place (beds, bathroom and kitchen sets, sofas, chairs, tables, lamps, bookcases, TVs, plants) are merged into the houses' meshes at load; every other interior piece (desks, racks, pallets of goods, crates, lockers, rugs, wall decor) and every wall, floor, stair and roof is generated by `runtime/3d/royale/housegen.js` — original to this game

## Textures and particles (assets/tex/, assets/fx/)
- Ground and road textures (1024 px, resized from the 2K diffuse maps, colour unchanged): Poly Haven, CC0 — https://polyhaven.com/a/aerial_asphalt_01 (road_asphalt), https://polyhaven.com/a/asphalt_04 (sidewalk_concrete), https://polyhaven.com/a/aerial_grass_rock (ground_grass_rock), https://polyhaven.com/a/aerial_beach_01 (ground_beach), https://polyhaven.com/a/aerial_sand (ground_sand). Licence: https://polyhaven.com/license
- Particle textures (spark, puff, glow, tracer): derived from Kenney "Light Masks" 1.0 — CC0 — https://kenney.nl/assets/light-masks (shape_e, shape_c, shape_a, streaks_composed_e)
- Wave 10 round 2: assets/tex/water_normal.jpg - downscaled to 512 px from the three.js examples texture waternormals.jpg (github.com/mrdoob/three.js, examples/textures/waternormals.jpg), MIT License, Copyright (c) 2010-2026 three.js authors.
- Wave 10 round 2: assets/tex/water_foam.png - original, generated in-house by _harness/p23/make_water_foam.py (tileable Worley cell walls + periodic value noise, seed 7); CC0, no attribution required. (It replaces the earlier lettier/3d-game-shaders-for-beginners foam image, whose image files are not licensed for reuse, so no BSD-3 line applies.)

## Animation clips (assets/chars/clips/) and the ram-air canopy (assets/props/canopy.glb) — look + feel wave 4, lane ART-A
- Shared character clips `assets/chars/clips/<clip>.glb` (idle, walk, run, death, hit, dance, cheer, jump, swim, crouch, rifle_idle, rifle_walk, rifle_run, rifle_reload, rifle_crouch): the same clips the five per-skin `assets/chars/meshy/<skin>_<clip>.glb` files carry, de-duplicated into one file per clip (bone-translation / scale tracks removed, rotations stored as 16-bit normalised values; measured error 0.0033 degrees). No new source material; the licence is unchanged.
- Death clips `death_front`, `death_front_head`, `death_back`, `death_back_head`, `death_right`, `death_crouch_head`, `death_walking`: Adobe Mixamo animations ("death from the front", "death from front headshot", "death from the back", "death from back headshot", "death from right", "death crouching headshot front" from the Rifle 8-Way Locomotion Pack, and "walking to dying" from the Shooter Pack). Mixamo animations are royalty-free for use in games, including commercial ones (https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html). Only the baked, retargeted clips ship (rotations retargeted onto the Last Circle rig, hips converted to metres); the original FBX files are not redistributed.
- Ram-air canopy `assets/props/canopy.glb` / `canopy.json`: original asset authored for this game (parametric model built in Blender 5.1 by `_tools/art_a_canopy_build.py`); no third-party source. Draco-compressed with glTF-Transform (MIT).

## HUD
- Weapon silhouettes (assets/hud/wpn_*.png): rendered from this game's own Meshy weapon models (`assets/props/meshy_wpn/wpn_<id>.glb`, the models the game shows for all six guns) — original to this game, no third-party licence

## Code (vendored, assets/vendor/three/)
- three.js r172 (including GLTFLoader / DRACOLoader / examples) — MIT — https://threejs.org
- meshoptimizer decoder (examples/jsm/libs/meshopt_decoder.module.js, from three r172) — MIT, Copyright (C) 2016-2022 Arseny Kapoulkine — https://github.com/zeux/meshoptimizer
- Draco decoder (examples/jsm/libs/draco/) — Apache-2.0, Google — https://github.com/google/draco

## Audio
- SFX: Kenney interface-sounds / impact-sounds / rpg-audio packs — CC0
- Parity waves P1-P3 (2026-10, 86 new files, all CC0 1.0, $0): hit / shield / shield-break / explosion one-shots built from Kenney "Impact Sounds" 1.0 and "Interface Sounds" 1.0 (https://kenney.nl/assets/impact-sounds, https://kenney.nl/assets/interface-sounds); mid / far gun layers and the DMR / burst reports from The Free Firearm Sound Library (https://opengameart.org/content/the-free-firearm-sound-library, files https://github.com/buddingmonkey/FreeFirearmsSFXLibrary); vocals by Potapooo (Freesound), qubodup, thebardofblasphemy, Nocturnal_Vanguard (OpenGameArt) and mvVoiceActing (Freesound); footsteps from Fantozzi, TinyWorlds, rubberduck, Peludo (OpenGameArt) and Kenney Impact Sounds. Every file with its source URL and licence: `AUDIO_SOURCES.md` section 6 and `assets/audio/sfx/P1B-SOURCES.txt` / `P23-SOURCES.txt`.
- Sound effects (Wave 10): Sonniss GDC 2024 Game Audio Bundle - Pole Position Production, Dramatic Cat, Systematic Sound, Nick McMahan, Justsoundeffects, InMotionAudio, BluezoneCorp, Sonic Bat, Rescopic Sound (royalty-free Sonniss #GameAudioGDC licence; cut and mixed takes, no attribution required, credited anyway). Per-file sources are in AUDIO_SOURCES.md.
- Sound effects (Wave 10): Kenney - RPG Audio, Impact Sounds, Interface Sounds (CC0 1.0).

(Keep this file shipped with the game per CC-BY attribution requirements.)

## City kit module (runtime/3d/royale/citykit.js) — Wave 6, lane 6C
- No new third-party asset, library or download: citykit.js places and draws the Kenney / Quaternius CC0 kit listed under "Town kit" above with its own colormaps; the slate / brick / sand variants are the recoloured colormaps already shipped in assets/props/city/palettes/, and the O2 theme tints are multiplied on at run time (no new texture).
- Derived data inside citykit.js, both computed offline from the CC0 files above: `COLLIDER_BOXES` (a literal copy of manifest.json's collider boxes, baked from the same geometry) and `PROXY_COLORS` (average wall / roof colours of each building type, sampled from the Kenney colormaps through the models' UVs, used only for the far-LOD box proxy). CC0, like their source.

## Savanna city wiring (runtime/3d/royale/maps.js, towngen.js) — Wave 7, lane 7A
- No new third-party asset, library or download. Savanna's towns, compounds and street dressing draw only what is already credited above: the Kenney City Kit (Suburban / Commercial / Skyscrapers / low-detail) and Car Kit and the Quaternius props (CC0, assets/props/city/**), the road / ground photographs of Wave 4 (CC0, Poly Haven, assets/tex/), and the game's own generated boxes (house(), tower(), sidewalks, lane lines and zebra crossings are procedural geometry and vertex colours, no texture).
- The town layout, street-prop placement and every parcel are generated by towngen.js (the project's own code; the block / parcel bisection is transliterated from BLOCKTOOTH's citygen.ts, same owner).

## Savanna city polish (runtime/3d/royale/maps.js, towngen.js, citykit.js) — Wave 7, lane 7A2
- No new third-party asset, library, download or spend ($0). The denser towns, the five compound kinds, the extra street dressing and the car paints use only what is already credited above: the Kenney City Kit (Suburban / Commercial / Skyscrapers), Car Kit (the parked cars), Graveyard Kit (benches) and Quaternius props (hydrants, lights, planters, barriers, cones, dumpsters, crates, shipping containers), all CC0 (assets/props/city/**, assets/props/cars/**), plus the game's own procedural boxes (house(), tower(), the silo, the facade windows, awnings, porches, chimneys and rooftop units are generated geometry and vertex colours, no texture).
- The car paint is a fragment-shader recolour of the existing Kenney Car Kit palette texture (citykit.js `installCarPaint`): no new texture; the saturated body swatches take a per-instance colour, the glass, tyres and lamps keep the CC0 texture.
- The Kenney skyscraper-c and skyscraper-d models are no longer placed (their manifest collider box stops 3 m short of the drawn rear); nothing was removed from assets/.

## Savanna city completion (runtime/3d/royale/maps.js, towngen.js, citykit.js) — Wave 7 completion round, lane D2
- No new third-party asset, library, download or spend ($0). The taller downtown draws the SAME Kenney Skyscraper / Commercial CC0 models (assets/props/city/**) stretched vertically at run time (citykit.js `sy`, a vertical-only scale: no new mesh, no new texture); the towers' glass shafts, the gas stations, markets, clock-tower plazas, sports courts, hay, wood piles, rubble, crop fields, cornice bands and the windbreak acacias are the game's own procedural boxes, vertex colours and ground decals (and the existing instanced acacia), no texture and no third-party source.
- The coarse far copy of the acacia's trunk (maps.js `clusterSimplify`, vertex clustering with quadric placement after Lindstrom / Garland-Heckbert) is computed at load from the shipped CC0 tree model (assets/props/tree.glb); nothing was added to assets/.

## Town themes: resort and lodge colourways (assets/props/city/palettes/*, Wave 7b, lane B3)
- (Extends the "Town kit" section above: its palette PNGs are also recoloured, for the resort (Isla Viva) and lodge (Deepwood) town themes, in six colourways each - coral, mint, lagoon, sun, shell, rose / pine, cedar, walnut, driftwood, forest, barn.)
- No new third-party asset, library, download or spend ($0). The 24 new palette PNGs (suburban_<colourway>.png, commercial_<colourway>.png) are programmatic recolours of the two Kenney colormaps already credited above (City Kit Suburban 20, City Kit Commercial 2.1, CC0): _tools/art_b_city.py replaces the flat colour of four swatches (wall, roof, trim, door / ground-floor band), keeps each swatch's own light-to-dark ramp, and for the lodge paints horizontal board lines into the wall swatch. No model, texture or photograph was added; the GLBs are untouched. CC0, like their source.
- Derived data (computed offline from the same CC0 files): manifest.json themes / swatch_use and citykit.js PROXY_COLORS_X (average wall / roof colours of each building type in each new colourway, sampled through the models' UVs, used only for the far-LOD box proxy).

## Isla Viva and Deepwood towns, the crater-rim village and the mill bridge (runtime/3d/royale/maps.js, towngen.js, citykit.js) — Wave 7b, lane B1
- No new third-party asset, library, download or spend ($0). The resort and lodge towns, the Lagoon Docks village, the Volcano Rim ruin village and the Riverside Mill bridge draw only what is already credited above: the Kenney City Kit (Suburban / Commercial / Skyscrapers) and Car Kit, the Quaternius palm / pine / rock props, and the project's own box-built houses (maps.js house() / ruinHouse()), decks, stilts, retaining walls, arches, columns, stair ramps and bridge - all axis-aligned boxes and wedges generated at build time from towngen.js layouts (the project's own code). Nothing was added to assets/ by this lane.
- The resort and lodge house colours are the colourways of the recoloured palettes credited above (RESORT_LOOKS / LODGE_LOOKS of lane B3), so a built house and a kit shell wearing the same colourway agree.

## Parity waves P1 / P2 / P3 (2026-10) — new assets, all free ($0); merged from the lanes' credits files
### 3D models
- Marksman Rifle `assets/props/wpn_cc0/wpn_dmr.glb`: "Sniper Rifle West" by Pichuliru — CC0 1.0 — https://poly.pizza/m/kwJawENuvA (file https://static.poly.pizza/8911738d-1bc6-405d-9345-8c1f7d55bfd6.glb)
- Burst Rifle `assets/props/wpn_cc0/wpn_burst.glb`: "Rifle Assault East" by Pichuliru — CC0 1.0 — https://poly.pizza/m/xrJfQgAuDL (file https://static.poly.pizza/50533c95-ee1a-4906-84e8-06075367a503.glb)
- Light Machine Gun `assets/props/wpn_cc0/wpn_lmg.glb`: "Rifle Battle East" by Pichuliru — CC0 1.0 — https://poly.pizza/m/tJaWNYo064 (file https://static.poly.pizza/d069e816-a253-4237-9c02-12b3ab54167f.glb), with the folded "Bipod" by Quaternius — CC0 1.0 — https://poly.pizza/m/Ugy8tjR3Ju (file https://static.poly.pizza/ec8b842c-4dc4-4a81-9fb1-b18cd99c601e.glb)
  (each baked to a static game GLB: skin stripped at its rest pose, metres, no textures; licence https://creativecommons.org/publicdomain/zero/1.0/)
- Supply crate `assets/props/supply_crate.glb`: "Crate_Metal" from Quaternius' "Fantasy Props MegaKit" (free Standard version) — CC0 1.0 — https://quaternius.com (the pack's License_Standard.txt: CC0 1.0 Universal); baked in Blender 5.1, textures 2048 -> 512 px JPEG
### Textures
- Facade detail `assets/tex/facade_detail.jpg`: "Painted Plaster Wall" by Poly Haven — CC0 — https://polyhaven.com/a/painted_plaster_wall (file https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/painted_plaster_wall/painted_plaster_wall_diff_1k.jpg); greyscale, 512 px, made seamless. Licence https://polyhaven.com/license
- Wall grime `assets/tex/wall_grime.jpg`: "Concrete Wall 003" by Poly Haven — CC0 — https://polyhaven.com/a/concrete_wall_003 (file https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_wall_003/concrete_wall_003_diff_1k.jpg), unmodified
- Building detail strips `assets/tex/bld_detail.jpg` + `assets/tex/bld_normal.jpg` (lane r5/world, 2026-12-01; desktop medium and up only): 13 CC0 1.0 material sets by ambientCG (Lennart Demes, https://ambientcg.com, licence https://docs.ambientcg.com/license/ - CC0 1.0 Universal), each the 1K-JPG download (https://ambientcg.com/get?file=<id>_1K-JPG.zip), Color + NormalGL + Displacement packed by `_tools/building_tex.py` into 512 px layers (luminance high-pass, joint mask, normal x / y):
  - Bricks101 (brick): https://ambientcg.com/view?id=Bricks101 - CC0 1.0 - zip 7.8 MB
  - Plaster001 (outside plaster / stucco): https://ambientcg.com/view?id=Plaster001 - CC0 1.0 - zip 7.4 MB
  - PaintedPlaster017 (painted inside walls / ceilings): https://ambientcg.com/view?id=PaintedPlaster017 - CC0 1.0 - zip 4.7 MB
  - WoodSiding009 (board siding): https://ambientcg.com/view?id=WoodSiding009 - CC0 1.0 - zip 4.3 MB
  - RoofingTiles013A (roof tiles): https://ambientcg.com/view?id=RoofingTiles013A - CC0 1.0 - zip 4.3 MB
  - Concrete047A (concrete): https://ambientcg.com/view?id=Concrete047A - CC0 1.0 - zip 8.6 MB
  - WoodFloor051 (wood floors): https://ambientcg.com/view?id=WoodFloor051 - CC0 1.0 - zip 5.1 MB
  - Tiles107 (tiles): https://ambientcg.com/view?id=Tiles107 - CC0 1.0 - zip 3.2 MB
  - Fabric030 (upholstery / curtains): https://ambientcg.com/view?id=Fabric030 - CC0 1.0 - zip 11.1 MB
  - Wood051 (furniture wood / doors): https://ambientcg.com/view?id=Wood051 - CC0 1.0 - zip 6.7 MB
  - CorrugatedSteel009 (sheet metal): https://ambientcg.com/view?id=CorrugatedSteel009 - CC0 1.0 - zip 3.9 MB
  - Leather037 (leather sofas / armchairs; added 2026-12-09): https://ambientcg.com/view?id=Leather037 - CC0 1.0 - zip 7.3 MB
  - Metal009 (brushed metal: appliances, racks, metal frames; added 2026-12-09): https://ambientcg.com/view?id=Metal009 - CC0 1.0 - zip 4.8 MB
- 2K surfaces `assets/tex/hi/*.avif` (owner 2026-12-21; desktop High and Ultra only, 10.7 MB; packed by `_tools/surf2k_tex.py` into grey planes: luminance / joint mask / normal x / y, or a colour ratio), all CC0 1.0:
  - walls and roofs `b0`-`b5`, `b10`: the 2K-JPG downloads (https://ambientcg.com/get?file=<id>_2K-JPG.zip) of seven of the ambientCG sets above - Bricks101, Plaster001, PaintedPlaster017, WoodSiding009, RoofingTiles013A, Concrete047A, CorrugatedSteel009
  - ground `t_aerial_grass_rock`, `t_aerial_beach_01`, `t_aerial_sand`: the 2K diffuse maps of the Poly Haven ground photos above (https://polyhaven.com/a/aerial_grass_rock, /aerial_beach_01, /aerial_sand; licence https://polyhaven.com/license)
  - close-up ground `n_grass`, `n_sand`: ambientCG Grass004 (https://ambientcg.com/view?id=Grass004) and Ground054 (https://ambientcg.com/view?id=Ground054)
- Ground detail strips `assets/tex/gnd_detail.jpg` + `assets/tex/gnd_normal.jpg` (2026-12-21; desktop high / ultra only; packed by `_tools/ground_tex.py`: luminance ratio, roughness and relief of 4 layers): Poly Haven asphalt_04, aerial_grass_rock and aerial_asphalt_01 (from the shipped ground / road textures above), CC0 - https://polyhaven.com/a/asphalt_04 https://polyhaven.com/a/aerial_grass_rock https://polyhaven.com/a/aerial_asphalt_01; ambientCG Concrete047A, CC0 1.0 - https://ambientcg.com/view?id=Concrete047A
- Particles `assets/fx/fx_sheet.png` (fireball, smoke puffs, debris), `assets/fx/fx_sheet_p1e.png` (the phones' copy of the P1 sheet) and `assets/fx/fx_smoke_body.png` (the smoke grenade's cloud): original procedural art made for this game (numpy + PIL generators, fixed seeds) — our own work, no third-party pixels
### HUD
- `assets/hud/wpn_frag.png`, `wpn_smoke.png`: rasterised from hud.js's own SVG icons — original to this game
- `assets/hud/wpn_dmr.png`, `wpn_lmg.png`, `wpn_burst.png`: rendered by `_tools/art_b_wpn.py` from the CC0 gun models above — CC0 like their source
### Animation clips (assets/chars/clips/) — Adobe Mixamo, royalty-free for games (https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html); only the baked, retargeted clip GLBs ship, never the FBX files; source https://www.mixamo.com (local library F:/games/forgeflow-games-assets/_downloaded/mixamo/animations/)
- P1 (24 clips, `manifest_p1f.json`): Rifle 8-Way Locomotion Pack "walk / run / walk crouching" left, right, backward, "jump up", "jump loop", "jump down" (rifle_walk_*, rifle_run_*, rifle_crouch_*, jump_*); Pistol Handgun Locomotion Pack "pistol strafe" (pistol_strafe_left / _right); Action Adventure Pack "falling idle", "hard landing" (fall_idle, land_hard); Basic Shooter Pack "toss grenade"; Scary Zombie Pack "zombie crawl", "running crawl" (dbno_crawl, dbno_crawl_fast); Male Injured Pack "injured idle"; Gestures Pack Basic "being cocky" (emote_cocky); Breakdance Pack "breakdance uprock", "breakdance footwork 2", "flair" (emote_uprock / _footwork / _flair)
- P2 / P3 (10 clips, `manifest_p23.json`): Rifle 8-Way Locomotion Pack "idle", "walk forward", "run forward", "sprint forward", "walk crouching forward", "sprint left", "sprint right", "turn 90 left", "turn 90 right" (rifle_idle_g, rifle_walk_g, rifle_run_g, rifle_sprint_g, rifle_crouch_g, rifle_sprint_left / _right, turn_left_90 / _right_90); slide.glb = Soccer Game Pack "soccer tackle (2)" (hips, legs, spine) + Rifle 8-Way "walk crouching forward" (upper body), a composite of the two Mixamo clips, no hand-keyed poses
### Code (vendored, MIT)
- `assets/vendor/three/examples/jsm/postprocessing/SMAAPass.js`, `shaders/SMAAShader.js`, `shaders/FXAAShader.js`: three.js r172 (npm three@0.172.0, byte-identical) — MIT, three.js authors — https://threejs.org (SMAA: Jorge Jimenez et al.; FXAA: Timothy Lottes / NVIDIA)
- Written for this game after published methods (no code copied): the folded FXAA in `runtime/3d/lc_output_pass.js` (Lottes, NVIDIA FXAA white paper); the colour-blind correction (simulation matrices from Machado, Oliveira & Fernandes 2009, error redistribution after Fidaner, Lin & Ozguven 2005)
### No asset (code only)
- Team modes, knock-and-revive, pings, the frag mesh, smoke-cloud shader, decals, supply-drop logic, death piles, the container liveries, the Old Mall, the woodyards, the rotation cover, the road smoothing and the wall wear are built in code. Nothing was bought; nothing was re-rolled in Meshy.

## Wave 10 round 1 (2026-11) — lane R1B guns in hand
- No new assets, clips or downloads in R1B. It uses the existing CC0 gun models already on disk (their metal/polymer roughness maps are derived in code) and the existing Mixamo clips (rifle leg clips reused for the pistol, with no new clip fetched).

## Wave 10 round 3b (2026-11) — lane R3B characters
- `assets/props/loot/ammo_light.glb`, `ammo_medium.glb`, `ammo_heavy.glb`, `ammo_shells.glb`, `ammo_grenades.glb`: built from Kenney "Survival Kit" parts (box, box-large, box-large-open, bucket) by Kenney (https://kenney.nl), CC0 1.0, plus a "Crate" by Quaternius via Poly Pizza (https://poly.pizza/m/CnMGEDwg8s), CC0 1.0. Recoloured per ammo type, with procedurally built rounds, shotshells and 40 mm rounds.
- `assets/props/loot/frag.glb`, `smoke.glb`: original geometry built in-house with a lathe (procedural), no third-party asset.
- No new animation clips: the reload, surface-swim and swap poses are runtime corrections layered on the existing Mixamo clips.

## Wave 10 round 3 (2026-11) — lanes R1A homes + R3A interiors
- `assets/props/city/furniture/` bathroomSink, bedBunk, bench, cabinetBedDrawerTable, chairRounded, coatRack, hoodLarge, kitchenCabinetUpperCorner, kitchenCabinetUpperDouble, kitchenFridgeLarge, loungeChairRelax, loungeDesignSofaCorner, showerRound, tableCoffeeGlass, televisionVintage, washerDryerStacked (lane R1A): Kenney "Furniture Kit" 2.0 by Kenney (https://kenney.nl/assets/furniture-kit), CC0 1.0, repacked offline like the rest of the kit.
- assets/tex/interior_art.jpg (1024x1024 art atlas, 16 pictures, ~117 KB): original work generated by _tools/interior_art.py (numpy + Pillow, fixed seeds) in this repository; no third-party image; licence: this repository's own.
- No PolyPizza, Kenney or other third-party asset was added by lane R3A. Per git diff --name-status f7441b132..HEAD, the only added files are _tools/interior_art.py and assets/tex/interior_art.jpg.

## Menu / title-screen UI (2026-12-14)
- `assets/ui/key_menu.jpg` (1280x720, ~114 KB): original key art generated with xAI image generation (grok-imagine-image, one prompt, one accepted output, ~$0.02) for this game; no third-party image, no text or logo in it. Used behind the title screen, the loading screen and the lobby. Licence: this game's own (generated output owned by the owner).
- All menu icons (emblem, nav, modes, challenge and control icons) are original inline SVG written for this game (`MIC` / `CHAL_SVG` in `runtime/3d/royale/hud.js`); no icon font, no third-party icon set.
- Fonts (unchanged, already loaded by hud.js from Google Fonts): Orbitron by Matt McInerney and Rajdhani by Indian Type Foundry, both SIL Open Font Licence 1.1.
- No audio was added: the menu hover / confirm sounds reuse the already-credited Kenney UI clips (`ui_click`, `ui_ok`) at a lower volume, with a synthesized blip as fallback.

## Trees, bushes and grass tufts on desktop High / Ultra (assets/props/trees_hd/) - lane gfx-trees, 2026-12-21
- All from Poly Haven, CC0, 1K textures; leaves cut out and arranged into boughs, colours graded, bark re-tiled (`_tools/trees_hd/atlas.py`, `grass.py`):
  - Fir Tree 01 - https://polyhaven.com/a/fir_tree_01 (pine needles)
  - Pine Bark - https://polyhaven.com/a/pine_bark (pine bark)
  - Jacaranda Tree - https://polyhaven.com/a/jacaranda_tree (tree leaves)
  - Bark Brown 02 - https://polyhaven.com/a/bark_brown_02 (tree and bush bark)
  - Shrub 03 - https://polyhaven.com/a/shrub_03 (birch leaves)
  - Sakura Bark - https://polyhaven.com/a/sakura_bark (birch bark, whitened, with drawn marks)
  - Shrub 04 - https://polyhaven.com/a/shrub_04 (bush leaves)
  - Island Tree 01 - https://polyhaven.com/a/island_tree_01 (bush leaves)
  - Grass Medium 02 - https://polyhaven.com/a/grass_medium_02 (palm fronds and grass tufts)
  - Palm Tree Bark - https://polyhaven.com/a/palm_tree_bark (palm bark)
- The tree shapes are our own (`_tools/trees_hd/treegen.py`), built on the trunk line and crown outline of the game's existing Poly Pizza props credited above, so a tree hides what it hid.

## Wave 10 (2026-12-21): sharper characters and guns on desktop HIGH / ULTRA
- `assets/chars/hd/` (soldier, athlete, juggernaut, viper, wraith; 2K and 1K AVIF): repacked by `_tools/char_hd.py` from the 2048 px textures of this game's own Meshy models (the same generations as `assets/chars/meshy/`), with the surface of the original high-polygon model baked into the normal map. No new generation, nothing bought.
- `assets/props/wpn_hd/burst_*`, `dmr_*`, `lmg_*`: made by `_tools/gun_hd.py` for the three CC0 gun models credited above (unwrap, bevel and occlusion bakes in Blender; part colours from the models). Worn metal, streaks and wood grain from ambientCG Metal009, Plastic010 and Wood051 (https://ambientcg.com), CC0 1.0.
- `assets/props/wpn_hd/detail.avif`: close-up steel / polymer / wood layer by `_tools/gun_hd.py`: drawn scratches and stipple plus ambientCG Metal009, Plastic010, Plastic013A and Wood051 (https://ambientcg.com), CC0 1.0.
