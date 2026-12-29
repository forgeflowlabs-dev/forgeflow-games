/**
 * SCULPT: the small modelling kit behind every landmark and wonder [LANE WORLD].
 *
 * A form is a list of LOFTS: a cross-section carried along a path, displaced by
 * noise along its own normal, with the cavities found from its curvature. The
 * result is plain vertex data in the form's own frame (metres, y up, local -z =
 * the way the open lane runs), so a realm is baked once and then only placed.
 *
 * Two modes. `dry` runs a builder for its collision hulls alone (every realm at
 * boot, and the headless suites); the full mode also writes vertices.
 *
 * Vertex layout (28 bytes):
 *   position  Float32 x4   x, y, z, height over the local ground
 *   aN        Int8    x4   normal, bob 0..1 (a floating piece's sway)
 *   aM        Uint8   x4   cavity 0..1, glow 0..1, material 0..3 (raw), seed
 */

export const REC = 4;

function ih(x, y, z) {
    let h = (Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1)) | 0;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise, -1..1. */
export function n3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let u = x - xi, v = y - yi, w = z - zi;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
    const a = ih(xi, yi, zi), b = ih(xi + 1, yi, zi), c = ih(xi, yi + 1, zi), d = ih(xi + 1, yi + 1, zi);
    const e = ih(xi, yi, zi + 1), f = ih(xi + 1, yi, zi + 1), g = ih(xi, yi + 1, zi + 1), k = ih(xi + 1, yi + 1, zi + 1);
    const p = a + (b - a) * u, q = c + (d - c) * u, r = e + (f - e) * u, s = g + (k - g) * u;
    const m = p + (q - p) * v, n = r + (s - r) * v;
    return (m + (n - m) * w) * 2 - 1;
}

/** Cross-sections: polar radius for a unit half-size, theta in radians. */
export const SHAPE = {
    round: () => 1,
    /** A dressed block: rounded rectangle, half-sizes 1 x b. */
    box: (b, k = 9) => (th) => {
        const c = Math.abs(Math.cos(th)), s = Math.abs(Math.sin(th)) / b;
        return 1 / Math.pow(Math.pow(c, k) + Math.pow(s, k), 1 / k);
    },
    /** n-sided prism. */
    poly: (n) => (th) => {
        const a = Math.PI * 2 / n, m = ((th % a) + a) % a;
        return Math.cos(a / 2) / Math.cos(m - a / 2);
    },
    /** A fluted drum. */
    flute: (n, d) => (th) => 1 - d * Math.pow(Math.abs(Math.sin(th * n / 2)), 0.6),
    /** Flat oval. */
    oval: (b) => (th) => 1 / Math.hypot(Math.cos(th), Math.sin(th) / b),
};

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class Sculpt {
    constructor() {
        this.dry = false;
        this._a = [0, 0, 0]; this._b = [0, 0, 0];
        this.reset();
    }

    reset() {
        /** Vertex records in FORM space. */
        this.pos = []; this.nrm = []; this.mat = []; this.idx = [];
        /** Which seat a vertex stands on. */
        this.vSeat = [];
        /** Every loft and sheet: first vertex, rows, columns, material, bob, seat, part (world/solidForms.js). */
        this.pieces = [];
        /** Seats: x, z, radius, dy. Each is re-grounded on its own. */
        this.seats = [];
        /** Hulls: x, z, r, h, ax, ay, az, dy, seat. */
        this.hulls = [];
        this.seed = 1;
        this._seat = -1;
        this._k = 0;
    }

    /** Deterministic draw k of the current form, 0..1. */
    r(k) { return ih(k | 0, this.seed, 91); }

    /** Everything after this stands on the lowest ground within `rad` of (x, z). */
    seat(x, z, rad = 2, dy = 0) {
        this.seats.push([x, z, rad, dy]);
        this._seat = this.seats.length - 1;
        return this;
    }

    /** A solid the world keeps clear of (caches, trials, bounties, the rider). */
    hull(x, z, r, h, ax = 0, ay = 1, az = 0, dy = 0) {
        const l = Math.hypot(ax, ay, az) || 1;
        this.hulls.push([x, z, r, h, ax / l, ay / l, az / l, dy, this._seat]);
        return this;
    }

    /**
     * The one modelling call.
     * @param {object} o
     *  path(t, out)   centre line, t 0..1 (y over the seat)
     *  rad(t, th)     half-size (metres) at t; multiplied by shape(th)
     *  shape          SHAPE.*; ref [x,y,z] = what the section's x axis leans to
     *  nu, nv         columns round, rows along
     *  cap            'flat' closes both ends, 'none' leaves them (points),
     *                 'top' closes the far one with half the rings (small pieces)
     *  jag            metres a flat far end is broken by
     *  amp, freq      coarse displacement; amp2/freq2 the fine one; ridge 0..1
     *  mat 0..3, glow(t, th, x, y, z) 0..1, bob, squash
     */
    loft(o) {
        if (this.dry) return this;
        const nu = o.nu || 12, nv = o.nv || 8, top = o.cap === "top", flat = o.cap !== "none" && !top;
        const shape = o.shape || SHAPE.round;
        // the section's x axis: given, or the axis the path runs least along
        o.path(0, this._a); o.path(1, this._b);
        const cx = Math.abs(this._b[0] - this._a[0]), cy = Math.abs(this._b[1] - this._a[1]), cz = Math.abs(this._b[2] - this._a[2]);
        const ref = o.ref || (cx <= cy && cx <= cz ? [1, 0, 0] : (cz <= cy ? [0, 0, 1] : [0, 1, 0]));
        const jag = o.jag || 0;
        const rows = [];
        if (flat) rows.push([0, 0.0], [0, 0.9]);
        for (let j = 0; j <= nv; j++) {
            let t = j / nv;
            if (flat) t = (o.bevel || 0.02) + t * (1 - 2 * (o.bevel || 0.02));
            rows.push([t, 1]);
        }
        if (flat) rows.push([1, 0.9], [1, 0.5], [1, 0.0]);
        if (top) rows.push([1, 0.86], [1, 0.0]);
        const nr = rows.length;
        const P = new Float32Array(nr * nu * 3), N = new Float32Array(nr * nu * 3);
        const T = [0, 0, 0], A = [0, 0, 0], B = [0, 0, 0], c = [0, 0, 0], c0 = [0, 0, 0], c1 = [0, 0, 0];
        const sd = this.seed * 7.31 + (++this._k) * 3.7;
        for (let j = 0; j < nr; j++) {
            const t = rows[j][0], s = rows[j][1];
            o.path(t, c);
            o.path(Math.max(0, t - 0.01), c0); o.path(Math.min(1, t + 0.01), c1);
            let l = Math.hypot(c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]) || 1;
            for (let i = 0; i < 3; i++) T[i] = (c1[i] - c0[i]) / l;
            const d = ref[0] * T[0] + ref[1] * T[1] + ref[2] * T[2];
            for (let i = 0; i < 3; i++) A[i] = ref[i] - T[i] * d;
            l = Math.hypot(A[0], A[1], A[2]) || 1;
            for (let i = 0; i < 3; i++) A[i] /= l;
            B[0] = T[1] * A[2] - T[2] * A[1]; B[1] = T[2] * A[0] - T[0] * A[2]; B[2] = T[0] * A[1] - T[1] * A[0];
            const tw = o.twist ? o.twist * t : 0;
            for (let i = 0; i < nu; i++) {
                const th = i / nu * Math.PI * 2;
                const r = o.rad(t, th) * shape(th) * s;
                const ca = Math.cos(th + tw) * r, sa = Math.sin(th + tw) * r;
                let e = 0;
                if (jag && t > 0.8) {
                    e = jag * n3(Math.cos(th) * 1.6 * s + sd, Math.sin(th) * 1.6 * s, sd) * (t - 0.8) * 5;
                }
                const q = (j * nu + i) * 3;
                P[q] = c[0] + A[0] * ca + B[0] * sa + T[0] * e;
                P[q + 1] = c[1] + A[1] * ca + B[1] * sa + T[1] * e;
                P[q + 2] = c[2] + A[2] * ca + B[2] * sa + T[2] * e;
            }
        }
        this._grid(P, N, nr, nu, true, o, sd, (j, i) => [rows[j][0], i / nu * Math.PI * 2]);
        return this;
    }

    /**
     * An open sheet given as fn(u, v, out), nu x nv quads, both sides needed:
     * pass a closed shell (fn walks out along one face and back on the other).
     */
    sheet(nu, nv, fn, o, closeU = true) {
        if (this.dry) return this;
        const cols = closeU ? nu : nu + 1, nr = nv + 1;
        const P = new Float32Array(nr * cols * 3), N = new Float32Array(nr * cols * 3), c = [0, 0, 0];
        for (let j = 0; j < nr; j++) {
            for (let i = 0; i < cols; i++) {
                fn(i / nu, j / nv, c);
                P.set(c, (j * cols + i) * 3);
            }
        }
        // Which way is out: the sign of the shell's volume.
        this._normals(P, N, nr, cols, closeU, 1);
        let mx = 0, my = 0, mz = 0, vol = 0;
        for (let k = 0; k < P.length; k += 3) { mx += P[k]; my += P[k + 1]; mz += P[k + 2]; }
        const n = P.length / 3; mx /= n; my /= n; mz /= n;
        for (let k = 0; k < P.length; k += 3) vol += (P[k] - mx) * N[k] + (P[k + 1] - my) * N[k + 1] + (P[k + 2] - mz) * N[k + 2];
        this._grid(P, N, nr, cols, closeU, { ...o, flip: vol < 0 }, this.seed * 5.1 + (++this._k) * 2.3, (j, i) => [j / nv, i / nu]);
        return this;
    }

    _grid(P, N, nr, nc, wrap, o, sd, uv) {
        const amp = o.amp || 0, fq = o.freq || 0.4, amp2 = o.amp2 === undefined ? amp * 0.3 : o.amp2;
        const f2 = o.freq2 || fq * 3.3, ridge = o.ridge || 0;
        const flip = o.flip ? -1 : 1;
        const base = this.pos.length / 3;
        this._normals(P, N, nr, nc, wrap, flip);
        if (amp > 0 || amp2 > 0) {
            for (let k = 0; k < P.length; k += 3) {
                const x = P[k], y = P[k + 1], z = P[k + 2];
                let a = n3(x * fq + sd, y * fq * (o.stretch || 1), z * fq + sd);
                if (ridge) a = a * (1 - ridge) + (0.35 - Math.abs(a)) * 1.6 * ridge;
                const b = amp2 ? n3(x * f2, y * f2 + sd, z * f2) : 0;
                const d = a * amp + b * amp2;
                P[k] += N[k] * d; P[k + 1] += N[k + 1] * d; P[k + 2] += N[k + 2] * d;
            }
            this._normals(P, N, nr, nc, wrap, flip);
        }
        const mat = (o.mat || 0), bob = o.bob || 0, seed = Math.floor(ih(this._k, this.seed, 5) * 255);
        const cavK = o.cav === undefined ? 1 : o.cav;
        this.pieces.push([base, nr, nc, mat, o.soft ? 1 : bob, this._seat, this._part || 0]);
        for (let j = 0; j < nr; j++) {
            for (let i = 0; i < nc; i++) {
                const k = (j * nc + i) * 3;
                // curvature: how far the neighbours' mean stands off along the normal
                const jl = Math.max(0, j - 1), jh = Math.min(nr - 1, j + 1);
                const il = wrap ? (i + nc - 1) % nc : Math.max(0, i - 1), ir = wrap ? (i + 1) % nc : Math.min(nc - 1, i + 1);
                let h = 0, len = 0;
                for (const q of [jl * nc + i, jh * nc + i, j * nc + il, j * nc + ir]) {
                    const dx = P[q * 3] - P[k], dy = P[q * 3 + 1] - P[k + 1], dz = P[q * 3 + 2] - P[k + 2];
                    h += dx * N[k] + dy * N[k + 1] + dz * N[k + 2];
                    len += Math.hypot(dx, dy, dz);
                }
                const cav = clamp01(0.62 - (len > 0 ? h / len : 0) * 1.5 * cavK);
                const g = o.glow ? clamp01(o.glow(...uv(j, i), P[k], P[k + 1], P[k + 2])) : 0;
                this.pos.push(P[k], P[k + 1], P[k + 2]);
                this.nrm.push(N[k], N[k + 1], N[k + 2], bob);
                this.mat.push(Math.round(cav * 255), Math.round(g * 255), mat, seed);
                this.vSeat.push(this._seat);
            }
        }
        const nq = wrap ? nc : nc - 1;
        for (let j = 0; j + 1 < nr; j++) {
            for (let i = 0; i < nq; i++) {
                const i2 = (i + 1) % nc;
                const a = base + j * nc + i, b = base + j * nc + i2, c = a + nc, d = b + nc;
                if (flip > 0) this.idx.push(a, b, c, b, d, c); else this.idx.push(a, c, b, b, c, d);
            }
        }
    }

    _normals(P, N, nr, nc, wrap, flip) {
        N.fill(0);
        const nq = wrap ? nc : nc - 1;
        for (let j = 0; j + 1 < nr; j++) {
            for (let i = 0; i < nq; i++) {
                const i2 = (i + 1) % nc;
                const a = (j * nc + i) * 3, b = (j * nc + i2) * 3, c = a + nc * 3, d = b + nc * 3;
                const x1 = P[d] - P[a], y1 = P[d + 1] - P[a + 1], z1 = P[d + 2] - P[a + 2];
                const x2 = P[c] - P[b], y2 = P[c + 1] - P[b + 1], z2 = P[c + 2] - P[b + 2];
                const nx = (y1 * z2 - z1 * y2) * flip, ny = (z1 * x2 - x1 * z2) * flip, nz = (x1 * y2 - y1 * x2) * flip;
                for (const q of [a, b, c, d]) { N[q] += nx; N[q + 1] += ny; N[q + 2] += nz; }
            }
        }
        // A pole ring shares one point: give all its copies the mean normal.
        for (const j of [0, nr - 1]) {
            const o = j * nc * 3, dx = P[o] - P[o + 3 * (nc >> 1)], dy = P[o + 1] - P[o + 1 + 3 * (nc >> 1)], dz = P[o + 2] - P[o + 2 + 3 * (nc >> 1)];
            if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 1e-4) continue;
            let x = 0, y = 0, z = 0;
            for (let i = 0; i < nc; i++) { x += N[o + i * 3]; y += N[o + i * 3 + 1]; z += N[o + i * 3 + 2]; }
            for (let i = 0; i < nc; i++) { N[o + i * 3] = x; N[o + i * 3 + 1] = y; N[o + i * 3 + 2] = z; }
        }
        for (let k = 0; k < N.length; k += 3) {
            const l = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1;
            N[k] /= l; N[k + 1] /= l; N[k + 2] /= l;
        }
    }

    /* ------------------------------------------------------------ *
     * Shorthands
     * ------------------------------------------------------------ */

    /** A straight shaft from (x, y, z) along a lean, height h. */
    shaft(x, z, h, r0, r1, o = {}) {
        const lx = o.lx || 0, lz = o.lz || 0, y = o.y === undefined ? -2 : o.y, bend = o.bend || 0;
        return this.loft({
            nu: 10, nv: 7, amp: r0 * 0.14, freq: 0.9 / Math.max(r0, 0.4), ...o,
            path: (t, p) => {
                const s = y + (h - y) * t, b = bend * t * t;
                p[0] = x + lx * (s + b * h); p[1] = s; p[2] = z + lz * (s + b * h);
            },
            rad: o.rad ? o.rad : (t) => r0 + (r1 - r0) * t,
        });
    }

    /** A dressed block, centre (x, y, z), half sizes, yaw/lean in radians. */
    block(x, y, z, hx, hy, hz, yaw = 0, lean = 0, o = {}) {
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cl = Math.cos(lean), sl = Math.sin(lean);
        // the block's own up leans toward its x axis
        const ux = cy * sl, uy = cl, uz = sy * sl;
        return this.loft({
            nu: 20, nv: 4, bevel: 0.05, amp: Math.min(hx, hy, hz) * 0.09, freq: 0.55, ...o,
            ref: [cy * cl, -sl, sy * cl], shape: SHAPE.box(hz / hx),
            path: (t, p) => { const s = (t * 2 - 1) * hy; p[0] = x + ux * s; p[1] = y + uy * s; p[2] = z + uz * s; },
            rad: o.taper ? (t) => hx * (1 - o.taper * t) : () => hx,
        });
    }

    /** A boulder. */
    rock(x, y, z, r, sq = 0.75, o = {}) {
        return this.loft({
            nu: 11, nv: 7, cap: "none", amp: r * 0.34, freq: 0.75 / r, ridge: 0.4, ...o,
            path: (t, p) => { p[0] = x; p[1] = y - Math.cos(t * Math.PI) * r * sq; p[2] = z; },
            rad: (t) => Math.max(1e-3, Math.sin(t * Math.PI) * r),
        });
    }

    /** A tapering arc through three points (quadratic), radius r0 -> r1. */
    arc(a, b, c, r0, r1, o = {}) {
        return this.loft({
            nu: 9, nv: 12, amp: r0 * 0.12, freq: 0.9 / Math.max(r0, 0.3), ...o,
            path: (t, p) => {
                const u = 1 - t;
                for (let i = 0; i < 3; i++) p[i] = u * u * a[i] + 2 * u * t * b[i] + t * t * c[i];
            },
            rad: o.rad || ((t) => r0 + (r1 - r0) * t),
        });
    }

    /** A hooded rider under a cloak, h metres tall: the world's old statues. */
    figure(x, z, h, yaw, o = {}) {
        const s = h / 10, cy = Math.cos(yaw), sy = Math.sin(yaw), y0 = o.y || 0, m = { mat: o.mat || 0 };
        const L = (lx, ly, lz) => [x + (lx * cy - lz * sy) * s, y0 + ly * s, z + (lx * sy + lz * cy) * s];
        const lean = o.lean || 0;
        // the cloak: folds, wide at the hem, shoulders, neck
        this.loft({
            nu: 22, nv: 13, amp: 0.12 * s, freq: 0.7 / s, ...m, ref: [cy, 0, sy],
            // the hem trails away behind him; the front falls in a long open fold
            path: (t, p) => { const q = L(0, t * 8.1 - 0.6, lean * t * t * 3 + 1.5 * (1 - t) * (1 - t)); p[0] = q[0]; p[1] = q[1]; p[2] = q[2]; },
            rad: (t, th) => s * (t < 0.74 ? 2.15 - 0.85 * Math.pow(t / 0.74, 0.6) : 1.30 - 0.86 * Math.pow((t - 0.74) / 0.26, 1.5))
                * (1 + 0.15 * (1 - t) * Math.sin(th * 7 + t * 2)),
            shape: SHAPE.oval(0.72),
        });
        // the hood, deep, looking down
        this.loft({
            nu: 16, nv: 11, cap: "none", amp: 0.04 * s, freq: 0.9 / s, ...m, ref: [cy, 0, sy], shape: SHAPE.oval(1.12),
            // up over the crown, then the point falls back
            path: (t, p) => { const q = L(0, 7.0 + t * 3.1 - t * t * 0.5, lean * 3 - 0.45 + 1.5 * t * t); p[0] = q[0]; p[1] = q[1]; p[2] = q[2]; },
            rad: (t) => s * (0.10 + 0.86 * Math.pow(Math.max(0, 1 - t), 0.62) * (1 + 0.16 * Math.sin(t * 5.2))),
        });
        // the face inside it: a hollow
        this.rock(...L(0, 7.95, lean * 3 - 1.12), 0.50 * s, 1.25, { nu: 9, nv: 6, ...m, amp: 0, cav: 0, glow: o.eyes ? () => o.eyes : undefined });
        // one arm out on a staff
        if (o.staff !== false) {
            this.arc(L(1.1, 6.6, 0), L(2.3, 5.9, -0.4), L(2.5, 5.0, -1.5), 0.55 * s, 0.34 * s, { ...m, nu: 8, nv: 6 });
            this.arc(L(2.5, -0.4, -1.7), L(2.55, 5, -1.6), L(2.5, 10.4, -1.7), 0.16 * s, 0.13 * s, { nu: 6, nv: 5, mat: o.staffMat === undefined ? m.mat : o.staffMat, amp: 0 });
            this.rock(...L(2.5, 10.7, -1.7), 0.42 * s, 1, { nu: 6, nv: 4, mat: 0, amp: 0.05 * s, glow: o.gem ? () => o.gem : undefined });
        }
        return this;
    }
}
