# Aether Isles - Credits & Attribution

- **Game design, rules engine, AI, code**: ForgeFlow Games (built with Claude). The rules are an original
  resource / trade / build design on a hex board of floating isles; no third-party game text or art is used.
- **Painted art** (sky plate `assets/art/board_bg.jpg`, the six resource card faces and card back, the five relic
  card faces and back, the hex and ground textures, the thumbnail): generated with xAI image generation for this
  game by ForgeFlow Games. No stock or reused art from other games.
- **3D props, isles, pieces, dice, weather and Storm Spirit**: built in code (three.js geometry, merged at load).
  Nothing here is a downloaded model.
- **Sound effects and music**: 100% procedural WebAudio synthesis written for this game (`aether_sfx.js`) and the
  shared procedural board-game music engine (`ffg_boardmusic.js`, theme "aether"). No samples.
- **Engine**: [three.js](https://threejs.org) r172 (MIT), loaded from the jsDelivr CDN through the page import map.
- **Fonts**: system font stacks only; no embedded webfonts.

## Files in this folder that are NOT used by the game
`assets/audio/theme_green_fields.mp3` and `assets/audio/theme_village.mp3` carry ID3 tags naming a "Medieval
Fantasy Audio Bundle" / "Evil Mind Entertainment". Their licence could not be established, so the game no longer
loads them (music is procedural). They are unreferenced and should be deleted before publishing.
