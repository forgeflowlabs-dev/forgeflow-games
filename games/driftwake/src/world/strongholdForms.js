/**
 * STRONGHOLD FORMS [M10 PLACE]: the eighteen held anchors, as buildings.
 *
 * A ring of wall at 30 m round a clear yard, one gate 9 m wide, a tall keep behind
 * that carries over the horizon, and the anchor stone (world/shrine.js) chained in
 * the middle under a standing storm. Each land builds its own way:
 *   Cold  curtains of ice on rock, horned gate towers, a crown of ice behind
 *   Sand  battered sandstone, crenels, brass-plated leaves, a tower with a brass sun
 *   Ash   basalt palisades with iron spikes, a portcullis, a furnace stack that burns
 * and every hold of a land differs: height, breach, side of the keep, and its twist
 * (quests/strongholdData.js) puts pillars, a bell, watch bowls or fire bowls in it.
 *
 *   build(realm, variant 0..5, { id, x, z, yaw, free }) -> handle   (sculpted over the next frames)
 *   handle: gates, pillars, ledges, torches, spawns [{x,y,z,yaw}], bell, anchor, r, storm 0..1, built
 *           openGate() breakPillar(i) lightTorch(i) douse(i) ringBell() release(instant)
 *   update(dt)   looks only, no game state: the title screen runs it too
 *
 * One mesh each, own culling. All that is stone in it is solid (solidForms.js).
 */
import * as THREE from "three";
import { shader } from "../core/glsl.js";
import { S as SET } from "../core/settings.js";
import { emissionGain } from "../shaders/worldact.glsl.js";
import { stormVertex, stormFragment } from "../shaders/forms.glsl.js";
import { FormMesh, FormSculpt } from "./formMesh.js";
import { SHAPE } from "./wondersSculpt.js";
import { blade, bowl, chain, flame, hex, hoop } from "./placeForms.js";
import { SHRINE_IDS } from "./shrine.js";
import { HOLDS } from "../quests/strongholdData.js";

const { sin, cos, PI, max, min, abs } = Math;
const TAU = PI * 2, DEG = PI / 180;

export const VARIANTS = 6;
/** Wall ring, metres. */
const R = 30;
/** Parts that move. */
const P = { GATE: 1, PILLAR: 3, CHAIN: 6, BELL: 9, FIRE: 10, WATCH: 14, SHACKLE: 18, BANNER: 19 };
const STORM_H = 150;
const STORM = {
    cold: { lo: [0.10, 0.20, 0.36], hi: [0.50, 0.76, 1.05], vein: [0.35, 0.75, 1.2] },
    sand: { lo: [0.16, 0.085, 0.045], hi: [0.62, 0.44, 0.26], vein: [1.2, 0.62, 0.18] },
    ash: { lo: [0.012, 0.010, 0.011], hi: [0.085, 0.070, 0.066], vein: [1.5, 0.30, 0.05] },
};
/** How far a hold is drawn, by preset. */
const FAR = { performance: 300, balanced: 380, high: 460, ultra: 600 };

/** What makes the six of a land different: wall height, side of the keep, which wall is down, how ragged. */
const PLAN = [
    { H: 5.0, keep: 1, gap: 2, rag: 0.30, keepH: 21 },
    { H: 6.2, keep: -1, gap: -5, rag: 0.18, keepH: 25 },
    { H: 5.4, keep: 1, gap: -1, rag: 0.45, keepH: 28 },
    { H: 7.0, keep: -1, gap: 6, rag: 0.12, keepH: 23 },
    { H: 5.8, keep: -1, gap: 4, rag: 0.38, keepH: 30 },
    { H: 6.6, keep: 1, gap: -6, rag: 0.22, keepH: 26 },
];

const X = (a, r) => sin(a) * r, Z = (a, r) => -cos(a) * r;

/* ------------------------------------------------------------------ *
 * The three ways of building
 * ------------------------------------------------------------------ */

const LAND = {
    cold: {
        wall(S, a, H, k) {
            const x = X(a, R), z = Z(a, R);
            S.seat(x, z, 3.2);
            S.block(x, 0.7, z, 3.4, 1.5, 1.15, a, 0, { mat: 1, nu: 16, nv: 3, amp: 0.22, freq: 0.6 });
            // three plates of ice side by side, each its own height
            for (let i = -1; i <= 1; i++) {
                const b = a + i * 0.072, h = H * (0.72 + 0.42 * S.r(k * 5 + i + 1));
                S.block(X(b, R), h / 2 + 0.9, Z(b, R), 1.22, h / 2, 0.52 + 0.14 * S.r(k + i), b + (S.r(k * 3 + i) - 0.5) * 0.16, (S.r(k * 7 + i) - 0.5) * 0.16, { mat: 0, nu: 12, nv: 4, amp: 0.12, jag: 1.1, taper: 0.22 });
            }
            const c = a + 0.105; blade(S, X(c, R + 0.4), Z(c, R + 0.4), H * 1.32, 0.62, X(c, 0.07), Z(c, 0.07));
            S.block(X(a, R - 0.72), 2.5, Z(a, R - 0.72), 3.1, 0.11, 0.07, a, 0, { mat: 2, nu: 8, nv: 1, amp: 0 });
        },
        tower(S, a, H, k) {
            const x = X(a, R), z = Z(a, R);
            S.seat(x, z, 2.6).shaft(x, z, H + 1.5, 2.5, 1.9, { mat: 1, nu: 14, nv: 8, amp: 0.3, freq: 0.5, y: -1.5 });
            for (const h of [2.2, H]) hoop(S, x, h, z, 2.35 - h * 0.05, 0.13);
            blade(S, x, z, H + 8 + 3 * S.r(k), 1.15, X(a, 0.05), Z(a, 0.05), { y: H });
            for (let i = 0; i < 6; i++) { const b = i * TAU / 6 + k; blade(S, x + cos(b) * 1.5, z + sin(b) * 1.5, H + 3.0 + 2.6 * S.r(i + k), 0.5, cos(b) * 0.10, sin(b) * 0.10, { y: H - 0.6, nv: 5 }); }
        },
        gateTower(S, a, side, H) {
            const x = X(a, R), z = Z(a, R);
            S.seat(x, z, 2.4).shaft(x, z, H + 3, 2.3, 1.7, { mat: 1, nu: 14, nv: 8, amp: 0.26, freq: 0.5, y: -1.5 });
            for (const h of [1.8, 4.4, H + 2]) hoop(S, x, h, z, 2.25 - h * 0.06, 0.14);
            // a horn of ice that curls over the way in
            S.arc([x, H + 1.5, z], [x + side * 1.2, H + 8.5, z], [side * 1.3, H + 7.6, z - 0.4], 1.25, 0.08, { mat: 0, nu: 9, nv: 14, shape: SHAPE.poly(6), amp: 0.1, cap: "none", glow: (t, th) => pow4(max(0, 1 - abs(sin(th * 1.5)) * 4)) * 0.55 });
            for (let i = 0; i < 5; i++) { const b = i * TAU / 5; blade(S, x + cos(b) * 1.35, z + sin(b) * 1.35, H + 4.4 + S.r(i) * 2, 0.42, cos(b) * 0.12, sin(b) * 0.12, { y: H + 1, nv: 5 }); }
        },
        leaf(S, s, w, H) {
            const x = s * w / 2, z = -R;
            for (let i = 0; i < 4; i++) { const u = s * (0.5 + i * 1.05); S.block(u, H * 0.47 + 0.3 * S.r(i), z, 0.50, H * 0.47 + 0.5 * S.r(i + 4), 0.24, 0, 0, { mat: 0, nu: 10, nv: 3, amp: 0.05, taper: 0.12 }); }
            for (const h of [1.1, H * 0.52, H * 0.84]) S.block(x, h, z, w / 2, 0.17, 0.34, 0, 0, { mat: 2, nu: 12, nv: 1, amp: 0 });
            hoop(S, s * 0.95, H * 0.42, z - 0.42, 0.42, 0.07, { up: 1, nv: 14 });
        },
        keep(S, x, z, H) {
            S.seat(x, z, 4.5).rock(x, 0.8, z, 4.6, 0.6, { mat: 1, nu: 16, nv: 9 });
            blade(S, x, z, H, 2.1, 0.02, 0.03, { nu: 18, nv: 14, glow: (t, th) => pow4(max(0, 1 - abs(sin(th * 1.5 + t * 2)) * 4)) * sin(PI * min(1, t * 1.1)) * 0.6 });
            for (let i = 0; i < 7; i++) { const b = i * TAU / 7 + 0.3; blade(S, x + cos(b) * 2.6, z + sin(b) * 2.6, H * (0.34 + 0.36 * S.r(i + 9)), 0.95, cos(b) * (0.10 + 0.08 * S.r(i)), sin(b) * (0.10 + 0.08 * S.r(i)), { nv: 9 }); }
            hoop(S, x, H * 0.30, z, 3.6, 0.2, { tilt: 0.12, nv: 26 }); hoop(S, x, H * 0.52, z, 2.9, 0.15, { tilt: -0.16, nv: 24 });
        },
        camp(S, k) {
            for (let i = 0; i < 4; i++) { const a = (70 + i * 62 + k * 13) * DEG, x = X(a, 26.5), z = Z(a, 26.5); S.seat(x, z, 1.2); for (let j = 0; j < 3; j++) blade(S, x + cos(j * 2.2) * 0.7, z + sin(j * 2.2) * 0.7, 1.2 + 1.6 * S.r(i * 3 + j), 0.34, cos(j * 2.2) * 0.2, sin(j * 2.2) * 0.2, { nv: 5 }); }
            // a sled left by the wall
            const a = 95 * DEG, x = X(a, 25), z = Z(a, 25); S.seat(x, z, 1);
            for (const s of [-0.42, 0.42]) S.arc([x - 1.5, 0.75, z + s], [x - 1.2, 0.05, z + s], [x + 1.5, 0.12, z + s], 0.07, 0.07, { mat: 3, nu: 5, nv: 7, amp: 0 });
            S.block(x + 0.2, 0.5, z, 1.2, 0.09, 0.5, 0, 0, { mat: 3, nu: 12, nv: 1, amp: 0.02 }).block(x + 0.4, 0.92, z, 0.55, 0.34, 0.4, 0.2, 0, { mat: 3, nu: 12, nv: 1, amp: 0.03 });
        },
        pillar(S) {
            for (let i = 0; i < 3; i++) S.block(0, 0.9 + i * 2.5, 0, 1.12 - i * 0.12, 1.3, 1.12 - i * 0.12, i * 0.3, 0, { mat: i ? 0 : 1, nu: 14, nv: 4, amp: 0.13 });
            hoop(S, 0, 5.8, 0, 1.12, 0.14); blade(S, 0, 0, 10.2, 0.85, 0, 0, { y: 6.8 });
        },
        post: (S, x, z, h) => S.shaft(x, z, h, 0.45, 0.32, { mat: 1, nu: 9, nv: 5, amp: 0.06, y: -0.8 }),
        torch: (S) => { S.block(0, 0.55, 0, 0.62, 0.85, 0.62, 0.4, 0, { mat: 1, nu: 12, nv: 3, amp: 0.08, taper: 0.2 }); bowl(S, 0, 1.35, 0, 0.95, 0.5); },
    },
    sand: {
        wall(S, a, H, k) {
            const x = X(a, R), z = Z(a, R), h = H * (1 - 0.16 * S.r(k));
            S.seat(x, z, 3.2);
            S.block(x, h / 2 - 0.5, z, 1.45, h / 2 + 0.7, 3.32, a + PI / 2, 0, { mat: 0, nu: 20, nv: 6, amp: 0.09, freq: 0.8, taper: 0.30 });
            S.block(X(a, R), h * 0.62, Z(a, R), 1.24, 0.24, 3.34, a + PI / 2, 0, { mat: 1, nu: 16, nv: 1, amp: 0.03 });
            for (let i = -2; i <= 2; i++) { if (S.r(k * 9 + i + 2) < 0.16) continue; const b = a + i * 0.0435; S.block(X(b, R + 0.35), h + 0.65, Z(b, R + 0.35), 0.42, 0.55, 0.36, b, 0, { mat: 0, nu: 10, nv: 1, amp: 0.04, bevel: 0.1 }); }
            // a buttress on the inside
            S.block(X(a, R - 1.5), h * 0.33, Z(a, R - 1.5), 0.55, h * 0.36, 0.8, a, 0, { mat: 0, nu: 12, nv: 3, amp: 0.05, taper: 0.45 });
        },
        tower(S, a, H, k) {
            const x = X(a, R), z = Z(a, R), h = H + 4;
            S.seat(x, z, 2.8).block(x, h / 2 - 0.6, z, 2.7, h / 2 + 0.8, 2.7, a, 0, { mat: 0, nu: 24, nv: 8, amp: 0.10, freq: 0.7, taper: 0.24 });
            S.block(x, h * 0.66, z, 2.36, 0.26, 2.36, a, 0, { mat: 1, nu: 20, nv: 1, amp: 0.03 }).block(x, h + 0.2, z, 2.45, 0.26, 2.45, a, 0, { mat: 0, nu: 20, nv: 1, amp: 0.04 });
            for (let i = 0; i < 8; i++) { const b = i * TAU / 8 + 0.39 + a; S.block(x + cos(b) * 2.25, h + 0.95, z + sin(b) * 2.25, 0.42, 0.55, 0.36, b, 0, { mat: 0, nu: 10, nv: 1, amp: 0.04 }); }
            // a brass dome on four posts
            for (let i = 0; i < 4; i++) { const b = i * PI / 2 + a + PI / 4; S.shaft(x + cos(b) * 1.25, z + sin(b) * 1.25, h + 2.7, 0.16, 0.14, { mat: 0, nu: 8, nv: 3, amp: 0, y: h }); }
            S.loft({ nu: 14, nv: 9, cap: "none", mat: 2, amp: 0.02, ref: [1, 0, 0], path: (t, p) => { p[0] = x; p[1] = h + 2.6 + t * 1.9; p[2] = z; }, rad: (t) => 1.75 * Math.sqrt(max(0.0004, 1 - t * t)) * (t < 0.06 ? 1.08 : 1) });
            S.shaft(x, z, h + 6.0, 0.07, 0.02, { mat: 2, nu: 5, nv: 2, amp: 0, y: h + 4.3 });
        },
        gateTower(S, a, side, H) {
            const x = X(a, R), z = Z(a, R), h = H + 5;
            S.seat(x, z, 2.8).block(x, h / 2 - 0.6, z, 2.35, h / 2 + 0.8, 2.6, 0, 0, { mat: 0, nu: 24, nv: 9, amp: 0.09, freq: 0.7, taper: 0.20 });
            for (const q of [0.30, 0.62]) S.block(x, h * q, z, 2.36 - q * 0.42, 0.26, 2.62 - q * 0.42, 0, 0, { mat: 1, nu: 20, nv: 1, amp: 0.02 });
            S.block(x, h + 0.25, z, 2.2, 0.34, 2.4, 0, 0, { mat: 0, nu: 20, nv: 1, amp: 0.04 }).block(x, h + 0.75, z, 1.8, 0.2, 2.0, 0, 0, { mat: 2, nu: 16, nv: 1, amp: 0 });
            // a carved eye of brass on the face
            hoop(S, x, h * 0.76, z - 2.3, 0.85, 0.12, { up: 1, nv: 20 }); S.rock(x, h * 0.76, z - 2.26, 0.36, 1, { mat: 2, nu: 9, nv: 6, amp: 0, glow: () => 0.85 });
            // the head of the gate
            if (side > 0) { S.seat(0, -R, 2).block(0, H + 2.4, -R, 5.6, 0.75, 1.25, 0, 0, { mat: 0, nu: 24, nv: 2, amp: 0.06 }).block(0, H + 3.4, -R, 4.6, 0.3, 1.0, 0, 0, { mat: 1, nu: 20, nv: 1, amp: 0.03 }); for (let i = -3; i <= 3; i++) S.block(i * 1.35, H + 4.2, -R, 0.42, 0.55, 0.5, 0, 0, { mat: 0, nu: 10, nv: 1, amp: 0.04 }); }
        },
        leaf(S, s, w, H) {
            const x = s * w / 2, z = -R;
            S.block(x, H * 0.52, z, w / 2 - 0.03, H * 0.54, 0.17, 0, 0, { mat: 1, nu: 16, nv: 4, amp: 0.03 });
            for (const h of [0.7, H * 0.36, H * 0.70, H * 0.98]) S.block(x, h, z, w / 2, 0.17, 0.26, 0, 0, { mat: 2, nu: 12, nv: 1, amp: 0 });
            for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S.rock(s * (0.75 + i * 1.4), H * (0.2 + j * 0.33), z - 0.2, 0.17, 1, { mat: 2, nu: 7, nv: 4, amp: 0 });
            hoop(S, s * 0.8, H * 0.46, z - 0.34, 0.45, 0.07, { up: 1, nv: 14 });
        },
        keep(S, x, z, H) {
            S.seat(x, z, 4.4);
            for (let i = 0; i < 3; i++) { const h0 = [0, 0.38, 0.68][i] * H, h1 = [0.40, 0.70, 0.90][i] * H, r = [3.7, 2.7, 1.9][i]; S.block(x, (h0 + h1) / 2 - (i ? 0 : 1), z, r, (h1 - h0) / 2 + (i ? 0 : 1), r, 0.4, 0, { mat: 0, nu: 24, nv: 7, amp: 0.1, freq: 0.6, taper: 0.16 }).block(x, h1, z, r * 0.98, 0.3, r * 0.98, 0.4, 0, { mat: i === 1 ? 2 : 1, nu: 20, nv: 1, amp: 0.02 }); }
            for (let j = 0; j < 4; j++) for (const q of [0.24, 0.55]) { const b = 0.4 + j * PI / 2, r = q < 0.3 ? 3.36 : 2.55; S.block(x + cos(b) * r, H * q, z + sin(b) * r, 0.09, 0.95, 0.26, b, 0, { mat: 2, nu: 8, nv: 2, amp: 0, glow: () => 0.8 }); }
            // the brass sun
            hoop(S, x, H + 1.0, z, 2.5, 0.24, { up: 1, nu: 6, nv: 32 }); hoop(S, x, H + 1.0, z, 1.7, 0.12, { up: 1, nv: 26 }); S.rock(x, H + 1.0, z, 0.8, 1, { mat: 2, nu: 12, nv: 8, amp: 0, glow: () => 0.9 });
            for (let i = 0; i < 12; i++) { const b = i * TAU / 12; S.arc([x + cos(b) * 2.6, H + 1 + sin(b) * 2.6, z], [x + cos(b) * 3, H + 1 + sin(b) * 3, z], [x + cos(b) * 3.6, H + 1 + sin(b) * 3.6, z], 0.2, 0.02, { mat: 2, nu: 5, nv: 2, amp: 0, cap: "none" }); }
        },
        camp(S, k) {
            for (let i = 0; i < 3; i++) {
                // an awning against the wall, with jars under it
                const a = (72 + i * 74 + k * 11) * DEG, x = X(a, 26.4), z = Z(a, 26.4), tx = cos(a), tz = sin(a), ox = X(a, 1), oz = Z(a, 1);
                S.seat(x, z, 1.8);
                for (const s of [-1, 1]) S.shaft(x + tx * s * 1.9 - ox * 1.2, z + tz * s * 1.9 - oz * 1.2, 2.5, 0.09, 0.07, { mat: 1, nu: 6, nv: 2, amp: 0, y: -0.5 });
                S.sheet(20, 6, (u, v, p) => { const b = u > 0.5, q = (b ? 2 - u * 2 : u * 2) * 2 - 1, d = v * 3.4 - 1.3; p[0] = x + tx * q * 2.1 + ox * d; p[1] = 2.45 + v * 1.1 - (1 - q * q) * 0.32 * sin(v * PI) + (b ? 0.02 : -0.02); p[2] = z + tz * q * 2.1 + oz * d; }, { mat: 3, amp: 0.02, amp2: 0, bob: 1, cav: 0.3, glow: () => 0.12 });
                for (let j = 0; j < 3; j++) { const q = (j - 1) * 1.0; S.loft({ nu: 11, nv: 7, mat: 1, amp: 0.01, ref: [1, 0, 0], path: (t, p) => { p[0] = x + tx * q + ox * 0.6; p[1] = -0.1 + t * (0.95 + 0.3 * S.r(i + j)); p[2] = z + tz * q + oz * 0.6; }, rad: (t) => 0.15 + 0.30 * Math.pow(sin(PI * (0.15 + t * 0.75)), 1.3) }); }
            }
        },
        pillar(S) {
            S.block(0, 0.2, 0, 1.35, 0.6, 1.35, 0, 0, { mat: 1, nu: 16, nv: 2, amp: 0.05 });
            for (let i = 0; i < 4; i++) S.shaft(0, 0, 2.5 + i * 1.85, 0.98 - i * 0.05, 0.95 - i * 0.05, { mat: 0, nu: 18, nv: 3, amp: 0.03, shape: SHAPE.flute(9, 0.07), y: 0.7 + i * 1.85 });
            S.block(0, 8.4, 0, 1.3, 0.34, 1.3, 0, 0, { mat: 2, nu: 16, nv: 1, amp: 0 });
        },
        post: (S, x, z, h) => S.block(x, h / 2 - 0.4, z, 0.42, h / 2 + 0.4, 0.42, 0, 0, { mat: 0, nu: 14, nv: 3, amp: 0.03, taper: 0.2 }),
        torch: (S) => { S.block(0, 0.1, 0, 0.95, 0.35, 0.95, 0, 0, { mat: 1, nu: 14, nv: 1, amp: 0.03 }).block(0, 0.85, 0, 0.55, 0.6, 0.55, 0, 0, { mat: 0, nu: 14, nv: 3, amp: 0.03, taper: -0.2 }); bowl(S, 0, 1.38, 0, 0.98, 0.48); },
    },
    ash: {
        wall(S, a, H, k) {
            S.seat(X(a, R), Z(a, R), 3.2);
            for (let i = 0; i < 9; i++) { const b = a + (i - 4) * 0.0255, d = R + ((i & 1) ? 0.62 : -0.05), h = H * (0.72 + 0.5 * S.r(k * 11 + i)); S.shaft(X(b, d), Z(b, d), h, 0.60, 0.56, { nu: 12, nv: 2, shape: SHAPE.poly(6), amp: 0.03, bevel: 0.02, jag: 0.2, y: -1.4, cap: "top", soft: true }); }
            S.slab(X(a, R + 0.28), Z(a, R + 0.28), 3.25, 0.9, a, H * 0.8);
            // iron spikes that lean out, and a bar across
            for (const i of [-1, 1]) { const b = a + i * 0.062; S.arc([X(b, R - 0.4), 0.6, Z(b, R - 0.4)], [X(b, R + 1.2), H * 0.7, Z(b, R + 1.2)], [X(b, R + 2.6), H * 1.22, Z(b, R + 2.6)], 0.19, 0.03, { mat: 2, nu: 5, nv: 5, amp: 0, cap: "none" }); }
            S.block(X(a, R - 0.78), H * 0.5, Z(a, R - 0.78), 3.2, 0.14, 0.09, a, 0, { mat: 2, nu: 8, nv: 1, amp: 0 });
            S.block(X(a, R + 0.2), 0.22, Z(a, R + 0.2), 2.9, 0.34, 0.95, a, 0, { mat: 0, nu: 14, nv: 1, amp: 0.1, glow: (t, th) => (S.r(k) > 0.45 ? 0.55 * pow4(abs(sin(th * 3))) : 0) });
        },
        tower(S, a, H, k) {
            const x = X(a, R), z = Z(a, R);
            S.seat(x, z, 2.6);
            for (let i = 0; i < 13; i++) { const b = i * 2.4, d = 0.62 * Math.sqrt(i); S.shaft(x + cos(b) * d, z + sin(b) * d, H + 5 - d * 1.7 + S.r(i + k) * 1.2, 0.66, 0.62, { nu: 12, nv: 2, shape: SHAPE.poly(6), amp: 0.03, bevel: 0.02, jag: 0.25, y: -1.4, cap: "top", soft: true }); }
            S.drum(x, z, 2.65, H + 1.5);
            hoop(S, x, H * 0.55, z, 2.75, 0.16, { nu: 4 }); hoop(S, x, H + 1.4, z, 2.35, 0.13, { nu: 4 });
            for (let i = 0; i < 6; i++) { const b = i * TAU / 6; S.arc([x + cos(b) * 2.3, H + 1.4, z + sin(b) * 2.3], [x + cos(b) * 3.3, H + 3.4, z + sin(b) * 3.3], [x + cos(b) * 2.1, H + 6.6, z + sin(b) * 2.1], 0.17, 0.03, { mat: 2, nu: 5, nv: 6, amp: 0, cap: "none" }); }
        },
        gateTower(S, a, side, H) {
            const x = X(a, R), z = Z(a, R);
            S.seat(x, z, 2.6);
            for (let i = 0; i < 13; i++) { const b = i * 2.4 + 0.5, d = 0.62 * Math.sqrt(i); S.shaft(x + cos(b) * d, z + sin(b) * d, H + 6.5 - d * 1.5 + S.r(i) * 1.0, 0.66, 0.62, { nu: 12, nv: 2, shape: SHAPE.poly(6), amp: 0.03, bevel: 0.02, jag: 0.25, y: -1.4, cap: "top", soft: true }); }
            S.drum(x, z, 2.65, H + 3);
            S.shaft(x, z, H + 4.6, 1.15, 0.9, { nu: 9, nv: 6, mat: 0, amp: 0.15, y: 0.4, glow: (t) => 0.9 - 0.4 * t });
            for (const h of [1.6, 4.6, H + 2.4]) hoop(S, x, h, z, 2.75 - h * 0.04, 0.17, { nu: 4 });
            // iron jaws over the way in
            for (let i = 0; i < 3; i++) S.arc([x - side * 1.4, H + 1.6 + i * 1.3, z + (i - 1) * 0.6], [side * 2.4, H + 5.2 + i * 1.1, z + (i - 1) * 0.6], [side * 0.5, H + 2.4 + i * 1.6, z + (i - 1) * 0.6], 0.36, 0.04, { mat: 2, nu: 6, nv: 9, amp: 0, cap: "none" });
        },
        leaf(S, s, w, H) {
            const x = s * w / 2, z = -R;
            for (let i = 0; i < 6; i++) { const u = s * (0.32 + i * 0.74); S.shaft(u, z, H + 0.7, 0.14, 0.12, { mat: 2, nu: 6, nv: 2, amp: 0, y: 0 }); S.shaft(u, z, H + 1.5, 0.22, 0.01, { mat: 2, nu: 4, nv: 1, amp: 0, y: H + 0.6, cap: "none" }); }
            for (const h of [0.6, H * 0.34, H * 0.66, H]) S.block(x, h, z, w / 2, 0.16, 0.24, 0, 0, { mat: 2, nu: 8, nv: 1, amp: 0 });
            S.block(x, H * 0.5, z - 0.1, w * 0.30, H * 0.20, 0.16, 0, 0, { mat: 2, nu: 14, nv: 2, amp: 0.02, glow: (t, th) => 0.8 * pow4(abs(sin(th * 2.5))) });
        },
        keep(S, x, z, H) {
            S.seat(x, z, 4.6);
            for (let i = 0; i < 16; i++) { const b = i * TAU / 16; S.shaft(x + cos(b) * 3.8, z + sin(b) * 3.8, 3 + 5 * S.r(i + 3), 0.8, 0.76, { nu: 12, nv: 2, shape: SHAPE.poly(6), amp: 0.03, bevel: 0.02, jag: 0.3, y: -1.5, cap: "top", soft: true }); }
            S.drum(x, z, 4.45, 5);
            // the stack: brick, hooped with iron, slit, alight inside
            S.shaft(x, z, H, 3.1, 1.75, { mat: 1, nu: 18, nv: 16, amp: 0.14, freq: 0.7, y: -1, rad: (t) => 3.1 - 1.5 * Math.pow(t, 0.7) + (t > 0.93 ? 0.4 : 0) });
            for (const q of [0.28, 0.5, 0.72, 0.94]) hoop(S, x, H * q, z, 3.35 - 1.45 * Math.pow(q, 0.7), 0.17, { nu: 5, nv: 24 });
            for (let i = 0; i < 6; i++) for (const q of [0.36, 0.60]) { const b = i * TAU / 6 + q * 3, r = 3.12 - 1.5 * Math.pow(q, 0.7); S.block(x + cos(b) * r, H * q, z + sin(b) * r, 0.12, H * 0.055, 0.26, b, 0, { mat: 2, nu: 8, nv: 2, amp: 0, glow: () => 1 }); }
            flame(S, x, H - 0.4, z, 3.6);
            for (let i = 0; i < 5; i++) { const b = i * TAU / 5; S.arc([x + cos(b) * 1.8, H - 1, z + sin(b) * 1.8], [x + cos(b) * 3.8, H + 1.6, z + sin(b) * 3.8], [x + cos(b) * 2.2, H + 5, z + sin(b) * 2.2], 0.26, 0.03, { mat: 2, nu: 5, nv: 7, amp: 0, cap: "none" }); }
        },
        camp(S, k) {
            for (let i = 0; i < 4; i++) {
                const a = (66 + i * 61 + k * 9) * DEG, x = X(a, 26.3), z = Z(a, 26.3); S.seat(x, z, 1.5);
                if (i & 1) { S.rock(x, 0.2, z, 1.5, 0.75, { mat: 0, nu: 11, nv: 7, glow: (t, th) => 0.7 * pow4(abs(sin(th * 2 + t * 4))) }); continue; }
                // an iron cage on a post
                for (let j = 0; j < 7; j++) { const b = j * TAU / 7; S.shaft(x + cos(b) * 0.75, z + sin(b) * 0.75, 2.3, 0.06, 0.06, { mat: 2, nu: 5, nv: 1, amp: 0, y: -0.2, soft: true }); }
                for (const h of [0.15, 1.2, 2.3]) hoop(S, x, h, z, 0.77, 0.07, { nu: 4, soft: true }); S.block(x, 1.1, z, 0.74, 1.2, 0.74, 0, 0, { mat: 2, nu: 4, nv: 1, amp: 0, taper: 0.99 });
            }
        },
        pillar(S) {
            for (let i = 0; i < 7; i++) { const b = i * TAU / 6, d = i ? 0.62 : 0; S.shaft(cos(b) * d, sin(b) * d, 8.4 - (i ? 0.6 + 1.6 * S.r(i) : 0), 0.5, 0.47, { nu: 12, nv: 3, shape: SHAPE.poly(6), amp: 0.03, bevel: 0.02, jag: 0.2, y: -1 }); }
            for (const h of [1.4, 4.2, 6.6]) hoop(S, 0, h, 0, 1.18, 0.14, { nu: 4 });
        },
        post: (S, x, z, h) => S.shaft(x, z, h, 0.42, 0.40, { mat: 0, nu: 12, nv: 2, shape: SHAPE.poly(6), amp: 0.02, y: -0.8 }),
        torch: (S) => { for (let i = 0; i < 3; i++) { const b = i * TAU / 3; S.arc([cos(b) * 0.95, -0.3, sin(b) * 0.95], [cos(b) * 0.25, 0.7, sin(b) * 0.25], [cos(b) * 0.75, 1.6, sin(b) * 0.75], 0.10, 0.07, { mat: 2, nu: 5, nv: 6, amp: 0 }); } S.shaft(0, 0, 1.2, 0.30, 0.24, { mat: 0, nu: 8, nv: 2, amp: 0.03 }); bowl(S, 0, 1.2, 0, 0.95, 0.55, { nu: 8 }); },
    },
};
function pow4(v) { return v * v * v * v; }

/** Eleven stretches of wall a side: which are towers. */
const TOWERS = new Set([3, 7, 10]);

/** Sculpt one hold into S (its yard round the origin, the gate at -z). */
export function sculptHold(S, realm, variant, twist) { for (const _ of holdSteps(S, realm, variant, twist)) void _; return S; }

/** The same in small steps, so that a frame never waits for a whole wall. */
export function* holdSteps(S, realm, variant, twist) {
    const L = LAND[realm], V = PLAN[variant % 6], H = V.H;
    S.reset(); S.seed = 700 + variant * 31 + realm.length * 7; S.auto = true;
    S.part(0);
    for (const side of [-1, 1]) {
        for (let k = 0; k < 11; k++) {
            const a = side * (25 + 12 * k) * DEG, id = side * (k + 1), n = k + (side > 0 ? 20 : 0);
            if (TOWERS.has(k)) L.tower(S, a, H * (k === 10 ? 0.8 : 1), n);
            else if (id === V.gap) {
                // the wall is down here: another way in, and out
                for (let i = 0; i < 6; i++) { const b = a + (S.r(i + 60) - 0.5) * 0.18, r = R + (S.r(i + 66) - 0.5) * 6; S.seat(X(b, r), Z(b, r), 0.6).rock(X(b, r), 0.02, Z(b, r), 0.30 + 0.2 * S.r(i + 70), 0.7, { mat: realm === "cold" ? 1 : 0, nu: 8, nv: 5 }); }
            } else L.wall(S, a, H * (1 - V.rag * S.r(n + 40)), n);
            yield 0;
        }
        L.gateTower(S, side * 14.2 * DEG, side, H);
        yield 0;
    }
    // the gate: two leaves, each falls inward about its foot
    for (const s of [-1, 1]) { S.seat(0, -R, 2.5).part(P.GATE + (s > 0 ? 1 : 0), s * 2.35, 0.1, -R); L.leaf(S, s, 4.7, H); yield 0; }
    S.part(0).spot("gate", 0, 0, -R, 0);
    const ka = V.keep * 165 * DEG;
    L.keep(S, X(ka, R + 4), Z(ka, R + 4), V.keepH);
    yield 0;
    L.camp(S, variant);
    yield 0;

    // four fire bowls on the way round
    for (let i = 0; i < 4; i++) {
        const a = 0.78 + i * PI / 2, x = X(a, 20), z = Z(a, 20);
        const S2 = shifted(S, x, z);
        S.part(0).seat(x, z, 0.8); L.torch(S2); S.spot("torch", x, 0, z);
        S.part(P.FIRE + i, x, 1.5, z); flame(S, x, 1.6, z, 1.15, i); S.part(0);
        yield 0;
    }
    // balconies with a watch fire, on the two towers a side
    const ledges = twist === "ledges";
    [-3, 3, -7, 7].forEach((k, i) => {
        const a = Math.sign(k) * (25 + 12 * abs(k)) * DEG, x = X(a, R - 3.1), z = Z(a, R - 3.1), h = 4.4;
        if (!ledges) return;
        S.seat(x, z, 1.4); L.post(S, x, z, h); S.block(X(a, R - 2.8), h, Z(a, R - 2.8), 1.35, 0.22, 1.45, a, 0, { mat: 1, nu: 16, nv: 1, amp: 0.04 });
        bowl(S, x, h + 0.2, z, 0.8, 0.45); S.spot("ledge", x, h + 0.2, z, a);
        S.part(P.WATCH + i, x, h, z); flame(S, x, h + 0.45, z, 1.0, i); S.part(0);
    });
    if (twist === "chains") for (let i = 0; i < 3; i++) {
        const a = 1 + i * 2.1, x = X(a, 17), z = Z(a, 17);
        S.seat(x, z, 1.4).part(P.PILLAR + i, x, 0, z); L.pillar(shifted(S, x, z)); S.spot("pillar", x, 0, z, a);
        S.part(P.CHAIN + i, 0, 3, 0); chain(S, [x * 0.94, 5.9, z * 0.94], [X(a, 1.5), 3.0, Z(a, 1.5)], 1.1, { size: 0.55 }); S.part(0);
        yield 0;
    }
    if (twist === "bell") {
        const z = 16;
        S.seat(0, z, 2.6);
        for (const s of [-1, 1]) { L.post(S, s * 2.2, z, 6.9); L.post(S, s * 2.9, z + 1.0, 3.2); }
        S.block(0, 7.1, z, 3.1, 0.34, 0.42, 0, 0, { mat: realm === "cold" ? 3 : 1, nu: 14, nv: 2, amp: 0.04 });
        S.part(P.BELL, 0, 6.7, z);
        S.loft({ nu: 18, nv: 14, cap: "none", mat: 2, amp: 0.01, ref: [1, 0, 0], path: (t, p) => { p[0] = 0; p[1] = t < 0.72 ? 6.6 - t / 0.72 * 2.5 : 4.1 + (t - 0.72) / 0.28 * 1.6; p[2] = z; },
            rad: (t) => { const u = t / 0.72; return t < 0.72 ? 0.22 + 0.62 * Math.pow(min(1, u * 2.2), 0.6) + 0.50 * u * u * u : 1.16 * (1 - (t - 0.72) / 0.28 * 0.9); } });
        hoop(S, 0, 4.35, z, 1.22, 0.06, { nv: 20 }); S.shaft(0, z, 5.4, 0.06, 0.06, { mat: 2, nu: 5, nv: 1, amp: 0, y: 3.9 }); S.rock(0, 3.85, z, 0.24, 1, { mat: 2, nu: 8, nv: 5, amp: 0 });
        S.part(0).spot("bell", 0, 5.2, z);
    }
    yield 0;
    // what binds the stone: a collar, and chains to stakes in the ground
    S.seat(0, 0, 1.6).part(P.SHACKLE, 0, 0, 0);
    hoop(S, 0, 2.3, 0, 1.75, 0.17, { tilt: 0.12, nv: 24, soft: true }); hoop(S, 0, 3.2, 0, 1.45, 0.12, { tilt: -0.2, nv: 22, soft: true });
    for (let i = 0; i < 5; i++) {
        const a = 0.5 + i * TAU / 5, x = X(a, 6.2), z = Z(a, 6.2);
        chain(S, [X(a, 1.6), 2.6, Z(a, 1.6)], [x, 0.55, z], 0.35, { size: 0.34 });
        S.shaft(x, z, 0.95, 0.24, 0.10, { mat: 2, nu: 5, nv: 2, amp: 0, y: -0.8, lx: X(a, 0.25), lz: Z(a, 0.25), soft: true });
    }
    yield 0;
    // cloth: on the gate towers, on the walls' towers, and one that reads from afar
    S.part(P.BANNER, 0, 0, 0);
    for (const s of [-1, 1]) {
        const a = s * 14.2 * DEG, x = X(a, R), z = Z(a, R) - 2.75;
        S.seat(X(a, R), Z(a, R), 2.4).cloth([x - 0.95, H + 2.2, z], [x + 0.95, H + 2.2, z], 5.4, { swallow: 1 });
        for (const k of [3, 7]) { const b = s * (25 + 12 * k) * DEG, tx = cos(b), tz = sin(b), r = R - 2.75; S.seat(X(b, R), Z(b, R), 2.6).cloth([X(b, r) - tx * 0.8, H + 1.2, Z(b, r) - tz * 0.8], [X(b, r) + tx * 0.8, H + 1.2, Z(b, r) + tz * 0.8], 4.2, { swallow: 1 }); }
    }
    { const x = X(ka, R + 4), z = Z(ka, R + 4), h = V.keepH * 0.66, r = realm === "sand" ? 3.0 : 3.6; S.seat(x, z, 4.4).cloth([x - 1.7, h, z - r], [x + 1.7, h, z - r], V.keepH * 0.36, { nu: 9, nv: 12, swallow: 1 }); }
    S.part(0);
    for (let i = 0; i < 6; i++) { const a = (150 + i * 12) * DEG; S.spot("spawn", X(a, 24), 0, Z(a, 24), a + PI); }
}

/** A view of the kit whose origin is at (x, z): for pieces written round 0. */
function shifted(S, x, z) {
    return {
        r: (k) => S.r(k),
        loft(o) { S.loft({ ...o, path: (t, p) => { o.path(t, p); p[0] += x; p[2] += z; } }); return this; },
        shaft(a, b, ...q) { S.shaft(a + x, b + z, ...q); return this; },
        block(a, y, b, ...q) { S.block(a + x, y, b + z, ...q); return this; },
        rock(a, y, b, ...q) { S.rock(a + x, y, b + z, ...q); return this; },
        arc(a, b, c, ...q) { const m = (v) => [v[0] + x, v[1], v[2] + z]; S.arc(m(a), m(b), m(c), ...q); return this; },
    };
}

/* ------------------------------------------------------------------ */

const fall = (t) => { // a slab that falls and rocks once
    const u = min(1, t), b = t > 1 ? max(0, sin(min(1, (t - 1) / 0.35) * PI)) * 0.07 : 0;
    return u * u * (1 - b);
};

/** Time a frame may give to raising a hold, ms. */
const BUILD_MS = 4;

class Hold {
    constructor(own, realm, variant, o) {
        const T = own.ctx.terrain;
        this.own = own; this.id = o.id; this.realm = realm; this.variant = variant; this.free = !!o.free;
        this.x = o.x; this.z = o.z; this.y = T.heightAt(o.x, o.z); this.yaw = o.yaw || 0; this.r = R;
        const D = HOLDS[realm] && HOLDS[realm][o.id];
        this.twist = D ? D.twist : "";
        this.built = false;
        this.gates = []; this.pillars = []; this.ledges = []; this.torches = []; this.spawns = []; this.bell = null;
        this.anchor = { x: this.x, y: this.y + 3, z: this.z };
        this.storm = this.free ? 0 : 1; this.tear = 0;
        this.form = null;
        // clocks: -1 has not happened, >= 0 seconds since
        this._gate = this.free ? 9 : -1; this._pil = [-1, -1, -1].map(() => (this.free ? 9 : -1));
        this._lit = [0, 0, 0, 0]; this._want = [0, 0, 0, 0]; this._watch = [1, 1, 1, 1];
        if (this.free) { this._lit.fill(1); this._want.fill(1); this._watch.fill(0); }
        this._bell = 0; this._freeT = this.free ? 99 : -1;
        this._busy = true;
    }

    _wake() { this._busy = true; }

    openGate() { if (this._gate < 0) { this._gate = 0; this._shut(P.GATE); this._shut(P.GATE + 1); this._wake(); this.own.say("gate", this.gates[0] || this.anchor); } }

    breakPillar(i) { if (this._pil[i] < 0) { this._pil[i] = 0; this._shut(P.PILLAR + i); this._wake(); this.own.say("pillar", this.pillars[i] || this.anchor); } }

    lightTorch(i) { if (this._want[i] !== 1) { this._want[i] = 1; this._wake(); } }

    douse(i) { this._want[i] = 0; this._wake(); }

    /** A watch bowl was shot out. */
    blind(x, z) {
        let b = -1, bd = 9;
        this.ledges.forEach((q, i) => { const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; b = i; } });
        if (b >= 0) { this._watch[b] = 0; this._wake(); }
    }

    ringBell() { this._bell = 1; this._wake(); if (this.bell) this.own.say("bell", this.bell); }

    /** The anchor wakes: chains drop, the storm tears open, the cloth is yours. */
    release(instant) {
        if (this.free) return;
        this.free = true; this._freeT = instant ? 99 : 0;
        this.openGate();
        for (let i = 0; i < 3; i++) this.breakPillar(i);
        this._want.fill(1); this._watch.fill(0);
        if (instant) { this._gate = 9; this._pil.fill(9); this._lit.fill(1); this.storm = 0; }
        this.own._stone(this, instant);
        this._wake();
        if (!instant) this.own.say("release", this.anchor);
    }

    _shut(part) { if (this.form && this.built) this.form.unsolid(part); }

    /** The sculpture is up: take its places over and catch up with what has happened. */
    _ready(spots) {
        const take = (list, k) => { list.length = 0; for (const s of spots[k] || []) list.push(s); };
        take(this.gates, "gate"); take(this.pillars, "pillar"); take(this.ledges, "ledge"); take(this.torches, "torch"); take(this.spawns, "spawn");
        for (const g of this.gates) g.yaw = this.yaw;
        this.bell = spots.bell ? spots.bell[0] : null;
        this.built = true;
        if (this._gate >= 0) { this._shut(P.GATE); this._shut(P.GATE + 1); }
        for (let i = 0; i < 3; i++) if (this._pil[i] >= 0) this._shut(P.PILLAR + i);
        this._pose(0);
    }

    /** @returns {boolean} still moving */
    _pose(dt) {
        const F = this.form, c = cos(this.yaw), s = sin(this.yaw);
        let busy = false;
        const run = (t, end) => { if (t < 0 || t >= end) return t; busy = true; return t + dt; };
        this._gate = run(this._gate, 3);
        // the leaves fall into the yard, about the line of the gate
        const g = this._gate < 0 ? 0 : fall(this._gate / 0.75) * 1.52, sunk = this._gate > 1.4 ? -0.35 * min(1, (this._gate - 1.4) / 1.5) : 0;
        F.pose(P.GATE, g, c, s, sunk, this._gate < 0 ? 1 : 0.3); F.pose(P.GATE + 1, max(0, g - (this._gate > 0 && this._gate < 1 ? 0.06 : 0)), c, s, sunk, this._gate < 0 ? 1 : 0.3);
        for (let i = 0; i < 3; i++) {
            const t = this._pil[i] = run(this._pil[i], 4), a = this.yaw + 1 + i * 2.1;
            // away from the stone: the axis is the tangent
            const q = t < 0 ? 0 : fall(t / 1.5) * 1.54, d = t > 2 ? -1.1 * min(1, (t - 2) / 2) : 0;
            F.pose(P.PILLAR + i, -q, cos(a), sin(a), d, 1);
            F.pose(P.CHAIN + i, 0, 1, 0, t < 0 ? 0 : -9 * min(1, t * t * 0.9), t < 0 ? 1 : 0);
        }
        for (let i = 0; i < 4; i++) {
            const e = this._want[i] - this._lit[i];
            if (abs(e) > 0.004) { this._lit[i] += e * min(1, dt * 5); busy = true; } else this._lit[i] = this._want[i];
            F.pose(P.FIRE + i, 0, 1, 0, this._lit[i] < 0.02 ? -40 : -1.4 * (1 - this._lit[i]), this._lit[i]);
            F.pose(P.WATCH + i, 0, 1, 0, this._watch[i] ? 0 : -40, this._watch[i]);
        }
        if (this._bell > 0) { this._bell = max(0, this._bell - dt / 4); busy = true; }
        F.pose(P.BELL, this.free ? 0 : sin(this.own.t * 4.2) * 0.42 * this._bell, c, s, 0, 1);
        const f = this._freeT = run(this._freeT, 12);
        F.pose(P.SHACKLE, 0, 1, 0, f < 0 ? 0 : -7 * min(1, max(0, f - 0.15) ** 2 * 1.4), f < 0 ? 1 : 0);
        // their cloth drops, yours goes up
        const down = f < 0 ? 0 : f < 1.2 ? f / 1.2 : f < 2.2 ? 1 : max(0, 1 - (f - 2.2) / 1.6);
        F.pose(P.BANNER, 0, 1, 0, -14 * down * down, 1);
        F.own.value = f > 1.6 ? 1 : 0;
        const t = this.free ? 0 : 1;
        if (this.storm !== t) {
            this.tear = f < 0 ? 0 : min(1, f / 5); this.storm = f > 5 ? 0 : 1 - this.tear * this.tear;
            busy = true;
        }
        return busy;
    }
}

export class StrongholdForms {
    /** @param {Record<string, any>} ctx terrain, crystals, landmarks, solids, shrine, rig, character */
    constructor(ctx, depth) {
        this.ctx = ctx; this.depth = depth || null;
        /** @type {Hold[]} */
        this.list = []; this.t = 0;
        this._pool = []; this._queue = []; this._sc = new FormSculpt(); this._gen = null;
        this.stats = { ms: 0, verts: 0, drawn: 0 };
        ctx.strongholdForms = this;
        this._storms();
        if (ctx.bus) ctx.bus.on("stronghold:object", (d) => { if (d && d.kind === "look") { const h = this.at(d.id); if (h) h.blind(d.x, d.z); } });
    }

    say(what, at) { if (this.ctx.bus) this.ctx.bus.emit("form:" + what, { x: at.x, y: at.y, z: at.z }); }

    _storms() {
        const nu = 40, nv = 14, pos = [], idx = [], c = this.ctx.crystals;
        for (let s = 0; s < 2; s++) for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
            const n = pos.length / 3; pos.push(i / nu, j / nv, s);
            if (i < nu && j < nv) idx.push(n, n + 1, n + nu + 1, n + 1, n + nu + 2, n + nu + 1);
        }
        const g = this._sg = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx);
        this._look = { uStormLo: { value: new THREE.Vector3() }, uStormHi: { value: new THREE.Vector3() }, uStormVein: { value: new THREE.Vector3() } };
        this.storms = [];
        for (let i = 0; i < 6; i++) {
            const u = Object.assign({}, c.material.uniforms, this._look, { uStormAt: { value: new THREE.Vector4() }, uStorm: { value: new THREE.Vector4(0, 0, 11, i * 3.7) } });
            const m = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: shader(stormVertex), fragmentShader: shader(stormFragment), uniforms: u, side: THREE.DoubleSide, transparent: true, depthWrite: false }));
            m.name = "strongholdStorm"; m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; m.renderOrder = 2;
            c.scene.add(m); this.storms.push(m);
        }
    }

    get warmUpMeshes() { if (!this._pool.length) this._pool.push(this._mesh()); return [this._pool[0].mesh, this.storms[0]]; }

    _mesh() {
        const F = new FormMesh(this.ctx, { name: "stronghold", cascades: 2, range: FAR.balanced });
        if (this.depth) F.registerPrepass(this.depth);
        return F;
    }

    build(realm, variant, o) {
        const h = new Hold(this, realm, variant, o);
        h.form = this._pool.pop() || this._mesh();
        h.form.reset();
        this.list.push(h); this._queue.push(h);
        this._stone(h, true);
        const q = STORM[realm], L = this._look;
        L.uStormLo.value.fromArray(q.lo); L.uStormHi.value.fromArray(q.hi); this._vein = q.vein;
        return h;
    }

    /** The anchor stone of this hold sleeps or wakes. */
    _stone(h, now) { const s = this.ctx.shrine; if (s && s.setFree) s.setFree(SHRINE_IDS.indexOf(h.id), h.free, now); }

    at(id) { for (let i = 0; i < this.list.length; i++) if (this.list[i].id === id) return this.list[i]; return null; }

    clear() {
        for (const h of this.list) { h.form.reset(); this._pool.push(h.form); h.form = null; h.built = false; }
        this.list.length = 0; this._queue.length = 0; this._gen = null;
        for (const m of this.storms) m.visible = false;
    }

    /** Everything now, for the tests. */
    finish() { while (this._gen || this._queue.length) this._next(1e9); }

    *_raise(h) {
        const S = this._sc;
        yield* holdSteps(S, h.realm, h.variant, h.twist);
        const spots = yield* h.form.standSteps(S, h.x, h.z, h.yaw, { tag: "stronghold" });
        yield 0;
        h.form.upload();
        h._ready(spots);
        this.stats.verts = max(this.stats.verts, h.form.verts);
        S.reset();
    }

    /** Work at the nearest hold for about `budget` ms. */
    _next(budget) {
        const c = this.ctx.character, q = this._queue, t0 = performance.now();
        if (!this._gen) {
            if (c) q.sort((a, b) => Math.hypot(a.x - c.position.x, a.z - c.position.z) - Math.hypot(b.x - c.position.x, b.z - c.position.z));
            this._gen = this._raise(q.shift());
        }
        for (;;) {
            const t1 = performance.now(), done = this._gen.next().done, t2 = performance.now();
            this.stats.ms = max(this.stats.ms, t2 - t1);      // the longest single step
            if (done) { this._gen = null; return; }
            if (t2 - t0 > budget) return;
        }
    }

    update(dt) {
        if (!(dt > 0)) return;
        this.t += dt;
        if (this._gen || this._queue.length) this._next(BUILD_MS);
        const cam = this.ctx.rig && this.ctx.rig.camera, e = cam ? cam.matrixWorld.elements : null;
        const cx = e ? e[12] : 0, cz = e ? e[14] : 0, far = FAR[SET.preset] || FAR.balanced;
        const V = this._look.uStormVein.value, k = this._vein ? emissionGain(0.55, SET) : 0;
        if (k) V.set(this._vein[0] * k, this._vein[1] * k, this._vein[2] * k);
        let drawn = 0;
        for (let i = 0; i < this.list.length; i++) {
            const h = this.list[i], m = this.storms[i], F = h.form;
            if (h.built && h._busy) h._busy = h._pose(dt);
            const dx = h.x - cx, dz = h.z - cz, d = Math.sqrt(dx * dx + dz * dz);
            // near, or in front of the eye
            const ahead = e ? -(dx * e[8] + dz * e[10]) : 1, seen = d < 95 || ahead > d * 0.42;
            F.mesh.visible = h.built && seen && d < far;
            if (F.mesh.visible) drawn++;
            if (!m) continue;
            m.visible = h.storm > 0.01 && d > 34 && seen;
            if (m.visible) {
                m.material.uniforms.uStormAt.value.set(h.x, h.y - 2, h.z, STORM_H);
                const u = m.material.uniforms.uStorm.value; u.x = h.storm; u.y = h.tear;
            }
        }
        for (let i = this.list.length; i < 6; i++) this.storms[i].visible = false;
        this.stats.drawn = drawn;
    }

    dispose() {
        this.clear();
        for (const F of this._pool) F.dispose();
        for (const m of this.storms) { if (m.parent) m.parent.remove(m); m.material.dispose(); }
        this._sg.dispose();
    }
}
