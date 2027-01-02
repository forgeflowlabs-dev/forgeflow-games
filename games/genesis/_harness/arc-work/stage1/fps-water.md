# Stage 1, lane FPS-WATER

After the pause nothing of mine was lost (seasheet.ts and my hooks in chunks.ts were still in the tree); only the
half-written sea-horizon class had to be finished.

## What was wrong
1. The sea was drawn with the ground's full lattice: 1.1-1.4 million triangles for a calm sea from 60-300 m, most smaller
   than a pixel. A GPU shades 2x2 blocks, so each pixel of sea ran its shader 5-6 times (2.2 covered, rest helpers).
2. Patches of sea wholly behind the planet's curve were drawn.
3. The ambient occlusion was computed for the sea bed under opaque water; the bed's ground shader ran there too.
4. A new ground page (16 patches) was sent whole (1.9 MB, mostly empty) and then a SECOND time with its next landing;
   field textures went up whole when a few cells changed; a cloud map that came out the same was sent again.
5. Dragging the window re-made every render target on each resize event.

## What changed (file: what; URL switch, default on unless said)
- `src/render/planet/seasheet.ts`: sea sheet at 1/2, 1/4, 1/8 of the lattice where that moves it < 1/4 px (`?seastep=0`;
  probe `?seaforce=1|2|4|8`); `SeaHorizon` leaves out patches under water behind the curve (`?seahorizon=0`).
- `oceanfast.ts` `SEA_WAVES`: the seven waves are summed per pixel with a footprint fade, not per vertex (`?seapix=0`, also
  turns seastep off).
- `chunks.ts` (fps-land's; smallest hooks): `setSheet`, `seaHorizon`, `bedHidden` (ground no eye ray reaches through
  less than 48 m of water is not drawn, `?bedhide=0`).
- `post/gtao.ts` `AO_WATER`, `renderer.ts` `runAo`: with water in view the AO runs after the water and skips pixels whose
  share of the picture is under 0.04 % (`?aowater=0`).
- `uploadsched.ts`: `watchFresh` / `earlyAttr`: a new page sends only its filled slots, once (`?freshrange=0`);
  `texUploadRows`; `fieldpack.ts` `changedRows`, `fieldtex.ts`: only changed rows (`?fieldrows=0`); `dirtex.ts`: nothing
  when nothing changed.
- `resizer.ts` + 4 lines in `app.ts`: CSS stretch at once, re-made 150 ms after the last event (`?resizegate=0`).
- `post/upscale.ts`, `pipeline.ts` (output size apart from scene size), `renderer.ts`: the upscaler, OFF by default:
  `?upscale=1`, size `?upscalek=0.67`, sharpening `?upscalesharp=0.5`, MSAA under it `?upscalemsaa=0`.
- `post/pipeline.ts` bloom: a negative colour (MSAA edge sample of a small thing) made black discs with a blue rim ~100 px
  wide on Ultra (seen in the old build, near birds and under trees); light is now never negative.
- `oceanfast.ts` `STORMCAPS`: a gale's sea was one white sheet; whitecaps are now patches on the wave tops (`?stormcaps=0`).

## Proof
Water shader runs per pixel of sea, covered (with helper pixels), 1686x963, before -> after:
| view | runs | triangles |
|---|---|---|
| calm, 60 m | 2.26 -> 1.33 (5.49 -> 1.94) | 1.38 M -> 0.05 M |
| calm, 300 m | 2.23 -> 1.18 (5.38 -> 1.51) | 1.09 M -> 0.014 M |
| calm, 1200 m | 2.35 -> 1.20 (6.07 -> 1.61) | 108 patches behind the curve |
| gale, 20 m | 1.92 -> 1.66 (4.14 -> 2.90) | |
| gale, 60 m | 2.26 -> 1.42 (5.49 -> 2.25) | |
| coast world, 300 m | 2.27 -> 1.50 (5.53 -> 2.58) | |
Looked at side by side (High 960x540, clock held, old = `seapix=0&seahorizon=0`): sea60, sea300, coast, storm20, lake,
river, orbit: same colours, reflections, shores and horizon; the new one keeps the wave lines further out.
Uploads, scripted zoom from orbit to the ground (60 frames, Ultra): vertex bytes sent 311 MB -> about 162 MB: the 628
whole ground pages sent twice are gone (0 left), the empty part of each new page is no longer sent. Field textures at 20x
speed: a third of the bytes; at 1x they were never the cost. Tests: `tests/fps-water-{seasheet,hidden,resize,uploads}.test.ts`.
`tests/render-pagenormal.test.ts` changed: the water sheet now has its own shared index, so the test checks that every
vertex buffer is still the page's own (was: the same geometry object).

Since 21:09:
- Resize, in the browser: 30 resize events made the render targets 30 times before, once now (after the last event).
- Storm (20 m, gale): old = one white sheet, new = dark sea with patches of foam. Looked at.
- Ultra, wooded shore: the black discs of the old picture are gone. Looked at.
- 54 tests of the files touched pass (fps-water-*, render, water, pagenormal, field*, upload, bufring, chunkpool, gpumem, zcons).
- Upscaler, Ultra 640x360: at rest close to full size (forest, town, shore); in a pan (1.2 degrees a frame) thin branches
  break into combs. A second version of the resolve did not cure it.
- River, all ground loaded (627 patches both), 640x360 High: old and new show the same wavy banks, pinched river and
  straight-edged polygon in the lake. These faults are OLD; neither this lane nor `landcap` made them. Straight banks are only
  there while the fine ground is still loading. Scene 2.74 M -> 1.17 M triangles, shadows 6.67 M -> 1.67 M (all lanes together).
- `shorebite` (noise on the water's edge) had no visible effect and was REMOVED, with its test.
- After that: 26 tests pass, browser run with no shader errors.

## New words for the player
None.

## Not done / risks
- No times from the owner's Mac: 15 fps on Ultra is NOT shown. Only counts are.
- Upscaler: not fit to switch on. Thin branches break up in a pan. Not pictured: night, grass, water in motion, fast pan;
  town only at rest, from two builds (a yellow-green band by the road in the upscaled one is unexplained).
- Item 6: storm done; shore line, wet edge, sunset glitter not done. River pinch and lake polygon open (old faults).
- Medium was never looked at; Ultra only the wooded shore. `bedhide` / `aowater` have tests, and one river pair (bedhide), no counts.
- The A/B pictures of lake/river/coast were taken before all ground had loaded (equal settings, similar patch counts).
- A new ground page is still 1.9 MB of fresh GPU memory; a pan makes many.
- Black discs: fixed in one matching view; the pixel that goes negative was not traced.

## Second round: how the water looks (pictures: same camera, base af69910f against now, patch counts compared)

| fault | cause | mend (switch for A/B) |
|---|---|---|
| straight-edged brown polygon at the river mouth | the river cell's 4.5 m/s, interpolated to the sea cell, passes the "river colour" threshold within a few metres of the sim triangle's edge | colour fades with the salt as well (`riverbed`) |
| river pinched nearly shut | the ground curve between two river cells humps 2 m over both beds (0.30 m beds, 2.35 m hump, 2.41 m level), rock relief on top | the water sheet runs on over the hump, only where a river truly flows (`riverbed`). Ground and sim untouched |
| no wet sand on lakes in meadows | the turf under the beach still counted and switched the wet band off; the mirror sheen hid the rest | wet, darker band on beach sand, in terrainmat.ts (`wetsand`) |
| sun / moon path a smooth burnt column in the distance | sparkle ended at 1-3 m per pixel | sparkle to the horizon, cells grow with the pixel (`glitter`) |
| coloured flares / black discs on far shores (Ultra) | MSAA takes values from outside a thin triangle; negative extinction in exp() | light and extinction bounded at 0 (oceanfast.ts) |

First try of the river mend lifted the sheet by salinity alone. Dry cells carry salinity 0, so jagged sheets lay on sea banks (`beach` view); now tied to flow.

Costs, read from the shader text (not timed, not counted on a GPU): no new texture reads, no new passes, no new geometry. Per pixel: a few multiplies
on beach sand; the glitter's 3 hashes run further out but only where there is glint.

Ground pages (item 5): NOT changed. A pool already reuses them. In the simulated tour (zoom, rest, pans; 494 pages made) a reserve of 32 idle pages
plus half the pages in use made 424 (-14 %): rest after a zoom 41 -> 15, first pan back 58 -> 26, other pans unchanged, because those really hold more
ground. A fixed reserve of 32 broke the memory bound in tests/render-chunkpool.test.ts (6 idle pages), so it was taken out. Owner of chunks.ts decides.
It was in the tree for a while and an auto-checkpoint commit caught it; the working tree has it removed.

Tried and taken out: waves running up the beach (moving water edge with a foam lip). Two versions, looked at close with a forced breeze at two
moments (`surf` view): the edge hardly moved; what swells there is the foam pulse the game already had.

Still open: a visible run-up; the lake's east shore keeps its saw-tooth outline (relief of the ground itself, old); the wet band is subtle from 250 m.

Checks: 46 pass, 0 fail (fps-water-*, water, chunk pool, perf); tsc clean; final browser run on Ultra without errors. New test file tests/fps-water-river.test.ts.

## Pond in the town meadow (u-town) read as fog

Cause: flooded meadow cells (grass 0.9, water 1.4-1.6 m, no sand) had the pale sand bed every water body gets; through clear water under 1 m deep, with the
sheet's edge faded over 18 cm of depth on nearly flat ground, only beige was left. Foam, riverbed, wetsand and glitter play no part (each switched off).
Mend (`mudpond=0` = before): where the sim's own grass stands under shallow water, a dark mud bed, darker with depth, and a wet earth rim (terrainmat.ts);
a fresh pond's edge fades over 6 cm instead of 18 (oceanfast.ts). No reads, passes or triangles. Lake with sand and sea beach unchanged; ponds and
river banks on turf lose their sand rims.
