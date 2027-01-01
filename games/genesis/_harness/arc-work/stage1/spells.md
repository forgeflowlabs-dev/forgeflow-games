# Stage 1, lane SPELLS (kept current; diff base af69910f; port 5232)
Status 2027-01-01: part A data and code written, part B begun.
## A. Starting set: 21 (15 free, 6 open at their old price)
- powers.json: `start` on 21, `free` on 8 more, tier 0 for six sigils; own size 500 m (storm, hail, cold), 600 m (clear skies).
- reach.ts (lane play, additive): freeBasics, freeCooldown, talkBasics, sizeK (held / longer / heavier weather, head of a herd, rate of a spring).
- commands.ts: cast with no size = the power's own size (bound god only); at most 12 springs of the god; a free clearing never lifts a whole world's weather.
- ui/powers.ts, radial.ts, palette.ts, icons.ts, styles.css (1 line): group "Starting spells" first, free marked, locked last.
