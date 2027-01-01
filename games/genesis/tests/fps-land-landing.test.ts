// Stage 1, fps-land — terrain patches landing while the camera moves (ChunkLOD LAND_CAP). The zoom every player does
// first (13 m up -> 14 km -> back down, 15 s at 15 frames a second, a worker that builds 60 patches a frame), run twice:
// as before, and with the budget kept, the best first and what the view left behind thrown away. Checks:
//   * no frame lands more than a quarter over the preset's budget (it was up to several times that);
//   * clearly fewer patches are landed (copied, uploaded) in all;
//   * the picture is at least as complete: the detail missing on screen (levels short x screen area), frame by frame
//     summed over the flight, is no more than before, and so is the worst second; at rest both end on the same patches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Frustum, Group, Matrix4, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { ChunkLOD, PATCH_RES, type Patch, type PatchPort } from '../src/render/planet/chunks.ts';
import { newPatchAttrs, type PatchReply, type PatchRequest } from '../src/render/planet/patchbuild.ts';
import { getGrid } from '../src/sim/grid/icogrid.ts';
import { Noise3 } from '../src/sim/grid/noise.ts';

const R = 3000, FPS = 15, BUDGET = 24, MOST = BUDGET * 1.25;

function fly(landCap: boolean, perFrame: number) {
  const grid = getGrid(48), n = grid.count;
  const surface = new Float32Array(n);
  for (let c = 0; c < n; c++) surface[c] = 40 * Math.sin(grid.pos[c * 3] * 9) * Math.cos(grid.pos[c * 3 + 2] * 7);
  const attrs = newPatchAttrs(), vcells = Int32Array.from([0]);
  const queue: number[] = [];
  let reply: ((r: PatchReply) => void) | null = null;
  const port: PatchPort = {
    send: (m: PatchRequest) => { if (m.k === 'build') queue.push(m.seq); },
    listen: (_id: number, r: (x: PatchReply) => void) => { reply = r; }, unlisten: () => { /* */ },
  } as never;
  const mat = new MeshBasicMaterial();
  const lod = new ChunkLOD(grid, new Noise3(3), R, new Group(), { terrain: () => mat, water: () => mat },
    { surface, grad: null, waterLevel: new Float32Array(n).fill(-1000), waterDepth: new Float32Array(n), geomVersion: 0 }, { seed: 3, port });
  lod.landCap = landCap;
  const up = new Vector3(0.3, 0.8, 0.52).normalize(), east = new Vector3(0, 1, 0).cross(up).normalize();
  const K = Math.max(3, 963 / (2 * Math.tan((50 * Math.PI) / 360) * 4 * PATCH_RES));
  const cam = new PerspectiveCamera(50, 1.75, 0.05, 1e7);
  const short: number[] = [], landed: number[] = [], sel: string[] = [];
  let out: Patch[] = [];
  const frames = 15 * FPS;
  for (let f = 0; f < frames + 90; f++) {
    const t = Math.min(1, f / frames), u = t < 0.45 ? t / 0.45 : t < 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / 0.45);
    const alt = 13 * Math.pow(13700 / 13, u), tilt = 0.25 + 1.2 * u;
    const ground = 40 * Math.sin(up.x * 9) * Math.cos(up.z * 7);
    // (the point looked at drifts: a player never zooms dead straight)
    const at = up.clone().addScaledVector(east, 0.12 * t).normalize();
    const pos = at.clone().multiplyScalar(R + Math.max(0, ground) + alt);
    const fwd = east.clone().addScaledVector(at, -east.dot(at)).normalize();
    cam.up.copy(at); cam.lookAt(fwd.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(at, -Math.sin(tilt))); cam.updateMatrixWorld(true);
    const fr = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const before = lod.landedTotal;
    out = lod.select({ camBody: pos, frustum: fr, bodyToWorld: new Matrix4().makeTranslation(-pos.x, -pos.y, -pos.z), K, frame: f, buildBudget: f < 2 ? 320 : BUDGET, buildMs: f < 2 ? undefined : 1e6 } as never);
    if (f >= 2) landed.push(lod.landedTotal - before);
    for (let i = 0; i < perFrame && queue.length; i++) reply!({ id: 0, seq: queue.shift()!, attrs: attrs.map((a) => a), vcells });
    let sh = 0;
    for (const p of out) {
      const d = Math.max(1, lod.tcDist(p, pos)), size = lod.size(p.level);
      let want = p.level; while (want < lod.maxLevel && d < K * lod.size(want)) want++;
      if (want > p.level) sh += (want - p.level) * Math.min(1, (size / d) ** 2);
    }
    short.push(sh);
  }
  for (const p of out) sel.push(`${p.face}:${p.level}:${p.a}`);
  if (process.env.LAND_LOG) console.log('first', short.slice(0, 24).map((x) => x.toFixed(0)).join(' '));
  const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
  let worst = 0;
  for (let i = 0; i + FPS < short.length; i++) worst = Math.max(worst, sum(short.slice(i, i + FPS)));
  // (the 20 frames after the camera cut that opens the view fill it at once, as before)
  return { total: sum(landed), most: Math.max(...landed.slice(21)), short: sum(short), worst, sel: sel.sort().join(' '), dropped: lod.droppedTotal };
}

test('a zoom lands at most the budget a frame, fewer patches in all, with a picture at least as complete', () => {
  for (const perFrame of [60, 20]) {
    const was = fly(false, perFrame), now = fly(true, perFrame);
    if (process.env.LAND_LOG) for (const [k, r] of Object.entries({ was, now })) console.log(perFrame, k, JSON.stringify({ ...r, sel: r.sel.split(' ').length }));
    if (perFrame > MOST) assert.ok(was.most > MOST, `the flight asks for more than the budget: ${was.most}`);
    assert.ok(now.most <= MOST, `a frame landed ${now.most} patches, at most ${MOST}`);
    assert.ok(now.total < was.total * 0.9, `patches landed in the flight: ${now.total}, before ${was.total}`);
    assert.ok(now.short <= was.short * 1.01, `detail missing over the flight ${now.short.toFixed(1)}, before ${was.short.toFixed(1)}`);
    assert.ok(now.worst <= was.worst * 1.05, `its worst second ${now.worst.toFixed(1)}, before ${was.worst.toFixed(1)}`);
    assert.equal(now.sel, was.sel, 'at rest the same patches are drawn');
  }
});
