import { createWorld, stepWorldN } from '../../../../src/core/world.ts';
import { matchClock } from '../../../../src/vs/clock.ts';
import type { PlayerSeat, TitanId } from '../../../../src/core/types.ts';
const mins = Number(process.argv[2] ?? 4);
const seed = Number(process.argv[3] ?? 1337);
const ids: TitanId[] = ['molo', 'voltkite', 'hearthback', 'briarwick'];
const seats: PlayerSeat[] = ids.map((t) => ({ titan: t, bot: 'regular' as const }));
const w = createWorld({ mode: 'vs', biome: 'grideast', seed, players: seats });
const t0 = Date.now();
for (let i = 0; i < 30 * 60 * mins && !w.run.result; i++) {
  stepWorldN(w, []);
  for (const e of w.events) if (e.type === 'vsPhase' || e.type === 'crown' || e.type === 'ringStep' || e.type === 'evicted' || e.type === 'eliminated' || e.type === 'vsEnd' || e.type==='respawn') console.log(w.tick, matchClock(w).toFixed(1), JSON.stringify(e));
  if (w.tick % 900 === 0) console.log('  t', matchClock(w).toFixed(0), w.players.map((p) => `${p.titanId[0]}${p.titan.level}${p.titan.alive ? '' : 'x'}:${p.bot?.mode}`).join(' '));
}
console.log('tick', w.tick, 'phase', w.vs!.phase, 'ms', Date.now() - t0);
