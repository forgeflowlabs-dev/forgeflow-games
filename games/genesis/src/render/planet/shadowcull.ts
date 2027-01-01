// GENESIS — which casters can throw a shadow that is SEEN (stage 1, fps-land; `?shcull=0` = the reach rule alone,
// `?bedcast=0` = the sea bed counts as a caster and as ground to be shaded, as before).
//
// A pixel reads cascade k only when its view depth lies between the splits k-1 and k. A caster therefore matters to
// cascade k only if the volume its shadow sweeps — its bounding sphere moved along the sunlight, from where it stands
// down to the lowest ground that can be seen there — meets that slab. The slab is convex (planes), the sweep a capsule,
// so the test is a handful of dot products per caster and it never leaves out a shadow a pixel could read:
//   - the light box of the cascade (what lies outside is clipped by the light camera anyway);
//   - the two split planes, for the whole sweep. NOT the four sides of the view: the terrain cache bakes whole tiles,
//     the part past the screen's edge too, and its forest floor reads these maps;
//   - the lowest ground that can be SEEN (ChunkLOD.seenFloorNear): a caster wholly below it shades nothing visible.
//     Ground under so much water that the terrain shader does not even shade it (terrainmat DEEPBED: past 48 m of
//     water along the eye's path) is not seen: the sea bed, most of the caster draws of the landing view, drops out.
// The planet is round: sweeps are straight lines in the body frame, the ground a sphere, so a long evening shadow over
// the curve is followed exactly (a sun too low to come down to the floor sweeps to the far side of the cascade).
// Pure functions; tests/fps-land-shadowcull.test.ts checks them against brute-force rays.

import type { Frustum, Matrix4, Vector3 } from 'three';

/** most planes of a pass: 6 of the light box, then the slab (or 6 of the view) */
const MAXP = 12;

/** one draw pass's half-spaces in the body frame (n·p + d >= 0 inside) and its light */
export class CullPass {
  /** (nx, ny, nz, d) per plane: first `ns` for the thing itself, then `nw` for its whole sweep */
  readonly pl = new Float64Array(MAXP * 4);
  /** change of plane i's distance per metre swept (-n·s) */
  readonly ds = new Float64Array(MAXP);
  ns = 0;
  nw = 0;
  /** a caster pass (false: the view itself: the sweep is not used) */
  cast = false;
  /** toward the sun (unit, body frame) */
  sx = 0; sy = 1; sz = 0;
  /** radius (from the planet's centre) of the lowest ground whose shadow can be seen; -Infinity: unknown */
  rf = -Infinity;
  /** the cascade's bounding sphere: no sweep matters past its far side */
  cx = 0; cy = 0; cz = 0; cr = 0;

  reset(cast: boolean): this { this.ns = 0; this.nw = 0; this.cast = cast; this.rf = -Infinity; return this; }

  setSun(x: number, y: number, z: number): void { this.sx = x; this.sy = y; this.sz = z; }

  /** add a half-space; `swept`: tested over the sweep (all static planes come first) */
  add(nx: number, ny: number, nz: number, d: number, swept: boolean): void {
    const i = this.ns + this.nw;
    if (i >= MAXP) throw new Error('CullPass: too many planes');
    if (!swept && this.nw) throw new Error('CullPass: static planes come first');
    const o = i * 4, p = this.pl;
    p[o] = nx; p[o + 1] = ny; p[o + 2] = nz; p[o + 3] = d;
    this.ds[i] = -(nx * this.sx + ny * this.sy + nz * this.sz);
    if (swept) this.nw++; else this.ns++;
  }

  /** a world (camera-relative) frustum's planes, moved into the body frame of `b2w`, each let out by `out[i]` metres */
  addFrustum(f: Frustum, b2w: Matrix4, from: number, to: number, out: number, swept: boolean): void {
    const e = b2w.elements;
    for (let i = from; i < to; i++) {
      const p = f.planes[i], n = p.normal;
      // (rigid transform: n_body = R^T n_world, d_body = d + n_world · t)
      const nx = e[0] * n.x + e[1] * n.y + e[2] * n.z, ny = e[4] * n.x + e[5] * n.y + e[6] * n.z, nz = e[8] * n.x + e[9] * n.y + e[10] * n.z;
      const d = p.constant + n.x * e[12] + n.y * e[13] + n.z * e[14];
      if (!Number.isFinite(d) || !Number.isFinite(nx)) continue;
      this.add(nx, ny, nz, d + out, swept);
    }
  }

  /**
   * How far (m) the shadow of a sphere runs before all of it is under the lowest visible ground; at most to the far
   * side of the cascade. Negative: the sphere is wholly below that ground and shades nothing seen.
   * (The swept sphere's top point is within r of the centre line, so the whole of it is under the floor sphere of
   * radius rf once the centre is inside rf - r: the first crossing of the light with that smaller sphere.)
   */
  sweep(x: number, y: number, z: number, r: number): number {
    const cap = Math.hypot(x - this.cx, y - this.cy, z - this.cz) + this.cr + r;
    if (!(this.rf > 0)) return cap;
    const cs = x * this.sx + y * this.sy + z * this.sz, c2 = x * x + y * y + z * z;
    // (the sun under this caster's own horizon: the light climbs past it, nothing to bound)
    if (cs <= 0) return cap;
    const e = this.rf - r;
    if (e <= 0) return cap;
    const q = c2 - e * e;
    if (q <= 0) return -1;
    const disc = cs * cs - q;
    if (disc <= 0) return cap;
    return Math.min(cap, cs - Math.sqrt(disc));
  }

  /** 0: the sphere (and its sweep) misses the pass; 1: it may meet it; 2: everything inside the sphere surely does */
  test(x: number, y: number, z: number, r: number): 0 | 1 | 2 {
    const p = this.pl, ns = this.ns, n = ns + this.nw;
    let inside = true;
    let o = 0;
    for (let i = 0; i < ns; i++, o += 4) {
      const a = p[o] * x + p[o + 1] * y + p[o + 2] * z + p[o + 3];
      if (a < -r) return 0;
      if (a < r) inside = false;
    }
    if (!this.cast) {
      for (let i = ns; i < n; i++, o += 4) {
        const a = p[o] * x + p[o + 1] * y + p[o + 2] * z + p[o + 3];
        if (a < -r) return 0;
        if (a < r) inside = false;
      }
      return inside ? 2 : 1;
    }
    const T = this.sweep(x, y, z, r);
    if (T < 0) return 0;
    // (a smaller sphere in this one may still lie under the floor: only a sphere wholly above it is surely in)
    if (inside && this.rf > 0) { const lo = Math.sqrt(x * x + y * y + z * z) - r; if (lo < this.rf) inside = false; }
    for (let i = ns; i < n; i++, o += 4) {
      const a = p[o] * x + p[o + 1] * y + p[o + 2] * z + p[o + 3];
      const b = this.ds[i] * T;
      if ((b > 0 ? a + b : a) < -r) return 0;
      if (a < r) inside = false;
    }
    return inside ? 2 : 1;
  }
}

/**
 * Ground under water is not seen (nor shaded: terrainmat DEEPBED_GLSL, the same two numbers) where its depth less
 * BED_SLACK is more than BED_PATH x the cosine of the eye's angle to the vertical.
 */
export const BED_PATH = 48;
export const BED_SLACK = 4;

/**
 * How far (m) the slab of view depths that reads a cascade is let out at both ends: the filter's kernel and offsets
 * (4 texels), and a camera step (the terrain cache bakes with the maps of the frame before).
 */
export function slabSlack(texel: number, split: number): number { return 2 + 4 * texel + 0.02 * split; }

/**
 * Set `pass` up for the casters of one cascade. All in the body frame but `box` (world, camera-relative; `b2w`: body to
 * world, rigid): the sun `s`, the view direction `v`, the camera `cam`, the cascade's sphere (`cc`, `r`), the radius of
 * the lowest ground that can be seen in it (`rf`; -Infinity: unknown), the view depths [near, far] that read it, one
 * shadow texel (m).
 */
export function cascadePass(pass: CullPass, s: Vector3, v: Vector3, cam: Vector3, cc: Vector3, r: number, rf: number,
  near: number, far: number, box: Frustum, b2w: Matrix4, texel: number): CullPass {
  const at = v.dot(cam);
  pass.reset(true);
  pass.setSun(s.x, s.y, s.z);
  pass.cx = cc.x; pass.cy = cc.y; pass.cz = cc.z; pass.cr = r;
  pass.rf = rf;
  pass.addFrustum(box, b2w, 0, 6, 2 * texel, false);
  // (the first cascade is read by everything nearer than its end, the last by everything past its start: the tiles the
  // terrain cache bakes reach behind the camera and past the shadows' end)
  if (near > 0) pass.add(v.x, v.y, v.z, -at - near, true);
  if (Number.isFinite(far)) pass.add(-v.x, -v.y, -v.z, at + far, true);
  return pass;
}
