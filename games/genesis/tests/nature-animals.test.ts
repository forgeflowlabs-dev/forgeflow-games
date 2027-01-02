// Lane nature: the baked animals (src/render/life/animals.mesh) and the fuller crowns of the trees.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { animalBody, hasAnimal, setAnimalPack, wayOf } from '../src/render/gen/animalmesh.ts';
import { bodyFor, footing, onSlope } from '../src/render/life/animals.ts';
import { bodyMatrix } from '../src/render/life/bodies.ts';
import { animalDefs } from '../src/render/life/catalog.ts';
import { coatOf } from '../src/render/life/animalcoats.ts';
import { BODY_ANIM_GLSL } from '../src/render/life/bodymat.ts';
import { farCrownGeometry } from '../src/render/life/farcrown.ts';
import { cleared, toVerge } from '../src/render/life/townground.ts';
import { treeGeometry, type TreeKind } from '../src/render/gen/treegen.ts';

const file = readFileSync(new URL('../src/render/life/animals.mesh', import.meta.url));
setAnimalPack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const QUADS = ['cattle', 'horse', 'sheep', 'goat', 'deer', 'wolf', 'boar'], BIRDS = ['chicken', 'bird', 'gull', 'vulture'];

test('the common animals have a body at every distance, within the triangle limits, bound to a whole rig', () => {
  for (const f of [...QUADS, ...BIRDS]) {
    assert.ok(hasAnimal(f), f);
    for (const lod of [0, 1, 2]) {
      const { body } = animalBody(f, lod)!, g = body.geo, tris = g.index!.count / 3, rig = g.getAttribute('aRig'), n = body.verts;
      assert.ok(tris <= [2500, 900, 300][lod], `${f} lod ${lod}: ${tris}`);
      for (let i = 0; i < g.index!.count; i++) assert.ok(g.index!.getX(i) < n);
      for (let i = 0; i < n; i++) {
        const a = rig.getX(i), b = rig.getY(i), P = body.rig.parents;
        assert.ok(a < body.rig.pivots.length && b < body.rig.pivots.length && rig.getZ(i) >= 0.5 - 0.01, `${f} bones`);
        assert.ok(a === b || P[a] === b || P[b] === a, `${f} lod ${lod}: bones ${a} and ${b} are not joined`);
      }
      // a face wound against its normals is culled (a mane that is not there) or lit from behind (a wing)
      let back = 0;
      const p = g.getAttribute('position'), m = g.getAttribute('normal'), at = (x: typeof p, i: number) => [x.getX(i), x.getY(i), x.getZ(i)];
      for (let i = 0; i < g.index!.count; i += 3) {
        const q = [0, 1, 2].map((k) => g.index!.getX(i + k)), [A, B, C] = q.map((k) => at(p as never, k)), N = q.map((k) => at(m as never, k));
        const u = B.map((x, k) => x - A[k]), w = C.map((x, k) => x - A[k]), f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        if (f[0] * (N[0][0] + N[1][0] + N[2][0]) + f[1] * (N[0][1] + N[1][1] + N[2][1]) + f[2] * (N[0][2] + N[1][2] + N[2][2]) < 0) back++;
      }
      assert.ok(back <= tris * 0.03, `${f} lod ${lod}: ${back} of ${tris} faces inside out`);
    }
  }
});

test('every kind of the living world that keeps cattle, sheep, goats, pigs, horses, dogs, deer, wolves, hens draws a baked body and a coat', () => {
  const a = new Float32Array(3), b = new Float32Array(3), c = new Float32Array(3);
  const want: Record<string, string> = { deer: 'deer', boar: 'boar', pig: 'boar', wolf: 'wolf', dog: 'wolf', fox: 'wolf', 'wild-goat': 'goat', goat: 'goat', sheep: 'sheep', 'wild-sheep': 'sheep', cattle: 'cattle', aurochs: 'cattle', horse: 'horse', 'wild-horse': 'horse', chicken: 'chicken' };
  for (const look of animalDefs()) {
    if (want[look.id]) assert.equal(look.form, want[look.id], look.id);
    if (!hasAnimal(look.form)) continue;
    assert.equal(bodyFor(look, 0).opts.pose?.length, 4);
    for (let i = 0; i < 200; i++) {
      const k = coatOf(look.id, look.form, i * 77, i >> 4, i % 5 === 0, a, b, c);
      assert.ok(k.code > 0 && (k.code & 15) <= 10 && k.code < 65536, 'code');
      for (const v of [a, b, c]) for (const x of v) assert.ok(x > 0 && x < 0.95, `${look.id} colour ${x}`);
      if (i % 5 === 0 && look.form === 'deer') assert.equal(k.bits & 1, 0, 'no antlers on a fawn');
    }
  }
});

// the gait of bodymat.ts (footPath, legShift, legTurn), worked out here on the CPU for the walk
const hang = (y: number, z: number) => Math.atan2(z, -y), fract = (x: number) => x - Math.floor(x), cl = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
function foot(f: string, k: number, u: number): { z: number; y: number; stance: boolean } {
  const P = animalBody(f, 0)!.body.rig.pivots, H0 = P[4 + 2 * k], K = P[5 + 2 * k], F = P[12 + k], t = u * 2 * Math.PI;
  const o = [0.75, 0.25, 0, 0.5][k], duty = 0.63, reach = wayOf(f)[0] * duty, q = fract(u + o);
  const stance = q < duty, s = (q - duty) / (1 - duty);
  const pz = stance ? reach * (0.5 - q / duty) : reach * (s * s * (3 - 2 * s) - 0.5), py = stance ? 0 : 0.027 * (k < 2 ? 1 : 1.3) * Math.sin(Math.PI * s);
  const offY = -0.016 + 0.007 * Math.cos(2 * t), g = k < 2 ? 0.32 : 0.14;
  const Ty = F[1] + py - offY, Tz = F[2] + pz, Hy = H0[1] - 0.09 * Math.abs(pz) * g / 0.32, Hz = H0[2] + cl(pz, -0.4, 0.4) * g;
  const la = Math.hypot(K[1] - H0[1], K[2] - H0[2]), lb = Math.hypot(F[1] - K[1], F[2] - K[2]);
  const d0 = Math.hypot(F[1] - H0[1], F[2] - H0[2]), d1 = cl(Math.hypot(Ty - Hy, Tz - Hz), Math.abs(la - lb) + 0.02, la + lb - 0.001);
  const q0 = Math.acos(cl((la * la + d0 * d0 - lb * lb) / (2 * la * d0), -1, 1)), q1 = Math.acos(cl((la * la + d1 * d1 - lb * lb) / (2 * la * d1), -1, 1));
  const bend = hang(K[1] - H0[1], K[2] - H0[2]) - hang(F[1] - H0[1], F[2] - H0[2]) >= 0 ? q0 : -q0;
  const nk = hang(Ty - Hy, Tz - Hz) + bend + (k < 2 ? 1 : -1) * (q1 - q0);
  const Ky = Hy - la * Math.cos(nk), Kz = Hz + la * Math.sin(nk), a = hang(Ty - Ky, Tz - Kz);
  return { z: Kz + lb * Math.sin(a), y: Ky - lb * Math.cos(a) + offY, stance };
}
test('walking, a foot on the ground stays where it was set down, and no foot goes under the ground', () => {
  for (const line of ['a == 1 ? 0.63 : a == 4 ? 0.45 : 0.22', 'a == 1 ? (k == 0 ? 0.75 : k == 1 ? 0.25 : k == 2 ? 0.0 : 0.5)', 'off.y = -0.016 + 0.007 * cos(2.0 * t)', 'float g = k < 2 ? 0.32 : 0.14;']) assert.ok(BODY_ANIM_GLSL.includes(line), `the shader's gait has changed: ${line}`);
  for (const f of QUADS) for (let k = 0; k < 4; k++) {
    const F = animalBody(f, 0)!.body.rig.pivots[12 + k];
    let at = NaN, slip = 0, low = 0;
    for (let i = 0; i <= 400; i++) {
      const u = i / 200, p = foot(f, k, u), w = p.z + u * wayOf(f)[0];
      if (!p.stance) at = NaN; else { if (Number.isNaN(at)) at = w; slip = Math.max(slip, Math.abs(w - at)); }
      low = Math.max(low, F[1] - p.y);
    }
    assert.ok(slip < 0.03, `${f} foot ${k} slides ${slip.toFixed(3)}`);
    assert.ok(low < 0.02, `${f} foot ${k} sinks ${low.toFixed(3)}`);
  }
});

test('grazing, the muzzle is at the grass', () => {
  for (const f of QUADS) {
    const look = animalDefs().find((l) => l.form === f)!, o = bodyFor(look, 0), P = o.body.rig.pivots, [n, h, , lean] = o.opts.pose!;
    const g = o.body.geo, p = g.getAttribute('position'), r = g.getAttribute('aRig');
    let low = 9;
    for (let i = 0; i < p.count; i++) if (r.getX(i) === 2 && r.getZ(i) > 0.99 && g.getAttribute('aSel').getX(i) === 0) {
      const y = p.getY(i) - P[2][1], z = p.getZ(i) - P[2][2];
      const y1 = y * Math.cos(h) - z * Math.sin(h) + P[2][1] - P[1][1], z1 = y * Math.sin(h) + z * Math.cos(h) + P[2][2] - P[1][2];
      const y2 = y1 * Math.cos(n) - z1 * Math.sin(n) + P[1][1] - P[0][1], z2 = y1 * Math.sin(n) + z1 * Math.cos(n) + P[1][2] - P[0][2];
      low = Math.min(low, y2 * Math.cos(lean) - z2 * Math.sin(lean) + P[0][1]);
    }
    assert.ok(low > -0.08 && low < 0.12, `${f}: lowest point of the head ${low.toFixed(3)}`);
  }
});

test('the fuller crowns cost no more than the sparse ones did: triangles and leaf-card area (what is overdrawn), mean of the variants', () => {
  // [near, middle, far] as they were on 2027-01-02, triangles and area of a tree of unit height
  const WAS: [TreeKind, number[], number[]][] = [['broadleaf', [1807, 574, 326], [4.38, 5.86, 9.06]], ['willow', [1427, 753, 297], [3.8, 4.52, 5.59]], ['birch', [2805, 856, 436], [4.27, 5.72, 9.13]], ['apple', [11181, 1967, 531], [10.73, 16.92, 20.56]], ['tropical', [2178, 660, 332], [4.0, 6.05, 11.14]], ['mangrove', [3125, 1030, 526], [5.97, 7.6, 12.59]], ['olive', [12145, 1831, 358], [4.14, 7.85, 11.99]], ['fig', [8317, 1609, 432], [9.39, 12.92, 22.8]]];
  let was = 0, now = 0;
  for (const [kind, T, A] of WAS) for (const lod of [0, 1, 2]) {
    let t = 0, a = 0;
    for (let v = 0; v < 3; v++) {
      const g = treeGeometry(kind, lod, v), p = g.getAttribute('position').array, c = g.getAttribute('aCard').array, ix = g.index!.array;
      t += ix.length / 9;
      for (let i = 0; i < ix.length; i += 3) if (c[ix[i]] > 0.5) {
        const [x, y, z] = [ix[i] * 3, ix[i + 1] * 3, ix[i + 2] * 3], u = [0, 1, 2].map((e) => p[y + e] - p[x + e]), w = [0, 1, 2].map((e) => p[z + e] - p[x + e]);
        a += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 6;
      }
    }
    assert.ok(t <= T[lod] * 1.01, `${kind} lod ${lod}: ${t.toFixed(0)} triangles, ${T[lod]} before`);
    assert.ok(a <= A[lod] * 1.01, `${kind} lod ${lod}: leaf area ${a.toFixed(2)}, ${A[lod]} before`);
    was += T[lod]; now += t;
  }
  assert.ok(now <= was, `${now.toFixed(0)} triangles for all, ${was} before`);
});

test('a far tree stands on a trunk, and no part of it has a normal of no length (black)', () => {
  for (const kind of ['broadleaf', 'willow', 'birch', 'acacia', 'palm', 'conifer'] as TreeKind[]) for (const lod of [0, 1] as const) {
    const g = farCrownGeometry(kind, 0, lod, null), p = g.getAttribute('position'), n = g.getAttribute('normal'), ix = g.index!.array;
    let low = 9;
    for (let i = 0; i < ix.length; i += 3) {
      const [a, b, c] = [ix[i], ix[i + 1], ix[i + 2]], u = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a)], w = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a), p.getZ(c) - p.getZ(a)];
      if (Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) < 1e-9) continue;
      for (const q of [a, b, c]) { low = Math.min(low, p.getY(q)); assert.ok(Math.hypot(n.getX(q), n.getY(q), n.getZ(q)) > 0.9, `${kind} lod ${lod}: a normal of no length`); }
    }
    assert.ok(low < 0.081, `${kind} lod ${lod}: the lowest part hangs at ${low.toFixed(3)}`);
  }
});

test('plants by a way are drawn up to its edge: moved, never into the way or a neighbouring one, never added', () => {
  const R = 6000, dir = (x: number, z: number): [number, number, number] => { const l = Math.hypot(x, R, z); return [x / l, R / l, z / l]; };
  const way: number[] = [];
  for (let i = -20; i <= 20; i++) way.push(...dir(i * 1.6, 0), 2);
  way.push(...dir(0, 5), 2); // (a wall's foot close by)
  const out: [number, number, number] = [0, 0, 0];
  let moved = 0;
  for (let x = -10; x <= 10; x += 0.7) for (let z = -8; z <= 8; z += 0.37) {
    const p = dir(x, z);
    if (cleared(way, ...p, R)) { assert.equal(toVerge(way, ...p, R, 2.6, 0.1, 0, out), false); continue; }
    if (!toVerge(way, ...p, R, 2.6, 0.1, 0, out)) continue;
    moved++;
    assert.ok(!cleared(way, ...out, R), 'stands in the way');
    assert.ok(Math.hypot(out[0] - p[0], out[1] - p[1], out[2] - p[2]) * R < 2.2, 'moved too far');
  }
  assert.ok(moved > 100, `${moved} moved`);
});

test('the leaves of the far trees\' cards come from a picture of their own, and a willow wears nothing but willow', () => {
  const tiles = (k: TreeKind, lod: number): Set<number> => {
    const g = treeGeometry(k, lod, 0), uv = g.getAttribute('aLeafUv'), c = g.getAttribute('aCard'), s = new Set<number>();
    for (let i = 0; i < c.count; i++) if (c.getX(i) > 0.9) s.add((uv.getX(i) >= 0.5 ? 1 : 0) + 2 * Math.floor((1 - uv.getY(i)) * 3));
    return s;
  };
  for (const lod of [0, 1, 2]) {
    assert.deepEqual([...tiles('willow', lod)], [4]);
    for (const k of ['broadleaf', 'birch', 'apple'] as TreeKind[]) assert.deepEqual([...tiles(k, lod)], [lod ? 5 : k === 'broadleaf' ? 0 : 1], `${k} ${lod}`);
  }
});

test('on a hillside every foot of a beast is on the ground, whichever way it faces, and its legs stand upright', () => {
  const R = 2000, u = [0.48, 0.6, 0.64];
  // a slope of 1 in 3 about, across east and north
  const height = (x: number, y: number, z: number): number => R + 0.25 * R * (x - u[0]) + 0.3 * R * (y - u[1]);
  const f = footing(height, u[0], u[1], u[2], R, 0.7, [0, 0, 0]);
  assert.ok(Math.hypot(f[0], f[1]) > 0.2, 'the slope is seen');
  const m = new Float32Array(16);
  for (let hd = 0; hd < 6.28; hd += 0.5) {
    bodyMatrix(m, u[0], u[1], u[2], f[2], hd, 1.4); onSlope(m, u[0], u[1], u[2], hd, 1.4, f[0], f[1]);
    for (const [x, z] of [[0.2, 0.5], [-0.2, 0.5], [0.2, -0.5], [-0.2, -0.5]]) {
      const p = [0, 1, 2].map((k) => m[k] * x + m[8 + k] * z + m[12 + k]), l = Math.hypot(p[0], p[1], p[2]);
      assert.ok(Math.abs(l - height(p[0] / l, p[1] / l, p[2] / l)) < 0.03, `heading ${hd}: a foot is ${(l - height(p[0] / l, p[1] / l, p[2] / l)).toFixed(3)} m off the ground`);
    }
    assert.ok(Math.abs((m[4] * u[0] + m[5] * u[1] + m[6] * u[2]) / 1.4 - 1) < 1e-5, 'upright');
  }
  // and what stands near the camera is drawn so
  assert.match(readFileSync(new URL('../src/render/life/animals.ts', import.meta.url), 'utf8'), /if \(stands\) onSlope\(_mat/);
});
