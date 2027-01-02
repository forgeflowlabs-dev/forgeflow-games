// GENESIS — what a house beyond ~55 m draws into the shadow maps (stage 1, 2027-01-02).
//
// It was a box under a gable, as wide on both sides as the house's farthest corner (a porch or a rear wing made it twice
// the house), without an underside. Only back faces cast (buildingmat.ts), so light went out through the open bottom
// and under the eaves: measured against the house's own mesh (tests/fps-land-houseshadow.test.ts) 14-36 % of the true
// shadow was missing and 24-85 % more lay where none belongs: lit grass between a house and its shadow on a slope.
// Now it is the house itself without what no texel shows: each flat run of outer wall or plinth (4 m down into the slope)
// as one sheet with its openings closed, and the large faces of its roofs, undersides too. `?bldsolid=0` = the box.

import { BufferAttribute, BufferGeometry } from 'three';
import { PART } from '../gen/meshkit.ts';

/** other faces under this (m²) cast no shadow of their own at that distance (ridge caps, sills, steps) */
const MIN_AREA = 0.25;
/** pieces of one wall plane this far apart (m) are one wall: a window or a door between them */
const GAP = 1.7;
type V3 = [number, number, number];
/** an upright sheet: outward normal (nx, nz), its plane's offset, along-wall and height range, the vertex it copies its look from */
interface Sheet { nx: number; nz: number; d: number; u0: number; u1: number; y0: number; y1: number; v: number }

export function houseShadow(src: BufferGeometry): BufferGeometry {
  const P = src.getAttribute('position').array, K = src.getAttribute('aKit').array, I = src.index!.array;
  const at = (v: number): V3 => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
  const sheets: Sheet[] = [], out: { p: V3; v: number }[] = [];
  for (let i = 0; i < I.length; i += 3) {
    const part = Math.round(K[I[i] * 4 + 1]), wall = part === PART.wall || part === PART.plinth;
    if (!wall && part !== PART.roof && part !== PART.glass && part !== PART.door) continue;
    const a = at(I[i]), b = at(I[i + 1]), c = at(I[i + 2]);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    const n: V3 = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx], l = Math.hypot(...n);
    if (l < 1e-6) continue;
    const nx = n[0] / l, nz = n[2] / l, ys = [a[1], b[1], c[1]], y0 = Math.min(...ys), y1 = Math.max(...ys);
    // half of an upright rectangle: two of its corners on one level, the third over or under one of them
    const us = [a, b, c].map((q) => q[0] * -nz + q[2] * nx), u0 = Math.min(...us), u1 = Math.max(...us);
    const half = Math.abs(n[1]) < 0.01 * l && ys.every((y) => Math.min(y - y0, y1 - y) < 0.01) && us.every((u) => Math.min(u - u0, u1 - u) < 0.01);
    if (wall && half) sheets.push({ nx, nz, d: a[0] * nx + a[2] * nz, u0, u1, y0, y1, v: I[i] });
    else if (l >= 2 * MIN_AREA && (wall || part === PART.roof)) for (let q = 0; q < 3; q++) out.push({ p: at(I[i + q]), v: I[i + q] });
  }
  // pieces of one plane grow together until nothing changes
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < sheets.length; i++) for (let j = sheets.length - 1; j > i; j--) {
      const s = sheets[i], t = sheets[j];
      if (s.nx * t.nx + s.nz * t.nz < 0.999 || Math.abs(s.d - t.d) > 0.02) continue;
      if (t.u0 > s.u1 + GAP || t.u1 < s.u0 - GAP || t.y0 > s.y1 + GAP || t.y1 < s.y0 - GAP) continue;
      s.u0 = Math.min(s.u0, t.u0); s.u1 = Math.max(s.u1, t.u1); s.y0 = Math.min(s.y0, t.y0); s.y1 = Math.max(s.y1, t.y1);
      sheets.splice(j, 1); again = true;
    }
  }
  for (const s of sheets) {
    if ((s.u1 - s.u0) * (s.y1 - s.y0) < MIN_AREA) continue;
    // the inside of a room looks at the back of the sheet across it, a wall's thickness behind its own outer face: nothing leaves by it
    if (sheets.some((t) => s.nx * t.nx + s.nz * t.nz < -0.999 && -t.d < s.d + 0.01 && -t.d > s.d - 1 && t.u0 < t.u1 && -t.u1 < s.u1 && -t.u0 > s.u0
      && t.y0 < s.y1 && t.y1 > s.y0 && (t.u1 - t.u0) * (t.y1 - t.y0) >= 0.9 * (s.u1 - s.u0) * (s.y1 - s.y0) && inner(s, sheets))) continue;
    const q = (u: number, y: number): { p: V3; v: number } => ({ p: [s.nx * s.d - s.nz * u, y, s.nz * s.d + s.nx * u], v: s.v });
    const a = q(s.u0, s.y0), b = q(s.u1, s.y0), c = q(s.u1, s.y1), e = q(s.u0, s.y1);
    // (wound so that it faces along its normal)
    out.push(a, c, b, a, e, c);
  }
  const g = new BufferGeometry();
  for (const name of Object.keys(src.attributes)) {
    const s = src.getAttribute(name), n = s.itemSize, arr = new Float32Array(out.length * n);
    out.forEach((o, k) => { for (let c = 0; c < n; c++) arr[k * n + c] = name === 'position' ? o.p[c] : s.array[o.v * n + c]; });
    g.setAttribute(name, new BufferAttribute(arr, n));
  }
  g.setIndex(out.map((_, k) => k));
  return g;
}

/** a sheet that looks into the house: another one faces the same way farther out along its normal, over its middle */
function inner(s: Sheet, all: Sheet[]): boolean {
  const u = (s.u0 + s.u1) / 2, y = (s.y0 + s.y1) / 2;
  return all.some((t) => s.nx * t.nx + s.nz * t.nz > 0.999 && t.d > s.d + 0.1 && t.u0 <= u && t.u1 >= u && t.y0 <= y && t.y1 >= y);
}
