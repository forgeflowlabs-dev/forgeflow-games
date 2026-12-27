/**
 * LOCK-ON — the camera lock, the aim that goes with it, and the soft aim that
 * stands in when nothing is locked.
 *
 * `combat/targeting.js` owns WHICH body is selected (`targetId`: TAB, the
 * bars, the minimap pip). This module owns what a selection DOES:
 *
 *   camera   while a target is held the rig turns to keep it in frame. It is
 *            applied through `rig.lockHook`, after mouse look and before the
 *            arm is composed, so there is exactly one writer of yaw/pitch.
 *   aim      `pointOf()` is what a bolt is thrown at (the LEAD stays where it
 *            already was, spellHits.js `aimAssist`); `groundAt()` gives a placed
 *            spell the ground under the body; `flatDir()` gives the wave and
 *            the arc a heading from the PLAYER, not the camera.
 *   switch   a sideways mouse flick moves the lock to the next body on that
 *            side; a kill hands the lock to the nearest body in view.
 *   soft     with no lock, `softId` names the body the bolt assist would bend
 *            toward, so the reticle can show it before the shot.
 *
 * Bosses can expose a weak point: `focus` maps a registry id to a world point
 * (an exposed core, an open visor) and every aim above prefers it.
 *
 * Allocation-free after construction. A no-op at dt 0.
 */

import { input } from "../core/input.js";

/** Metres. Beyond the bolt's 40 m leash, so a lock can lead an approach. */
export const LOCK_RANGE = 60;
/** Losing a lock takes more distance than gaining one, or it flickers. */
const LOCK_BREAK = 70;
/** Seconds behind a ridge before the lock lets go. */
const LOS_GRACE_S = 2.5;
/** Soft aim: half-angle added to the body's own angular size, radians. */
const SOFT_CONE = 0.062;
const SOFT_RANGE = 25;   // the bolt assist's own reach (spellHits.js)
/** F takes the body nearest the crosshair inside this half-angle. */
/** rad: how far off the crosshair a boss may be and still beat a helper on it. */
const BOSS_PULL = 0.1;
const PICK_CONE = 0.75;
/** Mouse travel, radians, that reads as a flick rather than drift. */
const FLICK_RAD = 0.17;
const FLICK_DECAY = 7;
const FLICK_CD_S = 0.32;
/** Camera chase rates, 1/s. */
const YAW_RATE = 7.5;
const PITCH_RATE = 5;
const PITCH_LO = -0.34;
const PITCH_HI = 0.46;
/** Highest a tall target's head may stand above the middle of the view, rad. */
const HEAD_ROOM = 0.25;
const LOS_STEPS = 9;

const wrap = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
};
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

const _p = new Float32Array(3);

export class LockOn {
    /**
     * @param {{targeting:any, registry:any, controller:any, rig:any,
     *          terrain:any}} o
     */
    constructor(o) {
        this.targeting = o.targeting;
        this.registry = o.registry;
        this.controller = o.controller;
        this.rig = o.rig;
        this.terrain = o.terrain;

        /** The camera is held on `targeting.targetId`. */
        this.active = false;
        /** Soft-aim candidate when nothing is locked, or -1. */
        this.softId = -1;
        /** @type {Map<number, {x:number,y:number,z:number}>} weak points. */
        this.focus = new Map();
        /** Off = no soft aim at all (accessibility / purist option). */
        this.softAim = true;
        /** Camera chase multiplier (settings). 0 = lock marks, never turns. */
        this.cameraStrength = 1;

        this._flick = 0;
        this._flickCd = 0;
        this._losLost = 0;
        // Where the held body last stood, so a kill can hand the lock on.
        this._lastX = 0; this._lastZ = 0;
        this._heldId = -1;
        this.stats = { locks: 0, switches: 0, handoffs: 0, losBreaks: 0 };

        this.rig.lockHook = (dt) => this._camera(dt);
    }

    /** The id every aim prefers: the lock, else the soft candidate. */
    get aimId() {
        return this.targeting.targetId >= 0 ? this.targeting.targetId : this.softId;
    }

    /**
     * After `targeting.update` (TAB has already moved the selection).
     * @param {number} dt
     */
    update(dt) {
        if (dt <= 0) return;
        const t = this.targeting;
        const reg = this.registry;

        if (this._flickCd > 0) this._flickCd -= dt;

        // The held body is gone. A KILL hands the lock to the next fight; a
        // body that merely walked away does not.
        if (this._heldId >= 0 && t.targetId < 0 && !input.targetCycle &&
            this.active) {
            const s = reg.slot(this._heldId);
            if (s < 0 || reg.hp[s] <= 0) {
                const next = this._nearestTo(this._lastX, this._lastZ, 20);
                if (next >= 0) { this._take(next); this.stats.handoffs++; }
            }
        }

        if (input.lockPressed) {
            if (t.targetId >= 0) this.release();
            else {
                const id = this._pick(PICK_CONE, LOCK_RANGE, BOSS_PULL);
                if (id >= 0) { this._take(id); this.stats.locks++; }
            }
        }

        this.active = t.targetId >= 0;
        this._heldId = t.targetId;

        if (this.active) {
            const s = reg.slot(t.targetId);
            if (s >= 0) {
                this._lastX = reg.x[s];
                this._lastZ = reg.z[s];
                const c = this.controller.position;
                const far = Math.hypot(reg.x[s] - c.x, reg.z[s] - c.z);
                this._losLost = this._sees(s) ? 0 : this._losLost + dt;
                if (far > LOCK_BREAK || this._losLost > LOS_GRACE_S) {
                    if (far <= LOCK_BREAK) this.stats.losBreaks++;
                    this.release();
                }
            }
        }
        this.softId = this.active || !this.softAim
            ? -1 : this._pick(SOFT_CONE, SOFT_RANGE);
        this.controller.lockYaw = this.active ? this._yawTo(t.targetId) : null;
        if (this.active) {
            const c = this.controller.position;
            this.controller.lockDist = Math.hypot(this._lastX - c.x, this._lastZ - c.z);
        }
    }

    /** Let go of the target. @returns {void} */
    release() {
        this.targeting.clear();
        this.active = false;
        this._heldId = -1;
        this._losLost = 0;
        this._flick = 0;
        this.controller.lockYaw = null;
    }

    /**
     * Ground point under the locked body for a placed spell, pulled back along
     * the line to `range` when it is out of reach. LOCK ONLY: a placed spell
     * without a lock belongs to the crosshair.
     * @returns {boolean}
     */
    groundAt(out, range) {
        const id = this.targeting.targetId;
        const s = id >= 0 ? this.registry.slot(id) : -1;
        if (s < 0) return false;
        const c = this.controller.position;
        let dx = this.registry.x[s] - c.x, dz = this.registry.z[s] - c.z;
        const d = Math.hypot(dx, dz);
        if (d > range) { dx *= range / d; dz *= range / d; }
        out[0] = c.x + dx;
        out[2] = c.z + dz;
        out[1] = this.terrain.heightAt(out[0], out[2]);
        return true;
    }

    /** Flat unit heading player -> locked body. @returns {boolean} */
    flatDir(out) {
        const id = this.targeting.targetId;
        const s = id >= 0 ? this.registry.slot(id) : -1;
        if (s < 0) return false;
        const c = this.controller.position;
        const dx = this.registry.x[s] - c.x, dz = this.registry.z[s] - c.z;
        const d = Math.hypot(dx, dz);
        if (d < 1e-3) return false;
        out[0] = dx / d;
        out[1] = dz / d;
        return true;
    }

    /** The reticle's world point. @returns {boolean} */
    pointOf(id, out) { return this._point(id, out); }

    // ------------------------------------------------------------- internals

    _take(id) {
        this.targeting.select(id);
        this.active = true;
        this._heldId = id;
        this._losLost = 0;
        this._flick = 0;
    }

    /** @returns {boolean} */
    _point(id, out) {
        const reg = this.registry;
        const s = reg.slot(id);
        if (s < 0) return false;
        const f = this.focus.get(id);
        if (f) { out[0] = f.x; out[1] = f.y; out[2] = f.z; return true; }
        out[0] = reg.x[s];
        out[1] = reg.y[s] + reg.height[s] * 0.58;
        out[2] = reg.z[s];
        return true;
    }

    _hostile(s) {
        const reg = this.registry;
        return reg.hp[s] > 0 && (reg.kind[s] === "enemy" || reg.kind[s] === "boss");
    }

    /** Terrain line of sight, player's eye to the body's chest. */
    _sees(s) {
        const reg = this.registry;
        const c = this.controller.position;
        const x0 = c.x, y0 = c.y + 1.6, z0 = c.z;
        const x1 = reg.x[s], y1 = reg.y[s] + reg.height[s] * 0.8, z1 = reg.z[s];
        for (let i = 1; i < LOS_STEPS; i++) {
            const t = i / LOS_STEPS;
            const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
            if (this.terrain.heightAt(x, z) > y0 + (y1 - y0) * t + 0.4) return false;
        }
        return true;
    }

    /**
     * Best body near the crosshair: angle first, distance as the tie-break.
     * Measured from the CAMERA, since that is what the player is pointing.
     */
    _pick(cone, range, bossPull = 0) {
        const reg = this.registry;
        const e = this.rig.camera.position;
        const f = this.rig.forward;
        const c = this.controller.position;
        let best = -1, bestS = Infinity;
        for (let s = 0; s < reg.count; s++) {
            if (!this._hostile(s)) continue;
            const d = Math.hypot(reg.x[s] - c.x, reg.z[s] - c.z);
            if (d > range) continue;
            const id = reg.idOf[s];
            this._point(id, _p);
            const dx = _p[0] - e.x, dy = _p[1] - e.y, dz = _p[2] - e.z;
            const l = Math.hypot(dx, dy, dz) || 1;
            const cos = (dx * f.x + dy * f.y + dz * f.z) / l;
            const ang = Math.acos(clamp(cos, -1, 1));
            const own = Math.atan2(Math.max(reg.radius[s], reg.height[s] * 0.4), l);
            if (ang > cone + own) continue;
            // Asked for a lock in a boss fight, the boss wins a near thing.
            const score = Math.max(0, ang - own) + d * 0.004 -
                (reg.kind[s] === "boss" ? bossPull : 0);
            if (score < bestS && this._sees(s)) { bestS = score; best = id; }
        }
        return best;
    }

    /** Nearest visible hostile to a point. */
    _nearestTo(x, z, r) {
        const reg = this.registry;
        let best = -1, bd = r * r;
        for (let s = 0; s < reg.count; s++) {
            if (!this._hostile(s)) continue;
            const dx = reg.x[s] - x, dz = reg.z[s] - z;
            const d = dx * dx + dz * dz;
            if (d < bd && this._sees(s)) { bd = d; best = reg.idOf[s]; }
        }
        return best;
    }

    /** Next body to one side of the held one, by bearing from the player. */
    _side(dir) {
        const reg = this.registry;
        const cur = this._yawTo(this.targeting.targetId);
        if (cur === null) return -1;
        let best = -1, bd = 1.6;
        for (let s = 0; s < reg.count; s++) {
            const id = reg.idOf[s];
            if (id === this.targeting.targetId || !this._hostile(s)) continue;
            const c = this.controller.position;
            if (Math.hypot(reg.x[s] - c.x, reg.z[s] - c.z) > LOCK_RANGE) continue;
            const off = wrap(this._yawTo(id) - cur) * dir;
            if (off > 0.01 && off < bd && this._sees(s)) { bd = off; best = id; }
        }
        return best;
    }

    _yawTo(id) {
        const s = this.registry.slot(id);
        if (s < 0) return null;
        const c = this.controller.position;
        return Math.atan2(this.registry.x[s] - c.x, -(this.registry.z[s] - c.z));
    }

    /** `rig.lockHook`: runs inside `rig.update`, after mouse look. */
    _camera(dt) {
        if (!this.active || dt <= 0) return;
        const id = this.targeting.targetId;
        if (!this._point(id, _p)) return;
        const rig = this.rig;

        // Flick to switch. Accumulates fast travel and forgets slow drift.
        this._flick = this._flick * Math.exp(-FLICK_DECAY * dt) + input.lookX;
        if (this._flickCd <= 0 && Math.abs(this._flick) > FLICK_RAD) {
            const next = this._side(Math.sign(this._flick));
            this._flick = 0;
            this._flickCd = FLICK_CD_S;
            if (next >= 0) {
                this._take(next);
                this.stats.switches++;
                if (!this._point(next, _p)) return;
            }
        }

        const dx = _p[0] - rig.pivot.x;
        const dy = _p[1] - rig.pivot.y;
        const dz = _p[2] - rig.pivot.z;
        const flat = Math.hypot(dx, dz);
        // At arm's length a body's bearing swings wildly: ease off, or circling
        // something at touching distance whips the view round.
        const near = clamp((flat - 0.8) / 3.2, 0, 1) * this.cameraStrength;
        if (near <= 0) return;
        const wantYaw = Math.atan2(dx, -dz);
        // Look slightly down on the fight, so the ground tells stay in frame.
        let wantPitch = -Math.atan2(dy, Math.max(flat, 3)) + 0.13;
        // Something tall: step back from it, and keep its head in the frame.
        const s = this.registry.slot(id), tall = this.registry.height[s];
        if (tall > 3) {
            rig.armWant = Math.min(2.6, (tall - 3) * 0.95);
            const head = this.registry.y[s] + tall - rig.pivot.y;
            const up = Math.atan2(head, Math.max(flat, 3) + rig.distance + rig.armWant);
            wantPitch = Math.min(wantPitch, HEAD_ROOM - up);
        }
        wantPitch = clamp(wantPitch, PITCH_LO, PITCH_HI);
        rig.yaw += wrap(wantYaw - rig.yaw) * (1 - Math.exp(-YAW_RATE * near * dt));
        rig.pitch += (wantPitch - rig.pitch) *
            (1 - Math.exp(-PITCH_RATE * near * dt));
    }
}
