/**
 * FIGHTING FROM THE BOARD, as a style of its own.
 *
 *   PASS    ride close by a foe at speed and get away unhurt: your next few
 *           seconds hit harder, and each different foe passed in a row adds to it.
 *   CARVE   ride through one: the edge of the board cuts it and throws the small
 *           ones aside. It costs speed on a big one, and a foe can only be cut so often.
 *
 * Being hit, stopping, or waiting too long ends the run. The price is going
 * near them; nothing here adds speed, so the ride itself is unchanged.
 */
import { ENEMY_MAX } from "./pool.js";

const N = ENEMY_MAX;
export const RIDE = Object.freeze({
    speed: 9, passM: 2.9, chainS: 5, step: 0.09, max: 5, mana: 4,
    cutSpeed: 9.5, cutPad: 0.55, cutDmg: 15, cutPoise: 22, cutEvery: 1.4, drag: 0.72,
});
const WORDS = ["", "pass", "pass x2", "pass x3", "pass x4", "pass x5"];

export class RidingStyle {
    /**
     * @param {any} enemies @param {any} registry @param {any} controller
     * @param {any} hits the damage pass: it steps this and reads `mult`
     */
    constructor(enemies, registry, controller, hits) {
        this.hits = hits || null;
        if (hits) hits.riding = this;
        this.e = enemies; this.reg = registry; this.c = controller;
        /** Links in the run, and seconds left on it. */
        this.chain = 0; this.left = 0;
        this._near = new Uint8Array(N); this._nearId = new Int32Array(N).fill(-1);
        this._cutAt = new Float32Array(N).fill(-9);
        this._lastId = -1; this._pulse = enemies.playerHurtPulse | 0;
        this._o = { poise: RIDE.cutPoise, cc: "knockback", ccMag: 5, dirX: 0, dirZ: 0, tag: "carve" };
        this.stats = { passes: 0, cuts: 0, best: 0, broken: 0 };
        /** @type {null|((n:number)=>void)} */
        this.onPass = null;
    }

    /** What every blow is worth now. */
    get mult() { return 1 + RIDE.step * this.chain; }

    _end() { if (this.chain > 0) { this.chain = 0; this.stats.broken++; } this._near.fill(0); this._lastId = -1; }

    /** After the registry's clock, before the spells land. @param {number} dt */
    update(dt) {
        if (dt <= 0) return;
        const e = this.e, reg = this.reg, c = this.c;
        if (e.playerHurtPulse !== this._pulse) { this._pulse = e.playerHurtPulse; this._end(); }
        if (this.left > 0) { this.left -= dt; if (this.left <= 0) this._end(); }
        const vx = c.velocity.x, vz = c.velocity.z, v = Math.sqrt(vx * vx + vz * vz);
        if (c.surf <= 0.5 || v < RIDE.speed * 0.6) { this._near.fill(0); return; }
        const px = c.position.x, pz = c.position.z;
        for (let i = 0; i < N; i++) {
            if (!e.alive[i]) { this._near[i] = 0; continue; }
            const s = reg.slot(e.id[i]);
            if (s < 0 || reg.hp[s] <= 0) { this._near[i] = 0; continue; }
            if (this._nearId[i] !== e.id[i]) { this._nearId[i] = e.id[i]; this._near[i] = 0; this._cutAt[i] = -9; }
            const dx = e.x[i] - px, dz = e.z[i] - pz, d = Math.sqrt(dx * dx + dz * dz) - reg.radius[s];
            const under = e.submerge[i] > 0.5;
            if (!under && v >= RIDE.cutSpeed && d < RIDE.cutPad && reg.time - this._cutAt[i] >= RIDE.cutEvery &&
                Math.abs(c.position.y - e.y[i]) < reg.height[s]) this._cut(i, s, dx, dz, vx / v, vz / v);
            if (!under && d < RIDE.passM && v >= RIDE.speed) this._near[i] = 1;
            else if (this._near[i] === 1 && d > RIDE.passM + 1) {
                this._near[i] = 0;
                // Away from it, still riding, and not hurt since: that was a pass.
                if (dx * vx + dz * vz < 0) this._pass(i, s);
            }
        }
    }

    _pass(i, s) {
        // The same foe over and over holds the run; it does not build it.
        const again = this._lastId === this.e.id[i] && this.reg.tier[s] < 5;
        this._lastId = this.e.id[i];
        if (!again || this.chain === 0) this.chain = Math.min(RIDE.max, this.chain + 1);
        this.left = RIDE.chainS;
        this.stats.passes++;
        if (this.chain > this.stats.best) this.stats.best = this.chain;
        if (typeof this.c.mana === "number") this.c.mana = Math.min(this.c.manaMax, this.c.mana + RIDE.mana);
        this.reg._event(3, s, 0, WORDS[this.chain]);
        if (this.onPass !== null) this.onPass(this.chain);
    }

    _cut(i, s, dx, dz, fx, fz) {
        const reg = this.reg, o = this._o, c = this.c;
        this._cutAt[i] = reg.time;
        // Thrown to the side it was on, and onward with the ride.
        const side = dx * -fz + dz * fx >= 0 ? 1 : -1;
        o.dirX = fx * 0.6 - fz * 0.8 * side; o.dirZ = fz * 0.6 + fx * 0.8 * side;
        const h = this.hits;       // the spells' own scale: level, boons, this run
        reg.damage(this.e.id[i], RIDE.cutDmg * (h ? h.damageMult * h._rm(s, 0) : this.mult), o);
        this.stats.cuts++;
        if (reg.tier[s] >= 3) { c.velocity.x *= RIDE.drag; c.velocity.z *= RIDE.drag; }
    }
}
