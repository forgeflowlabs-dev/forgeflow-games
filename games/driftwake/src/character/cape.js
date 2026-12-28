/**
 * The rider's cape. A small Verlet sheet hung from the shoulders of the GLB
 * body: wind, his own speed and gravity move it, the body and the ground stop
 * it. It is his silhouette from behind, and it shows speed: it hangs when he
 * stands, streams when he rides, and its hem lights with the wake.
 *
 * 63 nodes, no allocation per frame, a strict no-op at dt 0. The nodes go to the
 * shaders as one uniform array (shaders/riderCape.glsl.js).
 */
import * as THREE from "three";
import { S } from "../core/settings.js";
import { bearingRad } from "../core/bearing.js";
import { shader } from "../core/glsl.js";
import { meshCharFragment } from "../shaders/meshChar.glsl.js";
import {
    CAPE_COLS as C, CAPE_ROWS as R, CAPE_VERTEX, CAPE_DEPTH_VERTEX, CAPE_PREPASS_VERTEX,
} from "../shaders/riderCape.glsl.js";

const N = C * R;
const ITER = 6;
const STEP = 1 / 60;
/** Drag per (m/s)^2 of apparent wind. About 45 degrees at full ride speed: from the
 *  chase camera a level cape is only an edge, and his back would be bare. */
const DRAG = 0.022;
/** Most wind the cloth feels: past this it only stiffens and buzzes. */
const WIND_MAX = 21;
/** Body parts the cloth may not enter: from bone, to bone, radius (m). */
const PARTS = [
    ["Hips", "Spine1", 0.205], ["Spine1", "Spine2", 0.165], ["Spine2", "Head", 0.12],
    ["LeftUpLeg", "LeftLeg", 0.115], ["RightUpLeg", "RightLeg", 0.115],
    ["LeftLeg", "LeftFoot", 0.095], ["RightLeg", "RightFoot", 0.095],
];

const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();

export class RiderCape {
    /**
     * Call with the body posed (idle, first frame), its root at the origin and
     * facing +Z: the neckline is measured off the body itself.
     * @param {THREE.SkinnedMesh} mesh
     * @param {Record<string, any>} uniforms the body's own uniform table; shared
     * @param {{heightAt(x:number,z:number):number}} terrain
     * @param {{spellLights?: boolean}} opts
     */
    constructor(mesh, uniforms, terrain, opts) {
        this.terrain = terrain;
        this.pos = new Float32Array(N * 3);
        this.prev = new Float32Array(N * 3);
        /** What the shaders read: xyz + spare. */
        this.nodes = new Float32Array(N * 4);
        this.restU = new Float32Array(N);
        this.restV = new Float32Array(N);
        this._local = new Float32Array(C * 3);
        this._anchor = new Float32Array(C * 3);
        this._cap = new Float32Array(PARTS.length * 6);
        this._t = 0;
        this._left = 0;
        this._live = false;
        this._uCape = { value: this.nodes };

        const bone = (n) => mesh.skeleton.bones.find((b) => b.name.endsWith(n)) || null;
        this._chest = bone("Spine2");
        this._ends = [];
        for (const [a, b] of PARTS) this._ends.push(bone(a), bone(b));

        this._measure(mesh, bone("LeftArm"), bone("RightArm"));

        // The table is the body's own object: a light bound to one is bound to both.
        uniforms.uCape = this._uCape;
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: shader(CAPE_VERTEX),
            fragmentShader: shader(meshCharFragment({ spellLights: opts.spellLights, cape: true })),
            uniforms: {},
            side: THREE.DoubleSide,
            blending: THREE.NoBlending,
        });
        this.material.uniforms = uniforms;
        this.material.name = "riderCape";

        const geo = new THREE.PlaneGeometry(1, 1, (C - 1) * 3, (R - 1) * 3);
        geo.deleteAttribute("normal");
        geo.deleteAttribute("uv");
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + 0.5, 0.5 - p.getY(i), 0);
        this.mesh = new THREE.Mesh(geo, this.material);
        this.mesh.name = "riderCape";
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
        this.mesh.raycast = () => {};
        this.mesh.renderOrder = 1;
    }

    /** Neckline and cut. The hem is a swallow tail: long at the sides. */
    _measure(mesh, armL, armR) {
        const pa = mesh.geometry.attributes.position;
        const yS = (armL.getWorldPosition(_v).y + armR.getWorldPosition(_v).y) * 0.5;
        const back = new Float32Array(C).fill(1e9), top = new Float32Array(C).fill(-1e9);
        const xs = [];
        for (let i = 0; i < C; i++) xs.push((i / (C - 1) * 2 - 1) * 0.19);
        for (let k = 0; k < pa.count; k++) {
            mesh.getVertexPosition(k, _v).applyMatrix4(mesh.matrixWorld);
            for (let i = 0; i < C; i++) {
                if (Math.abs(_v.x - xs[i]) > 0.035) continue;
                if (Math.abs(_v.y - (yS - 0.01)) < 0.045 && _v.z < back[i]) back[i] = _v.z;
                if (Math.abs(_v.z + 0.02) < 0.04 && _v.y > top[i] && _v.y < yS + 0.14) top[i] = _v.y;
            }
        }
        _m.copy(this._chest.matrixWorld).invert();
        for (let i = 0; i < C; i++) {
            const u = Math.abs(i / (C - 1) * 2 - 1);
            const side = Math.max(0, (u - 0.55) / 0.45);
            const zb = back[i] < 1e8 ? back[i] : -0.12;
            const yt = top[i] > -1e8 ? top[i] : yS + 0.05;
            _v.set(xs[i], yS + (yt + 0.012 - yS) * side, zb - 0.014 + (0.0 - zb + 0.014) * side * 0.8);
            _v.applyMatrix4(_m);
            this._local.set([_v.x, _v.y, _v.z], i * 3);
        }
        const wide = (j) => 0.44 + 0.32 * Math.pow(j / (R - 1), 0.8);
        for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
            const u = Math.abs(i / (C - 1) * 2 - 1);
            this.restU[j * C + i] = wide(j) / (C - 1);
            this.restV[j * C + i] = (0.83 + 0.24 * Math.pow(u, 1.3)) / (R - 1);
        }
    }

    /** @param {number} dt @param {{velocity: THREE.Vector3}} ch */
    update(dt, ch) {
        if (dt <= 0 && this._live) return;
        const A = this._anchor, m = this._chest.matrixWorld;
        const ox = A[0], oy = A[1], oz = A[2];
        for (let i = 0; i < C; i++) {
            _v.fromArray(this._local, i * 3).applyMatrix4(m);
            A[i * 3] = _v.x; A[i * 3 + 1] = _v.y; A[i * 3 + 2] = _v.z;
        }
        const jump = Math.abs(A[0] - ox) + Math.abs(A[1] - oy) + Math.abs(A[2] - oz);
        if (!this._live) this._hang();
        else if (jump > 4) this._carry(A[0] - ox, A[1] - oy, A[2] - oz);
        this._live = true;

        for (let k = 0; k < this._ends.length; k++) {
            const e = this._ends[k];
            if (!e) continue;
            const w = e.matrixWorld.elements;
            this._cap[k * 3] = w[12]; this._cap[k * 3 + 1] = w[13]; this._cap[k * 3 + 2] = w[14];
        }

        this._left = Math.min(this._left + dt, STEP * 4);
        const a = bearingRad(S.windDirection), ws = 3.2 * S.windStrength;
        let steps = Math.floor(this._left / STEP + 1e-6);
        if (steps < 1) {
            // Faster than 60 fps: no step is due, but the neckline must not lag him.
            this._pinTop(jump < 4 ? 1 : 0, A[0] - ox, A[1] - oy, A[2] - oz);
        }
        this._left -= steps * STEP;
        for (; steps > 0; steps--) {
            this._t += STEP;
            const gust = 1 + 0.35 * Math.sin(this._t * 0.7) + 0.18 * Math.sin(this._t * 2.3 + 1.1);
            let wx = Math.sin(a) * ws * gust - ch.velocity.x;
            let wy = clampUp(-ch.velocity.y * 0.5) + 0.35 * Math.sin(this._t * 1.9);
            let wz = Math.cos(a) * ws * gust - ch.velocity.z;
            const w = Math.hypot(wx, wy, wz);
            if (w > WIND_MAX) { wx *= WIND_MAX / w; wy *= WIND_MAX / w; wz *= WIND_MAX / w; }
            this._step(wx, wy, wz, Math.min(w, WIND_MAX));
        }
        for (let k = 0; k < N; k++) {
            this.nodes[k * 4] = this.pos[k * 3];
            this.nodes[k * 4 + 1] = this.pos[k * 3 + 1];
            this.nodes[k * 4 + 2] = this.pos[k * 3 + 2];
        }
    }

    _hang() {
        for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
            const o = (j * C + i) * 3, a = i * 3;
            this.pos[o] = this._anchor[a] * 1;
            this.pos[o + 1] = this._anchor[a + 1] - this.restV[i] * j;
            this.pos[o + 2] = this._anchor[a + 2];
        }
        this.prev.set(this.pos);
    }

    /** He was moved by the game (a warp, a respawn): the cloth goes with him. */
    _carry(dx, dy, dz) {
        for (let o = 0; o < N * 3; o += 3) {
            this.pos[o] += dx; this.pos[o + 1] += dy; this.pos[o + 2] += dz;
            this.prev[o] += dx; this.prev[o + 1] += dy; this.prev[o + 2] += dz;
        }
    }

    /** Between steps the whole sheet rides along, so nothing trails by a frame. */
    _pinTop(k, dx, dy, dz) {
        if (k) this._carry(dx, dy, dz);
    }

    _step(wx, wy, wz, w) {
        const pos = this.pos, prev = this.prev, h2 = STEP * STEP, t = this._t;
        const drag = DRAG * w;
        // sideways to the wind, level: the direction a streaming sheet ripples in
        const wh = Math.hypot(wx, wz) || 1;
        const sx = -wz / wh, sz = wx / wh;
        const damp = 0.955;
        for (let k = C; k < N; k++) {
            const o = k * 3, j = (k / C) | 0, i = k - j * C;
            const v = j / (R - 1);
            // a wave that runs down the cloth, stronger toward the free end
            const ph = t * (5 + w * 0.55) - v * 5.5 + i * 0.55;
            const fl = Math.sin(ph) * drag * w * 0.30 * v;
            const lift = Math.sin(ph * 0.83 + i * 0.4) * drag * w * 0.16 * v;
            const ax = wx * drag + sx * fl;
            const ay = wy * drag - 9.81 + lift;
            const az = wz * drag + sz * fl;
            const x = pos[o], y = pos[o + 1], z = pos[o + 2];
            pos[o] = x + (x - prev[o]) * damp + ax * h2;
            pos[o + 1] = y + (y - prev[o + 1]) * damp + ay * h2;
            pos[o + 2] = z + (z - prev[o + 2]) * damp + az * h2;
            prev[o] = x; prev[o + 1] = y; prev[o + 2] = z;
        }
        for (let i = 0; i < C * 3; i++) { prev[i] = pos[i]; pos[i] = this._anchor[i]; }
        for (let it = 0; it < ITER; it++) {
            for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
                const k = j * C + i;
                if (j + 1 < R) link(pos, k, k + C, this.restV[k], j === 0 ? 0 : 0.5);
                if (j > 0 && i + 1 < C) link(pos, k, k + 1, this.restU[k], 0.5);
                if (j + 2 < R) push(pos, k, k + 2 * C, this.restV[k] * 1.55, j === 0 ? 0 : 0.5);
                if (j > 0 && i + 2 < C) push(pos, k, k + 2, this.restU[k] * 1.5, 0.5);
            }
            if (it >= ITER - 2) this._body();
        }
    }

    /** Out of the body, off the ground. */
    _body() {
        const pos = this.pos, cap = this._cap;
        for (let c = 0; c < PARTS.length; c++) {
            const q = c * 6, r = PARTS[c][2];
            const ax = cap[q], ay = cap[q + 1], az = cap[q + 2];
            const ex = cap[q + 3] - ax, ey = cap[q + 4] - ay, ez = cap[q + 5] - az;
            const el = ex * ex + ey * ey + ez * ez || 1e-6;
            for (let k = C; k < N; k++) {
                const o = k * 3;
                let s = ((pos[o] - ax) * ex + (pos[o + 1] - ay) * ey + (pos[o + 2] - az) * ez) / el;
                s = s < 0 ? 0 : s > 1 ? 1 : s;
                const dx = pos[o] - ax - ex * s, dy = pos[o + 1] - ay - ey * s, dz = pos[o + 2] - az - ez * s;
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 >= r * r || d2 < 1e-9) continue;
                const f = r / Math.sqrt(d2) - 1;
                pos[o] += dx * f; pos[o + 1] += dy * f; pos[o + 2] += dz * f;
            }
        }
        for (let k = (R - 3) * C; k < N; k++) {
            const o = k * 3, g = this.terrain.heightAt(pos[o], pos[o + 2]) + 0.03;
            if (pos[o + 1] < g) pos[o + 1] = g;
        }
    }

    /** @param {any} shadows @param {number} cascades @returns {THREE.Material[]} */
    registerShadows(shadows, cascades) {
        const made = [];
        shadows.registerCaster(this.mesh, (c) => {
            const mat = shadows.makeCasterMaterial(CAPE_DEPTH_VERTEX, { uCape: this._uCape },
                { defines: { RIDER_CAPE_CASCADE: c } });
            mat.name = "riderCapeDepth" + c;
            made.push(mat);
            return mat;
        }, cascades);
        return made;
    }

    /** @param {any} depth @returns {THREE.Material} */
    registerPrepass(depth) {
        const mat = depth.makeCasterMaterial(CAPE_PREPASS_VERTEX, { uCape: this._uCape });
        mat.name = "riderCapePrepass";
        depth.registerCaster(this.mesh, mat);
        return mat;
    }

    dispose() {
        this.mesh.geometry.dispose();
        this.material.dispose();
    }
}

/** A long fall may lift the cape, not turn it inside out over his head. */
function clampUp(v) { return v > 7 ? 7 : v < -7 ? -7 : v; }

/** Hold two nodes `rest` apart. `wa` is the first one's share: 0 = it is pinned. */
function link(p, ka, kb, rest, wa) {
    const a = ka * 3, b = kb * 3;
    const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-6) return;
    const f = (d - rest) / d, fa = f * wa, fb = f * (1 - wa);
    p[a] += dx * fa; p[a + 1] += dy * fa; p[a + 2] += dz * fa;
    p[b] -= dx * fb; p[b + 1] -= dy * fb; p[b + 2] -= dz * fb;
}

/** Keep two nodes at least `rest` apart: stops the sheet folding flat on itself. */
function push(p, ka, kb, rest, wa) {
    const a = ka * 3, b = kb * 3;
    const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
    if (dx * dx + dy * dy + dz * dz < rest * rest) link(p, ka, kb, rest, wa);
}
