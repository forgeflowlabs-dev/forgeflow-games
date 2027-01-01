// GENESIS — choices the world puts to the god (stage 1, lane play, G9): POWERS-GROWTH §3.7.
//
// A MOMENT is raised by something that really happened (a burial, a feast, a quarrel, a sickness, a first meeting, a lean
// store, two prayers at once ...), never by the clock alone: the clock only holds them apart. At most one is open at a
// time; the same kind is not put to the god twice within `again` days from the same town. Two to four answers, all free
// (the answer is a story answer: nothing is charged, and what it sends is not worn by it), one of them silence, and
// silence is what an unanswered one becomes. Each answer does something real in the sim, is seen (people gather, mourn,
// dance, set out), moves the town on the two roads in its own way, and leaves a line in the Chronicle (weight 2: the Book
// quotes it; silence weight 1). A bound world only. An answer that is not silence gives the town 6 days of talk (reach.ts).
//
// `momentsHourly` runs from god/index.ts godTick; command `moment.answer { answer, id? }`; query `moments`; the view is
// PlanetSnap.moment (the decision card, ui/decision.ts). State: RelState.moments (optional; absent in older saves).
// Deterministic: hashFloat with salts 0x3a01..0x3a1f and the world seed; towns in ps.settlements order.

import type { Universe } from '../world/universe.ts';
import type { Planet } from '../world/planet.ts';
import type { Settlement } from '../people/state.ts';
import type { PCtx } from '../people/ctx.ts';
import type { CommandRegistry } from './commands.ts';
import type { MomentState, MomentsState } from './state.ts';
import type { MomentView } from '../types.ts';
import { AgentFlag } from '../types.ts';
import { hashFloat } from '../core/rng.ts';
import { makeCtx } from '../people/ctx.ts';
import { GODS, MEM, MEMK, NEED, NN, NS, NT, ROLE, SKILL, TASK, TRAIT } from '../people/defs.ts';
import { interrupt } from '../people/people.ts';
import { startTask } from '../people/tasks.ts';
import { agentName, settlementRef, vars } from '../people/util.ts';
import { fill, remember, type Vars } from '../people/story.ts';
import { foodDays, storeTake } from '../people/store.ts';
import { cohortTotal } from '../people/cohorts.ts';
import { dryCell, distM, isLand, offsetPoint, sunElevation, ticksUntilSun } from '../people/world.ts';
import { GATHER_KIND } from '../people/gatherings.ts';
import { leaderTitle } from '../people/social.ts';
import { learn } from '../people/knowledge.ts';
import { ensureRelation, side } from '../people/war.ts';
import { sendAid } from '../people/politics.ts';
import { infect } from '../life/disease.ts';
import { fail, ok } from './util.ts';
import { meansNow, moveSettlement, peekRel, relOf, srel } from './regard.ts';
import { canonicalAnswer, hearPrayer, PRAYER_WORDS, WINDOW } from './prayers.ts';
import { exile, heard, prophetOfSettlement } from './prophets.ts';
import { credit, REACH, reachTalk } from './reach.ts';

export const MOMENTS = {
  /** days between two choices, by how many people the world has (under 15, under 30, more) */
  gap: [8, 6, 4] as const,
  /** the first comes this long after the people are first looked at (days) */
  first: 1.5,
  /** the same kind from the same town, at the soonest (days) */
  again: 24,
  /** how long the god may think (days); a lost child, hours */
  window: 3, lostHours: 10,
  /** a town this small brings nothing; a town whose mean faith is under this looks to no god */
  minPop: 6, faith: 0.08,
  /** how many take part in what is seen afterwards */
  crowd: 16,
} as const;

export const MOMENT_KINDS = ['defiance', 'two', 'contact', 'sick', 'store', 'heir', 'lost', 'word', 'grave', 'wrong', 'craft', 'feast'] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];

// ───────────────────────────── the words ─────────────────────────────

interface Opt { id: string; label: string; says: string; /** the Chronicle's line ('' : the act writes its own) */ line: string }
interface Words { title: string; pill: string; meta: string; why: string; opts: Opt[] }
const NO = 'Say nothing';

/** {town}, {other}, {who}, {whom}, {pron}, {pron2} and the kind's own; a variant is the kind with its `form` */
export const MOMENT_WORDS: Record<string, Words> = {
  word: {
    title: '{who} asks what to say', pill: '{who} waits for a word', meta: '{town} · after {cause}',
    why: 'The town has come to {who} and asks what the god wants of it.',
    opts: [
      { id: 'near', label: 'Say: I am near', says: 'they will trust you more.', line: 'In {town} they asked {who} what the god wanted. "I am near," {who} told them.' },
      { id: 'mind', label: 'Say: do not forget me', says: 'they will fear to forget you.', line: 'In {town} they asked {who} what the god wanted. "Do not forget me," {who} told them.' },
      { id: 'hands', label: 'Say: use your own hands', says: 'they will work harder, and need you less.', line: 'In {town} they asked {who} what the god wanted. "Use your own hands," {who} told them.' },
      { id: 'silence', label: NO, says: '{who} must find the words alone.', line: 'In {town} they asked {who} what the god wanted, and {who} had no answer.' },
    ],
  },
  two: {
    title: 'Two towns ask at once', pill: 'Two towns ask', meta: '{town} · {other}',
    why: '{town} prays for {a}. {other} prays for {b}.{undo}',
    opts: [
      { id: 'first', label: 'Hear {town}', says: '{a} comes to them; {other} will remember it.', line: '{town} prayed for {a}, and {other} for {b}. The god heard {town}.' },
      { id: 'second', label: 'Hear {other}', says: '{b} comes to them; {town} will remember it.', line: '{town} prayed for {a}, and {other} for {b}. The god heard {other}.' },
      { id: 'share', label: 'Bid them help each other', says: 'both must wait, and will think better of each other.', line: '{town} and {other} prayed on the same day. "Help each other," said the god.' },
      { id: 'silence', label: NO, says: 'both prayers go on.', line: '{town} and {other} prayed on the same day, and neither had an answer.' },
    ],
  },
  defiance: {
    title: '{town} stands against you', pill: '{town} stands against you', meta: '{act}',
    why: 'They wait to see what you will do.',
    opts: [
      { id: 'strike', label: 'Strike beside them', says: 'lightning, close by; they will fear you.', line: '' },
      { id: 'bread', label: 'Send them bread', says: 'they will not know where to put their anger.', line: '' },
      { id: 'sign', label: 'Show them a sign', says: 'they will look up, and wonder.', line: '' },
      { id: 'silence', label: 'Let them rage', says: 'do nothing for ten days; they will remember that you bore it.', line: '' },
    ],
  },
  sick: {
    title: 'Sickness in one quarter of {town}', pill: 'Sickness in {town}', meta: '{n} lie ill · {disease}',
    why: 'It is in a few houses so far. The town asks what to do.',
    opts: [
      { id: 'apart', label: 'Shut those houses off', says: 'it stops there; the sick lie alone, and longer.', line: '{disease} lay on a few houses of {town}. "Shut them off," said the god, and nobody went in.' },
      { id: 'tend', label: 'Bid the well tend the sick', says: 'the sick mend sooner; some of the well may catch it.', line: '{disease} lay on a few houses of {town}. "Go in to them," said the god, and they went.' },
      { id: 'silence', label: NO, says: 'it goes as sickness goes.', line: '{disease} lay on a few houses of {town}. They asked the god what to do, and heard nothing.' },
    ],
  },
  heir: {
    title: 'Who leads {town} after {who}?', pill: 'Who comes after {who}?', meta: '{who}, {title} of {town} · {state}',
    why: '{who} has no grown child to follow, and asks the god for a name.',
    opts: [
      { id: 'bold', label: 'Name {a}', says: 'bold, and quick to act.', line: '{who} of {town} was {state}, with no grown child to follow. The god named {a}.' },
      { id: 'calm', label: 'Name {b}', says: 'slow to anger, and close to the others.', line: '{who} of {town} was {state}, with no grown child to follow. The god named {b}.' },
      { id: 'own', label: 'Let them choose', says: 'they will trust you for it, and choose as they like.', line: '{who} of {town} was {state}, with no grown child to follow. "Choose," said the god, and they chose {c}.' },
      { id: 'silence', label: NO, says: 'they will quarrel over it.', line: '{who} of {town} asked the god who should lead after {pron}, and heard nothing.' },
    ],
  },
  contact: {
    title: '{town} has met {other}', pill: '{town} meets {other}', meta: 'two peoples, for the first time',
    why: 'They stand a stone\'s throw apart, and each waits for the other to move.',
    opts: [
      { id: 'fire', label: 'Bid them share a fire', says: 'they may become friends, and trade.', line: '{town} and {other} stood face to face for the first time. "Share a fire," said the god, and they did.' },
      { id: 'apart', label: 'Bid them keep their distance', says: 'no friendship, and no quarrel.', line: '{town} and {other} stood face to face for the first time. "Keep your distance," said the god.' },
      { id: 'ours', label: 'Say: this land is yours', says: '{town} will stand tall; {other} will not forget it.', line: '{town} and {other} stood face to face for the first time. "This land is yours," said the god to {town}.' },
      { id: 'silence', label: NO, says: 'they will settle it as they are.', line: '{town} and {other} stood face to face for the first time, and the god said nothing.' },
    ],
  },
  store: {
    title: '{town} hungers, {other} has plenty', pill: '{town} hungers', meta: 'food for {n} in {town} · for {m} in {other}',
    why: '{town} asks whether the god sees it.',
    opts: [
      { id: 'open', label: 'Bid {other} open its store', says: '{town} eats; {other} gives up a part of what it has.', line: '{town} hungered while the store of {other} was full. "Open it," said the god.' },
      { id: 'bread', label: 'Send bread yourself', says: '{town} eats, and looks to you for the next meal.', line: '{town} hungered while the store of {other} was full. The god sent bread, and asked nothing of {other}.' },
      { id: 'keep', label: 'Say: each keeps its own', says: '{other} will hold to you; {town} will fear you.', line: '{town} hungered while the store of {other} was full. "Each keeps its own," said the god.' },
      { id: 'silence', label: NO, says: 'the store stays shut.', line: '{town} hungered while the store of {other} was full. They asked the god, and heard nothing.' },
    ],
  },
  'store.lean': {
    title: 'The store of {town} runs low', pill: 'The store runs low', meta: 'food for {n}',
    why: 'There is not enough for all of them, and they ask who eats first.',
    opts: [
      { id: 'even', label: 'Share it evenly', says: 'all go a little hungry together.', line: 'The store of {town} ran low. "Share it evenly," said the god, and nobody ate first.' },
      { id: 'work', label: 'Feed those who gather', says: 'more food comes in; the old and the small wait.', line: 'The store of {town} ran low. "Feed those who gather," said the god, and the old and the small waited.' },
      { id: 'silence', label: NO, says: 'the strong will eat first.', line: 'The store of {town} ran low. They asked the god who should eat first, and the strong did not wait for an answer.' },
    ],
  },
  wrong: {
    title: '{who} is brought before you', pill: '{who} waits', meta: '{town} · struck {whom} in a quarrel',
    why: '{whom} is hurt, and the town asks what is to be done with {who}.',
    opts: [
      { id: 'pardon', label: 'Let {pron} go', says: '{who} will not forget it. {whom} will not either.', line: '{who} struck {whom} in {town}, and they asked the god what to do. "Let {pron} go," said the god.' },
      { id: 'repay', label: 'Make {pron} work it off', says: '{who} works for {whom} until it is paid.', line: '{who} struck {whom} in {town}, and they asked the god what to do. "Work it off," said the god, and {who} did.' },
      { id: 'sky', label: 'Strike the ground beside {pron}', says: 'all who see it will fear you.', line: '{who} struck {whom} in {town}, and they asked the god what to do. The sky struck the ground at {pron2} feet.' },
      { id: 'silence', label: NO, says: 'the town will judge {pron} itself.', line: '{who} struck {whom} in {town}. They asked the god what to do, heard nothing, and {verdict}.' },
    ],
  },
  'wrong.out': {
    title: '{who} is brought before you', pill: '{who} waits', meta: '{town} · {deed}',
    why: 'The town asks what is to be done with {who}.',
    opts: [
      { id: 'pardon', label: 'Let {pron} go', says: '{who} will not forget it. Others will not either.', line: '{who} of {town} {did}, and they asked the god what to do. "Let {pron} go," said the god.' },
      { id: 'repay', label: 'Make {pron} work it off', says: '{who} works until it is paid.', line: '{who} of {town} {did}, and they asked the god what to do. "Work it off," said the god, and {who} did.' },
      { id: 'out', label: 'Send {pron} away to {other}', says: 'the town will watch its steps.', line: '{who} of {town} {did}, and they asked the god what to do. "Go," said the god, and {who} went to {other}.' },
      { id: 'silence', label: NO, says: 'the town will judge {pron} itself.', line: '{who} of {town} {did}. They asked the god what to do, heard nothing, and {verdict}.' },
    ],
  },
  lost: {
    title: 'A child is lost in the hills', pill: 'A child is lost', meta: '{who} of {town} · {years} · {d} m from home',
    why: 'It grows late, and {who} has not come home.',
    opts: [
      { id: 'show', label: 'Show {pron} the way home', says: '{who} will follow it, and tell everyone.', line: '{who} of {town} was lost in the hills at nightfall. Something went before {pron}, and {who} followed it home.' },
      { id: 'send', label: 'Tell them where to look', says: 'three go out, and bring {pron} back.', line: '{who} of {town} was lost in the hills at nightfall. The god told them where to look, and three went out.' },
      { id: 'learn', label: 'Let {pron} find the way', says: 'a cold night; {who} will be bolder after it.', line: '{who} of {town} was lost in the hills at nightfall. The god let {pron} find the way, and {who} came home with the sun.' },
      { id: 'silence', label: NO, says: 'they will call until morning.', line: '{who} of {town} was lost in the hills at nightfall. They called until morning, and the god said nothing.' },
    ],
  },
  feast: {
    title: '{town} keeps a feast', pill: 'The feast of {town}', meta: '{feast}',
    why: 'They have set out the first cup, and wait for a word.',
    opts: [
      { id: 'glad', label: 'Bid them be glad', says: 'a long night, and less in the store.', line: '{town} kept {feast}. "Be glad," said the god, and they danced until the fire was low.' },
      { id: 'cup', label: 'Take the first cup', says: 'they give to you before they eat.', line: '{town} kept {feast}. The god took the first cup, and they ate after.' },
      { id: 'lay', label: 'Bid them lay it by', says: 'no feast; the food stays in the store.', line: '{town} had set out {feast}. "Lay it by," said the god, and they carried it back to the store.' },
      { id: 'silence', label: NO, says: 'they keep it as they always do.', line: '{town} kept {feast}, and the first cup stood full in the morning.' },
    ],
  },
  grave: {
    title: '{town} buries one of its own', pill: 'A burial in {town}', meta: 'this evening, by the fire',
    why: 'They ask the god where the dead go.',
    opts: [
      { id: 'with', label: 'Say: they are with me', says: 'it will comfort them.', line: 'At a graveside in {town} they asked where the dead go. "They are with me," said the god.' },
      { id: 'earth', label: 'Say: they are in this ground', says: 'they will hold to the place, and to each other.', line: 'At a graveside in {town} they asked where the dead go. "They are in this ground," said the god, "and you stand on it."' },
      { id: 'live', label: 'Say: live so you need not ask', says: 'they will watch their steps.', line: 'At a graveside in {town} they asked where the dead go. "Live so that you need not ask," said the god.' },
      { id: 'silence', label: NO, says: 'the question stays open.', line: 'At a graveside in {town} they asked where the dead go, and the god did not say.' },
    ],
  },
  craft: {
    title: '{town} has learned something new', pill: 'Something new in {town}', meta: '{knowledge}',
    why: '{who} worked it out, and they ask whose gift it was.',
    opts: [
      { id: 'mine', label: 'Say: it was my gift', says: 'they will thank you, and look to you for the next.', line: '{town} learned {knowledge}, and asked whose gift it was. "Mine," said the god.' },
      { id: 'yours', label: 'Say: it was your own', says: 'they will stand taller, and try more.', line: '{town} learned {knowledge}, and asked whose gift it was. "Your own," said the god.' },
      { id: 'teach', label: 'Say: teach it to the others', says: 'more of them will know it.', line: '{town} learned {knowledge}, and asked whose gift it was. "Teach it to the others," said the god.' },
      { id: 'silence', label: NO, says: 'they will argue about it.', line: '{town} learned {knowledge}. They asked whose gift it was, and argued about it for days.' },
    ],
  },
};

// ───────────────────────────── state ─────────────────────────────

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const HEAVY = new Set<number>([TASK.flee, TASK.evacuate, TASK.fight, TASK.sail, TASK.possessed, TASK.migrate, TASK.raid]);
const key = (planet: number, sid: number, kind: string): string => `${planet}:${sid}:${kind}`;

export function momentsOf(u: Universe): MomentsState { return (relOf(u).moments ??= { last: -1, begun: u.tick, n: 0, seen: {}, kinds: {} }); }
export function openMoment(u: Universe): MomentState | undefined { return u.god.rel?.moments?.open; }

const members = (x: PCtx, st: Settlement): number[] => x.ps.members.get(st.id) ?? [];
const grownOf = (x: PCtx, st: Settlement): number[] => members(x, st).filter((s) => x.A.alive[s] && !(x.A.flags[s] & AgentFlag.child));
const trait = (x: PCtx, s: number, t: number): number => x.A.traits[s * NT + t];
const food = (x: PCtx, st: Settlement): number => foodDays(x, st) / Math.max(1, members(x, st).length + cohortTotal(st));
const nDays = (n: number): string => { const k = Math.max(0, Math.round(n)); return k < 1 ? 'less than a day' : k === 1 ? 'one day' : `${k} days`; };
const free = (x: PCtx, s: number): boolean => !x.A.mission[s] && x.A.boat[s] < 0 && !(x.A.flags[s] & AgentFlag.possessed) && !HEAVY.has(x.A.task[s]);
/** the one of `l` with the most of `f` (lowest id on a tie; -1 none) */
function most(x: PCtx, l: number[], f: (s: number) => number): number {
  let b = -1, bv = -Infinity;
  for (const s of l) { const v = f(s); if (v > bv + 1e-9 || (Math.abs(v - bv) <= 1e-9 && b >= 0 && x.A.id[s] < x.A.id[b])) { b = s; bv = v; } }
  return b;
}

// ───────────────────────────── what really happened ─────────────────────────────

type Found = { form?: string; other?: number; agents?: number[]; data?: Record<string, number>; v: Vars; until?: number };
const PRI: Record<MomentKind, number> = { defiance: 400, two: 60, contact: 60, sick: 40, store: 40, heir: 24, lost: 20, word: 16, grave: 16, wrong: 8, craft: 4, feast: 0 };
const UNDO: string[][] = [['rain', 'warmth'], ['rain', 'protection']];

/** what in this town, now, would be put to the god (null: nothing of the kind happened). Changes nothing. */
const FIND: Record<MomentKind, (x: PCtx, st: Settlement) => Found | null> = {
  // the town's open defiance (defiance.ts opened it: a crowd under the sky, a burned shrine, a carved god)
  defiance(x, st) {
    const a = peekRel(x.u, x.p.id, st.id)?.answer;
    if (!a || x.tick - a.tick > 2 * x.day) return null;
    const act = { curse: 'they cursed the sky at dusk', hurl: 'they threw stones at the storm', burn: 'they burned your shrine', idol: 'they carved a god of their own' }[a.kind];
    return { v: { act: act ?? '' } };
  },
  // two towns with a prayer open at the same time, for different things
  two(x, st) {
    const mine = peekRel(x.u, x.p.id, st.id)?.prayers ?? [];
    if (!mine.length) return null;
    let best: Found | null = null, bv = 0;
    for (const o of x.ps.settlements) {
      if (o.id === st.id || o.fallen >= 0 || o.band) continue;
      for (const b of peekRel(x.u, x.p.id, o.id)?.prayers ?? []) for (const a of mine) {
        if (a.kind === b.kind) continue;
        const undo = UNDO.some((q) => q.includes(a.kind) && q.includes(b.kind));
        const v = (undo ? 2 : 1) + a.urgency + b.urgency;
        if (v > bv) { bv = v; best = { other: o.id, data: { a: a.id, b: b.id }, v: { other: o.name, a: PRAYER_WORDS[a.kind], b: PRAYER_WORDS[b.kind], undo: undo ? ' One would undo the other.' : '' } }; }
      }
    }
    return best;
  },
  // two peoples met in the last day and a half (war.ts keeps the tick of the first contact)
  contact(x, st) {
    const begun = momentsOf(x.u).begun;
    for (const r of x.ps.relations) {
      if (r.contact <= begun || x.tick - r.contact > 1.5 * x.day || r.war >= 0) continue;
      const q = r.a === st.polity ? r.b : r.b === st.polity ? r.a : -1;
      if (q < 0) continue;
      const o = x.ps.settlements.filter((s) => s.polity === q && s.fallen < 0).sort((a, b) => distM(x.p, a.pos, st.pos) - distM(x.p, b.pos, st.pos) || a.id - b.id)[0];
      if (o) return { other: o.id, v: { other: o.name } };
    }
    return null;
  },
  // at least two lie ill, and most of the town does not
  sick(x, st) {
    const A = x.A, mem = members(x, st);
    const ill = mem.filter((s) => A.disease[s] >= 0 && x.tick >= A.infectT[s]);
    if (ill.length < 2 || ill.length > mem.length * 0.5) return null;
    const d = A.disease[ill[0]];
    return { data: { d }, v: { n: ill.length, disease: x.c.diseases.list[d]?.name ?? 'a sickness' } };
  },
  store(x, st) {
    const mine = food(x, st);
    if (mine >= 2.5) return null;
    const o = x.ps.settlements.filter((s) => s.id !== st.id && s.fallen < 0 && !s.band && (s.polity === st.polity || st.contacts.includes(s.id)) && distM(x.p, s.pos, st.pos) < 4000 && food(x, s) > 6)
      .sort((a, b) => food(x, b) - food(x, a) || a.id - b.id)[0];
    if (o) return { other: o.id, v: { other: o.name, n: nDays(mine), m: nDays(food(x, o)) } };
    return mine > 0.2 && mine < 2 ? { form: 'lean', v: { n: nDays(mine) } } : null;
  },
  // the one who leads is old, ill or hurt, and no grown child of theirs lives here
  heir(x, st) {
    const A = x.A, L = A.slotOf(st.leader);
    if (L < 0 || A.settlement[L] !== st.id || x.info[st.species].def.hive) return null;
    const ill = A.disease[L] >= 0 && x.tick >= A.infectT[L], hurt = A.health[L] < 0.45;
    const old = (x.tick - A.birth[L]) / x.year > x.info[A.species[L]].def.lifespan * 0.78;
    if (!ill && !hurt && !old) return null;
    const g = grownOf(x, st).filter((s) => s !== L && free(x, s));
    if (g.length < 4 || g.some((s) => A.mother[s] === st.leader || A.father[s] === st.leader)) return null;
    const a = most(x, g, (s) => trait(x, s, TRAIT.boldness) + 0.5 * trait(x, s, TRAIT.aggression));
    const b = most(x, g.filter((s) => s !== a), (s) => trait(x, s, TRAIT.sociability) - trait(x, s, TRAIT.aggression));
    const c = most(x, g.filter((s) => s !== a && s !== b), (s) => A.skills[s * NS + SKILL.lore] + trait(x, s, TRAIT.sociability) * 0.5 + (x.tick - A.birth[s]) / x.year * 0.01);
    if (a < 0 || b < 0 || c < 0) return null;
    return { agents: [A.id[L], A.id[a], A.id[b], A.id[c]], v: { ...who(x, st, L), title: leaderTitle(st), state: hurt ? 'badly hurt' : ill ? 'ill' : 'old', a: agentName(x, a), b: agentName(x, b), c: agentName(x, c) } };
  },
  // a child of 5 to 12 still out at play or at a chore as the sun goes down: it strayed (raise() walks it there)
  lost(x, st) {
    const A = x.A, el = sunElevation(x.u, x.p, x.tick, st.pos);
    if (!(el > -0.05 && el < 0.3 && sunElevation(x.u, x.p, x.tick - 20, st.pos) > el)) return null;
    const q = [0, 0, 0];
    const l = members(x, st).filter((s) => {
      const age = (x.tick - A.birth[s]) / x.year;
      if (!(A.flags[s] & AgentFlag.child) || age < 5 || age > 12 || A.inside[s] >= 0 || !free(x, s) || A.needs[s * NN + NEED.water] < 0.35) return false;
      if (A.task[s] !== TASK.play && A.task[s] !== TASK.chore && A.task[s] !== TASK.wander) return false;
      A.posAt(s, x.tick, q);
      return distM(x.p, q, st.pos) > 12; // (out of the houses: the young play within a stone's throw of a small camp)
    });
    const s = most(x, l, (k) => trait(x, k, TRAIT.curiosity) + trait(x, k, TRAIT.boldness) * 0.5);
    if (s < 0) return null;
    const at = strayTo(x, st, s);
    if (!at) return null;
    const years = Math.floor((x.tick - A.birth[s]) / x.year);
    return { agents: [A.id[s]], data: { cell: at.cell }, until: x.tick + MOMENTS.lostHours * 60, v: { ...who(x, st, s), years: `${years} years old`, d: Math.round(distM(x.p, at.pos, st.pos) / 10) * 10 } };
  },
  // a prophet the town listens to, and a day that left it with a question
  word(x, st) {
    const ph = prophetOfSettlement(x.u, x.p.id, st.id);
    if (!ph || !heard(x.u, ph)) return null;
    const s = x.A.slotOf(ph.agent), r = peekRel(x.u, x.p.id, st.id);
    if (s < 0 || x.A.settlement[s] !== st.id || !r) return null;
    const since = x.tick - x.day;
    const harm = r.acts.filter((a) => a.tick >= since && a.kind === 'harm').pop();
    const cause = harm ? (harm.natural || harm.god !== 0 ? 'what fell on them' : 'what you sent down')
      : (st.recent.death ?? -1) >= since ? 'a death' : st.cohort.sick || (r.since.hard ?? 0) > 0.5 ? 'hard days'
      : r.omens && Object.values(r.omens).some((t) => t >= since) ? 'a sign in the sky'
      : r.acts.some((a) => a.tick >= since && a.god === 0) ? 'what they saw you do' : '';
    return cause ? { agents: [ph.agent], v: { ...who(x, st, s), cause } } : null;
  },
  grave(x, st) {
    const g = st.land?.gatherings.find((q) => q.kind === 'funeral' && q.until > x.tick && q.from - x.tick < 18 * 60);
    return g ? { data: { from: g.from }, v: {} } : null;
  },
  // a theft remembered since yesterday; else a quarrel: one quick to anger, unhappy, beside another (raise() lets it happen)
  wrong(x, st) {
    const A = x.A, g = grownOf(x, st).filter((s) => free(x, s) && A.id[s] !== st.leader);
    const o = x.ps.settlements.filter((s) => s.id !== st.id && s.fallen < 0 && !s.band && distM(x.p, s.pos, st.pos) < 4000).sort((a, b) => distM(x.p, a.pos, st.pos) - distM(x.p, b.pos, st.pos) || a.id - b.id)[0];
    for (const s of g) for (let k = 0; k < MEM; k++) {
      const i = s * MEM + k;
      if (A.memKind[i] !== MEMK.stole || x.tick - A.memTick[i] > x.day || !o) continue;
      const from = x.ps.settlement(A.memA[i]);
      if (from) return { form: 'out', other: o.id, agents: [A.id[s]], v: { ...who(x, st, s), other: o.name, deed: `took food from ${from.name}`, did: `took food from ${from.name}` } };
    }
    const q = [0, 0, 0], w = [0, 0, 0];
    const s = most(x, g.filter((k) => A.inside[k] < 0 && A.mood[k] < 0.75 && trait(x, k, TRAIT.aggression) > 0.45), (k) => trait(x, k, TRAIT.aggression) - A.mood[k] * 0.5);
    if (s < 0) return null;
    A.posAt(s, x.tick, q);
    const near = g.filter((k) => k !== s && A.partner[k] !== A.id[s] && A.health[k] > 0.5 && (A.posAt(k, x.tick, w), distM(x.p, q, w) < 60));
    const v = most(x, near, (k) => -trait(x, k, TRAIT.sociability));
    if (v < 0) return null;
    return o && st.polity !== o.polity
      ? { form: 'out', other: o.id, agents: [A.id[s], A.id[v]], v: { ...who(x, st, s), other: o.name, deed: `struck ${agentName(x, v)} in a quarrel`, did: `struck ${agentName(x, v)}` } }
      : { agents: [A.id[s], A.id[v]], v: { ...who(x, st, s), whom: agentName(x, v) } };
  },
  // a discovery told in the Chronicle in the last day, whose finder lives here
  craft(x, st) {
    const C = x.u.chronicle;
    for (let i = C.length - 1; i >= 0 && x.tick - C[i].tick <= x.day; i--) {
      const e = C[i];
      if (e.kind !== 'discovery' || e.planet !== x.p.id) continue;
      const a = e.refs?.find((r) => r.kind === 'agent');
      const s = a ? x.A.slotOf(a.id) : -1;
      if (s < 0 || x.A.settlement[s] !== st.id) continue;
      // what it was: the idea of theirs that the fewest of the town hold
      let k = -1, fewest = 3;
      for (const q of st.library) {
        if (!x.A.knows(s, q)) continue;
        const n = members(x, st).filter((m) => x.A.knows(m, q)).length;
        if (n < fewest) { fewest = n; k = q; }
      }
      if (k < 0) continue;
      const name = x.rt.list[k].name;
      return { agents: [x.A.id[s]], data: { k }, v: { ...who(x, st, s), knowledge: /^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name } };
    }
    return null;
  },
  feast(x, st) {
    const g = st.land?.gatherings.find((q) => q.kind !== 'funeral' && q.kind !== 'wedding' && q.until > x.tick + 60 && q.from - x.tick < 12 * 60);
    return g ? { data: { from: g.from }, v: { feast: { harvest: 'the harvest feast', midwinter: 'the midwinter feast', rains: 'the feast of the rains' }[g.kind] ?? 'its feast' } } : null;
  },
};

function who(x: PCtx, st: Settlement, s: number): Vars { const v = vars(x, st, s); return { who: v.agent, pron: v.pron, pron2: v.pron2 }; }

/** dry ground 300 to 550 m from the town, on a bearing of the child's own */
function strayTo(x: PCtx, st: Settlement, s: number): { cell: number; pos: number[] } | null {
  for (let k = 0; k < 8; k++) {
    const h = hashFloat(x.A.id[s], x.tick, 0x3a01 + k, x.u.seed);
    const pos = offsetPoint(st.pos, 300 + 250 * h, (hashFloat(x.A.id[s], x.tick, 0x3a11, x.u.seed) + k / 8) * Math.PI * 2, x.p.st.radius, [0, 0, 0]);
    const cell = x.p.cellAt(pos);
    if (isLand(x.p, cell) && dryCell(x.p, cell) && x.p.f.water[cell] < 0.05) return { cell, pos };
  }
  return null;
}

// ───────────────────────────── raising one ─────────────────────────────

/** hourly per world (god/index.ts godTick, bound worlds): the open one falls due, or a new one is put to the god */
export function momentsHourly(u: Universe, p: Planet): void {
  const ps = p.people;
  if (!u.god.bound || !ps || !ps.settlements.length) return;
  const M = momentsOf(u);
  if (M.open) { if (M.open.planet === p.id) due(u, p, M, M.open); return; }
  // the other great choices come first: a tower that waits for its answer, the survivors under the sky
  const R = u.god.rel!;
  const fresh = (t: number | undefined): boolean => t !== undefined && u.tick - t < MOMENTS.window * 1440;
  if ((R.towers ?? []).some((t) => t.status === 'rising' && t.choices > 0 && t.answer === 'none' && fresh(t.choiceAt)) || (R.offers ?? []).some((o) => fresh(o.opens))) return;
  let pop = 0;
  for (const q of u.planets) pop += q.people?.agents.count ?? 0;
  const gap = MOMENTS.gap[pop < 15 ? 0 : pop < 30 ? 1 : 2];
  if (u.tick < (M.last < 0 ? M.begun + MOMENTS.first * 1440 : M.last + gap * 1440)) return;
  const x = makeCtx(u, p);
  let best: { st: Settlement; kind: MomentKind; f: Found } | null = null, bv = -1;
  for (const st of ps.settlements) {
    if (st.fallen >= 0 || st.band || members(x, st).length < MOMENTS.minPop) continue;
    if (u.god.reach?.seen[`${p.id}:${st.id}`] === undefined && meansNow(x, st).faith < MOMENTS.faith) continue;
    const el = sunElevation(u, p, u.tick, st.pos);
    for (const kind of MOMENT_KINDS) {
      // (by day, when it can be seen what they make of the answer; a child is missed at dusk)
      if (kind !== 'lost' && el < 0.08) continue;
      const seen = M.seen[key(p.id, st.id, kind)];
      if (seen !== undefined && u.tick - seen < MOMENTS.again * 1440) continue;
      // what the god has not been asked for the longest comes first
      const v = PRI[kind] + Math.min(60, M.kinds[kind] === undefined ? 60 : (u.tick - M.kinds[kind]) / 1440);
      if (v <= bv) continue;
      const f = FIND[kind](x, st);
      if (f) { best = { st, kind, f }; bv = v; }
    }
  }
  if (best) raise(x, best.st, best.kind, best.f);
}

function raise(x: PCtx, st: Settlement, kind: MomentKind, f: Found): MomentState {
  const u = x.u, A = x.A, M = momentsOf(u);
  const m: MomentState = {
    id: relOf(u).next++, kind, planet: x.p.id, settlement: st.id, since: u.tick, until: f.until ?? u.tick + Math.round(MOMENTS.window * x.day), v: { town: st.name },
    ...(f.form ? { form: f.form } : {}), ...(f.other !== undefined ? { other: f.other } : {}), ...(f.agents ? { agents: f.agents } : {}), ...(f.data ? { data: f.data } : {}),
  };
  for (const [k, q] of Object.entries(f.v)) if (q !== undefined) m.v[k] = q;
  // the part of it that happens now: the child strays, the blow falls
  if (kind === 'lost') {
    const s = A.slotOf(f.agents![0]), cell = f.data!.cell;
    interrupt(x, s);
    startTask(x, s, { kind: TASK.wander, goal: [x.p.grid.pos[cell * 3], x.p.grid.pos[cell * 3 + 1], x.p.grid.pos[cell * 3 + 2]], goalCell: cell, work: MOMENTS.lostHours * 60 });
  }
  if (kind === 'wrong' && f.agents!.length > 1) {
    const s = A.slotOf(f.agents![0]), v = A.slotOf(f.agents![1]);
    A.health[v] = Math.max(0.3, A.health[v] - 0.15);
    A.remember(v, MEMK.wounded, x.tick, st.id);
    A.remember(s, MEMK.fought, x.tick, st.id);
  }
  M.open = m;
  M.last = u.tick;
  M.n++;
  M.seen[key(x.p.id, st.id, kind)] = u.tick;
  M.kinds[kind] = u.tick;
  for (const k of Object.keys(M.seen)) if (u.tick - M.seen[k] >= MOMENTS.again * 1440) delete M.seen[k];
  u.emit({ t: 'moment.open', planet: x.p.id, pos: [st.pos[0], st.pos[1], st.pos[2]], ref: settlementRef(x, st), text: fill(wordsOf(m).title, m.v), data: { id: m.id, kind, settlement: st.id } });
  return m;
}

/** the open one, each hour: answered elsewhere, gone, or unanswered (silence) */
function due(u: Universe, p: Planet, M: MomentsState, m: MomentState): void {
  const st = p.people!.settlement(m.settlement);
  const o = m.other !== undefined ? p.people!.settlement(m.other) : undefined;
  const gone = !st || st.fallen >= 0 || (m.other !== undefined && (!o || o.fallen >= 0))
    || (m.kind === 'defiance' && !peekRel(u, p.id, m.settlement)?.answer)
    || (!!m.agents && m.kind !== 'heir' && m.agents.some((id) => p.people!.agents.slotOf(id) < 0))
    || (m.kind === 'heir' && p.people!.agents.slotOf(m.agents![0]) < 0);
  if (gone) { delete M.open; u.emit({ t: 'moment.closed', planet: p.id, data: { id: m.id, kind: m.kind } }); return; }
  if (u.tick >= m.until) answer(makeCtx(u, p), st!, m, 'silence', null);
}

const wordsOf = (m: MomentState): Words => MOMENT_WORDS[m.form ? `${m.kind}.${m.form}` : m.kind] ?? MOMENT_WORDS[m.kind];

// ───────────────────────────── the answers ─────────────────────────────

type Send = (cmd: Record<string, unknown>) => { ok: boolean; msg?: string };

/** people out of doors near the heart of the town come together for a while: kneeling, mourning or dancing */
function come(x: PCtx, st: Settlement, how: 'kneel' | 'mourn' | 'dance', minutes = 45): number {
  const A = x.A, q = [0, 0, 0];
  const l = grownOf(x, st).filter((s) => free(x, s) && A.inside[s] < 0 && A.task[s] !== TASK.sleep && A.needs[s * NN + NEED.water] > 0.3 && (A.posAt(s, x.tick, q), distM(x.p, q, st.pos) < 300));
  l.sort((a, b) => hashFloat(A.id[a], x.tick, 0x3a12, x.u.seed) - hashFloat(A.id[b], x.tick, 0x3a12, x.u.seed) || A.id[a] - A.id[b]);
  const data = how === 'kneel' ? GATHER_KIND.covenant : how === 'mourn' ? GATHER_KIND.funeral : GATHER_KIND.festival;
  let n = 0;
  for (const s of l.slice(0, MOMENTS.crowd)) {
    const goal = offsetPoint(st.pos, 4 + 9 * hashFloat(A.id[s], x.tick, 0x3a13, x.u.seed), hashFloat(A.id[s], x.tick, 0x3a14, x.u.seed) * Math.PI * 2, x.p.st.radius, [0, 0, 0]) as [number, number, number];
    interrupt(x, s);
    startTask(x, s, { kind: TASK.gather, goal, goalCell: x.p.cellAt(goal), work: minutes, data, target: x.tick });
    n++;
  }
  return n;
}

const pride = (x: PCtx, st: Settlement, d: number): void => { const r = srel(x.u, x.p.id, st.id); r.pride = r3(clamp01((r.pride ?? 0) + d)); };
const need = (x: PCtx, s: number, n: number, d: number): void => { const i = s * NN + n; x.A.needs[i] = clamp01(x.A.needs[i] + d); };
const all = (x: PCtx, st: Settlement, n: number, d: number): void => { for (const s of members(x, st)) need(x, s, n, d); };
/** the grown put down what they do and go out for food once more today */
function toWork(x: PCtx, st: Settlement): void { for (const s of grownOf(x, st)) if (free(x, s) && x.A.inside[s] < 0) { x.A.dayWork[s] = 0; x.A.traits[s * NT + TRAIT.diligence] = clamp01(trait(x, s, TRAIT.diligence) + 0.04); interrupt(x, s); } }
/** food leaves the store: `days` a head */
function eat(x: PCtx, st: Settlement, days: number): void {
  let left = days * (members(x, st).length + cohortTotal(st));
  for (const it of x.info[st.species].foods) {
    if (left <= 0) break;
    const per = x.info[st.species].edible[it];
    if (per <= 0 || !(st.store[it] > 0)) continue;
    left -= storeTake(st, it, Math.min(st.store[it], left / per)) * per;
  }
}
function opinion(x: PCtx, a: Settlement, b: Settlement, d: number, dBack = d): void {
  const r = a.polity === b.polity ? undefined : ensureRelation(x, a.polity, b.polity);
  if (!r) return;
  const i = side(r, a.polity);
  r.op[i] = Math.max(-1, Math.min(1, r3(r.op[i] + d)));
  r.op[1 - i] = Math.max(-1, Math.min(1, r3(r.op[1 - i] + dBack)));
}
function lead(x: PCtx, st: Settlement, id: number): void {
  const A = x.A, s = A.slotOf(id);
  if (s < 0 || A.settlement[s] !== st.id) return;
  for (const q of members(x, st)) { if (A.role[q] === ROLE.leader) A.role[q] = ROLE.none; A.flags[q] &= ~AgentFlag.leader; }
  A.flags[s] |= AgentFlag.leader;
  A.role[s] = ROLE.leader;
  st.leader = id;
  st.leaderSince = x.tick;
  A.remember(s, MEMK.led, x.tick, st.id);
}
function personal(x: PCtx, s: number, d: { faith?: number; trust?: number; fear?: number }): void {
  const A = x.A, i = s * GODS;
  if (d.faith) A.faith[i] = clamp01(A.faith[i] + d.faith);
  if (d.trust) A.love[i] = clamp01(A.love[i] + d.trust);
  if (d.fear) A.fear[i] = clamp01(A.fear[i] + d.fear);
}

/** the answer's own work in the world; returns a word for the Chronicle's line where one is still open */
function act(x: PCtx, st: Settlement, m: MomentState, a: string, send: Send | null): Vars | void {
  const A = x.A, p = x.p;
  const o = m.other !== undefined ? x.ps.settlement(m.other) : undefined;
  const at = [st.pos[0], st.pos[1], st.pos[2]];
  const s0 = m.agents ? A.slotOf(m.agents[0]) : -1, s1 = m.agents && m.agents.length > 1 ? A.slotOf(m.agents[1]) : -1;
  const move = (d: Parameters<typeof moveSettlement>[2], t: Settlement = st): void => moveSettlement(x, t, d);
  switch (`${m.kind}.${a}`) {
    case 'word.near': cred(x, st, 0.05); move({ trust: 0.1, faith: 0.04 }); come(x, st, 'kneel'); return;
    case 'word.mind': cred(x, st, 0.05); move({ fear: 0.1, faith: 0.03, loyalty: 0.06 }); come(x, st, 'kneel'); return;
    case 'word.hands': move({ trust: 0.03, loyalty: -0.04 }); pride(x, st, 0.06); toWork(x, st); return;
    case 'word.silence': cred(x, st, -0.08); move({ faith: -0.02 }); return;

    case 'two.first': case 'two.second': {
      const [won, lost, id] = a === 'first' ? [st, o!, m.data!.a] : [o!, st, m.data!.b];
      const pr = peekRel(x.u, p.id, won.id)?.prayers.find((q) => q.id === id);
      if (pr) { send?.({ ...canonicalAnswer(p, won, pr.kind) }); hearPrayer(x, won, id); }
      move({ trust: -0.08, fear: 0.04 }, lost);
      opinion(x, lost, won, -0.1, 0);
      come(x, won, 'kneel');
      return;
    }
    case 'two.share':
      for (const t of [st, o!]) { for (const pr of peekRel(x.u, p.id, t.id)?.prayers ?? []) pr.until = Math.min(pr.until + x.day, pr.since + (WINDOW[pr.kind as keyof typeof WINDOW] + 2) * x.day); move({ trust: 0.03, loyalty: 0.04 }, t); }
      opinion(x, st, o!, 0.25);
      if (food(x, st) < food(x, o!)) sendAid(x, o!, st, 'kin'); else sendAid(x, st, o!, 'kin');
      come(x, st, 'kneel');
      return;
    case 'two.silence': move({ faith: -0.02 }); move({ faith: -0.02 }, o!); return;

    case 'defiance.strike': send?.({ k: 'defiance.answer', settlement: st.id, how: 'wrath' }); return;
    case 'defiance.bread': send?.({ k: 'defiance.answer', settlement: st.id, how: 'mercy' }); return;
    case 'defiance.sign': send?.({ k: 'defiance.answer', settlement: st.id, how: 'sign' }); return;
    case 'defiance.silence': send?.({ k: 'defiance.answer', settlement: st.id, how: 'patience' }); return;

    case 'sick.apart': {
      // those who carry it unseen in other houses never sicken: it stops where it is; the sick mend alone, a day later
      const d = m.data!.d, ill = members(x, st).filter((s) => A.disease[s] === d && x.tick >= A.infectT[s]);
      const homes = new Set(ill.map((s) => A.home[s]));
      for (const s of members(x, st)) {
        if (ill.includes(s)) { A.sickEnd[s] += x.day; need(x, s, NEED.belonging, -0.3); continue; }
        if (A.disease[s] === d && !homes.has(A.home[s])) { A.disease[s] = -1; A.infectT[s] = A.sickEnd[s] = 0; }
        if (d < 32 && !homes.has(A.home[s])) A.immune[s] |= 1 << d;
      }
      move({ fear: 0.07, trust: -0.02, faith: 0.03 });
      come(x, st, 'mourn', 30);
      return;
    }
    case 'sick.tend': {
      const d = m.data!.d, ill = members(x, st).filter((s) => A.disease[s] === d && x.tick >= A.infectT[s]);
      for (const s of ill) { A.health[s] = Math.min(1, A.health[s] + 0.25); A.sickEnd[s] = Math.min(A.sickEnd[s], x.tick + Math.max(60, Math.round((A.sickEnd[s] - x.tick) / 2))); need(x, s, NEED.belonging, 0.2); }
      const well = grownOf(x, st).filter((s) => A.disease[s] < 0 && free(x, s)).sort((q, w) => trait(x, w, TRAIT.sociability) - trait(x, q, TRAIT.sociability) || A.id[q] - A.id[w]).slice(0, Math.max(2, ill.length));
      for (const [i, s] of well.entries()) {
        const to = ill[i % ill.length];
        if (to === undefined) break;
        if (hashFloat(A.id[s], x.tick, 0x3a15, x.u.seed) < 0.3) infect(x, s, d);
        const q: [number, number, number] = [0, 0, 0];
        A.posAt(to, x.tick, q);
        interrupt(x, s);
        startTask(x, s, { kind: TASK.heal, goal: q, goalCell: p.cellAt(q), work: 60, target: A.id[to] });
      }
      move({ trust: 0.08, loyalty: 0.05, faith: 0.03 });
      return;
    }
    case 'sick.silence': move({ trust: -0.03, faith: -0.03 }); return;

    case 'heir.bold': lead(x, st, m.agents![1]); move({ fear: 0.07, loyalty: 0.05, faith: 0.03 }); come(x, st, 'kneel'); return;
    case 'heir.calm': lead(x, st, m.agents![2]); move({ trust: 0.07, loyalty: 0.05, faith: 0.03 }); come(x, st, 'kneel'); return;
    case 'heir.own': lead(x, st, m.agents![3]); move({ trust: 0.1, loyalty: -0.03 }); pride(x, st, 0.04); come(x, st, 'dance'); return;
    case 'heir.silence': all(x, st, NEED.belonging, -0.12); move({ loyalty: -0.05, faith: -0.02 }); return;

    case 'contact.fire': opinion(x, st, o!, 0.3); move({ trust: 0.08, faith: 0.03 }); move({ trust: 0.05, faith: 0.05 }, o!); sendAid(x, food(x, st) > food(x, o!) ? st : o!, food(x, st) > food(x, o!) ? o! : st, 'kin'); come(x, st, 'dance'); return;
    case 'contact.apart': { const r = ensureRelation(x, st.polity, o!.polity); if (r) { r.op[0] = r3(r.op[0] * 0.5); r.op[1] = r3(r.op[1] * 0.5); } move({ fear: 0.06, faith: 0.02 }); return; }
    case 'contact.ours': opinion(x, st, o!, -0.25, -0.35); pride(x, st, 0.1); move({ fear: 0.03, loyalty: 0.1, faith: 0.04 }); come(x, st, 'kneel'); return;
    case 'contact.silence': { const hot = most(x, grownOf(x, st), (s) => trait(x, s, TRAIT.aggression)); opinion(x, st, o!, hot >= 0 && trait(x, hot, TRAIT.aggression) > 0.7 ? -0.12 : 0.05); move({ faith: -0.02 }); return; }

    case 'store.open':
      if (!sendAid(x, o!, st, 'disaster')) { eat(x, o!, 0.5); send?.({ k: 'settlement.gift', settlement: st.id, items: { bread: Math.round(members(x, o!).length / 2) } }); }
      opinion(x, st, o!, 0.2, -0.05); move({ trust: 0.1, faith: 0.04 }); move({ fear: 0.04, trust: -0.04, loyalty: 0.03 }, o!); come(x, st, 'kneel'); return;
    case 'store.bread': send?.({ k: 'settlement.gift', settlement: st.id, items: { bread: Math.max(10, members(x, st).length * 2) } }); move({ trust: 0.07, loyalty: 0.05 }); opinion(x, st, o!, -0.1, 0); return;
    case 'store.keep': move({ fear: 0.1, trust: -0.08 }); move({ trust: 0.06, loyalty: 0.06 }, o!); opinion(x, st, o!, -0.25, 0); return;
    case 'store.even': { const mem = members(x, st); let t = 0; for (const s of mem) t += A.needs[s * NN + NEED.food]; const mean = t / Math.max(1, mem.length); for (const s of mem) A.needs[s * NN + NEED.food] = mean; all(x, st, NEED.belonging, 0.15); move({ trust: 0.08, loyalty: 0.03 }); come(x, st, 'kneel', 30); return; }
    case 'store.work': { for (const s of members(x, st)) need(x, s, NEED.food, A.flags[s] & (AgentFlag.child | AgentFlag.elder) ? -0.15 : 0.2); move({ fear: 0.08, loyalty: 0.03 }); toWork(x, st); return; }
    case 'store.silence': if (o) { move({ trust: -0.04, faith: -0.03 }); opinion(x, st, o, -0.1, 0); } else { for (const s of members(x, st)) need(x, s, NEED.food, trait(x, s, TRAIT.aggression) > 0.5 ? 0.2 : -0.08); move({ trust: -0.04, faith: -0.02 }); } return;

    case 'wrong.pardon': if (s0 >= 0) personal(x, s0, { faith: 0.2, trust: 0.25 }); if (s1 >= 0) personal(x, s1, { trust: -0.2 }); move({ trust: 0.07 }); return;
    case 'wrong.repay': {
      if (s0 >= 0) {
        A.traits[s0 * NT + TRAIT.aggression] = clamp01(trait(x, s0, TRAIT.aggression) - 0.1);
        A.traits[s0 * NT + TRAIT.diligence] = clamp01(trait(x, s0, TRAIT.diligence) + 0.1);
        if (free(x, s0)) { interrupt(x, s0); startTask(x, s0, { kind: TASK.repair, goal: at as [number, number, number], goalCell: st.cell, work: 120 }); }
      }
      if (s1 >= 0) { A.health[s1] = Math.min(1, A.health[s1] + 0.1); personal(x, s1, { trust: 0.1 }); }
      move({ trust: 0.04, fear: 0.04, loyalty: 0.04 });
      return;
    }
    case 'wrong.sky': {
      const q: [number, number, number] = [at[0], at[1], at[2]];
      if (s0 >= 0) A.posAt(s0, x.tick, q);
      const to = offsetPoint(q, 70, hashFloat(m.id, 0x3a16, 0, x.u.seed) * Math.PI * 2, p.st.radius, [0, 0, 0]);
      send?.({ k: 'miracle.lightning', pos: to });
      if (s0 >= 0) personal(x, s0, { fear: 0.4, faith: 0.3 });
      move({ fear: 0.08, faith: 0.03 });
      come(x, st, 'kneel');
      return;
    }
    case 'wrong.out': if (s0 >= 0 && o) exile(x, s0, st, o); move({ fear: 0.07, loyalty: 0.05 }); return;
    case 'wrong.silence': {
      const L = A.slotOf(st.leader), hard = L >= 0 && trait(x, L, TRAIT.aggression) > 0.5;
      if (s0 >= 0) { if (hard) { A.health[s0] = Math.max(0.3, A.health[s0] - 0.2); A.remember(s0, MEMK.wounded, x.tick, st.id); } else personal(x, s0, { trust: -0.05 }); }
      move({ trust: -0.03, faith: -0.02 });
      return { verdict: hard ? `beat ${m.v.pron}` : `let ${m.v.pron} go` };
    }

    case 'lost.show': if (s0 >= 0) { home(x, st, s0); personal(x, s0, { faith: 0.4, trust: 0.4 }); glow(x, s0); } move({ trust: 0.09, faith: 0.05 }); come(x, st, 'dance', 30); return;
    case 'lost.send': {
      if (s0 >= 0) {
        const q: [number, number, number] = [0, 0, 0];
        A.posAt(s0, x.tick, q);
        const l = grownOf(x, st).filter((s) => free(x, s) && A.needs[s * NN + NEED.water] > 0.3).sort((g, w) => trait(x, w, TRAIT.boldness) - trait(x, g, TRAIT.boldness) || A.id[g] - A.id[w]).slice(0, 3);
        for (const s of l) { interrupt(x, s); startTask(x, s, { kind: TASK.explore, goal: q, goalCell: p.cellAt(q), work: 10 }); }
        // the child waits where it is until they are there
        interrupt(x, s0); startTask(x, s0, { kind: TASK.wander, goal: q, goalCell: p.cellAt(q), work: 30 + Math.round(distM(p, q, st.pos) / 2) });
      }
      move({ trust: 0.05, loyalty: 0.06, faith: 0.03 });
      return;
    }
    case 'lost.learn': case 'lost.silence': {
      if (s0 >= 0) {
        const q: [number, number, number] = [0, 0, 0];
        A.posAt(s0, x.tick, q);
        interrupt(x, s0);
        startTask(x, s0, { kind: TASK.camp, goal: q, goalCell: p.cellAt(q), work: Math.min(14 * 60, Math.max(60, ticksUntilSun(x.u, p, x.tick, st.pos, 'rise', 8 * 60))) });
        need(x, s0, NEED.warmth, -0.2);
        if (a === 'learn') A.traits[s0 * NT + TRAIT.boldness] = clamp01(trait(x, s0, TRAIT.boldness) + 0.2);
      }
      move(a === 'learn' ? { fear: 0.08 } : { trust: -0.05, faith: -0.02 });
      return;
    }

    case 'feast.glad': eat(x, st, 0.6); all(x, st, NEED.belonging, 0.2); for (const s of members(x, st)) A.mood[s] = clamp01(A.mood[s] + 0.1); move({ trust: 0.07 }); come(x, st, 'dance', 90); return;
    case 'feast.cup': eat(x, st, 0.3); credit(x.u, p, st.id, Math.round(grownOf(x, st).length * 0.5)); move({ fear: 0.05, loyalty: 0.07, faith: 0.04 }); come(x, st, 'kneel'); return;
    case 'feast.lay': if (st.land) st.land.gatherings = st.land.gatherings.filter((g) => g.from !== m.data!.from || g.kind === 'funeral' || g.kind === 'wedding'); all(x, st, NEED.belonging, -0.08); move({ fear: 0.07, faith: 0.02 }); toWork(x, st); return;
    case 'feast.silence': eat(x, st, 0.3); move({ faith: -0.02 }); return;

    case 'grave.with': all(x, st, NEED.belonging, 0.1); move({ trust: 0.08, faith: 0.05 }); come(x, st, 'kneel'); return;
    case 'grave.earth': all(x, st, NEED.belonging, 0.2); move({ trust: 0.03, loyalty: -0.02 }); pride(x, st, 0.04); come(x, st, 'mourn'); return;
    case 'grave.live': move({ fear: 0.09, faith: 0.03 }); for (const s of grownOf(x, st)) A.traits[s * NT + TRAIT.aggression] = clamp01(trait(x, s, TRAIT.aggression) - 0.03); come(x, st, 'mourn'); return;
    case 'grave.silence': move({ faith: -0.04 }); return;

    case 'craft.mine': move({ faith: 0.06, fear: 0.04, loyalty: 0.06 }); pride(x, st, -0.05); come(x, st, 'kneel'); return;
    case 'craft.yours': pride(x, st, 0.07); move({ trust: 0.06 }); for (const s of grownOf(x, st)) A.traits[s * NT + TRAIT.curiosity] = clamp01(trait(x, s, TRAIT.curiosity) + 0.05); come(x, st, 'dance', 30); return;
    case 'craft.teach': {
      let n = 0;
      for (const s of grownOf(x, st).sort((q, w) => trait(x, w, TRAIT.curiosity) - trait(x, q, TRAIT.curiosity) || A.id[q] - A.id[w])) { if (n >= 4) break; if (!A.knows(s, m.data!.k) && learn(x, s, m.data!.k, 'teach')) n++; }
      move({ trust: 0.04, loyalty: 0.04, faith: 0.02 });
      come(x, st, 'kneel', 60);
      return;
    }
    case 'craft.silence': all(x, st, NEED.belonging, -0.05); pride(x, st, 0.03); return;
  }
}

function cred(x: PCtx, st: Settlement, d: number): void {
  const ph = prophetOfSettlement(x.u, x.p.id, st.id);
  if (ph) ph.credibility = r3(clamp01(ph.credibility + d));
}
function home(x: PCtx, st: Settlement, s: number): void {
  interrupt(x, s);
  startTask(x, s, { kind: TASK.wander, goal: [st.pos[0], st.pos[1], st.pos[2]], goalCell: st.cell, work: 10 });
}
/** what went before the child: seen in the world where it stood */
function glow(x: PCtx, s: number): void {
  const q: [number, number, number] = [0, 0, 0];
  x.A.posAt(s, x.tick, q);
  x.u.emit({ t: 'miracle', planet: x.p.id, pos: q, a: 40, data: { kind: 'heal', radius: 30 } });
}

function answer(x: PCtx, st: Settlement, m: MomentState, a: string, send: Send | null): string {
  const u = x.u, M = momentsOf(u), o = m.other !== undefined ? x.ps.settlement(m.other) : undefined;
  const opt = wordsOf(m).opts.find((q) => q.id === a)!;
  delete M.open;
  // (patience with an unanswered defiance is what defiance.ts already makes of ten days of nothing)
  const more = act(x, st, m, a, send);
  const silent = a === 'silence';
  if (!silent) {
    if (m.kind !== 'defiance') reachTalk(u, x.p.id, st.id, REACH.talk.choice);
    if (o && (m.kind === 'two' || m.kind === 'store' || m.kind === 'contact')) reachTalk(u, x.p.id, o.id, REACH.talk.choice);
  }
  let text = '';
  if (opt.line) {
    text = fill(opt.line, { ...m.v, ...(more ?? {}) });
    text = text.charAt(0).toUpperCase() + text.slice(1);
    const w = silent ? 1 : 2;
    u.chronicleAdd(x.p, 'god', text, w, [settlementRef(x, st), ...(o ? [settlementRef(x, o)] : [])]);
    remember(st, u.tick, 'god', text, w);
  }
  u.emit({ t: 'moment.answered', planet: x.p.id, pos: [st.pos[0], st.pos[1], st.pos[2]], ref: settlementRef(x, st), text, data: { id: m.id, kind: m.kind, answer: a, settlement: st.id, late: send ? 0 : 1 } });
  return text;
}

// ───────────────────────────── views, commands ─────────────────────────────

/** PlanetSnap.moment: the open choice of this world in words (null: none) */
export function momentView(u: Universe, p: Planet): MomentView | null {
  const m = openMoment(u);
  const st = m && m.planet === p.id ? p.people?.settlement(m.settlement) : undefined;
  if (!m || !st) return null;
  const w = wordsOf(m), cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), f = (s: string) => cap(fill(s, m.v));
  let pos: [number, number, number] = [st.pos[0], st.pos[1], st.pos[2]];
  if (m.kind === 'lost') { const s = p.people!.agents.slotOf(m.agents![0]); if (s >= 0) p.people!.agents.posAt(s, u.tick, pos = [0, 0, 0]); }
  return { id: m.id, kind: m.kind, settlement: m.settlement, title: f(w.title), pill: f(w.pill), meta: f(w.meta), why: f(w.why), since: m.since, until: m.until, pos,
    options: w.opts.map((o) => ({ id: o.id, label: f(o.label), says: fill(o.says, m.v) })) };
}

export function momentsQuery(u: Universe): Record<string, unknown> {
  const M = u.god.rel?.moments;
  const p = M?.open ? u.planets.find((q) => q.id === M.open!.planet) : undefined;
  return { open: p ? momentView(u, p) : null, last: M?.last ?? -1, n: M?.n ?? 0, kinds: { ...(M?.kinds ?? {}) } };
}

export function registerMoments(reg: CommandRegistry): void {
  reg.register('moment.answer', ({ u }, a) => {
    const m = openMoment(u);
    if (!m || (typeof a.id === 'number' && a.id !== m.id)) return fail('That moment has passed.');
    const p = u.planets.find((q) => q.id === m.planet);
    const st = p?.people?.settlement(m.settlement);
    if (!p || !st || st.fallen >= 0) return fail('That moment has passed.');
    const id = String(a.answer);
    const opt = wordsOf(m).opts.find((q) => q.id === id);
    if (!opt) return fail(`Answer how? (${wordsOf(m).opts.map((q) => q.id).join(', ')})`);
    let said = '';
    const text = answer(makeCtx(u, p), st, m, id, (c) => { const r = reg.dispatch(u, { ...c, planet: p.id } as never); said ||= r.msg ?? ''; return r; });
    return ok(text || said || `${fill(opt.label, m.v)}.`);
  }, { desc: 'Answer what the people have put to you', category: 'People', params: { answer: { type: 'string', required: true }, id: { type: 'int' } } });

  // for tests and pictures: put one to the god now, if it can really be found in the world
  reg.register('moment.raise', ({ u, p }, a) => {
    if (!p.people || !u.god.bound) return fail('Nobody here puts anything to you.');
    const x = makeCtx(u, p), kind = String(a.kind) as MomentKind;
    if (!FIND[kind]) return fail(`There is no moment of that kind (${MOMENT_KINDS.join(', ')}).`);
    for (const st of p.people.settlements) {
      if (st.fallen >= 0 || st.band || (typeof a.settlement === 'number' && a.settlement !== st.id)) continue;
      const f = FIND[kind](x, st);
      if (f) { const m = raise(x, st, kind, f); return ok(fill(wordsOf(m).title, m.v)); }
    }
    return fail('Nothing of that kind has happened.');
  }, { desc: 'Put a choice to the god now', category: 'Debug', params: { kind: { type: 'string', required: true }, settlement: { type: 'int' } } });

  // the other great choices give talk too (reach.ts: the answer to something put to the god): the tower's league, the
  // towns of a promise. Saying nothing (covenant.decline) gives none.
  reg.after.push((u, cmd, p, res) => {
    if (!res.ok || !u.god.bound || (typeof cmd.god === 'number' && cmd.god !== 0)) return;
    const R = u.god.rel;
    if (!R) return;
    if (/^tower\.(confuse|strike|warn|let)$/.test(cmd.k)) {
      const t = (R.towers ?? []).filter((q) => (typeof cmd.tower === 'number' ? q.id === cmd.tower : q.planet === p?.id)).pop();
      for (const sid of t?.league ?? []) reachTalk(u, t!.planet, sid, REACH.talk.choice);
    } else if (cmd.k === 'covenant.make') {
      const c = (R.covenants ?? [])[(R.covenants ?? []).length - 1];
      if (c && u.tick - c.made <= 1) for (const sid of c.settlements) reachTalk(u, c.planet, sid, REACH.talk.choice);
    }
  });
}
