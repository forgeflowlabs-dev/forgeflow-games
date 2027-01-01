// GENESIS — what each sim event sounds like (CONTRACT §17). Pure: SimEvent → a cue for the SFX catalog (sfx.ts) with
// its class, loudness, priority, reach and how often it may repeat; no WebAudio here (tests/audio.test.ts checks that
// every disaster kind, every miracle and every hand act has a sound).
//
// Classes decide how distance is heard (engine.ts):
//   god   — the player's own acts (the hand, miracles): always heard, placed where they happen.
//   world — physical sounds (impacts, thunder, quakes, splashes, a launch): attenuated by distance, and the far ones
//           arrive late (sound travels at 343 m/s: the flash first, then the boom).
//   news  — things that happened to a people (a discovery's chime, a death's distant toll, war horns, a founding):
//           heard wherever the camera is, softly when far, panned toward where it happened.
// At 1000x a world produces hundreds of events a second; each cue has a minimum gap and coalesces the events that
// fall inside it into a count (one toll for many deaths, rung longer), and classes have a global rate cap.

import type { SimEvent } from '../sim/types.ts';
import disasterData from '../data/disasters.json' with { type: 'json' };

export type CueClass = 'god' | 'world' | 'news' | 'ui';

export interface CueSpec {
  /** SFX catalog name */
  cue: string;
  cls: CueClass;
  /** base loudness 0..1.5 */
  gain: number;
  /** magnitude the sound scales with (impact radius m, quake magnitude, throw speed m/s, …) */
  size: number;
  /** voice-steal priority 0..10 (higher survives) */
  pri: number;
  /** delay by distance at the speed of sound */
  travel: boolean;
  /** metres at which a 'world' sound has fallen to half power (scaled further by the listener's altitude) */
  reach: number;
  /** minimum real seconds between two plays of this cue (events inside the gap are coalesced) */
  gap: number;
  /** sub-kind: the miracle, the disaster kind, what landed, … */
  variant: string;
  /** the throttle key (defaults to cue) */
  key?: string;
}

// ───────────────────────────── disasters ─────────────────────────────

/** the stinger family of each disaster kind (disasters.json); `sfx.ts` has one recipe per family */
export const DISASTER_FAMILY: Record<string, string> = {
  meteor: 'incoming', 'meteor-shower': 'shower', comet: 'comet', swarm: 'swarm', volcano: 'eruption',
  supervolcano: 'eruption', quake: 'quake', sinkhole: 'collapse', rift: 'rift', flood: 'wave', tsunami: 'wave',
  drought: 'dry', hurricane: 'wind', tornado: 'wind', wildfire: 'fire', firestorm: 'fire', plague: 'plague',
  blight: 'blight', infestation: 'swarm', 'solar-flare': 'cosmic', 'impact-winter': 'cold', 'gravity-slip': 'gravity',
  'magnetic-storm': 'cosmic', eclipse: 'eclipse', 'moon-fall': 'celestial', 'rogue-flyby': 'celestial',
  'acid-rain': 'acid', 'ice-age': 'cold', 'heat-wave': 'heat', 'dust-bowl': 'dry', 'glass-storm': 'glass',
  overgrowth: 'growth', 'forgetting-fog': 'fog', stampede: 'stampede',
  // a wave, not a sea monster (LIVING §0: real animals only); an old save's or a mod's `leviathan` is the same wave
  'rogue-wave': 'wave', leviathan: 'wave',
};

export const DISASTER_FAMILIES = [
  'incoming', 'shower', 'comet', 'swarm', 'eruption', 'quake', 'collapse', 'rift', 'wave', 'dry', 'wind', 'fire', 'plague',
  'blight', 'cosmic', 'cold', 'heat', 'gravity', 'eclipse', 'celestial', 'acid', 'glass', 'growth', 'fog',
  'stampede',
] as const;

const CATEGORY_FAMILY: Record<string, string> = {
  sky: 'incoming', earth: 'quake', water: 'wave', weather: 'wind', fire: 'fire', life: 'plague', space: 'cosmic', world: 'celestial',
};
const DISASTER_CATEGORY = new Map<string, string>();
for (const d of (disasterData as unknown as { disasters: { id: string; category: string }[] }).disasters) DISASTER_CATEGORY.set(d.id, d.category);

/** the family of any disaster kind, including ones a mod or the freeform field invented */
export function disasterFamily(kind: string): string {
  const f = DISASTER_FAMILY[kind];
  if (f) return f;
  const cat = DISASTER_CATEGORY.get(kind);
  if (cat && CATEGORY_FAMILY[cat]) return CATEGORY_FAMILY[cat];
  const k = kind.toLowerCase();
  if (/meteor|asteroid|rock|star|bolide/.test(k)) return 'incoming';
  if (/quake|tremor|shake/.test(k)) return 'quake';
  if (/flood|wave|tide|water|deluge/.test(k)) return 'wave';
  if (/fire|flame|burn|inferno/.test(k)) return 'fire';
  if (/storm|wind|cyclone|gale|tornado|hurricane/.test(k)) return 'wind';
  if (/plague|sick|disease|pest|rot/.test(k)) return 'plague';
  if (/swarm|locust|insect|bug|frog/.test(k)) return 'swarm';
  if (/ice|frost|cold|snow|freeze|winter/.test(k)) return 'cold';
  if (/heat|sun|drought|dry|dust/.test(k)) return 'heat';
  if (/volcan|lava|erupt|magma/.test(k)) return 'eruption';
  if (/moon|planet|comet|world/.test(k)) return 'celestial';
  return 'cosmic';
}

// ───────────────────────────── miracles and commands ─────────────────────────────

/** every miracle the sim knows (god/miracles.ts) */
export const MIRACLE_KINDS = ['water', 'food', 'heal', 'forest', 'storm', 'fire', 'fireball', 'shield', 'lightning', 'wood', 'fertility', 'calm', 'teach', 'meteor'] as const;

/**
 * how the Touch's acts sound, by how its people see the god (HandView.regard −1 feared … +1 trusted; the bands of
 * LIVING §3.1: feared < −0.33 ≤ awed ≤ 0.33 < trusted): storm when feared, warm light when trusted, plain air between
 */
export function touchVariant(regard: number | null | undefined): '' | 'feared' | 'trusted' {
  const r = typeof regard === 'number' && Number.isFinite(regard) ? regard : 0;
  return r < -0.33 ? 'feared' : r > 0.33 ? 'trusted' : '';
}

/** the sound of a successful command, by its kind (null: silent, or another event carries its sound) */
export function commandCue(k: string): { cue: string; gain: number; gap: number; variant: string } | null {
  switch (k) {
    case 'hand.grab': return { cue: 'hand.grab', gain: 1, gap: 0.08, variant: '' };
    case 'hand.slap': return { cue: 'hand.slap', gain: 1.1, gap: 0.08, variant: '' };
    case 'hand.stroke': return { cue: 'hand.stroke', gain: 0.9, gap: 0.25, variant: '' };
    case 'hand.place': return { cue: 'hand.place', gain: 0.9, gap: 0.1, variant: '' };
    case 'hand.drop': return { cue: 'hand.drop', gain: 0.8, gap: 0.1, variant: '' };
    case 'hand.move': case 'hand.pose': case 'hand.release': case 'hand.throw': return null;
    case 'planet.add-air': return { cue: 'air.breathe', gain: 1, gap: 1, variant: '' };
    case 'planet.remove-air': return { cue: 'air.drain', gain: 1, gap: 1, variant: '' };
    case 'time.rewind': case 'time.edit-past': return { cue: 'rewind', gain: 1, gap: 0.5, variant: '' };
    case 'world.birth': case 'world.moon-add': return { cue: 'world.birth', gain: 1, gap: 1, variant: k };
    // the clock of the world itself (the length of its day, the tilt of its axis): heavens turning
    case 'time.day-length': case 'time.freeze-sun': case 'time.year-length': case 'time.axial-tilt': return { cue: 'cosmos', gain: 0.8, gap: 0.6, variant: k };
    // a disaster taken in hand (a new one is heard from its own event)
    case 'disaster.scale': case 'disaster.move': case 'disaster.freeze': case 'disaster.cancel': return { cue: 'touch', gain: 0.8, gap: 0.3, variant: k };
    case 'fire.extinguish': return { cue: 'steam', gain: 0.9, gap: 0.3, variant: '' };
    case 'fire.ignite': case 'fire.firestorm': return { cue: 'fire.ignite', gain: 0.9, gap: 0.3, variant: '' };
    case 'focus': case 'time.scale': case 'time.speed': case 'time.step': case 'time.set-hour': return null;
  }
  const dot = k.indexOf('.');
  const pre = dot < 0 ? k : k.slice(0, dot);
  const rest = dot < 0 ? '' : k.slice(dot + 1);
  switch (pre) {
    case 'terrain': return { cue: 'shape', gain: 0.8, gap: 0.3, variant: rest };
    case 'water': return { cue: rest === 'rain' ? 'sky' : 'water.pour', gain: 0.8, gap: 0.3, variant: rest };
    case 'weather': return { cue: 'sky', gain: 0.8, gap: 0.4, variant: rest };
    case 'planet': case 'star': case 'orbit': return { cue: 'cosmos', gain: 0.9, gap: 0.6, variant: rest };
    case 'world': return rest === 'crack' || rest === 'erase' ? null : { cue: 'cosmos', gain: 0.9, gap: 0.6, variant: rest };
    case 'life': return /kill|cull|extinct|curse/.test(rest) ? { cue: 'life.wither', gain: 0.8, gap: 0.3, variant: rest } : { cue: 'life.bloom', gain: 0.8, gap: 0.3, variant: rest };
    case 'agent': case 'disciple': return { cue: 'touch', gain: 0.7, gap: 0.2, variant: rest };
    case 'settlement': case 'set': case 'rival': case 'ship': case 'belief': return { cue: 'decree', gain: 0.7, gap: 0.4, variant: rest };
    case 'idea': case 'content': return { cue: 'idea', gain: 0.8, gap: 0.4, variant: rest };
    // disasters and miracles are heard from their own events; meta / time / possess are silent bookkeeping
    // (no creature: LIVING §3.5 / H6 — a stray `creature.*` command from an old save is silent); prophets, prayers,
    // sacred places and the god's settings (wrath, a sign) are heard from the events they raise
    case 'disaster': case 'miracle': case 'meta': case 'time': case 'possess': case 'hand': case 'fire': case 'creature':
    case 'prophet': case 'prayer': case 'place': case 'god': return null;
  }
  return { cue: 'decree', gain: 0.6, gap: 0.4, variant: k };
}

// ───────────────────────────── events ─────────────────────────────

function spec(cue: string, cls: CueClass, o: Partial<CueSpec> = {}): CueSpec {
  return {
    cue, cls, gain: o.gain ?? 1, size: o.size ?? 1, pri: o.pri ?? (cls === 'god' ? 9 : cls === 'world' ? 6 : 5),
    travel: o.travel ?? false, reach: o.reach ?? 400, gap: o.gap ?? 0.25, variant: o.variant ?? '', key: o.key,
  };
}

const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** the cue for a sim event (null: silent — the ambience or another event carries it) */
export function cueFor(e: SimEvent): CueSpec | null {
  const d = e.data ?? {};
  switch (e.t) {
    // ── the god's hand and miracles ──
    case 'thrown': return spec('hand.whoosh', 'god', { size: num(e.a, 20), gap: 0.05 });
    case 'lost': return spec('lost', 'god', { gap: 0.3 });
    case 'miracle': {
      const k = str(e.text) || str(d.kind);
      const known = (MIRACLE_KINDS as readonly string[]).includes(k);
      return spec(known ? `miracle.${k}` : 'miracle.cast', 'god', { size: num(e.a, 60), gain: 1, gap: 0.15, variant: k, pri: 9 });
    }
    case 'fireball': return spec('fireball', 'world', { size: num(e.a, 40), reach: 2500, travel: true, gap: 0.1, pri: 8 });
    case 'shield': return spec('shield', 'god', { size: num(e.a, 60), gap: 0.3 });
    case 'gift': return spec(str(e.text) === 'accepted' ? 'gift' : 'gift.refused', 'god', { gap: 0.4 });
    case 'rewind': return spec('rewind', 'god', { gap: 0.5 });
    case 'command': {
      const c = commandCue(str(d.k));
      return c ? spec(c.cue, 'god', { gain: c.gain, gap: c.gap, variant: c.variant, pri: 7 }) : null;
    }

    // ── physical ──
    case 'impact': {
      if (d.shielded) return spec('shield.hit', 'world', { size: num(e.a, 60), reach: 3000, travel: true, pri: 9, gap: 0.05 });
      const R = num(e.a, 20);
      return spec('impact', 'world', { size: R, gain: 1.1, reach: 300 + R * 14, travel: true, pri: 9, gap: 0.04, variant: str(d.kind) });
    }
    case 'lightning': return spec('thunder', 'world', { size: num(e.a, 1), reach: 2200, travel: true, gap: 0.35, pri: 6 });
    case 'quake': return spec('quake', 'world', { size: num(e.a, 6), reach: num(e.b, 400) * 3 + 900, pri: 8, gap: 0.8 });
    case 'eruption': return spec('eruption', 'world', { size: num(e.a, 1), reach: 3000, travel: true, pri: 8, gap: 0.6 });
    case 'landslide': return spec('landslide', 'world', { size: num(e.a, 1), reach: 700, travel: true, gap: 0.8 });
    case 'steam': return spec('steam', 'world', { size: num(e.a, 1), reach: 250, gap: 1.2, pri: 3 });
    case 'splash': return spec('splash', 'world', { size: num(e.a, 10), reach: 500, gap: 0.08, pri: 7 });
    case 'landed': return spec('landed', 'world', { size: num(e.a, 10), reach: 600, gap: 0.06, pri: 7, variant: str(d.payload) });
    case 'fire.start': return spec('fire.ignite', 'world', { reach: 350, gap: 0.6, pri: 5, variant: str(d.cause) });
    case 'fire.lit': return spec('fire.kindle', 'world', { reach: 140, gap: 2, gain: 0.6, pri: 2 });
    case 'healed': return spec('healed', 'world', { reach: 160, gap: 1.5, gain: 0.6, pri: 2 });
    case 'built': return spec('built', 'world', { reach: 650, gap: 0.8, gain: 0.85, pri: 4, variant: str(d.building) });
    case 'ship.built': return spec('built', 'world', { reach: 900, gap: 0.8, pri: 5, variant: 'ship' });
    case 'trade': return spec('trade', 'world', { reach: 350, gap: 3, gain: 0.7, pri: 2 });
    case 'theft': return spec('theft', 'world', { reach: 220, gap: 4, gain: 0.7, pri: 2 });
    case 'attack': return spec('attack', 'world', { reach: 260, gap: 2, pri: 4 });
    case 'launch': return spec('launch', 'world', { reach: 6000, travel: true, pri: 9, gap: 1, gain: 1.2, variant: str(d.kind) });
    case 'ship.countdown': return spec('countdown', 'world', { reach: 900, gap: 3, pri: 6 });
    // the fight itself is heard from the people in it (emitters.ts `fight`); these are its first and its last clash, the
    // ones a god far off or far ahead in time hears
    case 'battle.begin': return spec('battle', 'news', { reach: 1400, size: num(e.a, 10), gap: 3, gain: 0.8, pri: 6 });
    case 'battle': return spec('battle', 'news', { reach: 1400, size: num(e.a, 5), gap: 3, gain: 0.8, pri: 6 });
    case 'weather.start': {
      const k = str(d.kind);
      return /storm|hurricane|blizzard|sandstorm|monsoon|thunder/.test(k) ? spec('weather.gust', 'world', { reach: 2200, gap: 3, pri: 4, variant: k }) : null;
    }
    case 'disaster': {
      const kind = str(d.kind) || str(e.text);
      return spec(`disaster.${disasterFamily(kind)}`, 'news', { size: num(e.a, 100), gain: 1.1, reach: 2500, pri: 8, gap: 0.5, variant: kind, key: `disaster:${kind}` });
    }
    case 'disaster.end': return spec('disaster.end', 'world', { reach: 2500, gap: 2, gain: 0.55, pri: 3, variant: str(d.kind) });
    // the god's rain drawing its own drought back (sim god/relationship.ts relentDroughts): a soft relief over the rain
    // act's own sound, so it sits low and waits a while before it plays again
    case 'disaster.relent': return spec('relent', 'news', { reach: 2500, gap: 6, gain: 0.5, pri: 5, variant: str(d.kind) });

    // ── news of the peoples ──
    case 'discovery': return spec('discovery', 'news', { gain: 0.75, gap: 0.6, variant: str(d.how) === 'god' ? 'taught' : str(d.how), pri: 5 });
    case 'loss': return spec('loss', 'news', { gain: 0.8, gap: 1.6 });
    case 'refusal': return spec('refusal', 'news', { gain: 0.6, gap: 2 });
    case 'birth': return spec('birth', 'news', { gain: 0.5, gap: 1.2, pri: 3 });
    case 'death': return spec('death', 'news', { gain: 0.65, gap: 2.4, pri: 4, variant: str(d.cause) });
    case 'settlement.founded': return spec('founded', 'news', { gap: 1.5 });
    case 'settlement.fallen': return spec('fallen', 'news', { gap: 2, pri: 6 });
    case 'settlement.split': return spec('split', 'news', { gap: 2 });
    // a daughter town parts from its capital (politics.ts secessionCheck): a rare, heard-everywhere news moment
    case 'secession': return spec('secession', 'news', { gap: 6, pri: 6, gain: 0.7, variant: str(d.cause) });
    // a building falls (age, fire, a quake): the sound of masonry at the town, small; quakes and fires carry their own
    case 'collapsed': return spec('landslide', 'world', { size: 0.4, reach: 300, travel: true, gap: 1.5, gain: 0.5, pri: 3, variant: 'building' });
    case 'war': return spec('war', 'news', { gap: 3, pri: 6 });
    case 'siege': return spec('siege', 'news', { gap: 4, pri: 5 });
    case 'conquest': return spec('conquest', 'news', { gap: 3, pri: 6 });
    case 'treaty': return spec('treaty', 'news', { gap: 3 });
    case 'plague': return spec('plague', 'news', { gap: 3, pri: 6 });
    case 'blight': return spec('blight', 'news', { gap: 3 });
    case 'extinction': return spec('extinction', 'news', { gap: 3 });
    case 'speciation': return spec('speciation', 'news', { gap: 3 });
    case 'age': return spec(str(e.text) === 'golden' ? 'age.golden' : 'age.dark', 'news', { gap: 4, pri: 6 });
    case 'milestone': return spec('milestone', 'news', { gap: 2, pri: 6 });
    case 'orbit.first': return spec('orbit.first', 'news', { gap: 4, pri: 8 });
    case 'contact': return spec('contact', 'news', { gap: 3, pri: 6 });
    case 'conversion': return spec('conversion', 'news', { gap: 3 });
    case 'worship': return spec('worship', 'news', { gap: 3 });
    case 'rival.act': return spec('rival', 'news', { gap: 4 });
    case 'ship.orbit': return spec('ship.orbit', 'news', { gap: 3, pri: 6 });
    case 'ship.transfer': return spec('ship.transfer', 'news', { gap: 3 });
    case 'arrival': return spec('arrival', 'news', { gap: 3, pri: 6 });
    case 'colony': case 'ship.outpost': return spec('colony', 'news', { gap: 3, pri: 6 });
    case 'ship.lost': return spec('ship.lost', 'news', { gap: 3, pri: 6 });
    case 'ship.home': return spec('ship.home', 'news', { gap: 3 });
    case 'ship.program': return spec('ship.program', 'news', { gap: 4, gain: 0.7 });
    case 'ship.refused': case 'ship.spoiled': case 'ship.recalled': case 'ship.stranded': return spec('ship.fail', 'news', { gap: 4, gain: 0.7 });
    case 'world.cracked': return spec('world.cracked', 'news', { gap: 2, pri: 10, gain: 1.2 });
    case 'world.erased': return spec('world.erased', 'news', { gap: 2, pri: 10, gain: 1.2 });
    case 'world.abandoned': return spec('world.abandoned', 'news', { gap: 4 });
    case 'chronicle': return num(e.a) >= 3 ? spec('chronicle.great', 'news', { gap: 6, gain: 0.6 }) : null;

    // ── the god and the people (LIVING §3.4, §3.7): heard at the town, softly from afar; the great moments also get
    //    an authored stinger in the music (authored.ts stingerFor) ──
    case 'prayer.raised': return spec('prayer', 'news', { gain: 0.55, gap: 6, size: num(d.urgency, 0.5), pri: 4 });
    case 'prayer.answered': return spec('prayer.answered', 'news', { gain: 0.7, gap: 3, pri: 6 });
    case 'prayer.lapsed': return spec('prayer.lapsed', 'news', { gain: 0.5, gap: 6, pri: 3 });
    case 'prophet.called': return spec('prophet.called', 'news', { gain: 0.7, gap: 4, pri: 6 });
    case 'prophet.foretold': return spec('prophet.foretold', 'news', { gain: 0.7, gap: 4, pri: 6, variant: str(d.kind) });
    case 'prophet.fulfilled': return spec('prophet.fulfilled', 'news', { gain: 0.75, gap: 4, pri: 7 });
    case 'prophet.failed': return spec('prophet.failed', 'news', { gain: 0.6, gap: 4, pri: 5 });
    case 'prophet.died': return spec('prophet.died', 'news', { gain: 0.65, gap: 4, pri: 5 });
    case 'prophet.persecuted': return spec('prophet.persecuted', 'news', { gain: 0.6, gap: 6, pri: 5 });
    case 'prophet.abandoned': return spec('prophet.abandoned', 'news', { gain: 0.55, gap: 4, pri: 4 });
    case 'omen': {
      const reading = str(d.reading) === 'feared' ? 'feared' : 'trusted';
      return spec('omen', 'news', { gain: 0.65, gap: 3, pri: 6, variant: reading, key: `omen:${reading}` });
    }
    case 'sacred.place': return spec('sacred.place', 'news', { gain: 0.7, gap: 4, pri: 6, variant: str(d.kind) });
    case 'sacred.animal': return spec('sacred.animal', 'news', { gain: 0.6, gap: 6, pri: 5, variant: str(d.animal) });
    case 'warning': {
      const kind = str(d.kind);
      return spec('warning', 'news', { gain: 0.8, gap: 3, pri: 7, reach: 2500, variant: kind, key: `warning:${kind}` });
    }
    // something waits for the god's word
    case 'moment.open': return spec('moment.open', 'news', { gain: 0.6, gap: 8, pri: 7 });
    // the god's standing among all peoples (POWERS-GROWTH §6)
    case 'reach.rose': return spec('reach.rose', 'ui', { gain: 0.7, gap: 6, pri: 8 });
    case 'reach.fell': return spec('reach.fell', 'ui', { gain: 0.65, gap: 6, pri: 8 });
    case 'evacuate': return spec('evacuate', 'news', { gain: 0.65, gap: 5, pri: 6 });
    case 'shelter': return spec('shelter', 'news', { gain: 0.55, gap: 6, pri: 4 });
  }
  const arc = ARC_CUES[e.t];
  return arc ? arc(e) : null;
}

/**
 * Sim events that are silent on purpose, each with the reason. A new sim event must be mapped in `cueFor` or
 * `ARC_CUES`, or listed here: tests/audio-events.test.ts fails on any sim event that is none of the three.
 */
export const SILENT_EVENTS: Record<string, string> = {
  aid: 'a town sends days of work to another: the chronicle line carries it, and it is frequent',
  'reach.falling': 'a warning that the Following is thinning: a HUD line only, never a sound',
  'reach.unbound': 'the player switched the bounds off in settings: a settings change, not a world event',
  'worship.spent': 'every paid cast: the power itself is the sound, a second cue would double it',
  'moment.closed': 'a moment passes without an answer: nothing happened that could be heard',
  'moment.answered': 'the answer is an act of the god or of the people, and that act is the sound',
  'content.plant': 'a modded plant placed: the world is the sound, nothing happened to a people',
  'fire.out': 'the last flame went out: the ambience fire bed fades on its own and a hiss would double the steam cue',
  harvest: 'every field, every day: far too frequent for a cue',
  hunt: 'frequent and small: the animals and the ambience carry it',
  'livestock.killed': 'small and frequent; a death cue exists for people, not for herds',
  'material.first': 'a first find of a material: the discovery cue and the chronicle carry it',
  'ore.seeded': 'bookkeeping at world start',
  tame: 'frequent and small',
  'warning.end': 'the river warning lapsing: the warning cue already sounded; a second sound would read as a new alarm',
  'weather.end': 'weather fading: the wind and rain beds already follow the sky',
};

/** ARC §6.3 age kinds heard as dark (§5.5); the rest are golden */
const DARK_AGES = /flood|fire|ruin|fall|brokenvow|dread|defiance|silence|dark/;

/**
 * ARC §6.3: every arc event, with its cue or an explicit `null` (silent: frequent, or another event carries the sound).
 * New SFX cues only: none of these is an authored stinger (authored.ts stingerFor never names them).
 */
export const ARC_CUES: Record<string, ((e: SimEvent) => CueSpec | null) | null> = {
  heart: (e) => {
    const to = str((e.data ?? {}).to);
    return to === 'defiant' ? spec('crowd.jeer', 'news', { gain: 0.45, gap: 6, variant: to })
      : to === 'devoted' ? spec('crowd.hymn', 'news', { gain: 0.4, gap: 6, variant: to })
      : null; // the other kinds are frequent and silent
  },
  'heart.proud': null,
  'tower.begun': () => spec('toil.drums', 'news', { gain: 0.5, gap: 30, pri: 6 }),
  'tower.tier': () => spec('toil.chant', 'news', { gain: 0.4, gap: 30 }),
  'tower.omen': null, // the omen event's own cue plays
  'tower.choice': () => spec('ui.great', 'news', { gain: 0.7, gap: 10, pri: 8 }),
  'tower.warned': null, // the prophet's existing cues play
  'tower.heeded': null,
  // they laugh at the prophet, and the work goes on
  'tower.refused': () => spec('crowd.jeer', 'news', { gain: 0.35, gap: 20, variant: 'refused' }),
  'tower.confused': () => spec('babel.babble', 'god', { gain: 0.8, gap: 10, pri: 9 }),
  // the people lose the tower (the work is ruined or the towns scatter): a low toll, once in a long while
  'tower.lost': () => spec('tower.lost', 'news', { gain: 0.6, gap: 20, pri: 7 }),
  'tower.struck': () => spec('masonry.collapse', 'world', { gain: 0.9, gap: 4, reach: 2500, travel: true, pri: 8 }),
  'tower.finished': () => spec('crowd.cheer', 'news', { gain: 0.6, gap: 10, pri: 6 }),
  'tower.abandoned': () => spec('tower.lost', 'news', { gain: 0.35, gap: 20, pri: 5, variant: 'abandoned' }),
  'tower.rebuilt': () => spec('toil.drums', 'news', { gain: 0.45, gap: 30 }),
  // §3.4: the crowd shouts (variant = kind); a raised idol is a knock of stone instead; a burning shrine also gets the
  // existing fire cue through the fire event
  defy: (e) => {
    const k = str((e.data ?? {}).kind);
    return k === 'idol' ? spec('stone.knock', 'news', { gain: 0.35, gap: 20, variant: k })
      : spec('crowd.shout', 'news', { gain: 0.5, gap: 8, variant: k });
  },
  'defy.answered': null,
  // a vow is asked of the god: two notes, left open (the bow answers them)
  'covenant.offered': () => spec('moment.open', 'news', { gain: 0.6, gap: 10, pri: 8, variant: 'covenant' }),
  'covenant.bow': () => spec('covenant.chime', 'god', { gain: 0.7, gap: 10, pri: 8 }),
  'covenant.made': null, // the bow carries it
  'covenant.kept': () => spec('ui.great', 'news', { gain: 0.6, gap: 10, pri: 7 }),
  'covenant.refused': () => spec('ui.deny', 'ui', { gain: 0.6, gap: 1 }),
  'covenant.broken': () => spec('covenant.chime.broken', 'news', { gain: 0.7, gap: 10, pri: 8 }),
  'chronicle.age': (e) => {
    const k = str((e.data ?? {}).kind);
    return spec(DARK_AGES.test(k) ? 'age.dark' : 'age.golden', 'news', { gain: 0.7, gap: 30, variant: k, key: 'chronicle.age' });
  },
  'legend.retold': null,
};

// ───────────────────────────── throttling ─────────────────────────────

/** global caps per class, cues per second (one cue coalesces many events) */
const CLASS_RATE: Record<CueClass, number> = { god: 20, world: 12, news: 5, ui: 20 };

/** a cue this many times louder than the one that closed its gate goes through */
const LOUDER = 2.5;

/**
 * Per-cue minimum gaps and per-class rate caps in real time. `admit` returns how many events this play stands for
 * (the ones coalesced since the last play, including this one), or 0 when it must stay silent.
 */
export class CueGate {
  private last = new Map<string, number>();
  private pending = new Map<string, number>();
  /** how loud the last play of a cue was at the listener */
  private loud = new Map<string, number>();
  private window = new Map<CueClass, number[]>();

  /**
   * `level` is how loud the cue would be where the listener stands (the engine places a cue before it asks): one that
   * is much louder than the last does not wait for it, so a strike overhead is never swallowed by one on the horizon.
   */
  admit(s: CueSpec, now: number, level = 1): number {
    const key = s.key ?? s.cue;
    const prev = this.last.get(key) ?? -Infinity;
    const n = (this.pending.get(key) ?? 0) + 1;
    if (now - prev < s.gap && level < LOUDER * (this.loud.get(key) ?? 0)) { this.pending.set(key, n); return 0; }
    const w = this.window.get(s.cls) ?? [];
    while (w.length && now - w[0] > 1) w.shift();
    if (w.length >= CLASS_RATE[s.cls]) { this.pending.set(key, n); this.window.set(s.cls, w); return 0; }
    w.push(now);
    this.window.set(s.cls, w);
    this.last.set(key, now);
    this.loud.set(key, level);
    this.pending.set(key, 0);
    return n;
  }

  reset(): void { this.last.clear(); this.loud.clear(); this.pending.clear(); this.window.clear(); }
}
