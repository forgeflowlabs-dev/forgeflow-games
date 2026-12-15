/**
 * DEWPOINT - portal achievements. games/dewpoint/achievements.json is the SAME list (plus points for the seeder);
 * tests/achievements.test.js fails if they differ, if a slug is never unlocked here, or if this file unlocks an unknown slug.
 * Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
 *
 * main.js feeds the tracker the sim's own events while a level is being played (shard, form, special, burst, respawn),
 * the completed-level result, and a `sync()` of the save at boot and after each level (so progress an old save already
 * holds is credited). The save is only READ here: its published save key is untouched. Cross-level counters
 * (clean finishes, levels finished) live in the achievements module's NEW key "ffg_ach_dewpoint".
 */
import { SHARDS_PER_LEVEL } from './save.js';

export const ACH_DEFS = [
  { slug: 'first_level', name: 'First Drop', description: 'Finish a level.', tier: 'bronze', secret: false },
  { slug: 'first_shard', name: 'Glaze Glint', description: 'Pick up a glaze shard.', tier: 'bronze', secret: false },
  { slug: 'first_ice', name: 'Cold Snap', description: 'Turn into ice.', tier: 'bronze', secret: false },
  { slug: 'first_steam', name: 'Rising Mist', description: 'Turn into steam.', tier: 'bronze', secret: false },
  { slug: 'first_film', name: 'Thin Skin', description: 'Flatten into film.', tier: 'bronze', secret: false },
  { slug: 'first_douse', name: 'Out Like a Light', description: 'Douse an ember with water.', tier: 'bronze', secret: false },
  { slug: 'first_pane', name: 'Glass Act', description: 'Smash a cracked glass pane.', tier: 'bronze', secret: false },
  { slug: 'first_cinder', name: 'Live Coal', description: 'Finish a level on the Lit Road.', tier: 'bronze', secret: false },
  { slug: 'wrong_element', name: 'Wrong Kind of Wet', description: 'Get put out by water while playing Cinder.', tier: 'bronze', secret: true },
  { slug: 'four_forms', name: 'Shape of Water', description: 'Turn into ice, steam and film as Mote.', tier: 'silver', secret: false },
  { slug: 'four_flames', name: 'Shape of Fire', description: 'Turn into a blaze, smoke and a spark as Cinder.', tier: 'silver', secret: false },
  { slug: 'flare', name: 'Updraft', description: "Use the blaze's flare to push higher in the air.", tier: 'silver', secret: false },
  { slug: 'kindle', name: 'Kindled', description: 'Set a piece of wood alight.', tier: 'silver', secret: false },
  { slug: 'sprout', name: 'Green Thumb', description: 'Water a sprout so it grows.', tier: 'silver', secret: false },
  { slug: 'no_death', name: 'Steady Hands', description: 'Finish a level without respawning.', tier: 'silver', secret: false },
  { slug: 'water_6', name: 'Halfway Down the Wet Road', description: 'Finish 6 levels of the Wet Road.', tier: 'silver', secret: false },
  { slug: 'fire_6', name: 'Halfway Down the Lit Road', description: 'Finish 6 levels of the Lit Road.', tier: 'silver', secret: false },
  { slug: 'determined', name: 'Never Say Die', description: 'Finish a level after respawning 10 times or more.', tier: 'silver', secret: true },
  { slug: 'wet_road', name: 'Wet Road Walked', description: 'Finish all 12 levels of the Wet Road.', tier: 'gold', secret: false },
  { slug: 'lit_road', name: 'Lit Road Walked', description: 'Finish all 12 levels of the Lit Road.', tier: 'gold', secret: false },
  { slug: 'clean_run', name: 'Spotless Run', description: 'Finish a level in one go with no respawns and all 3 shards.', tier: 'gold', secret: false },
  { slug: 'steady_ten', name: 'Ten Clean Finishes', description: 'Finish 10 levels without respawning.', tier: 'gold', secret: false },
  { slug: 'shards_36', name: 'Shard Hoard', description: 'Hold 36 glaze shards.', tier: 'gold', secret: false },
  { slug: 'plays_25', name: 'Kiln Regular', description: 'Finish 25 levels (replays count).', tier: 'gold', secret: false },
  { slug: 'all_shards', name: 'Every Last Shard', description: 'Hold all 72 glaze shards across both roads.', tier: 'diamond', secret: false },
];

const WATER_BITS = { ice: 1, steam: 2, film: 4 };
const FIRE_BITS = { blaze: 1, smoke: 2, spark: 4 };

/**
 * ach  - the achievements module (unlock / bump / get / setMax)
 * opts - { save, ids }: save.data.levels[id] = { done, shards }, ids = { water: [...], fire: [...] } (the registered level ids)
 */
export function createTracker(ach, opts) {
  const save = opts.save, ids = opts.ids;
  const levels = () => (save && save.data && save.data.levels) || {};
  const mask = (key, bit, all) => { ach.setMax(key, ach.get(key) | bit); return (ach.get(key) & all) === all; };

  /** Credit what the save already holds (levels done, shards held). Safe to call any time; unlocking is idempotent. */
  function sync() {
    const L = levels();
    const done = (list) => list.filter((id) => L[id] && L[id].done).length;
    const w = done(ids.water), f = done(ids.fire);
    if (w + f >= 1) ach.unlock('first_level');
    if (f >= 1) ach.unlock('first_cinder');
    if (w >= 6) ach.unlock('water_6');
    if (f >= 6) ach.unlock('fire_6');
    if (ids.water.length && w >= ids.water.length) ach.unlock('wet_road');
    if (ids.fire.length && f >= ids.fire.length) ach.unlock('lit_road');
    let shards = 0;
    for (const id of [...ids.water, ...ids.fire]) shards += L[id] && Array.isArray(L[id].shards) ? L[id].shards.length : 0;
    if (shards >= 1) ach.unlock('first_shard');
    if (shards >= 36) ach.unlock('shards_36');
    if (shards >= (ids.water.length + ids.fire.length) * SHARDS_PER_LEVEL && shards > 0) ach.unlock('all_shards');
  }

  /** One sim event while a level is being played. */
  function event(e, sim) {
    if (!e) return;
    const element = sim && sim.element ? sim.element.id : 'water';
    switch (e.type) {
      case 'shard': ach.unlock('first_shard'); break;
      case 'form':
        if (e.cause !== 'player') break;
        if (element === 'water' && WATER_BITS[e.to]) {
          if (e.to === 'ice') ach.unlock('first_ice');
          else if (e.to === 'steam') ach.unlock('first_steam');
          else ach.unlock('first_film');
          if (mask('water_forms', WATER_BITS[e.to], 7)) ach.unlock('four_forms');
        } else if (element === 'fire' && FIRE_BITS[e.to]) {
          if (mask('fire_forms', FIRE_BITS[e.to], 7)) ach.unlock('four_flames');
        }
        break;
      case 'special': if (e.name === 'flare') ach.unlock('flare'); break;
      case 'burst':
        if (e.kind === 'douse') ach.unlock('first_douse');
        else if (e.kind === 'pane') ach.unlock('first_pane');
        else if (e.kind === 'sprout') ach.unlock('sprout');
        else if (e.kind === 'woodlight') ach.unlock('kindle');
        break;
      case 'respawn': if (e.cause === 'water' && element === 'fire') ach.unlock('wrong_element'); break;
      default: break;
    }
  }

  /** A registered level was completed (call AFTER the save recorded it). e = the sim's 'complete' event. */
  function complete(sim, e) {
    ach.unlock('first_level');
    if (sim && sim.element && sim.element.id === 'fire') ach.unlock('first_cinder');
    if (ach.bump('plays') >= 25) ach.unlock('plays_25');
    if (e.deaths === 0) {
      ach.unlock('no_death');
      if (ach.bump('clean') >= 10) ach.unlock('steady_ten');
      if (Array.isArray(e.shards) && e.shards.length >= SHARDS_PER_LEVEL) ach.unlock('clean_run');
    }
    if (e.deaths >= 10) ach.unlock('determined');
    sync();
  }

  return { sync, event, complete };
}
