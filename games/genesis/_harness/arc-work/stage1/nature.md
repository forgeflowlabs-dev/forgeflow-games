# nature (animals, trees) — report, kept current
Started 2027-01-02. Port 5241. ON by default; `?animals=0` = the older animal bodies, to compare. STATE: done but for section 5.

## 1. Animals
**Before:** every beast was a tube with a cone for a head; no feet held their place (the legs went by the clock); coats were the content's swatch times 0.66 (near black in shade); hens
were small flying birds; aurochs were drawn as bison; a pig was a boar, a dog a wolf.
**Now:** `_harness/bake-animals.mjs` (our own shapes, no store file) builds each species out of 25-40 muscle and bone forms blended into one skin (`sdfmesh.ts`), cuts it down with meshoptimizer
(MIT, already in node_modules) to three distances, binds it to the rig and paints zones (belly, dark points, wool or face, shade). `--preview=DIR` draws each from 8 sides without a browser.
Output `src/render/life/animals.mesh` (460 kB, fetched at low priority after start; until it is there, or without it, the older bodies). Read by `src/render/gen/animalmesh.ts`.
- Bodies: cattle, horse, sheep, goat, deer, wolf, boar; hen, songbird, gull, eagle/vulture. One body serves kin through parts that show by style bits (so no more draw calls):
  cattle + aurochs (short / long horns, calves and some hornless, udder), wolf + dog + fox (pricked / folded ears, tail down / over the back), boar + pig (crest and tusks / lop ears and curly tail),
  sheep + wild sheep (ram's horns), goat + wild goat (sickle / great horns, beard), hen + cock. Bears, bison, camels, cats, hares and the rest keep the older bodies (with the new gait).
- Coats: `src/render/life/animalcoats.ts` — breeds with weights, one to a herd (one animal in six differs), sex, age (fawns spotted, piglets striped, lambs white, calves without horns and with a bigger head).
  Drawn in `bodymat.ts` animalCoat(): pied, blazed, grizzled, saddled, brindled, belted, speckled, fleece; hair strands near the eye only.
- Gait (`bodymat.ts` PLAN 3): each leg is set by where its foot is (two-bone reach in the vertex shader); the phase is the ground covered over the stride (`animals.ts`), walk / trot / gallop by speed. So
  feet hold at every speed of the game and stand still in a pause. Grazing brings the muzzle to the grass (worked out per body), now and then the head comes up. Lying down folds the legs. Hens walk, peck, hold
  their heads still between steps; birds fold their wings on the ground.
| triangles | near (<45 m) | middle (<85-170 m) | far |
|---|---|---|---|
| beasts | 2,400 | 850 | 290 |
| birds | 520 | 130 | 90-118 |

## 2. Trees
**Before:** a leaf picture was one narrow strip of arm-long leaves filling 21 % (17 %) of its card: rags, bare crowns, and most of every card drawn for nothing. Willow: separate strips.
**Now:** `_harness/surfaces-leaves.py` paints a bough as wide as its tile with many leaves of 9-14 cm in separate tufts that run out to a point: 29 % of the card (same mean colour, same Poly Haven CC0 leaves; `leaves.scan` 0.48 MB, was 0.39).
`treegen.ts`: sprays sit between the twigs as well as at their tips (`between`), broadleaf has 4-5 limbs and a leader, willow boughs hang side by side all round, well grown skeletons are picked (`WELL_GROWN`).
Far crowns (`farcrown.ts`): the smallest hull has a trunk (3 triangles) in place of the 4 that closed its underside: no crowns afloat over a bare shore; 15 triangles, was 16.
Mean of the three variants, near | middle | far, triangles and leaf-card area (what is overdrawn; unit height), before -> after:
    broadleaf  1807t 4.38m2 -> 1779t 4.33m2  |  574t 5.86m2 -> 574t 4.19m2  |  326t 9.06m2 -> 325t 8.38m2
    willow     1427t 3.80m2 -> 1427t 3.76m2  |  753t 4.52m2 -> 753t 4.49m2  |  297t 5.59m2 -> 297t 4.25m2
    birch      2805t 4.27m2 -> 2531t 3.69m2  |  856t 5.72m2 -> 784t 4.74m2  |  436t 9.13m2 -> 408t 7.65m2
    apple      11181t 10.73m2 -> 11102t 9.61m2  |  1967t 16.92m2 -> 1947t 13.54m2  |  531t 20.56m2 -> 533t 16.98m2
    tropical   2178t 4.00m2 -> 2178t 3.74m2  |  660t 6.05m2 -> 660t 5.33m2  |  332t 11.14m2 -> 332t 9.71m2
    mangrove   3125t 5.97m2 -> 3125t 5.73m2  |  1030t 7.60m2 -> 1030t 6.73m2  |  526t 12.59m2 -> 526t 11.22m2
    olive      12145t 4.14m2 -> 12145t 3.74m2  |  1831t 7.85m2 -> 1831t 6.79m2  |  358t 11.99m2 -> 358t 10.79m2
    fig        8317t 9.39m2 -> 8317t 9.09m2  |  1609t 12.92m2 -> 1609t 11.73m2  |  432t 22.80m2 -> 432t 20.66m2
A card now holds more leaf and less nothing: fewer fragments are rasterised (area down 1-28 %), but the share that is kept and shaded went up (spray 21 -> 29 %).

## 3. Pictures, same cameras (all looked at but `nL-b-old` and `nL-60-old`)
- Town, before -> after: `_shots/tJ-late-day-60.png` -> `nT-late-day-60.png`; village `tL-young-45.png` -> `nT-young-45.png`; pigs at 14 m `tL-young-14.png` -> `nT-young-14.png` (taken before the ginger pig was darkened and the last leaf picture).
- Coast: `wD-coast-330.png` -> `nT-coast-330.png` (crowns without trunks on the far isles, now on trunks). The shrubs that stood in the water left of the isle stand on sand there now: not my change.
- Line-up page `_harness/animalview.html` (the game's bodies, coats and shader under plain lamps; runs in seconds): `nL-a-old/new` (cattle, sheep, goat at 6 m), `nL-b-old/new` (pig, horse, deer),
  `nL-c-new` (dog, wolf, fox), `nL-d-new` (hens), `nL-e-new`, `nL-15-old/new`, `nL-60-old/new` (middle body). In the village only pigs came into the picture; the other species were seen on the line-up page only.

Whole frame, triangles / draws, before -> after (the other lanes' work of the same day is in it too): town 4.590 M / 339 -> 4.591 M / 320; village 45 m 2.371 M / 322 -> 2.410 M / 293;
village 14 m 4.275 M / 484 -> 4.381 M / 467; coast 479 k / 86 -> 588 k / 187 (many more trees and another sky in the picture than on the old day; not taken apart by cause).

## 4. Tests
`tests/nature-animals.test.ts` (6): limits, rigs and faces the right way out; every common kind has a baked body and a coat; a foot on the ground slips < 0.03 of the body's height and does not sink
(the walk worked out on the CPU from the shader's formulas); the muzzle reaches the grass; trees' triangles and card area not above the stored old numbers; far trees have trunks and no zero normals.
15 files that touch these modules: 59 pass, 0 fail (slot.sh). Changed stored value: `render-fartrees` far hull lod 1, 10 -> 13 vertices (its triangle limit unchanged). `tsc` clean. Whole suite not run.

## 5. Not done, risks
- (3) dry grass and bushes near paths: not started (`groundcover.ts` is lane town's, and it would add instances to the frame).
- Trot and gallop: looked at as stills only, no foot-slip test; nothing was watched in motion. Songbirds, gulls and eagles: seen in the baker's preview only.
- Frame time not measured (software renderer). Likely cost: near beasts have 2,400 triangles and a heavier vertex shader; shaded leaf pixels up. To be measured on the M5.
- `bodymat.ts` is also lane life's: only the PLAN 3 / 4 blocks, `animalCoat`, `uPose`, `uWay`, `vZone` are mine. Other lanes' files touched: none besides it.
- Download: +0.46 MB animals, +0.09 MB leaves. Until the leaf pictures arrive the painted atlas (`leaftex.ts`) shows its older, thinner sprays.
- Willow crowns still show round tufts on top at 45-60 m; a walking cow lifts the forefoot a little high. No new player-facing words, no credits needed (own shapes; leaves CC0 as before).
