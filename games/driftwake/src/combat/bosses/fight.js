/**
 * BOSS FIGHT — the machine that runs one authored boss.
 *
 * The field AI (combat/enemies.js) still owns the BODY: its registry slot,
 * death, knockback, ground snap and rendering. While a body is `scripted`, this
 * object is its brain. A fight is a DEFINITION (bosses/scripts.js):
 *
 *   {
 *     arenaM, scale, speed, turn, range,       // metres, x size, m/s, rad/s, m
 *     phases: [0.65, 0.35],                    // hp fractions that open 2, 3
 *     moves: { name: MOVE }, setup(f), choose(f) -> move name | null,
 *     guard(f) -> damage-taken multiplier, tick(f, dt), onPhase(f, n),
 *     onBreak(f)                               // the stance bar emptied
 *   }
 *   MOVE = { clip, tele, act, rec, track, begin(f), strike(f), during(f, dt),
 *            end(f), rate }
 *
 * Every move runs TELE (pose scrubbed to the tell, body tracks the player for
 * `track` of it and then COMMITS) -> ACT -> REC, the punish window. That rhythm
 * is the contract with the player: a move that has committed can be stepped
 * around, and something always opens afterwards.
 *
 * Damage numbers are written at the level-10 anchor and scaled by the body's
 * own `dmgScale`, like every other enemy. Allocation: only on move edges.
 */

import { HAZ, HAZ_TINT } from "./hazards.js";
import { rngSeed, rngNext } from "../../core/rng.js";
import { challenge } from "../../core/difficulty.js";

/** Seconds of untouchable phase change. */
const PHASE_S = 2.2;
/** Think time between moves, by phase. */
const GAP_S = [0.75, 0.55, 0.4];
/** The least time a ground mark is on the floor before it bites, s. Reading it
 *  takes ~0.35 s and leaving a 4 m circle ~0.45 s, so nothing may be shorter,
 *  however hasty the boss has become. */
const MIN_WARN_S = 0.8;
/** Per fall to this boss: he deals this much less, and takes this much more. */
const MERCY_TAKE = 0.16, MERCY_GIVE = 0.14;
/** Metres past the ring's edge from which nothing hurts him. */
const OUTSIDE_M = 2;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class BossFight {
    /**
     * @param {{enemies:any, registry:any, controller:any, terrain:any,
     *   hazards:import("./hazards.js").Hazards, props:import("./props.js").ArenaProps,
     *   lockOn?:any, spells?:any, hooks?:{say?:(t:string)=>void,
     *   sound?:(name:string,x:number,y:number,z:number)=>void,
     *   shake?:(n:number)=>void}}} o
     */
    constructor(o) {
        this.e = o.enemies; this.reg = o.registry; this.c = o.controller;
        this.terrain = o.terrain; this.hazards = o.hazards; this.props = o.props;
        this.lockOn = o.lockOn || null; this.spells = o.spells || null;
        this.hooks = o.hooks || {};
        this.on = false;
        this.def = null;
        this._rng = new Uint32Array(1);
        this.stats = { moves: {}, breaks: 0, phases: 0, adds: 0 };
        /** Every blow on the boss: guard, then the definition's own rule. */
        this._guardFn = (dmg, o) => {
            if (!this.on || this.u === undefined || this.guardMult <= 0) return 0;
            const d = dmg * this.guardMult;
            return this.def.onHit ? this.def.onHit(this, d, (o && o.tag) || "") : d;
        };
    }

    /**
     * @param {object} def @param {number} i enemy slot @param {number} id
     * @param {number} ax @param {number} az @param {number} level
     */
    begin(def, i, id, ax, az, level) {
        this.def = def; this.i = i; this.id = id; this.level = level;
        this.ax = ax; this.az = az;
        this.on = true;
        this.t = 0;
        this.phase = 1;
        /** intro | think | tele | act | rec | stun | shift */
        this.mode = "intro";
        this.outside = false;
        this.modeT = 0;
        this.move = null; this.moveName = null;
        this.gap = 0.4;
        this.stunS = 0; this.stunMult = 1;
        this.turnMult = 1; this.speedMult = 1;
        this.farT = 0; this.nearT = 0; this.behindT = 0;
        this.strafe = 1;
        /** Per-fight scratch the definition owns. */
        this.v = {};
        this.u = this.e.units[this.e.unitOf[i]];
        this.s = this.reg.slot(id);
        this.x = this.e.x[i]; this.z = this.e.z[i]; this.yaw = this.e.yaw[i];
        this.ux = 0; this.uz = 1; this.dist = 99; this.sm = 1; this.hp01 = 1;
        /** Until then the stance bar is sealed: one break per opening. */
        this.sealed = 0;
        // An authored fight is longer than the field body's hit points.
        if (def.hp) { this.reg.hpMax[this.s] *= def.hp; this.reg.hp[this.s] = this.reg.hpMax[this.s]; }
        // How hard he hits against the field's own scale. Later Wardens hit harder.
        if (def.bite) this.e.dmgScale[i] *= def.bite;
        this.adds = [];
        this._cd = Object.create(null);
        this._last = null;
        /** Times each move was open and passed over: it grows likelier, so a
         *  fight shows all a Warden can do. */
        this._passed = {};
        this._wasBroken = false;
        this._rng[0] = rngSeed(id, level, Math.round(ax * 16), Math.round(az * 16));
        this.stats = { moves: {}, breaks: 0, phases: 0, adds: 0 };
        this.e.scripted[i] = 1;
        this.e.fight = this;
        this.guardMult = 0;
        /** Metres his bigger body adds to every blow he strikes from where he stands. */
        this.grow = ((def.size || 1) - 1) * 1.2;
        this.range = def.range + this.grow;
        /** Script-set pace: windups x haste, thinking gaps x gapMult. */
        this.haste = 1; this.gapMult = 1;
        /** Times the player has fallen to him, 0-4 (`lend` sets it). */
        this.mercy = 0;
        /** Metres off the ground, for a leap. */
        this.hop = 0;
        this.reg.guardId = id;
        this.reg.guardFn = this._guardFn;
        this.hazards.clear();
        this.props.clear();
        this.hazards.shelter = null;
        if (def.setup) def.setup(this);
    }

    /** The Echo's help for a player who keeps falling to this boss. */
    lend(n) {
        this.mercy = n;
        this.e.dmgScale[this.i] *= 1 - MERCY_TAKE * n;
    }

    /** The last Warden has watched the rider gather it all, and matches a share of it:
     *  with every gift and boon he fell in a minute and never came close. A rider
     *  who carries nothing meets him as he was written. @param {any} m the modifiers */
    match(m) {
        const k = this.def.match;
        if (!k || !m) return;
        this.reg.hpMax[this.s] *= 1 + k * Math.max(0, (m.dmgAll || 1) / (m.cdMult || 1) - 1);
        this.reg.hp[this.s] = this.reg.hpMax[this.s];
        this.e.dmgScale[this.i] *= 1 + k * Math.max(0, (m.maxHp || 1) / (m.heavyTaken || 1) - 1);
    }

    /** The intro is over: fight. */
    go() { if (this.mode === "intro") this._mode("think"); }

    /** Tear the arena down. @param {boolean} [keepProps] */
    end(keepProps) {
        if (!this.on) return;
        this.on = false;
        this.hazards.clear();
        this.hazards.shelter = null;
        if (keepProps) for (let k = 0; k < this.props.on.length; k++) this.props.shatter(k);
        else this.props.clear();
        for (const a of this.adds) this.e.despawn(a);
        this.adds.length = 0;
        if (this.lockOn) this.lockOn.focus.delete(this.id);
        if (this.reg.guardId === this.id) { this.reg.guardId = -1; this.reg.guardFn = null; }
        if (this.e.fight === this) this.e.fight = null;
        if (this.e.alive[this.i] && this.e.id[this.i] === this.id) this.e.scripted[this.i] = 0;
    }

    // ---------------------------------------------------------- script verbs

    rnd() { return rngNext(this._rng, 0); }
    /** Arena-relative point at bearing a, radius r. */
    at(a, r) { return { x: this.ax + Math.sin(a) * r, z: this.az - Math.cos(a) * r }; }
    /** Point `m` ahead of the boss (its own facing). */
    reach(m) { return this.ahead(m + this.grow); }
    ahead(m, off = 0) {
        const y = this.yaw + off;
        return { x: this.x + Math.sin(y) * m, z: this.z - Math.cos(y) * m };
    }
    say(t) { if (this.hooks.say) this.hooks.say(t); }
    sound(n, x = this.x, z = this.z) {
        if (this.hooks.sound) this.hooks.sound(n, x, this.terrain.heightAt(x, z) + 1, z);
    }
    /** Healing shakes loose whenever the player earns an opening. */
    drop(n) { if (this.hooks.motes) this.hooks.motes(this.x, this.z, n); }
    shake(n) { if (this.hooks.shake) this.hooks.shake(n); }
    ready(name, s) { return this.t - (this._cd[name] ?? -99) >= s; }

    /** Add a hazard with this boss's level scaling. */
    haz(o) {
        o.dmg = (o.dmg || 0) * this.e.dmgScale[this.i];
        if (o.burn) o.burn *= this.e.dmgScale[this.i];
        if (o.tint === undefined) o.tint = this.def.tint;
        return this.hazards.add(o);
    }
    disc(x, z, r, dmg, tele, more) { return this.haz(Object.assign({ kind: HAZ.DISC, x, z, r, dmg, tele }, more)); }
    cone(r, half, dmg, tele, more) { return this.haz(Object.assign({ kind: HAZ.CONE, x: this.x, z: this.z, yaw: this.yaw, r, half, dmg, tele }, more)); }
    line(len, half, dmg, tele, more) { return this.haz(Object.assign({ kind: HAZ.LINE, x: this.x, z: this.z, yaw: this.yaw, len, half, dmg, tele }, more)); }
    ring(r0, r, dmg, tele, speed = 13, more) { return this.haz(Object.assign({ kind: HAZ.RING, x: this.x, z: this.z, r0, r, dmg, tele, active: (r - r0) / speed, linger: 0.25 }, more)); }

    /** Where the player will be in `s` seconds, kept inside the arena. */
    predict(s, k = 0.7) {
        let x = this.c.position.x + this.c.velocity.x * s * k;
        let z = this.c.position.z + this.c.velocity.z * s * k;
        const dx = x - this.ax, dz = z - this.az, d = Math.hypot(dx, dz), m = this.def.arenaM;
        if (d > m) { x = this.ax + dx / d * m; z = this.az + dz / d * m; }
        return { x, z };
    }
    /** Throw a prop; its disc lands with it. */
    lob(kind, to, r, dmg, flight, more, scale = 1) {
        const y = this.terrain.heightAt(this.x, this.z) + this.u.height * 0.8;
        this.props.throwTo(kind, this.x, y, this.z, to.x, to.z, flight, 4 + flight * 2.5, scale);
        return this.disc(to.x, to.z, r, dmg, flight, more);
    }
    /** Open the boss up for `s` seconds at `mult` damage taken. */
    stun(s, mult = 1.5) {
        this._abort();
        this.stunS = s; this.stunMult = mult;
        this._mode("stun");
        this.stats.breaks++;
        this.shake(0.5);
        // Whoever keeps falling to him also finds more light in each opening.
        this.drop(1 + Math.min(3, this.mercy) + challenge.light);
    }
    /** Summon helpers around the arena, never more than `cap` alive. */
    summon(key, n, cap, r = 12) {
        this._reap();
        let made = 0;
        for (let k = 0; k < n && this.adds.length < cap; k++) {
            const a = this.rnd() * 6.283 + k * 2.1;
            const p = this.at(a, r);
            const id = this.e.spawn(key, p.x, p.z, this.level - 1);
            if (id > 0) { this.adds.push(id); made++; }
        }
        this.stats.adds += made;
        return made;
    }
    addsAlive() { this._reap(); return this.adds.length; }
    _reap() {
        for (let k = this.adds.length - 1; k >= 0; k--) {
            const s = this.reg.slot(this.adds[k]);
            if (s < 0 || this.reg.hp[s] <= 0) this.adds.splice(k, 1);
        }
    }
    /** Weak point: `m` ahead at bearing `off`, `h` up (fraction of height). */
    focus(off, m, h) {
        if (!this.lockOn) return;
        if (off === null) { this.lockOn.focus.delete(this.id); return; }
        const p = this.ahead(m, off);
        let f = this.lockOn.focus.get(this.id);
        if (!f) { f = { x: 0, y: 0, z: 0 }; this.lockOn.focus.set(this.id, f); }
        f.x = p.x; f.z = p.z;
        f.y = this.terrain.heightAt(this.x, this.z) + this.u.height * h;
    }
    /** Bearing of the player off the boss's nose: 0 = in front, +-PI behind. */
    get side() { return wrap(Math.atan2(this.ux, -this.uz) - this.yaw); }

    walk(dirX, dirZ, speed, dt) {
        const v = speed * this.speedMult * this.sm;
        this.x += dirX * v * dt; this.z += dirZ * v * dt;
        this.e.speedNow[this.i] = v;
    }
    turn(rate, dt) {
        const d = wrap(Math.atan2(this.ux, -this.uz) - this.yaw);
        const m = rate * dt;
        this.yaw = wrap(this.yaw + (d > m ? m : d < -m ? -m : d));
    }

    // -------------------------------------------------------------- the frame

    /**
     * Called by `Enemies._brain` in place of the field AI, after death, CC and
     * timers have been handled. @param {object} u @param {number} dt
     */
    drive(i, u, dist, ux, uz, sm, dt) {
        const e = this.e, reg = this.reg, s = reg.slot(this.id);
        if (!this.on || i !== this.i || s < 0) return;
        const def = this.def;
        this.u = u; this.s = s; this.dist = dist; this.ux = ux; this.uz = uz;
        // A slow may drag a boss, never pin it.
        this.sm = Math.max(0.65, sm);
        this.x = e.x[i]; this.z = e.z[i]; this.yaw = e.yaw[i];
        this.hp01 = reg.hp[s] / reg.hpMax[s];
        this.t += dt; this.modeT += dt;
        e.speedNow[i] = 0;

        // How the player is playing, for the answers to camping and hugging.
        this.farT = dist > this.range + 7 ? this.farT + dt : 0;
        this.nearT = dist < u.radius + 2.2 ? this.nearT + dt : Math.max(0, this.nearT - dt * 2);
        this.behindT = Math.abs(this.side) > 1.9 && dist < 8 ? this.behindT + dt : 0;

        // Phase floors: the threshold is a wall, so a burst cannot skip one.
        const next = def.phases[this.phase - 1];
        if (next !== undefined && this.hp01 <= next && this.mode !== "shift" && this.mode !== "intro") {
            this._abort();
            this.phase++;
            this.stats.phases++;
            this._mode("shift");
            // One good rest a phase: more than this and no mistake ever counted.
            this.drop(3);
            this.hazards.clear();
            if (def.onPhase) def.onPhase(this, this.phase);
            this.sound("boss_phase");
            this.shake(0.7);
        }
        // The stance bar emptied (damageable.js opened breakUntil).
        const broken = reg.time < reg.breakUntil[s];
        if (broken && !this._wasBroken && this.mode !== "shift" && this.mode !== "intro") {
            const left = reg.breakUntil[s] - reg.time;
            this.stun(left, 1);
            if (def.onBreak) def.onBreak(this);
        }
        this._wasBroken = broken;
        if (this.mode === "stun" || this.mode === "shift") this.sealed = this.t + 9;
        if (this.t < this.sealed) reg.poise[s] = reg.poiseMax[s];

        if (def.tick && this.mode !== "intro") def.tick(this, dt);
        this["_" + this.mode](dt);

        // ---- damage taken this frame
        let g = def.guard ? def.guard(this) : 1;
        g *= 1 + MERCY_GIVE * this.mercy;
        // Nothing is won from outside the ring he cannot leave.
        const p = this.c.position;
        this.outside = Math.hypot(p.x - this.ax, p.z - this.az) > def.arenaM + OUTSIDE_M;
        if (this.mode === "intro" || this.mode === "shift" || this.outside) g = 0;
        else if (this.mode === "stun") g = Math.max(g, 1) * this.stunMult;
        this.guardMult = g;

        // ---- stay in the ring, out of the pillars
        const dx = this.x - this.ax, dz = this.z - this.az;
        const d = Math.hypot(dx, dz), lim = def.arenaM - u.radius;
        if (d > lim) { this.x = this.ax + dx / d * lim; this.z = this.az + dz / d * lim; }
        if (this.mode !== "act") this.props.pushOut(this, u.radius);
        e.x[i] = this.x; e.z[i] = this.z; e.yaw[i] = this.yaw;
    }

    _mode(m) { this.mode = m; this.modeT = 0; }

    _abort() {
        const e = this.e, i = this.i;
        if (this.move && this.move.end) this.move.end(this, true);
        this.hop = 0;
        this.move = null;
        e.flash[i] = 0; e.lunge[i] = 0; e.hold[i] = 0; e.atk[i] = -1;
    }

    /** Risen and roaring: a full swing at the sky, once, then he waits. */
    _intro(dt) {
        const e = this.e, i = this.i, t = this.modeT;
        this.turn(3, dt);
        if (t < 0.7 || t > 3.2) { e.reqClip(i, 0, -1); e.hold[i] = 0; return; }
        if (e.flash[i] === 0 && e.hold[i] === 0) e.clipPick(i, this.def.roar || 5);
        if (t < 1.9) { e.flash[i] = (t - 0.7) / 1.2; return; }
        if (e.flash[i] > 0) { this.sound("boss_roar"); this.shake(0.55); }
        e.flash[i] = 0;
        e.hold[i] = Math.max(0.01, 1 - (t - 1.9) / 1.3);
    }

    _shift(dt) {
        this.e.reqClip(this.i, 3, -1);
        if (this.modeT >= PHASE_S) { this.gap = 0.2; this._mode("think"); }
    }

    _stun(dt) {
        this.e.reqClip(this.i, 3, -1);
        this.e.flinchT[this.i] = 0.3;
        if (this.modeT >= this.stunS) {
            if (this.def.onStunEnd) this.def.onStunEnd(this);
            this.gap = 0.3;
            this._mode("think");
        }
    }

    _think(dt) {
        const def = this.def, e = this.e, i = this.i;
        this.turn(def.turn * this.turnMult, dt);
        this.gap -= dt;
        const want = this.range;
        if (this.dist > want + 1) {
            this.walk(Math.sin(this.yaw), -Math.cos(this.yaw), def.speed * (this.dist > want + 8 ? 1.5 : 1), dt);
        } else if (this.dist < want * 0.55) {
            this.walk(-this.ux, -this.uz, def.speed * 0.5, dt);
        } else {
            // Prowl round the player rather than standing still to be shot.
            if (this.rnd() < dt * 0.35) this.strafe = -this.strafe;
            this.walk(-this.uz * this.strafe, this.ux * this.strafe, def.speed * 0.5, dt);
        }
        e.reqClip(i, e.speedNow[i] > def.speed * 1.2 ? 2 : 1, -1);
        if (this.gap > 0) return;
        const name = def.choose(this);
        if (!name) { this.gap = 0.15; return; }
        this.start(name);
    }

    /** Begin a move by name (scripts chain with this from `end`). */
    start(name) {
        const m = this.def.moves[name];
        this.move = m; this.moveName = name;
        this._last = name;
        this._cd[name] = this.t;
        this.stats.moves[name] = (this.stats.moves[name] || 0) + 1;
        this.teleS = typeof m.tele === "function" ? m.tele(this) : m.tele;
        this.teleS = Math.max(MIN_WARN_S, this.teleS * this.haste * challenge.warn);
        this.e.clipPick(this.i, m.clip);
        this._committed = false;
        this._mode("tele");
        if (m.begin) m.begin(this);
        this.sound(m.cue || "boss_windup");
    }

    _tele(dt) {
        const m = this.move, e = this.e, i = this.i;
        const k = Math.min(1, this.modeT / this.teleS);
        const track = Math.min(m.track === undefined ? 0.6 : m.track,
            1 - MIN_WARN_S / this.teleS);
        if (k < track) this.turn(this.def.turn * this.turnMult * (m.turn || 1.6), dt);
        else if (!this._committed) {
            this._committed = true;
            // The ground tell is drawn on COMMIT, from the locked facing, with
            // exactly the time that is left: it never slides with the player.
            this.left = Math.max(0.05, this.teleS - this.modeT);
            if (m.commit) m.commit(this);
        }
        if (this._committed && m.wind) m.wind(this, 1 - (this.teleS - this.modeT) / this.left);
        e.flash[i] = k;
        e.reqClip(i, m.clip, k * 0.45);
        if (k < 1) return;
        e.flash[i] = 0; e.lunge[i] = m.lunge === undefined ? 0.5 : m.lunge;
        e.hold[i] = 1;
        this._mode("act");
        if (m.strike) m.strike(this);
        this.sound(m.hit || "boss_impact");
    }

    _act(dt) {
        const m = this.move;
        this.e.hold[this.i] = 1;
        if (m.during && m.during(this, dt) === false) { this._finish(); return; }
        // `during` may have stunned the boss (a charge into a pillar).
        if (this.mode !== "act") return;
        if (this.modeT >= (m.act || 0.15)) this._finish();
    }

    _finish() {
        const m = this.move;
        this.move = m;
        this._mode("rec");
        if (m.end) m.end(this, false);
    }

    _rec(dt) {
        const m = this.move, r = m ? m.rec : 0.5;
        this.e.hold[this.i] = Math.max(0, 1 - this.modeT / Math.max(0.3, r));
        if (this.modeT < r) return;
        this.e.hold[this.i] = 0;
        this.move = null;
        this.gap = GAP_S[Math.min(2, this.phase - 1)] * (0.7 + this.rnd() * 0.6) * this.gapMult;
        this._mode("think");
    }

    /**
     * Weighted pick that never repeats a move twice running if it can help it.
     * @param {[string, number][]} table @returns {string|null}
     */
    pick(table) {
        let sum = 0, got = null;
        for (const r of table) sum += this._weight(r);
        if (sum <= 0) return null;
        let k = this.rnd() * sum;
        for (const r of table) {
            const w = this._weight(r);
            if (w <= 0) continue;
            k -= w;
            if (got === null && k <= 0) got = r[0];
            else this._passed[r[0]] = (this._passed[r[0]] || 0) + 1;
        }
        if (got === null) got = table[table.length - 1][0];
        this._passed[got] = 0;
        return got;
    }

    _weight(r) {
        if (!(r[1] > 0)) return 0;
        return r[1] * (r[0] === this._last ? 0.25 : 1 + 0.4 * (this._passed[r[0]] || 0));
    }

    /** Body contact during a dash. @returns {boolean} */
    contact(pad, dmg) {
        const d = Math.hypot(this.c.position.x - this.x, this.c.position.z - this.z);
        if (d > this.u.radius + pad || this.c.airHeight > 1.2) return false;
        this.e._hurtPlayer(dmg * this.e.dmgScale[this.i], this.x, this.z);
        return true;
    }
}
export { HAZ_TINT };
