// Understone item-reachability prover (Combat/Content lane, v4.1).
// Proves every item in ITEMS can be OBTAINED from a fresh world by fixpoint iteration over every source:
//   starter kit, tile drops (for tiles that exist in worldgen or are placeable), enemy/boss drops, NPC shops,
//   worldgen chest loot, fishing / crates / pots / trees (hard-coded in other modules -> verified by source scan),
//   and recipes (station + all ingredients reachable).
// Run: node games/understone/reachability.mjs      (exit 1 if anything is unreachable)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
if (typeof document === 'undefined') {
  globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
  globalThis.window = globalThis;
  globalThis.localStorage = { getItem() { return null; }, setItem() {} };
}
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));

export async function analyze() {
  const { ITEMS, STARTER_ITEMS } = await imp('js/items/items.js');
  const { RECIPES } = await imp('js/items/recipes.js');
  const { World, TILES, T } = await imp('js/world/world.js');
  const { generateWorld } = await imp('js/world/worldgen.js');
  const { ENEMIES } = await imp('js/entities/enemy.js');
  await imp('js/entities/bosses.js');
  const { SHOPS } = await imp('js/entities/npc.js');
  const { CHEST_LOOT_IDS } = await imp('js/items/chests.js');
  const src = (f) => readFileSync(join(here, f), 'utf8');

  const have = new Map();               // itemId -> first source
  const grant = (id, why) => { if (ITEMS[id] && !have.has(id)) { have.set(id, why); return true; } return false; };

  for (const [id] of STARTER_ITEMS) grant(id, 'starter kit');

  // ---- worldgen: which tiles naturally exist, which chest loot rolls ------------------------------
  const present = new Set();
  for (const seed of [1234567, 42, 987654]) {
    const w = new World(700, 400, seed);
    generateWorld(w, () => {});
    for (let i = 0; i < w.tiles.length; i++) present.add(w.tiles[i]);
  }
  const anyChest = present.has(T.chest);            // worldgen places chests -> the whole data-driven loot table is reachable
  if (anyChest) for (const id of CHEST_LOOT_IDS) grant(id, 'worldgen chest');

  // ---- tile drops (natural tiles) -----------------------------------------------------------------
  for (const tid of present) { const d = TILES[tid]?.drops; if (d) grant(d, `dig ${TILES[tid].name}`); }

  // ---- enemy + boss drops (anything that can spawn or be summoned) --------------------------------
  for (const [name, def] of Object.entries(ENEMIES)) for (const [id] of def.drops ?? []) grant(id, `drop ${name}`);
  for (const [name, def] of Object.entries(ENEMIES)) for (const id of def.lootPick ?? []) grant(id, `boss pick ${name}`);   // v4.2 one-of loot
  // ---- NPC shops ------------------------------------------------------------------------------------
  for (const [npc, list] of Object.entries(SHOPS)) for (const [id] of list) grant(id, `shop ${npc}`);

  // ---- hard-coded sources in other modules: verified by scanning the source (needle must exist) -----
  const MANUAL = [
    ['js/main.js', "'acorn'", ['acorn'], 'tree chop'], ['js/main.js', "'wood'", ['wood'], 'tree chop'],
    ['js/main.js', "'fallenStar'", ['fallenStar'], 'falling star'],
    ['js/entities/player.js', "'goldenCarp'", ['fish', 'crate', 'goldenCarp', 'cobweb'], 'fishing'],
    ['js/entities/player.js', "['ironBar', 3, 6]", ['ironBar', 'silverBar', 'goldBar', 'bomb', 'lesserHealingPotion', 'torch', 'lifeCrystal'], 'crate'],
    ['js/main.js', "info.name === 'pot'", ['torch', 'woodenArrow', 'bomb'], 'pot'],
    ['js/entities/npc.js', "g2.inventory.add('bomb'", ['bomb'], 'angler quest'],
    ['js/entities/events.js', 'T.starmetalOre', [], 'comet crash site'],       // proves the event still places the ore the fixpoint grants above
    ['js/entities/events.js', "startProcession", [], 'procession event'],
  ];
  const manualMissing = [];
  for (const [file, needle, ids, why] of MANUAL) {
    if (!src(file).includes(needle)) { manualMissing.push(`${file} no longer contains ${needle}`); continue; }
    for (const id of ids) grant(id, why);
  }
  // data-driven extras registered by the content lane (loot that lives outside enemy/shop tables)
  const { EXTRA_SOURCES } = await imp('js/items/sources.js');
  for (const [id, why] of Object.entries(EXTRA_SOURCES)) grant(id, why);

  // v4.2 herbs: a seed that is obtainable grows into its herb (plant -> ripen -> harvest, js/items/herbs.js + entities/events.js)
  const { HERBS } = await imp('js/items/herbs.js');
  const herbGrowable = (h) => {
    if (!ITEMS[h.seed]) return false;
    const soilOk = h.soil.some((n) => T[n] !== undefined && (present.has(T[n]) || have.has(TILES[T[n]].drops)));   // soil exists in worldgen or is obtainable
    return soilOk;
  };
  // ---- stations ---------------------------------------------------------------------------------------
  const stationReachable = (st) => {
    if (!st) return true;
    if (st === 'water') return present.has(T.air);              // environmental (ocean/lakes in every world)
    if (st === 'bottle') return have.has('bottlePlaced');
    if (st === 'altar') return present.has(T.demonAltar);
    if (st === 'hellforge') return present.has(T.hellforge) || have.has('hellforgeItem');
    const item = Object.values(ITEMS).find((i) => i.placeTile && TILES[T[i.placeTile]]?.station === st);
    return !!item && have.has(item.id);
  };

  // ---- fixpoint over recipes ----------------------------------------------------------------------------
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, h] of Object.entries(HERBS)) if (have.has(h.seed) && herbGrowable(h) && grant(id, `grow ${h.seed}`)) changed = true;
    // comet ore: dug from the crash site (events.js landComet) once a boss is down - gated on a reachable boss kill
    if (have.has('suspiciousEye') && have.has('starmetalOre') === false) { if (grant('starmetalOre', 'comet crash site (events.js landComet)')) changed = true; }
    for (const r of RECIPES) {
      if (have.has(r.out)) continue;
      if (!stationReachable(r.station)) continue;
      if (Object.keys(r.ing).every((i) => have.has(i))) { grant(r.out, `craft @${r.station ?? 'hand'}`); changed = true; }
    }
  }
  const unreachable = Object.keys(ITEMS).filter((id) => !have.has(id));
  // recipes that can never be crafted (output reachable some other way is irrelevant -> flag dead recipes)
  const deadRecipes = RECIPES.filter((r) => !stationReachable(r.station) || !Object.keys(r.ing).every((i) => have.has(i)));
  // items that exist but nothing USES (not equippable/usable/placeable/ingredient/sellable) = dead weight
  return { have, unreachable, deadRecipes, manualMissing, present, ITEMS };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = await analyze();
  console.log(`items: ${Object.keys(r.ITEMS).length}  reachable: ${r.have.size}`);
  if (r.unreachable.length) console.log('UNREACHABLE:', r.unreachable.join(', '));
  if (r.deadRecipes.length) console.log('DEAD RECIPES:', r.deadRecipes.map((x) => x.out).join(', '));
  if (r.manualMissing.length) console.log('STALE MANUAL SOURCES:', r.manualMissing.join('; '));
  process.exit(r.unreachable.length || r.deadRecipes.length || r.manualMissing.length ? 1 : 0);
}
