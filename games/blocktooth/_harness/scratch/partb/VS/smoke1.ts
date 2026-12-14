import { createWorld, stepWorldN } from '../../../../src/core/world.ts';
import { VS } from '../../../../src/core/config.ts';
import { matchClock } from '../../../../src/vs/clock.ts';
const w = createWorld({ mode: 'vs', biome: 'grideast', seed: 1337, players: [{ titan: 'molo' }, { titan: 'voltkite' }, { titan: 'hearthback' }, { titan: 'briarwick' }] });
let last = '';
const t0 = Date.now();
for (let i = 0; i < 30 * 60 * 5 && !w.run.result; i++) {
  stepWorldN(w, []);
  for (const e of w.events) if (e.type === 'vsPhase' || e.type === 'crown' || e.type === 'ringStep' || e.type === 'evicted' || e.type === 'eliminated' || e.type === 'vsEnd') console.log(w.tick, matchClock(w).toFixed(2), JSON.stringify(e));
  if (w.vs!.phase !== last) { last = w.vs!.phase; }
}
console.log('tick', w.tick, 'phase', w.vs!.phase, 'ms', Date.now() - t0, 'ring', JSON.stringify(w.vs!.ring));
