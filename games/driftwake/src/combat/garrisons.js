/**
 * GARRISONS: who holds a stronghold, and in what order they come.
 *
 *   const g = ctx.garrisons.start({ id, x, z, realm, level, r, waves, captain, twist })
 *     waves    [[key, count], ...] for each wave; [] = straight to the captain
 *     captain  a creature's key, or null; `count` of them (2 = twins)
 *     hold     true = the captain waits for g.release()
 *     yaw      where the gate faces, if there is one (later waves come from behind)
 *   g = { id, state, wave, waves, total, killed, alive, name, hint, release(), call(list) }
 *     state    'idle' nobody has seen you | 'fight' | 'captain' | 'won'
 *     wave     1-based, the one that came last
 *   ctx.garrisons.stop(id)
 *   bus 'garrison:wave' {id, wave, waves}, 'garrison:captain' {id, name, hint}, 'garrison:won' {id}
 *
 * The first wave stands its watch where you can see it as you ride in. The rest
 * come over the back of the yard, never out of thin air in front of you. A
 * wave does not wait for the last body of the one before it, and nobody has to
 * hunt a straggler: the next one comes when the yard has thinned.
 */

import { JOB, PLAN } from "./packs.js";
import { rngNext, rngSeed } from "../core/rng.js";

/** The most bodies one yard has standing at once; the rest queue behind. */
const YARD_MAX = 18;
/** The next wave comes when this share of the last still stands, or after so long. */
const THIN = 0.45, WAVE_MAX_S = 26, WAVE_GAP_S = 1.4;
/** Between two bodies of a wave coming over the wall. */
const STEP_S = 0.16;
const CAPTAIN_GAP_S = 2.4;
/** So many small ones for each one asked for, until the whole garrison is this big. */
const SMALL_X = 1.7, ALL_MAX = 26;
/** Nobody comes up nearer the rider than this. */
const CLEAR_M = 17;
/** Pack slots of squads.js that belong to garrisons. */
const SLOT0 = 2, SLOTS = 2;
const MAX_LIVE = 40;

const FRONT = { knight: 1, guardian: 1, golem: 1, brute: 1, warden: 1, sentinel: 1, boss: 1 };
const SIDE = { assassin: 1, bandit: 1, stalker: 1, raider: 1 };
const BACK = { mage: 1, cultist: 1 };

// Fall to the same garrison and its blows weigh less the next time, down to this.
const MERCY = 0.14, MERCY_MAX = 4;
// A place just won stays quiet this long, this far past its edge.
const QUIET_S = 40, QUIET_M = 80;

/** A wave as a pack: who holds the line, who goes round, who stays behind it. */
export function shapeOf(name, realm, keys, roleOf) {
    const P = { name, realm, gate: 1, plan: PLAN.WALL, units: [], jobs: [], right: [], fwd: [], hp: [],
        lead: -1, fall: "", banner: -1, call: null };
    let f = 0, s = 0, b = 0, p = 0;
    for (const key of keys) {
        const role = roleOf(key);
        let job = JOB.PACK, x, y;
        if (FRONT[role]) { job = JOB.FRONT; x = (f & 1 ? -1 : 1) * Math.ceil(f / 2) * 2.6; y = 3; f++; }
        else if (BACK[role]) { job = JOB.BACK; x = (b & 1 ? -1 : 1) * (2 + (b >> 1) * 3); y = -4.5; b++; }
        else if (SIDE[role]) { job = JOB.FLANK; x = (s & 1 ? -1 : 1) * (9 + (s >> 1) * 2.5); y = 0; s++; }
        else { x = (p & 1 ? -1 : 1) * Math.ceil(p / 2) * 2.2; y = 0.5 - (p >> 2) * 1.6; p++; }
        // A little out of line, each its own way: people on watch, not a fence.
        const k = P.units.length; x += Math.sin(k * 12.9 + 1.7) * 0.9; y += Math.sin(k * 7.3 + 0.4) * 1.3;
        P.units.push(key); P.jobs.push(job); P.right.push(x); P.fwd.push(y); P.hp.push(1);
    }
    if (f === 0) P.plan = PLAN.SWARM;
    return P;
}

export class Garrisons {
    /**
     * @param {{enemies:any, registry:any, controller:any, bus:any, captains?:any,
     *   solids?:()=>any, view?:()=>any}} o
     */
    constructor(o) {
        this.e = o.enemies; this.reg = o.registry; this.c = o.controller; this.bus = o.bus;
        this.captains = o.captains || null;
        this.solids = o.solids || (() => null);
        this._view = o.view || (() => null);
        /** @type {any[]} */
        this.live = [];
        this.time = 0;
        this._rng = new Uint32Array(1);
        this.stats = { started: 0, won: 0, spawned: 0 };
        this._falls = Object.create(null);
        if (o.bus) o.bus.on("player:died", () => { const g = this._up(); if (g) this._falls[g.id] = (this._falls[g.id] || 0) + 1; });
        this._calmX = 0; this._calmZ = 0; this._calmR = 0; this._calmTo = 0;
    }

    /** @returns {any} the handle, or null without an id */
    start(o) {
        if (!o || o.id === undefined) return null;
        this.stop(o.id);
        // The small ones come in numbers, unless whoever asks has counted (`exact`).
        let small = 0, big = 0;
        for (const w of o.waves || []) for (const [key, n] of w) if (this._small(key)) small += n; else big += n;
        const x = o.exact ? 1 : Math.max(1, Math.min(SMALL_X, (ALL_MAX - big) / Math.max(1, small)));
        const waves = (o.waves || []).map((w) => {
            const keys = [];
            // Big ones first: they are the shape the small ones fill.
            for (const [key, n] of w) if (!this._small(key)) for (let k = 0; k < n; k++) keys.push(key);
            for (const [key, n] of w) if (this._small(key)) for (let k = Math.round(n * x); k > 0; k--) keys.push(key);
            return keys;
        });
        let total = 0;
        for (const w of waves) total += w.length;
        const count = o.captain ? Math.max(1, o.count | 0 || 1) : 0;
        const g = {
            id: o.id, x: o.x, z: o.z, realm: o.realm, level: o.level | 0 || 1, r: o.r || 24,
            twist: o.twist || "", yaw: o.yaw === undefined ? NaN : o.yaw, captain: o.captain || null, count,
            state: "idle", wave: 0, waves: waves.length, total: total + count, killed: 0, alive: 0, name: "", hint: "",
            _waves: waves, _hold: !!o.hold, _names: o.name ? [].concat(o.name) : [], _q: [], _ids: new Int32Array(MAX_LIVE).fill(-1), _cap: [],
            _next: 0, _since: 0, _step: 0, _size: 0, _slot: 0, _capAt: 0, _on: true,
            release() { this._hold = false; },
            /** Help from outside (a bell, a horn): more bodies, not a wave. */
            call: (list) => { for (const [key, n] of list) for (let k = 0; k < n; k++) { g._q.push(key); g.total++; } g._fresh = true; },
        };
        this.live.push(g);
        this.stats.started++;
        return g;
    }

    _small(key) { const u = this.e.unitIndex(key); return u >= 0 && this.e.units[u].tier === 0 && !this.e.units[u].caster; }

    /** The live handle of `id`, or null. */
    of(id) { for (const g of this.live) if (g.id === id) return g; return null; }

    /** Is (x, z) on or near held ground? Roaming packs keep out. */
    holds(x, z, pad = 45) {
        for (const g of this.live) {
            const dx = x - g.x, dz = z - g.z, r = g.r + pad;
            if (dx * dx + dz * dz < r * r) return true;
        }
        return false;
    }
    /** Won a moment ago: time to look at it and choose the way on. */
    quiet(x, z) {
        const dx = x - this._calmX, dz = z - this._calmZ;
        return this.time < this._calmTo && dx * dx + dz * dz < this._calmR * this._calmR;
    }
    /** A garrison is up and fighting. */
    get fighting() { return this._up() !== null; }
    _up() { for (let k = 0; k < this.live.length; k++) { const g = this.live[k]; if (g.state === "fight" || g.state === "captain") return g; } return null; }

    stop(id) {
        for (let k = this.live.length - 1; k >= 0; k--) {
            const g = this.live[k];
            if (g.id !== id) continue;
            g._on = false;
            for (let n = 0; n < MAX_LIVE; n++) if (g._ids[n] > 0) this.e.despawn(g._ids[n]);
            this.live.splice(k, 1);
        }
    }
    clear() { while (this.live.length) this.stop(this.live[0].id); this._calmTo = 0; this.e.mercy = 1; }

    /** Every frame, after enemies.update. dt 0 does nothing. */
    update(dt) {
        if (dt <= 0) return;
        this.time += dt;
        for (let k = this.live.length - 1; k >= 0; k--) this._run(this.live[k], dt);
        const g = this._up();
        this.e.mercy = g === null ? 1 : 1 - MERCY * Math.min(MERCY_MAX, this._falls[g.id] || 0);
    }

    _run(g, dt) {
        if (g.state === "won") return;
        this._count(g);
        const p = this.c.position, dx = p.x - g.x, dz = p.z - g.z, d = Math.sqrt(dx * dx + dz * dz);
        if (g.state === "idle") {
            if (g.wave === 0 && g.waves > 0) this._send(g, true);
            if (g._q.length) this._feed(g, dt, true);
            if (d < g.r * 0.95 || g.killed > 0 || (g.alive > 0 && this._awake(g))) {
                g.state = g.waves > 0 ? "fight" : "captain";
                g._since = 0; g._capAt = this.time + 0.4;
                if (g.waves > 0) this._emit("garrison:wave", { id: g.id, wave: 1, waves: g.waves });
            }
            return;
        }
        g._since += dt;
        this._feed(g, dt, false);
        if (g.state === "fight") {
            const thin = g._q.length === 0 && g.alive <= Math.max(1, Math.floor(g._size * THIN));
            if (g.wave < g.waves) {
                if (thin || (g._q.length === 0 && g._since > (g.level <= 5 ? WAVE_MAX_S * 1.6 : WAVE_MAX_S))) {
                    if (g._next === 0) g._next = this.time + WAVE_GAP_S;
                    else if (this.time >= g._next) {
                        g._next = 0; g._since = 0;
                        this._send(g, false);
                        this._emit("garrison:wave", { id: g.id, wave: g.wave, waves: g.waves });
                    }
                }
            } else if (g._q.length === 0 && g.alive <= (g.captain ? 2 : 0)) {
                if (!g.captain) this._win(g);
                else if (!g._hold) { g.state = "captain"; g._capAt = this.time + CAPTAIN_GAP_S; }
            }
            return;
        }
        if (g._cap.length === 0) { if (!g._hold && this.time >= g._capAt) this._rise(g); return; }
        for (const id of g._cap) { const s = this.reg.slot(id); if (s >= 0 && this.reg.hp[s] > 0) return; }
        // Whoever still stands has nobody left to hold the place for.
        for (let n = 0; n < MAX_LIVE; n++) {
            const s = g._ids[n] > 0 ? this.reg.slot(g._ids[n]) : -1;
            if (s >= 0 && this.reg.hp[s] > 0) this.reg.damage(g._ids[n], 1e6, null);
        }
        g._q.length = 0;
        this._win(g);
    }

    _emit(name, o) { if (this.bus) this.bus.emit(name, o); }
    _win(g) {
        this._calmX = g.x; this._calmZ = g.z; this._calmR = g.r + QUIET_M; this._calmTo = this.time + QUIET_S;
        delete this._falls[g.id];
        g.state = "won"; g.alive = 0; this.stats.won++; 
        this._emit("garrison:won", { id: g.id });
    }

    /** Who has fallen since the last frame. */
    _count(g) {
        let n = 0;
        for (let k = 0; k < MAX_LIVE; k++) {
            const id = g._ids[k];
            if (id <= 0) continue;
            const s = this.reg.slot(id);
            if (s >= 0 && this.reg.hp[s] > 0) { n++; continue; }
            // A heap that will stand up again is not a kill yet.
            if (s >= 0 && this.reg.undying[s] === 1) { n++; continue; }
            g._ids[k] = -1;
            g.killed++;
        }
        g.alive = n;
    }

    _awake(g) {
        const e = this.e;
        for (let i = 0; i < e.alive.length; i++) if (e.alive[i] && !e.resting(i) && g._ids.indexOf(e.id[i]) >= 0) return true;
        return false;
    }

    /** Line the next wave up behind the wall. */
    _send(g, posted) {
        const keys = g._waves[g.wave++], e = this.e;
        g._slot = SLOT0 + g.wave % SLOTS;
        const at = this._gate(g, posted);
        this._rng[0] = rngSeed(g.wave, Math.round(g.x), Math.round(g.z), g.total);
        g._pack = shapeOf(g.id + ":" + g.wave, g.realm, keys, (key) => { const u = e.unitIndex(key); return u < 0 ? "swarm" : e.units[u].animRole; });
        g._place = 0; g._at = at; g._size = keys.length; g._step = 0;
        const p = this.c.position;
        if (e.squads) e.squads.begin(g._slot, g._pack, at.x, at.z, p.x, p.z, rngNext(this._rng, 0) < 0.5 ? -1 : 1);
        for (const key of keys) g._q.push(key);
    }

    /** Where a wave forms up: the yard for the first, the far side for the rest. */
    _gate(g, posted) {
        const p = this.c.position;
        if (posted) {
            const dx = p.x - g.x, dz = p.z - g.z, d = Math.hypot(dx, dz) || 1;
            return { x: g.x + dx / d * 4, z: g.z + dz / d * 4 };
        }
        const a0 = Math.atan2(g.x - p.x, -(g.z - p.z));
        let best = null, bs = -1e9;
        for (let k = 0; k < 7; k++) {
            const a = a0 + (k - 3) * 0.5, x = g.x + Math.sin(a) * g.r * 0.95, z = g.z - Math.cos(a) * g.r * 0.95;
            const s = Math.min(34, Math.hypot(x - p.x, z - p.z)) - Math.abs(k - 3) * 1.5 - (this._seen(x, z) ? 9 : 0);
            if (s > bs) { bs = s; best = { x, z }; }
        }
        return best;
    }

    /** Would the rider be looking at it? */
    _seen(x, z) {
        const v = this._view(), p = this.c.position;
        if (!v) return false;
        const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1;
        if ((dx * v.x + dz * v.z) / d < 0.55) return false;
        const s = this.solids();
        return !(s && s.ray(p.x, p.y + 1.6, p.z, x, p.y + 1.2, z) < 0.98);
    }

    /** One body at a time over the wall. */
    _feed(g, dt, posted) {
        if (g._q.length === 0) return;
        g._step -= dt;
        if (g._step > 0 || g.alive >= YARD_MAX) return;
        const e = this.e, key = g._q[0];
        if (e.vis && e.vis.ready && !e.vis.ready(key)) { g._step = 0.25; return; }
        const P = g._pack, n = P && g._place < P.units.length ? g._place : -1;
        const at = g._at || this._gate(g, false), a = rngNext(this._rng, 0) * Math.PI * 2;
        let x = at.x + (n >= 0 ? P.right[n] * 0.7 : Math.sin(a) * 4), z = at.z + (n >= 0 ? P.fwd[n] * 0.7 : -Math.cos(a) * 4);
        if (n >= 0) {
            const p = this.c.position, yaw = Math.atan2(p.x - at.x, -(p.z - at.z)), s = Math.sin(yaw), c = Math.cos(yaw);
            x = at.x + c * P.right[n] + s * P.fwd[n]; z = at.z + s * P.right[n] - c * P.fwd[n];
        }
        const o = { x, y: this.e.terrain.heightAt(x, z), z }, sol = this.solids();
        if (sol) sol.push(o, null, 1.2);
        const p = this.c.position, dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz) || 1;
        if (!posted && d < CLEAR_M) { o.x = p.x + dx / d * CLEAR_M; o.z = p.z + dz / d * CLEAR_M; }
        const id = e.spawn(key, o.x, o.z, g.level);
        if (id <= 0) { g._step = 0.4; return; }       // the pool is full: wait for a place
        g._q.shift(); if (n >= 0) g._place++;
        g._step = posted ? 0 : STEP_S;
        this._hold(g, id);
        for (let i = 0; i < e.alive.length; i++) {
            if (!e.alive[i] || e.id[i] !== id) continue;
            // Their ground is the yard: they give up at its edge, not at a leash's end.
            if (e.anchor) e.anchor(i, g.x, g.z, g.r + 34);
            if (n >= 0 && e.squads) e.squads.join(i, g._slot, n);
            if (!posted && e.arrive) e.arrive(i); else if (!posted) e.wake(i, 0.2);
            break;
        }
        this.stats.spawned++;
    }

    _hold(g, id) { for (let k = 0; k < MAX_LIVE; k++) if (g._ids[k] <= 0) { g._ids[k] = id; g.alive++; return; } }

    _rise(g) {
        const names = [];
        for (let k = 0; k < g.count; k++) {
            const a = (Number.isFinite(g.yaw) ? g.yaw : 0) + Math.PI + (g.count > 1 ? (k ? 0.7 : -0.7) : 0), m = Math.min(9, g.r * 0.4);
            const x = g.x + Math.sin(a) * m, z = g.z - Math.cos(a) * m;
            const got = this.captains ? this.captains.rise(g.captain, x, z, g.level + 1, {
                ax: g.x, az: g.z, r: g.r + 4, seed: g.total + k * 3, name: g._names[k],
                onCall: () => { if (g._on && k === 0) g.call(this._crew(g)); },
            }) : null;
            const id = got ? got.id : this.e.spawn(g.captain, x, z, g.level + 2);
            if (id <= 0) { if (k === 0) g._capAt = this.time + 0.5; break; }
            g._cap.push(id); names.push(got ? got.name : ""); if (got) g.hint = got.hint;
            this._hold(g, id);
        }
        if (g._cap.length === 0) return;
        g.count = g._cap.length;
        g.name = names.join(" and ");
        this._emit("garrison:captain", { id: g.id, name: g.name, hint: g.hint });
    }

    /** Whom a captain shouts for at half health: a few of its lightest. */
    _crew(g) {
        const imp = g.realm === "ash" ? "cinderImp" : g.realm === "sand" ? "duneImp" : "rimeImp";
        g._pack = null;
        g._at = this._gate(g, false);
        return [[imp, g.count > 1 ? 3 : 4]];
    }
}
