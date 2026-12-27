/**
 * THE STORM AT THE EDGE OF THE WORLD.
 *
 * It resists, and never carries a player who is standing still (owner
 * 2026-08-16). On foot only the outward part of the motion is scrubbed. On the
 * board the storm BENDS the ride: outward speed becomes speed along the wall and
 * the view comes round with it, so a ride runs on instead of dying there.
 */

/** Outward scrub at full depth, m/s^2: a slow-down, never a one-frame step
 *  (figure.js and character.js read acceleration undamped). */
const EDGE_DECEL = 45;
/** How fast the wall turns the board and the view, rad/s at full depth. */
const EDGE_TURN = 2.6;

/** @param {any} c controller @param {any} rig @param {any} terrain @param {number} dt */
export function stormEdge(c, rig, terrain, dt) {
    if (!(dt > 0)) return;
    const x = c.position.x, z = c.position.z, e = terrain.edge01(x, z);
    if (e <= 0) return;
    const d = Math.sqrt(x * x + z * z);
    if (d < 1e-4) return;
    const ux = x / d, uz = z / d, v = c.velocity, out = v.x * ux + v.z * uz;
    if (out <= 0) return;
    const scrub = Math.min(out, EDGE_DECEL * e * e * dt);
    c.position.x -= ux * scrub * dt; c.position.z -= uz * scrub * dt;
    v.x -= ux * scrub; v.z -= uz * scrub;
    if (c.surf <= 0.5 || c.lockYaw !== null) return;
    // Along the wall, the way the ride already leans.
    const fx = Math.sin(c.facing), fz = -Math.cos(c.facing);
    const s = -fx * uz + fz * ux >= 0 ? 1 : -1, tx = -uz * s, tz = ux * s;
    // Turn first; the speed the wall took comes back along it.
    const before = Math.sqrt((v.x + ux * scrub) * (v.x + ux * scrub) + (v.z + uz * scrub) * (v.z + uz * scrub));
    const now = Math.sqrt(v.x * v.x + v.z * v.z);
    v.x += tx * (before - now); v.z += tz * (before - now);
    const lean = fx * ux + fz * uz;
    if (lean > 0) {
        const turn = (fx * tz - fz * tx >= 0 ? 1 : -1) * Math.min(EDGE_TURN * Math.sqrt(e) * dt, Math.asin(Math.min(1, lean)));
        c.facing += turn; rig.yaw += turn;
    }
}
