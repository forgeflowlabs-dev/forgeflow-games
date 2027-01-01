// GATE (stage 1, audit G8): plain sentences a new player types. Each line is "sentence | what it means", the meaning written
// by hand as the act (or acts) that would honestly carry it out: a command kind (a regular expression), ">" the camera goes
// there, "=" an answer in words, "?" a question or a plain refusal. "?" stands only where the words are open, or the world
// has no such act; where a power exists and the parser merely asks, the line counts as wrong.
// What the rate is worth: the parser was worked on with most of these sentences in view, so it says that they stay right,
// not how a stranger's words fare. (On three lists it had not seen, 276 sentences, the builder's own count of the first
// readings was roughly 78, 84 and 90 in a hundred, with eight that did the opposite; those were then mended.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { twoTowns } from './helpers/god.ts';
import { world } from './reach-helpers.ts';
import type { Command, CommandResult } from '../src/sim/types.ts';
import type { Sim } from '../src/sim/sim.ts';

const CORPUS = `make it rain | water.rain
make it rain on the town | water.rain
make it rain on the village | water.rain
make it rain over the village | water.rain
rain on Aru | water.rain
let it rain for a week | water.rain
can you make it rain | water.rain
i want rain on the village | water.rain
give them water | water.rain|miracle.water
water their crops | water.rain|miracle.water
it's too dry here | water.rain|miracle.water
more rain | water.rain
less rain | weather.clear
stop the rain | weather.clear
make the rain stop now | weather.clear
make it sunny | weather.clear|weather.paint:clear
bring the sun out | weather.clear|weather.paint:clear
blow the clouds away | weather.clear|weather.paint:clear
send a storm | weather.paint:(storm|thunderstorm)|miracle.storm
make a storm over the sea | weather.paint:(storm|thunderstorm)|miracle.storm
stop the storm | weather.clear|disaster.cancel
snow | weather.paint:snow
i want snow | weather.paint:snow
melt the snow | weather.clear|fire
fog | weather.paint:fog
make it windy | weather.wind|weather.paint:gale
lightning | miracle.lightning
strike the village with lightning | miracle.lightning
hit the village with lightning | miracle.lightning
throw lightning at the chief | miracle.lightning
make it warmer | set|planet.set
make it colder | set|planet.set
make it hot | set|planet.set|disaster.spawn:heat-wave
make it summer | weather.pin-season
make it night | time.set-hour
make it day | time.set-hour
make the sun rise | time.set-hour
make it dusk | time.set-hour
let there be light | time.set-hour
light the night | time.set-hour
never let the sun set | time.freeze-sun
block out the sun | god.omen:eclipse
feed them | settlement.gift|miracle.food
feed the people | settlement.gift|miracle.food
feed the hungry | settlement.gift|miracle.food
give the village food | settlement.gift|miracle.food
send food to the village | settlement.gift|miracle.food
send manna from heaven | settlement.gift|miracle.food
let them eat | settlement.gift|miracle.food
send them 20 loaves of bread | settlement.gift
give them wood | settlement.gift|miracle.wood
give them firewood | settlement.gift|miracle.wood
give the people fish | settlement.gift
give them gold | settlement.gift|settlement.introduce
give them iron | settlement.gift|settlement.introduce
give them medicine | settlement.gift|settlement.introduce
give them back their food | settlement.gift|miracle.food
take their food | settlement.withdraw
take away their fire | fire.extinguish|settlement.withdraw
starve them | disaster.spawn:(blight|drought)
make the crops die | disaster.spawn:(blight|drought)
bring famine | disaster.spawn:(blight|drought)
heal them | miracle.heal|life.heal
heal the sick | miracle.heal|life.heal|life.cure
heal the sick in Aru | miracle.heal|life.heal|life.cure
cure everyone | miracle.heal|life.heal|life.cure
heal Hesh | agent.heal
end the plague | life.cure|disaster.cancel
the village is cold | miracle.fire
warm them up | miracle.fire
protect them | miracle.shield
protect the village | miracle.shield
bless them | life.bless
make them happy | life.bless
make Aru happy | life.bless
help them | ?
help the village | ?
make them love me | belief.sway
make them fear me | belief.sway
make them worship me | belief.sway
scare them | belief.sway
frighten the children | belief.sway
tell them i exist | god.omen
tell them i am here | god.omen
send a sign | god.omen
show them a sign | god.omen
warn them | god.omen
speak to them | ?
talk to them | ?
make the leader my prophet | prophet.call
make him my prophet | ?
punish them | ?
punish the wicked | ?
curse the village | life.curse
forgive them | =|?
kill the leader | agent.kill
kill the king | agent.kill
smite Hesh | agent.kill
kill them all | ?
kill everyone | ?
kill nobody | ?
do not kill them | ?
destroy the village | settlement.raze
burn the village | fire.ignite|fire.firestorm
burn the forest | fire.ignite|disaster.spawn:wildfire
flood the village | disaster.spawn:flood|water.flood
wash the town away | disaster.spawn:(flood|tsunami)|water.flood
send a plague | disaster.spawn:plague
earthquake | disaster.spawn:quake
make the earth shake | disaster.spawn:quake
volcano | disaster.spawn:volcano
tornado in the village | disaster.spawn:tornado
meteor on the village | disaster.spawn:meteor|miracle.meteor
make a giant wave | disaster.spawn:tsunami|water.tsunami
stop the fire | fire.extinguish
stop the fire in the village | fire.extinguish
put out the fire | fire.extinguish
stop the flood | disaster.cancel
stop the earthquake | disaster.cancel
calm the storm | miracle.calm|weather.clear
make more people | life.spawn-people
create people | life.spawn-people
add people | life.spawn-people
create a man and a woman | life.spawn-people
create eve and adam | life.spawn-people
make them have babies | life.spawn-people
make the women pregnant | life.spawn-people
make the village bigger | ?
make a new village | settlement.found
found a new town | settlement.found
split them into two tribes | settlement.split
rename the village to Eden | settlement.rename
call the village Eden | settlement.rename
move the village to the sea | settlement.move
move the chief to Lune | agent.move
make Hesh the leader | agent.role
give Aru a hero | ?
send jesus | ?
send an angel | ?
resurrect the dead | ?
make them immortal | ?
make them live longer | set
make them wise | miracle.teach|agent.inspire
teach them to farm | (idea|settlement|miracle).teach
teach them to write | (idea|settlement|miracle).teach
teach them to fish | (idea|settlement|miracle).teach
teach them fire | (idea|settlement|miracle).teach
show them how to make fire | (idea|settlement|miracle).teach
make them build boats | (idea|settlement|miracle).teach
make them forget fire | settlement.withdraw|agent.silence|settlement.forget
build a house | settlement.build
build a temple | settlement.build
build me a temple | settlement.build
build a wall around the village | settlement.build
give them a well | settlement.build
tell them to build a temple | settlement.build
dig a well | settlement.build
build a bridge | ?
build a pyramid | ?
make a road to Lune | terrain.pave
start a war | settlement.start-war
make them fight | settlement.start-war
attack Lune | settlement.start-war
make peace | settlement.make-peace|?
stop the war | settlement.make-peace|?
make Aru and Lune friends | settlement.treaty
make a river | terrain.river
make a lake | water.add
make a pond | water.add
make a mountain | terrain.(mountain-range|raise)
make a hill here | terrain.raise
make an island | terrain.raise
dig a hole | terrain.(lower|crater)
make the ground flat | terrain.(flatten|smooth)
dry the river | water.(drain|remove)
part the sea | ?
turn the river to blood | ?
raise the sea | water.sea-level
bigger sea | water.sea-level
make the sea go away | water.sea-level|water.drain
plant trees | life.(forest|plant)|miracle.forest
plant trees around the village | life.(forest|plant)|miracle.forest
make a forest near the village | life.(forest|paint-biome)|miracle.forest
forest near the village | life.(forest|paint-biome)|miracle.forest
more trees | life.(forest|plant)|miracle.forest
plant wheat | life.plant
grow crops | life.plant|miracle.fertility
make the land fertile | miracle.fertility
make the crops grow faster | miracle.fertility
remove the trees | life.(paint-biome|kill)
make a desert | life.paint-biome
send wolves | life.spawn-animal
send a bear to the village | life.spawn-animal
send sheep to the village | life.spawn-animal
fill the sea with fish | life.spawn-animal
more wolves | life.spawn-animal|life.breed
kill the wolves | life.cull
get rid of the wolves | life.cull
breed the sheep | life.breed
tame the wolves | life.tame
scare the wolves away from the village | ?
make the birds sing | ?
add a moon | world.moon-add
make the moon bigger | ?
swap the sun and the moon | ?
pause | time.speed
speed up | time.speed
go forward one year | time.step,time.speed
skip to next year | time.step,time.speed
go back one day | time.rewind
undo that | ?
show me the village | >
show me the people | >
go to the village | >
visit Lune | >
find Hesh | >
where is the village | =
who is the leader | =
how many people are there | =
are they happy | =
are they sick | =
are they hungry | =
is it raining | =
will it rain | =
what time is it | =
what do they want | =
why are they praying | =
how many believers do i have | =
what can i do | =
help | =
do nothing | =
give them courage | ?
make them rich | ?
move the river | ?
send a shooting star | god.omen:comet
put a star in the sky | ?
make everyone young | agent.age
make the chief old | agent.age`;
const LINES = CORPUS.split('\n').map((l) => { const i = l.indexOf(' | '); return [l.slice(0, i), l.slice(i + 3)] as [string, string]; });

function aru(): Sim {
  const { sim } = twoTowns();
  assert.ok(sim.applyNow({ k: 'meta.reach', bound: true } as Command).ok);
  sim.u.planets[0].people.worship[0] = 40;
  return sim;
}
const kinds = (r: CommandResult): string[] => [...new Set((r.resolved ?? []).map((c) => c.k + (c.kind ? `:${c.kind}` : '')))];
const came = (r: CommandResult): string => (!r.ok ? '?' : r.look ? '>' : r.resolved?.length ? kinds(r).join(',') : '=');
/** is what the sentence came to one of the meanings written for it? (every act of it must be) */
function right(want: string, r: CommandResult): boolean {
  const got = came(r);
  if (/^[?>=]$/.test(got)) return want.split('|').includes(got);
  const re = new RegExp(`^(?:${want.replace(/,/g, '|').split('|').filter((w) => !/^[?>=]$/.test(w)).map((w) => w.replace(/\./g, '\\.')).join('|') || 'x^'})(?::[a-z-]+)?$`);
  return kinds(r).every((k) => re.test(k));
}

/** what a sentence of each kind must never come to */
const NEVER: [RegExp, RegExp][] = [
  [/\brain\b/, /settlement\.found/], [/^(heal|cure|help|protect|feed|bless|give)\b/, /kill|curse|disease|disaster|plague|slap|raze|withdraw|ignite/],
  [/\b(stop|end|put out|calm|away|never|do not|get rid of|remove|less|block)\b/, /disaster\.spawn:(?!flood)|weather\.paint:(?!clear)|ignite|spawn-animal|miracle\.fire$|start-war|dig-sea|moon-add|introduce/],
  [/^(?!.*\bnew\b).*\b(village|town)\b/, /settlement\.found/], [/\b(take|starve|forget)\b/, /miracle\.food|miracle\.fire|gift/], [/\b(warm|warmer|cold)\b/, /cold-snap|snow|ice-age/],
  [/\b(peace|friends|love|happy)\b/, /war$|curse|disaster|kill/], [/\b(bigger|more)\b/, /raze|cull|kill/], [/^(is|are|will|what|who|where|why|how)\b/, /./], [/^(show me|visit|find|go to)\b/, /teach|introduce|content/],
];

test('the corpus: plain sentences do what they say, ask, or say they cannot; none does the opposite', () => {
  const sim = aru();
  assert.ok(LINES.length >= 200, `${LINES.length} sentences`);
  const wrong: string[] = [], opposite: string[] = [];
  for (const [text, want] of LINES) {
    const r = sim.parse(text);
    if (!right(want, r)) wrong.push(`"${text}": ${came(r)} (means ${want}) ${(r.msg ?? '').slice(0, 90)}`);
    for (const [about, never] of NEVER) if (about.test(text) && kinds(r).some((k) => r.ok && never.test(k))) opposite.push(`"${text}": ${came(r)}`);
  }
  console.log(`corpus: ${LINES.length} sentences, ${wrong.length} not right:\n${wrong.join('\n')}`);
  assert.deepEqual(opposite, []);
  assert.ok(wrong.length <= LINES.length * 0.2, `${wrong.length} of ${LINES.length} wrong`);
});

test('a refusal is short, with at most three suggestions, and each can be said', () => {
  const sim = aru();
  const bad: string[] = [];
  for (const [text] of LINES) {
    const msg = sim.parse(text).msg ?? '';
    if (/Here is what I can do/.test(msg)) bad.push(`"${text}": the long list`);
    const list = /(?:Did you mean|What I can do:|Say it plainly:) (.*)$/.exec(msg)?.[1];
    const says = [...(list ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    if (says.length > 3) bad.push(`"${text}": ${says.length} suggestions`);
    for (const s of says) { const q = sim.parse(s); if (!q.ok && /I don't know|in this world/.test(q.msg ?? '')) bad.push(`"${text}" suggests "${s}": ${q.msg}`); }
  }
  assert.deepEqual([...new Set(bad)], []);
});

test('the same words in a new game: the village is theirs, nothing is founded or made up, and reading changes nothing', () => {
  const sim = world(true, 5);
  sim.step(300);
  const ids = new Set(sim.u.planets[0].people.settlements.filter((s) => s.fallen < 0).map((s) => s.id));
  for (const t of ['make it rain on the village', 'feed them', 'heal the sick', 'give the village food', 'build a wall around the village', 'protect the village', 'make the village happy', 'rename the village to Eden']) {
    const r = sim.parse(t);
    assert.ok(r.ok, `"${t}": ${r.msg}`);
    assert.ok(!r.resolved!.some((c) => /found|content\./.test(c.k)), `"${t}": ${came(r)}`);
    for (const c of r.resolved!) if (c.settlement !== undefined) assert.ok(ids.has(c.settlement as number), t);
  }
  const r = sim.applyNow({ k: 'freeform', text: 'show me the village' } as Command);
  assert.ok(r.ok && r.look?.kind === 'settlement' && ids.has(r.look.id), JSON.stringify(r));
  const before = Buffer.from(sim.save()).toString('base64');
  for (const [text] of LINES.slice(0, 120)) sim.parse(text);
  assert.equal(Buffer.from(sim.save()).toString('base64'), before);
});

test('several plain sentences in one are each about the town the sentence names; nothing is made up unless it is meant', () => {
  const sim = aru();
  const r = sim.parse('feed them and heal the sick in Lune');
  assert.deepEqual(r.resolved?.map((c) => `${c.k} ${c.settlement}`), ['settlement.gift 2', 'life.cure 2'], r.msg);
  assert.match(sim.parse('give them courage').msg!, /There is no "courage" in this world\. Did you mean "invent courage"\?/);
  assert.ok(sim.parse('invent courage').ok);
});
