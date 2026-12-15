/**
 * Grid Rush - portal achievements. games/grid-rush/achievements.json is the SAME list (plus points for the seeder);
 * tests/achievements.test.mjs fails if they differ, if a slug is never unlocked here, or if this file unlocks an unknown slug.
 * Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
 *
 * game.js calls the tracker at the real moments of play (race start, kart events, gadget use / hits, finish, Data Duel end,
 * Grand Prix scoring). Everything else is derived here from the game / mode objects, so the game logic is untouched.
 * Cross-race progress (races finished, circuits, chassis, gadgets used) lives in the achievements module's counters, stored
 * under the NEW key "ffg_ach_grid-rush" - no existing save key (callsign, ghosts, settings, records) is touched.
 */
import { ITEMS, TRACKS, VEHICLES, LAPS } from './config.js';

export const ACH_DEFS = [
  { slug: 'first_finish', name: 'Off the Grid', description: 'Finish a race against rivals.', tier: 'bronze', secret: false },
  { slug: 'first_drift', name: 'Drift Kiss', description: 'Hold a drift, then let go to get a drift boost.', tier: 'bronze', secret: false },
  { slug: 'first_gadget', name: 'Tech Toy', description: 'Use a gadget from a Data Orb.', tier: 'bronze', secret: false },
  { slug: 'gadget_hit', name: 'Direct Hit', description: 'Hit a rival with a gadget.', tier: 'bronze', secret: false },
  { slug: 'first_trial', name: 'Chasing Ghosts', description: 'Finish a Time Trial run.', tier: 'bronze', secret: false },
  { slug: 'first_duel', name: 'Duel Debut', description: 'Finish a Data Duel match.', tier: 'bronze', secret: false },
  { slug: 'siphon', name: 'Sticky Fingers', description: "Steal a rival's gadget with the Data Siphon.", tier: 'bronze', secret: true },
  { slug: 'scenic', name: 'Scenic Route', description: 'Finish a race in last place.', tier: 'bronze', secret: true },
  { slug: 'podium', name: 'Podium Spark', description: 'Finish a race in the top three.', tier: 'silver', secret: false },
  { slug: 'win_race', name: 'Grid Crown', description: 'Win a race.', tier: 'silver', secret: false },
  { slug: 'ultra_drift', name: 'Ultra Drift', description: 'Hold a drift long enough to earn an ultra boost.', tier: 'silver', secret: false },
  { slug: 'beat_ghost', name: 'Ghost Buster', description: "Beat your own ghost's time in a Time Trial.", tier: 'silver', secret: false },
  { slug: 'duel_win', name: 'Duel Winner', description: 'Win a Data Duel.', tier: 'silver', secret: false },
  { slug: 'cup_done', name: 'Cup Complete', description: 'Race all five circuits of a Grand Prix.', tier: 'silver', secret: false },
  { slug: 'online_race', name: 'Going Online', description: 'Finish an online race.', tier: 'silver', secret: false },
  { slug: 'races_10', name: 'Regular Racer', description: 'Finish 10 races.', tier: 'silver', secret: false },
  { slug: 'veil_block', name: 'Bounce Back', description: "Let a Static Veil soak up a rival's hit.", tier: 'silver', secret: true },
  { slug: 'clean_race', name: 'Clean Lines', description: 'Finish a race without hitting a hazard or taking a gadget hit.', tier: 'gold', secret: false },
  { slug: 'wire_to_wire', name: 'Wire to Wire', description: 'Be in first place at every lap line and win the race.', tier: 'gold', secret: false },
  { slug: 'drift_12', name: 'Drift King', description: 'Earn 12 drift boosts in a single race.', tier: 'gold', secret: false },
  { slug: 'all_circuits', name: 'World Tour', description: 'Finish a race on each of the five circuits.', tier: 'gold', secret: false },
  { slug: 'all_chassis', name: 'Garage Collector', description: 'Finish a race with each of the six chassis.', tier: 'gold', secret: false },
  { slug: 'gadgets_10', name: 'Full Arsenal', description: 'Use all ten gadgets.', tier: 'gold', secret: false },
  { slug: 'cup_champion', name: 'Grid Champion', description: 'Win a Grand Prix with the most points.', tier: 'gold', secret: false },
  { slug: 'online_win', name: 'Online Champion', description: 'Win an online race against another player.', tier: 'gold', secret: false },
  { slug: 'perfect_cup', name: 'Perfect Cup', description: 'Win all five races of a Grand Prix.', tier: 'diamond', secret: false },
];

const ITEM_IDS = Object.keys(ITEMS);
const TRACK_IDS = Object.keys(TRACKS);
const VEHICLE_IDS = Object.keys(VEHICLES);
const FULL = (n) => (1 << n) - 1;

export function createTracker(ach) {
  let m = null; // the race in progress

  // OR a bit into a persisted mask counter; true once every bit of `n` is set
  function markBit(key, i, n) {
    if (i < 0) return false;
    ach.setMax(key, ach.get(key) | (1 << i));
    return (ach.get(key) & FULL(n)) === FULL(n);
  }

  function raceStart(game) {
    m = { kind: game.mode ? game.mode.id : 'race', hits: 0, drifts: 0, lead: [], lastLap: 1, done: false };
  }

  // once per sim step: record whether the player is in first place each time they cross a lap line
  function step(game) {
    const p = game.player;
    if (!m || !p || game.phase !== 'racing' || p.finished || !p.lapMax) return;
    if (p.lapMax > m.lastLap && p.lapMax <= LAPS) {
      m.lastLap = p.lapMax;
      m.lead.push(game.placeOf(p) === 1);
    }
  }

  // the player's kart events (shared integrateKart event object, read immediately)
  function onDrive(game, ev) {
    if (!m || !ev || !(ev.miniBoost > 0)) return;
    ach.unlock('first_drift');
    if (ev.miniBoost > 0.8) ach.unlock('ultra_drift');
    m.drifts += 1;
    if (m.drifts >= 12) ach.unlock('drift_12');
  }

  // any racer used a gadget. veilBefore = the player's Static Veil was up before the use.
  function onGadget(game, racer, gadgetId, result, veilBefore) {
    const me = game.player;
    if (!m || !me || !result) return;
    const events = result.events || [];
    if (racer === me) {
      ach.unlock('first_gadget');
      if (markBit('gadgets_used', ITEM_IDS.indexOf(gadgetId), ITEM_IDS.length)) ach.unlock('gadgets_10');
      if (events.some((e) => e.kind === 'hit' && e.by === me.id)) ach.unlock('gadget_hit');
      if (gadgetId === 'data_siphon' && racer.item) ach.unlock('siphon');
    } else {
      if (events.some((e) => e.kind === 'hit' && e.to === me.id)) m.hits += 1;
      if (veilBefore && !me.veil) ach.unlock('veil_block');
    }
  }

  // a Pulse Mine went off on `victim` (res = applyStun result)
  function onMine(game, victim, ownerId, res) {
    const me = game.player;
    if (!m || !me) return;
    if (victim === me) {
      if (res === 'hit') m.hits += 1;
      else if (res === 'blocked') ach.unlock('veil_block');
    } else if (ownerId === me.id && res === 'hit') ach.unlock('gadget_hit');
  }

  // the player clipped a track hazard
  function onHazard() {
    if (m) m.hits += 1;
  }

  // the player crossed the finish line of a lap race (Launch Grid, Grand Prix, Time Trial, online)
  function onPlayerFinish(game, racer) {
    if (!m || m.done || !racer) return;
    m.done = true;
    const mode = game.mode;
    if (m.kind === 'time_trial') {
      ach.unlock('first_trial');
      const s = mode && mode._summary;
      if (s && s.prev != null && s.time < s.prev) ach.unlock('beat_ghost');
      return;
    }
    const place = game.finishedOrder.indexOf(racer.id) + 1;
    ach.unlock('first_finish');
    if (ach.bump('races') >= 10) ach.unlock('races_10');
    if (place >= 1 && place <= 3) ach.unlock('podium');
    if (place === 1) ach.unlock('win_race');
    if (place === game.racers.length && place > 1) ach.unlock('scenic');
    const trackId = (game.track && game.track.def && game.track.def.id) || game.trackId;
    if (markBit('circuits_done', TRACK_IDS.indexOf(trackId), TRACK_IDS.length)) ach.unlock('all_circuits');
    const vid = racer.vehicle && racer.vehicle.id;
    if (markBit('chassis_done', VEHICLE_IDS.indexOf(vid), VEHICLE_IDS.length)) ach.unlock('all_chassis');
    if (m.hits === 0) ach.unlock('clean_race');
    m.lead.push(place === 1);
    if (place === 1 && m.lead.length >= LAPS && m.lead.every(Boolean)) ach.unlock('wire_to_wire');
    if (m.kind === 'online') {
      ach.unlock('online_race');
      if (place === 1 && mode && mode.roster && mode.roster.length >= 2) ach.unlock('online_win');
    }
  }

  // endRace(): the Data Duel (battle arena) is decided by its own rules, not by a finish line
  function onEndRace(game) {
    if (!m || m.done || m.kind !== 'battle') return;
    m.done = true;
    ach.unlock('first_duel');
    const w = game.mode && game.mode.winner;
    if (w && game.player && w.id === game.player.id) ach.unlock('duel_win');
  }

  // after the Grand Prix scored the race (mode.checkEnd)
  function onSettled(game) {
    const mode = game.mode;
    const s = mode && mode.id === 'grand_prix' && mode.series;
    if (!s || !s.scored || s.index < s.order.length - 1) return;
    ach.unlock('cup_done');
    const top = mode._standings(s)[0];
    if (top && top.id === 'local') ach.unlock('cup_champion');
    if ((s.wins.local || 0) >= s.order.length) ach.unlock('perfect_cup');
  }

  return { raceStart, step, onDrive, onGadget, onMine, onHazard, onPlayerFinish, onEndRace, onSettled };
}
