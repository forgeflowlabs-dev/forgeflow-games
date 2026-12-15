import { createWorld, stepWorldN } from '../../../../src/core/world.ts';
import type { TitanInput } from '../../../../src/core/types.ts';
const w = createWorld({ mode: 'vs', biome: 'grideast', seed: 1337, players: [{ titan: 'molo' }, { titan: 'voltkite' }, { titan: 'hearthback' }, { titan: 'briarwick' }] });
const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
for (let t = 0; t < 2400; t++) {
  const inputs: TitanInput[] = [];
  for (let s = 0; s < 4; s++) {
    const d = DIR[(Math.floor(t / 240) + s) % 4];
    inputs.push({ mx: d[0], mz: d[1], ability: t % 100 === 30 + s, abilityHeld: false, dash: t % 170 === 11 + s, railPick: t % 90 === 50 + s ? 1 + ((t + s) % 3) : 0, railReroll: t % 400 === 200 + s } as TitanInput);
  }
  stepWorldN(w, inputs);
  if (t % 300 === 299) console.log(t, w.players.map(p => `L${p.titan.level} xp${p.titan.xp.toFixed(0)} alive${p.titan.alive?1:0} x${p.titan.x.toFixed(0)}`).join(' | '));
}
