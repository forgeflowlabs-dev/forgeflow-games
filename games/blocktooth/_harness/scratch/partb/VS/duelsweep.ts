import { loadSim, runDuel } from '../../../vs/vsrun.ts';
import { VSX } from '../../../../src/vs/tune.ts';
const err = await loadSim();
if (err) { console.log('LOAD FAIL', err); process.exit(2); }
const mul = Number(process.argv[2] ?? 1);
const rank = Number(process.argv[3] ?? 2);
const geared = process.argv[4] !== 'bare';
(VSX as { pvpMul: number }).pvpMul = mul;
const pairs: [any, any][] = [['molo', 'molo'], ['voltkite', 'voltkite'], ['hearthback', 'hearthback'], ['briarwick', 'briarwick'], ['molo', 'voltkite'], ['hearthback', 'briarwick'], ['molo', 'hearthback'], ['voltkite', 'briarwick']];
const ttk: number[] = []; let n = 0, ko = 0;
for (const seed of [1337, 7, 99]) for (const [a, b] of pairs) {
  const r = runDuel({ a, b, seed, biome: 'grideast', rank, geared, driver: 'native', capS: 120 });
  n++; if (r.ttkS !== null) { ko++; ttk.push(r.ttkS); }
}
ttk.sort((x, y) => x - y);
const med = ttk.length ? ttk[Math.floor(ttk.length / 2)] : NaN;
console.log(`mul ${mul} rank ${rank} ${geared ? 'geared' : 'bare'}: ${ko}/${n} KOs, median ttk ${med.toFixed(1)} s, p25 ${ttk[Math.floor(ttk.length * 0.25)]?.toFixed(1)} p75 ${ttk[Math.floor(ttk.length * 0.75)]?.toFixed(1)}`);
