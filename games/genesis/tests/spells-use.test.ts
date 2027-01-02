// Stage 1, lane spells, order B (owner 2026-12-22: "all spells should have a use - a positive or a negative consequence if
// possible"). Every real spell of powers.json is cast once over a belief-bound world with two living towns. A day later the
// people must be measurably different from those of the same world where nothing was cast, beyond what chance alone makes of
// it, and the chronicle must hold a line of it. A spell that only moves a number of the land, or only the faith of those who
// saw something happen, fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import { USE } from '../src/sim/god/consequences.ts';
import { bare, NOT_SPELLS, ENDERS, QUIET, base, castOf, ready, control, live, grain, felt, wound } from './helpers/spells.ts';

const DAY = 1440;

test('use: every real spell leaves the people better or worse a day later, and says so', () => {
  const list = Sim.load(base().bytes).u.content.powers.list.filter((p) => !NOT_SPELLS.has(p.id) && !ENDERS.has(p.id));
  assert.ok(list.length > 120, `${list.length} real spells`);
  const bad: string[] = [];
  for (const def of list) {
    const q = control(def.id, [DAY]), s = ready(def.id), at = s.u.chronicle.length;
    const r = s.applyNow(castOf(def, s) as never);
    if (!r.ok) { bad.push(`${def.id}: refused: ${r.msg}`); continue; }
    const f = felt(q.c[0], live(s, DAY), q.n[0]).filter((e) => e.k !== 'faith');
    if (!f.length && !(def.id in QUIET)) bad.push(`${def.id}: nobody is better or worse for it`);
    // (when the whole sky changes everyone stops to stare, and a day's work is lost whatever was cast: that alone is no use)
    else if (def.target === 'planet' && !(def.id in USE) && f.every((e) => (e.k === 'food' || e.k === 'wood') && Math.abs(e.d) < 1 || e.k === 'fear' && Math.abs(e.d) < 0.06)) bad.push(`${def.id}: people only stopped to stare`);
    if (!s.u.chronicle.slice(at).length) bad.push(`${def.id}: the chronicle says nothing`);
  }
  assert.deepEqual(bad, []);
  // the ruler itself: worlds where nothing was cast, with other grains of chance in them, must not pass for changed
  const q = control('rain', [DAY]), fooled = [13, 14, 15, 16, 17, 18].filter((k) => felt(q.c[0], live(grain('rain', k), DAY), q.n[0]).some((e) => e.k !== 'faith'));
  assert.ok(fooled.length <= 1, `${fooled.length} of 6 untouched worlds read as changed`);
  assert.ok(Object.keys(QUIET).length <= 6, 'a handful at most is left quiet, each with its reason');
});

test('use: what a spell gives is given once while it works; it kills nobody; it is kept in the save; nature gives nothing', () => {
  const b = base(), s = Sim.load(b.bytes), p = s.u.planets[0], st = p.people.settlement(b.aru)!, at = [...st.pos];
  const nuts = s.u.content.items.idx('nuts'), n0 = st.store[nuts] ?? 0, pop = p.people.agents.count;
  assert.ok(s.applyNow({ k: 'life.forest', pos: at } as never).ok);
  const n1 = st.store[nuts] ?? 0;
  assert.ok(n1 > n0, 'the forest gives');
  s.u.god.cooldowns = {};
  assert.ok(s.applyNow({ k: 'life.forest', pos: at } as never).ok);
  assert.equal(st.store[nuts], n1, 'and not again while it still works');
  s.u.god.cooldowns = {};
  for (const kind of ['blizzard', 'heatwave', 'acid-rain']) assert.ok(s.applyNow({ k: 'weather.paint', kind, pos: at } as never).ok);
  assert.ok(s.u.god.rel.uses!.length >= 4);
  assert.equal(p.people.agents.count, pop);
  const c = Sim.load(s.save());
  assert.deepEqual(c.u.god.rel.uses, s.u.god.rel.uses);
  // clear skies take away what the sky did
  assert.ok(s.applyNow({ k: 'weather.clear', pos: at } as never).ok);
  assert.ok(!s.u.god.rel.uses!.some((q) => q.s === b.aru && USE[q.id].sky), 'the frost and the heat are over');
  const quiet = Sim.load(b.bytes);
  const had = (quiet.u.god.rel.uses ?? []).length; // (the second people of this world was set down by the god)
  quiet.step(3000);
  assert.ok(had <= 1);
  assert.equal((quiet.u.god.rel.uses ?? []).length, 0, 'what is over is let go, and a world left alone takes on nothing new');
});

test('use: a dearer spell does no less than a cheaper one of its kind', () => {
  const run = (cmd: Record<string, unknown>) => { const s = Sim.load(base().bytes); const at = [...s.u.planets[0].people.settlement(base().aru)!.pos]; const r = s.applyNow({ pos: at, ...cmd } as never); assert.ok(r.ok, r.msg); return live(s, 2 * DAY); };
  const spring = run({ k: 'water.rain' }), sigil = run({ k: 'miracle.water' }), none = live(Sim.load(base().bytes), 2 * DAY);
  assert.ok(sigil.ground >= spring.ground - 0.02, `ground ${sigil.ground} against ${spring.ground}`);
  const forest = run({ k: 'life.forest' }), grove = run({ k: 'miracle.forest' });
  assert.ok(grove.wood + grove.goods > forest.wood + forest.goods, 'The Grove gives more than a forest');
  const acid = run({ k: 'weather.paint', kind: 'acid-rain' }), great = run({ k: 'disaster.spawn', kind: 'acid-rain' });
  assert.ok(none.food - great.food > none.food - acid.food || none.health - great.health > none.health - acid.health, 'the burning rain spoils more than a bitter one');
  const powers = Sim.load(base().bytes).u.content.powers;
  const by = (id: string, hurt = false) => { const s = Sim.load(base().bytes); if (hurt) wound(s); const r = s.applyNow(castOf(powers.find(id)!, s) as never); assert.ok(r.ok, r.msg); return live(s, DAY); };
  const one = by('heal-person', true).trust, rained = by('rain').trust;
  for (const id of ['heal-area', 'heal-miracle', 'bless']) assert.ok(by(id, true).trust > one, `${id} earns more trust than healing one person for nothing`);
  assert.ok(by('water-miracle').trust > rained, 'rain for the thirsty earns more trust than plain rain');
  const wave = by('tsunami-wave'), sea = by('disaster-tsunami');
  assert.ok(sea.food < wave.food, `the great wave spoils more than the small one: ${sea.food} against ${wave.food}`);
});

test('use: a frozen disaster harms nobody, and people come to look', () => {
  const s = Sim.load(base().bytes), p = s.u.planets[0], st = p.people.settlement(base().aru)!;
  assert.ok(s.applyNow({ k: 'disaster.spawn', kind: 'tornado', pos: [...st.pos] } as never).ok);
  const r = s.applyNow({ k: 'disaster.freeze', id: s.u.god.disasters[0].id, on: true } as never);
  assert.ok(r.ok, r.msg);
  const pop = p.people.agents.count;
  assert.ok(s.u.chronicle.some((e) => /come to look/.test(e.text)));
  s.step(DAY);
  assert.ok(p.people.agents.count >= pop);
});

test('use: ground put below the sea is told as what it is, not as a kindness', () => {
  const s = Sim.load(base().bytes), p = s.u.planets[0], st = p.people.settlement(base().aru)!, n = s.u.chronicle.length;
  assert.ok(s.applyNow({ k: 'terrain.smooth', pos: [...st.pos] } as never).ok);
  assert.ok(p.f.surface[st.cell] < p.st.seaLevel, 'the shore town went under');
  const t = s.u.chronicle.slice(n).map((e) => e.text).join(' ');
  assert.match(t, /lower than the sea/);
  assert.doesNotMatch(t, /more home in a day/);
});

test('use: the ruler is not fooled: the same casts with their consequences taken out read as nothing', () => {
  // (a measure that every cast moves, because people look up from their work, would let an empty spell pass: pieces of food
  // in the store was such a one, 0.9 a head for any cast at all)
  // (and curiosity was the next: 0.02 less for any cast. Three empty casts are in the noise now; these are ten others)
  const q = control('rain', [DAY]), fooled: string[] = [];
  bare(() => {
    for (const id of ['paint-soil', 'plant', 'animals', 'breed', 'weather-overcast', 'inspire', 'introduce-idea', 'forbid', 'introduce-animal', 'weather-clear']) {
      const s = ready(id), r = s.applyNow(castOf(s.u.content.powers.find(id)!, s) as never);
      assert.ok(r.ok, r.msg);
      const f = felt(q.c[0], live(s, DAY), q.n[0]).filter((e) => e.k !== 'faith');
      if (f.length) fooled.push(`${id}: ${f[0].k}`);
    }
  });
  assert.deepEqual(fooled, [], 'felt without a consequence');
});
