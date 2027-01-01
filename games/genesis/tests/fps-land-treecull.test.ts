// Stage 1, fps-land — every pass draws only the trees it can show, and never one too few (render/life/treecull.ts):
// (1) through a flight: the stores' slots hold exactly the trees of their cells (matrix, tint, extra, hull key), no two
//     cells share a slot, and every near and far cell that is wanted is in its store;
// (2) the view's list is EXACTLY the trees the vertex shader would not collapse whose crowns meet the view: each tree with
//     the LOD role of its true distance, once per role (compared with a plain walk over every tree);
// (3) brute-force light: from a tree's crown down the light to a point that a pixel of cascade k can read — that tree is in
//     cascade k's list, also when it stands outside the view;
// (4) the lists are small: under a third of the trees the old buckets sent to the shadow cascades.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Frustum, Matrix4, PerspectiveCamera, Vector3, Vector4 } from 'three';
import { getGrid } from '../src/sim/grid/icogrid.ts';
import { Noise3 } from '../src/sim/grid/noise.ts';
import { GroundGradients } from '../src/client/groundgrad.ts';
import { LOD_BAND, PX_PER_RAD, FAR_BAND, Vegetation } from '../src/render/life/vegetation.ts';
import { PlantStore, TreeCull, VIEW_PASS, type CullCell } from '../src/render/life/treecull.ts';
import { CullPass, cascadePass, slabSlack } from '../src/render/planet/shadowcull.ts';
import { SunShadows } from '../src/render/planet/lights.ts';
import { SHRUB_KINDS, TREE_KINDS } from '../src/render/gen/treegen.ts';

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const SHARED = { uTime: { value: 0 }, uWindDir: { value: null }, uCamBody: { value: null }, uBodyToView: { value: null }, uSunDirBody: { value: null } } as never;


function world() {
  const grid = getGrid(32), n = grid.count, R = 3000, r = rng(11);
  const nz = new Noise3(4);
  const f = (gen: (c: number) => number) => Float32Array.from({ length: n }, (_, c) => gen(c));
  const P = grid.pos;
  const fields = new Map<string, Float32Array>();
  fields.set('tree', f((c) => Math.max(0, Math.min(1, 0.4 + nz.noise(P[c * 3] * 3, P[c * 3 + 1] * 3, P[c * 3 + 2] * 3) * 1.4))));
  fields.set('shrub', f(() => r() * 0.5)); fields.set('burnt', f(() => 0));
  fields.set('water', f(() => 0)); fields.set('temperature', f(() => 14)); fields.set('moisture', f(() => 0.6));
  fields.set('snow', f(() => 0)); fields.set('crop', f(() => 0)); fields.set('road', f(() => 0));
  fields.set('sand', f(() => 0)); fields.set('soil', f(() => 0.5)); fields.set('treeSpecies', f(() => -1)); fields.set('shrubSpecies', f(() => -1));
  fields.set('fire', f(() => 0));
  const surface = f((c) => 40 + 25 * Math.sin(P[c * 3] * 9) * Math.cos(P[c * 3 + 2] * 7));
  fields.set('surface', surface);
  const gg = new GroundGradients(grid);
  gg.update(surface, R);
  const noise = new Noise3(5);
  const pv = {
    grid, noise, params: { radius: R }, fields, fieldVersion: new Map([['surface', 1]]), groundRev: gg, maxSurface: 70,
    ground: { grid, radius: R, noise, surface, soil: fields.get('soil')!, sand: fields.get('sand')!, snow: fields.get('snow')!, grad: gg.grad },
  };
  return { pv, grid, n, R, fields };
}

type V = {
  update(pv: unknown, cam: Vector3, frame: number): void; buildLists(p: (CullPass | null)[], cam: Vector3): void; cull: TreeCull; castShadows: boolean;
  blocks: Map<number, { n: number; keys: number[]; starts: number[]; m: Float32Array; c: Float32Array; e: Float32Array }>; placed: Map<number, { f: number }>;
  nearInst: Map<number, { rec: Float32Array; m: Float32Array; c: Float32Array; e: Float32Array }>; fade: { value: { x: number; y: number } };
  range: number; pxPerRad: number; farStats: { queue: number };
};
const W = 20;

function settle(v: V, pv: unknown, cam: Vector3, frame: { n: number }): void {
  for (let i = 0; i < 4000; i++) { v.update(pv, cam, frame.n++); if (v.farStats.queue === 0 && i > 2) break; }
  assert.equal(v.farStats.queue, 0, 'queue drained');
}

function checkStore(v: V): void {
  for (const layer of [0, 1] as const) {
    const store = layer ? v.cull.far : v.cull.near, cells = layer ? v.cull.farCells : v.cull.nearCells;
    const own = new Uint8Array(store.data.length / W);
    let live = 0;
    for (const [c, cell] of cells) {
      const src = layer ? v.blocks.get(c)! : v.nearInst.get(c)!;
      assert.ok(src, `cell ${c} of layer ${layer} has its trees`);
      assert.equal(cell.n * 16, src.m.length);
      for (let i = 0; i < cell.n; i++) {
        const o = (cell.at + i) * W, d = store.data, m = src.m, a = i * 16;
        assert.equal(own[cell.at + i], 0, 'a slot of two cells'); own[cell.at + i] = 1;
        const got = [d[o], d[o + 1], d[o + 2], d[o + 4], d[o + 5], d[o + 6], d[o + 8], d[o + 9], d[o + 10], d[o + 3], d[o + 7], d[o + 11]];
        const want = [m[a], m[a + 1], m[a + 2], m[a + 4], m[a + 5], m[a + 6], m[a + 8], m[a + 9], m[a + 10], m[a + 12], m[a + 13], m[a + 14]];
        for (let q = 0; q < 12; q++) if (got[q] !== want[q]) assert.fail(`layer ${layer} cell ${c} tree ${i}: matrix`);
        for (let q = 0; q < 3; q++) if (d[o + 12 + q] !== src.c[i * 3 + q]) assert.fail('tint');
        for (let q = 0; q < 4; q++) if (d[o + 16 + q] !== src.e[i * 4 + q]) assert.fail('extra');
      }
      live += cell.n;
    }
    assert.equal(store.live, live, 'live count');
    assert.ok(live > 0, `layer ${layer} holds trees`);
  }
  for (const [c, st] of v.placed) if (st.f) assert.ok(v.cull.farCells.has(c), `placed cell ${c} is in the far store`);
}

/** pass p's list of mesh b, read back from the buffer the GPU gets */
function listed(v: V, p: number): Map<number, number> {
  const out = new Map<number, number>();
  v.cull.show(p);
  v.cull.meshes.forEach((lm, b) => {
    if (!lm.mesh.visible) return;
    const a = lm.geo.getAttribute('iSel') as unknown as { data: { array: Uint32Array }; offset: number };
    for (let i = 0; i < lm.geo.instanceCount; i++) {
      const e = a.data.array[a.offset + i], far = b >= v.cull.meshes.length - 2;
      // layer, slot, role -> mesh
      const k = (far ? 2 ** 30 : 0) + e;
      assert.ok(!out.has(k), 'listed once'); out.set(k, b);
    }
  });
  return out;
}

const cells = (v: V): [0 | 1, CullCell][] => [...[...v.cull.nearCells.values()].map((c) => [0, c] as [0, CullCell]), ...[...v.cull.farCells.values()].map((c) => [1, c] as [1, CullCell])];

test('the lists hold every tree a pass can show, once per LOD role, and few others', () => {
  const { pv, R } = world();
  const v = new Vegetation(SHARED, 1) as unknown as V;
  v.pxPerRad = 536; PX_PER_RAD.value = 536; v.range = 380;
  const frame = { n: 0 }, r = rng(77);
  const dir = new Vector3(0.3, 0.8, 0.52).normalize(), side = new Vector3(0, 0, 1).cross(dir).normalize();
  let inView = 0, lit = 0, casters = 0, held = 0, outside = 0;
  for (const [alt, pan, tilt, el, az] of [[700, 0, 0.9, 0.9, 1], [250, 0.02, 0.5, 0.45, 3], [60, 0.05, 0.25, 0.7, 5], [25, 0.06, 0.1, 0.2, 2], [120, 0.2, 1.3, 1.2, 4]] as const) {
    const up = dir.clone().addScaledVector(side, pan).normalize(), cam = up.clone().multiplyScalar(R + 60 + alt);
    settle(v, pv, cam, frame);
    checkStore(v);
    const fwd = side.clone().addScaledVector(up, -side.dot(up)).normalize();
    const look = fwd.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(up, -Math.sin(tilt)).normalize();
    const pc = new PerspectiveCamera(50, 16 / 9, 0.05, 2e7); pc.up.copy(up); pc.lookAt(look); pc.updateMatrixWorld(true);
    const b2w = new Matrix4().makeTranslation(-cam.x, -cam.y, -cam.z);
    const fr = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(pc.projectionMatrix, pc.matrixWorldInverse));
    const east = fwd.clone().cross(up);
    const sun = fwd.clone().multiplyScalar(Math.cos(az)).addScaledVector(east, Math.sin(az)).multiplyScalar(Math.cos(el)).addScaledVector(up, Math.sin(el)).normalize();
    const sh = new SunShadows(4096), near0 = Math.max(0.5, Math.min(alt * 0.2, 50));
    sh.fit(pc, sun, 4, near0, Math.min(4500, Math.max(300, alt * 14 + 600)), R, cam.clone().negate());
    const passes: CullPass[] = [0, 1, 2, 3].map((k) => {
      const cc = sh.centers[k].clone().add(cam), s = slabSlack(sh.texel[k], sh.splits[k]);
      return cascadePass(new CullPass(), sun, look, cam, cc, sh.radii[k], R + 10, k ? sh.splits[k - 1] - s : -Infinity, k < 3 ? sh.splits[k] + s : Infinity, sh.cascadeFrustum(k, new Frustum()), b2w, sh.texel[k]);
    });
    const view = new CullPass(); view.reset(false); view.addFrustum(fr, b2w, 0, 6, 0.25, false); passes.push(view);
    v.buildLists(passes, cam);
    const lists = [0, 1, 2, 3].map((k) => listed(v, k)), seen = listed(v, VIEW_PASS);
    for (const l of lists) casters += l.size;
    const B = LOD_BAND.value as Vector4, F = FAR_BAND.value as Vector4, inner = v.fade.value.x, range = v.fade.value.y;
    const sm = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    let want = 0;
    const c = new Vector3(), q = new Vector3(), g = new Vector3();
    for (const [layer, cell] of cells(v)) for (let i = 0; i < cell.n; i++) {
      held++;
      const o = i * 9, b = cell.b, key = b[o + 5], slot = (cell.at + i) * 8 + (layer ? 2 ** 30 : 0);
      const foot = g.set(b[o + 6], b[o + 7], b[o + 8]), d = foot.distanceTo(cam), h = b[o + 4];
      // the vertex shader's own interval of each role (VEG_WIND): empty = collapsed
      const s = sm(inner, range, d), roles: number[] = [];
      if (layer) {
        const px = h * 536 / Math.max(d, 1), sh2 = s * sm(F.z, F.w, px), a = sm(F.x, F.y, px);
        if (sh2 * a >= 0.002) roles.push(6);
        if (sh2 * (1 - a) >= 0.002) roles.push(7);
      } else if (!SHRUB_KINDS.includes(TREE_KINDS[Math.floor(key / 3)]) || d <= range * 0.45) {
        const t0 = sm(B.x, B.y, d), t1 = sm(B.z, B.w, d), hi = 1 - s;
        if (d < B.y) { if (Math.min(hi, 1 - t0) >= 0.002) roles.push(d < B.x ? 1 : 2); if (d >= B.x && hi - (1 - t0) >= 0.002) roles.push(4); }
        else if (d < B.w) { if (Math.min(hi, 1 - t1) >= 0.002) roles.push(d < B.z ? 1 : 3); if (d >= B.z && hi - (1 - t1) >= 0.002) roles.push(5); }
        else if (hi >= 0.002) roles.push(1);
      }
      if (!roles.length) continue;
      c.set(b[o], b[o + 1], b[o + 2]);
      // (a point of the crown on the screen: the tree must be listed, each role once; the 1.0 m about its middle stands for it)
      const on = fr.intersectsSphere({ center: q.copy(c).sub(cam), radius: Math.min(1, h * 0.3) } as never);
      const has = (l: Map<number, number>): boolean => roles.every((ro) => l.has(slot + ro));
      if (on) { inView++; want++; assert.ok(has(seen), `alt ${alt}: a ${layer ? 'far' : 'near'} tree in view at ${d.toFixed(1)} m (roles ${roles}) is not listed`); }
      else outside++;
      // its shadow: down the light from the crown's middle to points a pixel may read
      for (let j = 0; j < 3; j++) {
        const t = r() * r() * h * 12;
        q.copy(c).addScaledVector(sun, -t);
        if (q.length() < R + 10) continue;
        const e = q.clone().sub(cam);
        if (!fr.containsPoint(e)) continue;
        const z = e.dot(look), k = z < sh.splits[0] ? 0 : z < sh.splits[1] ? 1 : z < sh.splits[2] ? 2 : 3;
        if (z < near0 || z > sh.splits[3]) continue;
        lit++;
        assert.ok(has(lists[k]), `alt ${alt} cascade ${k}: a tree ${d.toFixed(0)} m away ${on ? 'in' : 'outside'} the view shades a point ${z.toFixed(0)} m deep and is not listed`);
      }
    }
    assert.ok(seen.size <= want * 1.5 + 200, `the view lists ${seen.size} for ${want} trees in view`);
  }
  if (process.env.CULL_LOG) console.log('in view', inView, 'outside', outside, 'light points', lit, 'cascade entries', casters, 'of', held * 4);
  assert.ok(inView > 3000 && lit > 3000 && outside > 3000, `worth testing: ${inView} in view, ${lit} light points, ${outside} outside`);
  assert.ok(casters < held * 4 / 3, `cascade entries ${casters} of ${held * 4}`);
  // a changed field re-makes its cells' trees in the store
  const { fields } = { fields: pv.fields };
  const tree = fields.get('tree')!.slice(), near = [...v.cull.nearCells.keys()].slice(0, 6);
  for (const c of near) tree[c] = 0;
  fields.set('tree', tree); pv.fieldVersion.set('tree', 2);
  settle(v, pv, dir.clone().multiplyScalar(R + 90), frame);
  for (let i = 0; i < 300; i++) v.update(pv, dir.clone().multiplyScalar(R + 90), frame.n++);
  checkStore(v);
});

// Found by the picture proof of 2027-01-01: every tree of a far island was gone. The store had outgrown its texture, and of
// the larger one only the newly added trees were marked for upload; three sends only the marked ranges, on a texture's
// first upload too, so all older trees stayed zero on the graphics card.
test('the graphics card holds every tree after the store has outgrown its texture', () => {
  const store = new PlantStore(2, 'test'), W = 5 * 4;
  type Tex = { image: { data: Float32Array }; updateRanges: { start: number; count: number }[]; clearUpdateRanges(): void; onUpdate: ((t: unknown) => void) | null; version: number };
  const gpu = new Map<Tex, { data: Float32Array; version: number }>();
  const draw = (): void => {
    // (three r186 uploadTexture / updateTexture: new storage is zero; with ranges only they are sent, then they are cleared)
    const t = store.uniform.value as unknown as Tex, src = t.image.data;
    let g = gpu.get(t);
    if (!g) gpu.set(t, g = { data: new Float32Array(src.length), version: 0 });
    if (g.version === t.version) return;
    if (!t.updateRanges.length) g.data.set(src);
    for (const r of t.updateRanges) g.data.set(src.subarray(r.start, r.start + r.count), r.start);
    t.clearUpdateRanges(); g.version = t.version; t.onUpdate?.(t);
  };
  const held: { at: number; n: number; v: number }[] = [];
  let seed = 9;
  const rnd = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let step = 1; step < 400; step++) {
    const n = 1 + Math.floor(rnd() * 60);
    if (held.length > 8 && rnd() < 0.3) { const [h] = held.splice(Math.floor(rnd() * held.length), 1); store.remove(h.at, h.n); }
    held.push({ at: store.add(n, new Float32Array(n * 16).fill(step), new Float32Array(n * 3).fill(step), new Float32Array(n * 4).fill(step), () => step), n, v: step });
    // (several cells may land between two frames)
    if (rnd() < 0.4) continue;
    draw();
    const g = gpu.get(store.uniform.value as unknown as Tex)!;
    for (const h of held) for (const i of [0, h.n - 1]) assert.equal(g.data[(h.at + i) * W], h.v, `step ${step}: a tree of cell ${h.v} is not on the card (the store grew ${store.grows} times)`);
  }
  assert.ok(store.grows >= 3, `grew ${store.grows} times`);
});
