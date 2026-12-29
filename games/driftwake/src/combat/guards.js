/**
 * What each creature's armour does to a spell. One place, one hook: every blow
 * goes through `DamageableRegistry.damage`, which asks `apply` before it takes
 * the hit points off. Poise and control still land in full, so holding the bolt
 * on a shield wears its bearer down; the right spell is only quicker.
 *
 *   shield     bolts from the front ring off it. Waves and Spikes knock it wide,
 *              and it drops while its bearer swings. Or go round.
 *   parry      one bolt batted away, then a wait. Anything else goes through.
 *   crystals   bolts chip; Spikes and the Vortex crack. Each one that goes staggers it.
 *   carapace   takes the edge off everything until it cracks. Spikes crack it.
 *   visor      Spikes open it for a moment, and everything counts double.
 *   ward       your spells are weak while you stand inside the ring.
 *   champion   a named foe takes little harm while its guards stand.
 *   buried     bolts mostly miss. A Wave or a Vortex throws it out, dazed.
 */
import { PROP } from "./bosses/props.js";
import { ENEMY_MAX } from "./pool.js";
import { HAZ, HAZ_STATE, HAZ_TINT } from "./bosses/hazards.js";

const N = ENEMY_MAX, MAX_CORES = 5;
/** Half the shield's cover, as a cosine: 65 degrees to each side. */
const SHIELD_COS = 0.42, SHIELD_LET = 0.15;
const SHIELD_WAVE_S = 3, SHIELD_SPIKE_S = 4.5, SHIELD_STAGGER_S = 1.2;
const PARRY_S = 6;
const CORE_BOLT = 0.6, CORE_CRACK = 1.6, CORE_STAGGER_S = 1.3;
const CARA_LET = 0.6, CARA_SPIKE = 3, CARA_OPEN_S = 2.2;
const VISOR_S = 2.5, WINDED_S = 1.8, WINDED_MUL = 1.5;
const BURIED_BOLT = 0.25, RIPPED_S = 1.3;
export const WARD_R = 9;
const WARD_MUL = 0.65;
/** A champion behind its guards, and how open it is for a moment once they fall. */
const GUARDED_MUL = 0.3, BARE_S = 3, BARE_MUL = 1.35;
/** Metres behind the rider at which a guard whose champion is gone gives up. */
const GUARD_HOME = 130;
const REEL_MUL = 1.3, BANNER_MUL = 0.7, RITUAL_MUL = 0.5;

/** Where the crystals sit: joint, side, height share, how far off the joint. */
const CORE_AT = [
    ["LeftLeg", -1, 0.28], ["RightLeg", 1, 0.28], ["LeftArm", -1, 0.74], ["RightArm", 1, 0.74], ["Head", 0, 0.98],
];
/** The order they go in: the crown is the last. */
const _j = { x: 0, y: 0, z: 0 };
/** Amber, not the red of a blow on its way: nothing lands here. */
const WARD = { kind: HAZ.RING, x: 0, z: 0, r0: WARD_R - 0.5, r: WARD_R, half: 0.5, tele: 1e6, active: 0.1, linger: 0.1, dmg: 0, tint: HAZ_TINT.SAND };

export class Guards {
    /** @param {import("./enemies.js").Enemies} e */
    constructor(e) {
        this.e = e;
        const f = () => new Float32Array(N);
        /** Shield down until; parry ready at; open to extra harm until, by how much. */
        this.downUntil = f(); this.parryAt = f();
        this.openUntil = f(); this.openMul = f();
        /** A champion's guards are down; and the one that called for more (-1 =
         *  none): answered in `update`, since blows land inside loops over bodies. */
        this.bare = new Uint8Array(N); this._callAt = -1;
        /** Next moment a word may float over this body (one word, not a stream). */
        this._sayAt = f();
        this.cores = new Int8Array(N * MAX_CORES).fill(-1);
        this.coreGen = new Uint16Array(N * MAX_CORES);
        this.coresOn = new Uint8Array(N);
        this.ward = new Int8Array(N).fill(-1);
        this.wardGen = new Uint16Array(N);
        /** Is the player inside a live ward? Worked out once a frame. */
        this.warded = false;
        e.registry.armour = (slot, id, dmg, o) => this.apply(slot, id, dmg, o);
    }

    /** A fresh body in slot `i`. */
    reset(i) {
        this.shed(i);
        this.downUntil[i] = this.parryAt[i] = this.openUntil[i] = this._sayAt[i] = 0;
        this.openMul[i] = 1;
        this.bare[i] = 0;
        if (this._callAt === i) this._callAt = -1;
        this.coresOn[i] = 0;
    }

    /** Take what body `i` wears off the field. */
    shed(i) {
        const P = this.e.props;
        for (let c = 0; c < MAX_CORES; c++) {
            const s = this.cores[i * MAX_CORES + c];
            if (s >= 0 && P !== null && P.gen[s] === this.coreGen[i * MAX_CORES + c]) P.shatter(s);
            this.cores[i * MAX_CORES + c] = -1;
        }
        this._unward(i);
    }

    _unward(i) {
        const h = this.e.hazards, w = this.ward[i];
        if (w >= 0 && h !== null && h.gen[w] === this.wardGen[i]) h.remove(w);
        this.ward[i] = -1;
    }

    /** Is champion `id` still in the world? */
    _ledBy(id) {
        const e = this.e;
        for (let n = 0; n < N; n++) if (e.alive[n] && e.id[n] === id && e.champ[n] === 1) return true;
        return false;
    }

    /** Is body `i`'s shield up, whoever is in front of it? */
    shieldUp(i) {
        const e = this.e, reg = e.registry, s = reg.slot(e.id[i]);
        return s >= 0 && e.units[e.unitOf[i]].shield && reg.time >= this.downUntil[i] &&
            reg.time >= reg.stunUntil[s] && reg.time >= reg.staggerUntil[s] && reg.lifted[s] === 0 && e.guarding(i);
    }

    /** Is the player in front of body `i`, within `cos`? */
    _facing(i, cos) {
        const e = this.e, p = e.controller.position;
        const dx = p.x - e.x[i], dz = p.z - e.z[i], d = Math.sqrt(dx * dx + dz * dz) || 1;
        return (dx * Math.sin(e.yaw[i]) - dz * Math.cos(e.yaw[i])) / d >= cos;
    }

    _say(i, slot, word, gap) {
        const reg = this.e.registry;
        if (reg.time < this._sayAt[i]) return;
        this._sayAt[i] = reg.time + gap;
        reg._event(3, slot, 0, word);
    }

    _chips(i, u) {
        const e = this.e;
        if (!e.spray) return;
        const fx = Math.sin(e.yaw[i]), fz = -Math.cos(e.yaw[i]);
        for (let n = 0; n < 3; n++) {
            e.spray.emit(e.x[i] + fx * u.radius, e.y[i] + u.height * 0.6, e.z[i] + fz * u.radius,
                fx * 2 + fz * (n - 1) * 2, 1.6, fz * 2 - fx * (n - 1) * 2, 0.06, 0.35, 1, 5.2);
        }
    }

    /** @returns {number} what the blow does after armour; 0 = turned */
    apply(slot, id, dmg, o) {
        const e = this.e;
        let i = -1;
        for (let n = 0; n < N; n++) if (e.alive[n] && e.id[n] === id) { i = n; break; }
        if (i < 0 || e.scripted[i] === 1) return dmg;
        if (e.scripted[i] === 2) return this._captain(i, slot, dmg);
        const u = e.units[e.unitOf[i]], reg = e.registry, tag = (o && o.tag) || "", t = reg.time;
        const bolt = tag === "bolt" || tag === "splash" || tag === "whip";
        const crack = tag === "spikes";

        if (e.submerge[i] > 0.5 && e.under(i)) {
            if (tag === "wave" || tag === "vortex" || crack) {
                reg.stunUntil[slot] = Math.max(reg.stunUntil[slot], t + RIPPED_S);
                this._say(i, slot, "stun", 1);
            } else if (bolt) dmg *= BURIED_BOLT;
        }
        if (u.shield) {
            if (tag === "wave" || crack) this.downUntil[i] = t + (crack ? SHIELD_SPIKE_S : SHIELD_WAVE_S);
            else if (bolt && this.shieldUp(i) && this._facing(i, SHIELD_COS)) {
                dmg *= SHIELD_LET;
                this._say(i, slot, "blocked", 1.1);
                this._chips(i, u);
            }
        }
        if (u.parry && tag === "bolt" && t >= this.parryAt[i] && e.guarding(i) &&
            t >= reg.stunUntil[slot] && t >= reg.staggerUntil[slot] && this._facing(i, 0.2)) {
            this.parryAt[i] = t + PARRY_S;
            this._sayAt[i] = 0;
            this._say(i, slot, "parried", 0.6);
            this._chips(i, u);
            return 0;
        }
        if (u.cores > 0) dmg *= bolt ? CORE_BOLT : crack || tag === "vortex" ? CORE_CRACK : 1;
        if (e.carapace[i] > 0) {
            // The shell keeps part of the blow, but no more than is left of it.
            const soak = Math.min(e.carapace[i], dmg * (1 - CARA_LET));
            e.carapace[i] -= dmg * (crack ? CARA_SPIKE : 1);
            dmg -= soak;
            if (e.carapace[i] <= 0) {
                e.carapace[i] = 0;
                reg.staggerUntil[slot] = Math.max(reg.staggerUntil[slot], t + 1.5);
                this.open(i, CARA_OPEN_S, 1.25);
                this._sayAt[i] = 0;
                this._say(i, slot, "cracked", 1);
                if (e.spray) e._burstPlume(i);
            }
        }
        if (t < this.openUntil[i]) dmg *= this.openMul[i];
        if (u.visor && crack) { this.open(i, VISOR_S, 2); this._sayAt[i] = 0; this._say(i, slot, "open", 1); }
        const q = e.squads;
        if (q !== null) {
            if (q.reeling(i)) dmg *= REEL_MUL;
            if (q.bannered(i)) dmg *= BANNER_MUL;
        }
        // A rider who could fell it in one blow has outgrown the game of guards.
        if (e.champ[i] !== 0 && dmg < reg.hpMax[slot]) {
            if (e.guarded(i)) {
                dmg *= GUARDED_MUL; this.bare[i] = 0;
                this._say(i, slot, "guarded", 1.6);
            } else {
                if (this.bare[i] === 0) {
                    this.bare[i] = 1; this.open(i, BARE_S, BARE_MUL);
                    this._sayAt[i] = 0; this._say(i, slot, "open", 1);
                }
                if (e.champ[i] === 1 && reg.hp[slot] - dmg < reg.hpMax[slot] * 0.5) {
                    // The floor of the first half: one blow may not skip the call.
                    dmg = Math.max(0, reg.hp[slot] - reg.hpMax[slot] * 0.5);
                    e.champ[i] = 2; this._callAt = i;
                }
            }
        }
        if (e.shielded[i]) dmg *= RITUAL_MUL;
        if (this.warded) { dmg *= WARD_MUL; this._say(i, slot, "warded", 2.5); }
        return dmg;
    }

    /** A captain answers for itself (captains.js). */
    _captain(i, slot, dmg) {
        const C = this.e.captains;
        if (C === null) return dmg;
        const d = C.blow(i, dmg);
        if (d < dmg * 0.6) { this._say(i, slot, "blocked", 1.1); this._chips(i, this.e.units[this.e.unitOf[i]]); }
        return d;
    }

    /** Body `i` takes `mul` times the harm for `s` seconds. */
    open(i, s, mul) { this.openUntil[i] = this.e.registry.time + s; this.openMul[i] = mul; }

    /** It charged, missed, and has to get its breath back. */
    winded(i) {
        const e = this.e, s = e.registry.slot(e.id[i]);
        this.open(i, WINDED_S, WINDED_MUL);
        this._sayAt[i] = 0;
        if (s >= 0) this._say(i, s, "winded", 1);
        return WINDED_S;
    }

    /** Things worn and drawn: the golem's crystals, the warden's ring. */
    update() {
        const e = this.e, P = e.props, H = e.hazards;
        this.warded = false;
        if (this._callAt >= 0) { const c = this._callAt; this._callAt = -1; if (e.alive[c]) e._callGuards(c); }
        if (P === null || H === null) return;
        const field = !(e.fight !== null && e.fight.on);
        for (let i = 0; i < N; i++) {
            if (!e.alive[i]) continue;
            const u = e.units[e.unitOf[i]];
            if (e.scripted[i] !== 0) continue;
            const s = e.registry.slot(e.id[i]);
            if (s < 0 || e.registry.hp[s] <= 0) continue;
            if (e.guardOf[i] > 0) {      // no pack counts it, so nobody else would send it home
                const p = e.controller.position, dx = e.x[i] - p.x, dz = e.z[i] - p.z;
                if (dx * dx + dz * dz > GUARD_HOME * GUARD_HOME && !this._ledBy(e.guardOf[i])) { e.despawn(e.id[i]); continue; }
            }
            if (u.cores > 0) this._wear(i, u, s, P, field);
            if (u.wardM > 0) this._ring(i, s, H, field);
        }
    }

    _wear(i, u, s, P, field) {
        const e = this.e, reg = e.registry;
        if (this.coresOn[i] === 0) {
            this.coresOn[i] = 1;
            if (field) for (let c = 0; c < u.cores && c < MAX_CORES; c++) {
                const p = P.add(PROP.CORE, e.x[i], e.z[i], 0.75, 0);
                this.cores[i * MAX_CORES + c] = p;
                if (p >= 0) this.coreGen[i * MAX_CORES + c] = P.gen[p];
            }
        }
        // One goes for each share of its health; the crown goes with it.
        const gone = Math.min(u.cores - 1, Math.floor((1 - reg.hp[s] / reg.hpMax[s]) * u.cores + 1e-4));
        if (gone > e.coresBroken[i]) {
            e.coresBroken[i] = gone;
            reg.staggerUntil[s] = Math.max(reg.staggerUntil[s], reg.time + CORE_STAGGER_S);
            e.stopAttack(i);
            this._sayAt[i] = 0;
            this._say(i, s, "cracked", 0.5);
        }
        const yaw = e.yaw[i], fx = Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = Math.sin(yaw);
        const out = u.height * 0.055;
        for (let c = 0; c < u.cores && c < MAX_CORES; c++) {
            const k = i * MAX_CORES + c, p = this.cores[k];
            if (p < 0) continue;
            if (P.gen[p] !== this.coreGen[k] || !P.on[p]) { this.cores[k] = -1; continue; }
            if (c < e.coresBroken[i]) { P.shatter(p); this.cores[k] = -1; continue; }
            const at = CORE_AT[c], vis = e.vis;
            if (vis !== null && vis.jointAt && vis.jointAt(i, at[0], _j)) {
                P.x[p] = _j.x + (at[1] * rx + fx) * out; P.z[p] = _j.z + (at[1] * rz + fz) * out;
                P.y[p] = _j.y + (c === 4 ? out * 1.6 : 0);
            } else {
                P.x[p] = e.x[i] + rx * at[1] * u.radius; P.z[p] = e.z[i] + rz * at[1] * u.radius;
                P.y[p] = e.y[i] + u.height * at[2];
            }
            P.rise[p] = 1; P.yaw[p] = -yaw;
            P.glow[p] = c === e.coresBroken[i] ? 1 : 0.3;
        }
    }

    _ring(i, s, H, field) {
        const e = this.e, reg = e.registry;
        const lit = field && !e.resting(i) && reg.time >= reg.stunUntil[s] && reg.time >= reg.staggerUntil[s] && reg.lifted[s] === 0;
        if (!lit) { if (this.ward[i] >= 0) this._unward(i); return; }
        let w = this.ward[i];
        if (w < 0 || H.gen[w] !== this.wardGen[i] || H.state[w] !== HAZ_STATE.TELE) {
            WARD.x = e.x[i]; WARD.z = e.z[i];
            w = this.ward[i] = H.add(WARD);
            if (w < 0) return;
            this.wardGen[i] = H.gen[w];
            H.t[w] = WARD.tele * 0.3;          // drawn steady, never coming due
        }
        H.x[w] = e.x[i]; H.z[w] = e.z[i];
        if (H.t[w] > WARD.tele * 0.5) H.t[w] = WARD.tele * 0.3;
        const p = e.controller.position, dx = p.x - e.x[i], dz = p.z - e.z[i];
        if (dx * dx + dz * dz < WARD_R * WARD_R) this.warded = true;
    }
}
