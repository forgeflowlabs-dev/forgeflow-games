// Missile lock-on. Pure: candidates in, updated lock state out.
import type { Vector3 } from 'three';
import type { LockState } from './types';

export interface LockCandidate { id: number; pos: Vector3 }
export interface LockParams { range: number; cone: number; time: number }

export const newLock = (): LockState => ({ target: -1, t: 0, locked: false });

/** Angle in radians between a forward vector and the direction to point p. */
export function angleTo(pos: Vector3, fwd: Vector3, p: Vector3): number {
  const dx = p.x - pos.x, dy = p.y - pos.y, dz = p.z - pos.z;
  const d = Math.hypot(dx, dy, dz) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (dx * fwd.x + dy * fwd.y + dz * fwd.z) / d)));
}

/**
 * Advance a lock by dt. The best candidate is the one nearest the nose inside the cone and range
 * with a clear line of sight. Holding the same target builds the lock; changing target restarts it;
 * leaving the (slightly widened) cone decays it.
 */
export function updateLock(
  lock: LockState, pos: Vector3, fwd: Vector3, cands: LockCandidate[], p: LockParams, dt: number,
  blocked: (c: LockCandidate) => boolean,
): LockState {
  let best: LockCandidate | null = null, bestA = p.cone;
  for (const c of cands) {
    const d = Math.hypot(c.pos.x - pos.x, c.pos.y - pos.y, c.pos.z - pos.z);
    if (d > p.range || d < 8) continue;
    const a = angleTo(pos, fwd, c.pos);
    if (a < bestA && !blocked(c)) { best = c; bestA = a; }
  }
  // stick with the current target while it stays in a widened cone
  if (lock.target >= 0) {
    const cur = cands.find((c) => c.id === lock.target);
    if (cur) {
      const d = Math.hypot(cur.pos.x - pos.x, cur.pos.y - pos.y, cur.pos.z - pos.z);
      if (d <= p.range * 1.1 && angleTo(pos, fwd, cur.pos) < p.cone * 1.35 && !blocked(cur)) best = cur;
    }
  }
  if (!best) {
    lock.t = Math.max(0, lock.t - dt / 0.45);
    if (lock.t <= 0) { lock.target = -1; lock.locked = false; }
    else if (lock.t < 1) lock.locked = false;
    return lock;
  }
  if (best.id !== lock.target) { lock.target = best.id; lock.t = 0; lock.locked = false; }
  lock.t = Math.min(1, lock.t + dt / Math.max(0.05, p.time));
  lock.locked = lock.t >= 1;
  return lock;
}
