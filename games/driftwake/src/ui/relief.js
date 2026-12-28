/**
 * THE CHART: the realm's real ground drawn as a shaded relief, for the world map
 * and the minimap. One picture per realm per terrain bake, shared by both.
 *
 * What makes it readable: the ground is lit twice, broad landforms strongly and
 * dune detail faintly; hollows sink into the realm's deep colour and crests rise
 * into its pale one; contour threads follow the height; the storm eats the rim.
 *
 * It bakes in slices (a few ms a frame) through `step()`; opening the map finishes
 * it at once. No allocation after the bake.
 */

export const RELIEF_N = 640;

/** Deep, low, high, crest (0..255), contour ink, the light in the hollows. */
const INK = {
    cold: { ramp: [[24, 44, 68], [56, 88, 116], [108, 140, 162], [176, 194, 200]], line: [12, 28, 48], glow: [40, 120, 160], glowK: 0.22 },
    sand: { ramp: [[72, 46, 30], [118, 80, 48], [164, 122, 76], [206, 174, 126]], line: [64, 32, 14], glow: [96, 48, 26], glowK: 0.18 },
    ash: { ramp: [[24, 16, 17], [44, 32, 32], [70, 54, 52], [108, 90, 84]], line: [12, 6, 6], glow: [255, 92, 26], glowK: 0.80 },
};

/** Box blur of `src` into `dst`, twice each way, radius r. O(n) whatever r is. */
function* blur(src, dst, tmp, n, r) {
    let a = src;
    for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j < n; j++) {
            let s = 0;
            const o = j * n;
            for (let i = -r; i <= r; i++) s += a[o + (i < 0 ? 0 : i >= n ? n - 1 : i)];
            for (let i = 0; i < n; i++) {
                tmp[o + i] = s / (2 * r + 1);
                const out = i - r, inn = i + r + 1;
                s += a[o + (inn >= n ? n - 1 : inn)] - a[o + (out < 0 ? 0 : out)];
            }
            if ((j & 63) === 63) yield 0;
        }
        for (let i = 0; i < n; i++) {
            let s = 0;
            for (let j = -r; j <= r; j++) s += tmp[(j < 0 ? 0 : j >= n ? n - 1 : j) * n + i];
            for (let j = 0; j < n; j++) {
                dst[j * n + i] = s / (2 * r + 1);
                const out = j - r, inn = j + r + 1;
                s += tmp[(inn >= n ? n - 1 : inn) * n + i] - tmp[(out < 0 ? 0 : out) * n + i];
            }
            if ((i & 63) === 63) yield 0;
        }
        a = dst;
    }
}

/** Cheap value noise for the torn storm edge. */
function noise(x, y) {
    const h = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v;
}

/**
 * The bake, as a generator writing RGBA into `out`.
 * @param {(x:number,z:number)=>number} heightAt @param {string} realm
 * @param {number} R play radius, m @param {number} N side, px @param {Uint8ClampedArray} out
 */
export function* shadeRelief(heightAt, realm, R, N, out) {
    const K = INK[realm] || INK.cold, step = (R * 2) / (N - 1), n2 = N * N;
    const h = new Float32Array(n2), t = new Float32Array(n2);
    for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) h[j * N + i] = heightAt(-R + i * step, -R + j * step);
        if ((j & 15) === 15) yield 0;
    }
    const px = (m) => Math.max(1, Math.round(m / step));
    const A = new Float32Array(n2), B = new Float32Array(n2), C = new Float32Array(n2);
    yield* blur(h, A, t, N, px(3.5));       // dunes without their ripples
    yield* blur(A, B, t, N, px(17));        // the hills they lie on
    yield* blur(B, C, t, N, px(60));        // the lie of the land
    // height range inside the disc, ends trimmed
    const pick = [];
    for (let k = 0; k < n2; k += 97) {
        const x = (k % N) / (N - 1) * 2 - 1, z = ((k / N) | 0) / (N - 1) * 2 - 1;
        if (x * x + z * z < 0.92) pick.push(A[k] * 0.12 + B[k] * 0.88);
    }
    pick.sort((a, b) => a - b);
    const lo = pick[(pick.length * 0.03) | 0], hi = pick[(pick.length * 0.97) | 0], span = Math.max(0.5, hi - lo);
    const gap = Math.max(0.75, span / 9);
    yield 0;
    const lx = -0.60, lz = -0.52, ly = 0.61;     // the chart's light: high north-west
    for (let j = 0; j < N; j++) {
        const j0 = j ? j - 1 : 0, j1 = j < N - 1 ? j + 1 : j;
        for (let i = 0; i < N; i++) {
            const k = j * N + i, o = k * 4;
            const x = i / (N - 1) * 2 - 1, z = j / (N - 1) * 2 - 1, r = Math.sqrt(x * x + z * z);
            if (r > 1) { out[o + 3] = 0; continue; }
            const i0 = i ? i - 1 : 0, i1 = i < N - 1 ? i + 1 : i;
            const s2 = 1 / (2 * step);
            // slopes: hills x3.2, dunes x1.1, ripples x0.2
            const gx = ((B[j * N + i1] - B[j * N + i0]) * 3.2 + (A[j * N + i1] - A[j * N + i0]) * 1.1 + (h[j * N + i1] - h[j * N + i0]) * 0.2) * s2;
            const gz = ((B[j1 * N + i] - B[j0 * N + i]) * 3.2 + (A[j1 * N + i] - A[j0 * N + i]) * 1.1 + (h[j1 * N + i] - h[j0 * N + i]) * 0.2) * s2;
            const inv = 1 / Math.sqrt(1 + gx * gx + gz * gz);
            const lit = Math.max(0, (-gx * lx - gz * lz + ly) * inv) / ly;
            const y = A[k] * 0.12 + B[k] * 0.88;
            let e = (y - lo) / span;
            e = e < 0 ? 0 : e > 1 ? 1 : e;
            const cup = Math.max(-1, Math.min(1, (A[k] - B[k]) / 1.6 + (B[k] - C[k]) / 5));
            const f = Math.max(0, Math.min(2.999, (e * 0.74 + 0.13 + cup * 0.12) * 3)), q = f | 0, w = f - q;
            const a = K.ramp[q], b = K.ramp[q + 1];
            const sh = 0.36 + 0.66 * lit;
            // contour thread, one pixel wide whatever the slope
            const c = y / gap, cf = Math.abs(c - Math.round(c));
            const cg = Math.sqrt(
                ((A[j * N + i1] - A[j * N + i0]) * 0.12 + (B[j * N + i1] - B[j * N + i0]) * 0.88) ** 2 +
                ((A[j1 * N + i] - A[j0 * N + i]) * 0.12 + (B[j1 * N + i] - B[j0 * N + i]) * 0.88) ** 2) * 0.5 / gap + 1e-5;
            const line = Math.max(0, 1 - cf / (cg * 1.1)) * (Math.round(c) % 4 === 0 ? 0.62 : 0.34) * Math.min(1, 0.09 / cg);
            const hollow = Math.max(0, -cup - 0.20) * K.glowK * (realm === "ash" ? Math.min(1, 0.45 + noise(x * 70, z * 70) * 0.55 + noise(x * 24, z * 24) * 0.3) : 1);
            // the storm at the edge of the shard
            const torn = r + (noise(x * 9 + 5, z * 9) - 0.5) * 0.10 + (noise(x * 26, z * 26 + 9) - 0.5) * 0.05;
            const st = Math.max(0, Math.min(1, (torn - 0.86) / 0.13));
            for (let ch = 0; ch < 3; ch++) {
                let v = (a[ch] + (b[ch] - a[ch]) * w) * sh;
                v += (K.glow[ch] - v * 0.35) * hollow;
                v += (K.line[ch] - v) * line;
                v += (K.ramp[0][ch] * 0.55 - v) * st * 0.86;
                out[o + ch] = v;
            }
            out[o + 3] = 255;
        }
        if ((j & 15) === 15) yield 0;
    }
}

const _made = { cold: null, sand: null, ash: null };

/** One realm's chart. `done` once it can be drawn from `canvas`. */
class Relief {
    constructor(terrain, realm, bake) {
        this.realm = realm; this.bake = bake; this.terrain = terrain;
        this.R = terrain.playRadius > 0 ? terrain.playRadius : 620;
        this.N = RELIEF_N;
        this.done = false;
        this.ms = 0;
        this.canvas = document.createElement("canvas");
        this.canvas.width = this.canvas.height = this.N;
        this._g = this.canvas.getContext ? this.canvas.getContext("2d") : null;
        this._img = this._g && this._g.createImageData ? this._g.createImageData(this.N, this.N)
            : { data: new Uint8ClampedArray(this.N * this.N * 4) };
        this._run = shadeRelief((x, z) => terrain.heightAt(x, z), realm, this.R, this.N, this._img.data);
    }

    /** Work for about `ms` milliseconds (Infinity: finish). @returns {boolean} done */
    step(ms) {
        if (this.done) return true;
        const t0 = performance.now();
        for (;;) {
            if (this._run.next().done) {
                if (this._g) this._g.putImageData(this._img, 0, 0);
                this._run = this._img = null;
                this.done = true;
                break;
            }
            if (performance.now() - t0 > ms) break;
        }
        this.ms += performance.now() - t0;
        return this.done;
    }
}

/**
 * The chart of the realm under the player's feet, started if need be.
 * @param {any} terrain @param {string} realm @returns {Relief|null}
 */
export function liveRelief(terrain, realm) {
    if (!terrain || !terrain.heightAt || typeof document === "undefined") return null;
    const bake = typeof terrain.rebakeCount === "number" ? terrain.rebakeCount : 0;
    const have = _made[realm];
    if (have && have.bake === bake && have.terrain === terrain) return have;
    return (_made[realm] = new Relief(terrain, realm, bake));
}

/** A chart drawn earlier (another realm's), if there is one. */
export function keptRelief(realm) { const r = _made[realm]; return r && r.done ? r : null; }
