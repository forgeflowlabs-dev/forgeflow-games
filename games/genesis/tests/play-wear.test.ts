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

/**
 * The faith, trust and fear one act wins in a town brought back to the same regard before it. `see` is the act as the town
 * sees it, always from the same place: the command sent on the far side of the world (it sets what kind of act this is, and
 * nobody sees it), then the sight of it over the whole town.
 */
function setup(bound = true) {
  const sim = world(bound);
  const x = ctx(sim);
  const mean = (a: Float32Array) => x.grown.reduce((t, s) => t + a[s * GODS], 0) / x.grown.length;
  const far = x.at.map((v) => -v);
  let n = 0;
  const see = (c: Record<string, unknown>, kind: 'wonder' | 'help' | 'harm' = 'wonder') => {
    sim.u.god.cooldowns = {};
    x.pool(2000);
    const r = sim.applyNow({ ...c, pos: far } as never);
    assert.ok(r.ok, r.msg);
    for (const s of x.grown) x.set(s, 0.3, 0.3, 0.3);
    const act = beginAct(sim.u, { key: `cT${n++}`, god: 0, what: String(c.k) });
    witnessAct(x.p, x.at, 1e7, kind, 0.4, 0);
    endAct(sim.u, act);
    return { faith: mean(x.A.faith) - 0.3, trust: mean(x.A.love) - 0.3, fear: mean(x.A.fear) - 0.3 };
  };
  return { ...x, sim, see };
}
const BOLT = { k: 'miracle.lightning' }, RAIN = { k: 'water.rain' };

test('wear: twice in a season whole, then 3/4, 1/2, 1/3 and never less; whole again after six days without it', () => {
  const x = setup();
  const got: { faith: number; fear: number; trust: number }[] = [];
  for (let d = 0; d < 7; d++) { got.push(x.see(BOLT)); x.sim.u.tick += DAY; }
  for (const road of ['faith', 'fear'] as const) {
    const shares = got.map((v) => v[road] / got[0][road]);
    for (const [i, w] of [1, 1, 3 / 4, 1 / 2, 1 / 3, 1 / 3, 1 / 3].entries()) assert.ok(near(shares[i], w, 0.03), `${road}: ${shares.map((v) => v.toFixed(2))}`);
  }
  // another kind is whole, and does not wear this one further nor rest it
  const rain = x.see(RAIN), fresh = setup().see(RAIN);
  assert.ok(near(rain.faith, fresh.faith, 0.005), `a rain after seven bolts: ${rain.faith} vs ${fresh.faith}`);
  // six days without it
  x.sim.u.tick += 5 * DAY;
  assert.ok(near(x.see(BOLT).fear / got[0].fear, 1, 0.03), 'six days later: whole');
});

test('wear: two in three days never wear, however long it goes on; many on one day do', () => {
  const x = setup();
  const first = x.see(BOLT).fear;
  for (let i = 0; i < 6; i++) { x.sim.u.tick += Math.round(1.6 * DAY); assert.ok(near(x.see(BOLT).fear / first, 1, 0.03), `cast ${i}`); }
  const y = setup();
  const burst = Array.from({ length: 5 }, () => y.see(BOLT).fear);
  assert.ok(near(burst[4] / burst[0], 1 / 3, 0.03));
});

test('wear: the trust a harm costs, the act and its price are not touched; an unbound world does not wear', () => {
  const x = setup();
  const h = Array.from({ length: 5 }, () => x.see(BOLT, 'harm'));
  assert.ok(h[4].fear < h[0].fear * 0.5, `fear won: ${h.map((q) => q.fear.toFixed(3))}`);
  assert.ok(h[4].trust < 0 && h[4].trust <= h[0].trust * 0.6, `trust lost: ${h.map((q) => q.trust.toFixed(3))}`);
  // the price of a paid act is the same the fifth time
  const spend = () => { x.sim.u.god.cooldowns = {}; x.pool(1000); const r = x.sim.applyNow({ k: 'miracle.water', pos: x.at } as never); assert.ok(r.ok, r.msg); return Math.round((1000 - x.pool()) * 100) / 100; };
  const p1 = spend(); for (let i = 0; i < 4; i++) spend();
  assert.equal(spend(), p1);
  const o = setup(false);
  assert.equal(o.sim.u.god.reach, undefined);
  const a = o.see(BOLT).faith;
  for (let i = 0; i < 4; i++) o.see(BOLT);
  assert.ok(near(o.see(BOLT).faith / a, 1, 0.03), 'an unbound world is as it was');
});

test('wear: a disaster counts once, sent and come; a prayer answered never wears', () => {
  const x = setup();
  x.sim.u.god.reach!.tier = 4;
  x.pool(5000);
  assert.ok(x.cast({ k: 'disaster.spawn', kind: 'heat-wave', pos: x.at }).ok);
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

test('wear: one free bolt of lightning a day wins less than it did in eight days from 0.12; the road by varied acts is as open as before', () => {
  const run = (acts: Record<string, unknown>[], wear = true) => {
    const sim = world();
    const x = ctx(sim);
    x.clear();
    for (const s of x.grown) x.set(s, 0.12, 0.02, 0.04);
    for (let d = 0; d < 8; d++) { if (!wear) delete sim.u.god.reach!.worn; if (sim.u.god.rel) { delete sim.u.god.rel.mercy; delete sim.u.god.rel.toll; delete sim.u.god.rel.favour; } /* (the wear alone is measured: a town that has borne the free toll is moved by no bolt at all, and free acts win out of one small store: god/favour.ts) */ x.cast({ ...acts[d % acts.length], pos: x.at, ...(acts[d % acts.length].k === 'settlement.gift' ? { settlement: x.st.id } : {}) }); sim.step(DAY); }
    const A = x.ps.agents, mem = x.ps.members.get(x.st.id) ?? [];
    const mean = (a: Float32Array) => mem.reduce((t, s) => t + a[s * GODS], 0) / Math.max(1, mem.length);
    return { faith: mean(A.faith), fear: mean(A.fear) };
  };
  const mix = [{ k: 'miracle.lightning' }, { k: 'water.rain' }, { k: 'settlement.gift', items: { bread: 6 } }];
  const same = run([BOLT]), was = run([BOLT], false), varied = run(mix), wasVaried = run(mix, false);
  const say = (q: { faith: number; fear: number }) => `${q.faith.toFixed(2)}/${q.fear.toFixed(2)}`;
  console.log(`faith/fear after 8 days: the same bolt ${say(was)} -> ${say(same)}, varied ${say(wasVaried)} -> ${say(varied)}`);
  assert.ok(same.faith < was.faith - 0.05 && same.fear < was.fear - 0.05, `the same bolt: ${say(was)} -> ${say(same)}`);
  assert.ok(same.faith > 0.5, 'mildly');
  assert.ok(Math.abs(varied.faith - wasVaried.faith) < 0.02, 'two kinds in three days never wear');
});

test('wear: it is saved, an old save has none, it is cleaned up, and the town says it in one plain line', () => {
  const x = setup();
  for (let i = 0; i < 4; i++) x.see(BOLT);
  reachDaily(x.sim.u);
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
  x.see(BOLT);
  delete x.sim.u.god.reach!.worn;
  const old = Sim.load(x.sim.save());
  assert.equal(old.u.god.reach!.worn, undefined);
  old.step(DAY);
});
