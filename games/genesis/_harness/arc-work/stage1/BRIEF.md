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

## SECOND ORDERS (2027-01-01; they add to the lanes above, the newest word wins)
All eight builders were cut off by a usage limit on 2026-12-22 about 20 minutes in. Their unfinished edits are in the tree (commit b447be6a; diff base af69910f). Builders now run a few at a time: fps-land, fps-water and
gate first, then play, shell and spells, then life and town. Your first job when you continue: look at your own half-done edits, make the tree compile, write your report file.
- FLOOR: Ultra must reach at least 15 fps on the owner's M5 MacBook (10.1 measured, 98.5 ms, 1686x963). Every millisecond counts; nothing may be added that is not paid for by a saving.
- fps-water, new item 7 (owner approved): an UPSCALER. Draw the world smaller (0.67 a side to start) and rebuild the full-size picture from the last frames: sub-pixel camera jitter, motion from depth and camera, history
  clamped to the neighbourhood, sharpening, the interface always at full size. FSR 1 / FSR 2 (MIT) and three.js's TRAA / TAA (MIT) are allowed sources, recorded. Behind `?upscale=1`, OFF by default on every preset. Prove it with matched stills AND
  moving sequences against the full-size picture (forest, grass, town, water, night, a fast pan): the owner decides after seeing them side by side.
- shell, new item 7 (owner approved): a STRICTER AUTO in src/render/quality.ts: the start-up probe must reflect what a real frame costs (texture reads and 4x MSAA, not only arithmetic) and the number of pixels; weak cards start on
  High or Medium; an M5 stays on Ultra; the saved choice of a player is never changed; Settings shows what Auto chose ('Auto: High'). Unit tests with the audit's list of cards (B1, B11). Also one quiet card, only when the picture has run under 12 fps for 10 s of real play: the measured
  rate and one button to try the next lighter setting, one to keep this one (offer approved 2026-11-15).
- play, new item D (owner approved): REPEATED WONDERS WEAR OFF, mildly: the same kind of act before the same town counts fully the first two times in a season (3 days), then 3/4, 1/2, 1/3 (never under 1/3), and is back to full after 6 days without it; any different act is
  always full. It scales only faith, trust and fear won by seeing it, never the act's physical effect, its price or the harm it does. A single town's belief under one free lightning a day must no longer go from 0.12 to 0.88 in 8 days; two roads and the standing holds stay reachable by varied play.
  One plain line on the god's card or the spell's tooltip when a town has seen it too often.
- Material from the owner's stores: the lead picks it and hands it out in a later round. Do not fetch any yourself. This repository is PUBLIC.

## LANE sound (new, 2027-01-01) — port 5239 — owns src/audio/, tests/audio*, NEW _harness/fetch-private.mjs, src/ui/credits.ts (additive)
The owner heard "an odd sound, almost like heavy wind blowing ... always". The audit found why (`_harness/arc-work/audit/audio.md`): the SEA bed is brown noise that never falls under 0.45 and sounds like wind; the wind bed
is the loudest ambience at 500 m; birds are pure oscillators; the village murmurs at midnight as loud as at noon; the sound stays dead after the system pauses it; a far thunder closes the gate for a near one.
1. Real recordings in place of synthetic noise. Private professional sounds (owner's store, clone without files at /home/user/forgeflow-private-sounds, list with licence `list.json`; read only) and CC BY / CC0 loops of the SDK store
   (/home/user/forgeflow-sdk, branch origin/claude/keen-sagan-x5es64, folder store: sound-water, sound-places, sound-creatures, sound-wood, sound-metal). Lead's shortlist from the private store: water-shore (ocean on rocks loop, small lake beach
   loop), water-stream (light, strong, River_02), ambience-forest-fantasy (spring forest edge, forest 04, cicadas and crickets), ambience-countryside-night (wheat field insects, horse pasture), bird (Spanish songbirds, woodpecker, red kite),
   animal (rooster, pig, horses), weather-rain-thunder (long distant thunderstorm; NOT the ones with cars), weather-wind (soft wind in leaves; stalks), fire (wood stove), rumble-earthquake (rock collapse), impact-stone, impact-wood (tree
   crack and fall), explosion-destruction (wood crash), weapon-melee (shield block), door-gate (wooden door, hinge), ambience-harbour-ship (rope), clock: no. Pick by listening tools (spectrum, loudness, loop seam), no voices, traffic, music or machines.
2. Rules: the private files go ONLY to `games/genesis/private/` (ignored by git; this repository is PUBLIC) by the new script `_harness/fetch-private.mjs` (a list of store paths + sha256; cuts, loops and encodes them; repeatable on a new machine), and into the
   build as ONE packed file, never as loose sound files. Without them the game must build and run as today (the synthetic sound is the fallback). CC BY pieces may live in the repository with their credit line on the credits page. Not for AI
   training. All sound together at most 8 MB more to download, loaded after play has started, decoded in parts (memory under 40 MB).
3. The mix: sea and river by distance, size and wave height, calm when the water is calm; wind only when it really blows, gentle, and never the loudest thing at any height; birds by day, biome and season, insects at night, silence allowed at times; the
   village by what people do and the hour (quiet at night); thunder by distance; fire near; battles (lane life sends `battle` events) as shields, wood and voices far off, no gore. Each place must be told apart with eyes closed: coast, river, forest, field, desert, town by day, town
   by night, high up, orbit: measure the distance between their spectra before and after (audit: sea and wind 3.6 dB apart; aim at 10 or more).
4. Repairs from the audit: resume after a system pause (statechange, next click or key); the cue gate checks distance before it closes; the hand's gust does not depend on the frame rate; music and cues keep going when the picture is slow; the cues that are silent by mistake get a sound.
5. The approved music stays as it is, note for note and at its loudness.
Proof: the audit's lab renders before and after (loudness, spectra, seams), tests, and a 60 s listening file per place for the owner in `/tmp/claude-0/s/137352571416/scratchpad/listen/` (not in the repository).

## Material orders (lead, 2027-01-01, after looking at the pictures of all 30 proposed pieces; table with stores, sizes and licences in `_harness/arc-work/material/MODELS.md`)
Taken (22 village things, all CC BY 4.0, credit lines needed): old-barrel, rowboat-496e72, medieval-wooden-cart-c4ee19, medieval-well-a418c9, campfire-1f6834 (the iron pot only from the iron age on), ancient-clay-pot, sack,
vintage-basket, old-wooden-bucket, realistic-boulder, mossy-rock-pack, log-001, wooden-stump, wooden-trough, medieval-stall-4a5a40, rustic-wooden-dock, medieval-plough, anvil, bellows, nordic-shield, tribal-drum, tribal-spear.
Not taken: every animal (none has a walk cycle, ours move), the longship (one people's style only), the dead tree (looks like a fairy tale).
- town, new item 7: put these in as ONE shared batch: simplified (near at most 1,500 triangles, far at most 250, gone when under 2 pixels), all pictures together on one 4096 sheet (colour, normal, roughness), instanced, drawn in at most
  2 calls, culled like the buildings, shadows only near. Placed by what the town really does and owns: wells where they fetch water, sacks and jars at stores, carts at the gate and on roads, stalls on the open place on market days, boats and docks at real water, plough at fields,
  logs and stump where wood is cut, anvil and bellows at the smith, by era. Ours are replaced where the new piece is clearly better, kept where not: judge by pictures side by side. Download at most 8 MB, GPU memory at most 60 MB. Fetch the pieces with
  `git -C /home/user/forgeflow-open-assets[-N] show HEAD:KIND/NAME/NAME.glb` (read only; process them in the scratch folder, only the finished sheet and mesh file go into the repository), keep the conversion script in `_harness/`, credit lines on the credits page (src/ui/credits.ts, additive).
- life, new item 7: movements. The SDK store holds CC0 movements for a human figure (people-moves, move-walk-run, move-farm, move-tools, move-chop, move-fishing, move-carry, move-pray-clap, move-rest, move-sit, move-sword, move-polearm, move-shield, move-hit,
  move-death, move-cheer, move-talk, move-dance, move-throw; /home/user/forgeflow-sdk, branch origin/claude/keen-sagan-x5es64, store/files/moves/*.glb). Carry the ones our people need over to our own figures as a small baked pose sheet read by the crowd shader, so that the cost per person
  does not rise, in place of the hand-made poses where they look better. Owner 2027-01-01: "you can use whatever is needed for genesis without limits". So Mixamo movements (owner's private movement store) may be used too where the CC0 set has nothing as good: only the ones the game uses,
  fetched into `games/genesis/private/` (ignored by git) and baked into the packed build, never as loose files and never in this repository while it is public; without them the game must build and fall back to the CC0 movement.
- 2K-4K surfaces for ground, cliffs, bark, leaves, walls and roofs come in a later lane (surfaces), when fps-land and town are done: the owner's Quixel scans (Epic's permission confirmed by the owner 2027-01-01; only in `games/genesis/private/` and packed into the build, never in this repository), with the CC0 ones as fallback. Lane town: keep wall and roof pictures exchangeable.

## LANE surfaces (new, 2027-01-01; starts when fps-land is done) — port 5240 — owns src/render/gen/ (ground, bark, leaf pictures), terrainmat.ts once fps-land has handed it over; wall and roof pictures together with lane town
Goal (owner): everything at 2K or 4K, more beautiful, and not one frame slower. The lead looked at 42 of the owner's scans; previews and the full list are in `/tmp/claude-0/s/137352571416/scratchpad/stores/scans/` (look/_sheet1.jpg, _sheet2.jpg, ALL.tsv), the store
clones beside them (without files: take single files with `git -C STORE show HEAD:DIR/base.jpg`; NEVER `git ls-tree -l` or a checkout there, both download the whole store).
- Good: lawn_grass_sbykrmp0 (10), grass_dried_olrhw0 (18), pine_forest_floor_wjxsbax (22), mossy_rocky_ground_vcrkeax (4), gravel_on_soil_okosdmp0 (7), beach_sand_uinladeo (4), desert_sand_sfimkzh (6), river_cobblestone_tlimejvew (9, paved streets); bark: pine sf4nfh0b (19),
  oak vmcjdbyfw (22), birch ugblaadn (19); walls and roofs: mud_wall_tkvjcaocw (12), mud_plastered vcekefjlw (12), half_timbered tk3kefnya (20), planks udejcesg (12), stone_wall te4sfjrl (10), thatch tksieh3ya (26) and mossy thatch tbhvafos (9); rocks: nordic coastal cliff
  ullqbb1ga (3), nordic forest cliff xibsff1 (1), volcanic cliff qegwv (6), granite pkeem (3), forest boulder wgpsda3 (23); plants: bracken seeow (3), common fern rhdso (3), dead shrubs vdknbbuha (20); things for lane town: twig basket xedraj1 (5), wooden trough xd1jadj (6).
- Not good: wild_grass_sfknaeoa and mossy_forest_floor (too dark), fresh_snow vl3jcihfw (thawing), roof_tiles uekndggo (modern metal), sandstone cliff vmnmaax, the farm cart (broken). Still to find in ALL.tsv: clean snow, clay roof tiles, a leafy forest floor, dark field soil, cracked dry mud, reeds.
- Rules: private files only in `games/genesis/private/`, fetched by `_harness/fetch-private.mjs` (path + sha256), packed into the build, never in this public repository; without them the CC0 fallback. Colours are matched to the biome colours we have, so the worlds keep their look.
- Cost: pictures as compressed GPU textures (KTX2 / Basis if the decoder fits, else WebP), 2K arrays with mips, loaded after the first picture in order of need; at most +150 MB on the graphics card and 30 MB download together with everything else new; the ground keeps its number of texture reads per
  pixel (new pictures REPLACE the generated ones, they are not added on top). Proof: pictures side by side at 2 m, 20 m, 200 m and orbit, texture reads and memory before and after.

## QUEUE (lead, 2027-01-01 21:25) — the computer (4 cores) is the bottleneck: 20 runs waiting, some for 40 minutes
At most ONE running and ONE waiting ticket per lane. Cancel your own superseded tickets, join small test files into one ticket, pictures only of the views that prove the change, a simulation run only as long as the claim needs. Never touch another lane's ticket, never go around slot.sh.
No check is skipped for this: the lead runs the full gate at the end. While you wait, write code, the report and the sentences. Do not start optional extras; finish with your final message as soon as the ordered items are proven.
