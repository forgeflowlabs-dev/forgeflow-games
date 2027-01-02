// GENESIS — the common animals' baked bodies (lane nature): src/render/life/animals.mesh, written by _harness/bake-animals.mjs from our own shapes
// (muscle and bone forms blended into one skin, three distances each). Loaded once, after the page is up; until it is there, and where it cannot
// be fetched, the older bodies of bodygen.ts are drawn. A vertex takes 18 bytes in the file; here it becomes the body shader's attributes:
//   aRig = bone A, bone B, weight of A, part (13 coat + 0.4 x belly)
//   aSel = style bits (any of them shows the part; 0 always), points (dark legs, muzzle, tips), zone (quadrupeds: wool or face 0..1; birds: 1 shown in
//          flight, 2 on the ground, 3 comb and wattles), baked shade
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three';
import { PLAN, type BodyMesh, type Rig, type V3 } from './bodygen.ts';

interface Lod { off: number; nv: number; ni: number }
interface RawRig { piv: V3[]; bird?: 1; muzzle?: [number, number]; belly?: number; way?: [number, number, number] }
type Head = Record<string, { rig: RawRig; lods: Lod[] }>;

/** the pose numbers of a baked quadruped: neck and head turn that bring the muzzle to the grass and the body's lean, how far it sinks when it lies down, strides */
export interface QuadPose { graze: [number, number, number]; drop: number; way: [number, number, number] }
export interface AnimalBody { body: BodyMesh; pose: QuadPose | null }

let head: Head | null = null, bytes: ArrayBuffer | null = null, base = 0;
const rigs = new Map<string, { rig: Rig; pose: QuadPose | null }>();

/** read a pack (tests hand it over themselves) */
export function setAnimalPack(buf: ArrayBuffer): void {
  const d = new DataView(buf);
  if (d.getUint32(0, true) !== 0x314d4e41) throw new Error('animals.mesh: not a pack');
  const n = d.getUint32(4, true);
  head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as Head;
  base = 8 + n; bytes = buf; rigs.clear();
}

let asked = false;
/** fetch the pack once (the page only; `?animals=0`: the older bodies, to compare) */
export function loadAnimalPack(): void {
  if (asked || typeof window === 'undefined' || typeof fetch === 'undefined') return;
  asked = true;
  if (new URLSearchParams(window.location.search).get('animals') === '0') return;
  const url = Object.values(import.meta.glob<string>('../life/animals.mesh', { query: '?url', import: 'default', eager: true }))[0];
  if (!url) return;
  void fetch(new URL(url, document.baseURI).href, { priority: 'low' } as RequestInit).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then(setAnimalPack).catch((e) => console.warn('animals.mesh', e));
}

export function hasAnimal(form: string): boolean { return head !== null && form in head; }
/** metres of ground a stride covers, for an animal one metre at the withers: walk, trot, gallop */
export const DEFAULT_WAY: [number, number, number] = [1.1, 1.8, 2.8];
export function wayOf(form: string): [number, number, number] { return head?.[form]?.rig.way ?? DEFAULT_WAY; }

/** the neck's and head's turn (rad, about x) that set the muzzle on the grass with the face hanging nearly straight down, and how far the whole
 *  animal leans on its forelegs for it (a sheep's neck is shorter than its legs) */
function grazeTurn(r: RawRig): [number, number, number] {
  const O = r.piv[0], N = r.piv[1], H = r.piv[2], M = r.muzzle!;
  const my = M[0] - H[1], mz = M[1] - H[2], ml = Math.hypot(my, mz), hang = 0.3;
  const hy = H[1] - N[1], hz = H[2] - N[2];
  let best = 0, lean = 0;
  for (; lean < 0.34; lean += 0.02) {
    const ny = O[1] + (N[1] - O[1]) * Math.cos(lean) - (N[2] - O[2]) * Math.sin(lean);
    let err = Infinity;
    for (let a = 0; a < 2.35; a += 0.01) {
      const e = Math.abs(ny + hy * Math.cos(a + lean) - hz * Math.sin(a + lean) - ml * Math.cos(hang) - 0.03);
      if (e < err) { err = e; best = a; }
    }
    if (err < 0.015) break;
  }
  return [best, Math.atan2(mz, -my) - hang - best - lean, lean];
}

function rigOf(form: string): { rig: Rig; pose: QuadPose | null } {
  let r = rigs.get(form);
  if (!r) {
    const h = head![form].rig;
    r = h.bird
      ? { rig: { plan: PLAN.bird, pivots: h.piv, parents: [-1, 0, 0, 2, 0, 4, 0, 0, 0] }, pose: null }
      : { rig: { plan: PLAN.quad, pivots: h.piv, parents: [-1, 0, 1, 0, 0, 4, 0, 6, 0, 8, 0, 10, 5, 7, 9, 11] }, pose: { graze: grazeTurn(h), drop: h.belly! - 0.05, way: h.way! } };
    rigs.set(form, r);
  }
  return r;
}

export function animalBody(form: string, lod: number): AnimalBody | null {
  if (!head || !bytes || !(form in head)) return null;
  const { off, nv, ni } = head[form].lods[Math.min(2, lod)];
  const { rig, pose } = rigOf(form);
  const d = new DataView(bytes, base + off, nv * 18);
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), aRig = new Float32Array(nv * 4), aSel = new Float32Array(nv * 4);
  for (let i = 0; i < nv; i++) {
    const p = i * 18;
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = d.getInt16(p + k * 2, true) / 16384; nrm[i * 3 + k] = d.getInt8(p + 6 + k) / 127; }
    aRig[i * 4] = d.getUint8(p + 9); aRig[i * 4 + 1] = d.getUint8(p + 10); aRig[i * 4 + 2] = d.getUint8(p + 11) / 255;
    aRig[i * 4 + 3] = d.getUint8(p + 12) + 0.4 * (d.getUint8(p + 13) / 255);
    aSel[i * 4] = d.getUint8(p + 17); aSel[i * 4 + 1] = d.getUint8(p + 14) / 255;
    aSel[i * 4 + 2] = pose ? d.getUint8(p + 15) / 255 : d.getUint8(p + 15); aSel[i * 4 + 3] = d.getUint8(p + 16) / 255;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  g.setAttribute('aRig', new Float32BufferAttribute(aRig, 4));
  g.setAttribute('aSel', new Float32BufferAttribute(aSel, 4));
  g.setIndex(new Uint16BufferAttribute(new Uint16Array(bytes.slice(base + off + nv * 18, base + off + nv * 18 + ni * 2)), 1));
  g.computeBoundingSphere();
  return { body: { geo: g, rig, height: 1, verts: nv }, pose };
}
