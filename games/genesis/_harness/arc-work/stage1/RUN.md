# Stage 1 run log (lead)
- 2026-12-22 22:50 UTC: wave 1 started, workflow run wf_1088508b-650 (script copy: workflow-build.js). Base commit af69910f. If it is cut off: relaunch the same lanes;
  each builder continues from its own report file here.
- 22:53 UTC: owner corrected the spells order; that builder was stopped (no code written) and restarted as a separate agent with the NEW ORDER in BRIEF.md.
- 2027-01-01 20:05 UTC: owner back; fps-land, fps-water, gate resumed, sound started; then shell (resumed), play, spells, life, town as builders free up.
- After wave 1: (a) attack review of each lane, whole gate; (b) wave 2: sky line, night light, rain and storms, people / animals / buildings up close, sound (sea bed,
  audio that never comes back after a system pause, sounds for the small spells); (c) build, CDN `genesis-next`, Mac round.
- To put to the owner: every new sentence and card text; upscaler side by side; Auto preset; repeated wonders fading.
- 2027-01-01 21:22 UTC: computer saturated (4 cores, 20 waiting runs): queue rule written in BRIEF.md and sent to all six. No new builder until one is done; next in line: spells, then life, town, surfaces.
- Lead review of the cut-off spells diff (part A: data, wheel, palette, reach limits): 229 powers before and after, none added; 21 `start` as ordered; freeBasics and freeCooldown match the data. Read only, not run. Still open: proof of part A, all of part B (consequences).
- 2027-01-01: fps-land handed terrainmat.ts over to lane surfaces. Keep DEEPBED exported. src/render/planet/shadowlattice.ts repeats the ground's HEIGHT shader (DEPTH_VERT, terrainvert.glsl.ts) on the CPU: colours and pictures may change freely, a change of height must be made in both.
- Do not build or upload from a commit before about 21:05 UTC of 2027-01-01: far trees could be missing (partly uploaded texture, fixed since; picture proof is ticket #188, not run yet). The lead looks at a distant island's trees before any upload.
- 2027-01-01 21:33 UTC: fps-land DONE (report fps-land.md). Open for the lead's review / wave 2: pixel proof of town, forest, city, 2000 m, High, Medium; `occfade` has no automatic test; lost graphics context + treecull untested; grove hardly visible in its one view; any run that died about 20:35 is to be repeated.
- lane surfaces started. spells waits for gate (both edit powers.ts).
- gate DONE (gate.md). Open for the lead / wave 2: (a) volcano over THREE days after the limit was lengthened to 3 days, not re-measured (was 9 to 12 of 30 dead); (b) living-relationship "roofs stove in" fails: 37 buildings instead of 19, no building falls to a default meteor: cause is townplan.ts, who changed it?;
  (c) ui-arc-covenant "the offer is silent" against the new `moment.open` sound (play / sound); (d) gate-corpus: first draft took expectations from the parser's own output, rewritten by hand: reviewer writes an unseen list of his own; (e) plain-word rules run before the parser: "the village is cold" sends the fire miracle;
  (f) known misreadings: forget fire, breed the sheep, move the river, shooting star -> meteor, star in the sky -> changes the sun, make everyone young, make the chief old; (g) about 60 new sentences for the owner's approval, listed in gate.md; (h) none of the new tests was shown red on the old code.
- spells resumed.
- sound DONE (sound.md). Before every release build: run `_harness/fetch-private.mjs` (and the surfaces one), then check that private/sound.pack is in dist, else the build silently ships the public pack only. Open: real page on a Mac and in Safari; aim of 10 dB between places missed (closest field/forest 4.8 dB); loud coast storm -14.4 LUFS; credits page says "No art or music by others is used": must change with surfaces / town models; sounds for the small spells. Owner listens to samples.
- life resumed.
- shell DONE (shell.md). Open: (a) owner's ruling "my Mac stays on Ultra": holds by name in Chrome; in Safari the name is hidden and the probe with ESTIMATED limits decides: lead fixes before release; (b) a worker call over 120 s counts as a dead simulation: check long jumps (century, step) on a slow machine; (c) CI not run on GitHub; (d) new sentences for approval in shell.md.
- town resumed.
- Lead: Safari ('Apple GPU') is no longer weighed by the window's size in autoPick (quality.ts + test). Still open: the probe's reading on a real M5 in Safari is unknown; ask in the next Mac round which preset Auto picks there.
- 2027-01-01 23:14 UTC: container restarted; nothing on disk lost, tree compiles; spells and surfaces came back by themselves, fps-water, play, life, town resumed by message; autosync cron re-created.
