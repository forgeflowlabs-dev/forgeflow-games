// GENESIS — where the ground of a town is kept clear (stage 1 TOWN): no tall fern or grass tuft stands in a way, on the
// open place, against a house wall or on a doorstep, and no tree grows out of a street. A disc list per sim cell, built
// once per change of the towns in view and asked by groundcover.ts (per tuft) and vegetation.ts (per tree).

import type { PlanetView } from '../../client/worldview.ts';
import { buildingAt } from './catalog.ts';
import { roadWidth } from './roadnet.ts';
import { wayWear } from './townways.ts';

export interface ClearMap { key: string; at: Map<number, number[]>; hash: Map<number, number> }

const kept = new WeakMap<object, { b: unknown; s: unknown; m: ClearMap; k2: ClearMap }>();
const _cells: number[] = [];

/** the discs (x, y, z, radius m) by cell; `trees`: the wider berth a trunk keeps, buildings left to vegetation.ts */
export function townClearings(pv: PlanetView, trees: boolean): ClearMap {
  const b = pv.buildings ?? null;
  const k = kept.get(pv);
  if (k && k.b === b && k.s === pv.settlements) return trees ? k.k2 : k.m;
  // (a new snapshot every few ticks: rebuilt only when a town or its buildings changed)
  let h = 0;
  for (const s of pv.settlements) if (s.town) h = (Math.imul(h, 31) + s.town.key) | 0;
  if (b) for (let i = 0; i < b.count; i++) h = (Math.imul(h, 33) + b.id[i] + Math.round(b.pos[i * 3] * 4e6)) | 0;
  const key = `${pv.id}|${h}`;
  if (k && k.m.key === key) { k.b = b; k.s = pv.settlements; return trees ? k.k2 : k.m; }
  const m = build(pv, key, false), k2 = build(pv, key, true);
  kept.set(pv, { b, s: pv.settlements, m, k2 });
  return trees ? k2 : m;
}

function build(pv: PlanetView, key: string, trees: boolean): ClearMap {
  const g = pv.grid, R = pv.params.radius, b = pv.buildings ?? null;
  const at = new Map<number, number[]>();
  const disc = (x: number, y: number, z: number, r: number): void => {
    const c0 = g.nearestCell(x, y, z);
    const put = (c: number) => { let a = at.get(c); if (!a) at.set(c, (a = [])); a.push(x, y, z, r); };
    if (r > 10) { for (const c of g.cellsWithin(x, y, z, (r + Math.sqrt(g.area[c0]) * R * 0.75) / R, _cells)) put(c); return; }
    put(c0);
    for (let e = g.nbrStart[c0]; e < g.nbrStart[c0 + 1]; e++) put(g.nbr[e]);
  };
  const more = trees ? 2.2 : 0.35, step = trees ? 4 : 1.6;
  const line = (p: ArrayLike<number>, from: number, to: number, r: number): void => {
    for (let i = from; i + 3 < to; i += 3) {
      const dx = p[i + 3] - p[i], dy = p[i + 4] - p[i + 1], dz = p[i + 5] - p[i + 2];
      const n = Math.max(1, Math.ceil((Math.hypot(dx, dy, dz) * R) / step));
      for (let q = 0; q <= n; q++) { const t = q / n, x = p[i] + dx * t, y = p[i + 1] + dy * t, z = p[i + 2] + dz * t, l = Math.hypot(x, y, z); disc(x / l, y / l, z / l, r); }
    }
  };
  for (const s of pv.settlements) {
    const t = s.town;
    if (!t) continue;
    if (t.use > 0.05) disc(t.at[0], t.at[1], t.at[2], t.open + (trees ? 1 : -1.2));
    for (const w of t.ways) if (w.use > 0.12) line(w.pts, 0, w.pts.length, roadWidth(wayWear(w.use, w.lane === 1)) * 0.5 * Math.min(1, 0.5 + w.use) + more);
    for (let i = 0; i < t.doors.length; i += 6) line(t.doors, i, i + 6, 0.6 + more);
  }
  if (!trees && b) for (let i = 0; i < b.count; i++) {
    const look = buildingAt(b.type[i]);
    if (look.kind === 'wall' || look.kind === 'aqueduct' || look.kind === 'pen' || b.progress[i] < 0.05) continue;
    const sc = Math.max(0.4, Math.min(4, b.scale[i] || 1));
    const x = b.pos[i * 3], y = b.pos[i * 3 + 1], z = b.pos[i * 3 + 2], l = Math.hypot(x, y, z) || 1;
    // (the walls themselves, and a trodden foot of ground about them)
    disc(x / l, y / l, z / l, 0.5 * Math.min(look.w, look.d) * sc + 1.1);
  }
  const hash = new Map<number, number>();
  for (const [c, a] of at) { let q = a.length; for (let i = 0; i < a.length; i++) q = (Math.imul(q, 31) + Math.round(a[i] * (i % 4 === 3 ? 20 : 4e6))) | 0; hash.set(c, q); }
  return { key, at, hash };
}

/** the unit direction lies in one of a cell's discs */
export function cleared(a: readonly number[] | undefined, x: number, y: number, z: number, R: number): boolean {
  if (!a) return false;
  for (let k = 0; k < a.length; k += 4) {
    const dx = x - a[k], dy = y - a[k + 1], dz = z - a[k + 2], r = a[k + 3];
    if ((dx * dx + dy * dy + dz * dz) * R * R < r * r) return true;
  }
  return false;
}

/**
 * (lane nature) What is never trodden or mown is the strip beside a way and along the foot of a wall: a plant that grows within `within` metres of
 * the edge of a cleared disc is moved up to it, `gap` m and a third of its old distance off. Writes the new unit direction to `out`; false: nothing near, or
 * no room there. Moved, never added: as many plants as before.
 */
export function toVerge(a: readonly number[] | undefined, x: number, y: number, z: number, R: number, within: number, gap: number, closer: number, out: [number, number, number]): boolean {
  if (!a) return false;
  let best = within, at = -1, bd = 1;
  for (let k = 0; k < a.length; k += 4) {
    const d = Math.hypot(x - a[k], y - a[k + 1], z - a[k + 2]) * R, e = d - Math.max(0.2, a[k + 3] - closer);
    if (e < 0) return false;
    if (e < best) { best = e; at = k; bd = d; }
  }
  if (at < 0) return false;
  const q = Math.min(1, (bd - best + gap + best * 0.3) / bd);
  const nx = a[at] + (x - a[at]) * q, ny = a[at + 1] + (y - a[at + 1]) * q, nz = a[at + 2] + (z - a[at + 2]) * q, l = Math.hypot(nx, ny, nz);
  out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
  for (let k = 0; k < a.length; k += 4) if (Math.hypot(out[0] - a[k], out[1] - a[k + 1], out[2] - a[k + 2]) * R < Math.max(0.2, a[k + 3] - closer) + 0.05) return false;
  return true;
}
