// GENESIS — rain seen from a distance (lane sky): grey curtains under the cells that rain, leaning with the wind, for an
// eye outside them. Until now rain existed only in the box of drops round the camera: a storm two kilometres off was a dark
// cloud over dry land. The cells come from the sim's own precipitation field (rings of samples round the camera, one ring
// point a frame), so what is drawn is where it rains. At most MAX curtains of soft streaks; `?rainshafts=0` turns them off.

import { Vector3 } from 'three';
import { groundHeight } from '../../sim/grid/surface.ts';
import { perfSwitch } from '../perfswitch.ts';
import { SYS } from './vfx.ts';
import type { FxCtx } from './disasters.ts';
import { clamp01, smooth } from './fxcommon.ts';

const ON = perfSwitch('rainshafts');
const MAX = 6;
/** ring radii (m) and points: 40 samples, one a frame. On a 3 km world the ground is 670 m down the curve at 2 km: what rains
 *  there falls behind the horizon */
const RINGS = [480, 780, 1100, 1450];
const PTS = 10;

interface Shaft { id: number; p: Vector3; rate: number; k: number; seen: number }

/** how strongly a curtain shows at distance `d` (m) for rain of `rate` mm/h: none from inside it, gone in the haze far off */
export function shaftPower(d: number, rate: number): number {
  return clamp01((rate - 1.2) / 6) * smooth(280, 560, d) * (1 - smooth(1500, 2100, d));
}

const _u = new Vector3(), _q = new Vector3(), _w = new Vector3();

export class RainShafts {
  private shafts = new Map<number, Shaft>();
  private i = 0;
  private planet = -1;

  update(ctx: FxCtx): void {
    if (!ON) return;
    const pv = ctx.pv, R = pv.params.radius;
    if (pv.id !== this.planet) { for (const s of this.shafts.values()) ctx.vfx.stop(s.id, ctx.now, true); this.shafts.clear(); this.planet = pv.id; }
    const pf = pv.fields.get('precip'), pt = pv.fields.get('precipType'), cf = pv.fields.get('cloud');
    if (!pf || !cf) return;
    const cam = ctx.camBody, alt = cam.length() - R;
    // (from above the deck the curtains hide under it)
    const low = 1 - smooth(450, 900, alt);
    if (low <= 0 && this.shafts.size === 0) return;
    const u = _u.copy(cam).normalize();
    const look = (n: number) => {
      const ring = Math.floor(n / PTS) % RINGS.length, a = ((n % PTS) + ring * 0.5) / PTS * Math.PI * 2, r = RINGS[ring] / R;
      let ex = u.z, ez = -u.x;
      const l = Math.hypot(ex, ez) || 1; ex /= l; ez /= l;
      const nx = u.y * ez, ny = u.z * ex - u.x * ez, nz = -u.y * ex;
      const c = Math.cos(r), s = Math.sin(r), ca = Math.cos(a), sa = Math.sin(a);
      _q.set(u.x * c + (ex * ca + nx * sa) * s, u.y * c + ny * sa * s, u.z * c + (ez * ca + nz * sa) * s).normalize();
      const rate = pf[pv.grid.nearestCell(_q.x, _q.y, _q.z)];
      // (a coarse key, about 300 m, so neighbouring samples of one storm share a curtain)
      const g = R / 320, key = Math.round(_q.x * g) * 1e6 + Math.round(_q.y * g) * 1e3 + Math.round(_q.z * g);
      const type = pt ? Math.round(pt[pv.grid.nearestCell(_q.x, _q.y, _q.z)]) : 1;
      if (rate < 1.6 || (type !== 1 && type !== 3) || pv.grid.sample(cf, _q.x, _q.y, _q.z) < 0.4) return;
      const have = this.shafts.get(key);
      if (have) { have.seen = ctx.now; return; }
      if (this.shafts.size >= MAX) return;
      const p = _q.clone().multiplyScalar(groundHeight(pv.ground, _q.x, _q.y, _q.z));
      this.shafts.set(key, { id: 0, p, rate, k: 0, seen: ctx.now });
    };
    // the first look takes all the rings at once (a cut into a storm's view), then one point a frame
    if (this.i === 0) for (let n = 0; n < RINGS.length * PTS; n++) look(n); else look(this.i % (RINGS.length * PTS));
    this.i++;
    const wx = pv.fields.get('windX'), wy = pv.fields.get('windY'), wz = pv.fields.get('windZ');
    for (const [key, s] of this.shafts) {
      const l = s.p.length(), ux = s.p.x / l, uy = s.p.y / l, uz = s.p.z / l;
      s.rate = pf[pv.grid.nearestCell(ux, uy, uz)];
      const want = shaftPower(s.p.distanceTo(cam), s.rate) * low;
      s.k += (want - s.k) * (s.id ? Math.min(1, ctx.ease * 0.7) : 1);
      if (want <= 0 && s.k < 0.02) { if (s.id) ctx.vfx.stop(s.id, ctx.now, true); this.shafts.delete(key); continue; }
      const w = wx && wy && wz ? _w.set(pv.grid.sample(wx, ux, uy, uz), pv.grid.sample(wy, ux, uy, uz), pv.grid.sample(wz, ux, uy, uz)) : _w.set(0, 0, 0);
      if (w.length() > 12) w.setLength(12);
      const H = Math.max(140, (ctx.cloudBase ?? R + 260) - l) * 1.12;
      const def = { sys: SYS.shaft, x: s.p.x, y: s.p.y, z: s.p.z, ax: w.x * 0.1, ay: w.y * 0.1, az: w.z * 0.1, size: 30, life: 30, count: Math.round(90 * Math.min(1.5, ctx.q)), p0: 210, p1: H, r: 0.3, g: 0.32, b: 0.36, power: s.k };
      if (!s.id || !ctx.vfx.alive(s.id)) s.id = ctx.vfx.emit({ ...def, prewarm: def.life }, ctx.now); else ctx.vfx.set(s.id, def);
    }
  }

  /** live curtains (probe) */
  get count(): number { return this.shafts.size; }
}
