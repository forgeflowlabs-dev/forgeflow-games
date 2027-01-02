// GENESIS — the things that stand about a village (stage 1 TOWN, item 7): barrels, jars, sacks, baskets, a cart, a
// stall, a plough, a smith's bellows and anvil, logs and stumps... 20 models by others (CC BY 4.0, named on the credits page),
// made smaller and laid on ONE sheet by _harness/village-things.mjs.
//
//   * They are geometry of the BUILDING batches (bldbatch.ts) with a surface code of their own (SURF_THING: colour, normal and
//     roughness read from the sheet, buildingmat.ts), so they add no draw call, no material and no shadow pass.
//   * Near ones at most 1,500 triangles, further ones at most 250; nothing is drawn where it would be under 2 pixels.
//   * What stands where follows from what the building is for and from the era (thingsOf: a pure function, tested).
//   * Until the sheet is on the graphics card — and for good where it cannot be — the drawn yard props stay.

import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three';
import { hashFloat } from '../../sim/core/rng.ts';
import { PART } from '../gen/meshkit.ts';
import { SCAN_STATE } from '../gen/scans.ts';
import type { BuildingKind } from './catalog.ts';

/** the surface code of a face painted from the things' sheet (beside catalog.ts SURF) */
export const SURF_THING = 60;

export const THING_IDS = ['barrel', 'rowboat', 'cart', 'campfire', 'jar', 'sack', 'basket', 'bucket', 'boulder', 'mossrock', 'log', 'stump', 'trough', 'stall', 'plough', 'anvil', 'bellows', 'shield', 'drum', 'spear'] as const;
export type ThingId = (typeof THING_IDS)[number];
export interface ThingMesh { near: BufferGeometry; far: BufferGeometry; /** the longest side, metres */ long: number }

interface Lod { nv: number; ni: number; p: number; n: number; uv: number; i: number }
/** the mesh file (_harness/village-things.mjs): null when it is not one */
export function readThings(ab: ArrayBuffer): Map<ThingId, ThingMesh> | null {
  const u = new Uint8Array(ab);
  if (u.length < 8 || String.fromCharCode(u[0], u[1], u[2], u[3]) !== 'GVT1') return null;
  const n = new DataView(ab).getUint32(4, true), at = 8 + n;
  if (at > u.length) return null;
  const index = JSON.parse(new TextDecoder().decode(u.subarray(8, at))) as { id: ThingId; size: number[]; lods: Lod[] }[];
  // (`both`: a basket is one skin, seen from inside and out: its faces again, turned round; without them it was a dark
  // crescent on the grass)
  const geo = (l0: Lod, seed: number, both: boolean): BufferGeometry => {
    const l = both ? { ...l0, nv: l0.nv * 2 } : l0;
    const p = new Int16Array(ab, at + l.p, l0.nv * 3), q = new Int8Array(ab, at + l.n, l0.nv * 4), t = new Uint16Array(ab, at + l.uv, l0.nv * 2);
    const ix = new Uint16Array(ab, at + l.i, l.ni), idx = new Uint16Array(both ? l.ni * 2 : l.ni);
    idx.set(ix);
    if (both) for (let f = 0; f < l.ni; f += 3) { idx[l.ni + f] = ix[f] + l0.nv; idx[l.ni + f + 1] = ix[f + 2] + l0.nv; idx[l.ni + f + 2] = ix[f + 1] + l0.nv; }
    const pos = new Float32Array(l.nv * 3), nrm = new Float32Array(l.nv * 3), uv = new Float32Array(l.nv * 2), kit = new Float32Array(l.nv * 4);
    for (let v = 0; v < l.nv; v++) {
      const o = v % l0.nv, side = v === o ? 1 : -1;
      for (let k = 0; k < 3; k++) { pos[v * 3 + k] = p[o * 3 + k] / 1000; nrm[v * 3 + k] = (side * q[o * 4 + k]) / 127; }
      uv[v * 2] = t[o * 2] / 65535; uv[v * 2 + 1] = t[o * 2 + 1] / 65535;
      kit[v * 4] = SURF_THING; kit[v * 4 + 1] = PART.prop; kit[v * 4 + 2] = seed; kit[v * 4 + 3] = 1;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new Float32BufferAttribute(new Float32Array(l.nv * 3).fill(1), 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setAttribute('aKit', new Float32BufferAttribute(kit, 4));
    g.setIndex(new Uint16BufferAttribute(idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  };
  return new Map(index.map((e, k) => [e.id, { near: geo(e.lods[0], k / 31, e.id === 'basket'), far: geo(e.lods[1], k / 31, e.id === 'basket'), long: Math.max(...e.size) }]));
}

let meshes: Map<ThingId, ThingMesh> | null = null, asked = false;
/** the things, once both their shapes and their sheet are there (null: not yet, or not on this machine) */
export function things(): Map<ThingId, ThingMesh> | null {
  if (!asked && typeof window !== 'undefined') {
    asked = true;
    const url = Object.values(import.meta.glob<string>('./things/village.mesh', { query: '?url', import: 'default', eager: true }))[0];
    if (url) fetch(new URL(url, document.baseURI).href, { priority: 'low' } as RequestInit)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((ab) => { meshes = readThings(ab); })
      .catch((e) => console.warn('[genesis] village things not used:', String(e)));
  }
  return meshes && SCAN_STATE.ready.includes('things') ? meshes : null;
}

/** one thing beside a building: local place (m; +Z the door side), turn, size, and how far it stands above the ground there */
export interface Placed { id: ThingId; x: number; z: number; yaw: number; k: number; up: number; /** on the building's own floor, not on the ground */ floor?: boolean }

const DWELL = new Set<BuildingKind>(['hut', 'wattle', 'mudbrick', 'stone-house', 'timber', 'half-timber', 'brick-house', 'longhouse']);
/** a household's corner of the yard: little groups of things that belong together, by era (0 stone .. 10 space) */
function household(era: number, r: number): ThingId[] {
  const P: ThingId[][] = era <= 1 ? [['log', 'stump'], ['basket', 'basket'], ['stump'], ['boulder'], ['basket', 'log'], ['spear', 'basket']]
    : era <= 3 ? [['jar', 'jar', 'basket'], ['log', 'stump'], ['jar', 'sack'], ['basket', 'jar'], ['stump', 'basket'], ['mossrock']]
      : era <= 7 ? [['barrel', 'bucket'], ['jar', 'jar', 'sack'], ['stump', 'log'], ['trough', 'bucket'], ['campfire'], ['sack', 'sack', 'basket'], ['barrel', 'barrel', 'sack'], ['cart']]
        : [['barrel', 'bucket'], ['stump', 'log'], ['barrel'], ['bucket', 'basket']];
  return P[Math.min(P.length - 1, Math.floor(r * P.length))];
}
/** what stands at a workplace, a store, a gate or a holy place */
function workplace(kind: BuildingKind, era: number, r: number): ThingId[][] {
  const iron = era >= 4, late = era >= 8;
  switch (kind) {
    case 'granary': return era <= 1 ? [['basket', 'basket']] : era <= 3 ? [['jar', 'jar', 'jar'], ['sack', 'basket']] : [['sack', 'sack', 'sack'], r < 0.45 && !late ? ['cart'] : ['barrel', 'sack']];
    case 'store-pit': return era <= 1 ? [['basket', 'basket']] : [['jar', 'jar', 'basket']];
    case 'barn': return late ? [['barrel', 'sack']] : era >= 3 ? [['plough'], ['sack', 'sack', 'bucket']] : [['basket', 'log']];
    case 'mill': return [['sack', 'sack', 'sack'], ['sack', 'bucket']];
    case 'workshop': return era <= 2 ? [['stump', 'log', 'log'], ['boulder', 'basket']] : iron && !late && r < 0.4 ? [['anvil', 'bucket'], ['log', 'log']] : [['log', 'log', 'stump'], iron ? ['barrel', 'bucket'] : ['jar', 'basket']];
    case 'forge': case 'furnace': return late ? [['barrel', 'bucket']] : iron ? [['bellows'], ['barrel', 'bucket']] : era >= 3 ? [['bellows'], ['jar', 'basket']] : [['jar', 'log']];
    case 'kiln': return era >= 2 ? [['jar', 'jar', 'jar'], ['log', 'log']] : [['log', 'log']];
    case 'oven': return era <= 3 ? [['jar', 'basket']] : [['sack', 'bucket']];
    case 'market': return era >= 5 && !late ? [['stall'], ['sack', 'sack', 'basket'], ['barrel', 'jar']] : era >= 2 ? [['jar', 'jar', 'basket'], ['basket', 'sack']] : [];
    case 'pen': return era >= 2 ? [['trough'], ['bucket']] : [['log']];
    case 'well': return era >= 3 ? [['trough', 'bucket']] : [['jar', 'basket']];
    case 'gate': return iron && !late ? [['cart'], ['barrel', 'sack']] : [];
    case 'tower': return era >= 2 && era <= 6 ? [['shield', 'spear', 'spear']] : [];
    case 'temple': case 'shrine': case 'idol': return era <= 5 ? [['drum'], ['jar', 'jar']] : [];
    case 'mine': return iron && !late ? [['cart'], ['mossrock', 'bucket']] : [['mossrock', 'basket']];
    case 'dock': return [['rowboat'], era <= 3 ? ['basket', 'jar'] : ['barrel', 'sack', 'basket']];
    default: return [];
  }
}
/** half the room a thing takes, metres */
const ROOM: Partial<Record<ThingId, number>> = { cart: 1.7, rowboat: 2.1, stall: 1.45, plough: 1.35, campfire: 0.95, trough: 0.95, log: 0.7, mossrock: 1.1, boulder: 0.75, bellows: 0.65, drum: 0.45, stump: 0.4, barrel: 0.42, shield: 0.45, spear: 0.3, anvil: 0.45 };
/** things that may lie more than a hand above or below the building's own floor */
const room = (id: ThingId): number => ROOM[id] ?? 0.3;

/**
 * The things round one building: groups by its left, right or back wall (never across the door), placed by a hash of its id,
 * the same for ever. `ext` is the mesh's own reach [x0, x1, z0, z1].
 */
export function thingsOf(kind: BuildingKind, id: number, era: number, ext: [number, number, number, number]): Placed[] {
  const out: Placed[] = [], home = DWELL.has(kind);
  const groups = home ? (hashFloat(id, 0x91a) < 0.72 ? [household(era, hashFloat(id, 0x91b))] : []) : workplace(kind, era, hashFloat(id, 0x91c));
  const open = kind === 'market' || kind === 'pen' || kind === 'dock';
  let side = Math.floor(hashFloat(id, 0x91d) * 2);
  groups.forEach((g, gi) => {
    // 0 left, 1 right, then the back: a workplace keeps its groups by the sides, toward the front, where the work is done
    const s = gi === 2 ? 2 : side; side = 1 - side;
    const deep = ext[3] - ext[2], wide = ext[1] - ext[0];
    let run = s === 2 ? -0.25 * wide : ext[3] - Math.min(1.2, deep * 0.25);
    g.forEach((t, k) => {
      const q = room(t), h = (n: number): number => hashFloat(id, gi * 16 + k, n);
      const off = (open ? 0.5 : 0.25) + q + h(0x921) * 0.25;
      let x = s === 0 ? ext[0] - off : s === 1 ? ext[1] + off : run + q, z = s === 2 ? ext[2] - off : run - q;
      let yaw = h(0x922) * Math.PI * 2, up = 0;
      const wallYaw = s === 2 ? Math.PI / 2 : 0;
      // long things lie along the wall; a shield and spears lean on it; an anvil sits on a stump
      if (['cart', 'rowboat', 'plough', 'trough', 'log', 'stall', 'bellows', 'mossrock'].includes(t)) yaw = wallYaw + (h(0x922) - 0.5) * 0.35 + (h(0x923) < 0.5 ? Math.PI : 0);
      if (t === 'stall') yaw = wallYaw + (s === 0 ? Math.PI : 0);
      if (t === 'shield' || t === 'spear') { x = s === 0 ? ext[0] - 0.14 : s === 1 ? ext[1] + 0.14 : run + q; z = s === 2 ? ext[2] - 0.14 : run - q; yaw = s === 2 ? Math.PI / 2 : 0; }
      if (t === 'rowboat') { z = ext[2] - 3.4; x = s === 0 ? ext[0] - 1.6 : ext[1] + 1.6; yaw = (h(0x922) - 0.5) * 0.8; }
      if (t === 'anvil') { out.push({ id: 'stump', x, z, yaw, k: 1, up: 0 }); up = 0.44; }
      out.push({ id: t, x, z, yaw, k: 0.92 + 0.16 * h(0x924), up });
      if (s === 2) run += 2 * q + 0.08; else run -= 2 * q + 0.08;
    });
  });
  return out;
}

/** where a yard prop of the kit gives way to the things (the rest of a yard: fence, garden, washing, racks, wood stays) */
export const REPLACED: ReadonlySet<string> = new Set(['barrels', 'cart']);
/** how near (m) the full mesh is drawn, and how far a thing of this size is drawn at all (2 pixels of a 1080-line picture) */
export const thingNear = (long: number): number => 14 + long * 9;
export const thingFar = (long: number): number => Math.min(900, long * 460);
