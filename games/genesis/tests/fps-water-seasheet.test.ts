// Stage 1, lane fps-water: the sea sheet's own lattice and the sea's own horizon (src/render/planet/seasheet.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Frustum, Group, Matrix4, MeshBasicMaterial, PerspectiveCamera, Vector3, type BatchedMesh } from 'three';
import { ChunkLOD, type Patch } from '../src/render/planet/chunks.ts';
import { NVERT, PATCH_RES as R, ptIndex } from '../src/render/planet/patchbuild.ts';
import { GERSTNER, SEA_PX, SeaSheet, seaErrorPx, seaIndex, seaSwell, seaTriangles } from '../src/render/planet/seasheet.ts';
import { getGrid } from '../src/sim/grid/icogrid.ts';
import { Noise3 } from '../src/sim/grid/noise.ts';

const RAD = 3000, H = 963, W = 1686, FOV = 50;
const pts: [number, number][] = [];
for (let j = 0; j <= R; j++) for (let i = 0; i + j <= R; i++) pts.push([i, j]);

test('every step and edge mix covers its patch once, wound like the ground, with the edges asked for', () => {
  for (let s = 0; s <= 3; s++) {
    const top = s === 0 ? 1 : s;
    for (let a = 0; a <= top; a++) for (let b = 0; b <= top; b++) for (let c = 0; c <= top; c++) {
      const t = seaTriangles(s, [a, b, c]), edges = new Map<string, number>();
      let area = 0;
      for (let i = 0; i < t.length; i += 3) {
        const [p, q, r] = [pts[t[i]], pts[t[i + 1]], pts[t[i + 2]]];
        const A = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
        assert.ok(A > 0, 'a triangle turned over');
        area += A;
        for (const [u, v] of [[t[i], t[i + 1]], [t[i + 1], t[i + 2]], [t[i + 2], t[i]]]) { const k = u < v ? `${u}_${v}` : `${v}_${u}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
      }
      assert.equal(area, R * R);
      const side = [0, 0, 0];
      for (const [k, n] of edges) {
        assert.ok(n <= 2);
        if (n === 2) continue;
        const [u, v] = k.split('_').map((x) => pts[Number(x)]);
        const e = u[1] === 0 && v[1] === 0 ? 0 : u[0] + u[1] === R && v[0] + v[1] === R ? 1 : u[0] === 0 && v[0] === 0 ? 2 : -1;
        assert.ok(e >= 0, 'a hole inside the patch');
        side[e]++;
      }
      assert.deepEqual(side, [R >> a, R >> b, R >> c]);
    }
  }
  const ix = seaIndex(16);
  assert.ok(ix.attr.count * 2 < 1.7e6, 'one index buffer under 1.7 MB for the whole game');
  for (const v of ix.attr.array) assert.ok(v < 16 * NVERT);
  assert.equal(ptIndex(0, 0), 0);
});

const grid = getGrid(64), n = grid.count, noise = new Noise3(7), mat = new MeshBasicMaterial();
function world(kind: 'sea' | 'coast', seaState = 1) {
  const surface = new Float32Array(n), waterLevel = new Float32Array(n), waterDepth = new Float32Array(n), wind = new Float32Array(n * 4);
  for (let c = 0; c < n; c++) {
    const P = grid.pos;
    const h = kind === 'sea' ? -60 : Math.sin(P[c * 3] * 14) * Math.cos(P[c * 3 + 2] * 11) * 60 - 8;
    surface[c] = h; waterDepth[c] = Math.max(0, -h); waterLevel[c] = h < 0 ? 0 : Math.min(0, h - 0.05); wind[c * 4 + 1] = 7 * seaState;
  }
  return { surface, waterLevel, waterDepth, wind, flow: null, grad: null, geomVersion: 0 };
}
function view(f: ReturnType<typeof world>, alt: number, tilt: number, dir = new Vector3(0.3, 0.5, 0.81)) {
  const lod = new ChunkLOD(grid, noise, RAD, new Group(), { terrain: () => mat, water: () => mat }, f);
  const cam = new PerspectiveCamera(FOV, W / H, 0.05, 2e7), pos = dir.clone().normalize().multiplyScalar(RAD + alt);
  const up = pos.clone().normalize(), east = new Vector3(0, 1, 0).cross(up).normalize(), north = up.clone().cross(east), p = (tilt * Math.PI) / 180;
  cam.up.copy(up); cam.lookAt(north.multiplyScalar(Math.sin(p)).addScaledVector(up, -Math.cos(p))); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
  const b2w = new Matrix4().makeTranslation(-pos.x, -pos.y, -pos.z);
  const fr = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), K = H / (2 * Math.tan((FOV * Math.PI) / 360) * 128);
  const hidden = new Set<Patch>();
  const hides = lod.seaHorizon.hides.bind(lod.seaHorizon);
  lod.seaHorizon.hides = (q: Patch) => { const h = hides(q); if (h) hidden.add(q); return h; };
  for (let k = 1; k < 200; k++) {
    hidden.clear();
    const before = lod.stats.builtTotal;
    lod.select({ camBody: pos, frustum: fr, bodyToWorld: b2w, K, frame: k, buildBudget: 400 });
    if (lod.stats.builtTotal === before) break;
  }
  const sheet = new SeaSheet();
  sheet.update(lod, pos, (0.5 * H) / Math.tan((FOV * Math.PI) / 360), f, 1, 0);
  return { lod, pos, sheet, hidden };
}
type Sheet = BatchedMesh & { _geometryInfo: { start: number; count: number }[] };
const sheetOf = (lod: ChunkLOD, p: Patch): Sheet => (lod as unknown as { tBatch: { pages: { water: Sheet }[] }[] }).tBatch[p.level].pages[Math.floor(p.tSlot / 16)].water;

test('neighbouring sheets share every edge vertex: no T-junction between steps or LOD levels', () => {
  for (const [alt, tilt] of [[20, 76], [300, 50]]) {
    const { lod, sheet } = view(world('coast', 1), alt, tilt);
    assert.ok(sheet.stats.steps.filter((x) => x > 0).length >= 2, `steps mixed: ${sheet.stats.steps}`);
    const seg = new Map<string, { a: Vector3; b: Vector3; n: number; p: Patch }>();
    for (const p of lod.selected) {
      if (!p.hasWater) continue;
      const w = sheetOf(lod, p), info = w._geometryInfo[p.tSlot % 16], idx = w.geometry.index!.array, P = w.geometry.getAttribute('position').array;
      assert.ok(info.count > 0);
      const at = (v: number) => new Vector3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]), v0 = (p.tSlot % 16) * NVERT;
      const key = (q: Vector3) => `${Math.round(q.x * 1e6)},${Math.round(q.y * 1e6)},${Math.round(q.z * 1e6)}`;
      for (let t = info.start; t < info.start + info.count; t += 3) for (let k = 0; k < 3; k++) {
        const i = idx[t + k], j = idx[t + ((k + 1) % 3)], u = pts[i - v0], v = pts[j - v0];
        if (!((u[0] === 0 && v[0] === 0) || (u[1] === 0 && v[1] === 0) || (u[0] + u[1] === R && v[0] + v[1] === R))) continue;
        const a = at(i), b = at(j), ka = key(a), kb = key(b), kk = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`, e = seg.get(kk);
        if (e) e.n++; else seg.set(kk, { a, b, n: 1, p });
      }
    }
    const open = [...seg.values()].filter((e) => e.n === 1);
    assert.ok(seg.size - open.length > 1000, 'most edges are shared');
    let bad = 0;
    for (const e of open) {
      const l = e.a.distanceTo(e.b), mid = e.a.clone().add(e.b).multiplyScalar(0.5);
      for (const o of open) {
        if (o === e || o.p === e.p) continue;
        for (const q of [o.a, o.b]) if (q.distanceTo(mid) < l * 0.49 && q.distanceTo(e.a) + q.distanceTo(e.b) < l * 1.0001) bad++;
      }
    }
    assert.equal(bad, 0, `${bad} vertices of a neighbour inside an edge at ${alt} m`);
  }
});

test('the stepped sheet stays within a quarter pixel, and most of a calm sea takes big steps', () => {
  // the bound against the real chord of the summed waves
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < 300; k++) {
    const d = 5 + rnd() * 400, e = 0.5 + rnd() * 20, px = 1000, ph = GERSTNER.map(() => rnd() * 6.28);
    const y = (x: number) => GERSTNER.reduce((s, [L, A], i) => { const t = Math.min(1, Math.max(0, (d - 5 * L) / (6 * L))); return s + A * (1 - t * t * (3 - 2 * t)) * Math.sin((2 * Math.PI * x) / L + ph[i]); }, 0);
    let worst = 0;
    for (let i = 0; i <= 16; i++) worst = Math.max(worst, Math.abs(y((e * i) / 16) - (y(0) + ((y(e) - y(0)) * i) / 16)));
    assert.ok((worst * px) / d <= seaErrorPx(e, d, px, RAD, 1, 0) + 1e-9, `e ${e} d ${d}`);
  }
  assert.equal(SEA_PX, 0.25);
  const { lod, sheet } = view(world('sea'), 60, 66);
  const full = lod.selected.length * (R * R + 6 * R);
  assert.ok(sheet.stats.triangles < full / 15, `${sheet.stats.triangles} of ${full} triangles`);
  assert.ok(sheet.stats.steps[3] > lod.selected.length * 0.6);
  // a gale keeps its displaced waves: finer steps near by
  assert.ok(view(world('sea', 2.2), 20, 76).sheet.stats.steps[0] > 50);
});

test('the sea hides what lies behind its own horizon, and nothing else', () => {
  for (const kind of ['sea', 'coast'] as const) {
    const f = world(kind);
    let all = 0;
    for (const [alt, tilt] of [[4, 84], [20, 76], [60, 66], [300, 50]]) {
      for (const dir of kind === 'sea' ? [new Vector3(0.3, 0.5, 0.81)] : [new Vector3(0.3, 0.5, 0.81), new Vector3(-0.7, 0.2, 0.4), new Vector3(0.1, -0.9, 0.3)]) {
        const { lod, pos, hidden } = view(f, alt, tilt, dir);
        all += hidden.size;
        const rc = pos.length(), up = pos.clone().normalize();
        for (const p of hidden) {
          assert.ok(p.levMax > p.castMax, 'only patches wholly under water');
          // sight lines to the patch's nearest rim, at the height a crest can reach: each must dip under the sea on the way
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2, t = new Vector3(0, 1, 0).cross(p.centerDir).normalize(), b = p.centerDir.clone().cross(t);
            const q = p.centerDir.clone().addScaledVector(t, Math.cos(a) * p.angRadius).addScaledVector(b, Math.sin(a) * p.angRadius).normalize();
            const th = up.angleTo(q); q.multiplyScalar(RAD + p.levMax + seaSwell(th * RAD, 1) - 0.5);
            let blocked = false;
            for (let i = 1; i < 400 && !blocked; i++) {
              const s = pos.clone().lerp(q, i / 400), r = s.length(), c = grid.nearestCell(s.x / r, s.y / r, s.z / r);
              if (Math.max(f.surface[c] + 0, f.waterDepth[c] > 0.5 ? f.waterLevel[c] : -1e9) + RAD > r) blocked = true;
            }
            assert.ok(blocked, `${kind} ${alt} m: a visible patch was left out (level ${p.level}, ${Math.round(th * RAD)} m away, eye ${Math.round(rc - RAD)} m)`);
          }
        }
        if (kind === 'sea' && alt >= 20) {
          // and nearly all of them: patches wholly beyond the tangent circle of a smooth sea
          const hor = Math.acos(RAD / rc);
          const left = lod.selected.filter((q) => up.angleTo(q.centerDir) - q.angRadius > hor * 1.25 + 0.03).length;
          assert.ok(left <= lod.selected.length * 0.02, `${left} of ${lod.selected.length} still drawn well past the horizon at ${alt} m`);
        }
      }
    }
    assert.ok(all > 20, `${kind}: ${all} hidden`);
  }
});
