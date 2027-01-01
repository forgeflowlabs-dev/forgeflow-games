// GENESIS — stage 1, fps-land: every pass draws only the trees it can show (`?treecull=0` = the buckets before it).
//
// Before: each near tree sat in a bucket per kind, variant and LOD, each far tree in a bucket per distance band, and a
// pass drew whole buckets: at the landing view 10.3 M triangles of trees went into the four shadow cascades where 1.2 M
// can darken a pixel, and four in five of the 76,000 far trees drawn in the colour pass stood outside the view (the
// near trees were drawn all round the camera too).
//
// Now a tree's data (matrix, tint, extra, its hull's key) is written ONCE, into a data texture, when its cell is made.
// Each frame the CPU walks the cells — a cell's sphere against the pass first, the single trees only where the cell
// straddles the pass's edge — and writes one list of 4-byte entries per pass and mesh: the tree's slot and the role it
// plays in the LOD cross-fade. All lists go up in one small buffer before the first pass. The vertex shader reads the
// slot from the instance attribute and the tree from the texture; everything after that is the old code, so a tree that
// is drawn is drawn exactly as before (same matrix, same tint, same cross-fade, same wind).
//
// What a pass can show is exact and never too little:
//  - the view: the tree's sphere (crown and sway included) against the six planes of the view;
//  - a shadow cascade: the sphere swept along the light (planet/shadowcull.ts CullPass): a tree outside the view whose
//    shadow falls into it is drawn;
//  - the LOD bands by the tree's true distance each frame (the vertex shader collapses it outside its band anyway):
//    nothing is drawn in two LODs for a camera that might move, and no bucket has a cap (the densest woods lost trees
//    past 1,200 / 3,000 / 6,000 a kind).

import { DataTexture, DynamicDrawUsage, FloatType, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, NearestFilter, RGBAFormat } from 'three';
import type { BufferAttribute, BufferGeometry, Group, IUniform, Material, Texture } from 'three';
import type { CullPass } from '../planet/shadowcull.ts';
import { perfNumEff } from '../perfswitch.ts';
import { earlyAttr, texForget, texUpload } from '../uploadsched.ts';

/** 1 (default) the lists; 0 the old buckets; 2 both are kept, `Vegetation.cullOn` picks (the pixel proof, in one page) */
export const TREECULL = perfNumEff('treecull', 1);

/** texels of one tree: three rows of its matrix's basis with the position in w, tint + hull key, extra */
const TEXELS = 5;
/** trees in a row of the store's texture */
const COLS = 256;
/** passes: shadow cascades 0..3, then the view */
export const VIEW_PASS = 4;
const PASSES = 5;
/** floats of one tree in a cell's culling record: sphere (x, y, z, r), height, key, base (x, y, z) */
const CB = 9;
/** slack (m) where a distance decides: the shader compares the same distance in single precision */
const EPS = 0.02;

/** GLSL: the tree of this instance, read in front of main() (the names three's chunks and the vegetation code use) */
export const SEL_PARS = /* glsl */ `
#ifdef VEG_SEL
#define USE_INSTANCING
#define USE_INSTANCING_COLOR
attribute uint iSel;
uniform highp sampler2D uPlants;
mat4 sIM; vec3 sCol; vec4 iExtra; float iHull;
#define instanceMatrix sIM
#define instanceColor sCol
void selFetch() {
  int s = int(iSel >> 3u), role = int(iSel & 7u);
  ivec2 b = ivec2((s & ${COLS - 1}) * ${TEXELS}, s / ${COLS});
  vec4 a0 = texelFetch(uPlants, b, 0), a1 = texelFetch(uPlants, b + ivec2(1, 0), 0), a2 = texelFetch(uPlants, b + ivec2(2, 0), 0);
  vec4 a3 = texelFetch(uPlants, b + ivec2(3, 0), 0), a4 = texelFetch(uPlants, b + ivec2(4, 0), 0);
  sIM = mat4(vec4(a0.xyz, 0.0), vec4(a1.xyz, 0.0), vec4(a2.xyz, 0.0), vec4(a0.w, a1.w, a2.w, 1.0));
  sCol = a3.xyz;
  iExtra = vec4(a4.xyz, a4.w + float(role));
  iHull = a3.w * 2.0 + (role == 7 ? 1.0 : 0.0);
}
#endif
`;

/** the trees' data on the GPU: a float texture of fixed slots, a cell's trees in consecutive ones */
export class PlantStore {
  readonly uniform: IUniform<Texture | null> = { value: null };
  data: Float32Array;
  rows: number;
  hi = 0;
  live = 0;
  grows = 0;
  private tex: DataTexture;
  /**
   * the texture is new: nothing of it is on the graphics card yet, so its first upload must be the whole of it. (three
   * sends only the marked ranges, on a first upload too: after the store outgrew its texture every older tree was gone)
   */
  private fresh = true;
  /** free ranges [start, n, ...] sorted by start */
  private free: number[] = [];
  private readonly name: string;

  constructor(rows: number, name: string) {
    this.rows = rows; this.name = name;
    this.data = new Float32Array(rows * COLS * TEXELS * 4);
    this.tex = this.make();
  }

  private make(): DataTexture {
    const t = new DataTexture(this.data, COLS * TEXELS, this.rows, RGBAFormat, FloatType);
    t.minFilter = NearestFilter; t.magFilter = NearestFilter; t.generateMipmaps = false;
    t.name = this.name;
    this.fresh = true;
    t.onUpdate = () => { if (t === this.tex) this.fresh = false; };
    t.needsUpdate = true;
    this.uniform.value = t;
    return t;
  }

  private alloc(n: number): number {
    const F = this.free;
    for (let k = 0; k < F.length; k += 2) {
      if (F[k + 1] < n) continue;
      const at = F[k];
      if (F[k + 1] === n) F.splice(k, 2); else { F[k] += n; F[k + 1] -= n; }
      return at;
    }
    if (this.hi + n > this.rows * COLS) {
      let r = this.rows;
      while (this.hi + n > r * COLS) r *= 2;
      const d = new Float32Array(r * COLS * TEXELS * 4);
      d.set(this.data);
      texForget(this.tex);
      this.tex.dispose();
      this.data = d; this.rows = r; this.grows++;
      this.tex = this.make();
    }
    const at = this.hi;
    this.hi += n;
    return at;
  }

  /** store n trees (column-major matrices `m`, tints `c`, extras `e`, hull keys by `key`); their first slot */
  add(n: number, m: Float32Array, c: Float32Array, e: Float32Array, key: (i: number) => number): number {
    const at = this.alloc(n), d = this.data, W = TEXELS * 4;
    for (let i = 0; i < n; i++) {
      const o = (at + i) * W, a = i * 16;
      d[o] = m[a]; d[o + 1] = m[a + 1]; d[o + 2] = m[a + 2]; d[o + 3] = m[a + 12];
      d[o + 4] = m[a + 4]; d[o + 5] = m[a + 5]; d[o + 6] = m[a + 6]; d[o + 7] = m[a + 13];
      d[o + 8] = m[a + 8]; d[o + 9] = m[a + 9]; d[o + 10] = m[a + 10]; d[o + 11] = m[a + 14];
      d[o + 12] = c[i * 3]; d[o + 13] = c[i * 3 + 1]; d[o + 14] = c[i * 3 + 2]; d[o + 15] = key(i);
      d[o + 16] = e[i * 4]; d[o + 17] = e[i * 4 + 1]; d[o + 18] = e[i * 4 + 2]; d[o + 19] = e[i * 4 + 3];
    }
    // (three sends each range as one row's rectangle: a range never crosses a row)
    if (!this.fresh) for (let s = at; s < at + n;) { const end = Math.min(at + n, (Math.floor(s / COLS) + 1) * COLS); this.tex.addUpdateRange(s * W, (end - s) * W); s = end; }
    texUpload(this.tex);
    this.live += n;
    return at;
  }

  remove(at: number, n: number): void {
    if (!n) return;
    this.live -= n;
    const F = this.free;
    let lo = 0, hi = F.length / 2;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (F[mid * 2] < at) lo = mid + 1; else hi = mid; }
    let k = lo * 2;
    F.splice(k, 0, at, n);
    if (k + 2 < F.length && F[k] + F[k + 1] === F[k + 2]) { F[k + 1] += F[k + 3]; F.splice(k + 2, 2); }
    if (k > 0 && F[k - 2] + F[k - 1] === F[k]) { F[k - 1] += F[k + 1]; F.splice(k, 2); k -= 2; }
    const L = F.length;
    if (L && F[L - 2] + F[L - 1] === this.hi) { this.hi = F[L - 2]; F.length = L - 2; }
  }

  dispose(): void { texForget(this.tex); this.tex.dispose(); }
}

/** a cell's trees as the culling sees them */
export interface CullCell { at: number; n: number; x: number; y: number; z: number; r: number; hMax: number; b: Float32Array; d: number; src: object | null }

/** what the lists need of the frame (the uniforms the vertex shader reads, as plain numbers) */
export interface CullFrame {
  cx: number; cy: number; cz: number;
  /** near trees: full range (m); the LOD bands (LOD_BAND); shrubs only within shrubRange */
  range: number; shrubRange: number; b0a: number; b0b: number; b1a: number; b1b: number;
  /** far trees: on, their inner edge (m, where the hand-over begins), pixels per radian, hull bands (px: FAR_BAND) */
  farOn: boolean; inner: number; pxPerRad: number; lodLo: number; lodHi: number; outLo: number;
  nearOn: boolean;
  /** how far (in tree heights) the wind can push a crown's vertex */
  sway: number;
}

interface ListMesh { mesh: Mesh; geo: InstancedBufferGeometry; layer: 0 | 1 }

export class TreeCull {
  readonly near = new PlantStore(64, 'near-plants');
  readonly far = new PlantStore(128, 'far-plants');
  readonly nearCells = new Map<number, CullCell>();
  readonly farCells = new Map<number, CullCell>();
  readonly meshes: ListMesh[] = [];
  /** per pass and mesh: the entries, how many, and where they start in the frame's buffer */
  private lists: Uint32Array[][] = [];
  readonly counts: Uint32Array[] = [];
  private starts: Uint32Array[] = [];
  private attrs: (InterleavedBufferAttribute | null)[][] = [];
  /** the frame's entries of every pass: three buffers in turn (the GPU may still read the last frame's) */
  private ring: InstancedInterleavedBuffer[] = [];
  private cur = 0;
  /** reach of each key's crown about the middle of its tree, in tree heights */
  private readonly rhoNear: Float32Array;
  private readonly rhoFar: Float32Array;
  private readonly shrub: Uint8Array;
  private readonly lods: number;
  private readonly farBase: number;
  private built = false;
  private order: CullCell[] = [];
  private bins: CullCell[][] = Array.from({ length: 24 }, () => []);
  stats = { cells: 0, tested: 0, entries: 0, ms: 0, builds: 0 };

  /** `nearGeo[key * lods + lod]`, `farGeo[hull lod]`; `shrub[key]`: drawn only within shrubRange */
  constructor(nearGeo: BufferGeometry[], lods: number, farGeo: BufferGeometry[], rhoFar: Float32Array, shrub: Uint8Array, nearMat: Material, farMat: Material, nearGroup: Group, farGroup: Group) {
    this.lods = lods; this.rhoFar = rhoFar; this.shrub = shrub; this.farBase = nearGeo.length;
    this.rhoNear = new Float32Array(nearGeo.length / lods);
    nearGeo.forEach((g, i) => {
      const P = g.getAttribute('position').array, k = Math.floor(i / lods);
      let m = this.rhoNear[k];
      for (let q = 0; q < P.length; q += 3) m = Math.max(m, Math.hypot(P[q], P[q + 1] - 0.5, P[q + 2]));
      this.rhoNear[k] = m;
      this.addMesh(g, nearMat, nearGroup, 0);
    });
    for (const g of farGeo) this.addMesh(g, farMat, farGroup, 1);
    for (let p = 0; p < PASSES; p++) {
      this.lists.push(this.meshes.map(() => new Uint32Array(64)));
      this.counts.push(new Uint32Array(this.meshes.length));
      this.starts.push(new Uint32Array(this.meshes.length));
      this.attrs.push(this.meshes.map(() => null));
    }
    this.makeRing(4096);
    // (an attribute from the start: the load-time warm-up links the program the first frame draws)
    for (const lm of this.meshes) lm.geo.setAttribute('iSel', new InterleavedBufferAttribute(this.ring[0], 1, 0));
  }

  private addMesh(src: BufferGeometry, mat: Material, group: Group, layer: 0 | 1): void {
    const geo = new InstancedBufferGeometry();
    geo.setIndex(src.getIndex());
    for (const k of Object.keys(src.attributes)) if (k !== 'iExtra' && k !== 'iHull') geo.setAttribute(k, src.getAttribute(k) as BufferAttribute);
    geo.boundingSphere = src.boundingSphere;
    geo.instanceCount = 0;
    // (three takes the smallest instanced buffer for the most instances it may draw: the lists' buffer grows)
    (geo as unknown as { _maxInstanceCount: number })._maxInstanceCount = Infinity;
    const mesh = new Mesh(geo, mat);
    mesh.visible = false; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    mesh.name = layer ? 'fartrees' : 'trees';
    group.add(mesh);
    this.meshes.push({ mesh, geo, layer });
  }

  private makeRing(cap: number): void {
    this.ring = [0, 1, 2].map(() => {
      const b = new InstancedInterleavedBuffer(new Uint32Array(cap), 1, 1);
      b.setUsage(DynamicDrawUsage);
      earlyAttr(b as unknown as BufferAttribute);
      return b;
    });
  }

  /** take a cell's n trees into a layer (again: its old ones go first); `keys[i]` = kind x variants + variant */
  setCell(layer: 0 | 1, c: number, n: number, m: Float32Array, col: Float32Array, ext: Float32Array, key: (i: number) => number, src: object | null = null): void {
    const cells = layer ? this.farCells : this.nearCells, store = layer ? this.far : this.near, rho = layer ? this.rhoFar : this.rhoNear;
    const was = cells.get(c);
    if (was) { store.remove(was.at, was.n); cells.delete(c); }
    this.built = false;
    const b = new Float32Array(n * CB);
    let sx = 0, sy = 0, sz = 0, hMax = 0;
    for (let i = 0; i < n; i++) {
      const a = i * 16, o = i * CB, k = key(i);
      const h = Math.hypot(m[a + 4], m[a + 5], m[a + 6]), g = Math.hypot(m[a], m[a + 1], m[a + 2]);
      b[o] = m[a + 12] + 0.5 * m[a + 4]; b[o + 1] = m[a + 13] + 0.5 * m[a + 5]; b[o + 2] = m[a + 14] + 0.5 * m[a + 6];
      // (the crown's reach scaled by the tree; the sway of the day is added when it is used)
      b[o + 3] = Math.max(h, g) * 1.0001 * rho[k]; b[o + 4] = h; b[o + 5] = k;
      b[o + 6] = m[a + 12]; b[o + 7] = m[a + 13]; b[o + 8] = m[a + 14];
      sx += b[o]; sy += b[o + 1]; sz += b[o + 2];
      if (h > hMax) hMax = h; if (g > hMax) hMax = g;
    }
    const cell: CullCell = { at: 0, n, x: n ? sx / n : 0, y: n ? sy / n : 0, z: n ? sz / n : 0, r: 0, hMax, b, d: 0, src };
    for (let i = 0; i < n; i++) { const o = i * CB; cell.r = Math.max(cell.r, Math.hypot(b[o] - cell.x, b[o + 1] - cell.y, b[o + 2] - cell.z) + Math.max(b[o + 3], hMax * 0.5)); }
    if (n) cell.at = store.add(n, m, col, ext, key);
    cells.set(c, cell);
  }

  dropCell(layer: 0 | 1, c: number): void {
    const cells = layer ? this.farCells : this.nearCells, was = cells.get(c);
    if (!was) return;
    (layer ? this.far : this.near).remove(was.at, was.n);
    cells.delete(c);
    this.built = false;
  }
  clear(layer: 0 | 1): void { for (const c of [...(layer ? this.farCells : this.nearCells).keys()]) this.dropCell(layer, c); }

  private push(p: number, mesh: number, v: number): void {
    const n = this.counts[p][mesh]++;
    let l = this.lists[p][mesh];
    if (n >= l.length) { const g = new Uint32Array(l.length * 2); g.set(l); l = this.lists[p][mesh] = g; }
    l[n] = v;
  }

  /**
   * The frame's lists: `passes[0..3]` the shadow cascades (null: not drawn), `passes[VIEW_PASS]` the view, all in the
   * frame the trees' matrices are in (the body's). Goes up with the frame's other uploads.
   */
  build(passes: (CullPass | null)[], f: CullFrame): void {
    const t0 = performance.now();
    for (const c of this.counts) c.fill(0);
    const st = this.stats;
    st.cells = 0; st.tested = 0;
    if (f.nearOn) this.walk(this.nearCells, passes, f, false);
    if (f.farOn) this.walk(this.farCells, passes, f, true);
    // ── one buffer: pass after pass, mesh after mesh ──
    let n = 0;
    for (let p = 0; p < PASSES; p++) for (let b = 0; b < this.meshes.length; b++) { this.starts[p][b] = n; n += this.counts[p][b]; }
    if (n > this.ring[0].array.length) { let cap = this.ring[0].array.length; while (cap < n) cap *= 2; this.makeRing(cap); }
    this.cur = (this.cur + 1) % 3;
    const buf = this.ring[this.cur], arr = buf.array as Uint32Array;
    for (let p = 0; p < PASSES; p++) for (let b = 0; b < this.meshes.length; b++) {
      const k = this.counts[p][b];
      if (!k) { this.attrs[p][b] = null; continue; }
      arr.set(this.lists[p][b].subarray(0, k), this.starts[p][b]);
      // (a new object each time: three re-points its vertex array by the attribute's identity, not its offset)
      this.attrs[p][b] = new InterleavedBufferAttribute(buf, 1, this.starts[p][b]);
    }
    if (n) { buf.clearUpdateRanges(); buf.addUpdateRange(0, n); buf.needsUpdate = true; }
    st.entries = n; st.builds++;
    this.built = true;
    st.ms = performance.now() - t0;
  }

  private walk(cells: Map<number, CullCell>, passes: (CullPass | null)[], f: CullFrame, far: boolean): void {
    const st = this.stats, { cx, cy, cz } = f;
    // nearest cells first (the depth test then rejects more of what stands behind)
    const bins = this.bins, top = bins.length - 1;
    for (const b of bins) b.length = 0;
    const sw = f.sway;
    for (const cell of cells.values()) {
      if (!cell.n) continue;
      const d = Math.hypot(cell.x - cx, cell.y - cy, cell.z - cz), r = cell.r + sw * cell.hMax;
      if (far) { if (d + r < f.inner || cell.hMax * f.pxPerRad < (f.outLo - 0.01) * Math.max(1, d - r)) continue; } else if (d - r > f.range) continue;
      cell.d = d;
      bins[Math.min(top, Math.floor(Math.log2(1 + Math.max(0, d - r) / 8) * 3))].push(cell);
    }
    const on = _on, part = _part;
    const farBase = this.farBase, lods = this.lods, rhoShrub = this.shrub;
    for (const bin of bins) for (const cell of bin) {
      const r = cell.r + sw * cell.hMax;
      let any = 0;
      for (let p = 0; p < PASSES; p++) {
        const q = passes[p];
        const s = q ? q.test(cell.x, cell.y, cell.z, r) : 0;
        if (s) { on[any] = p; part[any++] = s === 1 ? 1 : 0; }
      }
      if (!any) continue;
      st.cells++;
      const b = cell.b;
      for (let i = 0, o = 0; i < cell.n; i++, o += CB) {
        // the shader's own distance: the camera to the tree's foot
        const ax = b[o + 6] - cx, ay = b[o + 7] - cy, az = b[o + 8] - cz;
        const d = Math.sqrt(ax * ax + ay * ay + az * az);
        const key = b[o + 5];
        let m0: number, r0: number, m1 = -1, r1 = 0;
        if (far) {
          if (d < f.inner - EPS) continue;
          const px = b[o + 4] * f.pxPerRad / Math.max(d, 1);
          if (px < f.outLo - 0.01) continue;
          if (px > f.lodLo - 0.02) { m0 = farBase; r0 = 6; if (px < f.lodHi + 0.02) { m1 = farBase + 1; r1 = 7; } } else { m0 = farBase + 1; r0 = 7; }
        } else {
          if (d > (rhoShrub[key] ? f.shrubRange : f.range)) continue;
          const base = key * lods;
          if (d < f.b0a - EPS) { m0 = base; r0 = 1; }
          else if (d <= f.b0b + EPS) { m0 = base; r0 = 2; m1 = base + 1; r1 = 4; }
          else if (d < f.b1a - EPS) { m0 = base + 1; r0 = 1; }
          else if (d <= f.b1b + EPS) { m0 = base + 1; r0 = 3; m1 = base + 2; r1 = 5; }
          else { m0 = base + 2; r0 = 1; }
        }
        const slot = (cell.at + i) << 3, tr = b[o + 3] + sw * 1.2 * b[o + 4];
        for (let k = 0; k < any; k++) {
          const p = on[k];
          if (part[k]) { st.tested++; if (passes[p]!.test(b[o], b[o + 1], b[o + 2], tr) === 0) continue; }
          this.push(p, m0, slot | r0);
          if (m1 >= 0) this.push(p, m1, slot | r1);
        }
      }
    }
  }

  /** the meshes show pass p's trees (a shadow cascade; VIEW_PASS: the view) */
  show(p: number): void {
    for (let b = 0; b < this.meshes.length; b++) {
      const lm = this.meshes[b], n = this.built ? this.counts[p][b] : 0, a = this.attrs[p][b];
      lm.mesh.visible = n > 0 && !!a;
      if (!a || !n) continue;
      lm.geo.setAttribute('iSel', a);
      lm.geo.instanceCount = n;
    }
  }
  hide(): void { for (const lm of this.meshes) lm.mesh.visible = false; }

  setMaterial(near: Material, far: Material): void { for (const lm of this.meshes) lm.mesh.material = lm.layer ? far : near; }
  setLayer(l: number, on: boolean): void { for (const lm of this.meshes) { if (on) lm.mesh.layers.enable(l); else lm.mesh.layers.disable(l); } }

  dispose(): void {
    for (const lm of this.meshes) {
      // (the trees' own geometry is shared: only what this layer made goes)
      lm.geo.setIndex(null);
      for (const k of Object.keys(lm.geo.attributes)) lm.geo.deleteAttribute(k);
      lm.geo.dispose();
    }
    this.near.dispose(); this.far.dispose();
  }
}
const _on = new Int32Array(PASSES), _part = new Uint8Array(PASSES);
