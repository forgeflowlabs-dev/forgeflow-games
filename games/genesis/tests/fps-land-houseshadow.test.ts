// The houses' shadows lay apart from them on every slope (2027-01-02, render/life/houseshadow.ts): beyond 55 m a house cast
// an oversized box without an underside, and light went out through it. Checked with light rays from a sloping ground:
// what stands in for a house shades what the whole house shades (at most 4 % missing, 2 % where none belongs), for a
// fraction of its triangles. The old box fails both by far.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DoubleSide, FrontSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry } from 'three';
import { buildingMesh } from '../src/render/gen/buildinggen.ts';
import { materialAt } from '../src/render/life/catalog.ts';
import { Buildings } from '../src/render/life/buildings.ts';

type P = { shadowProxy(this: { proxies: WeakMap<object, unknown>; solidProxy: boolean }, lm: unknown): BufferGeometry };
const proxy = (lm: unknown, solid: boolean): BufferGeometry => (Buildings.prototype as unknown as P).shadowProxy.call({ proxies: new WeakMap(), solidProxy: solid }, lm);

test('a far house shades the ground the house itself would shade, at its very foot too', () => {
  // (only faces turned away from the sun cast: seen from the ground, looking up the light, those are front faces)
  const back = new MeshBasicMaterial({ side: FrontSide }), both = new MeshBasicMaterial({ side: DoubleSide });
  let oldMiss = 0, oldN = 0, oldExtra = 0;
  for (const [kind, era, w, d] of [['mudbrick', 3, 7, 6], ['stone-house', 5, 8, 6], ['half-timber', 5, 8, 6], ['longhouse', 3, 14, 6], ['barn', 5, 12, 8]] as [string, number, number, number][]) {
    let n = 0, miss = 0, extra = 0, tris = 0, full = 0;
    for (let hv = 0; hv < 6; hv += 2) {
      const lm = buildingMesh({ kind, mat: materialAt(era >= 5 ? 12 : 3), style: 2, era, mood: 0, w, d, lod: 1, hv } as never);
      const whole = new Mesh(lm.geo, both), now = new Mesh(proxy(lm, true), back), was = new Mesh(proxy(lm, false), back);
      tris += now.geometry.index!.count / 3; full += lm.geo.index!.count / 3;
      const rc = new Raycaster(); rc.near = 0.01;
      const hit = (m: Mesh, o: Vector3, s: Vector3): boolean => { rc.set(o, s); return rc.intersectObject(m).length > 0; };
      for (const [az, el] of [[2.2, 0.35], [3.9, 0.9]]) {
        const s = new Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
        for (let x = -18; x < 18; x += 1) for (let z = -18; z < 18; z += 1) {
          // (the ground falls by 18 % toward +z)
          const o = new Vector3(x, -0.3 - 0.18 * (z + d / 2), z), flat = new Vector3(x, Math.min(o.y, 0.2), z);
          if ([[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => hit(whole, flat, new Vector3(a, 0, b)))) continue;
          const t = hit(whole, o, s), c = hit(now, o, s), c0 = hit(was, o, s);
          if (t) { n++; oldN++; if (!c) miss++; if (!c0) oldMiss++; } else { if (c) extra++; if (c0) oldExtra++; }
        }
      }
    }
    if (process.env.LAND_LOG) console.log(kind, n, miss, extra, tris / 3, full / 3);
    assert.ok(n > 300 && miss <= n * 0.04, `${kind}: ${miss} of ${n} shaded points lie in the sun`);
    assert.ok(extra <= n * 0.02, `${kind}: ${extra} points in a shadow that is not there (${n} true)`);
    assert.ok(tris < full * 0.6, `${kind}: ${tris / 3} triangles of ${full / 3}`);
  }
  assert.ok(oldMiss > oldN * 0.1 && oldExtra > oldN * 0.2, `(the old box: ${oldMiss} missing, ${oldExtra} too many of ${oldN})`);
});

test('the walls of a dwelling run deep enough to meet a slope', () => {
  for (const kind of ['hut', 'wattle', 'mudbrick', 'stone-house', 'timber', 'longhouse', 'barn']) for (let hv = 0; hv < 6; hv++) for (const lod of [0, 1]) {
    const g = buildingMesh({ kind, mat: materialAt(3), style: 2, era: 2, mood: 0, w: 6, d: 5, lod, hv } as never).geo;
    g.computeBoundingBox();
    assert.ok(g.boundingBox!.min.y <= -1.9, `${kind} ${hv} lod ${lod}: its foot ends at ${g.boundingBox!.min.y}`);
  }
});
