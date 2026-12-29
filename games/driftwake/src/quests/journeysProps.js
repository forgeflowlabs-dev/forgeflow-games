/**
 * WHAT THE SECOND ACTS STAND ON THE GROUND (lane CAMPAIGN): pillars, sleepers,
 * drills, banners, mirrors, sledges, wheels, moulds, vents and the ice itself.
 *
 * Sculpted with the landmarks' kit and lit by the landmarks' own material, so a
 * prop belongs to its land. One mesh, one draw, hidden when nothing runs. Each
 * copy is written once when an activity starts and then only placed: two
 * uniform rows a mark (where, which way; how wide, how tall, glow, roll).
 */
import * as THREE from "three";
import { shader } from "../core/glsl.js";
import { landmarkFragment } from "../shaders/landmark.glsl.js";
import { PREPASS_VS_VARYINGS, PREPASS_EMIT } from "../shaders/prepass.glsl.js";
import { Sculpt, SHAPE } from "../world/wondersSculpt.js";
import { MARKS, MK } from "./journeysMore.js";

const MAX_V = 22000, MAX_I = 120000;

const POINT = /* glsl */`
in vec4 position;   // the piece's own frame; w = row
in vec4 aN;
in vec4 aM;         // cavity, glow, material / 255, seed
uniform vec4 uRowA[${MARKS}];   // x, y, z, yaw
uniform vec4 uRowB[${MARKS}];   // width, height, glow, roll
vec3 turned(vec3 p, vec4 a, vec4 b) {
    float cr = cos(b.w), sr = sin(b.w), cy = cos(a.w), sy = sin(a.w);
    p = vec3(p.x * cr - p.y * sr, p.x * sr + p.y * cr, p.z);
    return vec3(p.x * cy + p.z * sy, p.y, p.z * cy - p.x * sy);
}
vec3 rowPoint(out vec4 A, out vec4 B) {
    int r = int(position.w + 0.5);
    A = uRowA[r]; B = uRowB[r];
    return turned(position.xyz * vec3(B.x, B.y, B.x), A, B) + A.xyz;
}
`;
const beautyVertex = /* glsl */`
#include "lib/common"
` + POINT + /* glsl */`
out vec4 vP;
out vec3 vN;
out vec4 vM;
void main() {
    vec4 A, B;
    vec3 p = rowPoint(A, B);
    vP = vec4(p, p.y - A.y);
    vN = turned(aN.xyz, A, B);
    vM = vec4(aM.x, aM.y * B.z, float(int(aM.z * 255.0 + 0.5) & 3), aM.w);
    gl_Position = uViewProj * vec4(p, 1.0);
}
`;
const depthVertex = /* glsl */`
uniform mat4 lightViewProjection;
` + POINT + /* glsl */`
void main() { vec4 A, B; gl_Position = lightViewProjection * vec4(rowPoint(A, B), 1.0); }
`;
const prepassVertex = /* glsl */`
uniform mat4 viewProjection;
` + POINT + PREPASS_VS_VARYINGS + PREPASS_EMIT + /* glsl */`
void main() { vec4 A, B; prepassEmit(viewProjection * vec4(rowPoint(A, B), 1.0), 0.0); }
`;

/* ------------------------------------------------------------------ *
 * The pieces, in their own frame: metres, y up, +z = the way they face.
 * Materials: Cold 0 ice 1 rock 2 pale metal 3 old wood; Sand 0 sandstone
 * 1 dark brick 2 brass 3 red cloth; Ash 0 basalt 1 brick 2 iron 3 burnt wood.
 * ------------------------------------------------------------------ */

const FORMS = {
    /** Plates of ice heaved up round a thin place, and a lamp on a stake. */
    sounding(S) {
        for (let i = 0; i < 11; i++) {
            const a = i / 11 * Math.PI * 2 + S.r(i) * 0.3, r = 4.6 + S.r(20 + i) * 0.6, h = 0.35 + S.r(40 + i) * 0.55, c = Math.cos(a), s = Math.sin(a);
            S.loft({ nu: 8, nv: 6, cap: "none", mat: 0, amp: 0.07, freq: 1.3, ridge: 0.4, ref: [-s, 0, c], shape: SHAPE.oval(0.4), glow: (t) => 0.7 * (1 - t),
                path: (t, p) => { p[0] = c * (r + t * h * 0.6) - s * t * 0.2; p[1] = -0.4 + t * (h + 0.4); p[2] = s * (r + t * h * 0.6) + c * t * 0.2; }, rad: (t) => 0.62 * Math.pow(1 - t, 0.7) + 0.01 });
        }
        S.shaft(0, 0, 2.4, 0.07, 0.05, { nu: 6, nv: 4, y: -0.6, lx: 0.05, mat: 3, amp: 0.02 });
        S.rock(0.12, 2.5, 0, 0.2, 1.3, { nu: 8, nv: 6, mat: 0, amp: 0.02, glow: () => 1 });
    },
    /** A pillar to ram, leaning on its own rubble. */
    pillar(S, k) {
        const h = 3.4 + S.r(1) * 1.5, lx = (S.r(2) - 0.5) * 0.22, lz = (S.r(3) - 0.5) * 0.22;
        S.shaft(0, 0, h, 1.15, 0.55, { nu: 11, nv: 9, y: -0.8, lx, lz, mat: 0, amp: 0.26, freq: 0.9, ridge: 0.55, jag: 0.7, glow: k ? (t, th) => (Math.sin(th * 3 + t * 9) > 0.72 ? 0.8 * (1 - t) : 0) : (t) => 0.10 * t });
        S.shaft(0.9, 0.35, h * 0.55, 0.62, 0.22, { nu: 8, nv: 6, y: -0.6, lx: lx + 0.12, lz, mat: 0, amp: 0.16, freq: 1.1, ridge: 0.5, jag: 0.4 });
        for (let i = 0; i < 6; i++) { const a = S.r(10 + i) * 6.28, r = 1.2 + S.r(20 + i) * 0.7; S.rock(Math.cos(a) * r, 0.12, Math.sin(a) * r, 0.26 + S.r(30 + i) * 0.26, 0.8, { nu: 8, nv: 5, mat: k ? 0 : i % 2 }); }
    },
    /** One of the people: hooded, with a small lamp held in front. */
    sleeper(S, k) {
        S.figure(0, 0, 1.75 + S.r(1) * 0.2, Math.PI, { mat: k === 1 ? 3 : 1, staff: false, lean: 0.16 });
        S.arc([0.34, 1.12, 0.05], [0.42, 1.0, 0.4], [0.14, 1.0, 0.52], 0.10, 0.07, { nu: 7, nv: 5, mat: k === 1 ? 3 : 1, amp: 0.01 });
        S.rock(0.12, 0.92, 0.56, 0.13, 1.3, { nu: 8, nv: 6, mat: 0, amp: 0.01, glow: () => 1 });
        S.arc([0.05, 1.02, 0.56], [0.12, 1.2, 0.56], [0.19, 1.02, 0.56], 0.02, 0.02, { nu: 5, nv: 5, mat: 2, amp: 0 });
        for (let i = 0; i < 4; i++) { const a = i * 1.7 + 0.5; S.rock(Math.cos(a) * 0.75, 0.0, Math.sin(a) * 0.75, 0.24 + S.r(5 + i) * 0.14, 0.7, { nu: 7, nv: 5, mat: 0 }); }
    },
    /** Three legs, a crown wheel and a screw going down into the ice. */
    drill(S) {
        for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.3, c = Math.cos(a), s = Math.sin(a); S.arc([c * 2.5, -0.4, s * 2.5], [c * 2.0, 2.4, s * 2.0], [c * 0.35, 4.1, s * 0.35], 0.17, 0.13, { mat: 3, nu: 8, nv: 7, amp: 0.03 }); S.rock(c * 2.5, 0.05, s * 2.5, 0.42, 0.6, { nu: 8, nv: 5, mat: 1 }); }
        S.loft({ nu: 14, nv: 26, mat: 2, amp: 0, shape: SHAPE.oval(0.42), twist: 21, cap: "top", path: (t, p) => { p[0] = 0; p[1] = 3.9 - t * 4.3; p[2] = 0; }, rad: (t) => 0.62 * (1 - t * 0.55) });
        S.loft({ nu: 22, nv: 3, mat: 2, amp: 0.02, bevel: 0.1, shape: SHAPE.flute(11, 0.2), path: (t, p) => { p[0] = 0; p[1] = 3.9 + t * 0.34; p[2] = 0; }, rad: () => 1.15 });
        S.rock(0, 4.55, 0, 0.34, 1.1, { nu: 9, nv: 6, mat: 0, amp: 0.02, glow: () => 1 });
        for (let i = 0; i < 9; i++) { const a = i * 0.7, r = 0.9 + S.r(i) * 0.6; S.rock(Math.cos(a) * r, 0.05, Math.sin(a) * r, 0.2 + S.r(9 + i) * 0.24, 0.8, { nu: 7, nv: 5, mat: 0 }); }
    },
    /** A raiders' banner over a heap of what they took. */
    banner(S) {
        S.shaft(0, 0, 6.4, 0.15, 0.09, { nu: 8, nv: 8, y: -0.8, lx: 0.05, mat: 1, amp: 0.03 });
        S.arc([-0.85, 6.05, 0], [0.3, 6.25, 0], [1.5, 6.0, 0], 0.08, 0.06, { nu: 6, nv: 6, mat: 2, amp: 0.01 });
        S.sheet(26, 12, (u, v, p) => {
            const f = u < 0.5 ? 1 : -1, w = (u < 0.5 ? u * 2 : 2 - u * 2) * 2 - 1, y = 5.95 - v * (3.7 - 0.5 * Math.abs(w) * v);
            p[0] = 0.32 + w * (1.05 - v * 0.12); p[1] = y; p[2] = Math.sin(v * 4 + w * 1.3) * 0.22 * v + f * 0.02 + v * 0.25;
        }, { mat: 3, amp: 0.03, amp2: 0, cav: 0.4 });
        S.rock(0.31, 6.62, 0, 0.24, 1.35, { nu: 8, nv: 6, mat: 2, amp: 0.02, glow: () => 0.7 });
        for (let i = 0; i < 4; i++) { const a = i * 1.5 + 0.5; S.block(Math.cos(a) * 1.35, 0.32 + S.r(i) * 0.2, Math.sin(a) * 1.35, 0.5, 0.42, 0.42, a * 1.7, 0.08, { mat: 1, nu: 14, nv: 3 }); }
        for (let i = 0; i < 5; i++) { const a = i * 1.26 + 1.1; S.rock(Math.cos(a) * 1.75, 0.16, Math.sin(a) * 1.75, 0.34, 0.72, { nu: 9, nv: 6, mat: i % 2 ? 3 : 0 }); }
    },
    /** A beam engine on an old fire line. */
    pump(S) {
        for (const x of [-0.75, 0.75]) S.arc([x * 1.5, -0.4, 0], [x * 1.2, 1.8, 0], [x * 0.5, 3.4, 0], 0.24, 0.18, { mat: 2, nu: 8, nv: 7, amp: 0.03 });
        S.arc([0, 3.0, -2.3], [0, 3.95, -0.2], [0, 3.4, 2.3], 0.3, 0.24, { mat: 2, nu: 10, nv: 10, amp: 0.03 });
        S.shaft(0, 2.2, 2.0, 0.72, 0.62, { nu: 14, nv: 6, y: -0.5, mat: 1, amp: 0.05, glow: (t) => (t > 0.86 ? 1 : 0) });
        S.shaft(0, 2.2, 3.4, 0.11, 0.11, { nu: 7, nv: 3, y: 1.7, mat: 2, amp: 0 });
        S.loft({ nu: 20, nv: 3, mat: 2, amp: 0.02, bevel: 0.1, shape: SHAPE.flute(10, 0.16), ref: [0, 1, 0], path: (t, p) => { p[0] = -0.16 + t * 0.32; p[1] = 1.5; p[2] = -2.2; }, rad: () => 1.35 });
        S.shaft(0, -2.2, 1.5, 0.34, 0.22, { nu: 9, nv: 4, y: -0.6, mat: 1, amp: 0.04 });
        for (let i = 0; i < 6; i++) { const a = i * 1.05; S.rock(Math.cos(a) * 2.3, 0.05, Math.sin(a) * 2.6, 0.34 + S.r(i) * 0.2, 0.7, { nu: 8, nv: 5, mat: 0, glow: i % 2 ? () => 0.35 : undefined }); }
    },
    /** A row of broken ice across the way, low enough to clear. */
    ridge(S) {
        for (let i = 0; i < 17; i++) {
            const x = -11 + i * 1.375 + (S.r(i) - 0.5) * 0.8, h = 0.8 + S.r(20 + i) * 1.0, lean = (S.r(40 + i) - 0.5) * 1.3, z = (S.r(60 + i) - 0.5) * 1.1;
            S.loft({ nu: 9, nv: 7, cap: "none", mat: 0, amp: 0.13, freq: 1.0, ridge: 0.5, shape: SHAPE.oval(0.55), ref: [1, 0, 0.2], glow: (t) => 0.55 * (1 - t),
                path: (t, p) => { p[0] = x + lean * t * h; p[1] = -0.9 + t * (h + 0.9); p[2] = z - t * h * 0.5; }, rad: (t) => 0.95 * Math.pow(1 - t, 0.62) + 0.01 });
        }
    },
    /** A slab of the glacier's edge, stood up. */
    slab(S) {
        const h = 4.6 + S.r(1) * 1.8, l = (S.r(2) - 0.5) * 0.4;
        S.loft({ nu: 11, nv: 10, cap: "none", mat: 0, amp: 0.32, freq: 0.6, ridge: 0.6, shape: SHAPE.oval(0.42), ref: [1, 0, 0], glow: (t) => 0.30 * (1 - t),
            path: (t, p) => { p[0] = l * t * h; p[1] = -1.4 + t * (h + 1.4); p[2] = t * h * 0.42; }, rad: (t) => 2.4 * Math.pow(1 - t, 0.5) + 0.02 });
        // it comes up as a row, never alone: lower ones either side, leaning off it
        for (const e of [-1, 1]) {
            const g = h * (0.5 + S.r(5 + e) * 0.32), x = e * (2.7 + S.r(8 + e) * 1.1), z = (S.r(11 + e) - 0.5) * 1.8;
            S.loft({ nu: 9, nv: 7, cap: "none", mat: 0, amp: 0.28, freq: 0.7, ridge: 0.6, shape: SHAPE.oval(0.45), ref: [1, 0, 0], glow: (t) => 0.30 * (1 - t),
                path: (t, p) => { p[0] = x + e * t * g * 0.28; p[1] = -1.2 + t * (g + 1.2); p[2] = z + t * g * 0.35; }, rad: (t) => 1.75 * Math.pow(1 - t, 0.55) + 0.02 });
        }
        S.rock(1.7, 0.2, 1.4, 0.9, 0.9, { nu: 8, nv: 6, mat: 0 }); S.rock(-2.2, 0.15, 1.5, 0.7, 0.9, { nu: 8, nv: 5, mat: 0 });
    },
    /** An old way-stone: a hand cut into it, pointing on. */
    waystone(S) {
        S.block(0, 1.25, 0, 0.62, 1.75, 0.34, 0, 0.05, { mat: 0, nu: 20, nv: 7, taper: 0.22, amp: 0.05 });
        S.rock(0.1, 3.1, 0, 0.36, 0.9, { nu: 10, nv: 7, mat: 2, amp: 0.03, glow: () => 1 });
        S.arc([-0.25, 1.5, 0.37], [0.0, 1.95, 0.42], [0.32, 1.75, 0.37], 0.09, 0.05, { nu: 6, nv: 7, mat: 2, amp: 0.01, glow: () => 0.7 });
        for (let i = 0; i < 5; i++) { const a = i * 1.26; S.rock(Math.cos(a) * 1.05, 0.02, Math.sin(a) * 1.05, 0.34 + S.r(i) * 0.2, 0.6, { nu: 8, nv: 5, mat: 1 }); }
    },
    /** The watch's mirror on its fork, facing +z. */
    mirror(S) {
        S.shaft(0, 0, 1.35, 0.55, 0.3, { nu: 10, nv: 5, y: -0.6, mat: 1, amp: 0.05 });
        for (const x of [-1, 1]) S.arc([x * 0.12, 1.25, 0], [x * 1.75, 1.35, 0], [x * 1.5, 2.95, 0], 0.13, 0.09, { nu: 8, nv: 9, mat: 2, amp: 0.01 });
        S.loft({ nu: 30, nv: 4, mat: 2, amp: 0, amp2: 0, bevel: 0.12, ref: [1, 0, 0], path: (t, p) => { p[0] = 0; p[1] = 2.85; p[2] = -0.12 + t * 0.24; }, rad: () => 1.38, glow: (t) => (t > 0.8 ? 0.55 : 0) });
        S.loft({ nu: 30, nv: 5, mat: 2, amp: 0.01, shape: SHAPE.flute(15, 0.08), cap: "none", ref: [1, 0, 0], path: (t, p) => { p[0] = 0; p[1] = 2.85; p[2] = -0.2 + t * 0.4; }, rad: (t) => 1.44 + 0.12 * Math.sin(t * Math.PI) });
    },
    /** A sledge with a lamp on it, and three who walk beside it. */
    sledge(S, k) {
        for (const x of [-0.85, 0.85]) S.arc([x, 0.12, -2.1], [x, -0.05, 0.6], [x * 0.9, 1.15, 2.3], 0.12, 0.08, { nu: 7, nv: 11, mat: 2, amp: 0.01 });
        S.block(0, 0.5, -0.2, 0.98, 0.10, 1.9, 0, 0, { mat: 1, nu: 16, nv: 3 });
        S.block(0.25, 0.98, -1.1, 0.5, 0.38, 0.5, 0.3, 0.03, { mat: 1, nu: 14, nv: 3 });
        S.rock(-0.35, 0.92, -0.5, 0.42, 0.85, { nu: 10, nv: 7, mat: 3 }); S.rock(0.4, 0.85, 0.1, 0.36, 0.8, { nu: 9, nv: 6, mat: 0 });
        S.shaft(0, 0.85, 3.0, 0.07, 0.06, { nu: 7, nv: 4, y: 0.4, mat: 1, amp: 0.01 });
        S.arc([0, 2.95, 0.85], [0, 3.35, 1.0], [0, 3.05, 1.35], 0.05, 0.04, { nu: 6, nv: 6, mat: 2, amp: 0 });
        S.rock(0, 2.78, 1.36, 0.27, 1.25, { nu: 10, nv: 7, mat: 2, amp: 0.01, glow: () => 1 });
        const at = [[-1.75, 0.9], [1.8, 0.1], [-1.65, -1.4]];
        for (let i = 0; i < 3; i++) S.figure(at[i][0] + S.r(i) * 0.3, at[i][1], (i === 2 && k % 2 ? 1.25 : 1.65) + S.r(9 + i) * 0.2, Math.PI, { mat: i % 2 ? 0 : 3, staff: i === 0, staffMat: 1, lean: 0.2 });
    },
    /** A pressure wheel lying flat on its post. */
    wheel(S) {
        S.shaft(0, 0, 1.25, 0.42, 0.26, { nu: 10, nv: 5, y: -0.6, mat: 1, amp: 0.04 });
        S.loft({ nu: 7, nv: 30, cap: "none", mat: 2, amp: 0.01, ref: [0, 1, 0], path: (t, p) => { const a = t * Math.PI * 2; p[0] = Math.cos(a) * 1.5; p[1] = 1.32; p[2] = Math.sin(a) * 1.5; }, rad: () => 0.13 });
        for (let i = 0; i < 5; i++) { const a = i * 1.2566; S.arc([Math.cos(a) * 0.12, 1.36, Math.sin(a) * 0.12], [Math.cos(a) * 0.8, 1.46, Math.sin(a) * 0.8], [Math.cos(a) * 1.46, 1.32, Math.sin(a) * 1.46], 0.10, 0.08, { nu: 6, nv: 6, mat: 2, amp: 0.01, glow: () => 0.55 }); }
        S.rock(0, 1.46, 0, 0.3, 0.8, { nu: 10, nv: 6, mat: 2, amp: 0.01, glow: () => 1 });
        S.arc([1.2, -0.3, 1.2], [0.8, 0.7, 0.8], [0.25, 0.5, 0.25], 0.2, 0.16, { nu: 8, nv: 7, mat: 2, amp: 0.02 });
    },
    /** A casting mould: a low trough open at both ends, to be ridden through. */
    mould(S) {
        for (const x of [-1, 1]) {
            S.block(x * 2.7, 0.35, 0, 0.42, 0.62, 2.1, 0, x * 0.10, { mat: 1, nu: 18, nv: 4 });
            S.arc([x * 2.6, 0.6, -1.9], [x * 2.9, 2.2, -1.9], [x * 1.7, 3.3, -1.9], 0.20, 0.10, { nu: 8, nv: 9, mat: 2, amp: 0.02, glow: (t) => t });
        }
        S.sheet(18, 5, (u, v, p) => { const f = u < 0.5 ? 1 : 0, w = (u < 0.5 ? u * 2 : 2 - u * 2) * 2 - 1; p[0] = w * 2.35; p[1] = 0.05 + f * 0.09 + Math.abs(w) * 0.12; p[2] = -1.9 + v * 3.8; }, { mat: 0, amp: 0.02, glow: () => 1 });
    },
    /** A cracked throat in the ground. */
    vent(S) {
        for (let i = 0; i < 11; i++) { const a = i / 11 * 6.283 + S.r(i) * 0.25, r = 2.5 + S.r(20 + i) * 0.5; S.rock(Math.cos(a) * r, 0.05, Math.sin(a) * r, 0.42 + S.r(30 + i) * 0.32, 0.62, { nu: 8, nv: 5, mat: 0, glow: (t) => 0.5 * (1 - t) }); }
        for (let i = 0; i < 3; i++) { const a = i * 2.094; S.arc([Math.cos(a) * 2.3, 0.0, Math.sin(a) * 2.3], [Math.cos(a) * 1.4, 0.55, Math.sin(a) * 1.4], [Math.cos(a) * 0.35, 0.22, Math.sin(a) * 0.35], 0.18, 0.12, { nu: 7, nv: 7, mat: 2, amp: 0.02 }); }
    },
    /** A post with something written on it, and a small lamp: the land's own make. */
    post(S, k) {
        if (k === 1) { S.block(0, 0.85, 0, 0.52, 1.25, 0.26, 0, 0.06, { mat: 0, nu: 18, nv: 6, taper: 0.15 }); S.block(0.03, 1.15, 0.27, 0.34, 0.42, 0.03, 0, 0.06, { mat: 1, nu: 12, nv: 3, amp: 0.01, glow: () => 0.35 }); }
        else if (k === 2) { for (const x of [-0.55, 0.55]) S.shaft(x, 0, 1.9, 0.09, 0.08, { nu: 7, nv: 5, y: -0.5, mat: 2, amp: 0.01 }); S.block(0, 1.35, 0.02, 0.62, 0.42, 0.05, 0, 0, { mat: 3, nu: 16, nv: 3, amp: 0.02, glow: () => 0.12 }); }
        else { S.shaft(0, 0, 2.0, 0.11, 0.09, { nu: 7, nv: 6, y: -0.6, lx: 0.05, mat: 3, amp: 0.03 }); S.block(0.05, 1.35, 0.14, 0.34, 0.30, 0.20, 0, 0.05, { mat: 2, nu: 14, nv: 4, amp: 0.02 }); S.rock(0.05, 1.68, 0.14, 0.36, 0.45, { nu: 10, nv: 5, mat: 3, amp: 0.03 }); }
        S.arc([0, 1.95, 0], [0.35, 2.75, 0], [0.62, 2.45, 0.1], 0.05, 0.035, { nu: 6, nv: 8, mat: 2, amp: 0 });
        S.rock(0.62, 2.28, 0.1, 0.15, 1.3, { nu: 8, nv: 6, mat: 0, amp: 0.01, glow: () => 1 });
        for (let i = 0; i < 5; i++) { const a = i * 1.26; S.rock(Math.cos(a) * 0.62, 0.02, Math.sin(a) * 0.62, 0.2 + S.r(i) * 0.14, 0.7, { nu: 7, nv: 5, mat: 1 }); }
    },
    /** Stones piled to a point, for something to hang over. */
    cairn(S) {
        let y = 0.1;
        for (let i = 0; i < 6; i++) { const r = 0.95 - i * 0.14; S.rock((S.r(i) - 0.5) * 0.25, y, (S.r(9 + i) - 0.5) * 0.25, r, 0.42, { nu: 10, nv: 6, mat: i % 3 === 2 ? 0 : 1, amp: r * 0.16 }); y += r * 0.62; }
        for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.4; S.rock(Math.cos(a) * 1.25, 0.05, Math.sin(a) * 1.25, 0.25 + S.r(20 + i) * 0.2, 0.7, { nu: 7, nv: 5, mat: 1 }); }
    },
    /** [M10 MISSION] A person shut in a block of clear ice, up to the shoulders and over. */
    cage(S) {
        for (let i = 0; i < 6; i++) {
            const a = i * 1.047 + S.r(i) * 0.4, c = Math.cos(a), s = Math.sin(a), h = 1.5 + S.r(10 + i) * 1.3;
            S.loft({ nu: 8, nv: 7, cap: "none", mat: 0, amp: 0.10, freq: 1.2, ridge: 0.5, ref: [-s, 0, c], shape: SHAPE.oval(0.5), glow: (t) => 0.30 * (1 - t),
                path: (t, p) => { p[0] = c * (1.0 - t * 0.28); p[1] = -0.5 + t * (h + 0.5); p[2] = s * (1.0 - t * 0.28); }, rad: (t) => 0.52 * Math.pow(1 - t, 0.55) + 0.02 });
        }
        S.figure(0, 0, 1.85, 0, { mat: 3, staff: false, lean: 0.05 });
        for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.5; S.rock(Math.cos(a) * 1.6, 0.02, Math.sin(a) * 1.6, 0.28 + S.r(30 + i) * 0.24, 0.7, { nu: 7, nv: 5, mat: 0 }); }
    },
    /** A way up out of the old road: broken paving heaved round a dark hole. */
    burrow(S) {
        // [M10 CLEAR] it has to be known for what it is from the far side of the yard:
        // a dark heap as high as the rider's chest, black claws over it, a light down the hole
        for (let i = 0; i < 15; i++) {
            const a = i / 15 * 6.283 + S.r(i) * 0.2, r = 2.7 + S.r(20 + i) * 0.7;
            S.block(Math.cos(a) * r, 0.24 + S.r(40 + i) * 0.5, Math.sin(a) * r, 0.55 + S.r(50 + i) * 0.35, 0.22, 0.44, a + S.r(60 + i), 0.05, { mat: i % 3 ? 1 : 0, nu: 12, nv: 3 });
        }
        S.sheet(34, 7, (u, v, p) => {
            const f = u < 0.5 ? 1 : 0, a = (u < 0.5 ? u * 2 : 2 - u * 2) * Math.PI * 2, q = v * 3.6;
            p[0] = Math.cos(a) * q; p[1] = f * (1.45 * Math.sin(Math.min(1, v * 1.2) * Math.PI) * (0.82 + 0.18 * Math.sin(a * 5)) + 0.05) - 0.08; p[2] = Math.sin(a) * q;
        }, { mat: 1, amp: 0.05, freq: 1.2, cav: 0.8 });
        for (let i = 0; i < 6; i++) { const a = i * 1.047 + 0.3, c = Math.cos(a), s = Math.sin(a); S.arc([c * 2.3, 0.1, s * 2.3], [c * 2.0, 2.5 + S.r(70 + i) * 0.7, s * 2.0], [c * 0.5, 2.6 + S.r(70 + i) * 0.7, s * 0.5], 0.26, 0.04, { nu: 7, nv: 9, mat: 1, amp: 0.02 }); }
        S.rock(0, 0.25, 0, 0.85, 0.5, { nu: 12, nv: 7, mat: 2, amp: 0.03, glow: () => 1 });
    },
    /** A piece of a burst anchor, still alight. */
    ember(S) {
        for (let i = 0; i < 6; i++) { const a = i * 1.05; S.rock(Math.cos(a) * 0.38, 0.75 + (S.r(i) - 0.5) * 0.7, Math.sin(a) * 0.38, 0.42 + S.r(9 + i) * 0.24, 1.1, { nu: 8, nv: 6, mat: 0, amp: 0.10, glow: (t) => (i % 2 ? 1 : 0.45) }); }
    },
    /** Where a race begins: two poles, a cloth strung between, a lamp on each. */
    start(S) {
        for (const x of [-2.1, 2.1]) {
            S.shaft(x, 0, 3.9, 0.13, 0.09, { nu: 8, nv: 7, y: -0.8, mat: 3, amp: 0.02 });
            S.rock(x, 4.08, 0, 0.22, 1.25, { nu: 9, nv: 6, mat: 2, amp: 0.01, glow: () => 1 });
            for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.4; S.rock(x + Math.cos(a) * 0.42, 0.05, Math.sin(a) * 0.42, 0.24 + S.r(i) * 0.1, 0.7, { nu: 7, nv: 5, mat: 1 }); }
        }
        S.sheet(34, 7, (u, v, p) => {
            const f = u < 0.5 ? 1 : -1, w = (u < 0.5 ? u * 2 : 2 - u * 2) * 2 - 1;
            p[0] = w * 2.1; p[1] = 3.75 - 0.34 * (1 - w * w) - v * (0.62 + 0.34 * Math.abs(Math.sin(w * 7.5))); p[2] = Math.sin(w * 5) * 0.09 * (v + 0.3) + f * 0.02;
        }, { mat: 3, amp: 0.02, amp2: 0, cav: 0.3 });
    },
    /** What comes out of it. */
    pool(S) {
        S.sheet(40, 7, (u, v, p) => {
            const f = u < 0.5 ? 1 : 0, a = (u < 0.5 ? u * 2 : 2 - u * 2) * Math.PI * 2, q = v * (1 + 0.13 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 7));
            p[0] = Math.cos(a) * q; p[1] = f * (0.10 + 0.10 * (1 - v * v)) - 0.06; p[2] = Math.sin(a) * q;
        }, { mat: 0, amp: 0.02, freq: 1.4,
            // [M10 CLEAR] a dark crust that glows at its lip and in a few seams: all alight it was one flat cream patch
            glow: (u, v) => { const a = (u < 0.5 ? u * 2 : 2 - u * 2) * Math.PI * 2; return 0.06 + 0.42 * v * v * v + 0.22 * Math.max(0, Math.sin(a * 5 + v * 6)) * v; } });
    },
};

/** Form(s) of a kind: [form, first row, rows, variant]. */
const USE = {
    leap: (a) => [["sounding", 0, a.mn, 0]],
    break: (a) => [["pillar", 0, a.need, a.realm === "ash" ? 1 : 0]],
    gather: (a) => [["sleeper", 0, a.need, a.realm === "sand" ? 1 : 0]],
    raid: (a) => [[{ cold: "drill", sand: "banner", ash: "pump" }[a.realm], 0, a.mn, 0]],
    front: () => [["ridge", 0, 6, 0], ["slab", 6, MARKS - 6, 0]],
    search: (a) => [["waystone", 0, a.need, 0]],
    turn: (a) => [["mirror", 0, a.need, 0]],
    convoy: () => [["sledge", 0, 4, 0]],
    loop: () => [["pillar", 8, 3, 1]],
    spin: () => [["wheel", 0, 4, 0]],
    lure: (a) => [["mould", 0, a.mn, 0]],
    wayside: (a) => [[a.form === "person" ? "sleeper" : a.form, 0, 1, a.form === "person" ? (a.realm === "sand" ? 1 : 0) : ["cold", "sand", "ash"].indexOf(a.realm)]],
    vents: () => [["vent", 0, 10, 0], ["pool", 10, 10, 0]],
    // [M10 MISSION] what stands in a stronghold's yard, and what stands about afterwards (world/strongholdsFx.js)
    cages: () => [["cage", 0, 5, 0], ["sleeper", 5, 5, 0]],
    nests: () => [["burrow", 0, 5, 0]],
    engines: () => [["pump", 0, 3, 0]],
    embers: () => [["ember", 0, 8, 0]],
    yard: (a) => [["sleeper", 0, 5, a.realm === "sand" ? 1 : 0], ["start", 5, 3, 0]],
};
const LINGER_S = 5, SINK_S = 1.4;

export class ActProps {
    /** @param {Record<string, any>} ctx crystals (scene, uniforms, shadows), landmarks, terrain */
    constructor(ctx) {
        this._own = null;        // the act whose marks these pieces stand on
        this.terrain = ctx.terrain;
        this.mesh = null; this.kind = ""; this._t = 0; this._gone = 0; this._depth = [];
        this._a = new Float32Array(MARKS * 4); this._b = new Float32Array(MARKS * 4);
        /** How far each mark has come up or fallen, eased. */
        this._k = new Float32Array(MARKS);
        const cr = ctx.crystals;
        if (!cr || !cr.material || !ctx.landmarks || !ctx.landmarks.look) return;
        const base = cr.material.uniforms, rows = this._rows = { uRowA: { value: this._a }, uRowB: { value: this._b } };
        const g = this.geo = new THREE.BufferGeometry();
        /** Pieces left out because the buffer was full (a suite asks that it stays 0). */
        this.over = 0;
        this._aP = new THREE.BufferAttribute(new Float32Array(MAX_V * 4), 4);
        this._aN = new THREE.BufferAttribute(new Int8Array(MAX_V * 4), 4, true);
        this._aM = new THREE.BufferAttribute(new Uint8Array(MAX_V * 4), 4, true);
        this._aI = new THREE.BufferAttribute(new Uint16Array(MAX_I), 1);
        g.setAttribute("position", this._aP); g.setAttribute("aN", this._aN); g.setAttribute("aM", this._aM); g.setIndex(this._aI);
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: shader(beautyVertex), fragmentShader: shader(landmarkFragment),
            uniforms: Object.assign({}, base, ctx.landmarks.look, rows),
            side: THREE.FrontSide, transparent: false, depthTest: true, depthWrite: true, blending: THREE.NoBlending,
        });
        this.material.name = "actProps";
        const m = this.mesh = new THREE.Mesh(g, this.material);
        m.name = "actProps"; m.frustumCulled = false; m.matrixAutoUpdate = false;
        cr.scene.add(m);
        if (cr.shadows && cr.shadows.registerCaster) cr.shadows.registerCaster(m, () => { const q = cr.shadows.makeCasterMaterial(depthVertex, rows); this._depth.push(q); return q; }, 1);
        // Something small to draw at the warm-up, then hidden.
        this._sc = new Sculpt(); this._cache = {};
        this.nv = this.ni = 0; this._copy("pool", 0, 1, 0); this._upload();
        this._b[0] = this._b[1] = 0.01;
        m.visible = true;
    }

    registerPrepass(depth) {
        if (!this.mesh) return;
        const m = depth.makeCasterMaterial(prepassVertex, this._rows);
        this._depth.push(m); depth.registerCaster(this.mesh, m);
    }

    hide() { this.kind = ""; if (this.mesh) this.mesh.visible = false; }

    _build(name, seed, k) {
        const id = name + seed + "." + k;
        if (this._cache[id]) return this._cache[id];
        const S = this._sc;
        S.reset(); S.seed = seed; FORMS[name](S, k);
        return (this._cache[id] = { pos: Float32Array.from(S.pos), nrm: Int8Array.from(S.nrm, (v) => v * 127), mat: Uint8Array.from(S.mat), idx: Uint16Array.from(S.idx) });
    }

    _copy(name, row, n, k) {
        for (let r = 0; r < n; r++) {
            const F = this._build(name, 3 + r % 3, name === "sledge" ? r : k), c = F.pos.length / 3;
            if (this.nv + c > MAX_V || this.ni + F.idx.length > MAX_I) { this.over++; return; }
            for (let i = 0; i < c; i++) {
                const o = (this.nv + i) * 4, P = this._aP.array;
                P[o] = F.pos[i * 3]; P[o + 1] = F.pos[i * 3 + 1]; P[o + 2] = F.pos[i * 3 + 2]; P[o + 3] = row + r;
            }
            this._aN.array.set(F.nrm, this.nv * 4); this._aM.array.set(F.mat, this.nv * 4);
            for (let i = 0; i < F.idx.length; i++) this._aI.array[this.ni + i] = F.idx[i] + this.nv;
            this.nv += c; this.ni += F.idx.length;
        }
    }

    _upload() {
        for (const a of [this._aP, this._aN, this._aM]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.nv * 4); a.needsUpdate = true; }
        this._aI.clearUpdateRanges(); this._aI.addUpdateRange(0, this.ni); this._aI.needsUpdate = true;
        this.geo.setDrawRange(0, this.ni);
    }

    /** @param {any} acts what has just started */
    begin(acts) {
        const U = USE[acts.kind];
        if (!this.mesh) return;
        if (!U) { this.hide(); return; }
        this._own = acts; this.kind = acts.kind; this._gone = 0; this._k.fill(0); this._b.fill(0);
        this.nv = this.ni = 0;
        for (const [f, row, n, k] of U(acts)) this._copy(f, row, n, k);
        this._upload();
        this.mesh.visible = true;
    }

    _row(i, x, y, z, yaw, w, h, glow, roll) {
        const o = i * 4, A = this._a, B = this._b;
        A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = yaw; B[o] = w; B[o + 1] = h; B[o + 2] = glow; B[o + 3] = roll;
    }

    /** @param {number} dt @param {any} acts */
    update(dt, acts) {
        if (!this.kind || !this.mesh) return;
        this._t += dt;
        // when it is over the pieces stand a while, then go back into the ground
        const live = acts.on && acts.kind === this.kind;
        // While a Warden, a trial or a scene has the stage, nobody's act is handed
        // in, with no marks: the pieces still stand where their own act put them.
        if (acts.marks) this._own = acts;
        const own = this._own;
        if (!own) { this.hide(); return; }
        if (!live) { this._gone += dt; if (this._gone > LINGER_S + SINK_S) { this.hide(); return; } }
        const sink = Math.max(0, this._gone - LINGER_S) / SINK_S;
        const M = own.marks, T = this.terrain, K = this._k, t = this._t, kind = this.kind;
        if (!live && acts.on) { this.hide(); return; }
        const ease = (i, to, s) => (K[i] += (to - K[i]) * Math.min(1, dt * s));
        const n = kind === "vents" ? 10 : MARKS;
        for (let i = 0; i < n; i++) {
            const o = i * MK, x = M[o], z = M[o + 1], st = M[o + 2], v = M[o + 3];
            if (x === 0 && z === 0) { this._b[i * 4] = 0; if (kind === "vents") this._b[(i + 10) * 4] = 0; continue; }
            const y = T.heightAt(x, z) - sink * 5;
            switch (kind) {
                case "leap": this._row(i, x, y, z, i, 1, 1, st === 2 ? 0.15 : 0.35 + v * 1.1, 0); break;
                case "break": { const k = ease(i, st === 2 ? 1 : 0, 16); this._row(i, x, y, z, M[o + 4], 1 + k * 0.3, 1 - k * 0.86, 0.8 + k, M[o + 5] > 0 ? Math.sin(t * 46) * 0.03 : 0); break; }
                case "gather": { const k = ease(i, st === 0 ? 0 : 1, 4), bob = st === 1 || st === 3 ? Math.abs(Math.sin(t * 7 + i)) * 0.07 : 0; this._row(i, x, y + bob - (1 - k) * 0.35, z, M[o + 4], 1, 0.78 + k * 0.22, 0.12 + k, (1 - k) * 0.42); break; }
                case "raid": { const k = ease(i, st === 2 ? 1 : 0, 5), shake = st === 2 ? 0 : Math.sin(v * 19) * 0.03; this._row(i, x, y - k * 0.5, z, own.realm === "cold" ? v * (1 - k) * 0.9 : i * 2.1, 1, 1 - k * 0.25, st === 1 ? 1.2 + Math.sin(t * 8) * 0.5 : 0.6 * (1 - k), k * 1.25 + shake); break; }
                case "front": {
                    if (i >= 6) { this._row(i, x, y - (1 - v) * 5, z, M[o + 4], M[o + 5], M[o + 5] * (0.5 + 0.5 * v), 1.2 - v * 0.7, 0); break; }
                    const rx = Math.cos(M[o + 4]) * 9, rz = -Math.sin(M[o + 4]) * 9, l = T.heightAt(x - rx, z - rz), r = T.heightAt(x + rx, z + rz);
                    this._row(i, x, (l + r) / 2 * 0.6 + y * 0.4 - (1 - v) * 2.2, z, M[o + 4], 1, 1, st === 2 ? 0.2 : 1, Math.atan2(r - l, 18)); break;
                }
                case "search": this._row(i, x, y - (1 - v) * 4.2, z, M[o + 4], v > 0 ? 1 : 0, 1, 1, (1 - v) * 0.3); break;
                case "turn": this._row(i, x, y, z, M[o + 4], 1, 1, i <= own.have ? 1.2 : 0.2, 0); break;
                case "convoy": { const f = i * MK, hx = Math.sin(M[f + 4]), hz = Math.cos(M[f + 4]), l = T.heightAt(x - hz, z + hx), r = T.heightAt(x + hz, z - hx); this._row(i, x, y + Math.abs(Math.sin(acts.s * 0.9 + i)) * 0.05, z, M[o + 4], 1, 1, st === 1 ? 0.03 : 0.2 + v * 1.1, Math.atan2(r - l, 2) * 0.7); break; }
                case "wayside": this._row(i, x, y - (1 - Math.min(1, ease(i, 1, 2.5))) * 3, z, M[o + 4], 1, 1, st === 2 ? 0.1 : 1, 0); break;
                case "loop": if (i > 7) { const k = ease(i, M[o + 5], 6); if (k > 0.95) M[o + 5] = 0; this._row(i, x, y, z, i * 2, 0.8, 0.75 + k * 0.2, 0.25 + k * 2, k * Math.sin(t * 40) * 0.05); } break;
                case "cages": {
                    const k = ease(i, st === 2 ? 1 : 0, 9);
                    if (i > 4) this._row(i, x, y - (1 - k) * 0.3, z, M[o + 4], k > 0.02 ? 1 : 0, k, k, 0);
                    else this._row(i, x, y - k * 0.4, z, M[o + 4], k > 0.97 ? 0 : 1 + k * 0.7, 1 - k * 0.93, 0.5 + k, 0);
                    break;
                }
                case "nests": { const k = ease(i, st === 2 ? 1 : 0, 6); this._row(i, x, y - k * 0.35, z, M[o + 4], 1 + k * 0.15, 1 - k * 0.8, st === 2 ? 0 : v < 1.2 ? 2.2 : 1.0 + 0.3 * Math.sin(t * 4 + i), st === 2 ? 0 : Math.sin(t * 31 + i) * (v < 1.2 ? 0.03 : 0)); break; }
                case "engines": { const k = ease(i, st === 2 ? 1 : 0, 6); this._row(i, x, y - k * 0.7, z, M[o + 4], 1, 1 - k * 0.45, st === 2 ? 0.05 : st === 1 ? 1.3 : 0.7 + 0.3 * Math.sin(t * 3 + i), st === 2 ? 0.34 * k : Math.sin(t * 9 + i) * 0.008); break; }
                case "embers": this._row(i, x, y + M[o + 5], z, i + t * (M[o + 5] > 0.1 ? 5 : 0), st === 2 ? 0 : 0.6 + v * 0.55, 0.6 + v * 0.55, 0.15 + v * 1.3, 0); break;
                case "yard": { const k = ease(i, st, 2.2); this._row(i, x, y - (1 - k) * (i > 4 ? 4.6 : 2), z, M[o + 4], k > 0.01 ? 1 : 0, 1, k, i > 4 ? 0 : Math.sin(t * 1.1 + i * 2) * 0.012); break; }
                case "spin": this._row(i, x, y, z, M[o + 4], 1, 1, 0.1 + v * 1.2, 0); break;
                case "lure": { const k = ease(i, st === 2 ? 1 : 0, 3); this._row(i, x, y, z, M[o + 4], 1, 1, (i === own.have ? 0.35 + 0.2 * Math.sin(t * 5) : 0.06) + k * 0.9, 0); break; }
                case "vents": {
                    this._row(i, x, y, z, i * 1.3, 1, 1 - (st === 2 ? 0.35 : 0), st === 2 ? 0.05 : 0.6 + v, 0);
                    const w = st === 2 ? v * 3 : 1.6 + v * 5.2; this._row(i + 10, x, y + 0.08, z, i, w, 1.2, 0.8 + v * 0.7 + (v > 0.78 ? Math.sin(t * 14) * 0.4 : 0), 0); break;
                }
            }
        }
    }

    dispose() {
        if (!this.mesh) return;
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this.geo.dispose(); this.material.dispose(); for (const m of this._depth) m.dispose();
    }
}
