# AUDIT BRIEF (2026-12-22) — read this first, whole

GENESIS: a browser god game / living-world simulator (three.js r186 WebGL2, TypeScript, sim in a Web Worker) for
forgeflowgames.com. The owner asked for a critical, evidence-driven audit of the WHOLE game: (1) performance, (2) quality
from a technical and a player's view, then a roadmap. **THIS IS AN AUDIT: change nothing under `src/`, `public/`, `tests/`.**
Never assume a system works because it exists: run it, look at it, or trace it, and say which of the three you did.

## Rules
- Work in /home/user/forgeflow-games/games/genesis. HEAD 6a784da2. Write ONLY your notes `_harness/arc-work/audit/<lane>.md`
  (short, dense, committed for you every 20 min) and throwaway probes under `_harness/scratch/audit/<lane>/`. No git commands
  that change anything. No uploads, no external posts.
- The machine is shared: 4 CPUs. Every browser run, long sim run or test suite goes through `bash _harness/slot.sh <cmd>`
  (slots are shared; waiting is normal; `slot.sh --status`). Never kill a process you did not start. `npm run check` is ALREADY
  running (log /tmp/gate.log): do not start it again; run single test files if you need one.
- Keep scripts short (about a minute where possible; sims: a few seeds, split into parallel parts of at most 2).
- Screenshots: `bash _harness/slot.sh node _harness/shots.mjs specs.json --port=<your port>` (header of the file explains the
  spec; output `_shots/<name>.png`; READ the image with the Read tool). Software renderer: booting a page costs ~2 min, then all
  shots with the same `params` share that page: put MANY shots in one spec file with identical params; 888x500 (the size of the
  embedded game on the site) or up to 1280x720; `quality` medium or high; `"ui": true` shows the interface. Use
  `wait` (sim ticks) or `run` for time to pass; `script` drives the UI (`G = window.__GENESIS__`). See `_harness/specs/*.json`
  for working examples. A command run over 10 min is cut off: run it in the background with nohup and poll.
- Frame TIMES here mean nothing (software GPU). Valid here: counts, sizes, pixels, CPU time of the sim and of JS, images.
  Real GPU data = the owner's Mac files `_harness/arc-work/MAC-ROUND*.txt` (Apple M5) and real shots `_harness/arc-work/mac-shots/`.
- Lots of past notes exist in `_harness/arc-work/*.md` and `_spec/*.md`. Use them as leads; RE-CHECK anything you report. A stale
  claim repeated as fact is the worst outcome.
- Report honestly what you could not check. Fewer, solid, specific findings beat many vague ones. No generic advice.

## Owner rulings (a recommendation must respect these, or say openly that it needs a new ruling)
- Realistic slow pacing; wrath survivable by default; real animals only; no creature; no good/evil alignment; no score: the
  purpose is the Chronicle / Book of Ages; the god is just, not kind or unkind; no Great Flood feature.
- The approved music is not to be changed. NEVER lower visual quality of a preset. A lighter preset may be OFFERED as a visible
  choice (approved 2026-11-15; not built). Speed target: 15-25 fps on Ultra on the owner's M5 MacBook.
- Powers grow with belief by two roads (trust, fear); every power costs worship except 7 very basic ones; the pool does not refill
  without believers; slap and stroke stay.

## Measured facts on the owner's Mac (M5, Ultra, 1686x963 = 1.62 MP, dpr 1, landing view 60 m; round 21, 3 repeats, ~3 % spread)
- Before the three fixes 348 ms/frame (2.9 fps); with them (now default) 98.5 ms (10.1 fps). GPU-bound: main thread ~9 ms.
- From the 98.5: water=0 -> 70.3; shadows=0 -> 82.7; msaa=0 -> 85.2; hide veg+cover+life -> 94.8; scene=0&shadows=0 -> 64.6;
  half resolution per axis -> 41.8. So ~23 ms does not depend on resolution and ~75 ms does.
- Water alone (no ground, no shadows): 60 ms, without screen-space reflections 46; with no water drawn the whole rest of the
  frame (sky, clouds, atmosphere, AO, bloom...) is at or under 16.7 ms (vsync cap).
- 919 draws, 25 M triangles a frame, 17.6 M of them shadow casters (far trees 8 M, terrain 7.7 M, trees 1.9 M); scene 5.2 M = 3.2
  per pixel. All shaders write gl_FragDepth (log depth). JS heap ~660 MB (terrain page arrays 404 MB). GPU allocations ~874 MB.
- The owner's laptop screen itself is Retina: an early round ran at 2720x1194 (3.25 MP), about twice the pixels of the later ones.
- A friend on Windows (RTX 5070, Chrome) said: took forever to load, very choppy, 3 fps (build with the fixes OFF).

## Severity scale
critical = stops people playing or hides the game's purpose; high = most players hit it and it hurts; medium = noticed often;
low = polish. Evidence kinds: measured (you ran and got numbers), looked (you saw it in an image), traced (you followed the code),
reported (someone's note, not re-checked).
