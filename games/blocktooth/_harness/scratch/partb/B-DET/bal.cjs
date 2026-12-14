// node bal.cjs dir [dir2 ...] -- pooled clears, deaths pre-city / city by boss, per titan / biome, P(1-8) per titan,
// player-like milestones (median LV 35 time, city-boss spawn, clear time). (based on the SLOW lane's bal.cjs)
const fs = require('fs'), path = require('path');
const med = (a) => { a = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y); if (!a.length) return NaN; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
for (const dir of process.argv.slice(2)) {
  const rows = [];
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.json')) rows.push(...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  const c = rows.filter((r) => r.result === 'clear').length;
  const by = (k) => { const o = {}; for (const r of rows) { const key = r[k]; o[key] ??= [0, 0]; o[key][1]++; if (r.result === 'clear') o[key][0]++; } return Object.entries(o).map(([a, [x, n]]) => `${a} ${x}/${n}`).join(' · '); };
  let pre = 0; const city = {};
  for (const r of rows) {
    if (r.result === 'clear') continue;
    const main = (r.bosses || []).find((b) => b.role !== 'gate');
    if (main && main.fightT != null && r.t >= main.fightT) city[main.id] = (city[main.id] || 0) + 1; else pre++;
  }
  const p8 = {}; for (const r of rows.filter((r) => r.seed <= 8)) { p8[r.titan] ??= 0; if (r.result === 'clear') p8[r.titan]++; }
  const lv35 = med(rows.map((r) => r.levelT && r.levelT[34]));
  const spawn = med(rows.map((r) => { const m = (r.bosses || []).find((b) => b.role !== 'gate'); return m ? m.spawnT : null; }));
  const clr = med(rows.filter((r) => r.result === 'clear').map((r) => r.t));
  const mm = (s) => `${s.toFixed(0)} s (${(s / 60).toFixed(1)} min)`;
  console.log(`== ${dir}: ${c}/${rows.length} | deaths pre-city ${pre} · city ${JSON.stringify(city)} | ${by('titan')} | ${by('biome')} | P(1-8) ${JSON.stringify(p8)} | med LV35 ${mm(lv35)} · city spawn ${mm(spawn)} · clear ${mm(clr)}`);
}
