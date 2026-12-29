/**
 * ARENA PROPS — draws `combat/bosses/props.js`: ice pillars, brass gate
 * pillars, the black anvil, boulders, slabs, geyser vents, war banners and the
 * crystal cores that grow on a boss.
 *
 * GEOMETRY. No model files. Every template is built once at boot out of convex
 * blocks: a block is a set of cutting planes, every hard edge gets a bevel
 * plane, and then the block is broken into Voronoi shards BEFORE it is ever
 * drawn. Whole, the shards sit face to face and read as one stone; shattered,
 * each one is a real solid with its fresh inner faces. Turned and cast pieces
 * (brass, iron, the vent) are lofted rings with creased normals instead, and
 * come apart along their joints.
 *
 * DRAWING. All templates share one float texture and are pulled a meshlet at a
 * time (see shaders/arenaProps.glsl.js), so any mix of props is ONE instanced
 * draw, plus one in the depth prepass, two cascades, and one for dust.
 *
 * Reads the state arrays and never writes them. Strict no-op at dt 0.
 * Allocation per frame: none.
 *
 * Template sizes at scale 1, metres (height x radius), for picking a solid
 * radius: see PROP_SIZE.
 */

import * as THREE from "three";

import { landmarkPrepassFragment } from "../shaders/landmark.glsl.js";
import { S } from "../core/settings.js";
import { shader } from "../core/glsl.js";
import { PREPASS_VS_VARYINGS, PREPASS_EMIT } from "../shaders/prepass.glsl.js";
import {
    propVertex, propFragment, propDepthVertex, propPrepassBody,
    dustVertex, dustFragment, PROP_TRIS, GEO_W, MAT, DUST_N,
} from "../shaders/arenaProps.glsl.js";
import { PROP, PROP_MAX } from "../combat/bosses/props.js";
import { REALMS } from "./realms.js";

/** Template kinds after the public ones: loose chips, and the ring's stones. */
export const KIND_CHIPS = 8;
export const KIND_SHARD = 9;            // 9, 10, 11: three cuts
export const KIND_PEBBLE = 12;          // the small ones between: no bevels

/** (height above ground, body radius) of each template at scale 1, metres. */
export const PROP_SIZE = [
    [4.5, 0.95], [4.75, 0.62], [1.55, 1.35], [1.55, 0.88],
    [0.55, 1.20], [0.85, 1.15], [4.3, 0.28], [0.42, 0.40],
    [0.3, 0.3], [1.0, 0.26], [1.0, 0.30], [1.0, 0.34], [1.0, 0.26],
];
/** How far each kind leans with the slope it stands on. */
const LEAN = [0.12, 0, 0.85, 0.9, 1, 1, 0, 0, 0, 0.3, 0.3, 0.3, 0.3];

const ROWS = 7;
const CASCADES = 2;

/* ------------------------------------------------------------------ *
 * Hash and vectors
 * ------------------------------------------------------------------ */

function h2(a, b) {
    let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/* ------------------------------------------------------------------ *
 * Convex blocks
 * ------------------------------------------------------------------ */

/** Face tags — the shader's `edge`. */
const FACE = 0, BEVEL = 1, BREAK = 2;

/** @typedef {{n:number[], pts:number[][], tag:number}} Face */

/** An axis box big enough to cut anything out of. @returns {Face[]} */
function bigBox(s) {
    const F = [];
    for (let ax = 0; ax < 3; ax++) {
        for (const sg of [-1, 1]) {
            const n = [0, 0, 0]; n[ax] = sg;
            const u = [0, 0, 0]; u[(ax + 1) % 3] = 1;
            const v = cross(n, u);
            const pts = [];
            for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
                pts.push([0, 1, 2].map((k) => (n[k] + u[k] * a + v[k] * b) * s));
            }
            F.push({ n, pts, tag: FACE });
        }
    }
    return F;
}

/** Keep the half space dot(n, p) <= d. @returns {Face[]} */
function clip(faces, n, d, tag) {
    const out = [];
    const rim = [];
    let cutAny = false;
    for (const f of faces) {
        const pts = [];
        const m = f.pts.length;
        for (let i = 0; i < m; i++) {
            const a = f.pts[i], b = f.pts[(i + 1) % m];
            const da = dot(n, a) - d, db = dot(n, b) - d;
            if (da <= 1e-7) pts.push(a); else cutAny = true;
            if ((da > 1e-7 && db < -1e-7) || (da < -1e-7 && db > 1e-7)) {
                const t = da / (da - db);
                const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
                pts.push(p); rim.push(p);
            } else if (Math.abs(da) <= 1e-7) rim.push(a);
        }
        if (pts.length >= 3) out.push({ n: f.n, pts, tag: f.tag });
    }
    if (!cutAny || out.length === 0) return out.length ? (cutAny ? out : faces) : out;
    // The new face: the rim points in order round the plane normal.
    const uniq = [];
    for (const p of rim) {
        if (!uniq.some((q) => Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < 1e-5)) uniq.push(p);
    }
    if (uniq.length >= 3) {
        const c = [0, 1, 2].map((k) => uniq.reduce((s, p) => s + p[k], 0) / uniq.length);
        const u = unit(Math.abs(n[1]) < 0.9 ? cross([0, 1, 0], n) : cross([1, 0, 0], n));
        const v = cross(n, u);
        uniq.sort((a, b) => {
            const pa = sub(a, c), pb = sub(b, c);
            return Math.atan2(dot(pa, v), dot(pa, u)) - Math.atan2(dot(pb, v), dot(pb, u));
        });
        out.push({ n: n.slice(), pts: uniq, tag });
    }
    return out;
}

/** Shave every sharp outer edge. @param {Face[]} faces @param {number} w metres */
function bevel(faces, w) {
    const cuts = [];
    const key = (p) => p.map((x) => Math.round(x * 5000)).join(",");
    const edges = new Map();
    faces.forEach((f, fi) => {
        for (let i = 0; i < f.pts.length; i++) {
            const a = key(f.pts[i]), b = key(f.pts[(i + 1) % f.pts.length]);
            if (a === b) continue;
            const k = a < b ? a + "|" + b : b + "|" + a;
            const e = edges.get(k);
            if (e) e.push(fi); else edges.set(k, [fi, f.pts[i]]);
        }
    });
    for (const e of edges.values()) {
        if (e.length < 3) continue;
        const na = faces[e[0]].n, nb = faces[e[2]].n;
        const c = dot(na, nb);
        if (c > 0.94) continue;
        const n = unit([na[0] + nb[0], na[1] + nb[1], na[2] + nb[2]]);
        cuts.push([n, dot(n, e[1]) - w * Math.sqrt((1 - c) / 2)]);
    }
    for (const [n, d] of cuts) faces = clip(faces, n, d, BEVEL);
    return faces;
}

/** Voronoi shards. @param {Face[]} faces @param {number[][]} seeds */
function fracture(faces, seeds) {
    const cells = [];
    for (let i = 0; i < seeds.length; i++) {
        let c = faces;
        for (let j = 0; j < seeds.length && c.length; j++) {
            if (j === i) continue;
            const n = unit(sub(seeds[j], seeds[i]));
            const mid = [0, 1, 2].map((k) => (seeds[i][k] + seeds[j][k]) / 2);
            c = clip(c, n, dot(n, mid), BREAK);
        }
        if (c.length >= 4) cells.push(c);
    }
    return cells;
}

/**
 * A leaning, tapering prism with a chisel tip: the ice and ring-stone block.
 * @param {number[]} base @param {number[]} axis @param {number} h @param {number} r
 * @param {number} sides @param {number} taper radius lost per metre
 * @param {number} seed @param {number} root metres buried
 */
function prism(base, axis, h, r, sides, taper, seed, root) {
    const up = unit(axis);
    const ex = unit(cross(Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1], up));
    const ez = cross(up, ex);
    let f = bigBox(12);
    const cut = (a, tilt, dist, at) => {
        const s = Math.sin(a), c = Math.cos(a);
        const n = unit([0, 1, 2].map((k) => ex[k] * c + ez[k] * s + up[k] * tilt));
        const p = [0, 1, 2].map((k) => base[k] + up[k] * at + (ex[k] * c + ez[k] * s) * dist);
        f = clip(f, n, dot(n, p), FACE);
    };
    for (let k = 0; k < sides; k++) {
        const a = (k + 0.30 * (h2(seed, k) - 0.5)) / sides * Math.PI * 2 + seed;
        cut(a, taper * (0.6 + 0.8 * h2(seed, k + 20)), r * (0.80 + 0.36 * h2(seed, k + 40)), 0);
    }
    // Two or three slanting cleavage cuts make the crown.
    const cuts = 3;
    for (let k = 0; k < cuts; k++) {
        const a = k / cuts * Math.PI * 2 + seed * 2.3;
        cut(a, 0.55 + 0.75 * h2(seed, k + 60), r * 0.10, h * (0.97 - 0.10 * h2(seed, k + 70)));
    }
    f = clip(f, up.map((x) => -x), -dot(up, base) + root, FACE);
    return f;
}

/** Seeds scattered through a block's bounds, biased along its height. */
function seedsIn(faces, n, seed) {
    const lo = [9, 9, 9], hi = [-9, -9, -9];
    for (const f of faces) for (const p of f.pts) for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]);
    }
    const out = [];
    for (let i = 0; i < n; i++) {
        const t = (i + 0.25 + 0.5 * h2(seed, i)) / n;
        out.push([
            lo[0] + (hi[0] - lo[0]) * (0.18 + 0.64 * h2(seed, i + 100)),
            lo[1] + (hi[1] - lo[1]) * (hi[1] - lo[1] > 1.4 ? t : 0.2 + 0.6 * h2(seed, i + 300)),
            lo[2] + (hi[2] - lo[2]) * (0.18 + 0.64 * h2(seed, i + 200)),
        ]);
    }
    return out;
}

/* ------------------------------------------------------------------ *
 * The template book
 * ------------------------------------------------------------------ */

class Book {
    constructor() {
        /** Flat vertex records: x, y, z, material + 16 edge, nx, ny, nz, shard. */
        this.v = [];
        /** Shard centres and radii. */
        this.shards = [];
        /** Faces between shards: out of sight until the thing breaks. */
        this._inner = [];
        /** [first meshlet, count while whole, count when broken] a kind. */
        this.range = [];
    }
    begin() { this._first = this.v.length / 24 / PROP_TRIS; }
    _pad() {
        while ((this.v.length / 24) % PROP_TRIS) {
            for (let k = 0; k < 3; k++) this.v.push(0, -50, 0, 0, 0, 1, 0, 0);
        }
        return this.v.length / 24 / PROP_TRIS - this._first;
    }
    end(kind) {
        const whole = this._pad();
        for (const x of this._inner) this.v.push(x);
        this._inner.length = 0;
        this.range[kind] = [this._first, whole, this._pad()];
    }
    shard() { this.shards.push([0, 0, 0, 0, 0]); return this.shards.length - 1; }
    /** Grow a shard's box: kept as running min/max in a side list. */
    _grow(si, p) {
        const s = this.shards[si];
        if (!s.box) s.box = [9, 9, 9, -9, -9, -9];
        for (let k = 0; k < 3; k++) {
            s.box[k] = Math.min(s.box[k], p[k]);
            s.box[k + 3] = Math.max(s.box[k + 3], p[k]);
        }
    }
    tri(a, b, c, na, nb, nc, mat, edge, si) {
        const g = cross(sub(b, a), sub(c, a));
        if (dot(g, g) < 1e-14) return;
        const flip = dot(g, [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]]) < 0;
        const m = mat + 16 * edge;
        const list = edge === BREAK ? this._inner : this.v;
        const put = (p, n) => { list.push(p[0], p[1], p[2], m, n[0], n[1], n[2], si); this._grow(si, p); };
        put(a, na);
        if (flip) { put(c, nc); put(b, nb); } else { put(b, nb); put(c, nc); }
    }
    /** One convex block as one shard. */
    block(faces, mat, si = this.shard()) {
        for (const f of faces) {
            for (let i = 1; i + 1 < f.pts.length; i++) {
                this.tri(f.pts[0], f.pts[i], f.pts[i + 1], f.n, f.n, f.n, mat, f.tag, si);
            }
        }
        return si;
    }
    /** Bevel a block, break it into n shards, and add them. */
    stone(faces, mat, w, n, seed) {
        const f = w > 0 ? bevel(faces, w) : faces;
        if (n < 2) { this.block(f, mat); return; }
        for (const c of fracture(f, seedsIn(f, n, seed))) this.block(c, mat);
    }
    /**
     * Skin a stack of closed rings (each the same point count), capped, with
     * normals creased at `deg`.
     * @param {number[][][]} rings @param {(j:number)=>number} shardOf ring -> shard
     */
    loft(rings, mat, shardOf, deg = 40, caps = true) {
        const n = rings[0].length;
        const T = [];
        for (let j = 0; j + 1 < rings.length; j++) {
            for (let i = 0; i < n; i++) {
                const i2 = (i + 1) % n;
                T.push([rings[j][i], rings[j + 1][i], rings[j + 1][i2], j]);
                T.push([rings[j][i], rings[j + 1][i2], rings[j][i2], j]);
            }
        }
        if (caps) {
            for (const j of [0, rings.length - 1]) {
                const c = [0, 1, 2].map((k) => rings[j].reduce((s, p) => s + p[k], 0) / n);
                for (let i = 0; i < n; i++) {
                    const a = rings[j][i], b = rings[j][(i + 1) % n];
                    T.push(j === 0 ? [c, a, b, 0] : [c, b, a, rings.length - 2]);
                }
            }
        }
        // Face normals, consistently wound by the loops above, then welded.
        const fn = T.map((t) => cross(sub(t[1], t[0]), sub(t[2], t[0])));
        // Point the whole skin outward.
        let vol = 0;
        for (const t of T) vol += dot(t[0], cross(t[1], t[2]));
        if (vol < 0) for (const q of fn) { q[0] = -q[0]; q[1] = -q[1]; q[2] = -q[2]; }
        const key = (p) => p.map((x) => Math.round(x * 4000)).join(",");
        const at = new Map();
        T.forEach((t, ti) => { for (let k = 0; k < 3; k++) { const q = key(t[k]); if (!at.has(q)) at.set(q, []); at.get(q).push(ti); } });
        const lim = Math.cos(deg * Math.PI / 180);
        T.forEach((t, ti) => {
            const me = unit(fn[ti]);
            const N = [0, 1, 2].map((k) => {
                const s = [0, 0, 0];
                for (const o of at.get(key(t[k]))) {
                    if (dot(unit(fn[o]), me) < lim) continue;
                    s[0] += fn[o][0]; s[1] += fn[o][1]; s[2] += fn[o][2];
                }
                return unit(s);
            });
            this.tri(t[0], t[1], t[2], N[0], N[1], N[2], mat, t[4] || FACE, shardOf(t[3]));
        });
    }
}

/** A turned ring stack: profile of [radius, y]. */
function turned(profile, seg, wob) {
    return profile.map(([r, y], j) => {
        const ring = [];
        for (let i = 0; i < seg; i++) {
            const a = i / seg * Math.PI * 2;
            const k = wob ? wob(a, j, y) : 1;
            ring.push([Math.sin(a) * r * k, y, Math.cos(a) * r * k]);
        }
        return ring;
    });
}

/** A rounded-rectangle ring in the XZ plane. */
function slabRing(cx, y, hx, hz, p, seg) {
    const ring = [];
    for (let i = 0; i < seg; i++) {
        const a = (i + 0.5) / seg * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        const k = Math.pow(Math.pow(Math.abs(c), p) + Math.pow(Math.abs(s), p), -1 / p);
        ring.push([cx + c * k * hx, y, s * k * hz]);
    }
    return ring;
}

function boxBlock(cx, cy, cz, hx, hy, hz) {
    let f = bigBox(12);
    f = clip(f, [1, 0, 0], cx + hx, FACE); f = clip(f, [-1, 0, 0], -cx + hx, FACE);
    f = clip(f, [0, 1, 0], cy + hy, FACE); f = clip(f, [0, -1, 0], -cy + hy, FACE);
    f = clip(f, [0, 0, 1], cz + hz, FACE); f = clip(f, [0, 0, -1], -cz + hz, FACE);
    return f;
}

/** A rough stone: a ball of random cuts. */
function rubble(c, rx, ry, rz, cuts, seed) {
    let f = bigBox(12);
    for (let i = 0; i < cuts; i++) {
        // Golden spiral, jittered: no two alike, no bald side.
        const y = 1 - 2 * (i + 0.5) / cuts;
        const a = i * 2.399963 + seed * 1.7 + 0.5 * h2(seed, i);
        const q = Math.sqrt(1 - y * y);
        const n = unit([q * Math.cos(a), y + 0.25 * (h2(seed, i + 50) - 0.5), q * Math.sin(a)]);
        const d = 0.82 + 0.20 * h2(seed, i + 90);
        // Scale the cut into the ellipsoid.
        const e = unit([n[0] / rx, n[1] / ry, n[2] / rz]);
        const p = [c[0] + n[0] * rx * d, c[1] + n[1] * ry * d, c[2] + n[2] * rz * d];
        f = clip(f, e, dot(e, p), FACE);
    }
    return f;
}

/** Build every template. @returns {Book} */
export function buildBook() {
    const B = new Book();
    const TAU = Math.PI * 2;

    // ---- ICE PILLAR: one great prism, a skirt of lesser ones, teeth at the foot
    B.begin();
    B.stone(prism([0, 0, 0], [0.05, 1, 0.03], 4.95, 0.62, 7, 0.075, 3, 1.1), MAT.ICE, 0.035, 11, 5);
    for (let k = 0; k < 6; k++) {
        const a = k / 6 * TAU + 0.5 * h2(9, k);
        const out = 0.42 + 0.14 * h2(10, k);
        const h = [3.1, 1.5, 2.3, 1.15, 2.75, 1.7][k];
        B.stone(prism([Math.sin(a) * out, 0, Math.cos(a) * out],
            [Math.sin(a) * 0.20, 1, Math.cos(a) * 0.20], h, 0.24 + 0.07 * h2(11, k), 6, 0.06, 20 + k, 0.9),
        MAT.ICE, 0.020, h > 2 ? 4 : 2, 40 + k);
    }
    for (let k = 0; k < 7; k++) {
        const a = k / 7 * TAU + 0.8;
        B.stone(prism([Math.sin(a) * 0.80, 0, Math.cos(a) * 0.80],
            [Math.sin(a) * 0.62, 1, Math.cos(a) * 0.62], 0.55 + 0.45 * h2(12, k), 0.12, 5, 0.10, 60 + k, 0.6),
        MAT.ICE, 0, 1, 0);
    }
    B.end(PROP.ICE_PILLAR);

    // ---- BRASS PILLAR: stepped plinth, fluted shaft, two bands, flared crown
    B.begin();
    B.stone(boxBlock(0, -0.35, 0, 0.74, 0.62, 0.74), MAT.BRASS, 0.045, 1, 0);
    B.stone(boxBlock(0, 0.36, 0, 0.62, 0.11, 0.62), MAT.BRASS, 0.030, 1, 0);
    const drums = [0, 0, 0, 0].map(() => B.shard());
    const drumOf = (y) => drums[y < 1.7 ? 0 : y < 2.85 ? 1 : y < 3.75 ? 2 : 3];
    const prof = [
        [0.10, 0.46], [0.50, 0.46], [0.555, 0.50], [0.565, 0.55], [0.535, 0.60], [0.46, 0.635], [0.43, 0.68],
        [0.425, 1.13], [0.455, 1.15], [0.462, 1.18], [0.462, 1.66], [0.455, 1.69], [0.420, 1.71],
        [0.405, 2.83], [0.435, 2.85], [0.442, 2.88], [0.442, 3.36], [0.435, 3.39], [0.395, 3.41],
        [0.385, 3.74], [0.41, 3.80], [0.47, 3.92], [0.56, 4.02], [0.605, 4.06], [0.62, 4.12], [0.60, 4.18],
        [0.50, 4.21], [0.42, 4.24], [0.40, 4.30], [0.37, 4.44], [0.29, 4.58], [0.17, 4.67], [0.05, 4.70],
    ];
    B.loft(turned(prof, 24), MAT.BRASS, (j) => drumOf((prof[j][1] + prof[Math.min(j + 1, prof.length - 1)][1]) / 2), 32);
    for (let b = 0; b < 2; b++) {
        // Studs round each band.
        for (let k = 0; k < 8; k++) {
            const a = (k + 0.5) / 8 * TAU;
            const r = b ? 0.448 : 0.468, y = b ? 3.12 : 1.42;
            const f = rubble([Math.sin(a) * r, y, Math.cos(a) * r], 0.040, 0.040, 0.040, 8, k);
            B.block(f, MAT.BRASS, drums[b ? 2 : 0]);
        }
    }
    B.end(PROP.BRASS_PILLAR);

    // ---- ANVIL: waisted body, horn, heel, on a stepped foot; along +X
    B.begin();
    {
        const seg = 28;
        const foot = B.shard(), waist = B.shard(), body = B.shard();
        const st = [
            [-0.60, 0.98, 0.64, 9], [0.20, 0.98, 0.64, 9], [0.235, 0.955, 0.615, 8],
            [0.245, 0.80, 0.52, 7], [0.34, 0.66, 0.44, 5], [0.48, 0.50, 0.345, 4], [0.66, 0.445, 0.30, 4],
            [0.80, 0.475, 0.315, 4], [0.93, 0.64, 0.375, 5], [1.02, 0.83, 0.425, 7], [1.075, 0.88, 0.44, 9],
            [1.50, 0.88, 0.44, 10], [1.535, 0.875, 0.435, 10], [1.55, 0.850, 0.410, 10],
        ];
        B.loft(st.map(([y, hx, hz, p]) => slabRing(0, y, hx, hz, p, seg)), MAT.IRON,
            (j) => (j < 4 ? foot : j < 8 ? waist : body), 30);
        // Horn: lofted along X, rising a little to a blunt point.
        const horn = B.shard();
        const hs = [[0.80, 0.235, 0.40, 1.275], [1.00, 0.215, 0.355, 1.290], [1.22, 0.175, 0.275, 1.325],
            [1.45, 0.125, 0.185, 1.375], [1.64, 0.075, 0.105, 1.420], [1.74, 0.040, 0.055, 1.445], [1.775, 0.012, 0.016, 1.455]];
        B.loft(hs.map(([x, ry, rz, cy]) => {
            const ring = [];
            for (let i = 0; i < 20; i++) {
                const a = i / 20 * TAU;
                // Flatter on top, round below: a working horn.
                const s = Math.sin(a), c = Math.cos(a);
                ring.push([x, cy + (s > 0 ? s * ry * 0.82 : s * ry * 1.15), c * rz]);
            }
            return ring;
        }), MAT.IRON, () => horn, 45);
        // Heel: a thick shelf with the hardy hole's block under it.
        B.stone(boxBlock(-1.10, 1.385, 0, 0.30, 0.145, 0.36), MAT.IRON, 0.030, 1, 0);
        // Two forge staples through the foot.
        for (const s of [-1, 1]) B.stone(boxBlock(s * 0.62, 0.31, 0, 0.10, 0.09, 0.66), MAT.IRON, 0.022, 1, 0);
        // The hammer someone left leaning there.
        B.stone(boxBlock(0.10, 1.655, 0.12, 0.215, 0.105, 0.115), MAT.IRON, 0.026, 1, 0);
        const haft = [];
        for (const t of [0, 1]) {
            const ring = [];
            for (let i = 0; i < 8; i++) {
                const a = i / 8 * TAU;
                ring.push([0.10 + Math.sin(a) * 0.028, 1.655 - 0.30 * t + Math.cos(a) * 0.028, 0.18 + t * 0.86]);
            }
            haft.push(ring);
        }
        const hs2 = B.shard();
        B.loft(haft, MAT.WOOD, () => hs2, 50);
    }
    B.end(PROP.ANVIL);

    // ---- BOULDER, with two lesser stones grown on it
    B.begin();
    B.stone(rubble([0, 0.72, 0], 0.88, 0.82, 0.80, 30, 7), MAT.ROCK, 0.030, 9, 71);
    B.stone(rubble([0.58, 0.45, 0.35], 0.42, 0.44, 0.38, 18, 8), MAT.ROCK, 0.020, 2, 72);
    B.stone(rubble([-0.50, 0.95, -0.30], 0.44, 0.38, 0.42, 18, 9), MAT.ROCK, 0.020, 2, 73);
    B.end(PROP.BOULDER);

    // ---- SLAB: a split bed of rock, two leaves thick
    B.begin();
    for (let lay = 0; lay < 2; lay++) {
        let f = bigBox(12);
        for (let k = 0; k < 8; k++) {
            const a = (k + 0.35 * h2(80 + lay, k)) / 8 * TAU;
            const n = unit([Math.cos(a), 0.22 * (h2(81, k + lay * 9) - 0.4), Math.sin(a)]);
            f = clip(f, n, (1.02 + 0.24 * h2(82 + lay, k)) * (Math.abs(Math.cos(a)) * 1.12 + Math.abs(Math.sin(a)) * 0.74)
                * (lay ? 0.86 : 1), FACE);
        }
        f = clip(f, unit([0.05 - 0.09 * lay, 1, 0.03]), lay ? 0.53 : 0.30, FACE);
        f = clip(f, [0, -1, 0], lay ? -0.27 : 0.02, FACE);
        B.stone(f, MAT.ROCK, 0.028, lay ? 5 : 7, 85 + lay);
    }
    B.end(PROP.SLAB);

    // ---- GEYSER VENT: terraced crust, broken collar of stones
    B.begin();
    {
        const crust = B.shard();
        const gp = [[1.45, -0.75], [1.28, -0.10], [1.10, 0.10], [0.98, 0.15], [0.90, 0.29], [0.80, 0.33], [0.73, 0.48],
            [0.64, 0.53], [0.58, 0.66], [0.51, 0.70], [0.45, 0.685], [0.40, 0.60], [0.34, 0.35], [0.30, 0.0], [0.27, -0.4]];
        B.loft(turned(gp, 24, (a, j) => 1 + 0.055 * Math.sin(a * 3 + j * 0.35) + 0.040 * Math.sin(a * 7 + 1.3 - j * 0.6)
            + 0.03 * (h2(90 + j, Math.round(a * 24 / TAU) % 24) - 0.5)), MAT.VENT, () => crust, 38, false);
        for (let k = 0; k < 9; k++) {
            const a = k / 9 * TAU + 0.35 * h2(91, k);
            const s = 0.20 + 0.20 * h2(92, k);
            const r = 1.02 + 0.22 * h2(93, k);
            B.stone(rubble([Math.sin(a) * r, s * 0.35, Math.cos(a) * r], s * 1.15, s, s, 13, 95 + k), MAT.ROCK, k & 1 ? 0 : 0.016, 1, 0);
        }
    }
    B.end(PROP.GEYSER);

    // ---- WAR BANNER: spear pole, crossbar, torn cloth both sides
    B.begin();
    {
        const pole = B.shard(), cloth = B.shard();
        B.loft(turned([[0.050, -1.0], [0.050, 0.4], [0.044, 2.2], [0.038, 3.9]], 10), MAT.WOOD, () => pole, 50);
        B.loft(turned([[0.02, 3.86], [0.062, 3.88], [0.066, 3.94], [0.040, 3.97], [0.030, 4.02],
            [0.075, 4.10], [0.050, 4.24], [0.004, 4.46]], 8, (a, j) => (j > 4 ? 0.45 + 0.55 * Math.abs(Math.cos(a)) : 1)),
        MAT.IRON, () => pole, 34);
        const bar = [];
        for (const x of [-0.70, 0.70]) {
            const ring = [];
            for (let i = 0; i < 8; i++) {
                const a = i / 8 * TAU;
                ring.push([x, 3.78 + Math.sin(a) * 0.028, 0.055 + Math.cos(a) * 0.028]);
            }
            bar.push(ring);
        }
        B.loft(bar, MAT.WOOD, () => pole, 50);
        for (const s of [-1, 1]) B.block(rubble([s * 0.70, 3.78, 0.055], 0.052, 0.052, 0.052, 14, 5), MAT.IRON, pole);
        const nx = 14, ny = 20;
        const at = (i, j) => {
            const x = -0.56 + 1.12 * i / nx;
            // The hem: long torn tongues, each column its own length.
            const tongue = 1.62 + 0.42 * h2(110, i >> 1) + 0.30 * h2(111, i) - 0.20 * Math.abs(i / nx - 0.5);
            return [x * (1 - 0.06 * j / ny), 3.77 - tongue * j / ny, 0.085];
        };
        for (let i = 0; i < nx; i++) {
            for (let j = 0; j < ny; j++) {
                // Arrow holes and rents, none near the bar.
                if (j > 6 && h2(112 + i, j) > 0.965) continue;
                if (j > ny - 5 && h2(113, i) > 0.72) continue;
                const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
                for (const s of [1, -1]) {
                    const n = [0, 0, s];
                    const o = (p) => [p[0], p[1], p[2] + s * 0.004];
                    B.tri(o(a), o(b), o(c), n, n, n, MAT.CLOTH, 0, cloth);
                    B.tri(o(a), o(c), o(d), n, n, n, MAT.CLOTH, 0, cloth);
                }
            }
        }
    }
    B.end(PROP.BANNER);

    // ---- CORE: a burst of crystals out of a dark knuckle of stone
    B.begin();
    B.stone(rubble([0, 0, 0], 0.155, 0.125, 0.150, 16, 120), MAT.ROCK, 0.010, 1, 0);
    for (let k = 0; k < 13; k++) {
        const y = 1 - 1.35 * (k + 0.3) / 13;
        const a = k * 2.399963;
        const q = Math.sqrt(Math.max(0, 1 - y * y));
        const d = unit([q * Math.cos(a), y, q * Math.sin(a)]);
        const len = 0.24 + 0.19 * h2(121, k) + (k < 3 ? 0.06 : 0);
        B.stone(prism([d[0] * 0.05, d[1] * 0.05, d[2] * 0.05], d, len, 0.040 + 0.024 * h2(122, k), 6, 0.10, 123 + k, 0.03),
            MAT.CORE, k % 3 ? 0 : 0.0045, 1, 0);
    }
    B.end(PROP.CORE);

    // ---- CHIPS: loose stone and splinters
    B.begin();
    for (let k = 0; k < 30; k++) {
        const s = 0.045 + 0.085 * h2(150, k) * h2(151, k);
        B.block(rubble([0, 0, 0], s * (0.8 + 0.9 * h2(152, k)), s * 0.75, s, 8, 160 + k), MAT.CHIP);
    }
    B.end(KIND_CHIPS);

    // ---- RING STONES, three cuts, about a metre tall: a tall one and its kin
    for (let v = 0; v < 3; v++) {
        B.begin();
        for (let k = 0; k < 2 + v; k++) {
            const a = k * 2.2 + v;
            const h = k === 0 ? 1.0 : 0.42 + 0.22 * h2(200 + v, k);
            const o = k === 0 ? 0 : 0.20;
            B.stone(prism([Math.sin(a) * o, 0, Math.cos(a) * o], [Math.sin(a) * (0.12 + 0.2 * (k > 0 ? 1 : 0)), 1, Math.cos(a) * 0.2 * k],
                h, (k ? 0.10 : 0.155) + 0.02 * v, 5 + (v % 2), 0.10, 210 + v * 7 + k, 0.7), MAT.CHIP, 0.014, 1, 0);
        }
        B.end(KIND_SHARD + v);
    }
    B.begin();
    for (let k = 0; k < 2; k++) {
        B.stone(prism([k * 0.17, 0, k * 0.10], [0.06 + 0.22 * k, 1, 0.10 * k], k ? 0.5 : 1.0, k ? 0.11 : 0.17, 5, 0.10, 240 + k, 0.5),
            MAT.CHIP, 0, 1, 0);
    }
    B.end(KIND_PEBBLE);
    return B;
}

/** Copper, rust and drifts: what each realm lends its stones. */
const LOOK = {
    cold: { lo: [0.075, 0.098, 0.130], hi: [0.330, 0.385, 0.450], cloth: [0.060, 0.115, 0.260], glow: 0, vein: 0 },
    sand: { lo: [0.250, 0.155, 0.085], hi: [0.640, 0.470, 0.290], cloth: [0.330, 0.060, 0.032], glow: 0, vein: 1 },
    ash: { lo: [0.020, 0.018, 0.018], hi: [0.115, 0.102, 0.096], cloth: [0.205, 0.026, 0.018], glow: 1, vein: 2 },
};

/** @type {{book:Book, geoTex:THREE.DataTexture, shardTex:THREE.DataTexture}|null} */
let shared = null;

function floatTex(data, w, h) {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
    t.internalFormat = "RGBA32F";
    t.minFilter = THREE.NearestFilter;
    t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.flipY = false;
    t.needsUpdate = true;
    return t;
}

/** The templates and their textures, built once for props and ring together. */
function templates() {
    if (shared) return shared;
    const book = buildBook();
    const texels = book.v.length / 4;
    const h = Math.ceil(texels / GEO_W);
    const data = new Float32Array(GEO_W * h * 4);
    data.set(book.v);
    const sh = Math.ceil(book.shards.length / GEO_W);
    const sd = new Float32Array(GEO_W * sh * 4);
    book.shards.forEach((s, i) => {
        const b = s.box || [0, 0, 0, 0, 0, 0];
        for (let k = 0; k < 3; k++) sd[i * 4 + k] = (b[k] + b[k + 3]) / 2;
        sd[i * 4 + 3] = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2;
    });
    shared = { book, geoTex: floatTex(data, GEO_W, h), shardTex: floatTex(sd, GEO_W, sh) };
    book.v = [];            // the texture owns it now
    return shared;
}

/** Realm-coloured uniforms, shared by every layer that draws stones. */
export function lookUniforms() {
    return {
        uGround: { value: new THREE.Vector3() },
        uRockLo: { value: new THREE.Vector3() },
        uRockHi: { value: new THREE.Vector3() },
        uCloth: { value: new THREE.Vector3() },
        uVein: { value: [new THREE.Vector3(0.45, 0.95, 1.50), new THREE.Vector3(1.60, 0.80, 0.22), new THREE.Vector3(1.75, 0.46, 0.07)] },
        uRockGlow: { value: 0 },
        uPropUnit: { value: 1 },
    };
}

export function applyLook(u, token) {
    const L = LOOK[token] || LOOK.cold;
    const g = (REALMS[token] || REALMS.cold).ground.albedo;
    u.uGround.value.set(g[0], g[1], g[2]);
    u.uRockLo.value.fromArray(L.lo);
    u.uRockHi.value.fromArray(L.hi);
    u.uCloth.value.fromArray(L.cloth);
    u.uRockGlow.value = L.glow;
    return L.vein;
}

/**
 * A pool of `slots` placed templates in one instanced draw. ArenaPropsFx and
 * the arena ring's standing stones are both one of these.
 */
export class PropLayer {
    constructor(scene, globals, terrain, extra, slots, maxInst, look, name) {
        const T = templates();
        this.book = T.book;
        this.slots = slots;
        this.data = new Float32Array(slots * ROWS * 4);
        this.tex = floatTex(this.data, slots, ROWS);
        this.uniforms = {
            uGeoTex: { value: T.geoTex },
            uShardTex: { value: T.shardTex },
            uPropTex: { value: this.tex },
        };

        const geo = new THREE.InstancedBufferGeometry();
        const pos = new Float32Array(PROP_TRIS * 9);
        for (let i = 0; i < PROP_TRIS * 3; i++) pos[i * 3] = i;
        geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        this.inst = new Float32Array(maxInst * 3);
        this.instAttr = new THREE.InstancedBufferAttribute(this.inst, 3);
        this.instAttr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute("aInst", this.instAttr);
        geo.instanceCount = 0;
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
        this.geometry = geo;
        this.maxInst = maxInst;
        this.count = 0;

        this.material = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: shader(propVertex),
            fragmentShader: shader(propFragment),
            uniforms: Object.assign({}, terrain.material.uniforms, extra, globals, look, this.uniforms),
            side: THREE.FrontSide,
            transparent: false,
            depthTest: true,
            depthWrite: true,
            blending: THREE.NoBlending,
        });
        this.mesh = new THREE.Mesh(geo, this.material);
        this.mesh.name = name;
        this.mesh.frustumCulled = false;
        this.mesh.matrixAutoUpdate = false;
        this.mesh.renderOrder = 0;
        this.mesh.visible = false;
        scene.add(this.mesh);
        this._globals = globals;
    }

    /** Cast into the near cascades with the shape that is drawn. */
    registerShadows(shadows, cascades = CASCADES) {
        shadows.registerCaster(this.mesh, (c) => shadows.makeCasterMaterial(
            propDepthVertex, Object.assign({}, this._globals, this.uniforms), { defines: { PROP_CASCADE: c } }), cascades);
    }

    registerPrepass(depth) {
        depth.registerCaster(this.mesh, depth.makeCasterMaterial(
            PREPASS_VS_VARYINGS + PREPASS_EMIT + propPrepassBody, Object.assign({}, this._globals, this.uniforms),
            { fragmentSource: landmarkPrepassFragment }));
    }

    /** Write rows 0..6 of a slot. */
    row(slot, r, a, b, c, d) {
        const o = (r * this.slots + slot) * 4;
        const t = this.data;
        t[o] = a; t[o + 1] = b; t[o + 2] = c; t[o + 3] = d;
    }

    beginInstances() { this.count = 0; }
    addInstances(slot, kind, mode, broken = false) {
        const R = this.book.range[kind];
        const first = R[0], n = broken ? R[2] : R[1];
        for (let m = 0; m < n && this.count < this.maxInst; m++) {
            const o = this.count * 3;
            this.inst[o] = slot; this.inst[o + 1] = first + m; this.inst[o + 2] = mode;
            this.count++;
        }
    }
    endInstances() {
        this.geometry.instanceCount = this.count;
        this.instAttr.needsUpdate = true;
        this.mesh.visible = this.count > 0;
    }

    dispose() {
        if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
        this.geometry.dispose(); this.material.dispose(); this.tex.dispose();
    }
}

export class ArenaPropsFx {
    /**
     * @param {THREE.Scene} scene
     * @param {Record<string, {value:any}>} globals the `lib/common` block
     * @param {import("../terrain/terrain.js").Terrain} terrain
     * @param {import("../render/sky.js").Sky} sky
     * @param {import("../render/shadows.js").ShadowSystem} shadows
     * @param {import("../combat/bosses/props.js").ArenaProps} props read only
     */
    constructor(scene, globals, terrain, sky, shadows, props) {
        this.props = props;
        this.terrain = terrain;
        this.enabled = true;
        this.stats = { active: 0, draws: 0, meshlets: 0, tris: 0 };

        const book = templates().book;
        let most = 0;
        for (let k = 0; k < 8; k++) most = Math.max(most, book.range[k][2]);
        this.look = lookUniforms();
        const extra = Object.assign({}, sky.uniforms, shadows.receiverUniforms(1.35, 0.014));
        this.layer = new PropLayer(scene, globals, terrain, extra, PROP_MAX,
            PROP_MAX * (most + book.range[KIND_CHIPS][1]), this.look, "arenaProps");
        this.layer.registerShadows(shadows);
        /** The solid mesh, and the dust: both belong in the warm-up list. */
        this.mesh = this.layer.mesh;

        // ------------------------------------------------------------- dust
        const g = new THREE.InstancedBufferGeometry();
        const pos = new Float32Array(DUST_N * 12);
        const idx = new Uint16Array(DUST_N * 6);
        for (let k = 0; k < DUST_N; k++) {
            for (let c = 0; c < 4; c++) { pos[(k * 4 + c) * 3] = k; pos[(k * 4 + c) * 3 + 1] = c; }
            const o = k * 4;
            idx.set([o, o + 1, o + 3, o, o + 3, o + 2], k * 6);
        }
        g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        g.setIndex(new THREE.BufferAttribute(idx, 1));
        this._fx = new Float32Array(PROP_MAX * 2 * 2);
        this._fxAttr = new THREE.InstancedBufferAttribute(this._fx, 2);
        this._fxAttr.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute("aFx", this._fxAttr);
        g.instanceCount = 0;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
        this.dustGeometry = g;
        this.dustMaterial = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: shader(dustVertex),
            fragmentShader: shader(dustFragment),
            uniforms: Object.assign({}, terrain.material.uniforms, extra, globals, this.look, { uPropTex: this.layer.uniforms.uPropTex }),
            side: THREE.DoubleSide,
            transparent: true,
            depthTest: true,
            depthWrite: false,
            blending: THREE.CustomBlending,
            blendEquation: THREE.AddEquation,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
        });
        this.dust = new THREE.Mesh(g, this.dustMaterial);
        this.dust.name = "arenaDust";
        this.dust.frustumCulled = false;
        this.dust.matrixAutoUpdate = false;
        this.dust.renderOrder = 3;
        this.dust.visible = false;
        scene.add(this.dust);

        // ------------------------------------------------- per-slot memory
        const f = () => new Float32Array(PROP_MAX);
        this._gen = new Int32Array(PROP_MAX).fill(-1);
        this._ux = f(); this._uy = f(); this._uz = f(); this._seed = f();
        /** Flight clock and length, kept past landing so the trail can thin out. */
        this._fT = f(); this._fDur = f();
        this._sig = new Int32Array(PROP_MAX).fill(-1);
        this.setRealm("cold");
    }

    get warmUpMeshes() { return [this.mesh, this.dust]; }

    /** @param {import("../render/depthPass.js").DepthPass} depth */
    registerPrepass(depth) { this.layer.registerPrepass(depth); }

    /** Recolour stone, cloth, drifts and veins. @param {string} token */
    setRealm(token) { this._vein = applyLook(this.look, token); }

    /** @param {number} dt */
    update(dt) {
        if (dt <= 0) return;
        const p = this.props, L = this.layer;
        this.look.uPropUnit.value = 1 / Math.max(0.02, /** @type {number} */ (S.exposure));
        let live = 0, dirty = false, fx = 0;

        for (let i = 0; i < PROP_MAX; i++) {
            const kind = p.kind[i];
            let sig = 0;
            if (p.on[i]) {
                live++;
                if (this._gen[i] !== p.gen[i]) this._born(i);
                if (p.dur[i] > 0) { this._fT[i] = p.flyT[i]; this._fDur[i] = p.dur[i]; }
                else if (this._fDur[i] > 0) this._fT[i] += dt;
                const chips = kind !== PROP.CORE && p.rise[i] < 1 || p.broken[i] > 0;
                sig = 1 + kind * 4 + (p.broken[i] > 0 ? 2 : 0) + (chips ? 1 : 0);

                const size = PROP_SIZE[kind];
                const fly = p.dur[i] > 0 ? 1 : 0;
                L.row(i, 0, p.x[i], p.y[i], p.z[i], p.scale[i]);
                L.row(i, 1, p.yaw[i], p.rise[i], p.broken[i], p.glow[i]);
                L.row(i, 2, kind, this._seed[i], fly, this._fT[i] * 5.2);
                L.row(i, 3, this._ux[i], this._uy[i], this._uz[i], size[0]);
                L.row(i, 4, p.x0[i], p.y0[i], p.z0[i], this._fDur[i]);
                L.row(i, 5, p.x1[i], this._fy1(i), p.z1[i], this._fT[i]);
                L.row(i, 6, p.arc[i], size[1], kind === PROP.ICE_PILLAR ? 0 : this._vein, 0);

                // One dust sheet each, two while a thrown stone is breaking.
                if (p.broken[i] > 0) fx = this._addFx(fx, i, 1);
                else if (p.rise[i] < 1 && kind !== PROP.CORE) fx = this._addFx(fx, i, 0);
                else if (kind === PROP.GEYSER) fx = this._addFx(fx, i, 3);
                else if (kind === PROP.CORE) fx = this._addFx(fx, i, 4);
                if (this._fDur[i] > 0 && this._fT[i] < this._fDur[i] + 0.8) fx = this._addFx(fx, i, 2);
            }
            if (sig !== this._sig[i]) { this._sig[i] = sig; dirty = true; }
        }

        if (dirty) {
            L.beginInstances();
            for (let i = 0; i < PROP_MAX; i++) {
                if (!this._sig[i]) continue;
                const kind = (this._sig[i] - 1) >> 2;
                L.addInstances(i, kind, 0, ((this._sig[i] - 1) & 2) > 0);
                if ((this._sig[i] - 1) & 1) L.addInstances(i, KIND_CHIPS, 1);
            }
            L.endInstances();
        }
        if (live > 0) L.tex.needsUpdate = true;
        this.dustGeometry.instanceCount = fx;
        if (fx > 0) this._fxAttr.needsUpdate = true;
        this.mesh.visible = this.enabled && L.count > 0;
        this.dust.visible = this.enabled && fx > 0;
        const s = this.stats;
        s.active = live; s.meshlets = L.count; s.tris = L.count * PROP_TRIS;
        s.draws = (this.mesh.visible ? 1 : 0) + (this.dust.visible ? 1 : 0);
    }

    _addFx(n, slot, mode) {
        if (n >= PROP_MAX * 2) return n;
        this._fx[n * 2] = slot; this._fx[n * 2 + 1] = mode;
        return n + 1;
    }

    /** Height the flight ends at: the ground it lands on. */
    _fy1(i) { return this._fDur[i] > 0 ? this._land[i] : 0; }
    _land = new Float32Array(PROP_MAX);

    /** A new prop took this slot: seat it on the slope, roll its seed. */
    _born(i) {
        const p = this.props, t = this.terrain;
        this._gen[i] = p.gen[i];
        this._seed[i] = (p.gen[i] * 0.618034 + i * 0.381966 + 0.07) % 1;
        this._fT[i] = 0; this._fDur[i] = 0;
        const kind = p.kind[i];
        let nx = 0, nz = 0;
        if (p.dur[i] > 0) this._land[i] = t.heightAt(p.x1[i], p.z1[i]);
        const lean = p.dur[i] > 0 ? 0 : LEAN[kind];
        if (lean > 0) {
            const e = Math.max(0.5, PROP_SIZE[kind][1] * p.scale[i]);
            const x = p.x[i], z = p.z[i];
            nx = (t.heightAt(x - e, z) - t.heightAt(x + e, z)) / (2 * e) * lean;
            nz = (t.heightAt(x, z - e) - t.heightAt(x, z + e)) / (2 * e) * lean;
        }
        const il = 1 / Math.hypot(nx, 1, nz);
        this._ux[i] = nx * il; this._uy[i] = il; this._uz[i] = nz * il;
    }

    /** Stand one of everything up for the warm-up frames. */
    warmUpSeed(x, z) {
        const L = this.layer;
        const y = this.terrain.heightAt(x, z);
        L.beginInstances();
        for (let k = 0; k < 8; k++) {
            const px = x + k * 2;
            L.row(k, 0, px, y, z, 1); L.row(k, 1, 0, 1, 0, 0.5); L.row(k, 2, k, 0.3, 0, 0);
            L.row(k, 3, 0, 1, 0, PROP_SIZE[k][0]); L.row(k, 6, 0, PROP_SIZE[k][1], 0, 0);
            L.addInstances(k, k, 0);
        }
        L.endInstances();
        L.tex.needsUpdate = true;
        this._sig.fill(-1);
        this._fx[0] = PROP.GEYSER; this._fx[1] = 3; this._fx[2] = PROP.CORE; this._fx[3] = 4;
        this._fxAttr.needsUpdate = true;
        this.dustGeometry.instanceCount = 2;
        this.dust.visible = true;
    }

    /** Take the warm-up set down again, or drop everything at once. */
    clear() {
        this._sig.fill(-1);
        this._gen.fill(-1);
        this.layer.beginInstances(); this.layer.endInstances();
        this.dustGeometry.instanceCount = 0;
        this.dust.visible = false;
    }

    dispose() {
        this.layer.dispose();
        if (this.dust.parent) this.dust.parent.remove(this.dust);
        this.dustGeometry.dispose(); this.dustMaterial.dispose();
    }
}
