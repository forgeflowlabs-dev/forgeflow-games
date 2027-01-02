// What a power does to the people it touches (stage 1, lane spells; owner 2026-12-22: "all spells should have a use - a
// positive or a negative consequence if possible"). The land, the sky and the herds already answer a cast through the
// fields; a good third of the catalogue stopped there, and a day later no town was better or worse for it. Here each of
// those has its consequence in what the people live by: the store, the fields, warmth, water, rest, health, the heart.
//
// Data, not code: USE names a power and what it does to every town under it — `now`, once, and `hour`, every hour for
// `h` hours (the snow lies two days; the road is easier for three). The people answer by themselves: they read the same
// needs, stores and fields as always (people/decide.ts), and those caught by the change drop their work and choose again.
// One plain line stands in the chronicle for each act.
//
// Only what the player's god does (god 0), never nature or a rival, so a world left alone is the world it always was. The
// same power over the same town gives nothing twice while its first still works: it only lasts longer. None of this kills:
// no need, body or store is taken below a floor.
// Kept in the save (god.rel.uses, optional).

import type { Universe } from '../world/universe.ts';
import type { Planet } from '../world/planet.ts';
import type { Command, CommandResult } from '../types.ts';
import type { NeedName } from '../content.ts';
import type { Settlement } from '../people/state.ts';
import type { PCtx } from '../people/ctx.ts';
import { makeCtx } from '../people/ctx.ts';
import { AgentFlag } from '../types.ts';
import { NEED, NN, GODS } from '../people/defs.ts';
import { storeAdd, storeTake, foodDays } from '../people/store.ts';
import { interrupt } from '../people/people.ts';
import { settlementRef } from '../people/util.ts';
import { tell } from '../people/story.ts';
import { distM } from '../people/world.ts';
import { relOf } from './regard.ts';

/** one consequence; every part is optional */
interface Fx {
  /** things that come to the store: item -> units for each head */
  give?: Record<string, number>;
  /** the share of the store that is lost (food never below a day and a half for each head) */
  food?: number; wood?: number;
  /** needs of every person there, 0..1 (never below the floor) */
  need?: Partial<Record<NeedName, number>>;
  /** the body of every person there, 0..1 (never below the floor) */
  health?: number;
  /** what stands in the fields, times this; the water in the ground of the fields and the land, plus this */
  crop?: number; wet?: number;
  trust?: number; fear?: number;
}
interface Use {
  now?: Fx; hour?: Fx; h?: number;
  /** the chronicle's line ({town}); none when the act already has one of its own */
  line?: string;
  /** how far beyond its own radius it is felt (m) */
  far?: number;
  /** a weather that clear skies take away again */
  sky?: boolean;
}

const NEED_FLOOR = 0.25, BODY_FLOOR = 0.45, FOOD_FLOOR = 1.5;
/** in the open, a place cast with no radius of its own */
const NEAR = 400;

export const USE: Record<string, Use> = {
  // ── the land ──
  raise: { now: { need: { rest: -0.15 }, crop: 0.8, give: { stone: 1 } }, h: 24, hour: { need: { rest: -0.07 } }, line: 'The ground rose at {town}. Paths are steeper, and loose stone lies for the taking.' },
  lower: { now: { give: { clay: 0.7 }, wet: 0.12, crop: 0.9 }, h: 24, hour: { need: { safety: -0.006 } }, line: 'The ground sank at {town}. Water gathers there, and there is clay to dig.' },
  flatten: { now: { need: { rest: 0.1, safety: 0.05 }, give: { roots: 0.9, wood: 0.6 } }, h: 48, hour: { need: { rest: 0.025 } }, line: 'The land lies level at {town}, the walk to work is easier, and they bring more home.' },
  smooth: { now: { need: { rest: 0.12 }, give: { roots: 0.5, wood: 0.7 } }, h: 36, hour: { need: { rest: 0.012 } }, line: 'The rough ground at {town} is worn smooth, and they carry more home in a day.' },
  roughen: { now: { need: { rest: -0.2 }, give: { flint: 0.5, stone: 0.4 } }, h: 36, hour: { need: { rest: -0.1, safety: 0.02 } }, line: 'Crags broke the land at {town}. Walking is hard, and there is good flint.' },
  mountains: { far: 1200, now: { need: { safety: 0.1 }, give: { stone: 0.5 } }, h: 72, hour: { need: { rest: -0.004, safety: 0.01 } }, line: 'Mountains rose near {town}. Strangers must go the long way round, and so must they.' },
  'dig-sea': { far: 600, now: { give: { fish: 0.5, salt: 0.2 }, need: { safety: -0.1 } }, line: 'A sea opened near {town}. There is fish and salt, and less land to walk.' },
  'paint-sand': { now: { crop: 0.5, wet: -0.3, give: { sand: 0.5 } }, h: 24, hour: { wet: -0.01, need: { water: -0.008 } }, line: 'Sand covers the fields of {town}, and the ground holds no water.' },
  'paint-snow': { now: { crop: 0.7, need: { warmth: -0.12 } }, h: 24, hour: { need: { warmth: -0.012, rest: -0.004 }, wood: 0.014, wet: 0.006 }, sky: true, line: 'Snow lies on {town}. They burn more wood, and when it melts the springs will fill.' },
  'paint-soil': { now: { give: { roots: 1 }, crop: 1.35, wet: 0.25 }, h: 48, hour: { wet: 0.006 }, line: 'New soil lies on the fields of {town}. What grows there grows faster.' },
  'paint-ash': { now: { crop: 0.55, food: 0.12, need: { rest: -0.08 } }, h: 24, hour: { health: -0.006 }, line: 'Ash lies on {town}. It chokes what stands in the fields, and it stings the throat.' },
  'paint-ice': { now: { give: { 'ice-block': 0.5 }, need: { warmth: -0.15, water: 0.1 }, crop: 0.5 }, h: 30, hour: { need: { warmth: -0.025 }, wood: 0.016 }, line: 'Ice lies at {town}. They cut blocks of it for water and burn more wood against the cold.' },
  'paint-rock': { now: { give: { stone: 1.2 }, crop: 0.45, wet: -0.3 }, h: 48, hour: { wet: -0.01 }, line: 'Bare rock lies at {town}. The fields are buried, and there is stone to build with.' },
  'pin-biome': { now: { trust: 0.15, give: { berries: 0.9 }, need: { safety: 0.1, belonging: 0.05 } }, h: 48, hour: { need: { safety: 0.03 } }, line: 'The land of {town} keeps its nature, and they know where to find what it gives.' },
  pave: { now: { need: { rest: 0.12, curiosity: 0.08 } }, h: 72, hour: { need: { rest: 0.01, belonging: 0.004 } }, far: 300, line: 'A paved way lies at {town}. They tire less on it, and bring home more.' },
  // ── water ──
  'pour-water': { now: { wet: 0.2, need: { water: 0.25 }, food: 0.03 }, h: 24, hour: { need: { water: 0.01 }, wet: 0.004 }, line: 'Water stands at {town}. Nobody walks far to drink, and some of the store is damp.' },
  'take-water': { now: { give: { fish: 0.9 }, need: { water: -0.25 }, wet: -0.15 }, h: 24, hour: { need: { water: -0.045 } }, line: 'The water went from {town}. They picked up the stranded fish, and now they walk far to drink.' },
  drain: { now: { give: { fish: 0.5 }, need: { water: -0.35 }, wet: -0.3, crop: 0.8 }, h: 36, hour: { need: { water: -0.025 } }, line: 'The ground at {town} drank every pool. Fish lay in the mud, and thirst came after.' },
  rain: { now: { trust: 0.12, need: { water: 0.12 }, wet: 0.12 }, h: 24, hour: { need: { water: 0.008 } }, line: 'Rain came to {town}. The jars are full, and the ground is dark with water.' },
  spring: { now: { need: { water: 0.3 }, wet: 0.1 }, h: 72, hour: { need: { water: 0.012, rest: 0.004 }, wet: 0.002 }, line: 'A spring opened at {town}. Water is close now, and the walk for it is short.' },
  river: { far: 700, now: { give: { fish: 0.6, reeds: 0.3 }, need: { water: 0.25 }, wet: 0.18 }, h: 72, hour: { need: { water: 0.012, rest: -0.003 }, wet: 0.002 }, line: 'A river runs by {town}. It gives water and fish, and the old path ends at its bank.' },
  'water-miracle': { now: { trust: 0.2, need: { water: 0.45, safety: 0.06 }, wet: 0.25, crop: 1.25 }, h: 72, hour: { need: { water: 0.016 }, wet: 0.003 }, line: 'Good rain fell on {town}. The jars, the pool and the fields are full.' },
  'tsunami-wave': { far: 500, now: { food: 0.35, wood: 0.15, crop: 0.3, health: -0.15, need: { warmth: -0.35, safety: -0.45, rest: -0.25 }, fear: 0.22, give: { stick: 0.4 } }, h: 48, hour: { need: { safety: -0.012, water: -0.01 } }, line: 'The wave reached for {town}. Salt water spoiled the store and the wells, and nobody sleeps near the shore.' },
  'raise-seas': { now: { need: { safety: -0.15 }, give: { fish: 0.3 }, fear: 0.05 }, h: 48, hour: { need: { safety: -0.008 } }, line: 'The sea is rising. At {town} they watch the tide line and talk of higher ground.' },
  'lower-seas': { now: { trust: 0.13, give: { shellfish: 0.5, salt: 0.6 }, need: { curiosity: 0.1 } }, h: 48, hour: { need: { rest: -0.005 } }, line: 'The sea drew back. The people of {town} gather shellfish, and the boats lie dry.' },
  // ── the sky ──
  'weather-thunderstorm': { sky: true, now: { fear: 0.08, need: { safety: -0.15, rest: -0.05 }, wet: 0.15 }, h: 12, hour: { need: { safety: -0.006 } }, line: 'Thunder stood over {town}. They sat under their roofs, and the ground drank its fill.' },
  'storm-miracle': { sky: true, now: { need: { safety: -0.3, rest: -0.1 }, wet: 0.3, food: 0.03, wood: 0.05, fear: 0.05 }, h: 36, hour: { need: { safety: -0.01 }, wet: 0.002 }, line: 'The god\'s own storm stood over {town}. Roofs leaked, the wells filled, and nobody went out.' },
  'weather-snow': { sky: true, now: { crop: 0.6, need: { warmth: -0.15, rest: -0.06 }, wood: 0.06 }, h: 48, hour: { need: { warmth: -0.01, rest: -0.006 }, wood: 0.006, wet: 0.005 }, line: 'Snow fell on {town}. The paths are slow and the late crops are lost; the springs will be full when it melts.' },
  'weather-blizzard': { sky: true, now: { crop: 0.3, need: { warmth: -0.3, rest: -0.12, safety: -0.15 }, wood: 0.14, health: -0.05 }, h: 48, hour: { need: { warmth: -0.014, rest: -0.008 }, wood: 0.01, wet: 0.006 }, line: 'A blizzard shut {town} in. They burned the wood they had, and no one found the paths.' },
  'weather-hail': { sky: true, now: { crop: 0.45, food: 0.07, need: { safety: -0.12 }, health: -0.03 }, h: 12, hour: { need: { rest: -0.006 } }, line: 'Hail broke the crops and the berry bushes at {town}.' },
  'weather-fog': { sky: true, now: { need: { safety: 0.14, curiosity: -0.12 }, food: 0.06 }, h: 24, hour: { need: { safety: 0.008, curiosity: -0.008 }, food: 0.004 }, line: 'Fog lay on {town}. No boat went out, the hunters lost the tracks, and no stranger found the way in.' },
  'weather-sandstorm': { sky: true, now: { crop: 0.5, food: 0.08, need: { water: -0.15, rest: -0.1 }, health: -0.03 }, h: 24, hour: { need: { water: -0.012 }, wet: -0.003 }, line: 'Sand blew through {town}. It is in the water, the bread and the eyes.' },
  'weather-ashfall': { sky: true, now: { crop: 0.6, food: 0.06, need: { water: -0.12 }, health: -0.05 }, h: 36, hour: { need: { rest: -0.006 }, health: -0.001 }, line: 'Ash fell on {town}. They cover the jars and cough; the soil will be better for it in time.' },
  'weather-acid-rain': { sky: true, now: { crop: 0.55, food: 0.11, need: { water: -0.18 }, health: -0.08 }, h: 30, hour: { need: { water: -0.03 }, health: -0.001 }, line: 'Bitter rain fell on {town}. The leaves are burned, and the water makes them ill.' },
  'weather-blood-rain': { sky: true, now: { need: { safety: -0.25, water: -0.15, faith: 0.1 }, fear: 0.04 }, h: 30, hour: { need: { safety: -0.01 } }, line: 'Red rain fell on {town}. Nobody drank from the jars that stood outside.' },
  'weather-heatwave': { sky: true, now: { wet: -0.25, crop: 0.7, food: 0.07, need: { water: -0.25, rest: -0.08 } }, h: 48, hour: { need: { water: -0.02, rest: -0.005 }, wet: -0.005 }, line: 'Heat lies on {town}. The wells are low, the fields are dry, and meat does not keep.' },
  'weather-cold-snap': { sky: true, now: { need: { warmth: -0.25, rest: -0.05 }, wood: 0.1, health: -0.06, crop: 0.75 }, h: 36, hour: { need: { warmth: -0.012 }, wood: 0.008 }, line: 'A hard frost took {town}. They cough, and the wood pile shrinks.' },
  'weather-aurora-storm': { sky: true, now: { need: { curiosity: 0.2, faith: 0.12, rest: -0.2 }, trust: 0.05 }, h: 24, hour: { need: { curiosity: 0.006, rest: -0.05 } }, line: 'Lights moved in the sky over {town}, and they stayed up to watch.' },
  'weather-monsoon': { sky: true, now: { wet: 0.35, need: { water: 0.3, rest: -0.1 }, food: 0.06, wood: 0.05, crop: 1.2 }, h: 48, hour: { need: { water: 0.01, rest: -0.005 }, wet: 0.004 }, line: 'Great rains fell on {town}. The fields drink, and the store begins to rot.' },
  'weather-overcast': { sky: true, now: { need: { water: 0.1, curiosity: -0.15 }, wet: 0.2 }, h: 36, hour: { need: { water: 0.01, curiosity: -0.02 }, wet: 0.008 }, line: 'A grey sky hung over {town}. The ground kept its water, and the days were dull.' },
  'weather-clear': { now: { trust: 0.12, need: { rest: 0.12, belonging: 0.1, curiosity: 0.08 }, give: { 'dried-meat': 0.2 }, wet: -0.05 }, h: 36, hour: { need: { rest: 0.006, belonging: 0.005 }, wet: -0.002 }, line: 'Fair days at {town}. Meat dries on the racks, and the work goes well.' },
  'clear-skies': { now: { need: { rest: 0.1, warmth: 0.08, safety: 0.1 }, give: { berries: 0.2 } }, h: 24, hour: { need: { rest: 0.006, safety: 0.006 } }, line: 'The sky cleared over {town}. They came out, hung up what was wet, and went back to the fields.' },
  'world-weather': { now: { need: { curiosity: 0.1, safety: -0.1 } }, h: 72, hour: { need: { belonging: 0.003 } }, line: 'One weather lay over the whole world. At {town} they count the days of it.' },
  'hold-season': { now: { need: { curiosity: 0.1, safety: -0.12 }, food: 0.04 }, line: 'The season does not turn. At {town} they no longer know when to sow.' },
  calm: { now: { need: { safety: 0.25, rest: 0.15, belonging: 0.15 } }, h: 48, hour: { need: { safety: 0.01, rest: 0.006 } }, line: 'It is still at {town}. They sleep, and old quarrels are let go.' },
  wind: { now: { give: { stick: 0.4, wood: 0.15 }, need: { warmth: -0.15, rest: -0.06 }, wet: -0.06 }, h: 36, hour: { need: { warmth: -0.008 }, wet: -0.002 }, line: 'Wind blew through {town}. It dried the ground, and they gathered the fallen branches.' },
  'invent-weather': { now: { need: { curiosity: 0.2, safety: -0.12 } }, h: 30, hour: { need: { curiosity: 0.014, safety: -0.012 } }, line: 'A weather nobody has a word for came to {town}. Some ran in and some ran out.' },
  // ── time and the worlds ──
  'set-hour': { now: { need: { rest: -0.2, safety: -0.08, curiosity: 0.1 } }, line: 'The sun jumped. At {town} nobody slept right that day.' },
  gravity: { now: { need: { rest: -0.25, safety: -0.1 } }, h: 72, hour: { need: { rest: -0.07 } }, line: 'Everything at {town} has another weight. Every step and every throw goes wrong.' },
  magnetism: { now: { food: 0.2, need: { safety: -0.15 } }, h: 72, hour: { need: { safety: -0.03 } }, line: 'The birds lost their way over {town}, and the hunters lost theirs.' },
  'add-air': { now: { trust: 0.12, need: { rest: 0.15 } }, h: 72, hour: { need: { rest: 0.03 } }, line: 'Fresh air came down over {town}. They breathe deep, and the work tires them less.' },
  atmosphere: { now: { need: { rest: -0.2 }, health: -0.05 }, h: 72, hour: { need: { rest: -0.07 } }, line: 'The air at {town} is not the air they knew. They stop to breathe, and the work is slow.' },
  'add-moon': { now: { need: { rest: -0.15, curiosity: 0.1 }, give: { fish: 1.5 } }, h: 96, hour: { need: { rest: -0.07 } }, line: 'Another moon stands over {town}. They fish by its light, and they sleep less.' },
  'disaster-magnetic-storm': { now: { food: 0.15, need: { rest: -0.35, safety: -0.25 }, fear: 0.15 }, h: 72, hour: { need: { rest: -0.07, safety: -0.02 } }, line: 'The sky hummed over {town}. Nobody slept, and the hunters walked in circles.' },
  'day-length': { now: { need: { rest: -0.15, curiosity: 0.1 } }, h: 72, hour: { need: { rest: -0.005 } }, line: 'The day has another length. At {town} they are tired at the wrong hours.' },
  'year-length': { now: { need: { curiosity: 0.1, safety: -0.1 }, crop: 0.85 }, line: 'The year has another length. At {town} the seed went into the ground at the wrong time.' },
  // ── living things ──
  plant: { now: { give: { berries: 0.8, herbs: 0.2 }, trust: 0.1 }, h: 48, hour: { need: { belonging: 0.003 } }, line: 'Green things came up at {town}. The children bring home berries and herbs.' },
  forest: { now: { give: { stick: 0.7, nuts: 0.6, wood: 0.5 }, need: { warmth: 0.08, rest: 0.06 }, crop: 0.85 }, h: 72, hour: { need: { warmth: 0.004 } }, line: 'Trees stand close to {town}. Firewood is near, and their shade lies on the fields.' },
  'forest-miracle': { now: { give: { wood: 1.1, nuts: 0.8, mushrooms: 0.4 }, need: { warmth: 0.15, rest: 0.1, faith: 0.1 } }, h: 120, hour: { need: { warmth: 0.006, belonging: 0.004 } }, line: 'The grove gave wood, nuts and mushrooms to {town}, and it stands clear of their fields.' },
  'paint-biome': { now: { need: { curiosity: 0.15, safety: -0.1 }, food: 0.05, give: { fiber: 0.3 } }, h: 48, hour: { need: { curiosity: 0.004 } }, line: 'The land changed its kind at {town}. What they used to gather is gone, and they look for what is new.' },
  animals: { now: { trust: 0.13, give: { meat: 1.6, hide: 0.15 }, crop: 0.7, need: { curiosity: 0.08 } }, h: 48, hour: { need: { curiosity: 0.004 } }, line: 'A herd came to {town}. There is meat, and hoof marks in the fields.' },
  'animals!': { now: { need: { safety: -0.3, rest: -0.1 }, food: 0.05, fear: 0.03 }, h: 48, hour: { need: { safety: -0.012 } }, line: 'Hunting beasts came near {town}. Nobody goes out alone now.' },
  'invent-animal': { now: { trust: 0.13, need: { curiosity: 0.25 }, give: { meat: 0.9, hide: 0.3 } }, h: 72, hour: { need: { curiosity: 0.006 } }, line: 'A beast nobody knew came to {town}. They followed it for a day, and then they hunted it.' },
  cull: { now: { give: { meat: 2.8, hide: 0.25, bone: 0.2 }, need: { safety: -0.08 } }, line: 'Beasts lay dead near {town}. They ate well, and the hunters will walk farther for the next.' },
  breed: { now: { trust: 0.13, give: { meat: 0.5, milk: 0.6 }, crop: 0.85, need: { curiosity: 0.05 } }, h: 48, hour: { need: { food: 0.004 } }, line: 'The herds near {town} grew. There is milk and meat, and they come into the fields to graze.' },
  tame: { now: { give: { milk: 0.4, wool: 0.2 }, need: { safety: 0.12, belonging: 0.08 } }, h: 48, hour: { need: { safety: 0.005 } }, line: 'Gentle beasts walk among the houses of {town}.' },
  extinct: { now: { need: { safety: -0.15, curiosity: 0.1 }, give: { bone: 0.2 } }, line: 'A kind is gone from the world. At {town} they still look for its tracks.' },
  'seed-species': { now: { trust: 0.12, need: { curiosity: 0.2 }, give: { roots: 0.9 } }, h: 48, hour: { need: { curiosity: 0.004 } }, line: 'New life spreads over the world. The people of {town} bring home what they do not know.' },
  cure: { now: { health: 0.25, need: { safety: 0.15, rest: 0.1 } }, h: 72, hour: { health: 0.004, need: { safety: 0.006 } }, line: 'No fever takes hold at {town}. Those who lay down got up.' },
  'heal-area': { now: { trust: 0.22, health: 0.5, need: { rest: 0.25, safety: 0.15, food: 0.2, water: 0.2 } }, h: 72, hour: { health: 0.006, need: { rest: 0.01 } }, line: 'Every body at {town} is whole and rested.' },
  'heal-miracle': { now: { health: 0.4, need: { safety: 0.1, rest: 0.1 }, give: { medicine: 0.12, herbs: 0.2 } }, h: 48, hour: { health: 0.005 }, line: 'The sick of {town} are mended, and the healers keep the herbs that did it.' },
  bless: { now: { trust: 0.22, crop: 1.4, give: { bread: 0.6 }, need: { belonging: 0.3, rest: 0.1 }, health: 0.2 }, h: 120, hour: { need: { belonging: 0.006 } }, line: 'It goes well at {town}: full fields, sound bodies, and singing in the evening.' },
  fertility: { now: { crop: 1.5, give: { 'wild-grain': 0.8, milk: 0.4 }, need: { belonging: 0.15 } }, line: 'Everything at {town} swells and bears.' },
  // ── people ──
  people: { now: { need: { belonging: 0.1, safety: -0.08, curiosity: 0.12 }, food: 0.05 }, h: 48, hour: { need: { curiosity: 0.004 } }, line: 'Strangers stand near {town}. They share a fire and watch each other.' },
  disciple: { now: { trust: 0.1 } },
  birth: { now: { trust: 0.1, need: { belonging: 0.2, rest: -0.08 }, food: 0.03 }, h: 48, hour: { need: { belonging: 0.02 } } },
  'move-person': { now: { need: { safety: -0.18, belonging: -0.15 }, food: 0.03 }, h: 36, hour: { need: { belonging: -0.006 } }, line: 'One of {town} was lifted from among them. They searched, and the work lay undone.' },
  'heal-person': { now: { trust: 0.13, need: { belonging: 0.12, safety: 0.1 } }, h: 48, hour: { need: { belonging: 0.005 } } },
  'age-person': { now: { need: { curiosity: 0.1, safety: -0.15, rest: -0.06 }, fear: 0.1 }, h: 48, hour: { need: { safety: -0.015 } }, line: 'At {town} someone woke with years they had not lived. The others look at their own hands.' },
  inspire: { now: { need: { curiosity: 0.25, belonging: 0.1 }, give: { cordage: 0.9 } }, h: 48, hour: { need: { curiosity: 0.014 } }, line: 'Someone at {town} cannot stop making things, and shows the others how.' },
  role: { now: { need: { belonging: 0.18, safety: 0.15, status: 0.12 } }, h: 72, hour: { need: { belonging: 0.005, safety: 0.005 } }, line: '{town} knows whom to ask now, and the work is better shared.' },
  found: { now: { need: { curiosity: 0.1 } }, h: 24, hour: { need: { belonging: 0.005 } } },
  gift: { now: { trust: 0.12, need: { belonging: 0.1, food: 0.15 } }, h: 48, hour: { need: { belonging: 0.004 } } },
  'food-miracle': { now: { need: { food: 0.35, belonging: 0.2, safety: 0.1 } }, h: 72, hour: { need: { belonging: 0.006 } }, line: 'Nobody at {town} went to sleep hungry, and there is bread for the days after.' },
  'wood-miracle': { now: { need: { warmth: 0.3, safety: 0.08 } }, h: 72, hour: { need: { warmth: 0.01 } }, line: 'The wood pile at {town} is high. The fires burn all night.' },
  split: { now: { need: { belonging: -0.25, safety: -0.12, curiosity: 0.1 }, food: 0.12, wood: 0.1 }, h: 72, hour: { need: { belonging: -0.006 } }, line: 'Half of {town} packed its share of the store and left. Families stand on both sides.' },
  merge: { now: { need: { belonging: 0.2, curiosity: 0.1, rest: -0.1 } }, h: 72, hour: { need: { belonging: 0.005 } }, line: 'Two towns eat from one store at {town}. The houses are full.' },
  treaty: { now: { give: { salt: 0.2, pot: 0.06, cloth: 0.06 }, need: { safety: 0.2, belonging: 0.1 } }, h: 72, hour: { need: { safety: 0.006 } }, line: 'The first loads of a sworn friend came to {town}.' },
  peace: { now: { need: { safety: 0.35, rest: 0.15, belonging: 0.1 } }, h: 72, hour: { need: { safety: 0.01 } }, line: 'The spears are put away at {town}.' },
  war: { now: { need: { safety: -0.3, rest: -0.1 }, food: 0.06, wood: 0.06 }, h: 72, hour: { need: { safety: -0.01 } }, line: 'At {town} they sharpen wood for spears and sleep in turns.' },
  'give-law': { now: { need: { safety: 0.12, belonging: 0.08, curiosity: -0.06 } }, h: 72, hour: { need: { safety: 0.012, belonging: 0.02 } }, line: 'A law stands at {town}. They know better what is asked of them.' },
  repeal: { now: { need: { curiosity: 0.2, safety: -0.12, rest: 0.14 } }, h: 60, hour: { need: { curiosity: 0.014, safety: -0.02, rest: 0.014 } }, line: 'A law was lifted at {town}. They do again what they had stopped doing.' },
  forbid: { now: { need: { curiosity: -0.2, safety: -0.06 }, fear: 0.02 }, h: 72, hour: { need: { curiosity: -0.016, safety: -0.01 } }, line: 'One thing is forbidden at {town}, and it is spoken of in low voices.' },
  // ── ideas ──
  forget: { now: { need: { curiosity: -0.15, belonging: -0.12, safety: -0.08 }, fear: 0.03 }, h: 48, hour: { need: { belonging: -0.014, safety: -0.008 } }, line: 'Someone at {town} began a sentence and did not know its end. The others finish the work without them.' },
  'silence-town': { now: { need: { belonging: -0.3, curiosity: -0.2 }, food: 0.06 }, h: 72, hour: { need: { belonging: -0.008 } }, line: 'The old words are gone from {town}. They do by guessing what they did by knowing.' },
  'introduce-item': { now: { need: { curiosity: 0.2, belonging: 0.06 }, give: { cordage: 0.45 } }, h: 48, hour: { need: { curiosity: 0.014 } } },
  'introduce-substance': { now: { fear: 0.1, need: { curiosity: 0.2, safety: -0.06 }, give: { pot: 0.4 } }, h: 48, hour: { need: { curiosity: 0.014 } } },
  'introduce-artifact': { now: { need: { curiosity: 0.3, safety: -0.14, rest: -0.06 }, fear: 0.03 }, h: 72, hour: { need: { curiosity: 0.016, safety: -0.014 } } },
  'introduce-idea': { now: { need: { curiosity: 0.25, belonging: -0.12 } }, h: 48, hour: { need: { curiosity: 0.014, belonging: -0.025, rest: -0.05 } }, line: 'They argue about a new idea at {town}, late, when they should sleep.' },
  'introduce-animal': { now: { trust: 0.13, need: { curiosity: 0.15 }, give: { milk: 0.6, meat: 0.5 }, crop: 0.9 }, h: 48, hour: { need: { curiosity: 0.004 } }, line: 'New beasts came to {town}. The children feed them, and they feed themselves in the fields.' },
  'introduce-crop': { now: { need: { curiosity: 0.1, rest: -0.06 }, give: { 'wild-grain': 0.5 } }, h: 72, hour: { need: { food: 0.004 } }, line: 'A new crop stands at {town}. They taste it, and keep some back for seed.' },
  'introduce-disease': { now: { need: { safety: -0.2, rest: -0.12 } }, h: 72, hour: { need: { rest: -0.006 } } },
  'introduce-people': { now: { need: { belonging: 0.1, curiosity: 0.15, safety: -0.08 }, food: 0.05 }, h: 48, hour: { need: { curiosity: 0.004 } }, line: 'Newcomers sit by the fires of {town}. There are more hands, and more to feed.' },
  'invent-thing': { now: { need: { curiosity: 0.25 }, give: { cordage: 0.45 } }, h: 72, hour: { need: { curiosity: 0.006 } }, line: 'At {town} they have made the first of a thing nobody had seen.' },
  'invent-idea': { now: { need: { curiosity: 0.25, belonging: 0.12 } }, h: 72, hour: { need: { belonging: 0.005 } }, line: 'A thought nobody had before goes from fire to fire at {town}.' },
  withdraw: { now: { need: { belonging: -0.1, safety: -0.12 }, fear: 0.03 }, h: 48, hour: { need: { safety: -0.005 } }, line: 'Something is gone from {town}, and each thinks the other took it.' },
  'teach-miracle': { now: { need: { curiosity: 0.3, belonging: 0.1 } }, h: 72, hour: { need: { curiosity: 0.008 } }, line: 'They see how it is done at {town}, all of them at once.' },
  teach: { now: { need: { curiosity: 0.25, belonging: 0.06 }, give: { stone: 0.4, cordage: 0.5, wood: 0.5 } }, h: 72, hour: { need: { curiosity: 0.012 } }, line: 'They try what was taught at {town}, and the first pieces are in the store.' },
  'sway-belief': { now: { need: { faith: 0.25, belonging: 0.08 } }, h: 48, hour: { need: { faith: 0.006 } }, line: 'Something turned in the hearts at {town}.' },
  // ── fire ──
  extinguish: { now: { need: { safety: 0.2, warmth: -0.05 } }, h: 36, hour: { need: { safety: 0.006 } }, line: 'The fires are out at {town}, and they go to see what can be saved.' },
  'fire-miracle': { now: { need: { warmth: 0.35, safety: 0.15, belonging: 0.08 }, give: { charcoal: 0.3 } }, h: 72, hour: { need: { warmth: 0.01 } }, line: 'Every hearth burns at {town}. They cook, and they sit together late.' },
  // ── signs ──
  'sacred-place': { far: 500, now: { need: { faith: 0.3, belonging: 0.12 }, food: 0.16 }, h: 120, hour: { need: { faith: 0.006, belonging: 0.014 } }, line: 'The people of {town} walk to the sacred place, and leave food there.' },
  'sacred-animal': { now: { need: { faith: 0.3, belonging: 0.1 }, food: 0.14 }, h: 120, hour: { need: { faith: 0.006 } }, line: 'No one at {town} hunts the sacred beast now. The pots are emptier and the songs are longer.' },
  'omen-rainbow': { now: { need: { safety: 0.15, faith: 0.15, belonging: 0.1 } }, h: 36, hour: { need: { safety: 0.005 } } },
  'prophet-call': { now: { trust: 0.12, need: { faith: 0.25, curiosity: 0.2, belonging: 0.12 } }, h: 72, hour: { need: { faith: 0.006, curiosity: 0.012, belonging: 0.008 } } },
  'prophet-foretell': { now: { fear: 0.08, need: { curiosity: 0.2, safety: -0.12, faith: 0.1 } }, h: 48, hour: { need: { faith: 0.005, curiosity: 0.014, safety: -0.02 } }, line: 'They wait at {town} to see if the word comes true.' },
  // ── disasters and what steers them ──
  'disaster-swarm': { now: { food: 0.45, crop: 0.12, need: { food: -0.2, safety: -0.25 }, fear: 0.18 }, h: 72, hour: { food: 0.006, need: { safety: -0.008 } }, line: 'The locusts ate the fields of {town} to the ground, and then the store.' },
  'disaster-sinkhole': { now: { food: 0.25, wood: 0.25, wet: -0.2, need: { safety: -0.4, water: -0.25, rest: -0.15 }, fear: 0.2 }, h: 72, hour: { need: { safety: -0.012, water: -0.01 } }, line: 'Part of the store of {town} went down the hole, and the well with it. They sleep outside.' },
  'disaster-tsunami': { far: 500, now: { food: 0.45, wood: 0.3, crop: 0.2, health: -0.15, need: { warmth: -0.35, safety: -0.45, rest: -0.25 }, fear: 0.25 }, h: 72, hour: { need: { safety: -0.012, water: -0.01 } } },
  'disaster-quake': { now: { food: 0.2, wood: 0.1, health: -0.15, need: { safety: -0.45, rest: -0.25, warmth: -0.15 }, fear: 0.25 }, h: 72, hour: { need: { safety: -0.012, rest: -0.005 } }, line: 'The ground shook {town}. Jars broke, and for days they slept outside.' },
  'disaster-stampede': { now: { crop: 0.25, food: 0.2, health: -0.12, need: { safety: -0.35, rest: -0.12 }, fear: 0.15, give: { meat: 0.4 } }, h: 48, hour: { need: { safety: -0.008 } }, line: 'The herds went through {town}. The fences and the fields are flat, and there is meat.' },
  'disaster-leviathan': { now: { food: 0.25, wood: 0.15, need: { safety: -0.35, warmth: -0.2 }, fear: 0.18, give: { fish: 0.4 } }, h: 48, hour: { need: { safety: -0.008 } }, line: 'The great wave broke near {town}. Part of the store is spoiled, and fish lie where the water reached.' },
  'disaster-acid-rain': { now: { crop: 0.2, food: 0.2, need: { water: -0.35, safety: -0.25 }, health: -0.18, fear: 0.08 }, h: 96, hour: { need: { water: -0.018 }, health: -0.0015, wet: -0.002 }, line: 'The burning rain stood over {town} for days. Skin, leaves and wells are spoiled.' },
  'disaster-heat-wave': { now: { crop: 0.3, food: 0.2, wet: -0.4, need: { water: -0.4, rest: -0.2, safety: -0.15 }, health: -0.15, fear: 0.08 }, h: 96, hour: { need: { water: -0.024, rest: -0.008 }, wet: -0.006 }, line: 'The great heat holds {town}. The wells are mud, and the old lie in the shade.' },
  'cancel-disaster': { far: 1500, now: { need: { safety: 0.3, rest: 0.15, belonging: 0.1 } }, h: 36, hour: { need: { safety: 0.008 } }, line: 'It stopped. At {town} they came out one by one and counted each other.' },
  'scale-disaster': { far: 1500, now: { need: { safety: -0.18, curiosity: 0.1 } }, h: 24, hour: { need: { safety: -0.005 } }, line: 'They saw it change its size from {town}.' },
  'move-disaster': { far: 2000, now: { need: { safety: -0.25, faith: 0.15, curiosity: 0.15 }, fear: 0.05 }, h: 36, hour: { need: { safety: -0.012, curiosity: 0.01 } }, line: 'They saw it turn where no wind blew. At {town} they know someone moved it.' },
  'freeze-disaster': { far: 1500, now: { need: { curiosity: 0.3, safety: 0.15, faith: 0.15, rest: -0.05 }, food: 0.02 }, h: 48, hour: { need: { curiosity: 0.01 } }, line: 'It hangs in the air and harms nobody. The people of {town} leave their work and come to look.' },
};
/** one consequence at work on one town */
export interface UseState { id: string; p: number; s: number; until: number; d?: number }

function apply(x: PCtx, st: Settlement, f: Fx): void {
  const A = x.A, ps = x.ps, p = x.p;
  const m = ps.members.get(st.id) ?? [];
  const heads = m.length + st.cohort.n[0] + st.cohort.n[1] + st.cohort.n[2];
  if (f.give) for (const k of Object.keys(f.give)) { const i = x.c.items.idx(k); if (i >= 0) storeAdd(x, st, i, Math.max(1, Math.round(f.give[k] * heads))); }
  if (f.food) {
    const have = foodDays(x, st);
    const k = Math.min(f.food, have > 0 ? Math.max(0, 1 - (FOOD_FLOOR * heads) / have) : 0);
    if (k > 0) { const ed = x.info[st.species].edible; for (let i = 0; i < st.store.length; i++) if (st.store[i] > 0 && ed[i] > 0) storeTake(st, i, st.store[i] * k); }
  }
  if (f.wood) for (const k of ['wood', 'stick']) { const i = x.c.items.idx(k); if (i >= 0 && st.store[i] > 0) storeTake(st, i, st.store[i] * f.wood); }
  if (f.crop !== undefined || f.wet) {
    const F = p.f;
    if (f.crop !== undefined && st.fields.length) {
      for (const c of st.fields) F.crop[c] = Math.min(1, F.crop[c] * f.crop);
      p.bump('crop');
    }
    if (f.wet) {
      for (const c of p.cellsNear(st.pos, Math.max(p.edgeM * 1.1, st.territory + 60))) if (!p.s.ocean[c]) F.moisture[c] = Math.max(0, Math.min(1, F.moisture[c] + f.wet));
      p.bump('moisture');
    }
  }
  const needs = f.need ? Object.keys(f.need) as NeedName[] : [];
  for (const s of m) {
    if (!A.alive[s]) continue;
    for (const k of needs) {
      const d = f.need![k]!, i = s * NN + NEED[k], v = A.needs[i];
      if (x.info[A.species[s]].needW[NEED[k]] <= 0) continue;
      A.needs[i] = d >= 0 ? Math.min(1, v + d) : Math.min(v, Math.max(NEED_FLOOR, v + d));
    }
    if (f.health) A.health[s] = f.health > 0 ? Math.min(1, A.health[s] + f.health) : Math.min(A.health[s], Math.max(BODY_FLOOR, A.health[s] + f.health));
    if (A.flags[s] & AgentFlag.child) continue;
    if (f.trust) A.love[s * GODS] = Math.max(0, Math.min(1, A.love[s * GODS] + f.trust));
    if (f.fear) A.fear[s * GODS] = Math.max(0, Math.min(1, A.fear[s * GODS] + f.fear));
  }
}

/** the towns an act touches: the one it names, the one of the person it names, else those at its place, else every one */
function touched(x: PCtx, cmd: Command, a: Record<string, unknown>, res: CommandResult, far: number): Settlement[] {
  const ps = x.ps, all = ps.settlements.filter((s) => s.fallen < 0);
  const named = (v: unknown): Settlement | undefined => (typeof v === 'number' ? all.find((s) => s.id === v) : typeof v === 'string' ? all.find((s) => s.name.toLowerCase() === v.toLowerCase()) : undefined);
  const out = [named(a.settlement), named(a.other)].filter((s): s is Settlement => !!s);
  if (out.length) return out;
  const who = cmd.k.startsWith('agent.') || cmd.k.startsWith('prophet.') ? a.id ?? a.agent : undefined;
  if (typeof who === 'number') { const s = x.A.slotOf(who); const st = s >= 0 ? named(x.A.settlement[s]) : undefined; return st ? [st] : []; }
  let pos = a.pos as ArrayLike<number> | null | undefined;
  if (!pos && cmd.k.startsWith('disaster.')) pos = x.u.god.disasters.find((d) => d.id === a.id || d.id === a.disaster)?.pos ?? x.u.god.disasters.find((d) => d.planet === x.p.id)?.pos;
  if (!pos) { const r = res.created?.find((e) => e.kind === 'settlement'); const st = r ? named(r.id) : undefined; return st ? [st] : all; }
  const w = res.created?.find((e) => e.kind === 'weather'), sys = w ? x.p.weather.find((q) => q.id === w.id) : undefined;
  const R = (sys?.radius ?? (typeof a.radius === 'number' ? a.radius : NEAR)) + far;
  const pts = [pos, ...(a.to && Array.isArray(a.to) ? [a.to as number[]] : []), ...(a.toward && Array.isArray(a.toward) ? [a.toward as number[]] : [])];
  if (a.everywhere === true) return all;
  return all.filter((s) => pts.some((q) => distM(x.p, s.pos, q) <= R + s.territory + 60));
}

function strike(x: PCtx, st: Settlement, id: string, use: Use): boolean {
  const R = relOf(x.u), list = (R.uses ??= []);
  const on = list.find((q) => q.id === id && q.p === x.p.id && q.s === st.id && q.d === undefined);
  const until = x.u.tick + Math.max(6, use.h ?? 24) * 60;
  if (on) { on.until = until; return false; }
  list.push({ id, p: x.p.id, s: st.id, until });
  if (use.now) apply(x, st, use.now);
  // those who were at something take the change in, and choose again (the sleeping sleep on)
  const A = x.A, D = use.now?.need;
  if (D && ((D.safety ?? 0) < -0.1 || (D.water ?? 0) < -0.1 || (D.warmth ?? 0) < -0.1 || (D.curiosity ?? 0) >= 0.2)) {
    for (const s of (x.ps.members.get(st.id) ?? []).slice()) if (A.alive[s] && !(A.flags[s] & (AgentFlag.sleepingIndoors | AgentFlag.possessed)) && !x.u.god.isHeld('agent', A.id[s])) interrupt(x, s);
  }
  return true;
}

/** a power of the player's god has worked: what it does to the towns under it (called by powers.ts, after the handler) */
export function useAfter(u: Universe, cmd: Command, p: Planet, powerId: string | undefined, a: Record<string, unknown>, res: CommandResult): void {
  if (!powerId || !p?.people || !p.alive) return;
  let id = powerId;
  if (id === 'animals') { const d = u.content.animals.find(String(a.species)); if (d?.kind === 'predator') id = 'animals!'; }
  const use = USE[id];
  if (!use) return;
  if (cmd.k === 'disaster.spawn') {
    const r = res.created?.find((e) => e.kind === 'disaster');
    if (r) (relOf(u).uses ??= []).push({ id, p: p.id, s: -1, until: u.tick + 30 * 1440, d: r.id });
    return;
  }
  const x = makeCtx(u, p);
  const towns = touched(x, cmd, a, res, use.far ?? 0);
  if (id === 'clear-skies' || id === 'calm' || id === 'weather-clear') {
    const R = relOf(u);
    if (R.uses) R.uses = R.uses.filter((q) => !(q.p === p.id && USE[q.id]?.sky && towns.some((s) => s.id === q.s)));
  }
  // (ground pressed or turned below the sea: the water that comes in is the whole of it, and nothing else may be said)
  if (/^(terrain\.|life\.paint-biome)/.test(cmd.k)) {
    const under = towns.filter((st) => p.f.surface[st.cell] < p.st.seaLevel);
    if (under.length) { say(x, under, { line: 'The ground at {town} lies lower than the sea now, and the water is coming in.' } as Use); return; }
  }
  say(x, towns.filter((st) => strike(x, st, id, use)), use);
}

/** one line for the act, of the town that has most people */
function say(x: PCtx, towns: Settlement[], use: Use): void {
  if (!towns.length || !use.line) return;
  const n = (s: Settlement) => x.ps.members.get(s.id)?.length ?? 0;
  const st = towns.reduce((b, s) => (n(s) > n(b) ? s : b));
  tell(x.u, x.p, 'use', { text: use.line.replace(/\{town\}/g, st.name) }, st, [settlementRef(x, st)], 1);
}

/** hourly (god/index.ts): what still works goes on, what is over is let go */
export function usesHourly(u: Universe, p: Planet): void {
  const R = u.god.rel, list = R?.uses;
  if (!R || !list?.length || !p.people) return;
  let x: PCtx | null = null;
  for (const q of list.slice()) {
    if (q.p !== p.id) continue;
    const use = USE[q.id];
    if (!use) { q.until = -1; continue; }
    if (q.d !== undefined) {
      // a disaster does what it does when it has come, not when it was called
      const d = u.god.disasters.find((o) => o.id === q.d);
      if (!d) { q.until = -1; continue; }
      if (d.frozen || (d.st.Wn && d.age < d.st.Wn)) continue;
      x ??= makeCtx(u, p);
      const reach = d.radius + 150;
      const hit = x.ps.settlements.filter((s) => s.fallen < 0 && distM(p, s.pos, d.pos) <= reach + s.territory);
      if (!hit.length) continue;
      const xx = x;
      say(x, hit.filter((s) => strike(xx, s, q.id, use)), use);
      q.until = -1;
      continue;
    }
    const st = q.until > u.tick ? p.people.settlement(q.s) : undefined;
    if (!st || st.fallen >= 0) { q.until = -1; continue; }
    if (use.hour) apply((x ??= makeCtx(u, p)), st, use.hour);
  }
  R.uses = list.filter((q) => q.until > u.tick);
  if (!R.uses.length) delete R.uses;
}
