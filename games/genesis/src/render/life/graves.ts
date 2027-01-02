// GENESIS — the burying grounds (stage 1, lane life; PlanetSnap.graves, sim people/burial.ts): low mounds of earth or
// cairns of field stones, later with a standing stone or a low slab at the head, in rows at the edge of a town. A fresh
// grave is bare earth; within a couple of years grass takes it, and it sinks until the ground is level again. Instanced
// with the building material (as camps.ts): one bucket per kind, age and distance, filled twice a second.
import { uploadPrefix } from '../upload.ts';
import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, type BufferGeometry, type IUniform, type Material, type ShaderMaterial, type Vector3 } from 'three';
import { KitBuilder, PART } from '../gen/meshkit.ts';
import { SURF } from '../life/catalog.ts';
import { rock } from '../gen/buildinggen.ts';
import { Rng, hashFloat } from '../../sim/core/rng.ts';
import { groundHeight } from '../../sim/grid/surface.ts';
import type { PlanetView } from '../../client/worldview.ts';
import { bodyMatrix } from './bodies.ts';
import { makeBuildingDepthMaterial, makeBuildingMaterial } from './buildingmat.ts';

type RGB = [number, number, number];
const EARTH: RGB = [0.17, 0.115, 0.07], GRASSED: RGB = [0.105, 0.125, 0.045], STONE: RGB = [0.36, 0.34, 0.31];
const KINDS = 4;
/** share of its sinking after which grass has taken a mound */
const GRASS_AT = 0.16;
/** metres: nearer than this the full mesh, and the furthest a grave is drawn (a mound is under two pixels there) */
const NEAR_M = 70, FAR_M = 620;

/** one grave, the head end toward +Z (away from the houses), lying along Z, resting on y = 0 */
export function graveMesh(kind: number, grassed: boolean, lod: number): BufferGeometry {
  const k = new KitBuilder();
  const rng = new Rng(311 + kind * 17);
  const col = grassed ? GRASSED : EARTH;
  const sides = lod === 0 ? 12 : 6;
  const stone = (): RGB => { const f = 0.75 + rng.float() * 0.4; return [STONE[0] * f, STONE[1] * f, STONE[2] * f]; };
  const put = (x: number, y: number, z: number, s: number, flat = 0.65): void => {
    k.push(x, y, z, rng.float() * 6.28, 1);
    rock(k, s * (0.9 + rng.float() * 0.35), s * flat, s * 0.85, stone(), rng.float(), lod);
    k.pop();
  };
  if (kind === 1) {
    // a cairn: field stones heaped along the grave, the largest at the foot, a few rolled away
    const courses: [number, number, number, number][] = lod === 0 ? [[14, 0.5, 0.0, 0.2], [9, 0.3, 0.13, 0.18], [5, 0.12, 0.25, 0.16]] : [[7, 0.45, 0.0, 0.3], [4, 0.2, 0.17, 0.26]];
    for (const [n, r, y, s] of courses) for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.float() * 0.3;
      put(Math.cos(a) * r, y, Math.sin(a) * r * 1.75, s * (0.8 + rng.float() * 0.45));
    }
    return k.build();
  }
  // the mound: a long low back of earth, a little broader at the shoulders
  k.tube([[0, -0.3, -1.05], [0.01, -0.23, -0.75], [0, -0.2, -0.1], [0, -0.2, 0.45], [-0.01, -0.24, 0.85], [0, -0.3, 1.05]],
    [0.3, 0.46, 0.5, 0.52, 0.47, 0.3], sides, SURF.earth, PART.prop, col, { cap: true });
  if (kind === 0) {
    const n = lod === 0 ? 11 : 6;
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + rng.float() * 0.25; put(Math.cos(a) * 0.56, -0.03, Math.sin(a) * 1.12, 0.14 + rng.float() * 0.06); }
  } else if (kind === 2) {
    // a rough stone stood at the head, two small ones wedging it
    k.push(0, -0.1, 1.2, 0.25, 1);
    k.box(-0.17, 0, -0.085, 0.17, 0.52, 0.085, SURF.ashlar, PART.prop, STONE, {});
    k.pop();
    rockCap(k, 0, 0.4, 1.2, rng, lod);
    put(-0.25, -0.03, 1.15, 0.12); put(0.24, -0.03, 1.26, 0.11);
  } else {
    // a low dressed slab at the head and a smaller one at the foot
    k.box(-0.24, -0.1, 1.14, 0.24, 0.46, 1.24, SURF.ashlar, PART.prop, [0.4, 0.385, 0.35], {});
    k.box(-0.14, -0.1, -1.2, 0.14, 0.17, -1.12, SURF.ashlar, PART.prop, [0.38, 0.365, 0.33], {});
  }
  return k.build();
}
function rockCap(k: KitBuilder, x: number, y: number, z: number, rng: Rng, lod: number): void {
  k.push(x, y, z, 0.25, 1);
  rock(k, 0.19, 0.17, 0.1, STONE, rng.float(), lod);
  k.pop();
}

interface Bucket { mesh: InstancedMesh; state: InstancedBufferAttribute; info: InstancedBufferAttribute; cap: number; n: number }
const _m = new Matrix4();
const _f = new Float32Array(16);

export class Graves {
  readonly group = new Group();
  private buckets = new Map<number, Bucket>();
  private material: Material;
  private depth: ShaderMaterial;
  private casting = false;
  private inDepth = false;
  private at = -1e9;
  private cam = [0, 0, 0];
  private planet = -1;

  constructor(shared: Record<string, IUniform>) {
    this.group.name = 'graves';
    this.group.matrixAutoUpdate = false;
    this.material = makeBuildingMaterial(shared, false);
    this.depth = makeBuildingDepthMaterial(shared);
  }

  private bucket(key: number, cap: number): Bucket {
    const old = this.buckets.get(key);
    if (old && old.cap >= cap) return old;
    // (a bucket that grows gets its own geometry: the old one's buffers go with it)
    const geo = old ? old.mesh.geometry.clone() : graveMesh(key >> 2, (key & 2) !== 0, key & 1);
    const n = Math.max(16, cap);
    const state = new InstancedBufferAttribute(new Float32Array(n * 4), 4), info = new InstancedBufferAttribute(new Float32Array(n * 4), 4);
    state.setUsage(DynamicDrawUsage); info.setUsage(DynamicDrawUsage);
    geo.setAttribute('iState', state); geo.setAttribute('iInfo', info);
    const mesh = new InstancedMesh(geo, this.inDepth ? this.depth : this.material, n);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false;
    if (this.casting && !(key & 1)) mesh.layers.enable(1);
    if (old) { this.group.remove(old.mesh); old.mesh.geometry.dispose(); old.mesh.dispose(); }
    this.group.add(mesh);
    const b = { mesh, state, info, cap: n, n: 0 };
    this.buckets.set(key, b);
    return b;
  }

  update(pv: PlanetView, cam: Vector3, realTime: number): void {
    const g = pv.graves, n = g ? g.length / 7 : 0;
    const moved = Math.abs(cam.x - this.cam[0]) + Math.abs(cam.y - this.cam[1]) + Math.abs(cam.z - this.cam[2]) > 12 || this.planet !== pv.id;
    if (!moved && realTime - this.at < 0.5) return;
    this.at = realTime; this.cam = [cam.x, cam.y, cam.z]; this.planet = pv.id;
    for (const b of this.buckets.values()) b.n = 0;
    const R = pv.params.radius;
    for (let i = 0; i < n; i++) {
      const o = i * 7, x = g![o], y = g![o + 1], z = g![o + 2];
      const dq = Math.hypot(x * R - cam.x, y * R - cam.y, z * R - cam.z);
      if (dq > FAR_M + 300) continue;
      const r = groundHeight(pv.ground, x, y, z);
      const d = Math.hypot(x * r - cam.x, y * r - cam.y, z * r - cam.z);
      if (d > FAR_M) continue;
      const kind = Math.max(0, Math.min(KINDS - 1, g![o + 4])), sunk = g![o + 5], seed = g![o + 6];
      const key = (kind << 2) | (sunk > GRASS_AT ? 2 : 0) | (d < NEAR_M ? 0 : 1);
      const b = this.bucket(key, n);
      const q = b.n++;
      const s = 0.92 + 0.16 * hashFloat(Math.floor(seed * 1e6), 3);
      // (sinking: the mound goes down into the ground; its stone stays longest)
      bodyMatrix(_f, x, y, z, r - 0.3 * sunk * sunk, g![o + 3], s);
      _m.fromArray(_f);
      b.mesh.setMatrixAt(q, _m);
      b.state.setXYZW(q, 1, 0, 0, 0);
      b.info.setXYZW(q, 0.5, 0.6, 1.1, seed);
    }
    for (const b of this.buckets.values()) {
      b.mesh.count = b.n;
      b.mesh.visible = b.n > 0;
      if (b.n) { uploadPrefix(b.mesh.instanceMatrix, b.n); uploadPrefix(b.state, b.n); uploadPrefix(b.info, b.n); }
    }
  }

  setShadowCasting(on: boolean): void {
    this.casting = on;
    for (const [k, b] of this.buckets) if (on && !(k & 1)) b.mesh.layers.enable(1); else b.mesh.layers.disable(1);
  }
  swapDepth(depth: boolean): void {
    this.inDepth = depth;
    for (const b of this.buckets.values()) b.mesh.material = depth ? this.depth : this.material;
  }
  dispose(): void {
    for (const b of this.buckets.values()) { b.mesh.geometry.dispose(); b.mesh.dispose(); }
    this.material.dispose(); this.depth.dispose();
  }
}
