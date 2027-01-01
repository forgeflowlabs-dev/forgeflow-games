// GENESIS — the sea sheet's own lattice (stage 1, frame rate with the same picture).
//
// WHY: the water sheet was drawn with the terrain's lattice: triangles 1.5 pixels wide over an almost flat sea. With 4x
// MSAA every triangle a pixel touches runs the whole water shader (the frame's costliest: ~40 texture reads): 2.3-2.5
// runs a pixel, more than half of them on edges between triangles of the same flat surface.
//
// WHAT: the sheet still draws the terrain page's own vertices (WATER_SHARE: no copy), but through an index buffer of its
// own that joins every 2nd, 4th or 8th lattice vertex where the surface between them is flat to within a quarter pixel:
//   - the planet's own curvature under an edge e (e^2 / 8R), the Gerstner waves the vertices displace (they fade out by
//     231 m), and the water level's own bends (tide, surge, a river's fall) are each bounded, in pixels at the patch's
//     nearest point (seaErrorPx);
//   - shallow and shore patches take at most every 2nd vertex (their triangles are ~3 pixels: the shore line itself is
//     drawn per pixel from the depth buffer), rapids and cascades none;
//   - an edge between two patches takes the finer of the two steps, on both sides, in metres (so a coarse patch beside
//     a finer LOD level too): no cracks, no T-junctions. Even lattice vertices never move by the geomorph, so a stepped
//     edge is exactly the coarser lattice's edge.
// The wave shading does not come from the lattice any more (oceanfast.ts SEA_PIX: the waves' normals per pixel).
// The index buffer also leaves out the terrain's skirts (192 triangles of zero area per patch on the water).
//
// `?seastep=0` = every lattice vertex, as before (needs seapix, oceanfast.ts: `?seapix=0` turns both off).
// `?seahorizon=0` = patches beyond the sea's own horizon are drawn again. `?bedhide=0` = so is ground no eye ray reaches.

import { BufferGeometry, Uint16BufferAttribute, type Vector3 } from 'three';
import { perfNum, perfNumEff, perfSwitch } from '../perfswitch.ts';
import { NVERT, PATCH_RES, ptIndex } from './patchbuild.ts';
import type { ChunkLOD, Patch } from './chunks.ts';
import type { IcoGrid } from '../../sim/grid/icogrid.ts';

const R = PATCH_RES;
/** the water waves shaded per pixel (oceanfast.ts); the coarser lattice needs it */
export const SEA_PIX = perfSwitch('seapix') && perfNumEff('wfast', 3) === 3;
export const SEA_STEP = perfSwitch('seastep') && SEA_PIX;
/** patches wholly beyond the sea's horizon are not drawn */
export const SEA_HORIZON = perfSwitch('seahorizon');
/** ground patches no ray through the water can reach are not drawn (ChunkLOD.select; the rule is the terrain shader's own DEEPBED) */
export const BED_HIDE = perfSwitch('bedhide') && perfNumEff('deepbed', 1) === 1 && perfSwitch('water') && perfSwitch('watershare');
/** (probes) one step for every sheet: 1, 2, 4 or 8 */
const FORCE = perfNum('seaforce');
/** the coarsest step (log2) */
export const SEA_MAX = 3;
/** how far (px) the stepped sheet may leave the full lattice's, at the patch's nearest point */
export const SEA_PX = 0.25;

// ───────────────────────────── index variants ─────────────────────────────
// A variant = the interior step (log2 s) and the step of each of the three edges (log2 e, edge order: a-b, b-c, c-a).
// e <= s, except that a full-lattice patch (s = 1) beside a coarser LOD level may take its edge at step 2.

/** variant key */
const vkey = (s: number, e0: number, e1: number, e2: number): number => ((s * 4 + e0) * 4 + e1) * 4 + e2;

/** the triangles of one variant (lattice vertex ids), wound as the terrain's */
export function seaTriangles(s: number, edges: readonly [number, number, number]): number[] {
  const st = 1 << s, out: number[] = [];
  const push = (a: [number, number], b: [number, number], c: [number, number]): void => {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (area === 0) return;
    if (area > 0) out.push(ptIndex(a[0], a[1]), ptIndex(b[0], b[1]), ptIndex(c[0], c[1]));
    else out.push(ptIndex(a[0], a[1]), ptIndex(c[0], c[1]), ptIndex(b[0], b[1]));
  };
  // which patch edge two lattice points share: 0 = a-b (j = 0), 1 = b-c (i + j = R), 2 = c-a (i = 0); -1 = inside
  const edgeOf = (p: [number, number], q: [number, number]): number =>
    p[1] === 0 && q[1] === 0 ? 0 : p[0] + p[1] === R && q[0] + q[1] === R ? 1 : p[0] === 0 && q[0] === 0 ? 2 : -1;
  // s = 1 with a step-2 edge: the edge's odd vertices collapse onto a neighbour along it
  const snap = (p: [number, number]): [number, number] => {
    if (st !== 1) return p;
    if (p[1] === 0 && edges[0] === 1 && p[0] % 2) return [p[0] - 1, 0];
    if (p[0] + p[1] === R && edges[1] === 1 && p[1] % 2) return [p[0] + 1, p[1] - 1];
    if (p[0] === 0 && edges[2] === 1 && p[1] % 2) return [0, p[1] + 1];
    return p;
  };
  /** the points from p to q (both included) at the shared edge's step */
  const along = (p: [number, number], q: [number, number]): [number, number][] => {
    const k = edgeOf(p, q);
    const e = k < 0 ? st : Math.min(st, 1 << edges[k]);
    const n = st / e, pts: [number, number][] = [];
    for (let i = 0; i <= n; i++) pts.push([p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n]);
    return pts;
  };
  const tri = (a: [number, number], b: [number, number], c: [number, number]): void => {
    if (st === 1) { push(snap(a), snap(b), snap(c)); return; }
    // (at most two of a cell's sides lie on the patch's border while the step is under the patch's size: rotate the
    // cell so that its unsplit side is b-c, then zip the two chains a..b and a..c together)
    let p = a, q = b, r = c;
    for (let i = 0; i < 3 && along(q, r).length > 2; i++) { const t = p; p = q; q = r; r = t; }
    const u = along(p, q), v = along(p, r);
    push(p, u[1], v[1]);
    let i = 1, j = 1;
    while (i < u.length - 1 || j < v.length - 1) {
      const stepU = j >= v.length - 1 || (i < u.length - 1 && (i + 1) * (v.length - 1) <= (j + 1) * (u.length - 1));
      if (stepU) { push(u[i], u[i + 1], v[j]); i++; } else { push(u[i], v[j + 1], v[j]); j++; }
    }
  };
  for (let j = 0; j < R; j += st) {
    for (let i = 0; i + j < R; i += st) {
      tri([i, j], [i + st, j], [i, j + st]);
      if (i + j < R - st) tri([i + st, j], [i + st, j + st], [i, j + st]);
    }
  }
  return out;
}

export interface SeaIndex {
  attr: Uint16BufferAttribute;
  /** by variant key: the first index for slot 0 and the count; slot k's range starts at first + k * count */
  first: Int32Array;
  count: Int32Array;
}

let shared: SeaIndex | null = null;
/** the one index buffer of every water sheet: each variant for each of a page's `slots` (all pages have one layout) */
export function seaIndex(slots: number): SeaIndex {
  if (shared) return shared;
  const first = new Int32Array(256).fill(-1), count = new Int32Array(256);
  const lists: { k: number; t: number[] }[] = [];
  let n = 0;
  for (let s = 0; s <= SEA_MAX; s++) {
    const top = s === 0 ? 1 : s;
    for (let e0 = 0; e0 <= top; e0++) for (let e1 = 0; e1 <= top; e1++) for (let e2 = 0; e2 <= top; e2++) {
      const t = seaTriangles(s, [e0, e1, e2]);
      const k = vkey(s, e0, e1, e2);
      first[k] = n; count[k] = t.length;
      n += t.length * slots;
      lists.push({ k, t });
    }
  }
  const idx = new Uint16Array(n);
  for (const { k, t } of lists) for (let q = 0; q < slots; q++) {
    const o = first[k] + q * t.length, v = q * NVERT;
    for (let i = 0; i < t.length; i++) idx[o + i] = v + t[i];
  }
  shared = { attr: new Uint16BufferAttribute(idx, 1), first, count };
  return shared;
}

/** a page's vertex buffers under the sea sheet's index (the attributes are the page's own objects: nothing is copied) */
export function seaGeometry(page: BufferGeometry, slots: number): BufferGeometry {
  const g = new BufferGeometry();
  for (const name of Object.keys(page.attributes)) g.setAttribute(name, page.getAttribute(name));
  g.setIndex(seaIndex(slots).attr);
  return g;
}

/** free the sheet's vertex array objects without touching the page's buffers or the shared index */
export function disposeSeaGeometry(g: BufferGeometry): void {
  for (const name of Object.keys(g.attributes)) g.deleteAttribute(name);
  g.setIndex(null);
  g.dispose();
}

// ───────────────────────────── the step ─────────────────────────────

/** the Gerstner waves of ocean.ts WAVES_GLSL: wavelength (m), amplitude at a sea state of 1 (m) */
export const GERSTNER: readonly (readonly [L: number, A: number])[] = [[21, 0.27], [13, 0.2], [8.5, 0.14], [5.3, 0.09]];

/** (px) the most the sheet can leave the full lattice's between vertices `e` metres apart, seen from `d` metres */
export function seaErrorPx(e: number, d: number, pxPerRad: number, radius: number, sea: number, rise: number, flat = 0): number {
  let m = Math.max(0, e * e - flat * flat) / (8 * radius);
  for (const [L, A] of GERSTNER) {
    const x = Math.min(1, Math.max(0, (d - 5 * L) / (6 * L)));
    const amp = A * sea * (1 - x * x * (3 - 2 * x));
    if (amp > 0) m += amp * (e < L ? 1 - Math.cos((Math.PI * e) / L) : 2);
  }
  // the level is linear over a cell (~50 m): an edge that crosses a bend cuts it by at most a quarter of the bend
  m += 0.25 * rise * Math.min(1, e / 50);
  return (m * pxPerRad) / Math.max(d, 1e-3);
}

/** what a patch's cells say about its water, kept until the fields change */
interface SeaPatch {
  version: number;
  /** the least depth (m) of its cells (negative: a dry one), the spread of their levels, the strongest current */
  depth: number;
  rise: number;
  flow: number;
  sea: number;
  /** its three edges and, where an edge is half of a coarser patch's edge, that one (-1: none) */
  edges: Int32Array;
  /** this frame: log2 of its step, and the frame it was drawn */
  s: number;
  frame: number;
}

export interface SeaFields {
  surface: ArrayLike<number> | null;
  waterLevel: Float32Array;
  waterDepth: Float32Array;
  geomVersion: number;
  /** RGBA, cell c at c * 4: flow velocity xyz */
  flow: Float32Array | null;
  /** RGBA, cell c at c * 4: wind in yzw */
  wind: Float32Array | null;
}

/** edge midpoints on a grid fine enough to tell any two apart, offset so that no lattice point sits on a cell's border */
const Q = 16384;

export class SeaSheet {
  private readonly info = new WeakMap<Patch, SeaPatch>();
  private readonly ids = new Map<number, number>();
  /** per edge id: the finest step asked by patches whose own edge it is, and by patches one level finer along it */
  private own = new Float32Array(4096);
  private fine = new Float32Array(4096);
  private ownAt = new Int32Array(4096);
  private fineAt = new Int32Array(4096);
  private tick = 0;
  /** (probes, tests) sheets drawn per log2 step, and their triangles */
  stats = { steps: [0, 0, 0, 0], triangles: 0 };

  private edgeId(lod: ChunkLOD, face: number, x: number, y: number): number {
    const g = lod.grid, fc = g.faceCorners, n = g.n, o = face * 9, u = x / n, v = y / n;
    const px = fc[o] + (fc[o + 3] - fc[o]) * u + (fc[o + 6] - fc[o]) * v;
    const py = fc[o + 1] + (fc[o + 4] - fc[o + 1]) * u + (fc[o + 7] - fc[o + 1]) * v;
    const pz = fc[o + 2] + (fc[o + 5] - fc[o + 2]) * u + (fc[o + 8] - fc[o + 2]) * v;
    const l = 1 / Math.hypot(px, py, pz);
    const q = (t: number): number => Math.floor((t * l + 1.0003713) * Q);
    const key = (q(px) * 40000 + q(py)) * 40000 + q(pz);
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.ids.size;
      this.ids.set(key, id);
      if (id >= this.own.length) {
        const grow = <T extends Float32Array | Int32Array>(a: T, b: T): T => { b.set(a as never); return b; };
        const m = this.own.length * 2;
        this.own = grow(this.own, new Float32Array(m)); this.fine = grow(this.fine, new Float32Array(m));
        this.ownAt = grow(this.ownAt, new Int32Array(m)); this.fineAt = grow(this.fineAt, new Int32Array(m));
      }
    }
    return id;
  }

  /** a patch's edges (own, then the coarser one each lies on) by their midpoints on the sphere: the same id from both sides */
  private edgesOf(lod: ChunkLOD, p: Patch): Int32Array {
    const out = new Int32Array(6).fill(-1);
    const c = [p.a, p.b, p.c], size = lod.grid.n / (1 << p.level);
    for (let k = 0; k < 3; k++) {
      const u = c[k], v = c[(k + 1) % 3];
      out[k] = this.edgeId(lod, p.face, (u[0] + v[0]) / 2, (u[1] + v[1]) / 2);
      if (p.level === 0) continue;
      const di = Math.round((v[0] - u[0]) / size) & 1, dj = Math.round((v[1] - u[1]) / size) & 1;
      // the end of this edge that is the midpoint of a coarser edge running the same way
      for (const w of [u, v]) {
        const I = Math.round(w[0] / size) & 1, J = Math.round(w[1] / size) & 1;
        if (I === di && J === dj) out[3 + k] = this.edgeId(lod, p.face, w[0], w[1]);
      }
    }
    return out;
  }

  private read(lod: ChunkLOD, p: Patch, f: SeaFields): SeaPatch {
    let q = this.info.get(p);
    if (!q) {
      q = { version: NaN, depth: 0, rise: 0, flow: 0, sea: 1, edges: this.edgesOf(lod, p), s: 0, frame: -1 };
      this.info.set(p, q);
    }
    if (q.version === f.geomVersion) return q;
    q.version = f.geomVersion;
    const cells = p.vcells ?? p.cells;
    let d = Infinity, lo = Infinity, hi = -Infinity, fl = 0, w2 = 0;
    const S = f.surface, F = f.flow, D = f.wind;
    if (cells) for (let i = 0; i < cells.length; i++) {
      const c = cells[i], l = f.waterLevel[c];
      const dep = f.waterDepth[c] > 0.02 ? l - (S ? S[c] : 0) : -1;
      if (dep < d) d = dep;
      if (l < lo) lo = l;
      if (l > hi) hi = l;
      if (F) fl = Math.max(fl, F[c * 4] * F[c * 4] + F[c * 4 + 1] * F[c * 4 + 1] + F[c * 4 + 2] * F[c * 4 + 2]);
      if (D) w2 = Math.max(w2, D[c * 4 + 1] * D[c * 4 + 1] + D[c * 4 + 2] * D[c * 4 + 2] + D[c * 4 + 3] * D[c * 4 + 3]);
    }
    q.depth = Number.isFinite(d) ? d : -1;
    q.rise = hi >= lo ? hi - lo : 0;
    q.flow = Math.sqrt(fl);
    q.sea = Math.min(2.2, Math.max(0.3, Math.sqrt(w2) / 7));
    return q;
  }

  /** log2 of the coarsest step a patch may take on its own */
  want(lod: ChunkLOD, p: Patch, q: SeaPatch, d: number, pxPerRad: number, wind: number): number {
    if (FORCE) return Math.min(SEA_MAX, Math.max(0, Math.round(Math.log2(FORCE))));
    let top = SEA_MAX;
    if (q.depth < 5) {
      // a shore or shallows: the sheet follows the ground's bumps (ocean.ts drape) and the level its cells' bends
      top = q.flow > 0.4 && q.rise > 1 ? 0 : 1;
    }
    const sp = lod.spacing(p.level);
    for (let s = top; s > 0; s--) {
      // (a lattice edge on the sphere is up to 1.3 x the mean spacing, near the middle of an icosahedron face)
      const e = sp * (1 << s) * 1.3;
      // the cells are ~50 m apart: the fields the vertices carry (depth, current, colour of the water) stay sampled
      if (e > 78) continue;
      if (seaErrorPx(e, d, pxPerRad, lod.radius, q.sea * wind, s === 1 && q.depth < 5 ? 0 : q.rise, sp * 1.3) <= SEA_PX) return s;
    }
    return 0;
  }

  /**
   * After ChunkLOD.select(): give every water sheet drawn this frame its index range. `wind` = the water material's
   * uWind, `tide` = the pull of a falling moon (ocean.ts uTide.w)
   */
  update(lod: ChunkLOD, cam: Vector3, pxPerRad: number, f: SeaFields, wind = 1, tide = 0): void {
    const st = this.stats;
    st.steps[0] = st.steps[1] = st.steps[2] = st.steps[3] = 0; st.triangles = 0;
    if (!SEA_STEP) return;
    const t = ++this.tick;
    const rc = cam.length();
    const drawn: Patch[] = [], infos: SeaPatch[] = [];
    for (const p of lod.selected) {
      if (!p.built || !p.hasWater) continue;
      const q = this.read(lod, p, f);
      q.s = this.want(lod, p, q, lod.sheetDistance(p, cam, rc), pxPerRad, wind * (1 + 0.12 * tide));
      drawn.push(p); infos.push(q);
      const v = q.s - p.level;
      for (let k = 0; k < 3; k++) {
        const e = q.edges[k], c = q.edges[3 + k];
        if (this.ownAt[e] !== t) { this.ownAt[e] = t; this.own[e] = v; } else if (v < this.own[e]) this.own[e] = v;
        if (c >= 0) { if (this.fineAt[c] !== t) { this.fineAt[c] = t; this.fine[c] = v; } else if (v < this.fine[c]) this.fine[c] = v; }
      }
    }
    const ix = seaIndex(16);
    const e = [0, 0, 0];
    for (let i = 0; i < drawn.length; i++) {
      const p = drawn[i], q = infos[i];
      for (let k = 0; k < 3; k++) {
        const o = q.edges[k], c = q.edges[3 + k];
        let v = this.own[o];
        if (this.fineAt[o] === t && this.fine[o] < v) v = this.fine[o];
        // a coarser patch drawn along this edge: both take the finest step, in metres
        const coarse = c >= 0 && this.ownAt[c] === t;
        if (coarse) v = Math.min(v, this.own[c], this.fine[c]);
        let s = Math.max(0, Math.min(q.s, v + p.level));
        if (coarse && s === 0) s = 1;
        e[k] = s;
      }
      const key = vkey(q.s, e[0], e[1], e[2]);
      lod.setSheet(p, ix.first[key], ix.count[key]);
      st.steps[q.s]++; st.triangles += ix.count[key] / 3;
    }
  }

  dispose(): void { this.ids.clear(); }
}

// ───────────────────────────── the sea's horizon ─────────────────────────────

/** how far (m) a sheet can stand above or below its level `d` metres away: the displaced waves, a bend of a stepped edge */
export function seaSwell(d: number, sea: number): number {
  let m = 0.5;
  for (const [L, A] of GERSTNER) {
    const x = Math.min(1, Math.max(0, (d - 5 * L) / (6 * L)));
    // (ocean.ts: windFeed <= 1.57, gwGroup <= 1.4)
    m += A * sea * 2.2 * (1 - x * x * (3 - 2 * x));
  }
  return m;
}

const SECTORS = 48, RINGS = 8;

/**
 * The sea as an occluder. ChunkLOD's own horizon test takes one sphere for everything within an angle of the camera: the
 * LOWEST surface there, less what relief may dig — over the open sea 4 m and more under the water, and one low beach
 * anywhere in the disc spoils every direction. From 20 m up that leaves 9-27 % of the patches drawn behind the sea's own
 * horizon. This one keeps, per compass sector, the surface in a band of rings around the tangent circle (where the sea
 * is highest against the sky), each cell with its own margin, and the elevation angle below which nothing beyond can be
 * seen. Only patches lying wholly under water are tested: nothing on them can show, or throw a shadow that shows.
 */
export class SeaHorizon {
  /** per sector: the elevation angle (rad, from the camera) the sea hides everything below, beyond `reach` */
  private readonly elev = new Float64Array(SECTORS);
  private readonly low = new Float64Array(SECTORS * RINGS);
  private reach = Infinity;
  private on = false;
  private readonly e = [0, 0, 0];
  private readonly n = [0, 0, 0];
  private cx = 0; private cy = 0; private cz = 0; private rc = 0;
  /** angle from the camera's foot to where a sphere at the sea's level is tangent: nothing nearer is hidden by it */
  private tan = 0;
  private radius = 1;
  private sea = 1;
  culled = 0;

  /** once a frame, before the selection. `land` = the margin ground may dig under its cell (m) */
  update(grid: IcoGrid, radius: number, cam: Vector3, surface: ArrayLike<number> | null, level: Float32Array, depth: Float32Array, land: number, sea: number): void {
    this.culled = 0;
    this.on = false;
    const rc = this.rc = cam.length();
    if (!SEA_HORIZON || !surface || rc - radius > 2500) return;
    const ux = cam.x / rc, uy = cam.y / rc, uz = cam.z / rc;
    this.cx = ux; this.cy = uy; this.cz = uz; this.radius = radius; this.sea = sea;
    // the water under (or nearest) the eye sets where the tangent circle lies
    const foot = grid.nearestCell(ux, uy, uz);
    const r0 = radius + Math.max(-50, depth[foot] > 0.5 ? level[foot] : 0);
    if (rc <= r0 + 1) return;
    const tan = this.tan = Math.acos(r0 / rc);
    const step = grid.meanEdgeAngle, lo = tan - step * (RINGS - 2), hi = tan + step * 2;
    // a frame at the camera's foot: any two directions square to it
    const e = this.e, n = this.n;
    if (Math.abs(uy) < 0.9) { e[0] = uz; e[1] = 0; e[2] = -ux; } else { e[0] = 0; e[1] = -uz; e[2] = uy; }
    const el = Math.hypot(e[0], e[1], e[2]); e[0] /= el; e[1] /= el; e[2] /= el;
    n[0] = uy * e[2] - uz * e[1]; n[1] = uz * e[0] - ux * e[2]; n[2] = ux * e[1] - uy * e[0];
    const low = this.low; low.fill(Infinity);
    const P = grid.pos, N = grid.count, reachA = step * 1.35;
    const cHi = Math.cos(hi + reachA), cLo = lo - reachA > 0 ? Math.cos(lo - reachA) : 2;
    for (let c = 0; c < N; c++) {
      const x = P[c * 3], y = P[c * 3 + 1], z = P[c * 3 + 2];
      const d = x * ux + y * uy + z * uz;
      if (d < cHi || d > cLo) continue;
      const th = Math.acos(Math.min(1, d));
      const top = depth[c] > 3 ? level[c] - seaSwell(Math.max(0, th - reachA) * radius, sea)
        : (depth[c] > 0.5 ? Math.max(surface[c], level[c] - 1) : surface[c]) - land;
      // every ring and sector a triangle with this corner can reach into
      const r1 = Math.max(0, Math.floor((th - reachA - lo) / step)), r2 = Math.min(RINGS - 1, Math.floor((th + reachA - lo) / step));
      if (r2 < r1) continue;
      const az = Math.atan2(x * e[0] + y * e[1] + z * e[2], x * n[0] + y * n[1] + z * n[2]);
      const wide = th > reachA * 1.01 ? Math.asin(Math.min(1, Math.sin(reachA) / Math.sin(th))) : Math.PI;
      let s1 = Math.floor(((az - wide) / (2 * Math.PI)) * SECTORS), s2 = Math.floor(((az + wide) / (2 * Math.PI)) * SECTORS);
      if (s2 - s1 >= SECTORS) { s1 = 0; s2 = SECTORS - 1; }
      for (let s = s1; s <= s2; s++) {
        const k = (((s % SECTORS) + SECTORS) % SECTORS) * RINGS;
        for (let r = r1; r <= r2; r++) if (top < low[k + r]) low[k + r] = top;
      }
    }
    for (let s = 0; s < SECTORS; s++) {
      let best = -Infinity;
      for (let r = 0; r < RINGS; r++) {
        const h = low[s * RINGS + r], a = lo + r * step;
        if (!Number.isFinite(h) || a < 0) continue;
        best = Math.max(best, this.angle(a, h), this.angle(a + step, h));
        const t = radius + h < rc ? Math.acos((radius + h) / rc) : -1;
        if (t > a && t < a + step) best = Math.max(best, this.angle(t, h));
      }
      this.elev[s] = best;
    }
    this.reach = hi;
    this.on = true;
  }

  /** elevation angle (rad over the camera's horizontal) of a point `th` away, `h` m above the radius */
  private angle(th: number, h: number): number {
    const r = this.radius + h;
    return Math.atan2(r * Math.cos(th) - this.rc, r * Math.sin(th));
  }

  /** the patch lies wholly under water and wholly behind the sea's horizon */
  hides(p: Patch): boolean {
    if (!this.on || !(p.levMax > p.castMax)) return false;
    const u = p.centerDir, d = u.x * this.cx + u.y * this.cy + u.z * this.cz;
    const th = Math.acos(Math.min(1, Math.max(-1, d))), near = th - p.angRadius;
    if (near < this.reach) return false;
    // (past the tangent circle a shell of one height only sinks with distance: its near edge stands highest)
    const top = this.angle(near, p.levMax + seaSwell(near * this.radius, this.sea));
    const e = this.e, n = this.n;
    const az = Math.atan2(u.x * e[0] + u.y * e[1] + u.z * e[2], u.x * n[0] + u.y * n[1] + u.z * n[2]);
    const wide = near + p.angRadius < Math.PI / 2 ? Math.asin(Math.min(1, Math.sin(p.angRadius) / Math.sin(th))) : Math.PI;
    const s1 = Math.floor(((az - wide) / (2 * Math.PI)) * SECTORS), s2 = Math.min(s1 + SECTORS - 1, Math.floor(((az + wide) / (2 * Math.PI)) * SECTORS));
    for (let s = s1; s <= s2; s++) if (top > this.elev[((s % SECTORS) + SECTORS) % SECTORS] - 1e-5) return false;
    this.culled++;
    return true;
  }
}
