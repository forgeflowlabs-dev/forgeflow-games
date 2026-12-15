/**
 * Crater Kings — shared drive-step rules (`runtime/sim/drive.js`).
 *
 * Used by BOTH the live WASD driving preview (`runtime/main.js`) and the authoritative movement replay
 * (`MatchSim._resolveSimultaneousMovement3D`) so a path the player can drive locally is never rejected later.
 *
 * Rules (v11):
 *  - A step is refused if it climbs steeper than `maxClimb`.
 *  - A step is refused if it ends inside an obstacle circle (other tank / structure) AND does not move the
 *    tank further out of that circle. A tank that was knocked or slid to within the separation radius of
 *    another tank or a bunker can therefore ALWAYS drive away from it (before v11 every direction was blocked
 *    and the tank was stuck until the other tank moved).
 *  - `pickDriveStep` tries the requested direction, then ±25/50/75° slides, and finally, only if the tank is
 *    completely boxed in on every side, the least-steep escape step in the requested half-plane, so a tank
 *    can never be permanently wedged.
 */

export const SLIDE_OFFSETS_DEG = Object.freeze([25, -25, 50, -50, 75, -75]);

/**
 * @param {{sampleHeight:(x:number,z:number)=>number}} terrain
 * @param {Array<{x:number,z:number,r:number}>} obstacles
 */
export function canDriveStepTo(terrain, curX, curZ, nx, nz, maxClimb, obstacles = null, curY = null) {
  const d = Math.hypot(nx - curX, nz - curZ);
  if (d <= 1e-4) return false;
  if (obstacles) {
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      const nd = Math.hypot(o.x - nx, o.z - nz);
      if (nd < o.r) {
        const cd = Math.hypot(o.x - curX, o.z - curZ);
        if (nd <= cd + 1e-6) return false; // entering, or not escaping, the obstacle
      }
    }
  }
  const y0 = curY != null ? curY : terrain.sampleHeight(curX, curZ);
  const grade = (terrain.sampleHeight(nx, nz) - y0) / Math.max(0.05, d);
  return grade <= maxClimb;
}

/**
 * Pick the next drive step from (curX, curZ) toward unit direction (dirX, dirZ).
 * `clampFn(x, z)` maps a raw candidate to a legal position ({x, z, ...extra}); defaults to identity.
 * Returns the clamped candidate object (plus `slideDeg`, `escape` flags) or null when no step is possible.
 */
export function pickDriveStep(terrain, curX, curZ, dirX, dirZ, stepLen, maxClimb, obstacles = null, clampFn = null) {
  const clampXZ = clampFn || ((x, z) => ({ x, z }));
  const curY = terrain.sampleHeight(curX, curZ);
  const ok = (c) => canDriveStepTo(terrain, curX, curZ, c.x, c.z, maxClimb, obstacles, curY);

  const direct = clampXZ(curX + dirX * stepLen, curZ + dirZ * stepLen);
  if (ok(direct)) return Object.assign(direct, { slideDeg: 0, escape: false });

  const baseAng = Math.atan2(dirZ, dirX);
  for (const degOff of SLIDE_OFFSETS_DEG) {
    const rad = baseAng + (degOff * Math.PI) / 180;
    const spd = stepLen * Math.max(0.45, Math.cos((degOff * Math.PI) / 180));
    const cand = clampXZ(curX + Math.cos(rad) * spd, curZ + Math.sin(rad) * spd);
    if (ok(cand)) return Object.assign(cand, { slideDeg: degOff, escape: false });
  }

  // Boxed-in check: if ANY of 16 directions is drivable the player can simply steer there, so do nothing.
  const N = 16;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    const c = clampXZ(curX + Math.cos(a) * stepLen, curZ + Math.sin(a) * stepLen);
    if (ok(c)) return null;
  }

  // Truly wedged (every direction too steep / blocked): allow a slow crawl along the least-steep
  // direction within ±90° of the input that does not push deeper into an obstacle.
  let best = null;
  let bestGrade = Infinity;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    const ux = Math.cos(a);
    const uz = Math.sin(a);
    if (ux * dirX + uz * dirZ < 0) continue;
    const crawl = stepLen * 0.5;
    const c = clampXZ(curX + ux * crawl, curZ + uz * crawl);
    const d = Math.hypot(c.x - curX, c.z - curZ);
    if (d <= 1e-4) continue;
    if (!canDriveStepTo(terrain, curX, curZ, c.x, c.z, Infinity, obstacles, curY)) continue;
    const g = (terrain.sampleHeight(c.x, c.z) - curY) / d;
    if (g < bestGrade) {
      bestGrade = g;
      best = c;
    }
  }
  return best ? Object.assign(best, { slideDeg: null, escape: true }) : null;
}
