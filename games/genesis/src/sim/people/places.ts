// GENESIS — where people stand (stage 1, lane life): on a spot of their own, out in the open, looking at what they came
// for. Prayer used to happen wherever the body was — 57-100 % of it inside house walls, up to 36 people on one point.
//
//   doorSpot      before their own door (or outside the house nearest them), a household side by side
//   circleSpot    a place in a loose half circle before a building or a point, rows behind rows
//   faceOf        which way one turns at work: to the shrine, the hearth, the sunrise, the grave, the patient

import type { PCtx } from './ctx.ts';
import type { Building, Settlement } from './state.ts';
import { hashFloat } from '../core/rng.ts';
import { TASK } from './defs.ts';
import { distM, offsetPoint, sunElevation } from './world.ts';
import { bearing } from './tasks.ts';
import { graveside, mournSpot } from './burial.ts';

const _p = [0, 0, 0], _q = [0, 0, 0];

/** heading (0 north, + east) → offsetPoint's angle (from the east, the other way round) */
const ang = (heading: number): number => Math.PI / 2 - heading;

/** `p` moved out of every building of the town that it stands in (into p) */
export function outOfWalls(x: PCtx, st: Settlement | undefined, p: number[], margin = 0.9): number[] {
  if (!st) return p;
  const bs = x.ps.of(st.id);
  for (let k = 0; k < 4; k++) {
    let moved = false;
    for (const b of bs) {
      if (b.progress < 0.3) continue;
      const def = x.c.buildings.list[b.type];
      if (def.function === 'hearth' || def.function === 'wall' || def.function === 'road' || def.function === 'field') continue;
      const need = def.footprint * 0.95 + margin;
      const d = distM(x.p, b.pos, p);
      if (d >= need) continue;
      const h = d < 0.3 ? b.rot : bearing(b.pos, p);
      offsetPoint(b.pos, need + 0.1, ang(h), x.p.st.radius, p);
      moved = true;
    }
    if (!moved) break;
  }
  return p;
}

/** before their own door: each of a household a step beside the last; those without a house outside where they are */
export function doorSpot(x: PCtx, s: number, st: Settlement, salt: number): number[] {
  const A = x.A, id = A.id[s];
  A.posAt(s, x.tick, _p);
  let b: Building | undefined = x.ps.building(A.home[s]);
  if (b && (b.progress < 1 || b.flags & 2 || distM(x.p, _p, b.pos) > 90)) b = undefined;
  const h1 = hashFloat(id, salt, 0x51a), h2 = hashFloat(id, salt, 0x51b);
  const out = [0, 0, 0];
  if (!b) {
    offsetPoint(_p, 0.6 + 2.2 * h1, h2 * Math.PI * 2, x.p.st.radius, out);
    return freeSpot(x, st, s, outOfWalls(x, st, out));
  }
  // (the household's order decides the place in the row; a second row behind when they are many)
  const hh = st.households.find((h) => h.id === A.household[s]);
  const i = hh ? Math.max(0, hh.members.indexOf(id)) : Math.floor(h1 * 6);
  const fp = x.c.buildings.list[b.type].footprint;
  const side = (i % 5 === 0 ? 0 : i % 5 < 3 ? 1 : 2) * (i % 2 ? 1 : -1) * 1.5 + (h1 - 0.5) * 0.5;
  const ahead = fp + 1.5 + Math.floor(i / 5) * 1.5 + h2 * 0.9;
  offsetPoint(b.pos, Math.hypot(side, ahead), ang(b.rot + Math.atan2(side, ahead)), x.p.st.radius, out);
  return freeSpot(x, st, s, outOfWalls(x, st, out));
}

/**
 * Seat `n` of a loose half circle before a building (its door side) or a point (the side `dir`, a heading): rows of
 * people about 1.5 m apart, each row a step further out, nobody exactly in line.
 */
export function circleSpot(x: PCtx, st: Settlement | undefined, at: ArrayLike<number>, radius: number, dir: number, n: number, id: number): number[] {
  let row = 0, k = n;
  for (;;) {
    const r = radius + 1.9 + row * 1.5, seats = Math.max(3, Math.floor((r * 2.5) / 1.5));
    if (k < seats || row > 14) {
      const j = (hashFloat(id, 0x51c) - 0.5) * 0.6;
      // (from the middle outwards: 0, +1, −1, +2, …)
      const t = ((k % 2 ? 1 : -1) * Math.ceil(k / 2)) * (1.5 / r) + (row % 2 ? 0.75 / r : 0);
      return outOfWalls(x, st, offsetPoint(at, r + j, ang(dir + t + j * 0.15), x.p.st.radius, [0, 0, 0]), 0.7);
    }
    k -= seats; row++;
  }
}

const DEVOUT = new Set<number>([TASK.pray, TASK.worship, TASK.offer]);

/** `p`, or the nearest free spot by it: nobody of the town who prays (or is on the way to it) stands within a step of it */
export function freeSpot(x: PCtx, st: Settlement | undefined, s: number, p: number[]): number[] {
  if (!st) return p;
  const A = x.A, R = x.p.st.radius, near: number[] = [];
  for (const m of x.ps.members.get(st.id) ?? []) {
    if (m === s || !DEVOUT.has(A.task[m])) continue;
    _p[0] = A.gx[m]; _p[1] = A.gy[m]; _p[2] = A.gz[m];
    if (distM(x.p, _p, p) < 6) near.push(_p[0], _p[1], _p[2]);
  }
  let q = p;
  const clear = (): boolean => { for (let i = 0; i < near.length; i += 3) { _p[0] = near[i]; _p[1] = near[i + 1]; _p[2] = near[i + 2]; if (distM(x.p, _p, q) < 0.75) return false; } return true; };
  for (let k = 1; k < 14 && !clear(); k++) q = outOfWalls(x, st, offsetPoint(p, 0.8 * Math.sqrt(k), k * 2.39996 + x.A.id[s], R, [0, 0, 0]));
  return q;
}

/** how many of the town are at (or on the way to) a task of this kind at this target now: the next seat */
export function seatAt(x: PCtx, st: Settlement, kind: number, target: number, s: number): number {
  const A = x.A;
  let n = 0;
  for (const m of x.ps.members.get(st.id) ?? []) if (m !== s && A.task[m] === kind && A.tTarget[m] === target) n++;
  return n;
}

/** the way the sun stands now, as a heading at `pos` */
function sunward(x: PCtx, pos: ArrayLike<number>): number {
  const d = x.u.sun(x.p, x.tick).dir;
  // (a point a little toward the sun's foot on the ground)
  const q = [pos[0] + d[0] * 0.01, pos[1] + d[1] * 0.01, pos[2] + d[2] * 0.01];
  const l = Math.hypot(q[0], q[1], q[2]);
  return bearing(pos, [q[0] / l, q[1] / l, q[2] / l]);
}

/** which way agent s turns as their work begins (tasks.ts beginWork); null: as they came */
export function faceOf(x: PCtx, s: number): number | null {
  const A = x.A, k = A.task[s];
  if (A.inside[s] >= 0) return null;
  switch (k) {
    case TASK.worship: case TASK.offer: {
      const b = x.ps.building(A.tTarget[s]);
      if (!b) break;
      A.posAt(s, x.tick, _q);
      return distM(x.p, _q, b.pos) < 0.5 ? null : bearing(_q, b.pos);
    }
    case TASK.pray: {
      A.posAt(s, x.tick, _q);
      // to the shrine or the temple if it is near, else to the sun while it is low, else to the hearth
      const st = x.ps.settlement(A.settlement[s]);
      let to: Building | null = null, bd = 70;
      for (const b of st ? x.ps.of(st.id) : []) {
        if (b.progress < 1 || b.flags & 2) continue;
        const id = x.c.buildings.list[b.type].id;
        const d = distM(x.p, _q, b.pos) + (id === 'temple' || id === 'shrine' ? 0 : id === 'hearth' ? 40 : 1e9);
        if (d < bd && d > 0.5) { bd = d; to = b; }
      }
      const el = sunElevation(x.u, x.p, x.tick, _q);
      if (to && (bd < 40 || el > 0.7 || el < -0.3)) return bearing(_q, to.pos);
      return sunward(x, _q);
    }
    case TASK.mourn: {
      const m = mournSpot(x, s);
      if (!m) return null;
      A.posAt(s, x.tick, _q);
      return bearing(_q, m.focus);
    }
    case TASK.gather: {
      // (a funeral: toward the grave)
      const st = x.ps.settlement(A.settlement[s]), g = st && A.tData[s] === 3 ? graveside(x, st) : null;
      if (!g) return null;
      A.posAt(s, x.tick, _q);
      return bearing(_q, g.pos);
    }
    case TASK.thank: {
      // (at whoever they tell; else at where it happened)
      if (A.tData[s] >= 4 || A.tData2[s] < 0) return null;
      const P = x.p.grid.pos, c = A.tData2[s] * 3, q = [P[c], P[c + 1], P[c + 2]];
      A.posAt(s, x.tick, _q);
      return distM(x.p, _q, q) < 4 ? null : bearing(_q, q);
    }
    default:
  }
  return null;
}
