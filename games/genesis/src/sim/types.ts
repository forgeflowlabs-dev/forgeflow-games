// GENESIS — shared protocol types between the sim core (worker / Node) and the client (main thread).
//
// This file is the seam of CONTRACT.md §6 and §14. The sim never imports three.js or the DOM; the client never reaches
// into sim internals — it only sees Snapshots, SimEvents and CommandResults, and only sends Commands.
//
// Changes here are ADDITIVE by default (new optional fields, new FieldName members, new command kinds). A breaking
// change must update every consumer in the same change.

// ───────────────────────────────── time ─────────────────────────────────

/** 1 tick = 1 game minute. */
export const TICKS_PER_HOUR = 60;
/**
 * At 1x the sim advances this many ticks per real second (LIVING.md §1.1: 1 — a game hour lasts a real minute, a day
 * 24 real minutes, a 12-day year 4.8 real hours; until the living-world program it was 10, a day in 144 s).
 */
export const TICKS_PER_SECOND_1X = 1;
/**
 * Speed presets offered by the UI (multipliers of TICKS_PER_SECOND_1X, i.e. ticks per real second). 0 = paused.
 * 1x–300x run the plain sim (time-lapse level 0), 1000x the time-lapse (level 1, the old 100x code path), 3000x the
 * deep time-lapse (level 2, the old 1000x path): perf/lapse.ts levelOfTps. The HUD shows `Snapshot.achievedSpeed`.
 */
export const SPEED_PRESETS = [0, 1, 2, 3, 5, 10, 30, 100, 300, 1000, 3000] as const;

// ───────────────────────────────── refs ─────────────────────────────────

export type EntityKind =
  | 'agent' | 'animal' | 'building' | 'tree' | 'rock' | 'item' | 'creature' | 'settlement'
  | 'disaster' | 'weather' | 'ship' | 'planet' | 'moon' | 'star' | 'avatar' | 'cell';

/** A reference to anything the hand, the inspector or a command can point at. `planet` is the planet id. */
export interface EntityRef {
  kind: EntityKind;
  id: number;
  planet?: number;
}

/** A point on a planet: unit vector in the planet BODY frame (+Y north). */
export type UnitVec = [number, number, number];

// ─────────────────────────────── commands ───────────────────────────────

/**
 * Every player intervention is a Command (CONTRACT.md §11). `k` is the command kind, e.g. 'terrain.raise',
 * 'water.add', 'weather.paint', 'disaster.spawn', 'hand.grab', 'idea.teach', 'planet.set', 'freeform'.
 * Remaining keys are kind-specific parameters. Commands are applied at the next tick boundary, in arrival order, and
 * recorded in the command log (rewind / replay / determinism).
 */
export interface Command {
  k: string;
  [param: string]: unknown;
}

export interface CommandResult {
  ok: boolean;
  /** human-readable outcome, shown as a toast ("Rain begins over the Aru coast.") */
  msg?: string;
  /** it was carried out and changed nothing (nobody sick, no fire): it costs nothing, and no one thinks more or less of the god */
  idle?: true;
  /** for freeform: the commands it resolved to (shown in the "do this" preview) */
  resolved?: Command[];
  /** ids created (disasters, entities, worlds) so the UI can select / follow them */
  created?: EntityRef[];
  /** tick at which it was applied */
  tick?: number;
  /**
   * additive (SIM phase 3): a time act the host should honour — `speed` (the worker's pace), `step` (ticks stepped),
   * `rewind` / `edit` (the tick history was rewound / rewritten to). The sim has already done its part.
   */
  control?: Record<string, number>;
  /**
   * additive (SIM phase 4, worker 'mod'): the pack was not added to the running world (it changes what the world
   * already has) but is kept for the next world made — `ok` is false, the UI says "queued for the next world"
   */
  deferred?: boolean;
  /** additive (ARC §4.4): a harmful cast refused because it would break the god's covenant (resend with covenant 'break') */
  refusal?: { kind: 'covenant'; covenant: number; vow: Vow };
  /** additive (stage 1): the freeform preview in a bound world — per act of `resolved`, its price or why it is refused (null: not a power) */
  gate?: (ActGate | null)[];
  /** additive (stage 1): words that ask to be shown something ("show me the village"): what the camera should go to */
  look?: EntityRef;
  /** additive (stage 1, round 3): words that can hurt say what they would do and wait; the same words sent with this sentence as `sure` are carried out */
  ask?: string;
}

/** what one act of a sentence would cost now (the same fields as a power's row in query 'powers'), or why it is refused */
export interface ActGate {
  id: string; name: string; priceNow: number; basePrice?: number; locked: boolean; affordable: boolean; reason: string | null;
  beyond?: boolean; clay?: boolean; freeDeed?: boolean; cooldownText?: string | null; readyIn?: number;
  /** it would find nothing to act on, and so cost nothing (god/powers.ts nothingToActOn) */
  nothing?: boolean;
}

// ─────────────────────────────── events ─────────────────────────────────

/**
 * Something that happened inside a tick that the client should present (FX, sound, toast, chronicle).
 * `t` examples: 'impact', 'lightning', 'quake', 'eruption', 'birth', 'death', 'discovery', 'refusal', 'built',
 * 'collapsed', 'fire.start', 'launch', 'arrival', 'contact', 'chronicle', 'miracle', 'settlement.founded',
 * 'settlement.fallen', 'war', 'treaty', 'extinction', 'speciation', 'plague', 'gift', 'thrown', 'landed', ...
 */
export interface SimEvent {
  t: string;
  tick: number;
  planet?: number;
  pos?: UnitVec;
  /** generic magnitudes / ids, meaning per event type */
  a?: number;
  b?: number;
  ref?: EntityRef;
  text?: string;
  data?: Record<string, unknown>;
}

export interface ChronicleEntry {
  tick: number;
  planet: number;
  /** the planet's calendar year (1-based) and day of year when it happened */
  year: number;
  day: number;
  /** 'discovery' | 'disaster' | 'founding' | 'fall' | 'war' | 'treaty' | 'extinction' | 'contact' | 'orbit' | 'god' | 'golden-age' | 'dark-age' | 'diaspora' | ... */
  kind: string;
  text: string;
  /** importance 0..3 (3 = era-defining); the UI filters on it */
  weight: number;
  refs?: EntityRef[];
}

// ─────────────────────────────── fields ─────────────────────────────────

/**
 * Per-cell planet fields shipped to the client (CONTRACT.md §7). Units:
 *   heights / depths in metres; temperature °C; moisture, fertility, vegetation, fire, road, wetness, clouds 0..1.
 * `surface` = rock + soil + sand + ash + snow + ground ice, i.e. the top of solid ground above the datum
 * sphere (planet.radius). Water surface = surface + water. Lava lies ON the surface like water: lava top = surface + lava.
 * `ice`: on dry cells it is ground / glacier ice (part of surface); where water > ~0.05 m it is the thickness of
 * FLOATING ice on that water (sea / lake ice, not part of surface): draw the water surface frozen.
 * `precipType`: 0 none, 1 rain, 2 snow, 3 hail, 4 ash, 5 acid, 6 blood, 7 sand. `biome`: index into biomes.json.
 * `oreType`: 0 none, else 1 + index into ores.json. Species fields: index into plants.json, -1 none.
 */
export type FieldName =
  | 'surface' | 'rock' | 'soil' | 'sand' | 'ash' | 'snow' | 'ice' | 'lava' | 'water'
  | 'flowX' | 'flowY' | 'flowZ'           // water velocity (m/tick, body-frame tangent vector) for rivers / foam
  | 'temperature' | 'moisture' | 'humidity' | 'wetness' | 'fertility' | 'salinity'
  | 'grass' | 'shrub' | 'tree' | 'crop'   // vegetation cover 0..1
  | 'treeSpecies' | 'shrubSpecies' | 'cropSpecies' // dominant plant species index (content order), -1 none
  | 'fire' | 'burnt' | 'road' | 'biome' | 'cloud' | 'precip' | 'precipType'
  | 'ore' | 'oreType' | 'territory' | 'pollution' | 'blight' | 'radiation'
  // additive (SIM phase 1):
  | 'grassSpecies'                        // dominant grass-type species index (meadow, wild grain, reeds, moss...), -1 none
  | 'windX' | 'windY' | 'windZ'           // surface wind, m/s, body-frame tangent vector (prevailing + weather systems)
  | 'aquifer';                            // groundwater, metres of water

// ─────────────────────────────── snapshot ───────────────────────────────

export interface OrbitParams {
  /** parent body: -1 = the star, otherwise a planet id (moons) */
  parent: number;
  /** semi-major axis, metres */
  a: number;
  e: number;
  /** inclination (rad) */
  inc: number;
  /** mean anomaly at tick 0 (rad) */
  phase0: number;
  /** orbital period in ticks (= the planet's year) */
  period: number;
  /** longitude of ascending node (rad) */
  node: number;
}

export interface AtmosphereParams {
  /** surface pressure in atmospheres (0 = airless) */
  pressure: number;
  o2: number;
  co2: number;
  n2: number;
  methane: number;
  /** aerosol optical depth (dust, ash, impact winter) */
  dust: number;
  /** extra scattering tint override for "blood-red sky" etc.; null = physical */
  tint: [number, number, number] | null;
  /** acid / toxicity 0..1 */
  toxicity: number;
}

export interface PlanetParams {
  radius: number;
  gravity: number;
  /** hours per day (rotation period); 0 or Infinity is not allowed: use sunFrozen */
  dayHours: number;
  /** obliquity (rad) */
  axialTilt: number;
  /** current rotation angle (rad) at the snapshot tick — the client advances it by dayHours between snapshots */
  spin: number;
  sunFrozen: boolean;
  seasonPinned: number | null;
  seaLevel: number;
  magnetism: number;
  atmosphere: AtmosphereParams;
  orbit: OrbitParams;
  /** 0..1 global cloudiness bias; the cloud field carries the local detail */
  cloudiness: number;
  /** planet-wide weather override kind, or null */
  globalWeather: string | null;
  /** palette / material hints for exotic worlds (e.g. 'terran', 'barren', 'ice', 'desert', 'lava', 'gas') */
  kind: string;
  /** calendar */
  year: number;
  dayOfYear: number;
  yearDays: number;
  /** local solar hour at longitude 0 in the planet's OWN hours, 0..dayHours (noon = dayHours / 2: 15 on a 30 h world) */
  hourAtLon0: number;
  /**
   * additive (SIM phase-1 review): unit vector toward the star in the planet BODY frame at the snapshot tick — the sun
   * the sim heats, melts and grows plants by. It equals the geometric star direction except while a season is pinned:
   * then it keeps the real hour angle and takes the pinned season's declination (clients light with the same rule).
   */
  sunDir?: [number, number, number];
  /**
   * additive (phase-2 integration): rotation rate in rad per tick at the snapshot tick. `dayHours` is the SOLAR day, so
   * the planet turns a little faster than 2π / (dayHours · 60) — by the star's drift in longitude along the orbit.
   * Clients extrapolate `spin` with this rate (absent: one turn per dayHours, as older sims did).
   */
  spinRate?: number;
  /**
   * additive (SIM phase 4): a ring of rubble around the world (a cracked world, world.crack): inner and outer radius
   * from the centre in metres, density 0..1 (absent: no ring)
   */
  ring?: { inner: number; outer: number; density: number };
}

/** Structure-of-arrays block of moving things (agents, animals). Positions are unit vectors on the planet. */
export interface MoverBlock {
  count: number;
  id: Uint32Array;
  /** content index of species (agents: species list; animals: animal list) */
  species: Uint16Array;
  /** 3 per entity: unit vector at snapshot tick */
  pos: Float32Array;
  /** 3 per entity: unit-vector delta per tick (for extrapolation) */
  vel: Float32Array;
  /** metres above the ground (flyers, thrown, swimmers < 0) */
  alt: Float32Array;
  /** heading (rad) in the local east/north tangent frame, 0 = north, + toward east */
  heading: Float32Array;
  /** animation state id (AnimState) */
  anim: Uint8Array;
  /** 0..1 animation phase seed / progress */
  phase: Float32Array;
  /** per-entity flags (AgentFlag / AnimalFlag) */
  flags: Uint16Array;
  /** item id carried / held tool (-1 none) */
  carry: Int16Array;
  /** settlement / herd / group id (-1 none) */
  group: Int32Array;
  /** body scale (age, caste, size trait) */
  scale: Float32Array;
  /** packed RGB tint (clothing / fur / caste colour) */
  tint: Uint32Array;
  /**
   * additive (LIVING.md §6.5): more per-agent flags (AgentFlag2 — the 16-bit `flags` are full); agents only, absent on
   * animal blocks and from older sims
   */
  flags2?: Uint8Array;
  /** additive (ARC §1.3, §6.2): HeartSign per agent, `count` long; agents only */
  heart?: Uint8Array;
}

/** animation states shared by agents, animals and creatures */
export const AnimState = {
  idle: 0, walk: 1, run: 2, work: 3, carry: 4, pray: 5, sleep: 6, flee: 7, fight: 8, dance: 9, swim: 10,
  dead: 11, held: 12, thrown: 13, eat: 14, build: 15, chop: 16, dig: 17, fish: 18, teach: 19, sit: 20, cheer: 21,
  graze: 22, fly: 23, mourn: 24, sail: 25,
  // additive (LIVING LAND, LIVING.md §6.3): a child at play, a hunter stalking or closing on game, a herder with the
  // flock, a hunter carrying a carcass home
  play: 26, hunt: 27, herd: 28, carryGame: 29,
  // additive (LIVING RELATIONSHIP): hunched against a storm in shelter, or hurrying to it (people/shelter.ts)
  shelter: 30,
  // additive (ARC §6.2): the people's signs toward the sky (31-36 are RANIM, render/life/crowds.ts)
  lookUp: 40, fist: 41, hurl: 42, curse: 43,
  // additive (stage 1, lane life; 44 and 45 are render-only): carrying the dead in the arms, and the common jobs told apart
  bear: 46, forage: 47, farm: 48, mine: 49, cook: 50, heal: 51, trade: 52, tend: 53,
  // the dead in the bearer's arms or beside the grave: on the back, the hands together
  laid: 54,
} as const;

/** ARC §1.3: the per-agent sign (MoverBlock.heart) */
export const HeartSign = { none: 0, pray: 1, fist: 2, fear: 3, celebrate: 4, hurl: 5 } as const;
export type HeartSignId = (typeof HeartSign)[keyof typeof HeartSign];
export type HeartKind = 'devoted' | 'fearful' | 'restless' | 'defiant' | 'quiet';
export type DefyKind = 'curse' | 'hurl' | 'burn' | 'idol';
export type Vow = 'no-flood' | 'spare-the-many' | 'gentle' | 'warn-first';
export type TowerStatus = 'rising' | 'finished' | 'scattered' | 'struck' | 'abandoned';

/** ARC §6.2: a tower in the snapshot */
export interface TowerView { id: number; pos: [number, number, number]; cell: number; name: string; host: number; league: number[];
  height: number; goal: number; tiers: number; material: 'mudbrick' | 'brick' | 'stone'; style: number;
  status: TowerStatus; builders: number; begun: number; ended: number; answer: 'none' | 'confuse' | 'strike' | 'warn' | 'let';
  choiceOpen: boolean; canAnswer: ('confuse' | 'strike' | 'warn' | 'let')[]; warnBlocked?: string }
export type AnimStateId = (typeof AnimState)[keyof typeof AnimState];

export const AgentFlag = {
  child: 1, elder: 2, female: 4, leader: 8, disciple: 16, possessed: 32, sick: 64, armed: 128,
  sleepingIndoors: 256, onFire: 512, priest: 1024, master: 2048, trader: 4096, soldier: 8192, sees_god: 16384,
  // additive (SIM phase 2b): afloat in a boat — `carry` holds the boat item (raft / boat / sailship), anim is `sail`
  boat: 32768,
} as const;

/**
 * additive (LIVING.md §6.5): MoverBlock.flags2 bits of agents. LAND sets festive (at a festival or wedding), camp (asleep
 * at a camp or out on a trip), hunter (a hunter, or out with a hunting party), herder; RELATIONSHIP the others.
 */
export const AgentFlag2 = { prophet: 1, sheltering: 2, pilgrim: 4, festive: 8, camp: 16, hunter: 32, herder: 64, called: 128 } as const;

/** additive (SIM phase 2): flags of animal movers (PlanetSnap.animals.flags) */
export const AnimalFlag = { domestic: 1, predator: 2, swarm: 4, fish: 8, flying: 16, fleeing: 32, penned: 64, young: 128 } as const;

export interface BuildingBlock {
  count: number;
  id: Uint32Array;
  /** content index into buildings */
  type: Uint16Array;
  /** content index into materials ('thatch','hide','wood','mudbrick','stone','brick','timber','concrete','steel','glass', ...) */
  material: Uint8Array;
  /** culture style variant 0..7 (alignment and language drive it) */
  style: Uint8Array;
  pos: Float32Array;
  /** yaw around the local up (rad) */
  rot: Float32Array;
  /** footprint scale */
  scale: Float32Array;
  /** 0..1 construction progress (1 = complete) */
  progress: Float32Array;
  /** BuildingFlag bits */
  flags: Uint16Array;
  /** night light level 0..1 and light kind (0 none,1 hearth,2 oil,3 gas,4 electric) packed: kind*256 + level*255 */
  light: Uint16Array;
  settlement: Int32Array;
  /** 0..1 damage */
  damage: Float32Array;
}

export const BuildingFlag = { burning: 1, ruined: 2, abandoned: 4, sacred: 8, walled: 16, occupied: 32, working: 64, lit: 128, /** a wall piece that is the ring's gate (people/townwall.ts) */ gate: 256 } as const;

/** a town's open place and ways, as they are worn (people/townview.ts); `key` changes with them */
export interface TownView {
  key: number;
  at: UnitVec;
  /** radius (m) of the open place and how trodden it is, 0..1 */
  open: number;
  use: number;
  /** the ways' lines (unit vectors, three numbers a point), how trodden, and 1 for a side lane */
  ways: { pts: number[]; use: number; lane: number }[];
  /** worn lines from doors to the ways: two unit vectors each */
  doors: number[];
}

export interface SettlementView {
  id: number;
  name: string;
  species: number;
  pos: UnitVec;
  population: number;
  /** individuals simulated as agents vs aggregated cohort members */
  agents: number;
  cohort: number;
  /** -1 cruel .. +1 benevolent culture alignment (from awe vs fear) */
  alignment: number;
  /** belief in the player god 0..1 and the dominant god id (-1 none, 0 player, >0 rivals) */
  belief: number;
  god: number;
  /** era label derived from knowledge ('stone', 'fire', 'clay', 'bronze', 'iron', 'classical', 'medieval', 'gunpowder', 'steam', 'electric', 'space') */
  era: string;
  /** banner colour (packed RGB) */
  color: number;
  /** polity id (settlements can share a polity), -1 none */
  polity: number;
  /** language id (drifts on split) */
  language: number;
  /** 0..1 light emitted at night (hearths -> lamps -> electric) */
  nightLight: number;
  knowledgeCount: number;
  flags: number;
  // ── additive (SIM phase 2b: societies) ──
  /**
   * culture style variant 0..7 for new buildings (buildinggen): bit 2 (4) = fearful (walls, dark stone, spikes),
   * bits 0-1 = the language's own variant. Benevolent cultures (alignment > 0.25) build warm, open, colourful.
   */
  style?: number;
  /** the town's open place and ways (stage 1 TOWN); absent: a band, or a town whose plan is not drawn yet */
  town?: TownView;
  /**
   * emergent culture music hint (CONTRACT §17): mode 0 ionian 1 dorian 2 phrygian 3 lydian 4 mixolydian 5 aeolian
   * 6 locrian (benevolent -> lydian / ionian, fearful -> phrygian / locrian), tempo in bpm, instrument set by era
   * (0 drums + flutes, 1 lyres + strings, 2 brass + organ, 3 synth)
   */
  music?: { mode: number; tempo: number; instruments: number };
  /** polity name ("the realm of Aru") */
  polityName?: string;
  /** settlement ids this one is at war with / trades with (overlay lines) */
  war?: number[];
  trade?: number[];
  /** under siege by a war band */
  besieged?: boolean;
  /** 'golden' | 'dark' | '' */
  age?: string;
  /** the god most of them believe in (-1 none) and the share who believe in none */
  disbelief?: number;
  /** names of its parties ("hawks", "devout", ...) with shares */
  factions?: { kind: string; share: number }[];
  /**
   * additive (LIVING LAND, LIVING.md §6.5): how it lives off the land this game year — the share of the food it brought
   * in by source (0..1 each, summing to 1 once anything came in), the head of livestock it keeps, and the share of its
   * people under 15 (the settlement card; the full year-by-year books are query 'ledger')
   */
  livelihood?: { food: Record<'forage' | 'hunt' | 'fish' | 'farm' | 'herd', number>; herds: number; under15: number };
  // ── additive (LIVING RELATIONSHIP, LIVING.md §3, §6.5) ──
  /** how its people hold the player god: member means of faith, fear, trust and loyalty, 0..1 each */
  regard?: { faith: number; fear: number; trust: number; loyalty: number };
  /** its open prayers (prayer.answer { settlement, prayer: id } answers one): kind, since / until (ticks), urgency 0..1 */
  prayers?: { id: number; kind: string; since: number; until: number; urgency: number }[];
  /** its prophet (agent id, name, credibility 0..1) */
  prophet?: { agent: number; name: string; credibility: number };
  /** sacred places it keeps, and the animal it reveres (an animal id) */
  sacred?: { places: number; animal?: string };
  // ── additive (LIVING HISTORY, LIVING.md §5.1, §5.2, §6.5; hook H11) ──
  /** what its people can do, as an age: 'stone age', 'fire-keepers', 'first farmers', 'potters', 'copper age', 'bronze age',
   * 'iron age', 'classical age', 'middle ages', 'age of gunpowder', 'age of steam', 'electric age', 'space age' (`era`
   * stays the era index's name) */
  eraLabel?: string;
  /** a daughter town's grievance against its capital, 0..1 (secession above 0.6; absent for a capital or a town alone) */
  grievance?: number;
  // ── additive (ARC §6.2) ──
  heart?: { kind: HeartKind; proud: boolean; devoted: number; fearful: number; restless: number; defiant: number;
            pride: number; defiance: number; dusk: number; duskYearAgo: number; caption: string; line: string;
            theyCall?: string; remember: string[]; answered: string };
  /** latest defiant act, <= 2 days old */
  defiant?: { kind: DefyKind; tick: number };
  covenant?: { id: number; vow: Vow; status: 'kept' | 'broken'; year: number };
  /** POWERS-GROWTH (bound worlds, towns with believers): this town's part in the god's reach */
  reach?: import('./god/reach.ts').TownReach;
}

/** SettlementView.flags bits */
export const SettlementFlag = { band: 1, fallen: 2, atWar: 4, besieged: 8, port: 16, market: 32, golden: 64, dark: 128, tributary: 256 } as const;

/** @deprecated LIVING.md §3.5: the creature is gone; `Snapshot.creatures` is never sent (kept until the client drops it) */
export interface CreatureView {
  id: number;
  planet: number;
  name: string;
  body: string;
  pos: UnitVec;
  heading: number;
  /** metres tall */
  height: number;
  /** -1 evil .. +1 good: drives the body morph */
  alignment: number;
  anim: AnimStateId;
  phase: number;
  /** what it is doing ("eating a sheep", "watering the fields of Aru") */
  activity: string;
  leash: number;
  held: EntityRef | null;
  hunger: number;
  energy: number;
  /** body morph parameters 0..1 (fat, strong, spiky, glow) */
  morph: [number, number, number, number];
}

export interface DisasterView {
  id: number;
  kind: string;
  planet: number;
  pos: UnitVec;
  /** metres */
  radius: number;
  intensity: number;
  /** 0..1 progress through its life; -1 = ongoing */
  progress: number;
  frozen: boolean;
  /** kind-specific render params (e.g. meteor altitude & direction, tornado height, plume height) */
  params: Record<string, number>;
}

export interface WeatherView {
  id: number;
  kind: string;
  planet: number;
  pos: UnitVec;
  radius: number;
  intensity: number;
  pinned: boolean;
  /** body-frame velocity, unit-vector delta per tick */
  vel: UnitVec;
}

export interface ShipView {
  id: number;
  /** ship kind id (ships.json): 'airship', 'orbiter', 'rocket', 'generation-ship', 'gate' (+ 'raft','boat','sailship') */
  kind: string;
  owner: number; // settlement id (on the ship's home world)
  species: number;
  /**
   * 'pad' | 'ascent' | 'orbit' | 'transfer' | 'descent' | 'landed' | 'sailing' | 'lost'; additive (SIM phase 4):
   * 'building' (its hull being made at the pad: progress = the work done), 'fuelling' (progress = loading),
   * 'boarding' (the crew walking to the pad), 'stranded' (drifting between the worlds: its world was erased)
   */
  phase: string;
  /** planet the ship is on / around (-1 = interplanetary) */
  planet: number;
  /** if on/near a planet: body-frame unit vector + altitude; if interplanetary: system-frame metres */
  pos: [number, number, number];
  alt: number;
  /** system-frame position (metres) always provided, for the system view */
  sysPos: [number, number, number];
  heading: number;
  crew: number;
  from: number;
  to: number;
  progress: number;
  /**
   * additive (render lane, phase 4b): the builders' era ('steam', 'electric', 'space', ...) — the look of the hull
   * (riveted and finned, white multi-stage, stainless). Absent: the renderer reads the owner settlement's era.
   */
  era?: string;
}

/**
 * something in flight (CONTRACT §11.4): a thrown rock, tree, item, animal, building or the creature. (A thrown PERSON
 * is drawn from the agent block, which carries their flight position and the `thrown` animation.)
 */
export interface ProjectileView {
  id: number;
  planet: number;
  /** 'rock' | 'tree' | 'item' | 'animal' | 'building' | 'agent' (never 'creature': LIVING §3.5) */
  kind: string;
  /** what it is: item / plant / animal species content index, building type, agent id; rock: kg */
  what: number;
  /** content id of the item / plant / animal / building type ('' for rock, creature, agent) */
  content: string;
  pos: UnitVec;
  /** metres above the ground under it */
  alt: number;
  /** m/s, body frame */
  vel: [number, number, number];
}

export interface HandView {
  planet: number;
  pos: UnitVec;
  alt: number;
  held: EntityRef | null;
  /** 'open' | 'grab' | 'point' | 'slap' | 'stroke' | 'cast' */
  pose: string;
  /** the same value as `regard` (LIVING §3.6) until the client reads `regard` */
  alignment: number;
  /**
   * additive (LIVING RELATIONSHIP): how the people see the god, −1 feared … +1 trusted (trust − fear of the believers,
   * god/regard.ts): the Touch's look follows it (storm-dark when feared, warm light when trusted)
   */
  regard?: number;
}

export interface PlanetSnap {
  id: number;
  name: string;
  /** grid frequency (IcoGrid n); the client builds the same grid */
  gridN: number;
  seed: number;
  params: PlanetParams;
  alive: boolean;
  /** field versions; a field array is present only when it changed since the last snapshot sent to this client */
  fieldVersion: number;
  fields?: Partial<Record<FieldName, Float32Array>>;
  agents?: MoverBlock;
  animals?: MoverBlock;
  buildings?: BuildingBlock;
  settlements?: SettlementView[];
  weather?: WeatherView[];
  disasters?: DisasterView[];
  /** additive (god layer): things the hand threw (or a storm lifted) that are in the air now */
  projectiles?: ProjectileView[];
  /** population totals by species index */
  population?: number[];
  /** additive (stage 1, people/snapshot.ts graveBlock): the graves, 7 numbers each; absent: none */
  graves?: Float32Array;
  /**
   * additive (SIM perf pass): the ground's per-cell curvature data (src/sim/grid/surface.ts surfaceGradients: 4 floats
   * per cell, gx gy gz gw), sent alongside `fields.surface` when the client asked for it (worker init option
   * `grad: true`), so the main thread need not refit it on every surface update.
   */
  grad?: Float32Array;
  // ── additive (ARC §6.2) ──
  towers?: TowerView[];
  covenant?: { id: number; vow: Vow; status: 'kept' | 'broken'; years: number; towns: number[] } | null;
  covenantOffer?: { id: number; name: string; dead: number; towns: number[]; household?: string; until: number } | null;
  age?: { id: number; name: string; kind: string; since: number } | null;
  epithet?: string;
  /** stage 1 (god/moments.ts): the choice the people have put to the god (null: none open) */
  moment?: MomentView | null;
}

/** a choice put to the god, in words (god/moments.ts momentView; the decision card draws it) */
export interface MomentView {
  id: number; kind: string; settlement: number; title: string; pill: string; meta: string; why: string;
  since: number; until: number; pos: [number, number, number];
  options: { id: string; label: string; says: string }[];
}

export interface StarView {
  name: string;
  /** spectral class: 'O','B','A','F','G','K','M','white-dwarf','neutron','black-hole','binary' */
  kind: string;
  /** relative to the sun = 1 */
  luminosity: number;
  temperature: number;
  radius: number;
  color: [number, number, number];
  /** 0..1 flare activity (solar flare disaster) */
  activity: number;
}

export interface Snapshot {
  /** game tick (integer part = completed ticks; may carry a fraction for interpolation) */
  tick: number;
  /** current speed multiplier (0 = paused) and the measured achieved multiplier — both in presets (= ticks per second) */
  speed: number;
  achievedSpeed: number;
  /**
   * additive (LIVING PACE): the logged time-lapse level the sim runs at (perf/lapse.ts) — 0 the plain sim (1x–300x),
   * 1 time-lapse (1000x), 2 deep time-lapse (3000x): the HUD's "time-lapse" badge
   */
  lapseLevel?: 0 | 1 | 2;
  star: StarView;
  planets: PlanetSnap[];
  ships: ShipView[];
  /** @deprecated LIVING.md §3.5: the creature is gone — always absent */
  creatures?: CreatureView[];
  hand: HandView | null;
  events: SimEvent[];
  chronicle: ChronicleEntry[];
  /** names of loaded content packs */
  content: string[];
  /** sim timing for the perf HUD (ms per tick, avg) */
  msPerTick: number;
  /** restraint mode (attention / worship costs) */
  restraint: boolean;
  /** god stats: worship pool per god (0 = player) */
  worship: number[];
  /** POWERS-GROWTH (god/reach.ts): the god's standing, the Following, the trust and fear bars, the pool and its cap;
   *  present only in a bound world */
  reach?: import('./god/reach.ts').ReachView;
  /** additive (LIVING RELATIONSHIP): how the people of every world see the player god, −1 feared … +1 trusted */
  regard?: number;
  /** additive (LIVING RELATIONSHIP): the wrath law, 0 gentle … 0.3 survivable (default) … 1 total destruction */
  wrath?: number;
}

// ─────────────────────────────── worker protocol ───────────────────────────────

/** main -> worker */
export type ToWorker =
  | { type: 'init'; scenario: string; seed: number; options?: Record<string, unknown> }
  | { type: 'cmd'; id: number; cmd: Command }
  | { type: 'parse'; id: number; text: string }
  | { type: 'speed'; speed: number }
  | { type: 'step'; id: number; ticks: number }
  | { type: 'snapshot'; full?: boolean }
  | { type: 'save'; id: number }
  | { type: 'load'; id: number; data: ArrayBuffer }
  | { type: 'rewind'; id: number; tick: number }
  | { type: 'query'; id: number; q: string; args?: Record<string, unknown> }
  | { type: 'mod'; id: number; pack: unknown };

/** worker -> main */
/** building the world: how far it is (the boot bar; client/simclient.ts reads it apart from FromWorker's replies) */
export type WorkerProgress = { type: 'progress'; stage: string; frac: number };

export type FromWorker =
  | { type: 'ready'; content: string[] }
  | { type: 'snapshot'; snap: Snapshot }
  | { type: 'result'; id: number; result: CommandResult }
  | { type: 'parsed'; id: number; result: CommandResult }
  | { type: 'stepped'; id: number; tick: number }
  | { type: 'saved'; id: number; data: ArrayBuffer }
  | { type: 'loaded'; id: number; ok: boolean; msg?: string }
  | { type: 'answer'; id: number; data: unknown }
  | { type: 'error'; msg: string; stack?: string };
