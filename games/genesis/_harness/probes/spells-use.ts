// What every real spell does to people, against a control world (stage 1, lane spells). node _harness/probes/spells-use.ts out.json [ids|all] [ticks...]
import { writeFileSync } from 'node:fs';
import { NOT_SPELLS, ENDERS, castOf, ready, control, live, felt, base } from '../../tests/helpers/spells.ts';
import { Sim } from '../../src/sim/sim.ts';
const [out = '/dev/stdout', ids = 'all', ...T] = process.argv.slice(2);
const days = (T.length ? T : ['1440', '8640']).map(Number);
const list = Sim.load(base().bytes).u.content.powers.list.filter((p) => !NOT_SPELLS.has(p.id) && !ENDERS.has(p.id) && (ids === 'all' || ids.split(',').includes(p.id)));
const run = (s: Sim) => { let t = 0; return days.map((d) => { const r = live(s, d - t); t = d; return r; }); };
const rows: unknown[] = [];
for (const def of list) {
  const q = control(def.id, days), s = ready(def.id), c0 = s.u.chronicle.length;
  const r = s.applyNow(castOf(def, s) as never);
  const row: Record<string, unknown> = { id: def.id, tier: def.tier, price: def.price, free: !!def.free, ok: r.ok, msg: String(r.msg).slice(0, 110) };
  if (r.ok) { const g = run(s); row.felt = g.map((v, i) => felt(q.c[i], v, q.n[i]).slice(0, 5).map((f) => `${f.k} ${f.d > 0 ? '+' : ''}${f.d.toFixed(2)}`)); row.line = s.u.chronicle.slice(c0).find((e) => e.kind === 'god')?.text; }
  rows.push(row);
  writeFileSync(out, JSON.stringify(rows, null, 0));
}
