// GENESIS — lane TOWN, item 7: the things that stand about a village (render/life/things.ts): what stands where follows from
// the building's work and the era, never across a door; the shapes stay within their budget and carry the building batches' layout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { REPLACED, SURF_THING, THING_IDS, readThings, thingFar, thingsOf, type ThingId } from '../src/render/life/things.ts';
import { readScanPack } from '../src/render/gen/scanpack.ts';
import { YARD_PROPS, yardPropMesh } from '../src/render/gen/buildinggen.ts';
import type { BuildingKind } from '../src/render/life/catalog.ts';

const ab = (f: string): ArrayBuffer => { const b = readFileSync(new URL(f, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const EXT: [number, number, number, number] = [-3, 3, -4, 4];
const seen = (kind: BuildingKind, era: number): Set<ThingId> => { const s = new Set<ThingId>(); for (let id = 1; id < 400; id++) for (const t of thingsOf(kind, id, era, EXT)) s.add(t.id); return s; };

test('every thing is there, near at most 1,500 triangles and far at most 250, laid out as the buildings are', () => {
  const T = readThings(ab('../src/render/life/things/village.mesh'))!;
  const kit = yardPropMesh(YARD_PROPS[1], 0);
  for (const id of THING_IDS) {
    const m = T.get(id)!;
    assert.ok(m, id);
    const near = m.near.index!.count / 3, far = m.far.index!.count / 3;
    assert.ok(near > 100 && near <= 1500, `${id} near ${near}`);
    assert.ok(far >= 40 && far <= 250, `${id} far ${far}`);
    for (const g of [m.near, m.far]) for (const a of ['position', 'normal', 'color', 'uv', 'aKit']) {
      const x = g.getAttribute(a), y = kit.getAttribute(a);
      assert.equal(x.itemSize, y.itemSize); assert.equal(x.array.constructor, y.array.constructor);
    }
    assert.equal(m.near.getAttribute('aKit').getX(0), SURF_THING);
    const uv = m.near.getAttribute('uv');
    for (let v = 0; v < uv.count; v++) assert.ok(uv.getX(v) >= 0 && uv.getX(v) <= 1 && uv.getY(v) >= 0 && uv.getY(v) <= 1);
  }
  const pack = readScanPack(ab('../src/render/gen/scans/things.scan'))!;
  assert.deepEqual([pack.size, pack.layers.length], [[4096, 4096], 2]);
  assert.ok(statSync(new URL('../src/render/gen/scans/things.scan', import.meta.url)).size < 8e6);
});

test('a basket has an inside: its skin is drawn from both sides (it was a dark crescent on the grass)', () => {
  const m = readThings(ab('../src/render/life/things/village.mesh'))!.get('basket')!;
  for (const g of [m.near, m.far]) {
    const p = g.getAttribute('position'), ix = g.index!, sum = [0, 0, 0];
    let all = 0;
    for (let t = 0; t < ix.count; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [p.getX(ix.getX(t + k)), p.getY(ix.getX(t + k)), p.getZ(ix.getX(t + k))]);
      const u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (let k = 0; k < 3; k++) sum[k] += n[k];
      all += Math.hypot(...n);
    }
    assert.ok(Math.hypot(...sum) < all * 1e-3, `open skin: ${Math.hypot(...sum) / all}`);
  }
});

test('a people has the things of its age: no iron pot, barrel or cart before iron, no spear or jar beside an engine-age house', () => {
  const old = ['campfire', 'barrel', 'cart', 'anvil', 'stall', 'trough'] as ThingId[];
  const kinds: BuildingKind[] = ['hut', 'wattle', 'granary', 'store-pit', 'workshop', 'pen', 'market', 'temple', 'mine', 'gate'];
  for (const k of kinds) for (const era of [0, 1]) for (const t of seen(k, era)) assert.ok(!old.includes(t), `${t} at a ${k}, era ${era}`);
  for (const era of [2, 3]) for (const k of kinds) for (const t of seen(k, era)) assert.ok(!['campfire', 'barrel', 'cart', 'anvil'].includes(t), `${t} at a ${k}, era ${era}`);
  for (const t of seen('brick-house', 9)) assert.ok(!['spear', 'shield', 'jar', 'drum', 'plough'].includes(t), t);
  assert.ok(seen('granary', 3).has('jar') && seen('granary', 5).has('sack') && seen('forge', 5).has('bellows') && seen('barn', 5).has('plough') && seen('dock', 3).has('rowboat') && seen('market', 6).has('stall'));
  assert.ok(seen('hut', 5).has('campfire'));
});

test('things stand outside the walls, never before the door, the same each time; small ones are not drawn far off', () => {
  for (const kind of ['timber', 'granary', 'workshop', 'forge', 'temple'] as BuildingKind[]) for (let id = 1; id < 300; id++) for (let era = 0; era < 11; era++) {
    const l = thingsOf(kind, id, era, EXT);
    assert.deepEqual(l, thingsOf(kind, id, era, EXT));
    for (const t of l) {
      assert.ok(t.x < EXT[0] || t.x > EXT[1] || t.z < EXT[2], `${t.id} inside a ${kind}`);
      assert.ok(t.z <= EXT[3], `${t.id} stands before the door of a ${kind}`);
    }
  }
  assert.ok(thingFar(0.36) < 200 && thingFar(3.4) <= 900);
  for (const p of REPLACED) assert.ok((YARD_PROPS as readonly string[]).includes(p));
});
