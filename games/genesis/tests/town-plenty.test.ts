// stage 1 TOWN, the hoard: a people keeps what it needs and stops (people/plenty.ts); piers only at real water
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import { makeCtx } from '../src/sim/people/ctx.ts';
import { planConstruction } from '../src/sim/people/settlement.ts';
import { planBuilding, realWater } from '../src/sim/people/buildings.ts';
import { clearAway, keeps, plenty, roomNeeded, storeWanted } from '../src/sim/people/plenty.ts';
import { capacity, storeAdd } from '../src/sim/people/store.ts';
import { waterDepthAt, offsetPoint } from '../src/sim/people/world.ts';

test('two years of a stone-age village: stores follow its people, and nobody heaps up wood for ever', () => {
  const sim = new Sim({ seed: 1, scenario: 'neighbours' });
  sim.applyNow({ k: 'time.scale', tps: 3000 });
  for (let d = 0; d < 24; d++) sim.step(1440);
  const x = makeCtx(sim.u, sim.u.planets[0]);
  for (const st of x.ps.settlements) {
    if (st.fallen >= 0 || st.band) continue;
    const pop = x.ps.members.get(st.id)!.length;
    const stores = x.ps.of(st.id).filter((b) => x.c.buildings.list[b.type].function === 'store' && !(b.flags & 2)).length;
    assert.ok(stores <= 4 + pop * 0.45, `${st.name}: ${stores} stores for ${pop} people (it was about one a head by now)`);
    const wood = x.c.items.idx('wood');
    // (when a house is begun many go for wood at once: what they still carry in, some 250, comes on top; without an end to
    // it, each town had about 890 by now)
    assert.ok(st.store[wood] < keeps(x, wood, pop) * 1.6 + 250, `${st.name}: ${st.store[wood]} wood`);
  }
});

test('an old hoard is taken apart one store at a time, and no new one is dug while there is room', () => {
  const sim = new Sim({ seed: 1, scenario: 'neighbours' });
  const x = makeCtx(sim.u, sim.u.planets[0]), st = x.ps.settlements[0];
  const pit = x.c.buildings.idx('store-pit');
  for (let i = 0; i < 40; i++) planBuilding(x, st, pit, true, x.c.materials.idx('wood'));
  const n = () => x.ps.of(st.id).filter((b) => b.type === pit).length, n0 = n();
  assert.ok(n0 >= 30, `${n0} pits`);
  assert.equal(storeWanted(x, st), false);
  let most = 0;
  for (let d = 0; d < 150; d++) { const a = n(); sim.u.tick += x.day; x.tick = sim.u.tick; clearAway(x, st); most = Math.max(most, a - n()); }
  assert.ok(n() < n0 * 0.6 && most <= 1, `${n0} -> ${n()}, at most ${most} a day`);
  assert.ok(capacity(x, st) >= roomNeeded(x, st), 'and room enough stays');
  const wood = x.c.items.idx('wood'), food = x.info[st.species].foods[0];
  storeAdd(x, st, wood, 5000); storeAdd(x, st, food, 5000);
  assert.ok(plenty(x, st, wood) && !plenty(x, st, food), 'wood can be enough, food is never counted');
  void planConstruction;
});

test('a pier stands over water boats float on', () => {
  let docks = 0;
  for (const seed of [307987276, 3, 20261008]) {
    const sim = new Sim({ seed, scenario: 'babel' });
    const p = sim.u.planets[0], x = makeCtx(sim.u, p), dock = x.c.buildings.idx('dock');
    for (const b of x.ps.buildings) {
      if (b.type !== dock) continue;
      docks++;
      let near = false;
      const g = p.grid;
      for (const c of [b.cell, ...g.nbr.subarray(g.nbrStart[b.cell], g.nbrStart[b.cell + 1])]) near ||= realWater(p, c);
      assert.ok(near, `${seed}: a dock by a brook`);
      assert.ok(waterDepthAt(p, offsetPoint(b.pos, 11, Math.PI / 2 - b.rot, p.st.radius)) > 0.3, `${seed}: its end over water`);
    }
  }
  assert.ok(docks >= 3, `${docks} docks`);
});
