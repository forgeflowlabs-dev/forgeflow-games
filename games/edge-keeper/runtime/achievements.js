/**
 * Edge Keeper - portal achievements. games/edge-keeper/achievements.json is the SAME list (plus points for the seeder);
 * selftest-achievements.mjs fails if they differ, if a slug is never unlocked here, or if this file unlocks an unknown slug.
 * Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
 *
 * The tracker is fed the match state once per frame (host / local: right after stepMatch; online guest: after applySnap).
 * It reads the events of that step plus state differences (lives, kills, dead, winner), so it also works for an online
 * guest, whose event list is only the last network snapshot. Progress that spans matches (wins, matches played, which
 * hazard kinds / caches you used) lives in the achievements module's counters, stored under the NEW key
 * "ffg_ach_edge-keeper" - no existing save key is touched.
 */
import { CFG } from './config.js';

export const ACH_DEFS = [
  { slug: 'first_catch', name: 'First Catch', description: 'Catch a ball on your paddle.', tier: 'bronze', secret: false },
  { slug: 'first_ko', name: 'Wall Breaker', description: 'Knock a rival out of the match.', tier: 'bronze', secret: false },
  { slug: 'first_win', name: 'Last Wall Standing', description: 'Win a match.', tier: 'bronze', secret: false },
  { slug: 'first_sabotage', name: 'Sore Loser', description: 'Place a hazard after your wall is gone.', tier: 'bronze', secret: false },
  { slug: 'first_cache', name: 'Cache Raider', description: 'Claim a prize cache from the spinning core in Arena.', tier: 'bronze', secret: false },
  { slug: 'couch_rival', name: 'Couch Rivals', description: 'Play a Local 2P match through to the end.', tier: 'bronze', secret: false },
  { slug: 'online_debut', name: 'Going Online', description: 'Start a match in an online room.', tier: 'bronze', secret: false },
  { slug: 'first_out', name: 'Early Shower', description: 'Be the very first player knocked out of a match.', tier: 'bronze', secret: true },
  { slug: 'rally_10', name: 'In the Groove', description: 'Catch 10 balls in a row without breaking your wall.', tier: 'silver', secret: false },
  { slug: 'ko_3', name: 'Triple Break', description: 'Knock out 3 rivals in a single match.', tier: 'silver', secret: false },
  { slug: 'win_classic', name: 'Octagon Champion', description: 'Win a Classic match.', tier: 'silver', secret: false },
  { slug: 'toolkit', name: 'Full Toolkit', description: 'Place a bumper, a warp and a spinner.', tier: 'silver', secret: false },
  { slug: 'caches_all', name: 'Prize Hunter', description: 'Claim a surge, a wide paddle and a split cache.', tier: 'silver', secret: false },
  { slug: 'online_win', name: 'Online Champion', description: 'Win an online match.', tier: 'silver', secret: false },
  { slug: 'matches_10', name: 'Regular', description: 'Finish 10 matches.', tier: 'silver', secret: false },
  { slug: 'sprung', name: 'Sprung', description: 'Claim a trap cache by mistake.', tier: 'silver', secret: true },
  { slug: 'rally_25', name: 'Unbreakable Rally', description: 'Catch 25 balls in a row without breaking your wall.', tier: 'gold', secret: false },
  { slug: 'ko_4', name: 'Wrecking Crew', description: 'Knock out 4 rivals in a single match.', tier: 'gold', secret: false },
  { slug: 'win_arena', name: 'Arena Champion', description: 'Win an Arena match.', tier: 'gold', secret: false },
  { slug: 'untouched', name: 'Untouched', description: 'Win a match without losing a single life.', tier: 'gold', secret: false },
  { slug: 'wins_10', name: 'Ten Walls', description: 'Win 10 matches.', tier: 'gold', secret: false },
  { slug: 'last_life', name: 'Hanging On', description: 'Win a match on your very last life.', tier: 'gold', secret: true },
  { slug: 'arena_untouched', name: 'Spotless Arena', description: 'Win an Arena match without losing a single life.', tier: 'diamond', secret: false },
  { slug: 'wins_25', name: 'Edge Legend', description: 'Win 25 matches.', tier: 'diamond', secret: false },
];

const PRIZE_BIT = { surge: 1, wide: 2, split: 4 };
const KIND_BIT = { peg: 1, well: 2, spin: 4 };

export function createTracker(ach) {
  let m = null;

  function start(state, meta) {
    meta = meta || {};
    const you = state.players[state.youId];
    m = {
      online: !!meta.online,
      lives: you ? you.lives : CFG.lives,
      kos: you ? you.kills : 0,
      dead: !!(you && you.dead),
      rally: 0,
      ended: false,
    };
    if (m.online) ach.unlock('online_debut');
  }

  function mask(key, bit, all) {
    const next = ach.get(key) | bit;
    ach.setMax(key, next);
    return (ach.get(key) & all) === all;
  }

  function frame(state) {
    if (!m || m.ended || !state) return;
    const you = state.players[state.youId];
    if (!you) return;
    for (const ev of state.events || []) {
      if (ev.type === 'hit' && ev.id === state.youId) {
        ach.unlock('first_catch');
        m.rally += 1;
        if (m.rally >= 10) ach.unlock('rally_10');
        if (m.rally >= 25) ach.unlock('rally_25');
      } else if (ev.type === 'place' && ev.by === state.youId) {
        ach.unlock('first_sabotage');
        if (KIND_BIT[ev.kind] && mask('hazard_kinds', KIND_BIT[ev.kind], 7)) ach.unlock('toolkit');
      } else if (ev.type === 'cache-claim' && ev.by === state.youId) {
        if (ev.trap) ach.unlock('sprung');
        else {
          ach.unlock('first_cache');
          if (PRIZE_BIT[ev.k] && mask('cache_prizes', PRIZE_BIT[ev.k], 7)) ach.unlock('caches_all');
        }
      }
    }
    if (you.lives < m.lives) m.rally = 0;
    m.lives = you.lives;
    if (you.kills > m.kos) {
      m.kos = you.kills;
      ach.unlock('first_ko');
      if (m.kos >= 3) ach.unlock('ko_3');
      if (m.kos >= 4) ach.unlock('ko_4');
    }
    if (you.dead && !m.dead) {
      m.dead = true;
      if (state.players.filter((p) => p.dead).length === 1) ach.unlock('first_out');
    }
  }

  function end(state) {
    if (!m || m.ended || !state || state.phase !== 'over') return;
    // A match skipped from the sabotage screen is not a finished match: the polygon still has 2+ walls.
    if (state.alive > 1) return;
    m.ended = true;
    const you = state.players[state.youId];
    if (state.p2Id >= 0) ach.unlock('couch_rival');
    if (ach.bump('matches') >= 10) ach.unlock('matches_10');
    const w = state.winner;
    if (!w || w.id !== state.youId || !you || you.dead) return;
    ach.unlock('first_win');
    if (state.mode === 'classic') ach.unlock('win_classic');
    if (state.mode === 'arena') ach.unlock('win_arena');
    if (m.online) ach.unlock('online_win');
    const wins = ach.bump('wins');
    if (wins >= 10) ach.unlock('wins_10');
    if (wins >= 25) ach.unlock('wins_25');
    if (you.lives >= CFG.lives) {
      ach.unlock('untouched');
      if (state.mode === 'arena') ach.unlock('arena_untouched');
    }
    if (you.lives === 1) ach.unlock('last_life');
  }

  return { start, frame, end };
}
