# Audit: audio (working notes)
Probes: `_harness/scratch/audit/audio/` (p1-layers, p1b-windstats, p2-textures, p3-events, lab.*, live.mjs). Nothing in src/ changed.
- WIND (measured, p1-layers neighbours seed 1): wind bed > 0 in 100 % of samples at every height; layer 0.11 at 2-30 m, .16 at 120 m, .33 at 250 m, .60 at 500 m. Town wind median 7.1 m/s, gate opens at ~3 m/s. The test only proves wind 0 is silent.
- HAND GUST (traced): HandAir turns 400 ms hand.move steps into speed impulses; plays pink noise on the SFX bus while the mouse just moves. Frame-rate dependent. To render.
- MUSIC (measured): mains -16.4..-16.7 LUFS (0.3 LU spread, excellent); one 55-60 s loop per era group; ~35 passes/h; 11 eras -> 4 sets. Bitrate 17-31 kb/s.
- BANK (measured): loop seams clean. crowd murmur 7.0/6.4 s, work-* 6.0 s, one seed for every town.
- EVENTS (traced): 210 recipes; 16 events silent on purpose; 10 arc cues null (covenant.offered, tower.refused, heart.proud, legend.retold...). 80 of 229 powers have no command cue of their own (most have an event cue).
- CONTEXT (traced): no statechange handler; unlock listeners removed after first success.
- SAFARI: Ogg Opus only from 18.4 (WebKit blog); older -> procedural score, no stingers.
