# nature (animals, trees) — report, kept current
Started 2027-01-02. Port 5241. ON by default; `?animals=0` = the older animal bodies, to compare. STATE: round 2 done (section 6 first).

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
- Trot and gallop: looked at as stills only, no foot-slip test; nothing was watched in motion. Songbirds, gulls and eagles: seen in the baker's preview only.
- Frame time not measured (software renderer). Likely cost: near beasts have 2,400 triangles and a heavier vertex shader; shaded leaf pixels up. To be measured on the M5.
- `bodymat.ts` is also lane life's: only the PLAN 3 / 4 blocks, `animalCoat`, `uPose`, `uWay`, `vZone` are mine. Other lanes' files touched: none besides it.
- Download: +0.46 MB animals, +0.09 MB leaves. Until the leaf pictures arrive the painted atlas (`leaftex.ts`) shows its older, thinner sprays.
- No new player-facing words, no credits needed (own shapes; leaves CC0 as before).

## 6. Round 2
**Leaves** (`surfaces-leaves.py`, atlas now 2048x3072, six tiles): broad leaves ~9 cm, small ones ~6 cm, many more to a card; a tile of willow sprays (curtains AND tops, which now droop); a tile of finer
foliage for the cards of the middle and far trees (colour made up in `treegen.ts`). Tiles cover 23-27 % of a card (were 28-30 %). Encoded at quality 66 (was 160; side by side no difference seen at 3x): 0.68 MB, was 0.48;
all open packs 14.99 MB of the 15 MB the test allows: **no room left for the next pack**. Leaf atlas on the GPU +50 %.
**Light** (`vegetation.ts` VEG_LIGHT, arithmetic only, no texture read): dapple ~1 m across and deeper inner crown; a card lit from its far side shines through (the card's own plane tells).
**Counts** round 2 against the day's start: no kind above its old triangles or card area (willow 3.72 | 4.51 | 4.47 m2, was 3.80 | 4.52 | 5.59). The test holds them.
**Animals stand on slopes** (new; `animals.ts` footing / onSlope): bodies stood upright at one height, so on a hillside one pair of legs was in the earth. Now the back follows the ground, the legs stay
upright. Four more ground heights per beast within 85 m each time it has gone 0.3 m; no draws, no triangles.
**Cow's foot**: lift at the walk 0.027 of the body's height (hind x1.3). **Coats**: reds, grey wolf and brown hen a third darker (orange / white in the real sun).
**Verges** (`townground.ts` toVerge, `groundcover.ts`, `vegetation.ts`): tufts within 2.6 m of a way or wall move up to its edge, taller and straw coloured; bushes within 6 m likewise, kept under 1.3 m.
Same instances, moved. The young village has no tufts at all (its ground cover is short turf), so nothing changed there.
**Coast, 86 -> 187 draws**: explained by the lead (the count moves with the frames waited: 188 after 6, 242 after 40; the old 86 was taken before the trees were in). Own run with old trees and no animals: 214, with all: 229.
**Pictures** (all looked at): town 60 m `_shots/nU0-late-day-60.png` (day's start trees, today's code) / `nT-late-day-60.png` (round 1) / `nU-late-day-60.png`; 25 m `nT-late-25.png` / `nU-late-25.png`; village `nU0-young-45.png` / `nU-young-45.png`;
trees `nQ-sheet-summer.png`, `nQ-sheet-autumn.png` (8 m round 1, 8 m now, 25 m round 1, 25 m now; taken before the last 2-3 % trim of the willow's cards and the smaller leaf file); animals in the world `nW-sheet.png`; steps `nS-strip.png`.
**Frames after 40 frames, before -> after, triangles / draws**: town 4.988 M / 362 -> 5.006 M / 347; village 45 m 3.443 M / 440 -> 3.440 M / 440; village 20 m 4.403 M / 513 -> 4.450 M / 492 (draws differ by run as well).
**Tests**: 8 -> 9 in `nature-animals`; every file that touches these modules: 504 pass, 0 fail. Stored value changed: leaf atlas size 2048x2048 -> 2048x3072 (`surfaces-scans`). Whole suite not run.
**Not done / risks**: nothing watched in motion; frame time not measured (software renderer); animals in the world pictures were set there by script, in the real scene and light; foot-slip strip is from the line-up page.
