// GENESIS — enough is enough (stage 1 TOWN, the hoard): how much of each thing a people keeps, how much room it builds
// for it, and what it does with what it no longer needs. Before, wood, stone and tools were fetched and made for ever and
// a store was dug whenever the last was three quarters full: 274 stores for 32 homes after ten years.

import type { PCtx } from './ctx.ts';
import type { Building, Settlement } from './state.ts';
import { BuildingFlag } from '../types.ts';
import { hashFloat } from '../core/rng.ts';
import { capacity, storeAdd, stored, storeHas } from './store.ts';
import { cohortTotal } from './cohorts.ts';
import { materialItems, removeBuilding } from './buildings.ts';

const people = (x: PCtx, st: Settlement): number => (x.ps.members.get(st.id)?.length ?? 0) + cohortTotal(st);

/** units of item `it` a people of `P` keeps before it stops bringing in or making more (food is never counted) */
export function keeps(x: PCtx, it: number, P: number): number {
  const def = x.c.items.list[it];
  const t = def.tags;
  // (a winter's fires, and timber for the next house)
  if (t.includes('fuel')) return 30 + 2.5 * P;
  if (t.includes('tool') || t.includes('weapon') || t.includes('clothing')) return 4 + 0.6 * P;
  if (t.includes('building') || t.includes('metal') || t.includes('alloy')) return 40 + 0.8 * P;
  return 20 + 0.6 * P;
}

/** the store holds all it needs of an item (never true of food) */
export function plenty(x: PCtx, st: Settlement, it: number, P = people(x, st)): boolean {
  if (x.info[st.species].edible[it] > 0 || x.c.items.list[it].food) return false;
  return storeHas(st, it) >= keeps(x, it, P);
}

/** room (units) a people of this size needs: its goods, and its food — a harvest keeps a farming people through the year */
export function roomNeeded(x: PCtx, st: Settlement): number {
  const P = people(x, st);
  return 120 + P * (st.fields.length ? 46 : 28);
}

/** another store is wanted: the ones there are filling and there is less room than the people need */
export function storeWanted(x: PCtx, st: Settlement): boolean {
  const cap = capacity(x, st);
  // (what stands outside a full store rots, food first: a people whose goods overflow builds beyond its need)
  const have = stored(st), need = roomNeeded(x, st);
  return (have > cap * 0.75 && cap < need) || (have > cap * 0.95 && cap < need * 1.6);
}

const give = (x: PCtx, st: Settlement, b: Building, share: number): void => {
  for (const [it, q] of materialItems(x, b.material)) storeAdd(x, st, it, Math.floor(q * b.delivered * share));
};

/**
 * Daily: what nobody needs is taken apart. A ruin of the town's own is cleared some weeks after it fell, part of its
 * material used again; a store that stands over the need (an older save's hundreds) is taken down, the most worn first,
 * one every other day; a hut is when its people have moved to a house. Returns true when something was.
 */
export function clearAway(x: PCtx, st: Settlement): boolean {
  const members = x.ps.members.get(st.id)?.length ?? 0;
  if (members < 6 || st.besieged >= 0) return false;
  const day = Math.floor(x.tick / x.day);
  const L = x.c.buildings.list;
  for (const b of x.ps.of(st.id)) {
    // (a struck tower is a landmark: it stays)
    if (!(b.flags & BuildingFlag.ruined) || L[b.type].function === 'wonder') continue;
    if (hashFloat(b.id, day, 0x2c1ea) > 0.05) continue;
    give(x, st, b, 0.25);
    removeBuilding(x, b);
    return true;
  }
  if ((day + st.id) % 2) return false;
  const cap = capacity(x, st), need = roomNeeded(x, st);
  let worst: Building | null = null;
  for (const b of x.ps.of(st.id)) {
    const d = L[b.type];
    if (d.function !== 'store' || b.progress < 1 || b.flags & BuildingFlag.ruined) continue;
    if (cap - d.storage < need * 1.1 || stored(st) > (cap - d.storage) * 0.8) continue;
    if (!worst || d.storage < L[worst.type].storage || (d.storage === L[worst.type].storage && b.damage > worst.damage)) worst = b;
  }
  if (worst) { give(x, st, worst, 0.5); removeBuilding(x, worst); return true; }
  return clearHut(x, st);
}

const POOR = new Set(['lean-to', 'hut']);
/** a people that builds houses leaves its huts: one is taken down when it is empty and there are beds enough without it */
function clearHut(x: PCtx, st: Settlement): boolean {
  let beds = 0;
  const L = x.c.buildings.list;
  const homes = x.ps.of(st.id).filter((b) => b.progress >= 1 && !(b.flags & BuildingFlag.ruined) && L[b.type].provides.includes('shelter') && L[b.type].capacity > 0);
  for (const b of homes) beds += L[b.type].capacity;
  const P = people(x, st);
  const used = new Set(st.households.filter((h) => h.members.length).map((h) => h.home));
  for (const b of homes) {
    if (!POOR.has(L[b.type].id) || beds - L[b.type].capacity < P * 1.1 + 2 || used.has(b.id)) continue;
    give(x, st, b, 0.5);
    removeBuilding(x, b);
    return true;
  }
  return false;
}

/** with everyone housed and nothing else to build: is a house wanted in place of a hut? */
export function betterHomeWanted(x: PCtx, st: Settlement): boolean {
  const L = x.c.buildings.list;
  return x.ps.of(st.id).some((b) => b.progress >= 1 && !(b.flags & BuildingFlag.ruined) && POOR.has(L[b.type].id));
}

/** families in huts move to an empty house (daily; the hut is taken down after: clearAway) */
export function moveUp(x: PCtx, st: Settlement): void {
  const L = x.c.buildings.list;
  const living = new Map<number, number>();
  for (const h of st.households) if (h.home >= 0) living.set(h.home, (living.get(h.home) ?? 0) + h.members.length);
  for (const h of st.households) {
    const from = h.home >= 0 ? x.ps.building(h.home) : undefined;
    if (!from || !POOR.has(L[from.type].id) || !h.members.length) continue;
    const to = x.ps.of(st.id).find((b) => b.progress >= 1 && !(b.flags & BuildingFlag.ruined) && (L[b.type].id === 'house' || L[b.type].id === 'longhouse')
      && L[b.type].capacity - (living.get(b.id) ?? 0) >= h.members.length);
    if (!to) continue;
    h.home = to.id;
    to.household = h.id;
    living.set(to.id, (living.get(to.id) ?? 0) + h.members.length);
    for (const id of h.members) { const s = x.A.slotOf(id); if (s >= 0) x.A.home[s] = to.id; }
    return;
  }
}
