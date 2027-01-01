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
- `oceanfast.ts` `SHOREBITE`: the water's edge is eaten by noise over ~5 m of bank (`?shorebite=0`).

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
- River: the new pictures show wavy banks, a pinched river and a straight-edged polygon in the lake. They stay with
  `shorebite=0`, `bedhide=0`, `fieldrows=0&freshrange=0&aowater=0`: not caused by those. CAUSE NOT FOUND YET. So no picture
  proves `shorebite` either.

## New words for the player
None.

## Not done / risks
(kept current below)
