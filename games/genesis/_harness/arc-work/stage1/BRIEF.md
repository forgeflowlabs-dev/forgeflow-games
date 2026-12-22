# STAGE 1 BRIEF (2026-12-22) — read this first, whole

GENESIS: a browser god game / living-world simulator (three.js r186 WebGL2, TypeScript, deterministic sim in a Web Worker). Eight builders work at the same time
in ONE shared tree, each on its own files. The faults you fix were measured in the audit: read your parts of `_harness/arc-work/audit/` (`results-powers-boot.md`
G1-G14 / B1-B14, `people.md`, `world.md`, `render.md`, `ui.md`, `LEAD-measurements.md`). Its probes are in `_harness/scratch/audit/<lane>/`: re-run the one that shows
your fault BEFORE you fix it and AFTER.

## The owner's rulings (they bind you)
- Newest (verbatim, 2026-12-22): "run stage 1 repairs and frame rate fixes - do this without LOWERING quality, rather find ways to improve overall graphics on
  EVERYTHING. Fix free powers, broken opening, lost worlds, fix the TOO LITTLE TO DO so playing is better than waiting, then fix hidden life. Also, we give TOO
  LITTLE spells in the beginning, maybe give some more basic spells - small things that have small effects for example"
- NEVER lower the visual quality of any preset: no lower resolution, sample count, distance, density, texture or shadow size, no longer fade, on any preset.
- Slow realistic pacing. Standing holds stay 1 / 30 / 150 / 360 days. Wrath is survivable by default. Real animals only, no creature, no magic beasts. No good/evil
  alignment or judging words: the god is just, neither kind nor unkind. No score: the purpose is the Chronicle and the Book of Ages. No Great Flood feature.
- Powers open with belief by two roads, trust and fear, which go hand in hand. Every power costs worship except the very basic ones; the pool does not refill
  without believers. The rainbow is NOT free. `slap` and `stroke` stay. Story answers are free.
- The approved music is not to be touched. No repetition fade on existing powers (not decided). No upscaler, no change to which preset Auto picks.
- Code from elsewhere only from the owner's own games, three.js (MIT) or clearly permissive licences, with the source recorded.

## How to work
- Work in /home/user/forgeflow-games/games/genesis on the current branch. NO git command that changes anything (no commit, checkout, stash, restore, reset,
  clean): the lead commits everything every 20 minutes. To see your diff: `git diff af69910f -- <your files>`. No uploads, no posts, no network sends.
- KEEP THE TREE COMPILING at every moment: others run it. Add new code first, wire it last, in one small edit. If `npx tsc --noEmit -p tsconfig.json` (5 s) shows an
  error in a file you do not own, wait a minute and look again; tell nobody, do not "fix" it.
- Edit only the files your lane owns (table below). Shared files (`src/app.ts`, `src/sim/types.ts`, `src/sim/sim.ts`, `src/sim/content.ts`, `src/data/events.json`, `src/data/lexicon.json`,
  `src/ui/styles.css`, `src/ui/shell.ts`, `src/audio/` event tables, `tests/` of others): smallest additive edit, re-read the lines just before you edit, never reformat.
  If you must change a file another lane owns, make the smallest edit and name it in your report.
- New state in saves: optional fields with a default when missing. An old save must load and run. No new save version unless you prove it is needed.
- Sim rules: no Math.random / Date (npm run detban), same seed + same commands = same world at every speed. Typed arrays and per-tick work: no new per-tick cost
  above 1 % of the tick.
- 4 CPUs are shared by eight builders: every browser run, long sim run or test file goes through `bash _harness/slot.sh <cmd>`. Never kill a process you did not
  start. Never run the whole suite (the lead does); run the test files your change touches, several short ones at a time. Scripts of about a minute.
  Run anything longer than 9 minutes in the background with nohup and poll with short waits.
- Screenshots: `bash _harness/slot.sh node _harness/shots.mjs spec.json --port=<your port>` (its header explains the spec; examples `_harness/specs/`,
  `_harness/scratch/audit/world/`). READ every picture you make a claim about. Software renderer: frame TIMES mean nothing here; counts, pixels and pictures do.
  Give a cut of the camera 14+ frames before the shot. 1280x720, quality high or ultra for picture claims; also 888x500 (the size on the site) for UI.
- Every fix gets a test that FAILS without it (in `tests/`, named for the lane), run against the default game: a belief-BOUND new world. Update a stored value in
  an existing test only when your intended change moves it, and say so in the report with the reason. Never delete, skip or loosen a test to get green.
- Player-facing words: plain, short, restrained, in the voice of the existing lines; no judging. List EVERY new or changed player-facing sentence in your report.
- Finish what you start. A thing half built stays switched off and is reported as such. Report honestly: what you ran, what you saw, what is not done.
- If you run low on room, first write your report file, then stop cleanly with the tree compiling.
- Write your report to `_harness/arc-work/stage1/<lane>.md` (under 120 lines: what was wrong, what you changed with file:line, proof before/after, new words,
  not done, risks for other lanes) and keep it current as you go: it is the only thing that survives if you are cut off. If it already exists, you are
  continuing an interrupted run: read it and go on from there.

## Lanes and files
| Lane | Port | Owns |
|---|---|---|
| gate | 5231 | src/sim/god/{powers,wrath,covenant,worlds,freeform,freeform-*,harm,disasters,shaping,miracles}.ts, src/ui/freeform.ts |
| spells | 5232 | src/data/powers.json, NEW src/sim/god/smallworks.ts, NEW src/render/fx/smallworks.ts, src/ui/{radial,palette,powers,icons,catalog}.ts, src/render/fx/{vfx,particles,godfx}.ts (additive) |
| play | 5233 | src/sim/god/{reach,prayers,prophets,defiance}.ts, NEW src/sim/god/moments.ts, src/ui/{decision,living,hud,reach,toasts}.ts, NEW src/ui/whispers.ts, _spec/POWERS-GROWTH.md |
| shell | 5234 | src/ui/{opening,saves,newworld,title}.ts, src/client/simclient*, src/main.ts, index.html, src/persist/, src/render/shaders/zcons.ts (context loss only), .github/workflows/genesis-check.yml |
| life | 5235 | src/sim/people/{war,missions,lifecycle,decide,tasks,needs,culture,danger}.ts, src/sim/god/relationship.ts (prayer places only), src/render/life/{crowds,bodies,bodymat,life}.ts, NEW burial files |
| town | 5236 | src/sim/people/{buildings,settlement,roads,economy,store}.ts, src/render/life/{buildings,bldbatch,roads,roadnet,groundcover,buildingmat}.ts, src/render/gen/buildinggen.ts |
| fps-land | 5237 | src/render/planet/{chunks,lights,shadowreach,groundfloor,patchbuild*,terrainmat,terrainvert,tcache}.ts, src/render/life/{vegetation,farcrown}.ts, src/render/gen/treegen.ts, shadow pass code in src/render/renderer.ts |
| fps-water | 5238 | src/render/planet/{ocean,oceanfast,planetview,planetsync,fieldtex,fieldpack*}.ts, src/render/{upload,uploadsched,bufring}.ts, src/render/post/*, the rest of src/render/renderer.ts |
