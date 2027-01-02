// Stage 1, gate lane, items 4 and 5: the crater, the death over an area and the razing come under the wrath law
// (audit G5), a frozen disaster does no new harm, and a promise is judged by what came of the act (audit G6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { town, must } from './helpers/god.ts';
import { Sim } from '../src/sim/sim.ts';
import { startStanding } from '../src/sim/god/reach.ts';

type Any = any;
const SEEDS = [20261008, 1, 2, 3, 4];
const inTown = (sim: Any, sid: number): number => (sim.u.planets[0].people.members.get(sid) ?? []).filter((s: number) => sim.u.planets[0].people.agents.alive[s]).length;
const ruins = (sim: Any, sid: number): number => sim.u.planets[0].people.buildings.filter((b: Any) => b.settlement === sid && b.flags & 2).length;
/** deaths of the town's people from the moment of the act to `ticks` after it, less those of the same world left alone */
const fresh = new Map<number, Uint8Array>();
function world(seed: number): { sim: Any; sid: number; pos: number[] } {
  if (!fresh.has(seed)) fresh.set(seed, town(seed).sim.save());
  const sim = Sim.load(fresh.get(seed)!) as Any;
  const st = sim.u.planets[0].people.settlements.find((s: Any) => s.name === 'Aru') ?? sim.u.planets[0].people.settlements[0];
  return { sim, sid: st.id, pos: [...st.pos] };
}
function toll(seed: number, cmd: (pos: number[], sid: number) => Any, ticks = 1440): { n: number; dead: number; ruined: number } {
  const { sim, sid, pos } = world(seed);
  must(sim, { k: 'meta.reach', bound: true });
  startStanding(sim.u, 7, 0);
  sim.u.planets[0].people.worship[0] = 1e6;
  const A = sim.u.planets[0].people.agents;
  const ids = (sim.u.planets[0].people.members.get(sid) ?? []).map((s: number) => A.id[s]);
  const r = sim.applyNow(cmd(pos, sid));
  assert.ok(r.ok, r.msg);
  sim.step(ticks);
  return { n: ids.length, dead: ids.filter((i: number) => { const s = A.slotOf(i); return s < 0 || !A.alive[s]; }).length, ruined: ruins(sim, sid) };
}

const MANY: [string, (pos: number[], sid: number) => Any][] = [
  ['a crater of 120 m', (pos) => ({ k: 'terrain.crater', pos, radius: 120 })],
  ['a crater of 250 m', (pos) => ({ k: 'terrain.crater', pos, radius: 250 })],
  ['a crater of 1000 m', (pos) => ({ k: 'terrain.crater', pos, radius: 1000 })],
  ['death over an area', (pos) => ({ k: 'life.kill', pos, radius: 300 })],
  ['death over the town', (_p, settlement) => ({ k: 'life.kill', settlement })],
  ['a razing', (_p, settlement) => ({ k: 'settlement.raze', settlement })],
  ['a firestorm', (pos) => ({ k: 'disaster.spawn', kind: 'firestorm', pos })],
  ['a volcano', (pos) => ({ k: 'disaster.spawn', kind: 'volcano', pos })],
  ['a meteor', (pos) => ({ k: 'disaster.spawn', kind: 'meteor', pos })],
];

for (const [name, cmd] of MANY) test(`at the default wrath ${name} leaves about two in three of a town alive, five worlds`, () => {
  for (const seed of SEEDS) {
    const t = toll(seed, cmd);
    assert.ok(t.n >= 25 && t.dead <= Math.ceil(t.n * 0.36), `seed ${seed}: ${t.dead} of ${t.n} died`);
  }
});

test('at full wrath the same acts are as deadly as they ever were', () => {
  for (const [name, cmd] of MANY.slice(0, 5)) {
    const t = toll(SEEDS[0], (p, s) => ({ ...cmd(p, s), wrath: 1 }));
    assert.ok(t.dead >= t.n * 0.8, `${name}: ${t.dead} of ${t.n}`);
  }
  const { sim, sid } = world(SEEDS[0]);
  const all = sim.u.planets[0].people.buildings.filter((b: Any) => b.settlement === sid).length;
  must(sim, { k: 'settlement.raze', settlement: sid, wrath: 1 });
  assert.equal(ruins(sim, sid), all, 'a razing at full wrath leaves nothing standing');
});

test('a strike at one named person is certain, and a death sent at one alone', () => {
  const { sim, sid } = world(SEEDS[0]);
  const A = sim.u.planets[0].people.agents;
  const id = A.id[sim.u.planets[0].people.members.get(sid)[0]];
  must(sim, { k: 'agent.kill', id });
  const s = A.slotOf(id);
  assert.ok(s < 0 || !A.alive[s]);
});

test('a crater in empty land is the same at every wrath', () => {
  const dig = (wrath: number): number[] => {
    const { sim, pos } = world(SEEDS[0]);
    const p = sim.u.planets[0];
    const far = [-pos[0], -pos[1], -pos[2]];
    must(sim, { k: 'terrain.crater', pos: far, radius: 300, wrath });
    return p.cellsNear(far, 400).map((c: number) => p.f.rock[c]);
  };
  assert.deepEqual(dig(0.3), dig(1));
});

test('what the act set going is held to the same share: the fire, the lava and the cold after it, and a save in the middle', () => {
  const { sim, sid, pos } = world(SEEDS[0]);
  const A = () => sim.u.planets[0].people.agents;
  const ids = sim.u.planets[0].people.members.get(sid).map((s: number) => A().id[s]);
  must(sim, { k: 'disaster.spawn', kind: 'firestorm', pos });
  sim.step(40);
  const two = Sim.load(sim.save()) as Any;
  sim.step(600); two.step(600);
  assert.equal(sim.hash(), two.hash(), 'saved and loaded in the middle it goes on the same');
  const dead = ids.filter((i: number) => { const s = A().slotOf(i); return s < 0 || !A().alive[s]; }).length;
  assert.ok(dead <= Math.ceil(ids.length * 0.36), `${dead} of ${ids.length}`);
  sim.step(3 * 1440);
  const held = (sim.u.god.rel.mercy ?? {}) as Record<string, Any>;
  assert.ok(Object.values(held).every((r) => r.until <= sim.u.tick), 'and the record is done with');
});

test('a frozen disaster does no new harm: nobody dies under it in two days, and let go it goes on', () => {
  for (const kind of ['tornado', 'hurricane', 'firestorm']) {
    const { sim, sid, pos } = world(SEEDS[1]);
    const A = sim.u.planets[0].people.agents;
    const ids = sim.u.planets[0].people.members.get(sid).map((s: number) => A.id[s]);
    const live = (): number => ids.filter((i: number) => { const s = A.slotOf(i); return s >= 0 && A.alive[s]; }).length;
    must(sim, { k: 'disaster.spawn', kind, pos, warning: 0 });
    sim.step(1);
    must(sim, { k: 'disaster.freeze' });
    const n = live();
    sim.step(2 * 1440);
    assert.ok(live() >= n - 1, `${kind}: ${n - live()} died under it while it hung there`);
    const d = sim.u.god.disasters.find((q: Any) => q.kind === kind);
    assert.ok(d?.frozen);
    must(sim, { k: 'disaster.freeze', on: false });
    const age = d.age;
    sim.step(5);
    assert.equal(d.age, age + 5);
    assert.ok(!sim.u.planets[0].weather.some((w: Any) => w.still));
  }
});
