// GATE (stage 1, audit G1): a power obeys the same rules however it is asked for. In a belief-bound world every power a
// sentence can reach is refused in the same words, or costs the same worship, typed or cast straight; a sentence that makes
// several acts pays for each and says which it could not do; what an answer sends of itself stays free.
import { sayTwice } from './helpers/words.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { twoTowns } from './helpers/god.ts';
import { Sim } from '../src/sim/sim.ts';
import { startStanding } from '../src/sim/god/reach.ts';
import { gatePower } from '../src/sim/god/powers.ts';
import type { CommandRegistry } from '../src/sim/god/commands.ts';
import type { ActGate, Command, CommandResult } from '../src/sim/types.ts';

/** power id | the words | the power it is priced as when that is not its own (two names for one act) */
const WORDS = `age-person|make Hesh younger
heal-person|heal Hesh
inspire|inspire Hesh
kill-person|smite Hesh
disciple|make Hesh one of the Called
move-person|move Hesh to Lune
possess|possess Hesh
rename-person|rename Hesh to Asha
role|make Hesh the chief of Aru
forget|silence Hesh
sway-belief|make Aru love me
invent-idea|invent soap
invent-thing|invent chocolate
invent-weather|rain frogs over Aru
vow-gentle|promise always to be gentle
disaster-meteor|a meteor on Aru
disaster-meteor-shower|a meteor shower on Aru
disaster-comet|a comet strikes Aru
disaster-swarm|send a swarm to Aru
disaster-volcano|a volcano near Aru
disaster-supervolcano|a supervolcano near Aru
disaster-quake|an earthquake in Aru
disaster-sinkhole|a sinkhole in Aru
disaster-rift|a rift near Aru
disaster-flood|flood Aru
disaster-tsunami|a tsunami on Aru
disaster-drought|a drought on Aru
disaster-hurricane|a hurricane on Aru
disaster-tornado|a tornado in Aru
disaster-wildfire|a wildfire near Aru
disaster-firestorm|a firestorm on Aru
disaster-plague|a plague on Aru
disaster-blight|a blight on Aru
disaster-infestation|an infestation in Aru
disaster-heat-wave|a heatwave over Aru
disaster-solar-flare|a solar flare
extinguish|put out the fires in Aru
ignite|set fire to Aru
omen|show Aru a sign
omen-rainbow|a rainbow over Aru as a sign
omen-eclipse|an eclipse over Aru
teach|teach Aru pottery
teach-miracle|teach Aru what comes next
bless|bless Aru
cull|kill the deer near Aru
cure|cure Aru of the plague
curse|curse Aru
extinct|make the coastal folk extinct
forest|grow a forest near Aru
heal-area|heal everyone
kill-area|kill everyone in Aru
paint-biome|turn the land around Aru into desert
plant|plant wheat near Aru
animals|send wolves to Aru
people|set down people near Aru
birth|a child is born in Aru
tame|tame the wolves near Aru
calm|calm Aru
fertility|make the land around Aru fertile
fire-miracle|fire miracle on Aru
fireball|a fireball on Aru
food-miracle|food miracle on Aru
forest-miracle|forest miracle near Aru
heal-miracle|heal the people of Aru
lightning|strike Aru with lightning
meteor-miracle|cast a meteor on Aru
shield|shield Aru
water-miracle|cast water on Aru
wood-miracle|cast wood on Aru
sacred-place|hallow the grove near Aru
add-air|add air
remove-air|remove the air
gravity|set gravity to 4
magnetism|no magnetic field
spin|spin the world faster
warmth|make the world warmer
prophet-call|make Hesh my prophet
rival|add a rival god
set-law|set evaporation to 2
species-law|let the plains folk live twice as long
build|build a temple in Aru
found|found a town near Aru
gift|give Aru 10 bread
introduce-item|introduce honey to Aru
introduce-idea|introduce the idea of writing to Aru
introduce-animal|introduce goats to Aru
introduce-crop|introduce wheat to Aru
introduce-disease|give Aru wasting cough
introduce-substance|introduce tar to Aru
introduce-people|introduce coastal folk to Aru
give-law|give Aru the law of peace
forbid|forbid bronze in Aru
peace|make peace between Aru and Lune
merge|merge Aru into Lune
move-settlement|move Aru to the coast
raze|raze Aru
rename-settlement|rename Aru to Bright Haven
sacred-animal|make deer sacred in Aru
silence-town|silence Aru
split|split Aru
war|start a war between Aru and Lune
treaty|make Aru and Lune allies
withdraw|take bronze away from Aru
star-kind|turn the star red
star-brightness|make the sun brighter
dig-sea|dig a sea near Aru
flatten|flatten the land near Aru
lower|lower the land near Aru
mountains|raise a mountain range near Aru
paint-lava|pour lava near Aru
pave|pave the ground at Aru
raise|raise the land near Aru
river|carve a river near Aru
smooth|smooth the land near Aru
axial-tilt|tilt the world 30 degrees
day-length|make the days 30 hours long
freeze-sun|freeze the sun
set-hour|make it noon
year-length|make the year 200 days long
pour-water|pour water near Aru
drain|drain the water near Aru
rain|make it rain on Aru
take-water|take water from Aru
raise-seas|raise the seas
lower-seas|lower the seas
clear-skies|clear the skies over Aru
world-weather|snow everywhere
weather-thunderstorm|a thunderstorm over Aru
weather-snow|snow on Aru
weather-fog|fog over Aru
weather-hail|hail on Aru
hold-season|make it always summer
wind|make the wind blow from the east
birth-world|make a new ocean world
crack-world|crack the world
erase-world|erase the world
add-moon|add a moon
moon-fall|drop a moon on Aru
move-world|move the world to 2 au
slap|slap Hesh
stroke|stroke Hesh`.split('\n').map((l) => l.split('|')) as [string, string, string?][];

const cache = new Map<string, Uint8Array>();
/** the two towns, bound to belief, with this standing and this much worship gathered */
function bound(tier: number, pool: number): Sim {
  const key = `${tier}:${pool}`;
  if (!cache.has(key)) {
    const { sim } = twoTowns();
    assert.ok(sim.applyNow({ k: 'meta.reach', bound: true } as Command).ok);
    if (tier) startStanding(sim.u, tier, 0);
    setPool(sim, pool);
    cache.set(key, sim.save());
  }
  const sim = Sim.load(cache.get(key)!);
  assert.ok(sim.u.god.bound);
  return sim;
}
const setPool = (sim: Sim, v: number): void => { for (const p of sim.u.planets) p.people.worship[0] = 0; sim.u.planets[0].people.worship[0] = v; };
const pool = (sim: Sim): number => Math.round(sim.u.planets.reduce((a, p) => a + (p.people?.worship[0] ?? 0), 0) * 100) / 100;
const spent = (sim: Sim, cmds: Command[]): { ok: boolean; idle: boolean; msgs: string[]; cost: number } => {
  const was = pool(sim);
  // (typed words that can hurt are said twice: god/freeform-ask.ts)
  const rs = cmds.map((c) => { const r = sim.applyNow(c); return r.ask ? sim.applyNow({ ...c, sure: r.ask } as Command) : r; });
  return { ok: rs.every((r) => r.ok), idle: rs.every((r) => r.idle), msgs: rs.map((r) => r.msg ?? ''), cost: Math.round((was - pool(sim)) * 100) / 100 };
};
type Said = CommandResult & { gate?: (ActGate | null)[]; resolved?: Command[] };

test('every power words can reach is read as itself, and priced as the wheel prices it', () => {
  const sim = bound(4, 5000);
  const wrong: string[] = [];
  for (const [id, words] of WORDS) {
    const r = sim.parse(words) as Said;
    const got = (r.resolved ?? []).map((c) => gatePower(sim.u.content, c)?.id ?? '-');
    if (got.length !== 1 || got[0] !== id) wrong.push(`"${words}": ${got.join(', ') || r.msg} (want ${id})`);
    else if (!r.gate?.[0] || r.gate[0].id !== id) wrong.push(`"${words}": the preview has no gate`);
  }
  assert.deepEqual(wrong, []);
  assert.ok(new Set(WORDS.map((w) => w[0])).size >= 130);
});

test('a new god (Unknown, 40 worship): typed words are refused in the wheel\'s own words, and cost what it costs', () => {
  const wrong: string[] = [];
  let refused = 0, paid = 0;
  // (one world for the refusals, which change nothing; a fresh one for each act that is done)
  const still = bound(0, 40);
  for (const [id, words] of WORDS) {
    const r = still.parse(words) as Said;
    const g = r.gate?.[0];
    const out = !!g && (g.locked || !g.affordable);
    const a = out ? still : bound(0, 40), b = out ? still : bound(0, 40);
    const direct = spent(a, r.resolved!);
    const typed = spent(b, [{ k: 'freeform', text: words } as Command]);
    if (direct.ok !== typed.ok || direct.cost !== typed.cost || direct.idle !== typed.idle || (!direct.ok && direct.msgs[0] !== typed.msgs[0])) wrong.push(`"${words}" (${id}): straight ${JSON.stringify(direct)}, typed ${JSON.stringify(typed)}`);
    if (out && typed.ok) wrong.push(`"${words}" (${id}): the preview says no and it was done`);
    if (!out && typed.ok && !typed.idle && Math.abs(typed.cost - g!.priceNow) > 1e-6) wrong.push(`"${words}" (${id}): the preview says ${g!.priceNow}, it took ${typed.cost}`);
    if (!direct.ok && out) refused++;
    if (typed.cost > 0) paid++;
    // the same power from the wheel, with its own settings, is refused too
    const pw = still.u.content.powers.get(id);
    if (out && pw.command) {
      const w = still.applyNow({ k: pw.command, ...(pw.params ?? {}) } as Command);
      if (w.ok) wrong.push(`${id}: the wheel does what the words are refused`);
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(refused >= 80 && paid >= 15, `${refused} refused, ${paid} paid for`);
});

test('a Most High god (5000 worship): what is typed costs exactly what the same act costs cast straight', () => {
  const wrong: string[] = [];
  let paid = 0;
  for (const [id, words] of WORDS) {
    const a = bound(4, 5000), b = bound(4, 5000);
    const r = a.parse(words) as Said;
    const direct = spent(a, r.resolved!);
    const typed = spent(b, [{ k: 'freeform', text: words } as Command]);
    if (direct.ok !== typed.ok || direct.cost !== typed.cost || direct.idle !== typed.idle || typed.idle && typed.cost > 0) wrong.push(`"${words}" (${id}): straight ${JSON.stringify(direct)}, typed ${JSON.stringify(typed)}`);
    if (typed.ok && !typed.idle && Math.abs(typed.cost - r.gate![0]!.priceNow) > 1e-6) wrong.push(`"${words}" (${id}): the preview says ${r.gate![0]!.priceNow}, it took ${typed.cost}`);
    if (typed.cost > 0) paid++;
  }
  assert.deepEqual(wrong, []);
  assert.ok(paid >= 100, `${paid} paid for`);
});

test('a sentence that makes several acts pays for each, and says which it could not do', () => {
  const sim = bound(4, 100);
  const text = 'raise the land near Aru and bless Aru and send a comet to Aru';
  const r = sim.parse(text) as Said;
  assert.deepEqual(r.gate!.map((g) => g!.id), ['raise', 'bless', 'disaster-comet']);
  const want = r.gate![0]!.priceNow + r.gate![1]!.priceNow;
  assert.ok(want > 0 && !r.gate![2]!.affordable, JSON.stringify(r.gate));
  const res = sayTwice(sim, text);
  assert.equal(res.ok, false);
  assert.equal(pool(sim), Math.round((100 - want) * 100) / 100);
  assert.match(res.msg!, /Not done: .*needs 400 worship/);
  assert.ok(!sim.u.god.disasters.length, 'no comet');
  // what was refused for want of standing is said the same way
  const low = bound(0, 40);
  const res2 = low.applyNow({ k: 'freeform', text: 'raise the land near Aru and give Aru the law of peace' } as Command);
  assert.equal(pool(low), 38);
  assert.match(res2.msg!, /Not done: .*Known/);
});

test('acts that would each be affordable alone are priced against what the others leave', () => {
  const sim = bound(4, 45);
  const r = sim.parse('bless Aru and bless Lune and bless Aru') as Said;
  const one = r.gate![0]!.priceNow;
  if (r.gate!.length > 2) assert.equal(r.gate![2]!.affordable, 45 >= one * 3);
  const res = sim.applyNow({ k: 'freeform', text: 'bless Aru and shield Aru' } as Command);
  assert.equal(res.ok, false);
  assert.match(res.msg!, /Not done: .*worship/);
});

test('laws of the world are powers, settings and names are not', () => {
  const sim = bound(0, 40);
  const set = (path: string, value: unknown) => sim.applyNow({ k: 'set', path, value } as Command);
  for (const [path, v] of [['planet.gravity', 4], ['hydro.evaporation', 2], ['species.plains-folk.lifespan', 124], ['star.luminosity', 2]] as const) {
    const r = set(path, v);
    assert.equal(r.ok, false, path);
    assert.match(r.msg!, /Beyond your standing|needs|Known|Worshipped|Most High|Whispered/, `${path}: ${r.msg}`);
  }
  for (const [path, v] of [['god.wrath', 0.6], ['disasters.natural', 0]] as const) assert.ok(set(path, v).ok, path);
  assert.equal(pool(sim), 40);
  // (warmth is one power, however it is asked for)
  const w = sim.applyNow({ k: 'set', path: 'climate.offset', value: 5 } as Command);
  assert.ok(w.ok, w.msg);
  assert.equal(pool(sim), 0);
  // a sandbox world never asks
  const { sim: free } = twoTowns();
  assert.ok(free.applyNow({ k: 'set', path: 'planet.gravity', value: 4 } as Command).ok);
});

test('a deed an answer sends of itself is part of the answer: not refused, not charged twice', () => {
  const sim = bound(0, 40);
  const seen: string[] = [];
  const reg = (sim as unknown as { registry: CommandRegistry }).registry;
  // an answer that heals and sends a sign (what prayer.answer and defiance.answer do): only the outer act passes the gate
  reg.register('test.answer', () => {
    const at = sim.u.planets[0].people.settlement(1)!.pos;
    for (const c of [{ k: 'miracle.heal', pos: [...at] }, { k: 'miracle.shield', pos: [...at] }] as Command[]) seen.push(`${c.k} ${reg.dispatch(sim.u, c).ok}`);
    return { ok: true };
  }, { params: {}, desc: 'a test answer', category: 'test' } as never);
  assert.ok(sim.applyNow({ k: 'test.answer' } as Command).ok);
  assert.deepEqual(seen, ['miracle.heal true', 'miracle.shield true']);
  assert.equal(pool(sim), 40);
});
