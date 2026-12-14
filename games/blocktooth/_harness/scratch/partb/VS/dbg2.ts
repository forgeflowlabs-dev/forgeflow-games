import { createWorld, stepWorldN } from '../../../../src/core/world.ts';
import { withPlayer } from '../../../../src/core/players.ts';
import { botThink } from '../../../../src/vs/bot/brain.ts';
import { RANK_LEVELS, TITAN_RADIUS_PER_H, titanHeightAt, xpToNextFor } from '../../../../src/core/config.ts';
import { recomputeStats } from '../../../../src/upgrades/stats.ts';
const w = createWorld({ mode: 'vs', biome: 'grideast', seed: 1337, players: [{ titan: 'molo', bot: 'regular' }, { titan: 'molo' }] });
w.cheats.noSpawns = true;
w.t = w.vs!.startT + 250 - w.dt; stepWorldN(w, []);
for (const p of w.players) { const T = p.titan; T.level = 20; T.rank = 2; T.height = titanHeightAt(2, 20); T.radius = T.height * TITAN_RADIUS_PER_H; }
w.players[0].titan.x = 0; w.players[0].titan.z = 0; w.players[1].titan.x = 40; w.players[1].titan.z = 0;
w.players[0].titan.hp = w.players[0].titan.maxHp * 0.2; w.players[1].titan.hp = w.players[1].titan.maxHp * 0.18;
w.players[0].bot!.targetSlot = 1; w.players[0].bot!.data.loseTick = w.tick - 500;
withPlayer(w, 0, () => botThink(w));
console.log(w.players[0].bot!.mode, w.vs!.phase, w.players[0].bot!.fleeUntil, w.tick, w.players[0].titan.hp / w.players[0].titan.maxHp, w.players[1].titan.hp / w.players[1].titan.maxHp);
