# Understone — Changelog

## v4.2 (World/E2E) (2026-12-08) - hydrostatic water, the Cairn Vault, herbs, end-to-end driver
- WATER: every liquid is now poured by one flood-fill (`fillBasin`) into a closed basin, so worlds start with zero active liquid cells. Oceans sit in boxed beach basins (dune columns + inland clamp), ponds need a level rim, lava lakes and hell lava are basin-filled, a final sweep removes any stray cell. Liquid sim is conservative (no top-off). `water_audit.mjs` counts airborne / spill / in-structure / wrong-biome / sky / shallow-lava cells: 0 defects across 40 worlds (sizes 2100, 3400, 5000). Old saves keep their old water.
- CAIRN VAULT (`js/world/structures.js`): original 76x60 reliquary under the graveyard ring, `world.structures.vault`, tiles vaultBrick / vaultGate / vaultSpikes / sigilStone + wall vaultWall (appended after stoneBrick, so old tile ids hold).
- HERBS: `placeHerbs` + `herbnature.js` regrowth; spikes ignore fireproof immunity (`player.js`); save.js stores structures/ponds (additive).
- FULL-PLAYABILITY FIXES (found by the real-input e2e): wood/dirt/stone WALL items now place background walls (`items.js` used solid blocks, so no player could ever build a valid house); `checkHousing` counts the placeable Wooden Table as the flat surface; `findFreeHouse` hands a newcomer the nearest free valid house (was the first in Set order = a village house); placing a block over a herb sprout/bloom/sapling uproots it; hammering off a background wall returns the item.
- VAULT ENTRANCE: the 14-row one-way platform stack (hold Down = one 100-tile fall) is replaced by solid, torch-lit zig-zag stone ledges 4 rows apart (max single-column free fall 11, no fall damage on the way down; climbing back is a tight jump, see the report).
- BOSS TELEGRAPH + BALANCE: the boss bar shows `WARDED - smash the N orbiting cairn stones` (blue-cyan bar) / Sporemother `COCOONED - pop the N spore pods`. Cairnwarden HP 3600 -> 2800 -> 2400, stone HP 150 -> 130, stone laser 18 -> 16 (sim: melee and ranged both win, naked loses; unassisted browser win NOT proven, see `_reports/E2E_WORLD_2026-12-08.md`). `selftest_content` now asserts the cairn_melee sim.
- `main.js`: one line registers HerbNature. `selftest_world.mjs` W4: the surface-drop check now skips the vault pilgrim shaft columns (a built, platform-studded descent).
- `selftest_world42.mjs` (151 checks, wired as selftest [9]); `e2e_play.py` Playwright driver with real input.

## v4.2 (Content) (2026-12-08) - alchemy, two original bosses, an invasion, a comet
Entities / items lane. Full report: `_reports/CONTENT_2026-12-08.md`. Selftest: `selftest_content.mjs` (section [8] of `selftest.mjs`); `reachability.mjs` extended (herbs, one-of boss loot, comet ore).
Brief: EMULATE the progression roles of a dungeon boss, an evil-tier boss, an invasion and a meteor - do not copy. All designs, names and art are original.
- **Herbs + alchemy:** 7 plantable herbs (Daybloom, Duskthistle, Sandsage, Frostcress, Emberpetal, Glowroot, Mushroom) with seeds, sprout -> ripe growth, soil / depth / day-or-night bloom rules, harvest returns seeds. Dryad sells all seeds. 15 potions total (Lesser/Healing, Lesser/Mana, Ironskin, Regeneration + Swiftness, Nightsight, Seeker, Prospector, Featherfall, Hawkeye, Gillbreath, Cinderskin, Lodesight). New Alchemy Table (also counts as a Placed Bottle; 1/3 chance per ingredient is not consumed).
- **Cairnwarden (vault guardian):** warded stone idol; kill 4 orbiting cairn stones, then slam / shock-wave / rune-pillar phase, then an enraged rotating rune-beam phase. Arena rule: leave the vault arena 2 s and it retreats. Summon: Warden Sigil (anvil). Loot: Warden Core, Rune Shards, Alchemy Table, one of 3 weapons.
- **Sporemother (evil tier, two stages, hazard-based):** stage 1 = cocooned + rooted, pop 5 spore pods while eruption pools and drifting clouds punish standing still; stage 2 = she leaps after you and every landing leaves a long-lived rot pool; at 50% she re-cocoons behind 2 regrown pods. Summon: Rotseed (altar) in the corruption. Loot: Sporeheart (needed to craft the Guide Voodoo Doll - the Wall of Flesh is now gated behind her).
- **Lantern Procession (invasion):** night event, 5 roles (Lantern Wisp, Cairn Pikeman, Pale Bellringer, Standard-Bearer with a damage aura, Pallid Captain), 5 waves, progress bar, summon (Procession Lantern) + natural trigger after the Cairnwarden falls, loot (Pallid Cloth, Lantern Shards, Bearer's Sash, Captain's Crest, Marchbreaker).
- **Comet (falling-star event):** after the Eye (1 in 6 nights) or the first Eater / Cairnwarden / Sporemother kill (guaranteed) a comet lands at midnight far from spawn and structures, leaving Starmetal ore (50% pick, does not burn) + Comet Wisps. Starmetal pickaxe, blade and a 3-piece magic set.
- **Fixes in passing:** boss minions leave with their boss; `Combat` pays one guaranteed `lootPick` item; spawner ignores marchers/minions in distance despawn; Prospector / Gillbreath / Cinderskin wired into `player.js`.
- Published save key unchanged. New state lives only in `progress.events` (additive; old saves load).

## v4.1 (UI/Render) (2026-12-07) - phone play, minimap, settings, inventory UX, render hardening
UI / render / audio / UX / performance / mobile lane. Full report: `_reports/UX_2026-12-07.md`. Selftest: `selftest_ui.mjs` (wired in as section [7]).
- **Mobile:** new touch controls (`js/ui/touch.js`: floating stick, JUMP/E/BAG/MAP, touch to mine/place/aim, pinch zoom), DPR-aware zoom, viewport-fit=cover, autosave on page hide.
- **Gamepad:** `js/ui/gamepad.js` (move, aim, use, interact, hotbar, inventory pointer mode, pause, map).
- **Minimap + full map (M)** with fog of war, saved under new key `understone.map.v1` (published save keys unchanged).
- **Settings:** shared title/pause panel (`js/ui/settings.js`): audio, shake, lighting, FPS, particles, minimap, zoom, UI size, touch mode, key rebinding.
- **Title / new world:** key-art title, world size (Small/Medium/Large) and seed; corrupt save falls back to a new world with a notice.
- **Inventory:** responsive slot size, panel above hotbar, tabs on narrow screens, click-to-pick, sort / quick stack / loot all, trash slot, buffs strip, breath and boss bars.
- **Render/audio:** per-biome night/dusk grading with no sky seam, chunk eviction (memory was unbounded), budgeted re-render, particle quality, procedural SFX fallbacks, audio resume on user gesture, new worlds start in daylight, error isolation per system.
- No new asset files (title uses existing keyart.png; extra SFX are synthesized).

## v4.1 (Combat/Content) (2026-12-07) - guns, potions, buffs, boss fixes, reachability proof
Combat / content / progression lane. Full report: `_reports/COMBAT_2026-12-07.md`. Selftest: `selftest_combat.mjs` (wired in as section [5]); `reachability.mjs` proves every item is obtainable (180/180).
- **Bug fixes:** silent despawn no longer uses `hp === -1` (a real kill landing on -1 ate its loot/coins); inventory-open no longer swings weapons; full pack no longer magnets drops or spams callbacks; drops capped at 300; arrows no longer tunnel through small enemies (swept hit test); crit now applies before defense; enemy projectiles get variance + exact half-defense; goblinScout and wanderingEye now actually spawn; 3 unobtainable items (waterBolt, luckyHorseshoe, shackle) now drop; Eater of Worlds splits at 75% HP with a conserved HP pool and one "defeated" announce; servants/bees capped.
- **New content:** Flintlock Pistol, Musket, Musket Ball (guns + bullets), Unholy Arrow (pierce, falloff), Daybloom, Mushroom, Bottled Water, Ironskin and Regeneration potions (8-min buffs, persisted in `progress.buffs`, no save-format change), Slime Staff (summon minion), natural Eye of Cthulhu night spawn (research conditions), deterministic chest loot tables with accessories.
- **Research-faithful stats:** shortswords, spear, trident, boomerang, Vilethorn, Water Bolt, Flower of Fire, Demon Scythe, jungle armor, Sunfury, Ball O' Hurt; Shadow set = x1.15 move speed (invented swing bonus removed).
- **Inventory:** `canFit`, `quickStackInto`, `sortMain`, stack-cap and craft-into-full-pack checks.
- **Housing:** one NPC per room (a 2-tile door gave two door keys).
- Published save key `understone.save.v1` unchanged; old saves load.

## v4.1 (World) (2026-12-07) — saves, swimming, caverns, sky islands
World / physics / player / save lane. Full report: `_reports/WORLD_2026-12-07.md`. Selftest: `selftest_world.mjs` (+66 checks, wired in as section [6]).
- **Save fix (data loss):** saves made before the 2100 -> 3400 width change were rejected by `loadGame` (size check) and then
  *deleted* by the fresh-world branch in `main.js`. `loadGame` now re-dimensions the world to the save (`World.resize`, `onResize`
  hooks for Liquids/Lighting/TileRenderer), validates + decodes BEFORE touching the live world, and stashes any unreadable save under
  `understone.save.v1.bak`. Published key `understone.save.v1` unchanged; new fields are additive (`savedAt`, `skyIslands`, `player.breath`);
  a legacy save without them loads (tested, including a real 2100-wide save in the browser). A rollback copy (`.bak`, refreshed every
  15 min) is kept; mid-air sand is saved as landed sand; a save made while dead wakes at spawn instead of loading a 0-HP ghost.
- **Swimming:** hold Jump in water/lava to tread upward (before, only the bottom-jump existed, so a pool deeper than ~5 tiles was a trap).
  [T] rate 3.6 px/t x 0.5 water factor (~6.5 tiles/s).
- **Platform stairs:** walking into a stair of platforms steps up, walking down glues to the next step (research 01 5.4 StepUp/StepDown).
- **Cobwebs** now slow and clamp the player (research 01 sec.4 StickyMovement constants in `PHYS.web*`).
- **Doors:** walking into a closed door opens it and it closes behind you; hand-opened doors stay as left.
- **Hellstone burns** (`touchDamage` existed in the registry but was never applied): 20 dmg/s on contact, molten set immune.
- Grapple lets go when its anchor block is mined; respawn clears grapple/bobber/jump; low-gravity (space) zone no longer causes fall damage;
  mouse buttons released on focus loss.
- **Falling sand:** sand PLACED in mid-air now falls immediately; sand rests on platforms; in-flight sand survives a save.
- **Worldgen:** real **caverns** (noise-edged rooms with satellite lobes, lava lakes below 72% depth) and vertical **chasms** (the underground was a
  mesh of 2-4 tile worm tunnels), thinner tunnel mesh, 20x more **pots** (5-13 -> ~227), **sky islands** (grass/dirt islands with a
  house and a loot chest: Lucky Horseshoe / Cloud in a Bottle / Hermes Boots + gold, fallen stars, potions), `WORLD_SIZES` presets
  (small 2100 / medium 3400 / large 5000 wide).
- **Lighting:** moonlit night floor + cool tint (the surface was near-black all night and for the first ~2 min of a new world, which starts at tick 0 = start
  of dawn); open air under a floating island/overhang is sunlit.

## v4.0 (2026-07-02) — UI overhaul, fall-through fix, equipment depth
- **Fall-through bug fixed** (owner-reported): worldgen surface-safety pass now BRIDGES
  narrow (≤2-wide) deep shafts with real floor (still mineable) — verified **0 traps across
  12 seeds** (was ~1 invisible trap/world). Wide cave mouths stay open.
- **HUD/UI overhaul**:
  - Hotbar moved to **bottom-center** (was top-left)
  - Keybinds: **I = inventory, C = crafting** (E kept as alias); typing in search no longer moves the player
  - **Paper-doll equipment**: head/chest/legs/**feet** armor + **5 accessory slots** around a
    live character preview that shows the equipped armor set; stats panel (defense, speed, regen, crit)
  - **Pointer drag-and-drop** to move/equip/stash items (+ right-click split, shift-click quick-equip/sell/stash, drag-out to drop in world)
  - **Searchable recipe book**: category filters, have/need ingredient counts per recipe, station requirements shown; lists ALL recipes (dimmed when uncraftable)
  - Rarity glow tiers incl. Legendary; richer tooltips (modifiers, accessory effects)
- **Accessories** (real effects): Hermes Boots (+speed), Cloud in a Bottle (double-jump),
  Band of Regeneration, Lucky Horseshoe / Obsidian Shield (no fall damage), Shackle/Amulet (+def/crit), Feral Ring
- **Feet armor**: Leather/Iron/Gold/Molten Boots
- **Genre → RPG** (classes, gear, reforge, builds) so it appears under the RPG browse tab


## v2.1 (2026-07-02) — "Town & Trail" (progression completeness)
- **Fallen stars** rain at night and evaporate at dawn — Mana Crystals are now craftable
  (the mana progression dead-end is fixed). Stars twinkle with an additive glow.
- **Grappling Hook**: skeleton Hook drop (4%) + 3 chains @ anvil; kinematic pull at
  11 px/tick per the decompile (research 01 §8), latch resets fall damage, jump releases
  with a half-jump. Chain rendered dashed.
- **Lesser Healing Potions** (2 bottles + 2 gel @ placed bottle): +50 HP, 60 s potion
  sickness. **Poisoned** debuff (hornet stingers, 10 s, never kills).
- **Town NPCs**: Rowan the Guide spawns at world spawn with 10 rotating gameplay tips;
  **Sela the Merchant** moves in when you hold 50 silver AND build a valid house —
  flood-fill housing check (enclosed ≤750 tiles, 40% walls, light, chair, work surface,
  door). Merchant shop: torches, arrows, healing potions, bottles. NPCs persist in saves.
- **Jungle biome** (mud + jungle grass band) with **Hornets** (standoff AI + poison
  stingers, Stinger drops) and Jungle Slimes.
- **Spears** (Spear, water-element Trident): extend-retract thrust, multi-hit through
  enemy i-frames. **Flail** (Ball O' Hurt, shadow): thrown ball on chain, out-and-return
  with infinite pierce, spiked-ball render.
- **Bedroll** (10 wood + 5 cobwebs): place and right-click to set your spawn point.
  Wooden Chair craftable (housing comfort item).
- Item drops in the world now render their real PixelLab icons.
- Fix: housing flood-fill treated doorways as passable (rooms never validated).


## v2.0 (2026-07-02) — "Elements & Animation" (owner feedback round)
- **PixelLab asset pipeline** (`pipeline/understone_pixellab.mjs`): 106 real item icons
  (auto-derived prompts from the item registry, 32×32 RGBA) now render in hotbar,
  inventory, crafting, chests, and in the player's HAND; 10 animated characters
  (hero + 9 enemies) with walk/idle/attack/jump/dying frame sets, east-generated + mirrored.
- **Held item & swing**: selected item visibly held at rest and swung through a 160°
  overhead arc; element-tinted arc flash (Terraria-style); precise content-box scaling.
- **Elements**: fire/ice/lightning/water/shadow weapon tiers (Frostbrand, Stormblade,
  Tide Edge, Glacier/Tempest Bows + tagged vanilla molten/demonite gear), affinity cycle
  (fire>ice>lightning>water>fire, ×1.35/×0.7/×0.5-self), On Fire!/Chill debuffs,
  chain lightning proc (3 jumps, ×0.7 falloff, midpoint-displacement bolts with branches).
- **D&D roll layer**: nimble enemies dodge (≤10%, pity reroll, never bosses/hitstun) with
  gray MISS floaters; crits show golden "N!" + hit-stop + screenshake; weak/resist hits
  color-coded green/blue.
- **Particle/juice engine**: pooled SoA particles (fire/smoke/frost/mist/wisp/ember/spark/
  droplet/bubble/dust), two-pass blend batching, torch/furnace ambient flames, dig dust,
  trauma screenshake, hit-stop.
- **18 new enemies** with biome spawn tables: ghost (phases through walls), mummy, vulture,
  antlion, ice slime, ice wolf, undead viking, harpy, crab, piranha (swims), goblin scout,
  blood zombie + drippler (blood moon), cursed skull, hellbat, lava slime, demon, bone serpent.
- **Worldgen**: 1-tile "pinhole" fall-through shafts widened + near-surface cave interiors
  get dirt wall backdrops (the invisible-hole bug); biome ranges persisted to saves.
- **Visuals**: 2-layer parallax hills with atmospheric haze, grass tufts + flowers,
  stalactites, pickup name floaters, corruption grass lips.
- **UI**: SVG hearts w/ partial fill + mana stars, coin denominations with coin dots,
  selected-item name under hotbar, real icons everywhere.
- **Music**: all 8 tracks replaced with original ForgeFlow catalog instrumentals
  (day/night/underground/corruption/boss/hell/title/victory) — no overlap with other
  ForgeFlow games; lazy per-track loading; pause menu plays the title theme.
- **Perf**: lazy visible-only chunk flushing (first frame 2423ms → 69ms); boot no longer
  hangs in hidden tabs.


## v1.0 (2026-07-01 → 2026-07-02) — initial release
Built research-first: 5 parallel research agents produced decompile/wiki-verified specs
(`research/terraria/01-05` in the Claude Claw repo) before engine work began.

**Engine**
- Fixed-timestep 60 tps loop, render decoupled with interpolation; catch-up guard
- Typed-array world 2100×600 (tiles/walls u16, liquid u8); chunked offscreen-canvas renderer (32² tiles/chunk, dirty-only redraw)
- Worldgen: value-noise heightmap, TileRunner cave/ore carver, dirt→stone strata with dithered band, desert/snow/corruption strips, oceans, underworld (ash/hellstone/lava caverns + guaranteed lava sea), trees, cabins+loot chests, pots, life crystals, demon altars, hellforges, gem pockets
- Lighting: Terraria doColors() port — sky/emitter seed + 4-direction max-carry sweeps ×2; decay 0.91 air / 0.56 solid / per-channel water; cutoff 0.0185; 1px-per-tile bilinear multiply overlay
- Liquids: sparse cellular automaton (byte amounts, 10-tick cycles, lava ×6 slower, evaporation, settle-kill), water+lava→obsidian
- Day/night: 54000/32400 ticks, dawn/dusk ramps, stars/sun/moon, parallax-ready sky

**Player** (constants from decompiled 1.4.0.5 source)
- 20×42 hitbox; accel 0.08, friction 0.2 (air 0.1), skid 0.28, max run 3.0
- Velocity-pin jump (−5.01 × ≤15 ticks), gravity 0.4, terminal 10, fall damage (d−25)×10
- Old-position-side-test collision with corner tie-breaks, sub-stepping >16 px, one-way platforms with drop-through
- Water/honey position-factor integration, breath meter, lava damage, 40-tick i-frames, knockback-replaces-velocity
- Mining: 100-damage accumulator, pickPower×mult (soft ×2 / hard ×0.5), min-power gates, grass strip cycle, reach 5×4 from hitbox edges; axes fell whole trees; hammers remove player walls
- Placement with cardinal-anchor rule; torch/door/chest interactions; Magic Mirror recall

**Items & crafting**
- 90+ items: full pre-hardmode tool/weapon/armor ladder (wood→copper→iron→silver→gold→demonite→molten) with wiki-exact stats and recipe costs
- Recipe-list crafting near stations (workbench/furnace/anvil/bottle/altar/hellforge/water); 3-or-4-ore bar ratios
- Inventory 10 hotbar + 40 main + 3 armor with set bonuses; chests with seeded loot + transfer UI; drops with magnet pickup

**Combat**
- Spawn system: rates/caps by depth & time (day 1/600×5 → cavern 1/240×9, blood moon 1/108×10), off-screen ring, wall suppression, despawn timers
- AI archetypes with decompile constants: slime (hop cycles ×2 aggro), fighter (jump ladder), flyer (asymmetric seek), bat, worm (through-tile steering + segments), caster (3 casts → teleport)
- Damage floor(atk±15% − def/2), crits ×2, per-source 10-tick enemy i-frames, KB resist
- Bosses: King Slime (hop pattern, teleport when kited, shrinks + spawns slimes), Eye of Cthulhu (hover/servants/3-charge cycle, phase 2 mouth form + chain dashes, flees at dawn), Eater of Worlds (40-segment worm; shared HP pool — splitting deferred)
- Blood moon (1/9 nights >120 HP), corruption biome with Eater of Souls farming → Worm Food

**Presentation**
- Grok-generated (grok-imagine-image) seamless 16px tile textures ×22, character/enemy/boss sprites ×10, cave-wall set, parallax hills; procedural furniture sprites; ~$0.74 total generation cost
- Kenney CC0 audio: 20 SFX + 6 music tracks with context switching (day/night/underground/boss) and crossfade
- DOM HUD: hearts/mana/hotbar/money, drag-drop inventory, tooltips, crafting panel, chest panel, announcements, death screen
- Title menu (New World/Continue), pause menu (Esc), autosave every 2 min + beforeunload
- Save: RLE+base64 world snapshot in localStorage (~700 KB), full state round-trip

**QA**
- selftest.mjs: 329 assertions (registry integrity, worldgen invariants, collision cases, crafting)
- Preview-verified with real dispatched input events: run/jump/mine/place/craft/chest/save-load/boss fight

**Known v1 deviations (vs Terraria)** — flagged for v1.1:
- EoW splitting simplified to shared HP pool; accessories not equippable (no accessory slots); coins are an integer purse, not slots; wormFood recipe simplified (20 rotten chunks); NPCs/housing, wiring, hardmode out of scope
