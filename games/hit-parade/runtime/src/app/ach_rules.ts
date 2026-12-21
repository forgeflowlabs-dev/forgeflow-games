// HIT PARADE - which achievement a moment of play earns. DOM-free: game.ts feeds in sim events / round + bout results of the
// LOCAL player and this calls sink.unlock(slug) (ui/ffg_achievements.js: remembers it on this device, posts forgeflow:achievement
// to the portal for a signed-in player, idempotent per slug). Counters ("50 wins", "10 training hits", per-fighter sets) live in
// the sink's own counters (key ffg_ach_hit-parade), never in the published save (hitparade.save.v1 is untouched).
// Tested slug by slug in _harness/probe_achievements.ts.

import { EV, EV3D } from '../core/sim/events.ts';

/** the part of ui/ffg_achievements.js this module uses */
export interface AchSink {
  unlock(slug: string): boolean;
  get(key: string): number;
  bump(key: string, n?: number): number;
}

/** the playable contestants, in a fixed order (bit i of the *_mask counters); THE FREAK and RICKY MARQUEE are the unlockable pair */
export const ROSTER = ['johnny', 'patch', 'bruno', 'zambini', 'krane', 'lotus', 'boneyard', 'spin', 'gazza', 'rerun'] as const;

export const ALL: readonly string[] = [
  'first_hit', 'first_block', 'first_win', 'first_throw', 'first_splat', 'first_super', 'training_10', 'time_out',
  'combo_5', 'perfect_parry', 'back_hit', 'perfect_round', 'pilot_clear', 'online_win', 'heckler_5', 'goons_8', 'showboat',
  'combo_8', 'season_clear', 'beat_freak', 'perfect_bout', 'wins_50', 'full_roster', 'host_suit', 'hard_season', 'all_seasons',
];

export interface Ev { type: number; a: number; b: number }
export interface Round { winner: 0 | 1 | -1; how: 'ko' | 'time' | 'perfect' | 'double' | 'draw' }
export interface BoutCtx {
  mode: string;               // 'versus' | 'arcade' | 'training' | 'online' | 'brawl' | 'heckler'
  local: 0 | 1;               // the sim slot of the human whose achievements these are
  online: boolean;
  /** the other side is a computer-run opponent (versus Solo); false for two people on one screen */
  opponentIsComputer: boolean;
  fighter: string;            // the local player's fighter id
}

const FULL = (1 << ROSTER.length) - 1;

export class AchTracker {
  private ctx: BoutCtx | null = null;
  private taunts = 0;
  private goons = 0;
  private heckles = 0;

  private readonly sink: AchSink;
  constructor(sink: AchSink) { this.sink = sink; }

  /** a fresh bout begins: the per-bout counters reset */
  startBout(ctx: BoutCtx): void { this.ctx = ctx; this.taunts = 0; this.goons = 0; this.heckles = 0; }
  endBout(): void { this.ctx = null; }

  /** a win over a real opponent counts (not Training / the bonus rounds / two people on one screen) */
  private opposed(c: BoutCtx): boolean {
    if (c.mode === 'online') return true;
    if (c.mode === 'arcade') return true;
    return c.mode === 'versus' && c.opponentIsComputer;
  }

  /** a sim event of the live bout (each event once; game.ts dedupes) */
  onEvent(e: Ev): void {
    const c = this.ctx;
    if (!c) return;
    const me = c.local, other = 1 - c.local;
    const u = (s: string): void => { this.sink.unlock(s); };
    switch (e.type) {
      case EV.HIT:
        if (e.a === me) {
          u('first_hit');
          if (c.mode === 'training' && this.sink.bump('training_hits') >= 10) u('training_10');
        }
        break;
      case EV.BLOCK: if (e.b === me) u('first_block'); break;
      case EV.THROW: if (e.a === me) u('first_throw'); break;
      case EV.WALL_SPLAT: if (e.a === other) u('first_splat'); break;     // a = the victim
      case EV.SUPER_FREEZE: if (e.a === me) u('first_super'); break;
      case EV.PERFECT_PARRY:                                              // a attacker, b the parrier
        if (e.b === me) u('perfect_parry');
        if (c.mode === 'heckler' && e.a === 2 && e.b === me && ++this.heckles >= 5) u('heckler_5');
        break;
      case EV3D.BACK_HIT: if (e.a === me) u('back_hit'); break;
      case EV.TAUNT: if (e.a === me) this.taunts++; break;
      case EV.GOON_DOWN: if (c.mode === 'brawl' && ++this.goons >= 8) u('goons_8'); break;
      case EV.PARRY:
        if (c.mode === 'heckler' && e.a === 2 && e.b === me && ++this.heckles >= 5) u('heckler_5');   // a = 2: a thrown crowd object
        break;
      default: break;
    }
  }

  /** the local fighter's live combo count (hits this fighter is currently landing) */
  onCombo(combo: number): void {
    if (combo >= 5) this.sink.unlock('combo_5');
    if (combo >= 8) this.sink.unlock('combo_8');
  }

  /** a round just ended (BoutStats.rounds last entry) */
  onRound(r: Round): void {
    const c = this.ctx;
    if (!c || !this.opposed(c) || r.winner !== c.local) return;
    if (r.how === 'perfect') this.sink.unlock('perfect_round');
    if (r.how === 'time') this.sink.unlock('time_out');
  }

  /**
   * The bout's verdict. reason null = a normal result; draws, forfeits and disconnects never count as a win.
   * seasonKind = the ladder slot kind of a Season bout ('bout' | 'rival' | 'miniboss' | 'boss' | ...).
   */
  onFinish(r: { winner: -1 | 0 | 1; reason: 'draw' | 'disconnect' | 'forfeit' | null; rounds: readonly Round[]; seasonKind?: string }): void {
    const c = this.ctx;
    if (!c || r.reason !== null || r.winner !== c.local || !this.opposed(c)) return;
    const s = this.sink;
    s.unlock('first_win');
    if (s.bump('wins') >= 50) s.unlock('wins_50');
    if (c.mode === 'online') s.unlock('online_win');
    const i = (ROSTER as readonly string[]).indexOf(c.fighter);
    if (i >= 0) {
      const bit = 1 << i;
      if (!(s.get('won_mask') & bit)) s.bump('won_mask', bit);
      if ((s.get('won_mask') & FULL) === FULL) s.unlock('full_roster');
    }
    if (c.fighter === 'ricky') s.unlock('host_suit');
    if (this.taunts >= 5) s.unlock('showboat');
    if (c.mode === 'arcade' && r.seasonKind === 'miniboss') s.unlock('beat_freak');
    if ((c.mode === 'arcade' || c.mode === 'online') && r.rounds.length >= 2 && r.rounds.every((x) => x.winner === c.local && x.how === 'perfect')) s.unlock('perfect_bout');
  }

  /** a Season / Pilot ladder was cleared (save.recordClear). difficulty = the ladder shift -2 / 0 / +2. */
  onSeasonClear(r: { fighter: string; length: 'season' | 'pilot'; difficulty: number }): void {
    const s = this.sink;
    if (r.length === 'pilot') { s.unlock('pilot_clear'); return; }
    s.unlock('season_clear');
    if (r.difficulty >= 2) s.unlock('hard_season');
    const i = (ROSTER as readonly string[]).indexOf(r.fighter);
    if (i >= 0) {
      const bit = 1 << i;
      if (!(s.get('clear_mask') & bit)) s.bump('clear_mask', bit);
      if ((s.get('clear_mask') & FULL) === FULL) s.unlock('all_seasons');
    }
  }
}
