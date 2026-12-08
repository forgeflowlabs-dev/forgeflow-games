// Procedural hull models: lofted fuselages, bevelled extruded wings, glass canopies, emissive trim.
// Everything is geometry built in code (no external model files), merged per material to keep draw calls low.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  Shape, SphereGeometry, BoxGeometry, ConeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface Sec { z: number; w: number; h: number; y?: number; n?: number }

/** Loft a smooth superellipse cross-section along Z. */
export function loft(secs: Sec[], seg = 10): BufferGeometry {
  const pos: number[] = [], idx: number[] = [], uv: number[] = [];
  for (let i = 0; i < secs.length; i++) {
    const s = secs[i], n = 2 / (s.n ?? 2.4);
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      pos.push(Math.sign(c) * Math.pow(Math.abs(c), n) * s.w, (s.y ?? 0) + Math.sign(sn) * Math.pow(Math.abs(sn), n) * s.h, s.z);
      uv.push(k / seg, i / (secs.length - 1));
    }
  }
  for (let i = 0; i < secs.length - 1; i++) for (let k = 0; k < seg; k++) {
    const a = i * seg + k, b = i * seg + ((k + 1) % seg), c = (i + 1) * seg + k, d = (i + 1) * seg + ((k + 1) % seg);
    idx.push(a, c, b, b, c, d);
  }
  // caps
  const first = secs[0], last = secs[secs.length - 1];
  const f0 = pos.length / 3; pos.push(0, first.y ?? 0, first.z); uv.push(0, 0);
  const f1 = pos.length / 3; pos.push(0, last.y ?? 0, last.z); uv.push(0, 1);
  for (let k = 0; k < seg; k++) { idx.push(f0, k, (k + 1) % seg); const o = (secs.length - 1) * seg; idx.push(f1, o + ((k + 1) % seg), o + k); }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Wing/plate from (x, z) points, extruded in Y. Mirrored copy returned together. */
export function plate(pts: [number, number][], thick: number, mirror = true, y = 0): BufferGeometry[] {
  const sh = new Shape();
  pts.forEach(([x, z], i) => (i ? sh.lineTo(x, -z) : sh.moveTo(x, -z)));
  const g = new ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelSize: thick * 0.28, bevelThickness: thick * 0.28, bevelSegments: 1 });
  g.rotateX(-Math.PI / 2); g.translate(0, y - thick / 2, 0);
  const out = [g];
  if (mirror) { const m = g.clone(); m.scale(-1, 1, 1); const ix = m.index; if (ix) { const a = ix.array as Uint32Array | Uint16Array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } } else { flipWinding(m); } out.push(m); }
  return out;
}
function flipWinding(g: BufferGeometry) { const p = g.getAttribute('position') as BufferAttribute; for (let i = 0; i < p.count; i += 3) { for (let k = 0; k < 3; k++) { const t = p.getX(i + 1) ; void t; } } const arr = p.array as Float32Array; for (let i = 0; i < arr.length; i += 9) { for (let k = 0; k < 3; k++) { const t = arr[i + 3 + k]; arr[i + 3 + k] = arr[i + 6 + k]; arr[i + 6 + k] = t; } } g.computeVertexNormals(); }

/** Vertical fin from (z, y) points. */
export function fin(pts: [number, number][], thick: number, x: number, tilt = 0): BufferGeometry {
  const sh = new Shape();
  pts.forEach(([z, y], i) => (i ? sh.lineTo(-z, y) : sh.moveTo(-z, y)));
  const g = new ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false });
  g.rotateY(Math.PI / 2); g.translate(-thick / 2, 0, 0);
  g.rotateZ(tilt); g.translate(x, 0, 0);
  return g;
}

const bx = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => { const g = new BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
const cyl = (r0: number, r1: number, len: number, x: number, y: number, z: number, seg = 14) => { const g = new CylinderGeometry(r1, r0, len, seg); g.rotateX(Math.PI / 2); g.translate(x, y, z); return g; };
const ell = (rx: number, ry: number, rz: number, x: number, y: number, z: number) => { const g = new SphereGeometry(1, 16, 10); g.scale(rx, ry, rz); g.translate(x, y, z); return g; };

export interface ShipModel {
  group: Group;
  engines: Vector3[]; // local exhaust positions
  glows: Mesh[]; // exhaust cones, scaled by throttle
  trimMats: MeshStandardMaterial[];
  glowMats: MeshBasicMaterial[];
  navLights: Mesh[];
  barrel?: Group; // turrets
  length: number;
  setPaint(hex: number): void;
}

interface Parts { hull: BufferGeometry[]; trim: BufferGeometry[]; glass: BufferGeometry[]; dark: BufferGeometry[]; engines: Vector3[]; engR: number[]; nav: Vector3[] }
const newParts = (): Parts => ({ hull: [], trim: [], glass: [], dark: [], engines: [], engR: [], nav: [] });

function build(hullId: string, P: Parts) {
  switch (hullId) {
    case 'viper': {
      P.hull.push(loft([{ z: -5.6, w: 0.04, h: 0.04 }, { z: -4.2, w: 0.3, h: 0.28 }, { z: -1.6, w: 0.62, h: 0.46 }, { z: 1.6, w: 0.7, h: 0.5 }, { z: 3.6, w: 0.55, h: 0.42 }, { z: 4.2, w: 0.45, h: 0.36 }]));
      P.hull.push(...plate([[0.5, 0.2], [3.8, -1.1], [3.9, -0.4], [0.7, 2.6]], 0.13, true, -0.05));
      P.hull.push(...plate([[0.4, -3.1], [1.9, -2.5], [1.9, -2.1], [0.5, -1.6]], 0.1, true, 0.05));
      P.hull.push(fin([[1.6, 0.4], [3.9, 0.4], [4.2, 1.9], [3.0, 1.9]], 0.1, 0.7, 0.45), fin([[1.6, 0.4], [3.9, 0.4], [4.2, 1.9], [3.0, 1.9]], 0.1, -0.7, -0.45));
      P.glass.push(ell(0.38, 0.34, 1.3, 0, 0.42, -1.4));
      P.trim.push(bx(0.08, 0.06, 3.4, 0.62, 0.14, 0.2), bx(0.08, 0.06, 3.4, -0.62, 0.14, 0.2), bx(2.6, 0.05, 0.08, 2.4, -0.02, 0.4), bx(2.6, 0.05, 0.08, -2.4, -0.02, 0.4));
      P.dark.push(cyl(0.5, 0.42, 1.3, 0, 0, 3.9), cyl(0.2, 0.17, 0.9, 1.0, -0.08, 3.5), cyl(0.2, 0.17, 0.9, -1.0, -0.08, 3.5));
      P.engines.push(new Vector3(0, 0, 4.6), new Vector3(1.0, -0.08, 4.0), new Vector3(-1.0, -0.08, 4.0)); P.engR.push(0.42, 0.18, 0.18);
      P.nav.push(new Vector3(3.8, -0.4, -0.5), new Vector3(-3.8, -0.4, -0.5));
      break;
    }
    case 'bulwark': {
      P.hull.push(loft([{ z: -4.4, w: 0.08, h: 0.08 }, { z: -3.2, w: 0.6, h: 0.5 }, { z: -0.5, w: 1.15, h: 0.85, n: 3 }, { z: 2.5, w: 1.2, h: 0.9, n: 3 }, { z: 4.3, w: 0.9, h: 0.7 }]));
      for (const sx of [-1, 1]) {
        P.hull.push(loft([{ z: -2.2, w: 0.1, h: 0.1, y: -0.1 }, { z: -1.2, w: 0.5, h: 0.5, y: -0.1 }, { z: 2.5, w: 0.62, h: 0.58, y: -0.1 }, { z: 5.0, w: 0.5, h: 0.45, y: -0.1 }]).translate(sx * 2.9, 0, 0));
        P.dark.push(cyl(0.62, 0.52, 1.4, sx * 2.9, -0.1, 5.3), cyl(0.26, 0.2, 2.8, sx * 2.0, -0.55, -1.8, 10));
        P.engines.push(new Vector3(sx * 2.9, -0.1, 6.0)); P.engR.push(0.55);
        P.trim.push(bx(0.08, 0.08, 3.4, sx * 3.5, 0.12, 1.4));
      }
      P.hull.push(...plate([[1.0, -0.8], [3.0, -0.5], [3.0, 1.6], [1.0, 2.4]], 0.3, true, -0.05));
      P.hull.push(fin([[2.4, 0.6], [4.2, 0.6], [4.6, 2.2], [3.4, 2.2]], 0.16, 0, 0));
      P.glass.push(ell(0.6, 0.45, 1.35, 0, 0.7, -1.9));
      P.trim.push(bx(0.1, 0.08, 4.2, 1.18, 0.35, 0.8), bx(0.1, 0.08, 4.2, -1.18, 0.35, 0.8), bx(0.9, 0.06, 0.1, 0, 0.9, 3.5));
      P.dark.push(cyl(0.55, 0.45, 0.8, 0.0, 0, 4.7, 12));
      P.engines.push(new Vector3(0, 0, 5.2)); P.engR.push(0.4);
      P.nav.push(new Vector3(3.4, 0.1, -2.0), new Vector3(-3.4, 0.1, -2.0));
      break;
    }
    case 'phantom': {
      P.hull.push(loft([{ z: -4.6, w: 0.05, h: 0.05 }, { z: -2.6, w: 0.9, h: 0.16, n: 3 }, { z: -0.2, w: 2.6, h: 0.22, n: 3.4 }, { z: 2.4, w: 4.2, h: 0.2, n: 3.4 }, { z: 3.6, w: 4.4, h: 0.12, n: 3.4 }, { z: 4.0, w: 3.6, h: 0.08, n: 3 }], 12));
      P.hull.push(loft([{ z: -2.2, w: 0.1, h: 0.1, y: 0.12 }, { z: -0.6, w: 0.55, h: 0.4, y: 0.2 }, { z: 2.6, w: 0.7, h: 0.38, y: 0.2 }, { z: 3.6, w: 0.45, h: 0.2, y: 0.12 }]));
      P.glass.push(ell(0.34, 0.28, 1.1, 0, 0.5, -0.9));
      P.trim.push(bx(0.07, 0.05, 3.8, 1.5, 0.2, 0.3), bx(0.07, 0.05, 3.8, -1.5, 0.2, 0.3), bx(3.2, 0.05, 0.07, 2.4, 0.2, 3.1), bx(3.2, 0.05, 0.07, -2.4, 0.2, 3.1));
      P.dark.push(cyl(0.45, 0.4, 1.2, 0.9, 0.18, 3.6), cyl(0.45, 0.4, 1.2, -0.9, 0.18, 3.6));
      P.engines.push(new Vector3(0.9, 0.18, 4.3), new Vector3(-0.9, 0.18, 4.3)); P.engR.push(0.36, 0.36);
      P.nav.push(new Vector3(4.2, 0.1, 3.4), new Vector3(-4.2, 0.1, 3.4));
      break;
    }
    case 'tempest': {
      P.hull.push(loft([{ z: -4.4, w: 0.04, h: 0.04 }, { z: -3.0, w: 0.35, h: 0.3 }, { z: -0.4, w: 0.8, h: 0.62 }, { z: 2.4, w: 0.9, h: 0.66 }, { z: 3.4, w: 0.6, h: 0.5 }]));
      for (const sx of [-1, 1]) {
        P.hull.push(loft([{ z: -0.6, w: 0.22, h: 0.22, y: -0.1 }, { z: 0.6, w: 0.95, h: 0.95, y: -0.1 }, { z: 4.4, w: 1.05, h: 1.05, y: -0.1 }, { z: 5.8, w: 0.85, h: 0.85, y: -0.1 }], 12).translate(sx * 1.9, 0, 0));
        P.dark.push(cyl(0.95, 0.82, 0.6, sx * 1.9, -0.1, 6.0, 16));
        P.engines.push(new Vector3(sx * 1.9, -0.1, 6.5)); P.engR.push(0.78);
        P.trim.push(bx(0.08, 0.08, 4.4, sx * 2.9, 0.2, 3.0), bx(0.07, 0.07, 4.4, sx * 1.9, 1.02, 3.0));
      }
      P.hull.push(...plate([[0.8, -1.4], [3.7, -0.2], [3.7, 0.5], [0.9, 1.4]], 0.14, true, 0));
      P.glass.push(ell(0.42, 0.34, 1.2, 0, 0.6, -1.5));
      P.dark.push(cyl(0.12, 0.02, 1.4, 0, 0, -4.9, 6));
      P.nav.push(new Vector3(3.7, 0, 0.2), new Vector3(-3.7, 0, 0.2));
      break;
    }
    case 'freighter': {
      P.hull.push(loft([{ z: -10, w: 1.5, h: 1.4, n: 3 }, { z: -6, w: 3.4, h: 2.6, n: 3.5 }, { z: 4, w: 3.8, h: 2.8, n: 3.5 }, { z: 9, w: 3.2, h: 2.4, n: 3 }, { z: 10.5, w: 2.4, h: 1.8, n: 3 }]));
      for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) P.dark.push(bx(1.7, 1.6, 2.4, sx * 1.1, 3.1, -4 + i * 2.8));
      P.glass.push(bx(2.2, 0.5, 0.3, 0, 1.4, -8.6));
      P.trim.push(bx(0.15, 0.15, 17, 3.65, 0.4, 0), bx(0.15, 0.15, 17, -3.65, 0.4, 0), bx(6, 0.12, 0.12, 0, -1.2, 9.6));
      for (const sx of [-1, 1]) { P.dark.push(cyl(1.3, 1.1, 1.4, sx * 1.9, -0.2, 10.6)); P.engines.push(new Vector3(sx * 1.9, -0.2, 11.4)); P.engR.push(1.0); }
      P.nav.push(new Vector3(3.8, 0.5, -5), new Vector3(-3.8, 0.5, -5));
      break;
    }
    case 'leviathan': {
      P.hull.push(loft([{ z: -170, w: 6, h: 5, n: 3 }, { z: -140, w: 34, h: 20, n: 3.4 }, { z: -60, w: 54, h: 28, n: 3.4 }, { z: 60, w: 58, h: 30, n: 3.4 }, { z: 125, w: 46, h: 26, n: 3.4 }, { z: 172, w: 30, h: 20, n: 3 }], 14));
      P.hull.push(bx(36, 18, 70, 0, 38, 70), bx(22, 16, 40, 0, 56, 80), bx(10, 26, 12, 0, 74, 88), bx(14, 6, 30, 0, 32, -70));
      for (let i = 0; i < 6; i++) P.dark.push(bx(6, 22, 6, (i % 2 ? 1 : -1) * 22, 38, -110 + i * 38));
      P.glass.push(bx(14, 3, 6, 0, 82, 78));
      P.trim.push(bx(2.2, 1, 340, 52, 8, 0), bx(2.2, 1, 340, -52, 8, 0), bx(30, 1, 2, 0, 66, 72), bx(2, 1.5, 120, 0, 43.4, 50));
      for (let i = 0; i < 12; i++) P.trim.push(bx(3, 1.2, 8, 30, 14 - (i % 2) * 8, -140 + i * 24), bx(3, 1.2, 8, -30, 14 - (i % 2) * 8, -140 + i * 24));
      for (let i = -2; i <= 2; i++) { P.dark.push(cyl(10, 9, 8, i * 14, 0, 176, 16)); P.engines.push(new Vector3(i * 14, 0, 182)); P.engR.push(8); }
      P.nav.push(new Vector3(0, 90, 88), new Vector3(0, 28, -165));
      break;
    }
    case 'wraith':
    default: {
      P.hull.push(loft([{ z: -4.8, w: 0.05, h: 0.05 }, { z: -3.6, w: 0.4, h: 0.35 }, { z: -1.5, w: 0.75, h: 0.5 }, { z: 1.5, w: 0.82, h: 0.55 }, { z: 3.8, w: 0.62, h: 0.46 }, { z: 4.4, w: 0.5, h: 0.38 }]));
      P.hull.push(...plate([[0.55, -1.6], [4.3, 2.7], [4.3, 3.5], [0.8, 3.5]], 0.16, true, -0.08));
      P.hull.push(fin([[2.4, 0.4], [4.4, 0.4], [4.6, 1.9], [3.6, 1.9]], 0.1, 1.05, 0.12), fin([[2.4, 0.4], [4.4, 0.4], [4.6, 1.9], [3.6, 1.9]], 0.1, -1.05, -0.12));
      P.glass.push(ell(0.46, 0.38, 1.5, 0, 0.5, -1.3));
      P.trim.push(bx(0.09, 0.06, 3.6, 0.82, 0.18, 0.4), bx(0.09, 0.06, 3.6, -0.82, 0.18, 0.4), bx(0.08, 0.05, 3.4, 2.3, -0.02, 2.0).rotateY(-0.7) as BufferGeometry, bx(0.08, 0.05, 3.4, -2.3, -0.02, 2.0).rotateY(0.7) as BufferGeometry);
      for (const sx of [-1, 1]) { P.dark.push(cyl(0.38, 0.32, 1.2, sx * 0.6, 0, 4.2)); P.engines.push(new Vector3(sx * 0.6, 0, 4.9)); P.engR.push(0.34); }
      P.nav.push(new Vector3(4.2, -0.1, 3.4), new Vector3(-4.2, -0.1, 3.4));
    }
  }
}

function merged(list: BufferGeometry[]): BufferGeometry | null {
  if (!list.length) return null;
  const gs = list.map((g) => {
    let x = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(x.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') x.deleteAttribute(k);
    if (!x.getAttribute('uv')) x.setAttribute('uv', new Float32BufferAttribute(new Float32Array((x.getAttribute('position').count) * 2), 2));
    if (!x.getAttribute('normal')) x.computeVertexNormals();
    return x;
  });
  return mergeGeometries(gs, false);
}

let glowTex: BufferGeometry | null = null;

export function buildShipModel(hullId: string, colorHex: number, opts: { scale?: number; enemy?: boolean } = {}): ShipModel {
  const P = newParts();
  const style = hullId === 'drone' ? 'viper' : hullId === 'raider' ? 'wraith' : hullId === 'ace' ? 'phantom' : hullId === 'gunship' ? 'bulwark' : hullId;
  build(style, P);
  const col = new Color(colorHex);
  const hullMat = new MeshStandardMaterial({ color: new Color(0x141826).lerp(col, 0.12), metalness: 0.88, roughness: 0.34, envMapIntensity: 1.2 });
  const darkMat = new MeshStandardMaterial({ color: 0x07090f, metalness: 0.9, roughness: 0.5 });
  const trimMat = new MeshStandardMaterial({ color: 0x050608, emissive: col, emissiveIntensity: 3.2, metalness: 0.2, roughness: 0.6 });
  const glassMat = new MeshStandardMaterial({ color: 0x03060c, metalness: 1, roughness: 0.04, emissive: col.clone().multiplyScalar(0.25), emissiveIntensity: 0.8, envMapIntensity: 2.2 });
  const group = new Group();
  const add = (g: BufferGeometry | null, m: MeshStandardMaterial) => { if (g) group.add(new Mesh(g, m)); };
  add(merged(P.hull), hullMat); add(merged(P.dark), darkMat); add(merged(P.trim), trimMat); add(merged(P.glass), glassMat);
  const glowMats: MeshBasicMaterial[] = [], glows: Mesh[] = [], navLights: Mesh[] = [];
  const cone = glowTex ?? (glowTex = new ConeGeometry(1, 1, 12, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 0.5));
  P.engines.forEach((e, i) => {
    const r = P.engR[i] ?? 0.3;
    const mat = new MeshBasicMaterial({ color: col.clone().multiplyScalar(2.6), transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false });
    glowMats.push(mat);
    const m = new Mesh(cone, mat); m.userData.base = r; m.userData.len = r * 4.5;
    m.rotation.y = Math.PI; m.position.set(e.x, e.y, e.z + r * 4.5); m.scale.set(r * 0.95, r * 0.95, r * 4.5);
    group.add(m); glows.push(m);
    const core = new Mesh(new SphereGeometry(r * 0.8, 10, 8), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: AdditiveBlending, depthWrite: false }));
    core.position.copy(e); group.add(core);
  });
  P.nav.forEach((p, i) => {
    const m = new Mesh(new SphereGeometry(0.1, 6, 5), new MeshBasicMaterial({ color: i % 2 ? 0xff2a3a : 0x33ff66 }));
    m.position.copy(p); m.scale.setScalar(1); group.add(m); navLights.push(m);
  });
  const sc = opts.scale ?? (hullId === 'gunship' ? 3.4 : hullId === 'drone' ? 0.92 : 1);
  group.scale.setScalar(sc);
  let len = 9 * sc;
  if (hullId === 'freighter') len = 21; if (hullId === 'leviathan') len = 350;
  const model: ShipModel = {
    group, engines: P.engines.map((e) => e.clone().multiplyScalar(sc)), glows, trimMats: [trimMat], glowMats, navLights, length: len,
    setPaint(hex: number) {
      const c = new Color(hex);
      hullMat.color.set(0x141826).lerp(c, 0.12); trimMat.emissive.copy(c); glassMat.emissive.copy(c).multiplyScalar(0.25);
      glowMats.forEach((m) => m.color.copy(c).multiplyScalar(2.6));
    },
  };
  return model;
}

/** Ground flak tower / capital-ship gun. */
export function buildTurretModel(colorHex: number, emitter = false): ShipModel {
  const col = new Color(colorHex);
  const group = new Group();
  const baseMat = new MeshStandardMaterial({ color: 0x101420, metalness: 0.85, roughness: 0.4 });
  const trimMat = new MeshStandardMaterial({ color: 0x050608, emissive: col, emissiveIntensity: 3, roughness: 0.6 });
  const base = new Mesh(new CylinderGeometry(5, 7, 4, 10), baseMat); base.position.y = 1; group.add(base);
  const ring = new Mesh(new CylinderGeometry(5.3, 5.3, 0.5, 12), trimMat); ring.position.y = 3.1; group.add(ring);
  const barrel = new Group(); barrel.position.y = 5;
  if (emitter) {
    const orb = new Mesh(new SphereGeometry(4.4, 16, 12), new MeshBasicMaterial({ color: col.clone().multiplyScalar(2.2) })); barrel.add(orb);
    const halo = new Mesh(new SphereGeometry(7, 14, 10), new MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false })); barrel.add(halo);
  } else {
    const dome = new Mesh(new SphereGeometry(3.4, 14, 10), baseMat); barrel.add(dome);
    for (const sx of [-1, 1]) { const b = new Mesh(new CylinderGeometry(0.5, 0.62, 9, 8), baseMat); b.rotation.x = Math.PI / 2; b.position.set(sx * 1.4, 0.4, -5.5); barrel.add(b); const t = new Mesh(new CylinderGeometry(0.62, 0.62, 0.7, 8), trimMat); t.rotation.x = Math.PI / 2; t.position.set(sx * 1.4, 0.4, -9.8); barrel.add(t); }
  }
  group.add(barrel);
  return { group, engines: [], glows: [], trimMats: [trimMat], glowMats: [], navLights: [], barrel, length: 10, setPaint() { /* fixed */ } };
}
void Vector3;
