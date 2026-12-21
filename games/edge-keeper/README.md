# Edge Keeper

Hold your wall. Last edge standing.

- Classic octagon (8) or Arena ring (20)
- Two lives per wall; miss and it shatters
- Polygon closes as players drop — two left is a Pong rectangle
- Ball speeds up, takes spin, and more balls arrive
- Walls close in
- The dead sabotage: bumper, warp, spinner
- Arena 20: inner core with rotating caches (wide / surge / split, plus traps)
- Online: host a room, join with a code, or find a match

## Run

```bash
npx --yes serve -l 5195
```

Open http://127.0.0.1:5195/

```bash
node selftest.mjs
```
