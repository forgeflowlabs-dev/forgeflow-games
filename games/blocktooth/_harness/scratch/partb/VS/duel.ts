import { loadSim, runDuel } from '../../../vs/vsrun.ts';
const err = await loadSim();
if (err) { console.log('LOAD FAIL', err); process.exit(2); }
const pairs: [any, any][] = [['molo', 'molo'], ['voltkite', 'voltkite'], ['hearthback', 'hearthback'], ['briarwick', 'briarwick'], ['molo', 'voltkite'], ['hearthback', 'briarwick']];
const ranks = (process.argv[2] ?? '1,2').split(',').map(Number);
const geared = process.argv[3] !== 'bare';
const t0 = Date.now();
for (const rank of ranks) for (const [a, b] of pairs) {
  const r = runDuel({ a, b, seed: 1337, biome: 'grideast', rank, geared, driver: 'native', capS: 120 });
  console.log(`rank ${rank} ${a}/${b}: engage ${r.engageS?.toFixed(1)} ttk ${r.ttkS?.toFixed(1)} hits ${r.hits} nc ${r.noContest} hp50 ${r.hp50S?.toFixed(1)} minHpf ${r.minHpf.toFixed(2)} endDist ${r.endDist.toFixed(0)} err ${r.error}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}
