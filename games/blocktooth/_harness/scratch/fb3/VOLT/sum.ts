// VOLT lane scratch: summarise probe_balance --json row files (same math as probe_balance summarise()).
// node _harness/scratch/fb3/VOLT/sum.ts <dir> [<dir2> ...]   (reads every *.json row file; groups by titan)
import { readFileSync, readdirSync } from 'node:fs';
const RANKS = [1.0, 1.8, 3.2, 5.5, 9];
const BASE: Record<string, number> = { molo: 140, voltkite: 90, hearthback: 170, briarwick: 120 };
const MAINS = ['caisson4', 'irongully', 'parkade6'];
const GATES = ['stencil1', 'cordon2', 'switchboard5'];
type B = { id: string; role: string; spawnT: number; fightT: number | null; endT: number | null; killed: boolean };
type R = Record<string, any> & { titan: string; result: string; bosses: B[] };
const med = (a: (number | null)[]): number | null => {
  const b = a.filter((x): x is number => x !== null && !Number.isNaN(x)).sort((x, y) => x - y);
  if (!b.length) return null; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
};
const ttk = (b: B): number => (b.endT as number) - (b.fightT ?? b.spawnT);
const rows: R[] = [];
for (const d of process.argv.slice(2)) for (const f of readdirSync(d).filter((x) => x.endsWith('.json'))) rows.push(...JSON.parse(readFileSync(`${d}/${f}`, 'utf8')));
const by: Record<string, R[]> = {};
for (const r of rows) (by[r.titan] ??= []).push(r);
const r0 = (x: number | null) => (x === null ? '-' : Math.round(x).toString());
for (const t of Object.keys(by)) {
  const L = by[t], n = L.length;
  const clears = L.filter((r) => r.result === 'clear').length;
  const dead = L.filter((r) => r.result === 'dead');
  const pre = dead.filter((r) => { const m = r.bosses.find((b) => b.role === 'main'); return !m || r.t < m.spawnT; }).length;
  const s1dead = dead.filter((r) => r.rank === 0).length;
  const taken = [0, 1, 2, 3, 4].map((k) => med(L.map((r) => (r.tInRank[k] > 5 ? (100 * r.takenByRank[k]) / (r.tInRank[k] / 60) / (BASE[t] * RANKS[k]) : null))));
  const allM = L.flatMap((r) => r.bosses.filter((b) => MAINS.includes(b.id)));
  const mk = allM.filter((b) => b.killed);
  const per = MAINS.map((id) => { const K = allM.filter((b) => b.id === id); const k = K.filter((b) => b.killed); return `${id} ${r0(med(k.map(ttk)))} (${k.length}/${K.length})`; }).join(' · ');
  const gates = GATES.map((id) => { const K = L.flatMap((r) => r.bosses.filter((b) => b.id === id && b.killed)).map(ttk); return `${r0(med(K))}`; }).join('/');
  const dw = L.reduce((a, r) => a + (r.detWithWires || 0), 0), db = L.reduce((a, r) => a + (r.detBurst || 0), 0);
  const hooks = L.reduce((a, r) => a + r.hookCasts, 0);
  const lv = med(L.map((r) => r.level));
  console.log(`${t.padEnd(10)} n=${n} clears ${clears} (${(clears * 24 / n).toFixed(1)}/24) deaths ${dead.length} pre-boss ${pre} S1 ${s1dead} | city pooled TTK ${r0(med(mk.map(ttk)))} s kills ${mk.length}/${allM.length} | ${per} | gates ${gates} | taken%/min S1..S5 ${taken.map(r0).join('/')} | hooks/run ${(hooks / n).toFixed(0)}`
    + (t === 'voltkite' ? ` | RECAST w/ wires ${dw + db ? ((100 * dw) / (dw + db)).toFixed(0) : '-'}% (${dw}/${dw + db})` : '') + ` | med LV ${lv}`);
}
