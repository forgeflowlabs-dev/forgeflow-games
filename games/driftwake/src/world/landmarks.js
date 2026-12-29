/**
 * LANDMARKS: the monuments that give each realm a horizon [LANE WORLD].
 *
 * Fifteen landmarks of six types per realm, and one WONDER a hundred metres
 * across. The forms live in wondersForms.js, the modelling kit in
 * wondersSculpt.js, the look in shaders/landmark.glsl.js; this file decides
 * where they stand, bakes a realm when it is entered, and answers the questions
 * the rest of the world asks about them.
 *
 * WHAT OTHERS RELY ON
 *   instances[]   { type, realm, label, x, z, y, yaw, prism0, prisms, wonder }
 *                 Per realm: sites 0..14 in a STABLE order (cache saves are keyed
 *                 by site), then the wonder (wonder: true), so the map names it.
 *   _texData      collision hulls, RGBA rows: row 0 (x, y, z, height), row 1
 *                 (axis xyz, radius), `prismCount` wide. `prism0 / prisms` is an
 *                 instance's range.
 *   _regroundIn   > 0 while the new ground is still being baked.
 *   laneYaw       every landmark is turned so its open lane (local z, at least
 *                 16 m wide) runs down the local slope: trials ride through it.
 *
 * PLACEMENT is deterministic: a hashed jitter grid, each cell nudged to its
 * flattest spot, accepted by distance to the shrines, to each other, and to the
 * wonder, which is placed first on the flattest ground between two shrines.
 *
 * COST: 1 beauty draw, 2 cascades, 1 depth-prepass draw. A steady frame writes
 * two scalars. A realm's mesh is baked the first time it is entered, behind the
 * crossing veil; the old realm's stones are gone the moment the swap starts.
 */
import * as THREE from "three";

import { shader } from "../core/glsl.js";
import { S } from "../core/settings.js";
import { emissionGain } from "../shaders/worldact.glsl.js";
import {
    landmarkVertex, landmarkFragment, landmarkDepthVertex, landmarkPrepassVertex, landmarkPrepassFragment,
} from "../shaders/landmark.glsl.js";
import { REALM_ORDER, realmToken } from "./realms.js";
import { gradeAt } from "./shrine.js";
import { Sculpt } from "./wondersSculpt.js";
import { solidsOf, standSolids } from "./solidForms.js";
import { LANDMARK_TYPES, WONDERS } from "./wondersForms.js";

export { LANDMARK_TYPES, WONDERS };

/** Landmarks per realm. Cache saves are keyed by site 0..14: never change it. */
export const SITES = 15;
const MIN_SPACING = 118;
const SHRINE_CLEAR = 120;
const MIN_R = 150;
const MAX_R = 545;
const CELL = 90;
const GRID_N = 13;
const JITTER = 30;
const NUDGE_SPAN = 24;
const NUDGE_STEP = 8;
/** Walk order of the grid per realm; each is coprime to 13 x 13. */
const STRIDE = { cold: 23, sand: 47, ash: 89 };
/** The wonder keeps this much more than its own radius from every landmark. */
const WONDER_GAP = 62;
const LANDMARK_CASCADES = 2;
/** Frames from setRealm until the re-baked ground can be read (shrine.js uses
 *  the same count for the same reason). */
const REGROUND_FRAMES = 3;
const SEAT_SAMPLES = 12;
const LANE_HALF = 62;
/** Buffer capacity: the largest realm, with room. */
const MAX_VERTS = 120000;
const MAX_INDEX = 660000;
/** Hulls lower than this are ridden over, not into. */
const SOLID_MIN_H = 2.6;

/** The three trial types stand three times, the three story scenes twice. */
const ORDER = [0, 1, 2, 3, 4, 0, 1, 2, 5, 3, 0, 1, 2, 4, 5];

export const TYPES_BY_REALM = { cold: [], sand: [], ash: [] };
for (const k in LANDMARK_TYPES) TYPES_BY_REALM[LANDMARK_TYPES[k].realm].push(k);

/** Four materials per realm, linear albedo: lo, hi, [roughness, metal, wrap, bump]. */
const LOOK = {
    cold: {
        rows: [
            [[0.085, 0.205, 0.330], [0.36, 0.56, 0.72], [0.26, 0, 0.42, 0.55]],
            [[0.040, 0.048, 0.064], [0.150, 0.168, 0.200], [0.72, 0, 0.20, 0.9]],
            [[0.090, 0.120, 0.140], [0.34, 0.40, 0.44], [0.42, 0.8, 0.10, 0.4]],
            [[0.042, 0.029, 0.021], [0.130, 0.092, 0.066], [0.82, 0, 0.22, 0.8]],
        ],
        cloth: [[[0.050, 0.020, 0.040], [0.150, 0.055, 0.100]], [[0.300, 0.190, 0.060], [0.720, 0.500, 0.190]]],
        cap: [0.80, 0.84, 0.91], capP: [0.50, 0.96, 2.6, 1],
        glowA: [0.05, 0.42, 0.95], glowB: [0.55, 0.95, 1.10], gain: 0.62, speed: 0.95, travel: 0.085, run: 1,
        haze: [0.55, 30, 0.90, 0.60], facet: 0.42,
    },
    sand: {
        rows: [
            [[0.205, 0.132, 0.078], [0.47, 0.335, 0.205], [0.84, 0, 0.18, 0.95]],
            [[0.115, 0.064, 0.042], [0.265, 0.160, 0.100], [0.80, 0, 0.18, 0.9]],
            [[0.230, 0.115, 0.034], [0.78, 0.49, 0.170], [0.34, 0.95, 0.05, 0.25]],
            [[0.200, 0.030, 0.022], [0.400, 0.080, 0.045], [0.90, 0, 0.40, 0.4]],
        ],
        cloth: [[[0.110, 0.012, 0.012], [0.300, 0.045, 0.032]], [[0.030, 0.110, 0.120], [0.100, 0.290, 0.290]]],
        cap: [0.60, 0.485, 0.330], capP: [0.66, 0.92, 2.2, 0],
        glowA: [1.0, 0.42, 0.07], glowB: [1.25, 0.86, 0.36], gain: 0.62, speed: 0.7, travel: 0.07, run: 0.75,
        haze: [0.50, 30, 0.90, 0.60], facet: 0.22,
    },
    ash: {
        rows: [
            [[0.012, 0.012, 0.015], [0.056, 0.054, 0.060], [0.74, 0, 0.16, 0.9]],
            [[0.024, 0.019, 0.018], [0.080, 0.064, 0.058], [0.82, 0, 0.18, 0.9]],
            [[0.022, 0.022, 0.027], [0.150, 0.135, 0.128], [0.48, 0.85, 0.08, 0.5]],
            [[0.014, 0.010, 0.008], [0.050, 0.036, 0.028], [0.90, 0, 0.20, 0.8]],
        ],
        cloth: [[[0.060, 0.008, 0.006], [0.190, 0.026, 0.016]], [[0.220, 0.180, 0.110], [0.520, 0.440, 0.290]]],
        cap: [0.075, 0.072, 0.074], capP: [0.72, 0.85, 1.6, 0],
        glowA: [0.95, 0.10, 0.012], glowB: [1.45, 0.56, 0.12], gain: 0.85, speed: 1.1, travel: 0.10, run: 0.55,
        haze: [0.62, 24, 0.86, 0.50], facet: 0.40,
    },
};

/** Integer hash in [0, 1). */
function hash3(a, b, c) {
    let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = Math.imul(h ^ (h >>> 16), 1597334677);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** The lowest ground under a base ring, a touch buried: nothing ever floats. */
function seatY(terrain, x, z, rad) {
    let lo = terrain.heightAt(x, z);
    for (let k = 0; k < SEAT_SAMPLES; k++) {
        const a = k * (Math.PI * 2 / SEAT_SAMPLES);
        const g = terrain.heightAt(x + Math.cos(a) * rad, z + Math.sin(a) * rad);
        if (g < lo) lo = g;
    }
    return lo - 0.12;
}

/**
 * The heading a landmark's lane should run: the straight line through (x, z)
 * that a board can ride (climbs under 0.3, drops under 0.85), falling most.
 */
export function laneYaw(terrain, x, z) {
    let best = 0, bs = Infinity;
    for (let k = 0; k < 24; k++) {
        const a = k / 24 * Math.PI * 2, ux = Math.sin(a), uz = -Math.cos(a);
        let bad = 0, prev = 0, first = 0, y = 0;
        for (let i = 0; i <= LANE_HALF / 2; i++) {
            const s = -LANE_HALF + i * 4;
            y = terrain.heightAt(x + ux * s, z + uz * s);
            if (i === 0) first = y;
            else {
                const g = (y - prev) / 4;
                if (g > 0.26) bad += 1 + g; else if (g < -0.75) bad += 1 - g;
            }
            prev = y;
        }
        const score = bad * 12 - (first - y);
        if (score < bs - 1e-6) { bs = score; best = a; }
    }
    return best;
}

export class Landmarks {
    /**
     * @param {any} terrain @param {any} crystals the spell crystal layer: its
     *   scene, its shadow system, and its live shared uniforms
     * @param {any} shrine
     */
    constructor(terrain, crystals, shrine) {
        this.terrain = terrain;
        this.realm = "cold";
        /** @type {any[]} */
        this.instances = [];
        this._shrine = shrine || null;
        this._relayoutShort = 0;
        this._regroundIn = 0;
        this._settled = true;
        this._bakes = {};
        this._placed = "";
        this.bakeMs = { cold: 0, sand: 0, ash: 0 };
        this.verts = 0;
        this._sculpt = new Sculpt();

        // ---- hulls and seats of every realm (dry run: no vertices)
        const S0 = this._sculpt;
        S0.dry = true;
        this._seats = [];
        this._hulls = [];
        const shrines = this._shrines();
        for (let ri = 0; ri < REALM_ORDER.length; ri++) {
            const t = REALM_ORDER[ri], keys = TYPES_BY_REALM[t], W = WONDERS[t];
            const ws = this._wonderSpot(t, ri, shrines);
            const spots = this._scanSpots(t, ri, terrain, shrines, ws);
            if (spots.length < SITES) {
                throw new Error("landmarks.js: " + t + " placed only " + spots.length + " of " + SITES);
            }
            for (let n = 0; n <= SITES; n++) {
                const w = n === SITES, key = w ? W.key : keys[ORDER[n]];
                const nth = w ? 0 : ORDER.slice(0, n).filter((q) => q === ORDER[n]).length;
                S0.reset(); S0.seed = ri * 1000 + n * 17 + 5;
                (w ? W : LANDMARK_TYPES[key]).build(S0, nth);
                const at = w ? ws : spots[n];
                this.instances.push({
                    type: key, realm: t, label: w ? W.label : LANDMARK_TYPES[key].label,
                    x: at.x, z: at.z, y: terrain.heightAt(at.x, at.z), yaw: 0, nth,
                    prism0: this._hulls.length, prisms: S0.hulls.length, seat0: this._seats.length,
                    wonder: w, radius: w ? W.radius : 34, height: w ? W.height : 0,
                });
                const s0 = this._seats.length;
                for (const s of S0.seats) this._seats.push(s);
                for (const h of S0.hulls) { h[8] += s0; this._hulls.push(h); }
            }
        }
        S0.dry = false;
        this.prismCount = this._hulls.length;
        this._texData = new Float32Array(this.prismCount * 4 * 2);
        this._seatY = new Float32Array(this._seats.length);
        /** The active realm's solid pieces for `pushOut`: x, z, r, top y. */
        this._solid = new Float32Array(this.prismCount * 4);
        /** ctx.solids, once main.js hands it over: the stones themselves, piece by piece. */
        this.solids = null;
        /** What stands between the landmarks (wondersField.js), once it is built. */
        this.field = null;
        /** Is the rider against stone this frame? (quests/teachSystem.js) */
        this.touching = false;
        this._solidN = 0;

        // ---- one mesh, refilled per realm
        const geo = this._geo = new THREE.BufferGeometry();
        this._aP = new THREE.BufferAttribute(new Float32Array(MAX_VERTS * 4), 4);
        this._aN = new THREE.BufferAttribute(new Int8Array(MAX_VERTS * 4), 4, true);
        this._aM = new THREE.BufferAttribute(new Uint8Array(MAX_VERTS * 4), 4, true);
        this._aI = new THREE.BufferAttribute(new Uint32Array(MAX_INDEX), 1);
        geo.setAttribute("position", this._aP);
        geo.setAttribute("aN", this._aN);
        geo.setAttribute("aM", this._aM);
        geo.setIndex(this._aI);
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);

        const base = this._base = crystals.material.uniforms;
        const v3 = () => new THREE.Vector3(), v4 = (a, b, c, d) => new THREE.Vector4(a, b, c, d);
        /** Shared with the moving props (wondersRide.js). */
        this.look = {
            // rows 4 and 5 are banners: theirs, and the rider's own (world/formMesh.js)
            uLmLo: { value: [v3(), v3(), v3(), v3(), v3(), v3()] },
            uLmHi: { value: [v3(), v3(), v3(), v3(), v3(), v3()] },
            uLmPar: { value: [v4(), v4(), v4(), v4(), v4(0.9, 0, 0.45, 0.25), v4(0.9, 0, 0.45, 0.25)] },
            uLmCap: { value: v3() }, uLmCapP: { value: v4() },
            uLmGlowA: { value: v3() }, uLmGlowB: { value: v3() }, uLmGlowP: { value: v4() },
            uLmHaze: { value: v4() }, uLmHazeSun: { value: 1 }, uLmFacet: { value: 0.3 },
        };
        this._gain = 1;
        this._lift = { value: new Float32Array(12) };
        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: shader(landmarkVertex),
            fragmentShader: shader(landmarkFragment),
            uniforms: Object.assign({}, base, this.look, { uLmLift: this._lift }),
            side: THREE.FrontSide, transparent: false, depthTest: true, depthWrite: true,
            blending: THREE.NoBlending,
        });
        this.mesh = new THREE.Mesh(geo, this.material);
        this.mesh.name = "landmarks";
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
        crystals.scene.add(this.mesh);

        this._depthMats = [];
        crystals.shadows.registerCaster(this.mesh, () => {
            const m = crystals.shadows.makeCasterMaterial(landmarkDepthVertex, { uTime: base.uTime, uLmLift: this._lift });
            this._depthMats.push(m);
            return m;
        }, LANDMARK_CASCADES);

        this._applyLook("cold");
        this._layout("cold");
        this._place("cold");
        this._regroundIn = REGROUND_FRAMES;
    }

    /** Join the depth prepass, so the resolve can reproject the stones. */
    registerPrepass(depth) {
        const m = depth.makeCasterMaterial(landmarkPrepassVertex, { uTime: this._base.uTime, uLmLift: this._lift }, { fragmentSource: landmarkPrepassFragment });
        this._depthMats.push(m);
        depth.registerCaster(this.mesh, m);
    }

    /** The active (or named) realm's wonder. */
    wonder(token) {
        const t = token || this.realm;
        for (let i = 0; i < this.instances.length; i++) {
            const s = this.instances[i];
            if (s.wonder && s.realm === t) return s;
        }
        return null;
    }

    _shrines() {
        return this._shrine && this._shrine.positions ? this._shrine.positions : [];
    }

    /** Between two shrines, on the flattest broad ground in reach. */
    _wonderSpot(token, ri, shrines) {
        const T = this.terrain, R = WONDERS[token].radius;
        let best = null, bs = Infinity;
        for (let r = 230; r <= 430; r += 20) {
            for (let k = 0; k < 48; k++) {
                const a = k / 48 * Math.PI * 2, x = Math.sin(a) * r, z = -Math.cos(a) * r;
                let ok = true;
                for (let s = 0; s < shrines.length && ok; s++) {
                    if (Math.hypot(x - shrines[s].x, z - shrines[s].z) < R + 66) ok = false;
                }
                if (!ok) continue;
                let lo = Infinity, hi = -Infinity, sum = 0;
                for (let q = 0; q < 16; q++) {
                    const b = q / 16 * Math.PI * 2, d = R * (q & 1 ? 0.45 : 0.8);
                    const y = T.heightAt(x + Math.sin(b) * d, z + Math.cos(b) * d);
                    lo = Math.min(lo, y); hi = Math.max(hi, y); sum += y;
                }
                // flat, and high rather than in a pit
                const score = (hi - lo) - sum / 16 * 0.35 + hash3(k, r, ri) * 0.5;
                if (score < bs) { bs = score; best = { x, z }; }
            }
        }
        return best || { x: 0, z: 300 };
    }

    /** The placement scan. @returns {{x:number, z:number}[]} */
    _scanSpots(token, ri, terrain, shrines, ws) {
        const stride = STRIDE[token], cells = GRID_N * GRID_N, half = (GRID_N - 1) / 2;
        const wr = WONDERS[token].radius + WONDER_GAP;
        const spots = [];
        for (let k = 0; k < cells && spots.length < SITES; k++) {
            const cell = (k * stride) % cells, ix = cell % GRID_N, iz = (cell / GRID_N) | 0;
            const cx = (ix - half) * CELL + (hash3(ix, iz, ri * 71 + 13) * 2 - 1) * JITTER;
            const cz = (iz - half) * CELL + (hash3(ix, iz, ri * 71 + 29) * 2 - 1) * JITTER;
            let bx = cx, bz = cz, bg = Infinity;
            for (let dz = -NUDGE_SPAN; dz <= NUDGE_SPAN; dz += NUDGE_STEP) {
                for (let dx = -NUDGE_SPAN; dx <= NUDGE_SPAN; dx += NUDGE_STEP) {
                    const g = gradeAt(terrain, cx + dx, cz + dz);
                    if (g < bg) { bg = g; bx = cx + dx; bz = cz + dz; }
                }
            }
            const r = Math.hypot(bx, bz);
            if (r < MIN_R || r > MAX_R || Math.hypot(bx - ws.x, bz - ws.z) < wr) continue;
            let ok = true;
            for (let s = 0; s < shrines.length && ok; s++) {
                if (Math.hypot(bx - shrines[s].x, bz - shrines[s].z) < SHRINE_CLEAR) ok = false;
            }
            for (let s = 0; s < spots.length && ok; s++) {
                if (Math.hypot(bx - spots[s].x, bz - spots[s].z) < MIN_SPACING) ok = false;
            }
            if (ok) spots.push({ x: bx, z: bz });
        }
        return spots;
    }

    /** Anchors, lanes, seats and hulls of one realm on the live ground. */
    _layout(token) {
        const ri = REALM_ORDER.indexOf(token), T = this.terrain, shrines = this._shrines();
        const ws = this._wonderSpot(token, ri, shrines);
        const spots = this._scanSpots(token, ri, T, shrines, ws);
        const move = spots.length >= SITES;
        if (!move) {
            this._relayoutShort++;
            console.error("landmarks.js: " + token + " re-layout placed only " + spots.length +
                " of " + SITES + "; keeping the previous anchors");
        }
        const d = this._texData, w = this.prismCount * 4;
        let n = 0;
        this._solidN = 0;
        for (const inst of this.instances) {
            if (inst.realm !== token) continue;
            if (inst.wonder) { inst.x = ws.x; inst.z = ws.z; } else if (move) { inst.x = spots[n].x; inst.z = spots[n].z; }
            n++;
            // The wonder shows its best side to the middle of the map.
            inst.yaw = inst.wonder ? Math.atan2(-inst.x, inst.z) + (token === "cold" ? 0.75 : 0) : laneYaw(T, inst.x, inst.z);
            inst.y = T.heightAt(inst.x, inst.z);
            const c = Math.cos(inst.yaw), s = Math.sin(inst.yaw);
            for (let p = inst.prism0; p < inst.prism0 + inst.prisms; p++) {
                const h = this._hulls[p], q = this._seats[h[8]], o = p * 4;
                const x = inst.x + h[0] * c - h[1] * s, z = inst.z + h[0] * s + h[1] * c;
                const y = seatY(T, inst.x + q[0] * c - q[1] * s, inst.z + q[0] * s + q[1] * c, q[2]) + q[3] + h[7];
                d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = h[3];
                d[w + o] = h[4] * c - h[6] * s; d[w + o + 1] = h[5]; d[w + o + 2] = h[4] * s + h[6] * c; d[w + o + 3] = h[2];
                if (h[3] >= SOLID_MIN_H && y - T.heightAt(x, z) < 3) {
                    const k = this._solidN++ * 4;
                    this._solid[k] = x; this._solid[k + 1] = z; this._solid[k + 2] = h[2] * 0.94; this._solid[k + 3] = y + h[3];
                }
            }
        }
    }

    /** One realm's vertices in form space, sculpted once. */
    _bake(token) {
        if (this._bakes[token]) return this._bakes[token];
        const t0 = performance.now();
        const S0 = this._sculpt, ri = REALM_ORDER.indexOf(token), parts = [];
        let nv = 0, ni = 0, n = 0;
        for (const inst of this.instances) {
            if (inst.realm !== token) continue;
            S0.reset(); S0.seed = ri * 1000 + n * 17 + 5; n++;
            (inst.wonder ? WONDERS[token] : LANDMARK_TYPES[inst.type]).build(S0, inst.nth);
            parts.push({ inst, pos: Float32Array.from(S0.pos), nrm: Float32Array.from(S0.nrm),
                mat: Uint8Array.from(S0.mat), stone: solidsOf(S0), seat: Uint16Array.from(S0.vSeat), v0: nv });
            const I = S0.idx;
            const idx = new Uint32Array(I.length);
            for (let i = 0; i < I.length; i++) idx[i] = I[i] + nv;
            parts[parts.length - 1].idx = idx;
            nv += S0.pos.length / 3; ni += I.length;
        }
        S0.reset();
        if (nv > MAX_VERTS || ni > MAX_INDEX) {
            throw new Error("landmarks.js: " + token + " needs " + nv + " verts / " + ni + " indices");
        }
        this.bakeMs[token] = Math.round(performance.now() - t0);
        return (this._bakes[token] = { parts, nv, ni });
    }

    /** Stand the baked forms on the ground and hand them to the GPU. */
    _place(token) {
        const B = this._bake(token), T = this.terrain;
        if (this.solids) this.solids.removeTag("landmark");
        const P = this._aP.array, N = this._aN.array, M = this._aM.array, I = this._aI.array;
        let ii = 0;
        for (const part of B.parts) {
            const inst = part.inst, c = Math.cos(inst.yaw), s = Math.sin(inst.yaw);
            const ns = part.seat.length;
            const sy = [];
            for (let i = 0; i < ns; i++) {
                const k = part.seat[i], q = this._seats[inst.seat0 + k];
                if (sy[k] === undefined) sy[k] = seatY(T, inst.x + q[0] * c - q[1] * s, inst.z + q[0] * s + q[1] * c, q[2]) + q[3];
                const x = inst.x + part.pos[i * 3] * c - part.pos[i * 3 + 2] * s;
                const z = inst.z + part.pos[i * 3] * s + part.pos[i * 3 + 2] * c;
                const h = part.pos[i * 3 + 1], y = h + sy[k], o = (part.v0 + i) * 4;
                P[o] = x; P[o + 1] = y; P[o + 2] = z;
                P[o + 3] = h < 14 ? y - T.heightAt(x, z) : h;
                N[o] = (part.nrm[i * 4] * c - part.nrm[i * 4 + 2] * s) * 127;
                N[o + 1] = part.nrm[i * 4 + 1] * 127;
                N[o + 2] = (part.nrm[i * 4] * s + part.nrm[i * 4 + 2] * c) * 127;
                N[o + 3] = part.nrm[i * 4 + 3] * 127;
                M[o] = part.mat[i * 4]; M[o + 1] = part.mat[i * 4 + 1]; M[o + 2] = part.mat[i * 4 + 2]; M[o + 3] = part.mat[i * 4 + 3];
            }
            I.set(part.idx, ii); ii += part.idx.length;
            if (this.solids) standSolids(this.solids, part.stone, inst.x, inst.z, inst.yaw, 1, (k) => {
                const q = this._seats[inst.seat0 + k];
                return q ? seatY(T, inst.x + q[0] * c - q[1] * s, inst.z + q[0] * s + q[1] * c, q[2]) + q[3] : inst.y;
            }, "landmark", token, T);
        }
        for (const a of [this._aP, this._aN, this._aM]) {
            a.clearUpdateRanges(); a.addUpdateRange(0, B.nv * 4); a.needsUpdate = true;
        }
        this._aI.clearUpdateRanges(); this._aI.addUpdateRange(0, B.ni); this._aI.needsUpdate = true;
        this._geo.setDrawRange(0, B.ni);
        this.verts = B.nv;
        this._placed = token + ":" + (T.rebakeCount || 0);
        this.mesh.visible = true;
    }

    _applyLook(token) {
        const L = LOOK[token], u = this.look;
        for (let i = 0; i < 4; i++) {
            u.uLmLo.value[i].fromArray(L.rows[i][0]);
            u.uLmHi.value[i].fromArray(L.rows[i][1]);
            u.uLmPar.value[i].fromArray(L.rows[i][2]);
        }
        for (let i = 0; i < 2; i++) { u.uLmLo.value[4 + i].fromArray(L.cloth[i][0]); u.uLmHi.value[4 + i].fromArray(L.cloth[i][1]); }
        u.uLmCap.value.fromArray(L.cap);
        u.uLmCapP.value.fromArray(L.capP);
        u.uLmGlowA.value.fromArray(L.glowA);
        u.uLmGlowB.value.fromArray(L.glowB);
        u.uLmGlowP.value.set(0, L.speed, L.travel, L.run);
        u.uLmHaze.value.fromArray(L.haze);
        u.uLmHazeSun.value = token === "ash" ? 0.22 : 1;
        u.uLmFacet.value = L.facet;
        this._gain = L.gain;
    }

    /** Realm swap: the old stones go now, the new ones stand on the new ground
     *  once it is baked (both behind the crossing veil). @param {string} token */
    setRealm(token) {
        const t = realmToken(token);
        this.realm = t;
        this.mesh.visible = false;
        this._solidN = 0;
        if (this.solids) this.solids.removeTag("landmark");
        this._applyLook(t);
        this._settled = false;
        this._regroundIn = REGROUND_FRAMES;
    }

    /** @param {number} dt @returns {void} */
    update(dt) {
        if (this._regroundIn > 0 && --this._regroundIn === 0) {
            if (this._solidN === 0 || this._placed !== this.realm + ":" + (this.terrain.rebakeCount || 0)) {
                this._layout(this.realm);
                this._place(this.realm);
            }
            this.mesh.visible = true;
            this._settled = true;
        }
        this.look.uLmGlowP.value.x = emissionGain(this._gain, S);
        void dt;
    }

    /** The stones as solids, now and after every crossing. @param {any} Z ctx.solids */
    setSolids(Z) { this.solids = Z; this._place(this.realm); }

    /**
     * How much of the camera's arm is clear of standing stone, 0..1: the first
     * piece between the rider and the eye that is taller than the line there.
     * @returns {number}
     */
    armClear(px, py, pz, ex, ey, ez) {
        // The wonders are stone too: the eye used to end up inside the First Wake.
        const f = this.field, a = this._armPast(this._solid, this._solidN, px, py, pz, ex, ey, ez);
        return f && f.solidN ? Math.min(a, this._armPast(f.solid, f.solidN, px, py, pz, ex, ey, ez)) : a;
    }

    _armPast(A, n, px, py, pz, ex, ey, ez) {
        const dx = ex - px, dz = ez - pz, L2 = dx * dx + dz * dz;
        if (L2 < 1e-4) return 1;
        let best = 1;
        for (let i = 0; i < n; i++) {
            const o = i * 4, r = A[o + 2] + 0.3;
            const mx = px - A[o], mz = pz - A[o + 1];
            const c = mx * mx + mz * mz - r * r;
            const b = mx * dx + mz * dz;
            if (b >= 0) continue;                       // behind the rider
            // The pivot trails the rider, so a ride along a wall puts it a hand
            // inside the stone. The arm that points further in is wholly shut;
            // it used to be let through, and the eye sat in solid ice.
            if (c <= 0) { if (py < A[o + 3]) return 0; continue; }
            const h = b * b - L2 * c;
            if (h < 0) continue;
            const t = (-b - Math.sqrt(h)) / L2;
            if (t < best && py + (ey - py) * t < A[o + 3]) best = t;
        }
        return best;
    }

    get triangles() { return this._geo.drawRange.count / 3; }

    /** Live tuning readout. Allocates. */
    get stats() {
        const live = this.instances.filter((s) => s.realm === this.realm);
        return {
            realm: this.realm, draws: 2 + LANDMARK_CASCADES, hulls: this.prismCount, solid: this._solidN,
            verts: this.verts, triangles: this.triangles, bakeMs: this.bakeMs, settled: this._settled,
            types: TYPES_BY_REALM[this.realm].slice(), liveInstances: live.length,
            relayoutShort: this._relayoutShort,
            instances: live.map((s) => ({ type: s.type, label: s.label, wonder: s.wonder,
                x: +s.x.toFixed(2), z: +s.z.toFixed(2), y: +s.y.toFixed(2), yaw: +s.yaw.toFixed(2) })),
        };
    }

    dispose() {
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this._geo.dispose();
        this.material.dispose();
        for (const m of this._depthMats) m.dispose();
    }
}
