// Enemy / wingman / turret AI. Hunts, flanks, evades, uses cover and countermeasures. Pure logic.
import { Vector3 } from 'three';
import { WEAPONS, WORLD } from './config';
import { forwardOf } from './flight';
import { clamp } from './rng';
import { steerToward, type Sim } from './sim';
import type { Ship } from './types';

export interface TargetCand { id: number; pos: Vector3; hpRatio: number; kind: string; targetingMe: boolean }

/** Pure target scoring. Higher is better. Returns the best candidate id or -1. */
export function pickTarget(self: Vector3, cands: TargetCand[], range: number, focus = -1, avoid: Set<number> | null = null): number {
  let best = -1, bs = -1e9;
  for (const c of cands) {
    const d = self.distanceTo(c.pos);
    if (d > range) continue;
    let sc = 1 - d / range;
    if (c.targetingMe) sc += 0.5;
    sc += 0.25 * (1 - c.hpRatio);
    if (c.id === focus) sc += 0.6;
    if (c.kind === 'freighter') sc += 0.3;
    if (c.kind === 'turret') sc -= 0.45;
    if (avoid && avoid.has(c.id)) sc -= 0.8;
    if (sc > bs) { bs = sc; best = c.id; }
  }
  return best;
}

const AWARE = { easy: 800, normal: 1200, hard: 2000, ace: 3200 } as const;
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3();

export function updateAI(sim: Sim, s: Ship, dt: number) {
  const ai = s.ai!;
  const diff = sim.diff;
  const p = s.f.pos;
  ai.stateT += dt; ai.think -= dt;
  s.input.boost = false; s.input.brake = false; s.input.throttleDelta = 0; s.fire = false;
  const fwd = forwardOf(s.f.quat, _a).clone();
  const isWing = s.kind === 'wing';
  const skill = ai.skill;

  // ---- decisions (every `think` seconds, staggered)
  if (ai.think <= 0) {
    ai.think = diff.think * (0.8 + Math.random() * 0.4) / Math.max(0.6, skill * 0.8);
    decide(sim, s);
  }

  // ---- fast per-tick behaviour
  const tgt = ai.target >= 0 ? sim.shipById(ai.target) : undefined;
  const tAlive = !!tgt && tgt.alive;
  let aim = ai.wp;
  let throttle = 0.7;
  let turn = diff.turnScale;
  let err = 0;
  s.sel = s.sel === 'rocket' && (s.cd.aiRocket ?? 0) > 0 ? 'rocket' : 'cannon';

  switch (ai.state) {
    case 'attack': case 'flank': case 'hunt': {
      if (!tAlive) break;
      const t = tgt!;
      const dist = p.distanceTo(t.f.pos);
      const speed = WEAPONS.cannon.speed + s.f.speed * 0.4;
      const tof = clamp(dist / speed, 0, 1.6);
      const leadPt = _b.copy(t.f.pos).addScaledVector(t.f.vel, tof * (0.6 + 0.4 * Math.min(skill, 1.5)));
      aim = leadPt;
      err = (Math.random() - 0.5) * diff.aimError * 2;
      if (ai.state === 'flank') {
        const side = _c.set(1, 0, 0).applyQuaternion(t.f.quat).multiplyScalar(ai.flankSide * 190);
        aim = _d.copy(leadPt).add(side); aim.y += 25;
        if (dist < 260) { ai.state = 'attack'; ai.stateT = 0; }
      }
      throttle = dist > 420 ? 1 : dist > 160 ? 0.8 : 0.55;
      if (dist > 700) s.input.boost = true;
      if (dist < 70 && fwdDot(fwd, p, t.f.pos) > 0.5) { s.input.brake = true; }
      // fire control
      const ang = Math.acos(clamp(fwdDot(fwd, p, t.f.pos), -1, 1));
      if (ai.state !== 'flank' || dist < 420) {
        const cone = 0.045 + 0.00004 * Math.max(0, 500 - dist) + (t.hull.radius / Math.max(40, dist)) * 0.8;
        if (s.sel === 'rocket') {
          if (s.lock.locked && s.lock.target === t.id && s.ammo.rocket !== 0) { s.fire = true; s.cd.aiRocket = 0; }
        } else if (ang < cone && dist < 560 && ai.fireOK) {
          s.fire = true;
        } else if (skill >= 1.3 && ang < 0.02 && dist > 420 && dist < 850 && s.ammo.rail > 0 && ai.fireOK) { s.sel = 'rail'; s.fire = true; }
        if (t.boss && dist < 300 && ang < 0.15 && s.ammo.flak > 0) { s.sel = 'flak'; s.fire = true; }
      }
      break;
    }
    case 'evade': {
      aim = _b.copy(p).addScaledVector(ai.evadeDir, 300);
      throttle = 1; s.input.boost = true; turn = Math.min(1.1, turn + 0.2);
      if (ai.stateT > 1.0 + Math.random() * 0.01 && s.incoming === 0 && ai.stateT > 1.6) { ai.state = 'hunt'; ai.stateT = 0; }
      // rolling jink
      s.input.roll = Math.sin(sim.t * 7 + s.id) > 0 ? 1 : -1;
      break;
    }
    case 'cover': {
      aim = ai.cover ?? ai.wp;
      throttle = 0.9; s.input.boost = ai.stateT < 2;
      if (p.distanceTo(aim) < 40 || ai.stateT > 5) { ai.state = 'hunt'; ai.stateT = 0; ai.cover = null; }
      break;
    }
    case 'disengage': {
      aim = ai.wp; throttle = 1; s.input.boost = true;
      if (ai.stateT > 7 || p.distanceTo(aim) < 60) { ai.state = 'hunt'; ai.stateT = 0; }
      break;
    }
    case 'follow': {
      const leader = sim.shipById(ai.leader);
      if (!leader || !leader.alive) { ai.state = 'patrol'; break; }
      const idx = (s.id % 2) ? 1 : -1;
      aim = _b.copy(leader.f.pos)
        .addScaledVector(_c.set(0, 0, 1).applyQuaternion(leader.f.quat), 55)
        .addScaledVector(_d.set(1, 0, 0).applyQuaternion(leader.f.quat), idx * 50 + (s.id % 5) * 6);
      aim.y += 6;
      const dist = p.distanceTo(aim);
      throttle = dist > 120 ? 1 : clamp(leader.f.throttle - 0.05 + dist / 400, 0.2, 1);
      if (dist > 220) s.input.boost = true;
      if (dist < 25) s.input.brake = leader.f.speed < 40;
      break;
    }
    case 'avoid': {
      aim = _b.copy(p).addScaledVector(fwd, 40); aim.y += 120;
      throttle = 0.9; turn = 1.2;
      if (ai.stateT > 0.8) { ai.state = 'hunt'; ai.stateT = 0; }
      break;
    }
    default: { // patrol
      if (p.distanceTo(ai.wp) < 70 || ai.stateT > 12) { ai.wp.copy(sim.findOpenPoint(sim.rng.range(120, 640))); ai.stateT = 0; }
      throttle = 0.65;
    }
  }

  // terrain whiskers (all states except already avoiding)
  const look = Math.max(55, s.f.speed * 1.25);
  if (ai.state !== 'avoid' && (sim.city.blocked(p.x, p.y, p.z, p.x + fwd.x * look, p.y + fwd.y * look, p.z + fwd.z * look) || p.y < WORLD.floor + 22)) {
    ai.state = 'avoid'; ai.stateT = 0;
  }
  // stay in the arena
  const half = sim.city.half - 30;
  if (Math.abs(p.x) > half || Math.abs(p.z) > half) { aim = _b.set(0, Math.max(80, p.y), 0); }
  if (p.y > WORLD.ceiling - 25) aim = _b.set(p.x, WORLD.ceiling - 120, p.z);

  steerToward(s, aim, turn, err);
  const wantThr = clamp(throttle, 0, 1);
  s.input.throttleDelta = clamp((wantThr - s.f.throttle) * 6, -1, 1);
  ai.lastHp = ai.lastHp; // updated on decide
  void isWing;
}

function fwdDot(fwd: Vector3, from: Vector3, to: Vector3) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const d = Math.hypot(dx, dy, dz) || 1;
  return (fwd.x * dx + fwd.y * dy + fwd.z * dz) / d;
}

function decide(sim: Sim, s: Ship) {
  const ai = s.ai!;
  const diff = sim.diff;
  const enemies = sim.ships.filter((o) => o.alive && o.team !== s.team && o.invuln <= 0.5);
  const half = s.hull.id === 'gunship' ? 2 : 1;
  void half;

  // 1. missile defence
  if (s.incoming > 0 && s.incoming < 420) {
    if (s.ammo.decoy !== 0 && Math.random() < diff.decoyUse * ai.skill) sim.useDecoy(s);
    if (ai.state !== 'evade') {
      ai.state = 'evade'; ai.stateT = 0;
      ai.evadeDir.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.8, Math.random() - 0.5).normalize();
    }
    return;
  }
  // 2. under fire from behind -> break turn, or run for cover
  const underFire = s.hp < ai.lastHp - s.maxHp * 0.1;
  ai.lastHp = Math.min(ai.lastHp, s.hp) + (s.hp > ai.lastHp ? s.hp - ai.lastHp : 0);
  if (underFire) {
    ai.lastHp = s.hp;
    const att = s.lastAttacker >= 0 ? sim.shipById(s.lastAttacker) : undefined;
    if (att && att.alive && att.kind !== 'turret') {
      const behind = fwdDot(forwardOf(s.f.quat, _a), s.f.pos, att.f.pos) < -0.2;
      if (behind && Math.random() < diff.coverUse) {
        const b = sim.city.nearestBuilding(s.f.pos.x, s.f.pos.z, 320, 60);
        if (b) {
          // hide on the far side of a tower from the attacker
          const away = new Vector3(b.x - att.f.pos.x, 0, b.z - att.f.pos.z).normalize();
          ai.cover = new Vector3(b.x + away.x * (Math.max(b.w, b.d) / 2 + 30), Math.min(b.h * 0.7, Math.max(40, s.f.pos.y)), b.z + away.z * (Math.max(b.w, b.d) / 2 + 30));
          ai.state = 'cover'; ai.stateT = 0;
          return;
        }
      }
      if (behind) {
        ai.state = 'evade'; ai.stateT = 0;
        ai.evadeDir.set(Math.random() - 0.5, -0.3 + Math.random() * 0.6, Math.random() - 0.5).normalize();
        if (s.ammo.mine !== 0 && Math.random() < 0.35) { s.sel = 'mine'; sim.tryFire(s); s.sel = 'cannon'; }
        return;
      }
    }
  }
  // 3. nearly dead -> run and look for a crate
  if (s.hp < s.maxHp * 0.2 && ai.skill < 2 && s.kind !== 'boss' && ai.state !== 'disengage') {
    const crate = sim.pickups.filter((k) => k.active && (k.kind === 'repair' || k.kind === 'shield')).sort((x, y) => x.pos.distanceTo(s.f.pos) - y.pos.distanceTo(s.f.pos))[0];
    ai.wp.copy(crate ? crate.pos : sim.findOpenPoint(600));
    ai.state = 'disengage'; ai.stateT = 0;
    return;
  }
  if (ai.state === 'evade' || ai.state === 'cover' || ai.state === 'disengage' || ai.state === 'avoid') return;

  // 4. wingmen guard the leader
  if (s.kind === 'wing') {
    const leader = sim.shipById(ai.leader);
    if (leader && leader.alive) {
      const threats = enemies.filter((e) => e.f.pos.distanceTo(leader.f.pos) < 620 && e.kind !== 'turret');
      if (!threats.length) { ai.state = 'follow'; ai.target = -1; return; }
      const cands = threats.map((e) => ({ id: e.id, pos: e.f.pos, hpRatio: e.hp / e.maxHp, kind: e.kind, targetingMe: e.ai?.target === leader.id }));
      ai.target = pickTarget(s.f.pos, cands, 1000, leader.lock.target);
      if (ai.target >= 0) { ai.state = 'attack'; fireWindow(ai, diff.fireDiscipline); maybeRocket(sim, s); }
      return;
    }
  }

  // 5. pick a target
  const attackers = new Map<number, number>();
  for (const o of sim.ships) if (o.alive && o.ai && o.team === s.team && o !== s && o.ai.target >= 0) attackers.set(o.ai.target, (attackers.get(o.ai.target) ?? 0) + 1);
  const crowd = new Set<number>();
  for (const [id, n] of attackers) if (n >= diff.maxAttackers) crowd.add(id);
  const cands = enemies.map((e) => ({ id: e.id, pos: e.f.pos, hpRatio: e.hp / e.maxHp, kind: e.kind, targetingMe: e.ai?.target === s.id || e.lock.target === s.id }));
  const range = AWARE[diff.id];
  const prev = ai.target;
  ai.target = pickTarget(s.f.pos, cands, range, prev, crowd);
  if (ai.target < 0) { if (ai.state !== 'patrol') { ai.state = 'patrol'; ai.stateT = 99; } return; }
  const t = sim.shipById(ai.target)!;
  const dist = s.f.pos.distanceTo(t.f.pos);
  if (t.kind === 'turret' && dist > 500) { ai.state = 'hunt'; return; }
  if (dist > 600) ai.state = 'hunt';
  else if (dist > 260 && ai.state !== 'flank' && Math.random() < 0.35 * ai.skill) { ai.state = 'flank'; ai.flankSide = Math.random() < 0.5 ? -1 : 1; ai.stateT = 0; }
  else if (ai.state !== 'flank') ai.state = 'attack';
  fireWindow(ai, diff.fireDiscipline);
  if (ai.state === 'attack' || ai.state === 'flank') maybeRocket(sim, s);
  if (s.boss && s.boss.phase >= 2 && Math.random() < 0.5) { s.sel = 'rocket'; s.cd.aiRocket = 3; }
}

function fireWindow(ai: NonNullable<Ship['ai']>, discipline: number) { ai.fireOK = Math.random() < discipline; }

function maybeRocket(sim: Sim, s: Ship) {
  if (s.ammo.rocket !== 0 && (s.cd.aiRocket ?? 0) <= 0 && Math.random() < sim.diff.missileUse * 0.35) { s.cd.aiRocket = 3.2; s.sel = 'rocket'; }
}

// -------------------------------------------------------------------- turrets
export function updateTurret(sim: Sim, s: Ship, dt: number) {
  s.fire = false;
  if (s.tag === 'emitter' || s.emp > 0) return;
  let best: Ship | null = null, bd = 650 * 650;
  for (const o of sim.ships) {
    if (!o.alive || o.team === s.team || o.kind === 'turret' || o.invuln > 0.5) continue;
    const d = o.f.pos.distanceToSquared(s.f.pos);
    if (d < bd && !sim.city.blocked(s.f.pos.x, s.f.pos.y + 4, s.f.pos.z, o.f.pos.x, o.f.pos.y, o.f.pos.z)) { bd = d; best = o; }
  }
  if (!best) return;
  const dist = Math.sqrt(bd);
  const w = s.parent >= 0 ? 'cannon' : 'flak';
  const speed = WEAPONS[w].speed;
  _a.copy(best.f.pos).addScaledVector(best.f.vel, dist / speed);
  _b.copy(_a).sub(s.f.pos).normalize();
  const err = (0.05 + 0.04 * (sim.diff.id === 'easy' ? 1 : 0)) * (1.5 - Math.min(1, sim.diff.turnScale));
  _b.x += (Math.random() - 0.5) * err; _b.y += (Math.random() - 0.5) * err; _b.z += (Math.random() - 0.5) * err;
  s.turretAim.lerp(_b, clamp(dt * 4, 0, 1)).normalize();
  s.sel = w;
  const ang = Math.acos(clamp(s.turretAim.dot(_b), -1, 1));
  if (ang < 0.12 && dist < 640 && (s.cd[w] ?? 0) <= 0) {
    if (sim.tryFire(s)) s.cd[w] = (1 / WEAPONS[w].rate) * (w === 'cannon' ? 3.2 : 1.4);
  }
}
