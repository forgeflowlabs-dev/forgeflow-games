// GENESIS — the people and their god, wired in (LIVING.md §3): the door of the RELATIONSHIP lane.
//
//   commands     prayer.answer, prophet.call / abandon / foretell, god.omen, place.sacred, settlement.sacred; and a
//                `wrath` (and `warning`) on every cast whose harm wrath scales (god/wrath.ts WRATHFUL)
//   acts         every god command is ONE act (god/regard.ts): what its witnesses make of it, its budget, its record;
//                after it, what it was — food, rain, healing, warmth, protection, rebuilding, harm, a sign — answers
//                prayers (god/prayers.ts), fulfils prophecies and confirms, discredits or defends prophets
//                (god/prophets.ts), is read as an omen (god/omens.ts), culls or spares a sacred animal (god/sacred.ts)
//   decisions    (people/hooks.ts godHooks.relation) prayer from faith and hardship, shelter from storms, evacuations,
//                evening worship at dusk, pilgrimages, a prophet's preaching; obedience of the Called by their loyalty
//                (god/disciples.ts); worship by faith, fear and the place (godHooks.worship); temples where faith holds
//   hour / day   prayers raised and lapsed, hardship, evacuations lifted, prophecies due, preaching, pilgrims, holy
//                places harmed, natural omens / persecution, carrying the faith, shrines, pilgrimage seasons, revolt
//                against the Called, migration away from a feared god, offerings and sacrifice, conversion to rivals
//   views        SettlementView.regard / prayers / prophet / sacred, MoverBlock.flags2 (prophet, sheltering, pilgrim,
//                called), Snapshot.regard / wrath; queries regard, prayers, prophets, sacred, omens, sigils

import { circleSpot, freeSpot, doorSpot, seatAt } from '../people/places.ts';
import { REACH, credit, fearTown, offersToday, priceOf, reachPrice, reachView, townReach } from './reach.ts';
import type { CommandRegistry, Args, ParamSchema } from './commands.ts';
import type { Universe } from '../world/universe.ts';
import type { Planet } from '../world/planet.ts';
import type { Settlement } from '../people/state.ts';
import type { PCtx } from '../people/ctx.ts';
import type { TaskSpec } from '../people/tasks.ts';
import type { Command, CommandResult, PlanetSnap } from '../types.ts';
import type { ActInfo } from './prayers.ts';
import { AgentFlag, AgentFlag2 } from '../types.ts';
import { hashFloat } from '../core/rng.ts';
import { makeCtx } from '../people/ctx.ts';
import { DEATH, GODS, NT, ROLE, TASK, TRAIT } from '../people/defs.ts';
import { FAITH, NEED_N } from '../people/needs.ts';
import { godHooks } from '../people/hooks.ts';
import { die } from '../people/lifecycle.ts';
import { moveHousehold } from '../people/culture.ts';
import { interrupt } from '../people/people.ts';
import { storeTake, foodDays } from '../people/store.ts';
import { cohortTotal } from '../people/cohorts.ts';
import { tell } from '../people/story.ts';
import { agentName, settlementRef, vars } from '../people/util.ts';
import { distM, spotInCell, sunElevation } from '../people/world.ts';
import { stormSeverity, planShelter, planEvacuate, OUTDOOR, stormBreaks } from '../people/shelter.ts';
import { strikeHooks } from '../fields/weather.ts';
import { actor, fail, idle, ok } from './util.ts';
import { actHooks, bindUniverse, beginAct, currentAct, endAct, freshen, meansNow, moveSettlement, noteDeath, noteRuined, regardOf, relOf, relStat, srel, type ActCtx } from './regard.ts';
import { castWarning, currentWrath, lethality, popWrath, pushWrath, reach, ruination, wrathLaw, wrathOf, WRATHFUL } from './wrath.ts';
import { answerPrayers, canonicalAnswer, hardshipOf, hearPrayer, latePrayer, prayersHourly, prayersOf } from './prayers.ts';
import { cancelDisaster, effR } from './disasters.ts';
import { godAct } from './belief.ts';
import { exile, prophetOf, prophetOfSettlement, prophetTask, prophetsAct, prophetsDaily, prophetsHourly, prophetsQuery, registerProphetCommands } from './prophets.ts';
import { naturalOmens, omensOfCommand, omensQuery, omensTick, registerOmenCommands } from './omens.ts';
import { pilgrimageDaily, pilgrimTask, registerSacredCommands, sacredAnimalAct, sacredAnimalOf, sacredHourly, sacredQuery } from './sacred.ts';
import { evacuationOf, evacuationsHourly, missionEvacuation } from './precursors.ts';
import { SIGILS } from './miracles.ts';
import { animalDef } from '../life/herds.ts';
import { duskKeep, heartsDaily, heartSigns, heartsQuery, heartView, personHeart, registerArcCommands } from './arc.ts';
import { DEFY, carryMemory, defianceHourly, defianceQuery, defiantView, noteGodStorm, registerDefianceCommands } from './defiance.ts';
import { gatePower } from './powers.ts';
import { freeBlow, holdTowns, mauled, packMade, packStays, pitLeft, roofStayed, stayed } from './mercy.ts';
import { actClosed, breakByCast, covenantDaily, covenantHourly, covenantPrecheck, covenantRefusal, covenantSnap, covenantsQuery, covenantTownView, PROMISED, registerCovenantCommands, underKept } from './covenant.ts';
import { storyHooks, agesQuery, noteGodAct, noteWandering, registerStoryCommands, storyDaily, storyQuery, storySnap } from './story.ts';
import { legendsDaily, toldLine, wordFor } from './legends.ts';
import { leagueDamp, registerTowerCommands, towerDaily, towerTask, towerViews, towersQuery } from './tower.ts';

/** commands that are plumbing, not god acts (no act, no record) */
const PLUMBING = new Set(['focus', 'hand.move', 'hand.pose', 'freeform', 'set', 'meta.restraint', 'meta.save', 'meta.load', 'time.speed', 'time.step', 'time.rewind', 'time.edit-past', 'time.scale', 'god.seen']);

const installedOn: WeakSet<CommandRegistry> = new WeakSet();
/** the WRATHFUL kinds already wrapped per registry (the wrapper adds wrath, warning and covenant once) */
const wrapped: WeakMap<CommandRegistry, Set<string>> = new WeakMap();

// ───────────────────────────── commands and hooks ─────────────────────────────

export function registerRelationship(r: CommandRegistry): void {
  registerProphetCommands(r);
  registerOmenCommands(r);
  registerSacredCommands(r);
  registerArcCommands(r);
  registerTowerCommands(r);
  registerDefianceCommands(r);
  registerCovenantCommands(r);
  registerStoryCommands(r);
  r.register('prayer.answer', ({ u, p, cmd }, a) => {
    if (!p.people) return fail('There is nobody here praying.');
    const st = typeof a.settlement === 'number' ? p.people.settlement(a.settlement) : undefined;
    if (!st || st.fallen >= 0) return fail('Answer whom? Name a settlement ("answer the prayers of Aru").');
    const rel = srel(u, p.id, st.id);
    // (its news still stands on the screen when time ran past it: a prayer lapsed days ago can be answered by its id)
    const late = typeof a.prayer === 'number' && !rel.prayers.some((q) => q.id === a.prayer) ? latePrayer(u, p.id, st.id, a.prayer) : undefined;
    if (!rel.prayers.length) return fail(`${st.name} is not praying for anything now.`);
    const pr = typeof a.prayer === 'number' ? rel.prayers.find((q) => q.id === a.prayer) : rel.prayers.slice().sort((q, w) => w.urgency - q.urgency || q.id - w.id)[0];
    if (!pr) return fail(`${st.name} has no such prayer open.`);
    const res = r.dispatch(u, { ...canonicalAnswer(p, st, pr.kind), god: actor(cmd) });
    if (late) { rel.prayers = rel.prayers.filter((q) => q !== late); if (!res.ok) rel.late = [...(rel.late ?? []), late].slice(-2); }
    if (!res.ok) return fail(`The answer could not be given: ${res.msg}`);
    // (what they asked for is there already: the prayer is heard, and nothing else is done)
    if (res.idle) hearPrayer(makeCtx(u, p), st, pr.id);
    return { ok: true, msg: `You answer ${st.name}'s prayer for ${pr.kind}: ${res.msg}`, created: res.created };
  }, { desc: 'Answer a settlement\'s prayer (its most pressing, or the one named)', category: 'Signs', params: { settlement: { type: 'int', required: true, min: 0 }, prayer: { type: 'int', min: 1 } } });
  // wrath on the casts it scales: `wrath` 0..1 (size words), `warning` (ticks, a disaster's warning phase; 0 none)
  for (const k of WRATHFUL) {
    const h = r.handlerOf(k);
    const sc = r.schema(k);
    if (!h || !sc || wrapped.get(r)?.has(k)) continue;
    (wrapped.get(r) ?? wrapped.set(r, new Set()).get(r)!).add(k);
    const params: Record<string, ParamSchema> = { ...sc.params };
    const ownWrath = 'wrath' in sc.params;
    if (!ownWrath) params.wrath = { type: 'number', min: 0, max: 1, desc: 'how hard it falls: 0 gentle .. 0.3 survivable (the law) .. 1 total' };
    if ((k === 'disaster.spawn' || k === 'water.flood') && !ownWrath) params.warning = { type: 'number', min: 0, max: 10000, desc: 'ticks of warning before it strikes (0 none)' };
    // ARC §4.4: every harmful cast may be sent knowing it breaks the covenant
    params.covenant = { type: 'enum', values: ['keep', 'break'], default: 'keep', desc: 'keep (refused if it would break the covenant) | break' };
    r.register(k, (ctx, a) => {
      // §4.4 pre-check (defiance.answer's wrath is checked on the lightning it sends, with the same covenant word)
      const pre = k === 'defiance.answer' || actor(ctx.cmd) !== 0 ? null : covenantPrecheck(ctx.u, ctx.p, k, a); // (the promise is this god's, not a rival's)
      if (pre && a.covenant !== 'break') return covenantRefusal(ctx.u, ctx.p, k, pre);
      if (ownWrath) {
        const res = h(ctx, a);
        if (pre && res.ok) breakByCast(ctx.u, ctx.p, pre, k, currentAct()?.key ?? '');
        return res;
      }
      if (k === 'miracle.lightning' && actor(ctx.cmd) === 0 && ctx.u.god.bound && (wrathOf(ctx.u, a) ?? 1) <= REACH.wrathFree && Array.isArray(a.pos)) {
        // (a free stroke: once the town has borne its share, light and thunder and nothing more — no harm, no fear)
        const town = freeBlow(ctx.u, ctx.p, -1, a.pos as number[]);
        if (town) {
          ctx.u.emit({ t: 'lightning', planet: ctx.p.id, pos: [...(a.pos as [number, number, number])], a: 1, data: { cell: ctx.p.cellAt(a.pos as number[]), god: 0 } });
          return idle(`The lightning strikes the open ground. ${town} has borne enough for now.`);
        }
      } else if (k !== 'disaster.spawn' && Array.isArray(a.pos)) holdTowns(ctx.u, ctx.p, a.pos as number[], typeof a.radius === 'number' ? a.radius * 1.3 : 60, wrathOf(ctx.u, a), currentAct()?.key ?? `c${ctx.u.tick}`);
      pushWrath(wrathOf(ctx.u, a));
      castWarning.push(typeof a.warning === 'number' ? a.warning : undefined);
      try {
        const res = h(ctx, a);
        if (pre && res.ok) breakByCast(ctx.u, ctx.p, pre, k, currentAct()?.key ?? '');
        return res;
      } finally { castWarning.pop(); popWrath(); }
    }, { ...sc, params });
  }
  // stage 1 (audit G6): the acts outside the wrath law that the promises weigh too take the same `covenant` word
  for (const k of PROMISED) {
    const h = r.handlerOf(k), sc = r.schema(k);
    if (!h || !sc || wrapped.get(r)?.has(k)) continue;
    (wrapped.get(r) ?? wrapped.set(r, new Set()).get(r)!).add(k);
    r.register(k, (ctx, a) => {
      const pre = actor(ctx.cmd) === 0 ? covenantPrecheck(ctx.u, ctx.p, k, a) : null;
      if (pre && a.covenant !== 'break') return covenantRefusal(ctx.u, ctx.p, k, pre);
      const res = h(ctx, a);
      if (pre && res.ok) breakByCast(ctx.u, ctx.p, pre, k, currentAct()?.key ?? '');
      return res;
    }, { ...sc, params: { ...sc.params, covenant: { type: 'enum', values: ['keep', 'break'], default: 'keep', desc: 'keep (refused if it would break the covenant) | break' } } });
  }
  // stage 1: a fire set or a hard sky sent for nothing belongs to the free toll of the town under it (mercy.ts), as a bolt does
  for (const k of ['fire.ignite', 'weather.paint', 'life.spawn-animal', 'water.spring']) {
    const h = r.handlerOf(k), sc = r.schema(k), key = `${k} toll`;
    if (!h || !sc || wrapped.get(r)?.has(key)) continue;
    (wrapped.get(r) ?? wrapped.set(r, new Set()).get(r)!).add(key);
    r.register(k, (ctx, a) => {
      const { u, p, cmd } = ctx;
      if (k === 'life.spawn-animal' || k === 'water.spring') {
        // (a pack of hunters made for nothing is the god's while it lasts, one at a town; water let out where people live may drown them)
        const pw = u.god.bound && actor(cmd) === 0 && Array.isArray(a.pos) ? gatePower(u.content, cmd) : undefined;
        const free = !!pw?.free && priceOf(u, pw, cmd) <= 0, pack = k === 'life.spawn-animal' && u.content.animals.find(String(a.species))?.kind === 'predator';
        const no = free && pack ? packStays(u, p, a.pos as number[]) : null;
        if (no) return idle(no.full ? `The pack keeps away. ${no.town} has borne enough for now.` : `The last pack is still near ${no.town}. Another comes when it is gone.`);
        const res = h(ctx, a);
        if (free && res.ok && pack) for (const c of res.created ?? []) packMade(u, p, c.id);
        if (free && res.ok && !pack && k === 'water.spring') pitLeft(u, p, a.pos as number[], Number(a.radius ?? 60));
        return res;
      }
      if (u.god.bound && actor(cmd) === 0 && Array.isArray(a.pos) && (k === 'fire.ignite' || FREE_SKIES.has(String(a.kind)))) {
        const pw = gatePower(u.content, cmd);
        const town = pw?.free && priceOf(u, pw, cmd) <= 0 ? freeBlow(u, p, -1, a.pos as number[], Number(a.radius ?? 60)) : null;
        if (town) return idle(k === 'fire.ignite' ? `The fire does not take. ${town} has borne enough for now.` : `The sky holds back. ${town} has borne enough for now.`);
      }
      return h(ctx, a);
    }, sc);
  }
  if (installedOn.has(r)) return;
  installedOn.add(r);
  // every god command is one act
  const acts: (ActCtx | null)[] = [];
  r.before.push((u: Universe, cmd: Command) => {
    acts.push(PLUMBING.has(cmd.k) ? null : beginAct(u, { key: `c${u.tick}:${relOf(u).next++}`, god: actor(cmd), what: cmd.k }));
    return null;
  });
  r.after.push((u: Universe, cmd: Command, p: Planet, res: CommandResult, a: Args) => {
    const ctx = acts.pop() ?? null;
    if (!ctx) return;
    try { if (res.ok && !res.idle) afterAct(u, p, cmd, res, a, ctx); } finally { endAct(u, ctx); }
  });
  godHooks.relation = relDecide;
  godHooks.missionEvacuate = missionEvacuate;
  godHooks.worship = worshipYield;
  godHooks.templeWanted = templeWanted;
  godHooks.harmScale = () => { const w = currentWrath(); return w === null ? null : { L: lethality(w), R: reach(w), B: ruination(w), w }; };
  godHooks.noteDeath = noteDeath;
  godHooks.noteRuined = noteRuined;
  godHooks.stay = (x, s, cause) => stayed(x.u, x.p, s, cause);
  godHooks.mauled = (x, s, by) => mauled(x.u, x.p, s, by);
  godHooks.stayRuin = (x, sid, why, pos) => roofStayed(x.u, x.p, sid, why, pos);
  actHooks.harm = delayedHarm;
  actHooks.closed = actClosed;
  storyHooks.told = toldLine;
  if (!strikeHooks.includes(lightningFear)) strikeHooks.push(lightningFear);
}

/**
 * fix r1 #5: a god's disaster or thrown thing that comes to harm a town after the command that sent it (a meteor
 * strikes, a quake shakes) is a harmful act there: it fulfils a prophecy of harm and answers prayers as a command's
 * harm does (LIVING §3.4: "for harm, a harmful act"). Told once per act and settlement by regard.ts endAct.
 */
function delayedHarm(u: Universe, pl: number, sid: number, god: number): void {
  const p = u.planets.find((q) => q.id === pl);
  const st = p?.people?.settlement(sid);
  if (!p || !st || st.fallen >= 0) return;
  const list: ActInfo[] = [{ kind: 'harm', planet: pl, pos: [st.pos[0], st.pos[1], st.pos[2]], radius: 0, god, settlement: sid }];
  answerPrayers(u, p, list);
  prophetsAct(u, p, list);
}

const FREE_SKIES = new Set(['hail', 'thunderstorm', 'storm', 'cold-snap']);

/** what the act was, and what it does to prayers, prophecies, omens and sacred animals */
function afterAct(u: Universe, p: Planet, cmd: Command, res: CommandResult, a: Args, ctx: ActCtx): void {
  if (cmd.k === 'weather.paint') stormSeen(u, p, a, res);
  // ARC §3.2 hurl: the god's storm miracle is a god-0 storm over the towns it reaches while it lasts
  if (cmd.k === 'miracle.storm' && actor(cmd) === 0) {
    const made = res.created?.find((c) => c.kind === 'weather');
    const sys = made ? p.weather.find((q) => q.id === made.id) : undefined;
    if (sys) noteGodStorm(u, p, sys.id, sys.pos, sys.radius, u.tick + (sys.life >= 0 ? sys.life : 7 * 1440));
  }
  const list = actsOf(u, p, cmd, a, ctx);
  list.push(...omensOfCommand(u, p, cmd, res, a, ctx.killed));
  // ARC §5.1 godActs: the god's own command as the Book counts it
  if (actor(cmd) === 0) noteGodAct(u, p, list, ctx.killed);
  if (!list.length) return;
  answerPrayers(u, p, list);
  prophetsAct(u, p, list);
  // (a disaster freed, frozen or moved answers a rain prayer — actsOf — but is no rain falling: freezing the god's own
  // drought must not end it)
  if (!cmd.k.startsWith('disaster.')) relentDroughts(u, p, list);
}

/** (fix r3 #13, owner decision 3: survivable by default; answered prayers) the god's own rain inside its own drought: the
 * god relented. A rain act (a rain miracle, painted rain, an answered rain prayer) that falls within a drought this god
 * sent draws the drought back from it — to clear of the rain's reach and a short walk (400 m) more, or, when that leaves
 * too little (under 300 m: rain at its heart, or the town beside it), ends it. Before, the miracle wetted the ground once
 * while the drought ran on: on the round-2 seed-1 world at year 50 a town whose rain prayers were answered dried out and
 * its daughter 101 m away lost 34 of 35 to thirst. Nature's droughts and another god's are not this god's to relent. */
const DRY = new Set(['drought', 'dust-bowl']);
/** (fix r4 #17) the god ending (drawing back) its own drought is an act everyone under it sees: mercy (help, as much as the
 *  rain that answers a parched town's prayer) and a sign with no harm (wonder), once per drought — before, the relent
 *  credited nobody, and a town whose rain prayer was answered ended its 6 days with less faith and worship than one left
 *  to thirst (fix3 god sessions: faith 0.29-0.38 answered vs 0.72-0.77 ignored, worship lower on 7 of 8 seeds) */
export const RELENT_HELP = 0.7, RELENT_WONDER = 0.45;
function relentDroughts(u: Universe, p: Planet, acts: ActInfo[]): void {
  for (const a of acts) {
    if (a.kind !== 'rain' || a.god < 0) continue;
    const sp = a.settlement >= 0 ? p.people?.settlement(a.settlement)?.pos : undefined;
    const at = a.pos ?? (sp ? [sp[0], sp[1], sp[2]] as [number, number, number] : null);
    for (const d of u.god.disasters.slice()) {
      if (d.planet !== p.id || !DRY.has(d.kind) || d.god !== a.god || d.cause === 'nature') continue;
      if (a.radius !== Infinity) {
        if (!at) continue;
        const dist = distM(p, at, d.pos);
        if (dist > effR(d) + a.radius) continue;
        const keep = dist - a.radius - 400;
        if (keep >= 300) {
          godAct(u, p, d.pos, effR(d), { help: RELENT_HELP / 2, wonder: RELENT_WONDER / 2 }, a.god, 'relent');
          d.radius = Math.min(d.radius, keep / Math.sqrt(Math.max(0.01, d.scale)));
          u.emit({ t: 'disaster.relent', planet: p.id, pos: [d.pos[0], d.pos[1], d.pos[2]], a: Math.round(effR(d)), text: 'the drought draws back from the rain', ref: { kind: 'disaster', id: d.id, planet: p.id }, data: { kind: d.kind } });
          continue;
        }
      }
      godAct(u, p, d.pos, effR(d), { help: RELENT_HELP, wonder: RELENT_WONDER }, a.god, 'relent');
      cancelDisaster(u, d, 'relented: the rain broke the drought');
    }
  }
}

const RAINY = new Set(['rain', 'drizzle', 'storm', 'thunderstorm', 'monsoon', 'snow']);

/**
 * sim-fix-r2 #1 (owner decision 3: "the god brings storms"; owner-r2 runB: a thunderstorm painted over the town moved
 * nobody — trust 0 → 0.001): a violent weather the god paints over a town (wind ≥ 9 or lightning ≥ 3: storm,
 * thunderstorm, hurricane, blizzard, hail, sandstorm, ashfall) is seen as its act, like the storm miracle: a wonder
 * (0.5) with a little harm (0.1), × its intensity. The town that comes through it rallies (regard.ts weathered).
 */
function stormSeen(u: Universe, p: Planet, a: Args, res?: CommandResult): void {
  const w = u.content.weather.find(String(a.kind));
  if (!w || !a.pos || (w.wind < 9 && w.lightning < 3)) return;
  const k = Math.max(0.2, Math.min(2, typeof a.intensity === 'number' ? a.intensity : 1));
  const R = typeof a.radius === 'number' ? a.radius : 700;
  // ARC §3.2 hurl: the towns under the god's own storm (its weather id; the hourly check follows it while it lasts)
  const made = res?.created?.find((c) => c.kind === 'weather');
  if (made && actor(a) === 0) {
    const sys = p.weather.find((q) => q.id === made.id);
    const life = sys && sys.life >= 0 ? sys.life : 7 * 1440;
    noteGodStorm(u, p, made.id, a.pos as [number, number, number], sys ? sys.radius : R, u.tick + life);
  }
  godAct(u, p, a.pos as [number, number, number], R + 400, { wonder: 0.5 * k, harm: 0.1 * k }, actor(a), 'storm');
}

/** the act's kinds: what it gives the people, or does to them */
function actsOf(u: Universe, p: Planet, cmd: Command, a: Args, ctx: ActCtx): ActInfo[] {
  const g = actor(cmd);
  const ps = p.people;
  const sid = typeof a.settlement === 'number' ? a.settlement : -1;
  const stPos = sid >= 0 ? ps?.settlement(sid)?.pos : undefined;
  const pos = (a.pos as [number, number, number] | null | undefined) ?? (stPos ? [stPos[0], stPos[1], stPos[2]] as [number, number, number] : null);
  const R = typeof a.radius === 'number' ? a.radius : 300;
  const out: ActInfo[] = [];
  const add = (kind: string, radius = R, at: [number, number, number] | null = pos, s = sid): void => { out.push({ kind, planet: p.id, pos: at, radius, god: g, settlement: s }); };
  switch (cmd.k) {
    case 'miracle.food': case 'miracle.fertility': add('food', R + 200); break;
    case 'miracle.water': case 'water.rain': add('rain', R + 300); break;
    case 'miracle.storm': add('rain', R); break;
    case 'weather.paint': if (RAINY.has(String(a.kind))) add('rain', R); else if (a.kind === 'clear') { add('warmth', R); add('protection', R); } break;
    case 'weather.global': if (RAINY.has(String(a.kind))) add('rain', Infinity, null); else if (a.kind === 'clear') add('warmth', Infinity, null); break;
    case 'miracle.heal': case 'life.cure': case 'life.heal': case 'agent.heal': add('healing', R + 200); break;
    case 'miracle.fire': add('warmth', R + 200); break;
    case 'miracle.calm': case 'weather.clear': add('warmth', R + 200); add('protection', R + 200); break;
    case 'miracle.shield': add('protection', typeof a.radius === 'number' ? a.radius : 220); break;
    case 'disaster.cancel': case 'disaster.move': case 'disaster.freeze': add('protection', 3000); add('healing', 3000); add('rain', 3000); add('warmth', 3000); break;
    case 'disaster.scale': if (Number(a.factor ?? 2) < 1) add('protection', 3000); break;
    case 'settlement.make-peace': add('protection', 0, null, sid); break;
    case 'miracle.wood': case 'settlement.build': add('rebuilding', R); break;
    case 'settlement.gift': {
      const items = a.items as Record<string, unknown> | undefined;
      for (const key of Object.keys(items ?? {})) {
        const it = u.content.items.find(key);
        if (!it) continue;
        if (it.tags.includes('food')) add('food', 0, null, sid);
        if (it.tags.includes('wood') || it.tags.includes('stone') || it.id === 'wood' || it.id === 'stone') add('rebuilding', 0, null, sid);
        if (it.tags.includes('fuel') || it.tags.includes('clothing')) add('warmth', 0, null, sid);
      }
      break;
    }
    case 'life.spawn-animal': case 'life.breed': {
      const x = ps ? makeCtx(u, p) : null;
      const spi = x && typeof a.species === 'string' ? x.c.animals.idx(a.species) : -1;
      const def = x && spi >= 0 ? animalDef(x, spi) : null;
      if (def && def.kind !== 'predator') add('food', 1500);
      if (x && spi >= 0 && pos) sacredAnimalAct(x, spi, pos, R, false);
      break;
    }
    case 'life.cull': {
      const x = ps ? makeCtx(u, p) : null;
      const spi = x && typeof a.species === 'string' ? x.c.animals.idx(a.species) : -1;
      if (x && spi >= 0 && pos) sacredAnimalAct(x, spi, pos, R, true);
      break;
    }
  }
  // harm: whatever its witnesses read as harm, or that killed (and a blow that falls on attackers protects the attacked)
  let harm = ctx.killed;
  for (const v of ctx.seen.values()) if (v.kind === 'harm') harm = true;
  if (harm) {
    add('harm', Math.max(R, 200));
    if (ps && pos) for (const m of ps.missions) {
      if ((m.kind !== 'war' && m.kind !== 'raid') || m.phase < 1 || m.phase > 2) continue;
      const hit = m.members.some((id) => { const s = ps.agents.slotOf(id); if (s < 0) return false; ps.agents.posAt(s, u.tick, _p); return distM(p, _p, pos) <= Math.max(R, 200); });
      if (hit) add('protection', 0, null, m.to);
    }
  }
  return out;
}

const _p = [0, 0, 0];
const _g = [0, 0, 0];

/** godHooks.missionEvacuate (ARC §10 r2 #5): the order a person on an errand must heed, as the evacuation task */
function missionEvacuate(x: PCtx, s: number, home: Settlement | undefined, away: boolean, pressing: number, flee: boolean, tired: boolean): TaskSpec | null {
  const A = x.A;
  // (afloat: the boat carries them on — a caravan by water is not walked to a hill from mid-river)
  if (A.flags[s] & (AgentFlag.possessed | AgentFlag.boat) || x.u.god.isHeld('agent', A.id[s])) return null;
  if (!x.u.god.rel || (pressing >= 3 && !flee)) return null;
  const m = x.ps.mission(A.mission[s]);
  A.posAt(s, x.tick, _p);
  _g[0] = A.gx[s]; _g[1] = A.gy[s]; _g[2] = A.gz[s];
  // an order on either end of the errand holds it (a caravan leaving the town would walk its road out through the water)
  const e = missionEvacuation(x.u, x.p.id, _p, _g, m ? m.to : -1, m ? m.from : -1);
  if (!e) return null;
  // away from home: what they carry is what they have (no store to provision from)
  return planEvacuate(x, s, away ? undefined : home, e, tired);
}

// ───────────────────────────── the people's decisions ─────────────────────────────

/** godHooks.relation: the god's part of a settled person's decision (decide.ts) */
function relDecide(x: PCtx, s: number, st: Settlement, U: Float64Array, C: Readonly<Record<string, number>>, night: boolean): TaskSpec | null {
  const u = x.u, A = x.A;
  const r = u.god.rel?.st[`${x.p.id}:${st.id}`];
  freshen(A, s, r?.means);
  const pressing = Math.max(U[C.drink], U[C.eat], U[C.warm], U[C.exhausted]);
  // an evacuation in force: out past the danger (that is the flight from it too), and wait there — and sleep there:
  // fleeing ash or going home to bed brought them back under the eruption (8 of 30 dead in a volcano's second day)
  // (r2 #5: weariness does not hold them under the danger — planEvacuate walks the tired out and lets them sleep beyond
  // it; seed 6's second flood found nine of a town asleep at home 487 m inside a 670 m order, rest 0.05)
  const e = evacuationOf(u, x.p.id, st.id);
  if (e && (Math.max(U[C.drink], U[C.eat], U[C.warm]) < 3 || U[C.flee] > 0)) {
    const t = planEvacuate(x, s, st, e, U[C.sleep] >= 1.2 || U[C.exhausted] > 0);
    if (t) return t;
  }
  if (U[C.flee] > 0) return null;
  // a storm: outdoor work loses its pull, a roof gains it
  A.posAt(s, x.tick, _p);
  const sev = stormSeverity(x, _p, A.cell[s]);
  if (sev > 0.15) {
    for (const k of OUTDOOR) if (C[k] !== undefined) U[C[k]] *= 1 - sev;
    const us = sev * 2.4;
    let best = 0;
    for (let i = 0; i < U.length; i++) if (U[i] > best) best = U[i];
    if (us > best && !(night && U[C.sleep] >= best)) return planShelter(x, s, st, sev);
  }
  if (st.band) return null;
  // prayer: from faith, and from fear in hardship (LIVING §3.2)
  const i = s * GODS;
  const faith = A.faith[i], fear = A.fear[i];
  const piety = A.traits[s * NT + TRAIT.piety];
  const h = hardshipOf(u, x.p.id, st.id);
  const need = 1 - A.needs[s * NEED_N + FAITH];
  const day = night ? 0.25 : 1;
  // (the pull of hardship is sated by praying — a person who has just prayed has their faith need met — and never
  // outweighs a meal: at full strength the whole town prayed 34–48 % of the days after a meteor and did not rebuild)
  U[C.pray] = Math.min(PRAY_CAP, need * 0.3 * piety * (0.3 + faith) * day + PRAY_K * (faith * (0.15 + 0.6 * h) + fear * 0.3 * h) * (0.5 + 0.5 * need));
  // (infants and toddlers do not pray: in the integrated acceptance run the under-twos of a town in hardship, who have no
  // play or chores yet, spent 17 % of their day at prayer — integration, 2026-10-14)
  const babe = (x.tick - A.birth[s]) / x.year < PRAY_AGE;
  if (babe) U[C.pray] = 0;
  // a rising tower (ARC §2.3): the builders pray less and come less at dusk, and ~12 of the host's walk to the work
  const league = leagueDamp(u, x.p.id, st.id, x.tick);
  if (league) {
    U[C.pray] *= 0.7;
    const t = towerTask(x, s, st, night, pressing);
    if (t) return t;
  } else if (u.god.rel?.towers?.length && u.god.rel.towers.some((q) => q.warned && q.status === 'rising')) {
    const t = towerTask(x, s, st, night, pressing);
    if (t) return t;
  }
  // a prophet's own work: preaching by day, at home or in the town they carry the faith to
  if (u.god.rel?.prophets.length) {
    const t = prophetTask(x, s, st, night, pressing, U[C.drink] >= 1.2 && U[C.drink] >= pressing);
    if (t) return t;
  }
  // POWERS-GROWTH §3.6 (bound only): those on the road of fear leave a portion at the door of the worship place in the
  // last of the afternoon, before the evening worship gathers
  if (u.god.bound && pressing < 1 && !babe && !(A.flags[s] & AgentFlag.child) && A.task[s] !== TASK.offer && A.task[s] !== TASK.worship) {
    const el = sunElevation(u, x.p, x.tick, st.pos);
    if (el >= VESPERS_HIGH && el < OFFER_HIGH && sunElevation(u, x.p, x.tick - 20, st.pos) > el && offersToday(u, x.p, st.id, s)) {
      const place = worshipPlace(x, st);
      const at = worshipSpot(x, s, st, place, seatAt(x, st, TASK.offer, place.id, s));
      return { kind: TASK.offer, goal: at, goalCell: x.p.cellAt(at), work: 8 + Math.round(8 * hashFloat(A.id[s], x.tick, 0x0fff)), target: place.id };
    }
  }
  // evening worship at dusk: attendance ≈ 0.5 faith + 0.3 loyalty — once an evening each, at their first decision from
  // just before sunset to the end of dusk (integration, 2026-10-20: the old window was the 25 minutes of dusk itself, and
  // only 4–6 of a town's 23 adults decided in it — the rest were at work or on the way home — so 4 % of adults came
  // where the formula asks 18 %; the infants, idle and deciding every few minutes, had made up the town's worship)
  if (pressing < 1 && A.task[s] !== TASK.worship && !(A.flags[s] & AgentFlag.child && hashFloat(A.id[s], 0xc1d) < 0.5) && !babe) {
    const el = sunElevation(u, x.p, x.tick, st.pos);
    if (el > VESPERS_LOW && el < VESPERS_HIGH && sunElevation(u, x.p, x.tick - 20, st.pos) > el) {
      const r = srel(u, x.p.id, st.id);
      if (!r.vespers || x.tick - r.vespers.t > x.day / 2) r.vespers = { t: x.tick, went: [] };
      const ev = r.vespers;
      const attend = Math.min(1, 0.5 * faith + 0.3 * A.loyalty[i] + 0.15 * piety * faith) * (league ? 0.8 : 1);
      if (!ev.went.includes(A.id[s]) && !ev.away?.includes(A.id[s]) && hashFloat(A.id[s], ev.t, 0xe7e5) < attend) {
        // ARC §1.2: a frightened, defiant or restless heart keeps some of those it draws at home (the shrine empties)
        if (!(A.flags[s] & AgentFlag.child) && hashFloat(A.id[s], ev.t, 0xa7d5) >= duskKeep(personHeart(A, s, r.defiance ?? 0, r.pride ?? 0))) {
          (ev.away ??= []).push(A.id[s]);
        } else {
        ev.went.push(A.id[s]);
        const place = worshipPlace(x, st);
        const at = worshipSpot(x, s, st, place, ev.went.length - 1);
        return { kind: TASK.worship, goal: at, goalCell: x.p.cellAt(at), work: 30 + Math.round(30 * hashFloat(A.id[s], ev.t, 0xe7e7)), target: place.id };
        }
      }
    }
  }
  // (fix r4 #14, LIVING §3.8) a morning prayer at home, the everyday devotion of ordinary life: once a morning each, at
  // their first decision from first light to mid-morning, drawn by piety more than by the god's own standing (a quiet
  // town, faith 0.13-0.21, prayed 0.2-0.6 % of its time where §3.8 asks 2 %: evening worship follows faith, and nothing
  // else brought a calm town to prayer)
  if (pressing < 1 && A.task[s] !== TASK.pray && A.task[s] !== TASK.worship && !babe) {
    const el = sunElevation(u, x.p, x.tick, st.pos);
    if (el > MATINS_LOW && el < MATINS_HIGH && sunElevation(u, x.p, x.tick - 20, st.pos) < el) {
      const r = srel(u, x.p.id, st.id);
      if (!r.matins || x.tick - r.matins.t > x.day / 2) r.matins = { t: x.tick, went: [] };
      const ev = r.matins;
      if (!ev.went.includes(A.id[s])) {
        ev.went.push(A.id[s]);
        // the mornings after a disaster or the god's harm (three days), and any hard time, are prayed longer
        let hard = h;
        for (const a of r.acts) if (a.kind === 'harm' && x.tick - a.tick <= 3 * x.day) hard = Math.max(hard, 0.6);
        if (hashFloat(A.id[s], ev.t, 0x3a71) < Math.min(1, MATINS_BASE + MATINS_PIETY * piety + 0.2 * faith + 0.25 * hard)) {
          const len = MATINS_WORK * (1 + 0.8 * hashFloat(A.id[s], ev.t, 0x3a72)) * (1 + hard);
          const door = doorSpot(x, s, st, 2); // (out before the door, each on their own spot: people/places.ts)
          return { kind: TASK.pray, goal: door, goalCell: x.p.cellAt(door), work: Math.round(len) };
        }
      }
    }
  }
  // a pilgrimage season
  return pilgrimTask(x, s, st, night, pressing);
}

/**
 * A feast in the god's name (LIVING §3.2): a festival of LAND's calendar (people/gatherings.ts) under way in a town whose
 * trust in the god is 0.5 or more is kept for the god — faith and loyalty +0.03, worship from all who came, and the
 * chronicle says so.
 */
function godsFeast(x: PCtx, st: Settlement): void {
  const gs = st.land?.gatherings;
  if (!gs || !gs.length) return;
  const u = x.u;
  for (const g of gs) {
    if (g.kind === 'wedding' || g.kind === 'funeral' || g.from > x.tick || g.until <= x.tick) continue;
    const r = srel(u, x.p.id, st.id);
    if (r.since.feast === g.from) continue;
    if (meansNow(x, st).trust < 0.5) continue;
    r.since.feast = g.from;
    moveSettlement(x, st, { faith: 0.03, loyalty: 0.03 });
    const w = Math.round(0.5 * Math.max(1, g.came.length) * 100) / 100;
    if (u.god.bound) credit(u, x.p, st.id, w);
    else {
      st.worshipBy[0] = Math.round((st.worshipBy[0] + w) * 100) / 100;
      st.worship = st.worshipBy[0];
      x.ps.worship[0] = Math.round((x.ps.worship[0] + w) * 100) / 100;
    }
    relStat(u, 'worship.feast', w);
    relStat(u, 'feasts');
    tell(u, x.p, 'festival.god', vars(x, st), st, [settlementRef(x, st)], 1);
  }
}

/** the weight of hardship and faith in the prayer utility (calibrated: LIVING §3.8 prayer targets) */
export const PRAY_K = 3;
/** the most prayer can weigh (work is 0.55–0.9, a hungry body's meal more) */
export const PRAY_CAP = 0.65;
/** the evening worship window: the sun's elevation (rad), sinking, from just before sunset to the end of dusk */
export const VESPERS_HIGH = 0.06, VESPERS_LOW = -0.25;
/** the offering at the door is left while the sun stands between the dusk window and this (about an hour before it) */
const OFFER_HIGH = 0.3;
/** (fix r4 #14) the morning prayer: its window (the sun's elevation, rad, rising), who keeps it (base + piety share, plus
 * 0.2 × faith, + 0.25 × hardship) and its length (MATINS_WORK to 1.8 × MATINS_WORK minutes, × (1 + hardship)) —
 * calibrated on the §3.8 quiet-town and after-a-tornado targets (fix4/pray14) */
export const MATINS_LOW = -0.3, MATINS_HIGH = 0.6, MATINS_BASE = 0.5, MATINS_PIETY = 0.45, MATINS_WORK = 33;
/** the age (years) from which a child prays */
export const PRAY_AGE = 4;

/** where evening worship is held: the temple, else the shrine, else a lit hearth, else the centre */
function worshipPlace(x: PCtx, st: Settlement): { id: number; cell: number } {
  let best = -1, bv = -1, cell = st.cell;
  for (const b of x.ps.of(st.id)) {
    if (b.progress < 1 || b.flags & 2) continue;
    const id = x.c.buildings.list[b.type].id;
    const v = id === 'temple' ? 3 : id === 'shrine' ? 2 : id === 'hearth' ? (b.fuel > 0 ? 1.5 : 1) : -1;
    if (v > bv) { bv = v; best = b.id; cell = b.cell; }
  }
  return { id: best, cell };
}

/** the next place in the loose half circle before it (people/places.ts) */
function worshipSpot(x: PCtx, s: number, st: Settlement, place: { id: number; cell: number }, n: number): number[] {
  const b = place.id >= 0 ? x.ps.building(place.id) : undefined;
  return freeSpot(x, st, s, b ? circleSpot(x, st, b.pos, x.c.buildings.list[b.type].footprint, b.rot, n, x.A.id[s]) : circleSpot(x, st, st.pos, 2, 0, n, x.A.id[s]));
}

/** the place's weight for belief income: hearth 0.5, shrine 1, temple 2, the open ground 0.3 */
function placeFactor(x: PCtx, bid: number): number {
  const b = bid >= 0 ? x.ps.building(bid) : undefined;
  if (!b) return 0.3;
  const id = x.c.buildings.list[b.type].id;
  return id === 'temple' ? 2 : id === 'shrine' ? 1 : id === 'hearth' ? 0.5 : 0.3;
}

/** godHooks.worship: what a prayer, a worship or a sermon yields (LIVING §3.2) — and practice deepens faith a little */
function worshipYield(x: PCtx, s: number, st: Settlement, kind: number): number {
  const A = x.A;
  let g = 0, bv = -1;
  for (let k = 0; k < GODS; k++) { const v = A.faith[s * GODS + k] + 0.5 * A.fear[s * GODS + k]; if (v > bv) { bv = v; g = k; } }
  const i = s * GODS + g;
  const piety = A.traits[s * NT + TRAIT.piety];
  const place = kind === TASK.pray ? 0.5 : placeFactor(x, A.tTarget[s]);
  let amount = 2.5 * (A.faith[i] + 0.5 * A.fear[i]) * place * (0.5 + piety);
  let src = kind === TASK.preach ? 'preach' : kind === TASK.worship ? 'worship' : 'pray';
  if (kind === TASK.preach) {
    const ph = prophetOf(x.u, x.p.id, A.id[s]);
    if (ph) { amount *= 1 + ph.credibility; src = 'prophet'; }
  }
  // practice deepens faith (up to 0.6 by practice alone)
  if (kind !== TASK.preach && A.faith[i] < 0.6) A.faith[i] = Math.min(0.6, A.faith[i] + 0.004 * (0.5 + piety));
  amount = Math.round(amount * 100) / 100;
  relStat(x.u, `worship.${src}`, amount);
  return amount;
}

/** godHooks.templeWanted: faith > 0.4 and loyalty > 0.3 (else the shrine serves) */
function templeWanted(x: PCtx, st: Settlement): boolean {
  const m = meansNow(x, st);
  // POWERS-GROWTH §4 (bound only): a town that holds to the god by fear raises its temple too
  if (m.faith > 0.4 && fearTown(x.u, x.p.id, st.id)) return true;
  return m.faith > 0.4 && m.loyalty > 0.3;
}

/** a strike near people frightens those who believe it is the god's */
function lightningFear(u: Universe, p: Planet, cell: number): void {
  const ps = p.people;
  if (!ps || !ps.agents.count) return;
  const at = [p.grid.pos[cell * 3], p.grid.pos[cell * 3 + 1], p.grid.pos[cell * 3 + 2]];
  const A = ps.agents;
  // (agentsIn empties the list it is given: each cell is read into its own, or only the last neighbour would be frightened)
  const near: number[] = [], one: number[] = [];
  ps.agentsIn(cell, one); near.push(...one);
  const g = p.grid;
  for (let e = g.nbrStart[cell]; e < g.nbrStart[cell + 1]; e++) { ps.agentsIn(g.nbr[e], one); near.push(...one); }
  for (const s of near) {
    if (!A.alive[s] || A.faith[s * GODS] <= 0.3) continue;
    A.posAt(s, u.tick, _p);
    if (distM(p, _p, at) > 120) continue;
    A.fear[s * GODS] = Math.min(1, A.fear[s * GODS] + 0.02);
  }
}

// ───────────────────────────── the hour and the day ─────────────────────────────

export function relationshipTick(u: Universe): void {
  omensTick(u);
  // a storm breaks off outdoor work (people/shelter.ts stormBreaks), every quarter hour
  if (u.tick % 15 === 0) for (const p of u.planets) {
    if (!p.alive || !p.people || !p.people.settlements.length || (!p.weather.length && !p.st.globalWeather)) continue;
    const x = makeCtx(u, p);
    for (const st of p.people.settlements) {
      if (st.fallen >= 0) continue;
      const n = stormBreaks(x, st, interrupt);
      if (!n) continue;
      relStat(u, 'shelter.breaks', n);
      // the town runs for cover: one event per storm (two hours quiet), for the client's crowd and sound
      const r = srel(u, p.id, st.id);
      if (r.since.shelter === undefined || u.tick - r.since.shelter > 120) u.emit({ t: 'shelter', planet: p.id, pos: [st.pos[0], st.pos[1], st.pos[2]], ref: settlementRef(x, st), data: { settlement: st.id, people: n } });
      r.since.shelter = u.tick;
    }
  }
}

export function relationshipHourly(u: Universe, p: Planet): void {
  bindUniverse(u);
  evacuationsHourly(u, p);
  const ps = p.people;
  if (ps && ps.settlements.length) {
    const x = makeCtx(u, p);
    for (const st of ps.settlements) {
      if (st.fallen >= 0) continue;
      const night = sunElevation(u, p, u.tick, st.pos) < -0.03;
      prayersHourly(x, st, night);
      godsFeast(x, st);
      if (!st.band) {
        // ARC §3.2: the defiant go out at dusk (the vespers window) or under the god's storm
        const el = sunElevation(u, p, u.tick, st.pos);
        defianceHourly(x, st, el > VESPERS_LOW && el < VESPERS_HIGH + 0.04 && sunElevation(u, p, u.tick - 20, st.pos) > el);
        duskBell(x, st);
      }
    }
  }
  prophetsHourly(u, p);
  sacredHourly(u, p);
  covenantHourly(u, p);
  naturalOmens(u, p);
}

/** work near home that the evening worship ends: long tasks begun in the afternoon (a craft, a day's foraging or felling) */
const DUSK_STOP: ReadonlySet<number> = new Set([TASK.wander, TASK.forage, TASK.chop, TASK.quarry, TASK.dig, TASK.fish, TASK.haul, TASK.store,
  TASK.craft, TASK.build, TASK.repair, TASK.farm, TASK.teach, TASK.learn, TASK.experiment, TASK.chore, TASK.socialize]);
const _dp = [0, 0, 0];
/**
 * (fix r1, stint 5) The day's work ends at dusk for those the evening worship draws (§3.2: attendance ≈ 0.5 faith + 0.3
 * loyalty, once an evening each). relDecide offers the worship at a person's first decision in the window, so a long task
 * begun in the afternoon kept them from it: once a farming town's hunters went out for hides as well as meat (fix #11),
 * its work mix shifted and a faithful town (formula 0.56) sent 22-29 % of its grown where it had sent 26-39 % (6 seeds,
 * fix/vespers). Those within reach of home, at such work, whose roll draws them (the same roll relDecide makes) put down
 * their work and decide again: relDecide then sends them to worship unless a need presses.
 */
function duskBell(x: PCtx, st: Settlement): void {
  const u = x.u, A = x.A;
  const el = sunElevation(u, x.p, x.tick, st.pos);
  if (!(el > VESPERS_LOW && el < VESPERS_HIGH && sunElevation(u, x.p, x.tick - 20, st.pos) > el)) return;
  const r = srel(u, x.p.id, st.id);
  if (!r.vespers || x.tick - r.vespers.t > x.day / 2) r.vespers = { t: x.tick, went: [] };
  const ev = r.vespers;
  for (const s of x.ps.members.get(st.id) ?? []) {
    if (!DUSK_STOP.has(A.task[s]) || A.flags[s] & AgentFlag.child || A.mission[s] || A.camp[s] >= 0) continue;
    if (ev.went.includes(A.id[s]) || ev.away?.includes(A.id[s])) continue;
    const i = s * GODS;
    const faith = A.faith[i];
    const attend = Math.min(1, 0.5 * faith + 0.3 * A.loyalty[i] + 0.15 * A.traits[s * NT + TRAIT.piety] * faith);
    if (hashFloat(A.id[s], ev.t, 0xe7e5) >= attend) continue;
    A.posAt(s, x.tick, _dp);
    if (distM(x.p, _dp, st.pos) > st.territory + 300) continue;
    interrupt(x, s);
  }
}

export function relationshipDaily(u: Universe, p: Planet): void {
  bindUniverse(u);
  prophetsDaily(u, p);
  const ps = p.people;
  if (!ps || !ps.settlements.length) { storyDaily(u, p); return; }
  const x = makeCtx(u, p);
  for (const st of ps.settlements.slice()) {
    if (st.fallen >= 0 || st.band) continue;
    pilgrimageDaily(u, p, st);
    revolt(x, st);
    fearMigration(x, st);
    offerings(x, st);
    conversions(x, st);
    heartsDaily(x, st);
  }
  towerDaily(u, p);
  covenantDaily(u, p);
  legendsDaily(u, p);
  storyDaily(u, p);
}

/** fear > trust + 0.4 and loyalty < 0.3: the Called and the prophet are cast out (killed where fear > 0.85) */
function revolt(x: PCtx, st: Settlement): void {
  const u = x.u;
  const m = meansNow(x, st);
  // ARC §0.4 memory `mercy`: a people shown mercy needs more fear before it turns on the god's own
  const rr = srel(u, x.p.id, st.id);
  const mercy = 0.05 * DEFY.memK * Math.min(1, rr.memory?.mercy ?? 0);
  if (!(m.fear > m.trust + 0.4 + mercy && m.loyalty < 0.3)) return;
  const called = u.god.disciples.filter((d) => d.planet === x.p.id && d.god === 0).map((d) => x.A.slotOf(d.agent)).filter((s) => s >= 0 && x.A.settlement[s] === st.id);
  // (fix r2 #0: the prophet only if they live here — a stale record once had this town 'exile' a prophet who had moved)
  const ph0 = prophetOfSettlement(u, x.p.id, st.id);
  const ps0 = ph0 ? x.A.slotOf(ph0.agent) : -1;
  const ph = ps0 >= 0 && x.A.settlement[ps0] === st.id ? ph0 : undefined;
  const ps = ph ? ps0 : -1;
  const victims = [...called, ...(ps >= 0 && !called.includes(ps) ? [ps] : [])];
  if (!victims.length) return;
  const kill = m.fear > 0.85;
  const to = x.ps.settlements.filter((o) => o.id !== st.id && o.fallen < 0 && !o.band && o.species === st.species).sort((a, b) => distM(x.p, a.pos, st.pos) - distM(x.p, b.pos, st.pos) || a.id - b.id)[0];
  for (const s of victims) {
    const id = x.A.id[s];
    u.god.disciples = u.god.disciples.filter((d) => !(d.agent === id && d.planet === x.p.id));
    x.A.flags[s] &= ~AgentFlag.disciple;
    if (kill) die(x, s, DEATH.punished);
    else if (to) exile(x, s, st, to);
  }
  if (ph) {
    // the prophet killed is gone; cast out, they go on speaking where they found refuge
    if (kill || !to) relOf(u).prophets = relOf(u).prophets.filter((q) => q !== ph);
    else ph.settlement = to.id;
  }
  // (fix r1 #2: with no other town of their kind to drive them to, the people renounce them and they stay)
  const how = kill ? 'revolt.killed' : to ? 'revolt.exile' : 'revolt.renounced';
  // ARC §3.2 cast out: the revolt is defiance too
  rr.defiance = Math.round(Math.min(1, (rr.defiance ?? 0) + 0.1) * 1000) / 1000;
  relStat(u, how);
  tell(u, x.p, how, vars(x, st), st, [settlementRef(x, st)], kill ? 3 : 2);
}

/** fear > 0.7 and trust < 0.2 for 3 days: 10–30 % of the households leave, away from the last harm */
function fearMigration(x: PCtx, st: Settlement): void {
  const u = x.u;
  const r = srel(u, x.p.id, st.id);
  const m = meansNow(x, st);
  if (!(m.fear > 0.7 && m.trust < 0.2)) { delete r.since.dread; return; }
  r.since.dread ??= u.tick;
  // ARC §4.2: under a kept covenant they bear it 5 days, not 3
  if (u.tick - r.since.dread < (underKept(u, x.p.id, st.id) ? 5 : 3) * x.day) return;
  delete r.since.dread;
  const harm = r.acts.slice().reverse().find((q) => q.kind === 'harm');
  void harm;
  // away: the settlement of their kind farthest within 6 km (the god's harm fell here)
  let dest: Settlement | null = null, bd = -1;
  for (const o of x.ps.settlements) {
    if (o.id === st.id || o.fallen >= 0 || o.band || o.species !== st.species) continue;
    const d = distM(x.p, st.pos, o.pos);
    if (d > 6000 || d <= bd) continue;
    bd = d; dest = o;
  }
  if (!dest) return;
  const share = 0.1 + 0.2 * hashFloat(st.id, u.tick, 0xf1ee);
  const hh = st.households.filter((h) => h.members.length && hashFloat(h.id, u.tick, 0xf1ef) < share);
  // (fix r1 #2: a household leaves as one family, as refugees do — it used to go person by person, each into a
  // household of one, so partners arrived apart and every fragment counted as homeless)
  let n = 0;
  for (const h of hh) n += moveHousehold(x, h, st, dest);
  if (!n) return;
  // ARC §0.4: the households that move carry what they remember of the god (memory × 0.5, merged by max)
  carryMemory(u, x.p.id, st.id, dest.id);
  noteWandering(u, x.p.id, n);
  relStat(u, 'migration.fear', n);
  tell(u, x.p, 'migration.fear', vars(x, st, -1, { count: n, other: dest.name }), st, [settlementRef(x, st), settlementRef(x, dest)], 2);
}

/** a share 0.05 × loyalty of the day's surplus goes to the shrine (worship); fearful towns burn offerings and, past fear 0.8, a beast */
function offerings(x: PCtx, st: Settlement): void {
  const u = x.u;
  const m = meansNow(x, st);
  const P = Math.max(1, (x.ps.members.get(st.id)?.length ?? 0) + cohortTotal(st));
  const surplus = foodDays(x, st) / P - 3;
  const shrine = x.ps.of(st.id).some((b) => b.progress >= 1 && !(b.flags & 2) && x.c.buildings.list[b.type].function === 'temple');
  if (!shrine || surplus <= 0 || m.loyalty <= 0.02) return;
  const share = 0.05 * m.loyalty;
  const food = x.info[st.species].foods.find((it) => (st.store[it] ?? 0) > 2);
  if (food === undefined) return;
  const took = storeTake(st, food, Math.min(st.store[food] * share, surplus * P * share));
  if (took <= 0) return;
  const w = Math.round(took * 0.5 * 100) / 100;
  if (u.god.bound) credit(u, x.p, st.id, w);
  else {
    st.worshipBy[0] = Math.round((st.worshipBy[0] + w) * 100) / 100;
    st.worship = st.worshipBy[0];
    x.ps.worship[0] = Math.round((x.ps.worship[0] + w) * 100) / 100;
  }
  relStat(u, 'worship.offering', w);
  const r = srel(u, x.p.id, st.id);
  if (r.since.offered === undefined) tell(u, x.p, 'offering', vars(x, st), st, [settlementRef(x, st)], 1);
  r.since.offered = u.tick;
}

/** a person turns to a rival god when its faith × loyalty beats the player's by 0.2 (a few days of it: loyalty shifts) */
function conversions(x: PCtx, st: Settlement): void {
  const u = x.u;
  if (!u.god.gods.some((g) => g.kind === 'rival' && g.alive)) return;
  const A = x.A;
  // ARC §3.2 idol: while their carved god stands, a rival converts them more easily (the bar 0.2 − 0.05)
  const bar = u.god.rel?.st[`${x.p.id}:${st.id}`]?.idol !== undefined ? 0.15 : 0.2;
  for (const s of x.ps.members.get(st.id) ?? []) {
    const i = s * GODS;
    const mine = A.faith[i] * A.loyalty[i];
    for (let g = 1; g < GODS; g++) {
      if (A.faith[i + g] * A.loyalty[i + g] - mine <= bar) continue;
      A.loyalty[i] *= 0.85;
      A.loyalty[i + g] = Math.min(1, A.loyalty[i + g] + 0.05);
    }
  }
}

// ───────────────────────────── views ─────────────────────────────

/** the relationship's parts of a planet's snapshot: settlement cards and the agents' flags2 bits */
export function relSnapPlanet(u: Universe, p: Planet, snap: PlanetSnap): void {
  storySnap(u, p, snap);
  const ps = p.people;
  if (!ps) return;
  const x = makeCtx(u, p);
  const R = u.god.rel;
  if (snap.settlements) for (const v of snap.settlements) {
    const st = ps.settlement(v.id);
    if (!st) continue;
    const m = meansNow(x, st);
    v.regard = { faith: m.faith, fear: m.fear, trust: m.trust, loyalty: m.loyalty };
    const r = R?.st[`${p.id}:${st.id}`];
    if (r?.prayers.length) v.prayers = r.prayers.map((q) => ({ id: q.id, kind: q.kind, since: q.since, until: q.until, urgency: q.urgency }));
    const ph = prophetOfSettlement(u, p.id, st.id);
    if (ph) { const s = x.A.slotOf(ph.agent); v.prophet = { agent: ph.agent, name: s >= 0 ? agentName(x, s) : '', credibility: ph.credibility }; }
    const places = (R?.places ?? []).filter((q) => q.planet === p.id && q.settlement === st.id).length;
    const animal = sacredAnimalOf(st);
    if (places || animal) v.sacred = { places, ...(animal ? { animal } : {}) };
    const heart = heartView(r, st);
    // ARC §5.6: what they call the god, in their own tongue
    if (heart) { heart.theyCall = wordFor(x.c, st, 'god'); v.heart = heart; }
    const defiant = defiantView(r, u.tick, x.day);
    if (defiant) v.defiant = defiant;
    const cv = covenantTownView(u, p, st.id);
    if (cv) v.covenant = cv;
    const tr = townReach(u, p.id, st.id);
    if (tr) v.reach = tr;
  }
  covenantSnap(u, p, snap);
  const towers = towerViews(u, p);
  if (towers) snap.towers = towers;
  const b = snap.agents;
  if (!b || !b.count) return;
  const f2 = b.flags2 ?? (b.flags2 = new Uint8Array(b.count));
  const prophets = new Set((R?.prophets ?? []).filter((q) => q.planet === p.id).map((q) => q.agent));
  const A = x.A;
  for (let k = 0; k < b.count; k++) {
    const s = A.slotOf(b.id[k]);
    if (s < 0) continue;
    let f = f2[k];
    if (prophets.has(b.id[k])) f |= AgentFlag2.prophet;
    if (A.task[s] === TASK.shelter || A.task[s] === TASK.evacuate) f |= AgentFlag2.sheltering;
    if (A.task[s] === TASK.pilgrimage) f |= AgentFlag2.pilgrim;
    if (A.flags[s] & AgentFlag.disciple) f |= AgentFlag2.called;
    f2[k] = f;
  }
  heartSigns(u, p, b);
}

export function relSnapGlobal(u: Universe): { regard: number; wrath: number } {
  return { regard: regardOf(u, 0), wrath: wrathLaw(u) };
}

export const REL_QUERIES = ['regard', 'prayers', 'prophets', 'sacred', 'omens', 'sigils', 'hearts', 'towers', 'defiance', 'covenants', 'ages', 'story', 'reach', 'reach.price'];

/** the stroke descriptions of the sigils, for the UI team's recogniser templates (hook H8) */
export const SIGIL_STROKES: Record<string, string> = {
  drop: 'a hook falling from the top that closes into a small loop at the bottom',
  anvil: 'up, a flat top drawn right, down and back left under it (the open outline of an anvil cloud)',
  fork: 'down, back up half way, down again to the right (a forked bolt)',
  ripple: 'a small closed loop, then a long level tail to the right',
  sprout: 'up a stem, a leaf loop to the left, back to the stem, a leaf loop to the right',
  knot: 'a figure-eight drawn once',
  basket: 'a U, then a handle looping over its top',
  seed: 'an almond outline, then a short stroke out of its tip',
  log: 'a long level stroke ending in a small loop (end grain)',
  eye: 'an almond outline with a small loop inside',
  flame: 'up the left side, curl over the tip, down the right, a small inward flick',
  trail: 'a loop with a long tail trailing down-left',
  arch: 'up, a round arch over, down, a short foot out at each end',
  fall: 'a long diagonal down-right ending in a small burst loop',
};

export function relQuery(u: Universe, q: string, args: Record<string, unknown>): unknown {
  switch (q) {
    case 'regard': {
      const out: Record<string, unknown>[] = [];
      for (const p of u.planets) for (const st of p.people?.settlements ?? []) {
        if (st.fallen >= 0) continue;
        if (typeof args.settlement === 'number' && args.settlement !== st.id) continue;
        const x = makeCtx(u, p);
        const r = u.god.rel?.st[`${p.id}:${st.id}`];
        out.push({ planet: p.id, settlement: st.id, name: st.name, ...meansNow(x, st), hardship: r?.since.hard ?? 0, acts: r?.acts ?? [], lapses: r?.lapses ?? 0, evacuate: r?.evacuate ?? null });
      }
      const v = regardOf(u, 0);
      return { regard: v, band: v < -0.33 ? 'feared' : v > 0.33 ? 'trusted' : 'awed', wrath: wrathLaw(u), settlements: out, stats: { ...(u.god.rel?.stats ?? {}) } };
    }
    case 'prayers': return u.planets.flatMap((p) => prayersOf(u, p).map((e) => ({ planet: p.id, ...e })));
    case 'prophets': return prophetsQuery(u);
    case 'sacred': return sacredQuery(u);
    case 'omens': return omensQuery(u);
    case 'hearts': return heartsQuery(u, args);
    case 'towers': return towersQuery(u, args);
    case 'defiance': return defianceQuery(u, args);
    case 'covenants': return covenantsQuery(u, args);
    case 'ages': return agesQuery(u, args);
    case 'story': return storyQuery(u, args);
    case 'reach': return reachView(u);
    case 'reach.price': return reachPrice(u, args);
    case 'sigils': {
      const bySigil: Record<string, { power: string; name: string; command: string; stroke: string }[]> = {};
      for (const pw of u.content.powers.list) if (pw.sigil) (bySigil[pw.sigil] ??= []).push({ power: pw.id, name: pw.name, command: pw.command, stroke: SIGIL_STROKES[pw.sigil] ?? '' });
      return { sigils: bySigil, miracles: SIGILS, strokes: SIGIL_STROKES };
    }
    default: return null;
  }
}

export { currentAct, currentWrath, ROLE, interrupt };
