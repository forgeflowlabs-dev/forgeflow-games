/* Grid Rush — drive.js
 * Pure driving model: fixed-timestep kart integration, steering input shaping,
 * soft wall response, AI steering, lap maths. No DOM, no audio, no FX — the game
 * applies those from the returned events. Depends only on three's Vector3, so it
 * runs headless in Node (tests/driving.test.mjs) exactly as it runs in the page.
 *
 * Why this file exists (see _reports/REVIEW_2026-12-07.md): steering was binary and
 * instantaneous, physics integrated with the raw frame delta, walls killed all speed,
 * and the road was a 220-gon. Everything here is integrated at SIM_HZ with
 * exponential (dt-exact) filters so a 30 Hz, 60 Hz and 144 Hz display all feed
 * the identical simulation.
 */
import * as THREE from 'three';
import { PHYSICS, TRACK_HALF_WIDTH } from './config.js';

export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;
/** Kart centre may go this far past the road edge before the barrier pushes back. */
export const WALL_LIMIT = TRACK_HALF_WIDTH + 0.8;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth01 = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Fixed-step accumulator. advance(frameDt, step) runs `step(SIM_DT)` as many
 * times as the elapsed time allows and returns the interpolation alpha (0..1)
 * between the previous and current sim state for rendering.
 */
export class FixedStepper {
  constructor(hz = SIM_HZ, maxSteps = 12) {
    this.h = 1 / hz;
    this.acc = 0;
    this.maxSteps = maxSteps;
    this.alpha = 0;
    this.steps = 0;
  }
  reset() {
    this.acc = 0;
    this.alpha = 0;
  }
  advance(frameDt, step) {
    // Ignore a stalled tab's giant delta instead of fast-forwarding the race.
    this.acc += clamp(frameDt, 0, this.h * this.maxSteps);
    let n = 0;
    // 1e-9 slack so 1/60 == exactly two 1/120 steps despite float rounding.
    while (this.acc >= this.h - 1e-9 && n < this.maxSteps) {
      step(this.h);
      this.acc -= this.h;
      n++;
    }
    if (this.acc < 0) this.acc = 0;
    this.steps = n;
    this.alpha = clamp(this.acc / this.h, 0, 1);
    return this.alpha;
  }
}

/**
 * Keyboard steering ramp: turns a digital -1/0/+1 key target into an analogue
 * value that eases in, returns to centre faster, and flips quickly on counter-
 * steer. `smoothing` 0 = near-instant (old feel), 1 = very gentle. Rates are
 * per-second so it is frame-rate independent.
 */
export function rampSteer(cur, target, h, smoothing = 0.5, speed01 = 0) {
  const s = clamp(smoothing, 0, 1);
  // Full lock takes ~0.10 s (s=0) .. ~0.38 s (s=1); a touch slower at speed so
  // highway corrections are fine-grained while hairpins at low speed stay quick.
  const rise = lerp(10, 2.6, s) * lerp(1.15, 0.85, clamp(speed01, 0, 1));
  const fall = lerp(11, 3.6, s);
  const flip = lerp(16, 7.0, s);
  let rate;
  if (target === 0) rate = fall;
  else if (cur !== 0 && Math.sign(target) !== Math.sign(cur)) rate = flip;
  else rate = rise;
  const d = target - cur;
  const stepMax = rate * h;
  if (Math.abs(d) <= stepMax) return target;
  // ease-in near the target: decelerate the last 25% so full lock isn't a corner
  const near = Math.abs(d) < 0.25 ? 0.6 + 1.6 * Math.abs(d) : 1;
  return cur + Math.sign(d) * stepMax * near;
}

/** Exponential smoothing toward a target, exact for any h. */
export function approach(cur, target, rate, h) {
  return target + (cur - target) * Math.exp(-rate * h);
}

/**
 * Analogue stick / mouse shaping: deadzone, rescale, response curve.
 * Returns -1..1.
 */
export function shapeAxis(v, deadzone = 0.1, curve = 1.35) {
  const a = Math.abs(v);
  if (a <= deadzone) return 0;
  const t = clamp((a - deadzone) / Math.max(1e-6, 1 - deadzone), 0, 1);
  return Math.sign(v) * Math.pow(t, curve);
}

/** Make sure a racer has every field the integrator needs (old saves / modes). */
export function ensureDriveState(r) {
  if (r._drive) return;
  r._drive = true;
  r.yawRate = r.yawRate || 0;
  r.slip = r.slip || 0;
  r.driftT = 0;
  r.driftDir = r.driftDir || 0;
  r.miniBoostT = 0;
  r.capCarry = 0;
  r.steerSm = 0;
  r.pitchVis = 0;
  r.rollVis = 0;
  r.wallT = 0;
  r._projHint = -1;
  r.burstOn = false;
  r.prevPos = r.position.clone();
  r.prevYaw = r.yaw;
}

export function forwardFromYaw(r) {
  // yaw 0 -> +Z; +yaw turns toward +X when viewed from above (= screen-left in the chase cam)
  r.forward.set(Math.sin(r.yaw), 0, Math.cos(r.yaw));
  r.right.set(Math.cos(r.yaw), 0, -Math.sin(r.yaw));
}

const EV = {
  jumped: false,
  wallImpact: 0,
  wallContact: false,
  wallSide: 0,
  driftStart: false,
  driftEnd: false,
  miniBoost: 0,
  burst: false,
};
function resetEvents() {
  EV.jumped = false;
  EV.wallImpact = 0;
  EV.wallContact = false;
  EV.wallSide = 0;
  EV.driftStart = false;
  EV.driftEnd = false;
  EV.miniBoost = 0;
  EV.burst = false;
  return EV;
}

const _v = new THREE.Vector3();
const mkSamp = () => ({
  pos: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
  side: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  s: 0,
  index: 0,
});
// scratch samples (no per-step allocation — 6 karts × 120 Hz)
const _sHere = mkSamp();
const _sLook = mkSamp();
const _sFar = mkSamp();

/**
 * One fixed step of kart physics.
 * c = { steer -1..1 (+ = left), throttle 0..1, brake 0..1, reverse 0..1,
 *       jump bool (edge), drift bool (held), burst bool (held) }
 * env = { track, rb (rubber-band cap multiplier), steerSens }
 * Returns a shared events object (copy what you need before the next call).
 */
export function integrateKart(r, c, h, env) {
  ensureDriveState(r);
  const ev = resetEvents();
  const P = PHYSICS;
  const v = r.vehicle;

  // ── timers ──────────────────────────────────────────────────────────────
  r.itemCooldown = Math.max(0, r.itemCooldown - h);
  r.stun = Math.max(0, r.stun - h);
  r._bumpT = Math.max(0, r._bumpT - h);
  r.hopCd = Math.max(0, r.hopCd - h);
  r.hazardIFrames = Math.max(0, r.hazardIFrames - h);
  r.wallT = Math.max(0, r.wallT - h);
  if (r.phaseTimer > 0) {
    r.phaseTimer -= h;
    if (r.phaseTimer <= 0) {
      r.phasing = false;
      r.speedMul = 1;
    }
  }
  if (r.veilTimer > 0) {
    r.veilTimer -= h;
    if (r.veilTimer <= 0) r.veil = false;
  }
  if (r.overclockTimer > 0) r.overclockTimer -= h;
  r.steerInvert = Math.max(0, r.steerInvert - h);

  // ── hop ─────────────────────────────────────────────────────────────────
  if (c.jump && !r.airborne && r.hopCd <= 0 && r.stun <= 0) {
    // Weight divisor capped so the heaviest chassis still clears the 1.4 m hazard line.
    r.vy = P.hopForce / Math.max(0.85, Math.min(1.2, v.weight));
    r.airborne = true;
    r.hopCd = P.hopCooldown;
    ev.jumped = true;
  }
  if (r.airborne || r.hopY > 0) {
    r.vy -= P.gravity * h;
    r.hopY += r.vy * h;
    if (r.hopY <= 0) {
      r.hopY = 0;
      r.vy = 0;
      r.airborne = false;
    }
  }

  // ── stunned: residual slide + gentle recovery thrust along the track ────
  if (r.stun > 0) {
    if (r.drifting) {
      r.drifting = false;
      r.driftT = 0;
    }
    r.velocity.multiplyScalar(Math.exp(-1.6 * h));
    const samp = env.track.sampleInto(r.trackS, _sHere);
    r.velocity.addScaledVector(samp.tangent, 8 * h);
    r.velocity.y = 0;
    r.yawRate = approach(r.yawRate, 0, 6, h);
    r.yaw += r.yawRate * h;
    forwardFromYaw(r);
    r.position.addScaledVector(r.velocity, h);
    groundAndWalls(r, env.track, h, ev);
    r.speed = r.velocity.length();
    r.slip = approach(r.slip, 0, 6, h);
    r.burstOn = false;
    return ev;
  }

  let steer = clamp(c.steer || 0, -1, 1);
  if (r.steerInvert > 0) steer = -steer;
  const throttle = clamp(c.throttle || 0, 0, 1);

  const maxSp = P.maxSpeed * v.speed * r.speedMul * (r.overclockTimer > 0 ? 1.18 : 1);
  forwardFromYaw(r);
  const fwd = r.velocity.dot(r.forward);
  const speed = Math.hypot(r.velocity.x, r.velocity.z);
  const sp01 = clamp(speed / maxSp, 0, 1);

  // ── drift: held button + steer at speed; predictable arc, charge -> mini-boost
  const driftHeld = !!c.drift;
  if (!r.drifting) {
    if (driftHeld && fwd > P.driftMinSpeed && Math.abs(steer) > 0.3) {
      r.drifting = true;
      r.driftDir = Math.sign(steer);
      r.driftT = 0;
      ev.driftStart = true;
    }
  } else if (!driftHeld || fwd < P.driftMinSpeed * 0.6) {
    // release: reward a held drift with a short boost (tiers by hold time)
    if (driftHeld === false && r.driftT >= P.driftTier1) {
      r.miniBoostT = r.driftT >= P.driftTier2 ? P.miniBoostLong : P.miniBoostShort;
      ev.miniBoost = r.miniBoostT;
    }
    r.drifting = false;
    r.driftT = 0;
    ev.driftEnd = true;
  }
  if (r.drifting) r.driftT += h;
  r.slip = approach(r.slip, r.drifting ? 1 : 0, 9, h);

  // ── steering → yaw rate with inertia (ease-in/out), speed-sensitive ───────
  let rate =
    lerp(P.steerBase, P.steerHighSpeed, sp01) *
    v.handle *
    (env.steerSens ?? 1) *
    (r.airborne ? 0.55 : 1);
  let steerEff = steer;
  if (r.drifting) {
    // Always arcs INTO the drift; steer only tightens (toward) or widens (away).
    steerEff = r.driftDir * clamp(0.72 + 0.5 * steer * r.driftDir, 0.3, 1.22);
    rate *= P.driftSteerMul;
  }
  // No pirouettes at a standstill; reversing steers like a real car.
  const lowSpeed = smooth01(Math.abs(fwd) / P.lowSpeedSteer);
  const dirSign = fwd < -0.5 ? -1 : 1;
  const targetYawRate = steerEff * rate * Math.max(0.12, lowSpeed) * (Math.abs(fwd) < 0.3 ? 0 : 1) * dirSign;
  r.yawRate = approach(r.yawRate, targetYawRate, P.yawResponse, h);
  r.yaw += r.yawRate * h;
  forwardFromYaw(r);

  // ── longitudinal forces ──────────────────────────────────────────────────
  const fwd01 = clamp(r.velocity.dot(r.forward) / maxSp, 0, 1.5);
  // Thrust tapers over the last ~15% so top speed is approached smoothly.
  const taper = 1 - 0.75 * smooth01((fwd01 - 0.82) / 0.18);
  const accel = P.accel * v.accel * throttle * taper;
  r.velocity.addScaledVector(r.forward, accel * h);

  if (c.brake > 0) {
    const f = r.velocity.dot(r.forward);
    if (f > 0) {
      const dv = Math.min(f, P.brake * c.brake * 0.4 * h);
      r.velocity.addScaledVector(r.forward, -dv);
    }
    r.velocity.multiplyScalar(Math.exp(-P.brake * 0.025 * c.brake * h));
  }
  if (c.reverse > 0) {
    r.velocity.addScaledVector(r.forward, -P.reverseAccel * v.accel * c.reverse * h);
  }

  // ── lateral grip (exponential, dt-exact): slides a little, drifts a lot ──
  const latVel = r.velocity.dot(r.right);
  const gripRate = lerp(P.gripRate * Math.sqrt(v.handle), P.driftGripRate, r.slip);
  r.velocity.addScaledVector(r.right, -latVel * (1 - Math.exp(-gripRate * h)));

  // ── turbine / burst / overclock / mini-boost ─────────────────────────────
  const wantBurst = !!c.burst && r.turbine > 2 && !r.airborne;
  const overclocking = r.overclockTimer > 0 && !r.airborne;
  const tMul = v.turbineMul || 1;
  if (wantBurst) {
    r.turbine = Math.max(0, r.turbine - P.turbineDrain * h);
    r.velocity.addScaledVector(r.forward, P.accel * 0.85 * P.burstMul * h);
  } else if (overclocking) {
    r.velocity.addScaledVector(r.forward, P.accel * 0.7 * h);
    r.turbine = Math.min(P.turbineMax, r.turbine + P.turbineRegen * 0.5 * h * tMul);
  } else {
    r.turbine = Math.min(
      P.turbineMax,
      r.turbine + (P.turbineRegen * h + (r.drifting ? P.turbineDriftGain * h : 0)) * tMul
    );
  }
  let mini = false;
  if (r.miniBoostT > 0) {
    r.miniBoostT = Math.max(0, r.miniBoostT - h);
    if (!r.airborne) r.velocity.addScaledVector(r.forward, P.accel * 0.8 * h);
    mini = true;
  }
  r.burstOn = wantBurst || overclocking || mini;
  ev.burst = wantBurst;

  // ── drag (dt-exact) + reverse cap ────────────────────────────────────────
  r.velocity.multiplyScalar(Math.exp(-P.dragRate * h));
  r.velocity.y = 0;
  const along = r.velocity.dot(r.forward);
  if (along < -P.reverseMax * v.speed) {
    r.velocity.addScaledVector(r.forward, -along - P.reverseMax * v.speed);
  }

  // ── speed cap: hard when entering, but boosted speed bleeds off smoothly ─
  const boosted = wantBurst || mini;
  const cap = maxSp * (boosted ? P.burstMul : 1) * (env.rb ?? 1);
  // capCarry remembers a recent higher cap and relaxes toward the current one,
  // so letting go of SHIFT eases you back to top speed instead of a 1-frame snap.
  r.capCarry = Math.max(cap, approach(r.capCarry || 0, cap, P.capRelax, h));
  const effCap = Math.max(cap, r.capCarry);
  r.speed = r.velocity.length();
  if (r.speed > effCap && along > 0) {
    r.velocity.multiplyScalar(effCap / r.speed);
    r.speed = effCap;
  }

  // ── integrate + ground follow + soft walls ───────────────────────────────
  r.position.addScaledVector(r.velocity, h);
  groundAndWalls(r, env.track, h, ev);
  r.speed = r.velocity.length();

  // ── visual lean / pitch targets (smoothed, rendered with interpolation) ──
  const leanTarget = -steerEff * (r.drifting ? 0.5 : 0.22) * (0.35 + 0.65 * sp01);
  r.roll = approach(r.roll || 0, leanTarget, 7, h);
  return ev;
}

/**
 * Project onto the road, follow its height, advance trackS, and resolve the
 * barrier: depenetrate fully, remove only the into-wall velocity (+tiny bounce),
 * apply Coulomb-style scrape friction, and steer the nose along the wall so a
 * glancing hit becomes a slide instead of a stop.
 */
export function groundAndWalls(r, track, h, ev = resetEvents()) {
  const proj = track.project(r.position, r._projHint ?? -1);
  r._projHint = proj.sampleIndex;
  const L = track.totalLength;
  let ds = proj.s - r._lastS;
  if (ds > L * 0.5) ds -= L;
  if (ds < -L * 0.5) ds += L;
  r.trackS += ds;
  r._lastS = proj.s;
  r.lateral = proj.lateral;

  const side = proj.side;
  const lim = WALL_LIMIT;
  if (Math.abs(r.lateral) > lim) {
    const sgn = Math.sign(r.lateral);
    const over = Math.abs(r.lateral) - lim;
    r.position.addScaledVector(side, -sgn * over);
    const vn = r.velocity.dot(side) * sgn; // into-wall speed
    if (vn > 0) {
      r.velocity.addScaledVector(side, -sgn * vn * (1 + PHYSICS.wallRestitution));
      // scrape friction proportional to the impact (glancing = almost free)
      _v.copy(r.velocity);
      const vt = _v.length();
      if (vt > 1e-4) {
        const loss = Math.min(vt, vn * PHYSICS.wallFriction);
        r.velocity.multiplyScalar((vt - loss) / vt);
      }
      // swing the nose toward the wall tangent (the direction we're sliding)
      const tDir = r.velocity.dot(proj.tangent) >= 0 ? 1 : -1;
      const wantYaw = Math.atan2(proj.tangent.x * tDir, proj.tangent.z * tDir);
      // small instant share only — the continuous alignment below does the rest,
      // so a hard hit never snaps the heading (and the camera) in one step
      const k = clamp(vn * 0.012, 0, 0.18);
      r.yaw += wrapAngle(wantYaw - r.yaw) * k;
      r.yawRate *= 1 - k;
      forwardFromYaw(r);
      ev.wallImpact = Math.max(ev.wallImpact, vn);
      r.wallT = 0.12;
    }
    // While scraping with the nose pointed into the barrier, keep easing it
    // parallel (otherwise grip re-aims the velocity into the wall every step and
    // the scrape friction grinds the kart down).
    const noseIn = (r.forward.x * side.x + r.forward.z * side.z) * sgn;
    if (noseIn > 0.02) {
      const fd = r.forward.x * proj.tangent.x + r.forward.z * proj.tangent.z >= 0 ? 1 : -1;
      const along = Math.atan2(proj.tangent.x * fd, proj.tangent.z * fd);
      r.yaw += wrapAngle(along - r.yaw) * (1 - Math.exp(-12 * h));
      forwardFromYaw(r);
    }
    ev.wallContact = true;
    ev.wallSide = sgn;
    r.lateral = sgn * lim;
  }
  // informational only — the barrier is the boundary, there is no off-road cap now
  r.onTrack = Math.abs(r.lateral) < TRACK_HALF_WIDTH + 1.2;

  r.roadY = proj.y;
  r.position.y = proj.y + PHYSICS.hoverHeight + r.hopY;
  // visual pitch from the road slope along the nose
  const slope = proj.tangent.y * (r.forward.dot(proj.tangent) >= 0 ? 1 : -1);
  r.pitchVis = approach(r.pitchVis || 0, -Math.asin(clamp(slope, -0.9, 0.9)), 10, h);
  return ev;
}

/**
 * AI controller (pure). Aims at a look-ahead point on its racing lane, eases
 * off for sharp bends, and turns around if it ever ends up facing backwards.
 * `laneOffset` = desired lateral metres (hazard avoidance etc. already added).
 */
export function aiControl(r, track, laneOffset, out = {}) {
  ensureDriveState(r);
  const spd = Math.max(0, r.velocity.dot(r.forward));
  const lookAhead = 14 + spd * 0.55;
  const here = track.sampleInto(r.trackS, _sHere);
  const look = track.sampleInto(r.trackS + lookAhead, _sLook);
  const far = track.sampleInto(r.trackS + lookAhead + 60, _sFar);
  const lane = clamp(laneOffset, -TRACK_HALF_WIDTH * 0.72, TRACK_HALF_WIDTH * 0.72);
  const tx = look.pos.x + look.side.x * lane - r.position.x;
  const tz = look.pos.z + look.side.z * lane - r.position.z;
  const desiredYaw = Math.atan2(tx, tz);
  const err = wrapAngle(desiredYaw - r.yaw);
  const facing = r.forward.x * here.tangent.x + r.forward.z * here.tangent.z;

  // bend severity ahead → lift
  const bend = Math.acos(clamp(look.tangent.x * far.tangent.x + look.tangent.z * far.tangent.z, -1, 1));
  const skill = r.skill || 1;
  let throttle = clamp(0.75 + skill * 0.3, 0, 1);
  if (bend > 0.35 && spd > 40) throttle *= 0.75;

  let target = clamp(err * 2.2 - (r.yawRate || 0) * 0.12, -1, 1);
  let reverse = 0;
  if (facing < -0.2) {
    // wrong way: full lock toward the track direction, keep moving
    target = err >= 0 ? 1 : -1;
    throttle = 0.7;
  }
  // smooth like a human thumb — no single-frame snaps
  r.steerSm = approach(r.steerSm || 0, target, 10, SIM_DT);
  out.steer = r.steerSm;
  out.throttle = throttle;
  out.brake = 0;
  out.reverse = reverse;
  out.facing = facing;
  return out;
}

/** Lap number (1-based) for a cumulative trackS. trackS < 0 is the grid (lap 1). */
export function lapFromS(trackS, L) {
  return Math.max(1, Math.floor(trackS / L) + 1);
}
