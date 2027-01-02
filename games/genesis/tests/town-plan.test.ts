// stage 1 TOWN: towns are laid out as people lay them out (src/sim/people/townplan.ts, townwall.ts): houses on streets
// with the door to the street, one closed wall with gates where the ways go out, old towns left where they stand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import { makeCtx, type PCtx } from '../src/sim/people/ctx.ts';
import { raiseWall, removeBuilding, workOn } from '../src/sim/people/buildings.ts';
import { storeAdd } from '../src/sim/people/store.ts';
import { distM, offsetPoint, standingWater, STANDING_WATER_MAX } from '../src/sim/people/world.ts';
import { frameAt, planOf, toLocal, toWorld, wayDist, wetAt, WAY_HALF, LANE_HALF } from '../src/sim/people/townplan.ts';
import { outsideOf, wallPieces, wallState } from '../src/sim/people/townwall.ts';
import { BuildingFlag } from '../src/sim/types.ts';
import type { Building, Settlement } from '../src/sim/people/state.ts';

const babel = (seed: number): { sim: Sim; x: PCtx; towns: Settlement[] } => {
  const sim = new Sim({ seed, scenario: 'babel' });
  const p = sim.u.planets[0];
  return { sim, x: makeCtx(sim.u, p), towns: p.people.settlements.filter((s) => s.fallen < 0 && !s.band) };
};
const fnOf = (x: PCtx, b: Building): string => x.c.buildings.list[b.type].function;

/** the ends of a town's wall pieces, in its plan's frame, and the gaps between neighbours that no water explains */
function gaps(x: PCtx, st: Settlement): { pieces: number; gates: number; open: number; lone: number } {
  const f = frameAt(x.p, st.plan?.at ?? st.pos);
  const ends: [number, number, number][] = [];
  const W = wallPieces(x, st);
  W.forEach((b, i) => {
    const c = toLocal(f, b.pos, [0, 0]), half = x.c.buildings.list[b.type].footprint * 1.7 * b.scale / 2, a = Math.PI / 2 - b.rot;
    for (const s of [1, -1]) ends.push([c[0] + Math.cos(a) * half * s, c[1] + Math.sin(a) * half * s, i]);
  });
  let open = 0, lone = 0;
  const free = W.map(() => 0);
  for (const e of ends) {
    if (ends.some((o) => o[2] !== e[2] && Math.hypot(o[0] - e[0], o[1] - e[1]) < 2.2)) continue;
    free[e[2]]++;
    let wet = false;
    for (let k = 0; k < 8; k++) for (const r of [5, 10, 16]) if (standingWater(x.p, toWorld(f, e[0] + Math.cos(k * 0.785) * r, e[1] + Math.sin(k * 0.785) * r), 4) > STANDING_WATER_MAX) wet = true;
    if (!wet) open++;
  }
  for (const k of free) if (k === 2) lone++;
  return { pieces: W.length, gates: W.filter((b) => b.flags & BuildingFlag.gate).length, open, lone };
}

test('a town\'s wall is one closed ring with a gate on each main way; only water leaves a gap', () => {
  for (const seed of [307987276, 3, 20261008]) {
    const { x, towns } = babel(seed);
    assert.equal(towns.length, 4);
    for (const st of towns) {
      const g = gaps(x, st);
      assert.ok(g.pieces >= 12, `${seed} ${st.name}: ${g.pieces} pieces`);
      assert.equal(g.open, 0, `${seed} ${st.name}: ${g.open} open ends with no water by`);
      assert.equal(g.lone, 0, `${seed} ${st.name}: ${g.lone} lone blocks`);
      assert.ok(g.gates >= 1, `${seed} ${st.name}: gates`);
      const plan = planOf(x, st), f = frameAt(x.p, plan.at);
      for (const b of wallPieces(x, st)) {
        const q = toLocal(f, b.pos, [0, 0]);
        const onWay = plan.ways.some((w) => w.from < 0 && wayDist(w, q[0], q[1]).d < 2.5);
        if (b.flags & BuildingFlag.gate) assert.ok(plan.ways.some((w) => wayDist(w, q[0], q[1]).d < 5), 'a gate stands on a way');
        else assert.ok(!onWay, `${st.name}: a wall across a main way`);
      }
    }
  }
});

test('houses stand on the ways: the door to the way or the open place, nothing built on a way, no two towns alike', () => {
  const { x, towns } = babel(307987276);
  const shapes = new Set<string>();
  for (const st of towns) {
    const plan = planOf(x, st), f = frameAt(x.p, plan.at);
    let homes = 0, good = 0, centre = 0;
    for (const b of x.ps.of(st.id)) {
      const fn = fnOf(x, b), q = toLocal(f, b.pos, [0, 0]), half = x.c.buildings.list[b.type].footprint * 0.85;
      // (a mine stood in the gateway of a town: seed 3 below)
      if (fn === 'wall' || fn === 'dock' || fn === 'tower') continue;
      for (const w of plan.ways) assert.ok(wayDist(w, q[0], q[1]).d > half + (w.from < 0 ? WAY_HALF : LANE_HALF) - 0.3, `${st.name}: ${fn} on a way`);
      if (fn !== 'shelter') continue;
      homes++;
      const a = Math.PI / 2 - b.rot, dx = q[0] + Math.cos(a) * (half + 2), dy = q[1] + Math.sin(a) * (half + 2);
      if (Math.hypot(dx, dy) < plan.open + 4 || plan.ways.some((w) => wayDist(w, dx, dy).d < 4)) good++;
      const toMid = Math.atan2(-q[1], -q[0]);
      if (Math.abs(Math.atan2(Math.sin(a - toMid), Math.cos(a - toMid))) < 0.2) centre++;
    }
    assert.ok(good >= homes * 0.9, `${st.name}: ${good} of ${homes} doors on a way`);
    assert.ok(centre < homes * 0.5, `${st.name}: ${centre} of ${homes} doors still look at one point`);
    shapes.add(`${plan.style}|${plan.ways.map((w) => w.pts.slice(0, 6).join(',')).join(';')}`);
  }
  assert.equal(shapes.size, towns.length, 'every town has its own plan');
});

/** finish the sites of st at once */
function finish(x: PCtx, st: Settlement): void {
  for (const id of st.sites.slice()) { const b = x.ps.building(id)!; b.delivered = x.c.buildings.list[b.type].cost; workOn(x, st, b, 1e6, 1); }
}

test('a wall is raised piece by piece, each beside the last, and finished when the danger is gone', () => {
  const { sim, x, towns } = babel(3);
  void sim;
  const st = towns[0];
  for (const b of wallPieces(x, st)) removeBuilding(x, b);
  planOf(x, st).rings = [];
  for (const id of ['stone-block', 'stone', 'brick', 'timber', 'wood']) storeAdd(x, st, x.c.items.idx(id), 3000);
  let prev: Building | null = null, far = 0;
  assert.ok(raiseWall(x, st, true), 'begun');
  for (let i = 0; i < 120; i++) {
    finish(x, st);
    const b = x.ps.building(Math.max(...wallPieces(x, st).map((w) => w.id)))!;
    if (prev && prev !== b && distM(x.p, prev.pos, b.pos) > 20) far++;
    prev = b;
    if (!raiseWall(x, st, false)) break;
  }
  const g = gaps(x, st);
  assert.equal(g.open, 0);
  assert.ok(far <= 4, `each piece beside the last (${far} jumps, over water or to a gate's far side)`);
  assert.equal(wallState(x, st, planOf(x, st)).free.length, 0, 'whole');
});

test('an old save: houses stay, the lone blocks of the spiral wall come down and are built into one ring', () => {
  const { sim, x, towns } = babel(307987276);
  const st = towns[1];
  // the town as an older version left it: no plan, its wall a spiral of lone blocks
  const W = wallPieces(x, st);
  W.slice(10).forEach((b) => removeBuilding(x, b));
  W.slice(0, 10).forEach((b, i) => {
    const q = offsetPoint(st.pos, 110 + i * 14, (i * Math.PI * 2) / 14 + st.id, x.p.st.radius);
    b.pos = [q[0], q[1], q[2]]; b.cell = x.p.cellAt(q); b.scale = 1; b.flags = 0;
  });
  x.ps.reindexBuildings();
  delete st.plan;
  const old = Sim.load(sim.save());
  const x2 = makeCtx(old.u, old.u.planets[0]), s2 = x2.ps.settlement(st.id)!;
  const homes = x2.ps.of(s2.id).filter((b) => fnOf(x2, b) !== 'wall').map((b) => `${b.id}:${b.pos.join()}:${b.rot}`);
  assert.ok(gaps(x2, s2).lone >= 8, 'a spiral to begin with');
  for (let i = 0; i < 160 && (raiseWall(x2, s2, false) || s2.sites.length); i++) {
    for (const id of ['stone-block', 'stone', 'brick', 'timber', 'wood']) storeAdd(x2, s2, x2.c.items.idx(id), 50);
    finish(x2, s2);
  }
  const g = gaps(x2, s2);
  assert.equal(g.lone, 0, 'no lone block is left');
  assert.equal(g.open, 0, 'one ring');
  const now = new Set(x2.ps.of(s2.id).filter((b) => fnOf(x2, b) !== 'wall').map((b) => `${b.id}:${b.pos.join()}:${b.rot}`));
  for (const h of homes) assert.ok(now.has(h), 'every house stands where it stood');
  const plan = planOf(x2, s2), line = plan.rings[0].line, f = frameAt(x2.p, plan.at);
  for (const b of x2.ps.of(s2.id)) {
    if (fnOf(x2, b) !== 'shelter') continue;
    const q = toLocal(f, b.pos, [0, 0]);
    assert.ok(Math.abs(outsideOf(line, q[0], q[1])) > 2.5, 'the ring cuts through no house');
  }
});

test('the plan is saved, and the same seed and days give the same town', () => {
  const run = () => { const sim = new Sim({ seed: 1, scenario: 'neighbours' }); sim.step(2000); return sim; };
  const a = run(), b = Sim.load(run().save());
  a.step(1500); b.step(1500);
  const key = (s: Sim) => JSON.stringify(s.u.planets[0].people.settlements.map((t) => t.plan)) + s.u.planets[0].people.buildings.map((q) => q.pos.join()).join(';');
  assert.equal(key(a), key(b));
});


test('a mine is not dug into a main way or the gateway before it', () => {
  const { x, towns } = babel(3);
  let mines = 0;
  for (const st of towns) {
    const plan = planOf(x, st), f = frameAt(x.p, plan.at);
    for (const b of x.ps.of(st.id)) {
      if (fnOf(x, b) !== 'mine') continue;
      mines++;
      const q = toLocal(f, b.pos, [0, 0]);
      for (const w of plan.ways) if (w.from < 0) assert.ok(wayDist(w, q[0], q[1]).d > 4, `${st.name}: a mine ${wayDist(w, q[0], q[1]).d.toFixed(1)} m from the middle of a main way`);
    }
  }
  assert.ok(mines > 0);
});

test('a way beside a lake keeps its edges out of the water', () => {
  // (4 % of the ways\' length lay with an edge under water: a shore lane was drawn half under the lake)
  let all = 0, wet = 0;
  for (const seed of [307987276, 3]) {
    const sim = new Sim({ seed, scenario: 'babel' });
    sim.step(3);
    const p = sim.u.planets[0];
    for (const st of p.people.settlements) {
      if (!st?.plan) continue;
      const f = frameAt(p, st.plan.at);
      for (const w of st.plan.ways) for (let i = 0; i + 3 < w.pts.length; i += 2) {
        const dx = w.pts[i + 2] - w.pts[i], dy = w.pts[i + 3] - w.pts[i + 1], L = Math.hypot(dx, dy) || 1;
        for (let m = 0; m < L; m += 2) {
          const px = w.pts[i] + (dx * m) / L, py = w.pts[i + 1] + (dy * m) / L;
          all++;
          if (wetAt(p, f, px - (dy / L) * 2.7, py + (dx / L) * 2.7) > 0.05 || wetAt(p, f, px + (dy / L) * 2.7, py - (dx / L) * 2.7) > 0.05) wet++;
        }
      }
    }
  }
  assert.ok(all > 500 && wet < all * 0.01, `${wet} of ${all}`);
});
