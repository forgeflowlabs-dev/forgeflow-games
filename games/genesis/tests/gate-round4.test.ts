// Stage 1, gate lane, fourth round (2027-01-02): the last free ways to empty a town (a boulder's hole, a pack of wolves, a
// walk to the ice), and words misspelled, denied or asked. New worlds bound by belief.
import test from 'node:test';
import assert from 'node:assert/strict';
import { must, town } from './helpers/god.ts';
import { Sim } from '../src/sim/sim.ts';
import type { Settlement } from '../src/sim/people/state.ts';

type Cmd = Record<string, unknown> & { k: string };
type People = Sim['u']['planets'][0]['people'];
function bound(seed: number): { s: Sim; st: Settlement; ps: People; A: People['agents']; ids: number[]; live: () => number[]; cast: (c: Cmd) => ReturnType<Sim['applyNow']> } {
  const { sim: s, st } = town(seed);
  must(s, { k: 'meta.reach', bound: true });
  const ps = s.u.planets[0].people, A = ps.agents;
  ps.worship[0] = 0;
  const ids = (ps.members.get(st.id) ?? []).map((q) => A.id[q]);
  return { s, st, ps, A, ids, live: () => ids.map((i) => A.slotOf(i)).filter((q) => q >= 0 && A.alive[q] > 0), cast: (c) => s.applyNow(c as never) };
}
type World = ReturnType<typeof bound>;
const at = (w: World, q: number): number[] => { const o = [0, 0, 0]; w.A.posAt(q, w.s.u.tick, o); return [...o]; };
const toll = (w: World): { dead: number; n: number; hit: number } | undefined => Object.values(w.s.u.god.rel?.toll ?? {})[0] as never;
const DAY = (w: World): number => Math.max(60, w.s.u.planets[0].st.dayHours * 60);
const bolts = (w: World): void => { for (let i = 0; i < 200 && (toll(w)?.dead ?? 0) < 10; i++) { const m = w.live(); w.cast({ k: 'miracle.lightning', pos: at(w, m[i % m.length]) }); w.s.step(10); } };
const boulder = (w: World, pos: number[]): void => { w.cast({ k: 'hand.grab', kind: 'rock', pos }); w.cast({ k: 'hand.move', pos, alt: 200 }); w.cast({ k: 'hand.drop' }); w.s.step(6); };

test('round 4: a boulder takes nobody, and digs no hole, in a town that has borne enough, however long after the last blow', () => {
  for (const seed of [12, 23]) {
    const w = bound(seed);
    bolts(w);
    const left = w.live().length;
    assert.equal(toll(w)?.dead, 10);
    // (four quiet days later the toll is still full)
    toll(w)!.hit -= 4 * DAY(w);
    const pits = w.s.u.planets[0].f.surface.slice();
    for (let i = 0; i < 12; i++) { const m = w.live(); if (!m.length) break; boulder(w, at(w, m[(i * 7) % m.length])); }
    assert.ok(w.live().length >= left - 1, `seed ${seed}: twelve boulders left ${w.live().length} of ${left}`);
    let deep = 0; w.s.u.planets[0].f.surface.forEach((h, c) => { deep = Math.max(deep, pits[c] - h); });
    assert.ok(deep < 0.5, `seed ${seed}: a hole ${deep.toFixed(1)} m deep`);
  }
});

test('round 4: every death of a boulder counts, whatever in it deals the death', () => {
  const w = bound(23);
  for (let i = 0; i < 14; i++) { const m = w.live(); if (!m.length) break; boulder(w, at(w, m[(i * 7) % m.length])); }
  const dead = 30 - w.live().length;
  assert.ok(dead >= 1, 'the boulders took nobody at all');
  assert.ok(dead <= 10, `took ${dead} of 30`);
  assert.equal(toll(w)?.dead, dead);
});

test('round 4: a pack of wolves made for nothing is one at a time, and what it kills is the god\'s', () => {
  const w = bound(14), pos = [...w.st.pos];
  const a = w.cast({ k: 'life.spawn-animal', species: 'wolf', pos });
  assert.ok(a.ok && a.created?.length, a.msg);
  w.s.step(130);
  const b = w.cast({ k: 'life.spawn-animal', species: 'wolf', pos });
  assert.ok(b.idle, b.msg);
  assert.equal(b.msg, `The last pack is still near ${w.st.name}. Another comes when it is gone.`);
  // the pack made ravenous in the middle of the town, for three days
  const id = (a.created as { id: number }[])[0].id, hungry = w.ps.herd(id)!;
  for (let h = 0; h < 36; h++) { const m = w.live(); if (!m.length) break; hungry.hunger = 1; hungry.count = Math.max(hungry.count, 12); hungry.cell = w.A.cell[m[h % m.length]]; for (const q of m) w.A.health[q] = Math.min(w.A.health[q], 0.2); w.s.step(60); }
  const left = w.live().length;
  assert.ok(left >= 19, `the pack left ${left} of 30`);
  // wolves for nothing do not come to a town that has borne enough; deer still do
  const v = bound(23); bolts(v);
  const no = v.cast({ k: 'life.spawn-animal', species: 'wolf', pos: [...v.st.pos] });
  assert.equal(no.msg, `The pack keeps away. ${v.st.name} has borne enough for now.`);
  assert.ok(v.cast({ k: 'life.spawn-animal', species: 'deer', pos: [...v.st.pos] }).created?.length);
});

test('round 4: whoever is carried off to the ice comes home when the town has borne enough, and carrying for play harms nobody', () => {
  const carry = (w: World, q: number, pos: number[]) => { w.cast({ k: 'hand.grab', target: { kind: 'agent', id: w.A.id[q] } }); w.cast({ k: 'hand.place', pos }); };
  for (const seed of [23, 35]) {
    const w = bound(seed);
    for (let d = 0; d < 3; d++) { for (const q of w.live()) carry(w, q, [0, 1, 0]); w.s.step(DAY(w)); }
    const left = w.live().length;
    assert.ok(left >= 19, `seed ${seed}: the ice left ${left} of 30`);
  }
  const w = bound(23), q = w.live()[0], p = w.st.pos;
  for (let i = 0; i < 6; i++) carry(w, q, [p[0] + 0.0001 * i, p[1], p[2]]);
  w.s.step(DAY(w));
  assert.equal(w.live().length, 30);
  assert.equal(toll(w)?.dead ?? 0, 0);
});

test('round 4: a denial, a question about the past and a storm outlived are never read as a wish for it', () => {
  const w = bound(5); w.cast({ k: 'meta.reach', bound: false });
  const t = w.st.name;
  for (const say of [`I would hate to see ${t} burn`, `lightning must stay far from ${t}`, 'I changed my mind about the earthquake', `let ${t} outlive every storm`, 'has lightning ever struck this town', `${t} has suffered enough fire`,
    `${t} has had enough lightning`, 'did a volcano ever burn this town', 'I dread another flood', `may ${t} survive the plague`, `${t} endured the storm`]) {
    const r = w.s.parse(say);
    assert.ok(!r.ask && !r.resolved?.length, `"${say}" => ${r.ask ?? r.resolved?.map((c) => c.k)}`);
  }
  for (const [say, k] of [[`burn ${t}`, 'fire'], [`send lightning on ${t}`, 'lightning'], [`flood ${t}`, 'disaster'], [`send a plague on ${t} and let no one escape`, 'settlement.introduce']]) {
    assert.ok(w.s.parse(say).resolved?.[0]?.k.includes(k), `"${say}" is still understood`);
  }
});

test('round 4: a word spelled wrong is read as the one it is near, and always asked first', () => {
  const w = bound(5); w.cast({ k: 'meta.reach', bound: false });
  const t = w.st.name;
  for (const [say, is] of [[`make it rane on ${t}`, `make it rain on ${t}`], [`make it rian on ${t}`, `make it rain on ${t}`], [`send ligthning on ${t}`, `send lightning on ${t}`], ['make a volcanoe near the town', 'make a volcano near the town'],
    [`set fier to ${t}`, `set fire to ${t}`], [`floood ${t}`, `flood ${t}`], ['giv them bred', 'give them bread'], [`plnat trees near ${t}`, `plant trees near ${t}`]]) {
    const r = w.cast({ k: 'freeform', text: say });
    assert.equal(r.ok, false);
    assert.ok(r.ask?.startsWith(`Did you mean "${is}"? `) && r.ask.endsWith('Press Enter again to do it.'), `"${say}" => ${r.ask ?? r.msg}`);
    assert.equal(JSON.stringify(r.resolved?.map((c) => c.k)), JSON.stringify(w.s.parse(is).resolved?.map((c) => c.k)));
  }
  // only what was asked is done; an old "sure" is no answer to a guess
  const say = `make it rane on ${t}`, ask = w.cast({ k: 'freeform', text: say }).ask;
  assert.ok(w.cast({ k: 'freeform', text: say, sure: 'yes' }).ask);
  assert.ok(w.cast({ k: 'freeform', text: say, sure: ask }).ok);
  // a word spelled right, or near nothing, is never taken for another
  for (const q of ['bury the dead', 'harm none of them', 'free them from hunger', 'let no fire touch the town', 'zorb the flimmy bloor', 'can volcanoes appear here']) assert.ok(!w.s.parse(q).ask?.startsWith('Did you mean'), q);
});
