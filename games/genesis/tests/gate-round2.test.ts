// Stage 1, gate lane, second round (2027-01-02): the faults the review of the rules found. Every case runs on a new world
// bound by belief, with what the player can do from the first minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import { must, town } from './helpers/god.ts';
import { Sim } from '../src/sim/sim.ts';
import type { Settlement } from '../src/sim/people/state.ts';

type Cmd = Record<string, unknown> & { k: string };
function bound(seed?: number, pool = 0): { s: Sim; st: Settlement; ps: Sim['u']['planets'][0]['people']; A: Sim['u']['planets'][0]['people']['agents']; ids: number[]; live: () => number[]; cast: (c: Cmd) => ReturnType<Sim['applyNow']> } {
  const { sim: s, st } = town(seed);
  must(s, { k: 'meta.reach', bound: true });
  const ps = s.u.planets[0].people, A = ps.agents;
  ps.worship[0] = pool;
  const ids = (ps.members.get(st.id) ?? []).map((q) => A.id[q]);
  const live = () => ids.map((i) => A.slotOf(i)).filter((q) => q >= 0 && A.alive[q] > 0);
  return { s, st, ps, A, ids, live, cast: (c) => s.applyNow(c as never) };
}
const heart = (w: ReturnType<typeof bound>) => { let f = 0, t = 0, r = 0; for (const q of w.live()) { f += w.A.faith[q * 4]; t += w.A.love[q * 4]; r += w.A.fear[q * 4]; } const n = w.live().length; return { faith: f / n, trust: t / n, fear: r / n }; };
const at = (w: ReturnType<typeof bound>, q: number) => { const o = [0, 0, 0]; w.A.posAt(q, w.s.u.tick, o); return o; };
const well = (w: ReturnType<typeof bound>) => { for (const q of w.live()) { w.A.health[q] = 1; w.A.disease[q] = -1; for (let n = 0; n < 12; n++) w.A.needs[q * 12 + n] = 0.9; } };

test('round 2: a cast that changes nothing says so, costs nothing and wins nobody', () => {
  const w = bound(undefined, 100), pos = [...w.st.pos];
  well(w);
  const id = w.ids[0], before = heart(w), deeds = JSON.stringify(w.s.u.god.reach!.worn ?? {});
  for (const [c, say] of [
    [{ k: 'life.cure', settlement: w.st.id }, 'There is nobody sick here.'],
    [{ k: 'life.cure', settlement: w.st.id, disease: 'wasting-cough' }, 'Nobody here has the wasting cough.'],
    [{ k: 'fire.extinguish', pos }, 'There is no fire there.'],
    [{ k: 'weather.clear', pos }, null],
    [{ k: 'agent.heal', id }, null],
    [{ k: 'life.breed', species: 'crocodile', pos, radius: 300 }, null],
    [{ k: 'life.cull', species: 'crocodile', pos, radius: 300 }, null],
    [{ k: 'miracle.heal', pos }, 'Everyone here is well already.'],
  ] as [Cmd, string | null][]) {
    const r = w.cast(c);
    assert.ok(r.ok || /reach|needs/.test(r.msg ?? '') === false, `${c.k}: ${r.msg}`);
    assert.equal(r.idle, true, `${c.k} knows that it did nothing: ${r.msg}`);
    if (say) assert.equal(r.msg, say);
  }
  const after = heart(w);
  assert.deepEqual(after, before, 'no faith, trust or fear');
  assert.equal(w.ps.worship[0], 100, 'no worship spent');
  assert.equal(JSON.stringify(w.s.u.god.reach!.worn ?? {}), deeds, 'nothing to talk of');
  assert.equal(w.s.u.god.reach!.seen?.[`0:${w.st.id}`], undefined, 'the town has not seen the god');
  // and a cure that cures is still a cure
  const q = w.live()[0];
  w.A.disease[q] = 0;
  const r = w.cast({ k: 'life.cure', settlement: w.st.id });
  assert.ok(r.ok && !r.idle, r.msg);
  assert.ok(heart(w).trust > before.trust, 'help is help');
});

test('round 2: another act does not begin the toll again, and what comes after the blows counts', () => {
  // (a free stroke an hour at someone, and a small crater near the town every six)
  for (const seed of [1, 2]) {
    const w = bound(seed, 200), p = w.s.u.planets[0];
    for (let h = 0; h < 24; h++) {
      const al = w.live();
      w.cast({ k: 'miracle.lightning', pos: at(w, al[(h * 7) % al.length]) });
      if (h % 6 === 5) { const a = w.st.pos, l = Math.hypot(a[0], a[2]), d = 300 / p.st.radius; w.cast({ k: 'terrain.crater', radius: 10, pos: [a[0] * Math.cos(d) + (a[2] / l) * Math.sin(d), a[1] * Math.cos(d), a[2] * Math.cos(d) - (a[0] / l) * Math.sin(d)] }); }
      w.s.step(60);
    }
    assert.ok(w.live().length >= 18, `seed ${seed}: ${w.live().length} of 30`);
  }
});

test('round 2: free lightning sent at people, every hour: most of the town lives, and a spent toll wins no more fear', () => {
  for (const seed of [1, 2, 3, 7, 20261008]) {
    const w = bound(seed), out: number[] = [];
    for (let h = 0; h < 144; h++) {
      const al = w.live();
      const r = w.cast({ k: 'miracle.lightning', pos: at(w, al[(h * 7) % al.length]) });
      if (r.idle && h % 24 === 0) { const f = heart(w); w.cast({ k: 'miracle.lightning', pos: at(w, al[0]) }); assert.deepEqual(heart(w), f); }
      w.s.step(60);
      if (h === 47 || h === 143) out.push(w.live().length);
    }
    assert.ok(out[0] >= 18 && out[1] >= 18, `seed ${seed}: ${out.join(' then ')} of 30 after two and six days`);
  }
});

test('round 2: the Hand stays free, once an hour a person; its blows belong to the free toll', () => {
  const w = bound();
  const t0 = heart(w).trust;
  for (const id of w.ids) for (let i = 0; i < 4; i++) { const r = w.cast({ k: 'hand.stroke', target: { kind: 'agent', id } }); assert.ok(r.ok, r.msg); assert.equal(!!r.idle, i > 0, r.msg); }
  const won = heart(w).trust - t0;
  assert.ok(won > 0.1 && won < 0.4, `a round of comfort wins ${won.toFixed(2)} trust`);
  for (const seed of [1, 7]) {
    const v = bound(seed);
    for (let i = 0; i < 4; i++) for (const id of v.ids) v.cast({ k: 'hand.slap', target: { kind: 'agent', id } });
    assert.ok(v.live().length === 30, `four blows in a breath are one: ${v.live().length}`);
    for (let h = 0; h < 120; h++) { v.s.step(60); for (const q of v.live()) v.cast({ k: 'hand.slap', target: { kind: 'agent', id: v.A.id[q] } }); }
    assert.ok(v.live().length >= 18, `seed ${seed}: a blow an hour on everyone for five days: ${v.live().length} of 30`);
  }
});

test('round 2: people dropped from the sky belong to the free toll, and none is lost for good beyond it', () => {
  const w = bound(2);
  for (let i = 0; i < 30; i++) {
    const q = w.live()[i % w.live().length], id = w.A.id[q];
    must(w.s, { k: 'hand.grab', target: { kind: 'agent', id } });
    must(w.s, { k: 'hand.move', pos: [...w.st.pos], alt: 400 });
    must(w.s, { k: 'hand.drop' });
    w.s.step(5);
  }
  w.s.step(1440);
  assert.ok(w.live().length >= 18 && w.live().length < 30, `${w.live().length} of 30`);
});

test('round 2: things made in the Hand cost what they cost as a gift', () => {
  const w = bound(undefined, 10);
  const r = w.cast({ k: 'hand.grab', item: 'bread', qty: 1000 });
  assert.ok(!r.ok && /150 worship/.test(r.msg ?? ''), r.msg);
  w.ps.worship[0] = 200;
  must(w.s, { k: 'hand.grab', item: 'bread', qty: 1000 });
  assert.equal(w.ps.worship[0], 50);
  must(w.s, { k: 'hand.place', pos: [...w.st.pos] });
  // a handful is free, and rests as the gift does
  w.s.step(121);
  const pool = w.ps.worship[0];
  must(w.s, { k: 'hand.grab', item: 'bread', qty: 20 });
  assert.equal(w.ps.worship[0], pool);
  must(w.s, { k: 'hand.place', pos: [...w.st.pos] });
  assert.ok(!w.cast({ k: 'hand.grab', item: 'bread', qty: 20 }).ok);
});

test('round 2: one default volcano takes a third at most in six days, thirst and hunger counted, also of a town that had to move', () => {
  for (const seed of [20261008, 2, 4, 7, 8]) {
    const w = bound(seed, 1e5);
    w.s.u.god.reach!.tier = 4;
    must(w.s, { k: 'disaster.spawn', kind: 'volcano', pos: [...w.st.pos] });
    const n: number[] = [];
    for (let d = 1; d <= 6; d++) { w.s.step(1440); if (d % 3 === 0) n.push(30 - w.live().length); }
    // (one more may die of what people die of anyway)
    assert.ok(n[0] <= 11 && n[1] <= 11, `seed ${seed}: ${n.join(' then ')} dead of 30 after three and six days`);
  }
});

test('round 2: foretold and done in one breath, again and again, is believed once a day', () => {
  const w = bound(undefined, 1e5);
  w.s.u.god.reach!.tier = 4;
  let called = -1;
  for (const i of w.ids) if (w.cast({ k: 'prophet.call', agent: i }).ok) { called = i; break; }
  assert.ok(called >= 0, 'a prophet is called');
  const once = (): void => { must(w.s, { k: 'prophet.foretell', agent: called, what: 'rain' }); w.s.step(1); for (const k of Object.keys(w.s.u.god.cooldowns)) delete w.s.u.god.cooldowns[k]; must(w.s, { k: 'water.rain', pos: [...w.st.pos] }); w.s.step(1); };
  once();
  const t1 = heart(w).trust;
  for (let i = 0; i < 6; i++) once();
  assert.ok(heart(w).trust - t1 < 0.3, `seven in a quarter of an hour: ${t1.toFixed(2)} then ${heart(w).trust.toFixed(2)}`);
});

test('round 2: words that deny, warn, calm, hold back or hide from a harm never bring it', () => {
  const { sim } = town();
  must(sim, { k: 'meta.reach', bound: true });
  sim.u.planets[0].people.worship[0] = 1000;
  const bad = /^(disaster\.|fire\.(ignite|firestorm)|water\.(flood|tsunami|add|sea-level)|weather\.paint|weather\.global|miracle\.(fire|fireball|lightning|storm|meteor)|life\.(curse|kill)|agent\.kill|terrain\.paint-material)/;
  for (const words of ['warn them about the flood', 'warn them about the volcano', 'let no plague come near them', 'I will not flood you', 'flood nothing', 'let no flood reach them', 'hold back the flood', 'keep the flood from the town', 'no volcano',
    'turn off the volcano', 'calm the volcano', 'quiet the earthquake', 'burn nobody', 'burn no houses', 'burn nothing and hurt no one', 'strike no one with lightning', 'without lightning', 'send no storm', 'hide them from the storm',
    'turn the storm away from the town', 'let no fire touch the town', 'make the fire smaller', 'cool the lava', 'flood them with joy', 'let love burn in their hearts', 'melt the ice', 'curse the thieves', 'tell them a flood is coming', 'raise a storm out of the sea']) {
    const r = sim.parse(words);
    assert.ok(!r.ok || !(r.resolved ?? []).some((c) => bad.test(c.k)), `"${words}" -> ${(r.resolved ?? []).map((c) => c.k).join(', ')}`);
    if (!r.ok) assert.ok((r.msg ?? '').length > 10, `"${words}" is answered`);
  }
  // and a harm that is meant is still one
  for (const [words, k] of [['burn the houses of Aru', 'fire.ignite'], ['strike Aru with lightning without warning', 'miracle.lightning'], ['flood Aru', 'disaster.spawn'], ['send a storm to Aru', 'weather.paint'], ['curse Aru', 'life.curse'], ['burn Aru and show no mercy', 'fire.ignite']]) {
    const r = sim.parse(words);
    assert.ok((r.resolved ?? []).some((c) => c.k === k), `"${words}" -> ${r.msg} ${(r.resolved ?? []).map((c) => c.k).join(', ')}`);
  }
});

test('round 2: the made thing lies in the store of the nearest people', () => {
  const w = bound(undefined, 1e5);
  w.s.u.god.reach!.tier = 4;
  const r = must(w.s, { k: 'content.item', name: 'starwood' });
  assert.match(r.msg ?? '', /The first of it lies in the store of Aru/);
  assert.ok(w.st.store[w.s.u.content.items.idx('starwood')] >= 1);
});

test('round 2: saved and loaded in the middle, the Hand\'s rest and the toll go on the same', () => {
  const w = bound(7, 1e5);
  w.s.u.god.reach!.tier = 4;
  must(w.s, { k: 'disaster.spawn', kind: 'volcano', pos: [...w.st.pos] });
  w.s.step(1440);
  for (const q of w.live().slice(0, 5)) w.cast({ k: 'hand.slap', target: { kind: 'agent', id: w.A.id[q] } });
  const b = Sim.load(w.s.save());
  const id = w.A.id[w.live()[0]];
  for (const s of [w.s, b]) { assert.equal(s.applyNow({ k: 'hand.slap', target: { kind: 'agent', id } } as never).idle, true, 'the rest is kept'); s.step(1440); }
  assert.deepEqual(b.u.god.rel!.mercy, w.s.u.god.rel!.mercy);
  assert.deepEqual(b.u.god.rel!.touched, w.s.u.god.rel!.touched);
});
