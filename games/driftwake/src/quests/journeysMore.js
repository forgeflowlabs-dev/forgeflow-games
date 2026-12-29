/**
 * THE SECOND ACTS' ACTIVITIES (lane CAMPAIGN): twelve more things to ask of a
 * rider. Same rules as journeysActs.js, which owns the clock, the foes, the
 * route and the voice (`A.tell`): none can be lost, falling short costs seconds.
 *
 *   leap    come down on each mark out of the air
 *   break   ram a row of pillars; only speed breaks them
 *   gather  lead sleepers home in a line, four at a time; foes go for the last
 *   raid    clear a camp, then ram what it was guarding
 *   front   stay ahead of breaking ice, and jump the ridges it throws up
 *   search  find buried stones by hotter and colder
 *   turn    circle a mirror until its beam finds the next
 *   convoy  keep four lamps lit on a moving line of sledges
 *   spin    keep four wheels turning, all at once
 *   lure    a fire hunts you: lead it through the moulds
 *   vents   shut each vent before it bursts, in your own order
 *   loop    draw a closed line with the board round lights that drift about
 *
 * State lives in `A.marks` (MARKS rows of 6: x, z, state, value, yaw, extra),
 * `A.ring` (one circle on the ground), `A.beams` and `A.glow`; journeysProps.js
 * and journeysFx.js draw from those. Nothing here allocates after `start`.
 */
import { rngNext } from "../core/rng.js";
import { PLAY_RADIUS } from "../terrain/terrain.js";

const len2 = (x, z) => Math.sqrt(x * x + z * z);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export const MARKS = 24, MK = 6, BEAMS = 5, GLOWS = 8;
/** Glow kinds: what a light is, not how it is drawn. */
export const GLOW = Object.freeze({ NONE: 0, FLAME: 1, LAMP: 2, DUST: 3, FIRE: 4, STEAM: 5 });

export const MORE = Object.freeze({
    LEAP_STEP: 52, LEAP_R: 7.5, LEAP_AIR_S: 0.3,
    BREAK_GAP: 27, BREAK_SIDE: 5, BREAK_R: 2.3, BREAK_V: 10,
    TOW: 4, GATHER_R: 14, GATHER_TOUCH: 4.5, GATHER_GAP: 5.5,
    RAID_STEP: 125, RAID_NEAR: 48, RAID_V: 8, RAID_R: 2.8, RAID_MAX_S: 75,
    FRONT_FROM: 46, FRONT_V: 11.2, FRONT_GAIN: 12, FRONT_LOSE: 14, FRONT_LONG: 820,
    SEARCH_R: 46, SEARCH_HIT: 4.2, SEARCH_HELP_S: 38,
    TURN_STEP: 62, TURN_R: 15, TURN_K: 0.5,
    CONVOY_V: 6.2, CONVOY_GAP: 13, CONVOY_LONG: 640, LAMP_S: 25, LAMP_R: 5.5,
    SPIN_R: 27, SPIN_S: 21, SPIN_NEED_S: 42, SPIN_V: 7.5, SPIN_TOUCH: 4.8,
    LURE_STEP: 60, LURE_TOUCH: 3.2, LURE_FAR: 46,
    VENT_R: 62, VENT_HIT: 4, VENT_V: 6.5,
    LOOP_R: 44, LOOP_V: 5, LOOP_GAP: 2, LOOP_THORNS: 3,
});

/* ---------------------------------------------------------------- places */

/** Free, inside the land, and not a cliff from (fx, fz). */
function free(A, x, z, pad) { return len2(x, z) < PLAY_RADIUS - 40 && !A.route.solid(x, z, pad); }

function rough(A, x, z, m) {
    const T = A.ctx.terrain, y = T.heightAt(x, z);
    return Math.max(Math.abs(T.heightAt(x + m, z) - y), Math.abs(T.heightAt(x - m, z) - y), Math.abs(T.heightAt(x, z + m) - y), Math.abs(T.heightAt(x, z - m) - y));
}

function put(A, i, x, z, yaw) {
    const o = i * MK, M = A.marks;
    M[o] = x; M[o + 1] = z; M[o + 2] = 0; M[o + 3] = 0; M[o + 4] = yaw || 0; M[o + 5] = 0;
}

/** A wandering line of `n` marks, `step` apart, over ground a board can take. */
function chain(A, n, step, x, z, hx, hz, pad) {
    const T = A.ctx.terrain;
    let h = Math.atan2(hx, hz);
    for (let i = 0; i < n; i++) {
        let bx = x, bz = z, bh = h, bs = Infinity;
        const y0 = T.heightAt(x, z), lean = (rngNext(A._rng, 0) - 0.5) * 1.3;
        for (let k = 0; k < 24; k++) {
            const t = h + lean + k * Math.PI / 12, px = x + Math.sin(t) * step, pz = z + Math.cos(t) * step;
            let s = Math.abs(wrap(t - h)) * 2 + rough(A, px, pz, 6) * 1.5 + Math.abs(T.heightAt(px, pz) - y0) * 0.25 + Math.max(0, len2(px, pz) - 380) * 0.08;
            if (!free(A, px, pz, pad)) s += 60;
            for (let j = 0; j < i; j++) if (len2(A.marks[j * MK] - px, A.marks[j * MK + 1] - pz) < step * 0.8) s += 30;
            if (s < bs) { bs = s; bx = px; bz = pz; bh = t; }
        }
        put(A, i, bx, bz, bh);
        x = bx; z = bz; h = bh;
    }
}

/** `n` marks spread round (x, z) between r0 and r1, from row `i0` on. */
function around(A, i0, n, x, z, r0, r1, pad) {
    const base = rngNext(A._rng, 0) * Math.PI * 2;
    for (let i = 0; i < n; i++) {
        let bx = x, bz = z, bs = Infinity;
        for (let k = 0; k < 14; k++) {
            const t = base + (i + (rngNext(A._rng, 0) - 0.5) * 0.7) * Math.PI * 2 / n, r = r0 + (r1 - r0) * rngNext(A._rng, 0);
            const px = x + Math.sin(t) * r, pz = z + Math.cos(t) * r;
            const s = rough(A, px, pz, 4) * 2 + (free(A, px, pz, pad) ? 0 : 60) + k * 0.05;
            if (s < bs) { bs = s; bx = px; bz = pz; }
        }
        put(A, i0 + i, bx, bz, rngNext(A._rng, 0) * 6.28);
    }
}

/** Stops for a run of about `want` metres: a bend is added when the two ends lie too close. */
function longWay(A, want) {
    const a = A.stops[0], b = A.stops[A.stops.length - 1], d = len2(b.x - a.x, b.z - a.z);
    if (d * 1.12 >= want * 0.86) return [a, b];
    const ux = d > 1 ? (b.x - a.x) / d : 1, uz = d > 1 ? (b.z - a.z) / d : 0, side = Math.sqrt(Math.max(0, want * want / 4.9 - d * d / 4));
    let best = null, bs = Infinity;
    for (const s of [1, -1]) for (const f of [1, 0.85, 0.7]) for (const g of [0.5, 0.35, 0.65]) {
        const x = a.x + ux * d * g - uz * side * s * f, z = a.z + uz * d * g + ux * side * s * f;
        const q = (1 - f) * 40 + (free(A, x, z, 9) ? 0 : 200) + Math.max(0, len2(x, z) - 400) + rough(A, x, z, 12) * 3;
        if (q < bs) { bs = q; best = { x, z }; }
    }
    return [a, best, b];
}

/* --------------------------------------------------------------- helpers */

function glow(A, i, kind, x, z, h, k) { const o = i * 5, G = A.glow; G[o] = kind; G[o + 1] = x; G[o + 2] = h; G[o + 3] = z; G[o + 4] = k; }
function ring(A, x, z, r) { const q = A.ring; if (q.x !== x || q.z !== z || q.r !== r) { q.x = x; q.z = z; q.r = r; q.rev++; } q.on = true; }
function go(A, x, z) { A.goal.x = x; A.goal.z = z; }

/** It stands in the way: the rider is set down in front of it, and loses the speed. */
function block(c, x, z, r) {
    const dx = c.position.x - x, dz = c.position.z - z, d = len2(dx, dz) || 1e-3;
    if (d >= r) return;
    c.position.x = x + dx / d * r; c.position.z = z + dz / d * r;
    const v = c.velocity;
    if (!v) return;
    const n = (v.x * dx + v.z * dz) / d;
    if (n < 0) { v.x -= dx / d * n * 1.25; v.z -= dz / d * n * 1.25; }
}

function hurt(A, share, x, z) {
    const E = A.ctx.enemies, c = A.ctx.character;
    // the ground itself never takes the last of anyone
    const most = c.health - c.healthMax * 0.12;
    if (E && E._hurtPlayer && most > 0) E._hurtPlayer(Math.min(most, c.healthMax * share), x, z);
}

/** Living foes this activity sent, within `m` of (x, z). */
export function foesNear(A, x, z, m) {
    const R = A.ctx.registry;
    let n = 0;
    if (!R || !R.slot) return 0;
    for (let k = 0; k < A._foes.length; k++) {
        const s = A._foes[k] < 0 ? -1 : R.slot(A._foes[k]);
        if (s < 0 || R.hp[s] <= 0) continue;
        const dx = R.x[s] - x, dz = R.z[s] - z;
        if (dx * dx + dz * dz < m * m) n++;
    }
    return n;
}

/** Which way the next mark lies, as a yaw. */
const toward = (M, a, b) => Math.atan2(M[b] - M[a], M[b + 1] - M[a + 1]);

/** Where the rider has been: one footprint every `gap` metres. */
const FOOT = 64;
function footstep(A, x, z, gap) {
    const F = A._foot, k = A._footN > 0 ? (A._footN - 1) % FOOT : 0;
    if (A._footN === 0 || len2(x - F[k * 2], z - F[k * 2 + 1]) > gap) { const q = A._footN % FOOT; F[q * 2] = x; F[q * 2 + 1] = z; A._footN++; }
}
const back = (A, n) => (Math.max(0, A._footN - 1 - Math.min(FOOT - 1, n)) % FOOT) * 2;

export function setUp(A) {
    A.marks = new Float32Array(MARKS * MK); A.mn = 0;
    A.ring = { x: 0, z: 0, r: 0, on: false, rev: 0 };
    A.beams = new Float32Array(BEAMS * 4); A.beamRev = 0;
    A.glow = new Float32Array(GLOWS * 5);
    A._foot = new Float32Array(FOOT * 2); A._footN = 0;
    // all declared here, as fractions, so that a frame writes numbers in place
    A._u = 0.5; A._w = 0.5; A._q = 0.5; A._say = 0.5; A._q2 = 0.5; A._dry = 0.5; A.fx = 0.5; A.fz = 0.5; A.ease = 1.5; A.hard = 0;
    A._i = -1; A._fs = 0; A.tn = 0; A.first = 0; A.wave = 0; A.threadRev = 0; A.tow = new Int8Array(MORE.TOW).fill(-1);
}

export function clearUp(A) {
    A.mn = 0; A.marks.fill(0); A.ring.on = false; A.glow.fill(0); A._footN = 0;
    if (A.beams.some((v) => v !== 0)) { A.beams.fill(0); }
    A.beamRev++;
    A._u = 0; A._w = 0; A._q = 0; A._i = -1; A._say = 0; A.wave = 0; A.hard = 0;
}

/** Tell the owner how far it is: once for each new share. */
function one(A, x, z, i) { A.have++; A.last = i; A.tell("touch", A.have); A.tell("at", A.have / A.need); go(A, x, z); }

/* ------------------------------------------------------------------ leap */

const leap = {
    start(A, s) {
        A.need = A.mn = s.n || 7;
        const a = A.stops[0], l = len2(a.x, a.z) || 1;
        chain(A, A.mn, MORE.LEAP_STEP, a.x, a.z, -a.x / l, -a.z / l, 9);
    },
    step(A, dt, c, dead) {
        const M = A.marks, i = A.have, o = i * MK, x = M[o], z = M[o + 1], d = len2(c.position.x - x, c.position.z - z);
        go(A, x, z); ring(A, x, z, MORE.LEAP_R - 1.5);
        M[o + 3] = Math.min(1, M[o + 3] + dt * 1.5);              // the mark lights up as its turn comes
        A.meter = A.have / A.need;
        const up = !!c.airborne, came = A._w > MORE.LEAP_AIR_S && !up;
        A._w = up ? A._w + dt : 0;
        A.bad = !up && d < MORE.LEAP_R && A._u > 0.35;
        A._u = !up && d < MORE.LEAP_R ? A._u + dt : 0;
        if (A.bad && A._u - dt <= 0.35) A._trouble();
        if (!came || d > MORE.LEAP_R || dead) return;
        M[o + 2] = 2;
        glow(A, 6, GLOW.DUST, x, z, 0.4, 1); A._q = 1.2;
        if (i === 1 || i === 3 || i === 5) A._send(x, z, i === 1 ? 0 : 1, 15, i === 1 ? 2 : 3);     // what lay under the thin ice
        one(A, x, z, i);
        if (A.have >= A.need) A._done();
    },
};

/* ----------------------------------------------------------------- break */

const brk = {
    start(A, s) { A.need = A.mn = s.n || 12; A.plan(longWay(A, 120 + A.mn * MORE.BREAK_GAP)); A.marks[2] = -1; },
    ready(A) {
        const R = A.route, gap = Math.min(MORE.BREAK_GAP, (R.length - 45) / A.mn), p = A._p;
        for (let i = 0; i < A.mn; i++) {
            R.at(34 + i * gap, p);
            const s = (i % 2 ? 1 : -1) * MORE.BREAK_SIDE * (0.75 + rngNext(A._rng, 0) * 0.5);
            let x = p.x - p.hz * s, z = p.z + p.hx * s;
            if (!free(A, x, z, 3)) { x = p.x; z = p.z; }
            put(A, i, x, z, rngNext(A._rng, 0) * 6.28);
        }
    },
    step(A, dt, c, dead) {
        const M = A.marks, px = c.position.x, pz = c.position.z;
        let bi = -1, bd = Infinity;
        const f = c.speed > 1 && c.velocity ? 1 / c.speed : 0, hx = f && c.velocity.x * f, hz = f && c.velocity.z * f;
        for (let i = 0; i < A.mn; i++) {
            const o = i * MK;
            if (M[o + 2] === 2) continue;
            if (M[o + 5] > 0) M[o + 5] -= dt;                      // still ringing from a knock
            const dx = M[o] - px, dz = M[o + 1] - pz, d = len2(dx, dz);
            if (d < MORE.BREAK_R + 0.6 && !dead) {
                if (c.speed >= MORE.BREAK_V) {
                    M[o + 2] = 2; glow(A, 6, GLOW.DUST, M[o], M[o + 1], 1.6, 1.4); A._q = 1.3;
                    if (A.have === 3 || A.have === 7) A._send(M[o] + hx * 40, M[o + 1] + hz * 40, A.have > 4 ? 1 : 0, 9, 3);
                    one(A, M[o], M[o + 1], i);
                    if (A.have >= A.need) { A._done(); return; }
                    continue;
                }
                block(c, M[o], M[o + 1], MORE.BREAK_R + 0.6);
                if (M[o + 5] <= 0) { M[o + 5] = 0.6; A._trouble(); }
            }
            // the nearest one ahead of the board; one behind costs a turn
            const q = d + (d > 0 && dx * hx + dz * hz < 0 ? 34 : 0);
            if (q < bd) { bd = q; bi = i; }
        }
        A.meter = A.have / A.need;
        if (bi < 0) return;
        go(A, M[bi * MK], M[bi * MK + 1]);
        A.bad = bd < 22 && c.speed < MORE.BREAK_V;
    },
};

/* ---------------------------------------------------------------- gather */

const gather = {
    start(A, s) {
        A.need = A.mn = s.n || 8;
        const a = A.stops[0], h = A.home = A.stops[A.stops.length - 1];
        around(A, 0, A.mn, h.x, h.z, 48, 118, 4);
        // two of them lie on the way there
        for (let i = 0; i < 2; i++) { const f = 0.45 + i * 0.25, q = A.near(a.x + (h.x - a.x) * f, a.z + (h.z - a.z) * f); if (len2(q.x - h.x, q.z - h.z) > 30) put(A, i, q.x, q.z, i * 2); }
        for (let i = 0; i < (s.less || 0); i++) { A.marks[(A.mn - 1 - i) * MK + 2] = 3; }        // these come by themselves
        A.tow.fill(-1); A.tn = 0;
    },
    step(A, dt, c, dead) {
        const M = A.marks, px = c.position.x, pz = c.position.z, H = A.home, home = len2(px - H.x, pz - H.z);
        footstep(A, px, pz, 1.4);
        ring(A, H.x, H.z, MORE.GATHER_R);
        let bi = -1, bd = Infinity, in_ = 0;
        for (let i = 0; i < A.mn; i++) {
            const o = i * MK;
            if (M[o + 2] === 2) { in_++; continue; }
            if (M[o + 2] === 3) {                                    // walking home alone
                const dx = H.x - M[o], dz = H.z - M[o + 1], d = len2(dx, dz) || 1;
                M[o] += dx / d * dt * 3.2; M[o + 1] += dz / d * dt * 3.2; M[o + 4] = Math.atan2(dx, dz); M[o + 3] = 1;
                if (d < 6) { M[o + 2] = 2; one(A, H.x, H.z, i); }
                continue;
            }
            if (M[o + 2] !== 0) continue;
            const d = len2(M[o] - px, M[o + 1] - pz);
            if (d < MORE.GATHER_TOUCH && A.tn < MORE.TOW && !dead) {
                M[o + 2] = 1; M[o + 3] = 1; A.tow[A.tn++] = i; A.tell("stop", A.tn);
                A._u++;
                if (A.tn >= 2 && A._w <= 0) { A._w = 14; const b = back(A, 12); A._send(A._foot[b], A._foot[b + 1], A._u > 5 ? 1 : 0, 20, 3); }
                continue;
            }
            if (d < bd) { bd = d; bi = i; }
        }
        if (A._w > 0) A._w -= dt;
        // the line behind the board
        for (let k = 0; k < A.tn; k++) {
            const o = A.tow[k] * MK, b = back(A, Math.round((k + 1) * MORE.GATHER_GAP / 1.4)), tx = A._foot[b], tz = A._foot[b + 1];
            const dx = tx - M[o], dz = tz - M[o + 1], e = Math.min(1, dt * 5);
            if (Math.abs(dx) + Math.abs(dz) > 0.05) M[o + 4] = Math.atan2(dx, dz);
            M[o] += dx * e; M[o + 1] += dz * e;
        }
        A.bad = false;
        if (A.tn > 0) {
            const o = A.tow[A.tn - 1] * MK, near = foesNear(A, M[o], M[o + 1], 3.4) > 0;
            A.bad = foesNear(A, M[o], M[o + 1], 11) > 0;
            A._say = near ? A._say + dt : 0;
            if (A._say > 0.8 || dead) {                               // the last one lets go
                A._say = 0; A.tn--; M[o + 2] = 0; M[o + 3] = 0;
                const q = A.near(M[o], M[o + 1]); M[o] = q.x; M[o + 1] = q.z;
                A._trouble();
            }
        }
        if (home < MORE.GATHER_R && A.tn > 0 && !dead) {
            for (let k = 0; k < A.tn; k++) {
                const i = A.tow[k], o = i * MK, t = i * 0.785 + 0.3;
                M[o + 2] = 2; M[o] = H.x + Math.sin(t) * 6; M[o + 1] = H.z + Math.cos(t) * 6; M[o + 4] = t + Math.PI;
                one(A, H.x, H.z, i);
            }
            A.tn = 0;
        }
        A.meter = A.have / A.need;
        if (A.have >= A.need) { A._done(); return; }
        if (bi < 0 || A.tn >= MORE.TOW) go(A, H.x, H.z); else go(A, M[bi * MK], M[bi * MK + 1]);
        for (let k = 0; k < MORE.TOW; k++) { const o = k < A.tn ? A.tow[k] * MK : -1; if (o >= 0) glow(A, 2 + k, GLOW.LAMP, M[o], M[o + 1], 1.5, 1); else glow(A, 2 + k, GLOW.NONE, 0, 0, 0, 0); }
        glow(A, 0, GLOW.FLAME, H.x, H.z, 0.6, 0.5 + A.meter);
        if (bi >= 0 && A.tn < MORE.TOW) glow(A, 1, GLOW.STEAM, M[bi * MK], M[bi * MK + 1], 1, 0.7); else glow(A, 1, GLOW.NONE, 0, 0, 0, 0);
    },
};

/* ------------------------------------------------------------------ raid */

const raid = {
    start(A, s) {
        A.need = A.mn = s.n || 3;
        const a = A.stops[0], l = len2(a.x, a.z) || 1;
        put(A, 0, a.x, a.z, 0);
        chain(A, A.mn, MORE.RAID_STEP, a.x, a.z, -a.x / l, -a.z / l, 12);
    },
    step(A, dt, c, dead) {
        const M = A.marks, i = A.have, o = i * MK, x = M[o], z = M[o + 1], d = len2(c.position.x - x, c.position.z - z);
        go(A, x, z);
        A.meter = (A.have + (M[o + 2] === 1 ? 0.6 : 0)) / A.need;
        for (let k = i; k < A.mn; k++) M[k * MK + 3] += dt * (M[k * MK + 2] === 1 ? 0.35 : 1);      // it runs; without its crew it limps
        glow(A, 0, M[o + 2] === 1 ? GLOW.FLAME : GLOW.STEAM, x, z, 2.4, 1);
        if (M[o + 2] === 0) {                                                   // guarded
            A.bad = false;
            if (A._w === 0) {
                if (d < MORE.RAID_NEAR && !dead) { A._w = 1; A._u = 0; A._send(x, z, i ? 1 : 0, 9, 3); A._send(x, z, i > 1 ? 2 : 0, 15, i ? 2 : 1); }
                block(c, x, z, MORE.RAID_R);
                return;
            }
            if (d < 70) A._u += dt;
            block(c, x, z, MORE.RAID_R);
            if (foesNear(A, x, z, 75) > 0 && A._u < MORE.RAID_MAX_S) return;
            M[o + 2] = 1; A.tell("again", i); A._u = 0;
            return;
        }
        A.bad = true; ring(A, x, z, 5);
        if (d > MORE.RAID_R + 0.8 || dead) return;
        if (c.speed < MORE.RAID_V) { block(c, x, z, MORE.RAID_R + 0.7); A._u += dt; if (A._u > 1) { A._u = 0; A._trouble(); } return; }
        M[o + 2] = 2; A._w = 0; A._u = 0; A.ring.on = false;
        glow(A, 6, GLOW.DUST, x, z, 1.6, 1.6); A._q = 1.6;
        one(A, x, z, i);
        if (A.have >= A.need) A._done();
    },
};

/* ----------------------------------------------------------------- front */

const RIDGES = 6;
const front = {
    start(A, s) { A.hard = s.hard || 0; A.plan(longWay(A, MORE.FRONT_LONG)); A.mn = MARKS; A.need = 0; A.s = -MORE.FRONT_FROM; A.marks[2] = -1; for (let i = 0; i < MARKS; i++) A.marks[i * MK + 2] = -1; },
    ready(A) {
        const R = A.route, p = A._p;
        for (let i = 0; i < RIDGES; i++) {
            R.at(R.length * (0.13 + i * 0.145), p);
            put(A, i, p.x, p.z, Math.atan2(p.hx, p.hz));
            A.marks[i * MK + 5] = R.length * (0.13 + i * 0.145);
        }
        A._i = 0;
    },
    step(A, dt, c, dead) {
        const R = A.route, M = A.marks, p = A._p, mine = A._along = R.near(c.position.x, c.position.z, A._along);
        const gap = mine - A.s;
        // it is as quick as the rider is, a little more when the lead is long
        const v = dead ? 0 : clamp(MORE.FRONT_V + A.hard * 0.35 + (gap - 42) * 0.07, 7.5, 13.2);
        A.s += v * dt;
        A.meter = clamp(mine / R.length, 0, 1);
        A.bad = gap < 20;
        A._tellAt(A.meter);
        R.at(Math.min(R.length, mine + 42), p); go(A, p.x, p.z);
        // the ridges it throws up ahead
        for (let i = 0; i < RIDGES; i++) {
            const o = i * MK;
            if (M[o + 2] === 0 && mine > M[o + 5] - 85) M[o + 3] = Math.min(1, M[o + 3] + dt * 1.6);
            if (M[o + 2] !== 0 || mine < M[o + 5] - 1) continue;
            const wide = Math.abs((c.position.x - M[o]) * Math.cos(M[o + 4]) - (c.position.z - M[o + 1]) * Math.sin(M[o + 4]));
            M[o + 2] = 2;
            if (wide > 12) continue;                                           // ridden round, at the cost of the way round
            if (c.airborne) { A.s -= MORE.FRONT_GAIN; A.share = 1; A.tell("touch", ++A.have); }
            else { A.s += MORE.FRONT_LOSE; if (c.velocity) { c.velocity.x *= 0.7; c.velocity.z *= 0.7; } glow(A, 6, GLOW.DUST, M[o], M[o + 1], 1, 1.4); A._q = 1.1; A._trouble(); }
        }
        // the ice itself: slabs that stand up along its edge, each used again further on
        A._u += Math.max(0, v) * dt;
        while (A._u > 2.6) {
            A._u -= 2.6;
            const n = A._w++, k = RIDGES + (n % (MARKS - RIDGES)), u = rngNext(A._rng, 0);
            // Two in three burst up on either side, level with the rider and on ahead,
            // where it can be seen coming; the rest are the edge itself, behind.
            const wing = n % 3 !== 0 && A.s > 0, side = wing ? (n % 2 ? 1 : -1) * (15 + u * 15) : (u - 0.5) * 30;
            const s = wing ? mine + 6 + rngNext(A._rng, 0) * 34 : A.s;
            if (s < 1) continue;
            R.at(Math.min(R.length, s), p);
            put(A, k, p.x - p.hz * side, p.z + p.hx * side, Math.atan2(p.hx, p.hz) + (rngNext(A._rng, 0) - 0.5) * 0.9);
            M[k * MK + 2] = 1; M[k * MK + 5] = 0.75 + rngNext(A._rng, 0) * 0.7;
            // the snow goes up where it breaks through
            if (wing) { glow(A, 4 + (n % 2), GLOW.DUST, M[k * MK], M[k * MK + 1], 0.6, 1.1); A._q2 = 0.9; }
        }
        if (A._q2 > 0 && (A._q2 -= dt) <= 0) { glow(A, 4, GLOW.NONE, 0, 0, 0, 0); glow(A, 5, GLOW.NONE, 0, 0, 0, 0); }
        for (let k = RIDGES; k < MARKS; k++) if (M[k * MK + 2] === 1) M[k * MK + 3] = Math.min(1, M[k * MK + 3] + dt * 3.2);
        R.at(clamp(A.s + 2, 0, R.length), p);
        for (let k = 0; k < 4; k++) { const s = (k - 1.5) * 9; glow(A, k, A.s > 0 ? GLOW.DUST : GLOW.NONE, p.x - p.hz * s, p.z + p.hx * s, 1.5, 1.2); }
        if (gap <= 1.5 && !dead) { hurt(A, 0.16, p.x, p.z); A.s = mine - 58; A._trouble(); A.tell("again", 0); }
        if (dead) A.s = Math.min(A.s, mine - 60);
        if (mine >= R.length - 6) A._done();
    },
};

/* ---------------------------------------------------------------- search */

const search = {
    start(A, s) { A.need = A.mn = s.n || 4; const a = A.stops[0]; around(A, 0, A.mn, a.x, a.z, 16, MORE.SEARCH_R - 5, 3); },
    step(A, dt, c, dead) {
        const M = A.marks, a = A.stops[0], i = A.have, o = i * MK, px = c.position.x, pz = c.position.z, d = len2(px - M[o], pz - M[o + 1]);
        const out = len2(px - a.x, pz - a.z);
        ring(A, a.x, a.z, MORE.SEARCH_R);
        A.bad = out > MORE.SEARCH_R + 12;
        if (A.bad && !A._say) { A._say = 1; A._trouble(); } else if (!A.bad) A._say = 0;
        if (!A.bad) A._u += dt;
        for (let k = 0; k < i; k++) M[k * MK + 3] = Math.min(1, M[k * MK + 3] + dt * 0.9);        // the found ones stand up
        const heat = clamp(1 - (d - 2) / 52, 0, 1);
        A.meter = heat * heat;
        // the sand answers under the board; after a while the marker gives in
        glow(A, 0, GLOW.FLAME, px, pz, 0.2, A.meter * 1.6);
        if (A._u > MORE.SEARCH_HELP_S) go(A, M[o], M[o + 1]); else go(A, a.x, a.z);
        if (d > MORE.SEARCH_HIT || dead) return;
        M[o + 2] = 2; A._u = 0;
        glow(A, 6, GLOW.DUST, M[o], M[o + 1], 0.6, 1.3); A._q = 1.6;
        if (i === 1) A._send(M[o], M[o + 1], 0, 16, 3);
        one(A, a.x, a.z, i);
        if (A.have >= A.need) A._done();
    },
};

/* ------------------------------------------------------------------ turn */

const turn = {
    start(A, s) {
        A.need = s.n || 5; A.mn = A.need + 1;
        const a = A.stops[0], l = len2(a.x, a.z) || 1;
        chain(A, A.mn, MORE.TURN_STEP, a.x, a.z, -a.x / l, -a.z / l, 11);
        const M = A.marks;
        for (let i = 0; i < A.need; i++) M[i * MK + 4] = toward(M, i * MK, (i + 1) * MK) + (i % 2 ? 1 : -1) * (2.0 + rngNext(A._rng, 0) * 0.9);
        M[A.need * MK + 2] = -1;                                                // the last one is only where the light is wanted
    },
    step(A, dt, c, dead) {
        const M = A.marks, i = A.have, o = i * MK, x = M[o], z = M[o + 1], dx = c.position.x - x, dz = c.position.z - z, d = len2(dx, dz);
        const at = Math.atan2(dx, dz), want = toward(M, o, o + MK), in_ = d > 2.6 && d < MORE.TURN_R && !dead;
        ring(A, x, z, 9);
        if (in_ && A._i === i) M[o + 4] = wrap(M[o + 4] + wrap(at - A._w) * MORE.TURN_K);
        else if (in_) { A._i = i; if (i === 1 || i === 3) A._send(x, z, i > 1 ? 1 : 0, 17, 3); }
        A._w = at;
        block(c, x, z, 2.2);
        const off = Math.abs(wrap(want - M[o + 4]));
        A.meter = (i + (1 - off / Math.PI)) / A.need;
        A.bad = d > MORE.TURN_R && d < 40 && off > 0.1 && A._i === i;
        if (A.bad) { A._u += dt; if (A._u > 6) { A._u = 0; A._trouble(); } } else A._u = 0;
        go(A, x, z);
        const B = A.beams, q = i * 4, far = 34;
        B[q] = x; B[q + 1] = z; B[q + 2] = x + Math.sin(M[o + 4]) * far; B[q + 3] = z + Math.cos(M[o + 4]) * far; A.beamRev++;
        glow(A, 0, GLOW.FLAME, x, z, 2.6, 0.9);
        if (off > 0.13 || !in_) return;
        M[o + 4] = want; M[o + 2] = 2;
        B[q + 2] = M[o + MK]; B[q + 3] = M[o + MK + 1];
        glow(A, 6, GLOW.STEAM, M[o + MK], M[o + MK + 1], 2.4, 1.6); A._q = 1.2;
        one(A, M[o + MK], M[o + MK + 1], i);
        if (A.have >= A.need) A._done();
    },
};

/* ---------------------------------------------------------------- convoy */

const SLEDGES = 4;
const convoy = {
    start(A, s) { A.hard = s.hard || 0; A.plan(longWay(A, MORE.CONVOY_LONG)); A.mn = SLEDGES; A.need = 0; A.ease = s.ease || 1; A.marks[2] = -1; for (let i = 0; i < SLEDGES; i++) A.marks[i * MK + 2] = -1; },
    ready(A) {
        A.s = (SLEDGES - 1) * MORE.CONVOY_GAP;
        for (let i = 0; i < SLEDGES; i++) { A.route.at(A.s - i * MORE.CONVOY_GAP, A._p); put(A, i, A._p.x, A._p.z, Math.atan2(A._p.hx, A._p.hz)); A.marks[i * MK + 3] = 1 - i * 0.16; }
    },
    step(A, dt, c, dead) {
        const R = A.route, M = A.marks, p = A._p, px = c.position.x, pz = c.position.z;
        let dark = -1, low = 0, lv = 2;
        for (let i = 0; i < SLEDGES; i++) {
            const o = i * MK, d = len2(px - M[o], pz - M[o + 1]);
            if (d < MORE.LAMP_R && !dead) {
                if (M[o + 2] === 1) { M[o + 2] = 0; A.tell("again", i); }
                M[o + 3] = Math.min(1, M[o + 3] + dt * 2.2);
            } else if (M[o + 2] === 0) {
                M[o + 3] -= dt / MORE.LAMP_S * A.ease * (0.85 + i * 0.1) * (foesNear(A, M[o], M[o + 1], 8) ? 2.1 : 1);
                if (M[o + 3] <= 0) { M[o + 3] = 0; M[o + 2] = 1; A._trouble(); }
            }
            if (M[o + 2] === 1) dark = i;
            if (M[o + 3] < lv) { lv = M[o + 3]; low = i; }
        }
        // nobody is left in the dark
        A.it.v += ((dark >= 0 || dead ? 0 : MORE.CONVOY_V) - A.it.v) * Math.min(1, dt * 1.8);
        A.s = Math.min(R.length, A.s + A.it.v * dt);
        for (let i = 0; i < SLEDGES; i++) {
            const o = i * MK;
            R.at(A.s - i * MORE.CONVOY_GAP, p);
            M[o] = p.x; M[o + 1] = p.z; M[o + 4] += wrap(Math.atan2(p.hx, p.hz) - M[o + 4]) * Math.min(1, dt * 2);
            glow(A, 1 + i, M[o + 2] === 1 ? GLOW.STEAM : GLOW.LAMP, p.x + Math.sin(M[o + 4]) * 1.36, p.z + Math.cos(M[o + 4]) * 1.36, 2.85, M[o + 2] === 1 ? 0.4 : 0.35 + M[o + 3]);
        }
        const f = A.s / R.length;
        A._along = A.s; A.meter = f; A.bad = lv < 0.3; A._tellAt(f);
        A.clock = -1;
        go(A, M[low * MK], M[low * MK + 1]);
        if (A._w < 5 && f > 0.12 + A._w * 0.17) {
            const k = A._w++, m = (k % 2 ? SLEDGES - 1 : 0) * MK, s = k % 2 ? 1 : -1, yaw = M[m + 4];
            A._send(M[m] + Math.cos(yaw) * 26 * s, M[m + 1] - Math.sin(yaw) * 26 * s, k < 1 ? 0 : k < 4 ? 1 : 2, 5, (k < 2 ? 2 : 3) + (A.hard > 1 ? 1 : 0));
        }
        if (A.s >= R.length - 0.5) A._done();
    },
};

/* ------------------------------------------------------------------ spin */

const spin = {
    start(A, s) {
        A.need = 0; A.mn = s.n || 4; A.ease = s.ease || 1; A._q2 = 0;
        const a = A.stops[0];
        around(A, 0, A.mn, a.x, a.z, MORE.SPIN_R - 3, MORE.SPIN_R + 6, 4);
    },
    step(A, dt, c, dead) {
        const M = A.marks;
        let all = 0, low = 0, lv = 9;
        for (let i = 0; i < A.mn; i++) {
            const o = i * MK, was = M[o + 3], d = len2(c.position.x - M[o], c.position.z - M[o + 1]);
            block(c, M[o], M[o + 1], 1.5);
            M[o + 3] = Math.max(0, was - dt / MORE.SPIN_S * A.ease);
            M[o + 4] = wrap(M[o + 4] + M[o + 3] * dt * 5);
            if (d < MORE.SPIN_TOUCH && c.speed > MORE.SPIN_V && !dead) { if (was < 0.6) { A.tell("touch", i); } M[o + 3] = 1; M[o + 2] = 1; }
            else if (was > 0 && M[o + 3] <= 0) { M[o + 2] = 0; A._trouble(); }
            if (M[o + 3] > 0) all++;
            if (M[o + 3] < lv) { lv = M[o + 3]; low = i; }
            glow(A, 1 + i, GLOW.STEAM, M[o], M[o + 1], 1.8, 0.15 + M[o + 3]);
        }
        const full = all === A.mn;
        A._q2 = clamp(A._q2 + (full ? dt / MORE.SPIN_NEED_S : -dt / 200), 0, 1);
        A.meter = A._q2; A.bad = all > 0 && lv < 0.25;
        A.have = all; A.need = A.mn;
        go(A, M[low * MK], M[low * MK + 1]);
        glow(A, 0, GLOW.STEAM, A.stops[0].x, A.stops[0].z, 1, full ? 1.6 : 0.3);
        A._tellAt(A.meter);
        if (A._w < 2 && A.meter > 0.2 + A._w * 0.4) { A._send(A.stops[0].x, A.stops[0].z, A._w, 9, 3); A._w++; }
        if (A.meter >= 1) A._done();
    },
};

/* ------------------------------------------------------------------ lure */

const lure = {
    start(A, s) {
        A.need = A.mn = s.n || 6;
        const a = A.stops[0], l = len2(a.x, a.z) || 1;
        chain(A, A.mn, MORE.LURE_STEP, a.x, a.z, -a.x / l, -a.z / l, 7);
        A.fx = a.x; A.fz = a.z; A._fs = 0; A._dry = 0;
    },
    step(A, dt, c, dead) {
        const M = A.marks, i = A.have, o = i * MK, px = c.position.x, pz = c.position.z;
        footstep(A, px, pz, 1.5);
        if (A._i < 0) { A._i = 0; const q = A._aside_(px, pz); A.fx = q.x; A.fz = q.z; A._fs = Math.max(0, A._footN - 1); }
        // it runs in the rider's own track, which is what makes the line matter
        const F = A._foot, oldest = Math.max(0, A._footN - FOOT + 1);
        if (A._fs < oldest) A._fs = oldest;
        let gap = len2(px - A.fx, pz - A.fz);
        const v = dead ? 0 : clamp((c.speed || 0) + (gap - (17 - i)) * 0.35, 6.5 + i * 0.3, 13.0 + i * 0.12);
        let go_ = v * dt;
        for (let n = 0; n < 8 && go_ > 0; n++) {
            const k = (Math.min(A._fs, Math.max(0, A._footN - 1)) % FOOT) * 2, last = A._fs >= A._footN - 1;
            const tx = last ? px : F[k], tz = last ? pz : F[k + 1], dx = tx - A.fx, dz = tz - A.fz, d = len2(dx, dz);
            if (d <= go_) { A.fx = tx; A.fz = tz; go_ -= d; if (last) break; A._fs++; }
            else { A.fx += dx / d * go_; A.fz += dz / d * go_; go_ = 0; }
        }
        gap = len2(px - A.fx, pz - A.fz);
        for (let k = i; k < A.mn; k++) M[k * MK + 3] = 0;
        // through the mould behind the rider: it fills
        go(A, M[o], M[o + 1]); ring(A, M[o], M[o + 1], 4.6);
        A.meter = (A.have + 0) / A.need;
        A.bad = gap > 30 || gap < 6;
        A._dry = gap > MORE.LURE_FAR ? A._dry + dt : 0;
        if (A._dry > 3) { A._dry = 0; A._trouble(); const q = A._aside_(px, pz); A.fx = q.x; A.fz = q.z; A._fs = A._footN - 1; }
        glow(A, 0, GLOW.FIRE, A.fx, A.fz, 0.8, 1.6); glow(A, 1, GLOW.FIRE, A.fx, A.fz, 2.0, 0.9); glow(A, 2, GLOW.DUST, A.fx, A.fz, 2.8, 0.4);
        if (A._w > 0) A._w -= dt;
        if (gap < MORE.LURE_TOUCH && !dead && A._w <= 0) {
            A._w = 2.5; hurt(A, 0.10, A.fx, A.fz); A._trouble();
            const back_ = Math.max(oldest, A._fs - 13), k = (back_ % FOOT) * 2; A._fs = back_; A.fx = F[k]; A.fz = F[k + 1];
        }
        if (len2(A.fx - M[o], A.fz - M[o + 1]) > 5.2) return;
        M[o + 2] = 2; M[o + 3] = 1;
        glow(A, 6, GLOW.FIRE, M[o], M[o + 1], 0.8, 2); A._q = 1.4;
        if (i === 2 || i === 4) A._send(M[o + MK] || M[o], M[o + MK + 1] || M[o + 1], 1, 12, 2);
        one(A, M[o], M[o + 1], i);
        if (A.have >= A.need) A._done();
    },
};

/* ----------------------------------------------------------------- vents */

const vents = {
    start(A, s) { A.field = s.field || MORE.VENT_R; A.hard = s.hard || 0; A.first = (s.n || 6) + (A.hard > 1 ? 1 : 0); A.mn = A.need = A.first; vents.flood(A, 0); },
    flood(A, k) {
        const a = A.stops[0], n = Math.min(10, A.first + k * 2);
        A.wave = k; A.mn = n; A.need = n; A.have = 0;
        around(A, 0, n, a.x, a.z, Math.min(22, A.field * 0.4), A.field, A.field < MORE.VENT_R ? 2.5 : 5);
        // each has its own temper: some are half full, some fill fast
        for (let i = 0; i < n; i++) { const o = i * MK; A.marks[o + 3] = 0.08 + rngNext(A._rng, 0) * 0.3; A.marks[o + 5] = 1 / (34 + rngNext(A._rng, 0) * 34); }
    },
    step(A, dt, c, dead) {
        const M = A.marks, a = A.stops[0];
        let open = 0, worst = 0, wv = -1;
        const push = 1 + A.have * 0.06 + A.hard * 0.08;
        for (let i = 0; i < A.mn; i++) {
            const o = i * MK;
            if (M[o + 2] === 2) { M[o + 3] = Math.max(0, M[o + 3] - dt * 1.4); continue; }
            open++;
            const d = len2(c.position.x - M[o], c.position.z - M[o + 1]);
            if (d < MORE.VENT_HIT && c.speed > MORE.VENT_V && !dead) {
                M[o + 2] = 2; open--;
                glow(A, 6, GLOW.STEAM, M[o], M[o + 1], 1, 2); A._q = 1.4;
                A.have++; A.last = i; A.tell("touch", A.have); A.tell("at", (A.wave + A.have / A.need) / 2);
                if (A.have === 3) A._send(a.x, a.z, A.wave ? 2 : 1, 14, A.wave ? 4 : 3);
                continue;
            }
            if (len2(c.position.x - a.x, c.position.z - a.z) < 130) M[o + 3] += dt * M[o + 5] * push;
            if (M[o + 3] >= 1) {                                               // it blows, and starts again half full
                M[o + 3] = 0.5; glow(A, 6, GLOW.FIRE, M[o], M[o + 1], 2, 3); A._q = 1.8;
                if (d < 11) hurt(A, 0.14, M[o], M[o + 1]);
                A._trouble(); A.tell("again", i);
            }
            if (M[o + 3] > wv) { wv = M[o + 3]; worst = i; }
        }
        if (open === 0) {
            if (A.wave === 0) { vents.flood(A, 1); A.tell("again", -1); return; }
            A._done(); return;
        }
        A.meter = 1 - Math.max(0, wv); A.bad = wv > 0.78;
        go(A, M[worst * MK], M[worst * MK + 1]);
        glow(A, 0, GLOW.FIRE, M[worst * MK], M[worst * MK + 1], 1, 0.6 + wv * 1.4);
    },
};

/* ------------------------------------------------------------------ loop */

/** Do a-b and c-d cross? */
function cross(ax, az, bx, bz, cx, cz, dx, dz) {
    const s = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
    return s(ax, az, bx, bz, cx, cz) * s(ax, az, bx, bz, dx, dz) < 0 && s(cx, cz, dx, dz, ax, az) * s(cx, cz, dx, dz, bx, bz) < 0;
}

/** Is (x, z) inside the line walked from footprint `f0` to `f1`? */
function inside(F, f0, f1, x, z) {
    let c = false;
    for (let i = f0, j = f1; i <= f1; j = i++) {
        const a = (i % FOOT) * 2, b = (j % FOOT) * 2, zi = F[a + 1], zj = F[b + 1];
        if (zi > z !== zj > z && x < (F[b] - F[a]) * (z - zi) / (zj - zi) + F[a]) c = !c;
    }
    return c;
}

const THORN = 8;
const loop = {
    start(A, s) {
        const a = A.stops[0];
        A.field = s.field || MORE.LOOP_R;                                  // a siege keeps it inside its walls
        A.need = Math.min(7, (s.n || 6) - (s.less || 0)); A.mn = THORN + MORE.LOOP_THORNS;
        around(A, 0, A.need, a.x, a.z, Math.min(10, A.field * 0.4), A.field - 8, A.field < MORE.LOOP_R ? 2 : 4);
        around(A, THORN, MORE.LOOP_THORNS, a.x, a.z, Math.min(16, A.field * 0.6), A.field - 6, A.field < MORE.LOOP_R ? 2 : 5);
        A.threadRev = 0; A._fs = 0;
    },
    step(A, dt, c, dead) {
        const M = A.marks, F = A._foot, a = A.stops[0], px = c.position.x, pz = c.position.z;
        const n0 = A._footN;
        // the thread only runs while the board does
        if (dead || c.speed < MORE.LOOP_V) { A._say += dt; if (A._say > 1 && n0 > 0) { A._footN = 0; A.threadRev++; } } else { A._say = 0; footstep(A, px, pz, MORE.LOOP_GAP); }
        let low = 0, bd = 1e9;
        const quick = 1.3 + 2.2 * A.have / A.need;
        for (let i = 0; i < A.need; i++) {
            const o = i * MK;
            if (M[o + 2] === 2) continue;
            // it drifts, turning slowly, and keeps to its field
            const out = len2(M[o] - a.x, M[o + 1] - a.z), home = Math.atan2(a.x - M[o], a.z - M[o + 1]);
            M[o + 4] = wrap(M[o + 4] + Math.sin(A.t * 0.7 + i * 2.1) * dt * 0.9 + (out > A.field - 6 ? wrap(home - M[o + 4]) * dt * 2 : 0));
            const x = M[o] + Math.sin(M[o + 4]) * quick * dt, z = M[o + 1] + Math.cos(M[o + 4]) * quick * dt;
            if (A.route.solid(x, z, 1)) M[o + 4] = wrap(M[o + 4] + 2); else { M[o] = x; M[o + 1] = z; }
            glow(A, i, GLOW.LAMP, M[o], M[o + 1], 1.7 + Math.sin(A.t * 2 + i) * 0.25, 1.5);
            const d = len2(px - M[o], pz - M[o + 1]);
            if (d < bd) { bd = d; low = i; }
        }
        for (let i = 0; i < MORE.LOOP_THORNS; i++) block(c, M[(THORN + i) * MK], M[(THORN + i) * MK + 1], 1.7);
        go(A, M[low * MK], M[low * MK + 1]); ring(A, a.x, a.z, A.field + 4);
        A.bad = len2(px - a.x, pz - a.z) > A.field + 22;
        A.meter = A.have / A.need;
        if (A._w > 0) A._w -= dt;
        if (A._footN === n0 || A._footN < 6) return;
        A.threadRev++;
        const e = A._footN - 1, q = (e % FOOT) * 2, p = ((e - 1) % FOOT) * 2, first = Math.max(0, A._footN - FOOT);
        for (let j = e - 4; j > first; j--) {
            const u = (j % FOOT) * 2, v = ((j - 1) % FOOT) * 2;
            if (!cross(F[p], F[p + 1], F[q], F[q + 1], F[v], F[v + 1], F[u], F[u + 1])) continue;
            loop.shut(A, F, j, e);
            break;
        }
    },
    /** The line has met itself: what is inside? */
    shut(A, F, f0, f1) {
        const M = A.marks;
        A._footN = 0;
        for (let i = 0; i < MORE.LOOP_THORNS; i++) if (inside(F, f0, f1, M[(THORN + i) * MK], M[(THORN + i) * MK + 1])) {
            M[(THORN + i) * MK + 5] = 1; A._trouble(); return;
        }
        let got = 0;
        for (let i = 0; i < A.need; i++) {
            const o = i * MK;
            if (M[o + 2] === 2 || !inside(F, f0, f1, M[o], M[o + 1])) continue;
            M[o + 2] = 2; got++; A.have++; glow(A, i, GLOW.NONE, 0, 0, 0, 0);
            A.last = i; A.tell("touch", A.have); A.tell("at", A.have / A.need);
        }
        if (!got) return;
        if (A.have >= 2 && A.wave === 0) { A.wave = 1; A._send(A.stops[0].x, A.stops[0].z, 1, 24, 3); }
        else if (A.have >= 4 && A.wave === 1) { A.wave = 2; A._send(A.stops[0].x, A.stops[0].z, 2, 20, 4); }
        if (A.have >= A.need) A._done();
    },
};

export const KINDS = { leap, break: brk, gather, raid, front, search, turn, convoy, spin, lure, vents, loop };
/** Kinds that follow a line on the ground. */
export const LINED = { front: true, convoy: true };

/** @returns {boolean} whether `s.kind` is one of these */
export function begin(A, s) {
    const K = KINDS[s.kind];
    if (!K) return false;
    A.it.on = false;
    K.start(A, s);
    return true;
}

export function step(A, dt, c, dead) {
    const K = KINDS[A.kind];
    if (A._q > 0 && (A._q -= dt) <= 0) glow(A, 6, GLOW.NONE, 0, 0, 0, 0);
    if (K.ready && A.marks[2] === -1) {
        if (!A.route.ready && !A.route.step()) return;
        A.marks[2] = 0; K.ready(A);
    }
    if (A.phase === "wait") { if (dead) return; A._live(); }
    K.step(A, dt, c, dead);
}
