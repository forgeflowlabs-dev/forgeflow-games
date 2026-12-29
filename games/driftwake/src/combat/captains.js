/**
 * CAPTAINS: the named one who holds a stronghold.
 *
 * A captain fights on the same machine as the Wardens (bosses/fight.js): a pose,
 * a mark on the ground, a blow, and an opening after it. What differs is that
 * the field goes on round them: they own only the marks they drew themselves,
 * their crew keeps fighting, and two of them can stand at once.
 *
 * Any kind of creature can be a captain. Its role picks the way it fights:
 *   BRUTE   a charge that ends in a wall or in the open: step off the line
 *   KNIGHT  a shield in front: go round, or wait for the swing
 *   CASTER  marks at your heels, then a wall of spokes: keep moving
 *   BLADE   three rides through you in a row: step, step, answer
 *   GOLEM   slow and wide: run in under the ring, jump the wave
 *
 * Damage is written at the level-10 anchor, like everything else here.
 */

import { BossFight } from "./bosses/fight.js";
import { HAZ_STATE } from "./bosses/hazards.js";
import { PROP } from "./bosses/props.js";
import { TIER } from "./damageable.js";
import { rngSeed } from "../core/rng.js";

/** Bigger than its own kind, so nobody has to be told who leads. */
const SIZE = 1.3;
/** Its front turns this much of a blow while its guard is up (KNIGHT). */
const FRONT_LET = 0.4;
/** Hurt from outside its ground it takes this share, and it comes after you. */
const OUTSIDE_LET = 0.3;
const INTRO_S = 1.7;
/** The first ones a rider ever meets hit softer: full weight from level 7 on. */
const green = (level) => Math.min(1, Math.max(0.7, 0.47 + 0.0765 * level));
/** Marks one captain may have down at once. */
const OWN = 14;
const ROUND = 3.6;

/** The part of the shared hazard pool one captain drew. */
class OwnMarks {
    constructor(h) {
        this.h = h; this.shelter = null;
        this.at = new Int16Array(OWN).fill(-1); this.gen = new Uint16Array(OWN); this.n = 0;
    }
    add(o) {
        const i = this.h.add(o);
        if (i >= 0) { const k = this.n++ % OWN; this.at[k] = i; this.gen[k] = this.h.gen[i]; }
        return i;
    }
    clear() {
        for (let k = 0; k < OWN; k++) {
            const i = this.at[k];
            if (i >= 0 && this.h.gen[i] === this.gen[k] && this.h.state[i] === HAZ_STATE.TELE) this.h.remove(i);
            this.at[k] = -1;
        }
    }
}

/** What the machine asks of the arena's props, without owning any. */
class NoProps {
    constructor(P, solids) { this.P = P; this.solids = solids; this.on = []; }
    clear() {}
    shatter() {}
    hit() { return -1; }
    pushOut(p, r) { const s = this.solids(); if (s) s.push(p, null, r); }
    throwTo(...a) { return this.P.throwTo(...a); }
}

class Captain extends BossFight {
    begin(def, i, id, ax, az, level) {
        const e = this.e, fight = e.fight, reg = this.reg, gid = reg.guardId, gfn = reg.guardFn;
        super.begin(def, i, id, ax, az, level);
        e.scripted[i] = 2;
        e.fight = fight; reg.guardId = gid; reg.guardFn = gfn;
        this.called = false;
    }

    end() {
        if (!this.on) return;
        this.on = false;
        this.hazards.clear();
        const e = this.e;
        if (e.alive[this.i] && e.id[this.i] === this.id) e.scripted[this.i] = 0;
    }

    drive(i, u, dist, ux, uz, sm, dt) {
        super.drive(i, u, dist, ux, uz, sm, dt);
        if (!this.on) return;
        if (this.outside && this.mode !== "intro" && this.mode !== "shift") this.guardMult = OUTSIDE_LET;
        if (this.mode === "intro" && this.modeT > INTRO_S) this.go();
        if (!this.called && this.phase > 1 && this.mode === "think") { this.called = true; if (this.onCall) this.onCall(this); }
    }
}

// -------------------------------------------------------------- shared shapes

/** Marks that follow your heels. */
const heels = (clip, n, r, dmg, beat) => ({
    clip, tele: 0.8, act: n * beat + 0.1, rec: 0.9,
    begin(f) { f.v.steps = 0; },
    during(f, dt) {
        f.turn(1.4, dt);
        const m = n + (f.phase > 1 ? 1 : 0);
        if (f.v.steps >= m || f.modeT < f.v.steps * beat) return;
        f.v.steps++;
        const p = f.predict(0.55, 0.75);
        f.disc(p.x, p.z, r, dmg, 0.85);
    },
});
/** A wave along the ground: jump it. The second phase sends two. */
const wave = (clip, r, dmg, tele) => ({
    clip, tele, act: 0.25, rec: 1.2,
    commit(f) {
        f.ring(1.5 + f.grow, r, dmg, f.left, 12);
        if (f.phase > 1) f.ring(1.5 + f.grow, r, dmg, f.left + 0.85, 12);
    },
    strike(f) { f.shake(0.35); },
});
const sweep = (clip, r, half, dmg, tele, rec = 0.7) => ({
    clip, tele, act: 0.2, rec,
    commit(f) { f.cone(r + f.grow, half, dmg, f.left); },
});
/** Everything but the ground at its feet: run in. */
const halo = (clip, out, dmg, tele) => ({
    clip, tele, act: 0.25, rec: 1.4, cue: "boss_roar",
    commit(f) { f.cone(out, ROUND, dmg, f.left, { r0: 4.8 + f.grow }); },
    strike(f) { f.shake(0.4); },
});
const spokes = (clip, arms, len, dmg, tele) => ({
    clip, tele, act: 0.25, rec: 1.3,
    commit(f) {
        for (let k = 0; k < arms * 2; k++) f.line(len, 1.0, dmg, f.left + (k % 2) * 0.9, { yaw: f.yaw + k * Math.PI / arms });
    },
});
const stones = (clip, n, dmg) => ({
    clip, tele: 0.8, act: 0.3, rec: 0.7,
    strike(f) {
        const m = n + (f.phase > 1 ? 1 : 0);
        for (let k = 0; k < m; k++) {
            const p = f.predict(1.0 + k * 0.3, 0.9), w = k ? 2.6 : 0;
            f.lob(f.u.realm === "ash" ? PROP.SLAB : PROP.BOULDER,
                { x: p.x + (f.rnd() - 0.5) * w, z: p.z + (f.rnd() - 0.5) * w }, 2.9, dmg, 1.0 + k * 0.3, null, 0.7);
        }
    },
});
/** Straight down a marked line. `miss` = seconds it stands open if it hits nobody. */
const ride = (clip, len, ms, dmg, tele, miss) => ({
    clip, tele, act: len / ms, rec: 0.8, track: 0.7, turn: 3, cue: "boss_roar",
    commit(f) { f.v.hit = 0; f.line(len, f.u.radius + 0.7, 0, f.left, { active: len / ms }); },
    during(f, dt) {
        f.walk(Math.sin(f.yaw), -Math.cos(f.yaw), ms, dt);
        if (!f.v.hit && f.contact(0.9, dmg)) f.v.hit = 1;
        const s = f.props.solids(), bx = f.x, bz = f.z;
        if (s) {
            s.push(f, null, f.u.radius);
            // Into a wall: that is an opening, whoever built the wall.
            if (Math.hypot(f.x - bx, f.z - bz) > ms * dt * 0.6) { f.stun(2.6, 1.5); return; }
        }
        if (Math.hypot(f.x - f.ax, f.z - f.az) > f.def.arenaM - f.u.radius - 0.2) return false;
    },
    end(f, cut) { if (!cut && !f.v.hit && miss > 0) f.stun(miss, 1.35); },
});
/** Rides that chain: one after another, each re-aimed. */
const rides = (clip, n, len, ms, dmg) => {
    const m = ride(clip, len, ms, dmg, 0.8, 0);
    m.rec = 0.15;
    m.begin = (f) => { if (!(f.v.ran > 0)) f.v.ran = n + (f.phase > 1 ? 1 : 0); };
    m.end = (f, cut) => {
        if (cut) { f.v.ran = 0; return; }
        if (--f.v.ran > 0) f.start("dash"); else { f.v.ran = 0; f.stun(1.5, 1.35); }
    };
    return m;
};

const base = { arenaM: 30, phases: [0.5], hp: 1, bite: 1, size: SIZE };

const BRUTE = {
    ...base, range: 3, speed: 4.4, turn: 2.2,
    hint: "It cannot turn once it runs. Step off the line and hit it while it gets its breath.",
    moves: {
        slam: {
            clip: 5, tele: 0.95, act: 0.2, rec: 0.9,
            commit(f) { const p = f.reach(2.6); f.disc(p.x, p.z, 3.8 + f.grow, 24, f.left); },
            strike(f) { f.shake(0.4); if (f.phase > 1) f.ring(3, 13, 15, 0.8, 12); },
        },
        sweep: sweep(6, 6, 1.2, 18, 0.8),
        dash: ride(7, 22, 16, 26, 1.05, 2),
        stones: stones(8, 2, 16),
        wave: wave(5, 14, 15, 1.0),
    },
    choose(f) {
        const d = f.dist - f.grow;
        if (f.farT > 2 && f.ready("stones", 4)) return "stones";
        return f.pick([["dash", d > 5 && f.ready("dash", 6) ? 3 : 0], ["slam", d < 7 ? 2 : 0], ["sweep", d < 6 ? 2.5 : 0],
            ["wave", d < 12 && f.ready("wave", 10) ? 1.5 : 0], ["stones", d > 9 && f.ready("stones", 6) ? 1.5 : 0]]);
    },
};

const KNIGHT = {
    ...base, range: 2.8, speed: 4.2, turn: 1.7, front: true,
    hint: "The shield turns what comes from the front. Get round it, or wait for the swing.",
    moves: {
        cut: sweep(5, 5.6, 1.0, 20, 0.75, 1.0),
        bash: ride(6, 13, 15, 22, 0.85, 1.6),
        march: {
            clip: 5, tele: 0.85, act: 1.5, rec: 1.2,
            begin(f) { f.v.steps = 0; },
            during(f, dt) {
                f.turn(1.6, dt);
                f.walk(Math.sin(f.yaw), -Math.cos(f.yaw), 5, dt);
                if (f.v.steps >= 3 || f.modeT < f.v.steps * 0.5) return;
                f.v.steps++;
                const p = f.reach(3);
                f.disc(p.x, p.z, 2.9, 18, 0.8);
            },
        },
        wave: wave(6, 14, 15, 1.0),
        stones: stones(5, 2, 14),
    },
    choose(f) {
        const d = f.dist - f.grow;
        if (f.farT > 2 && f.ready("stones", 4)) return "stones";
        return f.pick([["cut", d < 5.6 ? 3 : 0], ["bash", d > 4 && f.ready("bash", 5) ? 3 : 0], ["march", d < 9 && f.ready("march", 7) ? 2 : 0],
            ["wave", d < 12 && f.ready("wave", 9) ? 1.6 : 0], ["stones", d > 9 && f.ready("stones", 6) ? 1.5 : 0]]);
    },
};

const CASTER = {
    ...base, range: 12, speed: 4.6, turn: 3.2,
    hint: "Never stand where you stood. Close in when the spokes have gone.",
    moves: {
        heels: heels(6, 4, 2.6, 16, 0.45),
        spokes: spokes(7, 3, 20, 17, 1.1),
        volley: {
            clip: 5, tele: 0.6, act: 1.1, rec: 0.6,
            begin(f) { f.v.shots = 0; },
            during(f, dt) {
                f.turn(4, dt);
                if (f.v.shots >= 5 || f.modeT < f.v.shots * 0.2) return;
                f.v.shots++;
                f.e.shootFor(f.i);
            },
        },
        halo: halo(7, 15, 18, 1.35),
        away: {
            clip: 6, tele: 0.8, act: 0.2, rec: 0.3,
            commit(f) { f.disc(f.x, f.z, 4.2, 17, f.left); },
            strike(f) { f.e.stepAway(f.i, 9); f.x = f.e.x[f.i]; f.z = f.e.z[f.i]; },
        },
    },
    choose(f) {
        if (f.dist < 5 && f.ready("away", 5)) return "away";
        return f.pick([["volley", 3], ["heels", f.ready("heels", 5) ? 2.5 : 0], ["spokes", f.dist < 20 && f.ready("spokes", 8) ? 2 : 0],
            ["halo", f.phase > 1 && f.dist < 14 && f.ready("halo", 11) ? 2 : 0]]);
    },
};

const BLADE = {
    ...base, range: 5, speed: 6.4, turn: 4,
    hint: "It comes through you, turns, and comes again. After the last pass it is open.",
    moves: {
        dash: rides(6, 2, 17, 21, 20),
        fan: sweep(7, 6.4, 0.9, 18, 0.7),
        heels: heels(7, 3, 2.3, 14, 0.4),
        stones: stones(7, 3, 12),
    },
    choose(f) {
        return f.pick([["dash", f.ready("dash", 4.5) ? 3 : 0], ["fan", f.dist < 6.4 ? 3 : 0],
            ["heels", f.ready("heels", 7) ? 1.6 : 0], ["stones", f.dist > 10 && f.ready("stones", 6) ? 1.4 : 0]]);
    },
};

const GOLEM = {
    ...base, range: 3.6, speed: 3.2, turn: 1.4,
    hint: "Slow to turn. When the ground lights far out, run in under it.",
    moves: {
        slam: {
            clip: 6, tele: 1.05, act: 0.2, rec: 1.0,
            commit(f) { const p = f.reach(3); f.disc(p.x, p.z, 4.4 + f.grow, 26, f.left); },
            strike(f) { f.shake(0.5); f.ring(3, 14, 15, 0.8, 12); },
        },
        sweep: sweep(7, 7, 1.3, 20, 0.95),
        halo: halo(6, 16, 22, 1.4),
        wave: wave(6, 16, 16, 1.05),
        stones: stones(5, 3, 17),
    },
    choose(f) {
        const d = f.dist - f.grow;
        if (f.farT > 1.6 && f.ready("stones", 3.5)) return "stones";
        return f.pick([["slam", d < 7 ? 2.5 : 0], ["sweep", d < 7 ? 2 : 0], ["halo", d < 14 && f.ready("halo", 9) ? 2 : 0],
            ["wave", d < 14 && f.ready("wave", 9) ? 1.6 : 0], ["stones", d > 8 && f.ready("stones", 5) ? 2 : 0]]);
    },
};

/** By the body's role (roster.js), so every kind has an answer. */
const WAY = {
    brute: BRUTE, raider: BLADE, bandit: BLADE, assassin: BLADE, stalker: BLADE, swarm: BLADE,
    knight: KNIGHT, sentinel: KNIGHT, warden: KNIGHT, guardian: KNIGHT, boss: KNIGHT,
    mage: CASTER, cultist: CASTER, mummy: CASTER, golem: GOLEM,
};
/** A captain's health at level 10, whatever it is made from. */
const HP = { brute: 900, golem: 980, knight: 800, sentinel: 800, warden: 860, mage: 620, cultist: 620, mummy: 700 };
const HP_ELSE = 640;

const NAMES = {
    cold: ["Hroth Who Shut the Gate", "Old Splinter", "The Ninth Lantern", "Ysmir Coldhand", "Brannoch the Quiet", "Mother Hoar"],
    sand: ["Azhar of the Buried Bell", "The Brass Reeve", "Sefu Longshadow", "Khatun Redveil", "The Tallyman", "Ishme the Unburied"],
    ash: ["Vharok Cinderjaw", "The Last Stoker", "Dame Slag", "Orrin Halfburned", "The Bellows King", "Sister Clinker"],
};

export class Captains {
    /**
     * @param {any} enemies
     * @param {{solids?:()=>any, hooks?:object}} [o]
     */
    constructor(enemies, o = {}) {
        this.e = enemies;
        this.solids = o.solids || (() => null);
        this.hooks = o.hooks || {};
        this._clones = Object.create(null);
        /** @type {Captain[]} */
        this.live = [];
        enemies.captains = this;
    }

    /** The captain's own body record: the field one stays as it is. */
    _unit(key) {
        const had = this._clones[key];
        if (had) return had;
        const units = this.e.units, b = this.e.unitIndex(key);
        if (b < 0) return null;
        const u = units[b];
        // One record for each kind, however many of these were ever made.
        for (const q of units) if (q.captain && q.of === b) return (this._clones[key] = q);
        const c = Object.assign({}, u, {
            of: b, index: units.length, captain: true, tier: TIER.ELITE, leash: 1e9, post: 0,
            hp: HP[u.animRole] || HP_ELSE, poise: 190, hyperArmor: true, reformS: 0, cloak: false, buriedM: 0,
            carapace: false, carapaceHp: 0, cores: 0, shield: false, parry: false, visor: false, wardM: 0, holdGround: false,
            bodyScale: u.bodyScale * SIZE, height: u.height * SIZE, radius: u.radius * (1 + (SIZE - 1) * 0.7),
        });
        units.push(c);
        this._clones[key] = c;
        return c;
    }

    /** @returns {{id:number, name:string, hint:string}|null} */
    rise(key, x, z, level, o = {}) {
        const e = this.e, u = this._unit(key);
        if (u === null) return null;
        const names = NAMES[u.realm] || NAMES.cold;
        const name = o.name || names[(rngSeed(o.seed | 0, Math.round(x), Math.round(z), 7) >>> 0) % names.length];
        u.name = name;
        const id = e.spawn(u.index, x, z, level);
        if (id < 0) return null;
        let i = -1;
        for (let n = 0; n < e.alive.length; n++) if (e.alive[n] && e.id[n] === id) i = n;
        const def = WAY[u.animRole] || BRUTE;
        e.dmgScale[i] *= green(level);
        const f = new Captain({
            enemies: e, registry: e.registry, controller: e.controller, terrain: e.terrain,
            hazards: new OwnMarks(e.hazards), props: new NoProps(e.props, this.solids), hooks: this.hooks,
        });
        f.onCall = o.onCall || null;
        f.begin({ ...def, tint: u.realmIx, arenaM: o.r || def.arenaM }, i, id, o.ax === undefined ? x : o.ax, o.az === undefined ? z : o.az, level);
        this.live.push(f);
        return { id, name, hint: def.hint };
    }

    _of(i) {
        for (let k = 0; k < this.live.length; k++) if (this.live[k].i === i && this.live[k].on) return this.live[k];
        return null;
    }

    /** Its brain for the frame. @returns {number} metres off the ground */
    drive(i, u, dist, ux, uz, sm, dt) {
        const f = this._of(i);
        if (f === null || f.id !== this.e.id[i]) { this.e.scripted[i] = 0; return 0; }
        f.drive(i, u, dist, ux, uz, sm, dt);
        return f.hop;
    }

    /** What a blow does to captain `i`. */
    blow(i, dmg) {
        const f = this._of(i);
        if (f === null) return dmg;
        let g = f.guardMult;
        if (f.def.front && (f.mode === "think" || f.mode === "tele") && Math.abs(f.side) < 1.2) g *= FRONT_LET;
        return dmg * g;
    }

    /** Is captain `i` turning blows from the front just now? */
    guarding(i) { const f = this._of(i); return f !== null && f.guardMult <= OUTSIDE_LET || (f !== null && !!f.def.front && (f.mode === "think" || f.mode === "tele") && Math.abs(f.side) < 1.2); }

    /** Slot `i` is gone, one way or the other. */
    gone(i) {
        for (let k = this.live.length - 1; k >= 0; k--) if (this.live[k].i === i) { this.live[k].end(); this.live.splice(k, 1); }
    }

    clear() { for (const f of this.live) f.end(); this.live.length = 0; }
}
export { WAY as CAPTAIN_WAYS, NAMES as CAPTAIN_NAMES };
