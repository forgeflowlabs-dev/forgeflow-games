// GENESIS — procedural tree / shrub meshes (CONTRACT.md §15.6). No artist assets: every form is grown from code,
// deterministic per (kind, variant), unit height (scaled per instance), three LODs pruned from ONE skeleton so the
// silhouette never changes between levels (no popping).
//
//   broadleaf — a flared, leaning trunk forking into 3–4 limbs that branch twice more (oak / beech / kapok / willow):
//               the crown is many separate leaf sprays at the twig tips, grouped per limb, with sky between them
//   birch     — slender white trunk, steep limbs, a narrow airy crown of small-leaf sprays
//   tropical  — a high fork and wide, nearly flat limbs: the umbrella crown of acacias and rainforest emergents
//   conifer   — straight tapering trunk with whorls of drooping branches, each carrying needle-spray cards (a horizontal
//               fan plus a tilted one), around a dark inner core so the cone reads dense (pine / spruce)
//   palm      — a curved ringed trunk and a crown of arching fronds
//   dead      — the broadleaf skeleton without leaves, grey bark (burnt / drowned land)
//   shrub     — several stems from the ground with leaf sprays
// Foliage cards are alpha-tested sprays from the atlas (render/gen/leaftex.ts): each spray is attached at its twig and
// points along it, three crossed per cluster. Card normals are bent away from the crown centre (soft, volumetric
// light) and kept on both faces by the shader. Vertex colours carry bark colour / leaf brightness × ambient occlusion;
// `aWind` (0 at the root → 1 at the tips) drives sway; `aCard` marks foliage; position.y (0..1) lets the shader
// blend the trunk base into the ground.

import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { Rng } from '../../sim/core/rng.ts';
import { atlasUV, LEAF_TILE } from './leaftex.ts';

export type TreeKind = 'conifer' | 'broadleaf' | 'birch' | 'tropical' | 'palm' | 'dead' | 'shrub'
  | 'baobab' | 'mangrove' | 'willow' | 'cactus' | 'burnt' | 'kelp' | 'berrybush' | 'fern' | 'heather' | 'sage' | 'reed'
  | 'apple' | 'olive' | 'fig' | 'datepalm';
/** (new kinds are appended: the vegetation cache stores kind indices) */
export const TREE_KINDS: TreeKind[] = ['conifer', 'broadleaf', 'birch', 'tropical', 'palm', 'dead', 'shrub',
  'baobab', 'mangrove', 'willow', 'cactus', 'burnt', 'kelp', 'berrybush', 'fern', 'heather', 'sage', 'reed',
  'apple', 'olive', 'fig', 'datepalm'];
/**
 * aCard of fruit (apples, olives, figs, dates; crop bolls and flowers in groundgen.ts): the vegetation shader keeps
 * its own hue (the instance tint only scales its brightness) and hides it out of season (vegetation.ts LEAF_ALPHA).
 */
export const FRUIT_CARD = 0.35;
/** the kinds drawn by the shrub layer (shorter view range, understorey rules) */
export const SHRUB_KINDS: TreeKind[] = ['shrub', 'berrybush', 'fern', 'heather', 'sage', 'reed'];

class MeshBuilder {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  wind: number[] = [];
  uv: number[] = [];
  card: number[] = [];
  idx: number[] = [];
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number, w: number, u = 0, v = 0, card = 0): number {
    this.pos.push(x, y, z);
    const l = Math.hypot(nx, ny, nz) || 1;
    this.nrm.push(nx / l, ny / l, nz / l);
    this.col.push(r, g, b);
    this.wind.push(w);
    this.uv.push(u, v);
    this.card.push(card);
    return this.pos.length / 3 - 1;
  }
  tri(a: number, b: number, c: number): void { this.idx.push(a, b, c); }
  /** uniformly rescale so the highest vertex sits at y = 1 (unit-height convention) */
  normalize(): void {
    let top = 0;
    for (let i = 1; i < this.pos.length; i += 3) top = Math.max(top, this.pos[i]);
    const k = top > 0 ? 1 / top : 1;
    for (let i = 0; i < this.pos.length; i++) this.pos[i] *= k;
  }
  /**
   * Crown depth per vertex (attribute aCrown): the normalised distance from the centre of the foliage's bounding
   * ellipsoid (0 at the heart of the crown, 1 at its hull, > 1 outside — the trunk below it). The shader darkens
   * deep foliage and the bark inside the crown with it: a cheap volumetric occlusion, so a crown has an inside.
   */
  crownDepth(): number[] {
    const n = this.pos.length / 3;
    let cx = 0, cy = 0, cz = 0, k = 0;
    for (let i = 0; i < n; i++) if (this.card[i] >= 0.25) { cx += this.pos[i * 3]; cy += this.pos[i * 3 + 1]; cz += this.pos[i * 3 + 2]; k++; }
    const out = new Array<number>(n).fill(1);
    if (k === 0) return out;
    cx /= k; cy /= k; cz /= k;
    let rh = 1e-4, ry = 1e-4;
    for (let i = 0; i < n; i++) {
      if (this.card[i] < 0.25) continue;
      rh = Math.max(rh, Math.hypot(this.pos[i * 3] - cx, this.pos[i * 3 + 2] - cz));
      ry = Math.max(ry, Math.abs(this.pos[i * 3 + 1] - cy));
    }
    for (let i = 0; i < n; i++) {
      const dh = Math.hypot(this.pos[i * 3] - cx, this.pos[i * 3 + 2] - cz) / rh;
      const dy = (this.pos[i * 3 + 1] - cy) / ry;
      out[i] = Math.min(1.5, Math.hypot(dh, dy));
    }
    return out;
  }
  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('aCrown', new Float32BufferAttribute(this.crownDepth(), 1));
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.setAttribute('aWind', new Float32BufferAttribute(this.wind, 1));
    g.setAttribute('aLeafUv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aCard', new Float32BufferAttribute(this.card, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

type RGB = [number, number, number];

// ───────────────────────────── skeleton ─────────────────────────────

/** one branch of a skeleton: a bent tapered tube, its children and where its subtree's foliage hangs */
interface Limb {
  pts: Vector3[];
  radii: number[];
  depth: number;
  children: Limb[];
  /** wind weight at the base and the tip */
  w0: number;
  w1: number;
}

interface Skeleton {
  root: Limb;
  /** foliage anchors: twig tip, twig direction, depth of the twig, and its owner chain (for LOD regrouping) */
  tips: Tip[];
  crown: Vector3;
  crownR: number;
}

interface Tip { pos: Vector3; dir: Vector3; depth: number; chain: Limb[] }

interface GrowParams {
  forkH: number;          // trunk length (fraction of the final height before normalisation)
  trunkR: number;
  limbs: [number, number];
  limbAngle: [number, number];   // degrees from vertical
  limbLen: number;
  childCount: [number, number];
  childAngle: [number, number];
  lenRatio: number;
  radiusRatio: number;
  tropism: number;        // + bends branches up, − droops
  maxDepth: number;
  lateral: number;        // chance of an extra side branch half-way along
  lean: number;
  leader: number;         // chance the trunk continues as a leader above the fork
}

const UP = new Vector3(0, 1, 0);

function perpendicular(d: Vector3, out: Vector3): Vector3 {
  const a = Math.abs(d.y) < 0.9 ? UP : new Vector3(1, 0, 0);
  return out.crossVectors(d, a).normalize();
}

/** rotate `d` away from itself by `angle` toward azimuth `az` around it */
function deviate(d: Vector3, angle: number, az: number): Vector3 {
  const p = perpendicular(d, new Vector3());
  const q = new Vector3().crossVectors(d, p).normalize();
  const side = p.multiplyScalar(Math.cos(az)).addScaledVector(q, Math.sin(az));
  return d.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle)).normalize();
}

function bentPath(rng: Rng, start: Vector3, dir: Vector3, len: number, tropism: number, segs: number): Vector3[] {
  const pts = [start.clone()];
  const d = dir.clone();
  const step = len / segs;
  for (let i = 0; i < segs; i++) {
    d.addScaledVector(UP, tropism * 0.35).add(new Vector3((rng.float() - 0.5) * 0.25, (rng.float() - 0.5) * 0.12, (rng.float() - 0.5) * 0.25)).normalize();
    pts.push(pts[i].clone().addScaledVector(d, step));
  }
  return pts;
}

function growBranching(rng: Rng, P: GrowParams): Skeleton {
  const tips: Tip[] = [];
  const leanDir = deviate(UP, P.lean * (0.4 + rng.float() * 0.6), rng.float() * Math.PI * 2);
  // trunk: flared base, gentle S-curve to the fork
  const trunkPts = [new Vector3(0, -0.06, 0), new Vector3(0, 0.02, 0)];
  const tSegs = 4;
  const d = leanDir.clone();
  for (let i = 1; i <= tSegs; i++) {
    d.add(new Vector3((rng.float() - 0.5) * 0.12, 0, (rng.float() - 0.5) * 0.12)).normalize();
    trunkPts.push(trunkPts[trunkPts.length - 1].clone().addScaledVector(d, (P.forkH - 0.02) / tSegs));
  }
  const trunkRadii = trunkPts.map((p, i) => {
    const t = i / (trunkPts.length - 1);
    const flare = 1 + 0.75 * Math.max(0, 1 - (p.y + 0.06) / 0.12);
    return P.trunkR * (1 - 0.35 * t) * flare;
  });
  const root: Limb = { pts: trunkPts, radii: trunkRadii, depth: 0, children: [], w0: 0, w1: 0.12 };
  const fork = trunkPts[trunkPts.length - 1];
  const forkDir = d.clone();

  const grow = (parent: Limb, start: Vector3, dir: Vector3, len: number, r0: number, depth: number, chain: Limb[]): void => {
    const segs = depth <= 1 ? 3 : 2;
    const pts = bentPath(rng, start, dir, len, P.tropism * (0.6 + 0.4 * depth / P.maxDepth), segs);
    const radii = pts.map((_, i) => r0 * (1 - 0.45 * (i / segs)));
    const w0 = 0.12 + 0.22 * (depth - 1), w1 = w0 + 0.22;
    const limb: Limb = { pts, radii, depth, children: [], w0, w1 };
    parent.children.push(limb);
    const ch = [...chain, limb];
    const end = pts[pts.length - 1];
    const endDir = end.clone().sub(pts[pts.length - 2]).normalize();
    if (depth >= P.maxDepth) {
      tips.push({ pos: end.clone(), dir: endDir, depth, chain: ch });
      // a second spray part-way along the twig thickens the crown without more wood
      const mid = pts[Math.max(1, segs - 1)];
      tips.push({ pos: mid.clone(), dir: deviate(endDir, 0.6, rng.float() * 6.28), depth, chain: ch });
      return;
    }
    const n = P.childCount[0] + Math.floor(rng.float() * (P.childCount[1] - P.childCount[0] + 1));
    const az0 = rng.float() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const ang = ((P.childAngle[0] + rng.float() * (P.childAngle[1] - P.childAngle[0])) * Math.PI) / 180;
      const az = az0 + (i / n) * Math.PI * 2 + (rng.float() - 0.5) * 0.8;
      grow(limb, end, deviate(endDir, ang, az), len * P.lenRatio * (0.85 + rng.float() * 0.3), radii[radii.length - 1] * P.radiusRatio, depth + 1, ch);
    }
    if (rng.float() < P.lateral) {
      const at = pts[1];
      const ang = ((P.childAngle[1] + 10) * Math.PI) / 180;
      grow(limb, at, deviate(dir, ang, rng.float() * 6.28), len * P.lenRatio * 0.7, radii[1] * P.radiusRatio * 0.8, depth + 1, ch);
    }
  };

  const nl = P.limbs[0] + Math.floor(rng.float() * (P.limbs[1] - P.limbs[0] + 1));
  const az0 = rng.float() * Math.PI * 2;
  for (let i = 0; i < nl; i++) {
    const ang = ((P.limbAngle[0] + rng.float() * (P.limbAngle[1] - P.limbAngle[0])) * Math.PI) / 180;
    const az = az0 + (i / nl) * Math.PI * 2 + (rng.float() - 0.5) * 0.7;
    const start = fork.clone().addScaledVector(forkDir, -rng.float() * 0.05);
    grow(root, start, deviate(forkDir, ang, az), P.limbLen * (0.8 + rng.float() * 0.4), trunkRadii[trunkRadii.length - 1] * 0.7, 1, []);
  }
  if (rng.float() < P.leader) grow(root, fork, deviate(forkDir, 0.12, rng.float() * 6.28), P.limbLen * 0.9, trunkRadii[trunkRadii.length - 1] * 0.75, 1, []);
  const crown = new Vector3();
  for (const t of tips) crown.add(t.pos);
  crown.multiplyScalar(1 / Math.max(1, tips.length));
  let crownR = 0;
  for (const t of tips) crownR = Math.max(crownR, t.pos.distanceTo(crown));
  return { root, tips, crown, crownR: Math.max(crownR, 0.05) };
}

// ───────────────────────────── mesh parts ─────────────────────────────

/**
 * (lane surfaces) the bark picture of the kind being built (scans.ts, pack 'bark': 0 oak, 1 pine, 2 birch, 3 smooth), and
 * the height (m) a unit tree usually stands at, which sets how often the picture goes round a stem. The layer rides in the
 * otherwise unused aLeafUv of bark: u = 8 x layer + 1 + turns round the stem (whole at the seam), v along it, same scale.
 */
let barkLayer = 0;
const BARK_OF: Partial<Record<TreeKind, number>> = { conifer: 1, birch: 2, tropical: 3, palm: 3, datepalm: 3, baobab: 3, fig: 3, cactus: 3, dead: 3, burnt: 1 };
const BARK_H = 11;

/** a tapered tube along a path, with a rotation-minimising frame (no twisting at bends) */
function tube(m: MeshBuilder, pts: Vector3[], radii: number[], sides: number, bark: RGB, w0: number, w1: number, aoBase = 0.6, ringK?: number[]): void {
  const rings: number[][] = [];
  const rm = Math.max(1e-3, radii.reduce((a, b) => a + b, 0) / radii.length);
  const turns = Math.max(1, Math.min(4, Math.round(2 * Math.PI * rm * BARK_H)));
  let along = pts[0].x * 7.3 + pts[0].z * 11.9; // (each limb starts elsewhere on the picture)
  let u = new Vector3();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const dir = (i < pts.length - 1 ? pts[i + 1].clone().sub(p) : p.clone().sub(pts[i - 1])).normalize();
    if (i === 0) perpendicular(dir, u);
    else u = u.clone().addScaledVector(dir, -u.dot(dir)).normalize();
    const v = new Vector3().crossVectors(dir, u).normalize();
    const t = i / (pts.length - 1);
    // ambient occlusion: dark low on the trunk and where the limbs leave it
    const ao = Math.min(1, aoBase + 0.4 * Math.min(1, (p.y + 0.06) * 3));
    const ring: number[] = [];
    if (i > 0) along += (p.distanceTo(pts[i - 1]) * turns) / (2 * Math.PI * rm);
    // (the seam's vertex twice: the picture's turn ends there)
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const nx = u.x * Math.cos(a) + v.x * Math.sin(a), ny = u.y * Math.cos(a) + v.y * Math.sin(a), nz = u.z * Math.cos(a) + v.z * Math.sin(a);
      // bark streaks: a little per-side variation so trunks are not flat-coloured cylinders
      const streak = (0.88 + 0.24 * ((((s % sides) * 7 + i * 3) % 5) / 4)) * (ringK ? ringK[i] : 1);
      const r = radii[i];
      ring.push(m.vert(p.x + nx * r, p.y + ny * r, p.z + nz * r, nx, ny, nz, bark[0] * ao * streak, bark[1] * ao * streak, bark[2] * ao * streak, w0 + (w1 - w0) * t, 8 * barkLayer + 1 + turns * (s / sides), along));
    }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let s = 0; s < sides; s++) {
      const a = rings[i][s], b = rings[i][s + 1], c = rings[i + 1][s], d = rings[i + 1][s + 1];
      m.tri(a, b, d); m.tri(a, d, c);
    }
  }
}

/**
 * One foliage card: a spray from the atlas attached at `base`, pointing along `along`, `width` × `len`, rotated
 * `roll` around its axis. Normals are bent from the crown centre for soft volume.
 */
function card(m: MeshBuilder, tile: number, base: Vector3, along: Vector3, roll: number, width: number, len: number, crown: Vector3, crownR: number, bright: number, wind: number, hue = 0): void {
  const a = along.clone().normalize();
  const p = perpendicular(a, new Vector3());
  const q = new Vector3().crossVectors(a, p).normalize();
  const side = p.multiplyScalar(Math.cos(roll)).addScaledVector(q, Math.sin(roll));
  const faceN = new Vector3().crossVectors(side, a).normalize();
  const corner = (su: number, sv: number): number => {
    const x = base.x + side.x * su * width * 0.5 + a.x * sv * len;
    const y = base.y + side.y * su * width * 0.5 + a.y * sv * len;
    const z = base.z + side.z * su * width * 0.5 + a.z * sv * len;
    const rx = x - crown.x, ry = y - crown.y + crownR * 0.25, rz = z - crown.z;
    const rl = Math.hypot(rx, ry, rz) || 1;
    // radial with a bit of the card's own facing (both faces get the same outward normal in the shader)
    const sgn = faceN.x * rx + faceN.y * ry + faceN.z * rz >= 0 ? 1 : -1;
    const nx = (rx / rl) * 0.7 + faceN.x * sgn * 0.3, ny = (ry / rl) * 0.7 + faceN.y * sgn * 0.3, nz = (rz / rl) * 0.7 + faceN.z * sgn * 0.3;
    const depthIn = Math.min(1, rl / crownR);
    const ao = (0.5 + 0.5 * depthIn) * bright;
    const [u, v] = atlasUV(tile, (su + 1) * 0.5, sv);
    return m.vert(x, y, z, nx, ny, nz, ao * (1 + hue), ao, ao * (1 - hue), wind + 0.25 * sv, u, v, 1);
  };
  const v0 = corner(-1, 0), v1 = corner(1, 0), v2 = corner(1, 1), v3 = corner(-1, 1);
  m.tri(v0, v1, v2); m.tri(v0, v2, v3);
}

/** a cluster of `n` crossed sprays at a twig tip */
function cluster(m: MeshBuilder, rng: Rng, tile: number, at: Vector3, dir: Vector3, n: number, size: number, crown: Vector3, crownR: number, wind: number, outward = 0.55, flat = 0, from?: (k: number) => Vector3): void {
  const out = at.clone().sub(crown);
  out.y *= 0.6;
  out.normalize();
  const bright = 0.85 + rng.float() * 0.3;
  const hue = (rng.float() - 0.5) * 0.1;
  for (let k = 0; k < n; k++) {
    // sprays point outward along the twig, fanned around it, drooping a little; `flat` lays them toward horizontal
    let along = dir.clone().multiplyScalar(1 - outward).addScaledVector(out, outward);
    along = deviate(along.normalize(), 0.35 + rng.float() * 0.45, (k / n) * Math.PI * 2 + rng.float());
    // leaves turn to the light: sprays may droop a little but never hang straight down
    along.y = Math.max(along.y, -0.25);
    along.y = along.y * (1 - flat) - 0.12 * flat;
    // (a willow's shoots bow over and hang, at the top of the crown too)
    if (tile === LEAF_TILE.willow) along.y = -0.7 - 1.3 * rng.float();
    along.normalize();
    const roll = (k / n) * Math.PI + rng.float() * 0.6 + (flat > 0 ? Math.PI / 2 : 0);
    const s = size * (0.75 + rng.float() * 0.5);
    const base = (from ? from(k) : at.clone()).addScaledVector(along, -s * 0.12);
    card(m, tile, base, along, roll, s * 0.85, s, crown, crownR, bright, wind, hue);
  }
}

// ───────────────────────────── forms ─────────────────────────────

interface BroadSpec {
  grow: GrowParams;
  bark: RGB;
  tile: number;
  size: [number, number, number];   // spray size per LOD (relative, before normalisation)
  per: [number, number, number];    // sprays per cluster per LOD
  flat: number;
  leafless?: boolean;
  /** multiplies the foliage's vertex colour (the olive's silvery grey-green: the species tint alone is clamped near
   *  the atlas green) */
  leafMul?: RGB;
}

function broadSpec(kind: TreeKind): BroadSpec {
  switch (kind) {
    case 'birch':
      return {
        grow: { forkH: 0.42, trunkR: 0.018, limbs: [3, 4], limbAngle: [16, 30], limbLen: 0.36, childCount: [2, 3], childAngle: [22, 40], lenRatio: 0.66, radiusRatio: 0.6, tropism: 0.5, maxDepth: 3, lateral: 0.6, lean: 0.07, leader: 0.9 },
        bark: [0.62, 0.6, 0.56], tile: LEAF_TILE.smallSpray, size: [0.104, 0.23, 0.33], per: [7, 4, 4], flat: 0,
      };
    case 'tropical':
      return {
        grow: { forkH: 0.58, trunkR: 0.022, limbs: [3, 5], limbAngle: [48, 66], limbLen: 0.34, childCount: [2, 3], childAngle: [25, 45], lenRatio: 0.7, radiusRatio: 0.62, tropism: 0.18, maxDepth: 3, lateral: 0.5, lean: 0.06, leader: 0.1 },
        bark: [0.13, 0.11, 0.085], tile: LEAF_TILE.smallSpray, size: [0.115, 0.26, 0.36], per: [7, 4, 4], flat: 0.65,
      };
    case 'burnt':
      return {
        grow: { forkH: 0.42, trunkR: 0.03, limbs: [2, 4], limbAngle: [22, 42], limbLen: 0.3, childCount: [1, 2], childAngle: [20, 40], lenRatio: 0.6, radiusRatio: 0.6, tropism: 0.2, maxDepth: 2, lateral: 0.3, lean: 0.1, leader: 0.6 },
        bark: [0.022, 0.02, 0.019], tile: LEAF_TILE.spray, size: [0, 0, 0], per: [0, 0, 0], flat: 0, leafless: true,
      };
    case 'mangrove':
      return {
        grow: { forkH: 0.42, trunkR: 0.022, limbs: [4, 5], limbAngle: [40, 62], limbLen: 0.34, childCount: [2, 3], childAngle: [25, 45], lenRatio: 0.66, radiusRatio: 0.6, tropism: 0.25, maxDepth: 3, lateral: 0.5, lean: 0.05, leader: 0.3 },
        bark: [0.11, 0.1, 0.085], tile: LEAF_TILE.spray, size: [0.115, 0.25, 0.345], per: [7, 4, 4], flat: 0.2,
      };
    case 'willow':
      return {
        grow: { forkH: 0.3, trunkR: 0.032, limbs: [4, 5], limbAngle: [30, 52], limbLen: 0.42, childCount: [2, 3], childAngle: [20, 40], lenRatio: 0.7, radiusRatio: 0.58, tropism: 0.35, maxDepth: 2, lateral: 0.4, lean: 0.1, leader: 0.3 },
        bark: [0.1, 0.085, 0.065], tile: LEAF_TILE.smallSpray, size: [0.098, 0.142, 0.235], per: [4, 2, 2], flat: 0.35,
      };
    case 'dead':
      return {
        grow: { forkH: 0.38, trunkR: 0.026, limbs: [3, 4], limbAngle: [25, 45], limbLen: 0.38, childCount: [2, 3], childAngle: [25, 45], lenRatio: 0.66, radiusRatio: 0.6, tropism: 0.15, maxDepth: 3, lateral: 0.5, lean: 0.12, leader: 0.4 },
        bark: [0.1, 0.095, 0.088], tile: LEAF_TILE.spray, size: [0, 0, 0], per: [0, 0, 0], flat: 0, leafless: true,
      };
    case 'apple':
      // a short trunk, wide low limbs and a rounded, fairly dense crown of small leaves (an orchard tree)
      return {
        grow: { forkH: 0.26, trunkR: 0.032, limbs: [3, 5], limbAngle: [38, 60], limbLen: 0.42, childCount: [2, 3], childAngle: [25, 45], lenRatio: 0.66, radiusRatio: 0.58, tropism: 0.12, maxDepth: 3, lateral: 0.6, lean: 0.1, leader: 0.15 },
        bark: [0.1, 0.08, 0.065], tile: LEAF_TILE.smallSpray, size: [0.12, 0.25, 0.34], per: [10, 6, 5], flat: 0.25,
      };
    case 'olive':
      // a squat, gnarled, leaning trunk (skeletonFor twists it), an open grey-green crown of narrow leaves
      return {
        grow: { forkH: 0.22, trunkR: 0.05, limbs: [3, 4], limbAngle: [28, 52], limbLen: 0.45, childCount: [2, 3], childAngle: [30, 55], lenRatio: 0.62, radiusRatio: 0.55, tropism: 0.05, maxDepth: 3, lateral: 0.6, lean: 0.25, leader: 0.2 },
        bark: [0.13, 0.12, 0.1], tile: LEAF_TILE.smallSpray, size: [0.095, 0.21, 0.31], per: [7, 5, 4], flat: 0.1, leafMul: [1.3, 0.92, 2.1],
      };
    case 'fig':
      // low, many-limbed and spreading wider than tall, smooth pale grey bark, big leaves held flat
      return {
        grow: { forkH: 0.16, trunkR: 0.04, limbs: [4, 5], limbAngle: [46, 70], limbLen: 0.45, childCount: [2, 3], childAngle: [28, 50], lenRatio: 0.66, radiusRatio: 0.6, tropism: 0.1, maxDepth: 3, lateral: 0.5, lean: 0.08, leader: 0.1 },
        bark: [0.19, 0.18, 0.165], tile: LEAF_TILE.spray, size: [0.15, 0.3, 0.4], per: [6, 4, 4], flat: 0.45,
      };
    default: // broadleaf: oak / beech / kapok / willow / baobab / mangrove
      return {
        grow: { forkH: 0.3, trunkR: 0.03, limbs: [4, 5], limbAngle: [24, 46], limbLen: 0.33, childCount: [2, 3], childAngle: [26, 50], lenRatio: 0.66, radiusRatio: 0.6, tropism: 0.3, maxDepth: 3, lateral: 0.45, lean: 0.06, leader: 1 },
        bark: [0.085, 0.068, 0.05], tile: LEAF_TILE.spray, size: [0.15, 0.265, 0.355], per: [3, 3, 3], flat: 0,
      };
  }
}

const skeletons = new Map<string, Skeleton>();
/** which of the grown skeletons stand for the variants: picked by eye, full and even crowns (a few came out with one long bare limb) */
const WELL_GROWN: Partial<Record<TreeKind, number[]>> = { broadleaf: [20, 11, 10], birch: [20, 7, 10], apple: [0, 8, 10] };

// ───────────────────────────── special forms ─────────────────────────────

/**
 * baobab: a stout, gently swollen trunk carrying a broad crown of long, forking limbs (spread ≥ 0.6 × the trunk's
 * height) that end in dense twigs: leafless in the dry season it reads as a twiggy mass, not a pale bowling pin
 */
function baobab(lod: number, variant: number): BufferGeometry {
  const rng = new Rng(3300 + variant * 11);
  const m = new MeshBuilder();
  // grey-brown bark (a pale #9a8270 read near-white in the savanna sun)
  const bark: RGB = [0.13, 0.105, 0.085];
  const pts: Vector3[] = [], radii: number[] = [];
  const rings = [10, 7, 4][lod];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    pts.push(new Vector3((rng.float() - 0.5) * 0.01, -0.05 + t * 0.6, (rng.float() - 0.5) * 0.01));
    // a massive, nearly cylindrical bole flaring at the foot, barely swelling (a swollen bottle read as a bowling pin)
    radii.push(0.115 + 0.045 * Math.pow(1 - t, 4) + 0.012 * Math.sin(Math.PI * t) - 0.03 * t * t);
  }
  tube(m, pts, radii, [12, 8, 5][lod], bark, 0, 0.1, 0.55);
  const top = pts[pts.length - 1];
  const n = 6 + Math.floor(rng.float() * 3);
  const tips: { p: Vector3; d: Vector3 }[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.float() * 0.5;
    const dir = new Vector3(Math.cos(a) * 0.9, 0.45 + rng.float() * 0.35, Math.sin(a) * 0.9).normalize();
    const L = 0.3 + rng.float() * 0.14;
    const start = top.clone().add(new Vector3(Math.cos(a) * 0.04, -0.04, Math.sin(a) * 0.04));
    const lp = bentPath(rng, start, dir, L, 0.3, lod === 0 ? 4 : lod === 1 ? 3 : 2);
    tube(m, lp, lp.map((_, k) => 0.05 * (1 - 0.55 * k / (lp.length - 1))), [6, 4, 3][lod], bark, 0.1, 0.4, 0.75);
    const end = lp[lp.length - 1];
    const ed = end.clone().sub(lp[lp.length - 2]).normalize();
    // each limb forks into two or three, and those into twigs
    const forks = lod === 2 ? 2 : 2 + (rng.float() < 0.4 ? 1 : 0);
    for (let f = 0; f < forks; f++) {
      const fd = deviate(ed, 0.5 + rng.float() * 0.3, (f / forks) * 6.28 + rng.float());
      fd.y = Math.max(fd.y, 0.15);
      fd.normalize();
      const fp = bentPath(rng, end, fd, 0.14 + rng.float() * 0.08, 0.35, lod === 0 ? 3 : 2);
      tube(m, fp, fp.map((_, k) => 0.022 * (1 - 0.6 * k / (fp.length - 1))), [4, 3, 3][lod], bark, 0.4, 0.6, 0.8);
      const fe = fp[fp.length - 1];
      const fed = fe.clone().sub(fp[fp.length - 2]).normalize();
      tips.push({ p: fe, d: fed });
      if (lod <= 1) for (let t = 0; t < (lod === 0 ? 3 : 2); t++) {
        const td = deviate(fed, 0.7, rng.float() * 6.28);
        const tp = bentPath(rng, fe, td, 0.06 + rng.float() * 0.04, 0.4, 2);
        tube(m, tp, [0.008, 0.005, 0.003], 3, bark, 0.6, 0.75, 0.85);
        tips.push({ p: tp[2], d: td });
      }
    }
  }
  const crown = top.clone().add(new Vector3(0, 0.16, 0));
  // (the far LOD keeps the crown's mass: fewer, larger sprays on every fork)
  for (const t of tips) cluster(m, rng, LEAF_TILE.smallSpray, t.p, t.d, [3, 2, 3][lod], [0.11, 0.15, 0.24][lod], crown, 0.4, 0.6, 0.5, 0.4);
  m.normalize();
  return m.build();
}

/** prop roots arching out of a mangrove's trunk into the mud / water */
function propRoots(m: MeshBuilder, rng: Rng, lod: number, bark: RGB): void {
  const n = [10, 6, 4][lod];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.float() * 0.4;
    const h0 = 0.12 + rng.float() * 0.18;
    const reach = 0.18 + rng.float() * 0.16;
    const pts: Vector3[] = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const r = 0.02 + reach * t;
      const y = h0 * (1 - t * t) + 0.04 * Math.sin(Math.PI * t) - 0.05 * t;
      pts.push(new Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    tube(m, pts, pts.map((_, k) => 0.012 * (1 - 0.4 * k / 4)), [5, 4, 3][lod], bark, 0, 0.05, 0.7);
  }
}

/**
 * Where a twig's sprays sit: the first two at its tip, the others some of the way to a neighbouring twig, so that the sprays of one crown close up
 * into one mass of leaves (all at the tips, they were separate balls and tufts on bare boughs).
 */
function between(sk: Skeleton, t: Tip, rng: Rng): (k: number) => Vector3 {
  const near = sk.tips.filter((o) => o !== t).sort((a, b) => a.pos.distanceToSquared(t.pos) - b.pos.distanceToSquared(t.pos)).slice(0, 5)
    .filter((o) => o.pos.distanceTo(t.pos) < sk.crownR * 0.75);
  return (k) => {
    const p = t.pos.clone();
    if (k >= 2 && near.length) p.lerp(near[Math.floor(rng.float() * near.length)].pos, 0.15 + rng.float() * 0.45);
    return p;
  };
}

/** willow curtains: boughs of small leaves bowing out of the crown and hanging from it, side by side all round, to a ragged hem */
function willowCurtains(m: MeshBuilder, rng: Rng, sk: Skeleton, lod: number): void {
  const strips = [4, 4, 1][lod], segs = [2, 1, 1][lod], w = [0.05, 0.066, 0.12][lod];
  for (const t of sk.tips) {
    const at = between(sk, t, rng);
    for (let k = 0; k < strips; k++) {
      const top = at(k + 1);
      // away from the trunk, and a little to either side
      const a = Math.atan2(top.z, top.x) + (rng.float() - 0.5) * 1.5;
      const out = new Vector3(Math.cos(a), 0, Math.sin(a));
      const len = Math.min(top.y - 0.06 - rng.float() * 0.1, 0.24 + rng.float() * 0.22);
      if (len < 0.05) continue;
      const bright = 0.85 + rng.float() * 0.3, hue = (rng.float() - 0.5) * 0.1;
      let prev = top;
      for (let sgi = 1; sgi <= segs; sgi++) {
        const f = sgi / segs, next = top.clone().addScaledVector(out, 0.085 * Math.sqrt(f));
        next.y -= len * Math.pow(f, 1.25);
        const along = next.clone().sub(prev), l = along.length();
        // (each bough lies over the next below it, turned its own way)
        card(m, LEAF_TILE.willow, prev, along.normalize(), rng.float() * Math.PI, w * (1 - 0.15 * (sgi - 1)), l * 1.35, sk.crown, sk.crownR, bright, 0.55 + 0.3 * f, hue);
        prev = next;
      }
    }
  }
}

function cactus(lod: number, variant: number): BufferGeometry {
  const rng = new Rng(5100 + variant * 19);
  const m = new MeshBuilder();
  const green: RGB = [0.11, 0.17, 0.08];
  const ribs = [14, 10, 6][lod];
  const column = (base: Vector3, path: Vector3[], r: number) => {
    const rows: number[][] = [];
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      const t = i / (path.length - 1);
      const rr = r * (t > 0.85 ? Math.sqrt(Math.max(0.05, 1 - (t - 0.85) / 0.15)) : 1);
      const row: number[] = [];
      for (let s = 0; s <= ribs * 2; s++) {
        const a = (s / (ribs * 2)) * Math.PI * 2;
        const rib = s % 2 === 0 ? 1 : 0.86;
        const nx = Math.cos(a), nz = Math.sin(a);
        row.push(m.vert(p.x + nx * rr * rib, p.y, p.z + nz * rr * rib, nx, 0.15, nz, green[0] * (0.85 + 0.15 * rib), green[1] * (0.85 + 0.15 * rib), green[2], 0.05 + 0.1 * p.y, 0, 0, 0.5));
      }
      rows.push(row);
    }
    for (let i = 0; i < rows.length - 1; i++) for (let s = 0; s < ribs * 2; s++) {
      const a = rows[i][s], b = rows[i][s + 1], c = rows[i + 1][s], d = rows[i + 1][s + 1];
      m.tri(a, d, b); m.tri(a, c, d);
    }
    void base;
  };
  const trunk: Vector3[] = [];
  const segs = [10, 6, 4][lod];
  for (let i = 0; i <= segs; i++) trunk.push(new Vector3(0, -0.04 + (i / segs) * 1.04, 0));
  column(trunk[0], trunk, 0.075);
  const arms = 1 + Math.floor(rng.float() * 3);
  for (let k = 0; k < arms; k++) {
    const a = (k / arms) * Math.PI * 2 + rng.float();
    const h = 0.35 + rng.float() * 0.25;
    const out = 0.1 + rng.float() * 0.06;
    const up = 0.25 + rng.float() * 0.2;
    const pts: Vector3[] = [];
    const n = [7, 5, 3][lod];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      // out, around the elbow, then up
      const e = Math.min(1, t * 2.2);
      const x = out * Math.sin(e * Math.PI / 2), y = h + out * (1 - Math.cos(e * Math.PI / 2)) * 0.6 + Math.max(0, t - 0.45) / 0.55 * up;
      pts.push(new Vector3(Math.cos(a) * x, y, Math.sin(a) * x));
    }
    column(pts[0], pts, 0.05);
  }
  m.normalize();
  return m.build();
}

/** kelp: tall wavy fronds rising from a holdfast (solid, swaying in the current) */
function kelp(lod: number, variant: number): BufferGeometry {
  const rng = new Rng(6100 + variant * 7);
  const m = new MeshBuilder();
  const col: RGB = [0.09, 0.075, 0.025];
  const n = [7, 5, 3][lod];
  for (let k = 0; k < n; k++) {
    const a = rng.float() * Math.PI * 2;
    const segs = [10, 6, 4][lod];
    const w = 0.035 + rng.float() * 0.025;
    const h = 0.75 + rng.float() * 0.25;
    let prevL = -1, prevR = -1;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = Math.cos(a) * 0.03 + Math.sin(t * 6 + k) * 0.04 * t, z = Math.sin(a) * 0.03 + Math.cos(t * 5 + k * 2) * 0.04 * t, y = t * h;
      const ww = w * (0.6 + 0.8 * Math.sin(Math.PI * Math.min(1, t * 1.1)));
      const sx = -Math.sin(a), sz = Math.cos(a);
      const L = m.vert(x - sx * ww, y, z - sz * ww, Math.cos(a), 0.2, Math.sin(a), col[0], col[1], col[2], t, 0, 0, 0.5);
      const R = m.vert(x + sx * ww, y, z + sz * ww, Math.cos(a), 0.2, Math.sin(a), col[0], col[1], col[2], t, 0, 0, 0.5);
      if (prevL >= 0) { m.tri(prevL, prevR, R); m.tri(prevL, R, L); m.tri(prevL, R, prevR); m.tri(prevL, L, R); }
      prevL = L; prevR = R;
    }
  }
  m.normalize();
  return m.build();
}

/** low shrubs: berry bushes (with berries), heather mounds (flowering), sagebrush (grey, woody), ferns, reeds */
function lowShrub(kind: TreeKind, lod: number, variant: number): BufferGeometry {
  const rng = new Rng(4400 + variant * 13 + kind.length * 101);
  const m = new MeshBuilder();
  const bark: RGB = kind === 'sage' ? [0.12, 0.11, 0.09] : [0.07, 0.055, 0.04];
  if (kind === 'fern') {
    const n = [12, 8, 5][lod];
    const crown = new Vector3(0, 0.35, 0);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.float() * 0.4;
      const out = new Vector3(Math.cos(a), 0, Math.sin(a));
      const rise = 0.75 + rng.float() * 0.35;
      const len = 0.75 + rng.float() * 0.3;
      const rows = [4, 3, 2][lod];
      const spine: Vector3[] = [];
      for (let r = 0; r <= rows; r++) { const t = r / rows; spine.push(out.clone().multiplyScalar(t * len * 0.75).add(new Vector3(0, rise * t - t * t * 0.55, 0))); }
      const side = new Vector3(-Math.sin(a), 0, Math.cos(a));
      const ids: number[] = [];
      for (let r = 0; r <= rows; r++) {
        const t = r / rows, p = spine[r];
        const wdt = 0.16 * Math.sin(Math.PI * (0.1 + 0.9 * t));
        for (const su of [-1, 0, 1]) {
          const [u, v] = atlasUV(LEAF_TILE.frond, (su + 1) / 2, t);
          ids.push(m.vert(p.x + side.x * su * wdt, p.y - Math.abs(su) * wdt * 0.3, p.z + side.z * su * wdt, out.x * 0.3, 0.9, out.z * 0.3, 0.9, 0.95, 0.85, 0.3 + 0.6 * t, u, v, 1));
        }
      }
      for (let r = 0; r < rows; r++) for (let c = 0; c < 2; c++) {
        const i0 = r * 3 + c, i1 = (r + 1) * 3 + c;
        m.tri(ids[i0], ids[i0 + 1], ids[i1 + 1]); m.tri(ids[i0], ids[i1 + 1], ids[i1]);
      }
    }
    void crown;
    m.normalize();
    return m.build();
  }
  if (kind === 'reed') {
    // a clump of tall thin blades, some carrying brown cattail heads
    const n = [26, 14, 8][lod];
    for (let i = 0; i < n; i++) {
      const a = rng.float() * Math.PI * 2, r0 = rng.float() * 0.12;
      const bx = Math.cos(a) * r0, bz = Math.sin(a) * r0;
      const lean = (rng.float() - 0.5) * 0.25, h = 0.7 + rng.float() * 0.3, w = 0.012 + rng.float() * 0.008;
      const sx = Math.cos(a + 1.57), sz = Math.sin(a + 1.57);
      let pl = -1, pr = -1;
      const rows = [4, 3, 2][lod];
      for (let k = 0; k <= rows; k++) {
        const t = k / rows;
        const x = bx + Math.cos(a) * lean * t * t, z = bz + Math.sin(a) * lean * t * t, y = h * t;
        const ww = w * (1 - 0.85 * t);
        // solid blades (no leaf texture): the colour is the albedo — green, yellowing toward the tips
        const L = m.vert(x - sx * ww, y, z - sz * ww, Math.cos(a), 0.4, Math.sin(a), 0.075 + 0.07 * t, 0.12 + 0.05 * t, 0.035 + 0.01 * t, t * t, 0, 0, 0.5);
        const R = m.vert(x + sx * ww, y, z + sz * ww, Math.cos(a), 0.4, Math.sin(a), 0.075 + 0.07 * t, 0.12 + 0.05 * t, 0.035 + 0.01 * t, t * t, 0, 0, 0.5);
        if (pl >= 0) { m.tri(pl, pr, R); m.tri(pl, R, L); }
        pl = L; pr = R;
      }
      if (i % 4 === 0 && lod < 2) {
        const tx = bx + Math.cos(a) * lean, tz = bz + Math.sin(a) * lean;
        tube(m, [new Vector3(tx, h * 0.82, tz), new Vector3(tx, h * 0.98, tz)], [0.016, 0.014], 5, [0.12, 0.07, 0.035], 0.85, 1, 1);
      }
    }
    m.normalize();
    return m.build();
  }
  // bushes: stems from the ground, a mound of sprays; heather lies low and wide; berries / flowers on top
  const low = kind === 'heather';
  const crown = new Vector3(0, low ? 0.25 : 0.45, 0);
  const crownR = low ? 0.7 : 0.55;
  const stems = [low ? 9 : 7, low ? 6 : 4, 3][lod];
  const tile = kind === 'berrybush' ? LEAF_TILE.spray : LEAF_TILE.smallSpray;
  for (let i = 0; i < stems; i++) {
    const a = (i / stems) * Math.PI * 2 + rng.float() * 0.8;
    const spread = low ? 1.4 : kind === 'sage' ? 0.7 : 0.55;
    const dir = new Vector3(Math.cos(a) * spread, 1, Math.sin(a) * spread).normalize();
    const start = new Vector3(Math.cos(a) * 0.04, -0.04, Math.sin(a) * 0.04);
    const pts = bentPath(rng, start, dir, (low ? 0.4 : 0.6) + rng.float() * 0.3, kind === 'sage' ? 0.0 : 0.1, 2);
    if (lod < 2) tube(m, pts, kind === 'sage' ? [0.02, 0.013, 0.006] : [0.012, 0.008, 0.003], 3, bark, 0, 0.5, 0.6);
    const tip = pts[pts.length - 1];
    const tdir = tip.clone().sub(pts[pts.length - 2]).normalize();
    const nC = [3, 3, 2][lod];
    cluster(m, rng, tile, tip, tdir, nC, [0.4, 0.5, 0.62][lod] * (low ? 0.8 : 1), crown, crownR, 0.3, 0.6, low ? 0.5 : 0);
    if (lod === 0) cluster(m, rng, tile, pts[1], deviate(tdir, 0.8, rng.float() * 6.28), 2, 0.32, crown, crownR, 0.2, 0.7);
    // berries (bark-shaded so the foliage tint leaves them red) / heather flowers (purple sprays)
    if (lod < 2 && kind === 'berrybush') {
      for (let b = 0; b < 6; b++) {
        const bp = tip.clone().add(new Vector3((rng.float() - 0.5) * 0.25, (rng.float() - 0.3) * 0.15, (rng.float() - 0.5) * 0.25));
        const r = 0.022;
        const ids = [
          m.vert(bp.x, bp.y + r, bp.z, 0, 1, 0, 0.32, 0.02, 0.05, 0.5, 0, 0, 0.2), m.vert(bp.x + r, bp.y, bp.z, 1, 0, 0, 0.32, 0.02, 0.05, 0.5, 0, 0, 0.2),
          m.vert(bp.x, bp.y, bp.z + r, 0, 0, 1, 0.32, 0.02, 0.05, 0.5, 0, 0, 0.2), m.vert(bp.x - r, bp.y, bp.z, -1, 0, 0, 0.32, 0.02, 0.05, 0.5, 0, 0, 0.2),
          m.vert(bp.x, bp.y, bp.z - r, 0, 0, -1, 0.32, 0.02, 0.05, 0.5, 0, 0, 0.2), m.vert(bp.x, bp.y - r, bp.z, 0, -1, 0, 0.32, 0.02, 0.05, 0.5, 0, 0, 0.2),
        ];
        for (const [x, y, z] of [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1], [5, 2, 1], [5, 3, 2], [5, 4, 3], [5, 1, 4]]) m.tri(ids[x], ids[y], ids[z]);
      }
    }
    if (lod < 2 && kind === 'heather') {
      const ids0 = m.pos.length / 3;
      cluster(m, rng, LEAF_TILE.smallSpray, tip.clone().add(new Vector3(0, 0.05, 0)), tdir, 2, 0.3, crown, crownR, 0.3, 0.5, 0.6);
      // tint the flower sprays purple (the shader multiplies by the species tint, which is near-neutral for heather)
      for (let v = ids0; v < m.pos.length / 3; v++) { m.col[v * 3] *= 1.7; m.col[v * 3 + 1] *= 0.55; m.col[v * 3 + 2] *= 1.9; }
    }
  }
  m.normalize();
  if (low) {
    // heather and tundra creepers are wider than tall: squash to half height (unit-height convention is restored by
    // the instance scale, which uses the species height)
    for (let i = 0; i < m.pos.length; i += 3) { m.pos[i] *= 1.7; m.pos[i + 2] *= 1.7; }
  }
  return m.build();
}
function skeletonFor(kind: TreeKind, variant: number): Skeleton {
  const key = `${kind}|${variant}`;
  let s = skeletons.get(key);
  if (!s) {
    s = growBranching(new Rng(5000 + (WELL_GROWN[kind]?.[variant] ?? variant) * 31 + kind.length * 977), broadSpec(kind).grow);
    if (kind === 'olive') gnarl(s, new Rng(5300 + variant * 17));
    skeletons.set(key, s);
  }
  return s;
}

/**
 * broadleaf-type trees from one skeleton per variant:
 *   LOD0 — every limb down to the twigs (depth 3), a cluster of sprays at each twig
 *   LOD1 — limbs to depth 2; each depth-2 branch carries one larger cluster over the centroid of its twigs
 *   LOD2 — trunk + main limbs (3-sided); each limb carries a few big sprays over its whole sub-crown
 */
/** an old olive's trunk: twisted off its axis, swollen in knots, flaring wide into the ground */
function gnarl(sk: Skeleton, rng: Rng): void {
  const t = sk.root;
  const ph = rng.float() * 6.28;
  for (let i = 2; i < t.pts.length; i++) {
    const k = i / (t.pts.length - 1);
    t.pts[i].x += Math.sin(ph + k * 5.5) * 0.035 * k;
    t.pts[i].z += Math.cos(ph * 1.3 + k * 4.2) * 0.03 * k;
    t.radii[i] *= 0.9 + 0.45 * rng.float();
  }
  t.radii[0] *= 1.7;
  t.radii[1] *= 1.35;
  // the first limbs leave the knotted trunk thick
  for (const c of t.children) c.radii[0] = Math.max(c.radii[0], t.radii[t.radii.length - 1] * 0.8);
}

/** fruit per kind: colour (albedo), radius as a fraction of the tree's height, fruit per twig, how far below it hangs */
const FRUIT: Partial<Record<TreeKind, { col: RGB; blush?: RGB; r: number; per: number; hang: number; long?: number }>> = {
  apple: { col: [0.5, 0.06, 0.03], blush: [0.42, 0.36, 0.06], r: 0.0082, per: 4, hang: 0.012 },
  olive: { col: [0.07, 0.045, 0.06], blush: [0.2, 0.22, 0.07], r: 0.0032, per: 6, hang: 0.008, long: 1.35 },
  fig: { col: [0.2, 0.09, 0.15], blush: [0.25, 0.3, 0.1], r: 0.005, per: 3, hang: 0.006, long: 1.2 },
};

/** a small fruit: a faceted ball (6 or 12 verts), slightly elongated downward for olives and figs */
function fruitBall(m: MeshBuilder, c: Vector3, r: number, col: RGB, lod: number, long = 1): void {
  const ids: number[] = [];
  const top = m.vert(c.x, c.y + r, c.z, 0, 1, 0, col[0] * 0.8, col[1] * 0.8, col[2] * 0.8, 0.6, 0, 0, FRUIT_CARD);
  const n = lod === 0 ? 5 : 4;
  const rings = lod === 0 ? [0.35, -0.45] : [0];
  for (const ry of rings) {
    const rr = Math.sqrt(1 - ry * ry);
    for (let s = 0; s < n; s++) {
      const a = (s / n) * Math.PI * 2 + ry;
      const nx = Math.cos(a) * rr, nz = Math.sin(a) * rr;
      ids.push(m.vert(c.x + nx * r, c.y + ry * r * long, c.z + nz * r, nx, ry, nz, col[0], col[1], col[2], 0.6, 0, 0, FRUIT_CARD));
    }
  }
  const bot = m.vert(c.x, c.y - r * long, c.z, 0, -1, 0, col[0] * 0.7, col[1] * 0.7, col[2] * 0.7, 0.6, 0, 0, FRUIT_CARD);
  const R = rings.length;
  for (let s = 0; s < n; s++) {
    const s1 = (s + 1) % n;
    m.tri(top, ids[s1], ids[s]);
    for (let k = 0; k < R - 1; k++) {
      const a = ids[k * n + s], b = ids[k * n + s1], cc = ids[(k + 1) * n + s], d = ids[(k + 1) * n + s1];
      m.tri(a, b, d); m.tri(a, d, cc);
    }
    m.tri(bot, ids[(R - 1) * n + s], ids[(R - 1) * n + s1]);
  }
}

/** fruit hanging at the twig tips, just outside the sprays (LOD 0 all twigs, LOD 1 fewer, bigger: still a speckle) */
function hangFruit(m: MeshBuilder, rng: Rng, kind: TreeKind, sk: Skeleton, lod: number): void {
  const f = FRUIT[kind];
  if (!f || lod > 1) return;
  let top = 0;
  for (let i = 1; i < m.pos.length; i += 3) top = Math.max(top, m.pos[i]);
  const r = f.r * top * (lod === 1 ? 1.7 : 1);
  for (let ti = 0; ti < sk.tips.length; ti++) {
    if (lod === 1 && ti % 2) continue;
    const t = sk.tips[ti];
    const n = lod === 1 ? Math.max(1, Math.round(f.per / 2)) : f.per;
    for (let k = 0; k < n; k++) {
      // around the twig's outer end, out toward the crown's surface where it can be seen
      const out = t.pos.clone().sub(sk.crown).setY(0).normalize();
      const p = t.pos.clone().addScaledVector(t.dir, 0.02 + rng.float() * 0.03).addScaledVector(out, 0.015 + rng.float() * 0.02)
        .add(new Vector3((rng.float() - 0.5) * 0.06, -f.hang - rng.float() * 0.03, (rng.float() - 0.5) * 0.06));
      const b = f.blush && rng.float() < 0.35 ? f.blush : f.col;
      const j = 0.85 + rng.float() * 0.3;
      fruitBall(m, p, r * (0.85 + rng.float() * 0.3), [b[0] * j, b[1] * j, b[2] * j], lod, f.long ?? 1);
    }
  }
}

function broadleafTree(kind: TreeKind, lod: number, variant: number): BufferGeometry {
  const spec = broadSpec(kind);
  const sk = skeletonFor(kind, variant);
  const rng = new Rng(9000 + variant * 13 + lod * 101 + kind.length);
  const m = new MeshBuilder();
  const sides = [7, 5, 3][lod];
  // bare trees are all wood: they keep their twigs one level longer (the silhouette IS the branches)
  const maxWood = spec.leafless ? [3, 3, 2][lod] : [3, 2, 1][lod];
  const walk = (l: Limb): void => {
    if (l.depth > maxWood) return;
    const s = l.depth === 0 ? sides + (lod === 0 ? 2 : 0) : Math.max(3, sides - l.depth);
    tube(m, l.pts, l.radii, s, spec.bark, l.w0, l.w1, l.depth === 0 ? 0.55 : 0.75);
    for (const c of l.children) walk(c);
  };
  walk(sk.root);
  if (kind === 'mangrove') propRoots(m, rng, lod, spec.bark);
  if (kind === 'willow') willowCurtains(m, rng, sk, lod);
  if (!spec.leafless) {
    // (the cards of the middle and far meshes are 3-5 m of crown: a picture of their own, or their leaves are as long as an arm)
    const tile = kind === 'willow' ? LEAF_TILE.willow : lod > 0 ? LEAF_TILE.far : spec.tile;
    const size = spec.size[lod];
    const per = spec.per[lod];
    if (lod === 0) {
      for (const t of sk.tips) cluster(m, rng, tile, t.pos, t.dir, per, size, sk.crown, sk.crownR, 0.55, 0.55, spec.flat, between(sk, t, rng));
    } else {
      // regroup the twig tips by their ancestor at the LOD's deepest drawn level (same crown envelope)
      const groups = new Map<Limb, Tip[]>();
      for (const t of sk.tips) {
        const owner = t.chain[Math.min(t.chain.length - 1, lod === 1 ? 1 : 0)];
        let gl = groups.get(owner);
        if (!gl) { gl = []; groups.set(owner, gl); }
        gl.push(t);
      }
      for (const [, list] of groups) {
        const c = new Vector3(), d = new Vector3();
        for (const t of list) { c.add(t.pos); d.add(t.dir); }
        c.multiplyScalar(1 / list.length);
        d.normalize();
        let spread = 0;
        for (const t of list) spread = Math.max(spread, t.pos.distanceTo(c));
        // the cluster covers the region its twigs spanned: a few sprays spread over it
        // (the far LOD keeps the crown's mass: more, bigger sprays — a few sparse sprays read as sprigs in the sky)
        const few = kind === 'broadleaf' ? 1 : 0; // (it has a limb more than the others)
        const n = lod === 1 ? Math.min(6, 2 - few + Math.ceil(list.length / 2)) : Math.min(10, 5 - few + Math.ceil(list.length / 3));
        for (let k = 0; k < n; k++) {
          const t = list[Math.floor(rng.float() * list.length)];
          const at = c.clone().lerp(t.pos, 0.55 + rng.float() * 0.4);
          cluster(m, rng, tile, at, t.dir.clone().lerp(d, 0.5).normalize(), Math.max(1, per - 1), size * (0.8 + spread * 1.2), sk.crown, sk.crownR, 0.55, 0.6, spec.flat);
        }
      }
      if (lod === 2) {
        // a dense core of large sprays filling the crown's middle (the silhouette's mass, not a ring of tufts)
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + rng.float();
          const at = sk.crown.clone().add(new Vector3(Math.cos(a) * sk.crownR * 0.3, (rng.float() - 0.3) * sk.crownR * 0.4, Math.sin(a) * sk.crownR * 0.3));
          cluster(m, rng, tile, at, new Vector3(Math.cos(a), 0.4, Math.sin(a)).normalize(), 2, sk.crownR * 0.75, sk.crown, sk.crownR, 0.5, 0.5, spec.flat);
        }
      }
    }
    // (the far picture has the small spray's mean colour: a kind whose near picture is the darker large one keeps its own)
    const big = lod > 0 && spec.tile === LEAF_TILE.spray;
    if (spec.leafMul || big) {
      const k = (spec.leafMul ?? [1, 1, 1]).map((x, i) => x * (big ? [0.624, 0.815, 0.7][i] : 1));
      for (let v = 0; v < m.card.length; v++) if (m.card[v] >= 0.5) { m.col[v * 3] *= k[0]; m.col[v * 3 + 1] *= k[1]; m.col[v * 3 + 2] *= k[2]; }
    }
    hangFruit(m, rng, kind, sk, lod);
  }
  m.normalize();
  return m.build();
}

function conifer(lod: number, variant: number): BufferGeometry {
  const rng = new Rng(1000 + variant * 7);
  const m = new MeshBuilder();
  const bark: RGB = [0.075, 0.052, 0.038];
  const lean = deviate(UP, 0.035 * rng.float(), rng.float() * 6.28);
  const top = lean.clone().multiplyScalar(1.0);
  // trunk
  const trunkPts: Vector3[] = [];
  for (let i = 0; i <= 5; i++) trunkPts.push(new Vector3(0, -0.06, 0).addScaledVector(lean, (i / 5) * 1.04));
  const trunkR = 0.02 + rng.float() * 0.006;
  tube(m, trunkPts, trunkPts.map((p, i) => trunkR * (1 - 0.9 * (i / 5)) * (i === 0 ? 1.5 : 1)), [7, 5, 4][lod], bark, 0, 0.5, 0.55);
  const narrow = 0.17 + 0.07 * rng.float();     // crown radius at the base of the crown (spruce narrow, pine wider)
  const base = 0.13 + rng.float() * 0.1;
  const spacing = [0.048, 0.075, 0.105][lod] * (0.9 + rng.float() * 0.2);
  const perWhorl = [6, 5, 5][lod];
  const leafCol = 0.8 + rng.float() * 0.25;
  const crown = top.clone().multiplyScalar(0.55);
  const crownR = narrow;
  // dark inner core: the dense shaded interior of the cone, so it never looks hollow between the sprays
  {
    const sides = [7, 6, 4][lod];
    const ring = (y: number, r: number, c: number, w: number) => {
      const ids: number[] = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const p = lean.clone().multiplyScalar(y);
        // aCard 0.5: solid foliage (tinted and lit like leaves, never alpha-tested)
        ids.push(m.vert(p.x + ca * r, p.y, p.z + sa * r, ca, 0.45, sa, 0.05 * c, 0.11 * c, 0.035 * c, w, 0, 0, 0.5));
      }
      return ids;
    };
    const coreK = [1, 0.85, 0.7][lod];
    const r0 = ring(base + 0.03, narrow * 0.3 * coreK, 0.75, 0.3), r1 = ring(0.55, narrow * 0.19 * coreK, 0.95, 0.5);
    const apex = m.vert(top.x, top.y * 0.97, top.z, 0, 1, 0, 0.05, 0.11, 0.035, 0.8, 0, 0, 0.5);
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      m.tri(r0[s], r0[s1], r1[s1]); m.tri(r0[s], r1[s1], r1[s]);
      m.tri(r1[s], r1[s1], apex);
    }
  }
  // whorls of drooping branches carrying needle sprays
  let az = rng.float() * Math.PI * 2;
  for (let y = base; y < 0.97; y += spacing * (0.85 + rng.float() * 0.3)) {
    const t = (y - base) / (1 - base);
    const L = narrow * Math.pow(1 - t, 0.85) * (0.85 + rng.float() * 0.3) + 0.025;
    const droop = 0.2 + 0.35 * (1 - t) + rng.float() * 0.1;
    const n = Math.max(3, perWhorl - (t > 0.75 ? 2 : 0));
    az += 2.39996;
    for (let k = 0; k < n; k++) {
      const a = az + (k / n) * Math.PI * 2 + (rng.float() - 0.5) * 0.5;
      const dir = new Vector3(Math.cos(a) * Math.cos(droop), -Math.sin(droop), Math.sin(a) * Math.cos(droop)).normalize();
      const start = lean.clone().multiplyScalar(y);
      if (lod === 0 && t < 0.8) {
        const end = start.clone().addScaledVector(dir, L * 0.85);
        tube(m, [start, start.clone().lerp(end, 0.5).add(new Vector3(0, 0.01, 0)), end], [0.006 * (1 - t * 0.6), 0.004, 0.0015], 3, bark, 0.3 + t * 0.3, 0.7, 0.7);
      }
      const width = L * [1.25, 1.45, 1.7][lod];
      const len = L * [1.1, 1.15, 1.22][lod];
      const wind = 0.35 + t * 0.4;
      // the main fan lies nearly flat along the branch; a second, tilted fan gives the spray thickness
      card(m, LEAF_TILE.needles, start.clone().addScaledVector(dir, L * 0.05), dir, Math.PI / 2 + (rng.float() - 0.5) * 0.3, width, len, crown, crownR, leafCol * (0.8 + 0.3 * t), wind);
      if (lod < 2) card(m, LEAF_TILE.needles, start.clone().addScaledVector(dir, L * 0.12), deviate(dir, 0.25, 1.57), 0.5 + rng.float() * 0.5, width * 0.75, len * 0.92, crown, crownR, leafCol * 0.85, wind);
      // a hanging fan under the branch: spruce sprays droop in curtains
      if (lod === 0) card(m, LEAF_TILE.needles, start.clone().addScaledVector(dir, L * 0.2), deviate(dir, 0.55, -1.57), Math.PI / 2 + 0.4, width * 0.6, len * 0.8, crown, crownR, leafCol * 0.75, wind);
    }
  }
  // the leader: a small upright spray at the tip
  card(m, LEAF_TILE.needles, top.clone().multiplyScalar(0.93), UP, rng.float() * 3, 0.07, 0.1, crown, crownR, leafCol, 0.9);
  card(m, LEAF_TILE.needles, top.clone().multiplyScalar(0.93), UP, rng.float() * 3 + 1.57, 0.07, 0.1, crown, crownR, leafCol, 0.9);
  m.normalize();
  return m.build();
}

function palm(lod: number, variant: number): BufferGeometry {
  const rng = new Rng(7000 + variant * 5);
  const m = new MeshBuilder();
  const bark: RGB = [0.16, 0.13, 0.095];
  // a curved trunk leaning out and growing back up
  const lean = deviate(UP, 0.18 + rng.float() * 0.12, rng.float() * 6.28);
  const pts: Vector3[] = [];
  const d = lean.clone();
  pts.push(new Vector3(0, -0.06, 0));
  const segs = [8, 5, 3][lod];
  for (let i = 1; i <= segs; i++) {
    d.lerp(UP, 0.12).normalize();
    pts.push(pts[i - 1].clone().addScaledVector(d, 0.86 / segs));
  }
  // the trunk is RINGED: the scars of fallen fronds, close dark bands between paler, slightly swollen ones (near LODs
  // split each segment into rings; a smooth grey cylinder read as a lamp post from the walk eye)
  const sub = [4, 2, 1][lod];
  const rad = (t: number): number => 0.022 * (1 - 0.3 * t) * (t <= 0 ? 1.4 : 1 + 0.4 * Math.max(0, 1 - t * segs * 1.5));
  const tp: Vector3[] = [pts[0]], tr: number[] = [rad(0)], tk: number[] = [1];
  for (let i = 1; i <= segs; i++) {
    for (let k = 1; k <= sub; k++) {
      const j = tp.length;
      tp.push(pts[i - 1].clone().lerp(pts[i], k / sub));
      const scar = sub > 1 && j % 2 === 1;
      tr.push(rad((i - 1 + k / sub) / segs) * (scar ? 0.95 : 1.03));
      tk.push(scar ? 0.7 : 1.1);
    }
  }
  tube(m, tp, tr, [7, 5, 4][lod], bark, 0, 0.35, 0.6, tk);
  const crown = pts[segs].clone();
  const fronds = [11, 8, 6][lod];
  const rows = [3, 2, 1][lod];
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rng.float() * 0.4;
    const rise = 0.5 - rng.float() * 0.6;
    const out = new Vector3(Math.cos(a), 0, Math.sin(a));
    // (a coconut palm's crown spans ~0.4-0.5 of its height: 4-6 m fronds on a 12-25 m tree; at 0.42-0.52 of the height
    // the crowns spread ~0.9 H, 2-3 house widths, and a town read as a clearing in a sea of palms)
    const width = 0.15 + rng.float() * 0.04;
    const len = 0.25 + rng.float() * 0.06;
    // the frond arches: out and up, then droops — a strip of `rows` quads following the arc
    const spine: Vector3[] = [];
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const h = rise * t * 0.6 - t * t * 0.55 * len;
      spine.push(crown.clone().addScaledVector(out, t * len).add(new Vector3(0, h, 0)));
    }
    const side = new Vector3(-Math.sin(a), 0, Math.cos(a));
    // V cross-section: the leaflets hang down on both sides of the rachis, so a frond reads from the side too
    const ids: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const p = spine[r];
      const drop = width * 0.42 * Math.sin(Math.PI * (0.15 + 0.85 * t));
      for (const su of [-1, 0, 1]) {
        const x = p.x + side.x * su * width * 0.5, y = p.y - Math.abs(su) * drop, z = p.z + side.z * su * width * 0.5;
        const [u, v] = atlasUV(LEAF_TILE.frond, (su + 1) / 2, t);
        const nx = out.x * 0.3 + side.x * su * 0.5, ny = 0.85, nz = out.z * 0.3 + side.z * su * 0.5;
        ids.push(m.vert(x, y, z, nx, ny, nz, 0.95, 0.95, 0.9, 0.5 + 0.5 * t, u, v, 1));
      }
    }
    for (let r = 0; r < rows; r++) {
      const i0 = r * 3, i1 = (r + 1) * 3;
      for (let c = 0; c < 2; c++) {
        m.tri(ids[i0 + c], ids[i0 + c + 1], ids[i1 + c + 1]);
        m.tri(ids[i0 + c], ids[i1 + c + 1], ids[i1 + c]);
      }
    }
  }
  m.normalize();
  return m.build();
}

/**
 * Date palm (Phoenix dactylifera): a straight, thick trunk knobbled with the stubs of old leaf bases, a dense crown of
 * stiff, ascending feather fronds in tiers (the lowest arching down), a skirt of dry brown fronds hanging under it,
 * and — in season — heavy amber bunches of dates on long stalks below the crown (FRUIT_CARD).
 */
function datePalm(lod: number, variant: number): BufferGeometry {
  const rng = new Rng(7700 + variant * 11);
  const m = new MeshBuilder();
  const bark: RGB = [0.2, 0.15, 0.1];
  const lean = deviate(UP, 0.02 + rng.float() * 0.05, rng.float() * 6.28);
  const segs = [16, 8, 4][lod];
  const pts: Vector3[] = [new Vector3(0, -0.05, 0)];
  for (let i = 1; i <= segs; i++) pts.push(pts[i - 1].clone().addScaledVector(lean, 0.8 / segs));
  // leaf-base stubs: the radius steps out and in every segment (LOD 0: the stubs read as a cross-hatched trunk)
  const radii = pts.map((_, i) => 0.019 * (1 - 0.18 * (i / segs)) * (i === 0 ? 1.5 : 1) * (lod === 0 && i > 0 && i % 2 ? 1.14 : 1));
  tube(m, pts, radii, [8, 6, 4][lod], bark, 0, 0.25, 0.6);
  const crown = pts[segs].clone();
  // a short cone of frond bases capping the trunk
  tube(m, [crown.clone().addScaledVector(lean, -0.03), crown.clone().addScaledVector(lean, 0.025)], [0.026, 0.012], [7, 5, 4][lod], [0.26, 0.2, 0.12], 0.25, 0.3, 0.7);
  const frond = (a: number, rise: number, len: number, width: number, rows: number, dry: boolean): void => {
    const out = new Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new Vector3(-Math.sin(a), 0, Math.cos(a));
    const ids: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      // stiff: nearly straight along its rise, bending down only toward the tip
      const hor = Math.cos(rise) * t * len, up = Math.sin(rise) * t * len - t * t * t * len * (dry ? 0.1 : 0.32);
      const p = crown.clone().addScaledVector(out, hor).add(new Vector3(0, up, 0));
      const half = width * 0.5 * Math.sin(Math.PI * (0.12 + 0.82 * t));
      const drop = half * 0.55;
      for (const su of [-1, 0, 1]) {
        const x = p.x + side.x * su * half, y = p.y - Math.abs(su) * drop, z = p.z + side.z * su * half;
        if (dry) {
          // a dry frond: bark-coloured (no foliage tint), hanging against the trunk
          const sh = 0.75 + 0.35 * t;
          ids.push(m.vert(x, y, z, out.x * 0.5 + side.x * su * 0.4, 0.4, out.z * 0.5 + side.z * su * 0.4, 0.23 * sh, 0.15 * sh, 0.075 * sh, 0.3 + 0.2 * t, 0, 0, 0));
        } else {
          const [u, v] = atlasUV(LEAF_TILE.frond, (su + 1) / 2, t);
          ids.push(m.vert(x, y, z, out.x * 0.3 + side.x * su * 0.5, 0.85, out.z * 0.3 + side.z * su * 0.5, 0.92, 0.95, 0.88, 0.45 + 0.4 * t, u, v, 1));
        }
      }
    }
    for (let r = 0; r < rows; r++) {
      const i0 = r * 3, i1 = (r + 1) * 3;
      for (let c = 0; c < 2; c++) {
        m.tri(ids[i0 + c], ids[i0 + c + 1], ids[i1 + c + 1]);
        m.tri(ids[i0 + c], ids[i1 + c + 1], ids[i1 + c]);
      }
    }
  };
  // three tiers: upper fronds stand up (~60°), the middle spread out, the lowest arch below the horizontal
  const tiers: [number, number, number][] = [[1.05, 7, 0.3], [0.45, 8, 0.36], [-0.2, 7, 0.34]];
  const keep = [1, 0.75, 0.55][lod];
  const rows = [4, 2, 1][lod];
  tiers.forEach(([rise, n, len], ti) => {
    const nn = Math.max(4, Math.round(n * keep));
    for (let f = 0; f < nn; f++) {
      const a = (f / nn) * Math.PI * 2 + ti * 0.45 + rng.float() * 0.3;
      frond(a, rise + (rng.float() - 0.5) * 0.25, len * (0.9 + rng.float() * 0.2), 0.15 + rng.float() * 0.03, rows, false);
    }
  });
  if (lod < 2) {
    // the skirt: dry fronds hanging down the trunk under the crown
    const nd = lod === 0 ? 9 : 6;
    for (let f = 0; f < nd; f++) frond((f / nd) * Math.PI * 2 + rng.float() * 0.5, -1.05 - rng.float() * 0.25, 0.13 + rng.float() * 0.05, 0.035, lod === 0 ? 2 : 1, true);
    // bunches of dates: a stalk arching out of the crown and a long cluster hanging from it
    const nb = lod === 0 ? 4 + Math.floor(rng.float() * 3) : 3;
    for (let k = 0; k < nb; k++) {
      const a = (k / nb) * Math.PI * 2 + rng.float() * 0.6;
      const o = new Vector3(Math.cos(a), 0, Math.sin(a));
      const s0 = crown.clone().add(new Vector3(0, -0.01, 0)).addScaledVector(o, 0.015);
      const s1 = s0.clone().addScaledVector(o, 0.05).add(new Vector3(0, -0.02, 0));
      tube(m, [s0, s1], [0.004, 0.003], 3, [0.42, 0.3, 0.1], 0.3, 0.4, 0.9);
      const cl = s1.clone().add(new Vector3(0, -0.045, 0));
      const col: RGB = rng.float() < 0.5 ? [0.55, 0.2, 0.035] : [0.6, 0.38, 0.05];
      if (lod === 0) {
        for (let j = 0; j < 9; j++) {
          const ja = j * 2.4, jr = 0.012 * (1 - j / 12);
          fruitBall(m, cl.clone().add(new Vector3(Math.cos(ja) * jr, 0.035 - j * 0.0075, Math.sin(ja) * jr)), 0.011, col, 1, 1.4);
        }
      } else fruitBall(m, cl, 0.022, col, 1, 2.2);
    }
  }
  m.normalize();
  return m.build();
}

function shrub(lod: number, variant: number): BufferGeometry {
  const rng = new Rng(4000 + variant * 3);
  const m = new MeshBuilder();
  const bark: RGB = [0.07, 0.055, 0.04];
  const crown = new Vector3(0, 0.45, 0);
  const crownR = 0.55;
  const stems = [6, 4, 3][lod];
  for (let i = 0; i < stems; i++) {
    const a = (i / stems) * Math.PI * 2 + rng.float() * 0.8;
    const dir = new Vector3(Math.cos(a) * 0.55, 1, Math.sin(a) * 0.55).normalize();
    const start = new Vector3(Math.cos(a) * 0.04, -0.04, Math.sin(a) * 0.04);
    const pts = bentPath(rng, start, dir, 0.55 + rng.float() * 0.3, 0.1, 2);
    if (lod < 2) tube(m, pts, [0.012, 0.008, 0.003], 3, bark, 0, 0.5, 0.6);
    const tip = pts[pts.length - 1];
    const tdir = tip.clone().sub(pts[pts.length - 2]).normalize();
    const n = [3, 3, 2][lod];
    cluster(m, rng, LEAF_TILE.spray, tip, tdir, n, [0.42, 0.52, 0.65][lod], crown, crownR, 0.3, 0.6);
    if (lod === 0) cluster(m, rng, LEAF_TILE.spray, pts[1], deviate(tdir, 0.8, rng.float() * 6.28), 2, 0.34, crown, crownR, 0.2, 0.7);
  }
  m.normalize();
  return m.build();
}

const cache = new Map<string, BufferGeometry>();
/** the mesh for a kind / variant / LOD (cached) */
export function treeGeometry(kind: TreeKind, lod: number, variant = 0): BufferGeometry {
  const key = `${kind}|${lod}|${variant}`;
  let g = cache.get(key);
  if (g) return g;
  barkLayer = BARK_OF[kind] ?? 0;
  switch (kind) {
    case 'conifer': g = conifer(lod, variant); break;
    case 'palm': g = palm(lod, variant); break;
    case 'datepalm': g = datePalm(lod, variant); break;
    case 'shrub': g = shrub(lod, variant); break;
    case 'baobab': g = baobab(lod, variant); break;
    case 'cactus': g = cactus(lod, variant); break;
    case 'kelp': g = kelp(lod, variant); break;
    case 'berrybush': case 'fern': case 'heather': case 'sage': case 'reed': g = lowShrub(kind, lod, variant); break;
    default: g = broadleafTree(kind, lod, variant); break;
  }
  cache.set(key, g);
  return g;
}
