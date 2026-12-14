// node an.cjs out/<name> [out/<name2> ...]  -- summarise slow.ts rows
const fs = require('fs'), path = require('path');
const med = (a) => { a = a.filter((x) => !Number.isNaN(x) && x != null).sort((x, y) => x - y); return a.length ? a[a.length >> 1] : NaN; };
const pct = (a, p) => { a = a.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : NaN; };
for (const dir of process.argv.slice(2)) {
  const rows = [];
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.json')) rows.push(...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  const n = rows.length, clears = rows.filter((r) => r.result === 'clear').length;
  const minAvg = (key, m0, m1) => { const o = []; for (let m = m0; m <= m1; m++) o.push(med(rows.map((r) => r[key][m] ?? NaN))); return o.map((x) => (Number.isNaN(x) ? '-' : Math.round(x * 10) / 10)).join(' '); };
  const S = rows.flatMap((r) => r.sites);
  const byT = {};
  for (const s of S) (byT[s.tier] ??= []).push(s);
  console.log(`== ${dir}: ${n} runs, clears ${clears}`);
  console.log(`  floors standing at city spawn: med ${(med(rows.map((r) => r.atCity)) * 100).toFixed(0)}% min ${(Math.min(...rows.map((r) => r.atCity).filter((x)=>x!=null&&!Number.isNaN(x))) * 100).toFixed(0)}%`);
  if (rows[0].blAtCity !== undefined) console.log(`  city fight: buildings standing at spawn med ${(med(rows.map((r) => r.blAtCity)) * 100).toFixed(0)}% · within 250 m of the titan at spawn med ${med(rows.map((r) => r.nearAtCity))} · during the fight avg med ${med(rows.map((r) => r.fightNear)).toFixed(0)} · rubble pickups/s med ${med(rows.map((r) => r.fightRubPerS)).toFixed(2)}`);
  console.log(`  LV35 ${med(rows.map((r) => r.lv35)).toFixed(0)} city ${med(rows.map((r) => r.cityT)).toFixed(0)} clear ${med(rows.filter((r) => r.result === 'clear').map((r) => r.endT)).toFixed(0)}`);
  console.log(`  rubble XP/min (med) m12-18: ${minAvg('rub', 12, 18)}  | sum m12-18 med ${med(rows.map((r) => r.rub.slice(12, 19).reduce((a, b) => a + b, 0))).toFixed(0)}`);
  console.log(`  rebuilt floors/min (med) m8-19: ${minAvg('rbFl', 8, 19)} | total floors rebuilt med ${med(rows.map((r) => r.stats.floors))}`);
  console.log(`  crews active avg/min (med) m8-19: ${minAvg('act', 8, 19)}`);
  console.log(`  crews active max/min (med) m8-19: ${minAvg('actMax', 8, 19)}`);
  if (rows[0].cand) { console.log(`  rubble lots available avg (med) m8-19: ${minAvg('cand', 8, 19)}`); console.log(`  gatekeeper-fight fraction (med) m8-19: ${minAvg('fight', 8, 19)}`); console.log(`  standing floors avg (med) m8-19: ${minAvg('stand', 8, 19)}`); }
  console.log(`  sites mid-construction avg (med) m8-19: ${minAvg('mid', 8, 19)}`);
  console.log(`  sites done med ${med(rows.map((r) => r.sites.length))} abandoned med ${med(rows.map((r) => r.abandoned))} popped-complete total ${rows.reduce((a, r) => a + r.popped, 0)}`);
  for (const t of Object.keys(byT).sort()) {
    const d = byT[t].map((s) => s.dur), ff = byT[t].map((s) => s.firstFloor);
    console.log(`  tier ${t}: n ${d.length} build time p10/p50/p90 ${pct(d, .1)}/${pct(d, .5)}/${pct(d, .9)} s (min ${Math.min(...d)}) | groundbreak->1st storey p50 ${pct(ff, .5)} s`);
  }
}
