// stage 1 TOWN: a band whose chosen place lies beyond deep water, and who have no boat, waits on the bank and chooses
// again. (Babel seed 3: 43 people swam at a place across a lake, slept in 95 m of water, and nine died of thirst.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import { cellPos, distM, isLand } from '../src/sim/people/world.ts';
import { findPath } from '../src/sim/grid/pathfind.ts';
import { makeCtx } from '../src/sim/people/ctx.ts';

test('a band without a boat does not swim at a place beyond deep water: it gives the place up', () => {
  const sim = new Sim({ seed: 14, scenario: 'sandbox' });
  const p = sim.u.planets[0], g = p.grid, x = makeCtx(sim.u, p), A = x.A;
  const walk = { swim: 0, fly: false, maxExpand: 6000 };
  // a bank with deep water off it, and dry land some way over it that no walk from there comes nearer to
  let bank = -1, over = -1;
  for (let c = 0; c < g.count && bank < 0; c++) {
    if (!isLand(p, c) || p.f.water[c] > 0.01) continue;
    let deep = -1;
    for (let e = g.nbrStart[c]; e < g.nbrStart[c + 1]; e++) if (p.f.water[g.nbr[e]] > 2) deep = g.nbr[e];
    if (deep < 0) continue;
    const a = cellPos(p, c), d = cellPos(p, deep);
    // straight on over the water
    for (let k = 6; k < 40; k += 3) {
      const q = [0, 1, 2].map((i) => a[i] + (d[i] - a[i]) * k), l = Math.hypot(q[0], q[1], q[2]), o = p.cellAt(q.map((v) => v / l)), out: number[] = [];
      if (isLand(p, o) && p.f.water[o] < 0.01 && !findPath(p, c, o, walk, out) && !out.length) { bank = c; over = o; break; }
    }
  }
  assert.ok(bank >= 0, 'a bank and a place over the water');
  const r = sim.applyNow({ k: 'life.spawn-people', species: 'plains-folk', count: 12, pos: cellPos(p, bank) } as never) as unknown as { ok: boolean; created: { kind: string; id: number }[] };
  assert.ok(r.ok);
  const st = x.ps.settlement(r.created.find((e) => e.kind === 'settlement')!.id)!;
  assert.ok(st.band);
  const to = cellPos(p, over) as [number, number, number];
  st.target = [to[0], to[1], to[2]];
  st.recent.godSite = 0; // (chosen for them: not dropped for its score)
  st.recent.tgtAt = sim.u.tick;
  let wet = 0;
  for (let h = 0; h < 36; h++) {
    sim.step(60);
    if (st.target && distM(p, st.target, to) < 100) for (const s of x.ps.members.get(st.id) ?? []) if (p.f.water[A.cell[s]] > 1.5 && A.boat[s] < 0) wet++;
  }
  assert.equal(wet, 0, `${wet} hours swum toward it in deep water`);
  assert.ok(!st.target || distM(p, st.target, to) > 100, 'the place is given up');
});
