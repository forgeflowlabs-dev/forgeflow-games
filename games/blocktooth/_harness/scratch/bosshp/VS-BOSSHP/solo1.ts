// 1-ATTACKER tender fight length: seat 0 driven by the solo bot, seats 1-3 idle (no input) far away. Prints per-tender spawn/paid/length.
// node _harness/scratch/bosshp/VS-BOSSHP/solo1.ts [seed] [biome] [minutes]
import { applyOv } from './ov.ts';
const seed = Number(process.argv[2] ?? 1337) >>> 0, biome = (process.argv[3] ?? 'grideast') as any, minutes = Number(process.argv[4] ?? 8);
const W = await import('../../../../src/core/world.ts');
const P = await import('../../../../src/core/players.ts');
const B = await import('../../../bot.ts');
const C = await import('../../../../src/core/config.ts');
const T = await import('../../../../src/vs/tune.ts');
applyOv(C, T);
P.setBindAsserts(false);
const w = W.createWorld({ mode: 'vs', players: [{ titan: 'molo', bot: null }, { titan: 'voltkite', bot: null }, { titan: 'hearthback', bot: null }, { titan: 'briarwick', bot: null }], biome, seed, view: 0 } as any);
const vs = w.vs!;
const keys = new Set(['titan', 'titanId', 'upgrades', 'ult', 'tally', 'meta', 'input', 'director', 'pl']);
const view = new Proxy(w, {
  get(t: any, k: any) { if (typeof k === 'string') { if (keys.has(k)) { const p = t.players[0]; return k === 'pl' ? p : p[k]; } if (k === 'cur') return 0; } return Reflect.get(t, k, t); },
  set(t: any, k: any, v: any) { return Reflect.set(t, k, v, t); },
});
const rec: Record<string, any> = {};
const inputs: any[] = [null, null, null, null];
while (!w.run.result && w.t - vs.startT < minutes * 60) {
  inputs[0] = w.players[0].titan.alive ? B.botInput(view as any) : null;
  W.stepWorldN(w, inputs);
  const mt = w.t - vs.startT;
  for (const e of w.events as any[]) {
    if (e.type === 'tenderSpawn') (rec[e.gate] ??= {}).spawn = mt;
    if (e.type === 'tenderPaid') { const r = (rec[e.gate] ??= {}); r.paid = mt; r.shares = e.shares.map((x: number) => +x.toFixed(2)); }
  }
}
console.log(JSON.stringify({ seed, biome, lv: w.players.map((p: any) => p.titan.level), rec }));
