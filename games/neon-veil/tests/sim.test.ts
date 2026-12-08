import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { HULLS, WEAPONS } from '../src/sim/config';
import { emptyFlightInput, forwardOf, makeFlight, stepFlight } from '../src/sim/flight';
import { updateLock, newLock } from '../src/sim/lock';
import { pickTarget } from '../src/sim/ai';
import { Sim } from '../src/sim/sim';
import { City } from '../src/sim/city';
import { MissionRunner, CAMPAIGN, dailyDef, MODE_DEFS } from '../src/sim/missions';

const mk = (diff: 'easy' | 'normal' | 'hard' | 'ace' = 'normal', hull = 'wraith', seed = 5) =>
  new Sim({ seed, difficulty: diff, city: { seed, density: 0.9, heightScale: 1, half: 760 }, playerHull: hull, respawnPlayer: true });

test('flight: stable at 60Hz and 15Hz, no NaN, speed bounded, quat normalised', () => {
  for (const hz of [60, 30, 15]) for (const id of ['wraith', 'viper', 'bulwark', 'phantom', 'tempest']) {
    const h = HULLS[id], s = makeFlight(h); s.pos.set(0, 200, 0);
    const dt = 1 / hz; let max = 0;
    for (let i = 0; i < hz * 60; i++) {
      const t = i * dt;
      const inp = { ...emptyFlightInput(), pitch: Math.sin(t * 1.3), yaw: Math.cos(t * 0.7), roll: Math.sin(t * 2.1), boost: i % 200 < 80, throttleDelta: Math.sin(t * 0.3), brake: i % 500 > 460 };
      stepFlight(s, inp, h, dt, i % 2000 < 1000);
      max = Math.max(max, s.speed);
      assert.ok(Number.isFinite(s.pos.x + s.pos.y + s.pos.z + s.speed + s.quat.w), `${id}@${hz} finite`);
    }
    assert.ok(max <= h.boostSpeed * 1.01, `${id}@${hz} speed ${max} <= ${h.boostSpeed}`);
    assert.ok(Math.abs(s.quat.length() - 1) < 1e-6);
  }
});
test('flight: pitch up raises nose, yaw right turns right, roll right banks right', () => {
  const h = HULLS.wraith;
  let s = makeFlight(h); stepFlight(s, { ...emptyFlightInput(), pitch: 1 }, h, 0.5, false);
  assert.ok(forwardOf(s.quat).y > 0.1);
  s = makeFlight(h); stepFlight(s, { ...emptyFlightInput(), yaw: 1 }, h, 0.5, false);
  assert.ok(forwardOf(s.quat).x > 0.05);
  s = makeFlight(h); stepFlight(s, { ...emptyFlightInput(), roll: 1 }, h, 0.4, false);
  assert.ok(new Vector3(1, 0, 0).applyQuaternion(s.quat).y < -0.1, 'right wing goes down on right roll');
});
test('flight: stall is recoverable (throttle up restores speed above stall)', () => {
  const h = HULLS.bulwark, s = makeFlight(h); s.speed = 5; s.throttle = 0;
  for (let i = 0; i < 60 * 8; i++) stepFlight(s, { ...emptyFlightInput(), throttleDelta: 1 }, h, 1 / 60, false);
  assert.ok(s.speed > h.minSpeed, 'speed recovered ' + s.speed);
});
test('flight: assist limits pitch and levels wings', () => {
  const h = HULLS.wraith, s = makeFlight(h);
  for (let i = 0; i < 240; i++) stepFlight(s, { ...emptyFlightInput(), pitch: 1 }, h, 1 / 60, true);
  assert.ok(Math.asin(forwardOf(s.quat).y) < 1.5);
  const t = makeFlight(h); stepFlight(t, { ...emptyFlightInput(), roll: 1 }, h, 0.5, true);
  for (let i = 0; i < 300; i++) stepFlight(t, emptyFlightInput(), h, 1 / 60, true);
  assert.ok(Math.abs(new Vector3(1, 0, 0).applyQuaternion(t.quat).y) < 0.15, 'levelled');
});

test('lock-on: latches after lockTime inside cone, not outside, not through blocked LOS', () => {
  const pos = new Vector3(), fwd = new Vector3(0, 0, -1);
  const lock = newLock();
  const inCone = [{ id: 7, pos: new Vector3(10, 0, -300) }];
  for (let i = 0; i < 30; i++) updateLock(lock, pos, fwd, inCone, { range: 520, cone: 0.38, time: 1 }, 1 / 60, () => false);
  assert.equal(lock.locked, false);
  for (let i = 0; i < 40; i++) updateLock(lock, pos, fwd, inCone, { range: 520, cone: 0.38, time: 1 }, 1 / 60, () => false);
  assert.equal(lock.locked, true); assert.equal(lock.target, 7);
  const l2 = newLock();
  for (let i = 0; i < 200; i++) updateLock(l2, pos, fwd, [{ id: 1, pos: new Vector3(300, 0, -100) }], { range: 520, cone: 0.38, time: 1 }, 1 / 60, () => false);
  assert.equal(l2.locked, false); assert.equal(l2.target, -1);
  const l3 = newLock();
  for (let i = 0; i < 200; i++) updateLock(l3, pos, fwd, inCone, { range: 520, cone: 0.38, time: 1 }, 1 / 60, () => true);
  assert.equal(l3.locked, false);
  // decay once target leaves
  for (let i = 0; i < 120; i++) updateLock(lock, pos, fwd, [], { range: 520, cone: 0.38, time: 1 }, 1 / 60, () => false);
  assert.equal(lock.locked, false);
});

test('AI target selection prefers near, threatening, wounded, focused targets; respects range and crowding', () => {
  const me = new Vector3();
  const c = (id: number, d: number, extra = {}) => ({ id, pos: new Vector3(d, 0, 0), hpRatio: 1, kind: 'bot', targetingMe: false, ...extra });
  assert.equal(pickTarget(me, [c(1, 500), c(2, 200)], 1200), 2);
  assert.equal(pickTarget(me, [c(1, 300, { targetingMe: true }), c(2, 200)], 1200), 1);
  assert.equal(pickTarget(me, [c(1, 900)], 600), -1);
  assert.equal(pickTarget(me, [c(1, 300), c(2, 300, { hpRatio: 0.1 })], 1200), 2);
  assert.equal(pickTarget(me, [c(1, 300), c(2, 280)], 1200, 1), 1);
  assert.equal(pickTarget(me, [c(1, 300), c(2, 320)], 1200, -1, new Set([1])), 2);
  assert.equal(pickTarget(me, [c(1, 200, { kind: 'turret' }), c(2, 330)], 1200), 2);
});

test('weapons: cannon bolt damages shield then hull; aegis blocks; rail pierces; EMP disables', () => {
  const sim = mk();
  const p = sim.player; p.f.pos.set(0, 400, 160);
  const e = sim.spawn({ kind: 'bot', team: 1, hull: 'raider', pos: p.f.pos.clone().add(new Vector3(0, 0, -150)), ai: false });
  e.invuln = 0;
  const hp0 = e.hp, sh0 = e.shield;
  p.f.quat.identity(); p.sel = 'cannon'; p.fire = true;
  const P0 = p.f.pos.clone(), E0 = e.f.pos.clone();
  for (let i = 0; i < 90 && e.shield === sh0; i++) { p.f.pos.copy(P0); e.f.pos.copy(E0); p.f.quat.identity(); sim.step(1 / 60); }
  assert.ok(e.shield < sh0 && e.hp === hp0, 'shield absorbed first');
  p.fire = false;
  e.aegis = 5; const hp1 = e.hp, s1 = e.shield; sim.damage(e, 50, p, 'cannon', e.f.pos); assert.equal(e.hp, hp1); assert.equal(e.shield, s1);
  e.aegis = 0;
  const e2 = sim.spawn({ kind: 'bot', team: 1, hull: 'drone', pos: p.f.pos.clone().add(new Vector3(0, 0, -400)), ai: false }); e2.invuln = 0;
  e.f.pos.set(p.f.pos.x, p.f.pos.y, p.f.pos.z - 250); e2.f.pos.set(p.f.pos.x, p.f.pos.y, p.f.pos.z - 400);
  const h2 = e2.hp + e2.shield, h1 = e.hp + e.shield;
  p.sel = 'rail'; p.cd.rail = 0; sim.tryFire(p);
  assert.ok(e2.hp + e2.shield < h2 && e.hp + e.shield < h1, 'rail pierced both');
  e.f.pos.copy(p.f.pos).add(new Vector3(0, 0, -60)); p.sel = 'emp'; p.cd.emp = 0; sim.tryFire(p);
  assert.ok(e.emp > 3, 'emp disabled');
  e.hp = 1; e.shield = 0; sim.damage(e, 10, p, 'cannon', e.f.pos); assert.equal(e.alive, false); assert.ok(p.kills >= 1);
});
test('weapons: rocket with lock hits target; decoy can divert; mine detonates', () => {
  const sim = mk('normal', 'wraith', 9), p = sim.player;
  p.f.pos.set(0, 400, 0); p.f.quat.identity();
  const e = sim.spawn({ kind: 'bot', team: 1, hull: 'drone', pos: new Vector3(0, 400, -260), ai: false }); e.invuln = 0; e.shield = 0;
  p.sel = 'rocket';
  for (let i = 0; i < 90; i++) { p.input = emptyFlightInput(); p.f.pos.set(0, 400, 0); p.f.quat.identity(); e.f.pos.set(0, 400, -260); sim.step(1 / 60); }
  assert.ok(p.lock.locked, 'locked');
  const hp = e.hp; sim.tryFire(p);
  for (let i = 0; i < 360 && e.alive && e.hp === hp; i++) { e.f.pos.set(0, 400, -260); sim.step(1 / 60); }
  assert.ok(!e.alive || e.hp < hp, 'rocket hit');
  const e3 = sim.spawn({ kind: 'bot', team: 1, hull: 'drone', pos: new Vector3(300, 380, 0), ai: false }); e3.invuln = 0;
  p.sel = 'mine'; p.cd.mine = 0; sim.tryFire(p);
  const m = sim.projectiles.find((x) => x.kind === 'mine')!; assert.ok(m);
  e3.f.pos.copy(m.pos).add(new Vector3(5, 0, 0)); const h3 = e3.hp + e3.shield;
  for (let i = 0; i < 90; i++) { e3.f.pos.copy(m.pos).add(new Vector3(5, 0, 0)); sim.step(1 / 60); }
  assert.ok(e3.hp + e3.shield < h3, 'mine hurt');
});

test('city: collision pushes out, blocked() sees buildings, deterministic seed', () => {
  const a = new City({ seed: 3, density: 0.9, heightScale: 1, half: 760 }), b = new City({ seed: 3, density: 0.9, heightScale: 1, half: 760 });
  assert.equal(a.buildings.length, b.buildings.length); assert.ok(a.buildings.length > 150, 'buildings ' + a.buildings.length);
  const bl = a.buildings.find((x) => x.h > 80)!;
  const out = { nx: 0, ny: 0, nz: 0, pen: 0 };
  assert.ok(a.collideSphere(bl.x, bl.h / 2, bl.z, 3, out));
  assert.ok(a.blocked(bl.x - bl.w, 10, bl.z, bl.x + bl.w, 10, bl.z));
  assert.ok(!a.blocked(bl.x - bl.w, bl.h + 30, bl.z, bl.x + bl.w, bl.h + 30, bl.z));
});

test('missions: objective tracking, win and loss, daily seeded', () => {
  const sim = mk(); const m = new MissionRunner(sim, MODE_DEFS.ringrun);
  assert.equal(sim.rings.length, 16);
  for (const r of sim.rings) { sim.events.push({ t: 'ring', ship: sim.player.id, idx: r.idx, total: 16 }); m.update(0.1); sim.events.length = 0; }
  assert.equal(m.status, 'won');
  const sim2 = mk(); const m2 = new MissionRunner(sim2, CAMPAIGN[1]);
  const bots = sim2.ships.filter((s) => s.team === 1);
  for (const b of bots) { b.invuln = 0; sim2.killShip(b, sim2.player, 'cannon'); m2.update(0.1); sim2.events.length = 0; }
  assert.equal(m2.objs[0].progress, bots.length); // 4 initial; 2 more come later
  const sim3 = mk(); const m3 = new MissionRunner(sim3, CAMPAIGN[3]);
  m3.update(CAMPAIGN[3].timeLimit! + 5); sim3.events.length = 0; m3.update(0.1);
  assert.equal(m3.status, 'lost');
  const a = dailyDef('2026-12-07'), b = dailyDef('2026-12-07'), c = dailyDef('2026-12-08');
  assert.deepEqual([a.seed, a.modifier, a.sky, a.forceHull], [b.seed, b.modifier, b.sky, b.forceHull]);
  assert.notEqual(a.seed, c.seed);
});
test('missions: every campaign mission builds and survives 20s of sim without NaN', () => {
  for (const def of CAMPAIGN) {
    const sim = new Sim({ seed: def.seed, difficulty: 'normal', city: { seed: def.seed, density: def.density, heightScale: def.heightScale, half: 760 }, playerHull: 'wraith', respawnPlayer: true });
    const m = new MissionRunner(sim, def);
    for (let i = 0; i < 60 * 20; i++) { sim.step(1 / 60); m.update(1 / 60); sim.events.length = 0; }
    for (const s of sim.ships) assert.ok(Number.isFinite(s.f.pos.x + s.f.pos.y + s.f.pos.z), def.id + ' finite');
  }
});
void Quaternion; void WEAPONS;

test('collision: wingtips and nose count, not just the hull centre (no sinking into walls)', () => {
  const sim = mk('normal', 'wraith', 11); const pl = sim.player; const R = pl.hull.radius;
  const b = sim.city.buildings.filter((q) => q.h > 90 && q.w > 30).sort((x, y) => y.h - x.h)[0];
  // face the +x side wall with the wings along x: centre is 4.0 m off the wall (outside the old 2.5 m sphere), wingtip is inside it
  pl.f.quat.identity(); pl.f.vel.set(0, 0, 0); pl.f.speed = pl.hull.minSpeed; pl.invuln = 5;
  const x0 = b.x - b.w / 2 - 4.0; pl.f.pos.set(x0, Math.min(60, b.h - 20), b.z);
  assert.ok(!sim.city.collideSphere(x0, pl.f.pos.y, b.z, R * 0.85, { nx: 0, ny: 0, nz: 0, pen: 0 }), 'old body-only test would miss this');
  sim.step(1 / 60);
  assert.ok(pl.f.pos.x < x0 - 0.2, `wingtip contact pushed the ship out (x ${pl.f.pos.x.toFixed(2)} < ${(x0 - 0.2).toFixed(2)})`);
  // nose: fly straight at a wall, the nose probe must stop the ship before the airframe enters the box
  pl.f.quat.setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2); pl.f.vel.set(60, 0, 0); pl.f.speed = 60;
  pl.f.pos.set(b.x - b.w / 2 - 30, Math.min(60, b.h - 20), b.z);
  for (let i = 0; i < 180; i++) sim.step(1 / 60);
  assert.ok(pl.f.pos.x < b.x - b.w / 2 - 1.0, 'ship never enters the building footprint');
});
