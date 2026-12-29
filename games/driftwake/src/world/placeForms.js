/**
 * WHAT SHRINES, RELIC BOXES AND GATES ARE MADE OF [M10 PLACE].
 *
 * Each land builds its own thing out of its own stuff, never one shape in three
 * tints: the Cold stands ice on rock under pale metal, the Sand cuts sandstone
 * and hangs brass lamps, the Ash piles basalt round a fire and rings it in iron.
 *
 * Every builder takes a FormSculpt. Frame: metres, y up, local -z is the front.
 */
import { SHAPE } from "./wondersSculpt.js";

const { sin, cos, PI, max, abs, hypot } = Math;
const TAU = PI * 2;

/* ------------------------------------------------------------------ *
 * Small pieces, shared with the strongholds
 * ------------------------------------------------------------------ */

/** A ring of bar: centre, radius, bar thickness; lies level unless `up` (then it stands, facing `yaw`). */
export function hoop(S, x, y, z, R, r, o = {}) {
    const n = o.nv || 18, c = cos(o.yaw || 0), s = sin(o.yaw || 0), up = o.up, tl = o.tilt || 0;
    return S.loft({ nu: o.nu || 5, nv: n, cap: "none", mat: 2, amp: 0, amp2: 0, ref: up ? [-s, 0, c] : [0, 1, 0], ...o,
        path: (t, p) => {
            const a = t * TAU, u = cos(a) * R, v = sin(a) * R;
            if (up) { p[0] = x + u * c; p[1] = y + v; p[2] = z + u * s; } else { p[0] = x + u; p[1] = y + v * sin(tl); p[2] = z + v * cos(tl); }
        }, rad: () => r });
}

/** A chain of real links from a to b, hanging `sag` metres. */
export function chain(S, a, b, sag, o = {}) {
    const len = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) + sag * 0.8, k = o.size || 0.42, n = max(3, Math.round(len / (k * 1.45)));
    const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
    for (let i = 0; i < n; i++) {
        const p = at((i + 0.5) / n), q = at(i / n), w = at((i + 1) / n);
        let tx = w[0] - q[0], ty = w[1] - q[1], tz = w[2] - q[2];
        const l = hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
        // across the pull: level for one link, upright for the next
        const h = hypot(tx, tz) || 1;
        let sx = -tz / h, sy = 0, sz = tx / h;
        if (i & 1) { const ux = sy * tz - sz * ty, uy = sz * tx - sx * tz, uz = sx * ty - sy * tx; sx = ux; sy = uy; sz = uz; }
        S.loft({ nu: 4, nv: 8, cap: "none", mat: 2, amp: 0, amp2: 0, ref: [sy * tz - sz * ty, sz * tx - sx * tz, sx * ty - sy * tx],
            path: (t, c) => { const g = t * TAU, u = cos(g) * k * 0.95, v = sin(g) * k * 0.55; c[0] = p[0] + tx * u + sx * v; c[1] = p[1] + ty * u + sy * v; c[2] = p[2] + tz * u + sz * v; },
            rad: () => k * 0.17 });
    }
    return S;
}

/** Fire in a bowl: three tongues that lick up. */
export function flame(S, x, y, z, k, seed = 0) {
    for (let i = 0; i < 3; i++) {
        const a = i * 2.1 + seed, d = i ? 0.24 * k : 0, h = (i ? 0.75 : 1.25) * k;
        S.loft({ nu: 7, nv: 6, cap: "none", mat: 2, bob: 0.02 + i * 0.012, amp: 0.05 * k, freq: 2.2 / k, cav: 0,
            path: (t, p) => { p[0] = x + cos(a) * d * (1 - t * 0.6) + sin(t * 5 + a) * 0.07 * k; p[1] = y + t * h; p[2] = z + sin(a) * d * (1 - t * 0.6) + cos(t * 4 + a) * 0.07 * k; },
            rad: (t) => max(1e-3, (0.30 - i * 0.03) * k * Math.pow(sin(PI * Math.pow(0.16 + 0.84 * t, 0.62)), 0.9)),
            glow: (t) => 0.95 - 0.4 * t });
    }
    return S;
}

/** An open bowl: up the outside, over the lip, down inside. */
export function bowl(S, x, y, z, R, h, o = {}) {
    return S.loft({ nu: 12, nv: 7, cap: "none", mat: 2, amp: 0, amp2: 0, ref: [1, 0, 0], ...o,
        path: (t, p) => { p[0] = x; p[1] = y + (t < 0.62 ? t / 0.62 * h : h - (t - 0.62) / 0.38 * h * 0.55); p[2] = z; },
        rad: (t) => (t < 0.62 ? R * (0.32 + 0.68 * Math.pow(t / 0.62, 0.6)) : R * 0.9 * max(0.02, 1 - Math.pow((t - 0.62) / 0.38, 1.6))) });
}

/** One six-sided basalt post, broken off at the top. */
export function hex(S, x, z, h, r, o = {}) {
    return S.shaft(x, z, h, r, r * 0.94, { nu: 12, nv: 3, shape: SHAPE.poly(6), amp: 0.03, bevel: 0.03, jag: r * 0.3, y: -1, ...o });
}

/** A blade of ice: six-sided, thick below, a long point. */
export function blade(S, x, z, h, r, lx = 0, lz = 0, o = {}) {
    return S.shaft(x, z, h, r, r, { nu: 12, nv: 7, cap: "none", shape: SHAPE.poly(6), amp: r * 0.10, lx, lz, y: -0.8, mat: 0,
        rad: (t) => max(1e-3, r * (t < 0.72 ? 1 - 0.18 * t : 0.87 * (1 - (t - 0.72) / 0.28))), ...o });
}

/* ------------------------------------------------------------------ *
 * The anchor stones. part 1 the stone, part 2 what wakes above it
 * ------------------------------------------------------------------ */

export const SHRINE = {
    cold(S) {
        S.seat(0, 0, 1.6).part(1);
        for (let k = 0; k < 6; k++) { const a = k * TAU / 6 + 0.3; S.block(cos(a) * 1.05, 0.05 + 0.12 * (k & 1), sin(a) * 1.05, 0.62, 0.42, 0.46, a, -0.16, { mat: 1, nu: 12, nv: 2 }); }
        // the stone: one tall blade, split by the light in it
        blade(S, 0, 0, 4.7, 0.72, 0.02, -0.015, { nu: 18, nv: 12, glow: (t, th) => Math.pow(max(0, 1 - abs(sin(th * 1.5 + t * 1.4)) * 4.5), 1.4) * sin(PI * Math.min(1, t * 1.15)) * 0.85 });
        for (const [a, h, r, l] of [[0.5, 2.9, 0.36, 0.20], [2.3, 2.1, 0.30, 0.30], [3.7, 3.2, 0.34, 0.17], [5.2, 1.7, 0.27, 0.36]]) blade(S, cos(a) * 0.72, sin(a) * 0.72, h, r, cos(a) * l, sin(a) * l);
        hoop(S, 0, 1.25, 0, 0.98, 0.075, { tilt: 0.10 }); hoop(S, 0.02, 2.55, 0, 0.80, 0.055, { tilt: -0.14 });
        for (let k = 0; k < 4; k++) { const a = k * TAU / 4 + 0.8; S.block(cos(a) * 0.98, 1.25, sin(a) * 0.98, 0.08, 0.24, 0.16, a, 0, { mat: 2, nu: 8, nv: 1, amp: 0 }); }
        S.part(2);
        S.rock(0.09, 5.45, -0.07, 0.30, 1.5, { mat: 0, nu: 6, nv: 4, amp: 0, bob: 0.03, glow: () => 0.7 });
        hoop(S, 0.09, 5.45, -0.07, 0.62, 0.035, { bob: 0.03, tilt: 0.5 });
        S.drum(0, 0, 1.45, 4.6, { mat: "ice" });
    },
    sand(S) {
        S.seat(0, 0, 1.9).part(1);
        [[1.62, 0.02], [1.28, 0.30], [0.96, 0.56]].forEach(([h, y], i) => S.block(0, y, 0, h, i ? 0.17 : 0.34, h, 0.02 * i, 0, { mat: 0, nu: 24, nv: 2, amp: 0.03, bevel: 0.07 }));
        // the stele: cut faces, a brass seam with the lamp's light behind it
        S.shaft(0, 0, 4.15, 0.62, 0.44, { y: 0.6, nu: 24, nv: 9, shape: SHAPE.box(1), amp: 0.025, mat: 0, rad: (t) => (0.64 - 0.20 * t) * (abs(t - 0.52) < 0.05 ? 1.10 : 1) });
        for (let k = 0; k < 4; k++) {
            const a = k * PI / 2, c = cos(a), s = sin(a);
            S.block(c * 0.545, 2.05, s * 0.545, 0.05, 0.92, 0.10, a, -0.05, { mat: 2, nu: 8, nv: 3, amp: 0, glow: (t) => 0.9 * sin(PI * t) });
            S.block(c * 0.60, 1.0, s * 0.60, 0.05, 0.10, 0.44, a, 0, { mat: 2, nu: 8, nv: 1, amp: 0 });
            // corner posts with an oil lamp each
            const b = a + PI / 4, x = cos(b) * 1.72, z = sin(b) * 1.72;
            S.shaft(x, z, 0.92, 0.17, 0.12, { y: -0.5, nu: 10, nv: 5, mat: 0, amp: 0.01 });
            bowl(S, x, 0.90, z, 0.24, 0.16); S.rock(x, 1.10, z, 0.10, 1.5, { mat: 2, nu: 6, nv: 4, amp: 0, glow: () => 0.9 });
        }
        S.shaft(0, 0, 4.72, 0.46, 0.02, { y: 4.10, nu: 16, nv: 2, shape: SHAPE.box(1), mat: 2, amp: 0, cap: "none" });
        S.part(2);
        S.rock(0, 5.55, 0, 0.21, 1, { mat: 2, nu: 8, nv: 6, amp: 0, bob: 0.02, glow: () => 1 });
        hoop(S, 0, 5.55, 0, 0.66, 0.035, { up: 1, bob: 0.02 }); hoop(S, 0, 5.55, 0, 0.66, 0.035, { up: 1, yaw: PI / 2, bob: 0.02 }); hoop(S, 0, 5.55, 0, 0.76, 0.05, { tilt: 0.42, bob: 0.02 });
        S.slab(0, 0, 1.62, 1.62, 0, 4.4, { mat: "stone" });
        for (let k = 0; k < 4; k++) { const b = k * PI / 2 + PI / 4; S.drum(cos(b) * 1.72, sin(b) * 1.72, 0.22, 1.1, { mat: "stone" }); }
    },
    ash(S) {
        S.seat(0, 0, 1.7).part(1);
        // the fire, and the posts that stand round it with gaps to see it through
        S.shaft(0, 0, 3.0, 0.52, 0.34, { y: -0.5, nu: 12, nv: 6, mat: 0, amp: 0.10, glow: (t) => 0.95 - 0.35 * t });
        for (let k = 0; k < 7; k++) { const a = k * TAU / 7; hex(S, cos(a) * 0.72, sin(a) * 0.72, 2.5 + 1.9 * S.r(k + 3) * (k & 1 ? 0.5 : 1), 0.30, { lx: cos(a) * -0.035, lz: sin(a) * -0.035 }); }
        for (let k = 0; k < 9; k++) { const a = k * TAU / 9 + 0.2; hex(S, cos(a) * 1.28, sin(a) * 1.28, 0.45 + 1.0 * S.r(k + 20), 0.29); }
        hoop(S, 0, 1.75, 0, 1.13, 0.085, { nu: 4 }); hoop(S, 0, 2.55, 0, 1.06, 0.065, { nu: 4, tilt: 0.05 });
        for (let k = 0; k < 7; k++) { const a = k * TAU / 7; S.block(cos(a) * 1.10, 2.12, sin(a) * 1.10, 0.05, 0.46, 0.07, a, 0, { mat: 2, nu: 8, nv: 1, amp: 0 }); }
        S.part(2);
        bowl(S, 0, 4.55, 0, 0.62, 0.36, { nu: 8 }); flame(S, 0, 4.72, 0, 0.85);
        for (let k = 0; k < 4; k++) { const a = k * PI / 2 + 0.4; S.arc([cos(a) * 0.6, 4.86, sin(a) * 0.6], [cos(a) * 0.95, 5.3, sin(a) * 0.95], [cos(a) * 0.55, 5.75, sin(a) * 0.55], 0.055, 0.015, { mat: 2, nu: 5, nv: 5, amp: 0 }); }
        S.drum(0, 0, 1.55, 4.3, { mat: "stone" });
    },
};

/* ------------------------------------------------------------------ *
 * What a landmark hides: a jar with a page in it, or a chest.
 * part 1 the lid (hinged at the back), part 16 the rest
 * ------------------------------------------------------------------ */

function jar(S, k, o) {
    // a lathe: foot, belly, shoulder, neck
    const R = [[0, 0.30], [0.10, 0.27], [0.42, 0.50], [0.62, 0.46], [0.80, 0.24], [0.92, 0.23], [1, 0.31]];
    const rad = (t) => { let i = 0; while (i < R.length - 2 && t > R[i + 1][0]) i++; const u = (t - R[i][0]) / (R[i + 1][0] - R[i][0]), e = u * u * (3 - 2 * u); return (R[i][1] + (R[i + 1][1] - R[i][1]) * e) * k; };
    S.loft({ nu: 16, nv: 14, mat: o.mat, amp: 0.008, ref: [1, 0, 0], path: (t, p) => { p[0] = 0; p[1] = -0.06 + t * 1.12 * k; p[2] = 0; }, rad, glow: o.glow });
    hoop(S, 0, 0.90 * k, 0, 0.25 * k, 0.03 * k, { nv: 12 }); hoop(S, 0, 0.46 * k, 0, 0.51 * k, 0.025 * k, { nv: 16 });
    for (const s of [-1, 1]) S.arc([s * 0.24 * k, 0.98 * k, 0], [s * 0.66 * k, 0.98 * k, 0], [s * 0.46 * k, 0.62 * k, 0], 0.035 * k, 0.035 * k, { mat: o.mat2, nu: 5, nv: 7, amp: 0 });
}

function chest(S, k, o) {
    const w = 0.62 * k, d = 0.40 * k, h = 0.34 * k;
    S.part(16);
    S.block(0, h, 0, w, h, d, 0, 0, { mat: o.mat, nu: 20, nv: 3, amp: 0.012, bevel: 0.05 });
    S.block(0, h * 2 - 0.02, 0, w * 0.88, 0.03, d * 0.84, 0, 0, { mat: 2, nu: 16, nv: 1, amp: 0, glow: () => 1 });
    for (const x of [-0.42, 0.42]) S.block(x * k, h, 0, 0.055 * k, h * 1.03, d * 1.05, 0, 0, { mat: 2, nu: 12, nv: 1, amp: 0 });
    for (const x of [-1, 1]) for (const z of [-1, 1]) S.block(x * w * 0.96, 0.05 * k, z * d * 0.94, 0.09 * k, 0.13 * k, 0.09 * k, 0, 0, { mat: 2, nu: 8, nv: 1, amp: 0 });
    S.part(1, 0, h * 2 + 0.02, d);
    // the lid: a barrel top
    const lid = (x, r, len, mat, nu) => S.loft({ nu, nv: 3, mat, amp: 0.008, ref: [0, 1, 0], path: (t, p) => { p[0] = x + (t - 0.5) * len; p[1] = h * 2 + 0.03; p[2] = 0; },
        rad: (t, th) => (cos(th) >= 0 ? r / hypot(cos(th) / 0.72, sin(th)) : Math.min(r / hypot(cos(th) / 0.72, sin(th)), 0.03 / max(1e-3, -cos(th)))) });
    lid(0, d * 1.03, w * 2.02, o.mat, 18);
    for (const x of [-0.42, 0, 0.42]) lid(x * k, d * 1.09, 0.11 * k, 2, 18);
    S.block(0, h * 1.95, -d * 1.07, 0.10 * k, 0.14 * k, 0.04 * k, 0, 0, { mat: 2, nu: 10, nv: 1, amp: 0 });
}

/** kind 0 a page, 1 a relic, 2 the great one; k its size */
export const CACHE = {
    cold(S, kind, k) {
        S.seat(0, 0, 0.5).part(16);
        if (kind === 0) {
            // a stone cist with the page under a sheet of clear ice
            for (let i = 0; i < 4; i++) { const a = i * PI / 2; S.block(cos(a) * 0.42, 0.30, sin(a) * 0.42, 0.09, 0.42, 0.44, a, 0.05, { mat: 1, nu: 12, nv: 2, amp: 0.03 }); }
            S.block(0, 0.46, 0, 0.34, 0.05, 0.34, 0, 0, { mat: 2, nu: 10, nv: 1, amp: 0, glow: () => 1 });
            blade(S, 0.62, 0.22, 1.25, 0.16, 0.12, 0.05); blade(S, -0.55, 0.36, 0.85, 0.13, -0.18, 0.10);
            S.part(1, 0, 0.72, 0.5).block(0, 0.76, 0, 0.56, 0.07, 0.56, 0.12, 0, { mat: 0, nu: 14, nv: 1, amp: 0.02 });
            S.drum(0.05, 0.05, 0.62, 0.9, { mat: "stone" });
            return;
        }
        chest(S, k, { mat: 3 });
        S.part(16);
        for (const [x, z, h, r, lx, lz] of [[-0.74, 0.30, 1.35, 0.17, -0.16, 0.05], [0.78, 0.36, 1.05, 0.15, 0.2, 0.08], [-0.9, -0.12, 0.6, 0.12, -0.32, -0.1], [0.15, 0.62, 1.7, 0.19, 0.03, 0.16]]) blade(S, x * k, z * k, h * k, r * k, lx, lz);
        S.slab(0, 0.05 * k, 0.72 * k, 0.5 * k, 0, 1.0 * k, { mat: "wood" });
    },
    sand(S, kind, k) {
        S.seat(0, 0, 0.5).part(16);
        if (kind === 0) {
            jar(S, 1.05, { mat: 1, mat2: 2 });
            // its broken sisters, and the light in the neck
            S.rock(0, 1.02, 0, 0.17, 0.4, { mat: 2, nu: 8, nv: 4, amp: 0, glow: () => 1 });
            S.loft({ nu: 12, nv: 5, cap: "none", mat: 1, amp: 0.03, jag: 0.2, ref: [0, 1, 0], path: (t, p) => { p[0] = 0.62 + t * 0.5; p[1] = 0.16; p[2] = -0.36 - t * 0.2; }, rad: (t) => 0.16 + 0.16 * sin(t * 2.4) });
            S.part(1, 0, 1.12, 0.26).block(0, 1.17, 0, 0.27, 0.07, 0.27, 0.3, 0, { mat: 2, nu: 10, nv: 1, amp: 0 }).rock(0, 1.29, 0, 0.08, 1, { mat: 2, nu: 7, nv: 4, amp: 0 });
            S.drum(0, 0, 0.52, 1.25, { mat: "stone" });
            return;
        }
        chest(S, k, { mat: 0 });
        S.part(16);
        // a step to stand on and two scarab posts
        S.block(0, -0.02, 0, 0.92 * k, 0.10, 0.70 * k, 0, 0, { mat: 1, nu: 20, nv: 1, amp: 0.02 });
        for (const s of [-1, 1]) { S.shaft(s * 0.98 * k, 0.42 * k, 1.05 * k, 0.12 * k, 0.09 * k, { y: -0.4, nu: 10, nv: 4, mat: 0, amp: 0.01 }); bowl(S, s * 0.98 * k, 1.03 * k, 0.42 * k, 0.17 * k, 0.11 * k); S.rock(s * 0.98 * k, 1.17 * k, 0.42 * k, 0.07 * k, 1.5, { mat: 2, nu: 6, nv: 4, amp: 0, glow: () => 0.95 }); }
        S.slab(0, 0, 0.70 * k, 0.46 * k, 0, 0.95 * k, { mat: "stone" });
        for (const s of [-1, 1]) S.drum(s * 0.98 * k, 0.42 * k, 0.15 * k, 1.2 * k, { mat: "stone" });
    },
    ash(S, kind, k) {
        S.seat(0, 0, 0.5).part(16);
        if (kind === 0) {
            // an iron urn sunk in cinders
            jar(S, 0.98, { mat: 2, mat2: 2 });
            S.rock(0, 0.96, 0, 0.16, 0.5, { mat: 0, nu: 8, nv: 4, amp: 0.02, glow: () => 1 });
            for (let i = 0; i < 5; i++) { const a = i * 1.27 + 0.4; hex(S, cos(a) * 0.62, sin(a) * 0.62, 0.18 + 0.3 * S.r(i), 0.17); }
            S.part(1, 0, 1.05, 0.25).loft({ nu: 12, nv: 4, mat: 2, amp: 0, ref: [1, 0, 0], path: (t, p) => { p[0] = 0; p[1] = 1.05 + t * 0.26; p[2] = 0; }, rad: (t) => 0.30 * (1 - 0.8 * t * t) });
            S.drum(0, 0, 0.62, 1.2, { mat: "metal" });
            return;
        }
        chest(S, k, { mat: 2 });
        S.part(16);
        for (let i = 0; i < 9; i++) { const a = i * TAU / 9 + 0.2; if (abs(sin(a) + 1) < 0.25) continue; hex(S, cos(a) * 0.98 * k, sin(a) * 0.74 * k, (0.12 + 0.55 * S.r(i + 2)) * k, 0.19 * k); }
        chain(S, [-0.75 * k, 0.75 * k, -0.42 * k], [0.75 * k, 0.12 * k, -0.52 * k], 0.12, { size: 0.12 * k });
        S.slab(0, 0.06 * k, 0.98 * k, 0.62 * k, 0, 0.95 * k, { mat: "metal" });
    },
};

/* ------------------------------------------------------------------ *
 * The gate between lands. part 1 the left post, 2 the right, 3 what joins them
 * ------------------------------------------------------------------ */

/** Half the doorway, and the middle of the sheet over the ground. */
export const GATE = { HALF: 2.55, MID: 2.95 };

export const PORTAL = {
    cold(S) {
        for (const s of [-1, 1]) {
            S.seat(s * 2.9, 0, 1.0).part(s < 0 ? 1 : 2);
            for (let i = 0; i < 4; i++) S.rock(s * (2.7 + 0.5 * (i & 1)), 0.1, (i - 1.5) * 0.55, 0.62, 0.8, { mat: 1, nu: 9, nv: 5 });
            // two tusks of ice that lean in and nearly touch
            S.arc([s * 2.95, -0.6, 0], [s * 3.7, 4.2, 0], [s * 0.35, 6.9, 0], 0.78, 0.05, { mat: 0, nu: 12, nv: 16, shape: SHAPE.poly(6), amp: 0.06, cap: "none", glow: (t, th) => Math.pow(max(0, 1 - abs(sin(th * 1.5)) * 5), 1.5) * 0.6 });
            blade(S, s * 3.5, 0.35, 3.4, 0.38, s * 0.14, 0.05); blade(S, s * 3.35, -0.45, 2.3, 0.32, s * 0.24, -0.08); blade(S, s * 2.55, 0.62, 1.3, 0.24, 0, 0.2);
            hoop(S, s * 3.17, 1.5, 0, 0.90, 0.08, { tilt: 0.1 }); hoop(S, s * 3.18, 2.7, 0, 0.84, 0.06, { tilt: -0.1 });
            S.drum(s * 3.05, 0, 0.92, 5.2, { mat: "ice" });
        }
        S.seat(0, 0, 1).part(3);
        S.rock(0, 7.3, 0, 0.42, 1.5, { mat: 0, nu: 6, nv: 4, amp: 0, bob: 0.02, glow: () => 0.8 }); hoop(S, 0, 7.3, 0, 0.85, 0.05, { up: 1, bob: 0.02 });
    },
    sand(S) {
        for (const s of [-1, 1]) {
            S.seat(s * 3, 0, 1.1).part(s < 0 ? 1 : 2);
            S.block(s * 3, 0.1, 0, 1.0, 0.5, 1.15, 0, 0, { mat: 0, nu: 20, nv: 2, amp: 0.04 });
            for (let j = 0; j < 4; j++) S.block(s * (3 + 0.03 * (j & 1)), 1.15 + j * 1.12, 0, 0.72 - 0.05 * j, 0.55, 0.88 - 0.05 * j, 0, 0, { mat: j === 1 ? 1 : 0, nu: 20, nv: 2, amp: 0.03, bevel: 0.07 });
            S.block(s * 3, 5.25, 0, 0.86, 0.16, 1.0, 0, 0, { mat: 2, nu: 16, nv: 1, amp: 0 });
            S.block(s * 2.40, 2.6, 0, 0.05, 1.5, 0.16, 0, 0, { mat: 2, nu: 8, nv: 3, amp: 0, glow: (t) => 0.8 * sin(PI * t) });
            S.slab(s * 3, 0, 0.95, 1.1, 0, 5.4, { mat: "stone" });
        }
        S.seat(0, 0, 1).part(3);
        S.block(0, 5.85, 0, 4.1, 0.46, 0.95, 0, 0, { mat: 0, nu: 28, nv: 2, amp: 0.05 }).block(0, 6.55, 0, 3.1, 0.30, 0.78, 0, 0, { mat: 1, nu: 24, nv: 1, amp: 0.04 }).block(0, 7.0, 0, 1.9, 0.24, 0.62, 0, 0, { mat: 0, nu: 20, nv: 1, amp: 0.04 });
        hoop(S, 0, 8.05, 0, 0.85, 0.09, { up: 1, nv: 22 }); S.rock(0, 8.05, 0, 0.34, 1, { mat: 2, nu: 9, nv: 6, amp: 0, glow: () => 1 });
        for (const s of [-1, 1]) { S.shaft(s * 1.55, -1.02, 5.5, 0.02, 0.02, { y: 4.6, nu: 4, nv: 1, mat: 2, amp: 0 }); bowl(S, s * 1.55, 4.3, -1.02, 0.24, 0.2); S.rock(s * 1.55, 4.52, -1.02, 0.12, 1.5, { mat: 2, nu: 6, nv: 4, amp: 0, glow: () => 1 }); }
    },
    ash(S) {
        for (const s of [-1, 1]) {
            S.seat(s * 3.2, 0, 1.2).part(s < 0 ? 1 : 2);
            for (let k = 0; k < 9; k++) { const a = k * 2.4, d = 0.24 + 0.27 * Math.sqrt(k); hex(S, s * (3.2 + cos(a) * d), sin(a) * d, 5.6 - 0.62 * k + S.r(k) * 0.7, 0.36, { lx: -s * 0.02 }); }
            S.shaft(s * 3.1, 0, 3.4, 0.55, 0.4, { y: -0.4, nu: 9, nv: 5, mat: 0, amp: 0.1, glow: (t) => 0.9 - 0.5 * t });
            hoop(S, s * 3.2, 2.1, 0, 1.25, 0.09, { nu: 4 });
            S.drum(s * 3.2, 0, 1.12, 5.6, { mat: "stone" });
            // the ring's own sides, down where a rider is
            S.drum(s * 2.15, 0, 0.36, 2.9, { mat: "metal" }).drum(s * 1.72, 0, 0.24, 1.35, { mat: "metal" });
        }
        S.seat(0, 0, 1).part(3);
        // a forged ring, toothed, held by chains
        hoop(S, 0, 2.95, 0, 2.62, 0.20, { up: 1, nu: 6, nv: 34, glow: (t) => 0.55 * Math.pow(max(0, sin(t * TAU * 6)), 6) });
        for (let k = 0; k < 14; k++) { const a = k * TAU / 14 + 0.1; S.arc([cos(a) * 2.7, 2.95 + sin(a) * 2.7, 0], [cos(a) * 2.95, 2.95 + sin(a) * 2.95, 0], [cos(a + 0.1) * 3.3, 2.95 + sin(a + 0.1) * 3.3, 0], 0.15, 0.02, { mat: 2, nu: 5, nv: 3, amp: 0 }); }
        for (const s of [-1, 1]) chain(S, [s * 1.9, 5.0, 0], [s * 3.1, 5.4, 0], 0.15, { size: 0.24 });
    },
};
