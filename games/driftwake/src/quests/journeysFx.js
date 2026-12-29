/**
 * WHAT THE ACTIVITIES LOOK LIKE (lane CAMPAIGN): the line to follow, the cords
 * to cut, the ring to hold, and the light that is a person, a flame or a stray.
 *
 * One draw, in the drift-light of the glide lines (same shader text, so the
 * program is shared). Moving lights borrow the open ride's live slots
 * (world/wondersFx.js 0..7); while they are borrowed no star falls and no
 * spirit comes. Geometry is written when an activity starts; a steady frame
 * writes a few uniform rows.
 */
import * as THREE from "three";
import { S } from "../core/settings.js";
import { shader } from "../core/glsl.js";
import { emissionGain } from "../shaders/worldact.glsl.js";
import { PATH_MAX, pathVertex, pathFragment } from "../shaders/drift.glsl.js";
import { ACT, CORDS_MAX, ROUTE_MAX } from "./journeysActs.js";
import { KINDS, LINED, GLOW } from "./journeysMore.js";
import { ActProps } from "./journeysProps.js";

const GAIN = { cold: 0.46, sand: 0.70, ash: 0.50 };
const TINT = {
    cold: [[0.34, 0.78, 1.10], [0.95, 1.10, 1.20]],
    sand: [[0.16, 0.86, 1.05], [0.85, 1.20, 1.25]],
    ash: [[1.20, 0.34, 0.08], [1.35, 0.86, 0.36]],
};
const COL = { cold: "ice", sand: "gold", ash: "ember" };
const CORD_N = 14, RING_N = 72, SPOT_N = 36;
const ROW_ROUTE = 0, ROW_CORD = 1, ROW_RING = 6, ROW_SPOT = 7;
const V_CORD = ROUTE_MAX * 3, V_RING = V_CORD + CORDS_MAX * CORD_N * 3, V_SPOT = V_RING + (RING_N + 1) * 2;
const V_ALL = V_SPOT + (SPOT_N + 1) * 2;

const P3 = { x: 0, y: 0, z: 0 };

export class ActFx {
    /** @param {Record<string, any>} ctx needs crystals (scene and shared uniforms), terrain */
    constructor(ctx) {
        this.ctx = ctx;
        this.terrain = ctx.terrain;
        this.mesh = null;
        this._trail = new Float32Array(9);
        this._fresh = true;
        this._borrowed = false;
        this._routeN = -1;
        this._pulse = 0;
        this._k = 0;
        this.t = 0;
        this._ringRev = -1; this._beamRev = -1;
        this.props = new ActProps(ctx);
        if (!ctx.crystals || !ctx.crystals.material) return;
        this._rows = new Float32Array(PATH_MAX * 4);
        this._col = { value: new THREE.Vector3(0.34, 0.78, 1.1) }; this._hot = { value: new THREE.Vector3(1, 1.1, 1.2) }; this._gain = { value: 1 };
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: shader(pathVertex), fragmentShader: shader(pathFragment),
            uniforms: Object.assign({}, ctx.crystals.material.uniforms, {
                uPath: { value: this._rows }, uPathCol: this._col, uPathHot: this._hot, uPathGain: this._gain,
            }),
            side: THREE.DoubleSide, transparent: true, depthTest: true, depthWrite: false,
            blending: THREE.NormalBlending, premultipliedAlpha: true,
        });
        this.material.name = "actPaths";
        const g = this.geo = new THREE.BufferGeometry();
        this._p = new THREE.BufferAttribute(new Float32Array(V_ALL * 3), 3);
        this._u = new THREE.BufferAttribute(new Float32Array(V_ALL * 4), 4);
        g.setAttribute("position", this._p); g.setAttribute("aU", this._u);
        const I = [];
        const strip = (v0, n) => { for (let k = 0; k + 1 < n; k++) for (let j = 0; j < 2; j++) { const o = v0 + k * 3 + j; I.push(o, o + 1, o + 3, o + 1, o + 4, o + 3); } };
        const band = (v0, n) => { for (let k = 0; k < n; k++) { const o = v0 + k * 2; I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } };
        strip(0, ROUTE_MAX);
        for (let i = 0; i < CORDS_MAX; i++) strip(V_CORD + i * CORD_N * 3, CORD_N);
        band(V_RING, RING_N); band(V_SPOT, SPOT_N);
        g.setIndex(I);
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
        this.mesh = new THREE.Mesh(g, this.material);
        this.mesh.name = "actPaths";
        this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 2;
        // Drawn once by the boot's warm-up pass, then hidden until it is needed.
        this.mesh.visible = true;
        ctx.crystals.scene.add(this.mesh);
    }

    /** (the wayside pieces share this program, so one warm-up serves both) */
    get warmUpMeshes() { return this.mesh ? (this.props.mesh ? [this.mesh, this.props.mesh] : [this.mesh]) : []; }

    /** @param {string} t */
    setRealm(t) {
        this.realm = t;
        this._borrowed = false; this._fresh = true;
        if (!this.mesh) return;
        this._col.value.fromArray(TINT[t][0]); this._hot.value.fromArray(TINT[t][1]);
        this._rows.fill(0);
        this.mesh.visible = false;
        this.props.hide();
    }

    _v(i, x, y, z, a, b, c, d) {
        const P = this._p.array, U = this._u.array;
        P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
        U[i * 4] = a; U[i * 4 + 1] = b; U[i * 4 + 2] = c; U[i * 4 + 3] = d;
    }

    /** Write what `acts` has just started. */
    begin(acts) {
        this._fresh = true; this._routeN = -1; this._k = 0; this._ringRev = -1; this._beamRev = -1; this._threadRev = -1;
        this.props.begin(acts);
        if (!this.mesh) return;
        this._rows.fill(0);
        const T = this.terrain, a = acts.stops[0];
        if (acts.kind === "cut") {
            const y0 = T.heightAt(a.x, a.z);
            for (let i = 0; i < acts.need; i++) {
                const ux = acts.cords[i * 3], uz = acts.cords[i * 3 + 1];
                for (let k = 0; k < CORD_N; k++) {
                    const f = k / (CORD_N - 1), m = ACT.CUT_IN - 3 + f * (ACT.CUT_OUT - ACT.CUT_IN + 3), x = a.x + ux * m, z = a.z + uz * m;
                    // it sags from the stone's shoulder to a peg in the ground
                    const y = Math.max(T.heightAt(x, z) + 0.9, (y0 + 4.6) * (1 - f) + (T.heightAt(x, z) + 0.9) * f - Math.sin(f * Math.PI) * 1.2);
                    for (let j = -1; j <= 1; j++) this._v(V_CORD + (i * CORD_N + k) * 3 + j + 1, x, y + j * 0.75, z, k * 2.2, j, 0, ROW_CORD + i);
                }
            }
        }
        if (acts.kind === "hold") this._ring(V_RING, RING_N, a.x, a.z, ACT.HOLD_R, 0.8, ROW_RING);
        this._push();
    }

    _ring(v0, n, x, z, r, w, row) {
        const T = this.terrain;
        for (let k = 0; k <= n; k++) for (let j = 0; j < 2; j++) {
            const a = k / n * Math.PI * 2, q = r + (j ? w : -w), px = x + Math.sin(a) * q, pz = z - Math.cos(a) * q;
            this._v(v0 + k * 2 + j, px, T.heightAt(px, pz) + 0.32, pz, a, j * 2 - 1, 2, row);
        }
    }

    _route(R) {
        const T = this.terrain;
        for (let k = 0; k < ROUTE_MAX; k++) {
            const i = Math.min(k, R.n - 1), p = Math.max(0, i - 1), q = Math.min(R.n - 1, i + 1);
            const dx = R.x[q] - R.x[p], dz = R.z[q] - R.z[p], l = Math.sqrt(dx * dx + dz * dz) || 1;
            for (let j = -1; j <= 1; j++) {
                const x = R.x[i] - dz / l * j * 1.5, z = R.z[i] + dx / l * j * 1.5;
                this._v(k * 3 + j + 1, x, T.heightAt(x, z) + 0.15, z, i * R.gap, j, 0, ROW_ROUTE);
            }
        }
        this._push();
    }

    /** The line the board draws, laid along the footprints, oldest first. */
    _thread(A) {
        const F = A._foot, N = F.length / 2, T = this.terrain, n = Math.min(N, A._footN), first = A._footN - n;
        if (n < 2) return;
        const m = Math.min(ROUTE_MAX, N);
        for (let k = 0; k < ROUTE_MAX; k++) {
            const i = Math.min(k, m - 1, n - 1), o = ((first + i) % N) * 2, p = ((first + Math.max(0, i - 1)) % N) * 2, q = ((first + Math.min(n - 1, i + 1)) % N) * 2;
            const dx = F[q] - F[p], dz = F[q + 1] - F[p + 1], l = Math.sqrt(dx * dx + dz * dz) || 1;
            for (let j = -1; j <= 1; j++) {
                const x = F[o] - dz / l * j * 0.55, z = F[o + 1] + dx / l * j * 0.55;
                this._v(k * 3 + j + 1, x, T.heightAt(x, z) + 0.35, z, i * 2, j, 0, ROW_ROUTE);
            }
        }
        this._part(0, ROUTE_MAX * 3);
    }

    _push() { this._part(0, V_ALL); }

    /** A flash on whatever was just touched. */
    flash() { this._pulse = 1; }

    /**
     * @param {number} dt @param {any} acts
     * @param {{x:number,z:number,on:boolean,cast:boolean}} who someone standing by
     */
    update(dt, acts, who) {
        if (this._gain) this._gain.value = emissionGain(GAIN[this.realm] || 0.46, S);
        if (!(dt > 0)) return;
        this.t += dt;
        if (this._pulse > 0) this._pulse = Math.max(0, this._pulse - dt * 1.6);
        this._k += ((acts.on ? 1 : 0) - this._k) * Math.min(1, dt * 3);
        this.props.update(dt, acts);
        if (this.mesh) this._paths(acts);
        this._lights(dt, acts, who);
    }

    _paths(acts) {
        const R = this._rows, on = acts.on, show = on || this._k > 0.03;
        if (this.mesh.visible !== show) this.mesh.visible = show;
        if (!show) return;
        const route = on && (acts.kind === "ride" || acts.kind === "carry" || LINED[acts.kind]) && acts.route.ready;
        if (route && this._routeN !== acts.route.n) { this._routeN = acts.route.n; this._route(acts.route); R[3] = acts.route.length; this._fadeR = 0; }
        this._fadeR = Math.min(1, (this._fadeR || 0) + 0.02);
        const thread = on && acts.kind === "loop";
        if (thread && this._threadRev !== acts.threadRev) { this._threadRev = acts.threadRev; this._thread(acts); }
        R[0] = route ? 0.85 * this._fadeR : thread && acts._footN > 1 ? 1.5 : 0;
        R[1] = 1; R[2] = thread ? -40 : acts._along + 4;
        if (thread) { R[3] = 1e4; this._routeN = -1; }
        for (let i = 0; i < CORDS_MAX; i++) {
            if (on && acts.kind === "turn") break;
            const o = (ROW_CORD + i) * 4, live = on && acts.kind === "cut" && i < acts.need && acts.cords[i * 3 + 2] > 0;
            const want = live ? 1.7 : 0;
            R[o] += (want - R[o]) * (live ? 0.08 : 0.16);
            // the light runs in toward the stone, faster as the knot closes
            R[o + 1] = live ? 1 + (acts.bad ? 1.4 : 0) : 2;
            R[o + 2] = (1 - (this.t * (acts.bad ? 1.1 : 0.55)) % 1) * CORD_N * 2.2 - 5;
            R[o + 3] = 1e4;
        }
        const more = on && KINDS[acts.kind], q = acts.ring;
        if (more && acts.kind === "turn") this._beams(acts, R);
        if (more && q.on && this._ringRev !== q.rev) {
            this._ringRev = q.rev;
            this._ring(V_RING, RING_N, q.x, q.z, q.r, q.r > 30 ? 0.5 : 0.7, ROW_RING);
            this._part(V_RING, (RING_N + 1) * 2);
        }
        const g = ROW_RING * 4, ring = on && acts.kind === "hold" || more && q.on;
        R[g] = ring ? 1.1 + acts.meter * 0.6 : 0;
        R[g + 1] = this._pulse + (acts.bad ? 0.5 + 0.5 * Math.sin(this.t * 9) : acts.meter * 0.4);
    }

    /** Send only these vertices (the renderer forgets the ranges once sent). */
    _part(v0, n) {
        for (const a of [this._p, this._u]) { a.addUpdateRange(v0 * a.itemSize, n * a.itemSize); a.needsUpdate = true; }
    }

    /** The mirrors' light, one strip a mirror; only the one being turned moves. */
    _beams(acts, R) {
        const B = acts.beams, T = this.terrain;
        if (this._beamRev !== acts.beamRev) {
            this._beamRev = acts.beamRev;
            const from = Math.max(0, acts.have - 1), to = Math.min(CORDS_MAX - 1, acts.have);
            for (let i = from; i <= to; i++) {
                const o = i * 4, dx = B[o + 2] - B[o], dz = B[o + 3] - B[o + 1], y0 = T.heightAt(B[o], B[o + 1]) + 2.85, y1 = T.heightAt(B[o + 2], B[o + 3]) + 2.85;
                for (let k = 0; k < CORD_N; k++) {
                    const f = k / (CORD_N - 1), x = B[o] + dx * f, z = B[o + 1] + dz * f, y = Math.max(y0 + (y1 - y0) * f, T.heightAt(x, z) + 1.2);
                    for (let j = -1; j <= 1; j++) this._v(V_CORD + (i * CORD_N + k) * 3 + j + 1, x, y + j * (0.35 + f * 0.5), z, k * 2.2, j, 0, ROW_CORD + i);
                }
            }
            this._part(V_CORD + from * CORD_N * 3, (to - from + 1) * CORD_N * 3);
        }
        for (let i = 0; i < CORDS_MAX; i++) {
            const o = (ROW_CORD + i) * 4;
            R[o] = i < acts.have ? 1.5 : i === acts.have ? 1.0 : 0;
            R[o + 1] = 1.2; R[o + 2] = (this.t * 0.9 % 1) * CORD_N * 2.2; R[o + 3] = 1e4;
        }
    }

    /** What the second acts' things give off. */
    _glows(F, acts, col) {
        const G = acts.glow, g = 1 + this._pulse * 0.5;
        for (let i = 0; i < 8; i++) {
            const o = i * 5, kind = G[o], x = G[o + 1], z = G[o + 3], k = G[o + 4];
            if (kind === GLOW.NONE) { F.live(i, col, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0); continue; }
            const y = this.terrain.heightAt(x, z) + G[o + 2];
            if (kind === GLOW.FLAME) F.live(i, col, 1, x, y, z, 0.45, 0, 2.6, 0, 2.0, 0.20, 0.8, 0.35, 1.3 * k * g);
            else if (kind === GLOW.LAMP) F.live(i, col, 1, x, y, z, 0.10, 0, 0.4, 0, 0.8, 0.34, 0.2, 0.08, 1.5 * k);
            else if (kind === GLOW.STEAM) F.live(i, "pale", 1, x, y, z, 0.5, 0, 3.4, 0, 1.8, 0.24, 0.9, 0.6, 0.8 * k);
            else if (kind === GLOW.FIRE) F.live(i, "ember", 1, x, y, z, 0.75, 0, 2.2, 0, 0.9, 0.62, 1.1, 0.35, 1.5 * k);
            else F.live(i, this.realm === "cold" ? "snow" : this.realm === "sand" ? "sand" : "smoke", 0, x, y, z, 2.4, 0, 2.6, 0, 1.5, 1.3, 1.6, 1.0, 0.55 * k);
        }
    }

    /** The slots are borrowed: whatever was falling or fleeing there goes. */
    _borrow(yes) {
        const L = this.ctx.living, ride = L && L.ride;
        if (!L || !L.fx) return null;
        if (yes) {
            if (ride) {
                if (!this._borrowed && (ride.star.state || ride.spirit.state)) { ride.star.state = 0; ride.spirit.state = 0; }
                if (ride.eventIn < 25) ride.eventIn = 25;
            }
            if (!this._borrowed) { this._borrowed = true; L.fx.clearLive(); }
        } else if (this._borrowed) { this._borrowed = false; L.fx.clearLive(); }
        return yes ? L.fx : null;
    }

    /** A light sent into a fight; drawn in place of everything else. */
    aid(a) { this._aid = a; }

    _lights(dt, acts, who) {
        const aid = this._aid && this._aid.on ? this._aid : null;
        const on = acts.on, F = this._borrow(on || who.on || !!aid || !!(this.ctx.strongholdsFx && this.ctx.strongholdsFx.lit));
        if (!F) return;
        if (aid) {
            const c = aid.heal ? "gold" : "ice", y = this.terrain.heightAt(aid.x, aid.z), k = Math.min(1, aid.t * 3);
            for (let i = 0; i < 8; i++) F.live(i, c, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0);
            F.live(0, c, 1, aid.x, y + 1.1, aid.z, 0.12, 0, 0.3, 0, 0.8, 0.75, 0.3, 0.1, 1.7 * k);
            F.live(1, c, 1, aid.x, y + 0.5, aid.z, 1.6, 0, 1.8, 0, 1.7, 0.17, 0.7, 0.4, 1.3 * k);
            F.live(2, c, 1, aid.x, y + 2, aid.z, 0.14, 0, 9, 0, 2.4, 0.24, 1, 0.12, 1.0 * k);
            this._fresh = true;
            return;
        }
        // [M10 MISSION] a stronghold's yard has the lights while nothing else does
        const Y = !on && this.ctx.strongholdsFx;
        if (Y && Y.lit) { Y.lights(F, COL[this.realm]); this._fresh = true; return; }
        const T = this.terrain, col = COL[this.realm], it = acts.it, a = on ? acts.stops[0] : null;
        if (on && KINDS[acts.kind]) { this._glows(F, acts, col); this._fresh = true; return; }
        const none = (i) => F.live(i, col, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0);
        // the heart of a ring or a knot, and the carried flame
        if (on && it.held) {
            const c = this.ctx.character, k = 0.25 + 0.75 * acts.meter, y = c.position.y + 2.15;
            F.live(0, col, 1, c.position.x, y, c.position.z, 0.10, 0, 0.5, 0, 0.7, 0.30 + 0.26 * k, 0.2, 0.08, 1.5 * k);
            F.live(1, col, 1, c.position.x, y, c.position.z, 0.35, -c.velocity.x * 0.25, 0.7, -c.velocity.z * 0.25, 1.3, 0.12, 0.5, 0.30, 1.4 * k);
            none(2);
        } else if (on && acts.kind === "hold") {
            const y = T.heightAt(a.x, a.z), k = 0.35 + acts.meter;
            F.live(0, col, 1, a.x, y + 1.0, a.z, 1.4, 0, 3.0 + 5 * acts.meter, 0, 2.6, 0.20 + 0.14 * acts.meter, 1, 0.5, k);
            F.live(1, col, 1, a.x, y + 0.6, a.z, ACT.HOLD_R - 1, 0, 0.8, 0, 2.8, 0.11, 0.6, 0.5, 0.9 * k);
            none(2);
        } else if (on && acts.kind === "cut") {
            const y = T.heightAt(a.x, a.z), k = acts.phase === "live" ? 1.6 - acts.meter : 0.6;
            F.live(0, col, 1, a.x, y + 4.4, a.z, 0.8, 0, 0.4, 0, 1.1, 0.30, 1.2, 0.35, k);
            F.live(1, "smoke", 0, a.x, y + 3.6, a.z, 1.8, 0, 1.4, 0, 3.2, 1.5, 1.5, 0.9, 0.22 * k);
            none(2);
        } else { none(0); none(1); none(2); }

        // someone: the companion, the stray, the flame on the ground, or whoever waits
        let x = 0, z = 0, k = 0, tall = 0;
        if (on && it.on && !it.held) { x = it.x; z = it.z; k = 1; tall = acts.kind === "ride" ? 1 : 0; }
        else if (who.on) { x = who.x; z = who.z; k = 1; tall = 1; }
        if (k <= 0) { for (let i = 3; i < 8; i++) none(i); this._fresh = true; return; }
        const body = !(tall && who.cast), run = on && it.on && !it.held && acts.kind !== "carry";
        const y = T.heightAt(x, z) + (tall ? 1.5 : 1.2) + Math.sin(this.t * 2.6) * (tall ? 0.10 : 0.28), q = this._trail;
        if (this._fresh || Math.abs(q[0] - x) + Math.abs(q[2] - z) > 40) { this._fresh = false; for (let i = 0; i < 9; i += 3) { q[i] = x; q[i + 1] = y; q[i + 2] = z; } }
        const e = Math.min(1, dt * 7);
        for (let i = 0; i < 9; i += 3) {
            const tx = i ? q[i - 3] : x, ty = i ? q[i - 2] : y, tz = i ? q[i - 1] : z;
            q[i] += (tx - q[i]) * e; q[i + 1] += (ty - q[i + 1]) * e; q[i + 2] += (tz - q[i + 2]) * e;
        }
        const g = 1 + this._pulse;
        // a person stands: a tall soft column; a stray light is a point
        if (body) F.live(3, col, 1, x, y, z, tall ? 0.16 : 0.10, 0, tall ? 0.5 : 0.3, 0, tall ? 1.1 : 0.7, tall ? 0.42 : 0.62, tall ? 1.7 : 0.2, 0.10, 1.4 * g); else none(3);
        F.live(4, col, 1, x, y + (tall ? 0.3 : 0), z, 0.55, 0, 0.9, 0, 1.4, 0.13, tall ? 1.8 : 0.9, 0.35, 1.2 * g);
        if (run) {
            F.live(5, col, 1, q[0], q[1], q[2], 0.28, 0, 0.3, 0, 0.8, 0.40, 0.5, 0.2, 0.9);
            F.live(6, col, 1, q[3], q[4], q[5], 0.40, 0, 0.3, 0, 0.9, 0.26, 0.6, 0.3, 0.8);
            F.live(7, col, 1, q[6], q[7], q[8], 0.55, 0, 0.4, 0, 1.1, 0.16, 0.7, 0.4, 0.7);
        } else {
            // a thread of light straight up, to be seen from the last stop
            F.live(5, col, 1, x, y + 1, z, 0.12, 0, 9, 0, 3.0, 0.20, 1, 0.12, 0.9); none(6); none(7);
        }
    }

    /**
     * The ending, on the wall clock. The camera climbs three hundred metres while
     * the lights go, so each one sets out from beside the camera and grows with
     * the distance: the third to leave is as plain to see as the first.
     * @param {number} i 0..2 @param {number} u seconds since it set out
     * @param {boolean} ahead rides on over the land, rather than going down to it and staying lit
     * @param {{x:number,y:number,z:number,tx:number,ty:number,tz:number}} cam where the camera is and looks
     */
    farewell(i, u, ahead, cam) {
        const L = this.ctx.living;
        if (!L || !L.fx) return;
        const F = L.fx, T = this.terrain, col = ["ice", "gold", "ember"][i], W = this._leave || (this._leave = [null, null, null]);
        let w = W[i];
        if (!w || u < w.u) {
            const dx = cam.tx - cam.x, dy = cam.ty - cam.y, dz = cam.tz - cam.z, l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, h = Math.sqrt(dx * dx + dz * dz) || 1;
            const side = i === 1 ? 6 : -6, hx = dx / h, hz = dz / h;
            // off to one side of the view, and going down to a place of its own beside the first stone
            w = W[i] = { u, x: cam.x + dx / l * 20 - hz * side, y: cam.y + dy / l * 20 + 1, z: cam.z + dz / l * 20 + hx * side, hx, hz,
                gx: cam.tx - hz * side * h * 0.035, gz: cam.tz + hx * side * h * 0.035 };
        }
        w.u = u;
        const at = (q) => {
            if (ahead) {
                const m = q * 7 + q * q * 2.2;
                P3.x = w.x + w.hx * m; P3.z = w.z + w.hz * m;
                P3.y = Math.max(T.heightAt(P3.x, P3.z) + 5, w.y - q * 3) + Math.sin(q * 1.7) * 0.8;
            } else {
                const e = 1 - Math.exp(-q * 0.62);
                P3.x = w.x + (w.gx - w.x) * e; P3.z = w.z + (w.gz - w.z) * e;
                P3.y = w.y + (T.heightAt(w.gx, w.gz) + 2.5 - w.y) * e;
            }
        };
        at(u);
        const x = P3.x, y = P3.y, z = P3.z, dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
        const g = Math.max(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / 24), k = Math.min(1, u * 1.5) * (ahead ? Math.min(1, Math.max(0, (14 - u) / 4)) : 1);
        F.live(i * 2, col, 1, x, y, z, 0.18 * g, 0, 0.25 * g, 0, 1.6, 0.85 * g, 0.3 * g, 0.12 * g, 2.0 * k);
        at(Math.max(0, u - (ahead ? 0.32 : 0.45)));
        F.live(i * 2 + 1, col, 1, P3.x, P3.y, P3.z, 0.6 * g, 0, 0.3 * g, 0, 2.2, 0.36 * g, 0.5 * g, 0.3 * g, 1.6 * k);
    }

    farewellEnd() { this._leave = null; const L = this.ctx.living; if (L && L.fx) L.fx.clearLive(); this._borrowed = false; }

    dispose() {
        this.props.dispose();
        if (!this.mesh) return;
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this.geo.dispose(); this.material.dispose();
    }
}
