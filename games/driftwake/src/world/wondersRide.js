/**
 * THE OPEN RIDE [LANE WORLD]: reasons to steer between two shrines.
 *
 *   GLIDE LINES  six per realm: drift-light lying in the ground's own fall
 *                line. Stay on one and it carries you: more speed, mana back.
 *   WIND GATES   at the end of a line: ride through for a shove.
 *   LEAPS        three per realm: a lit run-up to a lip, two pennants, a ring
 *                in the air. Jump at the lip and the light throws you.
 *   A STAR       falls now and then, and lies glowing until it is taken.
 *   A SPIRIT     of the Drift comes to be chased.
 *
 * Lines are laid out after the trials (they keep clear of them), a slice per
 * frame. During a trial every boost is off: par times stay honest.
 *
 * Emits: 'glide:start' {realm, line}  'glide:end' {realm, line, share, full}
 *   'windgate:passed' {realm, gate, x, z}  'leap:landed' {realm, leap, first}
 *   'star:fell' {realm, x, z}  'star:landed' {realm, x, z}  'star:taken' {realm}
 *   'spirit:seen' {realm, x, z}  'spirit:caught' {realm}  'spirit:gone' {realm}
 */
import * as THREE from "three";
import { S } from "../core/settings.js";
import { shader } from "../core/glsl.js";
import { emissionGain } from "../shaders/worldact.glsl.js";
import { PATH_MAX, pathVertex, pathFragment } from "../shaders/drift.glsl.js";
import { rngNext, rngSeed } from "../core/rng.js";
import { REALM_ORDER, realmToken } from "./realms.js";
import { post } from "./wondersProps.js";

/** Length in the plane. (Math.hypot allocates; these run every frame.) */
const len2 = (x, z) => Math.sqrt(x * x + z * z);

export const LINES = 6;
export const LEAPS = 3;
const SEG = 20, SEG_M = 9, FINE = 3;
const PTS = SEG * FINE + 1;
const TURNS = [0, 0.10, -0.10, 0.22, -0.22, 0.34, -0.34];
const UP = 0.25, DOWN = 0.72;
const EDGE_R = 505;
const ROW_GATE = LINES, ROW_LEAP = LINES * 2, ROW_RUN = LINES * 2 + LEAPS;
const GATE_R = 5.4, LEAP_R = 2.6, LEAP_AHEAD = 9, RUN_M = 34;

const GAIN = { cold: 0.40, sand: 0.62, ash: 0.44 };
const LINE_BOOST = 1.26, GATE_BOOST = 1.45, GATE_S = 2.6;
const LINE_MANA = 9, GATE_MANA = 18;
const LINE_HALF = 2.9;
/** First time / again: Wake Glass, share of a level. */
const PAY = {
    line: [6, 0.012, 0, 0], leap: [6, 0.012, 2, 0], star: [8, 0.02], spirit: [6, 0.015],
};
const AGAIN_S = 240;

const TINT = {
    cold: [[0.34, 0.78, 1.10], [0.95, 1.10, 1.20]], sand: [[0.03, 0.80, 0.52], [0.52, 1.18, 0.74]], ash: [[1.20, 0.34, 0.08], [1.35, 0.86, 0.36]],
};
const STAR_COL = { cold: "ice", sand: "gold", ash: "ember" };

export class OpenRide {
    /** @param {Record<string, any>} ctx @param {any} fx WorldFx @param {any} props SmallProps */
    constructor(ctx, fx, props) {
        this.ctx = ctx; this.fx = fx; this.props = props;
        this.terrain = ctx.terrain; this.character = ctx.character; this.bus = ctx.bus;
        this.realm = "cold";
        this.ready = false;
        this.lx = new Float32Array(LINES * PTS); this.ly = new Float32Array(LINES * PTS); this.lz = new Float32Array(LINES * PTS);
        this.ln = new Uint8Array(LINES);            // points in line i (0 = none)
        this.gate = new Float32Array(LINES * 5);    // x, y, z, heading, 1 = stands
        this.leap = new Float32Array(LEAPS * 6);    // lip x, y, z, heading, ring y, 1 = stands
        this.leaps = 0;
        this._gs = new Float32Array(LINES);         // last side of each gate
        this._again = new Float32Array(LINES + LEAPS);
        this.firsts = { lines: {}, leaps: {} };
        this._scan = 0;
        this.on = -1; this._at = 0; this._from = 0; this._to = 0; this._off = 0;
        this._push = 0;
        this.boost = 1; this._putBoost = -1; this._baseBoost = 1;
        this._thrown = -1;
        this._rng = new Uint32Array(1);
        this.eventIn = 90; this._turn = 0;
        this.star = { state: 0, t: 0, x: 0, y: 0, z: 0 };
        this.spirit = { state: 0, t: 0, x: 0, z: 0, h: 0, trail: new Float32Array(9) };
        this.stats = { glides: 0, full: 0, gates: 0, leaps: 0, stars: 0, spirits: 0, lineM: 0 };

        const rows = this._rows = new Float32Array(PATH_MAX * 4);
        this._col = { value: new THREE.Vector3() }; this._hot = { value: new THREE.Vector3() }; this._gain = { value: 1 };
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: shader(pathVertex), fragmentShader: shader(pathFragment),
            uniforms: Object.assign({}, ctx.crystals.material.uniforms, {
                uPath: { value: rows }, uPathCol: this._col, uPathHot: this._hot, uPathGain: this._gain,
            }),
            side: THREE.DoubleSide, transparent: true, depthTest: true, depthWrite: false,
            blending: THREE.NormalBlending, premultipliedAlpha: true,
        });
        this.material.name = "driftPaths";
        const maxV = LINES * PTS * 3 + LINES * 4 + LEAPS * (49 * 2 + 18 * 3);
        const g = this.geo = new THREE.BufferGeometry();
        this._p = new THREE.BufferAttribute(new Float32Array(maxV * 3), 3);
        this._u = new THREE.BufferAttribute(new Float32Array(maxV * 4), 4);
        this._i = new THREE.BufferAttribute(new Uint16Array(maxV * 6), 1);
        g.setAttribute("position", this._p); g.setAttribute("aU", this._u); g.setIndex(this._i);
        g.setDrawRange(0, 0);
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
        this.mesh = new THREE.Mesh(g, this.material);
        this.mesh.name = "driftPaths";
        this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 2;
        this.mesh.visible = false;
        ctx.crystals.scene.add(this.mesh);
        this._nv = 0; this._ni = 0;
    }

    get warmUpMeshes() { return [this.mesh]; }

    /** @param {string} token */
    setRealm(token) {
        const t = realmToken(token);
        this.realm = t;
        this.ready = false;
        this.mesh.visible = false;
        this._endGlide(false);
        this.on = -1; this._push = 0; this.boost = 1;
        this.ln.fill(0); this.gate.fill(0); this.leap.fill(0); this.leaps = 0; this._again.fill(0);
        this._rows.fill(0);
        this._rng[0] = rngSeed(REALM_ORDER.indexOf(t) + 1, 3301, 7, 4);
        this.eventIn = 80 + rngNext(this._rng, 0) * 50;
        this.star.state = 0; this.spirit.state = 0;
        this.fx.clearLive();
        this._col.value.fromArray(TINT[t][0]); this._hot.value.fromArray(TINT[t][1]);
    }

    /** [M10 MISSION] Has the mission spoken of these? Until then they are neither drawn nor felt. */
    get known() { const M = this.ctx.mission; return !M || M.known("lines"); }

    /* ---------------------------------------------------------------- layout */

    /** Is (x, z) free of everything that stands, by `pad` metres? */
    clear(x, z, pad) {
        if (len2(x, z) > EDGE_R) return false;
        const c = this.ctx, sh = c.shrine && c.shrine.positions ? c.shrine.positions : [];
        for (let i = 0; i < sh.length; i++) if (len2(x - sh[i].x, z - sh[i].z) < (i ? 50 : 20) + pad) return false;   // [M10 MISSION] a ring stone has walls round it now
        const A = c.landmarks._solid, n = c.landmarks._solidN;
        for (let i = 0; i < n; i++) { const o = i * 4, r = A[o + 2] + pad, dx = x - A[o], dz = z - A[o + 1]; if (dx * dx + dz * dz < r * r) return false; }
        const K = c.caches;
        if (K) for (let i = 0; i < K.x.length; i++) if (len2(x - K.x[i], z - K.z[i]) < 5 + pad) return false;
        const L = c.trials && c.trials._lines ? c.trials._lines[this.realm] : null;
        if (L) for (let k = 0; k < L.length; k++) {
            const q = L[k];
            if (!q) continue;
            for (let i = 0; i + 1 < q.n; i++) if (segDist(x, z, q.gx[i], q.gz[i], q.gx[i + 1], q.gz[i + 1]) < 8 + pad) return false;
        }
        return true;
    }

    _nearLines(x, z, lim, upto) {
        for (let i = 0; i < upto; i++) for (let k = 0; k < this.ln[i]; k += 3) {
            const o = i * PTS + k, dx = x - this.lx[o], dz = z - this.lz[o];
            if (dx * dx + dz * dz < lim * lim) return true;
        }
        return false;
    }

    /** One line by greedy walk. @returns {{x:number[], z:number[], s:number}} */
    _walk(x, z, h, line) {
        const T = this.terrain, X = [x], Z = [z], y0 = T.heightAt(x, z);
        let last = 0;
        for (let k = 0; k < SEG; k++) {
            let b = -1, bs = -Infinity;
            for (let j = 0; j < TURNS.length; j++) {
                const hh = h + TURNS[j], ux = Math.sin(hh), uz = -Math.cos(hh);
                let ok = true, prev = T.heightAt(x, z), sum = 0;
                for (let m = 3; m <= SEG_M && ok; m += 3) {
                    const px = x + ux * m, pz = z + uz * m, y = T.heightAt(px, pz), g = (y - prev) / 3;
                    if (g > UP || g < -DOWN) ok = false;
                    sum -= g * 3; prev = y;
                }
                if (!ok || !this.clear(x + ux * SEG_M, z + uz * SEG_M, 4) || this._nearLines(x + ux * SEG_M, z + uz * SEG_M, 26, line)) continue;
                // downhill, and no wobbling: a ride, not a zigzag
                const s = sum - Math.abs(TURNS[j]) * 2.2 - Math.abs(TURNS[j] - last) * 1.6;
                if (s > bs) { bs = s; b = j; }
            }
            if (b < 0) break;
            last = TURNS[b]; h += last;
            x += Math.sin(h) * SEG_M; z -= Math.cos(h) * SEG_M;
            X.push(x); Z.push(z);
        }
        return { x: X, z: Z, s: X.length + (y0 - T.heightAt(x, z)) * 0.18, h };
    }

    /** Layout as a generator: yields often, so a frame spends about 2 ms. */
    *build() {
        const T = this.terrain, sh = this.ctx.shrine.positions, ri = REALM_ORDER.indexOf(this.realm);
        const seedOf = new Uint32Array(1);
        for (let i = 0; i < LINES; i++) {
            // even lines run from shrine to shrine, odd ones out of the middle
            const a = sh[1 + i % 6], b = i % 2 ? sh[1 + (i + 3) % 6] : sh[1 + (i + 1) % 6];
            seedOf[0] = rngSeed(ri + 1, i + 1, 509, 6);
            let best = null;
            for (let q = 0; q < (best ? 26 : 60); q++) {
                const f = 0.16 + rngNext(seedOf, 0) * 0.34, side = (rngNext(seedOf, 0) - 0.5) * 130;
                const h0 = Math.atan2(b.x - a.x, -(b.z - a.z)), x = a.x + (b.x - a.x) * f + Math.cos(h0) * side, z = a.z + (b.z - a.z) * f + Math.sin(h0) * side;
                const h = h0 + (rngNext(seedOf, 0) - 0.5) * 0.9 + (q % 2 ? Math.PI : 0);
                if (this.clear(x, z, 5) && !this._nearLines(x, z, 30, i)) {
                    const w = this._walk(x, z, h, i);
                    if (w.x.length > (q < 26 ? 12 : 9) && (!best || w.s > best.s)) best = w;
                    if (best && best.x.length === SEG + 1 && best.s > SEG + 2) break;
                }
                yield 0;
            }
            if (best) this._setLine(i, best);
            yield 0;
        }
        yield* this._findLeaps(ri);
        yield* this._bakePaths();
        this.ready = true;
    }

    /** Smooth the walked corners into the ridden points. */
    _setLine(i, w) {
        const n = w.x.length, T = this.terrain, at = (A, k) => A[Math.max(0, Math.min(n - 1, k))];
        let c = 0;
        for (let k = 0; k < (n - 1) * FINE + 1; k++) {
            const s = Math.floor(k / FINE), t = (k % FINE) / FINE, o = i * PTS + c++;
            const cr = (A) => {
                const a = at(A, s - 1), b = at(A, s), d = at(A, s + 1), e = at(A, s + 2);
                return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
            };
            this.lx[o] = cr(w.x); this.lz[o] = cr(w.z); this.ly[o] = T.heightAt(this.lx[o], this.lz[o]);
        }
        this.ln[i] = c;
        this.stats.lineM += (c - 1) * SEG_M / FINE;
        // a gate 13 m past the end, square to the way the line leaves
        const e = i * PTS + c - 1, h = Math.atan2(this.lx[e] - this.lx[e - 3], -(this.lz[e] - this.lz[e - 3]));
        const gx = this.lx[e] + Math.sin(h) * 13, gz = this.lz[e] - Math.cos(h) * 13;
        if (!this.clear(gx, gz, 8)) return;
        const o = i * 5;
        this.gate[o] = gx; this.gate[o + 1] = T.heightAt(gx, gz); this.gate[o + 2] = gz; this.gate[o + 3] = h; this.gate[o + 4] = 1;
        if (this.known) for (const s of [-1, 1]) this.props.add(post, gx + Math.cos(h) * s * (GATE_R + 0.7), gz + Math.sin(h) * s * (GATE_R + 0.7), h, 300 + i * 2 + s, 0, s < 0 ? 1 : 0);
    }

    *_findLeaps(ri) {
        const T = this.terrain, R = new Uint32Array([rngSeed(ri + 1, 77, 1213, 8)]), found = [];
        for (let q = 0; q < 3600; q++) {
            if (q % 40 === 0) yield 0;
            const a = rngNext(R, 0) * Math.PI * 2, r = 110 + rngNext(R, 0) * 380, x = Math.sin(a) * r, z = Math.cos(a) * r;
            const h = rngNext(R, 0) * Math.PI * 2, ux = Math.sin(h), uz = -Math.cos(h), y = T.heightAt(x, z);
            const back = (y - T.heightAt(x - ux * 9, z - uz * 9)) / 9, on = (y - T.heightAt(x + ux * 12, z + uz * 12)) / 12;
            if (back < 0.02 || back > 0.24 || on < 0.17 || on > 0.62) continue;
            // the way in, and the way out
            let ok = true;
            for (let m = -RUN_M; m <= 40 && ok; m += 6) {
                const px = x + ux * m, pz = z + uz * m, g = (T.heightAt(px + ux * 3, pz + uz * 3) - T.heightAt(px - ux * 3, pz - uz * 3)) / 6;
                if (g > 0.30 || g < -0.80 || !this.clear(px, pz, 5)) ok = false;
            }
            if (!ok || this._nearLines(x, z, 45, LINES)) continue;
            found.push({ x, y, z, h, s: on + back * 0.8 });
        }
        found.sort((a, b) => b.s - a.s);
        const kept = [];
        // far apart, or, where the walls round the ring stones leave less room, a little less so
        for (const apart of [150, 95]) for (const f of found) {
            if (kept.length >= LEAPS) break;
            if (kept.some((k) => len2(k.x - f.x, k.z - f.z) < apart)) continue;
            const o = kept.length * 6, ux = Math.sin(f.h), uz = -Math.cos(f.h);
            this.leap[o] = f.x; this.leap[o + 1] = f.y; this.leap[o + 2] = f.z; this.leap[o + 3] = f.h;
            this.leap[o + 4] = T.heightAt(f.x + ux * LEAP_AHEAD, f.z + uz * LEAP_AHEAD) + 3.3; this.leap[o + 5] = 1;
            if (this.known) for (const s of [-1, 1]) this.props.add(post, f.x - uz * s * 3.4, f.z + ux * s * 3.4, f.h, 340 + kept.length * 2 + s, 0, s < 0 ? 1 : 0);
            kept.push(f);
        }
        this.leaps = kept.length;
        yield 0;
    }

    _v(x, y, z, a, b, c, d) {
        const P = this._p.array, U = this._u.array, o = this._nv;
        P[o * 3] = x; P[o * 3 + 1] = y; P[o * 3 + 2] = z;
        U[o * 4] = a; U[o * 4 + 1] = b; U[o * 4 + 2] = c; U[o * 4 + 3] = d;
        return this._nv++;
    }

    _q(a, b, c, d) { const I = this._i.array; let n = this._ni; I[n++] = a; I[n++] = b; I[n++] = c; I[n++] = b; I[n++] = d; I[n++] = c; this._ni = n; }

    /** A ribbon hugging the ground: three columns, so it bends over a crest. */
    _ribbon(n, at, half, row) {
        const T = this.terrain, c = [0, 0, 0, 0];
        let base = 0;
        for (let k = 0; k < n; k++) {
            at(k, c);
            for (let j = -1; j <= 1; j++) {
                const x = c[0] - c[3] * j * half, z = c[1] + c[2] * j * half;   // right = (-uz, ux)
                const v = this._v(x, T.heightAt(x, z) + 0.14, z, c[4], j, 0, row);
                if (k === 0 && j === -1) base = v;
            }
            if (k > 0) for (let j = 0; j < 2; j++) { const o = base + (k - 1) * 3 + j; this._q(o, o + 1, o + 3, o + 4); }
        }
    }

    *_bakePaths() {
        this._nv = 0; this._ni = 0;
        const T = this.terrain, step = SEG_M / FINE;
        for (let i = 0; i < LINES; i++) {
            const n = this.ln[i], b = i * PTS;
            if (n > 1) this._ribbon(n, (k, c) => {
                const p = b + Math.max(0, k - 1), q = b + Math.min(n - 1, k + 1), l = len2(this.lx[q] - this.lx[p], this.lz[q] - this.lz[p]) || 1;
                c[0] = this.lx[b + k]; c[1] = this.lz[b + k]; c[2] = (this.lx[q] - this.lx[p]) / l; c[3] = (this.lz[q] - this.lz[p]) / l; c[4] = k * step;
            }, 1.7, i);
            this._row(i, n > 1 ? 0.85 : 0, 0, -99, (n - 1) * step);
            const o = i * 5, G = this.gate;
            if (G[o + 4] > 0) {
                const rx = Math.cos(G[o + 3]), rz = Math.sin(G[o + 3]), y = G[o + 1] + 2.7;
                const a = this._v(G[o] - rx * GATE_R, y - GATE_R, G[o + 2] - rz * GATE_R, -1, -1, 1, ROW_GATE + i), e = this._v(G[o] + rx * GATE_R, y - GATE_R, G[o + 2] + rz * GATE_R, 1, -1, 1, ROW_GATE + i);
                const c = this._v(G[o] - rx * GATE_R, y + GATE_R, G[o + 2] - rz * GATE_R, -1, 1, 1, ROW_GATE + i), d = this._v(G[o] + rx * GATE_R, y + GATE_R, G[o + 2] + rz * GATE_R, 1, 1, 1, ROW_GATE + i);
                this._q(a, e, c, d);
                this._row(ROW_GATE + i, 1, 0, 0, 0);
            }
            yield 0;
        }
        for (let i = 0; i < this.leaps; i++) {
            const o = i * 6, L = this.leap, h = L[o + 3], ux = Math.sin(h), uz = -Math.cos(h);
            this._ribbon(18, (k, c) => { const m = (k - 17) * RUN_M / 17; c[0] = L[o] + ux * m; c[1] = L[o + 2] + uz * m; c[2] = ux; c[3] = uz; c[4] = k * RUN_M / 17; }, 1.7, ROW_RUN + i);
            this._row(ROW_RUN + i, 0.85, 0, -99, RUN_M + 9);
            const cx = L[o] + ux * LEAP_AHEAD, cz = L[o + 2] + uz * LEAP_AHEAD, b = this._nv;
            for (let k = 0; k <= 48; k++) for (let j = 0; j < 2; j++) {
                const a = k / 48 * Math.PI * 2, r = LEAP_R + (j ? 0.24 : -0.24);
                this._v(cx - uz * Math.cos(a) * r, L[o + 4] + Math.sin(a) * r, cz + ux * Math.cos(a) * r, a, j * 2 - 1, 2, ROW_LEAP + i);
                if (k > 0 && j) { const q = b + (k - 1) * 2; this._q(q, q + 1, q + 2, q + 3); }
            }
            this._row(ROW_LEAP + i, 1, 0, 0, 0);
            yield 0;
        }
        this._p.needsUpdate = true; this._u.needsUpdate = true; this._i.needsUpdate = true;
        this.geo.setDrawRange(0, this._ni);
        this.mesh.visible = this._ni > 0 && this.known;
        void T;
    }

    _row(r, a, b, c, d) { const o = r * 4; this._rows[o] = a; this._rows[o + 1] = b; this._rows[o + 2] = c; this._rows[o + 3] = d; }

    /* ------------------------------------------------------------------ live */

    /** @param {number} dt */
    update(dt) {
        this._gain.value = emissionGain(GAIN[this.realm], S);
        if (dt <= 0) return;
        const c = this.character, trial = !!(this.ctx.trials && this.ctx.trials.activeIdx >= 0);
        for (let i = 0; i < this._again.length; i++) if (this._again[i] > 0) this._again[i] -= dt;
        for (let r = ROW_GATE; r < ROW_RUN; r++) { const o = r * 4 + 1; if (this._rows[o] > 0) this._rows[o] = Math.max(0, this._rows[o] - dt * 1.4); }
        if (this._push > 0) this._push -= dt;
        const known = this.known;
        if (this.ready && this.mesh.visible !== (known && this._ni > 0)) this.mesh.visible = known && this._ni > 0;
        if (this.ready && known) {
            this._glide(dt, c, trial);
            this._gates(c, trial);
            this._leap(c, trial);
            this._events(dt, c, trial);
        }
        this._speed(dt, trial);
    }

    /** The surf cap is `mods.surfSpeed`; whoever else writes it keeps the last word. */
    _speed(dt, trial) {
        const want = trial ? 1 : (this._push > 0 ? GATE_BOOST : (this.on >= 0 ? LINE_BOOST : 1));
        const k = want > this.boost ? 3.5 : 0.9;
        this.boost += (want - this.boost) * Math.min(1, k * dt);
        if (Math.abs(this.boost - want) < 0.002) this.boost = want;
        const m = this.ctx.mods;
        if (!m) return;
        if (m.surfSpeed !== this._putBoost) this._baseBoost = m.surfSpeed;
        const put = this._baseBoost * this.boost;
        if (put !== m.surfSpeed) m.surfSpeed = put;
        this._putBoost = put;
    }

    _glide(dt, c, trial) {
        const px = c.position.x, pz = c.position.z;
        if (this.on < 0) {
            if (trial || c.surf < 0.5) return;
            // one line a frame is plenty: they are 180 m long
            const i = this._scan = (this._scan + 1) % LINES, n = this.ln[i], b = i * PTS;
            for (let k = 0; k < n - 2; k++) {
                const dx = px - this.lx[b + k], dz = pz - this.lz[b + k];
                if (dx * dx + dz * dz > LINE_HALF * LINE_HALF) continue;
                const tx = this.lx[b + k + 1] - this.lx[b + k], tz = this.lz[b + k + 1] - this.lz[b + k];
                if (tx * c.velocity.x + tz * c.velocity.z < 0.55 * len2(tx, tz) * c.speed || c.speed < 4) continue;
                this.on = i; this._at = k; this._from = k; this._to = k; this._off = 0;
                this.stats.glides++;
                if (this.bus) this.bus.emit("glide:start", { realm: this.realm, line: i });
                break;
            }
            return;
        }
        const i = this.on, n = this.ln[i], b = i * PTS;
        let bd = Infinity, bk = this._at;
        for (let k = Math.max(0, this._at - 2); k <= Math.min(n - 1, this._at + 5); k++) {
            const d = len2(px - this.lx[b + k], pz - this.lz[b + k]);
            if (d < bd) { bd = d; bk = k; }
        }
        this._at = bk; if (bk > this._to) this._to = bk;
        this._off = bd > LINE_HALF || c.surf < 0.4 ? this._off + dt : 0;
        if (trial || this._off > 0.45 || bk >= n - 1) { this._endGlide(true); return; }
        const o = i * 4;
        this._rows[o + 1] = Math.min(1, this._rows[o + 1] + dt * 3); this._rows[o + 2] = bk * SEG_M / FINE;
        c.mana = Math.min(c.manaMax, c.mana + LINE_MANA * dt);
        // the light carries you: a push along the line, never a steer
        const e = b + Math.min(n - 2, bk), tx = this.lx[e + 1] - this.lx[e], tz = this.lz[e + 1] - this.lz[e], l = len2(tx, tz) || 1;
        c.velocity.x += tx / l * 6 * dt; c.velocity.z += tz / l * 6 * dt;
    }

    _endGlide(tell) {
        if (this.on < 0) return;
        const i = this.on, n = this.ln[i], share = n > 1 ? (this._to - this._from) / (n - 1) : 0, full = share >= 0.72;
        this.on = -1;
        this._rows[i * 4 + 1] = 0; this._rows[i * 4 + 2] = -99;
        if (!tell) return;
        if (this.bus) this.bus.emit("glide:end", { realm: this.realm, line: i, share: +share.toFixed(2), full });
        if (full) { this.stats.full++; this._pay("line", i, this.firsts.lines, "A glide line, ridden whole"); }
    }

    _gates(c, trial) {
        const G = this.gate;
        for (let i = 0; i < LINES; i++) {
            const o = i * 5;
            if (!G[o + 4]) continue;
            const dx = c.position.x - G[o], dz = c.position.z - G[o + 2], ux = Math.sin(G[o + 3]), uz = -Math.cos(G[o + 3]);
            const s = dx * ux + dz * uz, was = this._gs[i];
            this._gs[i] = s;
            if (trial || was === 0 || was * s > 0 || Math.abs(was) > 3 || Math.abs(dx * -uz + dz * ux) > GATE_R || c.surf < 0.5) continue;
            const k = s > 0 ? 1 : -1;
            this._push = GATE_S;
            c.velocity.x += ux * k * 5; c.velocity.z += uz * k * 5;
            c.mana = Math.min(c.manaMax, c.mana + GATE_MANA);
            this._rows[(ROW_GATE + i) * 4 + 1] = 1;
            this.stats.gates++;
            if (this.bus) this.bus.emit("windgate:passed", { realm: this.realm, gate: i, x: G[o], z: G[o + 2] });
        }
    }

    _leap(c, trial) {
        const L = this.leap;
        if (!c.airborne) { this._thrown = -1; }
        for (let i = 0; i < this.leaps; i++) {
            const o = i * 6, dx = c.position.x - L[o], dz = c.position.z - L[o + 2];
            if (dx * dx + dz * dz > 900) continue;
            const ux = Math.sin(L[o + 3]), uz = -Math.cos(L[o + 3]), s = dx * ux + dz * uz, w = Math.abs(dx * -uz + dz * ux);
            // off the lip, on the board, going the right way: the light throws you
            if (!trial && this._thrown < 0 && c.airborne && c.airTime < 0.12 && s > -7 && s < 3.5 && w < 3.6 && c.surf > 0.5 && c.velocity.x * ux + c.velocity.z * uz > 6) {
                this._thrown = i; c.vertVel = Math.max(9.4, c.vertVel + 4.2);
                c._jumpCut = true;               // a tapped jump is not cut short: the light has him now
                this._push = Math.max(this._push, 0.9);
                this._rows[(ROW_RUN + i) * 4 + 1] = 1; this._rows[(ROW_RUN + i) * 4 + 2] = RUN_M;
                if (this.bus) this.bus.emit("leap:thrown", { realm: this.realm, leap: i, x: L[o], z: L[o + 2] });
            }
            const r = (ROW_RUN + i) * 4 + 1;
            if (this._thrown < 0 && this._rows[r] > 0) this._rows[r] = 0;
            if (this._thrown === i && this._rows[(ROW_LEAP + i) * 4 + 1] === 0 && Math.abs(s - LEAP_AHEAD) < 1.6 && w < LEAP_R + 0.5 && c.airHeight > 0.5) {
                this._rows[(ROW_LEAP + i) * 4 + 1] = 1;
                this.stats.leaps++;
                const first = this._pay("leap", LINES + i, this.firsts.leaps, "Through the ring", i);
                if (this.bus) this.bus.emit("leap:landed", { realm: this.realm, leap: i, first });
            }
        }
    }

    /** Reward once properly, then a token after a while. @returns {boolean} first */
    _pay(kind, slot, book, desc, key = slot) {
        const P = PAY[kind];
        let glass = P[0], share = P[1], first = true;
        if (book) {
            const id = this.realm + "." + key;
            first = !book[id];
            if (!first) { if (this._again[slot] > 0) return false; glass = P[2]; share = P[3]; }
            book[id] = 1; this._again[slot] = AGAIN_S;
        }
        const pr = this.ctx.progression;
        if (glass > 0 && this.bus) this.bus.emit("reward", { kind: "glass", id: "glass", name: "Wake Glass", desc, amount: glass, source: kind });
        if (share > 0 && pr && pr.xpNeed > 0) pr.addXP(Math.max(1, Math.round(pr.xpNeed * share)), "world");
        return first;
    }

    /* ---------------------------------------------------------------- events */

    _busy() {
        const b = this.ctx.bosses;
        return !!(b && b.state && b.state !== "idle");
    }

    _events(dt, c, trial) {
        const s = this.star, w = this.spirit;
        if (s.state === 0 && w.state === 0) {
            if (!trial && c.speed > 3 && !this._busy()) this.eventIn -= dt;
            if (this.eventIn <= 0) {
                const ok = this._turn % 2 === 0 ? this.callStar() : this.callSpirit();
                if (ok) { this._turn++; this.eventIn = 150 + rngNext(this._rng, 0) * 110; } else this.eventIn = 6;
            }
        }
        if (s.state) this._star(dt, c);
        if (w.state) this._spirit(dt, c);
    }

    /** Open ground ahead of the rider, or null. */
    _ahead(d0, d1, spread) {
        const c = this.character, h = c.speed > 2 ? Math.atan2(c.velocity.x, -c.velocity.z) : c.facing || 0;
        for (let q = 0; q < 14; q++) {
            const a = h + (rngNext(this._rng, 0) - 0.5) * spread * (1 + q * 0.4), d = d0 + rngNext(this._rng, 0) * (d1 - d0);
            const x = c.position.x + Math.sin(a) * d, z = c.position.z - Math.cos(a) * d;
            if (this.clear(x, z, 4)) { this._ax = x; this._az = z; this._ah = a; return true; }
        }
        return false;
    }

    callStar() {
        if (!this.ready || this.star.state || !this._ahead(75, 125, 0.9)) return false;
        const s = this.star;
        s.state = 1; s.t = 0; s.x = this._ax; s.z = this._az; s.y = this.terrain.heightAt(s.x, s.z);
        s.dx = Math.cos(this._ah); s.dz = Math.sin(this._ah);
        this.stats.stars++;
        if (this.bus) this.bus.emit("star:fell", { realm: this.realm, x: s.x, z: s.z });
        return true;
    }

    _star(dt, c) {
        const s = this.star, F = this.fx, col = STAR_COL[this.realm], FALL = 2.6;
        s.t += dt;
        if (s.state === 1) {
            for (let k = 0; k < 5; k++) {
                const u = Math.max(0, 1 - (s.t - k * 0.09) / FALL);
                F.live(k, col, 1, s.x + s.dx * 120 * u, s.y + 0.4 + 135 * u, s.z + s.dz * 120 * u, 0.5 + k * 0.5, s.dx * 9, 10, s.dz * 9, 0.5 + k * 0.1, 1.5 - k * 0.22, 1, 0.2, 1.7 - k * 0.24);
            }
            if (s.t < FALL) return;
            s.state = 2; s.t = 0;
            F.clearLive();
            F.live(0, col, 1, s.x, s.y + 0.6, s.z, 0.35, 0, 7.5, 0, 2.6, 0.34, 0.6, 0.25, 1.5);
            F.live(1, col, 1, s.x, s.y + 0.5, s.z, 1.9, 0, 0.8, 0, 2.4, 0.16, 0.6, 0.5, 1.1);
            F.live(2, this.realm === "cold" ? "snow" : (this.realm === "sand" ? "sand" : "pale"), 0, s.x, s.y + 1, s.z, 3.5, 0, 2.2, 0, 2.8, 2.6, 1.5, 1.4, 0.34);
            if (this.bus) this.bus.emit("star:landed", { realm: this.realm, x: s.x, z: s.z });
            return;
        }
        if (s.t > 2.6 && s.t - dt <= 2.6) F.live(2, col, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0);
        const near = len2(c.position.x - s.x, c.position.z - s.z) < 3.4;
        if (near) {
            c.mana = c.manaMax;
            this._pay("star", 0, null, "A star, still warm");
            if (this.bus) this.bus.emit("star:taken", { realm: this.realm, x: s.x, z: s.z });
        }
        if (near || s.t > 95) { s.state = 0; F.clearLive(); }
    }

    callSpirit() {
        if (!this.ready || this.spirit.state || !this._ahead(24, 34, 1.0)) return false;
        const w = this.spirit;
        w.state = 1; w.t = 0; w.x = this._ax; w.z = this._az; w.h = this._ah;
        for (let k = 0; k < 9; k += 3) { w.trail[k] = w.x; w.trail[k + 1] = this.terrain.heightAt(w.x, w.z) + 1.6; w.trail[k + 2] = w.z; }
        this.stats.spirits++;
        if (this.bus) this.bus.emit("spirit:seen", { realm: this.realm, x: w.x, z: w.z });
        return true;
    }

    _spirit(dt, c) {
        const w = this.spirit, F = this.fx, T = this.terrain;
        w.t += dt;
        const dx = w.x - c.position.x, dz = w.z - c.position.z, d = len2(dx, dz) || 1;
        // it runs from you in long curves, waits if you fall behind, and tires
        const away = Math.atan2(dx, -dz) + Math.sin(w.t * 0.9) * 0.75;
        let turn = away - w.h; turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
        w.h += turn * Math.min(1, 2.2 * dt);
        if (!this.clear(w.x + Math.sin(w.h) * 9, w.z - Math.cos(w.h) * 9, 1)) w.h += 2.6 * dt;
        const v = d > 42 ? 3 : (d > 20 ? 9.5 : 12.6 - Math.min(4.2, Math.max(0, w.t - 9) * 0.32));
        w.x += Math.sin(w.h) * v * dt; w.z -= Math.cos(w.h) * v * dt;
        const y = T.heightAt(w.x, w.z) + 1.5 + Math.sin(w.t * 3.1) * 0.35, k = Math.min(1, w.t * 1.5) * Math.min(1, Math.max(0, 46 - w.t));
        const q = w.trail, a = Math.min(1, dt * 7);
        q[0] += (w.x - q[0]) * a; q[1] += (y - q[1]) * a; q[2] += (w.z - q[2]) * a;
        q[3] += (q[0] - q[3]) * a; q[4] += (q[1] - q[4]) * a; q[5] += (q[2] - q[5]) * a;
        q[6] += (q[3] - q[6]) * a; q[7] += (q[4] - q[7]) * a; q[8] += (q[5] - q[8]) * a;
        const col = STAR_COL[this.realm];
        F.live(3, col, 1, w.x, y, w.z, 0.12, 0, 0.3, 0, 0.7, 0.62, 0.2, 0.10, 1.5 * k);
        F.live(4, col, 1, w.x, y, w.z, 0.55, 0, 0.9, 0, 1.2, 0.13, 0.9, 0.35, 1.2 * k);
        F.live(5, col, 1, q[0], q[1], q[2], 0.28, 0, 0.3, 0, 0.8, 0.40, 0.4, 0.2, 0.9 * k);
        F.live(6, col, 1, q[3], q[4], q[5], 0.40, 0, 0.3, 0, 0.9, 0.26, 0.5, 0.3, 0.8 * k);
        F.live(7, col, 1, q[6], q[7], q[8], 0.55, 0, 0.4, 0, 1.1, 0.16, 0.6, 0.4, 0.7 * k);
        const got = d < 3.2 && w.t > 1.2;
        if (got) {
            c.mana = c.manaMax; this._push = GATE_S;
            this._pay("spirit", 0, null, "It let itself be caught");
            if (this.bus) this.bus.emit("spirit:caught", { realm: this.realm, x: w.x, z: w.z });
        } else if (w.t > 46 || d > 90) {
            if (this.bus) this.bus.emit("spirit:gone", { realm: this.realm });
        } else return;
        w.state = 0;
        F.clearLive();
    }

    get debug() {
        return { ready: this.ready, lines: Array.from(this.ln), gates: LINES - Array.from({ length: LINES }, (_, i) => this.gate[i * 5 + 4]).filter((v) => !v).length,
            leaps: this.leaps, on: this.on, boost: +this.boost.toFixed(3), eventIn: Math.round(this.eventIn), star: this.star.state, spirit: this.spirit.state, stats: this.stats };
    }

    dispose() {
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this.geo.dispose(); this.material.dispose();
    }
}

function segDist(x, z, ax, az, bx, bz) {
    const sx = bx - ax, sz = bz - az, l2 = sx * sx + sz * sz;
    let f = l2 > 0 ? ((x - ax) * sx + (z - az) * sz) / l2 : 0;
    f = f < 0 ? 0 : (f > 1 ? 1 : f);
    return len2(x - ax - sx * f, z - az - sz * f);
}
