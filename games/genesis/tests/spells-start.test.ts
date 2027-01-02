// Stage 1, lane spells, order A (owner 2026-12-22: "change some of our spells on the wheel to be included in starting
// spells"): 21 wheel spells work from the first minute of a new, belief-bound world. Fifteen are free at their own small
// size, over one place, with a rest between casts; six are open at the price they always had. None of the free ones can
// wipe out a town, and none of them can flood the world.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import { REACH } from '../src/sim/god/reach.ts';
import { PowerBook, STARTING } from '../src/ui/powers.ts';
import { distM } from '../src/sim/people/world.ts';
import { world, ctx } from './reach-helpers.ts';

const OLD = ['rain', 'gift', 'heal-person', 'plant', 'extinguish', 'lightning', 'ignite'];
const FREE = ['spring', 'forest', 'animals', 'cure', 'clear-skies', 'weather-thunderstorm', 'weather-hail', 'weather-cold-snap'];
const OPEN: Record<string, [string, number]> = {
  'water-miracle': ['miracle.water', 10], 'fire-miracle': ['miracle.fire', 8], 'wood-miracle': ['miracle.wood', 8],
  'food-miracle': ['miracle.food', 15], 'heal-miracle': ['miracle.heal', 20], 'storm-miracle': ['miracle.storm', 15],
};
type Row = { id: string; tier: number; price: number; free?: boolean; start?: boolean; priceNow?: number; locked?: boolean };
const rows = (sim: Sim) => sim.query('powers') as Row[];
const casts = (at: number[]): Record<string, Record<string, unknown>> => ({
  spring: { k: 'water.spring', pos: at }, forest: { k: 'life.forest', pos: at }, animals: { k: 'life.spawn-animal', species: 'deer', pos: at },
  cure: { k: 'life.cure', pos: at }, 'clear-skies': { k: 'weather.clear', pos: at }, 'weather-thunderstorm': { k: 'weather.paint', kind: 'thunderstorm', pos: at },
  lightning: { k: 'miracle.lightning', pos: at },
  'weather-hail': { k: 'weather.paint', kind: 'hail', pos: at }, 'weather-cold-snap': { k: 'weather.paint', kind: 'cold-snap', pos: at },
});

test('start: 21 starting spells, 15 free and 6 open at the price they always had; the rainbow stays priced', () => {
  const sim = world();
  const list = rows(sim), by = new Map(list.map((p) => [p.id, p]));
  const start = list.filter((p) => p.start).map((p) => p.id).sort();
  assert.deepEqual(start, [...OLD, ...FREE, ...Object.keys(OPEN)].sort());
  for (const id of [...OLD, ...FREE]) { const p = by.get(id)!; assert.ok(p.free && p.price === 0 && p.priceNow === 0 && !p.locked, `${id} is free`); assert.ok(REACH.freeBasics.includes(id as never), `${id} is on the free list`); }
  for (const [id, [, price]] of Object.entries(OPEN)) { const p = by.get(id)!; assert.ok(!p.free && p.tier === 0 && p.priceNow === price && !p.locked, `${id}: open at ${price}`); }
  for (const id of FREE) { const cd = REACH.freeCooldown[id]; assert.ok(cd >= 20 && cd <= 120, `${id} rests ${cd} minutes`); }
  assert.equal(by.get('omen-rainbow')!.price, 5);
  assert.ok(!by.get('omen-rainbow')!.free && !by.get('omen-rainbow')!.start);
});

test('start: the eight new free ones cost nothing at their own size, rest between casts, and act on one place', () => {
  const sim = world();
  const x = ctx(sim);
  x.pool(0);
  for (const [id, c] of Object.entries(casts(x.at))) {
    // (a cure needs someone sick: with nobody to cure it does nothing, and does not rest either)
    if (id === 'cure') x.A.disease[x.grown[0]] = 0;
    if (id === 'clear-skies') { assert.ok(x.cast({ k: 'weather.paint', kind: 'fog', pos: x.at, god: 1 }).ok, 'a sky to clear'); }
    const r = x.cast(c);
    assert.ok(r.ok, `${id}: ${r.msg}`);
    assert.equal(x.pool(), 0, `${id} is free`);
    const again = x.cast(c);
    assert.equal(again.ok, false, `${id} rests`);
    assert.match(String(again.msg), /still gathering strength/);
  }
  // a valley or a town and its fields, never the world: the painted weathers lie within 500 m of where they were cast
  for (const w of x.p.weather) assert.ok(w.radius <= 500, `${w.radius} m`);
});

test('start: bigger than their own size they are priced, and refused when the pool is empty', () => {
  const sim = world();
  const x = ctx(sim);
  x.pool(0);
  const c = casts(x.at);
  const big: [string, Record<string, unknown>][] = [
    ['weather-thunderstorm', { ...c['weather-thunderstorm'], radius: 1500 }], ['weather-thunderstorm', { ...c['weather-thunderstorm'], pinned: true }],
    ['weather-hail', { ...c['weather-hail'], duration: -1 }], ['weather-hail', { ...c['weather-hail'], duration: 7200 }], ['weather-cold-snap', { ...c['weather-cold-snap'], intensity: 3 }],
    ['spring', { ...c.spring, rate: 400 }], ['animals', { ...c.animals, count: 800 }], ['forest', { ...c.forest, radius: 3000 }],
    ['cure', { k: 'life.cure', everywhere: true }], ['clear-skies', { k: 'weather.clear', pos: x.at, everywhere: true }],
  ];
  for (const [id, cmd] of big) {
    const r = x.cast(cmd);
    assert.equal(r.ok, false, `${id} ${JSON.stringify(cmd)}`);
    assert.match(String(r.msg), /at this size needs [\d.]+ worship/, id);
  }
  // the whole world's weather is not lifted by a free clearing of one place
  x.p.st.globalWeather = 'rain';
  x.p.weather.length = 0;
  const r = x.cast(c['clear-skies']);
  assert.equal(r.ok, false);
  assert.equal(x.p.st.globalWeather, 'rain');
});

test('start: the six open sigils work at a small, useful size for the first god, and grow with its standing', () => {
  const run = (tier: number) => {
    const sim = world();
    const x = ctx(sim);
    sim.u.god.reach!.tier = tier;
    x.pool(500);
    const got = (k: string, item: string) => {
      const i = sim.u.content.items.idx(item), b = Number(x.st.store[i] ?? 0);
      const r = x.cast({ k, pos: x.at });
      assert.ok(r.ok, r.msg);
      return Number(x.st.store[i] ?? 0) - b;
    };
    const wood = got('miracle.wood', 'wood'), bread = got('miracle.food', 'bread');
    const r = x.cast({ k: 'miracle.storm', pos: x.at });
    assert.ok(r.ok, r.msg);
    assert.equal(x.pool(), 500 - 8 - 15 - 15);
    return { wood, bread };
  };
  const first = run(0), last = run(4);
  assert.ok(first.wood >= 20 && first.wood <= 60, `${first.wood} logs`);
  assert.ok(first.bread >= 20 && first.bread <= 120, `${first.bread} bread`);
  assert.ok(last.wood > first.wood * 1.5 && last.bread > first.bread * 1.5, 'they grow with the standing');
});

test('start: two days of the free ones cast as often as they can be: the town stands, and the world is not flooded', () => {
  for (const [id, more] of [['weather-hail', {}], ['weather-thunderstorm', {}], ['spring', {}], ['animals', { species: 'wolf' }], ['lightning', { every: 60 }]] as [string, Record<string, unknown>][]) {
    const sim = world(true, 5);
    const x = ctx(sim);
    x.cast({ k: 'set', path: 'disasters.natural', value: 0 });
    x.pool(0);
    // (the people, not the place: a town may move)
    const living = () => x.A.count;
    const before = living(), wet = () => { let n = 0; for (let c = 0; c < x.p.count; c++) if (x.p.f.water[c] > 0.1) n++; return n; };
    const w0 = wet();
    const { every = 120, ...args } = more as { every?: number };
    for (let t = 0; t < 2880; t += every) { x.cast({ ...casts([...x.st.pos])[id], ...args }); sim.step(every); }
    assert.ok(living() >= before * 0.6 && x.st.fallen < 0, `${id}: ${before} before, ${living()} after`);
    assert.ok(wet() - w0 < x.p.count * 0.02, `${id}: ${wet() - w0} more cells under water`);
    if (id === 'spring') assert.ok(x.p.springs.filter((s) => s.god).length <= 12, 'the god keeps a dozen springs at most');
  }
});

test('start: the wheel and the palette list them first in a bound world: the free ones, then the priced, the locked last', () => {
  const sim = world();
  const b = new PowerBook();
  assert.ok(b.setFromSim(sim.query('powers')));
  assert.deepEqual(b.starting(), [], 'an unbound world (or one not asked yet) has no starting set');
  b.reach.setView(sim.query('reach'));
  const s = b.starting();
  assert.equal(s.length, 21);
  assert.ok(s.slice(0, 15).every((p) => p.free) && s.slice(15).every((p) => !p.free && (p.price ?? 0) > 0));
  assert.deepEqual(b.ordered(STARTING).map((p) => p.id), s.map((p) => p.id));
  for (const c of b.categories()) {
    const l = b.ordered(c), first = l.findIndex((p) => p.locked === true);
    if (first >= 0) assert.ok(l.slice(first).every((p) => p.locked === true), `${c}: the locked ones stand last`);
    assert.equal(l.length, b.byCategory.get(c)!.length);
  }
});

test('start: a weather painted with no size in an unbound world keeps the width it always had', () => {
  const sim = world(false);
  const x = ctx(sim);
  assert.ok(x.cast({ k: 'weather.paint', kind: 'hail', pos: x.at }).ok);
  assert.equal(x.p.weather.at(-1)!.radius, 700);
  assert.ok(distM(x.p, x.p.weather.at(-1)!.pos, x.at) < 1);
});
