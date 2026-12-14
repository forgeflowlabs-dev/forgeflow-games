# The XP Games - logo concepts

All six are original vector work. Letterforms come from a small hand-built geometric stroke alphabet
(and a 5x7 pixel alphabet for concept 2) defined in `build_logos.py`, so there are no font files and no
font licence issues. Regenerate everything with `python render_logos.py` (needs Playwright + Chromium).

Per concept folder: `lockup-on-light.svg`, `lockup-on-dark.svg`, `lockup-mono-black.svg`, `lockup-mono-white.svg`,
`icon.svg` (dark tile), `icon-light.svg` (light tile), `icon-mono-black.svg`, `icon-mono-white.svg`,
and `png/` (icons at 1024/512/192/32, lockups at 1024/512 wide). Overview: `contact-sheet.png`.

| # | Concept | Primary / accent (dark UI) | Rationale |
|---|---|---|---|
| 1 | Level-Up Monogram (`1-level-up`) | cyan `#22D3EE` / lime `#B8F53D` | Heavy XP monogram over a segmented XP bar that is 70% filled. Says "progress" instantly; the bar is the signature and reads even at 32px. |
| 2 | Pixel Pad (`2-pixel-pad`) | violet `#8B6CFF` / mint `#2EE6C5` | Controller built on a pixel grid with a pixel X as the centre plate, D-pad and four buttons as cut-outs. Pixel wordmark. Friendly and unmistakably games; the most playful option. |
| 3 | Crest (`3-crest`) | gold `#FFC247` / periwinkle `#8C9BFF` | Ring shield holding an X with a four-point XP star at the crossing. "THE XP GAMES" lockup. Reads as a guild or ranking badge; the most premium and trophy-like. |
| 4 | Orbit Pad (`4-orbit-pad`) | blue `#4F8CFF` / coral `#FF5C8A` | Four D-pad arms form an X, an orbit ring weaves through them and a coral orb rides it (the arcade as a place with many games orbiting). Most distinctive silhouette. |
| 5 | Neon Sign (`5-neon-sign`) | magenta `#FF2BD6` to cyan `#19E3FF` | Gradient neon-tube XP in a tube frame, with glow on dark and a flat gradient version for light. Built for a dark arcade UI; glow is not used in one-colour or light versions. |
| 6 | Facet (`6-facet`) | teal `#14D4B4` / orange `#FF6B4A` | Four flat facets cut square to form an X, an XP orb at the centre, and one arm in the accent colour as the "lift". Quietest and most scalable; works as a site mark next to game art. |

Notes
- Light-background versions use deeper tones of each palette for contrast; dark-background versions use the bright ones.
- One-colour versions drop gradients, glow and opacity tints (unfilled XP-bar cells become outlines).
- Similarity check done by eye only (no trademark search): none uses a sphere-X, shape-button, bolt, steam, blocky-tilt or
  purple-twitch motif. A formal trademark clearance is still needed before commitment.
- Small-size check: 32px PNGs exported; concept 2 and 3 lose inner detail at 16px but their silhouettes survive.
