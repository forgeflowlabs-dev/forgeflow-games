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
- Music: OpenGameArt/Jamendo tracks from the ForgeFlow stock music library
  (menu/build/level themes, victory, game over) — CC licenses.
- SFX: Kenney RPG Audio, Impact Sounds, Interface Sounds (all CC0) +
  procedural WebAudio synthesis.

Full license classes were verified against the library's CREATURES_INDEX.json
at build time; CC-BY attributions listed above are also shown in the in-game
Credits screen.

## v1.1 Player characters
- Knight, Barbarian, Sorceress, Rogue — original characters generated with
  Meshy AI (text-to-3D + auto-rigging) exclusively for Dungeon Forge.
- Locomotion clips (idle/walk/run) are Mixamo animations retargeted onto the
  Meshy rigs (Mixamo licence permits use in games); combat clips are Meshy
  animation-library actions.

## Rendering
- Image-based reflections use three.js `RoomEnvironment` (MIT, three.js
  examples), prefiltered at load — no image file shipped.
