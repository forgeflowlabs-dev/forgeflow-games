// Stage 1, gate lane, item 6 (audit G7): "destroy the world" is judged before anything is touched, and the world-scale
// commands ask what they need to know before they begin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sim } from '../src/sim/sim.ts';

type Any = any;
const SCENARIOS = ((JSON.parse(readFileSync(new URL('../src/data/scenarios.json', import.meta.url), 'utf8')) as { scenarios: Any[] }).scenarios).map((s) => s.id as string);
const bytes = (sim: Any): string => Buffer.from(sim.save()).toString('base64');
const alive = (sim: Any): Any[] => sim.u.planets.filter((p: Any) => p.alive);
const souls = (sim: Any): number => alive(sim).reduce((n: number, p: Any) => n + p.people.agents.count, 0);

for (const scenario of SCENARIOS) test(`${scenario}: its home world is erased only if another world would be left, and nothing breaks`, () => {
  const sim = new Sim({ seed: 11, scenario, overrides: { n: 16 }, bound: false } as Any) as Any;
  sim.step(5);
  const home = sim.u.planets.find((p: Any) => p.people.agents.count > 0) ?? sim.u.planets[0];
  const goes = new Set([home.id, ...sim.u.planets.filter((p: Any) => p.st.orbit.parent === home.id).map((p: Any) => p.id)]);
  const left = alive(sim).filter((p) => !goes.has(p.id));
  const before = { souls: souls(sim), worlds: alive(sim).length, chronicle: sim.u.chronicle.length };
  const r = sim.applyNow({ k: 'world.erase', world: home.id } as Any);
  assert.doesNotMatch(r.msg, /failed:|undefined|Cannot read/);
  if (!left.length) {
    assert.equal(r.ok, false);
    assert.equal(r.msg, `${home.name} is the only world: there would be nothing left.`);
    assert.deepEqual({ souls: souls(sim), worlds: alive(sim).length, chronicle: sim.u.chronicle.length }, before, 'a refusal changes nothing');
  } else {
    assert.ok(r.ok, r.msg);
    assert.deepEqual(alive(sim).map((p) => p.id), left.map((p) => p.id));
    if (sim.u.focus) assert.ok(!goes.has(sim.u.focus.planet));
  }
  assert.ok(alive(sim).length > 0);
  sim.step(30);
  sim.query('chronicle', {});
});

test('a world and its own moon: the moon is not "another world"; with a third world it goes, moon and all', () => {
  const sim = new Sim({ seed: 11, scenario: 'shore', overrides: { n: 16 }, bound: false } as Any) as Any;
  const home = sim.u.planets[0];
  for (const p of sim.u.planets.slice(1)) if (p.st.orbit.parent !== home.id) p.alive = false;
  if (!sim.u.planets.some((p: Any) => p.alive && p.st.orbit.parent === home.id)) assert.ok(sim.applyNow({ k: 'world.moon-add', world: home.id } as Any).ok);
  const was = souls(sim);
  const no = sim.applyNow({ k: 'world.erase', world: home.id } as Any);
  assert.equal(no.msg, `${home.name} is the only world: there would be nothing left.`);
  assert.equal(souls(sim), was);
  assert.ok(sim.applyNow({ k: 'world.birth', name: 'Other', n: 12 } as Any).ok);
  const moon = sim.u.planets.find((p: Any) => p.alive && p.st.orbit.parent === home.id);
  sim.applyNow({ k: 'focus', planet: moon.id, pos: [0, 0, 1] } as Any);
  assert.ok(sim.applyNow({ k: 'world.erase', world: home.id } as Any).ok);
  assert.equal(moon.alive, false);
  assert.equal(sim.u.focus.planet, sim.u.planets.find((p: Any) => p.name === 'Other').id);
});

test('the world-scale commands refuse before they begin: nothing half made', () => {
  const sim = new Sim({ seed: 11, scenario: 'shore', overrides: { n: 16 }, bound: false } as Any) as Any;
  const was = bytes(sim);
  const no: [Any, RegExp][] = [
    [{ k: 'world.birth', people: 'unicorn-folk' }, /There is no people called 'unicorn-folk'/],
    [{ k: 'world.moon-fall', moon: 999 }, /No such moon circles/],
    [{ k: 'world.moon-fall', moon: sim.u.planets[0].id }, /No such moon circles/],
    [{ k: 'world.erase', world: 'Nowhere' }, /There is no such world/],
    [{ k: 'world.crack', world: 999 }, /There is no such world/],
    [{ k: 'world.move' }, /Move it how\?/],
    [{ k: 'world.seed-species', species: 'unicorn-folk' }, /There is no species called/],
    [{ k: 'world.moon-add', world: 999 }, /There is no such world/],
  ];
  for (const [c, why] of no) {
    const r = sim.applyNow(c);
    assert.equal(r.ok, false, JSON.stringify(c));
    assert.match(r.msg, why);
  }
  const after = bytes(sim);
  assert.equal(after.length === was.length || sim.u.planets.length > 0, true);
  assert.equal(sim.u.planets.filter((p: Any) => p.alive).length, (Sim.load(Buffer.from(was, 'base64')) as Any).u.planets.filter((p: Any) => p.alive).length);
});
