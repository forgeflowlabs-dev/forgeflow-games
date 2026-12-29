/**
 * FORM MESH [M10 PLACE]: sculpted things with moving parts, and the stone they
 * put into ctx.solids. Shrines, relic boxes, the portal and the strongholds are
 * all made of it, in the landmarks' own four materials per land:
 *   Cold  0 ice, 1 rock, 2 pale metal, 3 old wood
 *   Sand  0 sandstone, 1 dark brick, 2 brass, 3 red cloth
 *   Ash   0 basalt, 1 brick, 2 iron, 3 charred wood
 * Material 3 with `bob` is cloth in every land (shaders/forms.glsl.js).
 */
import * as THREE from "three";
import { shader } from "../core/glsl.js";
import { S } from "../core/settings.js";
import { Sculpt } from "./wondersSculpt.js";
import { solidSteps, standSolids, SOUNDS } from "./solidForms.js";
import { formVertex, formFragment, formDepthVertex, formPrepassVertex, ROWS } from "../shaders/forms.glsl.js";
import { landmarkPrepassFragment } from "../shaders/landmark.glsl.js";

export { ROWS };

/** The kit, plus: which part a piece belongs to, where it is solid, and named spots. */
export class FormSculpt extends Sculpt {
    reset() {
        super.reset();
        this.marks = []; this.solids = []; this.spots = []; this.pivots = [];
        this._part = 0; this.auto = false;
        return this;
    }

    /** Everything after this belongs to part k; its pivot is (x, y over its seat, z). */
    part(k, x = 0, y = 0, z = 0) {
        this.marks.push(this.pos.length / 3, k); this._part = k;
        if (k) this.pivots.push([k, x, y, z, this._seat]);
        return this;
    }

    /** An upright drum from the ground (or from `dy`) to height h over the seat. */
    drum(x, z, r, h, o = {}) { this.solids.push({ x, z, r, h, dy: o.dy === undefined ? -3 : o.dy, mat: o.mat, part: this._part, seat: this._seat }); return this; }

    /** An upright block; yaw turns its own x axis to (cos, sin). */
    slab(x, z, hx, hz, yaw, h, o = {}) { this.solids.push({ x, z, hx, hz, yaw, h, dy: o.dy === undefined ? -3 : o.dy, mat: o.mat, part: this._part, seat: this._seat }); return this; }

    /** A named place: comes back in world space. */
    spot(name, x, y, z, yaw = 0) { this.spots.push([name, x, y, z, yaw, this._seat]); return this; }

    /** Hanging cloth: top edge from a to b, `drop` long, torn at the foot. */
    cloth(a, b, drop, o = {}) {
        const n = o.nu || 7, m = o.nv || 9, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
        const tail = o.tail === undefined ? 0.16 : o.tail, k = this._k + 3;
        return this.sheet(n * 2, m, (u, v, p) => {
            const back = u > 0.5, s = back ? 2 - u * 2 : u * 2, e = back ? -0.012 : 0.012;
            const cut = 1 - tail * (0.5 + 0.5 * Math.sin(s * 19 + k)) - (o.swallow ? tail * 1.8 * (1 - Math.abs(s * 2 - 1)) : 0);
            const w = o.taper ? (s - 0.5) * (1 - o.taper * v) + 0.5 : s;
            p[0] = a[0] + dx * w + nx * (e + Math.sin(s * 7 + k) * 0.05 * v);
            p[1] = a[1] + dy * w - v * drop * cut;
            p[2] = a[2] + dz * w + nz * (e + Math.sin(s * 7 + k) * 0.05 * v);
        }, { mat: 3, bob: 1, amp: 0.012, amp2: 0, cav: 0.25, glow: (v) => 0.02 + 0.98 * v });
    }
}

/** The lowest ground under a foot, a touch buried. */
export function footing(T, x, z, rad) {
    let lo = T.heightAt(x, z);
    for (let k = 0; k < 8; k++) lo = Math.min(lo, T.heightAt(x + Math.cos(k * 0.7854) * rad, z + Math.sin(k * 0.7854) * rad));
    return lo - 0.10;
}

/** One uniform block for the wind and the rider, shared by every form. */
const WIND = { value: new THREE.Vector4(1, 0, 0.4, 0) }, RIDER = { value: new THREE.Vector4(0, -999, 0, 0) };

/** Once a frame, before anything is drawn (world/placeFrame in main.js). */
export function formFrame(dt, character) {
    if (!(dt > 0)) return;
    const a = S.windDirection * Math.PI / 180, w = WIND.value;
    w.x = Math.sin(a); w.y = -Math.cos(a); w.z = Math.min(1.4, S.windStrength); w.w += dt;
    if (character) {
        const p = character.position, v = character.velocity;
        RIDER.value.set(p.x, p.y, p.z, Math.min(1.1, Math.sqrt(v.x * v.x + v.z * v.z) * 0.07));
    }
}

export class FormMesh {
    /**
     * @param {Record<string, any>} ctx terrain, crystals, landmarks, solids
     * @param {{name:string, cascades?:number, range?:number}} o range: metres past which it is not drawn
     */
    constructor(ctx, o) {
        this.ctx = ctx; this.terrain = ctx.terrain;
        this.name = o.name; this.range = o.range || 1e9;
        const cr = ctx.crystals, base = cr.material.uniforms;
        this.A = []; this.B = [];
        for (let i = 0; i < ROWS; i++) { this.A.push(new THREE.Vector4()); this.B.push(new THREE.Vector4(1, 0, 0, 1)); }
        const mine = this._uniforms = { uFmA: { value: this.A }, uFmB: { value: this.B }, uFmWind: WIND, uFmRider: RIDER };
        this.own = { value: 0 };
        this.geo = new THREE.BufferGeometry();
        for (const [n, a] of [["position", new THREE.BufferAttribute(new Float32Array(12), 4)], ["aN", new THREE.BufferAttribute(new Int8Array(12), 4, true)], ["aM", new THREE.BufferAttribute(new Uint8Array(12), 4, true)]]) this.geo.setAttribute(n, a);
        this.geo.setIndex(new THREE.BufferAttribute(new Uint32Array(3), 1));
        this.geo.setDrawRange(0, 0);
        this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: shader(formVertex), fragmentShader: shader(formFragment),
            uniforms: Object.assign({}, base, ctx.landmarks.look, mine, { uFmOwn: this.own }),
            side: THREE.FrontSide, transparent: false, depthTest: true, depthWrite: true, blending: THREE.NoBlending,
        });
        const mesh = this.mesh = new THREE.Mesh(this.geo, this.material);
        mesh.name = this.name; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false;
        cr.scene.add(mesh);
        this._depth = [];
        const n = o.cascades === undefined ? 2 : o.cascades;
        if (n && cr.shadows && cr.shadows.registerCaster) cr.shadows.registerCaster(mesh, () => {
            const m = cr.shadows.makeCasterMaterial(formDepthVertex, mine);
            this._depth.push(m);
            return m;
        }, n);
        this.reset();
    }

    registerPrepass(depth) {
        const m = depth.makeCasterMaterial(formPrepassVertex, this._uniforms, { fragmentSource: landmarkPrepassFragment });
        this._depth.push(m);
        depth.registerCaster(this.mesh, m);
    }

    /** Empty it, and take its stone out of the world. */
    reset() {
        this._drop();
        this._v = []; this._n = []; this._m = []; this._i = [];
        this.verts = 0; this.count = 0; this.ready = false;
        for (let i = 0; i < ROWS; i++) { this.A[i].set(0, 0, 0, 0); this.B[i].set(1, 0, 0, 1); }
        this.box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        if (this.mesh) { this.mesh.visible = false; this.geo.setDrawRange(0, 0); }
        return this;
    }

    _drop() {
        const Z = this.ctx.solids;
        if (this.ids && Z) for (const l of this.ids) for (const id of l) Z.remove(id);
        this.ids = []; this._defs = [];
        for (let i = 0; i < ROWS; i++) { this.ids.push([]); this._defs.push([]); }
    }

    /**
     * Stand one sculpted thing on the ground. `S0` holds it already (wet or dry).
     * @param {FormSculpt} S0 @param {{row?:number, tag?:string, solids?:boolean}} o row: added to its part numbers
     * @returns {Record<string, {x:number,y:number,z:number,yaw:number}[]>} its spots
     */
    stand(S0, x, z, yaw, o = {}) { const g = this.standSteps(S0, x, z, yaw, o); for (;;) { const q = g.next(); if (q.done) return q.value; } }

    /** The same in steps, for a big one. */
    *standSteps(S0, x, z, yaw, o = {}) {
        const T = this.terrain, c = Math.cos(yaw), s = Math.sin(yaw), row = o.row || 0, Z = this.ctx.solids;
        const at = T.heightAt(x, z), sy = S0.seats.map((q) => footing(T, x + q[0] * c - q[1] * s, z + q[0] * s + q[1] * c, q[2]) + q[3]);
        const Y = (seat) => (seat >= 0 ? sy[seat] : at);
        const n = S0.pos.length / 3;
        if (n) {
            const P = new Float32Array(n * 4), N = new Int8Array(n * 4), M = new Uint8Array(n * 4), b = this.box;
            let mk = 0, part = 0;
            for (let i = 0; i < n; i++) {
                if (i % 3000 === 2999) yield 0;
                while (mk < S0.marks.length && S0.marks[mk] <= i) { part = S0.marks[mk + 1]; mk += 2; }
                const lx = S0.pos[i * 3], lz = S0.pos[i * 3 + 2], k = i * 4;
                const wx = x + lx * c - lz * s, wz = z + lx * s + lz * c, y = S0.pos[i * 3 + 1] + Y(S0.vSeat[i]);
                P[k] = wx; P[k + 1] = y; P[k + 2] = wz; P[k + 3] = y - T.heightAt(wx, wz);
                const nx = S0.nrm[i * 4], nz = S0.nrm[i * 4 + 2];
                N[k] = (nx * c - nz * s) * 127; N[k + 1] = S0.nrm[i * 4 + 1] * 127; N[k + 2] = (nx * s + nz * c) * 127; N[k + 3] = S0.nrm[i * 4 + 3] * 127;
                M[k] = S0.mat[i * 4]; M[k + 1] = S0.mat[i * 4 + 1]; M[k + 2] = S0.mat[i * 4 + 2] + 4 * (part ? part + row : 0); M[k + 3] = S0.mat[i * 4 + 3];
                if (wx < b[0]) b[0] = wx; if (y < b[1]) b[1] = y; if (wz < b[2]) b[2] = wz;
                if (wx > b[3]) b[3] = wx; if (y > b[4]) b[4] = y; if (wz > b[5]) b[5] = wz;
            }
            const I = new Uint32Array(S0.idx.length);
            for (let i = 0; i < I.length; i++) I[i] = S0.idx[i] + this.verts;
            this._v.push(P); this._n.push(N); this._m.push(M); this._i.push(I);
            this.verts += n; this.count += I.length;
        }
        for (const p of S0.pivots) this.A[p[0] + row].set(x + p[1] * c - p[3] * s, Y(p[4]) + p[2], z + p[1] * s + p[3] * c, this.A[p[0] + row].w);
        if (Z && o.solids !== false) for (const q of S0.solids) {
            const wx = x + q.x * c - q.z * s, wz = z + q.x * s + q.z * c, y = Y(q.seat), k = q.part ? q.part + row : 0;
            const d = { x: wx, z: wz, y0: y + q.dy, top: y + q.h, tag: o.tag || this.name, mat: q.mat };
            this._defs[k].push(Object.assign(d, q.r ? { r: q.r } : { hx: q.hx, hz: q.hz, yaw: q.yaw + yaw }));
        }
        // no hand-made ones: the sculpture says where it is solid
        if (Z && o.solids !== false && (S0.auto || !S0.solids.length)) {
            yield 0;
            const R = yield* solidSteps(S0), D = this._defs, take = (d) => { D[at2].push(d); return -1; };
            let at2 = 0;
            for (let i = 0; i < R.length; i += 10) {
                if (i % 2000 === 1990) yield 0;
                const p = Math.floor(R[i + 9] / 8);
                at2 = p ? p + row : 0;
                standSolids({ add: take, box: take }, R.subarray(i, i + 10), x, z, yaw, 1, Y, o.tag || this.name, this.ctx.landmarks.realm in SOUNDS ? this.ctx.landmarks.realm : "cold", T);
            }
        }
        yield 0;
        if (o.solid !== false) this.solid(true);
        const out = {};
        for (const q of S0.spots) (out[q[0]] = out[q[0]] || []).push({ x: x + q[1] * c - q[3] * s, y: Y(q[5]) + q[2], z: z + q[1] * s + q[3] * c, yaw: q[4] + yaw });
        return out;
    }

    /** Hand everything stood so far to the card. */
    upload() {
        const g = this.geo;
        if (!this.verts) return;
        const join = (l, T, n) => { const a = new T(n); let o = 0; for (const q of l) { a.set(q, o); o += q.length; } return a; };
        // three frees the old buffers with the attribute only on dispose()
        g.dispose();
        g.setAttribute("position", new THREE.BufferAttribute(join(this._v, Float32Array, this.verts * 4), 4));
        g.setAttribute("aN", new THREE.BufferAttribute(join(this._n, Int8Array, this.verts * 4), 4, true));
        g.setAttribute("aM", new THREE.BufferAttribute(join(this._m, Uint8Array, this.verts * 4), 4, true));
        g.setIndex(new THREE.BufferAttribute(join(this._i, Uint32Array, this.count), 1));
        g.setDrawRange(0, this.count);
        const b = this.box, r = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2 + 4;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2), r);
        this.mesh.frustumCulled = false;   // its shadow may be in view when it is not; see show()
        this.ready = true;
    }

    /** Draw it only when it is in reach. @returns {boolean} drawn */
    show(px, pz) {
        const s = this.geo.boundingSphere;
        const on = this.ready && Math.hypot(s.center.x - px, s.center.z - pz) - s.radius < this.range;
        this.mesh.visible = on;
        return on;
    }

    /** Part k turns by `a` about the level axis (ax, az), sits `lift` higher, glows by `glow`. */
    pose(k, a, ax, az, lift, glow) { this.A[k].w = a; const b = this.B[k]; b.x = ax; b.y = az; b.z = lift; b.w = glow; }

    /** All its stone in the world, or out of it (while it is under the ground). */
    solid(on) {
        const Z = this.ctx.solids;
        if (!Z) return;
        for (let k = 0; k < ROWS; k++) {
            if (!on) { for (const id of this.ids[k]) Z.remove(id); this.ids[k].length = 0; continue; }
            for (let i = this.ids[k].length; i < this._defs[k].length; i++) { const d = this._defs[k][i]; this.ids[k].push(d.r ? Z.add(d) : Z.box(d)); }
        }
    }

    /** The stone of part k goes (it fell, it opened). */
    unsolid(k) { const Z = this.ctx.solids; if (Z) for (const id of this.ids[k]) Z.remove(id); this.ids[k].length = 0; this._defs[k].length = 0; }

    dispose() {
        this._drop();
        const cr = this.ctx.crystals;
        if (cr.shadows && cr.shadows.unregisterCaster) cr.shadows.unregisterCaster(this.mesh);
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this.geo.dispose(); this.material.dispose();
        for (const m of this._depth) m.dispose();
    }
}
