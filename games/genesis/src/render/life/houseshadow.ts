// GENESIS — what a house beyond ~55 m draws into the shadow maps (stage 1, 2027-01-02).
//
// It was a closed box under a gable, as wide on both sides as the house's farthest corner (a porch or a rear wing made
// it twice the house), without an underside. Only back faces cast (buildingmat.ts), so the light went out through the
// open bottom and under the eaves: measured against the house's own mesh, 27-53 % of the true shadow was missing and
// 20-64 % more lay where none belongs: lit grass between a house and its shadow on every slope.
// Now it is the house itself without what no texel shows: the large outer faces of its far mesh — walls, roofs with
// their undersides, and the plinth that runs 4 m down into the slope. `?bldsolid=0` = the box.

import { BufferAttribute, BufferGeometry } from 'three';
import { PART } from '../gen/meshkit.ts';

/** faces under this (m²) cast no shadow of their own at that distance (sills, frames, steps, shutters) */
const MIN_AREA = 0.6;
const KEEP = new Set<number>([PART.wall, PART.roof, PART.plinth]);

export function houseShadow(src: BufferGeometry): BufferGeometry {
  const P = src.getAttribute('position').array, K = src.getAttribute('aKit').array, I = src.index!.array;
  // (v0, e1, e2, unit normal) of every large face
  const F: number[][] = [], at: number[] = [];
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
    if (!KEEP.has(Math.round(K[I[i] * 4 + 1]))) continue;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.hypot(nx, ny, nz);
    if (l < 2 * MIN_AREA) continue;
    F.push([P[a], P[a + 1], P[a + 2], ux, uy, uz, wx, wy, wz, nx / l, ny / l, nz / l]);
    at.push(i);
  }
  // an upright face that looks at another large upright face's back is the inside of a room: nothing leaves by it
  const inside = (f: number[]): boolean => {
    if (Math.abs(f[10]) > 0.1) return false;
    const ox = f[0] + (f[3] + f[6]) / 3 + f[9] * 0.05, oy = f[1] + (f[4] + f[7]) / 3, oz = f[2] + (f[5] + f[8]) / 3 + f[11] * 0.05;
    for (const g of F) {
      const nd = g[9] * f[9] + g[10] * f[10] + g[11] * f[11];
      if (Math.abs(g[10]) > 0.1 || nd < 0.3) continue;
      const t = ((g[0] - ox) * g[9] + (g[1] - oy) * g[10] + (g[2] - oz) * g[11]) / nd;
      if (t < 0.1) continue;
      const qx = ox + f[9] * t - g[0], qy = oy + f[10] * t - g[1], qz = oz + f[11] * t - g[2];
      const uu = g[3] * g[3] + g[4] * g[4] + g[5] * g[5], uw = g[3] * g[6] + g[4] * g[7] + g[5] * g[8], ww = g[6] * g[6] + g[7] * g[7] + g[8] * g[8];
      const qu = qx * g[3] + qy * g[4] + qz * g[5], qw = qx * g[6] + qy * g[7] + qz * g[8], det = uu * ww - uw * uw;
      const a = (qu * ww - qw * uw) / det, b = (qw * uu - qu * uw) / det;
      if (a >= 0 && b >= 0 && a + b <= 1) return true;
    }
    return false;
  };
  const map = new Map<number, number>(), idx: number[] = [];
  F.forEach((f, k) => {
    if (inside(f)) return;
    for (let q = 0; q < 3; q++) { const v = I[at[k] + q]; let n = map.get(v); if (n === undefined) map.set(v, n = map.size); idx.push(n); }
  });
  const g = new BufferGeometry();
  for (const name of Object.keys(src.attributes)) {
    const s = src.getAttribute(name), n = s.itemSize, out = new Float32Array(map.size * n);
    for (const [v, to] of map) for (let c = 0; c < n; c++) out[to * n + c] = s.array[v * n + c];
    g.setAttribute(name, new BufferAttribute(out, n));
  }
  g.setIndex(idx);
  return g;
}
