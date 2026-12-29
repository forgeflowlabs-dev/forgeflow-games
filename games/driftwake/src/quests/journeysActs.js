/**
 * THE FIVE ACTIVITIES (lane CAMPAIGN): what a journey part or a ring stone can
 * ask for besides touching and killing. Rules only: no words, no drawing.
 *
 *   ride   keep up with a companion along a line
 *   carry  a light that lives on speed, from stop to stop
 *   chase  run down something that runs away
 *   hold   stay in a ring while something kindles, and something else objects
 *   cut    ride through every cord before the knot closes
 *
 * None can be lost. Falling short costs seconds and starts again on the spot:
 * the companion waits, the light lies a few metres back, the ring keeps most of
 * its warmth, a cut cord stays cut the second time round.
 *
 * The second acts' eleven are in journeysMore.js; they run on the same clock.
 *
 * One runs at a time. `update` allocates nothing; routes are found a few cells
 * a frame. The owner listens through `tell(what, n)`:
 *   'start' 'at' (n = share of the way, 0..1) 'stop' (n = stop index) 'touch'
 *   'trouble' 'again' 'done'
 */
import { PLAY_RADIUS } from "../terrain/terrain.js";
import { enemyLevelFor } from "../combat/combatData.js";
import { rngNext, rngSeed } from "../core/rng.js";
import { begin as beginMore, step as stepMore, setUp, clearUp } from "./journeysMore.js";

const len2 = (x, z) => Math.sqrt(x * x + z * z);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const ACT = Object.freeze({
    FETCH_R: 6, ARRIVE_R: 10,
    RIDE_NEAR: 16, RIDE_FAR: 26, RIDE_UP_S: 11, RIDE_DOWN_S: 9, RIDE_AHEAD: 7,
    CARRY_SLOW: 6.0, CARRY_FAST: 8.5, CARRY_DOWN_S: 7, CARRY_UP_S: 5, CARRY_MERCY: 3,
    CHASE_TOUCH: 3.8, CHASE_HOME: 105, CHASE_TIRE_S: 5,
    HOLD_R: 13, HOLD_S: 38, HOLD_LEAK: 0.55, HOLD_FELL_S: 3.5, HOLD_FELL_R: 42, HOLD_FELL_MOST: 0.5,
    CUT_IN: 7, CUT_OUT: 30, CUT_S: 42, CUT_MORE_S: 12, CUT_SPEED: 4.5, CUT_NEAR: 48,
});
export const CORDS_MAX = 5;
export const ROUTE_MAX = 200;
const STEP = 5;

const FOES = {
    cold: [["rimeImp", "rimeImp", "hoarfrostSprite"], ["frostStalker", "rimeImp", "rimeImp"], ["rimeboundCultist", "rimeImp", "frostStalker"]],
    sand: [["duneImp", "duneImp", "scorpionHusk"], ["dustStalker", "duneImp", "duneImp"], ["windscourBandit", "windscourBandit", "dustMage"]],
    ash: [["cinderImp", "cinderImp", "scorchRaider"], ["sootStalker", "cinderImp", "cinderImp"], ["scorchRaider", "smokeMage", "scorchRaider"]],
};

/* ------------------------------------------------------------------ route */

const CELL = 12, N = 86, HALF = N * CELL / 2;
const NB = [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, 1, -1, -1, 1, -1, -1];

/** A gentle way over the ground: A* on a 12 m grid, then smoothed. */
export class Router {
    constructor(ctx) {
        this.ctx = ctx;
        this.x = new Float32Array(ROUTE_MAX); this.z = new Float32Array(ROUTE_MAX); this.y = new Float32Array(ROUTE_MAX);
        this.n = 0; this.length = 0; this.ready = false;
        this._g = new Float32Array(N * N); this._h = new Float32Array(N * N); this._from = new Int32Array(N * N);
        this._shut = new Uint8Array(N * N);
        this._heap = new Int32Array(N * N * 4); this._key = new Float32Array(N * N * 4); this._hn = 0;
        this._job = null;
    }

    /** @param {{x:number,z:number}[]} stops */
    plan(stops) { this.ready = false; this.n = 0; this._job = this._find(stops); }

    /** A slice of the search. @returns {boolean} ready */
    step() {
        if (this._job && this._job.next().done) { this._job = null; this.ready = true; }
        return this.ready;
    }

    /** Is something solid within `pad` metres? */
    solid(x, z, pad) {
        const L = this.ctx.landmarks;
        if (!L || !L._solid) return false;
        const A = L._solid, n = L._solidN;
        for (let i = 0; i < n; i++) {
            const o = i * 4, r = A[o + 2] + pad, dx = x - A[o], dz = z - A[o + 1];
            if (dx * dx + dz * dz < r * r) return true;
        }
        const F = L.field;                       // the smaller stones between the landmarks
        if (F && F.ready) for (let i = 0; i < F.solidN; i++) {
            const o = i * 4, r = F.solid[o + 2] + pad, dx = x - F.solid[o], dz = z - F.solid[o + 1];
            if (dx * dx + dz * dz < r * r) return true;
        }
        return false;
    }

    _push(c, k) {
        let i = this._hn++;
        const H = this._heap, K = this._key;
        while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; H[i] = H[p]; K[i] = K[p]; i = p; }
        H[i] = c; K[i] = k;
    }

    _pop() {
        const H = this._heap, K = this._key, out = H[0], n = --this._hn, c = H[n], k = K[n];
        let i = 0;
        for (;;) {
            let j = i * 2 + 1;
            if (j >= n) break;
            if (j + 1 < n && K[j + 1] < K[j]) j++;
            if (K[j] >= k) break;
            H[i] = H[j]; K[i] = K[j]; i = j;
        }
        H[i] = c; K[i] = k;
        return out;
    }

    *_find(stops) {
        const T = this.ctx.terrain, X = [stops[0].x], Z = [stops[0].z], pin = [0], cell = (v) => clamp(Math.floor((v + HALF) / CELL), 0, N - 1);
        const at = (c) => (c + 0.5) * CELL - HALF;
        for (let s = 0; s + 1 < stops.length; s++) {
            const A = stops[s], B = stops[s + 1], goal = cell(B.z) * N + cell(B.x), first = cell(A.z) * N + cell(A.x);
            this._g.fill(1e9); this._h.fill(NaN); this._shut.fill(0); this._hn = 0;
            this._g[first] = 0; this._from[first] = -1; this._push(first, 0);
            const high = (c) => { let h = this._h[c]; if (h !== h) h = this._h[c] = T.heightAt(at(c % N), at((c / N) | 0)); return h; };
            let ok = false, spent = 0;
            while (this._hn > 0) {
                const c = this._pop();
                if (c === goal) { ok = true; break; }
                if (this._shut[c]) continue;
                this._shut[c] = 1;
                const cx = c % N, cz = (c / N) | 0, h0 = high(c);
                for (let k = 0; k < 16; k += 2) {
                    const nx = cx + NB[k], nz = cz + NB[k + 1];
                    if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
                    const m = nz * N + nx, wx = at(nx), wz = at(nz);
                    if (this._shut[m] || len2(wx, wz) > PLAY_RADIUS - 25) continue;
                    if (m !== goal && this.solid(wx, wz, 7)) continue;
                    if (this.solid((wx + at(cx)) / 2, (wz + at(cz)) / 2, 3)) continue;      // a stone between the two
                    const d = CELL * (k >= 8 ? 1.4142 : 1), up = (high(m) - h0) / d;
                    // a climb is paid for dearly, a cliff is as good as a wall
                    const cost = d * (1 + (up > 0.06 ? (up - 0.06) * 9 : 0) + (up > 0.42 ? 30 : 0) + (up < -0.75 ? 12 : 0));
                    const g = this._g[c] + cost;
                    if (g >= this._g[m]) continue;
                    this._g[m] = g; this._from[m] = c;
                    this._push(m, g + len2(wx - B.x, wz - B.z));
                }
                if (++spent % 45 === 0) yield 0;
            }
            if (ok) {
                const back = [];
                for (let c = this._from[goal]; c >= 0 && c !== first; c = this._from[c]) back.push(c);
                for (let i = back.length - 1; i >= 0; i--) { X.push(at(back[i] % N)); Z.push(at((back[i] / N) | 0)); }
            }
            X.push(B.x); Z.push(B.z); pin.push(X.length - 1);
            yield 0;
        }
        // Grid corners become long bends; a point stays where a bend would cut a rock.
        for (let pass = 0; pass < 7; pass++) for (let i = 1; i + 1 < X.length; i++) {
            if (pin.includes(i)) continue;              // the line goes through every stop
            const nx = X[i] * 0.4 + (X[i - 1] + X[i + 1]) * 0.3, nz = Z[i] * 0.4 + (Z[i - 1] + Z[i + 1]) * 0.3;
            if (!this.solid(nx, nz, 6)) { X[i] = nx; Z[i] = nz; }
        }
        yield 0;
        let total = 0;
        for (let i = 1; i < X.length; i++) total += len2(X[i] - X[i - 1], Z[i] - Z[i - 1]);
        const n = Math.min(ROUTE_MAX, Math.max(2, Math.ceil(total / STEP) + 1)), gap = total / (n - 1);
        let i = 1, left = 0, k = 0;
        this.x[k] = X[0]; this.z[k++] = Z[0];
        let px = X[0], pz = Z[0];
        while (k < n - 1 && i < X.length) {
            const d = len2(X[i] - px, Z[i] - pz);
            if (left + d >= gap) {
                const f = (gap - left) / d;
                px += (X[i] - px) * f; pz += (Z[i] - pz) * f; left = 0;
                this.x[k] = px; this.z[k++] = pz;
            } else { left += d; px = X[i]; pz = Z[i]; i++; }
        }
        this.x[k] = X[X.length - 1]; this.z[k++] = Z[Z.length - 1];
        this.n = k; this.gap = gap; this.length = gap * (k - 1);
        // how far along each stop lies
        this.stopAt = stops.map((p) => { let b = 0, bd = Infinity; for (let q = 0; q < k; q++) { const d = len2(this.x[q] - p.x, this.z[q] - p.z); if (d < bd) { bd = d; b = q; } } return b * gap; });
        for (let q = 0; q < k; q++) this.y[q] = T.heightAt(this.x[q], this.z[q]);
    }

    /** The point `m` metres along, into `out` {x, z, hx, hz}. */
    at(m, out) {
        const f = clamp(m / this.gap, 0, this.n - 1.0001), i = Math.floor(f), t = f - i;
        const ax = this.x[i], az = this.z[i], dx = this.x[i + 1] - ax, dz = this.z[i + 1] - az, l = len2(dx, dz) || 1;
        out.x = ax + dx * t; out.z = az + dz * t; out.hx = dx / l; out.hz = dz / l;
    }

    /** Metres along of the point nearest (x, z), looking near `hint` metres. */
    near(x, z, hint) {
        const c = Math.round(hint / this.gap);
        let b = c, bd = Infinity;
        for (let i = Math.max(0, c - 8); i <= Math.min(this.n - 1, c + 12); i++) {
            const dx = x - this.x[i], dz = z - this.z[i], d = dx * dx + dz * dz;
            if (d < bd) { bd = d; b = i; }
        }
        return b * this.gap;
    }
}

/* ------------------------------------------------------------- activities */

const TRAIL = 12, TRAIL_M = 4;

export class Acts {
    /** @param {Record<string, any>} ctx @param {(what:string, n:number)=>void} tell */
    constructor(ctx, tell) {
        this.ctx = ctx;
        this.tell = tell;
        this.route = new Router(ctx);
        this.kind = ""; this.on = false;
        /** "wait" = the rider has to come to it first, "live", "done". */
        this.phase = "wait";
        this.realm = "cold";
        /** What the panel shows: 0..1, seconds (-1 none), and "this is going badly". */
        this.meter = 0; this.clock = -1; this.bad = false;
        this.have = 0; this.need = 0;
        /** Where the rider should go now. */
        this.goal = { x: 0, z: 0 };
        /** The light, the companion or the runaway. */
        this.it = { x: 0, z: 0, hx: 0, hz: -1, v: 0, on: false, held: false };
        this.fails = 0; this.share = 1;
        this.cords = new Float32Array(CORDS_MAX * 3);   // direction x, z, 1 = whole
        this.stops = [];
        this._p = { x: 0, z: 0, hx: 0, hz: 1 };
        this._trail = new Float32Array(TRAIL * 2); this._tn = 0;
        this._foes = new Int32Array(12).fill(-1);
        this._rng = new Uint32Array(1);
        this._seen = 0;
        this._kept = { x: 0, z: 0, realm: "", m: 0 };
        this.stats = { started: 0, done: 0, fails: 0, byKind: {} };
        this.last = -1; this.home = null; this.ease = 1;
        setUp(this);
    }

    /**
     * @param {{kind:string, realm:string, stops:{x:number,z:number}[], cords?:number, rounds?:number, touches?:number,
     *   seconds?:number, foes?:boolean, arrive?:number, from?:{x:number,z:number}}} s
     */
    start(s) {
        this.stop();
        this.kind = s.kind; this.realm = s.realm; this.stops = s.stops;
        this.on = true; this.phase = "wait"; this.t = 0; this.fails = 0; this._fed = 0;
        this.meter = 0; this.clock = -1; this.bad = false; this.have = 0; this.need = 0;
        this.arrive = s.arrive || ACT.ARRIVE_R;
        this.seconds = s.seconds || 0;
        this.rounds = s.rounds || 1; this.round = 0;
        this.foes = s.foes !== false;
        this.leg = 1; this.s = 0; this._far = 0; this._cool = 0; this._near = 0; this._along = 0; this._mark = 0;
        this._tn = 0; this._wave = 0; this._shake = 0; this.share = 1; this.last = -1;
        clearUp(this);
        this._rng[0] = rngSeed(Math.round(s.stops[0].x), Math.round(s.stops[0].z), s.kind.length, 91);
        const a = s.stops[0], it = this.it;
        it.x = a.x; it.z = a.z; it.v = 0; it.held = false; it.on = s.kind !== "hold" && s.kind !== "cut";
        this.goal.x = a.x; this.goal.z = a.z;
        if (s.kind === "ride" || s.kind === "carry") this.route.plan(s.stops);
        if (s.kind === "chase") { this.need = s.touches || 1; if (s.from) { it.x = s.from.x; it.z = s.from.z; } }
        if (s.kind === "cut") { this.need = Math.min(CORDS_MAX, s.cords || 3); this._string(); }
        beginMore(this, s);
        const k = this._kept;
        if (s.kind === "hold" && k.m > 0 && k.realm === s.realm && k.x === a.x && k.z === a.z) { this.meter = k.m; this._wave = Math.floor(k.m * 3); }
        k.m = 0;
        this.stats.started++;
        this.stats.byKind[s.kind] = (this.stats.byKind[s.kind] || 0) + 1;
    }

    stop() {
        // a stone remembers most of what had caught, so a fall does not start it from nothing
        if (this.on && this.kind === "hold" && this.phase === "live") { const k = this._kept; k.x = this.stops[0].x; k.z = this.stops[0].z; k.realm = this.realm; k.m = this.meter; }
        this.on = false; this.it.on = false; this.kind = ""; this.phase = "wait";
        this._goHome(0);
    }

    /** @param {{x:number,z:number}[]} stops */
    plan(stops) { this.route.plan(stops); }

    /** The nearest free ground to (x, z). Allocates. */
    near(x, z) {
        for (let r = 0; r <= 18; r += 3) for (let k = 0; k < (r ? 8 : 1); k++) {
            const a = k * Math.PI / 4, px = x + Math.sin(a) * r, pz = z - Math.cos(a) * r;
            if (!this.route.solid(px, pz, 2.5)) return { x: px, z: pz };
        }
        return { x, z };
    }

    /** Free ground some way behind the rider. */
    _aside_(x, z) {
        const v = this.ctx.character.velocity, l = v ? len2(v.x, v.z) : 0;
        return this.near(x - (l > 1 ? v.x / l : 0) * 22, z - (l > 1 ? v.z / l : 1) * 22);
    }

    _live() { this.phase = "live"; this.t = 0; this.tell("start", 0); }

    _done() {
        this.phase = "done"; this.on = false; this.it.on = false; this.meter = 1; this.bad = false;
        this.stats.done++;
        this.tell("done", this.share);
    }

    _trouble() {
        this.fails++; this.stats.fails++;
        if (this._cool <= 0) { this._cool = 7; this.tell("trouble", this.fails); }
    }

    /** Share of the way, told at each new twentieth. */
    _tellAt(f) {
        const m = Math.floor(f * 20);
        if (m > this._mark) { this._mark = m; this.tell("at", m / 20); }
    }

    /** @param {number} dt */
    update(dt) {
        if (!(dt > 0)) return;
        this._tidyT = (this._tidyT || 0) - dt;
        if (this._tidyT <= 0) { this._tidyT = 1; this._goHome(115); }
        if (!this.on) return;
        this.t += dt;
        if (this._cool > 0) this._cool -= dt;
        const c = this.ctx.character;
        const dead = !!(this.ctx.progression && this.ctx.progression.dead);
        switch (this.kind) {
            case "ride": this._ride(dt, c, dead); break;
            case "carry": this._carry(dt, c, dead); break;
            case "chase": this._chase(dt, c, dead); break;
            case "hold": this._hold(dt, c, dead); break;
            case "cut": this._cut(dt, c, dead); break;
            default: stepMore(this, dt, c, dead);
        }
    }

    /* ---- ride: they set the pace by yours, a little faster than is easy ---- */
    _ride(dt, c, dead) {
        const R = this.route, it = this.it;
        if (!R.ready && !R.step()) return;
        const px = c.position.x, pz = c.position.z, d = len2(px - it.x, pz - it.z);
        if (this.phase === "wait") {
            if (d < 14 && !dead) { this.meter = 0.6; this._live(); }
            return;
        }
        const end = this.stops[this.stops.length - 1];
        this.goal.x = end.x; this.goal.z = end.z;
        const mine = this._along = R.near(px, pz, this._along || this.s), gap = this.s - mine;
        let v;
        if (this._far > 0 || dead) {                 // they wait, and circle once you are close
            v = 0;
            if (d < 13 && !dead) { this._far = 0; this.meter = 0.5; this.tell("again", 0); }
        } else v = clamp(c.speed + (ACT.RIDE_AHEAD - gap) * 0.7, 4.5, 15.5);
        it.v += (v - it.v) * Math.min(1, dt * 2.2);
        this.s = Math.min(R.length, this.s + it.v * dt);
        R.at(this.s, this._p);
        // beside you, not on top of you: a metre or two off the line, swaying
        const off = Math.sin(this.t * 0.7) * 1.6 + 2.2;
        it.hx = this._p.hx; it.hz = this._p.hz;
        it.x = this._p.x - it.hz * off; it.z = this._p.z + it.hx * off;
        this.bad = d > ACT.RIDE_FAR;
        if (this._far <= 0) {
            if (d < ACT.RIDE_NEAR) { this.meter = Math.min(1, this.meter + dt / ACT.RIDE_UP_S); this._near += dt; }
            else if (this.bad) this.meter = Math.max(0, this.meter - dt / ACT.RIDE_DOWN_S);
            if (this.meter <= 0) { this._far = 1; this._trouble(); }
        }
        this._tellAt(this.s / R.length);
        if (this.s >= R.length - 1 && d < ACT.RIDE_NEAR + 4) { this.share = clamp(this._near / Math.max(1, this.t), 0, 1); this._done(); }
    }

    /* ---- carry: speed is the flame ---- */
    _carry(dt, c, dead) {
        const it = this.it, R = this.route, px = c.position.x, pz = c.position.z;
        if (!R.ready) R.step();
        if (!it.held) {
            this.goal.x = it.x; this.goal.z = it.z;
            if (len2(px - it.x, pz - it.z) < ACT.FETCH_R && !dead) {
                it.held = true; this.meter = 1; this._tn = 0; this._grace = 3.5;
                if (this.phase === "wait") this._live(); else this.tell("again", 0);
            }
            return;
        }
        const stop = this.stops[this.leg];
        this.goal.x = stop.x; this.goal.z = stop.z;
        it.x = px; it.z = pz;
        if (this._grace > 0) this._grace -= dt;
        const slow = c.speed < ACT.CARRY_SLOW;
        if (slow && this._grace <= 0) this.meter -= dt / (ACT.CARRY_DOWN_S * (this.fails >= ACT.CARRY_MERCY ? 2 : 1));
        else if (c.speed > ACT.CARRY_FAST) this.meter = Math.min(1, this.meter + dt / ACT.CARRY_UP_S);
        this.bad = this.meter < 0.45 && slow;
        // footprints, so a dropped light lies where the rider has just been
        const k = this._tn > 0 ? (this._tn - 1) % TRAIL : 0;
        if (this._tn === 0 || len2(px - this._trail[k * 2], pz - this._trail[k * 2 + 1]) > TRAIL_M) {
            const q = this._tn % TRAIL; this._trail[q * 2] = px; this._trail[q * 2 + 1] = pz; this._tn++;
        }
        if (this.meter <= 0 || dead) {
            const q = this._tn > 5 ? (this._tn - 6) % TRAIL : 0;
            this.meter = 0; it.held = false; it.x = this._trail[q * 2]; it.z = this._trail[q * 2 + 1];
            this.bad = false;
            this._trouble();
            return;
        }
        if (R.ready) { this._along = R.near(px, pz, this._along); this._tellAt(this._along / R.length); }
        // a stop on the way may be taken wide: past it on the line is there
        const off = len2(px - stop.x, pz - stop.z), last = this.leg + 1 >= this.stops.length;
        if (off < this.arrive || (!last && off < 32 && R.ready && this._along > R.stopAt[this.leg] + 4)) {
            this.meter = 1; this._grace = 3.5;
            if (!last) { this.tell("stop", this.leg); this.leg++; } else this._done();
        }
    }

    /* ---- chase: it is quicker than you until it tires ---- */
    _chase(dt, c, dead) {
        const it = this.it, home = this.stops[0], T = this.ctx.terrain;
        const dx = it.x - c.position.x, dz = it.z - c.position.z, d = len2(dx, dz) || 1;
        this.goal.x = it.x; this.goal.z = it.z;
        if (this.phase === "wait") {
            if (d < 30 && !dead) { this._live(); it.hx = dx / d; it.hz = dz / d; this._t0 = 0; }
            return;
        }
        this._t0 += dt;
        let hx = dx / d, hz = dz / d;
        const w = Math.sin(this.t * 0.95) * 0.8, cw = Math.cos(w), sw = Math.sin(w);
        let ax = hx * cw - hz * sw, az = hx * sw + hz * cw;
        const bx = it.x - home.x, bz = it.z - home.z, out = len2(bx, bz);
        if (out > ACT.CHASE_HOME * 0.7) { const k = (out / ACT.CHASE_HOME - 0.7) * 5; ax -= bx / out * k; az -= bz / out * k; }
        // round rocks and off steep faces
        const y0 = T.heightAt(it.x, it.z);
        for (let k = 0; k < 2; k++) {
            const nx = it.x + it.hx * 9, nz = it.z + it.hz * 9;
            if (this.route.solid(nx, nz, 3) || Math.abs(T.heightAt(nx, nz) - y0) > 4.6) { const s = this._shake < 0 ? -1 : 1; ax += -it.hz * 2.2 * s; az += it.hx * 2.2 * s; }
        }
        const l = len2(ax, az) || 1, turn = Math.min(1, 2.6 * dt);
        hx = it.hx + (ax / l - it.hx) * turn; hz = it.hz + (az / l - it.hz) * turn;
        const hl = len2(hx, hz) || 1; it.hx = hx / hl; it.hz = hz / hl;
        // half a minute in it is worn out: even a rider on foot can have it
        const tired = Math.min(5.2, Math.max(0, this._t0 - ACT.CHASE_TIRE_S) * 0.26) + clamp((this._t0 - 30) * 0.12, 0, 4) + this.have * 0.4;
        const v = dead || d > 60 ? 0 : d > 34 ? 5.5 : d > 18 ? 10 - tired * 0.4 : 12.4 - tired;
        it.v += (v - it.v) * Math.min(1, dt * 3);
        it.x += it.hx * it.v * dt; it.z += it.hz * it.v * dt;
        this.bad = d > 40;
        if (d > 60 && !this._lost) { this._lost = true; this._trouble(); } else if (d < 40) this._lost = false;
        this.meter = clamp(1 - (d - ACT.CHASE_TOUCH) / 40, 0, 1);
        if (this._t0 > 9 && this._t0 - dt <= 9) this.tell("at", (this.have + 0.5) / this.need);
        if (this._t0 > 0.8 && d < ACT.CHASE_TOUCH && !dead) {
            this.have++;
            if (this.have >= this.need) { this._done(); return; }
            // it slips through your fingers
            this.tell("touch", this.have);
            this._t0 = 0; this._shake = rngNext(this._rng, 0) - 0.5; it.v = 21;
        }
    }

    /* ---- hold ---- */
    _hold(dt, c, dead) {
        const a = this.stops[0], d = len2(c.position.x - a.x, c.position.z - a.z);
        this.goal.x = a.x; this.goal.z = a.z;
        if (this.phase === "wait") { if (d < ACT.HOLD_R && !dead) this._live(); return; }
        const T = this.seconds || ACT.HOLD_S, inside = d < ACT.HOLD_R && !dead;
        if (dead && !this._down) { this._down = true; this.meter *= 0.6; this._trouble(); }
        if (!dead) this._down = false;
        this.meter = clamp(this.meter + (inside ? dt / T : -dt / T * ACT.HOLD_LEAK), 0, 1);
        this.clock = (1 - this.meter) * T;
        this.bad = !inside;
        if (!inside && !dead) { this._far += dt; if (this._far > 3 && this._far - dt <= 3) this._trouble(); } else this._far = 0;
        if (this.foes && this._wave < 3 && this.meter > this._wave * 0.33 && inside) { this._send(a.x, a.z, this._wave, 25, 3); this._wave++; }
        this._tellAt(this.meter);
        if (this.meter >= 1) this._done();
    }

    /** Something fell near a kindling ring: the light takes it, and catches sooner.
     *  @returns {boolean} did it count */
    felled(x, z) {
        if (!this.on || this.kind !== "hold" || this.phase !== "live" || this.bad) return false;
        const a = this.stops[0];
        if (len2(x - a.x, z - a.z) > ACT.HOLD_FELL_R) return false;
        // half of it at most: the rest is standing by it
        const k = Math.min(ACT.HOLD_FELL_S / (this.seconds || ACT.HOLD_S), ACT.HOLD_FELL_MOST - this._fed);
        if (k <= 0) return false;
        this._fed += k;
        this.meter = clamp(this.meter + k, 0, 1);
        return true;
    }

    /* ---- cut ---- */
    /** Cords run out from the stone where the ground lets a rider cross them. */
    _string() {
        const a = this.stops[0], T = this.ctx.terrain, y0 = T.heightAt(a.x, a.z), r = this.cords;
        const base = rngNext(this._rng, 0) * Math.PI * 2;
        for (let i = 0; i < CORDS_MAX; i++) r[i * 3 + 2] = 0;
        for (let i = 0; i < this.need; i++) {
            let best = 0, bs = Infinity;
            for (let k = -3; k <= 3; k++) {
                const h = base + (i + k * 0.09) * Math.PI * 2 / this.need, ux = Math.sin(h), uz = -Math.cos(h);
                let s = Math.abs(k) * 0.4;
                for (let m = 10; m <= ACT.CUT_OUT; m += 5) {
                    const x = a.x + ux * m, z = a.z + uz * m;
                    if (this.route.solid(x, z, 2.5)) s += 6;
                    s += Math.max(0, Math.abs(T.heightAt(x, z) - y0) / m - 0.25) * 8;
                }
                if (s < bs) { bs = s; best = h; }
            }
            r[i * 3] = Math.sin(best); r[i * 3 + 1] = -Math.cos(best); r[i * 3 + 2] = 1;
        }
    }

    _cut(dt, c, dead) {
        const a = this.stops[0], C = this.cords, px = c.position.x - a.x, pz = c.position.z - a.z, d = len2(px, pz);
        const T = (this.seconds || ACT.CUT_S) + this.fails * ACT.CUT_MORE_S;
        this.goal.x = a.x; this.goal.z = a.z;
        if (this.phase === "wait") {
            if (d < ACT.CUT_NEAR && !dead) { this.clock = T; this._live(); if (this.foes) this._send(a.x, a.z, 0, 12, 2); }
            this._lx = px; this._lz = pz;
            return;
        }
        if (d < 90 && !dead) this.clock -= dt;
        this.meter = clamp(this.clock / T, 0, 1);
        this.bad = this.clock < 10;
        // point at the nearest whole cord, out where it is easy to cross
        let bi = -1, bd = Infinity;
        for (let i = 0; i < this.need; i++) {
            const o = i * 3;
            if (C[o + 2] <= 0) continue;
            const s0 = this._lx * -C[o + 1] + this._lz * C[o], s1 = px * -C[o + 1] + pz * C[o], along = px * C[o] + pz * C[o + 1];
            if (s0 * s1 <= 0 && s0 !== s1 && along > ACT.CUT_IN - 2 && along < ACT.CUT_OUT + 1.5 && Math.abs(s1 - s0) < 6 && c.speed > ACT.CUT_SPEED && !dead) {
                C[o + 2] = 0; this.have++;
                this.tell("touch", this.have); this.tell("at", (this.round + this.have / this.need) / this.rounds);
                if (this.have < this.need) continue;
                if (++this.round >= this.rounds) { this._done(); return; }
                // it ties itself again, with a cord more
                this.have = 0; this.need = Math.min(CORDS_MAX, this.need + 1); this.clock = T; this._string();
                if (this.foes) this._send(a.x, a.z, this.round, 20, 2);
                this.tell("again", this.round);
                break;
            }
            const q = len2(px - C[o] * 18, pz - C[o + 1] * 18);
            if (q < bd) { bd = q; bi = i; }
        }
        this._lx = px; this._lz = pz;
        if (bi >= 0) { this.goal.x = a.x + C[bi * 3] * 18; this.goal.z = a.z + C[bi * 3 + 1] * 18; }
        if (this.clock <= 0) {
            this._trouble();
            // the first time it ties itself again; after that a cut cord stays cut
            if (this.fails === 1) { this.have = 0; for (let i = 0; i < this.need; i++) C[i * 3 + 2] = 1; }
            this.clock = (this.seconds || ACT.CUT_S) + this.fails * ACT.CUT_MORE_S;
        }
    }

    /* ---- those who object ---- */
    _send(x, z, wave, r, n) {
        const E = this.ctx.enemies, P = this.ctx.progression, c = this.ctx.character;
        if (!E || !P) return;
        const L = P.level || 1, floor = { cold: 1, sand: 8, ash: 18 }[this.realm];
        const set = FOES[this.realm][Math.min(L - floor < 3 ? 0 : 2, wave)];
        for (let i = 0; i < n; i++) {
            const a = (wave * 0.37 + i / n) * Math.PI * 2 + 0.6;
            let px = x + Math.sin(a) * r, pz = z - Math.cos(a) * r;
            // never in the rider's face
            if (len2(px - c.position.x, pz - c.position.z) < 12) { px = x - Math.sin(a) * r; pz = z + Math.cos(a) * r; }
            if (this.route.solid(px, pz, 1.5)) continue;
            const id = E.spawn(set[i % set.length], px, pz, enemyLevelFor(this.realm, L, 0.5, "regular"));
            if (typeof id !== "number" || id < 0) continue;
            for (let k = 0; k < this._foes.length; k++) if (this._foes[k] < 0) { this._foes[k] = id; break; }
        }
    }

    /** Foes further off than `m` go; 0 = all that nobody is fighting nearby. */
    _goHome(m) {
        const E = this.ctx.enemies, R = this.ctx.registry, c = this.ctx.character;
        if (!E || !R) return;
        for (let k = 0; k < this._foes.length; k++) {
            const id = this._foes[k];
            if (id < 0) continue;
            const s = R.slot(id);
            if (s < 0 || R.hp[s] <= 0) { this._foes[k] = -1; continue; }
            if (len2(R.x[s] - c.position.x, R.z[s] - c.position.z) > (m || 40)) { E.despawn(id); this._foes[k] = -1; }
        }
    }

    /** A new land: nothing here belongs to the last one. */
    forget() { this._foes.fill(-1); this.stop(); }
}
