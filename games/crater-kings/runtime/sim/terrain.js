/**
 * Crater Kings — Shared Deterministic 2D `(X, Z)` Heightfield Terrain (`runtime/sim/terrain.js`).
 *
 * Supports full unrestricted 3D roaming across `[xMin..xMax] × [zMin..zMax]`, bilinear height & 3D surface
 * normal sampling, 3D hemispherical crater excavation with 2D granular angle-of-repose slumping,
 * compact snapshot serialization, and 32-bit FNV-1a multiplayer sync hashing.
 */
import { mulberry32, hashSeed, clamp, lerp } from "./prng.js";
import { getArena } from "../data/arenas.js";

export const MAX_REPOSE_SLOPE = 2.35; // ~67° max stable cliff wall after blast collapse

export class TerrainField {
  constructor(arenaId = "redrock_rift", seed = 1) {
    this.arena = getArena(arenaId);
    this.arenaId = this.arena.id;
    this.seed = seed >>> 0;

    this.xMin = this.arena.xMin;
    this.xMax = this.arena.xMax;
    this.zMin = this.arena.zMin;
    this.zMax = this.arena.zMax;
    this.cellSize = this.arena.cellSize || 1.5;
    this.dx = this.cellSize;
    this.dz = this.cellSize;
    this.bedrockY = this.arena.bedrockY;

    this.nx = Math.round((this.xMax - this.xMin) / this.dx) + 1;
    this.nz = Math.round((this.zMax - this.zMin) / this.dz) + 1;
    this.count = this.nx * this.nz;

    this.heights = new Float32Array(this.count);
    this.initialHeights = new Float32Array(this.count);
    this.scorch = new Float32Array(this.count);
    this.craters = [];
    this.generate();
  }

  idx(ix, iz) {
    return iz * this.nx + ix;
  }

  xAt(ix) {
    return this.xMin + ix * this.dx;
  }

  zAt(iz) {
    return this.zMin + iz * this.dz;
  }

  generate() {
    const rng = mulberry32(hashSeed(this.seed, "terrain3d:" + this.arenaId));
    const waves = [];
    for (let k = 0; k < 5; k++) {
      const ang = rng() * Math.PI * 2;
      const freq = 0.045 * Math.pow(1.75, k);
      waves.push({
        kx: Math.cos(ang) * freq,
        kz: Math.sin(ang) * freq,
        amp: 0.95 / Math.pow(1.6, k),
        phase: rng() * Math.PI * 2,
      });
    }

    for (let iz = 0; iz < this.nz; iz++) {
      const z = this.zMin + iz * this.dz;
      for (let ix = 0; ix < this.nx; ix++) {
        const x = this.xMin + ix * this.dx;
        let jitter = 0;
        for (let k = 0; k < waves.length; k++) {
          const w = waves[k];
          jitter += Math.sin(x * w.kx + z * w.kz + w.phase) * w.amp;
        }
        const h = Math.round(Math.max(this.bedrockY, this.arena.buildHeight3D(x, z, jitter)) * 1000) / 1000;
        const p = iz * this.nx + ix;
        this.heights[p] = h;
        this.initialHeights[p] = h;
        this.scorch[p] = 0;
      }
    }
    this.craters.length = 0;
  }

  /** Flatten a smooth circular 3D spawn pad at `(wx, wz)` so tanks sit level on turn 0. */
  flattenSpawnPad(wx, wz = 0, radius = 3.2) {
    const centerH = this.sampleHeight(wx, wz);
    const outer = radius + 3.5;
    const ix0 = Math.max(0, Math.floor((wx - outer - this.xMin) / this.dx));
    const ix1 = Math.min(this.nx - 1, Math.ceil((wx + outer - this.xMin) / this.dx));
    const iz0 = Math.max(0, Math.floor((wz - outer - this.zMin) / this.dz));
    const iz1 = Math.min(this.nz - 1, Math.ceil((wz + outer - this.zMin) / this.dz));

    for (let iz = iz0; iz <= iz1; iz++) {
      const z = this.zMin + iz * this.dz;
      for (let ix = ix0; ix <= ix1; ix++) {
        const x = this.xMin + ix * this.dx;
        const d = Math.hypot(x - wx, z - wz);
        if (d > outer) continue;
        const w = d <= radius ? 0.88 : clamp(1 - (d - radius) / 3.5, 0, 1) * 0.88;
        const p = iz * this.nx + ix;
        const nh = Math.round(Math.max(this.bedrockY, lerp(this.heights[p], centerH, w)) * 1000) / 1000;
        this.heights[p] = nh;
        this.initialHeights[p] = nh;
      }
    }
  }

  /** Exact bilinear terrain height at world `(x, z)` matching the 3D terrain mesh triangles. */
  sampleHeight(x, z = 0) {
    const cx = clamp(x, this.xMin, this.xMax);
    const cz = clamp(z, this.zMin, this.zMax);
    const fx = (cx - this.xMin) / this.dx;
    const fz = (cz - this.zMin) / this.dz;
    const ix0 = Math.min(this.nx - 2, Math.max(0, Math.floor(fx)));
    const iz0 = Math.min(this.nz - 2, Math.max(0, Math.floor(fz)));
    const tx = fx - ix0;
    const tz = fz - iz0;

    const p00 = iz0 * this.nx + ix0;
    const p10 = p00 + 1;
    const p01 = p00 + this.nx;
    const p11 = p01 + 1;

    const h0 = this.heights[p00] + (this.heights[p10] - this.heights[p00]) * tx;
    const h1 = this.heights[p01] + (this.heights[p11] - this.heights[p01]) * tx;
    return h0 + (h1 - h0) * tz;
  }

  /** 2D terrain height gradient `{ gx: ∂h/∂x, gz: ∂h/∂z, mag }` around `(x, z)`. */
  sampleGradient(x, z = 0, halfSpan = 1.1) {
    const x0 = clamp(x - halfSpan, this.xMin, this.xMax);
    const x1 = clamp(x + halfSpan, this.xMin, this.xMax);
    const z0 = clamp(z - halfSpan, this.zMin, this.zMax);
    const z1 = clamp(z + halfSpan, this.zMin, this.zMax);
    const gx = (this.sampleHeight(x1, z) - this.sampleHeight(x0, z)) / Math.max(0.1, x1 - x0);
    const gz = (this.sampleHeight(x, z1) - this.sampleHeight(x, z0)) / Math.max(0.1, z1 - z0);
    return { gx, gz, mag: Math.hypot(gx, gz) };
  }

  /** Legacy 1D slope helper along X (or directional unit vector `(dirX, dirZ)`). */
  sampleSlope(x, z = 0, halfSpan = 1.1) {
    return this.sampleGradient(x, z, halfSpan).mag;
  }

  /** 3D unit surface normal `{ nx, ny, nz }` at `(x, z)` for 3D tank hull pitch & roll alignment! */
  sampleNormal(x, z = 0) {
    const { gx, gz } = this.sampleGradient(x, z, 1.0);
    const len = Math.hypot(gx, 1, gz) || 1;
    return { nx: -gx / len, ny: 1 / len, nz: -gz / len };
  }

  /**
   * Carve a 3D hemispherical blast crater centered at `(cx, cy, cz)` with `radius` and `carveDepth`.
   * Performs 3D chord subtraction + 2D 4-neighbor granular angle-of-repose slumping.
   */
  carveCrater(cx, cy, cz = 0, radius = 5.0, carveDepth = 1.0) {
    // Backward-compatibility guard if called with 4 args `(cx, cy, radius, carveDepth)` in legacy tests
    if (arguments.length === 4) {
      carveDepth = radius;
      radius = cz;
      cz = 0;
    }

    const R = Math.max(0.75, radius);
    const margin = R + 5.5;
    const ixStart = Math.max(0, Math.floor((cx - margin - this.xMin) / this.dx));
    const ixEnd = Math.min(this.nx - 1, Math.ceil((cx + margin - this.xMin) / this.dx));
    const izStart = Math.max(0, Math.floor((cz - margin - this.zMin) / this.dz));
    const izEnd = Math.min(this.nz - 1, Math.ceil((cz + margin - this.zMin) / this.dz));

    let removedVolume = 0;
    let bottomY = Infinity;

    for (let iz = izStart; iz <= izEnd; iz++) {
      const z = this.zMin + iz * this.dz;
      const dz = z - cz;
      for (let ix = ixStart; ix <= ixEnd; ix++) {
        const x = this.xMin + ix * this.dx;
        const dx = x - cx;
        const r2d = Math.hypot(dx, dz);
        const p = iz * this.nx + ix;

        if (r2d < R) {
          const halfChord = Math.sqrt(Math.max(0, R * R - r2d * r2d)) * carveDepth;
          const cLow = cy - halfChord;
          const cHigh = cy + halfChord;
          const oldH = this.heights[p];

          let newH = oldH;
          if (cHigh >= oldH && cLow < oldH) {
            newH = Math.max(this.bedrockY, cLow);
          } else if (cHigh < oldH && cHigh > this.bedrockY) {
            const overlap = Math.max(0, Math.min(oldH, cHigh) - Math.max(this.bedrockY, cLow));
            newH = Math.max(this.bedrockY, oldH - overlap * 1.05);
          }

          if (newH < oldH - 1e-4) {
            removedVolume += (oldH - newH) * this.dx * this.dz;
            this.heights[p] = newH;
          }
          const scorchAmt = clamp(1.0 - (r2d / R) * 0.72, 0.2, 1.0);
          this.scorch[p] = Math.min(1.0, Math.max(this.scorch[p], scorchAmt));
          bottomY = Math.min(bottomY, this.heights[p]);
        } else if (r2d < R * 1.32) {
          // Subtle raised 3D ejecta lip + scorch halo around crater rim!
          const rimU = 1.0 - (r2d - R) / (R * 0.32);
          const lift = Math.sin(rimU * Math.PI) * 0.24;
          this.heights[p] = Math.min(this.initialHeights[p] + 1.2, this.heights[p] + lift);
          this.scorch[p] = Math.min(1.0, Math.max(this.scorch[p], rimU * 0.36));
        }
      }
    }

    // 2D 4-neighbor granular angle-of-repose slumping across affected patch
    const maxDelta = MAX_REPOSE_SLOPE * this.cellSize;
    for (let pass = 0; pass < 4; pass++) {
      for (let iz = Math.max(1, izStart); iz <= Math.min(this.nz - 2, izEnd); iz++) {
        for (let ix = Math.max(1, ixStart); ix <= Math.min(this.nx - 2, ixEnd); ix++) {
          const p = iz * this.nx + ix;
          const neighbors = [p + 1, p - 1, p + this.nx, p - this.nx];
          for (let k = 0; k < 4; k++) {
            const np = neighbors[k];
            const diff = this.heights[p] - this.heights[np];
            if (diff > maxDelta) {
              const move = (diff - maxDelta) * 0.35;
              this.heights[p] = Math.max(this.bedrockY, this.heights[p] - move);
              this.heights[np] = Math.max(this.bedrockY, this.heights[np] + move * 0.32);
            }
          }
        }
      }
    }

    // Quantize modified patch to 1mm so snapshots & progressive carves stay bit-identical!
    for (let iz = Math.max(0, izStart - 1); iz <= Math.min(this.nz - 1, izEnd + 1); iz++) {
      for (let ix = Math.max(0, ixStart - 1); ix <= Math.min(this.nx - 1, ixEnd + 1); ix++) {
        const p = iz * this.nx + ix;
        this.heights[p] = Math.round(this.heights[p] * 1000) / 1000;
      }
    }

    const rec = {
      cx: Math.round(cx * 100) / 100,
      cy: Math.round(cy * 100) / 100,
      cz: Math.round(cz * 100) / 100,
      radius: R,
      carveDepth,
      removedArea: Math.round(removedVolume * 100) / 100,
      bottomY: Number.isFinite(bottomY) ? bottomY : this.sampleHeight(cx, cz),
    };
    this.craters.push(rec);
    return rec;
  }

  /** Fast deterministic 32-bit FNV-1a hash over millimeter-quantized 2D heightfield. */
  hash() {
    let h = 0x811c9dc5;
    for (let i = 0; i < this.count; i++) {
      const q = Math.round(this.heights[i] * 1000) | 0;
      h ^= q & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
      h ^= (q >>> 8) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
      h ^= (q >>> 16) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  }

  serialize() {
    const hArr = new Array(this.count);
    const sArr = new Array(this.count);
    for (let i = 0; i < this.count; i++) {
      hArr[i] = Math.round(this.heights[i] * 1000) / 1000;
      sArr[i] = Math.round(this.scorch[i] * 100) / 100;
    }
    return {
      arenaId: this.arenaId,
      seed: this.seed,
      heights: hArr,
      scorch: sArr,
      craters: this.craters.slice(-40),
    };
  }

  loadSnapshot(snap) {
    if (!snap) return;
    if (snap.arenaId && snap.arenaId !== this.arenaId) {
      this.arena = getArena(snap.arenaId);
      this.arenaId = this.arena.id;
    }
    if (snap.seed != null) this.seed = snap.seed >>> 0;
    if (Array.isArray(snap.heights) && snap.heights.length === this.count) {
      for (let i = 0; i < this.count; i++) this.heights[i] = snap.heights[i];
    }
    if (Array.isArray(snap.scorch) && snap.scorch.length === this.count) {
      for (let i = 0; i < this.count; i++) this.scorch[i] = snap.scorch[i];
    }
    if (Array.isArray(snap.craters)) this.craters = snap.craters.slice();
  }
}
