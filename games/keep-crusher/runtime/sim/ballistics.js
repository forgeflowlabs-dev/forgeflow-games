/**
 * Keep Crusher — 3D Siege Launch Ballistics, 120Hz Symplectic Guide & Direct 3D Cursor Solver
 *
 * STRICT UX RULE:
 * - computeShortLaunchGuide ONLY previews the first 0.80 seconds of initial flight!
 * - NEVER compute or render a full landing trajectory arc or ground landing bullseye.
 */

import { SIEGE_ENGINES, WORKSHOP_UPGRADES } from '../data/siege_arsenal.js';

export const GRAVITY_Y = -18.0;
export const PHYSICS_SUBSTEP_DT = 1 / 120;
export const SIEGE_ORIGIN = [-26.0, 0.0, 0.0];
export const SHORT_GUIDE_DURATION_SEC = 0.8;
export const SHORT_GUIDE_STEPS = 16;

export function computeLaunchState({
  engineId = 'trebuchet',
  yawDeg = 0,
  pitchDeg = 34,
  tension = 0.78,
  upgrades = {},
  origin = SIEGE_ORIGIN
}) {
  const engine = SIEGE_ENGINES[engineId] || SIEGE_ENGINES.trebuchet;
  const clampedPitch = Math.max(engine.pitchRangeDeg[0], Math.min(engine.pitchRangeDeg[1], pitchDeg));
  const clampedYaw = Math.max(engine.yawRangeDeg[0], Math.min(engine.yawRangeDeg[1], yawDeg));
  const clampedTension = Math.max(0.25, Math.min(1.0, tension));

  const tensionRank = upgrades.tension || 0;
  const speedUpgradeMult = 1 + tensionRank * WORKSHOP_UPGRADES.tension.perLevelBonus;

  const speed = engine.baseLaunchSpeed * (0.38 + 0.62 * clampedTension) * speedUpgradeMult;
  const pitchRad = (clampedPitch * Math.PI) / 180;
  const yawRad = (clampedYaw * Math.PI) / 180;

  // Firing generally toward +X; yaw rotates in XZ plane (+yaw aims toward +Z, -yaw toward -Z)
  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);

  const dir = [cosP * cosY, sinP, cosP * sinY];

  // Compute exact 3D muzzle tip in local engine space (accounting for barrel elevation pivot!)
  let localMx = engine.muzzleOffset[0];
  let localMy = engine.muzzleOffset[1];
  let localMz = engine.muzzleOffset[2] || 0;
  if (engine.barrelPivot && engine.barrelLength) {
    localMx = engine.barrelPivot[0] + cosP * engine.barrelLength;
    localMy = engine.barrelPivot[1] + sinP * engine.barrelLength;
    localMz = engine.barrelPivot[2] || 0;
  }

  const spawnPos = [
    origin[0] + localMx * cosY - localMz * sinY,
    origin[1] + localMy,
    origin[2] + localMx * sinY + localMz * cosY
  ];

  const velocity = [dir[0] * speed, dir[1] * speed, dir[2] * speed];

  return {
    spawnPos,
    velocity,
    speed,
    yawDeg: clampedYaw,
    pitchDeg: clampedPitch,
    tension: clampedTension,
    direction: dir
  };
}

/**
 * Integrates ONLY 0.80s of initial flight from spawnPos using exact 120Hz Symplectic Euler
 * so the short launch guide matches the cannon-es rigid-body flight path 1:1!
 */
export function computeShortLaunchGuide(launchState, wind = [0, 0, 0], upgrades = {}) {
  const points = [];
  let [px, py, pz] = launchState.spawnPos;
  let [vx, vy, vz] = launchState.velocity;

  const tensionRank = upgrades.tension || 0;
  const windResist = Math.max(0.55, 1.0 - tensionRank * 0.06);
  const wx = (wind[0] || 0) * windResist * 0.65;
  const wz = (wind[2] || 0) * windResist * 0.65;

  const totalSubsteps = Math.round(SHORT_GUIDE_DURATION_SEC / PHYSICS_SUBSTEP_DT); // 96 substeps = 0.800s
  const sampleStride = Math.max(1, Math.round(totalSubsteps / SHORT_GUIDE_STEPS)); // every 6 substeps = 0.05s

  for (let step = 0; step <= totalSubsteps; step++) {
    if (step % sampleStride === 0 || step === totalSubsteps) {
      const t = step * PHYSICS_SUBSTEP_DT;
      const tNorm = Math.min(1, t / SHORT_GUIDE_DURATION_SEC);
      points.push({
        pos: [px, py, pz],
        alpha: step === totalSubsteps ? 0 : Number(Math.pow(1 - tNorm, 1.35).toFixed(3)),
        t: Number(t.toFixed(3))
      });
    }
    if (step < totalSubsteps) {
      vx += wx * PHYSICS_SUBSTEP_DT;
      vy += GRAVITY_Y * PHYSICS_SUBSTEP_DT;
      vz += wz * PHYSICS_SUBSTEP_DT;
      px += vx * PHYSICS_SUBSTEP_DT;
      py += vy * PHYSICS_SUBSTEP_DT;
      pz += vz * PHYSICS_SUBSTEP_DT;
    }
  }
  return points;
}

/**
 * Solves intuitive 3D Azimuth (yawDeg) & Vacuum Ballistic Elevation (pitchDeg) toward a 3D cursor world point.
 * - Wind is intentionally NOT auto-compensated so reading wind & the ~0.80s guide remains pure player skill!
 * - Rejects out-of-arc / behind-camp clicks (inSector: false) so off-target clicks never waste ammo!
 */
export function solveBallisticAimToPoint({
  engineId = 'trebuchet',
  targetPoint = [18.0, 3.0, 0.0],
  tension = 0.78,
  upgrades = {},
  origin = SIEGE_ORIGIN
}) {
  const engine = SIEGE_ENGINES[engineId] || SIEGE_ENGINES.trebuchet;
  const [tx, ty, tz] = targetPoint;

  const dxOrigin = tx - origin[0];
  const dzOrigin = tz - origin[2];

  // Require pointing forward across the siege line toward the moat / fortress!
  if (dxOrigin < 8.5) {
    return {
      inSector: false,
      outOfRange: false,
      reason: 'AIM FORWARD AT THE ENEMY KEEP'
    };
  }

  const rawYawDeg = (Math.atan2(dzOrigin, dxOrigin) * 180) / Math.PI;
  if (
    rawYawDeg < engine.yawRangeDeg[0] - 14 ||
    rawYawDeg > engine.yawRangeDeg[1] + 14
  ) {
    return {
      inSector: false,
      outOfRange: false,
      reason: 'OUTSIDE LAUNCHER FIRING ARC'
    };
  }

  const yawDeg = Math.max(engine.yawRangeDeg[0], Math.min(engine.yawRangeDeg[1], rawYawDeg));
  const g = Math.abs(GRAVITY_Y);

  // Two-pass refinement so barrel-pivot muzzle height matches solved pitchDeg cleanly
  let pitchDeg = engine.defaultPitchDeg || 32;
  let outOfRange = false;

  for (let pass = 0; pass < 2; pass++) {
    const ls = computeLaunchState({ engineId, yawDeg, pitchDeg, tension, upgrades, origin });
    const v = ls.speed;
    const v2 = v * v;
    const R = Math.max(2.0, Math.hypot(tx - ls.spawnPos[0], tz - ls.spawnPos[2]));
    const dY = ty - ls.spawnPos[1];

    const disc = v2 * v2 - g * (g * R * R + 2 * dY * v2);
    if (disc >= 0) {
      outOfRange = false;
      const sqrtD = Math.sqrt(disc);
      const lowRad = Math.atan((v2 - sqrtD) / (g * R));
      const highRad = Math.atan((v2 + sqrtD) / (g * R));
      if (engine.preferHighArc) {
        // Mortars naturally favor a steeper plunging siege arc while remaining responsive to cursor height
        const blendedDeg = ((lowRad * 0.62 + highRad * 0.38) * 180) / Math.PI;
        pitchDeg = blendedDeg;
      } else {
        pitchDeg = (lowRad * 180) / Math.PI;
      }
    } else {
      // Target is beyond current tension's max reach — smoothly elevate to optimal max-distance angle!
      outOfRange = true;
      const optRad = Math.atan2(v2, g * R);
      const skyLift = Math.max(0, (dY - 6.0) * 1.15);
      pitchDeg = (optRad * 180) / Math.PI + skyLift;
    }

    pitchDeg = Math.max(engine.pitchRangeDeg[0], Math.min(engine.pitchRangeDeg[1], pitchDeg));
  }

  return {
    inSector: true,
    outOfRange,
    yawDeg: Number(yawDeg.toFixed(2)),
    pitchDeg: Number(pitchDeg.toFixed(2))
  };
}
