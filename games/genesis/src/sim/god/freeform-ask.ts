// GENESIS — words that would harm ask first (stage 1, round 3): a typed or spoken sentence can be misread ("I refuse to send
// the plague"), so an act that can hurt never happens on the first Enter. The sim answers with one plain sentence saying
// what it would do; the same words sent again with that sentence as `sure` are carried out. Nothing is kept between the two:
// if the reading has changed meanwhile, the sentence is another one and it asks again.
//
// The list below names what is HARMLESS. Every other command asks, so a power added later asks until someone looks at it.
// The wheel, the palette and the sigils send their commands themselves and never come here.

import type { ActGate, Command } from '../types.ts';
import type { Universe } from '../world/universe.ts';
import type { Planet } from '../world/planet.ts';
import { distM } from '../people/world.ts';
import { agentName } from '../people/util.ts';
import { makeCtx } from '../people/ctx.ts';

const KIND = new Set(('focus freeform god.omen god.seen hand.move hand.pose hand.stroke hand.place meta.load meta.reach meta.restraint meta.save time.rewind time.scale time.set-hour time.speed time.step ' +
  'agent.heal agent.inspire agent.make-disciple agent.move agent.rename agent.role agent.teach arc.age content.animal content.idea content.item content.material content.plant content.weather ' +
  'covenant.decline covenant.make covenant.offer disaster.cancel disaster.freeze disciple.order fire.extinguish idea.teach ' +
  'life.bless life.breed life.cure life.forest life.heal life.pin-biome life.plant life.spawn-people life.tame ' +
  'miracle.calm miracle.fertility miracle.fire miracle.food miracle.forest miracle.heal miracle.shield miracle.teach miracle.water miracle.wood moment.answer place.sacred possess.move prayer.answer pride.set ' +
  'prophet.abandon prophet.call prophet.foretell settlement.advance settlement.build settlement.found settlement.gift settlement.law settlement.make-peace settlement.rename settlement.sacred settlement.teach settlement.treaty ' +
  'ship.cancel ship.launch terrain.flatten terrain.pave terrain.river terrain.seed-ore terrain.smooth tower.begin tower.let tower.warn water.rain water.spring weather.clear world.birth world.moon-add world.seed-species').split(' '));
/** kinds of sky, omens of the land and laid ground that hurt nobody */
const MILD = new Set(['none', 'clear', 'overcast', 'drizzle', 'rain', 'snow', 'fog', 'aurora-storm', 'rainbow']);
const GREEN = new Set(['grassland', 'forest', 'savanna', 'rainforest', 'taiga', 'wetland', 'steppe', 'scrub']);
const SOFT = new Set(['sand', 'snow', 'soil', 'clay', 'gravel']);
const MILD_LAWS = /^(planet\.(hour|seasonPinned|cloudiness)|sim\.|disasters\.warning|species\.[^.]+\.(fly|lifespan|fertility|size|intelligence|strength|speed))/;
/** what remakes a world rather than strikes someone: it asks only where people live */
const WORLD = /^(terrain\.|water\.|planet\.|star\.|weather\.|time\.|set$|life\.paint-biome|world\.(terraform|move))/;
/** shaping done at one place: it asks only near a town */
const LOCAL = /^(terrain\.|water\.(add|remove|drain)|life\.paint-biome)/;

const low = (s: unknown): string => String(s ?? '').replace(/-/g, ' ').toLowerCase();
const an = (s: string): string => `${/^[aeiou]/.test(s) ? 'an' : 'a'} ${s}`;
const herd = (s: string): string => (/(fish|sheep|deer|bison|s)$/.test(s) ? s : /wolf$/.test(s) ? s.replace(/f$/, 'ves') : /[^aeiou]y$/.test(s) ? s.replace(/y$/, 'ies') : /(x|ch|sh)$/.test(s) ? `${s}es` : `${s}s`);
const MASS = new Set(['acid rain', 'impact winter', 'overgrowth', 'hail', 'acid-rain', 'blood rain', 'ashfall']);
const DEED: Record<string, string> = {
  'agent.kill': 'kill', 'agent.silence': 'take what is known from', 'agent.transform': 'change the body of', 'agent.age': 'change the age of', 'agent.possess': 'take hold of', 'possess.act': 'move the hands of',
  'hand.slap': 'strike', 'hand.throw': 'throw', 'hand.grab': 'lift', 'hand.drop': 'drop', 'hand.release': 'let fall', 'ship.destroy': 'strike down a ship', 'life.extinct': 'end every', 'rival.add': 'bring a rival god', 'rival.remove': 'banish a god',
  'tower.strike': 'strike down the tower', 'tower.confuse': 'confuse the tongues of the builders', 'world.crack': 'crack a world', 'world.erase': 'erase a world', 'world.moon-fall': 'bring down a moon', 'world.move': 'move a world', 'star.flare': 'make the star flare',
};

interface Where { name: string; d: number }

function townAt(u: Universe, p: Planet, c: Command): Where | null {
  const all = (p.people?.settlements ?? []).filter((s) => s.fallen < 0);
  const sts = all.some((s) => !s.band) ? all.filter((s) => !s.band) : all;
  if (c.settlement !== undefined) { const s = sts.find((q) => q.id === Number(c.settlement) || q.name === c.settlement); if (s) return { name: s.name, d: 0 }; }
  const at = (Array.isArray(c.pos) ? c.pos : u.focus && u.focus.planet === p.id ? u.focus.pos : null) as ArrayLike<number> | null;
  if (!at) return sts.length === 1 ? { name: sts[0].name, d: 0 } : null;
  let best: Where | null = null;
  for (const s of sts) { const d = Math.max(0, distM(p, at, s.pos) - s.territory); if (!best || d < best.d) best = { name: s.name, d }; }
  return best && best.d < 3000 + Number(c.radius ?? 0) ? best : null;
}

function someone(u: Universe, p: Planet, c: Command): string {
  const t = c.target as { id?: number; kind?: string } | number | undefined;
  const id = Number(c.id ?? c.agent ?? (typeof t === 'object' ? t?.id : t));
  const kind = typeof t === 'object' ? t?.kind : 'agent';
  if (p.people && Number.isFinite(id) && (kind ?? 'agent') === 'agent') { const x = makeCtx(u, p); const s = x.A.slotOf(id); if (s >= 0) return agentName(x, s); }
  return kind && kind !== 'agent' ? `a ${kind}` : 'someone';
}

/** what one act would do in plain words, if it can hurt ("send a plague on Aru"); null: it is harmless */
export function harmOf(u: Universe, c: Command): string | null {
  const k = c.k;
  const p = u.planetFor(c.planet as number | undefined) ?? u.planets[0];
  if (k === 'time.edit-past') { const h = c.cmd && typeof c.cmd === 'object' ? harmOf(u, c.cmd as Command) : null; return h ? `go back and ${h}` : null; }
  const peopled = (p?.people?.agents.count ?? 0) > 0;
  const w = p ? townAt(u, p, c) : null;
  const all = c.everywhere === true;
  const on = all ? ' everywhere' : w ? (w.d <= 200 ? ` on ${w.name}` : ` near ${w.name}`) : ' where you look';
  const at = on.replace(/^ on /, ' at ');
  const num = (v: unknown, d: number): number => (typeof v === 'number' ? v : d);
  const animal = (id: unknown): string | null => { const s = p && u.content.animals.find(String(id)); return s && s.kind === 'predator' ? herd(s.name.toLowerCase()) : null; };
  if (k === 'agent.age' && c.years !== undefined && Number(c.years) < 0) return null;
  if (KIND.has(k)) return null;
  if (k === 'miracle.cast') return harmOf(u, { ...c, k: `miracle.${String(c.kind)}` } as Command);
  if (WORLD.test(k) && !peopled) return null;
  const known = Array.isArray(c.pos) || (!!u.focus && u.focus.planet === p?.id);
  if (LOCAL.test(k) && known && !all && (!w || w.d > num(c.radius, 400) + 100)) return null;
  switch (k) {
    case 'disaster.spawn': { const n = c.kind === 'random' ? 'disaster' : low(u.content.disasters.find(String(c.kind))?.name ?? c.kind); return `send ${MASS.has(n) ? n : an(n)}${on}`; }
    case 'disaster.move': return `move a disaster${all || !w ? '' : ` to ${w.name}`}`;
    case 'disaster.scale': return num(c.factor ?? c.scale, 2) < 1 ? null : 'make a disaster greater';
    case 'miracle.lightning': return `send lightning${on}`;
    case 'miracle.fireball': return `send falling fire${on}`;
    case 'miracle.meteor': return `send a falling star${on}`;
    case 'miracle.storm': return `send a storm${on}`;
    case 'fire.ignite': return `set a fire${at}`;
    case 'fire.firestorm': return `send a firestorm${on}`;
    case 'weather.paint': case 'weather.global': {
      const kind = String(c.kind ?? 'none');
      if (MILD.has(kind)) return null;
      const n = low(u.content.weather.find(kind)?.name ?? kind);
      return `send ${MASS.has(n) ? n : an(n)}${k === 'weather.global' ? ' over the whole world' : on}`;
    }
    case 'weather.wind': return num(c.strength, 1) <= 1 ? null : `send a strong wind${all || !w ? '' : on}`;
    case 'weather.pin-season': return c.season === 'winter' ? 'hold the world in winter' : null;
    case 'water.flood': return `send a flood${on}`;
    case 'water.tsunami': return `send a tidal wave${on}`;
    case 'water.sea-level': return num(c.delta ?? c.value, 1) > 0 ? 'raise the seas' : 'lower the seas';
    case 'water.add': return `pour water${on}`;
    case 'water.remove': case 'water.drain': return `take the water away${at}`;
    case 'terrain.crater': return `open a hole in the ground${at}`;
    case 'terrain.dig-sea': return `dig a sea${at}`;
    case 'terrain.raise': case 'terrain.mountain-range': return `raise the land${at}`;
    case 'terrain.lower': return `lower the land${at}`;
    case 'terrain.noise': return `break up the land${at}`;
    case 'terrain.paint-material': return SOFT.has(String(c.material)) ? null : `lay ${low(c.material)}${on}`;
    case 'terrain.paint-biome': case 'terrain.pin-biome': case 'life.paint-biome': return GREEN.has(String(c.biome)) ? null : `turn the land${at} to ${low(c.biome)}`;
    case 'life.kill': return `kill people${at}`;
    case 'life.cull': return `kill ${c.species ? herd(low(u.content.animals.find(String(c.species))?.name ?? c.species)) : 'animals'}${at}`;
    case 'life.curse': return `curse the land${at}`;
    case 'life.extinct': return `end every ${low(c.species ?? 'creature')} in the world`;
    case 'life.spawn-animal': { const a = animal(c.species); return a ? `send ${a}${w && !all ? ` to ${w.name}` : ''}` : null; }
    case 'settlement.introduce': {
      if (c.disease) return `send ${c.disease === 'plague' ? 'a plague' : `the ${low(u.content.diseases.find(String(c.disease))?.name ?? c.disease)}`}${on}`;
      const a = c.animal ? animal(c.animal) : null;
      return a ? `send ${a}${w ? ` to ${w.name}` : ''}` : null;
    }
    case 'settlement.raze': return `tear down ${w?.name ?? 'a town'}`;
    case 'settlement.start-war': return `start a war${w ? ` at ${w.name}` : ''}`;
    case 'settlement.withdraw': return `take ${low(c.item ?? c.idea ?? c.knowledge ?? 'something')} away from ${w?.name ?? 'a town'}`;
    case 'settlement.silence': return `silence ${w?.name ?? 'a town'}`;
    case 'settlement.move': return `move ${w?.name ?? 'a town'}`;
    case 'settlement.split': return `split ${w?.name ?? 'a town'}`;
    case 'settlement.merge': return `merge ${w?.name ?? 'a town'} with another`;
    case 'belief.sway': return c.feeling === 'fear' ? `make ${all || !w ? 'the people' : `the people of ${w.name}`} fear you` : null;
    case 'defiance.answer': return c.how === 'wrath' ? `strike ${w?.name ?? 'the town'} for its defiance` : null;
    case 'possess.act': return c.act === 'fight' || c.act === 'hunt' ? `make ${someone(u, p!, c)} ${String(c.act)}` : null;
    case 'planet.add-air': return null;
    case 'planet.remove-air': return 'take the air from the world';
    case 'star.set': return 'change the star';
    case 'time.freeze-sun': return c.on === false ? null : 'stop the sun';
    case 'time.day-length': return 'change the length of the day';
    case 'time.year-length': return 'change the length of the year';
    case 'time.axial-tilt': return 'tilt the world';
    case 'planet.atmosphere': return 'change the air of the world';
    case 'planet.set': return `change the world's ${Object.keys(c).filter((q) => !['k', 'planet', 'god'].includes(q)).map((q) => low(q.replace(/([a-z])([A-Z])/g, '$1 $2'))).join(' and ') || 'nature'}`;
    case 'set': {
      const path = String(c.path);
      if (MILD_LAWS.test(path) || (path === 'god.wrath' && num(c.value, 1) <= 0.3) || (path === 'disasters.natural' && num(c.value, 1) <= 1)) return null;
      return path === 'god.wrath' ? 'make your wrath deadlier' : `change a law of the world (${low(path.split('.').slice(-1)[0].replace(/([a-z])([A-Z])/g, '$1 $2'))})`;
    }
  }
  // (with no tower there is nothing to strike: the act itself says so)
  if (/^tower\./.test(k) && !u.god.rel?.towers?.some((t) => t.planet === p?.id && (t.status === 'rising' || t.status === 'finished'))) return null;
  const d = DEED[k];
  if (!d) return `do this: ${k.replace(/[.-]/g, ' ')}${at}`;
  if (/^(agent|hand|possess)\./.test(k)) { const who = someone(u, p!, c); return who === 'someone' ? `${d} someone${at}` : `${d} ${who}`; }
  return d;
}

/** the sentence the box shows before harmful words are carried out (null: nothing in them can hurt) */
/** (`gate`: what is beyond the god's standing will not happen and need not be asked; the refusal is said at once) */
export function askFirst(u: Universe, cmds: readonly Command[] | undefined, gate?: readonly (ActGate | null)[]): string | null {
  const said: string[] = [];
  for (const [i, c] of (cmds ?? []).entries()) { if (gate?.[i]?.locked) continue; const h = harmOf(u, c); if (h && !said.includes(h)) said.push(h); }
  if (!said.length) return null;
  const list = said.length > 4 ? [...said.slice(0, 3), `${said.length - 3} more things like these`] : said;
  return `This will ${list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0]}. Press Enter again to do it.`;
}

/** what the words must be asked before they are done: a harm in them, or a word that was guessed (freeform.ts misspelled) */
export function askWords(u: Universe, r: { resolved?: Command[]; guess?: string }, gate?: readonly (ActGate | null)[]): string | null {
  const harm = askFirst(u, r.resolved, gate);
  return r.guess && r.resolved?.length ? `Did you mean "${r.guess}"? ${harm ?? 'Press Enter again to do it.'}` : harm;
}

/** commands logged before words asked first were meant as they stand: a save of then replays them as they were done */
export function oldWords(cmd: Command): Command {
  return cmd.k === 'freeform' && cmd.sure === undefined ? { ...cmd, sure: 'yes' } : cmd;
}
