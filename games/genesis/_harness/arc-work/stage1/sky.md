# Stage 1, lane SKY (port 5242) — in progress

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

## Savings
- `nightsky`: the Milky Way was 15 noise evaluations per pixel in every frame, day too; now 1 cube read at night, by day stars and band are not drawn.
- `cloudsave`: no second light march toward the moon under sunlight, none toward a set sun, heights without cloud skipped before the noise read, clear sky leaves the resolve after 4 reads (was 42).
- `atmoadapt`: haze steps over ground follow the distance (an eye in the lower third of the air).
- `moondisc`: the moon's terrain is not drawn while it is a small disc.
