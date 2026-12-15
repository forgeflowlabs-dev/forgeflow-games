// node aggph.mjs <file.json>... — probe_balance rows → milestone table (P-human)
import { readFileSync } from 'node:fs';
const rows = [];
for (const f of process.argv.slice(2)) rows.push(...JSON.parse(readFileSync(f, 'utf8')));
const med = (a) => { const b = a.filter((x) => x != null && Number.isFinite(x)).sort((p, q) => p - q); if (!b.length) return NaN; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const f0 = (x) => (Number.isFinite(x) ? x.toFixed(0) : '—');
const rng = (a) => { const b = a.filter((x) => x != null && Number.isFinite(x)); return b.length ? `${f0(Math.min(...b))}–${f0(Math.max(...b))} (${f0(med(b))})` : '—'; };
const by = {};
for (const r of rows) (by[r.titan] ??= []).push(r);
by.ALL = rows;
for (const [t, R] of Object.entries(by)) {
  const clears = R.filter((r) => r.result === 'clear');
  const g = (id, k) => R.map((r) => { const b = r.bosses.find((x) => x.id === id || (id === 'main' && x.role === 'main')); return b ? b[k] : NaN; });
  const gk = (i) => ['stencil1', 'cordon2', 'switchboard5'][i];
  console.log(`${t}: runs ${R.length} clears ${clears.length} deaths ${R.filter((r) => r.result === 'dead').length} timeouts ${R.filter((r) => r.result !== 'dead' && r.result !== 'clear').length}`);
  console.log(`   LV2 ${rng(R.map((r) => r.levelT[1]))} LV3 ${rng(R.map((r) => r.levelT[2]))} LV5 ${rng(R.map((r) => r.levelT[4]))} LV7 ${rng(R.map((r) => r.levelT[6]))} LV16 ${rng(R.map((r) => r.levelT[15]))} LV27 ${rng(R.map((r) => r.levelT[26]))} LV35 ${rng(R.map((r) => r.levelT[34]))}`);
  console.log(`   G1 ${rng(g(gk(0), 'spawnT'))}→${rng(g(gk(0), 'endT'))} G2 ${rng(g(gk(1), 'spawnT'))}→${rng(g(gk(1), 'endT'))} G3 ${rng(g(gk(2), 'spawnT'))}→${rng(g(gk(2), 'endT'))}`);
  console.log(`   CITY spawn ${rng(g('main', 'spawnT'))} kill ${rng(R.map((r) => { const b = r.bosses.find((x) => x.role === 'main'); return b && b.killed ? b.endT : NaN; }))} · clear t ${rng(clears.map((r) => r.t))} · final LV ${rng(R.map((r) => r.level))}`);
}
if (process.env.LEVELS) {
  let line = '';
  for (let L = 1; L <= 37; L++) { line += `${L}:${f0(med(rows.map((r) => r.levelT[L] - r.levelT[L - 1])))} `; if (L % 12 === 0) { console.log('  ' + line); line = ''; } }
  console.log('  ' + line);
}
