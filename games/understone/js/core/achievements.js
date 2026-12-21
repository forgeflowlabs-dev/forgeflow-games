// Understone — portal achievements (pure rules; no DOM, no game object).
//   c = lifetime counters kept on this device by the portal helper (ffg_achievements.js bump/get)
//   s = a snapshot of the current world, built by ach_glue.js (see snapshot()).
// Slugs here MUST equal games/understone/achievements.json (selftest_ach.mjs checks it, and that every slug can unlock).
export const BOSSES = ['kingSlime', 'eyeOfCthulhu', 'eaterHead', 'queenBee', 'cairnwarden', 'sporemother', 'wallOfFlesh'];
// the residents that can live in a player's town (npc.js arrival table). All seven present at once = a full town.
export const TOWN_TYPES = ['merchant', 'nurse', 'demolitionist', 'blacksmith', 'armsDealer', 'wizard', 'dryad'];
// depth bands as a fraction of world height (config.js LAYERS): cavern 0.42, underworld 0.88
export const DEPTH = { cavern: 0.42, underworld: 0.88 };
const N = (v) => (Number.isFinite(v) ? v : 0);
const boss = (s, k) => !!(s.defeated && s.defeated[k]);

export const ACHIEVEMENTS = [
  // ---- bronze: first times
  { id: 'first_ore', name: 'Glint in the Rock', desc: 'Mine your first ore.', tier: 'bronze', check: (c) => N(c.ores) >= 1 },
  { id: 'first_craft', name: 'Workbench Hero', desc: 'Craft your first item.', tier: 'bronze', check: (c) => N(c.crafts) >= 1 },
  { id: 'first_kill', name: 'First Blood', desc: 'Defeat your first monster.', tier: 'bronze', check: (c) => N(c.kills) >= 1 },
  { id: 'first_catch', name: 'Something\'s Biting', desc: 'Catch your first fish.', tier: 'bronze', check: (c, s) => N(s.fishCaught) >= 1 },
  { id: 'first_block', name: 'Foundation Stone', desc: 'Place your first block.', tier: 'bronze', check: (c) => N(c.placed) >= 1 },
  { id: 'first_potion', name: 'Bottoms Up', desc: 'Drink your first potion.', tier: 'bronze', check: (c) => N(c.potions) >= 1 },
  { id: 'first_ruin', name: 'Down the Hole', desc: 'Discover your first underground structure.', tier: 'bronze', check: (c, s) => N(s.dungeonsFound) >= 1 },
  { id: 'deep_dig', name: 'Going Under', desc: 'Dig down into the caverns.', tier: 'bronze', check: (c, s) => N(s.depth) >= DEPTH.cavern },
  { id: 'first_death', name: 'Respawn Day', desc: 'Fall in battle for the first time.', tier: 'bronze', secret: true, check: (c) => N(c.deaths) >= 1 },
  // ---- silver
  { id: 'slayer_100', name: 'Hundred Heads', desc: 'Defeat 100 monsters.', tier: 'silver', check: (c) => N(c.kills) >= 100 },
  { id: 'miner_500', name: 'Tunnel Vision', desc: 'Break 500 blocks.', tier: 'silver', check: (c) => N(c.mined) >= 500 },
  { id: 'angler_20', name: 'Patient Angler', desc: 'Catch 20 fish in one world.', tier: 'silver', check: (c, s) => N(s.fishCaught) >= 20 },
  { id: 'builder_300', name: 'Block by Block', desc: 'Place 300 blocks.', tier: 'silver', check: (c) => N(c.placed) >= 300 },
  { id: 'ruins_5', name: 'Delver', desc: 'Discover 5 underground structures in one world.', tier: 'silver', check: (c, s) => N(s.dungeonsFound) >= 5 },
  { id: 'king_slime', name: 'Crown Crusher', desc: 'Defeat King Slime.', tier: 'silver', check: (c, s) => boss(s, 'kingSlime') },
  { id: 'eye_of_cthulhu', name: 'Stare Down', desc: 'Defeat the Eye of Cthulhu.', tier: 'silver', check: (c, s) => boss(s, 'eyeOfCthulhu') },
  { id: 'blood_moon', name: 'Red Night', desc: 'Live through the rising of a Blood Moon.', tier: 'silver', secret: true, check: (c) => N(c.bloodMoons) >= 1 },
  { id: 'starfall', name: 'Starfall', desc: 'Pick up Starmetal from a fallen comet.', tier: 'silver', secret: true, check: (c, s) => !!s.hasStarmetal },
  // ---- gold: real progress
  { id: 'eater_of_worlds', name: 'Wormbane', desc: 'Defeat the Eater of Worlds.', tier: 'gold', check: (c, s) => boss(s, 'eaterHead') },
  { id: 'queen_bee', name: 'Hive Breaker', desc: 'Defeat the Queen Bee.', tier: 'gold', check: (c, s) => boss(s, 'queenBee') },
  { id: 'cairnwarden', name: 'Cairn Cracked', desc: 'Defeat the Cairnwarden.', tier: 'gold', check: (c, s) => boss(s, 'cairnwarden') },
  { id: 'sporemother', name: 'Rot Cleared', desc: 'Defeat the Sporemother.', tier: 'gold', check: (c, s) => boss(s, 'sporemother') },
  { id: 'wall_of_flesh', name: 'Flesh Wall Falls', desc: 'Defeat the Wall of Flesh.', tier: 'gold', check: (c, s) => boss(s, 'wallOfFlesh') },
  { id: 'hellbound', name: 'Scorched Soles', desc: 'Reach the underworld.', tier: 'gold', check: (c, s) => N(s.depth) >= DEPTH.underworld },
  // ---- diamond
  { id: 'all_bosses', name: 'Understone Legend', desc: 'Defeat all seven bosses in one world.', tier: 'diamond', check: (c, s) => BOSSES.every((b) => boss(s, b)) },
  { id: 'full_town', name: 'Bustling Town', desc: 'Have all seven town residents living in your world at once.', tier: 'diamond', check: (c, s) => TOWN_TYPES.every((t) => (s.townTypes || []).includes(t)) },
];

const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
/** the list the portal helper wants: [{slug,name,description,tier,points,secret}] */
export const ACH_DEFS = ACHIEVEMENTS.map((a) => ({ slug: a.id, name: a.name, description: a.desc, tier: a.tier, points: POINTS[a.tier], secret: !!a.secret }));

/** slugs earned by these counters + this world (the helper de-duplicates, so listing already-earned ones is harmless) */
export function evaluate(c, s) {
  const out = [];
  for (const a of ACHIEVEMENTS) { try { if (a.check(c || {}, s || {})) out.push(a.id); } catch (_) { /* a bad snapshot never breaks play */ } }
  return out;
}
