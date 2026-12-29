/**
 * What a pack does TOGETHER. `encounters.js` places a pack in the shape
 * `packs.js` gives it and enlists each body here; from then on this file hands
 * a body its order for the frame, and any body without one (a bounty, a boss's
 * help, a test spawn) keeps the brain it always had in `enemies.js`.
 *
 * An order never hurts anyone by itself: attacks, tokens and warnings stay in
 * `enemies.js`. The exceptions are the ride-through and the eruption, which are
 * pack moves, and both put their mark on the ground first.
 *
 * Nothing here runs away. A pack whose leader falls stands dazed and open, or
 * loses its temper; either way it is back on you in a couple of seconds.
 */
import { sfx } from "../audio/sfx.js";
import { rngNext, rngSeed } from "../core/rng.js";
import { HAZ, HAZ_STATE } from "./bosses/hazards.js";
import { PROP } from "./bosses/props.js";
import { JOB, PLAN } from "./packs.js";
import { ENEMY_MAX } from "./pool.js";

const N = ENEMY_MAX;
const K = 4;             // the director's two slots, then the garrisons' two

// Before the fight: the pack walks its shape in, so you see it whole.
const MARCH_MS = 3.4, MARCH_STOP_M = 22, MARCH_MAX_M = 55;
/** The pause between being seen and the plan starting. */
const BEAT_S = 0.8;
const ROLL_S = 0.1;      // each next body joins this much later
// The line.
const LINE_MS = 2.1, LINE_FAR_MS = 4.2, LINE_STOP_M = 5.5, LINE_TURN = 1.1, LINE_REACH_M = 2.6;
const COVER_BACK_M = 5, COVER_MIN_M = 11;
// The flank.
const FLANK_M = 12, FLANK_ANG = 1.75, FLANK_MIN_S = 1.6, FLANK_MAX_S = 6.5;
// The ride.
const RIDE_RING_M = 17, RIDE_TELL_S = 0.9, RIDE_OVER_M = 11, RIDE_MAX_M = 40, RIDE_MIN_MS = 15;
const RIDE_HALF_M = 1.15, RIDE_GAP_S = 1.5, RIDE_REST_S = 2.6, RIDE_FALL_S = 1.5;
// Under the surface.
const DIVE_MS = 10.5, DIVE_RING_M = 4, DIVE_MARK_S = 0.7, DIVE_R = 1.5, DIVE_AGAIN_M = 17, DIVE_AGAIN_S = 5;
/** How near the bait you can get before the ground opens; mounds wake sooner. */
const BAIT_M = 12, MOUND_M = 24;
// The rite.
const RITE_S = 13, RITE_R = 6.5, RITE_DMG = 2.2;
const REEL_S = 2.2, REEL_BROKEN_S = 1.6, RAGE_S = 8, RAGE_PACE = 1.25;
const AURA_M = 16, AURA_PACE = 1.12, BANNER_SCALE = 0.62;
const CALL_AFTER_S = 1.2;

const LINE = { kind: HAZ.LINE, x: 0, z: 0, yaw: 0, half: RIDE_HALF_M, len: 0, tele: RIDE_TELL_S, active: 1, linger: 0.25, dmg: 0, tint: 0 };
const _j = { x: 0, y: 0, z: 0 };

export class Squads {
    /** @param {import("./enemies.js").Enemies} e */
    constructor(e) {
        this.e = e;
        const f = () => new Float32Array(N), u = () => new Uint8Array(N);
        /** Pack slot of each body, -1 = on its own. */
        this.of = new Int8Array(N).fill(-1);
        this.job = u();
        this.right = f(); this.fwd = f();
        /** Order phase, its clock, and which way round this body goes. */
        this.ph = u(); this.pt = f(); this.side = new Int8Array(N);
        this.rest = f();
        this.vx = f(); this.vz = f();
        this.struck = u();
        this.nth = u();
        /** Where a BACK body should stand (`cover`). */
        this.px = 0; this.pz = 0;
        /** Called when a lookout's call goes through: (pack slot) => void. */
        this.onCall = null;
        this.time = 0;
        this._rng = new Uint32Array([rngSeed(0x53, 0x51, 0x55, 0x41)]);
        this.k = [];
        for (let k = 0; k < K; k++) {
            this.k.push({
                pack: null, flip: 1, live: 0, joined: 0, hot: false, t: 0, x: 0, z: 0, yaw: 0, walked: 0,
                lead: -1, leadId: -1, flag: -1, flagId: -1, prop: -1, propGen: 0,
                reel: 0, rage: 0, rideAt: 0, called: false, rite: 0, haz: -1, hazGen: 0,
            });
        }
    }

    // ------------------------------------------------------------- the roster

    /** A new pack in slot `k`, standing at (x, z) and facing (px, pz). */
    begin(k, pack, x, z, px, pz, flip = 1) {
        const q = this.k[k];
        for (let i = 0; i < N; i++) if (this.of[i] === k) this.of[i] = -1;
        this._dropMarks(q);
        q.pack = pack; q.flip = flip; q.live = 0; q.joined = 0; q.hot = false; q.t = 0;
        q.x = x; q.z = z; q.yaw = Math.atan2(px - x, -(pz - z)); q.walked = 0;
        q.lead = q.leadId = q.flag = q.flagId = -1;
        q.reel = q.rage = q.rideAt = 0; q.called = false; q.rite = 0;
    }

    /** Body `i` takes place `n` of the pack in slot `k`; n < 0 = called in late. */
    join(i, k, n) {
        const q = this.k[k], P = q.pack, e = this.e;
        if (P === null) return;
        this.of[i] = k;
        const own = n >= 0 && n < P.jobs.length;
        const job = own ? P.jobs[n] : JOB.PACK;
        this.job[i] = job;
        this.right[i] = own ? P.right[n] * q.flip : (q.joined % 3 - 1) * 3;
        this.fwd[i] = own ? P.fwd[n] : -6;
        this.ph[i] = 0; this.pt[i] = 0; this.vx[i] = this.vz[i] = 0; this.struck[i] = 0;
        this.rest[i] = 0;
        this.nth[i] = q.joined++;
        this.side[i] = this.right[i] < 0 ? -1 : this.right[i] > 0 ? 1 : (this.nth[i] & 1 ? 1 : -1);
        q.live++;
        e.yaw[i] = q.yaw;
        if (own && n === P.lead) { q.lead = i; q.leadId = e.id[i]; }
        if (own && n === P.banner) {
            q.flag = i; q.flagId = e.id[i];
            if (e.props !== null && !(e.fight !== null && e.fight.on)) {
                q.prop = e.props.add(PROP.BANNER, e.x[i], e.z[i], BANNER_SCALE, 0, 0);
                if (q.prop >= 0) q.propGen = e.props.gen[q.prop];
            }
        }
        if (job === JOB.LURK || job === JOB.DIVE) e.bury(i);
        // Called in late, or the pack was spotted before this one had stood up.
        if (!own || q.hot) this._rouse(i, 0.2 + 0.15 * (this.nth[i] % 4), q.pack.plan === PLAN.AMBUSH);
    }

    /** Body `i` is gone without dying (despawned, cleared, slot reused). */
    drop(i) {
        const k = this.of[i];
        if (k < 0) return;
        this.of[i] = -1;
        const q = this.k[k];
        q.live--;
        if (q.lead === i) q.lead = -1;       // the pool gives this place to somebody else
        if (q.flag === i) this._dropFlag(q, false);
        if (q.haz >= 0 && this.job[i] === JOB.RITE) this._dropRite(q);
        if (q.live <= 0) this._dropMarks(q);
    }

    /** Body `i` was killed. */
    fell(i) {
        const k = this.of[i];
        if (k < 0) return;
        const q = this.k[k], P = q.pack, led = q.lead === i;
        if (q.flag === i) this._dropFlag(q, true);
        this.drop(i);
        if (!led || q.live <= 0) return;
        q.lead = -1;
        if (P.fall === "rage") this._rage(q, k);
        else if (P.fall === "reel") this._reel(q, k, REEL_S);
    }

    _dropFlag(q, broke) {
        const p = this.e.props;
        if (q.prop >= 0 && p !== null && p.gen[q.prop] === q.propGen && p.on[q.prop]) {
            if (broke) p.shatter(q.prop); else p.on[q.prop] = 0;
        }
        q.prop = q.flag = -1;
    }
    _dropRite(q) {
        const h = this.e.hazards;
        if (q.haz >= 0 && h !== null && h.gen[q.haz] === q.hazGen && h.state[q.haz] === HAZ_STATE.TELE) h.remove(q.haz);
        q.haz = -1;
    }
    _dropMarks(q) { if (q.prop >= 0) this._dropFlag(q, false); if (q.haz >= 0) this._dropRite(q); }

    // ------------------------------------------------------- moods the pack has

    _reel(q, k, s) {
        q.reel = this.time + s;
        const e = this.e;
        for (let i = 0; i < N; i++) {
            if (this.of[i] !== k || !e.alive[i]) continue;
            e.halt(i);
            if (this.job[i] === JOB.PASS) this._endRide(i, 0);
        }
    }
    _rage(q, k) {
        q.rage = this.time + RAGE_S;
        for (let i = 0; i < N; i++) if (this.of[i] === k && this.e.alive[i]) this.e.cd[i] = Math.min(this.e.cd[i], 0.2);
        sfx.trigger("enemy_windup", q.x, this.e.terrain.heightAt(q.x, q.z) + 1, q.z);
    }

    /** In the middle of something, or a rider: no stones from this one. */
    busy(i) {
        const k = this.of[i];
        return k >= 0 && (this.job[i] === JOB.PASS || this.job[i] === JOB.RITE || this.time < this.k[k].reel);
    }

    /** Dazed by the loss of its leader, or by a broken rite. */
    reeling(i) { const k = this.of[i]; return k >= 0 && this.time < this.k[k].reel; }

    /** Speed multiplier from the pack's mood and its banner. */
    pace(i) {
        const k = this.of[i];
        if (k < 0) return 1;
        const q = this.k[k];
        return (this.time < q.rage ? RAGE_PACE : 1) * (this.bannered(i) ? AURA_PACE : 1);
    }

    /** Is a living banner standing over this body? (never its own bearer) */
    bannered(i) {
        const k = this.of[i];
        if (k < 0) return false;
        const f = this.k[k].flag, e = this.e;
        if (f < 0 || f === i || !e.alive[f] || e.id[f] !== this.k[k].flagId) return false;
        const dx = e.x[i] - e.x[f], dz = e.z[i] - e.z[f];
        return dx * dx + dz * dz < AURA_M * AURA_M;
    }

    // ---------------------------------------------------------------- waking up

    /** Someone in body `i`'s pack has seen the player: they all have. */
    alert(i) {
        const k = this.of[i];
        if (k < 0) return;
        const q = this.k[k], e = this.e;
        if (q.hot) return;
        q.hot = true; q.t = 0; q.rideAt = this.time + BEAT_S;
        const ambush = q.pack.plan === PLAN.AMBUSH;
        for (let j = 0; j < N; j++) {
            if (this.of[j] !== k || !e.alive[j]) continue;
            this.pt[j] = 0;
            const job = this.job[j];
            if (j !== i || job === JOB.LURK || job === JOB.DIVE) this._rouse(j, 0.15 + ROLL_S * this.nth[j], ambush);
        }
    }

    /** One body of a woken pack: up on its feet, or on its way underground. */
    _rouse(j, t, ambush) {
        const job = this.job[j];
        if (job === JOB.LURK || job === JOB.DIVE) {
            this.ph[j] = 0;
            this.e.dive(j);
            this.pt[j] = -ROLL_S * this.nth[j] * (ambush ? 0.6 : 2);
        } else this.e.wake(j, t);
    }

    /**
     * An idle body's walk in formation. @returns {boolean} true: it is walking
     */
    march(i, u, dt) {
        const k = this.of[i];
        if (k < 0) return false;
        this._place(i, this.k[k]);
        const e = this.e;
        e.homeX[i] = this.px; e.homeZ[i] = this.pz;
        const dx = this.px - e.x[i], dz = this.pz - e.z[i], d = Math.sqrt(dx * dx + dz * dz);
        if (d < 0.5) { e._face(i, Math.sin(this.k[k].yaw), -Math.cos(this.k[k].yaw), dt * 0.3); return false; }
        const v = Math.min(MARCH_MS + d * 0.4, u.speed);
        e._face(i, dx / d, dz / d, dt * 0.4);
        e._move(i, dx / d, dz / d, v, dt);
        return true;
    }

    /** May this idle body notice the player by itself yet? The bait does not
     *  look up until you are close: that is what makes it bait. */
    blind(i, dist) { return this.of[i] >= 0 && this.job[i] === JOB.BAIT && dist > BAIT_M; }

    /** Body `i`'s place in the shape, into `px`/`pz`. */
    _place(i, q) {
        const s = Math.sin(q.yaw), c = Math.cos(q.yaw);
        this.px = q.x + c * this.right[i] + s * this.fwd[i];
        this.pz = q.z + s * this.right[i] - c * this.fwd[i];
    }

    // --------------------------------------------------------------- each frame

    /** @param {number} dt > 0 */
    update(dt) {
        this.time += dt;
        const e = this.e, p = e.controller.position;
        for (let k = 0; k < K; k++) {
            const q = this.k[k];
            if (q.live <= 0) continue;
            const dx = p.x - q.x, dz = p.z - q.z, d = Math.sqrt(dx * dx + dz * dz) || 1;
            const plan = q.pack.plan;
            if (!q.hot) {
                if (plan !== PLAN.AMBUSH && plan !== PLAN.RITE && d > MARCH_STOP_M && q.walked < MARCH_MAX_M) {
                    const s = MARCH_MS * dt;
                    q.x += dx / d * s; q.z += dz / d * s; q.walked += s;
                    this._turn(q, dx, dz, LINE_TURN * 0.5, dt);
                }
                if (d < (plan === PLAN.AMBUSH ? BAIT_M : plan === PLAN.DIVE ? MOUND_M : 0)) this._wakeAny(k);
            } else {
                q.t += dt;
                this._turn(q, dx, dz, LINE_TURN, dt);
                if (q.t > BEAT_S && this.time > q.reel && plan !== PLAN.RITE && d > LINE_STOP_M) {
                    const s = (d > 20 ? LINE_FAR_MS : LINE_MS) * dt;
                    q.x += dx / d * s; q.z += dz / d * s;
                }
                if (this._cold(k)) { q.hot = false; q.walked = MARCH_MAX_M; }
            }
            if (q.prop >= 0) this._carry(q);
            if (q.haz >= 0) this._rite(q, k);
        }
    }

    _turn(q, dx, dz, rate, dt) {
        let a = Math.atan2(dx, -dz) - q.yaw;
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        const m = rate * dt;
        q.yaw += a > m ? m : a < -m ? -m : a;
    }

    _wakeAny(k) {
        for (let i = 0; i < N; i++) {
            if (this.of[i] === k && this.e.alive[i]) { this.e.wake(i, 0.1); this.alert(i); return; }
        }
    }

    /** Has every body gone back to standing about? */
    _cold(k) {
        for (let i = 0; i < N; i++) if (this.of[i] === k && this.e.alive[i] && !this.e.resting(i)) return false;
        return true;
    }

    /** The banner rides on its bearer's back. */
    _carry(q) {
        const e = this.e, P = e.props, i = q.flag;
        if (P.gen[q.prop] !== q.propGen || !P.on[q.prop] || i < 0) { q.prop = -1; return; }
        const s = Math.sin(e.yaw[i]), c = -Math.cos(e.yaw[i]), u = e.units[e.unitOf[i]];
        let x = e.x[i], z = e.z[i];
        if (e.vis !== null && e.vis.jointAt && e.vis.jointAt(i, "Spine", _j)) { x = _j.x; z = _j.z; }
        P.x[q.prop] = x - s * u.radius * 0.75;
        P.z[q.prop] = z - c * u.radius * 0.75;
        P.y[q.prop] = e.y[i] + 0.1;
        P.yaw[q.prop] = -e.yaw[i];
        P.rise[q.prop] = 1;
    }

    // --------------------------------------------------------------- the orders

    /**
     * This frame's order for a body in combat.
     * @returns {boolean} true: it was carried out, skip the body's own brain
     */
    order(i, u, dist, ux, uz, spd, staggered, dt) {
        const k = this.of[i];
        if (k < 0) return false;
        const q = this.k[k], e = this.e;
        if (this.time < q.reel) {
            e._requestClip(i, 3, -1);                    // the "hit" clip
            return true;
        }
        const job = this.job[i];
        if (q.t < BEAT_S && dist > 6 && job !== JOB.DIVE && job !== JOB.LURK) {
            e._requestClip(i, i === q.lead ? e._alarmClip(u) : 0, -1);
            return true;
        }
        if (i === q.lead && q.pack.call !== null && !q.called && q.t > CALL_AFTER_S && !staggered) {
            q.called = true;
            e.raiseAlarm(i);
            return true;
        }
        switch (job) {
            case JOB.FRONT: return this._front(i, u, q, dist, spd, staggered, dt);
            case JOB.BACK: return this._back(i, u, q, k, dist, ux, uz, spd, dt);
            case JOB.FLANK: return this._flank(i, u, q, k, dist, ux, uz, spd, dt);
            case JOB.PASS: return this._pass(i, u, q, dist, ux, uz, spd, staggered, dt);
            case JOB.LURK:
            case JOB.DIVE: return this._under(i, u, dist, dt);
            case JOB.RITE: return this._holdRite(i, u, q, dt);
            default: return false;
        }
    }

    /** Hold a place in the line and walk it forward; fight what reaches it. */
    _front(i, u, q, dist, spd, staggered, dt) {
        const e = this.e;
        if (dist <= u.reach + LINE_REACH_M || e.token[i] === 1) return false;
        this._place(i, q);
        e.homeX[i] = this.px; e.homeZ[i] = this.pz;
        const dx = this.px - e.x[i], dz = this.pz - e.z[i], d = Math.sqrt(dx * dx + dz * dz);
        if (d > 0.6) {
            const v = Math.min(spd * 1.3, LINE_MS + d);
            e._requestClip(i, v > u.speed * 0.9 ? 2 : u.walkClip, -1);
            e._move(i, dx / d, dz / d, v, dt);
        } else e._requestClip(i, 0, -1);
        if (e.cd[i] <= 0 && !staggered) e._tryAttack(i, u, dist, u.gap > 0 && dist > u.reach * 2);
        return true;
    }

    /** Is there someone for body `i` to stand behind? Sets `px`/`pz` if so. */
    cover(i) {
        const k = this.of[i];
        if (k < 0 || this.job[i] !== JOB.BACK) return false;
        const e = this.e, p = e.controller.position;
        let best = -1, bd = 1e9;
        for (let j = 0; j < N; j++) {
            if (this.of[j] !== k || !e.alive[j] || j === i) continue;
            const job = this.job[j];
            if (job !== JOB.FRONT && job !== JOB.PACK && job !== JOB.LURK) continue;
            const dx = e.x[j] - e.x[i], dz = e.z[j] - e.z[i];
            const d = dx * dx + dz * dz + (job === JOB.FRONT ? 0 : 400);
            if (d < bd) { bd = d; best = j; }
        }
        if (best < 0) return false;
        // Behind the FRONT it stands behind that body; behind a loose pack, only on
        // the pack's side of the player, or it would chase each imp round.
        let dx, dz, d;
        if (this.job[best] === JOB.FRONT) { dx = e.x[best] - p.x; dz = e.z[best] - p.z; }
        else { dx = this.k[k].x - p.x; dz = this.k[k].z - p.z; }
        d = Math.sqrt(dx * dx + dz * dz);
        if (d < 1) return false;
        dx /= d; dz /= d;
        const r = Math.max(COVER_MIN_M, Math.min(d, 18) + COVER_BACK_M), s = this.right[i] * 0.7;
        this.px = p.x + dx * r - dz * s;
        this.pz = p.z + dz * r + dx * s;
        return true;
    }

    /** Casters stand in cover through their own brain. Anyone else back here
     *  (a bearer) keeps behind the line and only fights when cornered. */
    _back(i, u, q, k, dist, ux, uz, spd, dt) {
        if (u.caster || dist < 4.5 || !this.cover(i)) return false;
        const e = this.e;
        const dx = this.px - e.x[i], dz = this.pz - e.z[i], d = Math.sqrt(dx * dx + dz * dz);
        if (d > 1.2) {
            e._requestClip(i, d > 5 ? 2 : u.walkClip, -1);
            e._move(i, dx / d, dz / d, d > 5 ? spd : spd * 0.6, dt);
        } else e._requestClip(i, 0, -1);
        return true;
    }

    /** Get out to the side, and go when the player's hands or eyes are busy. */
    _flank(i, u, q, k, dist, ux, uz, spd, dt) {
        if (this.ph[i] === 1) return false;
        const e = this.e, c = e.controller, p = c.position;
        this.pt[i] += dt;
        const t = this.pt[i];
        let go = t > FLANK_MAX_S + this.nth[i] * 0.7 || dist < 3.5;
        if (!go && t > FLANK_MIN_S && dist < FLANK_M + 5) {
            const away = Math.sin(c.facing) * -ux - Math.cos(c.facing) * -uz < 0;
            go = away || e.registry.casting === true || this._engaged(k, i);
        }
        if (go) {
            this.ph[i] = 1;
            e.commit(i);
            return false;
        }
        const a = Math.atan2(q.x - p.x, -(q.z - p.z)) - this.side[i] * FLANK_ANG;
        const dx = p.x + Math.sin(a) * FLANK_M - e.x[i], dz = p.z - Math.cos(a) * FLANK_M - e.z[i];
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d > 1) {
            // Round the player, not through them.
            let mx = dx / d, mz = dz / d;
            if (dist < FLANK_M - 2) { mx -= ux * 0.9; mz -= uz * 0.9; const l = Math.sqrt(mx * mx + mz * mz) || 1; mx /= l; mz /= l; }
            e._requestClip(i, e.cloaked[i] ? e._stealthClip(u) : 2, -1);
            e._move(i, mx, mz, spd * 1.1, dt);
        } else e._requestClip(i, e._stealthClip(u), -1);
        return true;
    }

    /** Is one of the pack's front bodies already on the player? */
    _engaged(k, not) {
        const e = this.e, p = e.controller.position;
        for (let j = 0; j < N; j++) {
            if (this.of[j] !== k || j === not || !e.alive[j]) continue;
            if (this.job[j] !== JOB.FRONT && this.job[j] !== JOB.PACK) continue;
            const dx = e.x[j] - p.x, dz = e.z[j] - p.z;
            if (dx * dx + dz * dz < 20) return true;
        }
        return false;
    }

    // ----------------------------------------------------------- the ride-through

    /** 0 circling, 1 set (the line is on the ground), 2 riding, 3 pulling up. */
    _pass(i, u, q, dist, ux, uz, spd, staggered, dt) {
        const e = this.e;
        this.rest[i] -= dt;
        if (this.ph[i] === 0) {
            if (dist < 2.6) return false;
            if (this.rest[i] <= 0 && this.time >= q.rideAt && dist > 7 && dist < 36 && !staggered &&
                e._meleeFree > 0 && e.token[i] === 0 && this._mark(i, u, dist)) {
                q.rideAt = this.time + RIDE_GAP_S;
                return true;
            }
            const out = dist - RIDE_RING_M, s = this.side[i];
            let mx = -uz * s, mz = ux * s;
            if (out > 1.5) { mx += ux * 1.4; mz += uz * 1.4; } else if (out < -3) { mx -= ux * 0.9; mz -= uz * 0.9; }
            const l = Math.sqrt(mx * mx + mz * mz) || 1;
            e._requestClip(i, 2, -1);
            e._face(i, mx / l, mz / l, dt);
            e._move(i, mx / l, mz / l, out > 14 ? Math.max(spd, u.burst) : spd, dt);
            return true;
        }
        this.pt[i] -= dt;
        if (this.ph[i] === 1) {
            e.flash[i] = Math.min(1, 1 - this.pt[i] / RIDE_TELL_S);
            e._face(i, this.vx[i], this.vz[i], dt);
            e._requestClip(i, u.aClip[e.atk[i]], e.flash[i] * 0.45);
            if (this.pt[i] <= 0) {
                this.ph[i] = 2; this.pt[i] = this.rest[i]; this.rest[i] = 0;
                e.flash[i] = 0;
                if (e.spray) e._burstPlume(i);
            }
            return true;
        }
        if (this.ph[i] === 2) {
            const v = Math.max(RIDE_MIN_MS, u.burst);
            e.x[i] += this.vx[i] * v * dt; e.z[i] += this.vz[i] * v * dt;
            e.yaw[i] = Math.atan2(this.vx[i], -this.vz[i]);
            e.speedNow[i] = v; e.hold[i] = 1;
            e._requestClip(i, u.aClip[e.atk[i]], 0.6);
            if (e.spray) {
                e.sprayT[i] -= dt;
                if (e.sprayT[i] <= 0) {
                    e.sprayT[i] = 0.05;
                    e.spray.emit(e.x[i], e.y[i] + 0.15, e.z[i], -this.vx[i] * 2, 1.8, -this.vz[i] * 2, 0.13, 0.5, 0, 5.2);
                }
            }
            if (this.struck[i] === 0) {
                const c = e.controller, dx = c.position.x - e.x[i], dz = c.position.z - e.z[i];
                const r = RIDE_HALF_M + 0.4;
                if (dx * dx + dz * dz < r * r && c.airHeight < 1.4) {
                    this.struck[i] = 1;
                    e._hurtPlayer(u.aDmg[e.atk[i]] * e.dmgScale[i], e.x[i], e.z[i]);
                }
            }
            if (this.pt[i] <= 0) { this.ph[i] = 3; this.pt[i] = 0.55; e.hold[i] = 0; }
            return true;
        }
        e._requestClip(i, 0, -1);
        e._face(i, ux, uz, dt * 0.6);
        if (this.pt[i] <= 0) this._endRide(i, RIDE_REST_S);
        return true;
    }

    /** Draw the line through where the player will be, and set for it. */
    _mark(i, u, dist) {
        const e = this.e, h = e.hazards;
        let a = -1;
        for (let d = 0; d < u.nAtk; d++) if (u.aKind[d] === 3 && u.aUsable[d]) { a = d; break; }
        if (a < 0) for (let d = 0; d < u.nAtk; d++) if (u.aUsable[d]) { a = d; break; }
        if (h === null || a < 0) return false;
        const v = Math.max(RIDE_MIN_MS, u.burst);
        e._ahead(RIDE_TELL_S + dist / v * 0.6, 22);
        let dx = e._px - e.x[i], dz = e._pz - e.z[i];
        const d = Math.sqrt(dx * dx + dz * dz) || 1;
        dx /= d; dz /= d;
        let len = Math.min(RIDE_MAX_M, d + RIDE_OVER_M);
        const S = e.solids;
        if (S !== null) {              // no line is drawn through stone
            const y = e.y[i] + 0.9;
            const f = S.ray(e.x[i], y, e.z[i], e.x[i] + dx * len, e.terrain.heightAt(e.x[i] + dx * len, e.z[i] + dz * len) + 0.9, e.z[i] + dz * len);
            if (f * len < d) return false;
            len *= f;
        }
        LINE.x = e.x[i]; LINE.z = e.z[i]; LINE.yaw = Math.atan2(dx, -dz); LINE.len = len;
        LINE.active = len / v; LINE.tint = u.realmIx;
        if (!e.setMark(i, LINE)) return false;
        e._takeMelee(i);
        e.atk[i] = a; e.flash[i] = 0;
        e.clipPick(i, u.aClip[a]);
        sfx.trigger("enemy_windup", e.x[i], e.y[i] + 1, e.z[i]);
        this.vx[i] = dx; this.vz[i] = dz; this.struck[i] = 0;
        this.ph[i] = 1; this.pt[i] = RIDE_TELL_S; this.rest[i] = len / v;
        return true;
    }

    _endRide(i, rest) {
        const e = this.e;
        if (this.ph[i] === 0) return;
        this.ph[i] = 0; this.rest[i] = rest; this.side[i] = -this.side[i];
        e.hold[i] = 0; e.flash[i] = 0; e.atk[i] = -1;
        e.clipPick(i, 0);
        e._releaseTokens(i);
    }

    // ------------------------------------------------------- under the surface

    /** Called while the body is submerged. 0 travelling, 1 marked, 2 out. */
    under(i, u, dist, sm, dt) {
        if (this.of[i] < 0 || (this.job[i] !== JOB.DIVE && this.job[i] !== JOB.LURK) || this.ph[i] === 2) return false;
        const e = this.e;
        e.submerge[i] = Math.min(1, e.submerge[i] + dt / 0.3);
        e._requestClip(i, u.walkClip, -1);
        this.pt[i] += dt;
        if (this.pt[i] < 0) return true;
        if (this.ph[i] === 0) {
            const q = this.k[this.of[i]];
            // An even ring round where they are going, one place each.
            const a = q.yaw + this.nth[i] * Math.PI * 2 / Math.max(3, q.pack.units.length - 1);
            e._ahead(0.45, 9);
            const dx = e._px + Math.sin(a) * DIVE_RING_M - e.x[i], dz = e._pz - Math.cos(a) * DIVE_RING_M - e.z[i];
            const d = Math.sqrt(dx * dx + dz * dz) || 1;
            const v = DIVE_MS * sm;
            if (d > 0.4) { const m = Math.min(v, d / dt); e._face(i, dx / d, dz / d, dt); e._move(i, dx / d, dz / d, m, dt); }
            e.sprayT[i] -= dt;
            if (e.spray && e.sprayT[i] <= 0) {
                e.sprayT[i] = 0.07;
                e.spray.emit(e.x[i], e.y[i] + 0.15, e.z[i], 0, 1.7, 0, 0.12, 0.55, 0, 5.2);
            }
            if (d < 1.1 || (this.pt[i] > 3.2 && dist < 9)) {
                let m = 0;
                for (let q2 = 0; q2 < u.nAtk; q2++) if (u.aUsable[q2] && u.aDmg[q2] > m) m = u.aDmg[q2];
                if (e.setDisc(i, e.x[i], e.z[i], DIVE_R, DIVE_MARK_S, m * 0.8 * e.dmgScale[i], u.realmIx)) {
                    sfx.trigger("enemy_windup", e.x[i], e.y[i] + 0.5, e.z[i]);
                }
                this.ph[i] = 1; this.pt[i] = 0;
            }
            return true;
        }
        if (this.pt[i] >= DIVE_MARK_S) {
            e.letMark(i);
            this.ph[i] = 2; this.rest[i] = DIVE_AGAIN_S;
            e.homeX[i] = e.x[i]; e.homeZ[i] = e.z[i];
            e.surface(i);
        }
        return true;
    }

    /** Above ground again: its own brain, and back under if you ride off. */
    _under(i, u, dist, dt) {
        if (this.ph[i] < 2) { this.e.dive(i); return true; }
        if (u.holdGround) return false;
        this.rest[i] -= dt;
        if (dist > DIVE_AGAIN_M && this.rest[i] <= 0 && this.e.token[i] === 0) {
            this.ph[i] = 0; this.pt[i] = 0;
            this.e.dive(i);
            return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ the rite

    /** The one in the middle draws a circle that fills. Break it, or be gone. */
    _holdRite(i, u, q, dt) {
        const e = this.e, h = e.hazards;
        if (q.rite === 2 || h === null) { this.job[i] = JOB.BACK; return false; }
        if (q.rite === 0) {
            q.haz = h.addDisc(e.x[i], e.z[i], RITE_R, RITE_S, RITE_DMG * u.lobDmg / 0.6 * e.dmgScale[i], u.realmIx);
            if (q.haz < 0) { q.rite = 2; return false; }
            q.hazGen = h.gen[q.haz];
            q.rite = 1;
            sfx.trigger("boss_ward", e.x[i], e.y[i] + 1, e.z[i]);
        }
        let c = u.aClip[0];
        for (let d = 0; d < u.nAtk; d++) if (u.aKind[d] === 2) { c = u.aClip[d]; break; }
        e.clipPick(i, c);
        e.hold[i] = 0.9;
        e._requestClip(i, c, 0.5);
        if (e.spray) {
            e.sprayT[i] -= dt;
            if (e.sprayT[i] <= 0) {
                e.sprayT[i] = 0.12;
                const a = rngNext(this._rng, 0) * Math.PI * 2;
                e.spray.emit(e.x[i] + Math.sin(a) * RITE_R * 0.9, e.y[i] + 0.2, e.z[i] - Math.cos(a) * RITE_R * 0.9,
                    -Math.sin(a) * 2.4, 2.6, Math.cos(a) * 2.4, 0.1, 0.9, 0, 1.2);
            }
        }
        return true;
    }

    /** The circle filled: whoever stands in it is hurt, and the pack is worked up. */
    _rite(q, k) {
        const h = this.e.hazards;
        if (h === null || h.gen[q.haz] !== q.hazGen) { q.haz = -1; q.rite = 2; return; }
        if (h.state[q.haz] === HAZ_STATE.TELE) return;
        q.haz = -1; q.rite = 2;
        this._calm(k);
        this._rage(q, k);
    }

    _calm(k) {
        for (let i = 0; i < N; i++) if (this.of[i] === k && this.job[i] === JOB.RITE) { this.e.hold[i] = 0; this.e.clipPick(i, 0); }
    }

    /**
     * Body `i` was stunned, lifted or staggered: what it was in the middle of is off.
     * @returns {boolean} true: it came off its board
     */
    interrupt(i) {
        const k = this.of[i];
        if (k < 0) return false;
        const q = this.k[k], job = this.job[i];
        if (job === JOB.RITE && q.rite === 1) {
            this._dropRite(q);
            q.rite = 2;
            this._calm(k);
            this._reel(q, k, REEL_BROKEN_S);
        } else if (job === JOB.PASS && this.ph[i] > 0) {
            const riding = this.ph[i] === 2;
            this._endRide(i, RIDE_REST_S);
            return riding;
        } else if ((job === JOB.DIVE || job === JOB.LURK) && this.ph[i] < 2 && this.k[k].hot) {
            this.ph[i] = 2; this.rest[i] = DIVE_AGAIN_S;
        }
        return false;
    }

    /** Is body `i` the lookout whose one call the pack decides on? */
    calls(i) { const k = this.of[i]; return k >= 0 && this.k[k].lead === i && this.k[k].pack.call !== null; }

    /** A lookout's call went through. */
    callDone(i) {
        const k = this.of[i];
        if (k >= 0 && this.k[k].called && this.onCall !== null) this.onCall(k);
    }
}
export { RIDE_FALL_S };
