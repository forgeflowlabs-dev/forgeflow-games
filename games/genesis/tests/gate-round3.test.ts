// Stage 1, gate lane, third round (2027-01-02): what free acts may win, and what they may take. New worlds bound by belief.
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

const F = (w: ReturnType<typeof bound>): number => w.s.u.god.reach!.f;
const standing = (w: ReturnType<typeof bound>): number => w.ps.buildings.filter((b) => b.settlement === w.st.id && !(b.flags & 2)).length;
const gift = (w: ReturnType<typeof bound>, bread: number) => w.cast({ k: 'settlement.gift', settlement: w.st.id, items: { bread } });
const won = (seed: number, act: (w: ReturnType<typeof bound>) => void) => { const w = bound(seed), a = heart(w); act(w); const b = heart(w); return { faith: b.faith - a.faith, trust: b.trust - a.trust, fear: b.fear - a.fear }; };

test('round 3: a gift of nothing is refused and wins nobody, one loaf is not twenty', () => {
  for (const seed of [12, 21]) {
    const none = won(seed, (w) => { for (let i = 0; i < 20; i++) { const r = gift(w, i % 2 ? 0 : 0.001); assert.equal(r.ok, false); assert.equal(r.msg, 'A gift is at least one of a thing.'); } });
    assert.deepEqual(none, { faith: 0, trust: 0, fear: 0 });
    const one = won(seed, (w) => gift(w, 1)), twenty = won(seed, (w) => gift(w, 20));
    assert.ok(twenty.trust > 0.1, `twenty loaves are a real gift: ${twenty.trust}`);
    assert.ok(one.trust > 0 && one.trust < twenty.trust / 3, `one loaf ${one.trust.toFixed(3)}, twenty ${twenty.trust.toFixed(3)}`);
  }
});

test('round 3: putting right what the god did itself wins nothing, real help does', () => {
  for (const seed of [12, 21]) {
    const pos = (w: ReturnType<typeof bound>) => [...w.st.pos];
    const clear = bound(seed); clear.cast({ k: 'weather.paint', kind: 'thunderstorm', pos: pos(clear) });
    const a = heart(clear); assert.ok(clear.cast({ k: 'weather.clear', pos: pos(clear) }).ok); const b = heart(clear);
    assert.ok(b.faith - a.faith < 1e-6 && b.trust - a.trust < 1e-6, 'its own storm sent away');
    const hurt = bound(seed), id = hurt.ids[0]; hurt.cast({ k: 'hand.slap', target: { kind: 'agent', id } });
    const c = heart(hurt); assert.ok(hurt.cast({ k: 'agent.heal', id }).ok); const d = heart(hurt);
    assert.ok(d.faith - c.faith < 1e-6 && d.trust - c.trust < 1e-6, 'the one it struck healed');
    const real = won(seed, (w) => { w.A.health[w.live()[0]] = 0.5; assert.ok(w.cast({ k: 'agent.heal', id: w.A.id[w.live()[0]] }).ok); });
    assert.ok(real.trust > 0.1, `one hurt by the world healed: ${real.trust.toFixed(2)}`);
    const speck = won(seed, (w) => w.cast({ k: 'weather.paint', kind: 'hail', pos: pos(w), radius: 10, duration: 1, intensity: 0.05 }));
    assert.ok(speck.faith < 0.01, `a speck of hail is no wonder: ${speck.faith.toFixed(3)}`);
  }
});

test('round 3: free acts alone do not win a town in hours, whatever kind they are of', () => {
  const strokes = bound(21);
  for (let h = 0; h < 24; h++) { for (const q of strokes.live()) strokes.cast({ k: 'hand.stroke', target: { kind: 'agent', id: strokes.A.id[q] } }); strokes.s.step(61); }
  const s = heart(strokes);
  assert.ok(s.trust > 0.2 && s.trust < 0.5 && F(strokes) < 15, `a day of strokes: trust ${s.trust.toFixed(2)}, following ${F(strokes)}`);
  const all = bound(12), pos = [...all.st.pos];
  for (const c of [{ k: 'settlement.gift', settlement: all.st.id, items: { bread: 1 } }, { k: 'weather.paint', kind: 'hail', pos, radius: 10, duration: 1, intensity: 0.05 }, { k: 'weather.clear', pos }, { k: 'weather.paint', kind: 'storm', pos }, { k: 'weather.clear', pos },
    { k: 'life.plant', species: 'berry-bush', pos, radius: 1, density: 0.01 }, { k: 'life.spawn-animal', species: 'deer', pos, count: 1 }, { k: 'hand.slap', target: { kind: 'agent', id: all.ids[0] } }, { k: 'agent.heal', id: all.ids[0] }] as Cmd[]) all.cast(c);
  all.s.step(1440);
  const t = heart(all);
  assert.ok(t.faith < 0.35 && t.trust < 0.4 && F(all) < 15, `one round of small things: faith ${t.faith.toFixed(2)}, trust ${t.trust.toFixed(2)}, following ${F(all)}`);
});

test('round 3: nobody is kept from starving by a free bolt an hour', () => {
  const w = bound(12);
  for (let h = 0; h < 230; h++) {
    w.st.store.fill(0);
    for (const q of w.live()) w.A.needs[q * 12] = 0;
    const al = w.live(); if (al.length) w.cast({ k: 'miracle.lightning', pos: at(w, al[(h * 7) % al.length]) });
    w.s.step(60);
  }
  assert.ok(w.live().length <= 4, `${w.live().length} alive after ten days without food`);
});

test('round 3: siege after siege leaves at least half the town, and its roofs stand', () => {
  for (const seed of [12, 33]) {
    const w = bound(seed), people: number[] = [], roofs = standing(w);
    for (let d = 0; d < 30; d++) {
      // (half a day of everything free, three days of rest)
      if (d % 4 === 0) for (let h = 0; h < 12; h++) { const al = w.live(), pos = at(w, al[(h * 7) % al.length]); w.cast({ k: 'miracle.lightning', pos }); w.cast({ k: 'fire.ignite', pos }); w.cast({ k: 'hand.slap', target: { kind: 'agent', id: w.A.id[al[(h * 5) % al.length]] } }); w.s.step(60); }
      else w.s.step(720);
      w.s.step(720);
      if (d % 4 === 0) people.push(w.live().length);
    }
    assert.ok(people[0] < 30, 'the blows are real');
    assert.ok(w.live().length >= 15, `seed ${seed}: ${people.join(', ')} of 30`);
    assert.ok(standing(w) >= roofs * 0.6, `seed ${seed}: ${standing(w)} of ${roofs} roofs`);
  }
});

test('round 3: boulders of the Hand: one an hour, and a third of the roofs at most', () => {
  for (const mass of [1500, 2e6]) {
    const w = bound(21), roofs = standing(w);
    let n = 0, said = '';
    for (let i = 0; i < 24 * 6; i++) {
      const b = w.ps.buildings.filter((q) => q.settlement === w.st.id && !(q.flags & 2)), r = w.cast({ k: 'hand.grab', kind: 'rock', mass, pos: [...w.st.pos] });
      if (r.ok) { n++; w.cast({ k: 'hand.move', pos: [...b[i % b.length].pos], alt: 300 }); w.cast({ k: 'hand.drop' }); } else said = r.msg ?? '';
      w.s.step(10);
    }
    assert.ok(n >= 20 && n <= 25, `${n} boulders in a day`);
    assert.match(said, /^The ground still shakes from the last boulder\. Tear out another in \d+ minutes?\.$/);
    assert.ok(standing(w) >= Math.ceil((roofs * 2) / 3), `${mass} kg: ${standing(w)} of ${roofs} roofs stand`);
    assert.ok(w.live().length >= 18, `${w.live().length} of 30 live`);
  }
  // a house carried off is counted too, and given back when it is set down whole
  const v = bound(21), pos = [...v.st.pos];
  let lifted = 0, no = '';
  for (let i = 0; i < 40; i++) { const r = v.cast({ k: 'hand.grab', kind: 'building', pos, radius: 500 }); if (!r.ok) { no = r.msg ?? ''; break; } lifted++; v.cast({ k: 'hand.throw', vel: [9000, 9000, 9000] }); v.s.step(35); }
  assert.ok(lifted > 0 && lifted <= 8, `${lifted} houses thrown away`);
  assert.match(no, /^The walls hold fast\. .+ has borne enough for now\.$/);
});

test('round 3: the free toll and the store of free favour are saved, and an old save has neither', () => {
  const w = bound(3); for (let h = 0; h < 6; h++) { w.cast({ k: 'miracle.lightning', pos: at(w, w.live()[h]) }); gift(w, 5); w.s.step(60); }
  assert.ok(Object.keys(w.s.u.god.rel!.toll ?? {}).length && Object.keys(w.s.u.god.rel!.favour?.towns ?? {}).length);
  const b = Sim.load(w.s.save());
  assert.equal(b.hash(), w.s.hash());
  w.s.step(300); b.step(300);
  w.cast({ k: 'miracle.lightning', pos: [...w.st.pos] }); b.applyNow({ k: 'miracle.lightning', pos: [...w.st.pos] } as never);
  assert.equal(b.hash(), w.s.hash());
  const old = bound(3); delete old.s.u.god.rel!.toll; delete old.s.u.god.rel!.favour;
  const o = Sim.load(old.s.save()); o.step(60); assert.ok(o.applyNow({ k: 'miracle.lightning', pos: [...old.st.pos] } as never).ok);
});
