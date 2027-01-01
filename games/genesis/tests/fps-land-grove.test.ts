// Stage 1, fps-land — how trees stand together (render/life/vegetation.ts GROVE): as many as before, but no longer trunk
// on trunk, of mixed age, and with shrubs at the feet of the trees of an open wood on moist ground (none on dry ground).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getGrid } from '../src/sim/grid/icogrid.ts';
import { Noise3 } from '../src/sim/grid/noise.ts';
import { GroundGradients } from '../src/client/groundgrad.ts';
import { Vegetation } from '../src/render/life/vegetation.ts';

const SHARED = { uTime: { value: 0 }, uWindDir: { value: null }, uCamBody: { value: null }, uBodyToView: { value: null }, uSunDirBody: { value: null } } as never;
type V = { grove: boolean; cellPlants(pv: unknown, c: number): Float32Array };

test('trees of a grove keep apart, differ in age and have shrubs at their feet where it is moist', () => {
  const grid = getGrid(48), n = grid.count, R = 3000;
  const world = (tree: number, moist: number) => {
    const f = (x: number) => new Float32Array(n).fill(x);
    const fields = new Map(Object.entries({ tree: f(tree), shrub: f(0), burnt: f(0), water: f(0), temperature: f(26), moisture: f(moist), snow: f(0), crop: f(0), road: f(0), sand: f(0), soil: f(0.5), treeSpecies: f(-1), shrubSpecies: f(-1), surface: f(20) }));
    const gg = new GroundGradients(grid); gg.update(fields.get('surface')!, R);
    const noise = new Noise3(5);
    return { grid, noise, params: { radius: R }, fields, fieldVersion: new Map([['surface', 1]]), groundRev: gg, ground: { grid, radius: R, noise, surface: fields.get('surface')!, soil: fields.get('soil')!, sand: fields.get('sand')!, snow: fields.get('snow')!, grad: gg.grad } };
  };
  const look = (pv: unknown, grove: boolean) => {
    const veg = new Vegetation(SHARED) as unknown as V; veg.grove = grove;
    let trees = 0, tight = 0, shrubs = 0, h = 0, h2 = 0, foot = 0;
    for (let i = 0; i < 200; i++) {
      const r = veg.cellPlants(pv, (i * 97) % n), t: number[][] = [], s: number[][] = [];
      for (let k = 0; k < r.length; k += 10) (r[k + 5] > 3.2 ? t : s).push([r[k] * R, r[k + 1] * R, r[k + 2] * R, r[k + 5]]);
      const d = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      trees += t.length; shrubs += s.length;
      for (const a of t) { h += a[3]; h2 += a[3] * a[3]; if (t.some((b) => b !== a && d(a, b) < 1.6)) tight++; }
      for (const a of s) if (t.some((b) => d(a, b) < 2.8)) foot++;
    }
    const mean = h / trees;
    return { trees, tight: tight / trees, shrubs, foot, mean, spread: Math.sqrt(h2 / trees - mean * mean) / mean };
  };
  const open = world(0.3, 0.6), was = look(open, false), now = look(open, true);
  if (process.env.LAND_LOG) console.log(JSON.stringify({ was, now }));
  assert.ok(Math.abs(now.trees / was.trees - 1) < 0.05, `trees ${was.trees} -> ${now.trees}`);
  assert.ok(Math.abs(now.mean / was.mean - 1) < 0.08, `their height ${was.mean.toFixed(2)} -> ${now.mean.toFixed(2)}`);
  assert.ok(now.tight < was.tight * 0.35, `trunk on trunk ${was.tight.toFixed(3)} -> ${now.tight.toFixed(3)}`);
  assert.ok(now.spread > was.spread * 1.08, `spread of heights ${was.spread.toFixed(3)} -> ${now.spread.toFixed(3)}`);
  assert.equal(was.shrubs, 0);
  assert.ok(now.shrubs > now.trees * 0.25 && now.foot > now.shrubs * 0.95, `shrubs ${now.shrubs}, at a tree's foot ${now.foot}`);
  assert.ok(look(world(0.3, 0.1), true).shrubs < now.shrubs * 0.05, 'dry ground stays open');
});
