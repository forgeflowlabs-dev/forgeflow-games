/**
 * SOLID FORMS [M10 PLACE]: what a sculpted thing is made of IS what stops you.
 *
 * Hand-placed hulls used to stand for the stones, and whatever had none was air.
 * This reads the sculpture itself: every loft is cut into runs about a body high,
 * and each run gets the smaller of a drum and a turned block round its points.
 * So a lintel can be ridden under, a leaning rib is solid where it is, and nothing
 * that is drawn as stone lets anybody through.
 *
 * Soft on purpose: cloth, floating pieces, and bars thinner than a wrist (poles,
 * spears, lamp chains). They fly or bend instead (wondersField.js, forms.glsl.js).
 *
 * Record (REC numbers): kind 0 drum / 1 block, x, z, a (r or hx), b (hz), yaw, y0, y1, seat, mat + 8 x part (formMesh.js)
 */
export const REC = 10;

/** Thinner than this (m, half) is no obstacle. */
const THIN = 0.115;
/** A bar whose thickest place is thinner than this (m, radius) is a rod, a ring or a chain. */
const BAR = 0.16;
/** Lower than this over its foot is ridden over. */
const LOW = 0.5;
const RUN = 1.7;
/** How far inside the drawn skin the stone starts, metres at most. */
const SKIN = 0.10;
/** A ring wider than this from its middle is laid level by level when it lies along the ground. */
const WIDE = 1.5;

/** Lower than this over the lowest ground under it a form stops nobody: he steps over it. */
const FOOT = 0.25;

const _pts = [];

/** The rows of one piece, with more put between two that are far apart: a long leaning face is cut where it leans. */
function finer(P, first, nr, nc) {
    const out = [];
    for (let j = 0; j < nr; j++) {
        const a = (first + j * nc) * 3;
        if (j) {
            const b = a - nc * 3;
            let far = 0;
            for (let i = 0; i < nc; i++) far = Math.max(far, Math.abs(P[a + i * 3 + 1] - P[b + i * 3 + 1]));
            const n = Math.min(12, Math.ceil(far / 0.9));
            for (let q = 1; q < n; q++) for (let i = 0; i < nc * 3; i++) out.push(P[b + i] + (P[a + i] - P[b + i]) * q / n);
        }
        for (let i = 0; i < nc * 3; i++) out.push(P[a + i]);
    }
    return out;
}

/** Smallest drum or block round the points gathered in `_pts` (x, z pairs). */
/** Does its path run more along the ground than up? */
function lies(cx, cy, cz) {
    let far = 0, lo = Infinity, hi = -Infinity;
    for (let j = 0; j < cx.length; j++) { far = Math.max(far, Math.hypot(cx[j] - cx[0], cz[j] - cz[0])); lo = Math.min(lo, cy[j]); hi = Math.max(hi, cy[j]); }
    return far > 1.5 * (hi - lo);
}

/**
 * A wide thing lying along the ground, a breaking wave: each ring is its outline cut
 * across, so stone is laid level by level inside that outline and the hollow under
 * a curl stays open.
 */
function rings(out, pos, nr, nc, cx, cy, cz, seat, mat, k) {
    const X = [];
    for (let j = 0; j < nr; j++) {
        const a = Math.max(0, j - 1), b = Math.min(nr - 1, j + 1);
        let tx = cx[b] - cx[a], tz = cz[b] - cz[a]; const l = Math.hypot(tx, tz);
        if (l < 1e-3) continue;
        tx /= l; tz /= l;
        const nx = -tz, nz = tx;
        let top = -Infinity, low = Infinity;
        for (let i = 0; i < nc; i++) { const y = pos[(j * nc + i) * 3 + 1]; if (y > top) top = y; if (y < low) low = y; }
        if (top * k < LOW) continue;
        const from = Math.max(low, FOOT);
        const open = [];
        // thin levels where a rider is, thick ones high up
        for (let y0 = from, y1 = 0; y0 < top - 0.1; y0 = y1) {
            y1 = Math.min(top, y0 + Math.max(0.7 / k, (y0 - from) * 0.4)); const y = y0 + (y1 - y0) * 0.35;
            X.length = 0;
            for (let i = 0; i < nc; i++) {
                const p = (j * nc + i) * 3, q = (j * nc + (i + 1) % nc) * 3, u = pos[p + 1] - y, w = pos[q + 1] - y;
                if ((u > 0) === (w > 0)) continue;
                const t = u / (u - w), x = pos[p] + (pos[q] - pos[p]) * t - cx[j], z = pos[p + 2] + (pos[q + 2] - pos[p + 2]) * t - cz[j];
                X.push([x * nx + z * nz, x * tx + z * tz]);
            }
            X.sort((e, f) => e[0] - f[0]);
            for (let i = 0; i + 1 < X.length; i += 2) {
                const e = X[i], f = X[i + 1], hw = (f[0] - e[0]) / 2;
                if (hw * k < THIN) continue;
                // level on level of the same width is one stone
                const m = open.find((o) => o.y1 === y0 && Math.abs(o.a - e[0]) * k < 0.45 && Math.abs(o.b - f[0]) * k < 0.45);
                if (m) { m.y1 = y1; continue; }
                open.push({ a: e[0], b: f[0], s: (e[1] + f[1]) / 2, d: f[1] - e[1], y0, y1 });
            }
        }
        for (const o of open) {
            // along its own cut: the rings are not square to the path
            const u = (o.a + o.b) / 2, w = o.b - o.a, L = Math.hypot(w, o.d), hw = L / 2, ax = (nx * w + tx * o.d) / L, az = (nz * w + tz * o.d) / L;
            const thick = Math.max(0.3 / k, Math.abs(ax * tz - az * tx) * l / (b - a) / 2 + 0.05);
            out.push(1, cx[j] + nx * u + tx * o.s, cz[j] + nz * u + tz * o.s, hw - Math.min(hw * 0.035, SKIN), thick, Math.atan2(az, ax), o.y0, o.y1, seat, mat);
        }
    }
}

/** The piece in hand, all of it: noise lets an outline wander over more rows than one run has. */
const _grid = { pos: null, nc: 0, rows: 0 };

/**
 * A broad foot that fills neither a box nor a drum: strips along its real outline.
 * @returns {boolean} done
 */
function strips(out, y0, y1, seat, mat, k, a, bh, bx, bz, full) {
    const { pos, nc, rows } = _grid, lo = Math.max(y0, FOOT), c = Math.cos(a), s = Math.sin(a);
    const n = Math.max(3, Math.ceil(bh * 2 * k / 1.1)), hu = bh / n, W = [], all = [];
    for (let q = 0; q < n; q++) all.push([]);
    // near the feet and near the top of the run: what leans is in two places
    for (let lv = 0; lv < 2; lv++) {
        const y = lo + (y1 - lo) * (lv ? 0.8 : 0.2), seg = [];
        const cut = (A, B) => { const u = pos[A + 1] - y, w = pos[B + 1] - y; if ((u > 0) === (w > 0)) return; const t = u / (u - w), x = pos[A] + (pos[B] - pos[A]) * t - bx, z = pos[A + 2] + (pos[B + 2] - pos[A + 2]) * t - bz; seg.push(x * c + z * s, z * c - x * s); };
        for (let q = 0; q < rows; q++) for (let i = 0; i < nc; i++) {
            const A = (q * nc + i) * 3, B = (q * nc + (i + 1) % nc) * 3, C = A + nc * 3, D = B + nc * 3;
            cut(A, B); cut(B, C); cut(C, A); if (seg.length % 4) seg.length -= 2;
            cut(B, D); cut(D, C); cut(C, B); if (seg.length % 4) seg.length -= 2;
        }
        if (seg.length < 12) return false;
        for (let q = 0; q < n; q++) {
            const u = -bh + hu * (2 * q + 1) + 0.0137;
            W.length = 0;
            for (let i = 0; i < seg.length; i += 4) if ((seg[i] > u) !== (seg[i + 2] > u)) W.push(seg[i + 1] + (seg[i + 3] - seg[i + 1]) * (u - seg[i]) / (seg[i + 2] - seg[i]));
            if (W.length & 1) return false;            // not a closed outline: the wrap will do
            W.sort((p, q2) => p - q2);
            for (let i = 0; i < W.length; i += 2) all[q].push([W[i], W[i + 1]]);
        }
    }
    const got = []; let area = 0;
    for (let q = 0; q < n; q++) {
        const L = all[q].sort((p, q2) => p[0] - q2[0]);
        for (let i = 0; i < L.length; i++) {
            let to = L[i][1]; const from = L[i][0];
            while (i + 1 < L.length && L[i + 1][0] < to + 0.3) to = Math.max(to, L[++i][1]);
            const hw = (to - from) / 2;
            if (hw * k < THIN) continue;
            area += hw * 4 * hu; got.push(-bh + hu * (2 * q + 1), (from + to) / 2, hw);
        }
    }
    if (!got.length || area > full * 0.94) return false;
    for (let i = 0; i < got.length; i += 3) out.push(1, bx + got[i] * c - got[i + 1] * s, bz + got[i] * s + got[i + 1] * c, hu + 0.03, got[i + 2] - Math.min(got[i + 2] * 0.035, SKIN), a, y0, y1, seat, mat);
    return true;
}

function wrap(out, y0, y1, seat, mat, k) {
    const P = _pts, n = P.length;
    let mx = 0, mz = 0;
    for (let i = 0; i < n; i += 2) { mx += P[i]; mz += P[i + 1]; }
    mx /= n / 2; mz /= n / 2;
    let r = 0, best = Infinity, ba = 0, bx = 0, bz = 0, bh = 0, bw = 0;
    for (let q = 0; q < 12; q++) {
        const a = q / 12 * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let i = 0; i < n; i += 2) {
            const u = P[i] * c + P[i + 1] * s, w = P[i + 1] * c - P[i] * s;
            if (u < x0) x0 = u; if (u > x1) x1 = u; if (w < z0) z0 = w; if (w > z1) z1 = w;
        }
        const area = (x1 - x0) * (z1 - z0);
        if (area < best - 1e-9) { best = area; ba = a; bh = (x1 - x0) / 2; bw = (z1 - z0) / 2; const u = (x0 + x1) / 2, w = (z0 + z1) / 2; bx = u * c - w * s; bz = u * s + w * c; }
    }
    for (let i = 0; i < n; i += 2) r = Math.max(r, Math.hypot(P[i] - bx, P[i + 1] - bz));
    if (Math.min(bh, bw) * k < THIN && y1 - y0 > 0.05) return;
    if (y0 * k < 4 && Math.max(bh, bw) * k > 1.6 && Math.min(bh, bw) * k > 0.8 && strips(out, y0, y1, seat, mat, k, ba, bh, bx, bz, Math.PI * r * r < best * 1.12 ? Math.PI * r * r : best)) return;
    // noise leaves single points standing out: keep inside the skin, a body has its own width
    if (Math.PI * r * r < best * 1.12) out.push(0, bx, bz, Math.max(0.1, r - Math.min(r * 0.05, SKIN)), 0, 0, y0, y1, seat, mat);
    else out.push(1, bx, bz, Math.max(0.08, bh - Math.min(bh * 0.035, SKIN)), Math.max(0.08, bw - Math.min(bw * 0.035, SKIN)), ba, y0, y1, seat, mat);
}

/**
 * @param {any} S a Sculpt that holds one form (wet) @param {number} [k] the size it will be stood at
 * @returns {Float32Array} records in form space, heights over their seat
 */
export function solidsOf(S, k = 1) { const g = solidSteps(S, k); for (;;) { const q = g.next(); if (q.done) return q.value; } }

/** The same in steps of a few dozen pieces. */
export function* solidSteps(S, k = 1) {
    const out = [];
    let turn = 0;
    for (const [first, rows, nc, m, bob, seat, part] of S.pieces) {
        if (++turn % 24 === 0) yield 0;
        const mat = m + 8 * part;
        if (bob > 0.004) continue;
        const pos = finer(S.pos, first, rows, nc), nr = pos.length / 3 / nc, v0 = 0;
        const cx = [], cy = [], cz = []; let thick = 0;
        for (let j = 0; j < nr; j++) {
            let x = 0, y = 0, z = 0;
            for (let i = 0; i < nc; i++) { const o = (v0 + j * nc + i) * 3; x += pos[o]; y += pos[o + 1]; z += pos[o + 2]; }
            cx.push(x / nc); cy.push(y / nc); cz.push(z / nc);
            for (let i = 0; i < nc; i += 2) { const o = (v0 + j * nc + i) * 3; thick = Math.max(thick, Math.hypot(pos[o] - cx[j], pos[o + 1] - cy[j], pos[o + 2] - cz[j])); }
        }
        if (thick * k < BAR) continue;
        if (thick * k > WIDE && lies(cx, cy, cz)) {
            // its own rings, with more between two that stand far apart along the ground
            const own = [], x = [], y = [], z = [], mid = (j) => { let a = 0, b = 0, c = 0; for (let i = 0; i < nc; i++) { const o = (first + j * nc + i) * 3; a += S.pos[o]; b += S.pos[o + 1]; c += S.pos[o + 2]; } return [a / nc, b / nc, c / nc]; };
            let was = null;
            for (let j = 0; j < rows; j++) {
                const m = mid(j), n = was ? Math.min(5, Math.max(1, Math.ceil(Math.hypot(m[0] - was[0], m[2] - was[2]) * k / 1.3))) : 1;
                for (let q = was ? 1 : n; q <= n; q++) {
                    const t = q / n, e = (first + j * nc) * 3, f = was ? e - nc * 3 : e;
                    for (let i = 0; i < nc * 3; i++) own.push(S.pos[f + i] + (S.pos[e + i] - S.pos[f + i]) * t);
                    x.push(was ? was[0] + (m[0] - was[0]) * t : m[0]); y.push(was ? was[1] + (m[1] - was[1]) * t : m[1]); z.push(was ? was[2] + (m[2] - was[2]) * t : m[2]);
                }
                was = m;
            }
            rings(out, own, x.length, nc, x, y, z, seat, mat, k);
            continue;
        }
        let j = 0;
        while (j < nr - 1) {
            let y0 = Infinity, y1 = -Infinity, e = j, dx = 0, dy = 0, dz = 0, on = false;
            _pts.length = 0;
            for (; e < nr; e++) {
                let a = Infinity, b = -Infinity;
                for (let i = 0; i < nc; i++) { const y = pos[(v0 + e * nc + i) * 3 + 1]; if (y < a) a = y; if (y > b) b = y; }
                if (e > j + 1) {
                    // long enough upright, or the path has turned: a new run
                    const lo = Math.min(y0, a), hi = Math.max(y1, b), tall = Math.max(lo, -0.3);
                    if ((hi - tall) * k > RUN && Math.abs(cy[e] - cy[j]) * k > RUN * 0.5) break;
                    const ux = cx[e] - cx[e - 1], uy = cy[e] - cy[e - 1], uz = cz[e] - cz[e - 1], l = Math.hypot(ux, uy, uz);
                    if (l > 1e-3) {
                        if (on && (ux * dx + uy * dy + uz * dz) / l < 0.90) break;
                        if (!on) { dx = ux / l; dy = uy / l; dz = uz / l; on = true; }
                    }
                }
                y0 = Math.min(y0, a); y1 = Math.max(y1, b);
                for (let i = 0; i < nc; i++) {
                    const o = (e * nc + i) * 3, y = pos[o + 1];
                    if (y > FOOT) _pts.push(pos[o], pos[o + 2]);
                    // where this edge comes out of the ground
                    if (e > j) { const q = o - nc * 3, w = pos[q + 1]; if ((y > FOOT) !== (w > FOOT)) { const t = (FOOT - w) / (y - w); _pts.push(pos[q] + (pos[o] - pos[q]) * t, pos[q + 2] + (pos[o + 2] - pos[q + 2]) * t); } }
                }
            }
            if (_pts.length > 4 && y1 * k > LOW) { _grid.pos = pos; _grid.nc = nc; _grid.rows = nr - 1; wrap(out, y0, y1, seat, mat, k); }
            if (e >= nr) break;
            j = e - 1;          // runs share a row, so there is no gap between them
        }
    }
    return Float32Array.from(out);
}

/** What the four materials of a land sound like (solids.js MATS). */
export const SOUNDS = {
    cold: ["ice", "stone", "metal", "wood"],
    sand: ["stone", "stone", "metal", "wood"],
    ash: ["stone", "stone", "metal", "wood"],
};

/** A step, m. */
const STEP = 0.35;

/** Is it, taken over the ground it covers, lower than a step? */
function low(T, o, r, hx, hz, yaw) {
    if (o.top - T.heightAt(o.x, o.z) > 4) return false;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let sum = 0;
    for (let q = 0; q < 9; q++) {
        const u = (q % 3 - 1) * (r > 0 ? r * 0.7 : hx), w = ((q / 3 | 0) - 1) * (r > 0 ? r * 0.7 : hz);
        const h = o.top - T.heightAt(o.x + u * c - w * s, o.z + u * s + w * c);
        if (h > STEP * 2) return false;
        sum += h;
    }
    return sum < STEP * 9;
}

/**
 * Stand the records in the world.
 * @param {any} Z ctx.solids @param {Float32Array} R @param {number[]|((seat:number)=>number)} seatY world height of each seat
 * @param {any} [T] terrain: what ends less than a step over the ground stops nobody
 * @param {(id:number, x:number, z:number, r:number, y0:number, top:number)=>void} [each]
 */
export function standSolids(Z, R, x, z, yaw, k, seatY, tag, realm, T, each) {
    const c = Math.cos(yaw), s = Math.sin(yaw), M = SOUNDS[realm] || SOUNDS.cold;
    for (let i = 0; i < R.length; i += REC) {
        const lx = R[i + 1] * k, lz = R[i + 2] * k, sy = typeof seatY === "function" ? seatY(R[i + 8]) : seatY[R[i + 8]] || 0;
        const wx = x + lx * c - lz * s, wz = z + lx * s + lz * c, top = sy + R[i + 7] * k;
        // what starts at the ground starts under it: no body gets below a stone
        const y0 = R[i + 6] * k < 0.7 ? sy - 6 : sy + R[i + 6] * k;
        const o = { x: wx, z: wz, y0, top, tag, mat: M[R[i + 9] % 8] };
        if (T && low(T, o, R[i] < 0.5 ? R[i + 3] * k : -1, R[i + 3] * k, R[i + 4] * k, R[i + 5] + yaw)) continue;
        const id = R[i] < 0.5 ? Z.add(Object.assign(o, { r: R[i + 3] * k })) : Z.box(Object.assign(o, { hx: R[i + 3] * k, hz: R[i + 4] * k, yaw: R[i + 5] + yaw }));
        if (each) each(id, wx, wz, R, i, k, y0, top, yaw);
    }
}
