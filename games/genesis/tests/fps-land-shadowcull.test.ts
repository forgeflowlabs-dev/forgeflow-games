// Stage 1, fps-land — shadow casters nobody can see (render/planet/shadowcull.ts, ChunkLOD.seenFloor):
// (1) brute force: a sphere holding any point of the way from a pixel's ground to the sun is never left out of the
//     cascade that pixel reads, and a sphere wholly in ('2') holds no small sphere that is out;
// (2) a coast under a world with a 160 m deep sea: with the two rules under 60 % of the patches are drawn into the
//     cascades (without them nearly every selected patch is: the sea bed counted as a 160 m tall caster);
// (3) and rays marched from ground that is seen to the sun never meet a patch that was left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Frustum, Group, Matrix4, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { ChunkLOD, PATCH_RES, type Patch } from '../src/render/planet/chunks.ts';
import { BED_PATH, BED_SLACK, CullPass, cascadePass, slabSlack } from '../src/render/planet/shadowcull.ts';
import { SunShadows } from '../src/render/planet/lights.ts';
import { getGrid } from '../src/sim/grid/icogrid.ts';
import { Noise3 } from '../src/sim/grid/noise.ts';

let seed = 4242;
const rnd = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
const dirRnd = (): Vector3 => { const v = new Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1); return v.lengthSq() > 0.01 ? v.normalize() : new Vector3(0, 1, 0); };

function scene(R: number, camH: number, tilt: number, sunEl: number, dist: number) {
  const up = dirRnd(), east = new Vector3(0.31, 0.77, -0.2).cross(up).normalize(), north = up.clone().cross(east);
  const cam = up.clone().multiplyScalar(R + camH);
  const az = rnd() * 6.283;
  const look = east.clone().multiplyScalar(Math.cos(az)).addScaledVector(north, Math.sin(az)).multiplyScalar(Math.cos(tilt)).addScaledVector(up, -Math.sin(tilt)).normalize();
  const pc = new PerspectiveCamera(50, 16 / 9, 0.05, 2e7);
  pc.up.copy(up); pc.position.set(0, 0, 0); pc.lookAt(look); pc.updateMatrixWorld(true);
  const b2w = new Matrix4().makeTranslation(-cam.x, -cam.y, -cam.z);
  const sa = rnd() * 6.283;
  const sun = east.clone().multiplyScalar(Math.cos(sa)).addScaledVector(north, Math.sin(sa)).multiplyScalar(Math.cos(sunEl)).addScaledVector(up, Math.sin(sunEl)).normalize();
  const sh = new SunShadows(2048);
  const near = Math.max(0.5, Math.min(camH * 0.2, 50));
  sh.fit(pc, sun, 4, near, dist, Math.min(4000, R), cam.clone().negate());
  return { up, cam, look, pc, b2w, sun, sh, near };
}

test('the swept test never leaves out a caster whose shadow a pixel of the cascade reads', () => {
  let n = 0, out = 0, full = 0;
  for (let s = 0; s < 60; s++) {
    const R = [1500, 3000, 6000][s % 3];
    const S = scene(R, 3 + rnd() * 900, rnd() * 1.4, 0.02 + rnd() * 1.4, 600 + rnd() * 3000);
    for (let k = 0; k < 4; k++) {
      const cc = S.sh.centers[k].clone().add(S.cam), slack = slabSlack(S.sh.texel[k], S.sh.splits[k]);
      const floor = -rnd() * 60, near = k ? S.sh.splits[k - 1] : 0;
      const pass = cascadePass(new CullPass(), S.sun, S.look, S.cam, cc, S.sh.radii[k], R + floor, near - slack, S.sh.splits[k] + slack,
        S.sh.cascadeFrustum(k, new Frustum()), S.b2w, S.sh.texel[k]);
      const inv = new Matrix4().copy(S.pc.projectionMatrix).invert();
      for (let i = 0; i < 400; i++) {
        // a pixel's ground: a view ray at a depth in the slab, over the lowest ground and lit by a sun that is up there
        const z = Math.max(near, S.near) + rnd() * (S.sh.splits[k] - Math.max(near, S.near));
        const p = new Vector3(rnd() * 2 - 1, rnd() * 2 - 1, 0.5).applyMatrix4(inv); p.multiplyScalar(-z / p.z);
        p.applyMatrix4(S.pc.matrixWorld).add(S.cam);
        const h = p.length();
        if (h < R + floor) continue;
        // a caster holding a point of the way to the sun (inside the light box: 4000 m or R toward the sun)
        const t = rnd() * rnd() * 0.98 * Math.min(4000, R);
        // (light that comes from under the lowest ground is stopped by the ground on the way, whatever stands beyond)
        const low = Math.max(0, Math.min(t, -p.dot(S.sun)));
        if (p.clone().addScaledVector(S.sun, low).length() < R + floor) continue;
        const q = p.clone().addScaledVector(S.sun, t), r = 0.2 + rnd() * rnd() * 120;
        const c = q.clone().addScaledVector(dirRnd(), r * rnd());
        const got = pass.test(c.x, c.y, c.z, r);
        assert.notEqual(got, 0, `scene ${s} cascade ${k}: a caster ${t.toFixed(1)} m up the light, radius ${r.toFixed(1)}, was left out`);
        n++;
      }
      for (let i = 0; i < 400; i++) {
        const c = cc.clone().addScaledVector(dirRnd(), S.sh.radii[k] * 2.5 * rnd()), r = 1 + rnd() * 60;
        const got = pass.test(c.x, c.y, c.z, r);
        if (got === 0) out++;
        if (got === 2) { full++; const c2 = c.clone().addScaledVector(dirRnd(), r * 0.5 * rnd()); assert.notEqual(pass.test(c2.x, c2.y, c2.z, r * 0.4), 0, 'a sphere inside one that is surely in'); }
      }
    }
  }
  assert.ok(n > 40000, `cases ${n}`);
  assert.ok(out > 20000 && full > 1000, `the test decides something: out ${out}, surely in ${full}`);
});

/** a world with a flat land, hills on it, and a sea bed 160 m down past a shelf; the camera over the coast looks out to sea */
function coast() {
  const grid = getGrid(96), n = grid.count, R = 3000;
  const surface = new Float32Array(n), waterLevel = new Float32Array(n), waterDepth = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const x = grid.pos[c * 3];
    const land = 12 + 70 * Math.max(0, Math.sin(grid.pos[c * 3 + 1] * 23) * Math.cos(grid.pos[c * 3 + 2] * 19));
    const s = x > 0 ? Math.min(land, 4 + x * 900) : x > -0.1 ? x * 300 : Math.max(-160, -30 + (x + 0.1) * 1300);
    surface[c] = s;
    if (s < -0.02) { waterDepth[c] = -s; waterLevel[c] = 0; } else waterLevel[c] = s < 30 ? Math.min(0, s - 0.3) : s - 30;
  }
  const fields = { surface, grad: null, waterLevel, waterDepth, geomVersion: 1 };
  const mat = new MeshBasicMaterial();
  const lod = new ChunkLOD(grid, new Noise3(3), R, new Group(), { terrain: () => mat, water: () => mat }, fields);
  lod.castShadows = true;
  return { grid, R, fields, lod };
}

test('the deep sea bed casts nothing, and no ray from seen ground to the sun meets a patch that was left out', () => {
  const { grid, R, fields, lod } = coast();
  const up = new Vector3(0.02, 0.62, 0.78).normalize();
  const cam = up.clone().multiplyScalar(R + 70 + Math.max(0, grid.sample(fields.surface, up.x, up.y, up.z)));
  // along the coast, a little out to sea, 12 deg down
  const west = new Vector3(-1, 0, 0).addScaledVector(up, up.x).normalize();
  const look = west.clone().multiplyScalar(0.25).addScaledVector(up.clone().cross(west), 0.968).multiplyScalar(Math.cos(0.21)).addScaledVector(up, -Math.sin(0.21)).normalize();
  const pc = new PerspectiveCamera(50, 16 / 9, 0.05, 2e7);
  pc.up.copy(up); pc.lookAt(look); pc.updateMatrixWorld(true);
  const b2w = new Matrix4().makeTranslation(-cam.x, -cam.y, -cam.z);
  const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(pc.projectionMatrix, pc.matrixWorldInverse));
  const K = Math.max(3, 963 / (2 * Math.tan((50 * Math.PI) / 360) * 6 * PATCH_RES));
  let sel: Patch[] = [];
  for (let f = 0; f < 200; f++) sel = lod.select({ camBody: cam, frustum, bodyToWorld: b2w, K, frame: f, buildBudget: 400, buildMs: undefined } as never);
  const shown = new Map<string, boolean>();
  for (const [lv, tb] of ((lod as unknown as { tBatch: ({ show(s: number, on: boolean): void } | null)[] }).tBatch).entries()) {
    if (!tb) continue;
    const o = tb.show.bind(tb);
    tb.show = (s, on) => { shown.set(`${lv}:${s}`, on); o(s, on); };
  }
  let base = 0, drawn = 0, rays = 0, hits = 0;
  for (const el of [0.12, 0.5, 1.1]) {
    const south = up.clone().cross(west).normalize();
    const sun = west.clone().multiplyScalar(0.8).addScaledVector(south, 0.6).multiplyScalar(Math.cos(el)).addScaledVector(up, Math.sin(el)).normalize();
    const sh = new SunShadows(2048);
    sh.fit(pc, sun, 4, 14, 1580, Math.min(4000, R), cam.clone().negate());
    for (let k = 0; k < 4; k++) {
      const cc = sh.centers[k].clone().add(cam), r = sh.radii[k], near = k ? sh.splits[k - 1] : 0, slack = slabSlack(sh.texel[k], sh.splits[k]);
      const box = sh.cascadeFrustum(k, new Frustum());
      const f0 = lod.groundFloorNear(cc.x, cc.y, cc.z, r, cam, look, near);
      base += lod.shadowCascade(k, cam, look, near, box, b2w, { cx: cc.x, cy: cc.y, cz: cc.z, r, el0: el, floor: f0 });
      const f1 = lod.seenFloorNear(cc.x, cc.y, cc.z, r, cam, look, near - slack, sh.splits[k] + slack);
      const pass = cascadePass(new CullPass(), sun, look, cam, cc, r, Number.isFinite(f1) ? R + f1 : -Infinity, near - slack, sh.splits[k] + slack, box, b2w, sh.texel[k]);
      drawn += lod.shadowCascade(k, cam, look, near, box, b2w, { cx: cc.x, cy: cc.y, cz: cc.z, r, el0: el, floor: f1, bed: true, pass });
      // rays: a point of a selected patch's ground that reads this cascade and is seen, marched to the sun
      const a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3(), q = new Vector3(), w = new Vector3();
      const ground = (v: Vector3): number => grid.sample(fields.surface, v.x, v.y, v.z);
      for (let i = 0; i < 6000; i++) {
        const p = sel[(rnd() * sel.length) | 0];
        lod.tcCorners(p, a, b, c);
        let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
        d.copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v).normalize();
        const g = ground(d);
        const pt = d.clone().multiplyScalar(R + g), eye = cam.clone().sub(pt);
        const z = -eye.dot(look);
        if (z < near || z > sh.splits[k] || !frustum.containsPoint(q.copy(pt).applyMatrix4(b2w))) continue;
        if (g < 0 && -g - BED_SLACK > BED_PATH * Math.abs(eye.normalize().dot(d))) continue;   // (terrainmat DEEPBED: not shaded)
        rays++;
        for (let t = 3; t < 1500; t *= 1.03, t += 0.5) {
          q.copy(pt).addScaledVector(sun, t);
          const len = q.length(), gg = ground(w.copy(q).divideScalar(len));
          if (len > R + 90) break;
          // (relief inside a cell, the lattice's chords: 3 m under the cells' plane is surely ground)
          if (len > R + gg - 3) continue;
          let inAny = false, on = false;
          for (const s of sel) {
            if (w.dot(s.centerDir) < Math.cos(s.angRadius)) continue;
            lod.tcCorners(s, a, b, c);
            const e1 = a.clone().cross(b).dot(w), e2 = b.clone().cross(c).dot(w), e3 = c.clone().cross(a).dot(w);
            if ((e1 >= -1e-9 && e2 >= -1e-9 && e3 >= -1e-9) || (e1 <= 1e-9 && e2 <= 1e-9 && e3 <= 1e-9)) { inAny = true; if (shown.get(`${s.level}:${s.tSlot}`)) on = true; }
          }
          if (inAny) { hits++; assert.ok(on, `sun ${el} cascade ${k}: ground at ${gg.toFixed(1)} m shades a seen point at ${g.toFixed(1)} m and was left out`); }
          break;
        }
      }
    }
    lod.shadowCascade(-1, cam, look, 0);
  }
  if (process.env.CULL_LOG) console.log('selected', sel.length, 'patch draws before', base, 'after', drawn, 'rays', rays, 'blocked', hits);
  assert.ok(sel.length > 150 && rays > 1500 && hits > 20, `a view worth testing: ${sel.length} patches, ${rays} rays, ${hits} blocked`);
  assert.ok(drawn < base * 0.6, `patches drawn into the cascades: ${drawn} of ${base}`);
  // under the water everything counts again
  const p = sel.find((x) => x.levMin !== Infinity && x.hMin < -120)!;
  assert.ok(lod.seenFloor(p, cam) > p.hMin + 20, 'the deep bed is not seen from the air');
  assert.equal(lod.seenFloor(p, up.clone().multiplyScalar(R - 20)), p.hMin, 'under water it is');
});
