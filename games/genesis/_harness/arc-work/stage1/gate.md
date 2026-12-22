# Stage 1, lane GATE: "Powers obey the rules however they are asked for."

(kept current while the work goes on; diff base af69910f)

## 1. Typed words are gated and priced like the wheel (G1): code in, test being written
- src/sim/god/powers.ts: an act is nested only inside a real power (not 'freeform' or other plumbing); `gatePower` names the power an
  act is priced as (also `set`, `planet.set`, the commands and weather kinds that had no price); `runWords` pays each act of a sentence
  and says which was refused and why; `gatePreview` prices a sentence before it is cast.
- src/sim/sim.ts, src/sim/types.ts: `CommandResult.gate`, the freeform handler calls `runWords`.
