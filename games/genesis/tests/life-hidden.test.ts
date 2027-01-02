// Stage 1, lane life: what the sim lives through is there to be seen. A battle takes its time and can be saved in the
// middle; the dead lie until they are buried in the town's ground; prayer happens out in the open, each on their own
// spot; neighbours can reach each other; a kindness is answered. In a belief-bound world, as a new game is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Sim } from '../src/sim/sim.ts';
import type { Command } from '../src/sim/types.ts';
import { AnimState } from '../src/sim/types.ts';
import { DEATH, TASK } from '../src/sim/people/defs.ts';
import { distM } from '../src/sim/people/world.ts';
import { declareWar, resolveArrival } from '../src/sim/people/war.ts';
import { LAND_REACH, newMission, volunteers } from '../src/sim/people/missions.ts';
import { bestSiteOnPlanet } from '../src/sim/people/spawn.ts';
import { onLightning } from '../src/sim/people/people.ts';
import { die } from '../src/sim/people/lifecycle.ts';
import { circleSpot } from '../src/sim/people/places.ts';
import { workAnim } from '../src/sim/people/tasks.ts';
import { MOVES, MOVE_DATA, MOVE_FRAMES } from '../src/render/gen/moves.ts';
import { ctx, must } from './helpers/peoples.ts';

const light = (sim: Sim): void => {
  const p = sim.u.planets[0], st = p.people.settlements[0];
  for (let k = 0; k < 60; k++) { const d = sim.u.sun(p, sim.u.tick).dir; if (st.pos[0] * d[0] + st.pos[1] * d[1] + st.pos[2] * d[2] > 0.55) return; sim.step(30); }
};
/** two bronze towns in reach of each other, in a bound world */
function pair(): Sim {
  const sim = new Sim({ seed: 3, scenario: 'sandbox', overrides: { vegetation: 1 } });
  must(sim, { k: 'set', path: 'disasters.natural', value: 0 } as Command);
  const p = sim.u.planets[0], x = ctx(sim), P = p.grid.pos, c0 = bestSiteOnPlanet(x, 0, 1000), at = (c: number): number[] => [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]];
  const put = (pos: number[]) => sim.applyNow({ k: 'life.spawn-people', species: 'plains-folk', count: 50, era: 'bronze', settled: true, pos } as unknown as Command);
  assert.ok(put(at(c0)).ok);
  for (let k = 0; k < p.count; k++) { const d = distM(p, at(k), at(c0)); if (d > 700 && d < 900 && p.f.water[k] < 0.02 && !p.s.ocean[k] && p.f.soil[k] > 0.2 && put(at(k)).ok) break; }
  assert.equal(p.people.settlements.length, 2);
  // (bound, as a new game is: after the founding, which a bound world would not grant)
  must(sim, { k: 'meta.reach', bound: true } as unknown as Command);
  sim.step(300); light(sim);
  return sim;
}
function battle(sim: Sim, n: number) {
  const x = ctx(sim), ps = x.ps, A = x.A, [f, t] = ps.settlements;
  for (const b of ps.of(t.id)) if (['wall', 'tower'].includes(x.c.buildings.list[b.type].function)) b.flags |= 2;
  declareWar(x, f.id, t.id, 'land');
  const m = newMission(x, 'war', f, t, volunteers(x, f, n, true))!;
  for (const id of m.members) { const s = A.slotOf(id), v = [0, 1, 2].map((i) => t.pos[i] + (f.pos[i] - t.pos[i]) * 0.09), l = Math.hypot(v[0], v[1], v[2]); A.place(s, v[0] / l, v[1] / l, v[2] / l, x.tick); A.cell[s] = x.p.cellAt([v[0] / l, v[1] / l, v[2] / l]); ps.buckets.move(s, A.cell[s]); A.inside[s] = -1; }
  m.phase = 2; m.tPhase = x.tick;
  resolveArrival(x, m, f, t);
  return { m, t };
}

test('a battle lasts 40-120 minutes: both lines fight, the town does not go on crafting, the dead fall one by one', () => {
  const sim = pair(), A = sim.u.planets[0].people.agents, { m, t } = battle(sim, 14);
  const t0 = sim.u.tick, falls = new Set<number>();
  let posed = 0, crafting = 0, townMin = 0, ended = -1, begun = false;
  const e0 = sim.u.emit.bind(sim.u);
  sim.u.emit = ((e: Parameters<typeof e0>[0]) => { if (e.t === 'death' && e.data?.cause === 'war') falls.add(sim.u.tick); if (e.t === 'battle.begin') begun = true; e0(e); }) as typeof e0;
  sim.step(1);
  while (m.fight && sim.u.tick - t0 < 300) {
    sim.step(1);
    for (let s = 0; s < A.hi; s++) if (A.alive[s] && A.anim[s] === AnimState.fight) posed++;
    for (const s of sim.u.planets[0].people.members.get(t.id) ?? []) { townMin++; if ([TASK.craft, TASK.farm, TASK.build, TASK.cook].includes(A.task[s] as never)) crafting++; }
  }
  ended = sim.u.tick - t0;
  assert.ok(ended >= 40 && ended <= 120, `lasted ${ended} min`);
  assert.ok(posed > 300, `person-minutes of fighting ${posed}`);
  assert.ok(falls.size >= 4, `the dead fell in ${falls.size} different minutes`);
  assert.ok(crafting / townMin < 0.1, `of the town's minutes ${(100 * crafting / townMin).toFixed(0)} % at the workbench`);
  void begun;
});

test('a game saved in the middle of a battle goes on with the same battle', () => {
  const sim = pair(); battle(sim, 14); sim.step(35);
  assert.ok(sim.u.planets[0].people.missions.some((m) => m.fight), 'the fight is on');
  const twin = Sim.load(sim.save());
  sim.step(150); twin.step(150);
  assert.equal(twin.hash(), sim.hash());
});

test('a world saved in the middle of prayer, of a burial or of a battle goes on as if it had not been', () => {
  const go = (sim: Sim, what: string): void => {
    const twin = Sim.load(sim.save());
    for (let k = 0; k < 8; k++) { sim.step(60); twin.step(60); assert.equal(twin.hash(), sim.hash(), `${what}: the same after ${(k + 1) * 60} minutes`); }
  };
  const until = (sim: Sim, what: string, is: () => boolean): void => { for (let k = 0; k < 2880 && !is(); k++) sim.step(1); assert.ok(is(), what); };
  { // (under a storm: lightning is where a loaded world went its own way)
    const sim = pair(), ps = ctx(sim).ps, A = ps.agents;
    must(sim, { k: 'meta.reach', bound: false } as unknown as Command);
    must(sim, { k: 'weather.paint', kind: 'thunderstorm', pos: [...ps.settlements[0].pos], radius: 900, duration: 4320, pinned: true } as unknown as Command);
    must(sim, { k: 'meta.reach', bound: true } as unknown as Command);
    until(sim, 'three at prayer', () => { let n = 0; for (let s = 0; s < A.hi; s++) if (A.alive[s] && (A.task[s] === TASK.pray || A.task[s] === TASK.worship) && A.phase[s] === 1) n++; return n >= 3; });
    go(sim, 'prayer');
  }
  const sim = pair(), ps = ctx(sim).ps, A = ps.agents;
  const s = (ps.members.get(ps.settlements[0].id) ?? []).find((q) => A.inside[q] < 0 && !(A.flags[q] & 1))!;
  assert.ok(die(ctx(sim), s, DEATH.age));
  until(sim, 'a body on its way', () => !!ps.bodies?.some((b) => b.stage === 1));
  go(sim, 'burial');
  light(sim); battle(sim, 14); sim.step(35);
  assert.ok(ps.missions.some((m) => m.fight));
  go(sim, 'battle');
});

test('lightning strikes the same one of several in a place after loading, whoever came there last', () => {
  const sim = pair(), x = ctx(sim), ps = x.ps, A = x.A, all = (ps.members.get(ps.settlements[0].id) ?? []).slice(0, 5), c = A.cell[all[0]];
  // (they come one after the other, the lowest last: the other way round than a loaded world puts them)
  for (const s of all.slice().reverse()) { ps.buckets.move(s, -1); A.cell[s] = c; ps.buckets.move(s, c); }
  const twin = Sim.load(sim.save()), B = ctx(twin).A; let hit = 0;
  for (let t = 0; t < 40; t++) {
    sim.u.tick++; twin.u.tick++;
    for (const u of [sim.u, twin.u]) for (const s of all) u.planets[0].people.agents.health[s] = 1;
    onLightning(sim.u, sim.u.planets[0], c, false); onLightning(twin.u, twin.u.planets[0], c, false);
    for (const s of all) { assert.equal(B.health[s], A.health[s], `slot ${s}`); if (A.health[s] < 1) hit++; }
  }
  assert.ok(hit > 3, `${hit} struck`);
});

test('the dead lie where they fell, are carried to the town\'s ground and get a grave; old saves without them load', () => {
  const sim = pair(), x = ctx(sim), ps = x.ps, st = ps.settlements[0];
  const s = (ps.members.get(st.id) ?? []).find((q) => x.A.inside[q] < 0 && !(x.A.flags[q] & 1))!, id = x.A.id[s];
  assert.ok(die(x, s, DEATH.age));
  const b = ps.bodies?.find((q) => q.id === id);
  assert.ok(b, 'a body lies there');
  const snap = sim.snapshot({ full: true }).planets[0].agents!;
  assert.ok([...snap.id].some((q, i) => q === id && snap.anim[i] === AnimState.dead), 'and is drawn');
  let carried = false;
  for (let k = 0; k < 2880 && !ps.graves?.some((g) => g.id === id); k++) { sim.step(1); if (b!.stage === 1) carried = true; }
  const g = ps.graves?.find((q) => q.id === id);
  assert.ok(carried && g, 'carried and buried within two days');
  assert.ok(!ps.bodies?.some((q) => q.id === id));
  const near = Math.min(...ps.of(st.id).map((q) => distM(x.p, q.pos, g!.pos) - x.c.buildings.list[q.type].footprint));
  assert.ok(near > 2 && distM(x.p, st.pos, g!.pos) < 260, `at the edge of the houses (${near.toFixed(0)} m from the nearest)`);
  assert.ok(sim.snapshot({ full: true }).planets[0].graves?.length, 'the grave is drawn');
});

test('people pray outside, each on a spot of their own', () => {
  const sim = new Sim({ seed: 3, scenario: 'babel' }), p = sim.u.planets[0], A = p.people.agents, B = sim.u.content.buildings.list;
  let n = 0, hidden = 0, stacked = 0;
  for (let k = 0; k < 288; k++) {
    sim.step(5);
    const at = new Map<string, number>();
    for (const st of p.people.settlements) for (const s of p.people.members.get(st.id) ?? []) {
      if (!A.phase[s] || ![TASK.pray, TASK.worship].includes(A.task[s] as never)) continue;
      const q = [0, 0, 0]; A.posAt(s, sim.u.tick, q); n++;
      if (p.people.of(st.id).some((b) => b.progress >= 1 && B[b.type].provides.includes('shelter') && distM(p, b.pos, q) < B[b.type].footprint * 0.6)) hidden++;
      const key = q.map((v) => Math.round(v * p.st.radius / 0.4)).join(); if (at.has(key)) stacked++; at.set(key, 1);
    }
  }
  assert.ok(n > 100, `${n} looks at someone praying`);
  assert.ok(hidden / n < 0.03, `inside walls ${(100 * hidden / n).toFixed(1)} %`);
  assert.ok(stacked / n < 0.05, `on another's spot ${(100 * stacked / n).toFixed(1)} %`);
});

test('a half circle has room: forty seats, none nearer than 0.8 m', () => {
  const sim = pair(), x = ctx(sim), st = x.ps.settlements[0], far = [-st.pos[0], -st.pos[1], -st.pos[2]];
  const seats = Array.from({ length: 40 }, (_, i) => circleSpot(x, undefined, far, 3, 1, i, i + 50));
  for (let i = 0; i < 40; i++) for (let j = 0; j < i; j++) assert.ok(distM(x.p, seats[i], seats[j]) > 0.8, `${i} ${j}`);
});

test('food from the god is answered: most of those outside stop, in several ways', () => {
  const sim = pair(), p = sim.u.planets[0], A = p.people.agents, st = p.people.settlements[0];
  p.people.worship[0] = 1000;
  must(sim, { k: 'miracle.food', pos: [...st.pos] } as unknown as Command);
  const ways = new Set<number>(), who = new Set<number>();
  const out = (p.people.members.get(st.id) ?? []).filter((s) => A.inside[s] < 0 && A.task[s] !== TASK.sleep).map((s) => A.id[s]);
  for (let k = 0; k < 25; k++) { sim.step(1); for (const s of p.people.members.get(st.id) ?? []) if (A.task[s] === TASK.thank) { who.add(A.id[s]); ways.add(A.tData[s]); } }
  assert.ok(who.size >= out.length * 0.5, `${who.size} of ${out.length}`);
  assert.ok(ways.size >= 4, `${ways.size} ways`);
});

test('neighbours three days away are within reach; the baked movements are whole', () => {
  assert.ok(LAND_REACH >= 7500);
  assert.equal(Buffer.from(MOVE_DATA, 'base64').length, MOVES.length * (MOVE_FRAMES + 1) * 36 * 2);
  for (const a of [AnimState.walk, AnimState.run, AnimState.flee]) assert.ok((MOVES.find((m) => m.a === a)?.way ?? 0) > 1);
});

test('every trade has a pose of its own: a healer does not hammer, a farmer does not dig like a miner', () => {
  const kinds = [TASK.forage, TASK.farm, TASK.mine, TASK.cook, TASK.heal, TASK.trade, TASK.tendFire, TASK.craft, TASK.dig];
  assert.equal(new Set(kinds.map(workAnim)).size, kinds.length);
});
