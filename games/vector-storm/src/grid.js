// Spring-mass warping grid. Pure maths (Float32Arrays) so it can be unit tested; view.js renders it.
// Each node keeps a displacement (dx,dz) and a vertical offset (dy) that behave like a damped wave field
// anchored to the rest position, coupled to its four neighbours.
export class Grid {
  constructor(W, H, spacing) {
    this.W = W; this.H = H; this.s = spacing;
    this.nx = Math.ceil(W / spacing) + 1; this.nz = Math.ceil(H / spacing) + 1;
    this.n = this.nx * this.nz;
    this.dx = new Float32Array(this.n); this.dz = new Float32Array(this.n); this.dy = new Float32Array(this.n);
    this.vx = new Float32Array(this.n); this.vz = new Float32Array(this.n); this.vy = new Float32Array(this.n);
    this.heat = new Float32Array(this.n);
    this.kAnchor = 5.5; this.kN = 190; this.damp = 2.3; this.calm = 0;
  }
  idx(i, j) { return j * this.nx + i; }
  /** radial impulse: strength>0 pushes away, <0 pulls in. Also dents the grid downward. */
  push(x, z, radius, strength, dent = 0) {
    const s = this.s, i0 = Math.max(0, Math.floor((x - radius) / s)), i1 = Math.min(this.nx - 1, Math.ceil((x + radius) / s));
    const j0 = Math.max(0, Math.floor((z - radius) / s)), j1 = Math.min(this.nz - 1, Math.ceil((z + radius) / s)), r2 = radius * radius;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * this.nx + i, px = i * s + this.dx[k], pz = j * s + this.dz[k], ddx = px - x, ddz = pz - z, d2 = ddx * ddx + ddz * ddz;
      if (d2 >= r2) continue;
      const d = Math.sqrt(d2) || 1, f = (1 - d / radius) ** 2 * strength;
      this.vx[k] += (ddx / d) * f; this.vz[k] += (ddz / d) * f; this.vy[k] -= dent * (1 - d / radius) ** 2;
      this.heat[k] += Math.abs(f) * 0.004 + Math.abs(dent) * 0.004;
    }
  }
  /** directional kick (bullet wakes, ship wake) */
  kick(x, z, radius, ix, iz) {
    const s = this.s, i0 = Math.max(0, Math.floor((x - radius) / s)), i1 = Math.min(this.nx - 1, Math.ceil((x + radius) / s));
    const j0 = Math.max(0, Math.floor((z - radius) / s)), j1 = Math.min(this.nz - 1, Math.ceil((z + radius) / s)), r2 = radius * radius;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * this.nx + i, ddx = i * s - x, ddz = j * s - z, d2 = ddx * ddx + ddz * ddz; if (d2 >= r2) continue;
      const f = 1 - Math.sqrt(d2) / radius; this.vx[k] += ix * f * f; this.vz[k] += iz * f * f; this.heat[k] += 0.03 * f;
    }
  }
  /** tangential spin around a point */
  swirl(x, z, radius, strength) {
    const s = this.s, i0 = Math.max(0, Math.floor((x - radius) / s)), i1 = Math.min(this.nx - 1, Math.ceil((x + radius) / s));
    const j0 = Math.max(0, Math.floor((z - radius) / s)), j1 = Math.min(this.nz - 1, Math.ceil((z + radius) / s));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * this.nx + i, ddx = i * s - x, ddz = j * s - z, d = Math.hypot(ddx, ddz); if (d >= radius || d < 1) continue;
      const f = (1 - d / radius) * strength; this.vx[k] += (-ddz / d) * f; this.vz[k] += (ddx / d) * f;
    }
  }
  step(dt) {
    const n = this.n, nx = this.nx, nz = this.nz, sub = 2, h = dt / sub;
    const { dx, dz, dy, vx, vz, vy, heat } = this;
    const kA = this.kAnchor, kN = this.kN, damp = Math.exp(-this.damp * h);
    for (let it = 0; it < sub; it++) {
      for (let j = 0; j < nz; j++) {
        const edgeJ = j === 0 || j === nz - 1;
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i;
          if (edgeJ || i === 0 || i === nx - 1) { dx[k] = dz[k] = dy[k] = 0; vx[k] = vz[k] = vy[k] = 0; continue; }   // pinned boundary
          const l = k - 1, r = k + 1, u = k - nx, d = k + nx;
          vx[k] += (kN * (dx[l] + dx[r] + dx[u] + dx[d] - 4 * dx[k]) - kA * dx[k]) * h;
          vz[k] += (kN * (dz[l] + dz[r] + dz[u] + dz[d] - 4 * dz[k]) - kA * dz[k]) * h;
          vy[k] += (kN * (dy[l] + dy[r] + dy[u] + dy[d] - 4 * dy[k]) - kA * 2 * dy[k]) * h;
        }
      }
      for (let k = 0; k < n; k++) {
        vx[k] *= damp; vz[k] *= damp; vy[k] *= damp;
        dx[k] += vx[k] * h; dz[k] += vz[k] * h; dy[k] += vy[k] * h;
        // hard stability clamp
        if (dx[k] > 90) dx[k] = 90; else if (dx[k] < -90) dx[k] = -90; if (dz[k] > 90) dz[k] = 90; else if (dz[k] < -90) dz[k] = -90; if (dy[k] > 60) dy[k] = 60; else if (dy[k] < -60) dy[k] = -60;
      }
    }
    const cool = Math.exp(-3.2 * dt); for (let k = 0; k < n; k++) heat[k] *= cool;
  }
  energy() { let e = 0; for (let k = 0; k < this.n; k++) e += Math.abs(this.dx[k]) + Math.abs(this.dz[k]) + Math.abs(this.dy[k]); return e; }
}
