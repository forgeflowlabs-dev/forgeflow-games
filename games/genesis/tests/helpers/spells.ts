// Stage 1, lane spells: every real spell of powers.json cast once, validly, on a belief-bound world with two living towns,
// and what became of the people against the same world where nothing was cast. Shared by tests/spells-use.test.ts and
// _harness/probes/spells-use.ts (the table of the report).
import { twoTowns } from './god.ts';
import { Sim } from '../../src/sim/sim.ts';
import { NEEDS, type PowerDef } from '../../src/sim/content.ts';
import { BuildingFlag } from '../../src/sim/types.ts';
import { foodDays } from '../../src/sim/people/store.ts';
import { makeCtx } from '../../src/sim/people/ctx.ts';
import { interrupt } from '../../src/sim/people/people.ts';
import { USE } from '../../src/sim/god/consequences.ts';
import type { Command } from '../../src/sim/types.ts';

/** not spells over the world: the clock, the saves, the settings, names, the god's own body and Hand, rivals, the answers to a story */
export const NOT_SPELLS = new Set(`speed step rewind edit-past save load resume restraint natural-disasters wrath rename-person rename-settlement possess possess-move
 possess-act rival rival-remove grab throw release place drop slap stroke answer-prayer tower-confuse tower-strike tower-warn tower-let vow-no-flood vow-spare-the-many
 vow-gentle vow-warn-first vow-none answer-wrath answer-mercy answer-sign answer-patience disciple-order prophet-abandon recall-ship destroy-ship launch-ship`.split(/\s+/).filter(Boolean));
/** they end worlds or whole peoples by design: nobody asks whether they are felt, and some leave no town to measure */
export const ENDERS = new Set(['erase-world', 'crack-world', 'moon-fall', 'remove-air', 'birth-world']);

const P = (s: Sim) => s.u.planets[0];
let cache: { bytes: Uint8Array; aru: number; lune: number; hesh: number } | null = null;
export function base(): { bytes: Uint8Array; aru: number; lune: number; hesh: number } {
  if (!cache) {
    const t = twoTowns(), s = t.sim;
    s.applyNow({ k: 'meta.reach', bound: true } as never);
    s.u.god.reach!.tier = 4;
    P(s).people.worship[0] = 1e6;
    s.step(30);
    cache = { bytes: s.save(), aru: t.st.id, lune: t.lune.id, hesh: t.hesh };
  }
  return cache;
}
const off = (a: ArrayLike<number>, m: number, r: number): number[] => {
  const d = a[1]; let t = [-a[0] * d, 1 - a[1] * d, -a[2] * d]; const l = Math.hypot(...t); t = t.map((v) => v / l);
  const an = m / r; return [0, 1, 2].map((i) => a[i] * Math.cos(an) + t[i] * Math.sin(an));
};
const MORE: Record<string, Record<string, unknown>> = {
  'set-hour': { hour: 0 }, 'day-length': { hours: 40 }, 'year-length': { days: 24 }, 'axial-tilt': { degrees: 50 }, atmosphere: { o2: 0.1 }, 'star-kind': { kind: 'M' }, 'star-brightness': { luminosity: 1.4 },
  gravity: { gravity: 20 }, magnetism: { magnetism: 0 }, spin: { spin: 60 }, warmth: { temperatureOffset: 8 }, 'move-world': { distance: 1.4 }, 'seed-species': { species: 'rabbit' }, plant: { species: 'berry-bush' },
  'paint-biome': { biome: 'desert' }, animals: { species: 'deer' }, breed: { species: 'deer' }, cull: { species: 'deer' }, extinct: { species: 'deer' }, 'invent-animal': { name: 'zebra', like: 'wild-horse' },
  gift: { items: { bread: 20 } }, teach: { knowledge: 'iron-smelting', force: true }, 'introduce-item': { item: 'rope', qty: 10 }, 'introduce-idea': { idea: 'writing', force: true }, 'introduce-artifact': { artifact: 'telescope', qty: 1 },
  'introduce-animal': { animal: 'goat', qty: 6 }, 'introduce-crop': { crop: 'rice' }, 'introduce-disease': { disease: 'wasting-cough', qty: 3 }, 'introduce-people': { people: 'plains-folk', qty: 6 }, 'introduce-substance': { substance: 'iron' },
  withdraw: { item: 'wood' }, 'invent-thing': { name: 'starwood' }, 'invent-idea': { name: 'night singing' }, 'invent-weather': { name: 'glass rain' }, cast: { kind: 'food' }, 'set-law': { path: 'climate.offset', value: 9 },
  'species-law': { value: 3 }, 'give-law': { law: 'peace' }, repeal: { law: 'peace' }, forbid: { knowledge: 'bows' }, build: { type: 'shrine' }, role: { role: 'priest' }, omen: { kind: 'comet' }, 'sacred-place': { kind: 'grove' },
  'sacred-animal': { animal: 'deer' }, 'sway-belief': { feeling: 'love' }, 'hold-season': { season: 'winter' }, 'world-weather': { kind: 'storm' }, wind: { from: 'north', strength: 25 }, 'prophet-foretell': { what: 'rain' }, 'raise-seas': {}, 'move-disaster': {},
};
type Cmd = Record<string, unknown> & { k: string };
export function castOf(def: PowerDef, s: Sim): Cmd {
  const b = base(), p = P(s), a = [...p.people.settlement(b.aru)!.pos], L = [...p.people.settlement(b.lune)!.pos], R = p.st.radius;
  const c: Cmd = { k: def.command, ...def.params }, sc = def.schema as Record<string, unknown>;
  if (sc.pos) c.pos = a;
  if (sc.settlement) { c.settlement = b.aru; if (def.target === 'settlement') delete c.pos; }
  if (sc.other) c.other = b.lune;
  if (sc.id && def.target === 'agent') c.id = b.hesh;
  if (sc.agent) c.agent = b.hesh;
  Object.assign(c, MORE[def.id] ?? {});
  if (def.id === 'mountains' || def.id === 'river') { c.pos = off(a, 900, R); c.to = off(a, 2600, R); }
  if (def.id === 'pave') c.to = L;
  if (def.id === 'tsunami-wave') { c.toward = a; c.pos = off(a, 1200, R); }
  if (def.id === 'move-person') c.pos = L;
  if (def.id === 'found') c.pos = off(a, 3000, R);
  if (def.id === 'move-settlement') c.to = off(a, 4000, R);
  if (def.id === 'move-disaster') c.to = off(a, 2500, R);
  if (/^(scale|move|freeze|cancel)-disaster$/.test(def.id)) { c.id = s.u.god.disasters[0]?.id; delete c.pos; }
  if (def.id === 'scale-disaster') c.factor = 2;
  if (def.id === 'merge') { c.settlement = Math.max(...p.people.settlements.map((q) => q.id)); c.other = b.aru; delete c.pos; }
  if (def.id === 'add-moon') delete c.pos;
  // (a planet-scale disaster is refused below huge)
  if (def.command === 'disaster.spawn' && s.u.content.disasters.find(String(def.params.kind))?.minWrath) c.wrath = 0.85;
  return c;
}
const TORNADO = [{ k: 'disaster.spawn', kind: 'tornado', pos: 'A' }];
/** the town stands 0.6 m above the sea: these would only drown it, and the sea would do the proving */
const HIGH = [{ k: 'terrain.raise', pos: 'A', radius: 900, strength: 60 }];
const PRE: Record<string, Cmd[]> = {
  'cancel-disaster': TORNADO, 'scale-disaster': TORNADO, 'move-disaster': TORNADO, 'freeze-disaster': TORNADO, smooth: HIGH, roughen: HIGH, lower: HIGH, 'paint-biome': HIGH, merge: [{ k: 'settlement.split', settlement: 'a' }], 'prophet-foretell': [{ k: 'prophet.call', agent: 'H' }], repeal: [{ k: 'settlement.law', settlement: 'a', law: 'peace' }],
  peace: [{ k: 'settlement.start-war', settlement: 'a', other: 'l' }], extinguish: [{ k: 'fire.ignite', pos: 'A' }], cure: [{ k: 'settlement.introduce', settlement: 'a', disease: 'wasting-cough', qty: 6 }],
  // (a healing that finds nobody hurt and a clearing of a clear sky do nothing and say so, since 2027-01-02)
  'heal-person': [{ k: 'wound' }], 'heal-area': [{ k: 'wound' }], 'heal-miracle': [{ k: 'wound' }], 'clear-skies': [{ k: 'weather.paint', kind: 'storm', pos: 'A' }],
};
/** the grown and the small of both towns hurt and worn out */
export function wound(s: Sim): void {
  const A = P(s).people.agents, N = NEEDS.length;
  for (let i = 0; i < A.hi; i++) if (A.alive[i]) { A.health[i] = Math.min(A.health[i], 0.5); for (let j = 0; j < 4; j++) A.needs[i * N + j] = Math.min(A.needs[i * N + j], 0.4); }
}
/** the world ready for a spell: what it needs to act on is there already (a fire to put out, a sickness to cure) */
export function ready(id: string): Sim {
  const b = base(), s = Sim.load(b.bytes), at = [...P(s).people.settlement(b.aru)!.pos];
  for (const q0 of PRE[id] ?? []) {
    if (q0.k === 'wound') { wound(s); continue; }
    const q = Object.fromEntries(Object.entries(q0).map(([k, v]) => [k, v === 'A' ? at : v === 'H' ? b.hesh : v === 'a' ? b.aru : v === 'l' ? b.lune : v])) as Cmd;
    const r = s.applyNow(q as Command); if (!r.ok) throw new Error(`${id}: ${q.k}: ${r.msg}`);
  }
  if (PRE[id]) s.step(10);
  return s;
}
export const preKey = (id: string): string => JSON.stringify(PRE[id] ?? []);

/** how the people are: means over everyone alive; the stores for each head; the fields and the ground at the towns */
export function people(s: Sim): Record<string, number> {
  const p = P(s), ps = p.people, A = ps.agents, x = makeCtx(s.u, p), o: Record<string, number> = { pop: A.count, ruined: ps.buildings.filter((q) => q.flags & BuildingFlag.ruined).length };
  let n = 0, sick = 0; const acc: Record<string, number> = { health: 0, faith: 0, trust: 0, fear: 0 };
  for (const k of NEEDS) acc[k] = 0;
  for (let i = 0; i < A.hi; i++) if (A.alive[i]) {
    n++; if (A.disease[i] >= 0) sick++;
    acc.health += Math.min(1, A.health[i]); acc.faith += A.faith[i * 4]; acc.trust += A.love[i * 4]; acc.fear += A.fear[i * 4];
    NEEDS.forEach((k, j) => { acc[k] += A.needs[i * NEEDS.length + j]; });
  }
  for (const k of Object.keys(acc)) o[k] = acc[k] / Math.max(1, n);
  o.sick = sick;
  let food = 0, wood = 0, other = 0, crop = 0, wet = 0, w = 0;
  const wi = s.u.content.items.idx('wood');
  for (const st of ps.settlements) if (st.fallen < 0) {
    food += foodDays(x, st); wood += st.store[wi] ?? 0;
    for (let i = 0; i < st.store.length; i++) if (i !== wi && !(x.info[st.species].edible[i] > 0)) other += st.store[i];
    for (const c of st.fields) crop += p.f.crop[c];
    for (const c of p.cellsNear(st.pos, p.edgeM * 1.1)) { wet += p.f.moisture[c]; w++; }
  }
  o.food = food / Math.max(1, n); o.wood = wood / Math.max(1, n); o.goods = other / Math.max(1, n); o.crop = crop; o.ground = w ? wet / w : 0;
  return o;
}
/**
 * live `ticks` on, and say how the people were over the last whole day of it, hour by hour. (Six hours fell on the morning,
 * when curiosity climbs: a world a few minutes ahead of the other then read as changed, whatever was cast.)
 */
export function live(s: Sim, ticks: number): Record<string, number> {
  if (ticks > 1440) s.step(ticks - 1440);
  const sum: Record<string, number> = {};
  for (let i = 0; i < 24; i++) { s.step(60); const q = people(s); for (const k of Object.keys(q)) sum[k] = (sum[k] ?? 0) + q[k] / 24; }
  return sum;
}
/** the same world with a grain of chance in it (a few people pause for a moment): what a difference is worth nothing below */
export function grain(id: string, k: number): Sim {
  const s = ready(id), p = P(s), x = makeCtx(s.u, p);
  for (let i = k; i < x.A.hi; i += 9) if (x.A.alive[i]) interrupt(x, i);
  return s;
}
/** the smallest difference that counts, whatever the noise */
const LEAST: Record<string, number> = { pop: 0.9, ruined: 0.9, sick: 0.9, food: 0.45, wood: 0.15, goods: 0.33, belonging: 0.05, trust: 0.04, fear: 0.04, safety: 0.025, rest: 0.06, water: 0.06, crop: 0.1, ground: 0.02 };
export function noiseOf(ctl: Record<string, number>, nulls: Record<string, number>[]): Record<string, number> {
  return Object.fromEntries(Object.keys(ctl).map((k) => [k, Math.max(LEAST[k] ?? 0.02, 1.35 * Math.max(...nulls.map((q) => Math.abs(q[k] - ctl[k]))))]));
}
/**
 * the world with nothing cast and what chance makes of it, `ticks` on (one entry a stop): twelve worlds with a grain of
 * chance for the common start, four more for a start of its own. (Three were too few: 7 of 15 worlds where nothing had been
 * cast passed for changed.)
 */
/** `fn` in a game whose spells have lost their consequences (god/consequences.ts USE) */
export function bare<T>(fn: () => T): T {
  const kept = { ...USE };
  for (const k of Object.keys(USE)) delete USE[k];
  try { return fn(); } finally { Object.assign(USE, kept); }
}
/** empty casts: what people do at the sight of ANY act (they look up, and are a little less curious for a day) proves no
 *  use, so it is noise too. An act on the whole world is seen by everyone, and a day's work stands still. */
const LOOK = ['teach', 'give-law', 'sacred-place'], STARE = ['seed-species'];
const known = new Map<string, { c: Record<string, number>[]; n: Record<string, number>[] }>();
export function control(id: string, stops: number[]): { c: Record<string, number>[]; n: Record<string, number>[] } {
  const world = Sim.load(base().bytes).u.content.powers.find(id)?.target === 'planet', key = preKey(id) + stops.join() + world;
  let q = known.get(key);
  if (!q) {
    const run = (s: Sim) => { let t = 0; return stops.map((d) => { const r = live(s, d - t); t = d; return r; }); };
    const plain = preKey(id) === '[]' && !world, c = run(ready(id)), g = Array.from({ length: plain ? 12 : 4 }, (_, i) => run(grain(id, i + 1)));
    if (plain || world) for (const e of world ? STARE : LOOK) g.push(bare(() => { const s = ready(e), r = s.applyNow(castOf(s.u.content.powers.find(e)!, s) as never); if (!r.ok) throw new Error(r.msg); return run(s); }));
    const common = plain ? null : control('rain', stops).n;
    q = { c, n: stops.map((_, i) => { const n = noiseOf(c[i], g.map((w) => w[i])); if (common) for (const k of Object.keys(n)) n[k] = Math.max(n[k], common[i][k]); return n; }) };
    known.set(key, q);
  }
  return q;
}
/** the measures that stand out of the noise, the strongest first */
export function felt(ctl: Record<string, number>, got: Record<string, number>, noise: Record<string, number>): { k: string; d: number; n: number }[] {
  return Object.keys(ctl).map((k) => ({ k, d: got[k] - ctl[k], n: Math.abs(got[k] - ctl[k]) / noise[k] })).filter((q) => q.n > 1).sort((a, b) => b.n - a.n);
}
/** the few left without a measured consequence, each with its reason */
export const QUIET: Record<string, string> = {};
