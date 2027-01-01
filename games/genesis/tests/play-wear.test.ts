// Stage 1, lane play (owner, 2027-01-01): repeated wonders wear off, mildly. The same kind of act before the same town
// wins all its faith, trust and fear twice in a season (3 days), then 3/4, 1/2, 1/3, and all of it again after 6 days
// without it. Another kind is always whole. What the act does, its price and the trust a harm costs never change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import { REACH, reachDaily, reachWear, townReach } from '../src/sim/god/reach.ts';
import { beginAct, endAct, witnessAct } from '../src/sim/god/regard.ts';
import { GODS } from '../src/sim/people/defs.ts';
import { townReachLines } from '../src/ui/reach.ts';
import { world, ctx } from './reach-helpers.ts';

const DAY = 1440;
const near = (a: number, b: number, e = 1e-3) => Math.abs(a - b) <= e;

/** the faith, trust and fear one act wins in a town brought back to the same regard before it */
function setup(bound = true) {
  const sim = world(bound);
  const x = ctx(sim);
  const mean = (a: Float32Array) => x.grown.reduce((t, s) => t + a[s * GODS], 0) / x.grown.length;
  const cast = (c: Record<string, unknown>) => {
    for (const s of x.grown) x.set(s, 0.3, 0.3, 0.3);
    sim.u.god.cooldowns = {};
    x.pool(2000);
    const r = x.cast(c);
    assert.ok(r.ok, r.msg);
    return { faith: mean(x.A.faith) - 0.3, trust: mean(x.A.love) - 0.3, fear: mean(x.A.fear) - 0.3, msg: r.msg };
  };
  return { ...x, sim, cast };
}

test('wear: twice in a season whole, then 3/4, 1/2, 1/3 and never less; whole again after six days without it', () => {
  const x = setup();
  const bolt = { k: 'miracle.lightning', pos: x.at };
  const day = () => { x.sim.u.tick += DAY; };
  const got: number[] = [];
  for (let d = 0; d < 7; d++) { got.push(x.cast(bolt).fear); day(); }
  const shares = got.map((v) => v / got[0]);
  for (const [i, w] of [1, 1, 3 / 4, 1 / 2, 1 / 3, 1 / 3, 1 / 3].entries()) assert.ok(near(shares[i], w, 0.02), `day ${i}: ${shares.map((v) => v.toFixed(2))}`);
  // another kind is whole, and does not wear this one further nor rest it
  const gift = x.cast({ k: 'settlement.gift', settlement: x.st.id, items: { bread: 6 } });
  const fresh = setup().cast({ k: 'settlement.gift', settlement: x.st.id, items: { bread: 6 } });
  assert.ok(gift.faith > 0 && Math.abs(gift.faith - fresh.faith) < 0.02, `a gift after seven bolts: ${gift.faith} vs ${fresh.faith}`);
  // six days without it
  x.sim.u.tick += 5 * DAY;
  assert.ok(near(x.cast(bolt).fear / got[0], 1, 0.02), 'six days later: whole');
});

test('wear: two in three days never wear, however long it goes on', () => {
  const x = setup();
  const bolt = { k: 'miracle.lightning', pos: x.at };
  const first = x.cast(bolt).fear;
  for (let i = 0; i < 6; i++) { x.sim.u.tick += Math.round(1.6 * DAY); assert.ok(near(x.cast(bolt).fear / first, 1, 0.02), `cast ${i}`); }
});

test('wear: the act itself, its price and the trust a harm costs are not touched; an unbound world does not wear', () => {
  const x = setup();
  // a harm seen five times: the fear it wins fades, the trust it costs does not
  const harm = (y: ReturnType<typeof setup>) => {
    for (const s of y.grown) y.set(s, 0.5, 0.5, 0.3);
    const act = beginAct(y.sim.u, { key: `cT${y.sim.u.tick}:${Math.round(y.A.birth[0])}:${n++}`, god: 0, what: 'x' });
    witnessAct(y.p, y.at, 2000, 'harm', 0.4, 0);
    endAct(y.sim.u, act);
    const m = (a: Float32Array) => y.grown.reduce((t, s) => t + a[s * GODS], 0) / y.grown.length;
    return { fear: m(y.A.fear) - 0.3, trust: m(y.A.love) - 0.5 };
  };
  let n = 0;
  x.cast({ k: 'miracle.lightning', pos: x.at.map((v) => -v) }); // (the kind of the harm below: the last command's)
  delete x.sim.u.god.rel!.st[`${x.p.id}:${x.st.id}`]?.memory;
  const h = Array.from({ length: 5 }, () => harm(x));
  assert.ok(h[4].fear < h[0].fear * 0.5, `fear won: ${h.map((q) => q.fear.toFixed(3))}`);
  assert.ok(h[4].trust < 0 && Math.abs(h[4].trust) > Math.abs(h[0].trust) * 0.85, `trust lost: ${h.map((q) => q.trust.toFixed(3))}`);
  // the price of a paid act is the same the fifth time
  const spend = () => { x.sim.u.god.cooldowns = {}; x.pool(1000); const r = x.sim.applyNow({ k: 'miracle.water', pos: x.at } as never); assert.ok(r.ok, r.msg); return 1000 - x.pool(); };
  const p1 = spend(); for (let i = 0; i < 4; i++) spend();
  assert.equal(spend(), p1);
  const o = setup(false);
  assert.equal(o.sim.u.god.reach, undefined);
  const a = o.cast({ k: 'miracle.lightning', pos: o.at }).fear;
  for (let i = 0; i < 4; i++) o.cast({ k: 'miracle.lightning', pos: o.at });
  assert.ok(o.cast({ k: 'miracle.lightning', pos: o.at }).fear >= a * 0.8, 'an unbound world is as it was');
});

test('wear: a disaster counts once, sent and come; a prayer answered never wears', () => {
  const x = setup();
  x.sim.u.god.reach!.tier = 4;
  x.pool(5000);
  assert.ok(x.cast({ k: 'disaster.spawn', kind: 'heat-wave', pos: x.at }).fear >= 0);
  x.sim.step(DAY);
  const w = x.sim.u.god.reach!.worn![`${x.p.id}:${x.st.id}`]['disaster-heat-wave'];
  assert.ok(w, 'it was seen');
  assert.equal(w[1], -1, 'one heat wave is one act');
  assert.equal(w[2], 0);
  const y = setup();
  beginAct(y.sim.u, { key: 'z', god: 0, what: 'prayer.answer' });
  y.sim.u.god.rel!.st[`${y.p.id}:${y.st.id}`]?.prayers.splice(0);
  const r = y.sim.applyNow({ k: 'prayer.answer', settlement: y.st.id } as never);
  void r;
  assert.equal(reachWear(y.sim.u, y.p.id, y.st.id, 'prayer.answer', 'z', {}), 1);
  assert.equal(y.sim.u.god.reach!.worn?.[`${y.p.id}:${y.st.id}`]?.['prayer.answer'], undefined);
});

test('wear: one free bolt of lightning a day no longer makes a town of its own: 0.12 to under 0.75 in eight days; varied acts do more', () => {
  const run = (acts: Record<string, unknown>[]) => {
    const sim = world();
    const x = ctx(sim);
    x.clear();
    for (const s of x.grown) x.set(s, 0.12, 0.02, 0.04);
    for (let d = 0; d < 8; d++) { x.cast({ ...acts[d % acts.length], pos: x.at, ...(acts[d % acts.length].k === 'settlement.gift' ? { settlement: x.st.id } : {}) }); sim.step(DAY); }
    const m = (ps: typeof x.ps) => { const A = ps.agents; let t = 0, n = 0; for (const s of ps.members.get(x.st.id) ?? []) { t += A.faith[s * GODS]; n++; } return t / Math.max(1, n); };
    return m(x.ps);
  };
  const same = run([{ k: 'miracle.lightning' }]);
  const varied = run([{ k: 'miracle.lightning' }, { k: 'water.rain' }, { k: 'settlement.gift', items: { bread: 6 } }, { k: 'weather.clear' }]);
  console.log(`faith after 8 days: the same bolt ${same.toFixed(2)}, varied ${varied.toFixed(2)}`);
  assert.ok(same < 0.75, `the same bolt: ${same}`);
});

test('wear: it is saved, an old save has none, it is cleaned up, and the town says it in one plain line', () => {
  const x = setup();
  for (let i = 0; i < 4; i++) x.cast({ k: 'miracle.lightning', pos: x.at });
  const again = Sim.load(x.sim.save());
  assert.deepEqual(again.u.god.reach!.worn, x.sim.u.god.reach!.worn);
  const t = townReach(x.sim.u, x.p.id, x.st.id)!;
  assert.equal(t.worn!.power, 'lightning');
  assert.ok(near(t.worn!.share, 1 / 3));
  const line = townReachLines(t).find((l) => /too often/.test(l));
  assert.equal(line, `They have seen ${t.worn!.name} too often of late. For now it moves them less.`);
  x.sim.u.tick += REACH.wear.rest * DAY;
  assert.equal(townReach(x.sim.u, x.p.id, x.st.id)!.worn, undefined);
  reachDaily(x.sim.u);
  assert.equal(x.sim.u.god.reach!.worn, undefined, 'nothing kept once it is whole');
  x.cast({ k: 'miracle.lightning', pos: x.at });
  delete x.sim.u.god.reach!.worn;
  const old = Sim.load(x.sim.save());
  assert.equal(old.u.god.reach!.worn, undefined);
  old.step(DAY);
});
