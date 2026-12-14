import { applyOv } from './ov.ts';
const W = await import('../../../../src/core/world.ts');
const P = await import('../../../../src/core/players.ts');
const B = await import('../../../bot.ts');
const C = await import('../../../../src/core/config.ts');
const T = await import('../../../../src/vs/tune.ts');
applyOv(C, T); P.setBindAsserts(false);
const w = W.createWorld({ mode: 'vs', players: [{ titan: 'molo', bot: null }, { titan: 'voltkite', bot: null }, { titan: 'hearthback', bot: null }, { titan: 'briarwick', bot: null }], biome: 'whitestacks', seed: 99, view: 0 } as any);
const vs = w.vs!;
const keys = new Set(['titan', 'titanId', 'upgrades', 'ult', 'tally', 'meta', 'input', 'director', 'pl']);
const view = new Proxy(w, { get(t: any, k: any) { if (typeof k === 'string') { if (keys.has(k)) { const p = t.players[0]; return k === 'pl' ? p : p[k]; } if (k === 'cur') return 0; } return Reflect.get(t, k, t); }, set(t: any, k: any, v: any) { return Reflect.set(t, k, v, t); } });
const inputs: any[] = [null, null, null, null];
let last = -1;
while (!w.run.result && w.t - vs.startT < 280) {
  inputs[0] = w.players[0].titan.alive ? B.botInput(view as any) : null;
  W.stepWorldN(w, inputs);
  const mt = w.t - vs.startT;
  const b = w.boss;
  if (b && b.alive && Math.floor(mt / 20) !== last) { last = Math.floor(mt / 20); const T0 = w.players[0].titan; console.log(Math.round(mt), 'hp', (b.hp / b.maxHp * 100).toFixed(1) + '%', 'spawnT', b.data.spawnT, 'dist', Math.hypot(b.x - T0.x, b.z - T0.z).toFixed(0), 'T0 lv', T0.level, 'alive', T0.alive, 'dmgSeat', ['sd0','sd1','sd2','sd3'].map(k=>(b.data[k]??0).toFixed(0)).join('/'), 'maxHp', b.maxHp.toFixed(0)); }
}
