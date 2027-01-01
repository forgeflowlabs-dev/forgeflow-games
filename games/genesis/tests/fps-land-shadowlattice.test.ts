// Stage 1, fps-land — the ground's coarser lattice in the shadow maps (render/planet/shadowlattice.ts). Checks:
//   * every step's index covers the whole patch once, skirt included, and only with kept points;
//   * the stepped surface, worked out here a second time straight from the vertex shader's text with the morph of a real
//     camera, never leaves the full one by more than a quarter of the cascade's texel where stepFor allows the step;
//   * a cascade sends clearly fewer triangles for the same patches, and a patch whose ground has changed casts with its
//     full lattice until it is worked out again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Frustum, Group, Matrix4, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { ChunkLOD, PATCH_RES, type Patch } from '../src/render/planet/chunks.ts';
import { NPTS, NSKIRT, ptIndex } from '../src/render/planet/patchbuild.ts';
import { STEP_MAX, STEP_TEXEL, stepFor, stepTriangles } from '../src/render/planet/shadowlattice.ts';
import { CURVE_ALPHA, surfaceGradients } from '../src/sim/grid/surface.ts';
import { getGrid } from '../src/sim/grid/icogrid.ts';
import { Noise3 } from '../src/sim/grid/noise.ts';

const PR = PATCH_RES, R = 3000;

test('each step covers the patch once with its kept points, and carries the skirt', () => {
  const at: [number, number][] = [];
  for (let j = 0; j <= PR; j++) for (let i = 0; i + j <= PR; i++) at[ptIndex(i, j)] = [i, j];
  for (let s = 0; s <= STEP_MAX; s++) {
    const t = stepTriangles(s), st = 1 << s;
    let area = 0, skirt = 0;
    for (let k = 0; k < t.length; k += 3) {
      const tri = [t[k], t[k + 1], t[k + 2]];
      if (tri.some((v) => v >= NPTS)) { skirt++; for (const v of tri) assert.ok(v < NPTS + NSKIRT && (v < NPTS || (v - NPTS) % st === 0)); continue; }
      const [a, b, c] = tri.map((v) => at[v]);
      for (const q of [a, b, c]) assert.ok(q[0] % st === 0 && q[1] % st === 0, `step ${st} uses the point ${q}`);
      const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      assert.ok(d > 0, 'wound as the full lattice');
      area += d;
    }
    assert.equal(area, PR * PR);
    assert.equal(skirt, (2 * NSKIRT) / st);
  }
});

function world() {
  const grid = getGrid(96), n = grid.count;
  const surface = new Float32Array(n), depth = new Float32Array(n), A = new Float32Array(n * 4), D = new Float32Array(n * 4), M1 = new Float32Array(n * 4);
  for (let c = 0; c < n; c++) {
    const x = grid.pos[c * 3], y = grid.pos[c * 3 + 1], z = grid.pos[c * 3 + 2];
    surface[c] = 20 + 60 * Math.max(0, Math.sin(y * 23) * Math.cos(z * 19)) + 3 * Math.sin(x * 40);
    A[c * 4] = surface[c];
    A[c * 4 + 1] = y > 0.62 ? 0.9 : 0.08 + 0.1 * (1 + Math.sin(z * 31));
    D[c * 4] = x > 0.1 ? 0.5 : 0;
    M1[c * 4] = z > 0.79 && x < 0 ? 1.5 : 0;
  }
  const G = surfaceGradients(grid, R, surface) as Float32Array;
  const fields = { surface, grad: G, waterLevel: new Float32Array(n).fill(-1000), waterDepth: depth, geomVersion: 1, shape: { A, G, D, M1 } };
  const mat = new MeshBasicMaterial();
  const lod = new ChunkLOD(grid, new Noise3(3), R, new Group(), { terrain: () => mat, water: () => mat }, fields);
  lod.castShadows = true;
  const dm = new MeshBasicMaterial();
  lod.castMat = () => dm;
  const up = new Vector3(0.05, 0.6, 0.79).normalize(), cam = up.clone().multiplyScalar(R + 60 + grid.sample(surface, up.x, up.y, up.z));
  const look = new Vector3(0.9, 0.3, 0.1).addScaledVector(up, -new Vector3(0.9, 0.3, 0.1).dot(up)).normalize().multiplyScalar(0.95).addScaledVector(up, -0.3).normalize();
  const pc = new PerspectiveCamera(50, 16 / 9, 0.05, 2e7);
  pc.up.copy(up); pc.lookAt(look); pc.updateMatrixWorld(true);
  const b2w = new Matrix4().makeTranslation(-cam.x, -cam.y, -cam.z);
  const fr = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(pc.projectionMatrix, pc.matrixWorldInverse));
  const K = Math.max(3, 963 / (2 * Math.tan((50 * Math.PI) / 360) * 6 * PR));
  let sel: Patch[] = [];
  const go = (f0: number, n2: number): void => { for (let f = f0; f < f0 + n2; f++) sel = lod.select({ camBody: cam, frustum: fr, bodyToWorld: b2w, K, frame: f, buildBudget: 400, buildMs: undefined } as never); };
  go(0, 120);
  return { grid, fields, lod, cam, look, K, go, sel: () => sel, b2w };
}

const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

test('the stepped ground stays within a quarter texel of the full one, for far fewer triangles', () => {
  const W = world(), { fields, lod, cam, K } = W, f = fields.shape;
  lod.planCasters(1e9);
  const sel = W.sel().filter((p) => p.built);
  assert.ok(sel.length > 300, `patches ${sel.length}`);
  for (const p of sel) assert.ok(p.stepErr, 'worked out');
  // the caster's vertex shader once more, per vertex
  const cellMix = (t: ArrayLike<number>, k: number, c: number[], wb: number, wc: number): number => t[c[0] * 4 + k] * (1 - wb - wc) + t[c[1] * 4 + k] * wb + t[c[2] * 4 + k] * wc;
  type At = (n: string, k: number, size: number, v: number) => number;
  const ground = (at: At, cells: string, misc: string, dir: string, det: number, dune: number, v: number): { h: number; d: Vector3; rough: number; lava: number } => {
    const c = [0, 1, 2].map((k) => at(cells, k, 4, v)), wb = at(cells, 3, 4, v), wc = at(misc, 0, 4, v), d = new Vector3(at(dir, 0, 3, v), at(dir, 1, 3, v), at(dir, 2, 3, v));
    const bend = [0, 1, 2].reduce((s, q) => s + [1 - wb - wc, wb, wc][q] * (f.G[c[q] * 4] * d.x + f.G[c[q] * 4 + 1] * d.y + f.G[c[q] * 4 + 2] * d.z + f.G[c[q] * 4 + 3]), 0);
    const rough = cellMix(f.A, 1, c, wb, wc);
    return { h: cellMix(f.A, 0, c, wb, wc) + CURVE_ALPHA * R * bend + at(misc, det, 4, v) * rough + at(misc, dune, 4, v) * cellMix(f.D, 0, c, wb, wc), d, rough, lava: cellMix(f.M1, 0, c, wb, wc) };
  };
  const sil = lod.silK, used = [0, 0, 0, 0];
  let worst = 0;
  for (const p of sel.filter((_, i) => i % 3 === 0)) {
    const slot = p.tSlot % 16, g = p.mesh!.geometry;
    const at: At = (n, k, size, v) => (g.getAttribute(n).array as Float32Array)[(slot * (NPTS + NSKIRT) + v) * size + k];
    const [full, start] = lod.morphRange(p.level, K);
    const pos: Vector3[] = [];
    for (let v = 0; v < NPTS; v++) {
      const o = ground(at, 'aCells', 'aMisc', 'position', 1, 3, v), P = o.d.clone().multiplyScalar(R + o.h);
      const tv = P.clone().sub(cam), dd = tv.length(), gr = 1 - Math.abs(o.d.dot(tv) / dd), m = full < 1e20 ? ss(start, full, dd / (1 + sil * gr * gr * gr)) : 0;
      if (m > 0) {
        const a = ground(at, 'aN1', 'aN1m', 'aN1d', 1, 2, v), b = ground(at, 'aN2', 'aN2m', 'aN2d', 1, 2, v);
        P.lerp(a.d.clone().multiplyScalar(R + a.h).add(b.d.clone().multiplyScalar(R + b.h)).multiplyScalar(0.5), m);
      }
      P.addScaledVector(o.d, Math.max(0, o.lava) - 3 * o.rough * (1 - ss(0.55, 0.9, o.rough)));
      pos.push(P);
    }
    for (const texel of [0.11, 0.26, 0.56, 1.35]) {
      const s = stepFor(p.stepErr!, texel, lod.spacing(p.level), 0.28 * full, sil);
      used[s]++;
      if (!s) continue;
      // every left-out point against the kept triangle over it, measured along the plumb line
      const st = 1 << s;
      for (let j = 0; j <= PR; j++) for (let i = 0; i + j <= PR; i++) {
        if (i % st === 0 && j % st === 0) continue;
        const i0 = i - (i % st), j0 = j - (j % st), u = (i - i0) / st, w = (j - j0) / st;
        const q = u + w <= 1 ? [[i0, j0, 1 - u - w], [i0 + st, j0, u], [i0, j0 + st, w]] : [[i0 + st, j0, 1 - w], [i0 + st, j0 + st, u + w - 1], [i0, j0 + st, 1 - u]];
        const fine = pos[ptIndex(i, j)], flat = new Vector3();
        for (const [a, b, k] of q) if (k > 0) flat.addScaledVector(pos[ptIndex(a, b)], k);
        const e = Math.abs(fine.length() - flat.length()) / texel;
        if (e > worst) worst = e;
      }
    }
  }
  assert.ok(worst <= STEP_TEXEL * 1.02, `the stepped ground leaves the full one by ${worst.toFixed(3)} texels`);
  assert.ok(worst > STEP_TEXEL * 0.3, `and the bound is not idle: ${worst.toFixed(3)}`);
  assert.ok(used[1] + used[2] + used[3] > used[0] * 0.5, `steps used ${used.join(' ')}`);

  // as the cascades draw them
  const reach = (texel: number) => ({ cx: 0, cy: 0, cz: 0, r: 0, el0: 0, floor: Infinity, texel });
  const tris = (k: number, texel: number): number => { lod.shadowCascade(k, cam, W.look, 0, undefined, undefined, reach(texel)); return lod.castStats.tris[k]; };
  const was = tris(0, 0) + tris(1, 0) + tris(2, 0) + tris(3, 0), now = tris(0, 0.11) + tris(1, 0.26) + tris(2, 0.56) + tris(3, 1.35);
  if (process.env.LAND_LOG) console.log(`steps used ${used.join(' ')}; worst ${worst.toFixed(3)} texels; triangles ${was} -> ${now}`);
  assert.ok(now < was * 0.7, `triangles ${now}, full ${was}`);

  // a crater: the changed patches cast with their full lattice until they are worked out again
  const p0 = sel.find((p) => stepFor(p.stepErr!, 1.35, lod.spacing(p.level), 0.28 * lod.morphRange(p.level, K)[0], sil) > 0 && p.vcells!.length < 12)!;
  for (const c of p0.vcells!) f.A[c * 4] -= 9;
  fields.geomVersion++;
  W.go(200, 1);
  assert.equal(p0.stepErr, null, 'the changed patch is not known any more');
  assert.ok(sel.filter((p) => p.stepErr).length > sel.length * 0.5, 'the others still are');
  lod.planCasters(1e9);
  assert.ok(p0.stepErr, 'and is worked out again');
  lod.shadowCascade(-1, cam, W.look, 0);
});
