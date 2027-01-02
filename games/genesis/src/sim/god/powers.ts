// GENESIS — powers (CONTRACT.md §11.1, §16): powers.json is the player-facing catalogue — every power with its
// category, icon, radial ring, gesture, command + default parameters, a parameter schema for the UI, synonyms for the
// parser, and its restraint cost / cooldown and what witnesses make of it. The palette, the radial menu, gesture
// casting and the freeform parser are generated from it (query 'powers'); a power is data plus, if new, one handler.
//
// This module validates the catalogue against the command registry (every power has a handler, every parameter it
// shows exists on that command), resolves a command back to its power (restraint costs, automatic witnessing), and
// installs the registry hooks that make EVERY god act witnessed and, in restraint mode, paid for.

import type { Universe } from '../world/universe.ts';
import type { Planet } from '../world/planet.ts';
import type { ActGate, Command, CommandResult } from '../types.ts';
import type { Content, PowerDef } from '../content.ts';
import type { CommandRegistry, Args } from './commands.ts';
import { witnessCounter } from '../people/culture.ts';
import { godAct, restraintCheck } from './belief.ts';
import { actor, unwell } from './util.ts';
import { useAfter } from './consequences.ts';
import { chargeCheck, chargeCommit, reachPowerView, type Charge } from './reach.ts';

/** parameters every command understands without declaring them (places, the world, the actor) */
const UNIVERSAL = new Set(['pos', 'lat', 'lon', 'cell', 'planet', 'god']);

/** problems with the power catalogue against a registry (empty = every power maps to a working handler) */
export function validatePowers(reg: CommandRegistry, c: Content): string[] {
  const out: string[] = [];
  for (const pw of c.powers.list) {
    const sc = reg.schema(pw.command);
    if (!sc) { out.push(`power '${pw.id}': command '${pw.command}' has no handler`); continue; }
    for (const k of [...Object.keys(pw.params ?? {}), ...Object.keys(pw.schema ?? {})]) {
      if (!UNIVERSAL.has(k) && !(k in sc.params)) out.push(`power '${pw.id}': parameter '${k}' is not a parameter of '${pw.command}'`);
    }
  }
  return out;
}

/** the power a command was cast as (the one whose defaults it matches best) */
export function powerOf(c: Content, cmd: Command): PowerDef | undefined {
  let best: PowerDef | undefined, bs = -1;
  for (const pw of c.powers.list) {
    if (pw.command !== cmd.k) continue;
    let s = 0;
    for (const [k, v] of Object.entries(pw.params ?? {})) {
      if (cmd[k] === undefined) continue;
      if (cmd[k] === v) s += 2; else s -= 3;
    }
    if (s > bs) { bs = s; best = pw; }
  }
  return best;
}

/** laws of the world that are settings or names, not powers over it: free however they are set (owner 2026-11-16) */
const FREE_LAW = /^(god\.wrath|disasters\.natural|sim\.|restraint\.|reach\.|(planet|star)\.name$)/;
/** a law that a power of its own also changes costs what that power costs (the inspector's sliders, `set gravity to 3`) */
/** the power a law is priced as, by its path (undefined: the general one) */
export const lawPower = (path: string): string | undefined => LAW_AS[path];
const LAW_AS: Record<string, string> = {
  'planet.gravity': 'gravity', 'planet.magnetism': 'magnetism', 'planet.dayHours': 'day-length', 'planet.yearDays': 'year-length', 'planet.axialTilt': 'axial-tilt',
  'planet.sunFrozen': 'freeze-sun', 'planet.seasonPinned': 'hold-season', 'planet.hour': 'set-hour', 'star.luminosity': 'star-brightness', 'star.kind': 'star-kind',
  'star.activity': 'star-flare', 'climate.offset': 'warmth', 'orbit.distance': 'move-world', 'orbit.eccentricity': 'move-world', 'orbit.inclination': 'move-world', 'weather.global': 'world-weather',
};
/** commands the catalogue does not list, and the power each is cast as (its price and standing), with the name a refusal says */
const CAST_AS: Record<string, [id: string, name?: string]> = {
  'terrain.paint-biome': ['paint-biome'], 'terrain.pin-biome': ['pin-biome'], 'agent.teach': ['teach'], 'settlement.teach': ['teach'], 'settlement.advance': ['teach-miracle', 'Lift into the next age'],
  'fire.firestorm': ['disaster-firestorm'], 'terrain.seed-ore': ['mountains', 'Vein of ore'], 'content.material': ['invent-thing', 'Invent a material'], 'content.plant': ['invent-thing', 'Invent a plant'],
  'world.terraform': ['seed-species', 'Bring a world to life'],
};
/** weathers without a power of their own */
const WEATHER_AS: Record<string, string> = { rainbow: 'omen-rainbow', hurricane: 'disaster-hurricane', rain: 'rain', drizzle: 'rain', storm: 'weather-thunderstorm' };

/**
 * The power a command is gated and priced as in a bound world: its own, or, for a command the catalogue does not list,
 * the one that does the same (null: not a power — a setting, a name, the camera). The same act costs the same however it
 * is asked for: the wheel, the palette, a law's slider, a gesture or words.
 */
export function gatePower(c: Content, cmd: Command): PowerDef | undefined {
  const get = (id: string, name?: string): PowerDef | undefined => { const pw = c.powers.find(id); return pw && name && name !== pw.name ? { ...pw, name } : pw; };
  if (cmd.k === 'set') {
    const path = String(cmd.path ?? '');
    if (FREE_LAW.test(path)) return undefined;
    if (path === 'planet.seaLevel') return get(typeof cmd.value === 'number' && cmd.value < 0 ? 'lower-seas' : 'raise-seas');
    if (path.startsWith('planet.atmosphere.')) return get(path.endsWith('.pressure') && Number(cmd.value) <= 0.02 ? 'remove-air' : 'atmosphere');
    return get(LAW_AS[path] ?? (path.startsWith('species.') ? 'species-law' : 'set-law'));
  }
  // (what `planet.set` can change without a power of that command: the orbit, the seas, the clouds)
  if (cmd.k === 'planet.set' && cmd.gravity === undefined && cmd.magnetism === undefined && cmd.spin === undefined && cmd.temperatureOffset === undefined) {
    if (cmd.distance !== undefined || cmd.eccentricity !== undefined) return get('move-world');
    if (cmd.seaLevel !== undefined) return get('raise-seas');
    if (cmd.cloudiness !== undefined) return get('warmth');
  }
  if (cmd.k === 'water.sea-level') return get(Number(cmd.delta) < 0 ? 'lower-seas' : 'raise-seas');
  // the gesture cast: the miracle it draws
  // things made in the Hand cost what the same things cost as a gift
  if (cmd.k === 'hand.grab' && typeof cmd.item === 'string') return get('gift');
  if (cmd.k === 'miracle.cast' && typeof cmd.kind === 'string') { const own = c.powers.list.find((q) => q.command === `miracle.${cmd.kind}`); if (own) return own; }
  if (CAST_AS[cmd.k]) return get(...CAST_AS[cmd.k]);
  // several powers share a command (gravity, spin and warmth are all `planet.set`): the one whose own setting is given
  let best: PowerDef | undefined, bs = -1;
  for (const pw of c.powers.list) {
    if (pw.command !== cmd.k) continue;
    let v = 0;
    for (const [k, q] of Object.entries(pw.params ?? {})) if (cmd[k] !== undefined) v += cmd[k] === q ? 2 : -3;
    for (const k of Object.keys(pw.schema ?? {})) if (cmd[k] !== undefined && !(k in (pw.params ?? {}))) v += 0.01;
    if (v > bs) { bs = v; best = pw; }
  }
  if (best) return best;
  const kind = String(cmd.kind ?? '');
  if (cmd.k === 'weather.paint') return get(WEATHER_AS[kind] ?? 'weather-overcast', WEATHER_AS[kind] ? undefined : c.weather.find(kind)?.name);
  if (cmd.k === 'disaster.spawn') { const d = c.disasters.find(kind); return get(d?.minWrath !== undefined ? 'disaster-comet' : 'disaster-meteor', d?.name); }
  // a kind the catalogue does not list (a new material, a pack's own): as its cheapest sibling
  return c.powers.list.filter((q) => q.command === cmd.k).sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0) || (a.price ?? 0) - (b.price ?? 0))[0];
}

/** the command a power issues, with its defaults and the caller's parameters on top */
export function powerCommand(pw: PowerDef, params: Record<string, unknown> = {}): Command {
  return { k: pw.command, ...(pw.params ?? {}), ...params };
}

/** powers by gesture name (gesture casting) */
export function gesturePowers(c: Content): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const pw of c.powers.list) if (pw.gesture) (out[pw.gesture] ??= []).push(pw.id);
  return out;
}

/** the catalogue for the UI (palette / radial / gesture recogniser), with live enum values resolved */
export function powersQuery(u: Universe, args: Record<string, unknown> = {}): Record<string, unknown>[] {
  return u.content.powers.list.map((pw) => ({
    ...pw,
    ...reachPowerView(u, pw, args),
    // (fix r2 #12, LIVING §3.7: a planet-scale disaster needs the wrath slider at huge — the palette says so)
    ...(pw.command === 'disaster.spawn' && typeof pw.params?.kind === 'string' && u.content.disasters.find(pw.params.kind)?.minWrath !== undefined
      ? { minWrath: u.content.disasters.find(pw.params.kind)!.minWrath } : {}),
    schema: Object.fromEntries(Object.entries(pw.schema ?? {}).map(([k, s]) => [k, { ...s, values: typeof s.values === 'string' ? registryIds(u, s.values) : s.values }])),
  }));
}

function registryIds(u: Universe, name: string): string[] {
  const reg = (u.content as unknown as Record<string, { ids?: () => string[] }>)[name];
  return reg && typeof reg.ids === 'function' ? reg.ids() : [];
}

/** commands that are camera / client / system plumbing, not god acts (never charged, never witnessed) */
// ('time.scale' is the worker's logged speed level — perf/lapse.ts: a speed preset change is not a god act; SIM perf
// push 3)
const PLUMBING = new Set(['focus', 'hand.move', 'hand.pose', 'freeform', 'set', 'meta.restraint', 'meta.reach', 'meta.save', 'meta.load', 'time.speed', 'time.step', 'time.rewind', 'time.edit-past', 'time.scale', 'god.seen']);

// ───────────────────────────── words: what a sentence costs, and what came of it ─────────────────────────────

/**
 * Is it certain that this command will find nothing to act on? Looks at the whole world, reads only, and says yes only
 * when no place on it could give another answer (the handlers look again, and charge nothing for an idle act either).
 */
export function nothingToActOn(u: Universe, p: Planet, c: Command): boolean {
  const ps = p.people, A = ps?.agents, q = c as unknown as Record<string, unknown>;
  if (c.k === 'weather.clear') return !p.weather.length && !p.st.globalWeather;
  if (c.k === 'fire.extinguish') return !p.f.fire.some((v) => v > 0);
  if (!ps || !A) return false;
  if (c.k === 'agent.heal') { const s = typeof q.id === 'number' ? A.slotOf(q.id) : -1; return s >= 0 && !!A.alive[s] && !unwell(A, s); }
  if (c.k === 'life.cull' || c.k === 'life.breed') {
    const sp = q.species ? u.content.animals.idx(String(q.species)) : -1;
    return q.species && sp < 0 ? false : !ps.herds.some((h) => sp < 0 || h.species === sp);
  }
  if (c.k !== 'miracle.heal' && c.k !== 'life.heal' && c.k !== 'life.cure') return false;
  for (let s = 0; s < A.hi; s++) if (A.alive[s] && (c.k === 'life.cure' ? A.disease[s] >= 0 : unwell(A, s))) return false;
  return !ps.herds.some((h) => (h.sick ?? -1) >= 0 || h.hunger > 0.5) && !ps.settlements.some((t) => t.cohort.sick) && (c.k !== 'life.heal' || !p.f.blight.some((v) => v > 0.05));
}

/**
 * The gate of every act a sentence makes, in order, each against what the acts before it leave in the pool (null: not a
 * power, or the world is not bound). Changes nothing.
 */
export function gatePreview(u: Universe, cmds: readonly Command[]): (ActGate | null)[] {
  if (!u.god.bound || !u.god.reach) return cmds.map(() => null);
  let left = u.planets.reduce((a, q) => a + (q.people?.worship[0] ?? 0), 0);
  return cmds.map((c) => {
    const pw = actor(c) === 0 ? gatePower(u.content, c) : undefined;
    if (!pw) return null;
    const p = u.planetFor(c.planet);
    // (as the charge itself sizes a cast: a setting the command names is not the power's own unless it is `radius`, `power`, ...)
    const v = reachPowerView(u, pw, { ...c, ...(p ? { planet: p.id } : {}) }) as unknown as Omit<ActGate, 'id' | 'name'>;
    const g: ActGate = { id: pw.id, name: pw.name, priceNow: v.priceNow, basePrice: v.basePrice, locked: v.locked, affordable: v.affordable, reason: v.reason,
      beyond: v.beyond, clay: v.clay, freeDeed: v.freeDeed, cooldownText: v.cooldownText, readyIn: v.readyIn };
    // (one act alone: in a longer sentence an earlier one may make what a later one acts on)
    if (cmds.length === 1 && p && !g.locked && g.affordable && nothingToActOn(u, p, c)) return { ...g, priceNow: 0, nothing: true };
    if (!g.locked && g.affordable) {
      if (left + 1e-9 < g.priceNow) { g.affordable = false; g.reason = `${pw.name} needs ${g.priceNow} worship; ${Math.round(left * 100) / 100} would be left after the rest.`; }
      else left -= g.priceNow;
    }
    return g;
  });
}

/**
 * Carry out what a sentence was read as. Every act stands on its own: it passes the gate and pays its price, or is
 * refused; what was done is said first, then plainly what was not and why.
 */
export function runWords(u: Universe, reg: CommandRegistry, resolved: readonly Command[]): CommandResult {
  const done: string[] = [], not: string[] = [];
  const created: NonNullable<CommandResult['created']> = [];
  let control: Record<string, number> | undefined;
  let refusal: CommandResult['refusal'];
  let idle = resolved.length > 0;
  for (const c of resolved) {
    const res = reg.dispatch(u, c);
    if (!res.idle) idle = false;
    if (res.msg) { const l = res.ok ? done : not; if (res.ok || !l.includes(res.msg)) l.push(res.msg); } else if (!res.ok) not.push('That could not be done.');
    if (res.created) created.push(...res.created);
    if (res.control) control = { ...(control ?? {}), ...res.control };
    if (res.refusal && !refusal) refusal = res.refusal;
  }
  const msg = [...done, ...(not.length && done.length ? [`Not done: ${not.join(' ')}`] : not)].join(' ');
  return { ok: !not.length, msg, resolved: resolved.slice(), ...(idle ? { idle: true as const } : {}), ...(created.length ? { created } : {}), ...(control ? { control } : {}), ...(refusal ? { refusal } : {}) };
}

/** install the registry hooks: restraint before, witnessing after (idempotent per registry) */
export function installPowerHooks(reg: CommandRegistry): void {
  const marks: number[] = [];
  // POWERS-GROWTH: one charge path. In a bound world god 0 pays through the reach gate (checked here, taken in `after`
  // only when the handler succeeded); rivals, and every god in an unbound world, go through restraintCheck as before.
  // A command a REAL power dispatches itself (an answer firing its deed) is part of the outer act: never gated or
  // charged. Words are not a power: every act a sentence makes stands on its own and pays its own way (audit G1).
  const pend: (Charge | null)[] = [];
  const outer: boolean[] = [];
  // POWERS-GROWTH §2.2 (bound, god 0): a person made by the god's hand starts with no regard for it. The highest agent
  // id before a maker command (-1: not one); whoever is newer afterwards was made by it.
  const made: number[] = [];
  const MAKERS = new Set(['life.spawn-people', 'settlement.introduce', 'settlement.found']);
  const topId = (p: Planet): number => { const A = p.people?.agents; let m = 0; if (A) for (let s = 0; s < A.hi; s++) if (A.alive[s] && A.id[s] > m) m = A.id[s]; return m; };
  reg.before.push((u: Universe, cmd: Command, p: Planet): CommandResult | null => {
    marks.push(witnessCounter.n);
    const nested = outer.includes(true);
    pend.push(null);
    const real = !PLUMBING.has(cmd.k);
    outer.push(real);
    made.push(!nested && u.god.bound && actor(cmd) === 0 && MAKERS.has(cmd.k) && p?.people ? topId(p) : -1);
    // (`set` is plumbing for the witnesses, but in a bound world a law of the world is a power like any other)
    if (!real && !(cmd.k === 'set' && u.god.bound)) return null;
    let why: string | null = null;
    if (u.god.bound && actor(cmd) === 0) {
      if (!nested) {
        const c = chargeCheck(u, cmd, gatePower(u.content, cmd), p);
        if (typeof c === 'string') why = c; else pend[pend.length - 1] = c;
      }
    } else if (real) why = restraintCheck(u, powerOf(u.content, cmd), actor(cmd), p);
    if (why) { marks.pop(); pend.pop(); outer.pop(); made.pop(); return { ok: false, msg: why }; }
    return null;
  });
  reg.after.push((u: Universe, cmd: Command, p: Planet, res: CommandResult, a: Args) => {
    const mark = marks.pop() ?? witnessCounter.n;
    const ch = pend.pop() ?? null;
    outer.pop();
    const top = made.pop() ?? -1;
    // (an act that changed nothing costs nothing and is nothing to anyone)
    if (ch && res.ok && !res.idle) chargeCommit(u, ch, p);
    if (!res.ok || res.idle || PLUMBING.has(cmd.k)) return;
    try {
      u.god.stat('acts');
      // what the act does to the people's lives (consequences.ts): the player's own acts, and no deed an answer sends of itself
      if (actor(cmd) === 0 && !outer.includes(true)) useAfter(u, cmd, p, cmd.k === 'hand.grab' ? undefined : gatePower(u.content, cmd)?.id, a, res);
      // the handler let people see it already: nothing more to do
      if (witnessCounter.n !== mark) return;
      const pw = powerOf(u.content, cmd);
      const w = pw?.witness;
      if (!w) return;
      // an act with a place is seen around it; a world-wide act (air, the star, the laws) by everyone on the world
      const pos = a.pos as number[] | null | undefined;
      const R = pos ? w.radius ?? 500 : Math.PI * p.st.radius * 1.01;
      godAct(u, p, pos ?? [0, 0, 1], R, { help: w.help, harm: w.harm, wonder: w.wonder }, actor(cmd));
    } finally {
      // the made start with nothing toward god 0 (faith, trust, fear 0) and do not inherit the town's faith: the
      // smallest loyalty marks them as already met, so regard.ts freshen leaves them be. They must be won like anyone.
      const A = top >= 0 ? p?.people?.agents : undefined;
      if (A) for (let s = 0; s < A.hi; s++) if (A.alive[s] && A.id[s] > top) { A.faith[s * 4] = 0; A.love[s * 4] = 0; A.fear[s * 4] = 0; A.loyalty[s * 4] = 1e-6; }
    }
  });
}
