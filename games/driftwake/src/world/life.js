/**
 * LIFE [LANE WORLD]: something else is out here.
 *
 *   Cold  snow finches: flocks sit in the snow and burst away from a wake.
 *   Sand  sand rays: they glide low over the dunes and scatter to the sides.
 *   Ash   ember moths: they turn slowly over warm ground and swirl up.
 *
 * Three flocks of fourteen, one draw, no collision, nothing to hit. A flock
 * left behind moves on to ground ahead of the rider, always out of sight range.
 *
 * Emits 'life:burst' { realm, kind, x, z, n } when a flock is startled.
 */
import * as THREE from "three";
import { shader } from "../core/glsl.js";
import { rngNext, rngSeed } from "../core/rng.js";
import { emissionGain } from "../shaders/worldact.glsl.js";
import { LIFE_MAX, lifeVertex, lifeFragment } from "../shaders/drift.glsl.js";
import { S } from "../core/settings.js";
import { REALM_ORDER, realmToken } from "./realms.js";

/** Length in the plane. (Math.hypot allocates; these run every frame.) */
const len2 = (x, z) => Math.sqrt(x * x + z * z);

const FLOCKS = 3;
const PER = LIFE_MAX / FLOCKS;
const LEAVE_R = 175;
const REST = 0, FLY = 1;

const KIND = {
    cold: { id: "finch", k: 0, span: 0.62, glow: 0, coat: [[0.50, 0.50, 0.53], [0.045, 0.05, 0.065]],
        spread: 7, startle: 15, cruise: 11, climb: 7.5, beat: 21, high: 0.10, wander: 0 },
    sand: { id: "ray", k: 1, span: 2.5, glow: 0, coat: [[0.17, 0.105, 0.062], [0.62, 0.46, 0.28]],
        spread: 11, startle: 17, cruise: 13.5, climb: 0.9, beat: 4.2, high: 0.75, wander: 5.2 },
    ash: { id: "moth", k: 2, span: 0.85, glow: 0.5, coat: [[0.030, 0.026, 0.028], [0.16, 0.075, 0.035]],
        spread: 6, startle: 11, cruise: 6.5, climb: 5.0, beat: 13, high: 1.7, wander: 1.3 },
};

export class WorldLife {
    /** @param {Record<string, any>} ctx */
    constructor(ctx) {
        this.ctx = ctx;
        this.terrain = ctx.terrain;
        this.character = ctx.character;
        this.bus = ctx.bus;
        const n = LIFE_MAX;
        this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n);
        this.vx = new Float32Array(n); this.vy = new Float32Array(n); this.vz = new Float32Array(n);
        this.yaw = new Float32Array(n); this.ph = new Float32Array(n); this.r = new Float32Array(n);
        this.flap = new Float32Array(n); this.show = new Float32Array(n);
        this.fx = new Float32Array(FLOCKS); this.fz = new Float32Array(FLOCKS); this.fh = new Float32Array(FLOCKS);
        this.ft = new Float32Array(FLOCKS); this.fs = new Uint8Array(FLOCKS); this.fa = new Float32Array(FLOCKS);
        this._rng = new Uint32Array(1);
        this.bursts = 0;
        this._draw = 0;

        this._aA = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
        this._aB = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
        this._aA.setUsage(THREE.DynamicDrawUsage); this._aB.setUsage(THREE.DynamicDrawUsage);
        const g = buildCreature();
        g.setAttribute("aA", this._aA); g.setAttribute("aB", this._aB);
        g.instanceCount = n;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
        this._kind = { value: new THREE.Vector3() };
        this._coat = { value: [new THREE.Vector3(), new THREE.Vector3()] };
        this._glow = { value: new THREE.Vector3(1.3, 0.5, 0.12) };
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: shader(lifeVertex), fragmentShader: shader(lifeFragment),
            uniforms: Object.assign({}, ctx.crystals.material.uniforms, { uKind: this._kind, uCoat: this._coat, uLifeGlow: this._glow }),
            side: THREE.DoubleSide, transparent: false, depthTest: true, depthWrite: true, blending: THREE.NoBlending,
        });
        this.material.name = "worldLife";
        this.mesh = new THREE.Mesh(g, this.material);
        this.mesh.name = "worldLife";
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
        ctx.crystals.scene.add(this.mesh);
        this.setRealm("cold");
    }

    get warmUpMeshes() { return [this.mesh]; }

    /** @param {string} token */
    setRealm(token) {
        const t = realmToken(token), K = KIND[t];
        this.realm = t; this.K = K;
        this._kind.value.set(K.k, K.span, 0);
        this._coat.value[0].fromArray(K.coat[0]); this._coat.value[1].fromArray(K.coat[1]);
        this._rng[0] = rngSeed(REALM_ORDER.indexOf(t) + 1, 7411, 3, 1);
        for (let f = 0; f < FLOCKS; f++) { this.fs[f] = REST; this.ft[f] = 0; this.fa[f] = 0; this.fx[f] = 1e6; }
        this.show.fill(0);
        this._write();
    }

    _rand() { return rngNext(this._rng, 0); }

    /** Put flock f down on fresh ground, ahead of the rider for preference. */
    _settle(f, first) {
        const p = this.character.position, v = this.character.velocity, T = this.terrain;
        const sp = len2(v.x, v.z);
        for (let q = 0; q < 6; q++) {
            const a = sp > 4 && !first ? Math.atan2(v.x, -v.z) + (this._rand() - 0.5) * 1.5 : this._rand() * Math.PI * 2;
            const d = (first ? 45 : 95) + this._rand() * 45;
            const x = p.x + Math.sin(a) * d, z = p.z - Math.cos(a) * d;
            if (len2(x, z) > 525) continue;
            this.fx[f] = x; this.fz[f] = z; this.fh[f] = this._rand() * Math.PI * 2;
            this.fs[f] = REST; this.ft[f] = 0;
            for (let i = f * PER; i < (f + 1) * PER; i++) {
                const b = this._rand() * Math.PI * 2, r = Math.sqrt(this._rand()) * this.K.spread;
                this.x[i] = x + Math.cos(b) * r; this.z[i] = z + Math.sin(b) * r;
                this.r[i] = this._rand();
                this.y[i] = T.heightAt(this.x[i], this.z[i]) + this.K.high * (0.6 + this.r[i]);
                this.vx[i] = this.vy[i] = this.vz[i] = 0;
                this.yaw[i] = this.K.k === 1 ? this.fh[f] : b;
                this.ph[i] = this.r[i] * 40; this.flap[i] = this.K.k === 0 ? 0 : 0.5;
                this.show[i] = 0;
            }
            return;
        }
    }

    _startle(f, nx, nz) {
        this.fs[f] = FLY; this.ft[f] = 0; this.bursts++;
        const K = this.K;
        for (let i = f * PER; i < (f + 1) * PER; i++) {
            let dx = this.x[i] - nx, dz = this.z[i] - nz;
            const d = len2(dx, dz) || 1;
            const v = this.character.velocity, s = len2(v.x, v.z) || 1;
            // away from the rider, and a little the way he is going
            dx = dx / d + v.x / s * 0.55 + (this._rand() - 0.5) * 0.7;
            dz = dz / d + v.z / s * 0.55 + (this._rand() - 0.5) * 0.7;
            const l = len2(dx, dz) || 1, c = K.cruise * (0.8 + 0.5 * this.r[i]);
            this.vx[i] = dx / l * c; this.vz[i] = dz / l * c; this.vy[i] = K.climb * (0.7 + 0.6 * this._rand());
        }
        if (this.bus) this.bus.emit("life:burst", { realm: this.realm, kind: K.id, x: this.fx[f], z: this.fz[f], n: PER });
    }

    /** @param {number} dt */
    update(dt) {
        if (dt <= 0) return;
        const K = this.K, T = this.terrain, p = this.character.position, speed = this.character.speed || 0;
        this._kind.value.z = K.glow > 0 ? emissionGain(K.glow, S) : 0;
        for (let f = 0; f < FLOCKS; f++) {
            const far = len2(this.fx[f] - p.x, this.fz[f] - p.z);
            const first = this.fx[f] > 1e5;
            if (first || far > LEAVE_R || (this.fs[f] === FLY && this.ft[f] > 9)) { this._settle(f, first); continue; }
            this.ft[f] += dt;
            const fly = this.fs[f] === FLY;
            if (!fly && far < K.startle + K.spread * 0.6 && speed > 3.5) { this._startle(f, p.x, p.z); }
            if (!fly && K.wander > 0) {
                this.fh[f] += Math.sin(this.ft[f] * 0.37 + f * 2) * 0.22 * dt;
                if (K.k === 1) { this.fx[f] += Math.sin(this.fh[f]) * K.wander * dt; this.fz[f] -= Math.cos(this.fh[f]) * K.wander * dt; }
            }
            let sx = 0, sz = 0;
            for (let i = f * PER; i < (f + 1) * PER; i++) {
                const r = this.r[i], g = T.heightAt(this.x[i], this.z[i]);
                let want = 0;
                if (fly) {
                    const w = this.ph[i] * 0.13 + i;
                    this.vx[i] += (Math.sin(w) * 3 - this.vx[i] * 0.10) * dt;
                    this.vz[i] += (Math.cos(w * 1.2) * 3 - this.vz[i] * 0.10) * dt;
                    if (K.k === 1) this.vy[i] = ((g + K.high + 1.6 * Math.max(0, 1 - this.ft[f] * 0.4)) - this.y[i]) * 4;
                    else this.vy[i] += ((K.k === 0 ? 1.2 : 0.8) - this.vy[i]) * 0.6 * dt;
                    this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt; this.z[i] += this.vz[i] * dt;
                    want = 1;
                } else if (K.k === 0) {
                    // a hop now and then
                    const hop = Math.sin(this.ph[i] * 0.21 + r * 30);
                    this.y[i] = g + K.high + (hop > 0.96 ? (hop - 0.96) * 4 : 0);
                    want = hop > 0.96 ? 0.45 : 0;
                    this.yaw[i] += Math.sin(this.ph[i] * 0.05 + r * 9) * 0.4 * dt;
                } else if (K.k === 1) {
                    this.x[i] += (Math.sin(this.fh[f]) * K.wander + (this.fx[f] + Math.cos(r * 30 + i) * K.spread * r - this.x[i]) * 0.12) * dt;
                    this.z[i] += (-Math.cos(this.fh[f]) * K.wander + (this.fz[f] + Math.sin(r * 30 + i) * K.spread * r - this.z[i]) * 0.12) * dt;
                    this.y[i] += (g + K.high * (0.7 + r) + Math.sin(this.ph[i] * 0.2) * 0.2 - this.y[i]) * Math.min(1, 5 * dt);
                    want = 0.45;
                } else {
                    const a = this.ft[f] * (0.35 + 0.3 * r) + r * 30, R = K.spread * (0.25 + 0.75 * r);
                    const tx = this.fx[f] + Math.cos(a) * R, tz = this.fz[f] + Math.sin(a) * R;
                    this.vx[i] = (tx - this.x[i]) * 1.2; this.vz[i] = (tz - this.z[i]) * 1.2;
                    this.x[i] += this.vx[i] * dt; this.z[i] += this.vz[i] * dt;
                    this.y[i] += (g + K.high * (0.5 + 1.3 * r) + Math.sin(this.ph[i] * 0.17 + r * 9) * 0.5 - this.y[i]) * Math.min(1, 2 * dt);
                    want = 1;
                }
                const lo = g + 0.06;
                if (this.y[i] < lo) this.y[i] = lo;
                this.flap[i] += (want - this.flap[i]) * Math.min(1, 9 * dt);
                this.ph[i] += K.beat * (fly ? 1 + 0.25 * r : 0.72) * dt;
                if (fly || K.k === 2) {
                    const h = Math.atan2(this.vx[i], -this.vz[i]);
                    let d = h - this.yaw[i];
                    d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
                    this.yaw[i] += d * Math.min(1, 7 * dt);
                } else if (K.k === 1) this.yaw[i] = this.fh[f];
                // it arrives and leaves by size: far off, never in the face
                const gone = fly && this.ft[f] > 6.5;
                this.show[i] += ((gone ? 0 : 1) - this.show[i]) * Math.min(1, (gone ? 1.6 : 1.1) * dt);
                sx += this.x[i]; sz += this.z[i];
            }
            if (fly) { this.fx[f] = sx / PER; this.fz[f] = sz / PER; }
        }
        this._write();
    }

    _write() {
        const A = this._aA.array, B = this._aB.array, K = this.K;
        for (let i = 0; i < LIFE_MAX; i++) {
            const o = i * 4;
            A[o] = this.x[i]; A[o + 1] = this.y[i]; A[o + 2] = this.z[i]; A[o + 3] = this.yaw[i];
            B[o] = this.ph[i]; B[o + 1] = this.flap[i];
            B[o + 2] = K.k === 1 ? Math.sin(this.ph[i] * 0.11 + i) * 0.25 : 0;
            B[o + 3] = this.show[i] * (0.8 + 0.4 * this.r[i]);
        }
        this._aA.needsUpdate = true; this._aB.needsUpdate = true;
    }

    /** Real geometry for the warm-up draws. */
    warmUpSeed(x, z) {
        const y = this.terrain.heightAt(x, z) + 1;
        for (let i = 0; i < LIFE_MAX; i++) { this.x[i] = x; this.y[i] = y; this.z[i] = z; this.show[i] = 1; }
        this._write();
    }

    finishWarmUp() { this.show.fill(0); this._write(); }

    get stats() { return { realm: this.realm, kind: this.K.id, count: LIFE_MAX, bursts: this.bursts, states: Array.from(this.fs) }; }

    dispose() {
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this.mesh.geometry.dispose(); this.material.dispose();
    }
}

/** Wing lattice, a crossed keel for the body, a tail strip. */
function buildCreature() {
    const v = [], idx = [];
    const strip = (nu, nv, part, u0, u1) => {
        const b = v.length / 3;
        for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) v.push(u0 + (u1 - u0) * i / nu, j / nv, part);
        for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
            const a = b + j * (nu + 1) + i, c = a + nu + 1;
            idx.push(a, a + 1, c, a + 1, c + 1, c);
        }
    };
    strip(10, 2, 0, -1, 1);
    strip(2, 5, 1, -1, 1);
    strip(2, 4, 2, -1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(v), 3));
    g.setIndex(idx);
    return g;
}
