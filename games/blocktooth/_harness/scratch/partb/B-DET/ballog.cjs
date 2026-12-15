// node ballog.cjs file.log [...] -- same summary as bal.cjs from probe_balance's per-run log lines
// "P-human molo/grideast/3: clear t=1234 LV38 S5 kills=.. hooks=.. dashes=.. main=parkade6 fight@1100 end@1220 left=0"
const fs = require('fs');
const med = (a) => { a = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); if (!a.length) return NaN; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const groups = {};
for (const arg of process.argv.slice(2)) {
  const [label, file] = arg.includes('=') ? arg.split('=') : ['all', arg];
  (groups[label] ??= []).push(file);
}
for (const [label, files] of Object.entries(groups)) {
  const rows = [];
  for (const f of files) for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = /^\S+ (\w+)\/(\w+)\/(\d+): (\w+) t=([\d.]+) LV(\d+).* main=(\S+)(?: fight@([\d.]+|null))?/.exec(l);
    if (!m) continue;
    rows.push({ titan: m[1], biome: m[2], seed: +m[3], result: m[4], t: +m[5], level: +m[6], main: m[7] === '-' ? null : m[7], fight: m[8] && m[8] !== 'null' ? +m[8] : null });
  }
  const c = rows.filter((r) => r.result === 'clear').length;
  const by = (k) => { const o = {}; for (const r of rows) { o[r[k]] ??= [0, 0]; o[r[k]][1]++; if (r.result === 'clear') o[r[k]][0]++; } return Object.entries(o).map(([a, [x, n]]) => `${a} ${x}/${n}`).join(' · '); };
  let pre = 0; const city = {};
  for (const r of rows) { if (r.result === 'clear') continue; if (r.main && r.fight != null && r.t >= r.fight) city[r.main] = (city[r.main] || 0) + 1; else pre++; }
  const p8 = {}; for (const r of rows.filter((r) => r.seed <= 8)) { p8[r.titan] ??= 0; if (r.result === 'clear') p8[r.titan]++; }
  const clr = med(rows.filter((r) => r.result === 'clear').map((r) => r.t));
  const fi = med(rows.map((r) => r.fight ?? NaN));
  console.log(`== ${label}: ${c}/${rows.length} | deaths pre-city ${pre} · city ${JSON.stringify(city)} | ${by('titan')} | ${by('biome')} | P(1-8) ${JSON.stringify(p8)} | med city fight@ ${fi.toFixed(0)} s · clear ${clr.toFixed(0)} s (${(clr / 60).toFixed(1)} min)`);
}
