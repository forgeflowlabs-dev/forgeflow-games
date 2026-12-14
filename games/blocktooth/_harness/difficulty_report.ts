// BLOCKTOOTH — DIFFICULTY report: aggregates probe_balance --json rows (any number of files) into the
// before/after table: clears %, deaths (when / which Size), HP lost per minute, time per Size stage.
//   node _harness/difficulty_report.ts <rows1.json> [rows2.json ...]
// Rows are grouped by (difficulty, policy). Report only.
import { readFileSync } from 'node:fs';

interface Row {
  difficulty?: string; policy: string; titan: string; biome: string; seed: number; result: string; t: number; rank: number; level: number;
  taken: Record<string, number>; takenByRank: number[]; tInRank: number[]; rankT: number[]; heal: number; hpFrac: number;
}
const rows: Row[] = [];
for (const f of process.argv.slice(2)) rows.push(...(JSON.parse(readFileSync(f, 'utf8')) as Row[]));
const med = (a: number[]): number => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); if (!b.length) return NaN; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const f0 = (x: number): string => (Number.isFinite(x) ? String(Math.round(x)) : '-');
const mm = (s: number): string => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '-');
const groups = new Map<string, Row[]>();
for (const r of rows) { const k = `${r.difficulty ?? 'baseline'}|${r.policy}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(r); }
const order = ['baseline', 'casual', 'normal', 'hard', 'nightmare'];
const keys = [...groups.keys()].sort((a, b) => order.indexOf(a.split('|')[0]) - order.indexOf(b.split('|')[0]) || a.localeCompare(b));
console.log('difficulty|policy | runs | clears % | deaths (by Size I..V) | median death t | HP lost/min (abs, med) | HP lost per run (x final maxHP-ish) | time to Size II/III/IV/V (med) | clear t (med) | hurt kinds');
for (const k of keys) {
  const R = groups.get(k)!;
  const n = R.length, clears = R.filter((r) => r.result === 'clear').length, dead = R.filter((r) => r.result === 'dead');
  const db = [0, 0, 0, 0, 0]; for (const r of dead) db[r.rank]++;
  const lostMin = R.map((r) => Object.values(r.taken).reduce((a, b) => a + b, 0) / Math.max(1, r.t / 60));
  const lostRun = R.map((r) => Object.values(r.taken).reduce((a, b) => a + b, 0));
  const stage = [1, 2, 3, 4].map((i) => med(R.map((r) => r.rankT[i])));
  console.log(`${k} | ${n} | ${(100 * clears / n).toFixed(0)}% (${clears}/${n}) | ${dead.length} (${db.join('/')}) | ${mm(med(dead.map((r) => r.t)))} | ${f0(med(lostMin))} | ${f0(med(lostRun))} | ${stage.map(mm).join(' / ')} | ${mm(med(R.filter((r) => r.result === 'clear').map((r) => r.t)))} | -`);
  const byT = new Map<string, Row[]>(); for (const r of R) (byT.get(r.titan) ?? byT.set(r.titan, []).get(r.titan)!).push(r);
  console.log('   per titan clears: ' + [...byT].map(([t, x]) => `${t} ${x.filter((r) => r.result === 'clear').length}/${x.length}`).join(' · '));
}
