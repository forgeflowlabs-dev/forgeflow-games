/**
 * THE GROUND BETWEEN [LANE LOOK]: what a rider passes on the way to somewhere.
 *
 *   Cold  pressure ridges, ice blades, sled wrecks to the ribs in snow, route flags.
 *   Sand  broken walls and drums, bones, sand fused to glass, spears with their cloth.
 *   Ash   basalt columns, vents, buckled crust with the heat still in it, dead trees.
 *
 * Eight forms a realm, three sculpts of each, set out on a jittered grid. The
 * realm is zoned by slow noise, so a stretch of country keeps to two or three
 * kinds and has a character of its own. Same kit, material and look as the
 * landmarks (wondersSculpt.js, landmark.glsl.js), so it costs no new shader.
 *
 * KEEPS CLEAR of shrines, landmarks, caches, trial courses, glide lines and
 * bounties. An arena sinks what stands in it. Anything tall enough to hit must be
 * in plain view from 22 m on five sides of six, or a low form stands there instead.
 * What is over a metre is solid (solids.js, from the sculpture itself); what is
 * lower is loose and flies off the board; poles and spears go down.
 *
 * One vertex buffer in 155 m squares; a square is drawn when it is in range and
 * in view, and squares that lie next to each other in the buffer share one draw.
 * Nothing allocates after `build`.
 */
import * as THREE from "three";
import { S } from "../core/settings.js";
import { rngNext, rngSeed } from "../core/rng.js";
import { Sculpt, SHAPE, n3 } from "./wondersSculpt.js";
import { landmarkDepthVertex, landmarkPrepassVertex, landmarkPrepassFragment } from "../shaders/landmark.glsl.js";
import { REALM_ORDER, realmToken } from "./realms.js";
import { REC, solidsOf, standSolids } from "./solidForms.js";

const sin = Math.sin, cos = Math.cos, TAU = Math.PI * 2;
const len2 = (x, z) => Math.sqrt(x * x + z * z);

const CELL = 44, EDGE = 545, SQ = 155, NSQ = 8;
const MAX_V = 60000, MAX_I = 320000, MAX_SOLID = 4096;
const VARIANTS = 3;
/** How far down an arena takes what stood in it. */
const SINK_M = 9;
/** How far a square is drawn, by preset. The haze has it by then. */
const RANGE = { performance: 260, balanced: 330, high: 430, ultra: 560 };
const SHADOW_R = 62;
/** Stones too low to stop a board are loose: it knocks them off their seats. */
const LOOSE_TOP = 0.16, LOOSE_V = 2.5, LOOSE_N = 12, LOOSE_G = 15;
/** A piece of a loose form this tall stands firm; a pole this tall goes over. */
const FIRM_M = 1.05, POLE_M = 1.6;

/* ---------------------------------------------------------------- forms */

/** The kit, with a cheap dressed block for things seen in passing. */
class Kit extends Sculpt {
    brick(x, y, z, hx, hy, hz, yaw = 0, lean = 0, o = {}) {
        return this.block(x, y, z, hx, hy, hz, yaw, lean, { cap: "top", ...o });
    }
}

export const FORMS = {
    cold: [
        { id: "ridge", soft: true, loose: true, pad: 12, build(S0) {
            // plates of old ice forced up along a line
            const n = 6;
            for (let k = 0; k < n; k++) {
                const z = (k - (n - 1) / 2) * 3.1, h = 0.9 + 1.5 * S0.r(k) * sin((k + 0.6) / n * Math.PI);
                const yaw = (S0.r(k + 9) - 0.5) * 0.7, x = (S0.r(k + 19) - 0.5) * 1.6;
                S0.seat(x, z, 1.4).brick(x, h * 0.35, z, 0.36, h, 1.7 + S0.r(k + 5) * 0.7, yaw, 0.55 + S0.r(k + 3) * 0.45, { nu: 10, nv: 1, amp: 0.14, freq: 0.7, taper: 0.5 });
                if (h > 1.25) S0.hull(x, z, 1.0, h * 1.35);
                S0.brick(x + 0.9, 0.12, z + 0.5, 0.7, 0.4, 0.9, yaw + 0.8, 0.3, { nu: 10, nv: 1, amp: 0.1 });
            }
        } },
        { id: "ridgeLong", soft: true, loose: true, pad: 17, build(S0) {
            for (let k = 0; k < 9; k++) {
                const z = (k - 4) * 3.4, h = 0.7 + 1.3 * S0.r(k), x = sin(k * 0.7 + S0.r(1) * 6) * 1.5;
                S0.seat(x, z, 1.4).brick(x, h * 0.3, z, 0.32, h, 1.9, (S0.r(k + 9) - 0.5) * 0.6, (k % 3 ? 0.7 : -0.6) + S0.r(k + 3) * 0.3, { nu: 10, nv: 1, amp: 0.14, freq: 0.7, taper: 0.5 });
                if (h > 1.3) S0.hull(x, z, 1.0, h * 1.3);
            }
        } },
        { id: "blades", h: 5, pad: 7, build(S0) {
            for (let k = 0; k < 4; k++) {
                const a = k * 1.9 + S0.r(k) * 0.8, d = k ? 1.1 + S0.r(k + 4) * 1.3 : 0, x = cos(a) * d, z = sin(a) * d;
                const h = (k ? 1.6 + 2.2 * S0.r(k + 7) : 4.4 + S0.r(8) * 1.4), r = 0.42 + h * 0.10;
                S0.seat(x, z, r * 1.4);
                if (!k) S0.hull(x, z, 1.5, h);
                S0.shaft(x, z, h, r, 0.05, { nu: 7, nv: 4, cap: "none", y: -1.4, lx: 0.22 + S0.r(k + 2) * 0.12, shape: SHAPE.poly(5), amp: r * 0.16,
                    rad: (t) => r * (Math.pow(1 - t, 0.7) + 0.04) * (1.15 - 0.15 * t) });
            }
            S0.seat(1.7, -1, 0.8).rock(1.7, 0.1, -1, 0.7, 0.6, { nu: 7, nv: 5 });
        } },
        { id: "wreck", h: 3.4, pad: 9, build(S0) {
            // a sled that did not arrive: keel, ribs, one plank wall, a mast stub
            S0.seat(0, 0, 3).arc([0, -0.2, 5.6], [0, 0.2, 0], [0, 2.9, -6.4], 0.26, 0.14, { mat: 3, nu: 6, nv: 7, cap: "top", shape: SHAPE.box(1.5, 5) });
            for (let k = 0; k < 6; k++) {
                const z = 4.2 - k * 1.7, w = 1.9 - Math.abs(k - 2.5) * 0.16, H = 2.2 + S0.r(k) * 0.9;
                for (const s of [-1, 1]) {
                    if (S0.r(k * 3 + s + 5) < 0.22) continue;
                    const cut = s > 0 ? 0.72 : 1;
                    S0.arc([0, 0.1, z], [s * w * 1.25, 0.15, z], [s * w * (0.7 + 0.3 * cut), H * cut, z + 0.2], 0.15, 0.07, { mat: 3, nu: 4, nv: 5, cap: "none", amp: 0.02 });
                }
            }
            S0.hull(0, 2, 1.7, 2.4).hull(0, -2, 1.7, 2.4);
            S0.brick(-1.75, 1.0, 1.2, 0.07, 0.62, 2.7, 0, -0.25, { mat: 3, nu: 10, nv: 1, amp: 0.05 });
            S0.shaft(0.1, -0.6, 3.6 + S0.r(4), 0.16, 0.09, { mat: 3, nu: 6, nv: 4, lx: 0.24, lz: -0.1, jag: 0.4, y: -0.5 });
        } },
        { id: "flags", soft: true, poles: true, loose: true, pad: 9, build: (S0) => poles(S0, 4, 3, 0.10) },
        { id: "flagLone", soft: true, poles: true, loose: true, pad: 5, build: (S0) => poles(S0, 1, 3.6, 0.10) },
        { id: "erratic", h: 2.6, pad: 6, build(S0) {
            S0.seat(0, 0, 1.6).hull(0, 0, 1.7, 2.4).rock(0, 0.75, 0, 1.75, 0.95, { mat: 1, nu: 12, nv: 8 });
            S0.seat(2.3, 0.9, 0.7).rock(2.3, 0.2, 0.9, 0.7, 0.8, { mat: 1, nu: 8, nv: 5 });
            S0.seat(-1.4, 2.1, 0.5).rock(-1.4, 0.1, 2.1, 0.5, 0.8, { mat: 1, nu: 7, nv: 5 });
        } },
        { id: "brash", soft: true, loose: true, pad: 7, build(S0) {
            for (let k = 0; k < 8; k++) {
                const a = k * 2.4, d = 0.8 + Math.sqrt(k) * 1.5, x = cos(a) * d, z = sin(a) * d, r = 0.35 + S0.r(k) * 0.5;
                S0.seat(x, z, 0.6).brick(x, r * 0.3, z, r, r * 0.55, r * 1.2, S0.r(k + 9) * 3, (S0.r(k + 4) - 0.5) * 0.9, { nu: 8, nv: 1, amp: 0.08 });
            }
        } },
    ],
    sand: [
        { id: "wall", h: 3, pad: 10, build(S0) {
            for (let k = 0; k < 6; k++) {
                const z = (k - 2.5) * 2.1, rows = [2, 3, 3, 1, 2, 1][(k + (S0.r(1) * 3 | 0)) % 6];
                S0.seat(0, z, 1.1);
                for (let j = 0; j < rows; j++) S0.brick((S0.r(k * 7 + j) - 0.5) * 0.16, 0.28 + j * 1.0, z + (j & 1 ? 0.4 : 0), 0.52, 0.5, 1.02, 0, (S0.r(k * 5 + j) - 0.5) * 0.06, { nu: 10, nv: 1, amp: 0.07, bevel: 0.08 });
                if (rows > 1) S0.hull(0, z, 1.0, rows);
            }
            S0.seat(1.8, -1, 0.8).brick(1.8, 0.2, -1, 0.55, 0.4, 0.95, 0.7, 0.4, { nu: 10, nv: 1, amp: 0.07 });
        } },
        { id: "drum", h: 4, pad: 8, build(S0) {
            const f = SHAPE.flute(9, 0.10);
            S0.seat(0, 0, 1.1).hull(0, 0, 1.0, 4).brick(0, 0.1, 0, 1.15, 0.35, 1.15, 0, 0.03, { nu: 10, nv: 1, mat: 1 });
            S0.shaft(0, 0, 3.4 + S0.r(2) * 1.6, 0.78, 0.68, { nu: 18, nv: 3, y: 0.3, shape: f, jag: 0.6, lx: 0.05, amp: 0.06 });
            for (let k = 0; k < 3; k++) {
                const x = 2.6 + k * 1.9, z = 0.6 - k * 0.8 + S0.r(k) * 0.8, a = 0.4 + S0.r(k + 5);
                S0.seat(x, z, 0.8).loft({ nu: 14, nv: 2, shape: f, amp: 0.05, rad: () => 0.72, ref: [0, 1, 0],
                    path: (t, p) => { p[0] = x + cos(a) * (t - 0.5) * 1.5; p[1] = 0.38; p[2] = z + sin(a) * (t - 0.5) * 1.5; } });
            }
        } },
        { id: "bones", h: 3, pad: 9, build(S0) {
            // something that swam the dunes
            S0.seat(0, 0, 3).arc([0, 0.9, 6.5], [0, 1.9, 0], [0, 0.1, -7.5], 0.30, 0.12, { nu: 6, nv: 12, amp: 0.08, rad: (t) => 0.30 * (1 + 0.35 * Math.abs(sin(t * 40))) * (1 - 0.6 * t) });
            for (let k = 0; k < 7; k++) {
                const z = 4.4 - k * 1.35, w = 2.1 - Math.abs(k - 2.3) * 0.24, y = 1.35 - Math.abs(k - 3) * 0.08;
                for (const s of [-1, 1]) {
                    if (S0.r(k * 3 + s + 4) < 0.15) continue;
                    S0.arc([0, y, z], [s * w * 1.35, y + 1.0, z + 0.3], [s * w, -0.5, z + 0.7], 0.15, 0.06, { nu: 4, nv: 6, cap: "none", amp: 0.02 });
                }
            }
            S0.hull(0, 3, 1.7, 2.2).hull(0, -0.5, 1.7, 2.2);
            S0.seat(0, 8, 0.8).rock(0, 0.55, 8.1, 0.95, 0.72, { nu: 10, nv: 7 }).arc([0.35, 0.6, 8.6], [0.9, 0.5, 9.8], [0.3, 0.1, 10.8], 0.22, 0.04, { nu: 5, nv: 6 });
        } },
        { id: "glass", h: 3.4, pad: 6, build(S0) {
            // where lightning went into the sand
            const g = (t) => 0.10 + 0.5 * Math.pow(t, 3);
            for (let k = 0; k < 5; k++) {
                const a = k * 1.35 + S0.r(k), d = k ? 0.9 : 0, x = cos(a) * d, z = sin(a) * d, h = k ? 1.2 + S0.r(k + 3) * 1.3 : 3.1 + S0.r(9) * 0.9;
                S0.seat(x, z, 0.5);
                if (!k) S0.hull(0, 0, 0.9, h);
                S0.arc([x, -0.4, z], [x + cos(a) * 0.5, h * 0.5, z + sin(a) * 0.5], [x + cos(a) * 1.0, h, z + sin(a + 1) * 0.8], 0.30, 0.03, { mat: 1, nu: 5, nv: 6, cap: "none", amp: 0.07, freq: 1.7, glow: g });
            }
            for (let k = 0; k < 3; k++) { const a = k * 2.1 + 0.6, x = cos(a) * 1.7, z = sin(a) * 1.7; S0.seat(x, z, 0.6).rock(x, 0.02, z, 0.55 + S0.r(k + 12) * 0.3, 0.5, { mat: 1, nu: 8, nv: 4, glow: () => 0.06 }); }
        } },
        { id: "spears", soft: true, poles: true, loose: true, pad: 7, build: (S0) => poles(S0, 5, 3.4, 0.06, true) },
        { id: "flagLone", soft: true, poles: true, loose: true, pad: 5, build: (S0) => poles(S0, 1, 4, 0.08, true) },
        { id: "slabs", soft: true, pad: 9, build(S0) {
            for (let k = 0; k < 7; k++) {
                const z = (k - 3) * 1.9, x = sin(k * 0.8) * 0.7;
                S0.seat(x, z, 0.9).brick(x, 0.03, z, 1.3, 0.16, 0.8, (S0.r(k) - 0.5) * 0.4, (S0.r(k + 4) - 0.5) * 0.24, { nu: 10, nv: 1, amp: 0.05 });
            }
        } },
        { id: "yardang", h: 2.4, pad: 9, build(S0) {
            // a wind-cut back of rock, long down the wind
            S0.seat(0, 0, 2).hull(0, 1.8, 1.5, 2).hull(0, -0.6, 1.6, 2).loft({ nu: 10, nv: 10, cap: "none", amp: 0.35, freq: 0.5, ridge: 0.3, stretch: 3, ref: [1, 0, 0], shape: SHAPE.oval(1.1), mat: 1,
                path: (t, p) => { p[0] = 0; p[1] = 0.5 - t * 0.7; p[2] = 4.2 - t * 9.5; }, rad: (t) => 1.75 * Math.pow(Math.max(1e-4, sin(Math.min(1, t + 0.02) * Math.PI)), 0.6) * (1.1 - 0.6 * t) });
        } },
    ],
    ash: [
        { id: "columns", h: 6, pad: 8, build(S0) {
            // basalt: six-sided, packed, broken off at different heights
            let k = 0;
            for (let j = -1; j <= 1; j++) for (let i = -2; i <= 2; i++) {
                const x = i * 1.02 + (j & 1) * 0.51, z = j * 0.89;
                const h = 5.4 * Math.exp(-(x * x * 0.22 + z * z * 0.3)) + S0.r(++k) * 1.5 - 0.3;
                if (h < 0.3) continue;
                S0.seat(x, z, 0.7).shaft(x, z, h, 0.60, 0.575, { nu: 6, nv: 1, cap: "top", y: -1.2, shape: SHAPE.poly(6), ref: [1, 0, 0], amp: 0.012, bevel: 0.03, lx: 0.06, lz: 0.03 });
            }
            S0.seat(0, 0, 1).hull(0, 0, 2.1, 4);
        } },
        { id: "rib", h: 4, pad: 11, build(S0) {
            // a dyke of the same stone, standing out of the ash like a spine
            for (let k = 0; k < 9; k++) {
                const z = (k - 4) * 1.35, h = 0.8 + 3.2 * sin((k + 0.7) / 9.4 * Math.PI) * (0.65 + 0.5 * S0.r(k)), x = sin(k * 0.6) * 0.6;
                S0.seat(x, z, 0.8).shaft(x, z, h, 0.72, 0.62, { nu: 6, nv: 1, cap: "top", y: -1.2, shape: SHAPE.poly(6), amp: 0.03, bevel: 0.04, lx: 0.16 });
                if (h > 1.7) S0.hull(x, z, 1.0, h);
            }
        } },
        { id: "vent", h: 1.9, pad: 7, build(S0) {
            // built up from its own spatter, still open
            S0.seat(0, 0, 1.7).hull(0, 0, 1.6, 1.8);
            S0.loft({ nu: 12, nv: 10, cap: "none", amp: 0.22, freq: 0.9, ridge: 0.3, mat: 1,
                path: (t, p) => { p[0] = 0; p[2] = 0; p[1] = t < 0.62 ? -0.5 + t / 0.62 * 2.4 : 1.9 - (t - 0.62) / 0.38 * 1.7; },
                rad: (t) => (t < 0.62 ? 2.5 - 1.75 * Math.pow(t / 0.62, 0.7) : 0.62 - 0.5 * (t - 0.62)),
                glow: (t) => (t > 0.62 ? Math.min(1, (t - 0.62) * 6) : t > 0.55 ? 0.25 : 0) });
            for (let k = 0; k < 4; k++) { const a = k * 1.7 + S0.r(k), x = cos(a) * 2.9, z = sin(a) * 2.9; S0.seat(x, z, 0.4).rock(x, 0.1, z, 0.3 + S0.r(k + 4) * 0.3, 0.7, { mat: 1, nu: 6, nv: 4, glow: () => (k & 1 ? 0.12 : 0) }); }
        } },
        { id: "crust", soft: true, loose: true, pad: 9, build(S0) {
            for (let k = 0; k < 8; k++) {
                const a = k * 2.4, d = 0.6 + Math.sqrt(k) * 1.75, x = cos(a) * d, z = sin(a) * d, r = 1.1 + S0.r(k) * 0.7;
                S0.seat(x, z, 1).brick(x, 0.12, z, r, 0.17, r * 0.8, S0.r(k + 9) * 3, (S0.r(k + 4) - 0.5) * 0.55, { nu: 8, nv: 2, amp: 0.06,
                    glow: (t, th, px, py) => (py < 0.06 ? 0.55 : 0) });
            }
        } },
        { id: "tree", h: 5, pad: 6, build(S0) {
            const h = 4.4 + S0.r(1) * 1.6, a = S0.r(2) * TAU, bx = cos(a), bz = sin(a);
            S0.seat(0, 0, 0.6).hull(0, 0, 0.55, h);
            S0.arc([0, -0.6, 0], [bx * 0.2, h * 0.5, bz * 0.2], [bx * 0.9, h, bz * 0.9], 0.34, 0.05, { mat: 3, nu: 6, nv: 7, cap: "top", amp: 0.09, freq: 1.2 });
            for (let k = 0; k < 5; k++) {
                const b = a + 1.2 + k * 2.1, y = h * (0.38 + k * 0.11), l = 1.9 - k * 0.22;
                S0.arc([bx * 0.2 * k * 0.4, y, bz * 0.2 * k * 0.4], [cos(b) * l * 0.6, y + 0.35, sin(b) * l * 0.6], [cos(b) * l, y + 1.0 + S0.r(k), sin(b) * l], 0.12, 0.02, { mat: 3, nu: 4, nv: 4, cap: "none", amp: 0.05 });
            }
            for (let k = 0; k < 3; k++) { const b = k * 2.1 + a; S0.arc([0, 0.3, 0], [cos(b) * 0.6, 0.2, sin(b) * 0.6], [cos(b) * 1.3, -0.35, sin(b) * 1.3], 0.17, 0.05, { mat: 3, nu: 4, nv: 3, cap: "none" }); }
        } },
        { id: "log", soft: true, loose: true, pad: 6, build(S0) {
            S0.seat(0, 0, 2).arc([0, 0.12, 3.4], [0.5, 0.25, 0], [0, 0.05, -3.6], 0.30, 0.12, { mat: 3, nu: 6, nv: 6, cap: "top", amp: 0.07, freq: 1.2 });
            S0.arc([0.2, 0.2, -1], [0.9, 0.9, -1.6], [1.2, 1.3, -2.6], 0.12, 0.03, { mat: 3, nu: 4, nv: 4, cap: "none" });
        } },
        { id: "bombs", h: 2.2, pad: 7, build(S0) {
            S0.seat(0, 0, 1.2).hull(0, 0, 1.35, 2).rock(0, 0.55, 0, 1.4, 0.95, { nu: 11, nv: 7, mat: 0 });
            for (let k = 0; k < 5; k++) { const a = k * 1.4 + S0.r(k), d = 2.2 + S0.r(k + 3) * 1.6, x = cos(a) * d, z = sin(a) * d; S0.seat(x, z, 0.4).rock(x, 0.1, z, 0.25 + S0.r(k + 6) * 0.45, 0.8, { nu: 7, nv: 5 }); }
        } },
        { id: "stubs", soft: true, loose: true, pad: 6, build(S0) {
            for (let k = 0; k < 9; k++) {
                const x = ((k % 3) - 1) * 1.04 + ((k / 3 | 0) & 1) * 0.52, z = ((k / 3 | 0) - 1) * 0.9;
                S0.seat(x, z, 0.6).shaft(x, z, 0.12 + S0.r(k) * 0.6, 0.60, 0.58, { nu: 6, nv: 1, cap: "top", y: -0.8, shape: SHAPE.poly(6), ref: [1, 0, 0], amp: 0.01, bevel: 0.05 });
            }
        } },
    ],
};

/** Route poles or spears in a loose line, each with a torn cloth on it. */
function poles(S0, n, h, lean, spear = false) {
    for (let k = 0; k < n; k++) {
        const z = (k - (n - 1) / 2) * (spear ? 1.3 : 3.6), x = (S0.r(k + 30) - 0.5) * (spear ? 2.4 : 1.1), H = h * (0.8 + 0.35 * S0.r(k));
        const lx = lean + (S0.r(k + 3) - 0.35) * 0.34, lz = (S0.r(k + 6) - 0.5) * 0.3;
        S0.seat(x, z, 0.3).shaft(x, z, H, 0.055, 0.04, { mat: spear ? 2 : 3, nu: 4, nv: 2, cap: "none", y: -0.4, lx, lz, amp: 0.006 });
        if (spear) S0.shaft(x + lx * H, z + lz * H, 0.55, 0.12, 0.01, { mat: 2, nu: 4, nv: 2, cap: "none", y: H - 0.03, lx: 0, lz: 0, shape: SHAPE.oval(0.35), amp: 0 });
        if (spear && k % 2) continue;
        const L = 1.0 + S0.r(k + 12) * 0.7, w = 0.55, sd = S0.r(k + 14) * 9;
        // the cloth: a thin shell, blown down the wind (+x) and split at the end
        S0.sheet(8, 3, (u, v, c) => {
            const back = u > 0.5, q = back ? (1 - u) * 2 : u * 2, along = q * L * (1 - 0.35 * Math.abs(v - 0.5) * q);
            const y = H - 0.12 - v * w - q * q * 0.25;
            c[0] = x + lx * y + along; c[1] = y;
            c[2] = z + lz * y + sin(q * 5 + sd) * 0.12 * q + (back ? -0.014 : 0.014) + n3(q * 3, v * 3, sd) * 0.05 * q;
        }, { mat: 3, amp: 0, cav: 0.3 });
    }
}

/* ------------------------------------------------------------- the layer */

export class WorldField {
    /** @param {Record<string, any>} ctx */
    constructor(ctx) {
        this.ctx = ctx;
        this.terrain = ctx.terrain;
        const lm = ctx.landmarks, cr = ctx.crystals;
        this.realm = "cold"; this.ready = false;
        /** x, z, reach, first vertex, vertex count, first solid, solid count. */
        this.items = [];
        this.solid = new Float32Array(MAX_SOLID * 4); this.solidN = 0;
        this.stats = { props: 0, verts: 0, tris: 0, solids: 0, drawn: 0, runs: 0, shadows: 0, swapped: 0, hits: 0 };
        this._kit = {};
        this._S = new Kit();
        this._t = 0; this._dt = 1 / 60;
        this._sunk = { x: 0, z: 0, on: false, left: 0, tick: 0 };
        /** Loose pieces: x, z, reach, height, first vertex, vertex count; the item says which are its own. */
        this.loose = new Float32Array(0); this.looseN = 0;
        /** Those in the air now: piece, vx, vy, vz, fallen so far (all doubles from the start). */
        this._fly = new Float64Array(LOOSE_N * 5).fill(-1); this._flying = 0;

        this._P = new THREE.BufferAttribute(new Float32Array(MAX_V * 4), 4);
        this._N = new THREE.BufferAttribute(new Int8Array(MAX_V * 4), 4, true);
        this._M = new THREE.BufferAttribute(new Uint8Array(MAX_V * 4), 4, true);
        this._I = new THREE.BufferAttribute(new Uint32Array(MAX_I), 1);
        const base = cr.material.uniforms;
        this._mats = [];
        const casters = [0, 1].map(() => {
            const m = cr.shadows.makeCasterMaterial(landmarkDepthVertex, { uTime: base.uTime, uLmLift: lm._lift });
            this._mats.push(m);
            return m;
        });
        /** One square each: first index, index count, centre. */
        this.squares = [];
        /** What is drawn: each mesh takes one run of neighbouring squares. Shadows have their own. */
        this._view = []; this._cast = [];
        const slot = (list) => {
            const g = new THREE.BufferGeometry();
            g.setAttribute("position", this._P); g.setAttribute("aN", this._N); g.setAttribute("aM", this._M);
            g.setIndex(this._I); g.setDrawRange(0, 0);
            g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
            const mesh = new THREE.Mesh(g, lm.material);
            mesh.name = "worldField"; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
            mesh.visible = false;
            list.push(mesh);
            return mesh;
        };
        for (let k = 0; k < NSQ * NSQ; k++)
            this.squares.push({ from: 0, n: 0, x: ((k % NSQ) + 0.5 - NSQ / 2) * SQ, z: ((k / NSQ | 0) + 0.5 - NSQ / 2) * SQ });
        // Runs have a gap between them, so there are never more than half as many as squares.
        for (let k = 0; k < NSQ * NSQ / 2; k++) {
            cr.scene.add(slot(this._view));
            cr.shadows.registerCaster(slot(this._cast), (c) => casters[c], 2);
        }
    }

    registerPrepass(depth) {
        const lm = this.ctx.landmarks;
        const m = depth.makeCasterMaterial(landmarkPrepassVertex, { uTime: this.ctx.crystals.material.uniforms.uTime, uLmLift: lm._lift }, { fragmentSource: landmarkPrepassFragment });
        this._mats.push(m);
        for (const q of this._view) depth.registerCaster(q, m);
    }

    /** @param {string} token */
    setRealm(token) {
        this.realm = realmToken(token);
        if (this.ctx.solids) this.ctx.solids.removeTag("field");
        this.ready = false; this.solidN = 0; this.items.length = 0; this.looseN = 0; this._fly.fill(-1); this._flying = 0;
        this._sunk.on = false; this._sunk.left = 0;
        for (const q of this.squares) q.n = q.from = 0;
        for (const m of this._view) m.visible = false;
        for (const m of this._cast) m.visible = false;
    }

    /** Is there room for something `pad` metres across at (x, z)? */
    clear(x, z, pad) {
        const c = this.ctx, r = c.living ? c.living.ride : null;
        if (len2(x, z) > EDGE || len2(x, z) < 34) return false;
        if (r) {
            if (len2(x, z) < 500 && !r.clear(x, z, pad)) return false;
            if (r._nearLines(x, z, pad + 7, r.ln.length)) return false;
        }
        const L = c.landmarks.instances;
        for (let i = 0; i < L.length; i++) {
            const l = L[i];
            if (l.realm === this.realm && len2(x - l.x, z - l.z) < l.radius + pad + 4) return false;
        }
        const sh = c.shrine && c.shrine.positions ? c.shrine.positions : [];
        for (let i = 0; i < sh.length; i++) if (len2(x - sh[i].x, z - sh[i].z) < 24 + pad) return false;
        const B = this._bounty;
        for (let i = 0; i < B.length; i++) if (B[i].x !== null && len2(x - B[i].x, z - B[i].z) < 22 + pad) return false;
        return true;
    }

    /** Seen in time: from 22 m off, on five sides of six, its upper half shows. */
    _inView(x, z, h) {
        const T = this.terrain, y = T.heightAt(x, z) + h * 0.6;
        let hid = 0;
        for (let k = 0; k < 12; k++) {
            const a = k / 12 * TAU, ux = sin(a), uz = cos(a), ey = T.heightAt(x + ux * 22, z + uz * 22) + 1.9;
            for (let d = 5; d < 22; d += 4) {
                if (T.heightAt(x + ux * d, z + uz * d) > y + (ey - y) * d / 22) { hid++; break; }
            }
        }
        return hid <= 2;
    }

    *_forms(token) {
        if (this._kit[token]) return this._kit[token];
        const S0 = this._S, ri = REALM_ORDER.indexOf(token), out = [];
        S0.dry = false;
        for (let k = 0; k < FORMS[token].length; k++) {
            const f = FORMS[token][k], v = [];
            for (let q = 0; q < VARIANTS; q++) {
                S0.reset(); S0.seed = 9000 + ri * 500 + k * 11 + q * 3;
                f.build(S0);
                // the firm seats of this sculpt, and the stone on them
                const firm = new Set();
                if (!f.poles) for (let i = 0; i < S0.vSeat.length; i++) if (!f.loose || S0.pos[i * 3 + 1] > FIRM_M) firm.add(S0.vSeat[i]);
                const all = f.poles ? [] : solidsOf(S0, 1.1), stone = [];
                for (let i = 0; i < all.length; i += REC) if (firm.has(all[i + 8])) for (let w = 0; w < REC; w++) stone.push(all[i + w]);
                v.push({ firm, stone: Float32Array.from(stone), pos: Float32Array.from(S0.pos), nrm: Float32Array.from(S0.nrm), mat: Uint8Array.from(S0.mat),
                    seat: Uint16Array.from(S0.vSeat), idx: Uint32Array.from(S0.idx), seats: S0.seats.slice(), hulls: S0.hulls.slice() });
                S0.reset();
                yield 0;
            }
            out.push({ f, v });
        }
        return (this._kit[token] = out);
    }

    /** Lay the realm out. A generator: it yields between pieces. */
    *build() {
        const token = this.realm, T = this.terrain, ri = REALM_ORDER.indexOf(token), F = yield* this._forms(token);
        const Bn = this.ctx.bounties;
        this._bounty = Bn && Bn.list ? Bn.list(token) : [];
        yield 0;
        const rng = new Uint32Array(1), half = Math.ceil(EDGE / CELL), put = [];
        const soft = F.filter((k) => k.f.soft), any = F;
        this.stats.swapped = 0;
        for (let j = -half; j <= half; j++) for (let i = -half; i <= half; i++) {
            rng[0] = rngSeed(ri + 1, i + 40, j + 40, 77);
            const x = (i + (rngNext(rng, 0) - 0.5) * 0.85) * CELL, z = (j + (rngNext(rng, 0) - 0.5) * 0.85) * CELL;
            const pick = rngNext(rng, 0), v = (rngNext(rng, 0) * VARIANTS) | 0, size = rngNext(rng, 0);
            const turn = (rngNext(rng, 0) - 0.5) * 0.7, keep = rngNext(rng, 0);
            // thick country and open country
            const wild = n3(x * 0.0075 + ri * 9, 4.2, z * 0.0075);
            if (keep > 0.74 + wild * 0.5) continue;
            // the zone leans on three neighbouring kinds
            const zone = (n3(x * 0.0048, 1.7 + ri * 5, z * 0.0048) * 1.5 + 2) * any.length;
            let k = any[(Math.floor(zone) + Math.floor(pick * 3) + any.length) % any.length];
            // one in five stands far bigger: that is what carries from 200 m
            let sc = 0.9 + size * 0.45;
            if (!k.f.soft && size > 0.8) sc *= 1.6;
            if (!k.f.soft && !this._inView(x, z, k.f.h * sc)) { k = soft[Math.floor(pick * 97) % soft.length]; sc = Math.min(sc, 1.35); this.stats.swapped++; }
            if (!this.clear(x, z, k.f.pad * sc)) { if ((i & 3) === 0) yield 0; continue; }
            // lined up across the fall of the ground, or down the wind for cloth
            const gx = T.heightAt(x + 4, z) - T.heightAt(x - 4, z), gz = T.heightAt(x, z + 4) - T.heightAt(x, z - 4);
            const wind = (S.windDirection || 0) * Math.PI / 180;
            const yaw = k.f.build.length && /flag|spear|yardang|blades/.test(k.f.id) ? wind - Math.PI / 2 + turn * 0.5 : Math.atan2(gz, gx) + turn;
            put.push({ x, z, yaw, sc, loose: !!k.f.loose, q: k.v[v], pad: k.f.pad * sc, id: k.f.id,
                sq: Math.min(NSQ - 1, Math.max(0, Math.floor(x / SQ + NSQ / 2))) + NSQ * Math.min(NSQ - 1, Math.max(0, Math.floor(z / SQ + NSQ / 2))) });
            yield 0;
        }
        // over the budget: thin evenly, never by losing the last corner of the map
        let need = 0;
        for (const o of put) need += o.q.seat.length;
        if (need > MAX_V) {
            const keep = MAX_V * 0.98 / need;
            let w = 0;
            for (let i = 0; i < put.length; i++) if (Math.floor((i + 1) * keep) > Math.floor(i * keep)) put[w++] = put[i];
            put.length = w;
        }
        put.sort((a, b) => a.sq - b.sq);
        yield 0;
        const P = this._P.array, N = this._N.array, M = this._M.array, I = this._I.array;
        let nv = 0, ni = 0;
        const from = new Int32Array(NSQ * NSQ).fill(-1), loose = [];
        for (const o of put) {
            const q = o.q, n = q.seat.length;
            if (nv + n > MAX_V || ni + q.idx.length > MAX_I) break;
            const c = cos(o.yaw), s = sin(o.yaw), k = o.sc, sy = [];
            for (let i = 0; i < q.seats.length; i++) {
                const e = q.seats[i], cx = o.x + (e[0] * c - e[1] * s) * k, cz = o.z + (e[0] * s + e[1] * c) * k;
                let lo = T.heightAt(cx, cz);
                for (let a = 0; a < 5; a++) lo = Math.min(lo, T.heightAt(cx + cos(a * TAU / 5) * e[2] * k, cz + sin(a * TAU / 5) * e[2] * k));
                sy.push(lo - 0.06 + e[3]);
            }
            const s0 = this.solidN;
            const ids = [], Z = this.ctx.solids;
            if (Z) standSolids(Z, q.stone, o.x, o.z, o.yaw, k, sy, "field", token, this.terrain, (id) => ids.push(id));
            this._note(q.stone, o, sy);
            const l0 = loose.length / 6, held = o.loose ? this._loosen(o, sy, q, k, nv, loose) : 0;
            this.items.push([o.x, o.z, o.pad, nv, n, s0, this.solidN - s0, o.id, l0, held, ids]);
            for (let i = 0; i < n; i++) {
                const a = i * 3, b = i * 4, w = (nv + i) * 4;
                const x = o.x + (q.pos[a] * c - q.pos[a + 2] * s) * k, z = o.z + (q.pos[a] * s + q.pos[a + 2] * c) * k;
                const y = sy[q.seat[i]] + q.pos[a + 1] * k;
                P[w] = x; P[w + 1] = y; P[w + 2] = z; P[w + 3] = y - T.heightAt(x, z);
                N[w] = (q.nrm[b] * c - q.nrm[b + 2] * s) * 127; N[w + 1] = q.nrm[b + 1] * 127; N[w + 2] = (q.nrm[b] * s + q.nrm[b + 2] * c) * 127; N[w + 3] = 0;
                M[w] = q.mat[b]; M[w + 1] = q.mat[b + 1]; M[w + 2] = q.mat[b + 2]; M[w + 3] = q.mat[b + 3];
            }
            for (let i = 0; i < q.idx.length; i++) I[ni + i] = q.idx[i] + nv;
            if (from[o.sq] < 0) from[o.sq] = ni;
            this.squares[o.sq].n += q.idx.length;
            nv += n; ni += q.idx.length;
            yield 0;
        }
        for (const a of [this._P, this._N, this._M]) { a.clearUpdateRanges(); a.addUpdateRange(0, nv * 4); a.needsUpdate = true; }
        this._I.clearUpdateRanges(); this._I.addUpdateRange(0, ni); this._I.needsUpdate = true;
        this.squares.forEach((q, k) => { q.from = Math.max(0, from[k]); });
        this.loose = Float32Array.from(loose); this.looseN = loose.length / 6;
        Object.assign(this.stats, { props: this.items.length, verts: nv, tris: ni / 3, solids: this.solidN, loose: this.looseN, kicked: 0 });
        this.ready = true;
    }

    /** Which squares are drawn this frame; what an arena swallows. @param {number} [dt] */
    update(dt = 1 / 60) {
        if (!this.ready) return;
        if (dt > 0) { this._t += dt; this._dt = Math.min(dt, 0.05); this._knock(); }
        const Bo = this.ctx.bosses;
        const on = !!(Bo && Bo.state && Bo.state !== "idle" && Bo.state !== "off" && typeof Bo.armedArena === "function" && (Bo.armedArena("mini") || Bo.armedArena("realm")));
        const K = this._sunk;
        if (K.left > 0) {
            // eight steps down (or up), so nothing blinks out
            if (++K.tick % 5 === 0) { this._sink(K.x, K.z, K.on ? -SINK_M / 8 : SINK_M / 8); K.left--; }
        } else if (on !== K.on || (on && (Bo.ax !== K.x || Bo.az !== K.z))) {
            if (on && !K.on) { K.x = Bo.ax; K.z = Bo.az; }
            K.on = !K.on;       // an arena that moved: up first, then down at the new place
            K.left = 8;
        }
        const rig = this.ctx.rig, cam = rig ? rig.camera : null;
        if (!cam) return;
        const e = cam.matrixWorld.elements, cx = e[12], cz = e[14];
        let fx = -e[8], fz = -e[10];
        const l = len2(fx, fz) || 1; fx /= l; fz /= l;
        const range = RANGE[S.preset] || RANGE.high, reach = SQ * 0.5 * 1.42 + 12;
        const half = Math.atan(Math.tan(cam.fov * Math.PI / 360) * (cam.aspect || 1.78)) + 0.06, sh = sin(half), ch = cos(half);
        let drawn = 0, shadows = 0, nv = 0, nc = 0, endV = -1, endC = -1;
        for (let i = 0; i < this.squares.length; i++) {
            const q = this.squares[i];
            if (!q.n) continue;
            const dx = q.x - cx, dz = q.z - cz, d = len2(dx, dz);
            // in the wedge of the view, grown by the square's own reach
            const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
            const seen = d < reach || (d < range + reach && along > -reach && side * ch - along * sh < reach);
            // squares lie in the buffer in this order, so a run just grows
            if (seen) {
                drawn++;
                if (q.from === endV) this._view[nv - 1].geometry.drawRange.count += q.n;
                else { const r = this._view[nv++]; r.geometry.setDrawRange(q.from, q.n); r.visible = true; }
                endV = q.from + q.n;
            }
            if (d < SHADOW_R + reach) {
                shadows++;
                if (q.from === endC) this._cast[nc - 1].geometry.drawRange.count += q.n;
                else { const r = this._cast[nc++]; r.geometry.setDrawRange(q.from, q.n); r.visible = true; }
                endC = q.from + q.n;
            }
        }
        this.stats.runs = nv;
        for (; nv < this._view.length; nv++) this._view[nv].visible = false;
        for (; nc < this._cast.length; nc++) this._cast[nc].visible = false;
        this.stats.drawn = drawn; this.stats.shadows = shadows;
    }

    /** The same stone as rows of drums, for whoever plans a way round it (x, z, r, top). */
    _note(R, o, sy) {
        const c = cos(o.yaw), s = sin(o.yaw), k = o.sc, from = this.solidN;
        for (let i = 0; i < R.length; i += REC) {
            if (R[i + 6] * k > 1.9) continue;      // one rides under it
            const block = R[i] > 0.5, a = R[i + 3] * k, b = block ? R[i + 4] * k : a, r = block ? Math.min(a, b) * 1.15 : a, long = Math.max(a, b);
            const n = block ? Math.max(1, Math.ceil(long / Math.max(r, 0.45))) : 1, yaw = R[i + 5] + o.yaw + (block && b > a ? Math.PI / 2 : 0);
            const x = o.x + (R[i + 1] * c - R[i + 2] * s) * k, z = o.z + (R[i + 1] * s + R[i + 2] * c) * k;
            for (let q = 0; q < n && this.solidN < MAX_SOLID; q++) {
                const u = n === 1 ? 0 : (q / (n - 1) * 2 - 1) * (long - r * 0.7), sx = x + cos(yaw) * u, sz = z + sin(yaw) * u, top = sy[R[i + 8]] + R[i + 7] * k;
                // stone is cut in slices: one that lies in another adds nothing on this map
                let w = from;
                for (; w < this.solidN; w++) { const j = w * 4; if (Math.hypot(this.solid[j] - sx, this.solid[j + 1] - sz) + r < this.solid[j + 2] + 0.3) { this.solid[j + 3] = Math.max(this.solid[j + 3], top); break; } }
                if (w < this.solidN) continue;
                w = this.solidN++ * 4;
                this.solid[w] = sx; this.solid[w + 1] = sz; this.solid[w + 2] = r; this.solid[w + 3] = top;
            }
        }
    }

    /** The pieces of one form that no hull stands for. @returns {number} how many */
    _loosen(o, sy, q, k, nv, out) {
        const c = cos(o.yaw), s = sin(o.yaw), was = out.length;
        let a = 0;
        while (a < q.seat.length) {
            // one seat's vertices lie together
            const e = q.seat[a]; let b = a, top = -9, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
            for (; b < q.seat.length && q.seat[b] === e; b++) {
                const x = q.pos[b * 3], z = q.pos[b * 3 + 2];
                top = Math.max(top, sy[e] + q.pos[b * 3 + 1] * k);
                x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
            }
            const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, x = o.x + (mx * c - mz * s) * k, z = o.z + (mx * s + mz * c) * k;
            const hard = q.firm.has(e);
            const up = top - this.terrain.heightAt(x, z);
            if (!hard && up > LOOSE_TOP) out.push(x, z, Math.min(1.5, Math.max(x1 - x0, z1 - z0) * 0.42 * k), up, nv + a, b - a);
            a = b;
        }
        return (out.length - was) / 6;
    }

    /** The board through loose stones: they jump off its nose and come to rest lower down. */
    _knock() {
        const c = this.ctx.character, L = this.loose, F = this._fly;
        if (!c || !this.looseN) return;
        const p = c.position, v = c.velocity, sp = len2(v.x, v.z), dt = this._dt;
        if (sp > LOOSE_V && !c.airborne && this._flying < LOOSE_N) for (let i = 0; i < this.items.length; i++) {
            const t = this.items[i], dx = t[0] - p.x, dz = t[1] - p.z;
            if (!t[9] || dx > t[2] || dx < -t[2] || dz > t[2] || dz < -t[2]) continue;
            for (let j = t[8]; j < t[8] + t[9]; j++) {
                const o = j * 6, x = L[o] - p.x, z = L[o + 1] - p.z, R = L[o + 2] + 0.45;
                if (L[o + 3] <= 0 || x * x + z * z > R * R) continue;
                let f = 0;
                while (f < LOOSE_N && F[f * 5] >= 0) f++;
                if (f === LOOSE_N) break;
                const d = len2(x, z) || 1, w = Math.min(1, sp / 13);
                if (L[o + 3] > POLE_M) {
                    // a pole goes over the way the board went: heading, how fast it falls, how far it has
                    const l = sp || 1;
                    F[f * 5] = j; F[f * 5 + 1] = v.x / l; F[f * 5 + 2] = 2.5 + 3 * w; F[f * 5 + 3] = v.z / l; F[f * 5 + 4] = 0; L[o + 3] = -L[o + 3];
                    this._flying++; this.stats.kicked++;
                    if (this.ctx.bus) this.ctx.bus.emit("soft:broke", { x: L[o], y: p.y, z: L[o + 1], speed: sp });
                    continue;
                }
                F[f * 5] = j; F[f * 5 + 1] = v.x * 0.5 + x / d * 2.4 * w; F[f * 5 + 2] = 1.6 + 2.6 * w; F[f * 5 + 3] = v.z * 0.5 + z / d * 2.4 * w; F[f * 5 + 4] = 0; L[o + 3] = -L[o + 3];   // in the air: not again
                this._flying++; this.stats.kicked++;
            }
        }
        if (!this._flying) return;
        const P = this._P.array;
        for (let f = 0; f < LOOSE_N; f++) {
            const g = f * 5, j = F[g];
            if (j < 0) continue;
            const o = j * 6;
            if (L[o + 3] < -POLE_M) {
                F[g + 2] += 5 * dt;
                const lie = 1.5, turn = Math.min(F[g + 2] * dt, lie - F[g + 4]), c1 = cos(turn), s1 = sin(turn), ux = F[g + 1], uz = F[g + 3];
                const x = L[o], z = L[o + 1], y = this.terrain.heightAt(x, z);
                for (let a = L[o + 4] * 4, e = a + L[o + 5] * 4; a < e; a += 4) {
                    const dx = P[a] - x, dy = P[a + 1] - y, dz = P[a + 2] - z, q = dx * ux + dz * uz, n = q * c1 + dy * s1, h = dy * c1 - q * s1;
                    P[a] += (n - q) * ux; P[a + 2] += (n - q) * uz; P[a + 3] += h - dy; P[a + 1] += h - dy;
                }
                this._P.addUpdateRange(L[o + 4] * 4, L[o + 5] * 4); this._P.needsUpdate = true;
                F[g + 4] += turn;
                if (F[g + 4] >= lie - 1e-4) { L[o + 3] = 0; F[g] = -1; this._flying--; }
                continue;
            }
            F[g + 2] -= LOOSE_G * dt;
            const x0 = L[o], z0 = L[o + 1], x = x0 + F[g + 1] * dt, z = z0 + F[g + 3] * dt;
            const dy = F[g + 2] * dt, lie = this.terrain.heightAt(x, z) - this.terrain.heightAt(x0, z0);
            // it follows the ground it flies over, and beds in by half its height
            const down = F[g + 4] + dy, end = down < L[o + 3] * 0.55;
            for (let a = L[o + 4] * 4, e = a + L[o + 5] * 4; a < e; a += 4) { P[a] += x - x0; P[a + 1] += dy + lie; P[a + 2] += z - z0; P[a + 3] += dy; }
            this._P.addUpdateRange(L[o + 4] * 4, L[o + 5] * 4); this._P.needsUpdate = true;
            L[o] = x; L[o + 1] = z; F[g + 4] = down;
            if (end) { L[o + 3] = 0; F[g] = -1; this._flying--; }
        }
    }

    /** Take what stands within an arena under the ground, or bring it back. */
    _sink(x, z, by) {
        const P = this._P.array;
        let lo = Infinity, hi = 0;
        for (let i = 0; i < this.items.length; i++) {
            const t = this.items[i];
            if (len2(t[0] - x, t[1] - z) > 46 + t[2]) continue;
            for (let k = t[3]; k < t[3] + t[4]; k++) P[k * 4 + 1] += by;
            for (let k = t[5]; k < t[5] + t[6]; k++) this.solid[k * 4 + 3] += by;
            if (this.ctx.solids) for (const id of t[10]) this.ctx.solids.lift(id, by);
            lo = Math.min(lo, t[3]); hi = Math.max(hi, t[3] + t[4]);
        }
        if (hi > lo) { this._P.addUpdateRange(lo * 4, (hi - lo) * 4); this._P.needsUpdate = true; }
    }
}
