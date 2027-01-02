# Stage 1, lane SKY (port 5242) — done

Order: 1 seam, 2 night, 3 sunset, 4 clouds, 5 rain and lightning. Pictures and the driver: `/tmp/claude-0/s/137352571416/scratchpad/sky/`
(`shots/b0` = before, `n*` = after; views in `v.json`; `run.sh DIST TAG VIEWS EXTRA`; `sheet.py`).

## What was wrong, and the mend (every one with its URL switch, default on)
| fault | cause | mend |
|---|---|---|
| level line across the sky near woods | atmosphere.ts forest haze: 260 m of haze under 1.15 degrees of elevation, 0 above | the ray's chord inside the crowns' shell, soft, gone over open land (`skyseam`) |
| black band over the night horizon | the moonlit sky was read from a table made for an eye at sea level; the real horizon of a raised eye dips 6-24 degrees | the dip is taken out of the lookup (`skyseam`) |
| black or bottle-green night sky, hardly a star | stars erased above a tiny sky light, airglow green, no light of the night sky itself | `nightsky`: star contrast, deep blue sky, 12,000 faint stars at night, Milky Way with dust lanes, blue moonlit sky, sea mirrors the same sky |
| moon = ragged orange scratch | its terrain drawn 16 px wide, clipped white | `moondisc`: one quad, real phase, seas and ray craters, brightness the eye can look at |
| sunset all one yellow | the small world's short air path; a warm filter over the whole picture; the sun's disc at noon radiance | `dusksky`: gold - rose - blue by height and side (picture, sky LUT, water, ambient), warm filter only on warm light, disc dimmed, half a stop down when facing it, clouds take the viewer's sunset |
| clouds glowing white at 2 am | they stand high, still in the far sun | `cloudnight` |
| streaky high clouds | cirrus = thresholded ridges | `cirrus2`: soft veils with fibres, lit by the moon |
| hearth lights nothing | point light pool went to the sources nearest the camera | `hearthpool` (life/nightlights.ts) |
| rain shafts = cream pillars | lit by full sun under their own cloud | `rainlook`; and rain of the sim seen from afar: `rainshafts` (fx/rainshafts.ts) |
| clouds: flat grey undersides, hard rims | no relief below, steps re-entering at a fixed stride | `cloudsoft` |
| a storm has hardly a cloud | the storm's cover came from the cloud field alone | `stormdeck` |
| lightning: cloud blown to white, land dark | radiance set for day; nothing lit the land | `boltlight` (fx/boltlight.ts) |
| hard dark streaks on the sea from 330 m (coast-330) | not my clouds (there with all sky switches off): oceanfast.ts mirrored the deck along every single wave however far; `wshade3=nodeck` alone removes them (so neither glitter nor river bed; those two switches were not run) | `deckmirror`: far off the mirror follows the mean slope; the mirrored deck no longer sunlit after dark |

## Savings
- `nightsky`: the Milky Way was 15 noise evaluations per pixel in every frame, day too; now 1 cube read at night, by day stars and band are not drawn.
- `cloudsave`: no second light march toward the moon under sunlight, none toward a set sun, heights without cloud skipped before the noise read, clear sky leaves the resolve after 4 reads (was 42).
- `atmoadapt`: haze steps over ground follow the distance (an eye in the lower third of the air).
- `moondisc`: the moon's terrain is not drawn while it is a small disc.
- `skybuf`: clear sky marched at 1/8 size (1/64 of the pixels), read with 2 taps.

## Counts (High, 640x360; `cloudcount=1`; before = `skybuf=0&atmoadapt=0&cloudsave=0`)
| | before | after |
|---|---|---|
| cloud noise reads a pixel: day cg2 / sunset cset / sunset set1 / moon | 41.4 / 82.3 / 4.1 / 6.2 | 38.5 / 76.6 / 3.7 / 5.2 |
| cloud resolve, clear-sky pixel | 42 reads | 4 |
| clear sky in the composite, per pixel | 32-48 marched steps | 2 reads (+ 48 steps on 1/64 of the pixels) |
| Milky Way | 15 noise evaluations, day and night | 1 cube read by night, 0 by day |
| passes | | +1 (1/8 size) |
| targets | | +2 RGBA16F of 1/8 size, +6 MB cube |
No frame time was measured on a real GPU (this machine draws in software).

## Left open
- Frame time on the M5; Ultra and 888x500 apart from coast-330 were not looked at.
- Night towns are read by their windows and a few pools: the pool has the preset's light budget (8 on High).

## Pictures (same camera; shots/<tag>/<view>.png)
Before b0 / after: seam n1, moonO, nightland, townnight (n3, g1), orbit, town, meadow (n3, h1), sunsets sunO (g1), cset (p1), clouds cg2 (p1), corb (n4);
storm and bolt g0 (rain and cloud switches off) / h1; coast-330 q0 (`deckmirror=0`) / q1, q2 (`wshade3=nodeck`).

## Tests
tests/sky.test.ts (6) and the neighbours fps-water-*, godgen, hand, render-clocks/decktunnel/disasters/rain/revz/silt/vfxcap, worlds, scripture_lint.
