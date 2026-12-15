import { createWorld, stepWorldN } from '../../../../src/core/world.ts';
import { withPlayer } from '../../../../src/core/players.ts';
import { botThink } from '../../../../src/vs/bot/brain.ts';
import { RANK_LEVELS, xpToNextFor } from '../../../../src/core/config.ts';
import { recomputeStats } from '../../../../src/upgrades/stats.ts';
function mk(seats: any[]) { const w = createWorld({ mode: 'vs', biome: 'grideast', seed: 1337, players: seats }); w.cheats.noSpawns = true; return w; }
function jump(w: any, c: number) { w.t = w.vs.startT + c - w.dt; stepWorldN(w, []); }
// crown time
{
  const w = mk([{ titan: 'molo' }, { titan: 'molo' }, { titan: 'molo' }, { titan: 'molo' }]);
  jump(w, 250);
  for (let i = 0; i < 40; i++) { stepWorldN(w, []); if (i % 5 === 0) console.log('crown', w.vs!.crown, w.players.map((p) => p.titan.level + ':' + p.titan.xp.toFixed(2)).join(' '), w.players[1].vs.crownS.toFixed(3)); }
}
// all-ko tie
{
  const w = mk([{ titan: 'molo' }, { titan: 'molo' }, { titan: 'molo' }, { titan: 'molo' }]);
  jump(w, 430);
  for (const p of w.players) { p.titan.hp = 0; p.titan.alive = false; }
  stepWorldN(w, []);
  console.log('winner', w.vs!.winner, w.players.map((p) => p.vs.score.toFixed(2) + '/' + p.vs.place + '/' + p.titan.rank + '/' + p.vs.peakRank).join(' '));
}
// flee
{
  const w = mk([{ titan: 'molo', bot: 'regular' }, { titan: 'molo' }, { titan: 'molo' }, { titan: 'molo' }]);
  jump(w, 250);
  for (const [k, p] of w.players.entries()) { p.titan.level = 20; p.titan.rank = 2; p.titan.height = 14; p.titan.radius = 6; recomputeStats(w); }
  const pts = [[0, 0], [60, 0], [0, 90], [-120, 0]];
  pts.forEach((pt, i) => { w.players[i].titan.x = pt[0]; w.players[i].titan.z = pt[1]; });
  w.players[0].titan.hp = w.players[0].titan.maxHp * 0.2;
  const out = withPlayer(w, 0, () => botThink(w));
  console.log('flee mode', w.players[0].bot!.mode, JSON.stringify(out), w.players[0].titan.maxHp, w.players[0].titan.hp);
}
