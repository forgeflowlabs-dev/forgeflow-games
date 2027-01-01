// GENESIS — what a view is told of a town's plan (stage 1 TOWN): its open place, its ways as far as they are walked, and
// the steps worn from each door to the way. Kept while nothing in it has changed (never saved).

import type { PCtx } from './ctx.ts';
import type { Settlement } from './state.ts';
import { BuildingFlag, type TownView } from '../types.ts';
import { frameAt, toLocal, toWorld, wayOfDoor, type Frame, type TownPlan } from './townplan.ts';

const kept = new WeakMap<TownPlan, { key: number; view: TownView }>();
/** functions with a door people go in and out by */
const DOORLESS = new Set(['wall', 'dock', 'mine', 'aqueduct', 'wonder', 'hearth', 'well', 'launchpad', 'gate', 'airfield', 'radio', 'idol']);

export function townView(x: PCtx, st: Settlement): TownView | undefined {
  const plan = st.plan;
  if (!plan || st.band) return undefined;
  const mine = x.ps.of(st.id);
  let key = plan.rev | 0;
  for (const b of mine) if (b.progress >= 1) key = (Math.imul(key, 31) + b.id * 2 + (b.flags & BuildingFlag.ruined ? 1 : 0)) | 0;
  const k = kept.get(plan);
  if (k && k.key === key) return k.view;
  const f = frameAt(x.p, plan.at);
  const unit = (pts: number[]): number[] => { const o: number[] = []; for (let i = 0; i < pts.length; i += 2) { const u = toWorld(f, pts[i], pts[i + 1]); o.push(u[0], u[1], u[2]); } return o; };
  let most = 0;
  for (const w of plan.ways) most = Math.max(most, w.use);
  const view: TownView = { key, at: [plan.at[0], plan.at[1], plan.at[2]], open: plan.open, use: Math.round(Math.min(1, most * 1.15) * 100) / 100, ways: [], doors: [] };
  for (const w of plan.ways) if (w.use > 0.02 && w.reach > 3) view.ways.push({ pts: unit(upTo(w.pts, w.reach)), use: w.use, lane: w.from >= 0 ? 1 : 0 });
  for (const b of mine) if (b.progress >= 1 && !(b.flags & BuildingFlag.ruined)) {
    const d = door(x, plan, f, b.pos, b.rot, x.c.buildings.list[b.type].footprint, b.scale);
    if (d && !DOORLESS.has(x.c.buildings.list[b.type].function)) view.doors.push(...unit(d));
  }
  kept.set(plan, { key, view });
  return view;
}

const _q = [0, 0];
const _o = { d: 0, s: 0, x: 0, y: 0 };
/** the worn line from a building's door to the way or the open place: two points, or null when neither is near */
function door(x: PCtx, plan: TownPlan, f: Frame, pos: ArrayLike<number>, rot: number, fp: number, scale: number): number[] | null {
  toLocal(f, pos, _q);
  const a = Math.PI / 2 - rot, half = fp * 0.72 * Math.min(1.2, scale);
  const dx = _q[0] + Math.cos(a) * half, dy = _q[1] + Math.sin(a) * half;
  const r = Math.hypot(dx, dy);
  let ex = (dx / r) * (plan.open - 1), ey = (dy / r) * (plan.open - 1), ed = r - plan.open;
  if (wayOfDoor(plan, dx, dy, _o) >= 0 && _o.d < ed) { ex = _o.x; ey = _o.y; ed = _o.d; }
  void x;
  return ed < 0.6 || ed > 14 ? null : [dx, dy, ex, ey];
}

/** the first `s` metres of a line */
function upTo(pts: number[], s: number): number[] {
  const out = [pts[0], pts[1]];
  for (let i = 2; i < pts.length; i += 2) {
    const L = Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    if (L >= s) { const t = L > 0 ? s / L : 0; out.push(pts[i - 2] + (pts[i] - pts[i - 2]) * t, pts[i - 1] + (pts[i + 1] - pts[i - 1]) * t); break; }
    out.push(pts[i], pts[i + 1]);
    s -= L;
  }
  return out;
}
