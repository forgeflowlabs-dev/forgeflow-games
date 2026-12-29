# assets/sfx — combat/spell SFX one-shots

Ten files, 82,565 bytes total. All are from **Kenney "Impact Sounds" (1.0)** —
created and distributed by Kenney (https://kenney.nl), released under
**Creative Commons Zero (CC0)**, http://creativecommons.org/publicdomain/zero/1.0/.
The pack's License.txt states the assets may be used in personal and commercial
projects and that crediting Kenney is not mandatory. Credited anyway.

Copied unmodified from the local asset mirror
`F:/games/forgeflow-games-assets/impact-sounds/Audio/`. Chosen to NOT collide
with the recordings already vendored under `assets/audio/` (per CREDITS.md
those are `impactSoft_medium_000/002` and `impactSoft_heavy_000/003`).

| shipped as | Kenney source | used for |
| --- | --- | --- |
| `hit_bolt_0.ogg`, `hit_bolt_1.ogg` | `impactPunch_medium_000/001.ogg` | bolt impact |
| `hit_wave_0.ogg`, `hit_wave_1.ogg` | `impactSoft_heavy_001/004.ogg` | frost-wave hit on a body |
| `hurt_0.ogg` | `impactPunch_heavy_000.ogg` | player hurt thud |
| `detonate_0.ogg` | `impactPunch_heavy_001.ogg` | Sand Explosion spike detonation |
| `death_0.ogg`, `death_1.ogg` | `impactGlass_heavy_000/001.ogg` | enemy death shatter |
| `arc_0.ogg`, `arc_1.ogg` | `impactGlass_light_000/001.ogg` | frost-arc cast crackle |
| `chip_0.ogg`, `chip_1.ogg` | `impactMining_000/002.ogg` | a hit chipping ice or stone, a loose stone |
| `heavy_0.ogg`, `heavy_1.ogg` | `impactPunch_heavy_002/004.ogg` | big foes and Wardens struck |
| `armour_0.ogg`, `armour_1.ogg` | `impactPlate_heavy_000/003.ogg` | armour bursting on a break |
| `clank_0.ogg` | `impactMetal_light_002.ogg` | a guarded champion |
| `ring_0.ogg` | `impactBell_heavy_001.ogg` | the open window after a break |

Everything else the SFX layer plays (bolt throw, enemy windup cue, the vortex
loop, and every fallback while these decode) is synthesized in
`src/audio/sfx.js` with WebAudio — no license applies.

## The set in use: `set/` (added 2026-12-28)

220 files, rendered offline by `src/audio/render_sfx.py`: recordings below, cut, pitched and
layered with tones, low ends, noise and rooms made by the script itself. Nothing is copied over
unchanged. All recordings are **CC0 1.0**; credit is given though none is asked for. The ten
files above are the older set: the game no longer loads them.

| id | original source | licence |
| --- | --- | --- |
| no id | Kenney, "Impact Sounds" (`impact*`) https://kenney.nl/assets/impact-sounds and "RPG Audio" (`cloth`, `creak`, `drawKnife`) https://kenney.nl/assets/rpg-audio | CC0 |
| s04 | Kenney, "Sci-fi Sounds" https://kenney.nl/assets/sci-fi-sounds | CC0 |
| s06 | lentikula, "Basic Spell Impacts" https://lentikula.itch.io/freecc0-basic-spell-impacts-sfx | CC0 |
| s07 | lentikula, "Druid Spell Impacts" https://lentikula.itch.io/druid-spell-impacts | CC0 |
| s08 | lentikula, "Healing Spell Impacts" https://lentikula.itch.io/healing-spell-impacts | CC0 |

s04 to s08 were taken from the collection "150 Combat Sound Effects" by untamedpixels,
https://opengameart.org/content/150-combat-sound-effects (CC0; its LICENSES.txt names these sources).

| files in `set/` | recordings used in them |
| --- | --- |
| `bolt_cast_*` | `impactGlass_light` 000/001/002/003/004, `impactMining` 000/001/002/003, `impactPunch_heavy` 000/001/002/003, `impactPunch_medium` 000/001/002/003, `impactSoft_heavy` 000/001/002/003, `impactWood_light` 000/001/002/003, `Earth Spell Impact` (s07) 1/2/3/4, `Fire Spell Impact` (s06) 1/2/3/4, `Ice Spell Impact` (s06) 1/2/3/4 |
| `bolt_hit_*` | `impactGlass_heavy` 000/001/002/003, `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002/003/004, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001/002/003, `impactSoft_heavy` 000/001/002/003, `impactWood_heavy` 000/001/002/003, `Earth Spell Impact` (s07) 1/2/3/4, `Fire Spell Impact` (s06) 1/2/3/4, `Ice Spell Impact` (s06) 1/2/3/4 |
| `arc_cast_*` | `drawKnife` 1/2/3, `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002/003/004, `impactPunch_heavy` 000/001/002, `Earth Spell Impact` (s07) 2/3/4, `Fire Spell Impact` (s06) 2/3/4, `Ice Spell Impact` (s06) 2/3/4 |
| `wave_cast_*` | `impactGlass_heavy` 000/001/002/003/004, `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002/003/004, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001/002, `impactSoft_heavy` 001/002/003, `impactWood_heavy` 000/001/002/003/004, `Earth Spell Impact` (s07) 1/2/3/4/5, `Fire Spell Impact` (s06) 3/4/5, `Ice Spell Impact` (s06) 3/4/5, `Water Spell Impact` (s06) 1/2/3, `Wind Spell Impact` (s07) 1/2/3 |
| `bloom_burst_*` | `impactGlass_heavy` 000/001/002/003/004, `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002/003/004, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001/002, `impactSoft_heavy` 000/001/002, `impactWood_heavy` 000/001/002, `impactWood_light` 000/001/002/003/004, `Earth Spell Impact` (s07) 2/3/4, `Fire Spell Impact` (s06) 2/3/4, `Ice Spell Impact` (s06) 2/3/4, `explosion_crunch` (s04) 000/001/002 |
| `spikes_plant_*` | `impactGlass_heavy` 000/001/002/003/004, `impactMining` 000/001/002/003/004, `impactSoft_heavy` 000/001/002/003/004, `Earth Spell Impact` (s07) 1/2/3/4/5, `Fire Spell Impact` (s06) 1/2/3/4/5, `Ice Spell Impact` (s06) 1/2/3/4/5 |
| `spikes_burst_*` | `impactGlass_heavy` 000/001/002/003/004, `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002/003/004, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001/002/003/004, `impactWood_heavy` 000/001/002/003/004, `Earth Spell Impact` (s07) 1/4/5, `Fire Spell Impact` (s06) 1/4/5, `Ice Spell Impact` (s06) 1/4/5, `explosion_crunch` (s04) 001/002/003, `low_frequency_explosion` (s04) 000/001 |
| `vortex_cast_*` | `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002/003/004, `impactSoft_heavy` 000/001, `Wind Spell Impact` (s07) 1/2 |
| `vortex_loop_*` | `impactGlass_light` 000/001/002/003/004 |
| `ribbon_loop_*` | `impactGlass_light` 000/001/002/003/004 |
| `blow_s_*` | `impactGlass_light` 000/001/002/003, `impactGlass_medium` 000/001/002, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001/002, `impactSoft_heavy` 001/002/003, `impactWood_heavy` 000/001/002, `impactWood_light` 000/001/002/003/004 |
| `blow_l_*` | `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001/002, `impactSoft_heavy` 001/002/003, `impactWood_heavy` 000/001/002, `impactWood_light` 000/001/002/003/004 |
| `blow_w_*` | `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001/002, `impactSoft_heavy` 001/002/003, `impactWood_heavy` 000/001/002, `impactWood_light` 000/001/002/003/004 |
| `death_s_*` | `impactGlass_heavy` 000/001/002/003/004, `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002/003/004, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001/002, `impactWood_heavy` 000/001/002/003/004, `Earth Spell Impact` (s07) 3/4/5, `Fire Spell Impact` (s06) 3/4/5, `Ice Spell Impact` (s06) 3/4/5 |
| `death_m_*` | `impactGlass_heavy` 000/001/002/003/004, `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002/003/004, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001/002, `impactWood_heavy` 000/001/002/003/004, `Earth Spell Impact` (s07) 3/4/5, `Fire Spell Impact` (s06) 3/4/5, `Ice Spell Impact` (s06) 3/4/5 |
| `death_l_*` | `impactGlass_heavy` 000/001/002/003/004, `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002/003/004, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001, `impactSoft_heavy` 000/001, `impactWood_heavy` 000/001/002/003/004, `Earth Spell Impact` (s07) 3/4, `Fire Spell Impact` (s06) 3/4, `Ice Spell Impact` (s06) 3/4 |
| `windup_s_*` | `creak` 1/2/3 |
| `windup_m_*` | `creak` 1/2/3 |
| `windup_l_*` | `creak` 1/2 |
| `swing_*` | `cloth` 1/2/3 |
| `loose_*` | `impactPunch_medium` 000/001/002, `impactWood_light` 000/001/002 |
| `hurt_*` | `cloth` 1/2/3/4, `impactMetal_light` 000/001/002/003, `impactPunch_heavy` 000/001/002/003, `impactSoft_heavy` 000/001/002/003 |
| `hurt_big_*` | `cloth` 1/2, `impactMetal_light` 000/001, `impactPlank_medium` 000/001, `impactPunch_heavy` 000/001, `impactSoft_heavy` 000/001 |
| `board_hit_*` | `impactGlass_light` 000/001/002/003/004, `impactPlank_medium` 000/001/002, `impactPunch_heavy` 000/001/002 |
| `hit_stone_*` | `impactMining` 000/001/002/003/004, `impactPunch_heavy` 001/002/003, `impactSoft_heavy` 000/001/002 |
| `hit_ice_*` | `impactGlass_heavy` 000/001/002, `impactGlass_light` 000/001/002/003/004, `impactPunch_heavy` 001/002/003, `impactSoft_heavy` 000/001/002 |
| `hit_wood_*` | `impactPlank_medium` 000/001/002, `impactPunch_heavy` 001/002/003, `impactSoft_heavy` 000/001/002, `impactWood_light` 000/001/002/003/004 |
| `hit_metal_*` | `impactMetal_heavy` 000/001/002, `impactMining` 000/001/002/003/004, `impactPunch_heavy` 001/002/003, `impactSoft_heavy` 000/001/002 |
| `glance_*` | `impactMining` 000/001/002/003/004 |
| `chip_*` | `impactGlass_light` 000/001/003/004, `impactMining` 000/001/002/003/004, `impactPunch_medium` 000/001/002 |
| `breaks_*` | `impactPlank_medium` 000/001/002/003/004, `impactWood_heavy` 000/001/002, `impactWood_light` 000/001/003/004 |
| `rustle_*` | `cloth` 1/2/3 |
| `mote_*` | `Healing Spell Impact` (s08) 10/12/4 |
| `stance_*` | `impactMetal_heavy` 000/001/002, `impactMetal_light` 000/001/002/003/004, `impactPlate_heavy` 000/001/002 |
| `clank_*` | `impactMetal_heavy` 000/001/002, `impactPunch_medium` 000/001/002 |
| `stamp_*` | `impactMining` 000/001/002/003/004, `impactPunch_heavy` 000/001/002, `impactSoft_heavy` 000/001/002, `Earth Spell Impact` (s07) 1/2/3, `explosion_crunch` (s04) 001/002/003 |
| `roar_*` | no recording: made by the script |
| `captain_down_*` | `impactGlass_heavy` 000/001/002/003/004, `impactGlass_light` 000/001/002/003/004, `impactGlass_medium` 000/001/002/003/004, `impactMetal_heavy` 001, `impactMetal_light` 000/001/002/003/004, `impactMining` 000/001/002/003/004, `impactPlate_heavy` 002, `impactPunch_heavy` 000, `impactSoft_heavy` 000/001, `impactWood_heavy` 000/001/002/003/004, `Earth Spell Impact` (s07) 3, `Fire Spell Impact` (s06) 3, `Ice Spell Impact` (s06) 3, `explosion_crunch` (s04) 003, `low_frequency_explosion` (s04) 000 |
| `gate_break_*` | `creak` 1, `impactMetal_heavy` 002, `impactMining` 001/002/003/004, `impactPlank_medium` 000/001/003/004, `impactPunch_heavy` 001, `impactSoft_heavy` 002, `impactWood_heavy` 000/001/002/003/004, `explosion_crunch` (s04) 001, `low_frequency_explosion` (s04) 001 |
| `chain_snap_*` | `impactMetal_heavy` 000/001/002/003/004, `impactMetal_light` 000/001/002/003/004, `impactPlate_heavy` 000/001/002 |
| `pillar_fall_*` | `impactMining` 000/001/002/003/004, `impactPunch_heavy` 003, `impactSoft_heavy` 003, `Earth Spell Impact` (s07) 1, `explosion_crunch` (s04) 004 |
| `anchor_lit_*` | `impactBell_heavy` 001, `impactGlass_light` 000/001/002/003/004, `impactPunch_heavy` 002, `Healing Spell Impact` (s08) 1/13/3/6 |
| `storm_tear_*` | `impactPunch_heavy` 004, `Lightning Spell Impact` (s06) 1, `Wind Spell Impact` (s07) 1 |
| `bell_toll_*` | `impactBell_heavy` 000, `impactMetal_heavy` 000 |
