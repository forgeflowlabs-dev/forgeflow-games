// GENESIS — peoples on a planet (CONTRACT.md §15.6 "Crowds"): the agents' MoverBlock, plus ambient COHORT crowds
// around the buildings of settlements whose members are aggregated (§8.7), drawn as instanced, GPU-animated bodies.
//
//   * Body per species plan (bipeds for the plains / coastal / cold folk, hexapods for the hive, floating bells for
//     the drifters), four LODs by distance (faces, hands and hair up close; simplified to ~42 m; a ~160-triangle mid
//     body; a ~100-triangle far silhouette), hidden past the silhouettes' range. Only the nearest LOD (< ~30 m) casts
//     shadows: the 1 100-triangle LOD 1 bodies in two cascades were half the shadow pass of a city view.
//   * Positions are the snapshot's unit vectors extrapolated by their velocity to the render tick, on the curved ground
//     (sim/grid/surface.ts groundHeight — cached per person until they move), plus their altitude (drifters float,
//     swimmers sit in the water).
//   * Look per person, deterministic from their id: skin and hair from the species' palettes (elders grey), clothing
//     colour from the snapshot tint, clothing TIER from their settlement's era (hides → woven → dyed with trim, belts,
//     trousers and boots → tailored coats and hats), long hair and dresses, beards, children's proportions; a held
//     tool from what they carry or, failing that, from what they are doing (chop → axe, dig → hoe, build → hammer...).
//   * Animation: the state from the snapshot; a change eases over 0.35 s (the shader poses both states and blends).

import type { IUniform, Vector3 } from 'three';
import type { PlanetView } from '../../client/worldview.ts';
import type { MoverBlock } from '../../sim/types.ts';
import { AgentFlag, AgentFlag2, AnimState, HeartSign } from '../../sim/types.ts';
import { groundHeight } from '../../sim/grid/surface.ts';
import { hashFloat } from '../../sim/core/rng.ts';
import { clothTier, eraIndex, heldForItem, HELD, speciesAt } from './catalog.ts';
import { BIPED_RIG, HEX_RIG, JELLY_RIG, PLAN, STYLE, bipedMesh, hexMesh, jellyMesh, type BodyMesh } from '../gen/bodygen.ts';
import { BodyBuckets, bodyMatrix, unpackLinear } from './bodies.ts';
import type { Buildings } from './buildings.ts';
import { Boats, vesselOf } from './boats.ts';
import { moveWay } from './bodymat.ts';
import { SIDE_LIN, bodyColours, clothColour } from './wardrobe.ts';
import { CAMP_CELL_M, Camps } from './camps.ts';
import { Graves } from './graves.ts';
import { AVATAR_STATE } from '../camera/avatar.ts';

// (the far LOD from 60 m, ~22 px tall at 720 p: the mid LOD to 115 m was most of a city view's crowd triangles)
const LOD_D = [30, 42, 60, 650];
/** half-widths (m) of the cross-fade bands at the LOD switches (and the fade-out at the far edge) */
const LOD_BAND = [2.5, 4, 8, 40];
const LODS = LOD_D.length;
const _lf: [number, number][] = [[0, 1], [0, 1]];

/**
 * The LODs a body at distance d is drawn with and their cross-fades: one LOD away from the switches, the two
 * neighbours sharing a dither across a band at each switch (no hard cut), fading out at the far edge. Returns how many
 * of `_lf` it filled ([lod, fade]).
 */
function lodFades(d: number): number {
  for (let l = 0; l < LODS; l++) {
    const e = LOD_D[l], h = LOD_BAND[l];
    if (d < e - h) { _lf[0][0] = l; _lf[0][1] = 1; return 1; }
    if (d < e + h) {
      const f = (e + h - d) / (2 * h), near = f * f * (3 - 2 * f);
      _lf[0][0] = l; _lf[0][1] = near;
      if (l === LODS - 1) return 1;
      _lf[1][0] = l + 1; _lf[1][1] = -(1 - near);
      return 2;
    }
  }
  return 0;
}
const BLEND_S = 0.35;
/** correction decay time constant (s) and the jump beyond which a person is placed, not slid (m) */
const SMOOTH_S = 0.15;
const SNAP_M = 12;
/** (additive, cameras lane) how close the people stand to the walking god's body (m) */
const AVOID_M = 1.6;

/**
 * Per person: animation blend, the cached ground under them, and the motion smoother. The live sim's snapshots come at
 * ≤ 30 Hz and a person is extrapolated along their velocity in between; when the next snapshot disagrees (a path turned,
 * a walk ended early, the sim ran a little slower than the clock) the difference is kept as an offset that decays
 * over ~0.15 s instead of snapping (classic error-decay smoothing). Teleports (the hand, `agent.move`) snap.
 */
interface Track {
  id: number; anim: number; prev: number; at: number; gx: number; gy: number; gz: number; ground: number;
  /** last drawn unit position (−2 = never drawn) and the decaying correction offset */
  sx: number; sy: number; sz: number; ox: number; oy: number; oz: number;
  /** drawn heading (eases toward the snapshot's: a path that turns does not flip the body in one frame) */
  hd: number;
  /** the legs: ground covered over the stride (cycles), the speed they go at (m per real second), running now */
  gait: number; v: number; run: boolean;
  /** lying: the slope of the ground under them along their body */
  tilt: number;
}

/** an ambient cohort member (static spot or a short beat in front of a building) */
interface Ambient { ux: number; uy: number; uz: number; vx: number; vy: number; vz: number; len: number; heading: number; anim: number; id: number; settlement: number; species: number; tint: number; flags: number; tool: number }

const _mat = new Float32Array(16);
const _a = new Float32Array(3), _b = new Float32Array(3), _c = new Float32Array(3);
/**
 * render-only animation ids (bodymat.ts livingRot): the still and moving variants of the living land's states. The sim
 * says what someone is doing (play, hunt, herd, carryGame, shelter); whether they are on the move comes from their
 * per-tick motion, so a herder standing with the flock leans on the crook instead of walking on the spot, and someone
 * hurrying to shelter runs with their arms over their head while those already there huddle.
 */
const RANIM = { evacuate: 31, herdStill: 32, huntStill: 33, gameStill: 34, playStill: 35, ringDance: 36 } as const;
/** render-only clips (gen/moves.ts): a spear's thrust, a prayer with joined hands */
const SPEAR_FIGHT = 55, HANDS_TOGETHER = 56;
/** the weapons a shield goes with */
const SHIELD_WITH = new Set<number>([HELD.spear, HELD.sword, HELD.axe, HELD.club]);
/** what a fighter takes up by era: clubs and spears, then axes, then blades (spears stay the line's weapon), then firearms */
function fightWith(era: number, id: number): number {
  const h = hashFloat(id, 0x3a1);
  return era >= 8 ? HELD.rifle : era >= 4 ? (h < 0.45 ? HELD.sword : h < 0.6 ? HELD.axe : HELD.spear) : era >= 2 ? (h < 0.3 ? HELD.axe : h < 0.4 ? HELD.club : HELD.spear) : h < 0.4 ? HELD.club : HELD.spear;
}
/** metres per tick under which a person counts as standing */
const STILL_M = 0.15;
/** of the dancers at a festival or wedding (AgentFlag2.festive), the share in the ring dance (the rest dance freely) */
const RING_SHARE = 0.65;
/** 0 … 1: how far past life-size reading a person is from the camera (28 m … 100 m) — Crowds.update's readability */
function PEOPLE_FAR(d: number): number {
  const t = Math.min(1, Math.max(0, (d - 28) / 72));
  return t * t * (3 - 2 * t);
}
/**
 * A settlement's culture as 6 bits from its language (settlements that split keep their kin's look until the language
 * drifts): bits 0-1 the trim motif, 2-3 the accent dye (STYLE pat / dye), 4-5 how the women wear their hair.
 */
export function cultureOf(language: number): number { return Math.floor(hashFloat(language >>> 0, 91) * 64) & 63; }

function livingAnim(anim: number, moving: boolean, flags2: number, id: number): number {
  switch (anim) {
    case AnimState.dance: return (flags2 & AgentFlag2.festive) && hashFloat(id, 91) < RING_SHARE ? RANIM.ringDance : anim;
    case AnimState.shelter: return moving ? RANIM.evacuate : anim;
    case AnimState.herd: return moving ? anim : RANIM.herdStill;
    case AnimState.hunt: return moving ? anim : RANIM.huntStill;
    case AnimState.carryGame: return moving ? anim : RANIM.gameStill;
    case AnimState.play: return moving ? anim : RANIM.playStill;
    // (two ways of praying: the arms lifted to the sky, or the hands together)
    case AnimState.pray: return hashFloat(id, 97) < 0.4 ? HANDS_TOGETHER : anim;
  }
  return anim;
}

/**
 * ARC §1.3 / §6.9: the poses of a person's heart (render-only ids beside AnimState; the sim's MoverBlock.heart carries
 * the HeartSign). Values match ARC §6.2's AnimState additions so a sim that sets them directly draws the same.
 */
export const HEART_ANIM = { lookUp: AnimState.lookUp, fist: AnimState.fist, hurl: AnimState.hurl, curse: AnimState.curse } as const;
/** render-only: walking while watching the sky / walking with a fist raised (the walk's gait, the sign's upper body) */
export const HEART_WALK = { lookUp: 44, fist: 45 } as const;
/** HeartSign (ARC §6.2): none 0, pray 1, fist 2, fear 3, celebrate 4, hurl 5 */
const HS = HeartSign;
/** of the people raising a fist, the share shouting at the sky with both arms up instead (ARC §3.2's curse knot) */
const CURSE_SHARE = 0.4;

/**
 * a heart sign's pose over the sim's animation (ARC §1.4): it applies to someone standing idle or talking, and a walker
 * keeps the walk's legs with the sign in the upper body (HEART_WALK); work keeps its own animation; a throw is its own task
 */
export function heartAnim(anim: number, moving: boolean, sign: number, id: number): number {
  if (!sign) return anim;
  if (sign === HS.hurl) return moving ? anim : HEART_ANIM.hurl;
  // ARC §1.4 "idle, walking, socialising": a walker keeps the walk's legs and carries the sign in the upper body
  if (moving) return anim !== AnimState.walk ? anim : sign === HS.fear ? HEART_WALK.lookUp : sign === HS.fist ? HEART_WALK.fist : anim;
  const free = anim === AnimState.idle || anim === AnimState.teach || anim === AnimState.walk;
  switch (sign) {
    case HS.fist: return free || anim === AnimState.fight ? (hashFloat(id, 0x4e43) < CURSE_SHARE ? HEART_ANIM.curse : HEART_ANIM.fist) : anim;
    case HS.fear: return free ? HEART_ANIM.lookUp : anim;
    case HS.celebrate: return free ? AnimState.cheer : anim;
    case HS.pray: return anim === AnimState.idle ? AnimState.pray : anim;
  }
  return anim;
}

/** the slope of the ground (radians, up ahead positive) along a heading, over a body's length */
function slopeAlong(ground: Parameters<typeof groundHeight>[0], ux: number, uy: number, uz: number, heading: number, R: number): number {
  const el = Math.hypot(uz, ux) || 1, ex = uz / el, ez = -ux / el, c = Math.cos(heading), s = Math.sin(heading);
  const q = 0.8 / R, fx = (uy * ez * c + ex * s) * q, fy = (uz * ex - ux * ez) * c * q, fz = (-uy * ex * c + ez * s) * q;
  const at = (k: number): number => groundHeight(ground, ux + fx * k, uy + fy * k, uz + fz * k);
  return Math.max(-0.9, Math.min(0.9, Math.atan((at(1) - at(-1)) / 1.6)));
}

/** metres of ground a pair of steps covers in each gait (the leg's swing in bodymat.ts, twice; 99: not a gait) */
function strideOf(anim: number): number {
  switch (anim) {
    case AnimState.walk: return moveWay(anim) || 1.52;
    case AnimState.carry: case HEART_WALK.lookUp: case HEART_WALK.fist: return 1.52;
    case AnimState.run: case AnimState.flee: return moveWay(anim) || 3.1;
    case RANIM.evacuate: return 2.6;
    case AnimState.play: return 2.9;
    case AnimState.hunt: return 1.03;
    case AnimState.herd: case AnimState.carryGame: return 1.31;
    case AnimState.bear: return 1.1;
  }
  return 99;
}

/** the jobs' poses are a person's; other bodies keep their own work, digging and lying ones */
const PLAIN: Record<number, number> = {
  [AnimState.bear]: AnimState.carry, [AnimState.forage]: AnimState.dig, [AnimState.farm]: AnimState.dig, [AnimState.mine]: AnimState.dig, [AnimState.cook]: AnimState.work,
  [AnimState.heal]: AnimState.work, [AnimState.trade]: AnimState.work, [AnimState.tend]: AnimState.work, [AnimState.laid]: AnimState.dead,
};

const CLOTH_FALLBACK = [0x8a6a4a, 0xa0784e, 0x6e5236, 0xb8a888, 0x7a2a22, 0x2a4a6a];

export class Crowds {
  readonly bodies: BodyBuckets;
  /**
   * additive (god layer, render/hand.ts and fx/projectiles.ts): people drawn where the god layer says instead of at
   * their snapshot place — dangling between the hand's fingers, or flying the arc of a throw. id → body-frame point
   * (m) the TOP of the body hangs from, a tumble angle (rad, about the body's left axis) and the pose (AnimState).
   */
  readonly pinned = new Map<number, { x: number; y: number; z: number; tumble: number; anim: number }>();
  private tracks = new Map<number, Track>();
  private lastAgents: MoverBlock | null = null;
  private frameN = 0;
  private ambient: Ambient[] = [];
  private ambientStamp = '';
  enabled = true;
  density = 1;
  stats = { drawn: 0, agents: 0, ambient: 0 };
  /** drawn people this frame, for picking and the inspector's marker: id and body-frame feet position + height */
  private pickN = 0;
  private pickId = new Int32Array(256);
  private pickP = new Float32Array(256 * 4);
  /** ARC §3.4: people drawn this frame in the hurl pose (render/signs/defiance.ts throws from their hands): id, body-
   *  frame feet position, height, stride 5 */
  readonly hurlers: number[] = [];
  private lastReal = -1;

  /** the camps out at work sites and on trips (AgentFlag2.camp): bedrolls under the sleepers, a fire per cluster */
  readonly camps: Camps;
  /** the burying grounds (graves.ts) */
  readonly graves: Graves;
  /** this frame's camp clusters: grid cell key → sleepers' summed unit vectors, count, first sleeper's matrix side */
  private campCells = new Map<string, { x: number; y: number; z: number; n: number; fx: number; fy: number; fz: number; seed: number }>();
  /** the boats people ride (AgentFlag.boat) */
  readonly boats: Boats;

  /**
   * scripted captures (like godfx's window.__GENESIS_FX__): AgentFlag2 bits OR-ed onto agents by id, so a shot can
   * show a camp or a festival's ring dance on a fixture world that does not set them. Reach it from a probe as
   * window.__GENESIS_LIFE__.all[k].probeFlags2, one crowd per world drawn (empty in play: nothing reads it then).
   */
  readonly probeFlags2 = new Map<number, number>();
  /** scripted captures: a sim AnimState by agent id drawn in place of the agent's own (hunt, herd, play, shelter...
   *  on a fixture world that never sets them); empty in play */
  readonly probeAnim = new Map<number, number>();

  constructor(shared: Record<string, IUniform>) {
    if (typeof window !== 'undefined') {
      const w = window as unknown as { __GENESIS_LIFE__?: { all: Crowds[] } };
      (w.__GENESIS_LIFE__ ??= { all: [] }).all.push(this);
    }
    this.bodies = new BodyBuckets(shared, 'crowds');
    this.boats = new Boats(shared);
    this.bodies.group.add(this.boats.group);
    this.camps = new Camps(shared);
    this.bodies.group.add(this.camps.group);
    this.graves = new Graves(shared);
    this.bodies.group.add(this.graves.group);
  }

  get group() { return this.bodies.group; }

  /** the body bucket of a species at a LOD; bipeds near the camera come per clothing tier (only that tier's clothes) */
  private bucketFor(species: number, lod: number, era = 2) {
    const sp = speciesAt(species);
    const plan = sp.plan === 'hexapod' ? PLAN.hex : sp.plan === 'flyer' ? PLAN.jelly : PLAN.biped;
    const tier = plan === PLAN.biped && lod <= 1 ? clothTier(era) : -1;
    // (the hive and the drifters have one far body: their mid and far LODs share it)
    if (plan !== PLAN.biped && lod > 2) lod = 2;
    const key = `p${plan}|${sp.furred ? 1 : 0}${sp.webbed ? 1 : 0}|${lod}|t${tier}`;
    return this.bodies.get(key, () => {
      let body: BodyMesh;
      if (plan === PLAN.hex) body = hexMesh(lod);
      else if (plan === PLAN.jelly) body = jellyMesh(lod);
      else body = bipedMesh(lod, { furred: sp.furred, webbed: sp.webbed, tier: tier >= 0 ? tier : undefined });
      const rig = plan === PLAN.hex ? HEX_RIG : plan === PLAN.jelly ? JELLY_RIG : BIPED_RIG;
      return { body, opts: { plan, rig }, shadows: lod === 0 };
    });
  }

  /** the tool a person shows: what they carry, else what their work needs */
  private toolFor(anim: number, carry: number, era: number, flags: number, id: number): number {
    if (anim === AnimState.carryGame || anim === RANIM.gameStill) return HELD.game;
    const held = heldForItem(carry);
    if (anim === AnimState.hunt || anim === RANIM.huntStill) {
      // the hunter's own weapon when they carry one; else spears in the old stone age, bows from the late stone age on,
      // firearms in the industrial eras
      if (held === HELD.spear || held === HELD.bow || held === HELD.rifle) return held;
      return era >= 8 ? HELD.rifle : era >= 1 && hashFloat(id, 7) < 0.6 ? HELD.bow : HELD.spear;
    }
    if ((anim === AnimState.herd || anim === RANIM.herdStill) && (held === HELD.none || held === HELD.basket)) return HELD.crook;
    // (ARC §3.2) throwing at the sky: a stone, or a spear for some
    if (anim === HEART_ANIM.hurl) return hashFloat(id, 0x4e42) < 0.3 ? HELD.spear : HELD.stone;
    // a fighter has a weapon in hand, whatever else they carry (at the line, running, after the fight)
    if (anim === AnimState.fight || (flags & AgentFlag.armed && (anim === AnimState.idle || anim === AnimState.run || anim === AnimState.walk || anim === AnimState.cheer || anim === HEART_ANIM.fist))) {
      if (held === HELD.spear || held === HELD.sword || held === HELD.axe || held === HELD.rifle || (held === HELD.bow && anim !== AnimState.fight)) return held;
      return fightWith(era, id);
    }
    // what the work needs is in the hands, whatever else they own (a basket was held out before a man with a hoe to use)
    switch (anim) {
      case AnimState.laid: return HELD.bier;
      case AnimState.bear: case AnimState.heal: case AnimState.dead: case AnimState.pray: case HANDS_TOGETHER: case AnimState.mourn: case AnimState.sleep: return HELD.none;
      case AnimState.chop: return HELD.axe;
      case AnimState.dig: return era >= 4 && hashFloat(id, 3) < 0.4 ? HELD.pick : HELD.hoe;
      case AnimState.farm: return HELD.hoe;
      case AnimState.mine: return era >= 2 ? HELD.pick : HELD.hammer;
      case AnimState.build: return HELD.hammer;
      case AnimState.forage: case AnimState.trade: return held === HELD.none ? HELD.basket : held;
      case AnimState.cook: case AnimState.tend: return HELD.none;
    }
    if (held !== HELD.none) return held;
    switch (anim) {
      case AnimState.work: return hashFloat(id, 5) < 0.6 ? HELD.hammer : HELD.none;
      case AnimState.fish: return HELD.rod;
      case AnimState.fight: return era >= 8 ? HELD.rifle : era >= 4 ? HELD.sword : HELD.spear;
      case AnimState.teach: return flags & AgentFlag.priest ? HELD.staff : HELD.none;
      case AnimState.carry: return HELD.basket;
    }
    if (flags & AgentFlag.soldier) return fightWith(era, id);
    return HELD.none;
  }

  /**
   * style bits: hair, clothing tier, dress, hat, beard, child, and the settlement's culture (`cult`, cultureOf): its
   * trim motif and accent dye, and how its women wear their hair — loose, in two plaits, in a knot, or under a
   * headscarf (from the woven eras on; elder women cover their hair more often everywhere)
   */
  private styleFor(id: number, flags: number, era: number, cult: number): number {
    const tier = clothTier(era);
    const female = (flags & AgentFlag.female) !== 0, child = (flags & AgentFlag.child) !== 0, elder = (flags & AgentFlag.elder) !== 0;
    let s: number = [STYLE.tier0, STYLE.tier1, STYLE.tier2, STYLE.tier3][tier];
    s |= (cult & 15) * STYLE.pat0;
    const way = (cult >> 4) & 3;
    if (child) s |= STYLE.child;
    if (female) {
      s |= hashFloat(id, 11) < 0.88 ? STYLE.hairLong : STYLE.hairShort;
      if (tier >= 1 && !child && hashFloat(id, 13) < 0.7) s |= STYLE.dress;
      const h = hashFloat(id, 37);
      const covered = tier >= 1 && !child && ((way === 3 && h < 0.7) || (elder && hashFloat(id, 39) < 0.5));
      if (covered) s = (s & ~STYLE.hairLong) | STYLE.hairShort | STYLE.kerchief;
      else if ((way === 1 || (way === 3 && tier === 0)) && h < 0.7) s = (s & ~STYLE.hairLong) | STYLE.hairShort | STYLE.braids;
      else if (way === 2 && !child && h < 0.7) s = (s & ~STYLE.hairLong) | STYLE.hairShort | STYLE.bun;
    } else {
      if (elder && hashFloat(id, 17) < 0.45) s |= STYLE.bald; else s |= hashFloat(id, 19) < 0.12 ? STYLE.hairLong : STYLE.hairShort;
      // (where the women knot their hair, some men tie theirs up too)
      if (way === 2 && !child && !(s & STYLE.bald) && hashFloat(id, 19) < 0.3) s = (s & ~STYLE.hairLong) | STYLE.hairShort | STYLE.bun;
      if (!child && hashFloat(id, 23) < (elder ? 0.7 : 0.35)) s |= STYLE.beard;
    }
    if (!child && !(s & STYLE.kerchief) && ((tier === 3 && hashFloat(id, 29) < 0.55) || (tier === 2 && hashFloat(id, 31) < 0.12))) s |= STYLE.hat;
    // light linen: aprons over dresses, shirt fronts in open coats (a dark-clothed town still shows its white)
    if (!child && tier >= 2) {
      if ((s & STYLE.dress) && hashFloat(id, 33) < (tier === 3 ? 0.6 : 0.45)) s |= STYLE.apron;
      if (!female && tier === 3 && hashFloat(id, 35) < 0.75) s |= STYLE.shirt;
    }
    return s;
  }

  /** ambient cohort people around the buildings of settlements with aggregated members near the camera */
  private buildAmbient(pv: PlanetView, buildings: Buildings, camBody: Vector3): void {
    const R = pv.params.radius;
    const near = pv.settlements.filter((s) => s.cohort > 0 && Math.hypot(s.pos[0] * R - camBody.x, s.pos[1] * R - camBody.y, s.pos[2] * R - camBody.z) < 1400);
    const stamp = `${near.map((s) => `${s.id}:${s.cohort}`).join(',')}|${buildings.emittersVersion}|${this.density}`;
    if (stamp === this.ambientStamp) return;
    this.ambientStamp = stamp;
    this.ambient = [];
    for (const s of near) {
      const fronts = buildings.frontsOf(s.id);
      if (!fronts.length) continue;
      const n = Math.min(Math.round(s.cohort * 0.12 * this.density), 420);
      const sp = speciesAt(s.species);
      // standers keep a little room round each other (bodies stood through bodies)
      const spots: number[] = [];
      const clear = (x: number, y: number, z: number) => { for (let q = 0; q < spots.length; q += 3) { const dx = spots[q] - x, dy = spots[q + 1] - y, dz = spots[q + 2] - z; if (dx * dx + dy * dy + dz * dz < 0.8 * 0.8) return false; } return true; };
      for (let k = 0; k < n; k++) {
        const f = fronts[Math.floor(hashFloat(s.id, k, 1) * fronts.length)];
        const id = 900000 + s.id * 5000 + k;
        const r = hashFloat(id, 4);
        const walking = r < 0.45;
        const off = 1.2 + hashFloat(id, 2) * 3.5;
        let side = (hashFloat(id, 3) - 0.5) * f.w;
        let px = f.x + f.fx * off + f.sx * side, py = f.y + f.fy * off + f.sy * side, pz = f.z + f.fz * off + f.sz * side;
        if (!walking) {
          let tries = 0;
          while (!clear(px, py, pz) && tries++ < 3) { side += 0.95; px = f.x + f.fx * off + f.sx * side; py = f.y + f.fy * off + f.sy * side; pz = f.z + f.fz * off + f.sz * side; }
          if (tries > 3) continue;
          spots.push(px, py, pz);
        }
        const l = Math.hypot(px, py, pz);
        const anim = walking ? AnimState.walk : r < 0.62 ? AnimState.idle : r < 0.76 ? AnimState.teach : r < 0.88 ? AnimState.sit : r < 0.94 ? AnimState.work : AnimState.carry;
        // walkers pace a short beat along the frontage
        const len = walking || anim === AnimState.carry ? 4 + hashFloat(id, 5) * 10 : 0;
        const heading = Math.atan2(f.sx * f.ex + f.sy * f.ey + f.sz * f.ez, f.sx * f.nx + f.sy * f.ny + f.sz * f.nz);
        this.ambient.push({
          ux: px / l, uy: py / l, uz: pz / l, vx: f.sx / R, vy: f.sy / R, vz: f.sz / R, len,
          heading: len > 0 ? heading : heading + Math.PI / 2 + (hashFloat(id, 6) - 0.5) * 2.5, anim, id, settlement: s.id, species: s.species,
          tint: CLOTH_FALLBACK[Math.floor(hashFloat(id, 7) * CLOTH_FALLBACK.length)],
          flags: (hashFloat(id, 8) < 0.5 ? AgentFlag.female : 0) | (hashFloat(id, 9) < 0.15 ? AgentFlag.child : 0) | (hashFloat(id, 10) < 0.1 ? AgentFlag.elder : 0),
          tool: anim === AnimState.carry ? [HELD.basket, HELD.logs, HELD.pot, HELD.bundle][Math.floor(hashFloat(id, 12) * 4)] : HELD.none,
        });
        void sp;
      }
    }
  }

  update(pv: PlanetView, camBody: Vector3, ticksSinceSnap: number, animTime: number, realTime: number, buildings: Buildings): void {
    this.bodies.group.visible = this.enabled;
    if (!this.enabled) return;
    this.bodies.animTime.value = animTime;
    const A = pv.agents;
    const R = pv.params.radius;
    const eraOf = new Map<number, number>(), cultOf = new Map<number, number>();
    for (const s of pv.settlements) { eraOf.set(s.id, eraIndex(s.era)); cultOf.set(s.id, cultureOf(s.language ?? s.id)); }
    this.bodies.begin();
    this.boats.begin();
    this.camps.begin();
    this.campCells.clear();
    this.graves.update(pv, camBody, realTime);
    const water = pv.fields.get('water');
    const surfaceF = pv.fields.get('surface');
    const cx = camBody.x, cy = camBody.y, cz = camBody.z;
    const fresh = A !== this.lastAgents;
    this.lastAgents = A ?? null;
    this.frameN++;
    const dtR = this.lastReal < 0 ? 0 : Math.max(0, Math.min(0.25, realTime - this.lastReal));
    this.lastReal = realTime;
    const decay = Math.exp(-dtR / SMOOTH_S);
    // the cull radius, padded for the extrapolated step and the ground height above the datum
    const cullSq = (LOD_D[LODS - 1] + 260) * (LOD_D[LODS - 1] + 260);
    this.pickN = 0;
    this.hurlers.length = 0;
    let agents = 0;
    // the walking god's body on this world (its feet's unit vector), for the people to keep clear of
    const avoid = AVATAR_STATE.active && AVATAR_STATE.planet === pv.id;
    const avL = AVATAR_STATE.pos.length() || 1;
    const avX = AVATAR_STATE.pos.x / avL, avY = AVATAR_STATE.pos.y / avL, avZ = AVATAR_STATE.pos.z / avL;
    if (A && A.count) {
      for (let i = 0; i < A.count; i++) {
        const id = A.id[i];
        let ux = A.pos[i * 3] + A.vel[i * 3] * ticksSinceSnap, uy = A.pos[i * 3 + 1] + A.vel[i * 3 + 1] * ticksSinceSnap, uz = A.pos[i * 3 + 2] + A.vel[i * 3 + 2] * ticksSinceSnap;
        // quick cull on the datum sphere before anything else (most of a world's people are far from the camera)
        const qx = ux * R - cx, qy = uy * R - cy, qz = uz * R - cz;
        if (qx * qx + qy * qy + qz * qz > cullSq) continue;
        const ul = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
        ux /= ul; uy /= ul; uz /= ul;
        let tr = this.tracks.get(id);
        const i3 = i * 3;
        const f2 = (A.flags2 ? A.flags2[i] : 0) | (this.probeFlags2.size ? this.probeFlags2.get(id) ?? 0 : 0);
        const moving = Math.hypot(A.vel[i3], A.vel[i3 + 1], A.vel[i3 + 2]) * R > STILL_M;
        const heartB = A.heart;
        let simAnim = heartAnim(livingAnim(this.probeAnim.size ? this.probeAnim.get(id) ?? A.anim[i] : A.anim[i], moving, f2, id), moving, heartB ? heartB[i] : 0, id);
        // (beyond a brisk walk they run: the picture's speed, so a game at 2x-10x shows people hurrying, not gliding)
        if (simAnim >= AnimState.bear && speciesAt(A.species[i]).plan !== 'biped') simAnim = PLAIN[simAnim] ?? simAnim;
        if (simAnim === AnimState.walk && tr?.run) simAnim = AnimState.run;
        if (!tr) { tr = { id, anim: simAnim, prev: simAnim, at: -1e9, gx: 0, gy: 0, gz: 0, ground: 0, sx: -2, sy: 0, sz: 0, ox: 0, oy: 0, oz: 0, hd: A.heading[i], tilt: 0, gait: hashFloat(id, 43), v: 0, run: false }; this.tracks.set(id, tr); }
        if (fresh && simAnim !== tr.anim) { tr.prev = tr.anim; tr.anim = simAnim; tr.at = realTime; }
        // motion smoothing: a new snapshot's disagreement with what was drawn becomes a decaying offset
        if (fresh && tr.sx > -1.5) {
          tr.ox = tr.sx - ux; tr.oy = tr.sy - uy; tr.oz = tr.sz - uz;
          if ((tr.ox * tr.ox + tr.oy * tr.oy + tr.oz * tr.oz) * R * R > SNAP_M * SNAP_M) tr.ox = tr.oy = tr.oz = 0;
        }
        if (tr.ox !== 0 || tr.oy !== 0 || tr.oz !== 0) {
          tr.ox *= decay; tr.oy *= decay; tr.oz *= decay;
          if ((tr.ox * tr.ox + tr.oy * tr.oy + tr.oz * tr.oz) * R * R < 1e-6) tr.ox = tr.oy = tr.oz = 0;
          ux += tr.ox; uy += tr.oy; uz += tr.oz;
          const sl = Math.hypot(ux, uy, uz) || 1;
          ux /= sl; uy /= sl; uz /= sl;
        }
        // the legs go by the ground covered: no foot slides, at any speed of the game, and in a pause none moves
        if (tr.sx > -1.5 && dtR > 0) {
          const m = Math.hypot(ux - tr.sx, uy - tr.sy, uz - tr.sz) * R;
          if (m < SNAP_M) {
            tr.v += (m / dtR - tr.v) * Math.min(1, dtR * 6);
            tr.run = tr.v > (tr.run ? 2.9 : 3.5);
            tr.gait += m / (strideOf(tr.anim) * (A.scale[i] || 1));
            if (tr.gait > 64) tr.gait -= 64;
          }
        }
        tr.sx = ux; tr.sy = uy; tr.sz = uz;
        // ground, re-sampled when the person has moved ~0.25 m, and about once a second for everyone (the ground under
        // someone who stands still is refined or reshaped too: they stood in it to the chest)
        if (Math.abs(ux - tr.gx) + Math.abs(uy - tr.gy) + Math.abs(uz - tr.gz) > 0.25 / R || tr.ground === 0 || ((this.frameN + id) & 31) === 0) {
          tr.ground = groundHeight(pv.ground, ux, uy, uz); tr.gx = ux; tr.gy = uy; tr.gz = uz;
          // (on a market square: its paving, raised over the ground's dimples)
          tr.ground += buildings.surfaceLift(ux, uy, uz, tr.ground);
          // (who lies down lies along the slope)
          if (tr.anim === AnimState.dead || tr.anim === AnimState.sleep || tr.anim === AnimState.laid) tr.tilt = slopeAlong(pv.ground, ux, uy, uz, A.heading[i], R);
        }
        const flags = A.flags[i];
        const afloat = (flags & AgentFlag.boat) !== 0;
        let r = tr.ground + A.alt[i];
        if (A.alt[i] < 0 && water && surfaceF) {
          // in water by the sim's cell: as deep as the water is where they stand — afloat in the deep, wading in the
          // shallows, on the ground at the bank (the cell's depth alone sank people into dry ground)
          const dep = Math.max(0, pv.grid.sample(water, ux, uy, uz));
          r = Math.max(tr.ground, tr.ground + dep - (tr.anim === AnimState.swim ? 0.25 : 1.15 * (A.scale[i] || 1)));
        }
        const pin = this.pinned.size ? this.pinned.get(id) : undefined;
        if (pin) {
          // held or flying: the top of the body at the pinned point (the body hangs below it)
          const pl = Math.hypot(pin.x, pin.y, pin.z) || 1;
          ux = pin.x / pl; uy = pin.y / pl; uz = pin.z / pl;
          const spP = speciesAt(A.species[i]);
          r = pl - spP.height * (A.scale[i] || 1) * 0.92;
          tr.sx = ux; tr.sy = uy; tr.sz = uz; tr.ox = tr.oy = tr.oz = 0;
        }
        // afloat: on the water surface, in their boat (the sim's altitude is for swimmers) — the LINEAR level the water
        // mesh draws (surface + depth interpolated over the sim triangle). Curved ground plus a linear depth stood boats
        // metres above the sea off steep quays and coasts, where the curved ground bulges above the linear one.
        if (afloat) r = water && surfaceF ? pv.params.radius + pv.grid.sample(surfaceF, ux, uy, uz) + Math.max(0, pv.grid.sample(water, ux, uy, uz)) : tr.ground;
        // (additive, cameras lane) nobody stands inside the walking god's body: people are drawn at least AVOID_M from
        // its feet, stepped aside along the line from it (the sim's own reaction — kneeling, fleeing — comes by god.seen)
        if (avoid && !pin && !afloat) {
          const ex = ux - avX, ey = uy - avY, ez = uz - avZ;
          const dm = Math.hypot(ex, ey, ez) * R;
          if (dm < AVOID_M) {
            let sx = ex, sy = ey, sz = ez;
            if (dm < 1e-3) { const a = hashFloat(id, 77) * Math.PI * 2; sx = Math.cos(a) * 1e-6; sy = 0; sz = Math.sin(a) * 1e-6; }
            const k = AVOID_M / Math.max(dm, 1e-3);
            ux = avX + sx * k; uy = avY + sy * k; uz = avZ + sz * k;
            const ul2 = Math.hypot(ux, uy, uz) || 1;
            ux /= ul2; uy /= ul2; uz /= ul2;
          }
        }
        const d = Math.hypot(ux * r - cx, uy * r - cy, uz * r - cz);
        const nl = lodFades(d);
        if (!nl) continue;
        const sp = speciesAt(A.species[i]);
        const era = eraOf.get(A.group[i]) ?? 2;
        // (readability from the god's height: past ~30 m people grow a little, to x1.27 by 100 m — never more, or they
        // stand as tall as the doors beside them; at 60 m life-size people were 2 px slivers on adobe and grass. Up close,
        // carried by the Touch or afloat they stay life-size)
        const farP = pin || afloat ? 0 : PEOPLE_FAR(d);
        const scale = (sp.height / (sp.plan === 'hexapod' ? 1.3 : sp.plan === 'flyer' ? 2.2 : 1.72)) * (A.scale[i] || 1) * (1 + 0.27 * farP);
        let dh = A.heading[i] - tr.hd;
        dh -= Math.round(dh / (Math.PI * 2)) * Math.PI * 2;
        tr.hd += dh * Math.min(1, dtR * 9);
        let anim = tr.anim, prevAnim = tr.prev;
        const tool = this.toolFor(anim, A.carry[i], era, flags, id);
        // (a spear is thrust, a blade swung)
        if (tool === HELD.spear) { if (anim === AnimState.fight) anim = SPEAR_FIGHT; if (prevAnim === AnimState.fight) prevAnim = SPEAR_FIGHT; }
        if (afloat) {
          // the boat under them, bow ahead, pitching gently on the swell; they sit in it (stand at a sail boat's helm)
          const kind = vesselOf(A.carry[i]);
          const pitch = Math.sin(realTime * 1.3 + hashFloat(id, 61) * 6.28) * 0.04;
          // riding the swell: a slow heave with the pitch (rider and boat together)
          r += 0.035 * Math.sin(realTime * 1.05 + hashFloat(id, 67) * 6.28);
          bodyMatrix(_mat, ux, uy, uz, r - 0.02, tr.hd, 1, pitch);
          this.boats.add(kind, _mat, hashFloat(id, 63));
          anim = prevAnim = kind === 'sail' ? AnimState.idle : AnimState.sit;
          r += kind === 'raft' ? 0.2 : kind === 'boat' ? 0.05 : 0.3;
        }
        if (pin) {
          anim = prevAnim = pin.anim;
          bodyMatrix(_mat, ux, uy, uz, r, tr.hd, scale, pin.tumble);
        } else {
          // asleep at a camp: a bedroll under them (laid along the sleeping body), and their camp's fire (end of frame)
          if (!afloat && tr.anim === AnimState.sleep && (f2 & AgentFlag2.camp)) this.campSleeper(id, ux, uy, uz, tr.ground, tr.hd, R);
          bodyMatrix(_mat, ux, uy, uz, r, tr.hd, scale, afloat ? 0 : tr.anim === AnimState.dead || tr.anim === AnimState.sleep ? tr.tilt : tr.anim === AnimState.laid ? tr.tilt + A.phase[i] : 0);
        }
        const blend = Math.min(1, (realTime - tr.at) / BLEND_S);
        const cult = cultOf.get(A.group[i]) ?? cultureOf(A.group[i]);
        // (who goes out to war wears the band's colour; who defends a town, their own clothes: the shields tell)
        const side = ((A.group[i] % SIDE_LIN.length) + SIDE_LIN.length) % SIDE_LIN.length;
        const shield = sp.plan === 'biped' && !pin && !afloat && (flags & (AgentFlag.armed | AgentFlag.soldier)) !== 0 && (flags & AgentFlag.child) === 0 && era >= 1 && era <= 6 && SHIELD_WITH.has(tool) && hashFloat(id, 0x5b1d) < 0.65;
        this.colours(id, sp, A.tint[i], flags, era, cult, (flags & AgentFlag.soldier) !== 0 ? side : -1);
        const walks = !pin && !afloat && sp.plan === 'biped' && strideOf(anim) < 9;
        const cadence = walks ? -1 : 0.9 + 0.2 * hashFloat(id, 41);
        const style = this.styleFor(id, flags, era, cult);
        for (let q = 0; q < nl; q++) {
          const b = this.bucketFor(A.species[i], _lf[q][0], era);
          const k = this.bodies.push(b);
          this.bodies.set(b, k, _mat, [anim, prevAnim, blend, walks ? tr.gait : A.phase[i] + hashFloat(id, 43)], _a, _b, _c, [style, afloat ? HELD.none : tool + (shield ? 32 : 0) + 64 * side, cadence, flags], _lf[q][1]);
        }
        if (tr.anim !== AnimState.dead && tr.anim !== AnimState.laid) this.addPick(id, ux * r, uy * r, uz * r, scale * (sp.plan === 'hexapod' ? 1.3 : 1.72));
        if (tr.anim === HEART_ANIM.hurl) this.hurlers.push(id, ux * r, uy * r, uz * r, scale * 1.72);
        agents++;
      }
      // forget tracks of people who are gone (bounded)
      if (this.tracks.size > A.count * 2 + 512) {
        const live = new Set<number>();
        for (let i = 0; i < A.count; i++) live.add(A.id[i]);
        for (const id of this.tracks.keys()) if (!live.has(id)) this.tracks.delete(id);
      }
    }
    // ambient cohort crowds
    this.buildAmbient(pv, buildings, camBody);
    let amb = 0;
    for (const a of this.ambient) {
      let ux = a.ux, uy = a.uy, uz = a.uz;
      let heading = a.heading;
      if (a.len > 0) {
        const span = a.len * 2;
        const speed = 1.2;
        const u = (animTime * speed + hashFloat(a.id, 14) * span) % span;
        const fwd = u < a.len;
        const s = (fwd ? u : span - u) - a.len / 2;
        ux += a.vx * s; uy += a.vy * s; uz += a.vz * s;
        const l = Math.hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l;
        if (!fwd) heading += Math.PI;
      }
      const dq = Math.hypot(ux * R - cx, uy * R - cy, uz * R - cz);
      if (dq > LOD_D[LODS - 1] + LOD_BAND[LODS - 1]) continue;
      const g = groundHeight(pv.ground, ux, uy, uz);
      const d = Math.hypot(ux * g - cx, uy * g - cy, uz * g - cz);
      const nl = lodFades(d);
      if (!nl) continue;
      const sp = speciesAt(a.species);
      const era = eraOf.get(a.settlement) ?? 2;
      const child = (a.flags & AgentFlag.child) !== 0;
      bodyMatrix(_mat, ux, uy, uz, g, heading, (sp.height / 1.72) * (child ? 0.62 : 0.92 + 0.16 * hashFloat(a.id, 15)));
      this.colours(a.id, sp, a.tint, a.flags, era, cultOf.get(a.settlement) ?? cultureOf(a.settlement));
      const style = this.styleFor(a.id, a.flags, era, cultOf.get(a.settlement) ?? cultureOf(a.settlement));
      for (let q = 0; q < nl; q++) {
        const b = this.bucketFor(a.species, _lf[q][0], era);
        const k = this.bodies.push(b);
        this.bodies.set(b, k, _mat, [a.anim, a.anim, 1, hashFloat(a.id, 16)], _a, _b, _c, [style, a.tool, 0.9 + 0.2 * hashFloat(a.id, 17), a.flags], _lf[q][1]);
      }
      amb++;
    }
    this.campFires(pv, cx, cy, cz);
    this.boats.end();
    this.camps.end();
    this.stats.drawn = this.bodies.end();
    this.stats.agents = agents;
    this.stats.ambient = amb;
  }

  private addPick(id: number, x: number, y: number, z: number, h: number): void {
    if (this.pickN >= this.pickId.length) {
      const ni = new Int32Array(this.pickId.length * 2); ni.set(this.pickId); this.pickId = ni;
      const np = new Float32Array(this.pickP.length * 2); np.set(this.pickP); this.pickP = np;
    }
    const k = this.pickN++;
    this.pickId[k] = id;
    this.pickP[k * 4] = x; this.pickP[k * 4 + 1] = y; this.pickP[k * 4 + 2] = z; this.pickP[k * 4 + 3] = h;
  }

  /**
   * The person nearest a body-frame ray (origin o, unit direction d) among those drawn this frame: each is a vertical
   * segment from the feet to the head, accepted within a radius that grows with distance (a far figure is a few pixels
   * wide; `slack` is that allowance in radians). Returns the agent id and the ray distance.
   */
  pick(o: ArrayLike<number>, d: ArrayLike<number>, maxT: number, slack: number): { id: number; t: number } | null {
    let best: { id: number; t: number } | null = null;
    let bestScore = Infinity;
    const P = this.pickP;
    for (let k = 0; k < this.pickN; k++) {
      const x = P[k * 4], y = P[k * 4 + 1], z = P[k * 4 + 2], h = P[k * 4 + 3];
      const l = Math.hypot(x, y, z) || 1;
      // sample the figure at feet, waist and head height: nearest approach of the ray to each
      for (const f of [0.15, 0.55, 0.9]) {
        const px = x + (x / l) * h * f - o[0], py = y + (y / l) * h * f - o[1], pz = z + (z / l) * h * f - o[2];
        const t = px * d[0] + py * d[1] + pz * d[2];
        if (t <= 0 || t > maxT) continue;
        const qx = px - d[0] * t, qy = py - d[1] * t, qz = pz - d[2] * t;
        const miss = Math.hypot(qx, qy, qz);
        const tol = Math.max(0.45, t * slack);
        if (miss > tol) continue;
        const score = t + miss * 4;
        if (score < bestScore) { bestScore = score; best = { id: this.pickId[k], t }; }
      }
    }
    return best;
  }

  /** body-frame position (feet) of a drawn person and their height, or null when they were not drawn */
  positionOf(id: number): [number, number, number, number] | null {
    for (let k = 0; k < this.pickN; k++) if (this.pickId[k] === id) return [this.pickP[k * 4], this.pickP[k * 4 + 1], this.pickP[k * 4 + 2], this.pickP[k * 4 + 3]];
    return null;
  }

  /** cloth (snapshot tint), skin and hair (species palettes by id; elders grey) into _a, _b, _c */
  private colours(id: number, sp: ReturnType<typeof speciesAt>, tint: number, flags: number, era: number, cult: number, side = -1): void {
    bodyColours(id, sp, (flags & AgentFlag.elder) !== 0, _b, _c);
    // (the sim's tint is the species' palette, and the SKIN's for whoever carries no clothes of their own: drawn in the
    // robes of their era they stood in skin-coloured cloth. What two-legged people wear is render/life/wardrobe.ts)
    if (sp.plan === 'biped') clothColour(id, era, (cult >> 2) & 3, flags, side, _a);
    else unpackLinear(tint || CLOTH_FALLBACK[id % CLOTH_FALLBACK.length], _a);
    // no cloth is black: the darkest wool is charcoal (~0.045), so a coat still shows its form in the sun
    const cl = 0.2126 * _a[0] + 0.7152 * _a[1] + 0.0722 * _a[2];
    if (cl < 0.045) { const k = 0.045 / Math.max(1e-3, cl); _a[0] = Math.min(1, _a[0] * k + 0.004); _a[1] = Math.min(1, _a[1] * k + 0.004); _a[2] = Math.min(1, _a[2] * k + 0.004); }
  }

  setShadowCasting(on: boolean): void { this.bodies.setShadowCasting(on); this.boats.setShadowCasting(on); this.camps.setShadowCasting(on); this.graves.setShadowCasting(on); }
  swapDepth(depth: boolean): void { this.bodies.swapDepth(depth); this.boats.swapDepth(depth); this.camps.swapDepth(depth); this.graves.swapDepth(depth); }
  dispose(): void {
    this.bodies.dispose(); this.boats.dispose(); this.camps.dispose(); this.graves.dispose();
    const all = typeof window !== 'undefined' ? (window as unknown as { __GENESIS_LIFE__?: { all: Crowds[] } }).__GENESIS_LIFE__?.all : undefined;
    if (all && all.includes(this)) all.splice(all.indexOf(this), 1);
  }

  /** a camp sleeper at unit vector u on ground radius g: their bedroll, and their share of the cluster's fire */
  private campSleeper(id: number, ux: number, uy: number, uz: number, g: number, hd: number, R: number): void {
    bodyMatrix(_mat, ux, uy, uz, g, hd, 1);
    this.camps.add('bedroll', _mat, hashFloat(id, 71));
    const key = `${Math.round((ux * R) / CAMP_CELL_M)},${Math.round((uy * R) / CAMP_CELL_M)},${Math.round((uz * R) / CAMP_CELL_M)}`;
    const c = this.campCells.get(key);
    if (c) { c.x += ux; c.y += uy; c.z += uz; c.n++; return; }
    // the first sleeper's front (body Z: the side a sleeper on their side faces), 1.4 m out: a lone sleeper's fire
    this.campCells.set(key, { x: ux, y: uy, z: uz, n: 1, fx: _mat[8], fy: _mat[9], fz: _mat[10], seed: hashFloat(id, 73) });
  }

  /** one fire per camp cluster: at its sleepers' middle, or (one or two sleepers) beside the first, on the ground */
  private campFires(pv: PlanetView, cx: number, cy: number, cz: number): void {
    const R = pv.params.radius;
    for (const c of this.campCells.values()) {
      let x = c.x / c.n, y = c.y / c.n, z = c.z / c.n;
      const off = (c.n < 3 ? 1.4 : 0) / R;
      x += c.fx * off; y += c.fy * off; z += c.fz * off;
      const l = Math.hypot(x, y, z) || 1;
      x /= l; y /= l; z /= l;
      const g = groundHeight(pv.ground, x, y, z);
      if (Math.hypot(x * g - cx, y * g - cy, z * g - cz) > LOD_D[LODS - 1] + 200) continue;
      bodyMatrix(_mat, x, y, z, g, c.seed * Math.PI * 2, 1);
      this.camps.add('fire', _mat, c.seed);
    }
  }
}
