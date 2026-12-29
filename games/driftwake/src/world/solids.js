/**
 * SOLIDS [M10 PLACE]: the one answer to "is there stone here?".
 *
 * Everything that looks solid registers itself here, and everybody asks here:
 * the rider on foot and on the board, foes, bolts, enemy shots, the camera.
 *
 *   add({ x, z, r, y0, top, tag }) -> id             an upright drum
 *   box({ x, z, hx, hz, yaw, y0, top, tag }) -> id   an upright block; its own x axis is (cos yaw, sin yaw)
 *   remove(id)   removeTag(tag)   lift(id, dy)
 *   push(p, v, radius) -> boolean   p leaves whatever it is in; v loses what points into it
 *   ray(x0, y0, z0, x1, y1, z1) -> 0..1   how far the line gets (1 = all the way)
 *   free(x, z, y, radius) -> boolean      nothing solid there
 *   mover(c, rig, dt)               the rider's whole contact: sweep, slide, stop, turn, tops
 *
 * y0 and top are WORLD heights. A body whose feet are above `top` is over it, one
 * whose head is under `y0` is beneath it. `mat` (stone, ice, wood, metal, glass)
 * only picks the sound and the chips.
 *
 * A 16 m grid of linked lists; nothing allocates after the constructor except the
 * payload of a hard hit, which is rare.
 */
import { bus } from "../quests/events.js";

const MAX = 32768, NODES = 196608;
const HALF = 640, CELL = 16, N = Math.ceil(HALF * 2 / CELL);
/** Head height of a body. */
const TALL = 1.7;
export const RIDER_R = 0.42;
/** A step longer than this is a crossing or a respawn, not a ride. */
const JUMPED = 5;

export const MATS = ["stone", "ice", "wood", "metal", "glass"];

/** Pressed in one spot this long, s, before the way out is looked for; the hop over, s. */
const PIN_S = 1.0, HOP_S = 0.45;

export class Solids {
    constructor() {
        /** x, z, a, b, cos, sin, y0, top: a = r or hx, b = -1 for a drum or hz. */
        this.d = new Float64Array(MAX * 8);
        this.on = new Uint8Array(MAX);
        this.mat = new Uint8Array(MAX);
        /** 1 = stops the rider only (a boss breaks an arena's own stones by running into them). */
        this.own = new Uint8Array(MAX); this._mine = false;
        /** @type {string[]} */
        this.tag = new Array(MAX).fill("");
        this._seen = new Uint32Array(MAX); this._stamp = 0;
        this._head = new Int32Array(N * N).fill(-1);
        this._next = new Int32Array(NODES); this._who = new Int32Array(NODES);
        for (let i = 0; i < NODES; i++) this._next[i] = i + 1;
        this._next[NODES - 1] = -1; this._freeNode = 0;
        this._freeId = new Int32Array(MAX); for (let i = 0; i < MAX; i++) this._freeId[i] = MAX - 1 - i;
        this._freeN = MAX;
        this.n = 0;
        /** The last thing a push or a ray met. */
        this.nx = 0; this.nz = 0; this.id = -1; this.rayId = -1;
        /** The rider against stone this frame (quests/teachSystem.js reads landmarks.touching). */
        this.touching = false;
        this.stats = { full: 0, hits: 0, stops: 0, unstuck: 0, tops: 0 };
        this._q = { x: 0, y: 0, z: 0 }; this._w = { x: 0, z: 0 };
        this._last = new Float64Array(3).fill(NaN); this._quiet = 0; this._side = 1; this._press = 0;
        // stood in one pocket: where, how long; the hop out of it: from, to, time left
        this._pin = { x: 0, z: 0, t: 0 }; this._hop = { x: 0, z: 0, tx: 0, tz: 0, t: 0 };
        this._best = new Float64Array(3);
    }

    /* ------------------------------------------------------------ in and out */

    add(o) { const id = this._put(o.x, o.z, o.r, -1, 0, o.y0, o.top, o.tag, o.mat); if (id >= 0) this.own[id] = o.rider ? 1 : 0; return id; }

    box(o) { return this._put(o.x, o.z, o.hx, Math.max(0.01, o.hz), o.yaw || 0, o.y0, o.top, o.tag, o.mat); }

    _put(x, z, a, b, yaw, y0, top, tag, mat) {
        if (!(a > 0) || !Number.isFinite(x + z + yaw)) return -1;
        if (this._freeN === 0) { if (!this.stats.full++) console.error("solids.js: full"); return -1; }
        const id = this._freeId[--this._freeN], o = id * 8, d = this.d;
        d[o] = x; d[o + 1] = z; d[o + 2] = a; d[o + 3] = b; d[o + 4] = Math.cos(yaw); d[o + 5] = Math.sin(yaw);
        d[o + 6] = y0 === undefined ? -1e6 : y0; d[o + 7] = top === undefined ? 1e6 : top;
        this.on[id] = 1; this.own[id] = 0; this.tag[id] = tag || ""; this.mat[id] = Math.max(0, MATS.indexOf(mat || "stone"));
        this.n++;
        this._link(id, true);
        return id;
    }

    remove(id) {
        if (id === undefined || id < 0 || !this.on[id]) return;
        this._link(id, false);
        this.on[id] = 0; this.tag[id] = "";
        this._freeId[this._freeN++] = id;
        this.n--;
    }

    /** Everything under one name goes. */
    removeTag(tag) { for (let i = 0; i < MAX; i++) if (this.on[i] && this.tag[i] === tag) this.remove(i); }

    lift(id, dy) { if (id >= 0 && this.on[id]) { this.d[id * 8 + 6] += dy; this.d[id * 8 + 7] += dy; } }

    _link(id, put) {
        const o = id * 8, d = this.d, b = d[o + 3], c = Math.abs(d[o + 4]), s = Math.abs(d[o + 5]);
        const ex = b < 0 ? d[o + 2] : d[o + 2] * c + b * s, ez = b < 0 ? d[o + 2] : d[o + 2] * s + b * c;
        const i0 = cell(d[o] - ex), i1 = cell(d[o] + ex), j0 = cell(d[o + 1] - ez), j1 = cell(d[o + 1] + ez);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            const h = j * N + i;
            if (put) {
                const q = this._freeNode;
                if (q < 0) { console.error("solids.js: out of cells"); return; }
                this._freeNode = this._next[q];
                this._who[q] = id; this._next[q] = this._head[h]; this._head[h] = q;
            } else {
                let q = this._head[h], prev = -1;
                while (q >= 0 && this._who[q] !== id) { prev = q; q = this._next[q]; }
                if (q < 0) continue;
                if (prev < 0) this._head[h] = this._next[q]; else this._next[prev] = this._next[q];
                this._next[q] = this._freeNode; this._freeNode = q;
            }
        }
    }

    /* ------------------------------------------------------------- questions */

    /** Deepest thing a body at (x, y, z) is in; its way out in nx, nz. @returns {number} metres in, 0 = clear */
    _deepest(x, y, z, r) {
        const d = this.d, st = ++this._stamp;
        const i0 = cell(x - r), i1 = cell(x + r), j0 = cell(z - r), j1 = cell(z + r);
        let deep = 0;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (let q = this._head[j * N + i]; q >= 0; q = this._next[q]) {
            const id = this._who[q], o = id * 8;
            if (this._seen[id] === st) continue;
            this._seen[id] = st;
            if (this.own[id] === 1 && !this._mine) continue;
            if (y >= d[o + 7] - 0.02 || y + TALL <= d[o + 6]) continue;
            const dx = x - d[o], dz = z - d[o + 1], b = d[o + 3];
            if (b < 0) {
                const R = d[o + 2] + r, l2 = dx * dx + dz * dz;
                if (l2 >= R * R) continue;
                const l = Math.sqrt(l2), pen = R - l;
                if (pen <= deep) continue;
                deep = pen; this.id = id;
                if (l > 1e-6) { this.nx = dx / l; this.nz = dz / l; } else { this.nx = 1; this.nz = 0; }
            } else {
                const c = d[o + 4], s = d[o + 5], a = d[o + 2], lx = dx * c + dz * s, lz = dz * c - dx * s;
                const ox = Math.abs(lx) - a, oz = Math.abs(lz) - b;
                if (ox >= r || oz >= r) continue;
                let nx = 0, nz = 0, pen = 0;
                if (ox > 0 && oz > 0) {
                    const l2 = ox * ox + oz * oz;
                    if (l2 >= r * r) continue;
                    const l = Math.sqrt(l2) || 1e-9;
                    pen = r - l; nx = ox / l * (lx < 0 ? -1 : 1); nz = oz / l * (lz < 0 ? -1 : 1);
                } else if (ox > oz) { pen = r - ox; nx = lx < 0 ? -1 : 1; } else { pen = r - oz; nz = lz < 0 ? -1 : 1; }
                if (pen <= deep) continue;
                deep = pen; this.id = id; this.nx = nx * c - nz * s; this.nz = nx * s + nz * c;
            }
        }
        return deep;
    }

    free(x, z, y, radius) { return this._deepest(x, y, z, radius) <= 1e-4; }
    /** The same for whoever asks a few thousand times: x, z, y, radius stand in `q` (Float64Array), so nothing is boxed. */
    freeAt(q) {
        const d = this.d, x = q[0], z = q[1], y = q[2], r = q[3];
        const i0 = cell(x - r), i1 = cell(x + r), j0 = cell(z - r), j1 = cell(z + r);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (let n = this._head[j * N + i]; n >= 0; n = this._next[n]) {
            const id = this._who[n], o = id * 8;
            if (this.own[id] === 1 || y >= d[o + 7] - 0.02 || y + TALL <= d[o + 6]) continue;
            const dx = x - d[o], dz = z - d[o + 1], b = d[o + 3];
            if (b < 0) { const R = d[o + 2] + r; if (dx * dx + dz * dz < R * R) return false; continue; }
            const c = d[o + 4], s = d[o + 5], ox = Math.abs(dx * c + dz * s) - d[o + 2], oz = Math.abs(dz * c - dx * s) - b;
            if (ox >= r || oz >= r || (ox > 0 && oz > 0 && ox * ox + oz * oz >= r * r)) continue;
            return false;
        }
        return true;
    }

    /**
     * Move a body out of whatever it has entered.
     * @param {{x:number, y?:number, z:number}} p @param {{x:number, z:number}|null} v @param {number} radius
     * @returns {boolean} touched
     */
    push(p, v, radius) {
        const y = p.y === undefined ? 0 : p.y;
        let hit = false, k = 0;
        this._stuck = false;
        for (; k < 10; k++) {
            const deep = this._deepest(p.x, y, p.z, radius);
            if (deep <= 1e-4) break;
            hit = true;
            p.x += this.nx * (deep + 1e-3); p.z += this.nz * (deep + 1e-3);
            if (v) {
                const vn = v.x * this.nx + v.z * this.nz;
                if (vn < 0) { v.x -= this.nx * vn; v.z -= this.nz * vn; }
            }
        }
        this._stuck = k === 10 && this._deepest(p.x, y, p.z, radius) > 1e-3;
        return hit;
    }

    /** How far a straight line gets before stone, 0..1. A start inside is 0. */
    ray(x0, y0, z0, x1, y1, z1) {
        const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, st = ++this._stamp;
        let best = 1, i = cell(x0), j = cell(z0);
        this.rayId = -1;
        const ei = cell(x1), ej = cell(z1), si = dx > 0 ? 1 : -1, sj = dz > 0 ? 1 : -1;
        const tx = dx !== 0 ? CELL / Math.abs(dx) : Infinity, tz = dz !== 0 ? CELL / Math.abs(dz) : Infinity;
        let nx = dx !== 0 ? ((i + (si > 0 ? 1 : 0)) * CELL - HALF - x0) / dx : Infinity;
        let nz = dz !== 0 ? ((j + (sj > 0 ? 1 : 0)) * CELL - HALF - z0) / dz : Infinity;
        for (let guard = 0; guard < 2 * N; guard++) {
            for (let q = this._head[j * N + i]; q >= 0; q = this._next[q]) {
                const id = this._who[q];
                if (this._seen[id] === st) continue;
                this._seen[id] = st;
                if (this.own[id] === 1) continue;
                const t = this._cross(id * 8, x0, y0, z0, dx, dy, dz, best);
                if (t < best) { best = t; this.rayId = id; }
            }
            if ((i === ei && j === ej) || Math.min(nx, nz) > best) break;
            if (nx < nz) { i += si; nx += tx; } else { j += sj; nz += tz; }
            if (i < 0 || j < 0 || i >= N || j >= N) break;
        }
        return best;
    }

    /** Where the line enters one solid (interval against interval), or 1. */
    _cross(o, x0, y0, z0, dx, dy, dz, best) {
        const d = this.d, px = x0 - d[o], pz = z0 - d[o + 1], b = d[o + 3];
        let a = 0, e = best;
        // the height it stands in
        if (Math.abs(dy) < 1e-9) { if (y0 >= d[o + 7] || y0 <= d[o + 6]) return 1; } else {
            const u = (d[o + 6] - y0) / dy, w = (d[o + 7] - y0) / dy;
            a = Math.max(a, Math.min(u, w)); e = Math.min(e, Math.max(u, w));
            if (a > e) return 1;
        }
        if (b < 0) {
            const A = dx * dx + dz * dz, B = px * dx + pz * dz, C = px * px + pz * pz - d[o + 2] * d[o + 2];
            if (A < 1e-12) return C < 0 ? a : 1;
            const h = B * B - A * C;
            if (h <= 0) return 1;
            const s = Math.sqrt(h);
            a = Math.max(a, (-B - s) / A); e = Math.min(e, (-B + s) / A);
            return a <= e ? a : 1;
        }
        const c = d[o + 4], s = d[o + 5];
        for (let k = 0; k < 2; k++) {
            const p = k ? pz * c - px * s : px * c + pz * s, v = k ? dz * c - dx * s : dx * c + dz * s, h = k ? b : d[o + 2];
            if (Math.abs(v) < 1e-9) { if (p >= h || p <= -h) return 1; continue; }
            const u = (-h - p) / v, w = (h - p) / v;
            a = Math.max(a, Math.min(u, w)); e = Math.min(e, Math.max(u, w));
            if (a > e) return 1;
        }
        return a;
    }

    /** The highest top at or under height y at a point, or -Infinity; its id in `id`. */
    topUnder(x, z, y) {
        const d = this.d; let best = -Infinity;
        for (let q = this._head[cell(z) * N + cell(x)]; q >= 0; q = this._next[q]) {
            const o = this._who[q] * 8, dx = x - d[o], dz = z - d[o + 1], b = d[o + 3], t = d[o + 7];
            if (t > y || t <= best) continue;
            const inside = b < 0 ? dx * dx + dz * dz < d[o + 2] * d[o + 2]
                : Math.abs(dx * d[o + 4] + dz * d[o + 5]) < d[o + 2] && Math.abs(dz * d[o + 4] - dx * d[o + 5]) < b;
            if (inside) { best = t; this.id = this._who[q]; }
        }
        return best;
    }

    /** Put a body that woke up inside something on the nearest clear ground. */
    unstick(p, radius) {
        if (this.free(p.x, p.z, p.y, radius)) return false;
        for (let r = 0.5; r < 40; r += 0.5) for (let k = 0; k < 16; k++) {
            const a = k / 16 * Math.PI * 2 + r, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
            if (this.free(x, z, p.y, radius)) { p.x = x; p.z = z; this.stats.unstuck++; return true; }
        }
        return false;
    }

    /* ------------------------------------------------------------- the rider */

    /**
     * After the controller has moved the rider: walk the step it took, stop at stone,
     * slide along it, turn the board and the view off it, slip off tops.
     * @param {any} c controller @param {any} rig @param {number} dt
     */
    mover(c, rig, dt) {
        if (!(dt > 0)) return;
        this._mine = true; this._move(c, rig, dt); this._mine = false;
    }

    _move(c, rig, dt) {
        const p = c.position, L = this._last, q = this._q, w = this._w, R = RIDER_R;
        if (this._quiet > 0) this._quiet -= dt;
        this.touching = false;
        if (this._hop.t > 0) { this._hopOn(c, dt); return; }
        const dx = p.x - L[0], dz = p.z - L[2], len = Math.sqrt(dx * dx + dz * dz);
        if (!(len < JUMPED)) {                  // first frame, a crossing, a respawn
            this.unstick(p, R);
            L[0] = p.x; L[1] = p.y; L[2] = p.z;
            return;
        }
        const n = Math.max(1, Math.ceil(len / (R * 0.5)));
        // something may have risen round a rider who stood still
        q.x = L[0]; q.y = L[1]; q.z = L[2];
        const woke = !this.free(q.x, q.z, p.y, R) && !this.free(q.x, q.z, L[1], R) && this.unstick(q, R);
        w.x = dx / n; w.z = dz / n;
        let hit = false, hx = 0, hz = 0, id = -1;
        const y0 = L[1], T = c.airborne ? null : c.terrain;
        // on the ground his height follows wherever stone sends him
        const off = T ? Math.max(0, Math.min(0.3, p.y - T.heightAt(p.x, p.z))) : 0;
        for (let i = 1; i <= n; i++) {
            const gx = q.x, gz = q.z;
            q.x += w.x; q.z += w.z;
            q.y = T ? T.heightAt(q.x, q.z) + off : y0 + (p.y - y0) * i / n;
            // over the top and coming down on it: that is a landing, not a wall
            if (this._top(c, q, y0, dt)) continue;
            if (!this.push(q, w, R)) continue;
            hit = true; hx = this.nx; hz = this.nz; id = this.id;
            let stuck = this._stuck;
            if (T && !stuck) {
                // pushed up a slope his head may meet what hung over it
                stuck = true;
                for (let k = 0; k < 3 && stuck; k++) { q.y = T.heightAt(q.x, q.z) + off; stuck = this.push(q, w, R); }
            }
            // wedged: back to the last clear spot, which there always is
            if (stuck) { q.x = gx; q.z = gz; w.x = w.z = 0; }
        }
        if (hit || woke) {
            p.x = q.x; p.z = q.z;
            const g = c.terrain ? c.terrain.heightAt(p.x, p.z) : p.y;
            if (!c.airborne) { p.y = g + off; c.groundY = g; } else if (c.airHeight !== undefined) { c.airHeight = Math.max(0, p.y - g); c.groundY = g; }
            if (hit) { this._react(c, rig, dt, hx, hz, id); if (T) this._pinned(q, T, dt); }
        } else this._press = Math.max(0, this._press - dt * 2);
        L[0] = p.x; L[1] = p.y; L[2] = p.z;
    }

    /** A rider pressed into a pocket of stones with no way on is set over the lowest edge of it. */
    _pinned(q, T, dt) {
        const P = this._pin, H = this._hop;
        if (Math.abs(q.x - P.x) + Math.abs(q.z - P.z) > 1.2) { P.x = q.x; P.z = q.z; P.t = 0; return; }
        P.t += dt;
        if (P.t < PIN_S) return;
        P.t = 0;
        if (this._way(q.x, q.z, T)) return;
        for (let r = 1; r < 9; r += 0.5) for (let k = 0; k < 16; k++) {
            const a = k / 16 * Math.PI * 2 + r, x = q.x + Math.cos(a) * r, z = q.z + Math.sin(a) * r;
            if (!this.free(x, z, T.heightAt(x, z), RIDER_R + 0.1) || !this._way(x, z, T)) continue;
            H.x = q.x; H.z = q.z; H.tx = x; H.tz = z; H.t = HOP_S; this.stats.unstuck++;
            return;
        }
    }

    /** Is there a straight way of 3 m out of here, any way round? */
    _way(x, z, T) {
        for (let k = 0; k < 16; k++) {
            const a = k / 16 * Math.PI * 2, ux = Math.cos(a), uz = Math.sin(a);
            let d = 0.2;
            for (; d <= 3; d += 0.2) { const px = x + ux * d, pz = z + uz * d; if (!this.free(px, pz, T.heightAt(px, pz), RIDER_R)) break; }
            if (d > 3) return true;
        }
        return false;
    }

    _hopOn(c, dt) {
        const H = this._hop, p = c.position, L = this._last;
        H.t = Math.max(0, H.t - dt);
        const t = 1 - H.t / HOP_S;
        p.x = H.x + (H.tx - H.x) * t; p.z = H.z + (H.tz - H.z) * t;
        const g = c.terrain.heightAt(p.x, p.z);
        c.groundY = g; p.y = g + (H.t > 0 ? 6 * t * (1 - t) : 0);
        c.velocity.x = (H.tx - H.x) / HOP_S * 0.5; c.velocity.z = (H.tz - H.z) / HOP_S * 0.5;
        L[0] = p.x; L[1] = p.y; L[2] = p.z;
    }

    /** Feet on a top: hold them there and let them slip off the nearest side. */
    _top(c, q, y0, dt) {
        if (!c.airborne || !(c.vertVel <= 0.5)) return false;
        const t = this.topUnder(q.x, q.z, Math.max(y0, q.y) + 0.05);
        if (!(q.y < t) || t === -Infinity) return false;
        const id = this.id, p = c.position, v = c.velocity;
        this._deepest(q.x, t - 0.1, q.z, 0.01);
        const g = c.terrain.heightAt(q.x, q.z);
        q.y = t; p.y = t; c.airHeight = t - g; c.vertVel = 0; c._lipT = 0.12;   // he may jump off it
        const out = v.x * this.nx + v.z * this.nz, want = 4.5;
        if (out < want) { v.x += this.nx * Math.min(want - out, 30 * dt); v.z += this.nz * Math.min(want - out, 30 * dt); }
        this.stats.tops++;
        this._say(c, 3, id, this.nx, this.nz, true);
        return true;
    }

    /** Stone answers: a thud and a stop head on, a glance and a turn at an angle. */
    _react(c, rig, dt, nx, nz, id) {
        const v = c.velocity, into = -(v.x * nx + v.z * nz), sp = Math.sqrt(v.x * v.x + v.z * v.z);
        this.touching = true;
        if (into <= 0) return;
        const square = into / Math.max(sp, 1e-3), hard = into > 3.2;
        v.x += nx * into; v.z += nz * into;
        if (hard) {
            const stop = square > 0.8;
            // a square hit keeps nothing; a glance keeps most of what ran along the stone
            const keep = stop ? 0.25 : 1 - 0.35 * square;
            v.x = v.x * keep + nx * into * (stop ? 0.22 : 0.10); v.z = v.z * keep + nz * into * (stop ? 0.22 : 0.10);
            this.stats.hits++; if (stop) this.stats.stops++;
            if (rig && rig.addTrauma) rig.addTrauma(Math.min(0.55, into * 0.045));
            this._say(c, into, id, nx, nz, false);
        }
        if (!(c.surf > 0.5)) return;
        // the nose comes round along the stone, and the view with it, so no wall holds a ride
        const fx = Math.sin(c.facing), fz = -Math.cos(c.facing), in2 = -(fx * nx + fz * nz);
        if (in2 <= 0.02) return;
        const s = fx * nz - fz * nx;           // which way round is shorter
        if (this._press <= 0 || Math.abs(s) > 0.25) this._side = s >= 0 ? 1 : -1;
        this._press = Math.min(1, this._press + dt * 3);
        const turn = this._side * Math.min((2.4 + 2.2 * in2) * dt, Math.asin(Math.min(1, in2)) + 0.02);
        c.facing += turn;
        if (rig && c.lockYaw === null) rig.yaw += turn;
    }

    _say(c, speed, id, nx, nz, top) {
        if (this._quiet > 0) return;
        this._quiet = 0.28;
        bus.emit("solid:hit", { speed, top, x: c.position.x - nx * RIDER_R, y: c.position.y + (top ? 0 : 0.7), z: c.position.z - nz * RIDER_R,
            nx, nz, tag: id >= 0 ? this.tag[id] : "", mat: id >= 0 ? MATS[this.mat[id]] : "stone", surf: c.surf > 0.5 });
    }

    /** Every solid now, for the tests and the map of walls. Allocates. */
    list() {
        const out = [], d = this.d;
        for (let i = 0; i < MAX; i++) if (this.on[i]) {
            const o = i * 8;
            out.push({ id: i, x: d[o], z: d[o + 1], r: d[o + 3] < 0 ? d[o + 2] : 0, hx: d[o + 2], hz: d[o + 3], yaw: Math.atan2(d[o + 5], d[o + 4]), y0: d[o + 6], top: d[o + 7], tag: this.tag[i], mat: MATS[this.mat[i]] });
        }
        return out;
    }
}

function cell(v) { const k = Math.floor((v + HALF) / CELL); return k < 0 ? 0 : k >= N ? N - 1 : k; }
