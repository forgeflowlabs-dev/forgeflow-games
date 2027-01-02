// GENESIS — lane TOWN: people of a town out on an errand do not starve on the road while the stores at both ends are full.
// (They looked for food where they stood, 1-2 km from home, for five to eight days until they died: in this world seven
// were dead by day 30.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import { makeCtx } from '../src/sim/people/ctx.ts';

test('traders whose food is gone walk on to the next store and live', () => {
  const sim = new Sim({ seed: 5, scenario: 'babel' });
  sim.applyNow({ k: 'time.scale', tps: 3000 });
  const p = sim.u.planets[0], A = makeCtx(sim.u, p).A, N = A.needs.length / A.alive.length;
  const empty = new Map<number, number>();
  let out = 0, worst = 0;
  while (sim.u.tick < 26 * 1440) {
    sim.step(60);
    for (let s = 0; s < A.alive.length; s++) {
      if (!A.alive[s] || !(A.mission[s] > 0)) continue;
      out++;
      const h = A.needs[s * N] <= 0.001 ? (empty.get(A.id[s]) ?? 0) + 1 : 0;
      empty.set(A.id[s], h);
      worst = Math.max(worst, h);
    }
  }
  assert.ok(out > 200, `hours on the road ${out}`);
  assert.ok(worst < 24, `the longest without food on the road: ${worst} hours`);
});
