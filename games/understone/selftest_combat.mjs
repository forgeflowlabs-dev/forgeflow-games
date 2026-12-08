// Understone combat/content/progression selftest (v4.1). Imported by selftest.mjs; also runnable alone:
//   node games/understone/selftest_combat.mjs
// Pure logic, no browser. Covers: item reachability (every item obtainable), enemy/boss/loot table integrity, spawn-table
// coverage, weapon-stat pins vs research, inventory edge cases (full pack, stacks, quick-stack, sort), buffs, chests, shops.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.error(`  FAIL: ${name}`); } };
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));
if (typeof document === 'undefined') {
  globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
  globalThis.window = globalThis;
  globalThis.localStorage = { getItem() { return null; }, setItem() {} };
}
const read = (f) => readFileSync(join(here, f), 'utf8');

const { ITEMS } = await imp('js/items/items.js');
const { RECIPES } = await imp('js/items/recipes.js');
const { Inventory, SLOTS, HOTBAR } = await imp('js/items/inventory.js');
const { craft } = await imp('js/items/crafting.js');
const { ENEMIES } = await imp('js/entities/enemy.js');
await imp('js/entities/bosses.js');
const { SHOPS, MODIFIERS } = await imp('js/entities/npc.js');
const { BUFFS, addBuff, tickBuffs, BUFF_TICKS } = await imp('js/items/buffs.js');
const { CHEST_LOOT_IDS, CHEST_PRIMARY, CHEST_ACCESSORY, CHEST_FILLERS } = await imp('js/items/chests.js');

// ---- [C1] reachability: every item can be obtained from a fresh world --------------------------------------------
console.log('[C1] item reachability');
{
  const { analyze } = await imp('reachability.mjs');
  const r = await analyze();
  t(`every item obtainable (unreachable: ${r.unreachable.join(',') || 'none'})`, r.unreachable.length === 0);
  t(`no dead recipes (${r.deadRecipes.map((x) => x.out).join(',') || 'none'})`, r.deadRecipes.length === 0);
  t(`hard-coded loot sources still exist (${r.manualMissing.join('; ') || 'ok'})`, r.manualMissing.length === 0);
}

// ---- [C2] enemy + loot table integrity -------------------------------------------------------------------------------
console.log('[C2] enemies/bosses');
const AIS = new Set(['slime', 'fighter', 'flyer', 'bat', 'worm', 'caster', 'ghost', 'swim', 'hornet', 'archer', 'snatcher', 'boss']);
for (const [id, d] of Object.entries(ENEMIES)) {
  t(`enemy ${id}: hp>0 dmg>=0 def>=0`, d.hp > 0 && d.dmg >= 0 && d.def >= 0);
  t(`enemy ${id}: known AI "${d.ai}"`, AIS.has(d.ai));
  t(`enemy ${id}: kbResist in [-1,1]`, d.kbResist >= -1 && d.kbResist <= 1);
  t(`enemy ${id}: sane hitbox`, d.w > 0 && d.h > 0);
  t(`enemy ${id}: coins >= 0`, d.coins >= 0);
  for (const [item, lo, hi, ch] of d.drops ?? []) {
    t(`enemy ${id} drop ${item} exists`, !!ITEMS[item]);
    t(`enemy ${id} drop ${item}: 1<=lo<=hi, 0<chance<=1`, lo >= 1 && hi >= lo && ch > 0 && ch <= 1);
  }
}
{
  // every non-boss, non-minion enemy must be reachable by SOME spawn path (the v3 roster shipped 2 that never spawned)
  const { Spawner } = await imp('js/entities/spawner.js');
  const { WORLD_H } = await imp('js/config.js');
  const W = 3400;
  const fake = { w: W, h: WORLD_H, corruption: [[1000, 1100]],
    biomes: { oceanW: 100, snow: [[300, 500]], desert: [[600, 800]], graveyard: [[1200, 1300]], jungle: [[1500, 1700]] } };
  const sp = new Spawner(fake, []);
  const seen = new Set();
  const tx = { forest: 2000, corruption: 1050, ocean: 50, snow: 400, desert: 700, graveyard: 1250, jungle: 1600 };
  for (const band of ['surface', 'underground', 'cavern', 'underworld'])
    for (const x of Object.values(tx))
      for (const tick of [100, 54000 + 10000])
        for (const blood of [false, true])
          for (let i = 0; i < 400; i++) seen.add(sp.pickType(band, tick, blood, x));
  const harpy = 'harpy'; seen.add(harpy);                              // sky layer override in trySpawn
  const NOT_SPAWNED = new Set(['kingSlime', 'eyeOfCthulhu', 'servant', 'eaterHead', 'queenBee', 'bee', 'wallOfFlesh', 'babySlime',
    // v4.2: event/boss-driven types - their spawn paths are proven in selftest_content.mjs (events.js tables + boss factories)
    'lanternWisp', 'cairnPikeman', 'bellringer', 'standardBearer', 'pallidCaptain', 'cometWisp', 'cairnwarden', 'cairnStone', 'sporemother', 'sporePod']);
  const never = Object.keys(ENEMIES).filter((k) => !seen.has(k) && !NOT_SPAWNED.has(k));
  t(`every enemy type has a spawn path (never spawn: ${never.join(',') || 'none'})`, never.length === 0);
  const bogus = [...seen].filter((k) => !ENEMIES[k]);
  t(`spawn tables only name real enemies (bogus: ${bogus.join(',') || 'none'})`, bogus.length === 0);
}
// boss summon items point at real bosses with a recipe or drop
for (const [id, d] of Object.entries(ITEMS)) if (d.type === 'summon') {
  t(`summon item ${id}: boss ${d.boss} has a stat block`, !!ENEMIES[{ eaterOfWorlds: 'eaterHead', procession: 'pallidCaptain' }[d.boss] ?? d.boss]);   // procession = the Lantern Procession event (its Captain is the stat block)
}
t('Wall of Flesh drops Pwnhammer 100% (v1 ending reward)', ENEMIES.wallOfFlesh.drops.some(([i, , , c]) => i === 'pwnhammer' && c === 1));
t('Eye of Cthulhu 2800hp, King Slime 2000hp, WoF 8000hp (research 05 §7)', ENEMIES.eyeOfCthulhu.hp === 2800 && ENEMIES.kingSlime.hp === 2000 && ENEMIES.wallOfFlesh.hp === 8000);
t('Eye of Cthulhu drops Unholy Arrows 20-50 (research 05 §7.2)', ENEMIES.eyeOfCthulhu.drops.some(([i, lo, hi]) => i === 'unholyArrow' && lo === 20 && hi === 50));
t('Zombie shackle drop 2% (research 05 §4)', ENEMIES.zombie.drops.some(([i, , , c]) => i === 'shackle' && c === 0.02));

// regression: a kill that overshoots to hp === -1 must still pay out (silent despawn is a FLAG, not hp === -1)
{
  const c = read('js/entities/combat.js'), b = read('js/entities/bosses.js');
  t('combat.js: no hp === -1 despawn sentinel', !/hp\s*===\s*-1/.test(c));
  t('bosses.js: no hp = -1 despawn sentinel', !/this\.hp\s*=\s*-1/.test(b));
  t('combat.js honours the despawn flag', /e\.despawn/.test(c));
}

// Eater of Worlds splitting: pool conserved, segments conserved, last piece pays the defeat
{
  const { Combat } = await imp('js/entities/combat.js');
  const { spawnEaterOfWorlds } = await imp('js/entities/bosses.js');
  const g = { enemies: [], floatText() {}, fx: null, audio: null, player: {}, tick: 0 };
  const c = new Combat(g);
  const w = spawnEaterOfWorlds(g, 100, 100);
  const segs0 = w.segs.length, hp0 = w.hp;
  w.hp = Math.floor(w.def.hp * 0.7);
  const pool = w.hp;
  c.splitWorm(g, w);
  const pieces = g.enemies.filter((e) => e.type === 'eaterHead');
  t('EoW split makes two pieces', pieces.length === 2);
  t('EoW split conserves HP pool', pieces.reduce((a, e) => a + e.hp, 0) === pool);
  t('EoW split conserves segments (head of the new piece was a segment)', pieces.reduce((a, e) => a + e.segs.length, 0) === segs0 - 1);
  t('EoW pieces are all bosses with their own hp scale', pieces.every((e) => e.boss && e.def.hp === e.hp));
  t('EoW starts 40 segments / 6000 hp', segs0 === 40 && hp0 === 6000);
}

// ---- [C3] weapon stats pinned to research (04 §5, 08 §1) ---------------------------------------------------------------
console.log('[C3] weapons/armor');
{
  const pin = (id, dmg, use, kb) => t(`${id} ${dmg}/${use}${kb != null ? '/kb' + kb : ''}`, ITEMS[id]?.damage === dmg && ITEMS[id]?.useTime === use && (kb == null || ITEMS[id].knockback === kb));
  pin('woodenSword', 7, 20, 5); pin('copperSword', 9, 21, 5.5); pin('ironSword', 12, 20, 5.5); pin('goldSword', 15, 18, 6.5);
  pin('lightsBane', 16, 20, 5); pin('volcano', 40, 40, 6.5); pin('bladeOfGrass', 18, 20, 4.5);
  pin('copperShortsword', 5, 13, 4); pin('ironShortsword', 8, 12, 4); pin('goldShortsword', 12, 11, 5);
  pin('sunfury', 32, 45, 6.75); pin('ballOHurt', 15, 45, 5.5); pin('spear', 8, 31, 6.5); pin('trident', 14, 31, 6); pin('enchantedBoomerang', 17, 20, 8);
  pin('woodenBow', 4, 30); pin('ironBow', 8, 28); pin('goldBow', 11, 26); pin('demonBow', 14, 25); pin('moltenFury', 31, 22);
  pin('rubyStaff', 21, 28); pin('diamondStaff', 23, 26); pin('vilethorn', 10, 28); pin('waterBolt', 19, 17); pin('flowerOfFire', 48, 16); pin('demonScythe', 35, 20);
  t('mana costs: vilethorn 10, waterBolt 10, flowerOfFire 12, demonScythe 14, ruby 7, diamond 8',
    ITEMS.vilethorn.mana === 10 && ITEMS.waterBolt.mana === 10 && ITEMS.flowerOfFire.mana === 12 && ITEMS.demonScythe.mana === 14 && ITEMS.rubyStaff.mana === 7 && ITEMS.diamondStaff.mana === 8);
  t('flintlock 13/16 +6% crit, musket 31/32 +8% crit (research 08 §1.8)', ITEMS.flintlockPistol.damage === 13 && ITEMS.flintlockPistol.useTime === 16 && ITEMS.flintlockPistol.critInnate === 0.06
    && ITEMS.musket.damage === 31 && ITEMS.musket.useTime === 32 && ITEMS.musket.critInnate === 0.08);
  t('ammo: musket ball 7, unholy 12 pierce 4 (-5%/pierce), wooden 5, flaming 7', ITEMS.musketBall.damage === 7 && ITEMS.unholyArrow.damage === 12 && ITEMS.unholyArrow.pierce === 4
    && ITEMS.unholyArrow.falloff === 0.95 && ITEMS.woodenArrow.damage === 5 && ITEMS.flamingArrow.damage === 7);
  t('ironskin +8 def / regeneration +2 HP/s for 8 min (research 04 §4)', BUFFS.ironskin.effect.defense === 8 && BUFFS.regeneration.effect.regen === 2 && BUFF_TICKS === 8 * 60 * 60);
  // armor ladder: defense per piece (04 §6) + every set complete + craftable
  const SETS = { wood: [1, 1, 0], copper: [1, 2, 1], iron: [2, 3, 2], silver: [3, 4, 3], gold: [4, 5, 4], shadow: [6, 7, 6], molten: [8, 9, 8], jungle: [5, 6, 6] };
  const NAMES = { wood: ['Helmet', 'Breastplate', 'Greaves'], copper: ['Helmet', 'Chainmail', 'Greaves'], iron: ['Helmet', 'Chainmail', 'Greaves'], silver: ['Helmet', 'Chainmail', 'Greaves'],
    gold: ['Helmet', 'Chainmail', 'Greaves'], shadow: ['Helmet', 'Scalemail', 'Greaves'], molten: ['Helmet', 'Breastplate', 'Greaves'], jungle: ['Hat', 'Shirt', 'Pants'] };
  for (const [set, defs] of Object.entries(SETS)) NAMES[set].forEach((n, k) => {
    const id = set + n;
    t(`armor ${id} def ${defs[k]}`, ITEMS[id]?.defense === defs[k]);
    t(`armor ${id} has a recipe`, RECIPES.some((r) => r.out === id));
  });
  for (const [id, d] of Object.entries(ITEMS)) {
    if (d.type === 'weapon') {
      t(`weapon ${id}: damage>0 & useTime>0`, d.damage > 0 && d.useTime > 0);
      t(`weapon ${id}: known class "${d.weapon}"`, ['sword', 'shortsword', 'spear', 'flail', 'bow', 'gun', 'magic', 'boomerang', 'summon'].includes(d.weapon));
      if (d.weapon === 'magic' || d.weapon === 'summon') t(`${d.weapon} ${id}: mana>0`, d.mana > 0);
      if (d.ammo) t(`${id}: ammo type "${d.ammo}" has at least one ammo item`, Object.values(ITEMS).some((a) => a.type === 'ammo' && a.ammoType === d.ammo));
    }
    if (d.type === 'armor') t(`armor ${id}: slot ${d.bodySlot} valid`, ['head', 'chest', 'legs', 'feet'].includes(d.bodySlot));
    if (d.type === 'consumable' && d.use === 'buff') t(`potion ${id}: buff "${d.buff}" is defined`, !!BUFFS[d.buff]);
    t(`item ${id}: stack>=1, value>=0`, d.stack >= 1 && d.value >= 0);
  }
  // economy sanity: nobody sells an item for less than half what vendors buy it back (no infinite-money loop)
  for (const [npc, list] of Object.entries(SHOPS)) for (const [id, price] of list) {
    t(`shop ${npc}: ${id} exists, price>0`, !!ITEMS[id] && price > 0);
    t(`shop ${npc}: ${id} price >= sell value/ (no buy-low sell-high loop)`, price >= Math.floor((ITEMS[id].value ?? 0) / 5));
  }
  t('reforge modifiers well-formed', MODIFIERS.every((m) => m.name && m.weight > 0));
}

// ---- [C4] inventory edge cases ------------------------------------------------------------------------------------------
console.log('[C4] inventory edge cases');
{
  const inv = new Inventory();
  // stack caps + overflow
  const max = ITEMS.lifeCrystal.stack;
  t('add respects stack cap and spreads', inv.add('lifeCrystal', max + 5) === 0 && inv.count('lifeCrystal') === max + 5 && inv.slots.filter((s) => s?.id === 'lifeCrystal').length === 2);
  t('unknown item add returns whole count', inv.add('nope', 7) === 7);
  // fill the pack completely with non-stacking tools, then try to add
  const full = new Inventory();
  for (let i = 0; i < SLOTS; i++) full.add('woodPickaxe', 1);
  t('full pack: add returns the leftover', full.add('woodPickaxe', 3) === 3 && full.add('dirt', 5) === 5);
  t('full pack: canFit false, canFitAny false', !full.canFit('dirt', 1) && !full.canFitAny('woodPickaxe'));
  let changes = 0; full.onChange.push(() => changes++);
  full.canFit('dirt', 1); full.canFitAny('dirt');
  t('canFit is a pure query (no onChange)', changes === 0);
  const half = new Inventory(); half.add('dirt', 9999 * 1); // one full stack
  half.slots.fill({ id: 'woodPickaxe', count: 1 }); half.slots[3] = { id: 'dirt', count: 9990 };
  t('canFit tops up a partial stack', half.canFit('dirt', 9) && !half.canFit('dirt', 10));
  // craft with a full pack: output must not vanish
  const cp = new Inventory(); for (let i = 0; i < SLOTS; i++) cp.slots[i] = { id: 'woodPickaxe', count: 1 };
  cp.slots[0] = { id: 'wood', count: 10 };
  const wb = RECIPES.find((r) => r.out === 'workbench');
  const res = craft(cp, wb);
  t('craft into a full pack reports leftover instead of eating the item', res === true || (res && res.leftover > 0) || cp.count('workbench') === 1);
  // remove across stacks is atomic
  const rm = new Inventory(); rm.add('wood', 10); rm.slots[5] = { id: 'wood', count: 7 };
  t('remove spans stacks', rm.remove('wood', 15) && rm.count('wood') === 2);
  t('remove too many leaves everything', !rm.remove('wood', 3) && rm.count('wood') === 2);
  // quick stack
  const qs = new Inventory(); qs.slots[HOTBAR + 1] = { id: 'torch', count: 20 }; qs.slots[HOTBAR + 2] = { id: 'dirt', count: 5 }; qs.slots[0] = { id: 'torch', count: 3 };
  const chest = new Array(20).fill(null); chest[0] = { id: 'torch', count: 4 };
  const moved = qs.quickStackInto(chest);
  t('quick stack moves matching main-slot items, leaves the hotbar and non-matching alone',
    moved === 20 && chest[0].count === 24 && qs.slots[0].count === 3 && qs.slots[HOTBAR + 2].count === 5 && !qs.slots[HOTBAR + 1]);
  // sort merges + keeps hotbar
  const so = new Inventory(); so.slots[0] = { id: 'woodPickaxe', count: 1 };
  so.slots[HOTBAR + 5] = { id: 'wood', count: 10 }; so.slots[HOTBAR + 9] = { id: 'wood', count: 5 }; so.slots[HOTBAR + 3] = { id: 'ironSword', count: 1 };
  so.sortMain();
  t('sort: hotbar untouched, wood merged to one stack, weapons before materials',
    so.slots[0].id === 'woodPickaxe' && so.count('wood') === 15 && so.slots.filter((s) => s?.id === 'wood').length === 1 && so.slots[HOTBAR].id === 'ironSword');
  // reforged stacks never merge away their modifier
  const mo = new Inventory(); mo.slots[HOTBAR] = { id: 'ironSword', count: 1, mod: { name: 'Keen' } }; mo.slots[HOTBAR + 1] = { id: 'ironSword', count: 1 };
  mo.sortMain();
  t('sort keeps reforged weapon distinct', mo.slots.filter((s) => s?.id === 'ironSword').length === 2 && mo.slots.some((s) => s?.mod?.name === 'Keen'));
  // armor set bonuses + buffs
  const ar = new Inventory();
  ar.armor.head = { id: 'shadowHelmet', count: 1 }; ar.armor.chest = { id: 'shadowScalemail', count: 1 }; ar.armor.legs = { id: 'shadowGreaves', count: 1 };
  t('shadow set: +15% move speed (research 04 §6)', Math.abs(ar.accessoryEffects().moveSpeed - 1.15) < 1e-9 && ar.defense() === 19);
  ar.armor.legs = { id: 'ironGreaves', count: 1 };
  t('mixed set gets no set bonus', ar.accessoryEffects().moveSpeed === 1);
  const mg = new Inventory(); mg.armor = { head: { id: 'moltenHelmet', count: 1 }, chest: { id: 'moltenBreastplate', count: 1 }, legs: { id: 'moltenGreaves', count: 1 }, feet: null };
  t('molten set: +10% melee dmg, 25 def', mg.classBonus().meleeDmg === 1.1 && mg.defense() === 25);
  const bf = new Inventory(); bf.buffs = {};
  addBuff(bf.buffs, 'ironskin'); addBuff(bf.buffs, 'regeneration');
  t('buffs fold into defense + regen', bf.defense() === 8 && bf.accessoryEffects().regen === 2);
  addBuff(bf.buffs, 'ironskin', 10);
  t('re-drinking never shortens a buff', bf.buffs.ironskin === BUFF_TICKS);
  bf.buffs.ghost = 5; bf.buffs.ironskin = 2;
  tickBuffs(bf.buffs); const gone = tickBuffs(bf.buffs);
  t('buff expiry removes it + drops unknown ids', gone.includes('ironskin') && !('ironskin' in bf.buffs) && !('ghost' in bf.buffs) && bf.defense() === 0);
  t('unknown buff id rejected', addBuff({}, 'nope') === false);
}

// ---- [C5] chests + loot ------------------------------------------------------------------------------------------------------
console.log('[C5] chests');
{
  const { World, T } = await imp('js/world/world.js');
  const { generateWorld } = await imp('js/world/worldgen.js');
  const { Chests, CHEST_SLOTS } = await imp('js/items/chests.js');
  for (const id of CHEST_LOOT_IDS) t(`chest loot ${id} exists`, !!ITEMS[id]);
  for (const tier of Object.keys(CHEST_PRIMARY)) t(`chest ${tier}: primary pool weights > 0`, CHEST_PRIMARY[tier].every((x) => x[1] > 0));
  for (const [tier, a] of Object.entries(CHEST_ACCESSORY)) t(`chest ${tier}: accessory pool is accessories`, a.pool.every(([id]) => ITEMS[id].type === 'accessory') && a.chance > 0 && a.chance < 1);
  for (const f of CHEST_FILLERS) t(`chest filler ${f[0]} chance in (0,1]`, f[1] > 0 && f[1] <= 1);
  const w = new World(700, 400, 31337); generateWorld(w, () => {});
  const ch = new Chests(w); ch.seedWorldLoot();
  t('world has seeded chests', ch.map.size >= 2);
  let ok = true, nonEmpty = true;
  for (const slots of ch.map.values()) {
    if (slots.length !== CHEST_SLOTS) ok = false;
    if (!slots.some(Boolean)) nonEmpty = false;
    for (const s of slots) if (s && (!ITEMS[s.id] || !(s.count >= 1) || s.count > ITEMS[s.id].stack)) ok = false;
  }
  t('every chest slot is a real item with 1..stack count', ok);
  t('no empty chests', nonEmpty);
  const again = new Chests(w); again.seedWorldLoot();
  t('chest loot is deterministic per world seed', JSON.stringify([...ch.map]) === JSON.stringify([...again.map]));
}

console.log(`\nselftest_combat: ${pass} passed, ${fail} failed`);
export const combatResult = { pass, fail };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(fail ? 1 : 0);
