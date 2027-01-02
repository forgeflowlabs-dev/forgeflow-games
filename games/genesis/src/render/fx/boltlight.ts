// GENESIS — what a lightning flash lights (lane sky): the cloud round it and, for the same instant, the land under it.
// `?boltlight=0`: the cloud blown to white at night as by day, the land dark, as before.

import { perfSwitch } from '../perfswitch.ts';

export const BOLT_LIGHT = perfSwitch('boltlight');

/** a flash inside the deck: body-frame point, radiance (26 x power at its peak), reach (m) */
export interface Flash { x: number; y: number; z: number; w: number; r: number }
interface V3 { x: number; y: number; z: number }

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** share of a flash's radiance the cloud shows: the eye open to the night sees a tenth of the day's flash as bright,
 *  and with the whole of it every fold of the cloud was lost in white */
export function flashInCloud(f: Flash, sunBody: V3): number {
  if (!BOLT_LIGHT) return 1;
  const el = (f.x * sunBody.x + f.y * sunBody.y + f.z * sunBody.z) / (Math.hypot(f.x, f.y, f.z) || 1);
  return 0.095 + 0.905 * ss(-0.12, 0.15, el);
}

/** light of the flashes on the land round the eye (0..1.5): theirs while the eye is within a kilometre or two, none from orbit */
export function flashOnLand(flashes: readonly Flash[], cam: V3): number {
  let e = 0;
  for (const f of flashes) {
    const d = Math.hypot(f.x - cam.x, f.y - cam.y, f.z - cam.z);
    e += (f.w / 26) * (1 - ss(500, 2400, d));
  }
  return Math.min(1.5, e);
}
