// GENESIS — a town's own ways as road chains (stage 1 TOWN): its open place (a disc), its ways and lanes as wide and
// dark as they are trodden, the steps worn from each door — and the roads of the `road` field cut at the town's edge and
// led into its ways. All of it is drawn by roads.ts in the same two meshes as every other road (no draw call more).

import type { PlanetView } from '../../client/worldview.ts';
import type { TownView } from '../../sim/types.ts';
import type { RoadChain } from './roadnet.ts';

export interface WayChain extends RoadChain {
  /** whether each end runs out into the ground (absent: worked out from the cells) */
  ends?: [boolean, boolean];
  /** an open place of this radius (m) */
  place?: number;
}

/** the towns within `reach` (rad) of a point */
function near(pv: PlanetView, x: number, y: number, z: number, reach: number): TownView[] {
  const out: TownView[] = [];
  const cos = Math.cos(Math.min(Math.PI, reach + 320 / pv.params.radius));
  for (const s of pv.settlements) if (s.town && s.town.at[0] * x + s.town.at[1] * y + s.town.at[2] * z > cos) out.push(s.town);
  return out;
}

export function townStamp(pv: PlanetView, x: number, y: number, z: number, reach: number): string {
  let h = 0;
  for (const t of near(pv, x, y, z, reach)) h = (Math.imul(h, 31) + t.key) | 0;
  return String(h);
}

/** sample a line of unit vectors every ~2 m, its corners rounded (Catmull-Rom) */
function sample(P: number[], R: number, step = 2): number[] {
  const n = P.length / 3, out: number[] = [];
  const at = (i: number, k: number) => P[Math.max(0, Math.min(n - 1, i)) * 3 + k];
  for (let i = 0; i + 1 < n; i++) {
    const L = Math.hypot(at(i + 1, 0) - at(i, 0), at(i + 1, 1) - at(i, 1), at(i + 1, 2) - at(i, 2)) * R;
    const m = Math.max(1, Math.round(L / step));
    for (let s = 0; s < m; s++) {
      const t = s / m, q = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const a = at(i - 1, k), b = at(i, k), c = at(i + 1, k), d = at(i + 2, k);
        q[k] = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      }
      const l = Math.hypot(q[0], q[1], q[2]) || 1;
      out.push(q[0] / l, q[1] / l, q[2] / l);
    }
  }
  out.push(P[n * 3 - 3], P[n * 3 - 2], P[n * 3 - 1]);
  return out;
}

function chain(pv: PlanetView, pts: number[], wear: number, ends: [boolean, boolean], place = 0): WayChain {
  const cells: number[] = [];
  for (let i = 0; i < pts.length; i += 3) { const c = pv.grid.nearestCell(pts[i], pts[i + 1], pts[i + 2]); if (!cells.includes(c)) cells.push(c); }
  return { cells, pts, wear: new Array<number>(pts.length / 3).fill(wear), loop: false, ends, place: place || undefined };
}

/** how worn a way is drawn: a lane stays narrower than the main way it leaves */
export const wayWear = (use: number, lane: boolean): number => (lane ? 0.28 + 0.42 * use : 0.34 + 0.44 * use);

export function townChains(pv: PlanetView, x: number, y: number, z: number, reach: number): WayChain[] {
  const R = pv.params.radius, out: WayChain[] = [];
  for (const t of near(pv, x, y, z, reach)) {
    if (t.use > 0.05) {
      // the open place: one row every metre and a half across a circle, a little larger than where the ways set out (its rim wears out into the
      // meadow over the last couple of metres)
      const r = t.open + 2.4, c = t.at;
      let ex = c[2], ez = -c[0];
      const el = Math.hypot(ex, ez) || 1;
      ex /= el; ez /= el;
      const line: number[] = [], m = Math.max(6, Math.ceil((2 * r) / 1.5));
      for (let i = 0; i <= m; i++) {
        const d = (-r + (2 * r * i) / m) / R;
        const q = [c[0] + ex * d, c[1], c[2] + ez * d], l = Math.hypot(q[0], q[1], q[2]);
        line.push(q[0] / l, q[1] / l, q[2] / l);
      }
      out.push(chain(pv, line, 0.35 + 0.55 * t.use, [true, true], r));
    }
    // (every end fades into what it meets: cut square, a path's first metre lay on the open place as a pale tile)
    for (const w of t.ways) out.push(chain(pv, sample(w.pts, R), wayWear(w.use, w.lane === 1), [true, true]));
    for (let i = 0; i < t.doors.length; i += 6) out.push(chain(pv, sample(t.doors.slice(i, i + 6), R), 0.6, [true, true]));
  }
  return out;
}

/** the field's roads outside the towns: a chain is cut where it comes within `EDGE` m of a town's own ways, and led to
 * the nearest point of them when it was cut there */
const EDGE = 34, JOIN = 75;
export function joinTowns(pv: PlanetView, worn: RoadChain[], own: WayChain[]): WayChain[] {
  const R = pv.params.radius, out: WayChain[] = [];
  const P: number[] = [];
  for (const o of own) if (o.pts.length > 9 && !o.place) for (let i = 0; i < o.pts.length; i += 6) P.push(o.pts[i], o.pts[i + 1], o.pts[i + 2]);
  for (const o of own) if (o.place) { const k = Math.floor(o.pts.length / 6) * 3; P.push(o.pts[k], o.pts[k + 1], o.pts[k + 2]); }
  const nearest = (x: number, y: number, z: number): [number, number] => {
    let b = -1, bd = Infinity;
    for (let i = 0; i < P.length; i += 3) { const d = (P[i] - x) ** 2 + (P[i + 1] - y) ** 2 + (P[i + 2] - z) ** 2; if (d < bd) { bd = d; b = i; } }
    return [b, Math.sqrt(bd) * R];
  };
  for (const ch of worn) {
    const n = ch.wear.length;
    const inTown = new Array<boolean>(n);
    let any = false;
    for (let i = 0; i < n; i++) { inTown[i] = nearest(ch.pts[i * 3], ch.pts[i * 3 + 1], ch.pts[i * 3 + 2])[1] < EDGE; any ||= inTown[i]; }
    if (!any) { out.push(ch); continue; }
    for (let i = 0; i < n; i++) {
      if (inTown[i]) continue;
      let j = i;
      while (j + 1 < n && !inTown[j + 1]) j++;
      if (j - i >= 2) {
        let pts = ch.pts.slice(i * 3, (j + 1) * 3), wear = ch.wear.slice(i, j + 1);
        const lead = (k: number): number[] => {
          const [b, d] = nearest(ch.pts[k * 3], ch.pts[k * 3 + 1], ch.pts[k * 3 + 2]);
          return b >= 0 && d < JOIN ? sample([ch.pts[k * 3], ch.pts[k * 3 + 1], ch.pts[k * 3 + 2], P[b], P[b + 1], P[b + 2]], R).slice(3) : [];
        };
        if (j + 1 < n) { const q = lead(j); pts = [...pts, ...q]; wear = [...wear, ...new Array<number>(q.length / 3).fill(ch.wear[j])]; }
        if (i > 0) {
          const q = lead(i), r: number[] = [];
          for (let k = q.length - 3; k >= 0; k -= 3) r.push(q[k], q[k + 1], q[k + 2]);
          pts = [...r, ...pts]; wear = [...new Array<number>(q.length / 3).fill(ch.wear[i]), ...wear];
        }
        const c: WayChain = { cells: [], pts, wear, loop: false, ends: [i === 0, j === n - 1] };
        for (let k = 0; k < pts.length; k += 3) { const g = pv.grid.nearestCell(pts[k], pts[k + 1], pts[k + 2]); if (!c.cells.includes(g)) c.cells.push(g); }
        out.push(c);
      }
      i = j;
    }
  }
  return out;
}
