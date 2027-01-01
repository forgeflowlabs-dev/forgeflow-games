# Lane spells (stage 1), state 2027-01-01

## Part A: starting spells
- 21 carry `start`: 15 free (rain, gift, heal-person, plant, extinguish, lightning, ignite, spring, forest, animals, cure, clear-skies, thunderstorm, hail, cold-snap), 6 at their old price. No swaps. Rainbow stays priced (5). `_spec/POWERS-GROWTH.md` has a dated note (116/10/36/45/22).
- Same storm over one place renews instead of stacking: two days of free hail left 28 and 30 of 30 alive (seeds 5, 7), town standing.
- Found on the way: FREE lightning, one stroke an hour for two days, left 3 of 30 alive (seed 5), 17 (seed 7). Now all free strokes on a town share one toll (a third) until three quiet days pass (`mercy.ts` FREE_KEY, `relationship.ts` one expression). Paid acts keep their own toll.
- Pictures `_shots/spells-{wheel,palette}-{888,1280}.png`, spec `_harness/specs/spells-start.json`.

## Part B: a use for every spell
- `src/sim/god/consequences.ts`: table USE, run after the handler (`powers.ts`) and hourly (`index.ts`). Saved in `god.rel.uses` (optional). Same spell on the same town does not pay twice while it works.
- Frozen disaster: harms nobody, people leave work to look.
- Ground pressed below the sea says so and gives nothing else.
- Ruler: `tests/helpers/spells.ts` (181 real spells, two towns, 12 untouched worlds as noise). Faith does not count. Test `tests/spells-use.test.ts`. Table: `_harness/probes/spells-use.ts out.json all 1440 8640`.

## Files of other lanes touched
reach.ts, state.ts, mercy.ts, relationship.ts, content.ts, planet.ts, index.ts, events.json, styles.css.
