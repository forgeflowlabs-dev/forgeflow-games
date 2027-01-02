#!/usr/bin/env node
// GENESIS — bakes the common animals' bodies (lane nature, 2027-01-02): node _harness/bake-animals.mjs [--preview=DIR] [--only=cattle,horse]
// Every shape is our own: muscles and bones as round cones and ellipsoids blended into one skin (src/render/gen/sdfmesh.ts), simplified with
// meshoptimizer (MIT) to the near / middle / far triangle counts, each vertex bound to the animal rig and painted with its zones (belly, dark points,
// wool or face, shade). Writes src/render/life/animals.mesh, read by src/render/gen/animalmesh.ts. Units: 1 = the height at the withers; +z ahead, +x its left.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptSimplifier as MS } from 'meshoptimizer/simplifier';
import { meshSdf, sdRoundCone, smin } from '../src/render/gen/sdfmesh.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? '').slice(k.length + 3);
const only = arg('only') ? arg('only').split(',') : null;
await MS.ready;

const P = { hair: 3, dark: 4, white: 11, coat: 13, horn: 15 };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mirrorBone = (b) => (b >= 4 && b <= 11 ? (((b - 4) % 4) < 2 ? b + 2 : b) : b === 12 || b === 14 ? b + 1 : b);
const mirrorBird = (b) => (b === 2 || b === 3 ? b + 2 : b === 7 ? 8 : b);

// ── shapes: E(bone, centre, radii, pitch°, k), C(bone, a, b, ra, rb, k, flatten x) — off the middle they stand on both sides
function shape() {
  const prims = [];
  const E = (bone, c, r, deg = 0, k = 0.06) => { const p = (deg * Math.PI) / 180; prims.push({ bone, k, e: 1, c, r, co: Math.cos(p), si: Math.sin(p) }); };
  const C = (bone, a, b, ra, rb, k = 0.05, sx = 1) => prims.push({ bone, k, e: 0, a: [a[0] / sx, a[1], a[2]], b: [b[0] / sx, b[1], b[2]], ra, rb, sx });
  const d1 = (q, x, y, z) => {
    if (!q.e) return sdRoundCone(x / q.sx, y, z, q.a, q.b, q.ra, q.rb) * Math.min(1, q.sx);
    const px = x - q.c[0], ey = y - q.c[1], ez = z - q.c[2];
    const py = ey * q.co - ez * q.si, pz = ey * q.si + ez * q.co;
    const ax = px / q.r[0], ay = py / q.r[1], az = pz / q.r[2];
    const k0 = Math.hypot(ax, ay, az), k1 = Math.hypot(ax / q.r[0], ay / q.r[1], az / q.r[2]);
    return k1 < 1e-9 ? -Math.min(...q.r) : (k0 * (k0 - 1)) / k1;
  };
  const f = (x, y, z) => { const X = Math.abs(x); let d = 1e3; for (const q of prims) d = smin(d, d1(q, X, y, z), q.k); return d; };
  const bones = (x, y, z, parents, wide) => {
    const X = Math.abs(x), D = new Map();
    for (const q of prims) { const d = d1(q, X, y, z); if (!D.has(q.bone) || d < D.get(q.bone)) D.set(q.bone, d); }
    const s = [...D].sort((a, b) => a[1] - b[1]);
    const a = s[0];
    const b = s.find((t) => t !== a && (parents[t[0]] === a[0] || parents[a[0]] === t[0]));
    if (!b) return [a[0], a[0], 1];
    const w = wide(a[0], b[0]);
    return [a[0], b[0], clamp(0.5 + 0.5 * clamp((b[1] - a[1]) / w))];
  };
  return { prims, E, C, f, bones };
}

// ── a mesh being put together
class Mesh {
  v = []; idx = [];
  add(p, n, b0, b1, w, part, o = {}) {
    const l = Math.hypot(...n) || 1;
    this.v.push({ p, n: [n[0] / l, n[1] / l, n[2] / l], b0, b1, w, part, belly: o.belly ?? 0, points: o.points ?? 0, z: o.z ?? 0, ao: o.ao ?? 1, req: o.req ?? 0 });
    return this.v.length - 1;
  }
  tri(a, b, c) {
    // (wound so that the side its normals point to is the front, whichever way the caller went round: a wrong one is culled, or lit from behind)
    const A = this.v[a], B = this.v[b], C = this.v[c], u = [0, 1, 2].map((k) => B.p[k] - A.p[k]), w = [0, 1, 2].map((k) => C.p[k] - A.p[k]);
    const g = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (g.reduce((t, x, k) => t + x * (A.n[k] + B.n[k] + C.n[k]), 0) < 0) this.idx.push(a, c, b); else this.idx.push(a, b, c);
  }
  /** a tube of elliptical rings along points; radii [across, other]; side: the "across" axis */
  tube(pts, rad, sides, bone, part, o = {}, cap0 = false, cap1 = true, side = [1, 0, 0]) {
    const rings = [], n = pts.length;
    const bf = typeof bone === 'function' ? bone : () => [bone, bone, 1];
    for (let i = 0; i < n; i++) {
      const q = pts[Math.min(n - 1, i + 1)], r = pts[Math.max(0, i - 1)];
      let a = [q[0] - r[0], q[1] - r[1], q[2] - r[2]]; const al = Math.hypot(...a) || 1; a = a.map((x) => x / al);
      const d = side[0] * a[0] + side[1] * a[1] + side[2] * a[2];
      let u = [side[0] - a[0] * d, side[1] - a[1] * d, side[2] - a[2] * d]; const ul = Math.hypot(...u) || 1; u = u.map((x) => x / ul);
      const w = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
      const [b0, b1, bw] = bf(i / (n - 1)); const ring = [];
      const oo = typeof o === 'function' ? o(i / (n - 1)) : o;
      for (let s = 0; s < sides; s++) {
        const t = (s / sides) * Math.PI * 2, c = Math.cos(t), e = Math.sin(t), [rx, rz] = rad[i];
        ring.push(this.add([0, 1, 2].map((k) => pts[i][k] + u[k] * c * rx + w[k] * e * rz), [0, 1, 2].map((k) => (u[k] * c) / Math.max(rx, 1e-3) + (w[k] * e) / Math.max(rz, 1e-3)), b0, b1, bw, part, oo));
      }
      rings.push(ring);
    }
    for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides, a = rings[i][s], b = rings[i][s1], c = rings[i + 1][s], d = rings[i + 1][s1];
      this.tri(a, b, d); this.tri(a, d, c);
    }
    const cap = (r, rev) => { for (let s = 1; s < sides - 1; s++) rev ? this.tri(r[0], r[s + 1], r[s]) : this.tri(r[0], r[s], r[s + 1]); };
    if (cap0) cap(rings[0], true);
    if (cap1) cap(rings[n - 1], false);
  }
  /** a small ball (eyes) */
  ball(c, r, nu, nv, bone, part, o = {}) {
    const ids = [];
    for (let j = 0; j <= nv; j++) { const ph = -Math.PI / 2 + (j / nv) * Math.PI, row = []; for (let i = 0; i < nu; i++) { const t = (i / nu) * 2 * Math.PI, n = [Math.cos(ph) * Math.cos(t), Math.sin(ph), Math.cos(ph) * Math.sin(t)]; row.push(j === 0 && i ? row[0] : j === nv && i ? row[0] : this.add(c.map((x, k) => x + n[k] * r[k]), n, bone, bone, 1, part, o)); } ids.push(row); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const i1 = (i + 1) % nu; if (j < nv - 1) this.tri(ids[j][i], ids[j + 1][i], ids[j + 1][i1]); if (j > 0) this.tri(ids[j][i], ids[j + 1][i1], ids[j][i1]); }
  }
  /** a one-sheet surface from a grid of points (wings, tails): drawn from both sides by the birds' material */
  sheet(rows, bone, part, o = {}) {
    const g = rows.map((r, j) => r.map((p, i) => {
      const a = rows[Math.min(rows.length - 1, j + 1)][i], b = rows[Math.max(0, j - 1)][i], c = r[Math.min(r.length - 1, i + 1)], d = r[Math.max(0, i - 1)];
      const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const oo = typeof o === 'function' ? o(j / (rows.length - 1), i / (r.length - 1)) : o;
      if ((oo.out ?? [0, 1, 0]).reduce((s, x, k) => s + x * n[k], 0) < 0) n = n.map((x) => -x);
      const bb = typeof bone === 'function' ? bone(j / (rows.length - 1)) : [bone, bone, 1];
      return this.add(p, n, ...bb, part, oo);
    }));
    for (let j = 0; j < g.length - 1; j++) for (let i = 0; i < g[j].length - 1; i++) { this.tri(g[j][i], g[j + 1][i], g[j + 1][i + 1]); this.tri(g[j][i], g[j + 1][i + 1], g[j][i + 1]); }
  }
  get tris() { return this.idx.length / 3; }
}

/** how far a joint's bend spreads over the skin, by the two bones it joins */
const WIDE = (a, b) => (Math.min(a, b) === 0 && Math.max(a, b) >= 4 ? 0.1 : Math.min(a, b) === 1 ? 0.08 : Math.min(a, b) === 0 ? 0.16 : 0.055);
/** the skin: the field polygonised, painted, and brought down to `budget` triangles */
function skin(m, S, spec, h, budget, opt = {}) {
  const r = meshSdf(S.f, spec.min, spec.max, h);
  const n = r.vertexCount, verts = [];
  const wide = spec.wide ?? WIDE;
  const mir = spec.bird ? mirrorBird : mirrorBone;
  const attr = new Float32Array(n * 7);
  for (let i = 0; i < n; i++) {
    const p = [r.pos[i * 3], r.pos[i * 3 + 1], r.pos[i * 3 + 2]], nn = [r.nrm[i * 3], r.nrm[i * 3 + 1], r.nrm[i * 3 + 2]];
    let [b0, b1, w] = S.bones(p[0], p[1], p[2], spec.parents, wide);
    const ao = clamp(0.42 + 0.58 * Math.min(clamp(S.f(p[0] + nn[0] * 0.05, p[1] + nn[1] * 0.05, p[2] + nn[2] * 0.05) / 0.05), clamp(S.f(p[0] + nn[0] * 0.18, p[1] + nn[1] * 0.18, p[2] + nn[2] * 0.18) / 0.18))) * (0.86 + 0.14 * clamp(nn[1] + 0.7));
    const z = { belly: 0, points: 0, z: 0, ...spec.zones(Math.abs(p[0]), p[1], p[2], nn, b0) };
    if (p[0] < 0) { b0 = mir(b0); b1 = mir(b1); }
    verts.push({ p, n: nn, b0, b1, w, ao, ...z });
    attr.set([nn[0], nn[1], nn[2], z.belly, z.points, z.z, ao], i * 7);
  }
  let idx = r.index;
  if (idx.length / 3 > budget) {
    const wg = opt.far ? [0.25, 0.25, 0.25, 0.1, 0.25, 0.2, 0.05] : [0.5, 0.5, 0.5, 0.25, 0.5, 0.4, 0.15];
    const [si] = MS.simplifyWithAttributes(idx, r.pos, 3, attr, 7, wg, null, budget * 3, 1, []);
    idx = si;
  }
  const map = new Map();
  for (const i of idx) { if (!map.has(i)) { const v = verts[i]; map.set(i, m.add(v.p, v.n, v.b0, v.b1, v.w, opt.part ?? P.coat, { ...v, req: opt.req ?? 0 })); } m.idx.push(map.get(i)); }
}

// ── parts that stand off the skin
/** a leaf-shaped ear: a thin cupped lens from `base` along `dir`; `open` is the way its hollow faces */
function ear(m, lod, base, dir, len, width, open, o = {}, bone = 2) {
  const dl = Math.hypot(...dir), d = dir.map((x) => x / dl);
  let s = [d[1] * open[2] - d[2] * open[1], d[2] * open[0] - d[0] * open[2], d[0] * open[1] - d[1] * open[0]]; const sl = Math.hypot(...s); s = s.map((x) => x / sl);
  const f = [s[1] * d[2] - s[2] * d[1], s[2] * d[0] - s[0] * d[2], s[0] * d[1] - s[1] * d[0]];
  const prof = lod === 0 ? [[0, 0.5], [0.3, 0.95], [0.62, 0.85], [0.88, 0.42], [1, 0.05]] : lod === 1 ? [[0, 0.55], [0.45, 1], [1, 0.06]] : [[0, 0.6], [0.5, 1], [1, 0.05]];
  const cols = lod === 0 ? 4 : 2;
  for (const sx of [1, -1]) for (const back of [0, 1]) {
    if (lod === 2 && back) continue;
    const g = prof.map(([t, w]) => { const row = []; for (let i = 0; i <= cols; i++) { const u = (i / cols) * 2 - 1, cup = (u * u - 0.55) * width * 0.34 * w - (back ? 0.006 : 0);
      const p = [0, 1, 2].map((k) => base[k] + d[k] * len * t + s[k] * u * width * 0.5 * w + f[k] * (cup + (o.droop ?? 0) * t * t));
      const nn = [0, 1, 2].map((k) => (back ? -1 : 1) * (f[k] - s[k] * u * 0.7));
      row.push(m.add([p[0] * sx, p[1], p[2]], [nn[0] * sx, nn[1], nn[2]], bone, bone, 1, P.coat, { ao: back ? 1 : 0.6, belly: back ? 0 : 0.7, points: o.points ?? 0, req: o.req ?? 0, z: o.z ?? 0 })); } return row; });
    for (let j = 0; j < g.length - 1; j++) for (let i = 0; i < cols; i++) { const q = [g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]]; // wound so that the side its normal points to is the front
      const A = m.v[q[0]], B = m.v[q[1]], D = m.v[q[3]];
      const u = B.p.map((x, k) => x - A.p[k]), v = D.p.map((x, k) => x - A.p[k]);
      const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const e = c[0] * A.n[0] + c[1] * A.n[1] + c[2] * A.n[2] > 0;
      e ? (m.tri(q[0], q[1], q[2]), m.tri(q[0], q[2], q[3])) : (m.tri(q[0], q[2], q[1]), m.tri(q[0], q[3], q[2])); }
  }
}
/** a pair of horns along points (given for the left side) */
function horns(m, lod, pts, r0, r1, o = {}, sides = 6) {
  const q = lod === 0 ? pts : lod === 1 ? pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1) : [pts[0], pts[pts.length >> 1], pts[pts.length - 1]];
  const s = lod === 0 ? sides : lod === 1 ? 4 : 3;
  for (const sx of [1, -1]) m.tube(q.map((p) => [p[0] * sx, p[1], p[2]]), q.map((_, i) => { const t = i / (q.length - 1), r = i === q.length - 1 ? 0.0015 : r0 + (r1 - r0) * Math.pow(t, 0.8); return [r, r]; }), s, 2, P.horn, (t) => ({ ...o, points: o.points ?? ss(0.6, 1, t) }), false, false);
}
/** hooves: cloven claws near, one wedge farther off */
function hooves(m, lod, feet, r, cloven, h = 0.055) {
  if (lod === 2) return;
  feet.forEach(([x, z], k) => { for (const sx of [1, -1]) {
    const bone = 12 + k * 2 + (sx < 0 ? 1 : 0);
    const claws = lod === 0 && cloven ? [-1, 1] : [0];
    for (const c of claws) {
      const w = c ? r * 0.5 : r * 0.9, cx = sx * x + c * r * 0.5, n = c ? 5 : 6, top = [], bot = [];
      for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2, a = Math.sin(t), b = Math.cos(t), pinch = 1 - 0.35 * Math.max(0, b);
        top.push(m.add([cx + a * w * 0.82 * pinch, h, z + b * r * 0.85 - 0.008], [a, 0.3, b], bone, bone, 1, P.horn, { points: 1 }));
        bot.push(m.add([cx + a * w * 1.05 * pinch, 0, z + 0.008 + b * r * 1.12], [a, 0.3, b], bone, bone, 1, P.horn, { points: 1, ao: 0.6 })); }
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; m.tri(bot[i], bot[j], top[j]); m.tri(bot[i], top[j], top[i]); }
      for (let i = 1; i < n - 1; i++) m.tri(top[0], top[i], top[i + 1]);
    }
  } });
}
/** eyes set into the head where the skin is, at a height and depth */
function eyes(m, lod, S, y, z, r, bone = 2) {
  if (lod > 0) return;
  let x = 0; for (let i = 0; i < 60; i++) { const d = S.f(x, y, z); if (d > -1e-4) break; x += Math.max(0.0008, -d * 0.8); }
  for (const sx of [1, -1]) m.ball([sx * (x - r * 0.45), y, z], [r, r * 0.92, r * 1.15], 6, 4, bone, P.dark);
}

/** how far out the skin is at a height and depth (0: none there) */
const surfX = (S, y, z) => { if (S.f(0, y, z) > 0) return 0; let x = 0; for (let i = 0; i < 60; i++) { const d = S.f(x, y, z); if (d > -1e-4) break; x += Math.max(0.0008, -d * 0.8); } return x; };
// ── limbs: joints given for the left side
function front(S, L) {
  const { x, sh, el, kn, fe, arm, k0, can, fet } = L; // sh/el/kn/fe: [y, z]; radii: arm, k0 (knee), can (cannon), fet
  const xe = L.xe ?? x * 0.98;
  S.C(4, [xe * 0.96, sh[0], sh[1]], [xe, el[0], el[1] - 0.01], arm * 1.5, arm * 1.18, 0.08, 0.72);
  S.C(4, [xe, el[0], el[1]], [x, kn[0] + 0.05, kn[1]], arm, k0 * 0.86, 0.05);
  S.E(5, [x, kn[0], kn[1] + 0.006], [k0, k0 * 1.35, k0 * 1.08], 0, 0.025);
  const mid = [x, (kn[0] * 0.5 + fe[0] * 0.5), (kn[1] + fe[1]) / 2 - 0.004];
  S.C(5, [x, kn[0] - 0.03, kn[1] - 0.004], mid, can * 1.12, can, 0.02); S.C(5, mid, [x, fe[0], fe[1]], can, can, 0.02);
  S.E(5, [x, fe[0], fe[1] - 0.006], [fet, fet * 1.05, fet * 1.1], 0, 0.02);
}
function hind(S, L) {
  const { x, hp, st, hk, fe, th, gas, k0, can, fet } = L; // hip, stifle, hock, fetlock [y, z]
  S.E(8, [x * 0.86, (hp[0] + st[0]) / 2 + 0.02, (hp[1] + st[1]) / 2 - 0.03], [th[0], th[1], th[2]], L.tilt ?? -18, 0.09);
  S.C(8, [x, st[0], st[1]], [x, hk[0] + 0.05, hk[1] + 0.03], gas, k0 * 0.85, 0.06, 0.8);
  S.C(8, [x, st[0] - 0.01, st[1] - 0.1], [x, hk[0] + 0.03, hk[1] - k0 * 0.5], gas * 0.8, k0 * 0.42, 0.06, 0.8); // the tendon to the point of the hock
  S.E(9, [x, hk[0], hk[1]], [k0 * 0.85, k0 * 1.5, k0 * 1.15], 0, 0.025);
  const mid = [x, (hk[0] + fe[0]) / 2, (hk[1] + fe[1]) / 2 - 0.006];
  S.C(9, [x, hk[0] - 0.03, hk[1]], mid, can * 1.15, can, 0.02); S.C(9, mid, [x, fe[0], fe[1]], can, can, 0.02);
  S.E(9, [x, fe[0], fe[1] - 0.006], [fet, fet * 1.05, fet * 1.1], 0, 0.02);
}
function pasterns(S, F, H, r, far) { for (const [b, L] of [[12, F], [14, H]]) S.C(b, [L.x, L.fe[0], L.fe[1]], [L.x, far ? 0.03 : 0.05, L.fe[1] + 0.035], r, r * (far ? 1.35 : 1.05), 0.02); }
const PAR = [-1, 0, 1, 0, 0, 4, 0, 6, 0, 8, 0, 10, 5, 7, 9, 11];
function rigOf(o, F, H) {
  const two = (x, p) => [[x, p[0], p[1]], [-x, p[0], p[1]]];
  const a = two(F.x * 0.95, F.pv ?? F.sh), b = two(F.x, F.kn), c = two(H.x * 0.95, H.pv ?? H.hp), d = two(H.x, H.hk), e = two(F.x, F.fe), g = two(H.x, H.fe);
  return [[0, o.body, 0], o.neck, o.head, o.tail, a[0], b[0], a[1], b[1], c[0], d[0], c[1], d[1], e[0], e[1], g[0], g[1]];
}
const legDark = (y, hi, lo) => 1 - ss(lo, hi, y);

// ───────────────────────────── the species ─────────────────────────────
const SPEC = {};

SPEC.cattle = (lod) => {
  const S = shape(), { E, C } = S;
  const F = { x: 0.135, sh: [0.68, 0.3], el: [0.53, 0.27], kn: [0.34, 0.285], fe: [0.115, 0.275], arm: 0.068, k0: 0.046, can: 0.03, fet: 0.038, pv: [0.74, 0.3] };
  const H = { x: 0.13, hp: [0.78, -0.4], st: [0.55, -0.29], hk: [0.4, -0.535], fe: [0.115, -0.49], th: [0.105, 0.225, 0.175], gas: 0.075, k0: 0.046, can: 0.032, fet: 0.039 };
  E(0, [0, 0.71, 0.12], [0.225, 0.265, 0.36]); E(0, [0, 0.655, -0.14], [0.245, 0.235, 0.33], 0, 0.1);
  C(0, [0, 0.885, 0.3], [0, 0.89, -0.42], 0.085, 0.08, 0.09); E(0, [0, 0.9, 0.27], [0.06, 0.095, 0.17], 0, 0.09);
  E(0, [0, 0.79, -0.42], [0.165, 0.165, 0.18], 0, 0.09); E(0, [0.155, 0.885, -0.3], [0.04, 0.035, 0.06], 0, 0.07); E(0, [0.075, 0.83, -0.575], [0.035, 0.04, 0.04], 0, 0.06);
  E(0, [0, 0.52, 0.4], [0.1, 0.13, 0.13], 0, 0.09); E(0, [0.11, 0.68, 0.33], [0.095, 0.22, 0.14], 8, 0.09);
  C(1, [0, 0.77, 0.42], [0, 0.9, 0.72], 0.185, 0.115, 0.1, 0.62); C(1, [0, 0.6, 0.45], [0, 0.77, 0.74], 0.075, 0.035, 0.08, 0.5);
  // the head: brow and poll broad, the face long and straight, the muzzle wide and square
  const hz = 0.79, hy = 0.935;
  E(2, [0, hy, hz], [0.088, 0.075, 0.085], -35, 0.06); C(2, [0, hy, hz + 0.02], [0, hy - 0.19, hz + 0.2], 0.083, 0.056, 0.05, 0.9);
  E(2, [0.03, hy - 0.09, hz + 0.02], [0.045, 0.095, 0.07], -40, 0.05); E(2, [0, hy - 0.215, hz + 0.215], [0.066, 0.052, 0.05], -40, 0.035); E(2, [0.058, hy + 0.0, hz + 0.045], [0.026, 0.022, 0.03], 0, 0.03);
  front(S, F); hind(S, H); pasterns(S, F, H, 0.03, lod === 2);
  const m = new Mesh();
  const spec = { min: [-0.36, -0.03, -0.72], max: [0.36, 1.12, 1.16], parents: PAR, zones: (x, y, z, n, b) => ({
    belly: clamp(ss(0.25, 0.85, -n[1]) * ss(0.66, 0.5, y) * (z < 0.7 ? 1 : 0) + (b === 2 ? 0.9 * ss(0.155, 0.2, z - hz) * ss(0.245, 0.215, z - hz) : 0)), // (the pale ring round the muzzle)
    points: clamp(legDark(y, 0.42, 0.22) + (b === 2 ? ss(0.215, 0.235, z - hz + (hy - y) * 0.12 - 0.02) : 0)), z: b === 2 ? ss(0.0, 0.06, n[1] + 0.5) * ss(0.085, 0.03, x) : 0 }) };
  // tail, ears, horns (bit 2 short, bit 4 long), udder (bit 8), eyes, hooves
  const td = lod === 0 ? 6 : lod === 1 ? 4 : 3;
  m.tube([[0, 0.89, -0.585], [0, 0.84, -0.64], [0, 0.62, -0.655], [0, 0.42, -0.645]], [[0.022, 0.026], [0.02, 0.02], [0.013, 0.013], [0.014, 0.014]], td, (t) => (t < 0.05 ? [3, 0, 0.5] : [3, 3, 1]), P.coat, {}, false, false);
  m.tube([[0, 0.44, -0.645], [0, 0.34, -0.648], [0, 0.22, -0.64]], [[0.014, 0.014], [0.034, 0.034], [0.006, 0.006]], td, 3, P.hair, { points: 1 }, false, false);
  ear(m, lod, [0.075, hy + 0.005, hz - 0.015], [1, 0.02, -0.12], 0.155, 0.085, [0, -0.25, 1], { droop: 0.01 });
  const hb = [0.05, hy + 0.06, hz - 0.01];
  horns(m, lod, [hb, [0.1, hb[1] + 0.015, hz], [0.145, hb[1] + 0.035, hz + 0.03], [0.165, hb[1] + 0.075, hz + 0.055], [0.16, hb[1] + 0.12, hz + 0.06]], 0.026, 0.006, { req: 2 });
  horns(m, lod, [hb, [0.13, hb[1] + 0.02, hz + 0.01], [0.215, hb[1] + 0.07, hz + 0.07], [0.245, hb[1] + 0.16, hz + 0.15], [0.19, hb[1] + 0.25, hz + 0.16]], 0.033, 0.007, { req: 4 });
  if (lod < 2) m.ball([0, 0.47, -0.3], [0.085, 0.075, 0.11], lod ? 5 : 7, lod ? 3 : 5, 0, P.white, { req: 8, ao: 0.75 });
  eyes(m, lod, S, hy - 0.025, hz + 0.065, 0.0135);
  hooves(m, lod, [[F.x, F.fe[1] + 0.03], [H.x, H.fe[1] + 0.03]], 0.05, true);
  return { m, S, spec, rig: { piv: rigOf({ body: 0.7, neck: [0, 0.74, 0.4], head: [0, 0.94, 0.74], tail: [0, 0.88, -0.59] }, F, H), muzzle: [0.72, 1.005], belly: 0.42, way: [1.1, 1.7, 2.5] } };
};

SPEC.horse = (lod) => {
  const S = shape(), { E, C } = S;
  const F = { x: 0.105, sh: [0.7, 0.28], el: [0.57, 0.24], kn: [0.335, 0.265], fe: [0.12, 0.25], arm: 0.055, k0: 0.036, can: 0.0215, fet: 0.028, pv: [0.76, 0.3] };
  const H = { x: 0.105, hp: [0.82, -0.36], st: [0.62, -0.25], hk: [0.39, -0.52], fe: [0.125, -0.475], th: [0.1, 0.22, 0.165], gas: 0.062, k0: 0.038, can: 0.0245, fet: 0.029 };
  E(0, [0, 0.745, 0.1], [0.165, 0.2, 0.34]); E(0, [0, 0.735, -0.13], [0.17, 0.175, 0.28], 0, 0.1);
  C(0, [0, 0.885, 0.2], [0, 0.885, -0.34], 0.075, 0.1, 0.09); E(0, [0, 0.935, 0.22], [0.045, 0.07, 0.15], -6, 0.09);
  E(0, [0, 0.83, -0.37], [0.145, 0.16, 0.19], 8, 0.09); E(0, [0.085, 0.86, -0.38], [0.08, 0.11, 0.15], 8, 0.08);
  E(0, [0, 0.67, 0.37], [0.125, 0.15, 0.13], 0, 0.09); E(0, [0.09, 0.73, 0.3], [0.08, 0.2, 0.12], 16, 0.09);
  C(1, [0, 0.82, 0.36], [0, 1.08, 0.57], 0.175, 0.115, 0.1, 0.52); C(1, [0, 1.08, 0.57], [0, 1.23, 0.67], 0.115, 0.083, 0.06, 0.6);
  const hz = 0.7, hy = 1.24;
  E(2, [0, hy, hz], [0.062, 0.07, 0.075], -40, 0.06); C(2, [0, hy - 0.01, hz + 0.02], [0, hy - 0.24, hz + 0.2], 0.064, 0.041, 0.04, 0.84);
  E(2, [0.026, hy - 0.085, hz + 0.01], [0.036, 0.075, 0.072], -45, 0.045); E(2, [0, hy - 0.265, hz + 0.222], [0.04, 0.045, 0.045], -40, 0.03); E(2, [0.045, hy - 0.025, hz + 0.045], [0.02, 0.02, 0.028], -40, 0.025);
  front(S, F); hind(S, H); pasterns(S, F, H, 0.0225, lod === 2);
  const m = new Mesh();
  const spec = { min: [-0.3, -0.03, -0.66], max: [0.3, 1.38, 1.02], parents: PAR, zones: (x, y, z, n, b) => ({
    belly: 0.6 * ss(0.3, 0.9, -n[1]) * ss(0.68, 0.58, y), points: clamp(legDark(y, 0.47, 0.3) + (b === 2 ? ss(0.17, 0.24, z - hz + (hy - y) * 0.1 - 0.02) * 0.9 : 0)),
    z: b === 2 ? ss(0.045, 0.012, x) * ss(-0.25, 0.1, n[1] + n[2] * 0.6) : 0 }) };
  // the mane lies over the right side of the neck; the forelock; a full tail
  const crest = [[0, 1.3, 0.69], [0, 1.25, 0.585], [0, 1.13, 0.47], [0, 1.02, 0.35], [0, 0.965, 0.25]];
  const rows = lod === 0 ? 5 : lod === 1 ? 3 : 2;
  const cr = (t) => { const k = t * (crest.length - 1), i = Math.min(crest.length - 2, Math.floor(k)), u = k - i; return [0, 1, 2].map((a) => crest[i][a] + (crest[i + 1][a] - crest[i][a]) * u); };
  const N = lod === 0 ? 9 : lod === 1 ? 5 : 3;
  for (const back of [0, 1]) {
    const g = []; for (let i = 0; i <= N; i++) { const t = i / N, c = cr(t), thick = 0.062 + 0.02 * t, hang = (0.2 - 0.12 * Math.abs(t - 0.45)) * (0.88 + 0.12 * Math.sin(i * 2.4)); const row = [];
      for (let j = 0; j <= rows; j++) { const u = j / rows; const py = c[1] + 0.03 - hang * u, pz = c[2] + 0.03 * u, x = back ? 0.018 + surfX(S, py, pz) * 0.9 * (j ? 0 : 1) - (j ? surfX(S, py, pz) : 0) : -(surfX(S, py, pz) + (j ? 0.016 : 0.004) - 0.008 * (u === 1 ? 1 : 0)); void thick;
        row.push(m.add([x, py + (back && !j ? -0.045 : 0), pz], back ? [1, 0.2, 0] : [-1 + 0.8 * (1 - u), 0.3 + 0.9 * (1 - u), 0], ...S.bones(x, py, pz, PAR, WIDE), P.hair, { ao: 1 - 0.25 * u, points: 1 })); } g.push(row); }
    for (let i = 0; i < N; i++) for (let j = 0; j < rows; j++) { const q = [g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]]; back ? (m.tri(q[0], q[1], q[2]), m.tri(q[0], q[2], q[3])) : (m.tri(q[0], q[2], q[1]), m.tri(q[0], q[3], q[2])); }
  }
  if (lod === 0) m.tube([[0, hy + 0.075, hz - 0.005], [0, hy + 0.035, hz + 0.085], [0, hy - 0.07, hz + 0.145]], [[0.03, 0.02], [0.03, 0.012], [0.006, 0.006]], 5, 2, P.hair, { points: 1 }, false, false);
  const td = lod === 0 ? 7 : lod === 1 ? 5 : 3;
  m.tube([[0, 0.92, -0.53], [0, 0.9, -0.6], [0, 0.76, -0.645], [0, 0.55, -0.645], [0, 0.34, -0.63], [0, 0.22, -0.62]], [[0.025, 0.025], [0.034, 0.034], [0.05, 0.045], [0.058, 0.05], [0.045, 0.038], [0.008, 0.008]], td, (t) => (t < 0.05 ? [3, 0, 0.5] : [3, 3, 1]), P.hair, { points: 1 }, false, false);
  ear(m, lod, [0.03, hy + 0.05, hz - 0.015], [0.18, 1, 0.12], 0.115, 0.05, [0.35, 0, 1]);
  eyes(m, lod, S, hy - 0.035, hz + 0.055, 0.0135);
  hooves(m, lod, [[F.x, F.fe[1] + 0.035], [H.x, H.fe[1] + 0.035]], 0.041, false, 0.06);
  return { m, S, spec, rig: { piv: rigOf({ body: 0.75, neck: [0, 0.8, 0.34], head: [0, 1.22, 0.65], tail: [0, 0.91, -0.54] }, F, H), muzzle: [0.96, 0.95], belly: 0.56, way: [1.12, 1.85, 3.1] } };
};

SPEC.sheep = (lod) => {
  const S = shape(), { E, C } = S;
  const F = { x: 0.115, sh: [0.66, 0.3], el: [0.5, 0.27], kn: [0.32, 0.285], fe: [0.1, 0.275], arm: 0.06, k0: 0.036, can: 0.0235, fet: 0.03, pv: [0.7, 0.3] };
  const H = { x: 0.115, hp: [0.74, -0.38], st: [0.52, -0.28], hk: [0.34, -0.47], fe: [0.1, -0.43], th: [0.11, 0.2, 0.16], gas: 0.06, k0: 0.036, can: 0.025, fet: 0.03 };
  // a fleece over the whole trunk and neck: lumpy locks
  const lump = (x, y, z) => 0.011 * (Math.sin(x * 31 + y * 9) * Math.sin(y * 29 + z * 7) * Math.sin(z * 27 + 1.3) + 0.6 * Math.sin(x * 47 + 2) * Math.sin(y * 53) * Math.sin(z * 49));
  E(0, [0, 0.7, 0.1], [0.255, 0.27, 0.36]); E(0, [0, 0.69, -0.16], [0.27, 0.265, 0.36], 0, 0.1); C(0, [0, 0.84, 0.24], [0, 0.85, -0.36], 0.14, 0.14, 0.1);
  E(0, [0, 0.78, -0.42], [0.19, 0.19, 0.17], 0, 0.1); E(0, [0, 0.64, 0.4], [0.16, 0.19, 0.14], 0, 0.1);
  C(1, [0, 0.82, 0.38], [0, 1.03, 0.58], 0.175, 0.115, 0.09, 0.78);
  const nf = S.prims.length;
  const hz = 0.66, hy = 1.07;
  E(2, [0, hy, hz], [0.072, 0.075, 0.08], -35, 0.05); C(2, [0, hy - 0.005, hz + 0.02], [0, hy - 0.155, hz + 0.19], 0.071, 0.041, 0.035, 0.86); E(2, [0.03, hy - 0.075, hz + 0.04], [0.036, 0.06, 0.07], -40, 0.04); E(2, [0, hy - 0.16, hz + 0.2], [0.042, 0.038, 0.04], -40, 0.03);
  E(2, [0.05, hy - 0.005, hz + 0.05], [0.02, 0.018, 0.025], 0, 0.02);
  front(S, F); hind(S, H); pasterns(S, F, H, 0.024, lod === 2);
  const f0 = S.f; const woolAt = (x, y, z) => ss(0.42, 0.5, y) * (1 - ss(hz - 0.03, hz + 0.02, z + (hy - y) * 0.25)); S.f = (x, y, z) => f0(x, y, z) + (lod < 2 ? lump(Math.abs(x), y, z) * woolAt(Math.abs(x), y, z) : 0);
  void nf;
  const m = new Mesh();
  const spec = { min: [-0.36, -0.03, -0.66], max: [0.36, 1.22, 0.98], parents: PAR, zones: (x, y, z, n, b) => ({ belly: 0, points: clamp((b === 2 ? ss(0.0, 0.05, z - hz + 0.02) : 0) + legDark(y, 0.42, 0.34)), z: b === 12 || b === 14 ? 0 : woolAt(x, y, z) }) };
  const td = lod === 0 ? 6 : lod === 1 ? 4 : 3;
  m.tube([[0, 0.86, -0.56], [0, 0.78, -0.62], [0, 0.6, -0.62], [0, 0.46, -0.605]], [[0.04, 0.04], [0.05, 0.04], [0.045, 0.036], [0.012, 0.012]], td, 3, P.coat, { z: 1 }, false, false);
  ear(m, lod, [0.06, hy + 0.015, hz - 0.01], [1, -0.12, -0.15], 0.125, 0.06, [0, -0.1, 1], { points: 1 });
  // (bit 2: a ram's or a horned ewe's curl)
  const cu = []; for (let i = 0; i < 9; i++) { const a = -0.4 + i * 0.62, r = 0.088 - i * 0.0025; cu.push([0.045 + i * 0.0125, hy + 0.0 + Math.cos(a) * r, hz - 0.055 - Math.sin(a) * r]); }
  horns(m, lod, cu, 0.034, 0.008, { req: 2, points: 0 });
  eyes(m, lod, S, hy - 0.015, hz + 0.055, 0.0125);
  hooves(m, lod, [[F.x, F.fe[1] + 0.03], [H.x, H.fe[1] + 0.03]], 0.037, true, 0.045);
  return { m, S, spec, rig: { piv: rigOf({ body: 0.7, neck: [0, 0.7, 0.38], head: [0, 1.06, 0.6], tail: [0, 0.85, -0.56] }, F, H), muzzle: [0.89, 0.88], belly: 0.43, way: [1.05, 1.7, 2.6] } };
};

SPEC.goat = (lod) => {
  const S = shape(), { E, C } = S;
  const F = { x: 0.1, sh: [0.68, 0.28], el: [0.53, 0.25], kn: [0.345, 0.265], fe: [0.105, 0.255], arm: 0.052, k0: 0.038, can: 0.0245, fet: 0.03, pv: [0.74, 0.28] };
  const H = { x: 0.1, hp: [0.78, -0.36], st: [0.57, -0.26], hk: [0.37, -0.475], fe: [0.105, -0.435], th: [0.085, 0.205, 0.14], gas: 0.055, k0: 0.036, can: 0.025, fet: 0.03 };
  E(0, [0, 0.72, 0.1], [0.17, 0.225, 0.32]); E(0, [0, 0.685, -0.13], [0.195, 0.215, 0.29], 0, 0.1); C(0, [0, 0.895, 0.22], [0, 0.89, -0.36], 0.06, 0.07, 0.08); E(0, [0, 0.92, 0.22], [0.045, 0.07, 0.13], 0, 0.08);
  E(0, [0, 0.81, -0.37], [0.13, 0.145, 0.16], 6, 0.09); E(0, [0.1, 0.875, -0.28], [0.03, 0.028, 0.05], 0, 0.06); E(0, [0, 0.6, 0.35], [0.095, 0.14, 0.11], 0, 0.09); E(0, [0.08, 0.7, 0.28], [0.065, 0.19, 0.1], 12, 0.08);
  C(1, [0, 0.8, 0.35], [0, 1.09, 0.56], 0.145, 0.085, 0.09, 0.6);
  const hz = 0.62, hy = 1.14;
  E(2, [0, hy, hz], [0.062, 0.065, 0.072], -35, 0.05); C(2, [0, hy - 0.005, hz + 0.02], [0, hy - 0.16, hz + 0.19], 0.062, 0.037, 0.035, 0.85); E(2, [0.026, hy - 0.07, hz + 0.03], [0.032, 0.055, 0.06], -40, 0.04); E(2, [0, hy - 0.168, hz + 0.2], [0.036, 0.034, 0.036], -40, 0.025); E(2, [0.045, hy - 0.005, hz + 0.045], [0.018, 0.018, 0.024], 0, 0.02);
  front(S, F); hind(S, H); pasterns(S, F, H, 0.024, lod === 2);
  const m = new Mesh();
  const spec = { min: [-0.3, -0.03, -0.6], max: [0.3, 1.28, 0.94], parents: PAR, zones: (x, y, z, n, b) => ({ belly: ss(0.3, 0.85, -n[1]) * ss(0.62, 0.52, y),
    points: clamp(legDark(y, 0.4, 0.28) + (b === 2 ? 0.8 * ss(0.17, 0.22, z - hz + (hy - y) * 0.1 - 0.02) : 0) + 0.9 * ss(0.03, 0.012, x) * ss(0.5, 0.8, n[1]) * (b < 2 ? 1 : 0)), z: b === 2 ? ss(0.02, 0.045, x) * ss(0.062, 0.045, x) * ss(0.04, 0.09, z - hz) : 0 }) };
  const td = lod === 0 ? 5 : 3;
  m.tube([[0, 0.9, -0.5], [0, 0.95, -0.555], [0, 0.98, -0.62], [0, 0.97, -0.665]], [[0.03, 0.02], [0.034, 0.02], [0.028, 0.016], [0.006, 0.006]], td, 3, P.hair, { points: 0.6 }, false, false);
  ear(m, lod, [0.053, hy + 0.025, hz - 0.01], [1, 0.1, -0.05], 0.135, 0.056, [0, -0.15, 1], { droop: -0.02 });
  const arc = (R, n, y0, sp, z0) => { const o = []; for (let i = 0; i <= n; i++) { const a = (i / n) * (R > 0.2 ? 2.0 : 1.5); o.push([0.026 + sp * (i / n), y0 + Math.sin(a) * R, z0 - (1 - Math.cos(a)) * R]); } return o; };
  horns(m, lod, arc(0.19, 6, hy + 0.05, 0.075, hz + 0.02), 0.021, 0.005, { req: 2 }, 5);
  horns(m, lod, arc(0.3, 8, hy + 0.05, 0.14, hz + 0.02), 0.031, 0.007, { req: 4 }, 5);
  if (lod < 2) m.tube([[0, hy - 0.16, hz + 0.15], [0, hy - 0.24, hz + 0.145], [0, hy - 0.3, hz + 0.135]], [[0.018, 0.022], [0.016, 0.018], [0.003, 0.003]], td, 2, P.hair, { req: 8, points: 0.5 }, false, false);
  eyes(m, lod, S, hy - 0.012, hz + 0.05, 0.0125);
  hooves(m, lod, [[F.x, F.fe[1] + 0.03], [H.x, H.fe[1] + 0.03]], 0.037, true, 0.045);
  return { m, S, spec, rig: { piv: rigOf({ body: 0.71, neck: [0, 0.73, 0.33], head: [0, 1.12, 0.57], tail: [0, 0.9, -0.5] }, F, H), muzzle: [0.95, 0.84], belly: 0.47, way: [1.08, 1.75, 2.7] } };
};

SPEC.deer = (lod) => {
  const S = shape(), { E, C } = S;
  const F = { x: 0.085, sh: [0.72, 0.27], el: [0.58, 0.24], kn: [0.36, 0.255], fe: [0.11, 0.245], arm: 0.046, k0: 0.029, can: 0.0175, fet: 0.023, pv: [0.78, 0.28] };
  const H = { x: 0.085, hp: [0.84, -0.36], st: [0.63, -0.25], hk: [0.42, -0.49], fe: [0.115, -0.435], th: [0.083, 0.205, 0.145], gas: 0.05, k0: 0.031, can: 0.0195, fet: 0.023 };
  E(0, [0, 0.77, 0.11], [0.145, 0.195, 0.31], -3); E(0, [0, 0.77, -0.13], [0.14, 0.165, 0.27], -4, 0.1); C(0, [0, 0.9, 0.2], [0, 0.905, -0.34], 0.06, 0.07, 0.08); E(0, [0, 0.925, 0.2], [0.045, 0.065, 0.13], 0, 0.08);
  E(0, [0, 0.85, -0.36], [0.115, 0.13, 0.15], 8, 0.09); E(0, [0, 0.69, 0.33], [0.085, 0.13, 0.11], 0, 0.08); E(0, [0.07, 0.76, 0.27], [0.06, 0.18, 0.1], 14, 0.08);
  C(1, [0, 0.84, 0.32], [0, 1.18, 0.53], 0.14, 0.068, 0.09, 0.6);
  const hz = 0.575, hy = 1.24;
  E(2, [0, hy, hz], [0.052, 0.055, 0.065], -25, 0.05); C(2, [0, hy - 0.005, hz + 0.02], [0, hy - 0.12, hz + 0.2], 0.053, 0.03, 0.03, 0.86); E(2, [0.02, hy - 0.052, hz + 0.03], [0.028, 0.045, 0.06], -30, 0.035); E(2, [0, hy - 0.127, hz + 0.213], [0.029, 0.028, 0.03], -30, 0.02); E(2, [0.038, hy, hz + 0.045], [0.016, 0.016, 0.022], 0, 0.018);
  front(S, F); hind(S, H); pasterns(S, F, H, 0.0185, lod === 2);
  const m = new Mesh();
  const spec = { min: [-0.26, -0.03, -0.6], max: [0.26, 1.36, 0.88], parents: PAR, zones: (x, y, z, n, b) => ({
    belly: clamp(ss(0.25, 0.8, -n[1]) * ss(0.76, 0.62, y) + ss(-0.475, -0.51, z) * ss(0.7, 0.76, y) * ss(0.98, 0.93, y) + (b === 2 && n[1] < -0.3 ? 0.9 : 0) + (b === 1 ? 0.6 * ss(0.95, 1.1, y) * ss(0.3, 0.8, n[2] - n[1] * 0.5) : 0)),
    points: clamp((b === 2 ? ss(0.19, 0.215, z - hz + (hy - y) * 0.1 - 0.01) : 0) + 0.25 * legDark(y, 0.5, 0.3)), z: 0 }) };
  m.tube([[0, 0.92, -0.49], [0, 0.89, -0.535], [0, 0.8, -0.55]], [[0.026, 0.02], [0.03, 0.02], [0.006, 0.006]], lod === 0 ? 6 : 3, 3, P.coat, { belly: 0.5 }, false, false);
  ear(m, lod, [0.038, hy + 0.025, hz - 0.02], [0.85, 0.75, -0.15], 0.15, 0.07, [0.25, -0.2, 1]);
  const y = hy + 0.045, z = hz;
  // (bit 1: a stag's antlers: a beam swept out and up, a brow tine, a middle tine, the fork)
  const at = (a, r0, r1, n = 5) => { a = a.map((p) => [0.025 + (p[0] - 0.025) * 0.86, y + (p[1] - y) * 0.84, p[2]]); for (const sx of [1, -1]) m.tube(a.map((p) => [p[0] * sx, p[1], p[2]]), a.map((_, i) => { const r = r0 + ((r1 - r0) * i) / (a.length - 1); return [r, r]; }), lod === 0 ? n : 3, 2, P.horn, { req: 1, points: 0 }, false, false); };
  at(lod < 2 ? [[0.025, y, z], [0.075, y + 0.1, z - 0.045], [0.16, y + 0.24, z - 0.05], [0.19, y + 0.37, z + 0.01], [0.165, y + 0.48, z + 0.06]] : [[0.025, y, z], [0.16, y + 0.24, z - 0.05], [0.165, y + 0.48, z + 0.06]], 0.019, 0.006);
  if (lod < 2) { at([[0.035, y + 0.02, z], [0.055, y + 0.05, z + 0.08], [0.06, y + 0.12, z + 0.13]], 0.012, 0.004, 4); at([[0.125, y + 0.18, z - 0.05], [0.15, y + 0.21, z + 0.04], [0.15, y + 0.29, z + 0.09]], 0.011, 0.004, 4); at([[0.185, y + 0.36, z + 0.005], [0.235, y + 0.44, z - 0.02], [0.25, y + 0.5, z - 0.02]], 0.01, 0.004, 4); }
  eyes(m, lod, S, hy - 0.008, hz + 0.05, 0.0125);
  hooves(m, lod, [[F.x, F.fe[1] + 0.03], [H.x, H.fe[1] + 0.03]], 0.03, true, 0.045);
  return { m, S, spec, rig: { piv: rigOf({ body: 0.77, neck: [0, 0.76, 0.3], head: [0, 1.21, 0.54], tail: [0, 0.91, -0.49] }, F, H), muzzle: [1.08, 0.81], belly: 0.59, way: [1.1, 1.8, 3.1] } };
};

/** wolf, dog and fox: one body; ears pricked (bit 2) or folded (4), the tail hanging (8) or carried over the back (16) */
SPEC.wolf = (lod) => {
  const S = shape(), { E, C } = S;
  const F = { x: 0.085, sh: [0.66, 0.27], el: [0.5, 0.22], kn: [0.22, 0.25], fe: [0.075, 0.262], arm: 0.05, k0: 0.031, can: 0.0295, fet: 0.0295, pv: [0.72, 0.28] };
  const H = { x: 0.085, hp: [0.76, -0.36], st: [0.52, -0.22], hk: [0.28, -0.5], fe: [0.07, -0.455], th: [0.08, 0.2, 0.14], gas: 0.052, k0: 0.032, can: 0.026, fet: 0.029 };
  E(0, [0, 0.695, 0.13], [0.135, 0.2, 0.28], -4); E(0, [0, 0.755, -0.14], [0.115, 0.14, 0.27], -5, 0.1); C(0, [0, 0.89, 0.2], [0, 0.855, -0.36], 0.065, 0.07, 0.08);
  E(0, [0, 0.78, -0.37], [0.105, 0.125, 0.14], 10, 0.09); E(0, [0, 0.66, 0.33], [0.095, 0.15, 0.11], 0, 0.08); E(0, [0.07, 0.71, 0.27], [0.06, 0.18, 0.1], 14, 0.08);
  C(1, [0, 0.82, 0.3], [0, 1.0, 0.5], 0.165, 0.112, 0.09, 0.78);
  const hz = 0.57, hy = 1.05;
  E(2, [0, hy, hz], [0.084, 0.078, 0.095], -10, 0.05); E(2, [0.045, hy - 0.04, hz - 0.01], [0.045, 0.06, 0.07], 0, 0.04); C(2, [0, hy - 0.03, hz + 0.07], [0, hy - 0.062, hz + 0.215], 0.054, 0.034, 0.04, 0.95); C(2, [0, hy - 0.08, hz + 0.04], [0, hy - 0.098, hz + 0.185], 0.04, 0.022, 0.03); E(2, [0, hy - 0.052, hz + 0.245], [0.018, 0.016, 0.015], 0, 0.012);
  front(S, F); hind(S, H);
  for (const [b, L] of [[12, F], [14, H]]) { S.C(b, [L.x, L.fe[0], L.fe[1]], [L.x, 0.035, L.fe[1] + 0.035], 0.028, 0.033, 0.02); S.E(b, [L.x, 0.027, L.fe[1] + 0.05], [0.04, 0.029, 0.052], 0, 0.02); }
  const m = new Mesh();
  const spec = { min: [-0.26, -0.03, -0.62], max: [0.26, 1.2, 0.9], parents: PAR, zones: (x, y, z, n, b) => ({
    belly: clamp(ss(0.1, 0.75, -n[1]) * ss(0.76, 0.58, y) * (b < 2 || b === 4 || b === 8 ? 1 : 0) + legDark(y, 0.5, 0.25) * 0.8 + (b === 2 ? ss(hy - 0.045, hy - 0.075, y) + 0.7 * ss(0.05, 0.085, x) * ss(hy + 0.01, hy - 0.03, y) : 0) + (b === 1 ? 0.7 * ss(0.1, 0.8, -n[1] + 0.3 * n[2]) : 0)),
    points: clamp((b === 2 ? ss(0.235, 0.245, z - hz) : 0) + 0.65 * ss(0.5, 0.95, n[1]) * (b < 2 ? ss(0.62, 0.8, y) : 0)), z: b < 2 ? ss(0.66, 0.8, y) * ss(-0.1, 0.15, z) * ss(0.1, 0.02, x) : 0 }) };
  const td = lod === 0 ? 7 : lod === 1 ? 5 : 3;
  const tb = (t) => (t < 0.05 ? [3, 0, 0.5] : [3, 3, 1]);
  m.tube([[0, 0.83, -0.47], [0, 0.78, -0.56], [0, 0.62, -0.645], [0, 0.44, -0.69], [0, 0.3, -0.7]], [[0.04, 0.04], [0.042, 0.042], [0.06, 0.06], [0.055, 0.055], [0.008, 0.008]], td, tb, P.coat, (t) => ({ req: 8, points: ss(0.7, 1, t) * 0.9, belly: 0.3 }), false, false);
  m.tube([[0, 0.83, -0.47], [0, 0.89, -0.555], [0, 1.02, -0.6], [0, 1.13, -0.55], [0, 1.15, -0.46]], [[0.036, 0.036], [0.036, 0.036], [0.046, 0.046], [0.04, 0.04], [0.007, 0.007]], td, tb, P.coat, (t) => ({ req: 16, belly: ss(0.6, 1, t) }), false, false);
  ear(m, lod, [0.046, hy + 0.042, hz + 0.0], [0.22, 1, 0.02], 0.12, 0.09, [0.35, 0, 1], { req: 2, points: 0.3 });
  ear(m, lod, [0.062, hy + 0.058, hz - 0.0], [0.75, -0.2, 0.35], 0.1, 0.072, [0.3, -1, 0.3], { req: 4 });
  eyes(m, lod, S, hy + 0.006, hz + 0.075, 0.0115);
  return { m, S, spec, rig: { piv: rigOf({ body: 0.74, neck: [0, 0.76, 0.28], head: [0, 1.02, 0.5], tail: [0, 0.84, -0.47] }, F, H), muzzle: [0.96, 0.81], belly: 0.5, way: [1.15, 1.9, 3.3] } };
};

/** boar and the old, bristly kind of pig: one body; boar's crest, tusks, pricked ears (bit 2); lop ears and a curly tail (bit 4) */
SPEC.boar = (lod) => {
  const S = shape(), { E, C } = S;
  const F = { x: 0.14, sh: [0.6, 0.38], el: [0.42, 0.34], kn: [0.25, 0.36], fe: [0.1, 0.35], arm: 0.062, k0: 0.046, can: 0.034, fet: 0.037, pv: [0.64, 0.38] };
  const H = { x: 0.14, hp: [0.68, -0.48], st: [0.45, -0.38], hk: [0.3, -0.585], fe: [0.1, -0.545], th: [0.12, 0.21, 0.18], gas: 0.072, k0: 0.045, can: 0.034, fet: 0.037 };
  E(0, [0, 0.64, 0.22], [0.215, 0.29, 0.38]); E(0, [0, 0.6, -0.14], [0.235, 0.255, 0.44], 0, 0.1); C(0, [0, 0.83, 0.28], [0, 0.78, -0.45], 0.13, 0.12, 0.1); E(0, [0, 0.67, -0.48], [0.18, 0.2, 0.2], 10, 0.09);
  E(0, [0.12, 0.6, 0.38], [0.1, 0.22, 0.16], 8, 0.09); C(1, [0, 0.7, 0.46], [0, 0.72, 0.7], 0.235, 0.15, 0.1, 0.72);
  const hz = 0.76, hy = 0.71;
  E(2, [0, hy, hz], [0.115, 0.12, 0.13], -15, 0.07); C(2, [0, hy - 0.03, hz + 0.06], [0, hy - 0.185, hz + 0.255], 0.11, 0.064, 0.06, 0.86); E(2, [0.055, hy - 0.1, hz + 0.03], [0.055, 0.08, 0.11], -25, 0.05); C(2, [0, hy - 0.185, hz + 0.26], [0, hy - 0.205, hz + 0.295], 0.06, 0.06, 0.012);
  front(S, F); hind(S, H); pasterns(S, F, H, 0.034, lod === 2);
  const m = new Mesh();
  const sn = (y, z) => (z - hz) * 0.85 - (y - hy) * 0.53;
  const spec = { min: [-0.36, -0.03, -0.76], max: [0.36, 1.06, 1.2], parents: PAR, zones: (x, y, z, n, b) => ({ belly: 0.8 * ss(0.3, 0.85, -n[1]) * ss(0.55, 0.42, y) + (b === 2 && lod < 2 ? 0.5 * ss(0.05, 0.09, x) * ss(hy - 0.02, hy - 0.08, y) : 0), points: clamp(legDark(y, 0.34, 0.22)), z: b === 2 ? ss(0.395, 0.41, sn(y, z)) : 0 }) };
  const td = lod === 0 ? 5 : 3;
  m.tube([[0, 0.77, -0.65], [0, 0.68, -0.71], [0, 0.5, -0.715], [0, 0.4, -0.71]], [[0.018, 0.018], [0.014, 0.014], [0.01, 0.01], [0.022, 0.018]], td, 3, P.coat, { req: 2, points: 0.6 }, false, true);
  if (lod < 2) m.tube([[0, 0.77, -0.65], [0.02, 0.77, -0.7], [0.03, 0.72, -0.725], [-0.015, 0.7, -0.725], [-0.02, 0.75, -0.745], [0.02, 0.76, -0.77], [0.02, 0.71, -0.785]], Array.from({ length: 7 }, (_, i) => [0.016 - i * 0.0018, 0.016 - i * 0.0018]), lod === 0 ? 4 : 3, 3, P.coat, { req: 4 }, false, false);
  // the boar's crest of bristles
  const cr = [[0, 0.83, 0.68], [0, 0.95, 0.5], [0, 0.985, 0.3], [0, 0.95, 0.05], [0, 0.9, -0.2]];
  m.tube(cr, [[0.02, 0.03], [0.022, 0.065], [0.022, 0.065], [0.02, 0.045], [0.01, 0.01]], lod === 0 ? 6 : 3, (t) => (t < 0.35 ? [1, 0, 0.7] : [0, 0, 1]), P.hair, { req: 2, points: 1 }, false, false);
  for (const sx of [1, -1]) if (lod < 2) m.tube([[sx * 0.05, hy - 0.205, hz + 0.2], [sx * 0.082, hy - 0.17, hz + 0.215], [sx * 0.088, hy - 0.115, hz + 0.205]], [[0.011, 0.011], [0.009, 0.009], [0.002, 0.002]], 4, 2, P.white, { req: 2 }, false, false);
  ear(m, lod, [0.075, hy + 0.09, hz - 0.01], [0.45, 1, 0.0], 0.13, 0.095, [0.3, 0, 1], { req: 2, points: 0.4 });
  ear(m, lod, [0.075, hy + 0.085, hz + 0.01], [0.55, 0.15, 0.85], 0.18, 0.13, [0.2, -1, 0.3], { req: 4, droop: 0.05 });
  eyes(m, lod, S, hy - 0.02, hz + 0.1, 0.012);
  hooves(m, lod, [[F.x, F.fe[1] + 0.03], [H.x, H.fe[1] + 0.03]], 0.045, true, 0.045);
  return { m, S, spec, rig: { piv: rigOf({ body: 0.62, neck: [0, 0.68, 0.44], head: [0, 0.71, 0.68], tail: [0, 0.77, -0.65] }, F, H), muzzle: [0.47, 1.06], belly: 0.35, way: [0.95, 1.5, 2.4] } };
};

// ── birds: 1 = the length of the body and tail. Bones 0 body 1 head (with the neck) 2/3 left wing 4/5 right wing 6 tail 7/8 legs.
// z 1: shown in flight only (spread wings), z 2: on the ground only (folded wings, legs)
const BPAR = [-1, 0, 0, 2, 0, 4, 0, 0, 0];
function bird(lod, o) {
  const S = shape(), { E, C } = S;
  o.body(S, E, C);
  const m = new Mesh(), T = lod === 0;
  const spec = { bird: true, min: [-0.3, -0.03, -0.6], max: [0.3, 1.1, 0.75], parents: BPAR, wide: () => 0.05, zones: o.zones };
  // spread wings: inner and outer panels, the trailing edge cut into feathers on near birds
  const W = o.wing, [sx0, sy, sz] = W.root;
  for (const sd of [1, -1]) {
    const inn = sd > 0 ? 2 : 4, out = inn + 1;
    const row = (t, n) => { const p = W.at(t); const r = []; for (let i = 0; i <= n; i++) { const u = i / n; r.push([sd * (sx0 + p.x), sy + (p.y ?? 0) + 0.022 * Math.sin(Math.PI * Math.min(1, u * 1.6)) * (1 - t), sz + p.lead - p.chord * u]); } return r; };
    const n = T ? 3 : 1, a = T ? 3 : 1, E0 = W.elbow;
    const rI = []; for (let i = 0; i <= a; i++) rI.push(row((i / a) * E0, n));
    const col = (b) => (j, i) => ({ z: 1, points: o.wingTip ? ss(o.wingTip[0], o.wingTip[1], b ? E0 + j * (1 - E0) : j * E0) : ss(0.55, 0.9, i) * 0.7, belly: 0 });
    m.sheet(rI, inn, P.coat, col(0));
    const rO = []; const b = T ? 3 : 1; for (let i = 0; i <= b; i++) rO.push(row(E0 + (i / b) * (1 - E0) * (W.fingers && T ? 0.72 : 1), n)); m.sheet(rO, out, P.coat, col(1));
    if (W.fingers && T) for (let k = 0; k < 5; k++) { const p = W.at(E0 + (1 - E0) * 0.7), z0 = sz + p.lead - p.chord * ((k + 0.1) / 5), len = W.fingers * (1 - 0.1 * Math.abs(k - 1.5)), an = 0.25 - k * 0.22, x0 = sx0 + p.x - 0.03;
      m.sheet([[[sd * x0, sy, z0], [sd * x0, sy, z0 - p.chord * 0.2]], [[sd * (x0 + len * Math.cos(an)), sy + 0.03, z0 + len * Math.sin(an)], [sd * (x0 + len * Math.cos(an)), sy + 0.03, z0 + len * Math.sin(an) - p.chord * 0.1]]], out, P.coat, { z: 1, points: 1 }); }
    // the folded wing: a shell on the flank, its tip over the tail
    const fw = o.folded, N = T ? 5 : 3, M = 2 + (T ? 1 : 0), g = [];
    for (let i = 0; i <= N; i++) { const t = i / N, z = fw.z0 + (fw.z1 - fw.z0) * t, h = fw.h * Math.sin(Math.PI * Math.min(1, 0.18 + 0.62 * t + (t > 0.5 ? (t - 0.5) * 0.36 : 0))) + 0.004, y0 = fw.y0 + (fw.y1 - fw.y0) * t, r = [];
      const xc = surfX(S, y0, z); for (let j = 0; j <= M; j++) { const y = y0 + h * (0.5 - j / M), e = (j === 0 || j === M || i === 0 ? 0.001 : 0.014) + 0.012 * ss(0.7, 1, t); r.push([sd * (Math.max(surfX(S, y, z), xc * 0.72) + e), y, z]); } g.push(r); }
    m.sheet(g, 0, P.coat, (t, j) => ({ z: 2, points: o.wingTip ? ss(0.72, 0.95, t) : 0.25 + 0.5 * ss(0.6, 1, t), ao: 0.85 + 0.15 * (1 - j), out: [sd, 0.3, 0] }));
  }
  o.extra(m, S, lod);
  // (shorter legs: the body comes down)
  const hip = o.piv[7][0 + 1], dn = o.drop ?? 0, fy = (y) => (y > hip ? y - dn : (y * (hip - dn)) / hip);
  const S0 = S.f; void S0; o.done = () => { for (const v of m.v) v.p[1] = fy(v.p[1]); };
  o.piv = o.piv.map((p) => [p[0], fy(p[1]), p[2]]);
  return { done: o.done, m, S, spec, rig: { piv: o.piv, bird: 1 } };
}
const fan = (m, lod, base, len, half, dir, up, o) => { const n = lod === 0 ? 6 : 2, r0 = [], r1 = [], r2 = []; for (let i = 0; i <= n; i++) { const u = (i / n) * 2 - 1, a = u * half, l = len * (o.fork ? 1 + o.fork * Math.abs(u) : 1 - 0.12 * u * u); r0.push([base[0] + u * 0.03, base[1], base[2]]); for (const [r, k] of [[r1, 0.55], [r2, 1]]) r.push([base[0] + Math.sin(a) * l * k, base[1] + dir[1] * l * k * Math.cos(a) - up * u * u, base[2] + dir[2] * l * k * Math.cos(a)]); } m.sheet(lod === 0 ? [r0, r1, r2] : [r0, r2], 6, P.coat, (t) => ({ points: o.points ?? ss(0.5, 1, t) * (o.tip ?? 0.6), belly: o.belly ?? 0, req: o.req ?? 0 })); };
const legs = (m, lod, x, hip, foot, r, sh) => { for (const sx of [1, -1]) { const b = sx > 0 ? 7 : 8; m.tube([[sx * x, hip[0], hip[1]], [sx * x, hip[0] * 0.5 + foot[0] * 0.5, hip[1] * 0.5 + foot[1] * 0.5 - sh], [sx * x, 0.012, foot[1]]], [[r * 1.5, r * 1.5], [r, r], [r, r]], lod ? 3 : 4, b, P.horn, { z: 2, points: 0.35 }, false, false);
  if (lod === 0) for (const an of [-0.5, 0, 0.5, Math.PI]) m.tube([[sx * x, 0.012, foot[1]], [sx * x + Math.sin(an) * 0.085, 0.004, foot[1] + Math.cos(an) * (an > 1 ? 0.05 : 0.085)]], [[r, r * 0.8], [r * 0.4, r * 0.4]], 3, b, P.horn, { z: 2, points: 0.35 }, false, false); } };
const beak = (m, lod, a, b, r, o = {}) => { if (lod) a = [a[0], a[1], a[2] - 0.05 * lod]; return m.tube(o.hook ? [a, [0, (a[1] + b[1]) / 2 + 0.012, (a[2] + b[2]) / 2 + 0.01], b] : [a, b], o.hook ? [[r, r * 1.2], [r * 0.8, r], [0.002, 0.002]] : [[r, r], [0.002, 0.002]], lod ? 3 : 5, 1, P.horn, { points: o.points ?? 0.5 }, false, false); };

SPEC.chicken = (lod) => bird(lod, { drop: 0.13,
  // size: height of the back; comb and wattles (always; large on cocks: bit 1), a cock's sickle feathers (bit 1), a hen's short fan (bit 2)
  body: (S, E, C) => { E(0, [0, 0.55, 0.0], [0.16, 0.18, 0.25], 8); E(0, [0, 0.56, 0.15], [0.13, 0.15, 0.13], 0, 0.06); E(0, [0, 0.62, -0.2], [0.1, 0.1, 0.16], -32, 0.07); C(1, [0, 0.64, 0.17], [0, 0.88, 0.255], 0.095, 0.05, 0.06); E(1, [0, 0.925, 0.27], [0.046, 0.05, 0.058], 0, 0.03); E(7, [0.07, 0.4, 0.02], [0.05, 0.1, 0.06], 0, 0.05); },
  zones: (x, y, z, n, b) => ({ belly: 0.6 * ss(0.2, 0.8, -n[1]), points: 0, z: 0 }),
  wing: { root: [0.1, 0.64, 0.08], elbow: 0.45, at: (t) => ({ x: 0.5 * t, lead: 0.1 - 0.06 * t, chord: 0.26 - 0.12 * t * t }) }, folded: { z0: 0.14, z1: -0.26, y0: 0.58, y1: 0.63, h: 0.2, w: 0.13 }, piv: [[0, 0.55, 0], [0, 0.66, 0.16], [0.1, 0.64, 0.05], [0.32, 0.64, 0.03], [-0.1, 0.64, 0.05], [-0.32, 0.64, 0.03], [0, 0.68, -0.26], [0.07, 0.42, 0.02], [-0.07, 0.42, 0.02]],
  extra: (m, S, lod) => {
    beak(m, lod, [0, 0.92, 0.315], [0, 0.905, 0.375], 0.018);
    const comb = (k, req) => { const r = [[], []]; for (let i = 0; i <= 6; i++) { const z = 0.325 - 0.022 * i; r[0].push([0, 0.945 + 0.01 * Math.sin(i * 0.5), z]); r[1].push([0, 0.955 + k * (i % 2 ? 0.045 : 0.085) * (0.6 + 0.4 * Math.sin(i * 0.52)), z - 0.006 * i * 0.4]); } m.sheet(lod ? r.map((q) => [q[0], q[2], q[6]]) : r, 1, P.coat, { z: 3, req, out: [1, 0, 0] }); m.sheet([[[0.0, 0.9, 0.325], [0.0, 0.9, 0.29]], [[0.012, 0.9 - 0.07 * k, 0.32], [0.012, 0.9 - 0.07 * k, 0.295]]], 1, P.coat, { z: 3, req, out: [1, 0, 0] }); };
    comb(1.15, 1); comb(0.55, 2);
    for (const sx of [1, -1]) m.sheet([0, 0.5, 1].map((t) => [0, 0.5, 1].map((u) => [sx * 0.05 * (1 - t) + sx * 0.004, 0.66 + 0.2 * t + (0.07 + 0.03 * t) * u - 0.03 * t * t, -0.22 - 0.26 * t - (1 - u) * (0.1 + 0.03 * t) + 0.04 * u * t])), 6, P.coat, (t) => ({ points: 0.3 + 0.6 * t, req: 2, out: [sx, 0.1, 0] }));
    // sickles: arched plumes of a cock
    const arc = [[0.68, -0.22], [0.9, -0.33], [0.98, -0.46], [0.9, -0.59], [0.7, -0.64], [0.56, -0.62]];
    for (const [x, L] of lod ? [[0, 1]] : [[-0.045, 0.82], [-0.015, 1], [0.02, 0.94], [0.05, 0.76]]) { const q = lod ? [0, 2, 5] : [0, 1, 2, 3, 4, 5]; m.sheet(q.map((i) => { const c = arc[i], t = i / 5, w = (lod ? 0.07 : 0.042) * (1 - 0.85 * t), a = [(c[0] - 0.68) * L + 0.68, (c[1] + 0.22) * L - 0.22]; return [-1, 1].map((k) => [x * (1 + t), a[0] + k * w * Math.cos(t * 3 - 0.6), a[1] + k * w * Math.sin(t * 3 - 0.6)]); }), 6, P.coat, { points: 1, req: 1, out: [1, 0, 0] }); }
    legs(m, lod, 0.07, [0.4, 0.02], [0.012, 0.03], 0.0135, 0.02); eyes(m, lod, S, 0.932, 0.292, 0.0095, 1);
  } });

SPEC.bird = (lod) => bird(lod, { drop: 0.12,
  body: (S, E, C) => { E(0, [0, 0.36, 0.02], [0.115, 0.125, 0.235], 14); E(0, [0, 0.37, -0.17], [0.06, 0.06, 0.14], 6, 0.06); C(1, [0, 0.42, 0.14], [0, 0.49, 0.215], 0.088, 0.074, 0.05); E(1, [0, 0.505, 0.235], [0.071, 0.07, 0.08], 0, 0.04); },
  zones: (x, y, z, n, b) => ({ belly: clamp(ss(-0.1, 0.6, -n[1] + (b === 1 ? 0.4 * n[2] : 0.2 * n[2]))), points: b === 1 ? 0.5 * ss(0.3, 0.8, n[1]) : 0, z: 0 }),
  wing: { root: [0.06, 0.43, 0.1], elbow: 0.42, at: (t) => ({ x: 0.62 * t, lead: 0.05 + 0.03 * Math.sin(t * 2.4) - 0.16 * t * t, chord: 0.235 * (1 - 0.15 * t) * Math.sqrt(1.02 - t * t) + 0.015 }) }, folded: { z0: 0.12, z1: -0.27, y0: 0.38, y1: 0.395, h: 0.15, w: 0.1 }, piv: [[0, 0.36, 0], [0, 0.42, 0.14], [0.06, 0.43, 0.04], [0.32, 0.43, 0.03], [-0.06, 0.43, 0.04], [-0.32, 0.43, 0.03], [0, 0.375, -0.24], [0.045, 0.27, 0.0], [-0.045, 0.27, 0.0]],
  extra: (m, S, lod) => { beak(m, lod, [0, 0.497, 0.3], [0, 0.487, 0.375], 0.019, { points: 0.8 }); fan(m, lod, [0, 0.375, -0.25], 0.27, 0.26, [0, -0.02, -1], 0.01, { fork: 0.12, tip: 0.8 }); legs(m, lod, 0.045, [0.27, 0.0], [0.012, 0.03], 0.0095, 0.025); eyes(m, lod, S, 0.52, 0.27, 0.0115, 1); } });

SPEC.gull = (lod) => bird(lod, { drop: 0.13,
  body: (S, E, C) => { E(0, [0, 0.38, 0.03], [0.108, 0.108, 0.25], 6); E(0, [0, 0.385, -0.2], [0.055, 0.05, 0.15], 4, 0.06); C(1, [0, 0.43, 0.17], [0, 0.51, 0.265], 0.075, 0.056, 0.05); E(1, [0, 0.525, 0.285], [0.055, 0.053, 0.068], 0, 0.04); },
  zones: (x, y, z, n, b) => ({ belly: b === 1 || z > 0.14 || z < -0.2 ? 1 : ss(-0.5, 0.1, -n[1]), points: 0, z: 0 }), wingTip: [0.82, 0.9],
  wing: { root: [0.06, 0.43, 0.13], elbow: 0.42, at: (t) => ({ x: 1.0 * t, lead: 0.02 + 0.1 * Math.sin(Math.min(1, t / 0.42) * 1.57) - 0.3 * Math.max(0, t - 0.42) * (t + 0.3), chord: 0.2 * (1 - 0.35 * t) * Math.sqrt(1.01 - t * t) + 0.012 }) }, folded: { z0: 0.14, z1: -0.42, y0: 0.4, y1: 0.42, h: 0.14, w: 0.09 }, piv: [[0, 0.38, 0], [0, 0.44, 0.17], [0.06, 0.43, 0.05], [0.48, 0.43, 0.05], [-0.06, 0.43, 0.05], [-0.48, 0.43, 0.05], [0, 0.39, -0.28], [0.045, 0.3, 0.02], [-0.045, 0.3, 0.02]],
  extra: (m, S, lod) => { beak(m, lod, [0, 0.515, 0.335], [0, 0.495, 0.43], 0.019, { points: 0, hook: true }); fan(m, lod, [0, 0.39, -0.28], 0.2, 0.36, [0, -0.02, -1], 0.01, { belly: 1, points: 0 }); legs(m, lod, 0.045, [0.3, 0.02], [0.012, 0.05], 0.01, 0.02); eyes(m, lod, S, 0.54, 0.32, 0.0095, 1); } });

SPEC.vulture = (lod) => bird(lod, { drop: 0.15,
  body: (S, E, C) => { E(0, [0, 0.4, 0.02], [0.13, 0.13, 0.25], 16); E(0, [0, 0.4, -0.19], [0.07, 0.06, 0.15], 4, 0.06); C(1, [0, 0.47, 0.15], [0, 0.545, 0.25], 0.085, 0.05, 0.05); E(1, [0, 0.56, 0.275], [0.05, 0.048, 0.064], 0, 0.03); },
  zones: (x, y, z, n, b) => ({ belly: b === 1 ? ss(0.47, 0.53, y) : 0.4 * ss(0.2, 0.8, -n[1]), points: 0, z: 0 }),
  wing: { root: [0.07, 0.46, 0.14], elbow: 0.45, fingers: 0.34, at: (t) => ({ x: 0.98 * t, lead: 0.02 + 0.07 * Math.sin(Math.min(1, t / 0.45) * 1.57) - 0.08 * Math.max(0, t - 0.45), chord: 0.34 - 0.06 * t }) }, folded: { z0: 0.14, z1: -0.42, y0: 0.42, y1: 0.43, h: 0.2, w: 0.12 }, piv: [[0, 0.4, 0], [0, 0.48, 0.15], [0.07, 0.46, 0.03], [0.5, 0.46, 0.05], [-0.07, 0.46, 0.03], [-0.5, 0.46, 0.05], [0, 0.4, -0.27], [0.06, 0.3, 0.0], [-0.06, 0.3, 0.0]],
  extra: (m, S, lod) => { beak(m, lod, [0, 0.555, 0.325], [0, 0.51, 0.392], 0.024, { hook: true }); fan(m, lod, [0, 0.4, -0.27], 0.25, 0.42, [0, -0.02, -1], 0.01, { points: 0.8 }); legs(m, lod, 0.06, [0.32, 0.0], [0.012, 0.04], 0.018, 0.02); eyes(m, lod, S, 0.572, 0.31, 0.0095, 1); } });

// ───────────────────────────── baking ─────────────────────────────
const BUDGET = [[2400, 850, 290], [520, 130, 46]];
const out = {}, chunks = []; let off = 0;
for (const name of Object.keys(SPEC)) {
  if (only && !only.includes(name)) continue;
  const lods = []; let rig;
  for (let lod = 0; lod < 3; lod++) {
    const o = SPEC[name](lod); rig = o.rig;
    const fixed = o.m.tris, budget = BUDGET[rig.bird ? 1 : 0][lod];
    skin(o.m, o.S, o.spec, lod === 2 ? 0.02 : rig.bird ? 0.011 : 0.0115, Math.max(rig.bird ? 24 : 90, budget - fixed), { far: lod === 2 });
    o.done?.();
    const m = o.m, nv = m.v.length, ni = m.idx.length;
    const V = new DataView(new ArrayBuffer(nv * 18));
    m.v.forEach((v, i) => { const p = i * 18; for (let k = 0; k < 3; k++) { V.setInt16(p + k * 2, Math.round(clamp(v.p[k], -1.99, 1.99) * 16384), true); V.setInt8(p + 6 + k, Math.round(v.n[k] * 127)); } [v.b0, v.b1, v.w * 255, v.part, v.belly * 255, v.points * 255, v.z * (rig.bird ? 1 : 255), v.ao * 255, v.req].forEach((x, k) => V.setUint8(p + 9 + k, Math.round(x))); });
    const I = Uint16Array.from(m.idx), vb = new Uint8Array(V.buffer), ib = new Uint8Array(I.buffer, 0, ni * 2);
    lods.push({ off, nv, ni }); chunks.push(vb, ib); off += vb.length + ib.length;
    o.mesh = m; (out[name] ??= { rig, lods, meshes: [] }).meshes.push(m);
  }
  console.log(name.padEnd(9), lods.map((l) => `${l.ni / 3} tris ${l.nv} verts`).join(' | '));
}
if (!only) {
  const head = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { rig: v.rig, lods: v.lods }]))));
  const pad = (4 - ((8 + head.length) % 4)) % 4, h8 = Buffer.alloc(8); h8.write('ANM1'); h8.writeUInt32LE(head.length + pad, 4);
  const file = Buffer.concat([h8, head, Buffer.alloc(pad, 32), ...chunks.map((c) => Buffer.from(c))]);
  writeFileSync(resolve(ROOT, 'src/render/life/animals.mesh'), file);
  console.log('animals.mesh', file.length, 'bytes');
}

// ── a look at them without a browser: side, front quarter, front, rear quarter; near, middle and far
if (arg('preview')) {
  mkdirSync(arg('preview'), { recursive: true });
  const { preview } = await import('./bake-animals-view.mjs');
  for (const [name, o] of Object.entries(out)) writeFileSync(resolve(arg('preview'), `${name}.png`), preview(name, o, deflateSync));
}
