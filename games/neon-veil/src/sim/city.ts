// Procedural megacity: deterministic from a seed. Pure geometry data + collision/raycast queries.
import { Rng } from './rng';
import { WORLD } from './config';

export interface Building {
  x: number; z: number; w: number; d: number; h: number;
  hue: number; // 0..1 neon tint
  kind: number; // 0 box, 1 stepped, 2 spire, 3 megatower
  ad: number; // -1 none else holo-ad index
  seed: number;
}
export interface CityParams { seed: number; density: number; heightScale: number; half: number }

const CELL = 48;
export class City {
  buildings: Building[] = [];
  half: number;
  private grid = new Map<number, number[]>();
  private cols: number;
  constructor(public params: CityParams) {
    this.half = params.half;
    this.cols = Math.ceil((this.half * 2) / CELL) + 2;
    this.generate();
  }
  private key(cx: number, cz: number) { return cx * 4096 + cz; }
  private cellOf(v: number) { return Math.floor((v + this.half) / CELL); }

  private generate() {
    const rng = new Rng(this.params.seed);
    const pitch = 118, street = 38, half = this.half;
    const n = Math.floor((half * 2) / pitch);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const bx = -half + (i + 0.5) * pitch, bz = -half + (j + 0.5) * pitch;
      const dist = Math.hypot(bx, bz) / half; // 0 centre .. 1.4 corner
      if (rng.next() > this.params.density) continue;
      // keep a calm launch plaza in the middle
      if (Math.hypot(bx, bz) < 70) continue;
      const bw = pitch - street;
      const split = rng.int(1, 3);
      const coreBoost = Math.max(0, 1 - dist * 1.1);
      for (let k = 0; k < split; k++) {
        const w = split === 1 ? bw * rng.range(0.6, 0.98) : bw / split * rng.range(0.7, 0.95);
        const d = bw * rng.range(0.55, 0.95);
        const ox = split === 1 ? 0 : (k - (split - 1) / 2) * (bw / split);
        const x = bx + ox + rng.range(-3, 3), z = bz + rng.range(-5, 5);
        let h = (30 + rng.next() * rng.next() * 170 + coreBoost * rng.range(40, 230)) * this.params.heightScale;
        let kind = 0;
        const r = rng.next();
        if (coreBoost > 0.35 && r < 0.12) { kind = 3; h = (rng.range(250, 330) + coreBoost * 30) * this.params.heightScale; }
        else if (r < 0.3) kind = 1; else if (r < 0.42) kind = 2;
        h = Math.min(h, WORLD.ceiling - 60);
        this.add({ x, z, w, d, h: Math.max(14, h), hue: rng.next(), kind, ad: rng.chance(0.22) ? rng.int(0, 5) : -1, seed: rng.int(0, 1e6) });
      }
    }
  }
  private add(b: Building) {
    const idx = this.buildings.length;
    this.buildings.push(b);
    const x0 = this.cellOf(b.x - b.w / 2), x1 = this.cellOf(b.x + b.w / 2), z0 = this.cellOf(b.z - b.d / 2), z1 = this.cellOf(b.z + b.d / 2);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = this.key(cx, cz);
      let a = this.grid.get(k);
      if (!a) { a = []; this.grid.set(k, a); }
      a.push(idx);
    }
  }
  /** Building height under (x,z) or 0. */
  heightAt(x: number, z: number): number {
    const a = this.grid.get(this.key(this.cellOf(x), this.cellOf(z)));
    let h = 0;
    if (a) for (const i of a) { const b = this.buildings[i]; if (Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2 && b.h > h) h = b.h; }
    return h;
  }
  /** Sphere vs buildings+floor. Returns penetration info or null. normal points out of obstacle. */
  collideSphere(px: number, py: number, pz: number, r: number, out: { nx: number; ny: number; nz: number; pen: number }): boolean {
    if (py - r < WORLD.floor) { out.nx = 0; out.ny = 1; out.nz = 0; out.pen = WORLD.floor - (py - r); return true; }
    const cx0 = this.cellOf(px - r), cx1 = this.cellOf(px + r), cz0 = this.cellOf(pz - r), cz1 = this.cellOf(pz + r);
    let best = 0, found = false;
    for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
      const a = this.grid.get(this.key(cx, cz));
      if (!a) continue;
      for (const i of a) {
        const b = this.buildings[i];
        if (py - r > b.h) continue;
        const hx = b.w / 2, hz = b.d / 2;
        const qx = Math.max(b.x - hx, Math.min(px, b.x + hx));
        const qy = Math.max(0, Math.min(py, b.h));
        const qz = Math.max(b.z - hz, Math.min(pz, b.z + hz));
        let dx = px - qx, dy = py - qy, dz = pz - qz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-5) { // centre inside box: push out along shortest axis
          const ex = hx - Math.abs(px - b.x), ez = hz - Math.abs(pz - b.z), ey = b.h - py;
          if (ey <= ex && ey <= ez) { dx = 0; dy = 1; dz = 0; d = -ey; }
          else if (ex < ez) { dx = px > b.x ? 1 : -1; dy = 0; dz = 0; d = -ex; }
          else { dz = pz > b.z ? 1 : -1; dx = 0; dy = 0; d = -ez; }
        } else { dx /= d; dy /= d; dz /= d; }
        const pen = r - d;
        if (pen > best) { best = pen; out.nx = dx; out.ny = dy; out.nz = dz; out.pen = pen; found = true; }
      }
    }
    return found;
  }
  /** True when the segment a->b is blocked by a building or the floor. */
  blocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-3) return false;
    if (ay < WORLD.floor && by < WORLD.floor) return true;
    const steps = Math.ceil(len / (CELL * 0.5));
    const seen = new Set<number>();
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = ax + dx * t, z = az + dz * t;
      const k = this.key(this.cellOf(x), this.cellOf(z));
      if (seen.has(k)) continue;
      seen.add(k);
      const a = this.grid.get(k);
      if (!a) continue;
      for (const i of a) if (segBox(this.buildings[i], ax, ay, az, dx, dy, dz)) return true;
    }
    return false;
  }
  /** Nearest building whose centre is within range of (x,z) (for AI cover). */
  nearestBuilding(x: number, z: number, range: number, minH: number): Building | null {
    let best: Building | null = null, bd = range * range;
    const c0x = this.cellOf(x - range), c1x = this.cellOf(x + range), c0z = this.cellOf(z - range), c1z = this.cellOf(z + range);
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      const a = this.grid.get(this.key(cx, cz));
      if (!a) continue;
      for (const i of a) {
        const b = this.buildings[i];
        if (b.h < minH) continue;
        const d = (b.x - x) ** 2 + (b.z - z) ** 2;
        if (d < bd) { bd = d; best = b; }
      }
    }
    return best;
  }
}

function segBox(b: Building, ax: number, ay: number, az: number, dx: number, dy: number, dz: number): boolean {
  let t0 = 0, t1 = 1;
  const lo = [b.x - b.w / 2, 0, b.z - b.d / 2], hi = [b.x + b.w / 2, b.h, b.z + b.d / 2];
  const o = [ax, ay, az], d = [dx, dy, dz];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return false; }
    else {
      let ta = (lo[i] - o[i]) / d[i], tb = (hi[i] - o[i]) / d[i];
      if (ta > tb) { const t = ta; ta = tb; tb = t; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return false;
    }
  }
  return true;
}
