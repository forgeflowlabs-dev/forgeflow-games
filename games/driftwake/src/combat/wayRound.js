/**
 * THE WAY ROUND: one map of "how far on foot to the rider", shared by every foe.
 *
 * pathing.js knows slopes and looks 24 m at most; a stronghold is 70 m of wall
 * with a gate, so a garrison used to push against the inside of it while the
 * rider shot over the top. Here the ground round the rider is flooded once for
 * everybody, a few cells a frame, and a body only reads it.
 *
 * The flood runs only while somebody has asked in the last second. A body is
 * led only where the walk is clearly longer than the straight line: in the open
 * nothing changes. Nothing allocates after the constructor.
 */
import { CLIMB_MAX } from "./pathing.js";

const N = 64, CELL = 2, NN = N * N, HALF = (N / 2 - 0.5) * CELL;
/** Cells opened a frame, and the least time between two floods, s. */
const STEP = 160, AGAIN_S = 0.5, MOVED_M = 2;
/** A body this wide has to fit. */
const WIDE = 0.8;
/** Led when the walk is this much longer than the line; let go again below the second pair. */
const ON_K = 1.3, ON_M = 4, OFF_K = 1.15, OFF_M = 2;
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1];
const FAR = 1e9;
/** Looked along at this height, m: knee-high stones stop a body too. */
const LOW = 0.35;

export class WayRound {
    /** @param {{heightAt(x:number,z:number):number}} terrain @param {number} max */
    constructor(terrain, max) {
        this.terrain = terrain;
        this.x = 0; this.z = 0; this._S = null;
        this._a = { ox: 0, oz: 0, ok: false, d: new Float32Array(NN) };
        this._b = { ox: 0, oz: 0, ok: false, d: new Float32Array(NN) };
        this._h = new Float32Array(NN); this._open = new Int8Array(NN);     // 0 not looked at, 1 open, 2 stone
        this._shut = new Uint8Array(NN); this._q = new Float64Array(4);
        this._heap = new Int32Array(NN * 8); this._key = new Float32Array(NN * 8); this._n = 0;
        this._run = false; this._px = NaN; this._pz = NaN; this._wait = 0; this._want = 0;
        this.led = new Uint8Array(max);
        this.stats = { floods: 0, led: 0 };
    }

    clear() { this._run = false; this._a.ok = this._b.ok = false; this._px = NaN; this._n = 0; this.led.fill(0); }

    _push(c, k) {
        const H = this._heap, K = this._key;
        if (this._n >= H.length) return;
        let i = this._n++;
        while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; H[i] = H[p]; K[i] = K[p]; i = p; }
        H[i] = c; K[i] = k;
    }

    _pop() {
        const H = this._heap, K = this._key, top = H[0], c = H[--this._n], k = K[this._n], n = this._n;
        let i = 0;
        for (;;) {
            let m = 2 * i + 1;
            if (m >= n) break;
            if (m + 1 < n && K[m + 1] < K[m]) m++;
            if (K[m] >= k) break;
            H[i] = H[m]; K[i] = K[m]; i = m;
        }
        H[i] = c; K[i] = k;
        return top;
    }

    _clear(S, c, B) {
        if (this._open[c] === 0) {
            const x = B.ox + (c % N) * CELL, z = B.oz + ((c / N) | 0) * CELL, h = this.terrain.heightAt(x, z);
            const q = this._q; q[0] = x; q[1] = z; q[2] = h + 0.25; q[3] = WIDE;
            this._h[c] = h; this._open[c] = S.freeAt(q) ? 1 : 2;
        }
        return this._open[c] === 1;
    }

    /** Once a frame. @param {any} S solids @param {{x:number, z:number}} p the rider @param {number} dt > 0 */
    update(S, p, dt) {
        this._S = S;
        this._wait -= dt;
        if ((this._want -= dt) <= 0 && !this._run) { this._a.ok = false; return; }
        const B = this._b;
        if (!this._run) {
            const dx = p.x - this._px, dz = p.z - this._pz;
            if (this._wait > 0 || (dx * dx + dz * dz < MOVED_M * MOVED_M && this._wait > -2)) return;
            this._run = true; this._px = p.x; this._pz = p.z;
            B.ox = p.x - HALF - CELL * 0.5; B.oz = p.z - HALF - CELL * 0.5;       // the rider stands on a cell's middle
            B.d.fill(FAR); this._open.fill(0); this._shut.fill(0); this._n = 0;
            const c = (N / 2) * N + N / 2;
            this._clear(S, c, B); this._open[c] = 1;                              // on a wall or under one: from there all the same
            B.d[c] = 0; this._push(c, 0);
        }
        for (let q = 0; q < STEP && this._n > 0;) {
            const c = this._pop();
            if (this._shut[c] === 1) continue;
            this._shut[c] = 1; q++;
            const cx = c % N, cz = (c / N) | 0, d0 = B.d[c], h0 = this._h[c];
            for (let k = 0; k < 8; k++) {
                const x = cx + DX[k], z = cz + DZ[k];
                if (x < 0 || z < 0 || x >= N || z >= N) continue;
                const n = z * N + x;
                if (this._shut[n] === 1 || !this._clear(S, n, B)) continue;
                if (k > 3 && (!this._clear(S, cz * N + x, B) || !this._clear(S, z * N + cx, B))) continue;
                const l = k > 3 ? CELL * 1.41421 : CELL, up = (h0 - this._h[n]) / l;     // they come the other way
                const d = d0 + l * (up > CLIMB_MAX ? 7 : up > 0 ? 1 + 1.5 * up * up : 1);
                if (d < B.d[n]) { B.d[n] = d; this._push(n, d); }
            }
        }
        if (this._n > 0) return;
        this._run = false; this._wait = AGAIN_S; B.ok = true; this.stats.floods++;
        this._b = this._a; this._a = B;
    }

    /**
     * Must body `i` at (x, z), `dist` from the rider, go another way than straight?
     * Then `this.x`, `this.z` is the heading. @returns {boolean}
     */
    lead(i, x, z, dist) {
        this._want = 1;
        const A = this._a;
        if (!A.ok) return false;
        let c = this._cell(A, x, z);
        if (c < 0) { this.led[i] = 0; return false; }
        const D = A.d;
        // pressed against stone its own cell may be shut: any open neighbour will do
        if (D[c] >= FAR) { c = this._beside(A, c, x, z); if (D[c] >= FAR) { this.led[i] = 0; return false; } }
        const on = this.led[i] === 1;
        // let go only where the straight way is open: a corner still ahead turned them back and round again
        if (D[c] < dist * (on ? OFF_K : ON_K) + (on ? OFF_M : ON_M) && (!on || this._ahead(A, x, z))) { this.led[i] = 0; return false; }
        this.led[i] = 1; this.stats.led++;
        // two cells on, if the body fits the line there; else the next one, else the one it
        // stands by: round a corner the short way is through stone
        const c1 = this._down(A, c), c2 = this._down(A, c1);
        if (this._fits(A, c2, x, z)) c = c2; else if (this._fits(A, c1, x, z)) c = c1;
        let dx = A.ox + (c % N) * CELL - x, dz = A.oz + ((c / N) | 0) * CELL - z, l = Math.sqrt(dx * dx + dz * dz);
        if (l < 0.3) { dx = A.ox + (c1 % N) * CELL - x; dz = A.oz + ((c1 / N) | 0) * CELL - z; l = Math.sqrt(dx * dx + dz * dz); }
        if (l < 1e-3) return false;
        this.x = dx / l; this.z = dz / l;
        return true;
    }

    _cell(A, x, z) {
        const i = Math.round((x - A.ox) / CELL), j = Math.round((z - A.oz) / CELL);
        return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
    }

    /** Nothing in the way for the next 8 m straight at the rider? */
    _ahead(A, x, z) {
        const S = this._S;
        if (S === null) return true;
        const dx = A.ox + N / 2 * CELL - x, dz = A.oz + N / 2 * CELL - z, l = Math.sqrt(dx * dx + dz * dz);
        if (l < 1) return true;
        const k = Math.min(1, 8 / l), y = this.terrain.heightAt(x, z) + LOW;
        return S.ray(x, y, z, x + dx * k, y, z + dz * k) >= 1;
    }

    /** Is the line from (x, z) to a cell's middle free, a shoulder's width to either side? */
    _fits(A, c, x, z) {
        const S = this._S;
        if (S === null) return true;
        const dx = A.ox + (c % N) * CELL - x, dz = A.oz + ((c / N) | 0) * CELL - z, l = Math.sqrt(dx * dx + dz * dz);
        if (l < 1e-3) return true;
        const y = this.terrain.heightAt(x, z) + LOW, sx = -dz / l * 0.6, sz = dx / l * 0.6;
        return S.ray(x + sx, y, z + sz, x + sx + dx, y, z + sz + dz) >= 1 && S.ray(x - sx, y, z - sz, x - sx + dx, y, z - sz + dz) >= 1;
    }

    /** From a shut cell: the open neighbour nearest the rider that is on this side of the stone. */
    _beside(A, c, x, z) {
        const cx = c % N, cz = (c / N) | 0, D = A.d, S = this._S, y = S === null ? 0 : this.terrain.heightAt(x, z) + LOW;
        let b = c, bd = FAR;
        for (let k = 0; k < 8; k++) {
            const i = cx + DX[k], j = cz + DZ[k];
            if (i < 0 || j < 0 || i >= N || j >= N) continue;
            const n = j * N + i;
            if (D[n] < bd && (S === null || S.ray(x, y, z, A.ox + i * CELL, y, A.oz + j * CELL) >= 1)) { bd = D[n]; b = n; }
        }
        return b;
    }

    /** The neighbour nearest the rider. */
    _down(A, c) {
        const cx = c % N, cz = (c / N) | 0, D = A.d;
        let b = c, bd = D[c];
        for (let k = 0; k < 8; k++) {
            const x = cx + DX[k], z = cz + DZ[k];
            if (x < 0 || z < 0 || x >= N || z >= N) continue;
            const n = z * N + x;
            // not across a corner of stone
            if (k > 3 && D[c] < FAR && (D[cz * N + x] >= FAR || D[z * N + cx] >= FAR)) continue;
            if (D[n] < bd) { bd = D[n]; b = n; }
        }
        return b;
    }
}
