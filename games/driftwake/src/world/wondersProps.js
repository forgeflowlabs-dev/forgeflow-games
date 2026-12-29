/**
 * SMALL THINGS [LANE WORLD]: the hidden places and the markers of the open ride.
 *
 * Same kit and same stone as the landmarks (wondersSculpt.js, landmark.glsl.js),
 * in one small mesh of its own, because it can only be laid out after the
 * trials are. What is stone here is solid (solidForms.js). Built a piece per frame.
 */
import * as THREE from "three";
import { shader } from "../core/glsl.js";
import { landmarkVertex, landmarkFragment, landmarkDepthVertex, landmarkPrepassVertex, landmarkPrepassFragment } from "../shaders/landmark.glsl.js";
import { Sculpt, SHAPE } from "./wondersSculpt.js";
import { solidsOf, standSolids } from "./solidForms.js";

const MAX_V = 26000, MAX_I = 150000;
export const LIFT_ROWS = 12;

export class SmallProps {
    /** @param {Record<string, any>} ctx */
    constructor(ctx) {
        this.ctx = ctx; this.terrain = ctx.terrain;
        this._stone = []; this._later = new Array(LIFT_ROWS).fill(null);
        const cr = ctx.crystals, base = cr.material.uniforms;
        this.lift = { value: new Float32Array(LIFT_ROWS) };
        const g = this.geo = new THREE.BufferGeometry();
        this._aP = new THREE.BufferAttribute(new Float32Array(MAX_V * 4), 4);
        this._aN = new THREE.BufferAttribute(new Int8Array(MAX_V * 4), 4, true);
        this._aM = new THREE.BufferAttribute(new Uint8Array(MAX_V * 4), 4, true);
        this._aI = new THREE.BufferAttribute(new Uint32Array(MAX_I), 1);
        g.setAttribute("position", this._aP); g.setAttribute("aN", this._aN); g.setAttribute("aM", this._aM);
        g.setIndex(this._aI);
        g.setDrawRange(0, 0);
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: shader(landmarkVertex), fragmentShader: shader(landmarkFragment),
            uniforms: Object.assign({}, base, ctx.landmarks.look, { uLmLift: this.lift }),
            side: THREE.FrontSide, transparent: false, depthTest: true, depthWrite: true, blending: THREE.NoBlending,
        });
        this.mesh = new THREE.Mesh(g, this.material);
        this.mesh.name = "worldProps";
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
        this.mesh.visible = false;
        cr.scene.add(this.mesh);
        this._depth = [];
        if (cr.shadows && cr.shadows.registerCaster) {
            cr.shadows.registerCaster(this.mesh, () => {
                const m = cr.shadows.makeCasterMaterial(landmarkDepthVertex, { uTime: base.uTime, uLmLift: this.lift });
                this._depth.push(m);
                return m;
            }, 1);
        }
        this._time = base.uTime;
        this._sc = new Sculpt();
        this.nv = 0; this.ni = 0;
    }

    registerPrepass(depth) {
        const m = depth.makeCasterMaterial(landmarkPrepassVertex, { uTime: this._time, uLmLift: this.lift }, { fragmentSource: landmarkPrepassFragment });
        this._depth.push(m);
        depth.registerCaster(this.mesh, m);
    }

    clear() {
        this.nv = 0; this.ni = 0;
        const Z = this.ctx.solids;
        if (Z) for (let i = 0; i < this._stone.length; i++) Z.remove(this._stone[i]);
        this._stone.length = 0;
        this.lift.value.fill(0); this._later.fill(null);
        this.geo.setDrawRange(0, 0);
        this.mesh.visible = false;
    }

    /**
     * Sculpt one piece and stand it on the ground.
     * @param {(S: Sculpt, k:number)=>void} build @param {number} row lift row (0 = fixed)
     * @returns {boolean} false when the buffers are full
     */
    add(build, x, z, yaw, seed, row = 0, k = 0) {
        const S0 = this._sc, T = this.terrain;
        S0.reset(); S0.seed = seed;
        build(S0, k);
        const n = S0.pos.length / 3;
        if (this.nv + n > MAX_V || this.ni + S0.idx.length > MAX_I) return false;
        const c = Math.cos(yaw), s = Math.sin(yaw), P = this._aP.array, N = this._aN.array, M = this._aM.array;
        const sy = S0.seats.map((q) => {
            const wx = x + q[0] * c - q[1] * s, wz = z + q[0] * s + q[1] * c;
            let lo = T.heightAt(wx, wz);
            for (let a = 0; a < 6; a++) lo = Math.min(lo, T.heightAt(wx + Math.cos(a * 1.05) * q[2], wz + Math.sin(a * 1.05) * q[2]));
            return lo - 0.06 + q[3];
        });
        for (let i = 0; i < n; i++) {
            const lx = S0.pos[i * 3], lz = S0.pos[i * 3 + 2], o = (this.nv + i) * 4;
            const wx = x + lx * c - lz * s, wz = z + lx * s + lz * c;
            const y = S0.pos[i * 3 + 1] + (S0.vSeat[i] >= 0 ? sy[S0.vSeat[i]] : T.heightAt(x, z));
            P[o] = wx; P[o + 1] = y; P[o + 2] = wz; P[o + 3] = y - T.heightAt(wx, wz);
            const nx = S0.nrm[i * 4], nz = S0.nrm[i * 4 + 2];
            N[o] = (nx * c - nz * s) * 127; N[o + 1] = S0.nrm[i * 4 + 1] * 127; N[o + 2] = (nx * s + nz * c) * 127; N[o + 3] = S0.nrm[i * 4 + 3] * 127;
            M[o] = S0.mat[i * 4]; M[o + 1] = S0.mat[i * 4 + 1]; M[o + 2] = S0.mat[i * 4 + 2] + row * 4; M[o + 3] = S0.mat[i * 4 + 3];
        }
        for (let i = 0; i < S0.idx.length; i++) this._aI.array[this.ni + i] = S0.idx[i] + this.nv;
        this.nv += n; this.ni += S0.idx.length;
        // what rises later (a row of its own) is stone once it stands: see `rise`
        if (this.ctx.solids) {
            const R = solidsOf(S0), at = { R, x, z, yaw, sy };
            if (row) this._later[row] = at; else this._stand(at);
        }
        return true;
    }

    _stand(q) { standSolids(this.ctx.solids, q.R, q.x, q.z, q.yaw, 1, (k) => (k >= 0 ? q.sy[k] : this.terrain.heightAt(q.x, q.z)), "prop", this.ctx.landmarks.realm, this.terrain, (id) => this._stone.push(id)); }

    /** The piece on this row has come up: from now on it is solid. */
    rise(row) { const q = this._later[row]; if (q && this.ctx.solids) { this._later[row] = null; this._stand(q); } }

    upload() {
        for (const a of [this._aP, this._aN, this._aM]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.nv * 4); a.needsUpdate = true; }
        this._aI.clearUpdateRanges(); this._aI.addUpdateRange(0, this.ni); this._aI.needsUpdate = true;
        this.geo.setDrawRange(0, this.ni);
        this.mesh.visible = this.ni > 0;
    }

    dispose() {
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this.geo.dispose(); this.material.dispose();
        for (const m of this._depth) m.dispose();
    }
}

/* ------------------------------------------------------------------ *
 * The pieces. Materials per realm (landmarks.js LOOK):
 *   Cold  0 ice, 1 rock, 2 pale metal, 3 old wood
 *   Sand  0 sandstone, 1 dark brick, 2 brass, 3 red cloth
 *   Ash   0 basalt, 1 brick, 2 iron, 3 charred wood
 * ------------------------------------------------------------------ */

/** A pole with a pennant: the lip of a leap, and the feet of a wind gate. */
export function post(S0, k) {
    S0.seat(0, 0, 0.4);
    const h = 3.4 + S0.r(1) * 0.8, lean = (S0.r(2) - 0.5) * 0.16;
    S0.shaft(0, 0, h, 0.11, 0.07, { nu: 7, nv: 5, y: -0.8, lx: lean, lz: 0.05, mat: 3, amp: 0.03 });
    S0.rock(lean * h, h + 0.12, 0.05 * h, 0.17, 1.2, { nu: 7, nv: 5, mat: 0, amp: 0.02, glow: () => 0.9 });
    // the pennant, frayed, blown one way
    const d = k ? -1 : 1;
    S0.sheet(14, 7, (u, v, p) => {
        const s = v * 1.7, side = u < 0.5 ? 1 : -1, w = (u < 0.5 ? u * 2 : 2 - u * 2) - 0.5;
        const ww = 0.42 * (1 - v * 0.75);
        p[0] = lean * h + d * s; p[1] = h - 0.55 + w * ww * 2 - v * v * 0.35; p[2] = 0.05 * h + Math.sin(v * 5) * 0.14 * v + side * 0.012;
    }, { mat: 3, amp: 0.02, amp2: 0, cav: 0.2 });
    for (let i = 0; i < 3; i++) S0.rock((S0.r(5 + i) - 0.5) * 0.9, 0.08, (S0.r(9 + i) - 0.5) * 0.9, 0.2 + S0.r(13 + i) * 0.2, 0.7, { nu: 7, nv: 5, mat: 1 });
}

/** A surfboard, stood or lying. */
function board(S0, x, y, z, len, lean, yaw, o = {}) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cl = Math.cos(lean), sl = Math.sin(lean);
    S0.loft({
        nu: 12, nv: 9, cap: "none", amp: 0.012, mat: 3, ...o, ref: [-sy, 0, cy], shape: SHAPE.oval(0.16),
        path: (t, p) => { const s = (t - 0.12) * len; p[0] = x + cy * sl * s; p[1] = y + cl * s; p[2] = z + sy * sl * s; },
        rad: (t) => 0.02 + 0.30 * Math.pow(Math.sin(Math.PI * Math.min(0.98, 0.10 + t * 0.88)), 0.55),
    });
}

/** A ring of stones and what is left of a fire. */
function hearth(S0, x, z, r, lit) {
    for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2 + S0.r(20 + i) * 0.4;
        S0.rock(x + Math.cos(a) * r, 0.1, z + Math.sin(a) * r, 0.22 + S0.r(30 + i) * 0.1, 0.75, { nu: 7, nv: 5, mat: 1 });
    }
    for (let i = 0; i < 3; i++) {
        const a = i * 1.1 + 0.4, c = Math.cos(a) * r * 0.7, s = Math.sin(a) * r * 0.7;
        S0.arc([x - c, 0.12, z - s], [x, 0.24 + i * 0.07, z], [x + c, 0.12, z + s], 0.09, 0.07, { nu: 6, nv: 5, mat: 3, glow: lit ? (t) => lit * (1 - Math.abs(t - 0.5) * 1.6) : undefined });
    }
}

/** Hidden places: id -> build, lift (m it sits below ground until uncovered). */
export const SECRET_FORMS = {
    // ------------------------------------------------------------- Cold
    camp(S0) {
        S0.seat(0, 0, 2);
        // a tent blown half down, its ridge pole broken
        S0.sheet(18, 8, (u, v, p) => {
            const side = u < 0.5 ? 1 : 0.94, q = (u < 0.5 ? u * 2 : 2 - u * 2) * 2 - 1, sag = Math.sin(v * Math.PI) * 0.35;
            p[0] = -1.6 + q * 1.5 * side; p[1] = (1.9 - v * 0.9 - sag) * (1 - Math.abs(q)) * side - 0.1; p[2] = -1.6 + v * 3.2;
        }, { mat: 3, amp: 0.06, freq: 1.1 });
        S0.shaft(-1.6, -1.75, 2.3, 0.07, 0.05, { nu: 6, nv: 4, mat: 3, amp: 0.02, lx: 0.05 });
        hearth(S0, 1.5, 0.3, 0.6, 0.35);
        for (let i = 0; i < 3; i++) board(S0, 2.6 + i * 0.5, 0, -1.7 + i * 0.22, 2.1 - i * 0.35, 0.12 + i * 0.07, 0.4 + i);
    },
    sleeper(S0) {
        S0.seat(0, 0, 1.4);
        S0.figure(0, 0, 2.0, 0.4, { mat: 1, staff: false, lean: 0.12, y: 0.1 });
        // the ice that took him, open at the front
        S0.loft({ nu: 9, nv: 8, amp: 0.22, freq: 0.8, ridge: 0.5, mat: 0, jag: 0.5, glow: (t) => 0.22 * (1 - t),
            path: (t, p) => { p[0] = 0.3 * t; p[1] = -0.4 + 3.2 * t; p[2] = 1.15; }, rad: (t) => 1.35 - 0.7 * t });
        S0.rock(-1.4, 0.3, 0.2, 0.75, 1.3, { mat: 0 }); S0.rock(1.5, 0.2, 0.3, 0.6, 1.2, { mat: 0 });
        board(S0, 0.95, 0.05, -0.5, 1.9, 0.1, 1.2, { mat: 3 });
    },
    bell(S0) {
        S0.seat(0, 0, 0.8);
        S0.loft({ nu: 20, nv: 12, amp: 0.02, mat: 2, bevel: 0.01,
            path: (t, p) => { p[0] = 0.25 * t; p[1] = 0.1 + 1.9 * t; p[2] = 0; },
            rad: (t) => 1.15 - 0.55 * Math.pow(t, 0.4) - 0.35 * Math.pow(t, 6), glow: (t) => (t < 0.08 ? 0.5 : 0) });
        S0.arc([0.1, 2.0, 0], [0.25, 2.5, 0], [0.4, 2.0, 0], 0.1, 0.1, { nu: 7, nv: 7, mat: 2, amp: 0.01 });
        S0.block(0.25, 2.55, 0, 1.3, 0.12, 0.14, 0.3, 0.1, { mat: 3 });
    },
    boards(S0) {
        for (let i = 0; i < 9; i++) {
            const a = -1.1 + i * 0.275, x = Math.sin(a) * 4.2, z = -Math.cos(a) * 4.2 + 3.4;
            S0.seat(x, z, 0.3);
            board(S0, x, 0, z, 1.25 + S0.r(40 + i) * 0.75, (S0.r(50 + i) - 0.5) * 0.35, a, { mat: i === 4 ? 0 : 3, glow: i === 4 ? () => 0.35 : undefined });
        }
        S0.seat(0, 1.2, 0.4);
        S0.rock(0, 0.12, 1.2, 0.34, 0.7, { mat: 1 });
        S0.rock(0, 0.44, 1.2, 0.12, 1, { nu: 6, nv: 4, mat: 0, glow: () => 1 });
    },
    // ------------------------------------------------------------- Sand
    well(S0) {
        S0.seat(0, 0, 1.4);
        for (let i = 0; i < 12; i++) {
            const a = i / 12 * Math.PI * 2;
            const h = i === 3 || i === 4 ? 0.25 : 0.55 + S0.r(i) * 0.12;
            S0.block(Math.cos(a) * 1.25, h * 0.5, Math.sin(a) * 1.25, 0.22, h * 0.62, 0.36, a, 0, { nu: 12, nv: 2 });
        }
        S0.shaft(-1.5, 0, 2.6, 0.1, 0.08, { nu: 6, nv: 4, mat: 3, amp: 0.02 }); S0.shaft(1.5, 0, 2.5, 0.1, 0.08, { nu: 6, nv: 4, mat: 3, amp: 0.02 });
        S0.arc([-1.8, 2.5, 0], [0, 2.45, 0], [1.8, 2.42, 0], 0.09, 0.08, { nu: 6, nv: 5, mat: 3 });
        S0.arc([0.1, 2.4, 0], [0.1, 1.9, 0], [0.12, 1.45, 0], 0.03, 0.03, { nu: 5, nv: 4, mat: 3, amp: 0 });
        S0.loft({ nu: 12, nv: 4, mat: 2, amp: 0.01, path: (t, p) => { p[0] = 0.12; p[1] = 1.0 + t * 0.45; p[2] = 0; }, rad: (t) => 0.2 + 0.06 * t, glow: (t) => (t > 0.85 ? 0.7 : 0) });
    },
    boat(S0) {
        S0.seat(0, 0, 1.6);
        // a river skiff, half full of sand, its lantern still hanging
        S0.sheet(22, 10, (u, v, p) => {
            const a = u * Math.PI * 2, inn = a > Math.PI ? 0.86 : 1, q = a > Math.PI ? Math.PI * 2 - a : a;
            const t = v * 2 - 1, w = 1.05 * Math.pow(1 - t * t, 0.6) * inn + 0.03;
            p[0] = Math.cos(q) * w; p[1] = 0.62 - Math.sin(q) * 0.7 * inn * (1 - t * t * 0.55) + t * t * 0.45; p[2] = t * 3.1;
        }, { mat: 3, amp: 0.02, freq: 1.4 });
        S0.shaft(0, -1.0, 2.9, 0.08, 0.05, { nu: 6, nv: 5, mat: 3, amp: 0.02, lx: 0.12 });
        S0.arc([0.34, 2.8, -1], [0.7, 3.0, -1], [0.95, 2.6, -1], 0.04, 0.03, { nu: 5, nv: 5, mat: 2, amp: 0 });
        S0.rock(0.95, 2.36, -1, 0.17, 1.4, { nu: 8, nv: 6, mat: 2, amp: 0.01, glow: () => 1 });
    },
    face(S0) {
        S0.seat(0, 0, 1.6);
        // a carved face looking at the sky
        S0.sheet(26, 16, (u, v, p) => {
            const a = u * Math.PI * 2, r = Math.sin(v * Math.PI), x = Math.cos(a) * r, z = -Math.cos(v * Math.PI);
            let y = Math.sin(a) * r * 0.55;
            if (y > 0) {
                const nose = Math.exp(-(x * x) * 60 - Math.pow(z - 0.02, 2) * 14) * 0.30;
                const brow = Math.exp(-Math.pow(z + 0.26, 2) * 90) * 0.10 * (Math.abs(x) < 0.6 ? 1 : 0);
                const eye = Math.exp(-Math.pow(Math.abs(x) - 0.30, 2) * 70 - Math.pow(z + 0.10, 2) * 120) * 0.13;
                const lips = Math.exp(-(x * x) * 14 - Math.pow(z - 0.42, 2) * 260) * 0.09;
                y += nose + brow - eye + lips;
            }
            p[0] = x * 1.5; p[1] = 0.45 + y * 1.5; p[2] = z * 2.1;
        }, { mat: 0, amp: 0.03, freq: 1.2 });
        S0.loft({ nu: 22, nv: 3, mat: 2, amp: 0.01, path: (t, p) => { p[0] = 0; p[1] = 0.55; p[2] = -1.75 + t * 0.35; }, rad: () => 1.22, shape: SHAPE.oval(0.62), glow: () => 0.12 });
    },
    flower(S0) {
        S0.seat(0, 0, 1);
        // where lightning drank the sand: a flower of glass
        for (let i = 0; i < 9; i++) {
            const a = i / 9 * Math.PI * 2 + S0.r(i) * 0.4, l = 1.1 + S0.r(20 + i) * 0.9, c = Math.cos(a), s = Math.sin(a);
            S0.arc([c * 0.15, -0.2, s * 0.15], [c * 0.35, l * 0.8, s * 0.35], [c * (0.7 + l * 0.35), l, s * (0.7 + l * 0.35)], 0.13, 0.03, { nu: 6, nv: 8, mat: 2, amp: 0.03, glow: (t) => 0.10 + 0.75 * t * t });
        }
        S0.rock(0, 0.35, 0, 0.3, 1.2, { nu: 8, nv: 6, mat: 2, glow: () => 0.9 });
        for (let i = 0; i < 5; i++) S0.rock((S0.r(60 + i) - 0.5) * 3.4, 0.05, (S0.r(70 + i) - 0.5) * 3.4, 0.24, 0.6, { nu: 7, nv: 5, mat: 0 });
    },
    // -------------------------------------------------------------- Ash
    forge(S0) {
        S0.seat(0, 0, 1.2);
        S0.block(0, 0.35, 0, 0.42, 0.42, 0.34, 0.2, 0, { mat: 3 });
        // a small anvil on its block, a hammer left across it
        S0.block(0, 0.92, 0, 0.56, 0.11, 0.2, 0.2, 0, { mat: 2, nu: 16 }); S0.block(0, 0.76, 0, 0.24, 0.1, 0.15, 0.2, 0, { mat: 2, nu: 12 });
        S0.arc([0.5, 0.95, 0.1], [0.8, 0.98, 0.16], [1.02, 0.94, 0.2], 0.12, 0.03, { nu: 8, nv: 5, mat: 2, amp: 0.01 });
        S0.arc([-0.5, 1.07, -0.25], [0, 1.09, 0], [0.42, 1.08, 0.22], 0.035, 0.03, { nu: 6, nv: 4, mat: 3, amp: 0 });
        S0.block(-0.5, 1.13, -0.25, 0.1, 0.09, 0.17, 0.5, 0, { mat: 2, nu: 10, nv: 2 });
        for (let i = 0; i < 7; i++) S0.block(1.9 + (i % 2) * 0.1, 0.16 + 0.3 * (i >> 1), -0.8 + (i % 2) * 0.7, 0.34, 0.15, 0.36, 0, 0, { mat: 1, nu: 12, nv: 2, glow: i < 2 ? () => 0.35 : undefined });
    },
    ember(S0) {
        S0.seat(0, 0, 1);
        // two hands of stone cupped round a coal
        for (const d of [-1, 1]) for (let i = 0; i < 4; i++) {
            const x = d * 0.75, z = -0.5 + i * 0.33;
            S0.arc([x, -0.2, z], [x * 1.25, 0.9 + i * 0.05, z], [d * 0.22, 1.25 - Math.abs(i - 1.5) * 0.12, z * 0.7], 0.22, 0.12, { nu: 8, nv: 7, mat: 0, glow: (t) => 0.25 * t * t });
        }
        S0.rock(0, 0.62, 0, 0.4, 0.95, { nu: 10, nv: 7, mat: 1, glow: () => 0.95 });
    },
    chain(S0) {
        S0.seat(0, 0, 2);
        // links as thick as a man, the last one open
        for (let i = 0; i < 5; i++) {
            const x = -3 + i * 1.5, up = i % 2 === 0, open = i === 4;
            S0.sheet(8, open ? 13 : 18, (u, v, p) => {
                const a = v * (open ? Math.PI * 1.55 : Math.PI * 2), b = u * Math.PI * 2, r = 0.19;
                const cx = Math.cos(a) * (1.05 + Math.cos(b) * r), cs = Math.sin(a) * (0.62 + Math.cos(b) * r), t = Math.sin(b) * r;
                p[0] = x + cx; p[1] = 0.45 + (up ? cs : t); p[2] = (up ? t : cs) + Math.sin(i) * 0.2;
            }, { mat: 2, amp: 0.03, freq: 2, glow: open ? (v) => (v > 0.9 ? 0.8 : 0) : undefined });
        }
    },
    table(S0) {
        S0.seat(0, 0, 1.3);
        S0.block(0, 0.5, 0, 1.25, 0.09, 0.6, 0.1, 0.04, { mat: 0, amp: 0.02 });
        S0.block(-0.7, 0.18, 0, 0.16, 0.36, 0.4, 0.1, 0, { mat: 0, nu: 12, nv: 2 }); S0.block(0.7, 0.18, 0, 0.16, 0.36, 0.4, 0.1, 0, { mat: 0, nu: 12, nv: 2 });
        for (let i = 0; i < 6; i++) {
            const x = -0.9 + (i % 3) * 0.85, z = i < 3 ? -0.32 : 0.32;
            S0.loft({ nu: 9, nv: 3, mat: 2, amp: 0.004, path: (t, p) => { p[0] = x; p[1] = 0.58 + t * 0.2; p[2] = z; }, rad: (t) => 0.07 + 0.025 * t, glow: i === 4 ? (t) => (t > 0.8 ? 1 : 0) : undefined });
            S0.block(x, 0.2, z * 3.2, 0.24, 0.2, 0.2, 0.2 * i, i === 2 ? 1.2 : 0, { mat: 0, nu: 10, nv: 2 });
        }
    },
};
