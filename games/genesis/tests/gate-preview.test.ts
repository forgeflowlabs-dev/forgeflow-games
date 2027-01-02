// Stage 1, gate lane, item 2: the text box says what a sentence costs, or why not, before Enter, in the wheel's own words.
import { sayTwice } from './helpers/words.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actCost, refusalParts, sentenceCost } from '../src/ui/freeform.ts';
import { cardCostText } from '../src/ui/reach.ts';
import { ctx, world } from './reach-helpers.ts';
import { gatePreview } from '../src/sim/god/powers.ts';
import { startStanding } from '../src/sim/god/reach.ts';

type Any = any;

test('a new god: each act of a typed sentence shows its price or its lock, the same words the palette shows, and Enter does that', () => {
  const sim = world(true, 5) as Any;
  sim.step(60);
  const c = ctx(sim);
  c.pool(40);
  const rows = new Map((sim.query('powers', {}) as Any[] | { powers: Any[] } as Any).map?.((p: Any) => [p.id, p]) ?? []);
  let locked = 0, priced = 0, free = 0;
  for (const text of ['strike them with lightning', 'send a meteor', 'make it rain on the village', 'raise a mountain here', 'flood the village', 'heal the sick', 'give them food', 'kill everyone here', 'raze the village', 'plant trees here']) {
    if (text === 'heal the sick') c.A.health[c.grown[0]] = 0.5; // (in a town where all are well it has no price: below)
    const r = sim.parse(text);
    assert.ok(r.ok && r.gate?.length, `${text}: ${r.msg}`);
    for (const g of r.gate) {
      if (!g) { free++; continue; }
      const say = actCost(g);
      const row = rows.get(g.id) as Any;
      assert.ok(row, g.id);
      if (row.locked) { locked++; assert.deepEqual(say, { text: cardCostText(row, row), no: true }, text); continue; }
      if (!row.priceNow) { free++; assert.equal(say?.no ?? false, false, text); continue; }
      priced++;
      assert.equal(say!.no, row.priceNow > 40, text);
    }
    const before = c.pool();
    const open = r.gate.every((g: Any) => !actCost(g)?.no);
    const done = sayTwice(sim, text);
    assert.equal(done.ok, open, `${text}: the preview said ${open ? 'yes' : 'no'}, Enter said ${done.msg}`);
    if (!open) assert.equal(c.pool(), before, 'a refusal costs nothing');
    c.pool(40);
  }
  assert.ok(locked >= 2 && priced + free >= 3, `locked ${locked}, priced ${priced}, free ${free}`);
});

test('several acts: each has its own price, and the whole is added up', () => {
  const sim = world(true, 5) as Any;
  sim.step(60);
  const c = ctx(sim);
  const p = sim.u.planets[0].id;
  void p;
  startStanding(sim.u, 6, 0);
  c.pool(5000);
  const r = sim.parse('send a meteor and raze the village');
  assert.equal(r.gate?.length, 2, r.msg);
  const all = r.gate.reduce((n: number, g: Any) => n + g.priceNow, 0);
  assert.equal(sentenceCost(r.gate), `In all ${Math.round(all * 10) / 10} worship.`);
  assert.equal(sentenceCost(r.gate.slice(0, 1)), null);
  for (const g of r.gate) assert.equal(actCost(g)?.no, false);
});

test('outside a belief-bound world nothing is priced', () => {
  const sim = world(false, 5) as Any;
  const r = sim.parse('send a meteor');
  assert.equal((r.gate ?? []).map(actCost).filter(Boolean).length, 0);
});

test('a question back is shown once, as it was asked; what it offers becomes buttons', () => {
  const sim = world(true, 5) as Any;
  sim.step(60);
  assert.match(refusalParts(sim.parse('help them').msg).lead, /^Help .* how\?$/);
  assert.deepEqual(refusalParts('Which town? Did you mean "make it rain on Aru" or "give Aru food"?'), { lead: 'Which town?', rest: 0 });
  assert.equal(refusalParts('I don\'t know how to do that yet. Did you mean "crater"?').lead, 'I don\'t know how to do that yet.');
  const none = refusalParts(sim.parse('xyzzy plugh').msg);
  assert.equal(none.lead, 'I don\'t know how to do that yet.');
  assert.ok(none.rest < 200);
});

test('an act that would find nothing to act on shows no price beforehand, and Enter takes none', () => {
  const sim = world(true, 5) as Any;
  sim.step(60);
  const c = ctx(sim), p = sim.u.planets[0], N = p.people.agents.needs.length / p.people.agents.health.length;
  const well = () => { for (let s = 0; s < c.A.hi; s++) if (c.A.alive[s]) { c.A.health[s] = 1; c.A.disease[s] = -1; for (let k = 0; k < N; k++) c.A.needs[s * N + k] = 0.9; } for (const h of p.people.herds) { h.hunger = 0; h.sick = -1; } };
  startStanding(sim.u, 6, 0);
  for (const k of [{ k: 'miracle.heal', pos: c.at }, { k: 'life.cull', species: 'deer', pos: c.at, radius: 800 }]) {
    well();
    if (k.k === 'life.cull') { const d = sim.u.content.animals.idx('deer'); p.people.herds = p.people.herds.filter((h: Any) => h.species !== d); }
    c.pool(200);
    const [g] = gatePreview(sim.u, [k as Any]);
    assert.ok(g?.nothing && g.priceNow === 0 && actCost(g) === null, `${k.k}: ${JSON.stringify(g)}`);
    const r = sim.applyNow(k);
    assert.ok(r.idle, r.msg);
    assert.equal(c.pool(), 200);
  }
  c.A.health[c.grown[0]] = 0.4;
  const [g] = gatePreview(sim.u, [{ k: 'miracle.heal', pos: c.at } as Any]);
  assert.ok(!g?.nothing && g!.priceNow > 0 && actCost(g)?.text, 'with someone hurt the price stands');
});
