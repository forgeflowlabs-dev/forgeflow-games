/**
 * ARENA PROPS — the solid things a boss arena is built from, as pure state.
 * Rendered by world/arenaProps.js, which reads this and nothing else.
 *
 * Solid props push the player out and block a boss's charge; that is how the
 * Icewall is beaten, and how the Furnace's vent is hidden from.
 * THROWN props (boulder, slab) fly a ballistic arc and land where their hazard
 * was drawn, on the frame it goes live.
 */

export const PROP_MAX = 24;
export const PROP = Object.freeze({
    ICE_PILLAR: 0, BRASS_PILLAR: 1, ANVIL: 2, BOULDER: 3, SLAB: 4,
    GEYSER: 5, BANNER: 6, CORE: 7,
});

export class ArenaProps {
    /** @param {{heightAt:(x:number,z:number)=>number}} terrain */
    constructor(terrain) {
        this.terrain = terrain;
        const f = () => new Float32Array(PROP_MAX);
        this.on = new Uint8Array(PROP_MAX);
        this.kind = new Uint8Array(PROP_MAX);
        this.x = f(); this.y = f(); this.z = f(); this.yaw = f();
        /** Uniform scale, and the solid radius (0 = not solid). */
        this.scale = f(); this.radius = f();
        /** 0..1 rising out of the ground at the start of a fight. */
        this.rise = f();
        /** 0 = whole. > 0 = seconds since it broke; the renderer shatters it. */
        this.broken = f();
        /** 0..1 glow (a core lit, a pillar about to go). */
        this.glow = f();
        this.gen = new Uint16Array(PROP_MAX);
        // Flight: from (x0,y0,z0) to (x1,z1) over `dur`, apex `arc` metres up.
        this.flyT = f(); this.dur = f(); this.arc = f();
        this.x0 = f(); this.y0 = f(); this.z0 = f(); this.x1 = f(); this.z1 = f();
        /** One-frame edge: a thrown prop landed. */
        this.landed = new Uint8Array(PROP_MAX);
        /** One-frame edge: a prop broke. */
        this.shattered = new Uint8Array(PROP_MAX);
    }

    /** @returns {number} slot or -1 */
    add(kind, x, z, scale = 1, radius = 0, yaw = 0) {
        for (let i = 0; i < PROP_MAX; i++) {
            if (this.on[i]) continue;
            this.on[i] = 1; this.kind[i] = kind;
            this.x[i] = x; this.z[i] = z; this.y[i] = this.terrain.heightAt(x, z);
            this.scale[i] = scale; this.radius[i] = radius; this.yaw[i] = yaw;
            this.rise[i] = 0; this.broken[i] = 0; this.glow[i] = 0;
            this.dur[i] = 0; this.flyT[i] = 0;
            this.gen[i]++;
            return i;
        }
        return -1;
    }

    /** Throw a prop so it lands at (x1, z1) in `dur` seconds. */
    throwTo(kind, x0, y0, z0, x1, z1, dur, arc, scale = 1) {
        const i = this.add(kind, x0, z0, scale, 0);
        if (i < 0) return -1;
        this.rise[i] = 1;
        this.x0[i] = x0; this.y0[i] = y0; this.z0[i] = z0; this.y[i] = y0;
        this.x1[i] = x1; this.z1[i] = z1; this.dur[i] = dur; this.arc[i] = arc;
        return i;
    }

    shatter(i) {
        if (i < 0 || !this.on[i] || this.broken[i] > 0) return;
        this.broken[i] = 1e-3;
        this.radius[i] = 0;
        this.shattered[i] = 1;
    }

    clear() { this.on.fill(0); this.landed.fill(0); this.shattered.fill(0); }

    /** @param {number} dt */
    update(dt) {
        if (dt <= 0) return;
        for (let i = 0; i < PROP_MAX; i++) {
            this.landed[i] = 0;
            this.shattered[i] = 0;
            if (!this.on[i]) continue;
            if (this.rise[i] < 1) this.rise[i] = Math.min(1, this.rise[i] + dt / 1.1);
            if (this.broken[i] > 0) {
                this.broken[i] += dt;
                if (this.broken[i] > 1.4) this.on[i] = 0;
                continue;
            }
            if (this.dur[i] > 0) {
                this.flyT[i] += dt;
                const k = Math.min(1, this.flyT[i] / this.dur[i]);
                this.x[i] = this.x0[i] + (this.x1[i] - this.x0[i]) * k;
                this.z[i] = this.z0[i] + (this.z1[i] - this.z0[i]) * k;
                const g = this.terrain.heightAt(this.x1[i], this.z1[i]);
                this.y[i] = this.y0[i] + (g - this.y0[i]) * k + this.arc[i] * 4 * k * (1 - k);
                this.yaw[i] += dt * 2.4;
                if (k >= 1) { this.landed[i] = 1; this.dur[i] = 0; this.shatter(i); }
            }
        }
    }

    /** First solid prop a circle at (x,z) of radius r touches, or -1. */
    hit(x, z, r) {
        for (let i = 0; i < PROP_MAX; i++) {
            if (!this.on[i] || this.radius[i] <= 0) continue;
            const d = this.radius[i] + r;
            const dx = x - this.x[i], dz = z - this.z[i];
            if (dx * dx + dz * dz < d * d) return i;
        }
        return -1;
    }

    /** Push a mover out of every solid prop. @param {{x:number,z:number}} p */
    pushOut(p, r) {
        for (let i = 0; i < PROP_MAX; i++) {
            if (!this.on[i] || this.radius[i] <= 0) continue;
            const d = this.radius[i] + r;
            const dx = p.x - this.x[i], dz = p.z - this.z[i];
            const l2 = dx * dx + dz * dz;
            if (l2 >= d * d || l2 < 1e-6) continue;
            const l = Math.sqrt(l2);
            p.x = this.x[i] + dx / l * d;
            p.z = this.z[i] + dz / l * d;
        }
    }

    /**
     * How much of the arm a -> b is clear of solid props, 0..1 (the camera).
     * @param {number} pad metres kept from a prop's side @returns {number}
     */
    clearArm(ax, az, bx, bz, pad) {
        const dx = bx - ax, dz = bz - az, A = dx * dx + dz * dz;
        let best = 1;
        if (A < 1e-4) return best;
        for (let i = 0; i < PROP_MAX; i++) {
            if (!this.on[i] || this.radius[i] <= 0) continue;
            const r = this.radius[i] + pad, ox = ax - this.x[i], oz = az - this.z[i];
            const C = ox * ox + oz * oz - r * r;
            if (C <= 0) continue;                    // the player hugs it: no pull-in
            const B = ox * dx + oz * dz, D = B * B - A * C;
            if (B >= 0 || D <= 0) continue;
            const t = (-B - Math.sqrt(D)) / A;
            if (t < best) best = t;
        }
        return best;
    }

    /** Is the segment a -> b blocked by a solid prop? (cover) */
    blocks(ax, az, bx, bz) {
        const dx = bx - ax, dz = bz - az;
        const l2 = dx * dx + dz * dz || 1;
        for (let i = 0; i < PROP_MAX; i++) {
            if (!this.on[i] || this.radius[i] <= 0) continue;
            const t = ((this.x[i] - ax) * dx + (this.z[i] - az) * dz) / l2;
            if (t < 0.02 || t > 0.99) continue;
            const ex = ax + dx * t - this.x[i], ez = az + dz * t - this.z[i];
            if (ex * ex + ez * ez < this.radius[i] * this.radius[i]) return true;
        }
        return false;
    }
}
