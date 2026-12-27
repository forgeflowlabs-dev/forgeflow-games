/**
 * BOSS HAZARDS — every shape a boss can put on the ground, as pure state.
 *
 * One rule holds for all of them: what is DRAWN is what is TESTED. The renderer
 * (vfx/hazardFx.js) reads these arrays and nothing else, so a player who learns
 * the picture has learned the hit box.
 *
 *   DISC   a circle.              r
 *   RING   an expanding shock front, r0 -> r over `active`; JUMP it (`half` =
 *          the front's half thickness, m)
 *   CONE   a sector.              r, half = half angle (rad), yaw
 *   LINE   a strip from (x,z) along yaw.  len, half = half width (m)
 *
 * Life:  TELE (fills 0..1, harmless) -> ACTIVE (hits) -> LINGER (fades; burns
 * only if `burn` > 0) -> free. A disc, cone or line hits ONCE unless `tick` > 0.
 *
 * Damage goes through `hurt(dmg, x, z)`, which is the enemy runtime's own gate:
 * the dodge's i-frames, the grace window and invulnerability all apply.
 * Allocation-free, deterministic, a strict no-op at dt 0.
 */

export const HAZ_MAX = 32;
export const HAZ = Object.freeze({ DISC: 0, RING: 1, CONE: 2, LINE: 3 });
export const HAZ_STATE = Object.freeze({ FREE: 0, TELE: 1, ACTIVE: 2, LINGER: 3 });
/** Look families for the renderer. */
export const HAZ_TINT = Object.freeze({ ICE: 0, SAND: 1, FIRE: 2, SAFE: 3 });

/** Feet this high clear a RING front or a low strip (a jump peaks at 0.62 m,
 *  an ollie at 1.1 m). */
const CLEAR_H = 0.2;
/** The player's own footprint, m. */
const PLAYER_PAD = 0.3;

const wrap = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
};

const DISC_O = { kind: 0, x: 0, z: 0, r: 0, tele: 0, dmg: 0, tint: 0 };

export class Hazards {
    /**
     * @param {any} controller
     * @param {(dmg:number, x:number, z:number)=>void} hurt
     */
    constructor(controller, hurt) {
        this.controller = controller;
        this.hurt = hurt;
        const f = () => new Float32Array(HAZ_MAX);
        this.state = new Uint8Array(HAZ_MAX);
        this.kind = new Uint8Array(HAZ_MAX);
        this.tint = new Uint8Array(HAZ_MAX);
        /** 1 = airborne feet clear it. */
        this.jumpable = new Uint8Array(HAZ_MAX);
        this.x = f(); this.z = f(); this.yaw = f();
        this.r0 = f(); this.r = f(); this.half = f(); this.len = f();
        /** Seconds in the current state, and the three durations. */
        this.t = f(); this.tele = f(); this.active = f(); this.linger = f();
        this.dmg = f(); this.tick = f(); this.burn = f();
        this._next = f();
        this._hit = new Uint8Array(HAZ_MAX);
        /** 0..1 fill of the tell; 1 on the frame it goes live. */
        this.fill = f();
        /** 0..1 through ACTIVE, and 1..0 through LINGER. For the renderer. */
        this.live = f();
        /** Spawn counter: a new value = a new hazard in this slot. */
        this.gen = new Uint16Array(HAZ_MAX);
        /** Edges for sound and particles, valid for one frame. */
        this.fired = new Uint8Array(HAZ_MAX);
        this.stats = { spawned: 0, hits: 0, dropped: 0 };
    }

    /**
     * @param {{kind:number,x:number,z:number,yaw?:number,r?:number,r0?:number,
     *   half?:number,len?:number,tele:number,active?:number,linger?:number,
     *   dmg:number,tick?:number,burn?:number,jumpable?:boolean,tint?:number}} o
     * @returns {number} slot, or -1 (full)
     */
    add(o) {
        for (let i = 0; i < HAZ_MAX; i++) {
            if (this.state[i]) continue;
            this.state[i] = HAZ_STATE.TELE;
            this.kind[i] = o.kind;
            this.tint[i] = o.tint || 0;
            this.jumpable[i] = o.jumpable || o.kind === HAZ.RING ? 1 : 0;
            this.x[i] = o.x; this.z[i] = o.z; this.yaw[i] = o.yaw || 0;
            this.r0[i] = o.r0 || 0; this.r[i] = o.r || 0;
            this.half[i] = o.half || (o.kind === HAZ.RING ? 0.5 : 1);
            this.len[i] = o.len || 0;
            this.t[i] = 0;
            this.tele[i] = o.tele;
            this.active[i] = o.active || 0.12;
            this.linger[i] = o.linger || 0.35;
            this.dmg[i] = o.dmg;
            this.tick[i] = o.tick || 0;
            this.burn[i] = o.burn || 0;
            this._next[i] = 0;
            this._hit[i] = 0;
            this.fill[i] = 0; this.live[i] = 0;
            this.gen[i]++;
            this.stats.spawned++;
            return i;
        }
        this.stats.dropped++;
        return -1;
    }

    /** A plain one-hit disc, without an options object (the field uses this
     *  every few seconds). Same slot rules as `add`. */
    addDisc(x, z, r, tele, dmg, tint) {
        DISC_O.x = x; DISC_O.z = z; DISC_O.r = r; DISC_O.tele = tele;
        DISC_O.dmg = dmg; DISC_O.tint = tint;
        return this.add(DISC_O);
    }

    /** Free one slot (a pillar shattered, a scar was quenched). */
    remove(i) { if (i >= 0) this.state[i] = 0; }

    clear() { this.state.fill(0); this.fired.fill(0); }

    /** Where a RING's front is now, m. */
    front(i) {
        return this.r0[i] + (this.r[i] - this.r0[i]) * Math.min(1, this.t[i] / this.active[i]);
    }

    /**
     * Is (x, z) inside the shape? The ONE geometry test.
     * @param {number} i @param {number} x @param {number} z @param {number} pad
     */
    inside(i, x, z, pad) {
        const dx = x - this.x[i], dz = z - this.z[i];
        switch (this.kind[i]) {
            case HAZ.DISC: {
                const r = this.r[i] + pad;
                return dx * dx + dz * dz <= r * r;
            }
            case HAZ.RING:
                return Math.abs(Math.hypot(dx, dz) - this.front(i)) <= this.half[i] + pad;
            case HAZ.CONE: {
                const d = Math.hypot(dx, dz);
                if (d > this.r[i] + pad || d < this.r0[i] - pad) return false;
                if (d < 0.6) return this.r0[i] <= 0;
                return Math.abs(wrap(Math.atan2(dx, -dz) - this.yaw[i])) <=
                    this.half[i] + Math.atan2(pad, d);
            }
            default: {
                const fx = Math.sin(this.yaw[i]), fz = -Math.cos(this.yaw[i]);
                const along = dx * fx + dz * fz;
                const side = Math.abs(dx * -fz + dz * fx);
                return along >= -pad && along <= this.len[i] + pad && side <= this.half[i] + pad;
            }
        }
    }

    /**
     * Optional shelter test, set by a fight whose arena has cover.
     * @type {((i:number, x:number, z:number)=>boolean)|null}
     */
    shelter = null;

    /** @param {number} dt */
    update(dt) {
        if (dt <= 0) return;
        const c = this.controller;
        const px = c.position.x, pz = c.position.z;
        for (let i = 0; i < HAZ_MAX; i++) {
            this.fired[i] = 0;
            if (!this.state[i]) continue;
            this.t[i] += dt;
            if (this.state[i] === HAZ_STATE.TELE) {
                this.fill[i] = Math.min(1, this.t[i] / this.tele[i]);
                if (this.t[i] < this.tele[i]) continue;
                this.state[i] = HAZ_STATE.ACTIVE;
                this.t[i] -= this.tele[i];
                this.fill[i] = 1;
                this.fired[i] = 1;
            }
            if (this.state[i] === HAZ_STATE.ACTIVE) {
                this.live[i] = Math.min(1, this.t[i] / this.active[i]);
                this._test(i, px, pz, this.dmg[i], this.tick[i], dt);
                if (this.t[i] < this.active[i]) continue;
                this.state[i] = HAZ_STATE.LINGER;
                this.t[i] = 0;
                this._next[i] = 0.5;
                continue;
            }
            this.live[i] = 1 - Math.min(1, this.t[i] / this.linger[i]);
            if (this.burn[i] > 0) this._test(i, px, pz, this.burn[i], 0.5, dt);
            if (this.t[i] >= this.linger[i]) this.state[i] = HAZ_STATE.FREE;
        }
    }

    _test(i, px, pz, dmg, tick, dt) {
        if (dmg <= 0) return;
        if (tick > 0) {
            this._next[i] -= dt;
            if (this._next[i] > 0) return;
        } else if (this._hit[i]) return;
        const c = this.controller;
        // A RING front can cross the player between two frames: widen by its step.
        const pad = PLAYER_PAD + (this.kind[i] === HAZ.RING
            ? (this.r[i] - this.r0[i]) / this.active[i] * dt * 0.5 : 0);
        if (!this.inside(i, px, pz, pad)) return;
        if (this.jumpable[i] && c.airHeight > CLEAR_H) return;
        if (this.shelter !== null && this.shelter(i, px, pz)) return;
        this._next[i] = tick;
        // A ring that has been through you is spent even if a dodge ate it.
        this._hit[i] = 1;
        this.stats.hits++;
        this.hurt(dmg, this.x[i], this.z[i]);
    }
}
