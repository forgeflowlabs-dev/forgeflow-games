/**
 * WORLD FX [LANE WORLD]: the one particle draw behind the open world.
 *
 * A SOURCE is a place where something is always happening (snow blowing off the
 * First Wake, sand pouring from the Gate, a vent breathing). Sources are listed
 * per realm; the nearest ones hold a slot. Slots 0..LIVE-1 belong to things
 * that move (wondersRide.js: the falling star, the spirit).
 *
 * All motion is in the vertex stage, so a steady frame writes one gain uniform.
 */
import * as THREE from "three";
import { S } from "../core/settings.js";
import { shader } from "../core/glsl.js";
import { emissionGain } from "../shaders/worldact.glsl.js";
import { EM_MAX, EM_PER, particleVertex, particleFragment } from "../shaders/drift.glsl.js";

/** Length in the plane. (Math.hypot allocates; these run every frame.) */
const len2 = (x, z) => Math.sqrt(x * x + z * z);

export const LIVE = 8;
const PICK_S = 0.25;
const GAIN = 0.34;

/** Colours: linear; matter is an albedo, light is a display tint. */
const COL = {
    snow: [0.86, 0.90, 0.96], ice: [0.45, 0.85, 1.1], sand: [0.62, 0.48, 0.30], gold: [1.15, 0.78, 0.34],
    smoke: [0.085, 0.08, 0.082], pale: [0.30, 0.285, 0.28], ember: [1.35, 0.46, 0.10],
};

/** What each landmark breathes: rows of [colour, light, up m, spread, velocity,
 *  life, grain, spread height, sway, strength, reach m]. Wind-borne x is along
 *  the realm's wind; `w` rows are the wonders'. */
const BREATH = {
    // Cold
    firstWake: [
        ["snow", 0, 58, 26, [7.5, 1.2], 5.0, 3.2, 8, 2.2, 0.30, 520],
        ["snow", 0, 40, 34, [5.5, -1.6], 5.5, 2.4, 14, 1.8, 0.24, 520],
        ["ice", 1, 9, 40, [0.4, 1.3], 8.0, 0.24, 14, 1.4, 0.85, 340],
        ["snow", 0, 2, 44, [5.0, 0.3], 4.0, 2.6, 2, 0.8, 0.16, 260],
    ],
    waitingRiders: [["ice", 1, 4, 13, [0.2, 0.5], 7.0, 0.13, 6, 0.8, 0.7, 170]],
    lostKeel: [["snow", 0, 8, 6, [4.6, -0.6], 3.2, 0.9, 4, 0.7, 0.20, 170]],
    leaningWatch: [["ice", 1, 15, 2.5, [0.3, 0.4], 5.0, 0.12, 3, 0.7, 0.8, 200], ["snow", 0, 16, 3, [5.0, -1.0], 3.0, 0.8, 4, 0.7, 0.2, 200]],
    frozenCrest: [["snow", 0, 13, 9, [5.5, -0.4], 3.4, 1.1, 3, 0.9, 0.24, 200]],
    glacierGate: [["snow", 0, 13, 7, [2.0, -3.2], 3.2, 0.7, 2, 0.5, 0.22, 180]],
    rimeCircle: [["ice", 1, 2, 11, [0.1, 0.8], 7.0, 0.10, 3, 0.6, 0.6, 150]],
    // Sand
    sunderedGate: [
        ["sand", 0, 44, 7, [0.8, -8.5], 4.6, 1.3, 3, 0.7, 0.42, 520],
        ["sand", 0, 28, 24, [6.5, -0.5], 4.6, 3.4, 18, 1.8, 0.18, 520],
        ["gold", 1, 20, 22, [0.5, 1.2], 8.0, 0.26, 24, 1.8, 0.85, 360],
        ["sand", 0, 2, 30, [5.0, 0.3], 4.0, 2.4, 2, 0.8, 0.20, 260],
    ],
    drownedRoofs: [["gold", 1, 3, 12, [0.1, 0.6], 6.0, 0.12, 4, 0.7, 0.7, 160]],
    keepersHand: [["sand", 0, 10, 4, [1.2, -4.0], 2.6, 0.6, 2, 0.3, 0.30, 170]],
    watchSpire: [["sand", 0, 17, 3, [5.2, -0.8], 3.2, 0.9, 5, 0.7, 0.22, 200]],
    hundredSpears: [["sand", 0, 1.2, 18, [5.4, 0.2], 3.2, 1.2, 1.5, 0.6, 0.18, 150]],
    bleachedRibs: [["sand", 0, 1.2, 15, [5.4, 0.2], 3.2, 1.3, 1.5, 0.6, 0.18, 150]],
    // Ash
    brokenFurnace: [
        ["smoke", 0, 50, 12, [5.5, 6.5], 10.0, 9.0, 8, 3.0, 0.30, 560],
        ["ember", 1, 14, 13, [2.2, 7.5], 5.5, 0.34, 8, 2.4, 1.0, 460],
        ["ember", 1, 34, 11, [4.0, 5.5], 5.0, 0.30, 10, 2.6, 0.9, 460],
        ["pale", 0, 3, 34, [2.6, 0.8], 5.0, 3.2, 3, 1.0, 0.16, 260],
    ],
    emberVent: [["ember", 1, 2, 3.0, [1.0, 5.0], 3.4, 0.13, 2, 1.0, 1.0, 230], ["smoke", 0, 6, 3.0, [3.0, 4.0], 6.0, 2.6, 3, 1.4, 0.26, 260]],
    smithsChimneys: [["smoke", 0, 15, 5, [4.4, 3.2], 7.0, 2.8, 3, 1.6, 0.28, 300], ["ember", 1, 12, 5, [2.0, 3.0], 3.5, 0.11, 3, 1.0, 0.8, 200]],
    calderaRim: [["ember", 1, 3, 11, [0.8, 2.6], 4.5, 0.12, 3, 1.0, 0.8, 190]],
    splitGround: [["ember", 1, 1, 12, [0.6, 2.8], 3.6, 0.11, 1.5, 0.8, 0.9, 190], ["pale", 0, 2, 13, [2.0, 1.6], 4.4, 1.6, 2, 0.8, 0.16, 180]],
    coldAnvil: [["pale", 0, 5, 7, [2.6, -0.8], 4.0, 1.0, 3, 0.8, 0.16, 150]],
    basaltColonnade: [["ember", 1, 1, 12, [0.6, 1.4], 5.0, 0.08, 2, 0.7, 0.6, 140]],
};

const SRC_MAX = 72;
const STRIDE = 17;

export class WorldFx {
    /** @param {Record<string, any>} ctx */
    constructor(ctx) {
        this.ctx = ctx;
        this.landmarks = ctx.landmarks;
        this.character = ctx.character;
        this._a = new Float32Array(EM_MAX * 4);
        this._b = new Float32Array(EM_MAX * 4);
        this._c = new Float32Array(EM_MAX * 4);
        this._d = new Float32Array(EM_MAX * 4);
        this._s = new Float32Array(EM_MAX);
        /** Sources: A4 B4 C4 D4 reach. */
        this._src = new Float32Array(SRC_MAX * STRIDE);
        this._n = 0;
        this._fixed = 0;
        this._dist = new Float32Array(SRC_MAX);
        this._t = 0;
        this._realm = "";
        this._gain = { value: 1 };
        const base = ctx.crystals.material.uniforms;
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: shader(particleVertex), fragmentShader: shader(particleFragment),
            uniforms: Object.assign({}, base, {
                uEmA: { value: this._a }, uEmB: { value: this._b }, uEmC: { value: this._c },
                uEmD: { value: this._d }, uEmS: { value: this._s }, uFxGain: this._gain,
            }),
            side: THREE.DoubleSide, transparent: true, depthTest: true, depthWrite: false,
            blending: THREE.NormalBlending, premultipliedAlpha: true,
        });
        this.material.name = "worldFx";
        const g = new THREE.InstancedBufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
        g.setIndex([0, 1, 2, 0, 2, 3]);
        g.instanceCount = EM_MAX * EM_PER;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
        this.mesh = new THREE.Mesh(g, this.material);
        this.mesh.name = "worldFx";
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
        this.mesh.renderOrder = 3;
        ctx.crystals.scene.add(this.mesh);
    }

    get warmUpMeshes() { return [this.mesh]; }

    _add(col, light, x, y, z, rad, vx, vy, vz, life, size, high, sway, k, reach) {
        if (this._n >= SRC_MAX) return -1;
        const o = this._n * STRIDE, S0 = this._src, c = COL[col];
        S0[o] = x; S0[o + 1] = y; S0[o + 2] = z; S0[o + 3] = rad;
        S0[o + 4] = vx; S0[o + 5] = vy; S0[o + 6] = vz; S0[o + 7] = life;
        S0[o + 8] = c[0]; S0[o + 9] = c[1]; S0[o + 10] = c[2]; S0[o + 11] = light;
        S0[o + 12] = size; S0[o + 13] = high; S0[o + 14] = sway; S0[o + 15] = k; S0[o + 16] = reach;
        return this._n++;
    }

    /** Sources of the realm in force; `extra(add)` lets others join (secrets). */
    rebuild(realm, wx, wz) {
        this._realm = realm;
        this._n = 0;
        const L = this.landmarks.instances;
        for (let i = 0; i < L.length; i++) {
            const s = L[i];
            if (s.realm !== realm) continue;
            const rows = BREATH[s.type];
            if (!rows) continue;
            for (const r of rows) {
                this._add(r[0], r[1], s.x, s.y + r[2], s.z, r[3], wx * r[4][0], r[4][1], wz * r[4][0], r[5], r[6], r[7], r[8], r[9], r[10]);
            }
        }
        this._fixed = this._n;
        this._t = 0;
    }

    /** One more standing source until the next rebuild. @returns {number} */
    addSource(col, light, x, y, z, rad, vx, vy, vz, life, size, high, sway, k, reach) {
        return this._add(col, light, x, y, z, rad, vx, vy, vz, life, size, high, sway, k, reach);
    }

    setSourceStrength(i, k) { if (i >= 0) this._src[i * STRIDE + 15] = k; }

    /** A moving slot, 0..LIVE-1. Strength 0 frees it. */
    live(i, col, light, x, y, z, rad, vx, vy, vz, life, size, high, sway, k) {
        const o = i * 4, c = COL[col];
        this._a[o] = x; this._a[o + 1] = y; this._a[o + 2] = z; this._a[o + 3] = rad;
        this._b[o] = vx; this._b[o + 1] = vy; this._b[o + 2] = vz; this._b[o + 3] = life;
        this._c[o] = c[0]; this._c[o + 1] = c[1]; this._c[o + 2] = c[2]; this._c[o + 3] = light;
        this._d[o] = size; this._d[o + 1] = high; this._d[o + 2] = sway; this._d[o + 3] = k;
        this._s[i] = 200 + i;
    }

    clearLive() { for (let i = 0; i < LIVE; i++) this._d[i * 4 + 3] = 0; }

    /** @param {number} dt */
    update(dt) {
        this._gain.value = emissionGain(GAIN, S);
        if (dt <= 0) return;
        this._t -= dt;
        if (this._t > 0) return;
        this._t = PICK_S;
        this._pick();
    }

    _pick() {
        const p = this.character.position, S0 = this._src, D = this._dist, n = this._n;
        for (let i = 0; i < n; i++) {
            const o = i * STRIDE;
            D[i] = len2(S0[o] - p.x, S0[o + 2] - p.z) / S0[o + 16];
        }
        for (let slot = LIVE; slot < EM_MAX; slot++) {
            let b = -1, bd = 1;
            for (let i = 0; i < n; i++) if (D[i] < bd) { bd = D[i]; b = i; }
            const q = slot * 4;
            if (b < 0) { this._d[q + 3] = 0; continue; }
            D[b] = 9;
            const o = b * STRIDE;
            for (let k = 0; k < 4; k++) {
                this._a[q + k] = S0[o + k]; this._b[q + k] = S0[o + 4 + k];
                this._c[q + k] = S0[o + 8 + k]; this._d[q + k] = S0[o + 12 + k];
            }
            this._d[q + 3] *= Math.min(1, (1 - bd) * 5);
            this._s[slot] = b + 1;
        }
    }

    get stats() { return { realm: this._realm, sources: this._n, instances: EM_MAX * EM_PER }; }

    dispose() {
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this.mesh.geometry.dispose(); this.material.dispose();
    }
}
