// node agg.mjs <dir-with-tl_*.json> [--mins] [--levels]
import { readdirSync, readFileSync } from 'node:fs';
const dir = process.argv[2];
const flags = process.argv.slice(3);
const rows = [];
for (const f of readdirSync(dir)) if (/^tl_.*\.json$/.test(f)) rows.push(...JSON.parse(readFileSync(dir + '/' + f, 'utf8')));
const med = (a) => { const b = a.filter((x) => x !== null && x !== undefined && !Number.isNaN(x)).sort((p, q) => p - q); if (!b.length) return NaN; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const mn = (a) => Math.min(...a.filter((x) => x != null && !Number.isNaN(x)));
const mx = (a) => Math.max(...a.filter((x) => x != null && !Number.isNaN(x)));
const f0 = (x) => (Number.isFinite(x) ? x.toFixed(0) : '—');
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '—');
console.log(`runs ${rows.length} (${[...new Set(rows.map((r) => r.meta))].join(',')})`);
const rng = (a) => `${f0(mn(a))}–${f0(mx(a))} (${f0(med(a))})`;
const clears = rows.filter((r) => r.result === 'clear');
console.log(`clears ${clears.length}/${rows.length} deaths ${rows.filter((r) => r.result === 'dead').length} timeouts ${rows.filter((r) => r.result === 'timeout').length} caps fired ${rows.filter((r) => r.capped.some(Boolean)).length}`);
for (const L of [2, 3, 4, 5, 7, 10, 16, 20, 27, 30, 35]) console.log(`  LV ${String(L).padStart(2)} at ${rng(rows.map((r) => r.levelT[L]))}`);
for (let s = 1; s <= 3; s++) console.log(`  G${s} spawn ${rng(rows.map((r) => r.spawnT[s]))} kill ${rng(rows.map((r) => r.killT[s]))} fight ${rng(rows.map((r) => r.killT[s] - r.spawnT[s]))}`);
console.log(`  CITY spawn ${rng(rows.map((r) => r.spawnT[4]))} kill ${rng(rows.map((r) => r.killT[4]))} fight ${rng(rows.map((r) => r.killT[4] - r.spawnT[4]))}`);
console.log(`  clear end ${rng(clears.map((r) => r.endT))} · drafts ${rng(rows.map((r) => r.drafts))} · final LV ${rng(rows.map((r) => r.level))} · kills ${rng(rows.map((r) => r.kills))}`);
console.log(`  first elite ${rng(rows.map((r) => r.eliteTs[0]))} · elites/run ${rng(rows.map((r) => r.eliteTs.length))}`);
// early draft gap median (first 180 s or until Size III) proxy: level gaps in the first 180 s
if (flags.includes('--levels')) {
  console.log('per-level Δt (median over runs; time from LV L to LV L+1; gate-held levels are paid on the kill tick so their Δt reads 0)');
  let line = '';
  for (let L = 1; L <= 37; L++) {
    const d = med(rows.map((r) => (r.levelT[L + 1] != null && r.levelT[L] != null ? r.levelT[L + 1] - r.levelT[L] : NaN)));
    line += `${L}:${f0(d)} `;
    if (L % 12 === 0) { console.log('  ' + line); line = ''; }
  }
  console.log('  ' + line);
}
if (flags.includes('--mins')) {
  const M = Math.max(...rows.map((r) => r.mins.length));
  console.log(' min | xp/s gained | rubble/s scrap/s ovl/s ult/s | budget/s pace | alive | spawns kills /min | elites obj(ovl/rel/anx) objDone pu(sp/got) chests | drafts lv | hpMin% | rank LV | fight% | n');
  for (let m = 0; m < M; m++) {
    const R = rows.filter((r) => r.mins[m] && r.mins[m].n > 600);
    if (!R.length) continue;
    const g = (k) => med(R.map((r) => r.mins[m][k]));
    const ob = (k) => med(R.map((r) => r.mins[m].obj[k] ?? 0));
    console.log(` ${String(m).padStart(3)} | ${f1(g('xp') / 60).padStart(6)} | ${f1(g('rubble') / 60)} ${f1(g('scrap') / 60)} ${f1(g('overload') / 60)} ${f1(g('ult') / 60)} | ${f1(g('budget'))} ${g('pace').toFixed(2)} | ${f0(g('alive'))} | ${f0(g('spawns'))} ${f0(g('kills'))} | ${f1(g('elites'))} ${f1(ob('overloadSite'))}/${f1(ob('reliefDepot'))}/${f1(ob('recordsAnnex'))} ${f1(g('objDone'))} ${f1(g('puSpawn'))}/${f1(g('puGot'))} ${f1(g('chests'))} | ${f1(g('drafts'))} ${f1(g('levels'))} | ${f0(100 * g('hpMin'))} | ${f1(g('rank'))} ${f0(g('level'))} | ${f0(100 * g('fight'))} | ${R.length}`);
  }
}
