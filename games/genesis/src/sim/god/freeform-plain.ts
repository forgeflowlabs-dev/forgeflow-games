// GENESIS — plain sentences (stage 1, audit G8): what a new player types before learning any of the parser's words ("make it
// rain on the town", "feed them", "heal the sick", "show me the village", "help"). Read before anything else, it changes no
// world: it says each clause again in the words the parser knows ("give Aru food"), names the town that "the village" and
// "them" mean, looks at a thing, answers a question of play, or asks one short question with up to three sentences that
// would do it. What it does not know it leaves alone (null) for the parser. Every quoted suggestion is a sentence the parser
// carries out (tests/gate-corpus.test.ts holds them to it).

import type { Universe } from '../world/universe.ts';
import type { Planet } from '../world/planet.ts';
import type { Command } from '../types.ts';
import type { Settlement } from '../people/state.ts';
import { makeCtx } from '../people/ctx.ts';
import { agentName } from '../people/util.ts';
import { distM } from '../people/world.ts';
import { AgentFlag } from '../types.ts';
import { prayersOf } from './prayers.ts';
import { peekRel } from './regard.ts';

/** what a plain clause means: other words for it, a question back, an answer, a thing to look at, or an act of its own */
export interface Plain {
  text?: string;
  ask?: string;
  answer?: string;
  look?: { kind: 'settlement' | 'agent'; id: number; planet: number };
  cmd?: { c: Command; label: string };
}

interface LiveName { name: string; kind: string; id: number; planet: number; pos?: ArrayLike<number> }

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TOWN = '(?:town|village|settlement|city|camp|tribe)';

/** "Punish how? Did you mean "a", "b" or "c"?": one short question, and up to three sentences that do it */
export function askWith(lead: string, says: string[]): string {
  const q = says.slice(0, 3).map((s) => `"${s}"`);
  return q.length ? `${lead} Did you mean ${q.length > 1 ? `${q.slice(0, -1).join(', ')} or ${q[q.length - 1]}` : q[0]}?` : lead;
}

/** the standing town the god most likely speaks of: the one it looks at, the only one, else the largest (`sure`: false) */
export function townMeant(u: Universe, p: Planet | undefined): { st: Settlement; sure: boolean } | null {
  const all = (p?.people?.settlements ?? []).filter((s) => s.fallen < 0);
  const sts = all.some((s) => !s.band) ? all.filter((s) => !s.band) : all;
  if (!p || !sts.length) return null;
  if (sts.length === 1) return { st: sts[0], sure: true };
  const at = u.focus && u.focus.planet === p.id ? u.focus.pos : null;
  if (at) {
    let best: Settlement | null = null, bd = 1500;
    for (const s of sts) { const d = distM(p, at, s.pos); if (d < bd) { bd = d; best = s; } }
    if (best) return { st: best, sure: true };
  }
  const n = (s: Settlement): number => p.people.members.get(s.id)?.length ?? 0;
  return { st: sts.slice().sort((a, b) => n(b) - n(a) || a.id - b.id)[0], sure: false };
}

/** the one who leads a town, else its eldest grown person: somebody to name in a suggestion */
function leaderOf(u: Universe, p: Planet, st: Settlement): string | null {
  const x = makeCtx(u, p);
  let slot = -1;
  for (const s of p.people.members.get(st.id) ?? []) {
    if (!x.A.alive[s] || x.A.flags[s] & AgentFlag.child) continue;
    if (x.A.id[s] === st.leader) { slot = s; break; }
    if (slot < 0 || x.A.birth[s] < x.A.birth[slot]) slot = s;
  }
  return slot >= 0 ? agentName(x, slot) : null;
}

/**
 * "the village", "my town", "that settlement" by its name, so that everything after reads it as a place. Returns the text,
 * the name put in, or the question which one when several stand and none is near where the god looks.
 */
export function nameTheTown(u: Universe, p: Planet | undefined, text: string, live: LiveName[]): { text: string; name?: string; ask?: string } {
  const of = new RegExp(`\\b(?:the|my|our|this|that) ${TOWN} of (?=(?:${live.filter((l) => l.kind === 'settlement').map((l) => esc(l.name)).join('|') || '\\b\\B'})\\b)`, 'g');
  text = text.replace(of, '');
  const re = new RegExp(`\\b(?:the|my|our|this|that|their|your) ${TOWN}\\b(?! (?:hall|square|walls?|well|elders?|chief|leader|priest|names?)\\b)`);
  if (!re.test(text) || live.some((l) => l.kind === 'settlement' && new RegExp(`\\b${esc(l.name)}\\b`).test(text))) return { text };
  // (a town still to be made, or a question about all of them, names none)
  if (/\b(?:found|new|another|second|third|every|all|each)\b/.test(text)) return { text };
  const t = townMeant(u, p);
  if (!t) return { text };
  const all = new RegExp(re.source, 'g');
  if (!t.sure) {
    const near = p!.people.settlements.filter((s) => s.fallen < 0 && !s.band).slice(0, 3);
    return { text, ask: askWith('Which town?', near.map((s) => text.replace(all, s.name))) };
  }
  return { text: text.replace(all, t.st.name.toLowerCase()), name: t.st.name };
}

/** everything the rules may put into an answer */
interface Known { u: Universe; p: Planet; st: Settlement; T: string; leader: string; prophet: string | null; people: string; prays: { name: string; kinds: string[] } | null }

type Rule = [RegExp, string | ((m: RegExpMatchArray, k: Known) => string | Plain | null)];

/** the god walks in a person's body: "go to the village" is then a walk, not a look */
const possessing = (u: Universe): boolean => u.god.possession.some((q) => q.god === 0);

const ask = (lead: string, ...says: string[]): Plain => ({ ask: askWith(lead, says) });

/** the sentence that answers a prayer of each kind */
const NEED: Record<string, (T: string) => string> = {
  rain: (T) => `make it rain on ${T}`, food: (T) => `give ${T} food`, healing: (T) => `cure ${T}`, warmth: (T) => `clear the skies over ${T}`,
  protection: (T) => `shield ${T}`, rebuilding: (T) => `build a house in ${T}`, sign: (T) => `show ${T} a sign`,
};
const KIND_WORDS: Record<string, string> = { sign: 'a sign', rebuilding: 'help to rebuild' };

/** three things that would help this town now: what it prays for first */
function helps(k: Known): string[] {
  const want = (k.prays && k.prays.name === k.T ? k.prays.kinds : []).map((q) => NEED[q]?.(k.T)).filter((x): x is string => !!x);
  return [...new Set([...want, `give ${k.T} food`, `cure ${k.T}`, `make it rain on ${k.T}`])].slice(0, 3);
}

/** the rules for a clause, tried in order; `$T` the town, `$L` its leader, `$S` its people's name. P: the people, or a town */
function rules(P: string, T: string): Rule[] {
  const PT = `(?:${P})(?: (?:in|of|at|from) (?:${T}))?`;
  const r = (s: string): RegExp => new RegExp(`^(?:${s.replace(/<P>/g, PT).replace(/<T>/g, `(?:${T})`)})$`);
  return [
    // ── the player's own questions ──
    [r('(?:please )?(?:help|help me|what can (?:i|you) (?:do|say|ask)(?: now| here| next)?|what (?:should|do|must) i do(?: now| next| here)?|what now|how do i (?:play|start|begin)|how does this work|commands|options|what are my powers|show me what i can do|list powers)'),
      (_m, k) => ({ answer: `Say it plainly: "make it rain on ${k.T}", "give ${k.T} food", "show ${k.T} a sign".${k.prays ? ` ${k.prays.name} prays for ${k.prays.kinds.map((q) => KIND_WORDS[q] ?? q).join(' and ')}.` : ''}` })],
    [r('(?:undo|undo (?:that|it|this|the last(?: one| act| thing)?)|take (?:it|that) back|i did not mean (?:that|it)|i didn\'t mean (?:that|it))'), () => ask('What is done can only be gone back before.', 'rewind an hour')],
    [r('(?:do nothing|nothing|never ?mind|no|yes|ok|okay|hello|hi|hey|goodbye|bye|thank you|thanks|amen)'), () => ({ answer: 'Nothing is done.' })],
    // ── looking ──
    [r('(?:show me|go to|take me to|bring me to|fly to|look at|look over|look on|zoom (?:in )?(?:to|on)|let me see|i want to see|find|return to)(?: the)? <P>'),
      (_m, k) => (possessing(k.u) ? null : { answer: `${k.T}.`, look: { kind: 'settlement', id: k.st.id, planet: k.p.id } })],
    [/^show me\b(?! how\b).*/, (_m, k) => ask('Look at what? Name a town or a person.', `show me ${k.T}`, `show me ${k.leader}`)],
    // ── prayers and moods, asked ──
    [r('(?:what (?:do|does) <P> (?:want|need|wish for|ask for|pray for|ask of me)|(?:what|why) are <P> praying(?: for)?|why (?:do|does) <P> pray|are <P> praying|what is <P> praying for|who (?:prays|is praying))'), (_m, k) => `what does ${k.T} pray for`],
    [r('(?:are|is) <P> (?:happy|sad|angry|content|well|afraid|unhappy|pleased)(?: with me)?|how (?:are|do|does|is) <P>(?: feel(?:ing)?| doing)?(?: about me)?|(?:do|does) <P> (?:love|fear|like|hate|trust|know) me|why (?:do|does) <P> (?:love|fear|like|hate|not love) me|what (?:do|does) <P> think of me'), (_m, k) => `how do the people of ${k.T} feel`],
    [r('(?:who are <P>|what are <P> doing|what is <P> doing|what is <P>|who lives (?:here|there|in <T>)|tell me about <P>|describe <P>)'), (_m, k) => `tell me about ${k.T}`],
    [r('(?:who is (?:the|their) (?:leader|chief|king|queen|elder|ruler)(?: (?:of|in) <T>)?|who (?:leads|rules|is in charge)(?: of)?(?: <P>)?)'), (_m, k) => `who leads ${k.T}`],
    [r('(?:are|is) <P> (?:hungry|starving|fed)|(?:do|does|have|has) <P> (?:have |got )?(?:enough |any )?food'), (_m, k) => `is ${k.T} hungry`],
    [r('(?:are|is) (?:<P>|anyone|anybody|someone) (?:sick|ill|healthy|dying)'), (_m, k) => `is ${k.T} sick`],
    [/^(?:who am i|what am i|what kind of god am i)$/, () => 'what kind of god am i'],
    // ── to be known ──
    [r('(?:tell|let|show|remind) <P> (?:know |see )?(?:that |about )?(?:i|i\'m|im|me|god|their god)\\b(?! will\\b| am going\\b| shall\\b).*'), (_m, k) => `show ${k.T} a sign`],
    [r('(?:i am (?:your |the |a |their )?(?:god|lord|creator)|i am (?:here|real|watching|with you)|i exist|(?:show|reveal|announce) (?:yourself|myself)(?: to <P>)?|appear(?: to <P>| before <P>)?|let <P> see me|make myself known)'), (_m, k) => `show ${k.T} a sign`],
    [r('(?:send|give|show|make|grant)(?: <P>)? (?:me )?(?:a |an |some |my )?(?:sign|omen|wonder)s?(?: to <P>)?'), (_m, k) => `show ${k.T} a sign`],
    [r('(?:speak|talk|say something|say hello)(?: (?:to|with) <P>)?'), (_m, k) => (k.prophet
      ? ask('They hear you through your prophet and in signs.', `tell ${k.T} through ${k.prophet} that rain will come in two days`, `show ${k.T} a sign`)
      : ask('They hear you in signs, or through a prophet.', `show ${k.T} a sign`, `make ${k.leader} my prophet`))],
    // ── what they pray for ──
    [r('(?:answer|grant|hear|fulfil|fulfill) (?:the |their |a |every |all )?(?:prayers?|wish(?:es)?|pleas?)(?: of <P>)?|answer <P>|listen to <P>'), (m, k) => (k.prays ? `answer the prayers of ${k.prays.name}` : new RegExp(`\\b(?:${T})\\b`).test(m[0]) ? null : { answer: 'Nobody prays for anything now.' })],
    // ── mercy ──
    [r('(?:forgive|pardon) <P>'), (_m, k) => (defied(k) ? `forgive ${k.T}` : { answer: `${k.T} has done nothing that needs forgiving.` })],
    [r('(?:make|let) <P> forgive me'), (_m, k) => ask('That is theirs to give.', `bless ${k.T}`, `make ${k.T} love me`)],
    [r('(?:(?:please )?(?:feed|nourish)) <P>|(?:give|send|bring|offer|grant|drop|deliver)(?: <P>)? (?:some |more |plenty of |lots of )?(?:food|bread|something to eat|manna|a feast|a meal|meals)(?: from (?:heaven|the sky|above))?(?: (?:to|for|on) <P>)?|<P> (?:is|are) (?:hungry|starving)|end (?:the|their) (?:famine|hunger)|(?:let|make) no ?(?:body|one)(?: in <T>)? (?:be |go |stay )?hungry|let nobody in <T> be hungry'),
      (_m, k) => `give ${k.T} food`],
    [r('(?:give|send|bring|get)(?: <P>)? (?:some |more |fresh )?(?:water|rain|something to drink)(?: (?:to|for) <P>)?|water (?:(?:the|their|my|<T>\'?s?) )?(?:crops|fields|farms|gardens|plants|land)(?: (?:in|of|at|near) <T>)?|<P> (?:is|are) thirsty'), (_m, k) => `make it rain on ${k.T}`],
    [r('(?:heal|cure|mend|treat|nurse|save|help) (?:all )?(?:the |their |my |those who are )?(?:sick|ill|diseased|sickness|disease|dying)(?: people| ones| children)?(?: (?:in|of|at) <T>)?|(?:make|get) (?:the sick|<P>) (?:well|healthy|better)(?: again)?|(?:stop|end) (?:the|their) (?:sickness|disease|dying|coughing)(?: in <T>)?|the sick (?:must|should|will|shall) be (?:healed|cured|well)|let the sick be (?:healed|cured|well)|<P> (?:is|are) (?:sick|ill)'), (_m, k) => `cure ${k.T}`],
    [r('(?:heal|mend|nurse) (?:<P>|(?:the )?(?:wounded|injured|hurt)(?: (?:in|of) <T>)?)'), (_m, k) => `heal the people of ${k.T}`],
    [r('(?:make|let|help|have) <P> (?:be |feel )?(?:happy|glad|joyful|merry|content|smile|laugh|cheerful|feel better|at peace)|(?:cheer(?: up)?|comfort|console|encourage|gladden|reward|praise) <P>(?: up)?|bless <P>'), (_m, k) => `bless ${k.T}`],
    [r('(?:protect|shield|guard|defend|keep) <P>(?: safe)?(?: (?:from|against) (?:harm|danger|everything|evil|all harm|the wolves|the storm|the wind|the cold))?'), (_m, k) => `shield ${k.T}`],
    [r('(?:help|save|rescue|aid|look after|take care of|watch over|care for|be good to|do something for) <P>'), (_m, k) => ask(`Help ${k.T} how?`, ...helps(k))],
    // ── fear ──
    [r('(?:scare|frighten|terrify|spook) <P>'), (_m, k) => `make ${k.T} fear me`],
    [r('warn <P>'), (_m, k) => `warn ${k.T}`],
    [r('(?:punish|chastise) (?:<P>|(?:the |all the )?(?:wicked|sinners?|guilty|evil|bad|unfaithful|unbelievers)(?: ones| people)?(?: (?:in|of) <T>)?)'), (_m, k) => (defied(k) ? null : ask('Punish how?', `strike ${k.T} with lightning`, `curse ${k.T}`, `warn ${k.T}`))],
    [r('(?:make|let|i want) <P> (?:to )?(love|fear|worship|trust|obey|believe in|adore|follow|pray to) me'), (m, k) => `make ${k.T} ${m[1] === 'follow' ? 'worship' : m[1] === 'pray to' ? 'worship' : m[1]} me`],
    // ── the people themselves ──
    [r('(?:make|create|add|send|bring|spawn|i want|give me|we need)(?: <T>)? (?:some )?(?:more |new |other )?(?:people|humans|villagers|settlers|persons)(?: (?:to|in|for|here|at) ?(?:<P>)?)?|more people'), (_m, k) => `add people to ${k.T}`],
    [r('(?:make|let|help|have) <P> (?:have |make |bear )?(?:have )?(?:more )?(?:babies|children|kids|multiply|breed|a baby|a child)|make (?:babies|(?:the |a )?wom[ae]n(?: (?:in|of) <T>)? pregnant)|(?:be fruitful and )?multiply|more (?:babies|children)|let there be children'), (_m, k) => `a child is born in ${k.T}`],
    [r('(?:make|create|send|bring)(?: me)? (?:a man and a woman|a woman and a man|adam and eve|eve and adam|two people|a couple|a human|a man|a woman|a person|humans|mankind|humanity)(?: (?:near|in|to|at|for) <T>)?'), (m, k) => `set down ${/\b(human|man|woman|person)$/.test(m[0]) && !/ and /.test(m[0]) ? 'one person' : 'two people'} near ${k.T}`],
    [r('(?:make|let|help|have) <T> (?:be |get |become )?(?:bigger|larger|big|huge|grow|grow bigger|great|a city)|(?:grow|expand|enlarge|extend) <T>|<T> (?:must|should) grow|a bigger <T>'), (_m, k) => ask('A town grows by its people, its houses and its food.', `add people to ${k.T}`, `build a house in ${k.T}`, `make the land around ${k.T} fertile`)],
    [r('make <P> (?:wise|wiser|smart|smarter|clever|cleverer|learn|learn something|think)|teach <P>(?: something(?: new| useful)?| more| things)?|give <P> (?:knowledge|wisdom|an idea|ideas)'), (_m, k) => `teach ${k.T} what comes next`],
    [r('make <P> (?:rich|richer|wealthy|prosper|prosperous)|let <P> prosper'), (_m, k) => ask('Rich in what?', `give ${k.T} food`, `give ${k.T} 20 bronze`, `make the land around ${k.T} fertile`)],
    [r('make (?:<P>|him|her|the men) (?:strong|stronger|brave|braver|good|better people|kind|kinder|nice|honest|peaceful|beautiful|free)'), (_m, k) => ask('What they become is theirs.', `inspire ${k.leader}`, `bless ${k.T}`)],
    [r('make <P> live (?:longer|long lives|a long time|long)|let <P> live (?:longer|long)|long life(?: (?:to|for) <P>)?'), (_m, k) => `let the ${k.people} live twice as long`],
    [r('(?:make|let) (?:<P>|him|her) (?:immortal|live forever|never die|not die)|(?:give|grant) <P> immortality|let no ?one die|nobody (?:must|should|will) die'), (_m, k) => ask('Everyone here dies in time.', `let the ${k.people} live twice as long`)],
    [r('(?:make|let|have) <P> (?:fight|attack|go to war|make war)(?: each other)?'), () => 'start a war'],
    [r('(?:make <P> )?stop (?:the )?(?:fighting|wars?|killing)(?: each other)?|end (?:the )?(?:fighting|wars?)|make <P> (?:get along|be friends|make peace)'), () => 'make peace'],
    [r('(?:split|divide) <P>(?: (?:up|apart))?(?: (?:in|into) .*)?'), (_m, k) => `split ${k.T}`],
    [r('(?:send|give|bring|make|create|summon|call|raise|grant|find)(?: me)?(?: <P>)? (?:a |an |the |my |some |another )?(?:new |great |strong )?(?:hero|heroes|saviou?r|messiah|jesus|christ|angels?|saint|champion|king|queen|leader|chief|ruler|wise man|teacher|warriors?|soldiers?|army|genius|god king)(?: (?:to|for|in|from) (?:<P>|heaven|above))?'), (_m, k) => ask('Nobody comes from outside the world; the great are found among them.', `make ${k.leader} my prophet`, `inspire ${k.leader}`)],
    [/\b(?:resurrect|revive|raise|bring back|wake|restore)\b.*\b(?:dead|died|fallen)\b.*/, () => ask('The dead do not come back.', 'rewind a day')],
    // ── time and sky ──
    [/^(?:(?:make|let) (?:the |it )?sun ?rise|(?:make|let) the sun come up|sunrise|bring the (?:dawn|morning|sun up)|wake the sun)$/, () => 'make it dawn'],
    [/^(?:(?:make|let) (?:the |it )?sun ?set|(?:make|let) the sun go down|sunset|bring the (?:dusk|evening))$/, () => 'make it dusk'],
    [/^(?:skip|go|jump|move|wait|fast forward|skip ahead|go forward)(?: forward| ahead| on)?(?: to| until)?(?: the)? (?:next|a|one) (day|week|year|season)$|^(?:skip|wait) (?:to|until|till) (?:tomorrow|morning)$|^tomorrow$/, (m) => `go forward one ${m[1] ?? 'day'}`],
    [r('(?:less|no more|enough|too much) rain|stop (?:it )?raining|make (?:it|the rain) stop(?: raining)?|(?:good|nice|fair|better|calm) weather(?: (?:for|over|in) <P>)?|(?:make|let) it (?:be )?(?:sunny|sunny again|clear|dry)(?: (?:over|in|for) <P>)?|(?:bring|give(?: <P>)?|send|let) (?:back |out )?(?:the )?(?:sun|sunshine|a nice summer|a nice day|good weather)(?: shine)?(?: (?:to|on|over|for) <P>)?|(?:melt|clear|stop) the snow'), (_m, k) => `clear the skies over ${k.T}`],
    [/^(?:make it (?:windy|blow|more windy)|blow|more wind|let the wind blow|blow the wind|send (?:a |the )?wind)$/, () => 'make the wind blow from the west'],
    [/^(?:make it (warmer|hotter|colder|cooler)|(warmer|hotter|colder|cooler)|(?:warm|heat) it up|cool it down|it is too (?:cold|hot))(?: here| please)?$/, (m) => `make the world ${/(cold(?!\b.*too)|cool)/.test(m[0]) && !/too cold/.test(m[0]) || /too hot/.test(m[0]) ? 'colder' : 'warmer'}`],
    [/^swap\b.*\b(?:sun|moon|stars?)\b.*/, (_m, k) => ask('The sun and the moon keep their places.', 'make it noon', `an eclipse over ${k.T}`)],
    // ── land and water ──
    [/^(?:make|create|dig|add|put)(?: me)? (?:a |an |some )(?:small |big |new |little )?(?:lake|pond|pool)\b(.*)$/, (m) => `pour water${m[1] || ' here'}`],
    [/^(?:make|create|add|put)(?: me)? (?:a |an |some )(?:small |new |little |big )?hills?\b(.*)$/, (m) => `raise the land${m[1] || ' here'}`],
    [/^(?:(?:make|create|dig|cut) (?:a |an |some )(?:small |new |little |big |deep )?(?:valley|hole|pit|ditch)s?|dig(?= here|$))\b(.*)$/, (m) => `lower the land${m[1] || ' here'}`],
    [/^(?:split|part|divide|open) the (?:sea|seas|ocean|water|waters|river)\b.*$/, () => ask('The water will not part.', 'lower the seas', 'raise the land here')],
    [/^(?:split|move|break|shift) (?:the|a|that|this) (?:mountain|hill)s?\b.*$/, () => ask('A mountain does not move; the land can rise and sink.', 'raise the land here', 'lower the land here')],
    [/^(?:turn|change|make) (?:the |all the |their |all )?(?:rivers?|waters?|seas?|lakes?|ocean)(?: (?:in|of|near|at) .+?)? (?:in ?to |to |run |run with )?(?:blood|blood red|bloody|red)$/, (_m, k) => ask('Water stays water; the rain can fall red.', `send red rain on ${k.T}`)],
    [/^(?:build|make|put)(?: me)? (?:a |the )?bridges?\b.*$/, () => ask('There are no bridges in this world yet.', 'raise the land here')],
    [/^(?:dry|empty) (?:up |out )?the (?:river|lake|pond|water|sea)\b(.*)$/, (m) => `drain the water${m[1] || ' here'}`],
    [/^(?:a )?(?:bigger|larger|more|deeper|higher) (?:seas?|oceans?)$|^make the (?:seas?|oceans?) (?:bigger|larger|deeper|higher|rise)$/, () => 'raise the seas'],
    [/^(?:a )?(?:smaller|less|lower|shallower) (?:seas?|oceans?)$|^make the (?:seas?|oceans?) (?:smaller|lower|fall|sink)$/, () => 'lower the seas'],
    [/^(?:remove|melt|clear) (?:all )?(?:the )?ice$/, () => 'melt the ice'],
    [r('(?:grow|plant|make|sow|start)(?: <P>)? (?:some |the |more |their )?(?:crops?|fields?|farms?|food|wheat fields?)(?: (?:in|near|around|for|at|by) <P>)?'), (_m, k) => `plant wheat near ${k.T}`],
    [r('(?:make|let|help) (?:the |their |<T>\'?s? )?(?:crops?|fields?|harvest|farms?)(?: (?:in|of|near) <T>)? (?:grow|grow faster|grow well|better|rich|plentiful|good)|bless (?:the|their) (?:harvest|crops|fields|land)|(?:a )?(?:good|better|rich|great) harvest(?: (?:for|to|in) <P>)?|make the (?:land|soil|ground|earth) (?:rich|fertile|better|good)'), (_m, k) => `make the land around ${k.T} fertile`],
    [r('(?:make |add |grow |plant |more |some )+trees?(?: grow)?(?: (?:near|around|by|in|at) <P>)?|make (?:the )?trees grow|a forest'), (_m, k) => `plant trees near ${k.T}`],
    [r('(?:make|add|create|bring|send|spawn|give(?: <P>)?)(?: me)? (?:some |more |new |wild )?(?:animals?|beasts?|wildlife|creatures?)(?: (?:to|for|near|in) <P>)?'), (_m, k) => ask('Which animals?', `send deer to ${k.T}`, `send sheep to ${k.T}`, `send wolves to ${k.T}`)],
    [r('(?:drop|hurl|throw|roll|toss|fling) (?:a |an |some |the )?(?:big |huge |giant |large )?(?:rock|boulder|stone)s?(?: (?:on|onto|at|into|over) <P>)'), (_m, k) => `throw a rock at ${k.T}`],
    [r('name <T> (.+)'), (m, k) => `rename ${k.T} to ${m[1].replace(/^(?:to|as) /, '')}`],
    // ── fire ──
    [r('(?:stop|put out|douse|end|fight|extinguish|quench|kill|drown) (?:the |that |this |all the |every )?(?:fires?|flames?|burning|blaze|wildfire)(?: (?:in|at|near) <T>)?|<P> (?:is|are) (?:on fire|burning)'), (m, k) => (new RegExp(`\\b(?:${T})\\b`).test(m[0]) || !k.u.focus ? `put out the fires in ${k.T}` : 'put out the fires here')],
    // ── building ──
    [r('(?:build|make|raise|put up|give(?: <P>)?)(?: me)? (a|an|some|more) (house|houses|home|homes|hut|huts|temple|shrine|market|well|wall|walls|school|library|granary|workshop|tower|dock|mill|forge)(?: (?:for|in|at|to) (?:<P>|me))?'),
      (m, k) => `build ${/^(some|more)$/.test(m[1]) ? '' : `${m[1]} `}${m[2] === 'home' ? 'house' : m[2] === 'homes' ? 'houses' : m[2]} in ${k.T}`],
  ];
}

/** has this town defied the god in the open? (then to forgive or to punish is an answer to it: god/freeform-signs.ts) */
function defied(k: Known): boolean {
  const all = k.p.people.settlements.filter((s) => s.fallen < 0 && !s.band);
  return all.some((s) => { const r = peekRel(k.u, k.p.id, s.id); return !!r?.answer || !!(r?.defied && Object.keys(r.defied).length); });
}

/** politeness and wishing in front of what is asked ("please", "can you", "i want you to") */
const POLITE = /^(?:(?:please|now|just|oh|o|hey|god|dear god|then|can you|could you|would you|will you|i want you to|i want to|i would like (?:you )?to|i'd like to|i wish to|let me|let's|lets|let us|we should|you must|you should|go and)\s+)+/;
const WANT = /^(?:i want|i need|i wish for|i would like|i'd like|bring me|get me|give me) (?!to\b|them\b|everyone\b|everybody\b|the people\b|my people\b)(.+)$/;

function lookAtLeader(k: Known): Plain {
  return { answer: `${k.leader}.`, look: { kind: 'agent', id: k.st.leader, planet: k.p.id } };
}

/** a clause a new player might say, or null when the parser reads it itself */
export function plainClause(u: Universe, p: Planet | undefined, clause: string, live: LiveName[], named?: number): Plain | null {
  if (!p) return null;
  let t = clause.trim().replace(/[.,;:]+$/, '').replace(/\s+please$/, '').trim();
  const polite = t.replace(POLITE, '');
  if (polite && polite !== t && !/^(there|be)\b/.test(polite)) t = polite;
  const towns = live.filter((l) => l.kind === 'settlement');
  const T = towns.map((l) => esc(l.name)).join('|') || '\\b\\B';
  const said = towns.filter((l) => new RegExp(`\\b${esc(l.name)}\\b`).test(t));
  const other = named !== undefined ? p.people.settlement(named) : undefined;
  const st = said.length ? p.people.settlement(said[0].id) ?? null : other && other.fallen < 0 ? other : townMeant(u, p)?.st ?? null;
  // a person's name alone after a word of healing or looking: that person, not the ground they stand on
  const who = live.find((l) => l.kind === 'agent' && new RegExp(`^(?:heal|mend|nurse|cure|treat) ${esc(l.name)}$`).test(t));
  if (who) return { cmd: { c: { k: 'agent.heal', id: who.id, planet: who.planet }, label: 'heal one person' } };
  const seen = live.find((l) => l.kind === 'agent' && new RegExp(`^(?:show me|go to|take me to|look at|find|let me see|fly to) ${esc(l.name)}$`).test(t));
  if (seen && !possessing(u)) return { answer: `${seen.name.replace(/\b[a-z]/g, (c) => c.toUpperCase())}.`, look: { kind: 'agent', id: seen.id, planet: seen.planet } };
  if (!st) return t !== clause ? { text: t } : null;
  if (said.length > 1) return t !== clause ? { text: t } : null;
  const P = `them|they|my people|the people|these people|those people|everyone|everybody|the hungry|the poor|the villagers|villagers|the townsfolk|the folk|the children|my children|(?:the )?(?:people|folk|villagers|children|men and women) of (?:${T})|${T}`;
  let leader: string | null = null;
  const k: Known = {
    u, p, st, T: st.name, get leader() { return (leader ??= leaderOf(u, p, st) ?? st.name); },
    get prophet() {
      const q = u.god.rel?.prophets.find((x) => x.planet === p.id && x.settlement === st.id);
      const s = q ? p.people.agents.slotOf(q.agent) : -1;
      return s >= 0 ? agentName(makeCtx(u, p), s) : null;
    },
    get people() { return u.content.species.list[st.species]?.name.toLowerCase() ?? 'people'; },
    get prays() {
      const l = prayersOf(u, p);
      const q = l.find((x) => x.settlement === st.id) ?? l[0];
      return q ? { name: q.name, kinds: q.prayers.map((r) => r.kind) } : null;
    },
  };
  // "make the chief my prophet", "kill the king": the one who leads the town
  const lead = t.match(/^(make|anoint|kill|smite|slap|stroke|heal|bless|inspire|possess|lift|pick up|grab|show me|follow|strike) (?:the|their|my) (?:leader|chief|king|queen|elder|ruler)( my prophet)?$/);
  if (lead && k.leader !== st.name) return lead[1] === 'show me' ? lookAtLeader(k) : { text: `${lead[1]} ${k.leader.toLowerCase()}${lead[2] ?? ''}` };
  const list = rules(P, T);
  for (const text of [t, ...(WANT.test(t) ? [t.replace(WANT, 'send $1')] : [])]) {
    for (const [re, out] of list) {
      const m = text.match(re);
      if (!m) continue;
      const v = typeof out === 'string' ? out : out(m, k);
      if (v === null) continue;
      return typeof v === 'string' ? { text: v } : v;
    }
  }
  return t !== clause.trim() ? { text: WANT.test(t) ? t.replace(WANT, 'send $1') : t } : null;
}
