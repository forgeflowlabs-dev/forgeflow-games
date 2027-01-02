// Stage 1, gate lane, item 5 (audit G6): a promise is kept or broken by what the god does, whatever the power is called.
// Four vows by ten harmful acts, each aimed at the promised town in a belief-bound world with everything open: refused
// before the cast, broken by what came of it, or allowed with the reason why. Then the same acts sent knowing.
import { sayTwice } from './helpers/words.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { town } from './helpers/god.ts';
import { Sim } from '../src/sim/sim.ts';
import { startStanding } from '../src/sim/god/reach.ts';

type Any = any;
type Vow = 'no-flood' | 'spare-the-many' | 'gentle' | 'warn-first';
const VOWS: Vow[] = ['no-flood', 'spare-the-many', 'gentle', 'warn-first'];
let bytes: Uint8Array | null = null;

function promised(vow: Vow): { sim: Any; sid: number; pos: number[] } {
  if (!bytes) {
    const t = town() as Any;
    t.sim.applyNow({ k: 'meta.reach', bound: true });
    startStanding(t.sim.u, 7, 0);
    t.sim.u.planets[0].people.worship[0] = 1e6;
    bytes = t.sim.save() as Uint8Array;
  }
  const sim = Sim.load(bytes) as Any;
  const st = sim.u.planets[0].people.settlements[0];
  assert.ok(sim.applyNow({ k: 'covenant.offer', settlement: st.id }).ok);
  const made = sim.applyNow({ k: 'covenant.make', vow });
  assert.ok(made.ok, made.msg);
  sim.step(1);
  return { sim, sid: st.id, pos: [...st.pos] };
}
const cov = (sim: Any): Any => sim.u.god.rel.covenants.at(-1);
const toll = (sim: Any, sid: number, ids: number[]): { dead: number; ruined: number } => {
  const ps = sim.u.planets[0].people;
  return { dead: ids.filter((i) => { const s = ps.agents.slotOf(i); return s < 0 || !ps.agents.alive[s]; }).length, ruined: ps.buildings.filter((b: Any) => b.settlement === sid && b.flags & 2).length };
};

const ACTS: Record<string, (pos: number[], sid: number, sim: Any) => Any> = {
  crater: (pos) => ({ k: 'terrain.crater', pos, radius: 250 }),
  kill: (pos) => ({ k: 'life.kill', pos, radius: 300 }),
  raze: (_p, settlement) => ({ k: 'settlement.raze', settlement }),
  'strike one': (_p, sid, sim) => ({ k: 'agent.kill', id: sim.u.planets[0].people.agents.id[sim.u.planets[0].people.members.get(sid)[0]] }),
  meteor: (pos) => ({ k: 'disaster.spawn', kind: 'meteor', pos, warning: 0 }),
  earthquake: (pos) => ({ k: 'disaster.spawn', kind: 'quake', pos, warning: 0 }),
  lightning: (pos) => ({ k: 'miracle.lightning', pos }),
  fire: (pos) => ({ k: 'fire.ignite', pos, radius: 150 }),
  flood: (pos) => ({ k: 'disaster.spawn', kind: 'flood', pos, warning: 0 }),
  'the sea over them': () => ({ k: 'water.sea-level', delta: 400 }),
};
const WATER = new Set(['flood', 'the sea over them']);
// what each cell must come to. R refused before the cast; "-" allowed, with the reason: it is not what was promised
const WANT: Record<Vow, (act: string) => 'R' | '-'> = {
  'no-flood': (a) => (WATER.has(a) ? 'R' : '-'), // they were promised no water, and this is none
  'spare-the-many': () => '-', // no number is known before; it is judged by the dead, below
  gentle: () => 'R',
  'warn-first': () => 'R',
};

for (const vow of VOWS) test(`${vow}: ten harmful acts on the promised town`, () => {
  for (const [name, act] of Object.entries(ACTS)) {
    const { sim, sid, pos } = promised(vow);
    const ps = sim.u.planets[0].people;
    const ids = ps.members.get(sid).map((s: number) => ps.agents.id[s]);
    const pool = ps.worship[0];
    const at = toll(sim, sid, ids);
    const r = sim.applyNow(act(pos, sid, sim));
    if (WANT[vow](name) === 'R') {
      assert.equal(r.ok, false, `${vow} × ${name} was allowed: ${r.msg}`);
      assert.deepEqual([r.refusal?.kind, r.refusal?.vow], ['covenant', vow], `${name}: ${r.msg}`);
      assert.match(r.msg, /^You promised the people of .* To break your promise, say so/);
      assert.deepEqual(toll(sim, sid, ids), at, `${name}: a refusal harms nobody`);
      assert.equal(ps.worship[0], pool, `${name}: a refusal costs nothing`);
      assert.equal(cov(sim).status, 'kept');
      // the same act, sent knowing: it is done, and the promise is broken, at once and in the Book
      const k = sim.applyNow({ ...act(pos, sid, sim), covenant: 'break' });
      assert.ok(k.ok, `${name}: ${k.msg}`);
      assert.equal(cov(sim).status, 'broken', `${vow} × ${name}: sent knowing, and still called kept`);
      assert.ok(sim.u.chronicle.some((c: Any) => /broke its promise|did not keep it/.test(c.text)), name);
      continue;
    }
    assert.ok(r.ok, `${vow} × ${name}: ${r.msg}`);
    sim.step(400);
    const t = toll(sim, sid, ids);
    const was = cov(sim).status;
    if (vow === 'spare-the-many') assert.equal(was, t.dead > 10 ? 'broken' : 'kept', `${name}: ${t.dead} dead and the promise is ${was}`);
    else assert.equal(was, 'kept', `${vow} × ${name}: no water came, and the promise is ${was}`);
  }
});

test('spare-the-many: crater, death and razing sent with full wrath are counted like any other blow', () => {
  for (const name of ['crater', 'kill']) {
    const { sim, sid, pos } = promised('spare-the-many');
    assert.ok(sim.applyNow({ ...ACTS[name](pos, sid, sim), wrath: 1 }).ok);
    sim.step(60);
    assert.equal(cov(sim).status, 'broken', name);
  }
  const { sim, sid, pos } = promised('spare-the-many');
  assert.ok(sim.applyNow({ ...ACTS.raze(pos, sid, sim), wrath: 1 }).ok);
  sim.step(60);
  assert.equal(cov(sim).status, 'kept', 'a razing that kills nobody keeps the promise to spare the many');
});

test('always gentle is judged by what comes of it: a soft blow that kills nobody keeps it, one death or one fallen house breaks it', () => {
  let kept = 0, broken = 0;
  for (const c of [{ k: 'miracle.lightning', wrath: 0.2 }, { k: 'disaster.spawn', kind: 'quake', wrath: 0.2, warning: 0 }, { k: 'disaster.spawn', kind: 'tornado', wrath: 0.2, warning: 0 }, { k: 'disaster.spawn', kind: 'meteor', wrath: 0.2, warning: 0 }, { k: 'disaster.spawn', kind: 'firestorm', wrath: 0.2, warning: 0 }, { k: 'miracle.fireball', wrath: 0.2 }]) {
    const { sim, sid, pos } = promised('gentle');
    let dead = 0, ruined = 0;
    const r = sim.applyNow({ ...c, pos });
    assert.ok(r.ok, `${c.k} ${(c as Any).kind ?? ''}: ${r.msg}`);
    for (let i = 0; i < 40; i++) {
      sim.step(20);
      // (the act's own tally: what the people's relation with the god is told, god/regard.ts)
      for (const d of sim.u.god.disasters) for (const [k, v] of Object.entries(d.st as Record<string, number>)) { if (k === `D0:${sid}`) dead = Math.max(dead, v); if (k === `R0:${sid}`) ruined = Math.max(ruined, v); }
    }
    if (dead || ruined) { broken++; assert.equal(cov(sim).status, 'broken', `${c.k} ${(c as Any).kind ?? ''}: ${dead} dead, ${ruined} ruined, and the promise is called kept`); }
    else if (cov(sim).status === 'kept') kept++;
  }
  assert.ok(kept + broken >= 1);
});

test('the same acts where no promised town stands break nothing: a crater in empty land, water in the wild, soil laid on a field', () => {
  for (const vow of ['gentle', 'warn-first', 'no-flood'] as Vow[]) {
    const { sim, pos } = promised(vow);
    const far = [-pos[0], -pos[1], -pos[2]];
    for (const c of [{ k: 'terrain.crater', pos: far, radius: 250 }, { k: 'life.kill', pos: far, radius: 200 }, { k: 'water.add', pos: far, radius: 200, depth: 3 }, { k: 'terrain.paint-material', pos, radius: 60, material: 'soil', depth: 0.3 }, { k: 'life.kill', pos, radius: 60, what: 'animals' }, { k: 'water.sea-level', delta: -5 }]) {
      sim.u.god.cooldowns = {}; // (one power after another: not a test of the time between casts)
      const r = sim.applyNow(c);
      assert.ok(r.ok, `${vow}: ${JSON.stringify(c)} ${r.msg}`);
    }
    sim.step(30);
    assert.equal(cov(sim).status, 'kept');
  }
});

test('the blow that led to the promise does not break it: an act already under way when it is given', () => {
  const { sim, sid, pos } = promised('gentle');
  const c = cov(sim);
  const r = sim.applyNow({ k: 'disaster.spawn', kind: 'quake', pos, warning: 0, wrath: 0.2 });
  assert.ok(r.ok, r.msg);
  const d = sim.u.god.disasters.at(-1);
  sim.step(5);
  c.status = 'kept'; c.made = sim.u.tick; // the promise given now, in the middle of it
  const ps = sim.u.planets[0].people;
  ps.agents.health.fill(0.02);
  sim.step(60);
  void d; void sid;
  assert.equal(c.status, 'kept');
});

test('typed words are held to the promise too, and can break it knowing', () => {
  const { sim } = promised('gentle');
  for (const t of ['kill everyone in Aru', 'raze Aru', 'blast a crater on Aru']) {
    const r = sayTwice(sim, t!);
    assert.equal(r.ok, false, `${t}: ${r.msg}`);
    assert.match(r.msg!, /You promised the people of/);
  }
  assert.ok(sayTwice(sim, 'raze Aru, and break my covenant').ok);
  assert.equal(cov(sim).status, 'broken');
});
