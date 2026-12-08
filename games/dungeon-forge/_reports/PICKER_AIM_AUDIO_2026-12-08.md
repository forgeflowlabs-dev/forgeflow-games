# Dungeon Forge - dungeon picker, mouse aim, music/audio (2026-12-08)

Owner items 2, 3, 4. Boot stamp NOT bumped: **lead must bump it** (menu.js, thumbs.js, audio.js, game.js, escape.js changed).
No git write commands, nothing deployed.

## Files changed
- `runtime/3d/thumbs.js` - `dungeonThumb()` rewritten as vector SVG map; new exports `dungeonStats`, `dungeonStyle`.
- `runtime/3d/menu.js` - `playFlow()` rewritten (picker) + `.pk-*` CSS; Credits text; two thumb calls simplified.
- `runtime/3d/audio.js` - rewritten top half (graph, music scenes, threat, ambience); UI cues, levels, harsh layers.
- `runtime/3d/game.js` - settings `master`, `aim`; Settings rows; `audio.music(theme, dungeon)`; `audio.update(dt)` in loop.
- `runtime/3d/escape.js` (shared file, small targeted edits, each a single read-modify-write): `_aimYaw()`, mouse tracking in
  pointermove/pointerdown, `_gatherInput` aim hook, gamepad right-stick aim (+R3 toggle), aim reticle mesh, camera lean, cursor reset in `exit()`,
  3 scratch vectors. Did not touch animation-mixer code.
- `assets/audio/`: 12 new `music_*.ogg` (menu, crypt, cavern, fortress, scifi, + `_c` combat x4, boss, victory, defeat); old music_build/fantasy/
  gameover/menu/scifi/victory moved to `tools/_unused_music_2026-12-08/` (dev-only, not shipped; lead: confirm that dir is excluded like `tools/_unused_bitgem`);
  `sfx_chop/door_open/door_close` attenuated 5 dB (originals in `tools/_unused_music_2026-12-08/orig_sfx/`).
- `CREDITS.md`, `CHANGELOG.md`, this report.
- `runtime/sim/escape_sim.js`: **NOT edited.** The sim already reads `p.input.yaw` and every attack/spell uses `p.yaw`; `p.yaw` is what
  `sendPlayerState` sends, so aim travels over the net with no new field. (Not tested with two peers.)

## (2) Picker
- Maps are SVG data URLs: no raster, no `image-rendering` scaling; crisp at any size/DPR. Per-style palette (crypt / cavern / fortress parchment, sci-fi
  blueprint), rooms, walls merged into long lines, gold/red doors, keys, chests, traps, stairs with direction, spawn, portal, enemies, bosses, water/lava, torch glow.
  Cached per (delve, floor, size).
- Layout: card grid + detail panel (hover/focus/select), floor tabs, 6 stat tiles, difficulty, best time, author, legend, Descend. Search (`/` focuses),
  6 sorts, style chips, "Yours" cards for My Dungeons, code-load row kept. Smooth scroll, arrow/d-pad nav via existing UINav, Enter/A on a card descends.
- Also found + fixed: the old thumbnail drew +z edge walls one cell off.
- Verified (real Chrome, own tab): desktop 2048x1030 @1.25 dpr - 19/19 maps painted, 3 columns + detail, floor tabs, hover preview, zoomed crispness;
  390x844 (iframe at that size) - 2-column grid, chips scroll, tap opens full-screen sheet with Back + sticky Descend. No console errors.
- NOT checked: 1366x768 and 1920x1080 as separate runs (only the 2048-wide window and 390 phone), a true 4K / DPR 2 display (a 3840 `zoom` rule exists,
  never rendered), real touch, real gamepad, search/sort interactions by hand (code paths ran without errors only). A tab-cap collision with other agents on the Browser pane
  forced me onto Claude-in-Chrome; I could not resize that window, so phone = same-origin iframe.

## (3) Mouse aim
- Settings -> Controls -> Aim: Mouse (default) / Movement (old). Cursor -> ray -> chest-height plane -> yaw; hero faces it, melee/special/frost/chain fire along it
  (existing auto-target cone narrowed to 0.26 rad in mouse mode; TAB hard-lock still wins). Floor reticle (ring+ticks, red near the target) + crosshair cursor.
  Camera rig leans up to 1.6 u toward the cursor. RMB-drag orbit holds the facing. First person and touch keep camera facing (touch cone widened to 0.9 rad).
- Gamepad: right stick aims (twin-stick); R3 toggles back to camera orbit. **Touch has no separate aim stick** (not built).
- Verified: cursor hover moved `p.yaw` from camera yaw 3.14 to 2.50, then 1.83 at another point after a real click; reticle visible, cursor `crosshair`, lean applied.
  Not verified: that the damage actually landed on an enemy under the cursor, co-op with two peers, a real gamepad. Hero walks "twin-stick"
  (faces cursor while moving elsewhere); whether the run/walk clips look right when strafing is the character agent's area - not checked.

## (4) Audio
Source: Kevin MacLeod, incompetech.com, CC BY 4.0 (licence page fetched 2026-12-08; its own credit block names the licence, no per-track exceptions).
Credited in CREDITS.md and the in-game Credits.
- 12 tracks, 8.4 MB (audio dir total 8.6 MB incl. SFX, target < 12). Per style explore + combat loops, boss loop, menu loop, victory/defeat stingers.
  Combat/boss crossfade by threat (enemies chasing within 20 u, boss hunting within 26 u, being hurt for 5 s); fast rise, slow fall.
  Loops: streamed `<audio>` -> WebAudio (so one gain graph); equal-power crossfade baked at the seam, start point auto-searched for smooth level/spectrum.
- Ambience (procedural): drips, distant echoes (reverb), torch crackle, cave wind, sci-fi hum + vent hiss + beeps/clunks.
- Mix: soft compressor/limiter on the output, tone bus low-pass (7.8 kHz) to take fizz off saw/square layers, squares changed to triangles, music ducks under
  big hits, Master volume slider added, UI cues rewritten as soft sine/triangle tones, levelled -15 to -19 dBFS.
- Measured (decoded files, ffmpeg ebur128 + numpy): music -20.1 to -23.1 LUFS (explore ~ -23, combat ~ -21, boss -20), peaks -2.7 to -9.0 dBFS, 0 clipped samples.
  Old SFX files clipping: door_close +1.5 dBFS (80 samples), chop +0.5, door_open +0.6 -> now -2.5 / -4.1 / -3.9, 0 clipped.
  Loop seam (wrap-around, 50 ms windows): level jump <= 2.7 dB on all 10 loops (the first build had a -20.9 dB jump on fortress; fixed by searching the start);
  spectral cosine 0.74-0.98 (lowest: crypt combat 0.74). Raw sample-step ratio at the wrap is 0.35-6.6x the local max step (worst: cavern combat 6.6) - a
  possible soft tick; not heard.
- Offline render of the real graph in the browser (OfflineAudioContext), 41 SFX each alone: 0 clipped samples, peaks -3 to -30 dBFS (explosion -3.2, crush -3.7,
  door files -6; quietest jump -29.8 before the last tweaks). Worst-case 9-sound stack: peak -0.5 dBFS, 0 clipped (limiter engaged). Cavern ambience bed RMS -38.9, sci-fi -29.7 (hum then cut 4 dB).
- Live in browser: fortress delve started explore loop; forcing "hurt" brought threat to 0.58 and cross-faded combat to 0.66 while explore fell to 0.71 (all layers playing, readyState 4).
- **Not verified, said plainly: nobody has listened to any of this.** Musical fit, how the crossfades sound, drip/crackle taste, balance of ambience vs music vs SFX
  at normal volume, and whether HTML `<audio loop>` is truly gapless on every browser (Safari/iOS may gap and iOS needs the first tap) are all unheard. Loop crossfade
  of rhythmic combat tracks may sound like a dissolve at the seam. Boss/victory/defeat stingers are first-14-16 s cuts of tracks not written as stingers.
- Not done: victory sting is triggered by the existing `music("victory")` on finish; defeat sting fires on the local player's `die` sfx (one per 20 s) - untested in a real death.

## Selftests (no test edited)
achievements 30/0, dungeon 337/0, review 64/0, df_bot - all delves escaped (reactor-meltdown, cryo-vault-13, hive-descent seen in tail).

## For the lead
Bump boot stamp; new files: 12 `music_*.ogg`, `tools/_unused_music_2026-12-08/**` (dev-only); `assets/audio/music_build.ogg` etc. no longer exist (nothing references them now:
`grep music_ runtime` only hits audio.js).
