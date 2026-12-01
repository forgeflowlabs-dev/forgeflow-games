// Colosseum — THE PLAYER'S ARMOUR, worn on his own body.
//
// Why this exists (2026-12-01, critic of the showcase lane): the cast bodies
// wear their armour baked into the mesh, so the player could only "show" his
// armour by being swapped onto the body of an armatura whose kit he matched.
// Buying a manica or ocreae changed nothing on him, buying the lorica turned
// him into the bare-chested secutor, and a fresh, unarmoured player was drawn
// in a scale shoulder, a sleeve and a greave he did not own.
//
// Now the player has ONE body of his own (cast.js PLAYER_BODY: the bare
// retiarius body — belt and loincloth, nothing else), and every piece he
// wears is put on it here:
//   manica  segmented iron lames from the wrist to over the shoulder (sword arm)
//   ocreae  bronze greaves over both shins and knees, leather straps behind the calf
//   lorica  lorica squamata: rows of overlapping bronze scales over a leather
//           backing, from below the belt to the neckline, over the shoulders
// The galea is the kit helmet, fitted to this body by
// tools/cast/fit_player_helmets.py (assets/cast/player_fits.json).
//
// HOW A PIECE IS MADE (once per body, in its bind / T pose, then shared by
// every actor on that body):
//   1. The body's own surface is measured: its vertices, picked by the bone
//      that leads them (the shin's, the arm's, the torso's), are cut in thin
//      slabs along the limb and each slab's CONVEX HULL is taken — the shape a
//      rigid shell can have over that cross-section (it bridges the spine
//      groove and the abs instead of following them). The hulls are smoothed
//      and dilated along the limb, so the shell never dips into the body.
//   2. The armour is modelled on that envelope, a few millimetres out: real
//      geometry — every lame with its rolled edge and thickness, every scale
//      with its ridge and its lifted lower edge over the row below.
//   3. It is SKINNED to the body's own skeleton: each armour vertex takes the
//      bone weights of its nearest body vertices (inverse-distance blend of the
//      six nearest, among the vertices of the bones that piece may follow), so
//      it moves exactly as the skin under it moves, in every clip.
//
// One SkinnedMesh per piece (two material groups: metal + leather), bound to
// the actor's cloned skeleton with the body's bind matrix.

import * as THREE from "three";

export const ARMOUR_PIECES = ["manica", "ocreae", "lorica"];
/** Measurements of the last build of each piece (diagnostics: __FFG3D__.cast.armourDiag). */
export const DIAG = {};

const TAU = Math.PI * 2;
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Materials (shared by every actor)
// ---------------------------------------------------------------------------

/** Same IBL treatment as the kit (cast.js greySky): a metal shows the
 *  environment's brightness but only 35 % of the sky's saturated blue. */
function greySky(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <lights_fragment_maps>",
      "#include <lights_fragment_maps>\n#if defined( RE_IndirectSpecular )\n\tradiance = mix( vec3( dot( radiance, vec3( 0.3333 ) ) ), radiance, 0.35 );\n#endif");
  };
  mat.customProgramCacheKey = () => "kit-greysky";
  return mat;
}
let _mats = null;
function mats() {
  if (_mats) return _mats;
  _mats = {
    bronze: greySky(new THREE.MeshStandardMaterial({ name: "armour_bronze", color: 0xc9995a, metalness: 0.9, roughness: 0.36, vertexColors: true })),
    iron: greySky(new THREE.MeshStandardMaterial({ name: "armour_iron", color: 0xa4a8ad, metalness: 0.85, roughness: 0.42, vertexColors: true })),
    leather: new THREE.MeshStandardMaterial({ name: "armour_leather", color: 0x5a3a22, metalness: 0, roughness: 0.82, vertexColors: true }),
  };
  // thin shells seen from both sides (a lame's lining, a strap's inner face)
  for (const m of Object.values(_mats)) m.side = THREE.DoubleSide;
  return _mats;
}

// ---------------------------------------------------------------------------
// The body, measured once per library
// ---------------------------------------------------------------------------

function bodyData(lib) {
  if (lib._armourBody) return lib._armourBody;
  const mesh = lib.mesh, geo = mesh.geometry;
  const pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const names = mesh.skeleton.bones.map((b) => b.name);
  const bm = mesh.bindMatrix.clone();
  const n = pos.count;
  const P = new Float32Array(n * 3), dom = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    _v.fromBufferAttribute(pos, i).applyMatrix4(bm);
    P[i * 3] = _v.x; P[i * 3 + 1] = _v.y; P[i * 3 + 2] = _v.z;
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
    dom[i] = best;
  }
  const idx = new Map(names.map((nm, i) => [nm, i]));
  const joint = (name) => { const m = lib.bindWorld.get(name); return m ? new THREE.Vector3().setFromMatrixPosition(m) : null; };
  lib._armourBody = { slug: lib.slug, n, P, dom, si, sw, names, idx, joint, bm, bmi: bm.clone().invert() };
  return lib._armourBody;
}

/** Vertex ids whose leading bone is one of `bones` (names without the "mixamorig" prefix). */
function pick(B, bones, test = null) {
  const want = new Set(bones.map((b) => B.idx.get("mixamorig" + b)).filter((i) => i !== undefined));
  const out = [];
  for (let i = 0; i < B.n; i++) if (want.has(B.dom[i]) && (!test || test(B.P[i * 3], B.P[i * 3 + 1], B.P[i * 3 + 2]))) out.push(i);
  return out;
}

// ---------------------------------------------------------------------------
// Skin weights: nearest body vertices (uniform grid)
// ---------------------------------------------------------------------------

class Grid {
  constructor(B, ids, cell = 0.03) {
    this.B = B; this.c = cell; this.m = new Map();
    for (const i of ids) {
      const k = this.key(B.P[i * 3], B.P[i * 3 + 1], B.P[i * 3 + 2]);
      let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(i);
    }
  }
  key(x, y, z) { return `${Math.floor(x / this.c)},${Math.floor(y / this.c)},${Math.floor(z / this.c)}`; }
  nearest(x, y, z, k = 6) {
    const B = this.B, c = this.c, cx = Math.floor(x / c), cy = Math.floor(y / c), cz = Math.floor(z / c);
    const best = [];
    for (let rad = 1; rad <= 4; rad++) {
      best.length = 0;
      for (let a = -rad; a <= rad; a++) for (let b = -rad; b <= rad; b++) for (let e = -rad; e <= rad; e++) {
        const l = this.m.get(`${cx + a},${cy + b},${cz + e}`);
        if (!l) continue;
        for (const i of l) {
          const dx = B.P[i * 3] - x, dy = B.P[i * 3 + 1] - y, dz = B.P[i * 3 + 2] - z;
          best.push([dx * dx + dy * dy + dz * dz, i]);
        }
      }
      if (best.length >= k) break;
    }
    best.sort((p, q) => p[0] - q[0]);
    return best.slice(0, k);
  }
}

function skinAttrs(B, grid, P) {
  const n = P.length / 3;
  const SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4);
  const acc = new Map();
  for (let i = 0; i < n; i++) {
    acc.clear();
    const near = grid.nearest(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    for (const [d2, j] of near) {
      const w = 1 / Math.pow(Math.sqrt(d2) + 0.006, 2);
      for (let k = 0; k < 4; k++) {
        const b = B.si.getComponent(j, k), bw = B.sw.getComponent(j, k);
        if (bw > 0) acc.set(b, (acc.get(b) || 0) + bw * w);
      }
    }
    const top = [...acc.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4);
    const s = top.reduce((t, e) => t + e[1], 0) || 1;
    for (let k = 0; k < 4; k++) { SI[i * 4 + k] = top[k] ? top[k][0] : 0; SW[i * 4 + k] = top[k] ? top[k][1] / s : 0; }
  }
  return { SI, SW };
}

// ---------------------------------------------------------------------------
// The envelope: convex hulls of thin slabs along an axis
// ---------------------------------------------------------------------------

function hull2(pts) {
  if (pts.length < 3) return pts.slice();
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop();
  return lo.concat(up);
}
function hullCentroid(h) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < h.length; i++) {
    const p = h[i], q = h[(i + 1) % h.length], c = p[0] * q[1] - q[0] * p[1];
    a += c; cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c;
  }
  if (Math.abs(a) < 1e-9) { let x = 0, y = 0; for (const p of h) { x += p[0]; y += p[1]; } return [x / h.length, y / h.length]; }
  return [cx / (3 * a), cy / (3 * a)];
}
/** Distance from (cx, cy) along angle `ang` to the hull's boundary (farthest crossing). */
function rayHull(h, cx, cy, ang) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  let best = 0;
  for (let i = 0; i < h.length; i++) {
    const p = h[i], q = h[(i + 1) % h.length];
    const ex = q[0] - p[0], ey = q[1] - p[1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((p[0] - cx) * ey - (p[1] - cy) * ex) / den;
    const s = ((p[0] - cx) * dy - (p[1] - cy) * dx) / den;
    if (t > 0 && s >= -1e-6 && s <= 1 + 1e-6 && t > best) best = t;
  }
  return best;
}

/**
 * The body's envelope round an axis: stations s0..s1 along d (from o), angle
 * th measured from u toward v. Returns { at(sf, th) -> radius, centre(sf) -> [cu, cv] }
 * with sf the station as a fraction 0..1.
 */
function envelope(B, ids, o, d, u, v, s0, s1, ns, nth, slab, maxR = 0.2) {
  const pr = [];
  for (const i of ids) {
    _v.set(B.P[i * 3], B.P[i * 3 + 1], B.P[i * 3 + 2]).sub(o);
    const a = _v.dot(d), x = _v.dot(u), y = _v.dot(v);
    if (a < s0 - slab || a > s1 + slab || Math.hypot(x, y) > maxR) continue;
    pr.push([a, x, y]);
  }
  const hulls = [], cen = [];
  for (let i = 0; i < ns; i++) {
    const s = s0 + (s1 - s0) * i / (ns - 1);
    const pts = [];
    for (const p of pr) if (Math.abs(p[0] - s) <= slab) pts.push([p[1], p[2]]);
    const h = pts.length >= 6 ? hull2(pts) : null;
    hulls.push(h);
    cen.push(h ? hullCentroid(h) : null);
  }
  // fill empty stations from the nearest filled one
  for (let i = 0; i < ns; i++) if (!hulls[i]) {
    for (let k = 1; k < ns; k++) {
      const j = [i - k, i + k].find((q) => q >= 0 && q < ns && hulls[q]);
      if (j !== undefined) { hulls[i] = hulls[j]; cen[i] = cen[j]; break; }
    }
  }
  if (!hulls[0]) return null;
  // smooth the centre line
  const C = cen.map((c, i) => {
    let x = 0, y = 0, n = 0;
    for (let k = -2; k <= 2; k++) { const q = cen[Math.min(ns - 1, Math.max(0, i + k))]; x += q[0]; y += q[1]; n++; }
    return [x / n, y / n];
  });
  const R = new Float32Array(ns * nth);
  for (let i = 0; i < ns; i++) for (let j = 0; j < nth; j++) R[i * nth + j] = rayHull(hulls[i], C[i][0], C[i][1], j / nth * TAU) || 0.03;
  smoothGrid(R, ns, nth, true);
  return {
    s0, s1, ns, nth, C, R,
    radius(sf, th) {
      const fi = clampN(sf, 0, 1) * (ns - 1), i0 = Math.floor(Math.min(fi, ns - 1.001)), ti = fi - i0;
      const fj = (((th / TAU) % 1) + 1) % 1 * nth, j0 = Math.floor(fj) % nth, j1 = (j0 + 1) % nth, tj = fj - Math.floor(fj);
      const a = R[i0 * nth + j0] * (1 - tj) + R[i0 * nth + j1] * tj, b = R[(i0 + 1) * nth + j0] * (1 - tj) + R[(i0 + 1) * nth + j1] * tj;
      return a * (1 - ti) + b * ti;
    },
    centre(sf) {
      const fi = clampN(sf, 0, 1) * (ns - 1), i0 = Math.floor(Math.min(fi, ns - 1.001)), t = fi - i0;
      return [C[i0][0] * (1 - t) + C[i0 + 1][0] * t, C[i0][1] * (1 - t) + C[i0 + 1][1] * t];
    },
    /** world point at station fraction sf, angle th, `off` outside the envelope */
    point(out, sf, th, off) {
      const s = s0 + (s1 - s0) * sf, c = this.centre(sf), r = this.radius(sf, th) + off;
      return out.copy(o).addScaledVector(d, s).addScaledVector(u, c[0] + r * Math.cos(th)).addScaledVector(v, c[1] + r * Math.sin(th));
    },
  };
}
const clampN = (x, a, b) => (x < a ? a : x > b ? b : x);

/** Dilate along the first axis (a shell never dips into a bump between two
 *  slabs), then a light blur on both (wrap on the second when `wrap`). */
function smoothGrid(R, ni, nj, wrap) {
  const T = new Float32Array(R.length);
  for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) {
    let m = R[i * nj + j];
    for (const k of [i - 1, i + 1]) if (k >= 0 && k < ni) m = Math.max(m, R[k * nj + j]);
    T[i * nj + j] = m;
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) {
      let s = 0, w = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const ii = i + a; let jj = j + b;
        if (ii < 0 || ii >= ni) continue;
        if (wrap) jj = (jj + nj) % nj; else if (jj < 0 || jj >= nj) continue;
        const k = (a === 0 && b === 0) ? 4 : (a === 0 || b === 0) ? 2 : 1;
        s += T[ii * nj + jj] * k; w += k;
      }
      R[i * nj + j] = Math.max(s / w, T[i * nj + j] - 0.004);
    }
    T.set(R);
  }
}

// ---------------------------------------------------------------------------
// Mesh builder: positions + colours, one index list per material
// ---------------------------------------------------------------------------

class Build {
  constructor() { this.P = []; this.C = []; this.I = { metal: [], leather: [] }; }
  v(p, c) { this.P.push(p.x, p.y, p.z); this.C.push(c[0], c[1], c[2]); return this.P.length / 3 - 1; }
  tri(m, a, b, c) { this.I[m].push(a, b, c); }
  quad(m, a, b, c, d) { this.I[m].push(a, b, c, a, c, d); }
  /** a strip grid (rows x cols ids), wrap = close the columns */
  grid(m, ids, rows, cols, wrap, flip = false) {
    const cl = wrap ? cols : cols - 1;
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cl; j++) {
      const j1 = (j + 1) % cols;
      const a = ids[i * cols + j], b = ids[i * cols + j1], c = ids[(i + 1) * cols + j1], d = ids[(i + 1) * cols + j];
      if (flip) this.quad(m, a, d, c, b); else this.quad(m, a, b, c, d);
    }
  }
}

/** The finished piece: a BufferGeometry in the body's mesh space, skinned. */
function finish(B, b, grid, metal) {
  const P = new Float32Array(b.P), C = new Float32Array(b.C);
  const { SI, SW } = skinAttrs(B, grid, P);
  // positions are in bind space; the mesh space is bindMatrix^-1 of that
  for (let i = 0; i < P.length; i += 3) { _v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(B.bmi); P[i] = _v.x; P[i + 1] = _v.y; P[i + 2] = _v.z; }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3));
  g.setAttribute("color", new THREE.BufferAttribute(C, 3));
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(SI, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(SW, 4));
  const idx = [...b.I.metal, ...b.I.leather];
  g.setIndex(idx);
  g.addGroup(0, b.I.metal.length, 0);
  if (b.I.leather.length) g.addGroup(b.I.metal.length, b.I.leather.length, 1);
  g.computeVertexNormals();
  // A vertex only degenerate triangles touch gets a zero normal, and the
  // shader's normalize(0) is NaN: one NaN pixel and the bloom spreads it over
  // the whole frame (seen: a black screen). Such a vertex takes its
  // neighbour's normal (or straight up).
  const Nn = g.attributes.normal.array;
  for (let i = 0; i < Nn.length; i += 3) {
    if (Nn[i] * Nn[i] + Nn[i + 1] * Nn[i + 1] + Nn[i + 2] * Nn[i + 2] > 1e-8) continue;
    const j = i >= 3 ? i - 3 : i + 3;
    if (j < Nn.length && Nn[j] * Nn[j] + Nn[j + 1] * Nn[j + 1] + Nn[j + 2] * Nn[j + 2] > 1e-8) { Nn[i] = Nn[j]; Nn[i + 1] = Nn[j + 1]; Nn[i + 2] = Nn[j + 2]; } else { Nn[i] = 0; Nn[i + 1] = 1; Nn[i + 2] = 0; }
  }
  g.computeBoundingSphere();
  g.userData.materials = [metal, "leather"];
  return g;
}

// deterministic jitter (no Math.random: every build of a body is the same)
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// ---------------------------------------------------------------------------
// OCREAE — bronze greaves, both legs
// ---------------------------------------------------------------------------

function buildOcreae(B) {
  const b = new Build();
  const ids = [];
  for (const side of ["Left", "Right"]) {
    const K = B.joint(`mixamorig${side}Leg`), A = B.joint(`mixamorig${side}Foot`);
    if (!K || !A) continue;
    const d = K.clone().sub(A); const L = d.length(); d.normalize();
    const u = new THREE.Vector3(0, 0, 1).addScaledVector(d, -d.z).normalize();       // the shin's front
    const v = new THREE.Vector3().crossVectors(d, u).normalize();
    const cand = pick(B, [`${side}UpLeg`, `${side}Leg`, `${side}Foot`]);
    ids.push(...cand);
    const s0 = 0.035, s1 = L + 0.075;
    const E = envelope(B, cand, A, d, u, v, s0, s1, 30, 48, 0.012, 0.14);
    if (!E) continue;
    const NI = 26, NJ = 29, TH = 0.6 * Math.PI;              // front 216 deg of the leg
    const out = [], inn = [];
    const p = new THREE.Vector3();
    for (let i = 0; i < NI; i++) {
      const sf = i / (NI - 1);
      for (let j = 0; j < NJ; j++) {
        const t = -TH + 2 * TH * j / (NJ - 1);
        const edge = (i === 0 || i === NI - 1 || j === 0 || j === NJ - 1) ? 0.0016 : 0;
        const ridge = 0.0032 * Math.exp(-((t / 0.13) ** 2)) * (1 - smooth01((sf - 0.62) / 0.12));   // the shin's ridge, up to the knee
        const flare = 0.006 * Math.max(0, 1 - sf / 0.12);                                         // the lower edge over the ankle
        const kneeCap = 0.004 * Math.exp(-(((sf - 0.86) / 0.07) ** 2)) * Math.exp(-((t / 0.5) ** 2)); // a raised boss over the knee
        const off = 0.0105 + ridge + flare + kneeCap + edge;
        const shade = 0.82 + 0.18 * (1 - Math.abs(t) / TH) - (edge ? 0.12 : 0) + (hash(i * 31 + j) - 0.5) * 0.06;
        out.push(b.v(E.point(p, sf, t, off), [shade, shade * 0.97, shade * 0.92]));
      }
    }
    for (let i = 0; i < NI; i++) {
      const sf = i / (NI - 1);
      for (let j = 0; j < NJ; j++) {
        const t = -TH + 2 * TH * j / (NJ - 1);
        inn.push(b.v(E.point(p, sf, t, 0.0065), [0.55, 0.5, 0.45]));
      }
    }
    b.grid("metal", out, NI, NJ, false, side === "Right");
    b.grid("leather", inn, NI, NJ, false, side !== "Right");
    // rims: outer edge to inner edge, all four sides
    const rim = (ia, ib) => { if (side === "Right") b.quad("metal", ia[0], ia[1], ib[1], ib[0]); else b.quad("metal", ia[0], ib[0], ib[1], ia[1]); };
    for (let j = 0; j < NJ - 1; j++) {
      rim([inn[j], inn[j + 1]], [out[j], out[j + 1]]);
      const k = (NI - 1) * NJ;
      rim([out[k + j], out[k + j + 1]], [inn[k + j], inn[k + j + 1]]);
    }
    for (let i = 0; i < NI - 1; i++) {
      const a = i * NJ, c = (i + 1) * NJ, e = NJ - 1;
      rim([out[a], out[c]], [inn[a], inn[c]]);
      rim([inn[a + e], inn[c + e]], [out[a + e], out[c + e]]);
    }
    // two leather straps round the back of the calf, under the greave's edges
    for (const sc of [0.24, 0.6]) {
      const NS = 18, half = 0.011 / (s1 - s0), sa = sc - half, sb = sc + half;
      const ring = [];
      for (const sf of [sa, sb]) for (let k = 0; k < NS; k++) {
        const t = TH - 0.18 + (TAU - 2 * TH + 0.36) * k / (NS - 1);
        ring.push(b.v(E.point(p, sf, t, 0.0045 + 0.0015 * Math.sin(Math.PI * k / (NS - 1))), [0.62, 0.55, 0.5]));
      }
      for (let k = 0; k < NS - 1; k++) {
        if (side === "Right") b.quad("leather", ring[k], ring[NS + k], ring[NS + k + 1], ring[k + 1]);
        else b.quad("leather", ring[k], ring[k + 1], ring[NS + k + 1], ring[NS + k]);
      }
    }
  }
  if (!b.P.length) return null;
  return finish(B, b, new Grid(B, ids), "bronze");
}
const smooth01 = (x) => { const k = clampN(x, 0, 1); return k * k * (3 - 2 * k); };

// ---------------------------------------------------------------------------
// MANICA — iron lames on the sword arm, wrist to shoulder
// ---------------------------------------------------------------------------

function buildManica(B, overLorica) {
  const W = B.joint("mixamorigRightHand"), S = B.joint("mixamorigRightArm");
  if (!W || !S) return null;
  const d = S.clone().sub(W); const Ls = d.length(); d.normalize();
  const u = new THREE.Vector3(0, 1, 0).addScaledVector(d, -d.y).normalize();        // up (T pose: the back of the arm)
  const v = new THREE.Vector3().crossVectors(d, u).normalize();
  const cand = pick(B, ["RightHand", "RightForeArm", "RightArm", "RightShoulder"]);
  const s0 = 0.0, s1 = Ls + 0.07;
  const E = envelope(B, cand, W, d, u, v, s0, s1, 44, 40, 0.01, 0.14);
  if (!E) return null;
  const b = new Build(), p = new THREE.Vector3();
  const step = 0.029, h = 0.04, NT = 36;
  const lames = [];
  for (let sk = 0.03; sk + h / 2 <= s1; sk += step) lames.push(sk);
  lames.forEach((sk, n) => {
    const cap = sk > Ls - 0.045;                  // over the shoulder: an open spaulder, not a ring
    const base = 0.0075 + (cap ? (overLorica ? 0.02 : 0.004) + 0.003 * (sk - (Ls - 0.045)) / 0.07 : 0);
    const arc = cap ? 0.66 * Math.PI : Math.PI;
    const NTc = cap ? 25 : NT;
    const sfOf = (s) => (s - s0) / (s1 - s0);
    // across the lame: wrist edge (flared out over the lame below), the rolled
    // bead, the body of the plate, the shoulder edge (under the lame above)
    const rows = [[sk - h / 2, 0.0042], [sk - h / 2 + 0.005, 0.0052], [sk - h / 2 + 0.012, 0.0036], [sk + h / 2, 0]];
    const tint = 0.86 + (hash(n * 7.3) - 0.5) * 0.1;
    const out = [], inn = [];
    for (const [s, lift] of rows) for (let j = 0; j < NTc; j++) {
      const t = cap ? -arc + 2 * arc * j / (NTc - 1) : TAU * j / NTc;
      const sh = tint * (lift > 0.005 ? 1.08 : 1) * (0.9 + 0.1 * Math.cos(t));
      out.push(b.v(E.point(p, sfOf(s), t, base + lift), [sh, sh, sh * 1.02]));
    }
    for (const [s] of [rows[0], rows[3]]) for (let j = 0; j < NTc; j++) {
      const t = cap ? -arc + 2 * arc * j / (NTc - 1) : TAU * j / NTc;
      inn.push(b.v(E.point(p, sfOf(s), t, base - 0.002), [0.5, 0.42, 0.36]));
    }
    b.grid("metal", out, rows.length, NTc, !cap, true);
    b.grid("leather", inn, 2, NTc, !cap, false);
    // edges: wrist and shoulder rims (and the spaulder's sides)
    const last = (rows.length - 1) * NTc;
    const cl = cap ? NTc - 1 : NTc;
    for (let j = 0; j < cl; j++) {
      const j1 = (j + 1) % NTc;
      b.quad("metal", out[j], out[j1], inn[j1], inn[j]);
      b.quad("metal", out[last + j1], out[last + j], inn[NTc + j], inn[NTc + j1]);
    }
    if (cap) for (const j of [0, NTc - 1]) {
      const col = rows.map((_, r) => out[r * NTc + j]);
      for (let r = 0; r < rows.length - 1; r++) b.tri("metal", col[r], col[r + 1], j === 0 ? inn[NTc + j] : inn[j]);
      b.quad("metal", inn[j], inn[NTc + j], col[rows.length - 1], col[0]);
    }
    // two rivets on the outside of each plate (the leather straps inside hold the lames)
    for (const t of [-0.55, 0.55]) {
      if (cap && Math.abs(t) > arc) continue;
      const c = E.point(new THREE.Vector3(), sfOf(sk - h / 2 + 0.019), t, base + 0.0045);
      const nrm = c.clone().sub(E.point(new THREE.Vector3(), sfOf(sk - h / 2 + 0.019), t, 0)).normalize();
      const a1 = new THREE.Vector3().crossVectors(nrm, d).normalize(), a2 = d;
      const r = 0.0028, ring = [];
      for (let k = 0; k < 5; k++) { const an = TAU * k / 5; ring.push(b.v(c.clone().addScaledVector(a1, Math.cos(an) * r).addScaledVector(a2, Math.sin(an) * r), [1.1, 0.95, 0.7])); }
      const top = b.v(c.clone().addScaledVector(nrm, 0.0022), [1.15, 1.0, 0.75]);
      for (let k = 0; k < 5; k++) b.tri("metal", ring[k], ring[(k + 1) % 5], top);
    }
  });
  return finish(B, b, new Grid(B, cand), "iron");
}

// ---------------------------------------------------------------------------
// LORICA SQUAMATA — bronze scales over a leather backing
// ---------------------------------------------------------------------------

function buildLorica(B) {
  const hips = B.joint("mixamorigHips"), neck = B.joint("mixamorigNeck");
  const la = B.joint("mixamorigLeftArm"), ra = B.joint("mixamorigRightArm");
  if (!hips || !neck || !la || !ra) return null;
  const torso = ["Hips", "Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder"];
  const cand = pick(B, torso);
  // the armpits: the lowest arm-led vertex near the torso, each side
  let yArm = Infinity;
  const armIds = pick(B, ["LeftArm", "RightArm"]);
  const shX = Math.min(Math.abs(la.x - hips.x), Math.abs(ra.x - hips.x));
  for (const i of armIds) { if (Math.abs(B.P[i * 3] - hips.x) < shX + 0.06) yArm = Math.min(yArm, B.P[i * 3 + 1]); }
  if (!isFinite(yArm)) yArm = la.y - 0.1;
  const yHem = hips.y + 0.035;
  const Hc = yArm - yHem;
  const o = new THREE.Vector3(hips.x, yHem, hips.z), d = new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3(0, 0, 1), v = new THREE.Vector3(1, 0, 0);
  const NTH = 64;
  const E = envelope(B, cand, o, d, u, v, 0, Hc, Math.max(8, Math.round(Hc / 0.012)), NTH, 0.009, 0.32);
  if (!E) return null;
  // --- the yoke: over the shoulders to the neckline, measured from a centre
  // at the top of the barrel (direction bins: angle round x elevation)
  const ct = E.centre(1);
  const Cy = new THREE.Vector3().copy(o).addScaledVector(d, Hc).addScaledVector(u, ct[0]).addScaledVector(v, ct[1]);
  const NPH = 14, PHMAX = 82 * Math.PI / 180;
  const RY = new Float32Array(NPH * NTH), cnt = new Uint16Array(NPH * NTH);
  for (const i of cand) {
    const x = B.P[i * 3] - Cy.x, y = B.P[i * 3 + 1] - Cy.y, z = B.P[i * 3 + 2] - Cy.z;
    if (y < -0.005) continue;
    const hz = Math.hypot(x, z), ph = Math.atan2(y, hz);
    if (ph > PHMAX) continue;
    const th = (Math.atan2(x, z) + TAU) % TAU;             // 0 = front (+Z), pi/2 = his left (+X)
    const a = Math.min(NPH - 1, Math.floor(ph / PHMAX * NPH)), bb = Math.floor(th / TAU * NTH) % NTH;
    const r = Math.hypot(hz, y);
    const k = a * NTH + bb;
    if (r > RY[k]) RY[k] = r;
    cnt[k]++;
  }
  // the neck: its radius round its own axis, a hand above the neck joint
  // (the neck's skin may be led by the Neck or the Head bone: a ring of either,
  // a few centimetres above the neck joint; its 60th-percentile radius)
  const neckIds = pick(B, ["Neck", "Head"], (x, y) => y > neck.y + 0.01 && y < neck.y + 0.07);
  let ncx = neck.x, ncz = neck.z, nr = 0.065;
  if (neckIds.length > 8) {
    let sx = 0, sz = 0; for (const i of neckIds) { sx += B.P[i * 3]; sz += B.P[i * 3 + 2]; }
    ncx = sx / neckIds.length; ncz = sz / neckIds.length;
    const ds = neckIds.map((i) => Math.hypot(B.P[i * 3] - ncx, B.P[i * 3 + 2] - ncz)).sort((a, b) => a - b);
    nr = clampN(ds[Math.floor(ds.length * 0.6)], 0.045, 0.08);
  }
  // how high each column of the yoke goes: to its highest measured bin that
  // is still outside a collar 2.2 cm off the neck (empty bins in between —
  // a sparse slab of the mesh — are bridged, not taken for the end)
  const phTop = new Float32Array(NTH);
  for (let j = 0; j < NTH; j++) {
    const th = (j + 0.5) / NTH * TAU;
    let top = 0;
    for (let a = 0; a < NPH; a++) {
      const k = a * NTH + j;
      if (cnt[k] < 1) continue;
      const ph = (a + 0.5) / NPH * PHMAX, r = RY[k];
      const px = Cy.x + Math.sin(th) * Math.cos(ph) * r, pz = Cy.z + Math.cos(th) * Math.cos(ph) * r;
      if (Math.hypot(px - ncx, pz - ncz) < nr + 0.012) break;
      top = (a + 1) / NPH * PHMAX;
    }
    phTop[j] = top;
  }
  DIAG.lorica = { slug: B.slug, yHem: +yHem.toFixed(3), yArm: +yArm.toFixed(3), neck: { x: +ncx.toFixed(3), z: +ncz.toFixed(3), r: +nr.toFixed(3), n: neckIds.length },
    centre: [+Cy.x.toFixed(3), +Cy.y.toFixed(3), +Cy.z.toFixed(3)], phTopDeg: Array.from(phTop, (x) => Math.round(x * 57.3)) };
  // fill and smooth the yoke radii; join them to the barrel's top ring
  for (let j = 0; j < NTH; j++) {
    const th = (j + 0.5) / NTH * TAU, r0 = E.radius(1, th);
    let last = r0;
    for (let a = 0; a < NPH; a++) {
      const k = a * NTH + j;
      if (cnt[k] >= 1 && RY[k] > 0) last = RY[k]; else RY[k] = last;
      if (a < 2) RY[k] = Math.max(RY[k], r0 * (a === 0 ? 1 : 0.97));
    }
  }
  smoothGrid(RY, NPH, NTH, true);
  // the neckline is a smooth curve: gaps filled from the neighbours, spikes
  // cut, then a circular blur (a jagged top edge stood the shoulder scales up)
  for (let pass = 0; pass < 3; pass++) {
    const t = phTop.slice();
    for (let j = 0; j < NTH; j++) if (t[j] < 0.05) t[j] = 0.8 * Math.max(t[(j + NTH - 1) % NTH], t[(j + 1) % NTH]);
    for (let j = 0; j < NTH; j++) phTop[j] = Math.min(t[j], (t[(j + NTH - 1) % NTH] + 2 * t[j] + t[(j + 1) % NTH]) / 4 + 0.03);
  }
  for (let pass = 0; pass < 4; pass++) {
    const t = phTop.slice();
    for (let j = 0; j < NTH; j++) { let s = 0; for (let k = -2; k <= 2; k++) s += t[(j + k + NTH) % NTH] * (3 - Math.abs(k)); phTop[j] = s / 9; }
  }
  // E's angle runs from u (+Z) toward v (+X): the same convention as the yoke's
  const yokeR = (th, ph) => {
    const fa = clampN(ph / PHMAX * NPH - 0.5, 0, NPH - 1.001), a0 = Math.floor(fa), ta = fa - a0;
    const fj = ((((th / TAU) * NTH - 0.5) % NTH) + NTH) % NTH, j0 = Math.floor(fj), j1 = (j0 + 1) % NTH, tj = fj - j0;
    const r = (a) => RY[a * NTH + j0] * (1 - tj) + RY[a * NTH + j1] * tj;
    return r(a0) * (1 - ta) + r(Math.min(NPH - 1, a0 + 1)) * ta;
  };
  const topAt = (th) => {
    const fj = ((((th / TAU) * NTH - 0.5) % NTH) + NTH) % NTH, j0 = Math.floor(fj), j1 = (j0 + 1) % NTH, tj = fj - j0;
    return phTop[j0] * (1 - tj) + phTop[j1] * tj;
  };
  /** The surface: vv 0..1 the barrel (hem to armpits), 1..2 the yoke. */
  const S = (out, th, vv, off) => {
    if (vv <= 1) return E.point(out, vv, th, off);
    const ph = (vv - 1) * topAt(th);
    const rb = E.radius(1, th);
    const w = smooth01((vv - 1) / 0.35);
    const r = (1 - w) * rb + w * yokeR(th, ph) + off;
    return out.set(Cy.x + Math.sin(th) * Math.cos(ph) * r, Cy.y + Math.sin(ph) * r, Cy.z + Math.cos(th) * Math.cos(ph) * r);
  };
  const b = new Build(), p = new THREE.Vector3(), q = new THREE.Vector3();
  // --- the leather backing
  const VB = [];
  const nb = Math.max(6, Math.round(Hc / 0.02)), ny = 10;
  for (let i = 0; i <= nb; i++) VB.push(i / nb);
  for (let i = 1; i <= ny; i++) VB.push(1 + i / ny);
  const back = [];
  for (const vv of VB) for (let j = 0; j < NTH; j++) back.push(b.v(S(p, j / NTH * TAU, vv, 0.0085), [0.55, 0.47, 0.4]));
  b.grid("leather", back, VB.length, NTH, true, false);
  // --- the scales, row by row from the neckline down: each hangs from its
  // top edge, its lower edge lifted over the row below
  const ROW = 0.0185, SCH = 0.033, SCW = 0.025;
  // arc length of the yoke's front column, for the yoke's row count
  let yArc = 0; { let prev = S(new THREE.Vector3(), 0, 1, 0); for (let k = 1; k <= 20; k++) { const c = S(new THREE.Vector3(), 0, 1 + k / 20, 0); yArc += c.distanceTo(prev); prev = c; } }
  const rowsY = Math.max(3, Math.round(yArc / ROW)), rowsC = Math.max(4, Math.round(Hc / ROW));
  const rowsV = [];
  // (the top row hangs from just under the neckline: the leather backing shows
  // as a collar band above it)
  for (let k = rowsY; k >= 1; k--) rowsV.push(1 + k / rowsY * 0.93);
  for (let k = rowsC; k >= 1; k--) rowsV.push(k / rowsC);
  const M = 192, ring = Array.from({ length: M + 1 }, () => new THREE.Vector3()), cum = new Float32Array(M + 1);
  const T = new THREE.Vector3(), D = new THREE.Vector3(), N = new THREE.Vector3(), axisP = new THREE.Vector3();
  rowsV.forEach((vv, r) => {
    for (let m = 0; m <= M; m++) { S(ring[m], m / M * TAU, vv, 0.012); if (m) cum[m] = cum[m - 1] + ring[m].distanceTo(ring[m - 1]); }
    const L = cum[M], n = Math.max(12, Math.round(L / SCW)), w = L / n * 1.06;
    for (let s = 0; s < n; s++) {
      const target = ((s + (r % 2 ? 0.5 : 0)) / n) * L;
      let m = 1; while (m < M && cum[m] < target) m++;
      const th = ((m - 1) + (target - cum[m - 1]) / Math.max(1e-6, cum[m] - cum[m - 1])) / M * TAU;
      const P0 = S(new THREE.Vector3(), th, vv, 0.012);
      T.copy(S(p, th + 0.01, vv, 0.012)).sub(S(q, th - 0.01, vv, 0.012)).normalize();
      D.copy(S(p, th, vv - 0.02, 0.012)).sub(S(q, th, vv + 0.02, 0.012)).normalize();          // down the surface
      N.crossVectors(T, D).normalize();
      axisP.set(Cy.x, P0.y, Cy.z);
      if (N.dot(_w.copy(P0).sub(axisP)) < 0) N.negate();
      D.crossVectors(N, T).normalize();
      if (D.y > 0) D.negate();
      // scale outline (x across, y down from the top edge, z lift)
      const tint = 0.9 + (hash(r * 131 + s * 17.7) - 0.5) * 0.22;
      const warm = 0.96 + (hash(r * 71 + s * 3.1) - 0.5) * 0.08;
      const pts = [[-0.5, 0, 0], [0.5, 0, 0], [0.5, 0.52, 0.0022], [0.33, 0.84, 0.0034], [0, 1, 0.0042], [-0.33, 0.84, 0.0034], [-0.5, 0.52, 0.0022], [0, 0.5, 0.0036]];
      const vid = pts.map(([x, y, z], k) => {
        const c = k === 4 ? 0.78 : k === 7 ? 1.12 : 1;
        return b.v(_w.copy(P0).addScaledVector(T, x * w).addScaledVector(D, y * SCH).addScaledVector(N, z), [tint * c, tint * c * warm * 0.98, tint * c * warm * 0.9]);
      });
      const c = vid[7];
      for (let k = 0; k < 7; k++) b.tri("metal", vid[k], c, vid[(k + 1) % 7]);
    }
  });
  return finish(B, b, new Grid(B, cand), "bronze");
}

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

/** Geometry of one piece on one body (built once, shared). */
function pieceGeometry(lib, piece, opts) {
  const key = piece + (piece === "manica" && opts.overLorica ? "+l" : "");
  const cache = lib._armourGeo || (lib._armourGeo = new Map());
  if (cache.has(key)) return cache.get(key);
  const B = bodyData(lib);
  let g = null;
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  if (piece === "ocreae") g = buildOcreae(B);
  else if (piece === "manica") g = buildManica(B, !!opts.overLorica);
  else if (piece === "lorica") g = buildLorica(B);
  if (g) g.userData.buildMs = +((typeof performance !== "undefined" ? performance.now() : 0) - t0).toFixed(1);
  cache.set(key, g);
  return g;
}

/**
 * Put `pieces` (any of "manica", "ocreae", "lorica") on a CastActor. Returns
 * { name, pieces, meshes } (actor.kit.armour) or null when nothing was worn.
 */
export function wearArmour(actor, pieces) {
  const want = ARMOUR_PIECES.filter((p) => pieces && pieces.includes(p));
  if (!want.length || !actor || !actor.mesh) return null;
  const M = mats(), body = actor.mesh;
  const meshes = [];
  for (const piece of want) {
    const g = pieceGeometry(actor.lib, piece, { overLorica: want.includes("lorica") });
    if (!g) continue;
    const [metal] = g.userData.materials;
    const m = new THREE.SkinnedMesh(g, [M[metal], M.leather]);
    m.name = "armour_" + piece;
    m.position.copy(body.position); m.quaternion.copy(body.quaternion); m.scale.copy(body.scale);
    m.bind(body.skeleton, body.bindMatrix);
    m.castShadow = true; m.receiveShadow = true;
    m.frustumCulled = false;                 // (skinned bounds come from the bind pose, as the body's)
    body.parent.add(m);
    meshes.push(m);
  }
  return meshes.length ? { name: want.join("+"), pieces: want, meshes } : null;
}

/** Diagnostics: per piece, triangles and build time on this body. */
export function armourInfo(lib) {
  const out = {};
  for (const [k, g] of (lib && lib._armourGeo) || []) out[k] = g ? { tris: g.index.count / 3, verts: g.attributes.position.count, ms: g.userData.buildMs } : null;
  return out;
}
