# Stage 1, lane fps-water: the water, the post passes, uploads
(kept current; diff base af69910f; port 5238; probes in `_harness/scratch/stage1/fps-water/`)

## What was wrong
1. The water sheet was drawn with the ground's lattice: triangles 1.5 px wide over a flat sea. With 4x MSAA each pixel ran the water shader (the frame's costliest, ~40 texture reads) 2.3-2.5 times.
2. 8-27 % of the patches lay wholly behind the sea's own horizon and were drawn.
3. GTAO (full size on Ultra, ~60 reads a pixel) ran over the sea bed under every pixel of sea and was thrown away; the bed itself was drawn (vertices, triangles) where no ray reaches it.

## What changed (file: what)
- `src/render/planet/seasheet.ts` (new): the sheet's own index buffer (1.5 MB, one for the whole game): every patch takes every 1st, 2nd, 4th or 8th lattice vertex, the largest step whose error is under 0.25 px (planet curve, displaced waves, bends of the level); shores and shallows at most x2, rapids none. Neighbours share the finer step along their edge: no cracks. No skirts on water.
- `src/render/planet/oceanfast.ts` (`seapix`): the 7 long waves' normals are added up per pixel, each until its wavelength is too small for the pixel (before: per vertex, only as far as the lattice carried them).
- `seasheet.ts` SeaHorizon: per compass sector, the angle below which the sea hides everything; patches wholly under water behind it are not drawn.
- `src/render/post/gtao.ts`, `renderer.ts` (`aowater`): with water in view the AO runs after the water on the same opaque depth and leaves out what the water hides.
- `chunks.ts` (lane fps-land's file; smallest hooks: PatchPage.ensureWater / addWaterSlot / setSheet / dispose, PatchBatch.setSheet, select(), showPatch, one word in shadowCascade, Patch.bedHidden): bed patches no ray reaches are not drawn (`bedhide`; the rule is the terrain shader's own DEEPBED).
- `planetview.ts`: calls the sheet after the LOD selection.

## URL switches (all on by default; `=0` turns off)
`seastep` (coarser sheet), `seapix` (waves per pixel; off also turns seastep off), `seahorizon`, `aowater`, `bedhide`.

## Proof
(see below, filled as it comes)
