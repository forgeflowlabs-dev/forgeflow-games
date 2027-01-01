# LANE sound — report (2027-01-01 22:10) — done, one aim missed (spectral distance)
## What was wrong, what changed (all in src/audio unless named)
- "Wind, always": the sea bed was brown noise that never fell silent and height alone opened the wind. Now wind is heard from 7 m/s only (`scene.ts:334`), sea and surf follow the waves (`scene.ts:553`).
- Recordings play beside the synthesized beds (`field.ts`, `ambience.ts`, `emitters.ts`, `sfx.ts`): sea, river, birds, insects, leaves, crops, rain, fire, thunder, stone, wood, shields, animals.
  Without a pack the synthesized bed plays. Still synthesized: gulls, owls, talk, anvil, war cries.
- Birds by season (`scene.ts:618`); a town by what its people do and by the hour (`scene.ts:777`); a fight where it is fought (`scene.ts:708`).
- Repairs: resume after a system pause (`engine.ts:316`); distance before the gate (`engine.ts:701`, `eventmap.ts:392`); hand gust free of the frame rate (`engine.ts:184`); music written further ahead
  in a slow picture (`musicplayer.ts:26`); cues for reach.rose / reach.fell, moment.open, covenant.offered, battle.begin, tower.refused, tower.abandoned, and 8 time / disaster commands.
## Recordings
- `private/sound.pack`, 4.43 MB, 75 clips, ignored by git, made by `_harness/fetch-private.mjs`: Sonniss GDC licence (royalty-free, inside the game only, no credit required, not for AI training).
- `src/audio/recordings/open.pack`, 1.13 MB, 13 clips, public: Oculus Audio Pack 01 (CC BY 4.0), isaiah658, Kenney, Red Library (CC0).
- Download +5.56 MB (limit 8), fetched after 4 s in a world's air. Decoded at most 31.1 MB measured (budget 32 MB), 36.7 MB with the packs (limit 40).
- Builds to the scratchpad: with the private pack 15.2 MB / 59 files, without 10.7 MB / 58. Packs are the only new sound files.
## Measured (ambience alone, default volumes, same land and weather, LUFS, before -> after)
coast -21.9 -> -24.6 | calm sea -24.1 -> -45.7 | river -22.1 -> -25.3 | forest -15.3 -> -27.8 | field -18.0 -> -30.9 | desert -43.2 -> -47.0 | town day -16.8 -> -25.5
town night -18.5 -> -28.1 | 600 m -22.4 -> -39.4 | orbit unchanged -25.5. Share under 150 Hz: open sea 82 -> 9 %, 600 m 78 -> 36 %.
Distance between spectra, nine places (36 pairs): closest pair 2.3 -> 4.8 dB, mean 13.3 -> 13.5, pairs of 10 dB or more 28 -> 23. AIM OF 10 NOT MET for 13 pairs: field / forest 4.8,
coast / town night 5.8, forest / river 5.9, river / town night 6.9 (the test town stands at the shore). Town day / night 2.3 -> 8.5.
Music alone: -14.9 (town) and -23.7 LUFS (orbit) before and after; the orbit render is the same sample for sample (residual -120 dB).
Sea bed against wind bed: 3.6 dB (audit) -> 5.2 (second-last tuning; aim 10 not met); what keeps them apart now is that the wind is silent under 7 m/s.
Wind bed alone: 16 m/s -32.6, gale -27.5 LUFS; 0 at 2 to 900 m in 6 m/s.
Loop seams: 19 of 19 clean.
## Tests
`tests/audio*.test.ts` + `release-check`: 84 pass, 0 fail; `audio-repairs` again after its last edit: 7 pass. Against the old engine all 7 repairs and all 6 mix tests fail (some only because the field they
read did not exist). New: audio-field, audio-mix, audio-repairs, audio-fakectx (helper).
Changed: `audio-wind` rewritten and one assertion in `audio.test` (wind no longer grows with height: owner's newest word); one in `audio-arc` (covenant.offered has a cue).
Some short audio tests before 20:45 ran directly, not through slot.sh.
## New player-facing words (credits page, `src/ui/credits.ts`)
- Changed: "the light and much of the sound are made in code"; "The sounds of water, birds, rain, fire, wood and stone are recordings, named below. No art or music by others is used."
- Heading "Recorded sounds"; entries: Oculus Audio Pack 01 ("streams, a river, rapids and lake water"), Ambient Bird Sounds ("birds of the forest"), RPG Audio and Impact Sounds ("blows of an axe"),
  Red Library ("shields and blades"), each with its notice and licence text. Sonniss GDC Game Audio ("sea, rivers, birds, insects, rain, fire, thunder, wood and stone") only in a build that has the pack.
## Shared files
`_harness/release-check.ts` + test: packs get their own 8 MB budget beside the 12 MB, loose wav / flac / opus / aiff refused.
## Not done / risks
- Nobody has listened yet: I only measured. Nothing was run in the real page, on a Mac or in Safari (no Ogg Opus before 18.4: synthesized sound there).
- A storm on the coast is loud: -14.4 LUFS ambience alone. No "before" render of it.
- The audio thread has more to do: offline renders took 0.8 to 1.2 times as long as the old ones, 1.6 in a town by day (busy machine). Frame rate not measured.
- "No art by others" on the credits page must change if the ground or water lane ships CC0 textures.
- Release: run `fetch-private.mjs` on the build machine first, or the build silently has the open pack only.
- No sounds for the small spells (wave 2).
