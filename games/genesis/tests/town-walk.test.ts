// stage 1 TOWN: in their own town people walk the ways and go through the gates, not through house walls (people/townwalk.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import { makeCtx } from '../src/sim/people/ctx.ts';
import { corner, routeStep, townStep } from '../src/sim/people/townwalk.ts';
import { frameAt, planOf, standingOf, toLocal, toWorld } from '../src/sim/people/townplan.ts';
import { outsideOf, SLOT } from '../src/sim/people/townwall.ts';

/** does the run from a to b pass the line of a ring elsewhere than at a gate? */
function throughWall(line: number[], slots: number[], a: number[], b: number[]): boolean {
  let was = outsideOf(line, a[0], a[1]) > 0;
  const n = 40;
  for (let k = 1; k <= n; k++) {
    const X = a[0] + ((b[0] - a[0]) * k) / n, Y = a[1] + ((b[1] - a[1]) * k) / n;
    const now = outsideOf(line, X, Y) > 0;
    if (now !== was) {
      let gate = false;
      for (let i = 0; i < slots.length; i += SLOT) if (slots[i + 4] > 0 && Math.hypot(slots[i] - X, slots[i + 1] - Y) < 5) gate = true;
      if (!gate) return true;
    }
    was = now;
  }
  return false;
}

test('from any door to any other, and out of the town: the route ends, keeps to the ways, and goes out by a gate', () => {
  for (const seed of [307987276, 3, 7]) {
    const sim = new Sim({ seed, scenario: 'babel' });
    const x = makeCtx(sim.u, sim.u.planets[0]);
    for (const st of x.ps.settlements) {
      const plan = planOf(x, st), S = standingOf(x, st, plan), ring = plan.rings[0];
      const spots: number[][] = [];
      for (let i = 0; i < S.length; i += 4) spots.push([S[i], S[i + 1]]);
      for (let k = 0; k < 6; k++) spots.push([Math.cos(k) * 260, Math.sin(k) * 260]);
      let walks = 0, long = 0, wall = 0, hits = 0, straightHits = 0;
      for (let i = 0; i < spots.length; i += 2) for (let j = 1; j < spots.length; j += 3) {
        if (i === j) continue;
        let p = spots[i];
        const g = spots[j], D = Math.hypot(p[0] - g[0], p[1] - g[1]);
        let L = 0, n = 0;
        const blocked = (a: number[], b: number[]): number => {
          let h = 0;
          for (let q = 0; q < S.length; q += 4) {
            if (S[q + 2] < 3 || (S[q] === spots[i][0] && S[q + 1] === spots[i][1]) || (S[q] === g[0] && S[q + 1] === g[1])) continue;
            const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((S[q] - a[0]) * dx + (S[q + 1] - a[1]) * dy) / l2));
            if (Math.hypot(S[q] - a[0] - dx * t, S[q + 1] - a[1] - dy * t) < S[q + 2] * 0.6) h++;
          }
          return h;
        };
        straightHits += blocked(p, g);
        for (; n < 60; n++) {
          const c = corner(plan, p[0], p[1], g[0], g[1], ((i % 7) - 3) / 3);
          const q = c ?? g;
          L += Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (throughWall(ring.line, ring.slots, p, q)) wall++;
          hits += blocked(p, q);
          p = q;
          if (Math.hypot(p[0] - g[0], p[1] - g[1]) < 1.5) break;
        }
        assert.ok(n < 60, `${seed} ${st.name}: a walk from ${spots[i].map(Math.round)} to ${g.map(Math.round)} never ends (at ${p.map(Math.round)})`);
        walks++;
        if (L > D * 4 + 120) long++;
      }
      assert.ok(long <= walks * 0.05, `${st.name}: ${long} of ${walks} walks far too long`);
      assert.ok(wall <= walks * 0.03, `${st.name}: ${wall} of ${walks} through the wall`);
      assert.ok(hits < straightHits * 0.35, `${st.name}: through houses ${hits} times, in straight lines ${straightHits}`);
    }
  }
});

test('people of a town are seen on its ways at play speed, and the day goes on as before', () => {
  const sim = new Sim({ seed: 307987276, scenario: 'babel' });
  sim.step(600);
  const x = makeCtx(sim.u, sim.u.planets[0]), A = x.A;
  let walking = 0, houses = 0;
  const pt = [0, 0, 0];
  for (let t = 0; t < 120; t++) {
    sim.step(5);
    for (const st of x.ps.settlements) {
      const plan = planOf(x, st), f = frameAt(x.p, plan.at), S = standingOf(x, st, plan);
      for (const s of x.ps.members.get(st.id) ?? []) {
        if (!(A.t1[s] > sim.u.tick) || (A.fx[s] === A.tx[s] && A.fy[s] === A.ty[s])) continue;
        A.posAt(s, sim.u.tick, pt);
        const q = toLocal(f, pt, [0, 0]);
        if (Math.hypot(q[0], q[1]) > 90) continue;
        walking++;
        for (let k = 0; k < S.length; k += 4) if (S[k + 2] >= 3 && Math.hypot(S[k] - q[0], S[k + 1] - q[1]) < S[k + 2] * 0.6) { houses++; break; }
      }
    }
  }
  assert.ok(walking > 300, `${walking} seen walking`);
  assert.ok(houses < walking * 0.3, `${houses} of ${walking} inside a house wall on the move (their own door counted)`);
});

test('the table of posts says what the ways themselves say, to the last figure: a world read from a save walks on the same', () => {
  const sim = new Sim({ seed: 7, scenario: 'babel' });
  const p = sim.u.planets[0], x = makeCtx(sim.u, p);
  let steps = 0;
  for (const st of x.ps.settlements) {
    const f = frameAt(p, planOf(x, st).at);
    let r = 7;
    const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    const spot = () => { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 170; return toWorld(f, Math.cos(a) * d, Math.sin(a) * d).map(Math.fround); };
    for (let w = 0; w < 400; w++) {
      let a = spot();
      const g = spot();
      for (let i = 0; i < 40; i++) {
        // (routeStep remembers the walker's last post; townStep is asked afresh each time)
        const quick = [...g], slow = [...g];
        const c = routeStep(x, st, w % 50, w, a, quick), ok = townStep(x, st, a, slow, w);
        steps++;
        assert.equal(c >= 0, ok);
        if (!ok) break;
        assert.deepEqual(quick, slow);
        assert.equal(c, p.cellAt(slow));
        a = quick.map(Math.fround);
      }
    }
  }
  assert.ok(steps > 3000, `${steps}`);
});
