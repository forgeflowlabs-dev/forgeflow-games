// GENESIS — what free acts may win (stage 1, gate lane, round 3; owner: "slow realistic pacing"). In a world bound to
// belief the basic powers cost nothing, so nothing but this bounds what they earn: thirty strokes an hour won a town in
// six, one loaf earned what twenty did, and a storm called and sent away again was a wonder twice.
//
// One rule around every act of the player's, whatever path its faith, trust or fear takes (the sight of it, the touch,
// what the spell does, a prayer heard): hearts are noted before and looked at after.
//   - an act that failed or changed nothing wins nothing;
//   - a free act wins in the measure of what it did (one loaf is not twenty, a spot of hail is no hailstorm), and putting
//     right what the god itself did in the last days (its own storm sent away, the one it struck healed) wins nothing;
//   - what all free acts together win of a town's faith, trust and fear comes out of one store each, which a day's real
//     help does not empty and which fills again slowly.
// What an act costs hearts is never touched, nor what paid acts win. Story answers, promises and the tower are not casts.
// State: god.rel.favour (optional in the save). Rivals and unbound worlds never come here.

import type { Universe } from '../world/universe.ts';
import type { Planet } from '../world/planet.ts';
import type { Command, CommandResult } from '../types.ts';
import type { Args, CommandRegistry } from './commands.ts';
import type { RelState } from './state.ts';
import { distM } from '../people/world.ts';
import { relOf, relKey } from './regard.ts';
import { actor } from './util.ts';

export const FAVOUR = {
  /** the most a town's mean faith, trust and fear can rise by one free act when nothing was won of it lately */
  most: [0.17, 0.34, 0.35] as const,
  /** the more was won lately, the less the next one wins: at this much, nothing */
  tired: [0.12, 0.26, 0.28] as const,
  /** how much of it comes back in a day */
  daily: [0.045, 0.075, 0.07] as const,
  /** a gift of this many is a full gift */
  gift: 20,
  /** days the god's own harm is remembered: making it good again is no favour */
  own: 3,
};

type Favour = NonNullable<RelState['favour']>;
/** commands that are no cast: looking, the pace of time, and what the world itself asked the god */
const NO_CAST = new Set(['focus', 'hand.move', 'hand.pose', 'freeform', 'set', 'meta.restraint', 'meta.reach', 'meta.save', 'meta.load', 'time.speed', 'time.step', 'time.rewind', 'time.edit-past', 'time.scale', 'god.seen']);
const STORY = /^(moment|covenant|tower|defiance)\./;
/** how large a cast was, against its usual size */
const SIZES = ['radius', 'duration', 'intensity', 'strength', 'density', 'count', 'power', 'amount'] as const;

interface Frame { u: Universe; p: Planet; at: number; n: number; id: Int32Array; v: Float32Array; sky: Set<number>; pool: number }
const frames: Frame[] = [];

/** is an act of the player's open now? (one left open by a fault in another tick or world is dropped) */
function inside(u: Universe): boolean {
  const f = frames[frames.length - 1];
  if (f && (f.u !== u || f.at !== u.tick)) frames.length = 0;
  return frames.length > 0;
}

const poolOf = (u: Universe): number => { let w = 0; for (const p of u.planets) w += p.people?.worship[0] ?? 0; return w; };

function open(u: Universe, p: Planet): Frame {
  const A = p.people?.agents, n = A?.hi ?? 0;
  const f: Frame = { u, p, at: u.tick, n, id: new Int32Array(n), v: new Float32Array(n * 5), sky: new Set(p.weather.map((w) => w.id)), pool: poolOf(u) };
  if (A) for (let s = 0; s < n; s++) {
    f.id[s] = A.alive[s] ? A.id[s] : -1;
    f.v[s * 5] = A.faith[s * 4]; f.v[s * 5 + 1] = A.love[s * 4]; f.v[s * 5 + 2] = A.fear[s * 4]; f.v[s * 5 + 3] = A.health[s]; f.v[s * 5 + 4] = A.disease[s];
  }
  frames.push(f);
  return f;
}

function close(f: Frame): void { const i = frames.lastIndexOf(f); if (i >= 0) frames.splice(i, 1); }

/** how much of a full gift `q` things are (1 from twenty on) */
export function giftSize(q: number): number {
  return q >= FAVOUR.gift ? 1 : Math.pow(Math.max(0, q) / FAVOUR.gift, 0.6);
}

/** the size of a cast against the usual one, 0..1 */
function sizeOf(r: CommandRegistry, cmd: Command, a: Args): number {
  if (cmd.k === 'settlement.gift') { let q = 0; for (const v of Object.values((a.items ?? {}) as Record<string, unknown>)) q += Math.max(0, Number(v) || 0); return giftSize(q); }
  const sc = r.schema(cmd.k)?.params ?? {};
  let k = 1;
  for (const name of SIZES) {
    const d = sc[name]?.default, v = a[name];
    if (typeof d === 'number' && d > 0 && typeof v === 'number' && v >= 0 && v < d) k *= v / d;
  }
  return Math.sqrt(k);
}

const favourOf = (u: Universe): Favour => (relOf(u).favour ??= { towns: {} });

/** the share (0..1) of what an act put right that the god had not done itself; 1 when it put nothing right */
function notOwn(f: Frame, cmd: Command | null, a: Args | null): number {
  const { u, p } = f, A = p.people?.agents, F = u.god.rel?.favour;
  if (!F || !A) return 1;
  let all = 0, own = 0;
  for (let s = 0; s < f.n; s++) {
    if (f.id[s] < 0 || !A.alive[s] || A.id[s] !== f.id[s]) continue;
    if (A.health[s] > f.v[s * 5 + 3] + 1e-4) { all++; if ((F.hurt?.[f.id[s]] ?? -1) > u.tick) own++; }
    const was = f.v[s * 5 + 4];
    if (was >= 0 && A.disease[s] < 0) { all++; if ((F.ill?.[was] ?? -1) > u.tick) own++; }
  }
  const now = new Set(p.weather.map((w) => w.id));
  for (const id of f.sky) if (!now.has(id)) { all++; if (F.sky?.includes(id)) own++; }
  if (cmd?.k === 'fire.extinguish' && Array.isArray(a?.pos)) { all++; if (F.fires?.some((q) => q.until > u.tick && q.p === p.id && distM(p, q.pos, a!.pos as number[]) < 1000 + Number(a!.radius ?? 0))) own++; }
  const t = cmd?.k === 'hand.stroke' ? cmd.target as { id?: number } | undefined : undefined;
  if (t && (F.hurt?.[Number(t.id)] ?? -1) > u.tick) { all++; own++; }
  return all ? 1 - own / all : 1;
}

/** what the god did itself, to be known again when it puts it right */
function mark(f: Frame, cmd: Command | null, a: Args | null): void {
  const { u, p } = f, A = p.people?.agents;
  const day = Math.round(p.st.dayHours * 60), until = u.tick + FAVOUR.own * day;
  const made = p.weather.filter((w) => !f.sky.has(w.id)).map((w) => w.id);
  if (made.length) { const F = favourOf(u); F.sky = [...(F.sky ?? []), ...made].slice(-24); }
  if (A) for (let s = 0; s < f.n; s++) {
    if (f.id[s] < 0 || !A.alive[s] || A.id[s] !== f.id[s]) continue;
    if (A.health[s] < f.v[s * 5 + 3] - 0.01) { const F = favourOf(u); (F.hurt ??= {})[f.id[s]] = until; }
    if (A.disease[s] >= 0 && f.v[s * 5 + 4] < 0) { const F = favourOf(u); (F.ill ??= {})[A.disease[s]] = until + FAVOUR.own * day; }
  }
  if (cmd && /^(fire\.(ignite|firestorm)|miracle\.(lightning|fireball|storm))$/.test(cmd.k) && Array.isArray(a?.pos)) {
    const F = favourOf(u), q = a!.pos as number[];
    F.fires = [...(F.fires ?? []).filter((x) => x.until > u.tick), { p: p.id, pos: [q[0], q[1], q[2]] as [number, number, number], until }].slice(-12);
  }
  const F = u.god.rel?.favour;
  for (const m of [F?.hurt, F?.ill]) if (m) for (const k of Object.keys(m)) if (m[k] <= u.tick) delete m[k];
}

/** hearts that rose in the act keep the share `k` of it, and no more than the town's store of free favour still holds */
function settle(f: Frame, k: number, store: boolean): void {
  const { u, p } = f, ps = p.people, A = ps?.agents;
  if (!ps || !A) return;
  const V = [A.faith, A.love, A.fear];
  const rose = new Map<number, [number, number, number]>();
  for (let s = 0; s < f.n; s++) {
    if (f.id[s] < 0 || !A.alive[s] || A.id[s] !== f.id[s]) continue;
    for (let j = 0; j < 3; j++) {
      const up = V[j][s * 4] - f.v[s * 5 + j];
      if (up <= 0) continue;
      const sid = A.settlement[s];
      let r = rose.get(sid); if (!r) rose.set(sid, (r = [0, 0, 0]));
      r[j] += up;
    }
  }
  if (!rose.size) return;
  const day = Math.max(60, p.st.dayHours * 60), share = new Map<number, [number, number, number]>();
  for (const [sid, r] of [...rose].sort((q, w) => q[0] - w[0])) {
    const o: [number, number, number] = [k, k, k];
    if (store && sid >= 0 && k > 0) {
      const all = favourOf(u).towns, key = relKey(p.id, sid), was = all[key], n = Math.max(1, ps.members.get(sid)?.length ?? 1);
      const used = [0, 1, 2].map((j) => Math.max(0, (was?.u[j] ?? 0) - ((u.tick - (was?.at ?? u.tick)) / day) * FAVOUR.daily[j]));
      for (let j = 0; j < 3; j++) {
        const want = (r[j] / n) * k, may = Math.max(0, Math.min(want * (1 - used[j] / FAVOUR.tired[j]), FAVOUR.most[j] - used[j]));
        if (want > 1e-9) o[j] = k * (may / want);
        used[j] = Math.round((used[j] + may) * 1e5) / 1e5;
      }
      all[key] = { u: used as [number, number, number], at: u.tick };
    }
    share.set(sid, o);
  }
  for (let s = 0; s < f.n; s++) {
    if (f.id[s] < 0 || !A.alive[s] || A.id[s] !== f.id[s]) continue;
    const o = share.get(A.settlement[s]);
    if (o) for (let j = 0; j < 3; j++) { const was = f.v[s * 5 + j], up = V[j][s * 4] - was; if (up > 0 && o[j] < 1) V[j][s * 4] = was + up * o[j]; }
  }
}

/** something a free act brings about later (a thing let fall lands, a word of a prophet comes true): out of the same store */
export function freely<T>(u: Universe, p: Planet, fn: () => T): T {
  if (!u.god.bound || inside(u)) return fn();
  const f = open(u, p);
  try { return fn(); } finally { close(f); mark(f, null, null); settle(f, 1, true); }
}

/** around every command: pushed last, so that nothing is won after it has looked (god/index.ts) */
export function installFavour(r: CommandRegistry): void {
  const mine: (Frame | null)[] = [];
  r.before.push((u: Universe, cmd: Command, p: Planet) => {
    mine.push(!u.god.bound || actor(cmd) !== 0 || NO_CAST.has(cmd.k) || inside(u) ? null : open(u, p));
    return null;
  });
  r.after.push((u: Universe, cmd: Command, _p: Planet, res: CommandResult, a: Args) => {
    const f = mine.pop();
    if (!f) return;
    close(f);
    if (!res.ok || res.idle) { settle(f, 0, false); return; }
    const free = poolOf(u) >= f.pool - 1e-9 && !STORY.test(cmd.k);
    if (free) settle(f, sizeOf(r, cmd, a) * notOwn(f, cmd, a), true);
    mark(f, cmd, a);
  });
}
