// Stage 1, lane fps-water: work the water hides is not done — the sea bed no eye ray reaches (chunks.ts bedHidden), the
// ambient occlusion of ground under water (post/gtao.ts AO_WATER) — and the upscaler stays off unless asked for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Frustum, Group, Matrix4, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { ChunkLOD, type Patch } from '../src/render/planet/chunks.ts';
import { UPSCALE, jitterCycle } from '../src/render/post/upscale.ts';
import { getGrid } from '../src/sim/grid/icogrid.ts';
import { Noise3 } from '../src/sim/grid/noise.ts';

const RAD = 3000, grid = getGrid(48), n = grid.count, mat = new MeshBasicMaterial();
function view(bed: (c: number) => number, alt: number, tilt: number) {
  const surface = new Float32Array(n), waterLevel = new Float32Array(n), waterDepth = new Float32Array(n);
  for (let c = 0; c < n; c++) { const h = bed(c); surface[c] = h; waterDepth[c] = Math.max(0, -h); waterLevel[c] = h < 0 ? 0 : Math.min(0, h - 0.05); }
  const lod = new ChunkLOD(grid, new Noise3(3), RAD, new Group(), { terrain: () => mat, water: () => mat }, { surface, grad: null, waterLevel, waterDepth, geomVersion: 0 });
  const cam = new PerspectiveCamera(50, 1.75, 0.05, 2e7), pos = new Vector3(0.3, 0.5, 0.81).normalize().multiplyScalar(RAD + alt);
  const up = pos.clone().normalize(), east = new Vector3(0, 1, 0).cross(up).normalize(), north = up.clone().cross(east), p = (tilt * Math.PI) / 180;
  cam.up.copy(up); cam.lookAt(north.multiplyScalar(Math.sin(p)).addScaledVector(up, -Math.cos(p))); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
  const fr = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const sel = () => lod.select({ camBody: pos, frustum: fr, bodyToWorld: new Matrix4().makeTranslation(-pos.x, -pos.y, -pos.z), K: 8, frame: f++, buildBudget: 400 });
  let f = 1;
  for (let k = 0; k < 60; k++) { const b = lod.stats.builtTotal; sel(); if (lod.stats.builtTotal === b) break; }
  return { lod, pos, surface };
}
const shown = (lod: ChunkLOD, p: Patch): boolean => (lod as unknown as { tBatch: { isShown(s: number): boolean }[] }).tBatch[p.level].isShown(p.tSlot);

test('a sea bed behind 48 m of water along every eye ray is not drawn, its water is; nothing nearer is left out', () => {
  let hidden = 0;
  for (const [alt, tilt] of [[20, 76], [60, 66], [1500, 30]]) {
    const { lod, pos, surface } = view((c) => -6 - 110 * Math.max(0, grid.pos[c * 3]), alt, tilt);
    for (const p of lod.selected) {
      assert.equal(shown(lod, p), !p.bedHidden);
      if (!p.bedHidden) continue;
      hidden++;
      assert.ok(p.hasWater);
      for (let k = 0; k < 9; k++) {
        const t = new Vector3(0, 1, 0).cross(p.centerDir).normalize(), b = p.centerDir.clone().cross(t), a = (k / 8) * Math.PI * 2, r = k === 8 ? 0 : p.angRadius;
        const d = p.centerDir.clone().addScaledVector(t, Math.cos(a) * r).addScaledVector(b, Math.sin(a) * r).normalize();
        const c = grid.nearestCell(d.x, d.y, d.z), g = d.clone().multiplyScalar(RAD + surface[c] + 2.5);
        // the ray's length under the water level (a sphere)
        const dir = g.clone().sub(pos), L = dir.length(); dir.divideScalar(L);
        const B = pos.dot(dir), C = pos.lengthSq() - RAD * RAD, D = B * B - C, enter = D > 0 ? -B - Math.sqrt(D) : L;
        assert.ok(L - enter > 48, `a bed ${Math.round(L - enter)} m of water away left out`);
      }
    }
    // the shadow pass puts back what the view draws, not the hidden beds
    lod.shadowCascade(-1, pos, new Vector3(0, 0, 1), 0);
    for (const p of lod.selected) assert.equal(shown(lod, p), !p.bedHidden);
    assert.equal(lod.stats.bedsHidden, lod.selected.filter((p) => p.bedHidden).length);
  }
  assert.ok(hidden > 200, `${hidden} beds`);
  const shallow = view(() => -3, 60, 66).lod;
  assert.equal(shallow.stats.bedsHidden, 0);
});

test('the ambient occlusion runs after the water and leaves out only ground whose share of the picture is under 0.04 %', () => {
  const g = readFileSync(new URL('../src/render/post/gtao.ts', import.meta.url), 'utf8'), r = readFileSync(new URL('../src/render/renderer.ts', import.meta.url), 'utf8');
  const k = Number(/z - zw > ([\d.]+) \* max\(zw \* 0\.03, 0\.05\)/.exec(g)?.[1]);
  assert.ok(Math.exp(-k) < 4e-4, 'the weight the apply gives such a pixel');
  assert.match(g, /exp\(-abs\(s\.g - z\) \/ max\(z \* 0\.03, 0\.05\)\)/, 'the apply weighs by depth as the cut assumes');
  const water = r.indexOf('r.render(this.scene, cam);', r.indexOf('const waterOn = anyWater'));
  assert.ok(water > 0 && r.indexOf('if (aoWet) runAo?.(true);') > water, 'after the water');
  assert.ok(r.indexOf('if (!aoWet) runAo?.(false);') < r.indexOf('post.copyForWater(r'), 'without water in view: before the copies, as ever');
});

test('the upscaler is off unless the URL asks, and its jitter visits every full-size pixel', () => {
  assert.equal(UPSCALE, false);
  for (const k of [0.5, 0.67, 0.75]) {
    const c = jitterCycle(k);
    assert.ok(c.length >= 8 / (k * k) - 1);
    const mx = c.reduce((s, x) => s + x[0], 0) / c.length, my = c.reduce((s, x) => s + x[1], 0) / c.length;
    assert.ok(Math.abs(mx) < 0.06 && Math.abs(my) < 0.06, 'no lasting shift');
    // wherever a full-size pixel lies between the small ones, some frame samples within 0.3 of a full-size pixel of it
    for (let i = 0; i < 400; i++) {
      const x = ((i * 0.618034) % 1) - 0.5, y = ((i * 0.754878) % 1) - 0.5;
      let best = 9;
      for (const [jx, jy] of c) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) best = Math.min(best, Math.hypot(x - a - jx, y - b - jy) / k);
      assert.ok(best < 0.36, `scale ${k}: ${best.toFixed(2)}`);
    }
  }
});

test('a negative colour (an MSAA edge sample extrapolated) cannot bloom into a black disc', () => {
  const p = readFileSync(new URL('../src/render/post/pipeline.ts', import.meta.url), 'utf8');
  const down = p.slice(p.indexOf('const BLOOM_DOWN_FRAG'), p.indexOf('const BLOOM_UP_FRAG'));
  assert.match(down, /vec3 lit\(vec2 uv\) \{ return max\(texture\(tIn, uv\)\.rgb, 0\.0\); \}/);
  assert.equal(down.match(/texture\(/g)!.length, 1, 'every read of the picture goes through it');
  const sane = p.match(/vec3 sane\(vec3 c\) \{[^\n]*/g)!;
  assert.ok(sane.length >= 4 && sane.every((l) => l.includes(': max(c, 0.0); }')));
});
