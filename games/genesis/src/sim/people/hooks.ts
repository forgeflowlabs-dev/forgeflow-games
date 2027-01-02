// GENESIS — the god layer's hooks into the peoples' decisions (CONTRACT.md §11.1): a POSSESSED person does what the
// player orders (god/possess.ts), a DISCIPLE carries its god's will before its own wants (god/disciples.ts), and a
// person held by the hand or flying through the air makes no decisions until set down (god/hand.ts). The god layer
// fills these in at load; the peoples code never imports the god layer (no import cycle).

import type { PCtx } from './ctx.ts';
import type { TaskSpec } from './tasks.ts';
import type { Settlement } from './state.ts';

export const godHooks: {
  /** the next order of a possessed agent (null: stand and wait) */
  possessed: ((x: PCtx, s: number) => TaskSpec | null) | null;
  /** a disciple's task by its standing order (null: live as usual this turn) */
  disciple: ((x: PCtx, s: number, st: Settlement | undefined, night: boolean) => TaskSpec | null) | null;
  /** is this agent in the god's hand or in flight (no decisions) */
  held: ((x: PCtx, s: number) => boolean) | null;
  /**
   * additive (SIM phase 4, space/ships.ts): the task of an agent enlisted for a ship (mission id −ship id: building,
   * fuelling or crewing it at the pad); null lets it live as usual this turn
   */
  crew: ((x: PCtx, s: number, st: Settlement | undefined) => TaskSpec | null) | null;
  /**
   * additive (LIVING RELATIONSHIP, god/relationship.ts): the people and their god in a settled agent's decision — prayer
   * from faith and hardship (U is decide.ts's utility table, C its candidate indices: adjusted in place), shelter from a
   * storm, an evacuation, evening worship, a pilgrimage, a prophet's preaching. A task returned is started at once.
   */
  relation: ((x: PCtx, s: number, st: Settlement, U: Float64Array, C: Readonly<Record<string, number>>, night: boolean) => TaskSpec | null) | null;
  /** additive (LIVING RELATIONSHIP): the worship a finished prayer / worship / sermon yields (null: the old rule) */
  worship: ((x: PCtx, s: number, st: Settlement, kind: number) => number) | null;
  /** additive (LIVING RELATIONSHIP): a settlement raises a temple only where faith and loyalty hold (else a shrine) */
  templeWanted: ((x: PCtx, st: Settlement) => boolean) | null;
  /**
   * additive (LIVING RELATIONSHIP, god/wrath.ts): the scale on harm done now by the people code's own area harm (an
   * impact's blast, people.ts harmArea / damageArea) — L lethality, R reach, B on buildings — inside a god's act sent with a wrath; null
   * outside one (nature's harm, its own law alone)
   */
  harmScale: (() => { L: number; R: number; B: number; w: number } | null) | null;
  /** additive (LIVING RELATIONSHIP, god/regard.ts): a person of settlement sid was killed by the act in progress */
  noteDeath: ((planet: number, sid: number) => void) | null;
  /** additive (stage 1, god/mercy.ts): this death would be one more than the god's act over the town may take — it is stayed */
  stay?: ((x: PCtx, s: number, cause: number) => boolean) | null;
  /** additive (stage 1, god/mercy.ts): this pack hurt that person (before they may die of it) */
  mauled?: ((x: PCtx, s: number, by: number | undefined) => void) | null;
  /** additive (stage 1, god/mercy.ts): this roof would be one more than the god's free acts may bring down — it stands, cracked */
  stayRuin?: ((x: PCtx, sid: number, why: string, pos: ArrayLike<number>) => boolean) | null;
  /** additive (stage 1, audit G6): a building of settlement sid was brought down by the act in progress */
  noteRuined?: ((planet: number, sid: number) => void) | null;
  /**
   * additive (ARC §10 r2 #5, god/relationship.ts): an evacuation order a person on a mission must heed — standing in the
   * danger, bound for or returning to a town under an order, or walking into one — as the evacuation task (null none).
   * `pressing` is the strongest of thirst, hunger and cold (decide.ts): above 3 the body comes first unless they must
   * flee (weariness does not count: the tired are walked out and sleep beyond the danger).
   */
  missionEvacuate: ((x: PCtx, s: number, home: Settlement | undefined, away: boolean, pressing: number, flee: boolean, tired: boolean) => TaskSpec | null) | null;
} = { possessed: null, disciple: null, held: null, crew: null, relation: null, worship: null, templeWanted: null, harmScale: null, noteDeath: null, missionEvacuate: null };
