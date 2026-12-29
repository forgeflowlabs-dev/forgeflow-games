/**
 * THE FORMS: six landmark types and one wonder per realm [LANE WORLD].
 *
 * Each builder draws one scene in its own frame (metres, y up, an open lane at
 * least 16 m wide along local z through the middle, so a wake trial can run
 * THROUGH the place it is named after). What stands where comes from the lore:
 * the Wakecasters' roads and the riders the ice kept (Cold), the city round the
 * Gate and the spears it swallowed (Sand), the smiths and their Furnace (Ash).
 *
 * `i` is the instance number: it varies damage, lean and what has fallen.
 * mat: 0 the realm's own stone or ice, 1 the older dark stone, 2 metal, 3 wood/cloth.
 */
import { SHAPE, n3 } from "./wondersSculpt.js";

const PI = Math.PI, TAU = PI * 2, sin = Math.sin, cos = Math.cos;
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ================================================================== COLD */

/** A tooth of ice: blade section, broken crown, wind-bent. */
function tooth(S, k, x, z, h, r, o = {}) {
    S.seat(x, z, r * 1.7).hull(x, z, r, h, o.lx || 0, 1, o.lz || 0);
    const a = S.r(k) * TAU, broke = S.r(k + 1) > 0.55;
    S.shaft(x, z, h, r, r * (broke ? 0.5 : 0.08), {
        nu: 12, nv: 11, y: -3 - r * 0.6, lx: o.lx, lz: o.lz, bend: o.bend || 0.02, ref: [cos(a), 0, sin(a)],
        shape: SHAPE.poly(5 + (k % 2)), amp: r * 0.2, freq: 0.5 / r, jag: broke ? r * 1.3 : 0, mat: o.mat || 0,
        rad: (t) => r * (1 + 0.25 * (1 - t) * (1 - t)) * (broke ? 1 - 0.42 * t : Math.pow(1 - t, 0.62) + 0.03),
    });
    // the drift and the calved lumps at its foot
    for (let q = 0; q < 2; q++) {
        const b = S.r(k + 7 + q) * TAU, d = r * (1.25 + S.r(k + 9 + q));
        const px = x + cos(b) * d, pz = z + sin(b) * d;
        if (Math.abs(px) < 9 && o.lane !== false) continue;
        S.seat(px, pz, 1).rock(px, r * 0.12, pz, r * (0.28 + 0.3 * S.r(k + 11 + q)), 0.7, { mat: o.mat || 0 });
    }
}

function rimeCircle(S, i) {
    const n = 10, R = 23;
    for (let k = 0; k < n; k++) {
        const a = (k + 0.5) / n * TAU, x = sin(a) * R, z = cos(a) * R;
        if (Math.abs(x) < 11) continue;             // the two doors, on the lane
        const h = 12 + S.r(k * 13) * 7, r = 2.0 + S.r(k * 13 + 4) * 0.7;
        const fallen = S.r(k * 13 + 5) < 0.14;
        if (fallen) {
            S.seat(x, z, 2);
            for (const d of [0, 4, 8]) S.hull(x + sin(a) * d, z + cos(a) * d, 1.8, 3);
            S.arc([x, 0.6, z], [x + sin(a) * 6, 1.0, z + cos(a) * 6], [x + sin(a) * 13, 0.7, z + cos(a) * 13], 2.0, 1.1,
                { nu: 10, nv: 9, shape: SHAPE.poly(5), jag: 1.2, mat: 1 });
            continue;
        }
        S.seat(x, z, r).hull(x, z, r, h, -sin(a) * 0.05, 1, -cos(a) * 0.05);
        S.shaft(x, z, h, r, r * 0.72, {
            nu: 18, nv: 11, lx: -sin(a) * 0.05, lz: -cos(a) * 0.05, ref: [sin(a), 0, cos(a)],
            shape: SHAPE.box(1.5, 6), amp: 0.3, freq: 0.42, ridge: 0.3, jag: 1.1, mat: 1,
            glow: (t, th, px, py, pz) => (cos(th) < -0.55 && t > 0.18 && t < 0.8
                ? ss(0.10, 0.0, Math.abs(((py * 0.62 + S.r(k) * 3) % 1) - 0.5) - 0.02) * ss(1.3, 0.9, Math.abs((px * cos(a) - pz * sin(a)))) * 0.5 : 0),
        });
        // ice has climbed each stone from the wind side
        S.arc([x + 1.5, -1, z + 2.0], [x + 1.8, h * 0.42, z + 1.9], [x + 0.5, h * 0.8, z + 1.1], 1.5, 0.2, { nu: 9, nv: 9, shape: SHAPE.poly(6), amp: 0.3 });
    }
    // three caps still up, over the outer pairs
    for (const [k0, k1] of [[1, 2], [6, 7], [2, 3]].slice(0, 2 + (i % 2))) {
        const a = (k0 + 0.5) / n * TAU, b = (k1 + 0.5) / n * TAU;
        const x = (sin(a) + sin(b)) / 2 * R, z = (cos(a) + cos(b)) / 2 * R;
        S.seat(x, z, 8).block(x, 13.2 + k0 * 0.1, z, 8.6, 1.15, 2.0, Math.atan2(cos(b) - cos(a), sin(b) - sin(a)), 0.05, { mat: 1, nv: 5, nu: 22, jag: 0.5 });
    }
    // the ring's floor stones, worn flat: the board runs over them
    for (let k = 0; k < 9; k++) {
        const a = k / 9 * TAU + 0.2, x = sin(a) * 13, z = cos(a) * 13;
        S.seat(x, z, 1.5).block(x, 0.05, z, 1.6, 0.34, 1.0, -a, 0.04, { mat: 1, nu: 14, nv: 2, glow: (t) => (t > 0.9 ? 0.35 : 0) });
    }
}

/** A breaking wave: shell from the outside toe up, over the lip and back down inside.
 *  u runs along the crest (z), v round the shell. */
function wave(S, o) {
    const { len, H, back, reach, thick, x0 = 0 } = o;
    const nu = o.nu || 26, nv = o.nv || 26;
    // the barrel: a curl centre line in (x, y)
    const curl = (w, k, out) => {                 // w 0 foot .. 1 lip tip
        const f = 0.2, a = lerp(0.36, 1.42, Math.max(0, w - f) / (1 - f)) * PI;
        const x = -sin(a) * reach, y = H * 0.5 * (1 - cos(a));
        out[0] = -reach + (x + reach) * k; out[1] = y * k;
        if (w < f) { out[1] = lerp(-7, out[1], w / f); out[0] -= (1 - w / f) * reach * 0.05; }
    };
    const p = [0, 0], q = [0, 0];
    S.sheet(nu, nv, (v, u, c) => {
        // v closes round the shell, u along the crest
        const z = (u - 0.5) * len, e = Math.pow(sin(PI * Math.min(1, Math.max(0, u * 0.94 + 0.03))), 0.55);
        const k = e * (0.86 + 0.14 * n3(z * 0.07, 3.1, o.sd || 0)) + 0.05;
        const inner = v > 0.5, w = inner ? (1 - v) * 2 : v * 2;
        const lip = 0.86 + 0.14 * n3(z * 0.16, 9.7, 1.3);     // ragged crest line
        curl(w * lip, k, p); curl(Math.min(1, w * lip + 0.02), k, q);
        let tx = q[0] - p[0], ty = q[1] - p[1];
        const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
        const th = thick * (1 - 0.86 * w * w) * (inner ? -0.5 : 0.5) * (0.5 + 0.5 * k);
        const drag = (1 - k) * back;                 // the shoulders trail off behind
        c[0] = x0 + p[0] - ty * th - (1 - ss(0, 0.5, w)) * (inner ? 0 : back * (0.35 + 0.65 * k)) - drag * 0.2;
        c[1] = p[1] + tx * th; c[2] = z + w * w * (o.sweep || 0);
    }, { amp: thick * 0.16, freq: 0.22, ridge: 0.65, stretch: 0.45, amp2: thick * 0.05, freq2: 0.9, flip: o.flip, cav: 1.2, ...o.o });
    // spilled ice teeth along the lip
    for (let k = 0; k < (o.drips || 0); k++) {
        const u = 0.16 + 0.68 * (k + S.r(k + 40)) / o.drips, z = (u - 0.5) * len;
        const e = Math.pow(sin(PI * u), 0.55) * (0.86 + 0.14 * n3(z * 0.07, 3.1, o.sd || 0)) + 0.05;
        const lip = 0.86 + 0.14 * n3(z * 0.16, 9.7, 1.3);
        curl(lip * 0.97, e, p);
        const L = H * (0.06 + 0.13 * S.r(k + 60)), x = x0 + p[0], y = p[1];
        const zz = z + lip * lip * (o.sweep || 0);
        S.arc([x, y + 0.4, zz], [x + 0.2, y - L * 0.5, zz], [x + 0.5, y - L, zz], H * 0.022, 0.02, { nu: 6, nv: 4, cap: "none", amp: 0.05 });
    }
}

function frozenCrest(S, i) {
    S.seat(-13, 0, 18);
    wave(S, { len: 62, H: 21, back: 9, reach: 15.5, thick: 5.2, x0: 2.5, sweep: 4, drips: 9, sd: i * 3.3 });
    for (let k = -4; k <= 4; k++) S.hull(-14.5 - Math.abs(k) * 0.4, k * 6, 4.0, 14, -0.1, 1, 0);
    // smaller seas behind it, caught the same second
    S.seat(-30, 8, 13); wave(S, { len: 30, H: 9, back: 5, reach: 7, thick: 3, x0: -27, nu: 18, nv: 14, sd: 8 + i });
    S.hull(-34, 8, 4, 6).hull(-34, 0, 3, 5).hull(-34, 16, 3, 5);
    for (let k = 0; k < 5; k++) tooth(S, 100 + k * 17, -20 - k * 4.4, 30 + S.r(k) * 8, 5 + S.r(k + 3) * 5, 1.2, { lx: 0.35 });
}

function glacierGate(S, i) {
    for (const s of [-1, 1]) {
        const x = s * 15.5, H = 27 + s * (i - 1) * 2;
        S.seat(x, 0, 5).hull(x, 0, 5.6, H).hull(x + s * 2, 7, 3.4, 12).hull(x + s * 2, -7, 3.4, 12);
        S.shaft(x, 0, H, 6, 4.4, {
            nu: 22, nv: 16, shape: SHAPE.box(1.15, 5), amp: 1.1, freq: 0.17, ridge: 0.55, amp2: 0.35, stretch: 0.6, lx: -s * 0.05,
            rad: (t) => 6.2 - 2.2 * sin(t * PI * 0.8) + (t > 0.8 ? (t - 0.8) * 7 : 0), jag: 1,
        });
        // dressed courses show where the ice has fallen away: this was built
        for (let k = 0; k < 4; k++) S.block(x - s * 4.0, 3 + k * 4.4, 0, 1.5, 1.9, 3.3 - k * 0.2, 0, 0, { mat: 1, nu: 16, nv: 3, glow: (t, th, px, py, pz) => ss(0.35, 0.1, Math.abs(Math.hypot(py - 3 - k * 4.4, pz) - 1.1)) * 0.55 });
        for (let k = 0; k < 2; k++) S.shaft(x + s * 2.4, k ? 7 : -7, 13 - k * 3, 3.2, 0.6, { shape: SHAPE.poly(6), nu: 11, nv: 9, amp: 0.6, lx: -s * 0.12, lz: k ? -0.25 : 0.22 });
    }
    // the lintel: the glacier's own snout, leaning across, hung with ice
    S.seat(0, 0, 14).loft({
        nu: 18, nv: 18, shape: SHAPE.box(1.05, 4), amp: 1.0, freq: 0.2, ridge: 0.5, ref: [0, 0, 1],
        path: (t, p) => { p[0] = lerp(-21, 20, t); p[1] = 26 + sin(t * PI) * 4.4 + (i - 1) * lerp(-2, 2, t); p[2] = sin(t * 5 + i) * 0.8; },
        rad: (t) => 4.4 - 1.3 * sin(t * PI) + (i === 1 && t > 0.45 && t < 0.56 ? -1.2 : 0),
    });
    for (let k = 0; k < 15; k++) {
        const t = (k + S.r(k + 20)) / 15, x = lerp(-15, 15, t), L = 1.5 + 6 * S.r(k + 50) * S.r(k + 51);
        const y = 23.6 + sin((x + 20.5) / 41 * PI) * 4.4;
        S.arc([x, y + 1.5, S.r(k) * 3 - 1.5], [x, y - L * 0.5, S.r(k) * 3 - 1.5], [x, y - L, S.r(k) * 3 - 1.5], 0.75, 0.03, { nu: 6, nv: 5, cap: "none", amp: 0.08 });
    }
    for (let k = 0; k < 4; k++) tooth(S, 200 + k * 19, (k % 2 ? 1 : -1) * (24 + S.r(k) * 6), (k - 1.5) * 9, 9 + S.r(k + 9) * 8, 2.2, { lx: k % 2 ? -0.2 : 0.2 });
}

/** The first sled-ship, stove in, its keel standing out of the drift. */
function lostKeel(S, i) {
    const hw = (t) => 8.8 * Math.pow(sin(PI * lerp(0.10, 0.9, t)), 0.7);
    const keelY = (t) => (t > 0.7 ? Math.pow((t - 0.7) / 0.3, 1.7) * 19 : 0) + (t < 0.12 ? (0.12 - t) * 34 : 0);
    const X = 15;
    S.seat(X, 0, 9);
    S.loft({
        nu: 10, nv: 30, shape: SHAPE.box(1.8, 5), amp: 0.16, mat: 3, ref: [1, 0, 0],
        path: (t, p) => { p[0] = X; p[1] = 0.6 + keelY(t); p[2] = lerp(27, -29, t); },
        rad: (t) => 0.8 - 0.35 * t,
    });
    // the prow rolls over like a wave
    S.arc([X, 18.4, -28.6], [X, 25, -33], [X, 21.5, -36.5], 0.85, 0.35, { mat: 3, nu: 9, nv: 9 });
    S.rock(X, 20.6, -36.6, 1.1, 1, { mat: 2, glow: () => 0.35 });
    for (let k = 0; k < 11; k++) {
        const t = 0.1 + k * 0.075, z = lerp(27, -29, t), y0 = 0.6 + keelY(t), w = hw(t), H = 9.5 + 3 * t;
        S.hull(X, z, 1.4, 3);
        for (const s of [-1, 1]) {
            if (S.r(k * 5 + (s > 0 ? 2 : 0)) < 0.2) continue;
            const cut = S.r(k * 7 + s + 3) < 0.35 ? 0.55 : 1;
            S.hull(X + s * w * 0.95, z, 0.8, 6);
            S.arc([X, y0, z], [X + s * w * 1.35, y0 + 1.2 * cut, z], [X + s * w * lerp(0.95, 1.02, cut), y0 + H * cut, z - 1.4], 0.55, 0.28,
                { mat: 3, nu: 8, nv: 10, shape: SHAPE.box(1.3, 5), jag: 0.7, amp: 0.08 });
        }
    }
    // planking still on one flank, and the ice that took her
    for (let k = 0; k < 4; k++) {
        const z0 = 14 - k * 9 - i * 2, s = k % 2 ? 1 : -1;
        S.arc([X + s * hw(0.5) * 0.98, 3 + k * 1.7, z0 + 6], [X + s * hw(0.5) * 1.12, 3.2 + k * 1.7, z0], [X + s * hw(0.5) * 0.94, 3.4 + k * 1.7, z0 - 7], 0.95, 0.8, { mat: 3, nu: 8, nv: 6, shape: SHAPE.box(0.24, 8), ref: [0, 1, 0], jag: 0.9, amp: 0.07 });
    }
    S.arc([X, 0, 8], [X + 1, 13, 8], [X - 3.5, 21, 9.5], 0.75, 0.3, { mat: 3, nu: 8, nv: 9, jag: 1.4 });
    for (let k = 0; k < 6; k++) tooth(S, 300 + k * 17, X + (k % 2 ? 11 : -3) + S.r(k) * 5, 24 - k * 9, 4 + S.r(k + 5) * 9, 1.7, { lx: k % 2 ? -0.35 : 0.2, lz: -0.2, lane: true });
}

/** A line of riders, standing where the storm caught them. */
function waitingRiders(S, i) {
    for (let k = 0; k < 7; k++) {
        const x = (k % 2 ? 1 : -1) * (12.5 + S.r(k * 3) * 2.5), z = (k - 3) * 9.5, h = k === 3 ? 21 : 10 + S.r(k * 3 + 1) * 4.5;
        const cx = k === 3 ? x * 1.35 : x, lean = 0.10 + 0.16 * S.r(k + 8), buried = -h * (0.10 + 0.22 * S.r(k + 30));
        S.seat(cx, z, h * 0.2).hull(cx, z, h * 0.24, h);
        S.figure(cx, z, h, PI * (x > 0 ? 0.5 : -0.5) + (S.r(k + 14) - 0.5) * 0.7, { y: buried, lean, mat: 1, gem: k === 3 || k % 3 === 0 ? 0.9 : 0.0, staff: S.r(k + 19) > 0.25, staffMat: 1 });
        // his board, stood in the snow beside him; rime climbing at his feet
        const bs = x > 0 ? 1 : -1, bz = z + h * 0.34, bh = h * 0.80;
        S.loft({
            nu: 14, nv: 12, cap: "none", mat: 3, amp: 0.05, freq: 0.6, shape: SHAPE.oval(0.13), ref: [0.25 * bs, 0, 1],
            path: (t, p) => { p[0] = cx + bs * 0.4 + (S.r(k + 40) - 0.5) * 0.16 * bh * t; p[1] = -1.6 + (bh + 1.6) * t; p[2] = bz + 0.07 * bh * t; },
            rad: (t) => 0.03 + bh * 0.115 * Math.pow(sin(PI * Math.min(0.985, 0.16 + t * 0.82)), 0.6),
        });
        for (let q = 0; q < 3; q++) {
            const b = S.r(k * 3 + q + 50) * TAU, tx = cx + cos(b) * h * 0.23, tz = z + sin(b) * h * 0.23;
            S.shaft(tx, tz, h * (0.10 + 0.13 * S.r(k + q + 70)), h * 0.05, h * 0.006, { nu: 6, nv: 5, y: -1, shape: SHAPE.poly(6), lx: cos(b) * 0.3, lz: sin(b) * 0.3 });
        }
    }
    void i;
}

/** The round watch tower the shelf has pushed over and swallowed. */
function leaningWatch(S, i) {
    const X = 17, lx = -0.17 - i * 0.03, H = 31;
    S.seat(X, 0, 6).hull(X, 0, 6.4, H, lx, 1, 0.04);
    const win = (t, th) => { const a = ((th / TAU * 7) % 1 + 1) % 1, b = (t * 5.5) % 1; return Math.abs(a - 0.5) < 0.11 && b > 0.35 && b < 0.72 ? 1 : 0; };
    S.shaft(X, 0, H, 5.4, 4.4, {
        nu: 44, nv: 30, lx, lz: 0.04, amp: 0.16, freq: 0.5, amp2: 0.08, jag: 4.2, mat: 1,
        rad: (t, th) => (5.5 - 1.3 * t + (t > 0.78 ? 0.9 : 0) + (t > 0.36 && t < 0.4 ? 0.4 : 0)) * (win(t, th) ? 0.86 : 1),
        glow: (t, th) => win(t, th) * 0.5,
    });
    for (let k = 0; k < 6; k++) {
        const a = k / 6 * TAU + 0.4, h = 7 + S.r(k + 4) * 15;
        S.arc([X + cos(a) * 7, -2, sin(a) * 7], [X + cos(a) * 6.2 + lx * h, h * 0.55, sin(a) * 6.2], [X + cos(a) * 4.4 + lx * h, h, sin(a) * 4.4], 3.0, 0.3, { shape: SHAPE.poly(6), nu: 11, nv: 10, amp: 0.6, ridge: 0.4 });
    }
    // what came off the top lies downhill of it
    for (let k = 0; k < 6; k++) {
        const x = X - 1 + S.r(k) * 12, z = -11 - k * 3.4;
        S.seat(x, z, 1.5).hull(x, z, 1.7, 2).block(x, 0.7, z, 1.6 + S.r(k + 3), 1.0, 1.2, S.r(k + 5) * 3, 0.25, { mat: 1, jag: 0.5 });
    }
    S.seat(-17, 6, 4).hull(-17, 6, 3.4, 8);
    S.shaft(-17, 6, 8.5, 3.6, 3.2, { nu: 26, nv: 9, mat: 1, jag: 3.4, amp: 0.16, freq: 0.5 });
}

/* ================================================================== SAND */

function pillar(S, k, x, z, H, r, o = {}) {
    const broke = o.broke || 0, h = H * (1 - broke);
    S.seat(x, z, r, o.dy || 0).hull(x, z, r * 1.25, h, o.lx || 0, 1, o.lz || 0);
    S.block(x, 0.5, z, r * 1.55, 1.1, r * 1.55, 0, 0, { nu: 16, nv: 3 });
    S.shaft(x, z, h, r, r * 0.86, {
        y: 1, nu: 28, nv: 6, lx: o.lx, lz: o.lz, shape: SHAPE.flute(14, 0.10), amp: 0.14, freq: 0.6, jag: broke ? r * 1.6 : 0,
        rad: (t) => r * (1 - 0.12 * t) * (1 - 0.10 * Math.exp(-Math.pow((t - S.r(k)) * 14, 2)) - 0.07 * Math.exp(-Math.pow((t - S.r(k + 1)) * 18, 2))),
    });
    if (!broke) {
        const tx = x + (o.lx || 0) * h, tz = z + (o.lz || 0) * h;
        S.loft({ nu: 16, nv: 3, amp: 0.1, path: (t, p) => { p[0] = tx; p[1] = h - 0.2 + t * r * 1.7; p[2] = tz; }, rad: (t) => r * (0.92 + 0.75 * t * t) });
        S.block(tx, h + r * 1.8, tz, r * 1.7, r * 0.3, r * 1.7, 0, 0, { nu: 16, nv: 2 });
    }
}

function sunkenColonnade(S, i) {
    for (let k = 0; k < 7; k++) {
        const z = (k - 3) * 9.6, sink = -k * 1.35;
        for (const s of [-1, 1]) {
            const q = k * 2 + (s > 0 ? 1 : 0), b = S.r(q * 3 + 2);
            if (b < 0.10) continue;
            pillar(S, q * 9, s * 12.4, z, 17.5, 1.65, { broke: b < 0.42 ? 0.35 + b * 0.8 : 0, dy: sink, lx: -s * 0.02 + (S.r(q) - 0.5) * 0.07, lz: (S.r(q + 5) - 0.5) * 0.06 });
        }
        if (k < 6 && S.r(k + 70) > 0.45) {
            const s = S.r(k + 71) > 0.5 ? 1 : -1;
            S.seat(s * 12.4, z + 4.8, 5, sink).block(s * 12.4, 21.1, z + 4.8, 1.7, 1.45, 6.2, 0, 0, { nu: 18, nv: 3, jag: 0.4, glow: (t, th, x, y, zz) => (t > 0.35 && t < 0.65 && Math.abs(cos(th)) > 0.8 ? ss(0.16, 0.05, Math.abs((zz * 0.55) % 1 - 0.5)) * 0.22 : 0) });
        }
    }
    // drums that rolled, outside the avenue
    for (let k = 0; k < 6; k++) {
        const s = k % 2 ? 1 : -1, x = s * (17 + S.r(k) * 9), z = (k - 3) * 9 + S.r(k + 4) * 6, r = 1.7;
        S.seat(x, z, 1.5).hull(x, z, 2, 2.4).loft({ nu: 24, nv: 3, shape: SHAPE.flute(14, 0.1), amp: 0.14, ref: [0, 1, 0], path: (t, p) => { const a = S.r(k + 8) * PI; p[0] = x + (t - 0.5) * 3.2 * cos(a); p[1] = r * 0.55; p[2] = z + (t - 0.5) * 3.2 * sin(a); }, rad: () => r });
    }
    void i;
}

function bleachedRibs(S, i) {
    const n = 8;
    for (let k = 0; k < n; k++) {
        const u = k / (n - 1), z = lerp(29, -27, u), W = 10.5 + 3.8 * sin(u * PI), H = 13 + 8 * sin(u * PI * 0.92 + 0.15);
        for (const s of [-1, 1]) {
            const snap = S.r(k * 5 + s + 2) < 0.24;
            // the pair and its bone of the spine stand on one seat, so they always meet
            S.seat(0, z, W).hull(s * W, z, 1.15, 8, s * 0.22, 1, 0);
            const top = snap ? 0.62 : 1;
            S.loft({
                nu: 11, nv: 18, shape: SHAPE.oval(0.62), amp: 0.13, freq: 0.5, jag: snap ? 1.8 : 0, cap: "flat",
                path: (t, p) => { const a = -0.22 + t * top * 1.72; p[0] = s * (W * cos(a * 0.98) * (1 + 0.32 * sin(a * 1.7)) + 0.4); p[1] = Math.max(-2, H * sin(a)); p[2] = z - sin(a) * 3.6; },
                rad: (t) => 1.18 * (1 - 0.62 * t * top) + 0.12, mat: 0,
            });
        }
        // the spine, one bone a pair
        if (S.r(k + 60) > 0.2) S.seat(0, z, W).block(0, H + 0.1, z - 3.5, 1.7, 1.25, 1.7, 0, 0, { shape: SHAPE.round, nu: 14, nv: 5, taper: 0.35 })
            .arc([0, H + 0.8, z - 3.5], [0, H + 3.0, z - 3.2], [0, H + 4.6, z - 1.8], 0.65, 0.12, { nu: 7, nv: 6 });
    }
    // the skull, sunk to the eye, off the lane
    const x = 15 + i, z = -40;
    S.seat(x, z, 5).hull(x, z, 6, 8).hull(x + 5, z - 8, 4, 6);
    S.loft({
        nu: 26, nv: 18, cap: "none", amp: 0.35, freq: 0.3, ref: [1, 0, 0],
        path: (t, p) => { p[0] = x + t * 7; p[1] = 3.2 - t * 2.6; p[2] = z + 7 - t * 24; },
        rad: (t, th) => Math.pow(sin(PI * Math.min(1, t * 0.94 + 0.05)), 0.55) * lerp(7.0, 2.5, ss(0.25, 0.9, t)) * (1 - 0.30 * Math.exp(-Math.pow((t - 0.42) / 0.09, 2) - Math.pow((Math.abs(((th + PI) % TAU) - PI) - 0.72) / 0.36, 2))),
    });
    for (const s of [-1, 1]) S.arc([x + s * 4, 6, z + 2], [x + s * 10, 11, z + 6], [x + s * 9, 15, z + 13], 1.35, 0.12, { nu: 9, nv: 10 });
}

function watchSpire(S, i) {
    const X = -16, H = 45, lx = 0.05;
    S.seat(X, 0, 5).hull(X, 0, 5.4, H, lx, 1, 0);
    S.shaft(X, 0, H, 4.6, 1.5, {
        nu: 24, nv: 34, lx, shape: SHAPE.box(1, 10), amp: 0.16, freq: 0.4, jag: 1.4,
        rad: (t) => (4.7 - 3.0 * t) * (1 + 0.09 * (Math.floor(t * 7) % 2 ? 0 : 1)) * (1 + 0.16 * ss(0.03, 0, Math.abs((t * 7) % 1 - 0.02))),
        glow: (t, th, x, y) => (Math.abs(sin(th * 2)) < 0.25 && t > 0.08 && t < 0.9 ? ss(0.22, 0.12, Math.abs((y * 0.45) % 1 - 0.5)) * 0.4 : 0),
    });
    // the lamp that called the caravans: a brass cradle, one arm gone
    const tx = X + lx * H;
    for (let k = 0; k < 4; k++) if (k !== i) S.arc([tx, H - 1, 0], [tx + cos(k * PI / 2 + 0.6) * 5, H + 2, sin(k * PI / 2 + 0.6) * 5], [tx + cos(k * PI / 2 + 0.6) * 1.4, H + 7, sin(k * PI / 2 + 0.6) * 1.4], 0.42, 0.2, { mat: 2, nu: 8, nv: 9, amp: 0.02 });
    S.rock(tx, H + 2.7, 0, 1.35, 1, { mat: 2, nu: 12, nv: 8, amp: 0.05, glow: () => 1 });
    // a flying stair that crossed the road: you ride under it
    S.seat(0, 0, 10).loft({ nu: 14, nv: 22, shape: SHAPE.box(1.7, 7), ref: [0, 1, 0], amp: 0.24, freq: 0.4, path: (t, p) => { p[0] = lerp(X + 3, 17, t); p[1] = 9.5 + sin(t * PI * 0.95) * 8.5 - t * 5; p[2] = 0; }, rad: (t) => 1.05 + 0.6 * Math.pow(Math.abs(t - 0.45) * 2, 2) });
    S.seat(17, 0, 3).hull(17, 0, 3.4, 9).block(17, 2.4, 0, 2.7, 4.6, 3.6, 0, 0, { nu: 20, nv: 7, jag: 0.6 });
    for (let k = 0; k < 7; k++) {
        const a = 1.9 + k * 0.42, x = X + cos(a) * (9 + S.r(k) * 5), z = sin(a) * (11 + S.r(k + 9) * 6);
        S.seat(x, z, 1.4).hull(x, z, 1.6, 2).block(x, 0.5, z, 1.5 + S.r(k + 2), 0.9 + S.r(k + 3) * 0.6, 1.3, S.r(k + 4) * 3, 0.3, { jag: 0.4 });
    }
}

/** The roofs of the city that stood round the Gate. */
function drownedRoofs(S, i) {
    const dome = (x, z, r, y, tilt) => {
        S.seat(x, z, r * 0.7).hull(x, z, r * 1.02, r);
        S.loft({
            nu: 36, nv: 16, cap: "none", amp: 0.12, freq: 0.4, path: (t, p) => { p[0] = x + tilt * t * r; p[1] = y - 1 + t * r * 1.32; p[2] = z; },
            rad: (t, th) => (t > 0.995 ? 0.01 : r * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, t * 1.06 - 0.06), 2.3)), 0.62) * (1 + 0.035 * Math.abs(sin(th * 9)))),
            glow: (t, th) => (t < 0.2 && t > 0.09 && Math.abs(((th / TAU * 12) % 1) - 0.5) < 0.16 ? 0.3 : 0),
        });
        const ty = y - 1.9 + r * 1.32;
        S.arc([x + tilt * r, ty, z], [x + tilt * r * 1.05, ty + 2.4, z], [x + tilt * r * 1.2, ty + 4.6, z], 0.5, 0.08, { mat: 2, nu: 8, nv: 6, amp: 0, rad: (t) => 0.42 * (1 - t) + 0.3 * Math.exp(-Math.pow((t - 0.42) * 9, 2)) + 0.05 });
    };
    dome(21, -7, 10, 0, 0.10); dome(-19, 12, 6.6, 1.2, -0.08); dome(-22, -14, 4.6, 3, 0.05);
    // a gate tower, a wall with its windows, a minaret broken short
    S.seat(-18, -2, 3).hull(-18, -2, 3.6, 13);
    S.block(-18, 5, -2, 3.2, 8, 3.2, 0.1, 0.05, { nu: 28, nv: 16, jag: 1.6, glow: (t, th, x, y) => (y > 5 && y < 8 && Math.abs(sin(th * 2)) < 0.3 ? 0.4 : 0) });
    for (let k = 0; k < 4; k++) {
        const x = 13 + k * 0.6, z = 10 + k * 6;
        S.seat(x, z, 2).hull(x, z, 1.9, 8 - k).block(x, 2.6 - k * 0.5, z, 1.1, 4.8 - k * 0.5, 1.5, 0.05, 0, { nu: 16, nv: 6, jag: 1.2 });
        if (k < 3) S.arc([x, 6.4 - k * 0.8, z + 1], [x, 9 - k * 0.8, z + 3], [x, 6 - k * 0.8, z + 5], 1.0, 1.0, { nu: 10, nv: 9, shape: SHAPE.box(1, 6) });
    }
    const mx = 27 - i * 3, mz = 21;
    S.seat(mx, mz, 2).hull(mx, mz, 2.1, 20);
    S.shaft(mx, mz, 22, 1.9, 1.4, { nu: 20, nv: 18, lx: -0.07, jag: 2, amp: 0.09, rad: (t) => 1.9 - 0.5 * t + (Math.abs(t - 0.72) < 0.035 ? 1.1 : 0) });
}

/** The brass Gatekeeper's hand, shone gold where the children touched it. */
function keepersHand(S, i) {
    const X = -16, m = { mat: 2, amp: 0.05, freq: 0.4 };
    S.seat(X, 0, 5).hull(X, 0, 6.2, 12);
    // forearm, wrist, palm
    S.loft({ ...m, nu: 24, nv: 12, shape: SHAPE.oval(0.74), ref: [0, 0, 1], path: (t, p) => { p[0] = X - 2 + t * 3; p[1] = -4 + t * 13.5; p[2] = 0; }, rad: (t) => 3.6 + 1.6 * ss(0.4, 0.9, t) + (t < 0.32 && t > 0.24 ? 0.6 : 0) });
    const len = [7.2, 9.4, 10, 8.6];
    for (let k = 0; k < 4; k++) {
        const z = (k - 1.5) * 2.7, L = len[k], c = 0.5 + 0.12 * k + i * 0.1, broke = k === 3 - i * 2;
        const a = [X + 0.6, 8.4, z], b = [X + 2.0, 8.4 + L * 0.62, z * 1.12], e = [X + 2 + c * 5.4, 8.4 + L * 1.02, z * 1.16];
        if (broke) { S.arc(a, [X + 1.3, 10.6, z], [X + 1.8, 12.2, z * 1.1], 1.35, 1.2, { ...m, nu: 14, nv: 7, jag: 1.1 }); continue; }
        S.arc(a, b, e, 1.32, 0.86, { ...m, nu: 14, nv: 14, rad: (t) => (1.34 - 0.42 * t) * (1 + 0.10 * Math.exp(-Math.pow((t - 0.42) * 10, 2)) + 0.09 * Math.exp(-Math.pow((t - 0.72) * 11, 2))) * (t > 0.93 ? 1 - (t - 0.93) * 6 : 1) });
    }
    S.arc([X + 1.5, 5, -5], [X + 6, 8, -8.4], [X + 7.6, 12.6, -6.4], 1.7, 0.95, { ...m, nu: 14, nv: 12, shape: SHAPE.oval(0.9) });
    // his face, further off, half under, looking up at nothing
    const fx = 20, fz = 9;
    S.seat(fx, fz, 5).hull(fx, fz, 7.4, 6);
    S.loft({
        ...m, nu: 34, nv: 26, cap: "none", ref: [1, 0, 0], path: (t, p) => { p[0] = fx; p[1] = 1.4 + t * 1.5; p[2] = fz + 9 - t * 18; },
        rad: (t, th) => {
            const up = sin(th), sd = Math.abs(cos(th)), g = (a, b) => Math.exp(-a * a - b * b);
            let r = 6.6 * Math.pow(sin(PI * Math.min(0.999, Math.max(0.001, t))), 0.5);
            if (up > 0) {
                r += 1.9 * g((t - 0.50) / 0.13, sd / 0.17);              // nose
                r -= 1.0 * g((t - 0.38) / 0.06, (sd - 0.42) / 0.2);      // eyes
                r += 0.75 * g((t - 0.30) / 0.05, (sd - 0.4) / 0.32);     // brow
                r += 0.65 * g((t - 0.70) / 0.05, sd / 0.3) - 0.35 * g((t - 0.70) / 0.012, sd / 0.3);
            }
            return Math.max(0.01, r);
        },
    });
    for (let k = 0; k < 3; k++) { const x = -26 + k * 5, z = 16 + k * 4; S.seat(x, z, 2).hull(x, z, 2, 2).block(x, 0.6, z, 2.1, 1.1, 1.5, k, 0.25, { jag: 0.5 }); }
}

/** A hundred spears came to hold the Gate. */
function hundredSpears(S, i) {
    let n = 0;
    for (let k = 0; k < 60 && n < 34; k++) {
        const x = (S.r(k * 3) - 0.5) * 62, z = (S.r(k * 3 + 1) - 0.5) * 60;
        if (Math.abs(x) < 9.5 || Math.hypot(x, z) > 32) continue;
        n++;
        const h = 8 + S.r(k * 3 + 2) * 8, lx = (S.r(k + 200) - 0.5) * 0.5, lz = (S.r(k + 300) - 0.5) * 0.4, brk = S.r(k + 400) < 0.25;
        S.seat(x, z, 0.4).hull(x, z, 0.5, h, lx, 1, lz);
        S.shaft(x, z, brk ? h * 0.55 : h, 0.26, 0.17, { nu: 6, nv: 4, lx, lz, mat: 1, amp: 0.02, jag: brk ? 0.7 : 0 });
        if (brk) continue;
        const tx = x + lx * h, tz = z + lz * h;
        S.loft({ nu: 8, nv: 6, cap: "none", mat: 2, amp: 0.01, shape: SHAPE.oval(0.28), path: (t, p) => { p[0] = tx + lx * t * 2.4; p[1] = h - 0.2 + t * 2.5; p[2] = tz + lz * t * 2.4; }, rad: (t) => 0.62 * Math.pow(sin(PI * Math.min(0.99, t * 0.8 + 0.2)), 0.8) });
        if (n % 5 === 0) {            // a company's cloth, still up, in rags
            const L = 5.5, a = 0.5 + S.r(k) * 0.4;
            S.sheet(10, 9, (u, v, c) => {
                const w = u < 0.5 ? u * 2 : (1 - u) * 2, sd = u < 0.5 ? 0.05 : -0.05, tear = v > 0.75 ? n3(w * 5, k, 1) * 1.2 : 0;
                const s = h - 0.6 - v * L - tear;
                c[0] = tx - lx * (h - s) + cos(a) * w * 2.7 + sin(w * 5 + v * 4) * 0.22 * v - sin(a) * sd; c[1] = s - w * 0.7; c[2] = tz - lz * (h - s) + sin(a) * w * 2.7 + cos(a) * sd + cos(w * 4 + v * 3) * 0.25 * v;
            }, { mat: 3, amp: 0, amp2: 0 });
        }
    }
    // their shields, dropped face up, and the captain who did not move
    for (let k = 0; k < 9; k++) {
        const x = (k % 2 ? 1 : -1) * (11 + S.r(k + 50) * 15), z = (k - 4) * 6.4;
        S.seat(x, z, 1).loft({ nu: 18, nv: 4, mat: 2, amp: 0.03, ref: [1, 0, 0], path: (t, p) => { p[0] = x; p[1] = 0.1 + t * 0.5; p[2] = z + t * 0.35; }, rad: (t) => 1.75 * (1 - 0.6 * t * t) });
    }
    const fx = 20 - i * 40;
    S.seat(fx, 0, 3).hull(fx, 0, 4.2, 15).figure(fx, 0, 17, fx > 0 ? -PI / 2 : PI / 2, { y: -2.2, lean: 0.05, mat: 1, staffMat: 2, gem: 0.7 });
}

/* =================================================================== ASH */

/** One basalt column: true hexagon, cooled in drums, a little dish on top. */
function basalt(S, k, x, z, h, r, yaw, o = {}) {
    S.loft({
        nu: 12, nv: 2, shape: SHAPE.poly(6), amp: 0.05 * r, freq: 0.7, ref: [cos(yaw), 0, sin(yaw)], bevel: 0.012,
        path: (t, p) => { const s = -2 + (h + 2) * t; p[0] = x + (o.lx || 0) * Math.max(0, s); p[1] = s; p[2] = z + (o.lz || 0) * Math.max(0, s); },
        rad: (t) => r * (0.97 + 0.03 * cos(t * h * 1.6 + k)), mat: 0, glow: o.glow,
    });
}

function basaltColonnade(S, i) {
    const r = 1.75, dx = r * 1.74, dz = r * 1.51;
    for (const s of [-1, 1]) {
        for (let a = 0; a < 5; a++) {
            for (let b = -7; b <= 7; b++) {
                const x = s * (11.2 + a * dx + (b & 1 ? dx * 0.5 : 0)), z = b * dz * 1.02, k = (a * 31 + b * 7 + (s > 0 ? 500 : 0) + 900);
                const ridge = 24 * Math.exp(-Math.pow((a - 1.7) / 1.8, 2)) * Math.pow(cos(b / 7.6 * PI / 2), 0.7);
                let h = ridge * (0.72 + 0.5 * S.r(k)) - 1;
                if (h < 1.4) continue;
                if (S.r(k + 3) < 0.09) h *= 0.35;
                S.seat(x, z, r);
                if (a === 0 || (a === 1 && (b & 1)) || a === 4) S.hull(x, z, r, h);
                basalt(S, k, x, z, h, r * 1.015, 0, { lx: -s * 0.035 * (i === 1 ? 2 : 1), glow: (t, th, px, py) => (S.r(k + 9) > 0.62 ? ss(4.5, 0, py) * 0.75 : 0) });
            }
        }
    }
    // toppled lengths beside it
    for (let k = 0; k < 6; k++) {
        const s = k % 2 ? 1 : -1, x = s * (27 + S.r(k) * 5), z = (k - 2.5) * 9, a = S.r(k + 5) * PI;
        S.seat(x, z, 2).hull(x, z, 2.2, 2.4).loft({ nu: 12, nv: 5, shape: SHAPE.poly(6), amp: 0.09, ref: [0, 1, 0], path: (t, p) => { p[0] = x + cos(a) * (t - 0.5) * 9; p[1] = 1.0 + (t - 0.5) * 1.2; p[2] = z + sin(a) * (t - 0.5) * 9; }, rad: () => 1.6 });
    }
}

function spatter(S, x, z, R, H, o = {}) {
    S.seat(x, z, R * 0.8).hull(x, z, R * 0.86, H);
    S.loft({
        nu: 26, nv: 18, cap: "none", amp: R * 0.075, freq: 1.7 / R, ridge: 0.6, amp2: R * 0.03,
        path: (t, p) => { p[0] = x + (o.lx || 0) * t * H; p[1] = t < 0.8 ? -2 + (H + 2) * Math.pow(t / 0.8, 1.15) : H - (t - 0.8) * H * 1.8; p[2] = z; },
        rad: (t, th) => (t < 0.8 ? lerp(R * 1.25, R * 0.36, Math.pow(t / 0.8, 0.62)) : R * 0.36 * (1 - (t - 0.8) * 3.4)) * (1 + 0.12 * sin(th * 5 + t * 9)),
        glow: (t, th, px, py) => Math.max(ss(0.72, 0.84, t), ss(0.12, 0.0, Math.abs(sin(th * 2.5 + n3(py * 0.2, 1, x) * 1.8)) - 0.02) * ss(0.05, 0.3, t) * 0.9),
    });
}

function emberVent(S, i) {
    spatter(S, -20, 2, 10.5, 15 + i, { lx: 0.05 });
    spatter(S, 17.5, -9, 6.6, 9.5);
    spatter(S, 18, 13, 4.6, 6);
    for (let k = 0; k < 8; k++) {       // claws of old lava leaning in over the lane's edge
        const s = k % 2 ? 1 : -1, z = -26 + k * 7.2, x = s * (13.5 + S.r(k) * 3), h = 6 + S.r(k + 4) * 7;
        S.seat(x, z, 1.2).hull(x, z, 1.4, h, -s * 0.1, 1, 0);
        S.arc([x, -1.5, z], [x + s * 1.2, h * 0.6, z], [x - s * h * 0.32, h, z + (S.r(k + 7) - 0.5) * 3], 1.5, 0.12, { nu: 10, nv: 11, amp: 0.3, ridge: 0.4, glow: (t) => ss(0.35, 0, t) * 0.5 });
    }
}

function calderaRim(S, i) {
    const R = 24;
    for (let k = 0; k < 15; k++) {
        const a = (k + 0.5) / 15 * TAU, x = sin(a) * R, z = cos(a) * R;
        if (Math.abs(x) < 10.5) continue;
        const h = 9 + 11 * S.r(k * 3 + i), w = 4.6;
        S.seat(x, z, 2.5).hull(x, z, 2.6, h, sin(a) * 0.3, 1, cos(a) * 0.3);
        S.loft({
            nu: 16, nv: 11, shape: SHAPE.box(0.42, 5), ref: [cos(a), 0, -sin(a)], amp: 0.55, freq: 0.32, ridge: 0.5, jag: 2.6,
            path: (t, p) => { const s = -2 + (h + 2) * t; p[0] = x + sin(a) * s * s * 0.030; p[1] = s; p[2] = z + cos(a) * s * s * 0.030; },
            rad: (t) => w * (1 - 0.45 * t), glow: (t, th) => (sin(th) < -0.4 || sin(th) > 0.4 ? ss(0.42, 0.02, t) * 0.6 : 0),
        });
    }
    // the cooled lake: tilted crust plates, low enough to ride across
    for (let k = 0; k < 10; k++) {
        const a = k / 10 * TAU, d = 9.5 + 5 * S.r(k + 20), x = sin(a) * d, z = cos(a) * d;
        S.seat(x, z, 2.4).block(x, 0.0, z, 2.6, 0.42, 2.0, S.r(k + 30) * 3, 0.05, { nu: 14, nv: 2, shape: SHAPE.poly(5), glow: (t) => ss(0.6, 0.1, t) * 0.9 });
    }
}

/** The smiths' greatest anvil, and the hammer let go. */
function coldAnvil(S, i) {
    const X = 19, m = { mat: 2, amp: 0.10, freq: 0.3 };
    S.seat(X, 0, 6).hull(X, 0, 6.6, 15).hull(X, -9, 3.4, 15).hull(X, 7, 4, 15);
    S.block(X, 1.6, 0, 7.4, 3.2, 8.4, 0, 0, { ...m, nu: 28, nv: 5, taper: 0.18 });
    S.loft({ ...m, nu: 26, nv: 9, shape: SHAPE.box(1.2, 5), path: (t, p) => { p[0] = X; p[1] = 4 + t * 7; p[2] = 0; }, rad: (t) => 4.7 - 1.5 * sin(t * PI) });
    S.block(X, 13, 1.5, 4.8, 2.6, 9.2, 0, 0.0, { ...m, nu: 30, nv: 6, jag: 0.2 });
    S.loft({ ...m, nu: 20, nv: 14, cap: "flat", ref: [1, 0, 0], path: (t, p) => { p[0] = X; p[1] = 13.4 + t * t * 1.7; p[2] = -7 - t * 12; }, rad: (t) => 3.9 * Math.pow(1 - t, 0.62) + 0.12 });
    S.arc([X - 2, 15.7, 4], [X, 15.9, 0], [X + 1.4, 15.7, -4], 0.5, 0.35, { mat: 2, nu: 6, nv: 8, amp: 0.02, glow: () => 1 });
    // hammer: head sunk in the plate, haft across nothing
    const hx = -20, hz = 6;
    S.seat(hx, hz, 5).hull(hx, hz, 5.6, 9).hull(hx - 5, hz - 9, 1.6, 6);
    S.block(hx, 3.0, hz, 4.4, 6.4, 4.0, 0.5, 0.42, { ...m, nu: 28, nv: 9, rad: undefined, taper: 0 });
    S.arc([hx + 1, 4.6, hz], [hx - 7, 13, hz - 13], [hx - 14, 20.5, hz - 25], 1.15, 0.95, { mat: 3, nu: 12, nv: 14, amp: 0.10, jag: 1.8 });
    for (let k = 0; k < 7; k++) {      // the plate it split
        const a = k / 7 * TAU, x = hx + cos(a) * 9, z = hz + sin(a) * 9;
        if (x > -10) continue;
        S.seat(x, z, 1.5).block(x, 0.7, z, 2.5, 0.8, 1.9, -a, 0.35, { shape: SHAPE.poly(5), nu: 12, nv: 3, glow: (t) => ss(0.5, 0, t) * 0.8 });
    }
    void i;
}

/** Four chimneys of a smithy the size of a street. */
function smithsChimneys(S, i) {
    const spots = [[-15, -15, 27], [16, -4, 33], [-16.5, 9, 21], [17, 20, 13]];
    for (let k = 0; k < 4; k++) {
        const [x, z, h] = spots[k], broke = k === 3 || k === i;
        S.seat(x, z, 4).hull(x, z, 4.4, h);
        const door = (t, th) => t < 0.24 && t > 0.09 && Math.abs(((th + (x > 0 ? 0 : PI)) % TAU + TAU) % TAU - PI) < 0.42 - Math.max(0, t - 0.18) * 5;
        S.loft({
            nu: 26, nv: 26, shape: SHAPE.box(1, 5), amp: 0.16, freq: 0.5, jag: broke ? 4 : 0.7,
            path: (t, p) => { p[0] = x + (S.r(k) - 0.5) * 0.09 * h * t * t; p[1] = -2 + (h + 2) * t; p[2] = z; },
            rad: (t, th) => (lerp(4.6, 2.2, Math.pow(t, 0.7)) + (t > 0.9 ? 0.5 : 0) + (Math.abs(t - 0.45) < 0.03 ? 0.35 : 0) + 0.07 * (Math.floor(t * h / 1.1) % 2)) * (door(t, th) ? 0.72 : 1),
            glow: (t, th) => (door(t, th) ? 1 : ss(0.985, 1, t) * 0.9),
        });
    }
    // the flue that joined them, over your head
    S.seat(0, -9, 10).arc([-15, 15, -15], [0, 23, -9], [16, 17, -4], 1.5, 1.4, { nu: 14, nv: 18, amp: 0.13, mat: 2 });
    for (let k = 0; k < 6; k++) { const s = k % 2 ? 1 : -1, x = s * (22 + S.r(k) * 7), z = (k - 2.5) * 8; S.seat(x, z, 2).hull(x, z, 1.9, 2).block(x, 0.8, z, 2, 1.2, 1.4, S.r(k + 3) * 3, 0.3, { jag: 0.5 }); }
}

/** Where the Plate Knight put his fists through the ground. */
function splitGround(S, i) {
    for (const s of [-1, 1]) {
        const x = s * 17, z = s * 5, m = { mat: 2, amp: 0.09, freq: 0.35 };
        S.seat(x, z, 4).hull(x, z, 5.2, 16, s * 0.2, 1, 0);
        // gauntlet: fist in the ground, wrist flare, plated forearm snapped off
        S.loft({ ...m, nu: 26, nv: 9, shape: SHAPE.box(0.86, 4), path: (t, p) => { p[0] = x; p[1] = -2 + t * 8; p[2] = z; }, rad: (t) => 4.9 * Math.pow(sin(PI * lerp(0.28, 0.86, t)), 0.5) });
        for (let k = 0; k < 4; k++) S.arc([x - s * 2.6, 4.6, z + (k - 1.5) * 2.2], [x - s * 5.6, 4.6, z + (k - 1.5) * 2.2], [x - s * 5.5, -0.5, z + (k - 1.5) * 2.2], 1.25, 1.05, { ...m, nu: 11, nv: 9, shape: SHAPE.box(1, 4) });
        const L = s < 0 ? 24 : 15;
        for (let k = 0; k < 4; k++) S.loft({ ...m, nu: 22, nv: 5, path: (t, p) => { const y = 6 + (k + t * 1.15) * L / 5; p[0] = x + s * (y - 6) * 0.22; p[1] = y; p[2] = z; }, rad: (t) => (3.5 + k * 0.32) * (1 + 0.16 * (1 - t)), jag: k === 3 ? 2.4 : 0 });
        // slabs thrown up round the blow
        for (let k = 0; k < 9; k++) {
            const a = k / 9 * TAU + 0.3, d = 8.6 + S.r(k + i) * 2, px = x + cos(a) * d, pz = z + sin(a) * d, h = 3 + S.r(k + 11) * 6;
            if (Math.abs(px) < 9.5) continue;
            S.seat(px, pz, 1.6).hull(px, pz, 1.8, h, cos(a) * 0.5, 1, sin(a) * 0.5);
            S.loft({ nu: 14, nv: 7, shape: SHAPE.box(0.4, 5), ref: [-sin(a), 0, cos(a)], amp: 0.3, ridge: 0.4, jag: 1.5, path: (t, p) => { const y = -1.5 + (h + 1.5) * t; p[0] = px + cos(a) * y * 0.55; p[1] = y; p[2] = pz + sin(a) * y * 0.55; }, rad: (t) => 2.7 * (1 - 0.35 * t), glow: (t) => ss(0.45, 0.05, t) * 0.9 });
        }
    }
}

/* =============================================================== WONDERS */

/** COLD: the first wake anyone ever cast, still standing, still breaking. */
function firstWake(S) {
    S.seat(0, 0, 30);
    wave(S, {
        len: 128, H: 74, back: 30, reach: 46, thick: 15, x0: 14, sweep: 16, nu: 44, nv: 52, drips: 26, sd: 4.4,
        o: { glow: (u, v) => 0.5 + 0.5 * sin(u * 34 + v * 9) > 0.93 ? 0.9 : 0.16 * ss(0.2, 0.7, v) },
    });
    // Solid from the hollow face to the snow of the back, two rows deep: with one
    // row a ride from behind went 19 m into the ice and stuck there, unseen.
    for (let k = -7; k <= 7; k++) { const a = Math.abs(k); S.hull(-30.5 - a * 1.1, k * 8.6, 11, 50, -0.1, 1, 0).hull(-53 + a * a * 0.08, k * 8.6, 12, a > 5 ? 16 : 30); }
    S.seat(-60, 20, 12); wave(S, { len: 70, H: 27, back: 14, reach: 20, thick: 8, x0: -62, nu: 26, nv: 22, sd: 9, drips: 8 });
    for (let k = 0; k < 6; k++) S.hull(-86, -31 + k * 11, 10, 14);
    // the riders who rode it, small, under the lip
    for (let k = 0; k < 5; k++) { const x = 6 + k * 4.4, z = 40 - k * 5; S.seat(x, z, 1).hull(x, z, 1.2, 4).figure(x, z, 5.2, 0.4 - k * 0.1, { y: -0.6, lean: 0.25, mat: 1, gem: 0.9 }); }
}

/** SAND: the Gate, split, half under, its pieces still trying to close. */
function sunderedGate(S) {
    const R = 43, yc = 27, r0 = 6.8;
    const seg = (a0, a1, o = {}) => S.loft({
        nu: 26, nv: Math.max(6, Math.round((a1 - a0) * 15)), shape: SHAPE.box(0.78, 7), amp: 0.5, freq: 0.16, amp2: 0.16, jag: o.jag === undefined ? 2.6 : o.jag, ref: [0, 0, 1], bob: o.bob || 0,
        path: (t, p) => {
            const a = lerp(a0, a1, t), rr = R + (o.out || 0);
            p[0] = sin(a) * rr + (o.x || 0); p[1] = yc + cos(a) * rr + (o.y || 0); p[2] = (o.z || 0) + sin(a) * 1.5;
        },
        rad: (t, th) => { const a = lerp(a0, a1, t) * 9, step = Math.abs((a / PI % 1 + 1) % 1 - 0.5); return r0 * (step > 0.44 ? 0.93 : 1) * (1 + (cos(th * 2) < -0.6 ? 0.04 : 0)); },
        glow: (t, th) => {
            const inner = Math.abs(Math.abs(((th + PI) % TAU) - PI) - PI / 2) < 0.75 ? 1 : 0;
            const a = lerp(a0, a1, t) * 14;
            return inner * ss(0.30, 0.16, Math.abs((a % 1 + 1) % 1 - 0.5)) * 0.8 + (t < 0.04 || t > 0.96 ? 0.9 : 0);
        },
    });
    S.seat(0, 0, 34);
    seg(-2.36, -0.62); seg(0.34, 1.62); seg(1.67, 2.42, { x: 1.6, y: -1 });
    // the missing arc hangs in pieces, slowly turning in its place
    seg(-0.50, -0.26, { bob: 0.55, out: 4, y: 3, jag: 2 }); seg(-0.16, 0.02, { bob: 0.9, out: 9, y: 4, z: -4, jag: 2 }); seg(0.12, 0.24, { bob: 0.7, out: 3, y: 1, z: 3, jag: 1.6 });
    for (let k = 0; k < 11; k++) { const a = -0.8 + k * 0.14, d = 16 + S.r(k) * 24; S.block(sin(a) * d, yc + cos(a) * d + 6, (S.r(k + 4) - 0.5) * 16, 1 + S.r(k + 8) * 1.7, 1.2 + S.r(k + 9), 1.2, S.r(k) * 3, S.r(k + 2), { bob: 0.4 + 0.6 * S.r(k + 5), jag: 0.8, glow: (t) => (t < 0.08 ? 0.9 : 0) }); }
    for (const s of [-1, 1]) for (let k = -2; k <= 2; k++) S.hull(s * (33 + Math.abs(k)), k * 3.4, 5, 30, s * 0.1, 1, 0).hull(s * (43 - Math.abs(k)), k * 3.4, 5, 24);
    // stairs down into what is left of the threshold, and the two wardens of the door
    for (let k = 0; k < 5; k++) S.seat(0, 0, 16).block(0, -0.9 + k * 0.02, 13 + k * 5, 15 - k, 0.7 - k * 0.05, 2.3, 0, 0, { nu: 20, nv: 2 });
    for (const s of [-1, 1]) { const x = s * 27, z = 26; S.seat(x, z, 5).hull(x, z, 6, 24).figure(x, z, s < 0 ? 29 : 24, 0, { y: s < 0 ? -2 : -5, lean: 0.02, mat: 1, staffMat: 2, gem: 0.9 }); }
}

/** ASH: the Furnace. One heart, eight claws of stone round it, split top to foot. */
function brokenFurnace(S) {
    const n = 7;
    S.seat(0, 0, 26);
    for (let k = 0; k < n; k++) {
        const a = (k + 0.5) / n * TAU, H = [92, 70, 84, 58, 96, 38, 78][k], ca = cos(a), sa = sin(a), out = 27;
        S.hull(ca * (out + 2), sa * (out + 2), 10.6, H * 0.7, -ca * 0.1, 1, -sa * 0.1);
        S.loft({
            nu: 20, nv: 30, shape: SHAPE.box(0.72, 4), ref: [-sa, 0, ca], amp: 1.5, freq: 0.12, ridge: 0.6, amp2: 0.45, jag: H < 80 ? 9 : 5,
            path: (t, p) => { const w = out * (1 + 0.42 * sin(t * PI * 0.92)) * (1 - 0.70 * t * t); p[0] = ca * w; p[1] = -5 + (H + 5) * t; p[2] = sa * w; },
            rad: (t) => 9.4 * Math.pow(1 - t, 0.72) + 1.1,
            glow: (t, th, x, y, z) => {
                const inward = -(cos(th) * 0 + sin(th));     // the face to the heart
                const seam = ss(0.16, 0.02, Math.abs(n3(x * 0.09, y * 0.07, z * 0.09)));
                return Math.min(1, ss(0.2, 0.9, Math.abs(inward)) * ss(0.75, 0.1, t) * 0.55 + seam * ss(0.95, 0.1, t));
            },
        });
        // chains that held the bellows
        if (k % 2 === 0) S.seat(ca * 58, sa * 58, 5).arc([ca * out * 1.35, H * 0.52, sa * out * 1.35], [ca * 52, H * 0.10, sa * 52], [ca * 62, 0, sa * 62], 1.0, 1.0, { mat: 2, nu: 8, nv: 26, amp: 0, rad: (t) => 0.75 + 0.55 * Math.abs(sin(t * 44)) }).seat(0, 0, 26);     // the far end lies on its own ground
    }
    // the heart: cracked, and beating
    S.rock(0, 34, 0, 15.5, 1.18, { nu: 26, nv: 20, amp: 2.0, freq: 0.10, ridge: 0.5, amp2: 0.6, bob: 0.25, glow: (t, th, x, y, z) => 0.25 + ss(0.20, 0.0, Math.abs(n3(x * 0.13, y * 0.13, z * 0.13))) });
    for (let k = 0; k < 9; k++) { const a = k * 2.4, d = 16 + S.r(k) * 8; S.rock(cos(a) * d, 22 + S.r(k + 3) * 34, sin(a) * d, 1.6 + S.r(k + 6) * 2.4, 0.9, { bob: 0.4 + 0.6 * S.r(k + 9), glow: () => 0.5 }); }
}

/* ================================================================= table */

const T = (realm, label, build) => ({ realm, label, build });

export const LANDMARK_TYPES = {
    rimeCircle: T("cold", "Rime Circle", rimeCircle),
    frozenCrest: T("cold", "Frozen Crest", frozenCrest),
    glacierGate: T("cold", "Glacier Gate", glacierGate),
    lostKeel: T("cold", "Lost Keel", lostKeel),
    waitingRiders: T("cold", "Waiting Riders", waitingRiders),
    leaningWatch: T("cold", "Leaning Watch", leaningWatch),
    sunkenColonnade: T("sand", "Sunken Colonnade", sunkenColonnade),
    bleachedRibs: T("sand", "Bleached Ribs", bleachedRibs),
    watchSpire: T("sand", "Watch Spire", watchSpire),
    drownedRoofs: T("sand", "Drowned Roofs", drownedRoofs),
    keepersHand: T("sand", "Keeper's Hand", keepersHand),
    hundredSpears: T("sand", "Hundred Spears", hundredSpears),
    basaltColonnade: T("ash", "Basalt Colonnade", basaltColonnade),
    calderaRim: T("ash", "Caldera Rim", calderaRim),
    emberVent: T("ash", "Ember Vent", emberVent),
    coldAnvil: T("ash", "Cold Anvil", coldAnvil),
    smithsChimneys: T("ash", "Smiths' Chimneys", smithsChimneys),
    splitGround: T("ash", "Split Ground", splitGround),
};

export const WONDERS = {
    cold: { key: "firstWake", label: "The First Wake", build: firstWake, radius: 78, height: 74 },
    sand: { key: "sunderedGate", label: "The Sundered Gate", build: sunderedGate, radius: 52, height: 82 },
    ash: { key: "brokenFurnace", label: "The Furnace", build: brokenFurnace, radius: 50, height: 96 },
};
