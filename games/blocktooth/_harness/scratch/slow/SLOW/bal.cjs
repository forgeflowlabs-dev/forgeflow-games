// node bal.cjs out/bal_x [out/bal_y]  -- pooled clears, deaths pre-city / city by boss, per titan / biome
const fs = require('fs'), path = require('path');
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
  const P8 = rows.filter((r) => r.seed <= 8);
  const p8 = {}; for (const r of P8) { p8[r.titan] ??= 0; if (r.result === 'clear') p8[r.titan]++; }
  console.log(`== ${dir}: ${c}/${rows.length} | deaths pre-city ${pre} · city ${JSON.stringify(city)} | ${by('titan')} | ${by('biome')} | P(1-8) ${JSON.stringify(p8)}`);
}
