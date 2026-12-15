import { createWorld, stepWorldN } from '../../../../src/core/world.ts';
import type { PlayerSeat, TitanId } from '../../../../src/core/types.ts';
const lvls = ['rookie', 'regular', 'veteran', 'regular'] as const;
const ids: TitanId[] = ['molo', 'voltkite', 'hearthback', 'briarwick'];
const w = createWorld({ mode: 'vs', biome: 'grideast', seed: 99, players: ids.map((t, i) => ({ titan: t, bot: lvls[i] } as PlayerSeat)) });
const auto = [0, 0, 0, 0], bot = [0, 0, 0, 0];
for (let i = 0; i < 30 * 300 && !w.run.result; i++) {
  stepWorldN(w, []);
  for (const e of w.events) if (e.type === 'railPick') { if (e.auto) auto[e.p!]++; else bot[e.p!]++; }
}
console.log('auto', auto.join(), 'answered', bot.join(), 'levels', w.players.map((p) => p.titan.level).join());
