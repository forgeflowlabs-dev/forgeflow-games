import { createWorld, stepWorldN } from '../../../../src/core/world.ts';
import { matchClock } from '../../../../src/vs/clock.ts';
import type { PlayerSeat, TitanId, BiomeId } from '../../../../src/core/types.ts';
const seed = Number(process.argv[2] ?? 1337);
const biome = (process.argv[3] ?? 'grideast') as BiomeId;
const lvl = (process.argv[4] ?? 'regular') as any;
const ids: TitanId[] = ['molo', 'voltkite', 'hearthback', 'briarwick'];
const seats: PlayerSeat[] = ids.map((t) => ({ titan: t, bot: lvl }));
const w = createWorld({ mode: 'vs', biome, seed, players: seats });
const cnt: Record<string, number> = {};
let nc = 0, hitsPct = 0;
const t0 = Date.now();
while (!w.run.result && w.tick < 30 * 700) {
  stepWorldN(w, []);
  for (const e of w.events) {
    cnt[e.type] = (cnt[e.type] ?? 0) + 1;
    if (e.type === 'rivalHit') { if (e.noContest) nc++; else hitsPct += e.pct; }
    if (e.type === 'evicted' || e.type === 'eliminated' || e.type === 'vsEnd' || e.type === 'crown') console.log(w.tick, matchClock(w).toFixed(1), JSON.stringify(e));
  }
  if (w.tick % 1800 === 0) console.log('  t', matchClock(w).toFixed(0), w.players.map((p) => `${p.titanId[0]}${p.titan.level}${p.titan.alive ? '' : 'x'}:${p.bot?.mode}:${p.vs.pvpDealt.toFixed(0)}`).join(' '), 'floors', w.city.buildings.reduce((a, b) => a + b.alive, 0));
}
console.log('rivalHit', cnt.rivalHit, 'noContest', nc, 'sumPct', hitsPct.toFixed(2), 'evicted', cnt.evicted, 'elim', cnt.eliminated, 'tick', w.tick, 'ms', Date.now() - t0);
console.log(JSON.stringify(Object.fromEntries(Object.entries(cnt).filter(([k]) => /tender|rail|ult|gate|boss/.test(k)))));
console.log('places', w.players.map((p) => p.vs.place).join(), 'scores', w.players.map((p) => p.vs.score.toFixed(0)).join(), 'ko', w.players.map((p) => p.vs.koCount).join(), 'evic', w.players.map((p) => p.vs.evictions).join());
