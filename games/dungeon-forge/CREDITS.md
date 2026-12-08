# Dungeon Forge — Asset Credits

A ForgeFlow Games original. Code © ForgeFlow Labs.

## Structural kits (CC0 — Kenney, kenney.nl)
- Modular Dungeon Kit (fantasy floors/walls/gates/stairs, gate-metal-bars)
- Modular Space Kit (sci-fi floors/walls/gates/stairs, gate-lasers, cables)
- Graveyard Kit (candles, lantern, pillar, debris, coffin)
- Pirate Kit (chest, crate)
- Platformer Kit (key, coin)

## Creatures
- **Quaternius** (CC0, quaternius.com): Ghost, Orc Enemy, Demon, Alien
  (Ultimate Monsters); Imp, Myconid, Cyclops, Ooze Alien, War Bot, Xeno Brute
  (v1.4 batch); Cave Bat, Floating Skull, Wisp, Cave Toad, Cactoro, Gargoyle,
  Shadow Ninja, Spawn of Cthulhu, Tribal Brute, Yeti, Giant, Young Dragon,
  Xeno Drone, Void Floater, Strike Mech, Warframe (v1.6 batch) — all CC0
  (Quaternius / Kenney via the ForgeFlow creature library).
- **Original enemies** — Cultist, Ogre, Cyborg, Sentinel: generated with Meshy
  AI exclusively for Dungeon Forge (rig + walk/run clips).
- **Poly Pizza community models**:
  - Skeleton — CC0
  - Zombie — CC0
  - Spider — Quaternius, CC0
  - Slime — CC0
  - Rat — CC0
  - Animated Robot — CC0
  - Mech — CC0
  - Android bot — CC0
  - Sci Fi Crate — CC0
  - Bot Drone — Luke Sanderson, CC-BY 3.0 (poly.pizza)
  - Plasma Turret — Kai Bracher, CC-BY 3.0 (poly.pizza)
  - Desktop computer — CC-BY 3.0 (poly.pizza)
  - Barrier — Quaternius (via cc0-city), CC0

## Props
- Kenney Graveyard / Pirate / Platformer kits (CC0) — see the kits list above;
  the floor **key** is the Kenney Platformer Kit key (CC0).
- Procedural (code-built, no external asset): standing + wall torches, barrels,
  bookshelves, chests with hinged lids, spike traps, doors, pots/urns/bones,
  wall masonry + floor flagstone shading, contact shadows.
- 2026-12-07: the BitGem "Cube World" GLBs (Unity Asset Store licence — torch,
  wall-torch, barrel, bookshelf, spike-trap, sword, gold key) are no longer
  loaded or shipped. They were moved to `tools/_unused_bitgem/` (dev-only,
  excluded from deploy) pending deletion.

## Audio
- **Music (2026-12-08, CC BY 4.0 - Kevin MacLeod, incompetech.com).** Every track below is
  "Music by Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0,
  http://creativecommons.org/licenses/by/4.0/". Licence checked 2026-12-08 on
  incompetech.com/music/royalty-free/licenses/ (the site's own credit block reads exactly that; no
  per-track exceptions listed). Source MP3s fetched from incompetech.com/music/royalty-free/mp3-royaltyfree/
  into a fresh directory, trimmed / loop-crossfaded / loudness-matched / re-encoded to Ogg Vorbis (lossy-to-lossy;
  edits only: cut, equal-power loop crossfade, gain, limiter). Titles and use:
  - "Lightless Dawn" - main menu + builder
  - "Ossuary 1 - A Beginning" (crypt explore), "Ossuary 4 - Animate" (crypt combat)
  - "Echoes of Time" (cavern explore), "Chase Pulse" (cavern combat)
  - "Dark Times" (fortress explore), "Volatile Reaction" (fortress combat)
  - "The Dread" (sci-fi explore), "Nightmare Machine" (sci-fi combat)
  - "Final Battle of the Dark Wizards" (boss)
  - "Fanfare for Space" (victory sting), "Mourning Song" (defeat sting)
  The in-game Credits screen lists the same line.
- Replaced (no longer shipped; kept dev-only in `tools/_unused_music_2026-12-08/`): the old OpenGameArt/Jamendo
  menu/build/level/victory/game-over tracks.
- Ambience beds (drips, distant echoes, torch crackle, cave wind, machinery hum, vents) are generated in code
  at play time (`runtime/3d/audio.js`) - no files, nothing to license.
- SFX: Kenney RPG Audio, Impact Sounds, Interface Sounds (all CC0) + procedural WebAudio synthesis.
  UI cues are now purely procedural (soft sine/triangle tones). Three loud Kenney files (door open/close, chop)
  were attenuated 5 dB (originals in `tools/_unused_music_2026-12-08/orig_sfx/`).
- 2026-12-07 (1.16.0): the combat SFX layers (swing whoosh, hit/clang impacts,
  spell cast + impact, level-up arpeggio, pickup chimes, footsteps by surface) are
  generated in code at play time (`runtime/3d/audio.js`) - no new audio files, nothing
  added to license. Visual effects (slash arcs, decals, motes, embers) are shader/canvas
  generated in `combat.js` / `fx.js`; no new textures or models.

Full license classes were verified against the library's CREATURES_INDEX.json
at build time; CC-BY attributions listed above are also shown in the in-game
Credits screen.

## v1.1 Player characters
- Knight, Barbarian, Sorceress, Rogue — original characters generated with
  Meshy AI (text-to-3D + auto-rigging) exclusively for Dungeon Forge.
- 1.16.1: the Rogue is her own Meshy model (the earlier build had accidentally
  shipped a copy of the Barbarian). Her Meshy mesh was fitted to the Mixamo
  skeleton and skin weights were transferred in-house (tools, no paid step).
- Locomotion and combat clips (idle/walk/run/slash/finisher/parry/melee/cast/
  hit/death/dodge/jump/stun/block) are Mixamo animations (Adobe Mixamo; the
  Mixamo licence permits use in games), world-space retargeted per hero by
  `tools/df_retarget_clips.cjs` (in-place root, closed loops, per-hero gait
  speeds in `assets/chars/meshy/gait.json`).

## Rendering
- Image-based reflections use three.js `RoomEnvironment` (MIT, three.js
  examples), prefiltered at load — no image file shipped.


## 1.16.0 Graphics
Everything below is CC0 1.0 (public domain). Vendored files live in `assets/tex/` (WebP) and `assets/props/df16/` (GLB).

### Photo PBR texture sets — ambientCG (CC0 1.0; author: ambientCG / Lennart Demes; licence stated on each asset page, https://docs.ambientcg.com/license/)
Downloaded as `<ID>_1K-JPG.zip` from `https://ambientcg.com/get?file=<ID>_1K-JPG.zip`, converted to 1024px WebP (Color, NormalGL, and AO(R)+Roughness(G) packed) and only the converted files are vendored (`assets/tex/<style>_<wall|floor>_<c|n|o>.webp`).
| Used for | Asset | Page |
|---|---|---|
| crypt walls | Bricks 113 A | https://ambientcg.com/a/Bricks113A |
| crypt floor | Paving Stones 138 | https://ambientcg.com/a/PavingStones138 |
| cavern walls | Rock 035 | https://ambientcg.com/a/Rock035 |
| cavern floor | Ground 068 | https://ambientcg.com/a/Ground068 |
| fortress walls | Bricks 111 A | https://ambientcg.com/a/Bricks111A |
| fortress floor | Paving Stones 036 | https://ambientcg.com/a/PavingStones036 |
| sci-fi walls | Tiles 140 | https://ambientcg.com/a/Tiles140 |
| sci-fi floor | Diamond Plate 009 | https://ambientcg.com/a/DiamondPlate009 |

### Props — Poly Pizza (all CC0 1.0, licence https://creativecommons.org/publicdomain/zero/1.0/)
| File | Title | Author | Source |
|---|---|---|---|
| barrel.glb | Barrel | Kenney | https://poly.pizza/m/hTJs1zFzFz |
| barrel2.glb | Barrel | Quaternius | https://poly.pizza/m/MraIiFnpAY |
| crate.glb | Crate | Kay Lousberg | https://poly.pizza/m/yCBoU0iyOk |
| bone.glb | Bone | Kay Lousberg | https://poly.pizza/m/gVLnQi8VrX |
| cage.glb | Cage | iPoly3D | https://poly.pizza/m/WcrsIHK2A3 |
| rockmoss.glb | Rock Moss | Quaternius | https://poly.pizza/m/Oar39tFugM |
| sbarrel.glb | Sci Fi Barrel | Dipper98 | https://poly.pizza/m/KazJcNIpyq |
| scrate.glb | Low_Poly_Crate | prathm | https://poly.pizza/m/Q9EBJqGtMw |

### Procedural
Decal, banner, web, shaft, screen and glow textures, wall/floor relief, moss, damp and AO are generated in code at load (no files).
