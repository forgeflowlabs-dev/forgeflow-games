// GENESIS — the ground's lattice in the shadow maps (stage 1, fps-land).
//
// A ground patch went into every shadow cascade with its full 1,216 triangles, whatever a cascade's texel is (0.11 m to
// 1.35 m on the ground): most of them were far smaller than one texel. Here each patch knows how far its surface moves
// when only every 2nd, 4th or 8th lattice point is kept (patchStepError: the shadow caster's own vertex shader, done on
// the CPU from the same field textures), and a cascade takes the coarsest step that stays within a QUARTER of its own
// texel: the shadow's edge cannot move by more than that, a sixth of the cascade's normal offset (1.5 texels, lights.ts),
// so nothing lit turns dark either. The steps share one static index buffer over the pages' own vertices; the skirts stay
// (at the same step), so neighbours with different steps need no stitching: a gap is at most a quarter texel high and
// has a skirt behind it. `?shstep=0` = every patch with its full lattice.

import { BufferGeometry, Uint16BufferAttribute } from 'three';
import { perfSwitch } from '../perfswitch.ts';
import { CURVE_ALPHA } from '../../sim/grid/surface.ts';
import { BOUNDARY, NPTS, NSKIRT, NVERT, PATCH_RES, ptIndex } from './patchbuild.ts';

const R = PATCH_RES;
export const SH_STEP = perfSwitch('shstep');
/** the coarsest step (log2) */
export const STEP_MAX = 3;
/** how far the stepped ground may leave the full one, in the cascade's texels */
export const STEP_TEXEL = 0.25;

/** the CPU side of the field textures the caster's vertex shader reads (RGBA per cell) */
export interface ShapeFields { A: ArrayLike<number>; G: ArrayLike<number>; D: ArrayLike<number>; M1: ArrayLike<number> }

// ───────────────────────────── the index ─────────────────────────────

/** the triangles of one patch at step 2^s: the lattice, then the skirt */
export function stepTriangles(s: number): number[] {
  const st = 1 << s, out: number[] = [];
  for (let j = 0; j < R; j += st) for (let i = 0; i + j < R; i += st) {
    out.push(ptIndex(i, j), ptIndex(i + st, j), ptIndex(i, j + st));
    if (i + j < R - st) out.push(ptIndex(i + st, j), ptIndex(i + st, j + st), ptIndex(i, j + st));
  }
  for (let k = 0; k < NSKIRT; k += st) {
    const k1 = (k + st) % NSKIRT;
    const p0 = ptIndex(BOUNDARY[k][0], BOUNDARY[k][1]), p1 = ptIndex(BOUNDARY[k1][0], BOUNDARY[k1][1]);
    out.push(p0, NPTS + k, p1, p1, NPTS + k, NPTS + k1);
  }
  return out;
}

export interface StepIndex { attr: Uint16BufferAttribute; first: number[]; count: number[] }
let shared: StepIndex | null = null;
/** one index buffer for every page: each step for each of a page's `slots`; slot k's range starts at first + k * count */
export function stepIndex(slots: number): StepIndex {
  if (shared) return shared;
  const lists = Array.from({ length: STEP_MAX + 1 }, (_, s) => stepTriangles(s));
  const first: number[] = [], count: number[] = [];
  let n = 0;
  for (const t of lists) { first.push(n); count.push(t.length); n += t.length * slots; }
  const idx = new Uint16Array(n);
  lists.forEach((t, s) => { for (let q = 0; q < slots; q++) for (let i = 0; i < t.length; i++) idx[first[s] + q * t.length + i] = q * NVERT + t[i]; });
  shared = { attr: new Uint16BufferAttribute(idx, 1), first, count };
  return shared;
}

/** a page's vertex buffers under the steps' index (the attributes are the page's own objects: nothing is copied) */
export function stepGeometry(page: BufferGeometry, slots: number): BufferGeometry {
  const g = new BufferGeometry();
  for (const name of Object.keys(page.attributes)) g.setAttribute(name, page.getAttribute(name));
  g.setIndex(stepIndex(slots).attr);
  return g;
}

// ───────────────────────────── the error ─────────────────────────────

/** for each lattice point and step 1..STEP_MAX that leaves it out: point, its three kept neighbours, their weights */
interface Lost { v: Uint16Array; a: Uint16Array; b: Uint16Array; c: Uint16Array; wa: Float32Array; wb: Float32Array; wc: Float32Array }
const lost: Lost[] = [];
for (let s = 1; s <= STEP_MAX; s++) {
  const st = 1 << s, rows: number[][] = [];
  for (let j = 0; j <= R; j++) for (let i = 0; i + j <= R; i++) {
    if (i % st === 0 && j % st === 0) continue;
    // (a point on the long border belongs to the cell inside it)
    let i0 = i - (i % st), j0 = j - (j % st);
    if (i0 + j0 >= R) { if (i % st === 0) i0 -= st; else j0 -= st; }
    const u = (i - i0) / st, w = (j - j0) / st;
    if (u + w <= 1) rows.push([ptIndex(i, j), ptIndex(i0, j0), ptIndex(i0 + st, j0), ptIndex(i0, j0 + st), 1 - u - w, u, w]);
    else rows.push([ptIndex(i, j), ptIndex(i0 + st, j0), ptIndex(i0 + st, j0 + st), ptIndex(i0, j0 + st), 1 - w, u + w - 1, 1 - u]);
  }
  const col = (k: number): number[] => rows.map((r) => r[k]);
  lost.push({ v: Uint16Array.from(col(0)), a: Uint16Array.from(col(1)), b: Uint16Array.from(col(2)), c: Uint16Array.from(col(3)), wa: Float32Array.from(col(4)), wb: Float32Array.from(col(5)), wc: Float32Array.from(col(6)) });
}
/** the two parent lattice points each point morphs to (itself twice for a kept one): patchbuild.ts morphNeighbours */
const par1 = new Uint16Array(NPTS), par2 = new Uint16Array(NPTS);
for (let j = 0; j <= R; j++) for (let i = 0; i + j <= R; i++) {
  const v = ptIndex(i, j), oi = i & 1, oj = j & 1;
  par1[v] = oi ? (oj ? ptIndex(i + 1, j - 1) : ptIndex(i - 1, j)) : oj ? ptIndex(i, j - 1) : v;
  par2[v] = oi ? (oj ? ptIndex(i - 1, j + 1) : ptIndex(i + 1, j)) : oj ? ptIndex(i, j + 1) : v;
}

const own = new Float32Array(NPTS), even = new Float32Array(NPTS), par = new Float32Array(NPTS), add = new Float32Array(NPTS);

/** the page attributes the error needs, and where the patch's vertices start in them */
export interface PatchVerts { position: ArrayLike<number>; aCells: ArrayLike<number>; aMisc: ArrayLike<number>; aN1m: ArrayLike<number>; start: number }

/**
 * How far (m) the patch's shadow-casting surface moves at steps 2, 4, 8 (out[0..2]), wherever it stands between its own
 * shape and its parent's (the geomorph), and out[3] = the largest distance between those two shapes (the morph differs a
 * little across a coarse triangle: stepError adds its share).
 */
export function patchStepError(p: PatchVerts, f: ShapeFields, radius: number, spacing: number, out: Float32Array): void {
  const { position: P, aCells: C, aMisc: M, aN1m: N, start } = p;
  const { A, G, D, M1 } = f;
  const bendK = CURVE_ALPHA * radius;
  let split = 0;
  for (let v = 0; v < NPTS; v++) {
    const q = (start + v) * 4, d = (start + v) * 3;
    const a = C[q] * 4, b = C[q + 1] * 4, c = C[q + 2] * 4, wb = C[q + 3], wc = M[q], wa = 1 - wb - wc;
    const x = P[d], y = P[d + 1], z = P[d + 2];
    const s = A[a] * wa + A[b] * wb + A[c] * wc + bendK * (
      (G[a] * x + G[a + 1] * y + G[a + 2] * z + G[a + 3]) * wa + (G[b] * x + G[b + 1] * y + G[b + 2] * z + G[b + 3]) * wb + (G[c] * x + G[c + 1] * y + G[c + 2] * z + G[c + 3]) * wc);
    const rough = A[a + 1] * wa + A[b + 1] * wb + A[c + 1] * wc, dune = D[a] * wa + D[b] * wb + D[c] * wc;
    // (terrainmat DEPTH_VERT: soft ground casts from under its own relief; lava stands on the ground)
    const t = Math.min(1, Math.max(0, (rough - 0.55) / 0.35));
    add[v] = Math.max(0, M1[a] * wa + M1[b] * wb + M1[c] * wc) - 3 * rough * (1 - t * t * (3 - 2 * t));
    own[v] = s + M[q + 1] * rough + M[q + 3] * dune;
    // (a kept point morphs to itself with its parent's detail: aN1m.yz)
    even[v] = s + N[q + 1] * rough + N[q + 2] * dune;
  }
  for (let v = 0; v < NPTS; v++) {
    const e = 0.5 * (even[par1[v]] + even[par2[v]]), df = Math.abs(e - own[v]);
    if (df > split) split = df;
    par[v] = e + add[v]; own[v] += add[v];
  }
  for (let s = 0; s < STEP_MAX; s++) {
    const L = lost[s], n = L.v.length;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const v = L.v[i], a = L.a[i], b = L.b[i], c = L.c[i], wa = L.wa[i], wb = L.wb[i], wc = L.wc[i];
      const e0 = Math.abs(own[v] - own[a] * wa - own[b] * wb - own[c] * wc), e1 = Math.abs(par[v] - par[a] * wa - par[b] * wb - par[c] * wc);
      if (e0 > m) m = e0;
      if (e1 > m) m = e1;
    }
    // (and the planet's own roundness under a longer chord)
    const l = spacing * (2 << s);
    out[s] = m + (l * l) / (6 * radius);
  }
  out[3] = split;
}

/**
 * the coarsest step (log2) a cascade with this texel may take. `morph` = the camera distance the geomorph runs over
 * (m; Infinity for the coarsest level), `sil` = the silhouette boost (uMorph.w): the morph's change across a coarse
 * triangle, times what the morph moves, counts as error too
 */
export function stepFor(err: Float32Array, texel: number, spacing: number, morph: number, sil: number): number {
  const lim = STEP_TEXEL * texel;
  for (let s = STEP_MAX; s > 0; s--) {
    const dm = Math.min(1, (1.5 * (1 + 3 * sil) * spacing * (1 << s)) / morph);
    if (err[s - 1] + err[3] * dm <= lim) return s;
  }
  return 0;
}
