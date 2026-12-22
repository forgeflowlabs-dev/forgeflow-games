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
| spells | 5232 | src/data/powers.json, NEW src/sim/god/consequences.ts, src/sim/god/{gifts,plantsrt,omens,sacred,acts,inventions,commands}.ts, src/ui/{radial,palette,powers,icons,catalog}.ts, src/render/fx/{vfx,particles,godfx,weatherfx}.ts (additive) |
| play | 5233 | src/sim/god/{reach,prayers,prophets,defiance}.ts, NEW src/sim/god/moments.ts, src/ui/{decision,living,hud,reach,toasts}.ts, NEW src/ui/whispers.ts, _spec/POWERS-GROWTH.md |
| shell | 5234 | src/ui/{opening,saves,newworld,title}.ts, src/client/simclient*, src/main.ts, index.html, src/persist/, src/render/shaders/zcons.ts (context loss only), .github/workflows/genesis-check.yml |
| life | 5235 | src/sim/people/{war,missions,lifecycle,decide,tasks,needs,culture,danger}.ts, src/sim/god/relationship.ts (prayer places only), src/render/life/{crowds,bodies,bodymat,life}.ts, NEW burial files |
| town | 5236 | src/sim/people/{buildings,settlement,roads,economy,store}.ts, src/render/life/{buildings,bldbatch,roads,roadnet,groundcover,buildingmat}.ts, src/render/gen/buildinggen.ts |
| fps-land | 5237 | src/render/planet/{chunks,lights,shadowreach,groundfloor,patchbuild*,terrainmat,terrainvert,tcache}.ts, src/render/life/{vegetation,farcrown}.ts, src/render/gen/treegen.ts, shadow pass code in src/render/renderer.ts |
| fps-water | 5238 | src/render/planet/{ocean,oceanfast,planetview,planetsync,fieldtex,fieldpack*}.ts, src/render/{upload,uploadsched,bufring}.ts, src/render/post/*, the rest of src/render/renderer.ts |

## LANE spells: NEW ORDER (owner correction, 2026-12-22 22:55 UTC; replaces every earlier order about new small spells)
Owner, verbatim: "i didnt ask for more starting spells, i dont care for breeze, sunbeam, etc. unless they DO something. i was asking you to change some of our spells on
the wheel to be included in starting spells. all spells should have a use - a positive or a negative consequence if possible."
So: NO new spells. Two jobs, in this order.

### A. Existing wheel spells join the starting set
- Free today (7): rain, gift, heal-person, plant, extinguish, lightning, ignite. They stay.
- Now also FREE from the first minute, at their own small size (8): spring, forest, animals, cure, clear-skies, weather-thunderstorm, weather-hail, weather-cold-snap. The weather ones
  must act on one place (a valley or a town and its fields), not on the whole world, when free.
- Now OPEN from the first minute (band 0) at their present price (6): water-miracle (Sigil of Rain), fire-miracle (Kindling), wood-miracle (Timber), food-miracle (Plenty), heal-miracle
  (Mending), storm-miracle (Sigil of Storm). At the first standing they work at a small, useful size and grow with standing as the widening rule already does.
- If the sim shows that one of these cannot be small, or breaks the economy, swap it for another EXISTING wheel spell of the same kind and say why.
- Same rules as the present free ones: free only at their own size, a cooldown (20-120 game minutes), nothing free that can wipe out a town. A free forest or herd must not be a way to
  flood the world: keep the cooldown and the present caps. The rainbow stays priced.
- Wheel and palette: a new player finds the 21 starting spells first, grouped as 'Starting spells', free ones marked, locked ones after them. Looked at in 888x500 and 1280x720.
- Update REACH.freeBasics / freeCooldown (src/sim/god/reach.ts belongs to 'play': small additive edit), the tier tables in _spec/POWERS-GROWTH.md (dated note), and the tests that count bands and free powers
  (intended change).

### B. Every spell has a use
The audit cast all powers once on a 30-person town (`_harness/scratch/audit/powers/powers.ts`, results q1-q3.jsonl): 68 of 217 changed nothing that could be measured in the people or the
town a day later. Leave out the clock, saves, settings, names, the Hand and the story answers: about 45 real spells are left, among them paint-ice, paint-rock, take-water, drain, river, weather-snow, weather-fog,
weather-acid-rain, weather-heatwave, weather-cold-snap, weather-overcast, weather-clear, clear-skies, plant, forest, animals, cull, breed, move-person, heal-person, age-person, split, forget, introduce-*, invent-*,
disaster-swarm, sinkhole, pave, role, wind, birth, sacred-place, sacred-animal, gift, tsunami-wave.
- Give each one a real consequence, good or bad or both, out of what the sim already models: thirst, food, crops, wood, warmth, sickness, work, travel and trade, hunting, fishing, raids, mood, trust, fear,
  memory. Examples: snow slows travel and work, kills late crops, and fills the springs later; fog hides hunters and raiders and holds boats at the shore; heat dries fields and wells and brings thirst; a cold snap brings
  coughs and burns firewood; hail breaks crops; a new river gives water, fish and richer fields but may cut a road; draining water strands boats and fish; paving speeds travel; a herd is food but eats the
  fields; a sacred place draws pilgrims; an introduced crop is planted, an introduced thing is used or feared.
- Each consequence is seen: what people do changes (shelter, fetch water, gather, flee, plant) and one plain line stands in the Chronicle.
- Each spell's description in the wheel and palette says in one short sentence what good or harm it does.
- A dearer spell must not do less than a cheaper one of the same kind (G11): fix the worst cases by effect, not by price or by removing spells.
- Proof: a table in your report of ALL real spells: what it does to people, measured against a control world after 1 day and after 6 days; and a test that fails when a real spell has no measurable consequence.
  At most a handful may be left quiet, each with the reason.
