# Audit: audio (working notes)
Probes: `_harness/scratch/audit/audio/` (p1-layers, p1b-windstats, p2-textures, p3-events, lab.*, live.mjs). Nothing in src/ changed.
- WIND (measured, p1-layers neighbours seed 1): wind bed > 0 in 100 % of samples at every height; layer 0.11 at 2-30 m, .16 at 120 m, .33 at 250 m, .60 at 500 m. Town wind median 7.1 m/s, gate opens at ~3 m/s. The test only proves wind 0 is silent.
- HAND GUST (traced): HandAir turns 400 ms hand.move steps into speed impulses; plays pink noise on the SFX bus while the mouse just moves. Frame-rate dependent. To render.
- MUSIC (measured): mains -16.4..-16.7 LUFS (0.3 LU spread, excellent); one 55-60 s loop per era group; ~35 passes/h; 11 eras -> 4 sets. Bitrate 17-31 kb/s.
- BANK (measured): loop seams clean. crowd murmur 7.0/6.4 s, work-* 6.0 s, one seed for every town.
- EVENTS (traced): 210 recipes; 16 events silent on purpose; 10 arc cues null (covenant.offered, tower.refused, heart.proud, legend.retold...). 80 of 229 powers have no command cue of their own (most have an event cue).
- CONTEXT (traced): no statechange handler; unlock listeners removed after first success.
- SAFARI: Ogg Opus only from 18.4 (WebKit blog); older -> procedural score, no stingers.
- LAB RENDERS (measured; real engine in OfflineAudioContext, neighbours seed 1, midnight, default volumes, 24 s): full mix -14.3 LUFS at 3 m, -14.9 at 60 m, -15.4 at 250/500 m, LRA 2.5-3.4. Music alone -15.3. Ambience alone (no wind) -18.1 / -20.3 / -23.8 / -26.7. Wind alone -38.5 / ~-36 / -27.5 / -24.9. So at 500 m (the game's own town view is 650 m) the wind is the LOUDEST ambience sound; 72 % of it is under 250 Hz.
- BEDS ALIKE: 1/3-octave distance wind-sea 3.6 dB, wind(250 m)-underwater 4.7, wind-fire 6; crowd-wind 15. Sea centroid 87 Hz, wind 137 Hz: same brown noise. Fixing the wind bed alone cannot remove "heavy wind".
- HAND GUST: -44.8 LUFS at 60 fps, -33.0 at 10 fps (peak momentary -28.6): 12 LU louder at low fps, but 13+ LU under the mix. Not the main cause; low.
- CROWD: level = 0.25+log10(1+pop)/2.6 -> 40 people = 0.87, 88 people = 1.0; no night term. At midnight the village murmur is the loudest ambience sound (-22.6 bed, -19.9 emitters at 3 m).
- WIND STATS: neighbours/2, fewhands/1, babel/1, shore/3: land median 5.1-5.5 m/s, 74-76 % of land over the 3 m/s gate; towns median 6.8-7.9, never > 10.
