import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim';
import { MissionRunner, MODE_DEFS, CAMPAIGN } from '../src/sim/missions';
import type { DifficultyId } from '../src/sim/config';

function run(def: typeof MODE_DEFS.survival, diff: DifficultyId, minutes: number, seed: number) {
  const sim = new Sim({ seed, difficulty: diff, city: { seed, density: def.density, heightScale: def.heightScale, half: 760 }, playerHull: 'wraith', respawnPlayer: true, botRespawn: true });
  const m = new MissionRunner(sim, { ...def, lives: 99 });
  // autopilot: the player is flown by the same AI as the bots (fights, evades, avoids buildings)
  const donor = sim.spawn({ kind: 'bot', team: 0, hull: 'wraith' });
  sim.player.ai = donor.ai; sim.ships.splice(sim.ships.indexOf(donor), 1);
  sim.player.invuln = 0;
  const heap0 = process.memoryUsage().heapUsed;
  let maxShips = 0, maxProj = 0, maxEv = 0, nearSum = 0, nearN = 0, maxSpeed = 0, evCount = 0;
  const dt = 1 / 60, steps = Math.round(minutes * 60 * 60);
  const t0 = performance.now();
  for (let i = 0; i < steps; i++) {
    sim.step(dt); m.update(dt);
    maxEv = Math.max(maxEv, sim.events.length); evCount += sim.events.length; sim.events.length = 0;
    if (m.status !== 'running') { m.status = 'running'; }
    maxShips = Math.max(maxShips, sim.ships.length); maxProj = Math.max(maxProj, sim.projectiles.length);
    if (i % 30 === 0) {
      for (const s of sim.ships) {
        const f = s.f; assert.ok(Number.isFinite(f.pos.x + f.pos.y + f.pos.z + f.vel.x + f.quat.w + s.hp), `NaN in ${s.name} at step ${i}`);
        maxSpeed = Math.max(maxSpeed, f.speed);
      }
      const p = sim.player; let d = 1e9;
      for (const s of sim.ships) if (s.alive && s.team !== p.team && s.kind !== 'turret') d = Math.min(d, s.f.pos.distanceTo(p.f.pos));
      if (d < 1e8 && p.alive) { nearSum += d; nearN++; }
    }
  }
  const ms = performance.now() - t0;
  const heapMB = (process.memoryUsage().heapUsed - heap0) / 1048576;
  return { sim, m, maxShips, maxProj, maxEv, evCount, avgNearest: nearSum / Math.max(1, nearN), maxSpeed, ms, heapMB };
}

test('soak: 10 simulated minutes of bot-vs-bot survival at ace difficulty: no NaN, bounded entities', { timeout: 600000 }, () => {
  const r = run(MODE_DEFS.survival, 'ace', 10, 31);
  console.log(`  [soak survival/ace] 10 min sim in ${(r.ms / 1000).toFixed(1)}s | kills=${r.sim.stats.kills} deaths=${r.sim.stats.deaths} wave=${r.m.wave} maxShips=${r.maxShips} maxProj=${r.maxProj} maxEventsPerTick=${r.maxEv} avgNearestEnemy=${r.avgNearest.toFixed(0)}m maxSpeed=${r.maxSpeed.toFixed(0)} heapDelta=${r.heapMB.toFixed(1)}MB collisions=${r.sim.stats.collisions}`);
  assert.ok(r.maxShips <= 60, 'ships bounded'); assert.ok(r.maxProj <= 420, 'projectiles bounded');
  assert.ok(r.sim.stats.kills + r.sim.stats.deaths > 3, 'actual combat happened');
  assert.ok(r.heapMB < 150, 'heap growth bounded');
});
test('soak: 10 minutes free dogfight on easy and normal', { timeout: 600000 }, () => {
  for (const d of ['easy', 'normal'] as DifficultyId[]) {
    const r = run(MODE_DEFS.dogfight, d, 5, 77);
    console.log(`  [soak dogfight/${d}] 5 min: kills=${r.sim.stats.kills} deaths=${r.sim.stats.deaths} maxShips=${r.maxShips} maxProj=${r.maxProj} avgNearest=${r.avgNearest.toFixed(0)}m ${(r.ms / 1000).toFixed(1)}s`);
    assert.ok(r.maxShips <= 60 && r.maxProj <= 420);
    assert.ok(r.avgNearest < 650, 'AI closes with the target (hunts) - avg nearest enemy ' + r.avgNearest);
  }
});
test('soak: boss mission runs 5 minutes (Leviathan) without NaN', { timeout: 600000 }, () => {
  const r = run(CAMPAIGN[7] as never, 'hard', 5, 8808);
  console.log(`  [soak leviathan/hard] 5 min: ships=${r.maxShips} proj=${r.maxProj} kills=${r.sim.stats.kills} bossAlive=${r.m.boss?.alive}`);
  assert.ok(r.maxProj <= 420);
});
