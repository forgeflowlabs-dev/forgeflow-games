// Arcade-sim flight model. Pure (three math only). Forgiving stall, optional assist.
import { Quaternion, Vector3 } from 'three';
import type { HullDef } from './config';
import { clamp, damp } from './rng';

export interface FlightInput {
  pitch: number; // -1..1 (+ = nose up)
  yaw: number; // -1..1 (+ = nose right)
  roll: number; // -1..1 (+ = roll right)
  throttleDelta: number; // -1..1 per second scale
  boost: boolean;
  brake: boolean;
}
export const emptyFlightInput = (): FlightInput => ({ pitch: 0, yaw: 0, roll: 0, throttleDelta: 0, boost: false, brake: false });

export interface FlightState {
  pos: Vector3;
  quat: Quaternion;
  vel: Vector3;
  speed: number;
  throttle: number; // 0..1
  energy: number;
  boosting: boolean;
  stall: number; // 0..1 how stalled
  angPitch: number; angYaw: number; angRoll: number; // smoothed body rates rad/s
  boostLock: number; // seconds locked out after emptying
}
export interface FlightMods { speedMul: number; energyMul: number }

export function makeFlight(hull: HullDef): FlightState {
  return { pos: new Vector3(), quat: new Quaternion(), vel: new Vector3(0, 0, -hull.minSpeed * 1.6), speed: hull.minSpeed * 1.6, throttle: 0.55, energy: hull.energy, boosting: false, stall: 0, angPitch: 0, angYaw: 0, angRoll: 0, boostLock: 0 };
}

const _f = new Vector3(), _u = new Vector3(), _r = new Vector3(), _q = new Quaternion(), _qa = new Quaternion(), _ax = new Vector3(), _t = new Vector3();
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
export const FWD = new Vector3(0, 0, -1);

export function forwardOf(q: Quaternion, out = new Vector3()) { return out.copy(FWD).applyQuaternion(q); }

/** Pitch of the nose above the horizon (rad). */
export function pitchOf(q: Quaternion) { return Math.asin(clamp(forwardOf(q, _t).y, -1, 1)); }

export function stepFlight(s: FlightState, inp: FlightInput, hull: HullDef, dt: number, assist: boolean, mods: FlightMods = { speedMul: 1, energyMul: 1 }) {
  const maxSpd = hull.maxSpeed * mods.speedMul;
  const boostSpd = hull.boostSpeed * mods.speedMul;
  const energyMax = hull.energy * mods.energyMul;
  const minSpd = hull.minSpeed;

  // throttle
  s.throttle = clamp(s.throttle + inp.throttleDelta * 0.55 * dt, assist ? 0.22 : 0, 1);
  s.boostLock = Math.max(0, s.boostLock - dt);
  const wantBoost = inp.boost && s.energy > 1 && s.boostLock <= 0 && hull.energy > 0;
  s.boosting = wantBoost;
  if (wantBoost) {
    s.energy -= 28 * dt;
    if (s.energy <= 0) { s.energy = 0; s.boostLock = 1.6; s.boosting = false; }
  } else s.energy = Math.min(energyMax, s.energy + 14 * dt * (inp.brake ? 1.4 : 1));

  let target = minSpd + (maxSpd - minSpd) * s.throttle;
  if (s.boosting) target = boostSpd;
  if (inp.brake) target = Math.max(minSpd * 0.55, target * 0.4);
  const a = hull.accel * (s.boosting ? 1.6 : 1);
  const dv = target - s.speed;
  s.speed += clamp(dv, -a * 1.3 * dt, a * dt);

  // stall: low speed reduces authority and gently drops the nose; never a death spiral
  const sr = s.speed / Math.max(1, minSpd);
  s.stall = clamp((1.15 - sr) / 0.6, 0, 1);
  const authority = (0.5 + 0.5 * clamp(s.speed / (maxSpd * 0.55), 0, 1)) * (1 - 0.45 * s.stall) * (inp.brake ? 1.25 : 1);

  const gain = 7;
  s.angPitch = damp(s.angPitch, inp.pitch * hull.pitchRate * authority, gain, dt);
  s.angYaw = damp(s.angYaw, inp.yaw * hull.yawRate * authority, gain, dt);
  s.angRoll = damp(s.angRoll, inp.roll * hull.rollRate, gain * 0.9, dt);

  forwardOf(s.quat, _f);
  let pitchBias = 0;
  if (s.stall > 0) pitchBias = -0.55 * s.stall; // nose drops, recoverable by pushing throttle
  // bank-to-turn feel: yaw also rolls the hull a little
  const rollExtra = s.angYaw * 0.35;
  // body-axis incremental rotation
  _q.identity();
  _qa.setFromAxisAngle(X, (s.angPitch + pitchBias) * dt); _q.multiply(_qa);
  _qa.setFromAxisAngle(Y, -s.angYaw * dt); _q.multiply(_qa);
  _qa.setFromAxisAngle(Z, -(s.angRoll + rollExtra) * dt); _q.multiply(_qa);
  s.quat.multiply(_q);

  if (assist) {
    // keep the horizon: level the wings when no roll input, softly limit extreme pitch
    forwardOf(s.quat, _f);
    _u.copy(Y).applyQuaternion(s.quat);
    _r.copy(X).applyQuaternion(s.quat);
    const rollAng = Math.atan2(_r.y, _u.y); // + when right wing is up
    const lev = (1 - Math.abs(inp.roll)) * (1 - Math.abs(inp.yaw) * 0.4) * clamp(1 - Math.abs(_f.y) * 0.6, 0.25, 1);
    _qa.setFromAxisAngle(_f, clamp(rollAng * 1.8 * lev * dt, -0.9 * dt * 3, 0.9 * dt * 3));
    s.quat.premultiply(_qa);
    const p = Math.asin(clamp(_f.y, -1, 1));
    const lim = 1.32;
    if (Math.abs(p) > lim) {
      _ax.copy(X).applyQuaternion(s.quat);
      _qa.setFromAxisAngle(_ax, (p > 0 ? -1 : 1) * (Math.abs(p) - lim) * 3 * dt);
      s.quat.premultiply(_qa);
    }
  }
  s.quat.normalize();

  forwardOf(s.quat, _f);
  _t.copy(_f).multiplyScalar(s.speed);
  // slide a little with momentum: velocity chases nose direction at `grip`; boost sticks harder
  const grip = hull.grip * (s.boosting ? 1.2 : 1) * (inp.brake ? 1.4 : 1);
  s.vel.lerp(_t, 1 - Math.exp(-grip * dt));
  s.vel.y -= s.stall * 9 * dt; // sag at stall
  s.pos.addScaledVector(s.vel, dt);
}
