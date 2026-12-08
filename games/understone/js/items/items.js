// Item database. Stats from research/terraria/04-items-crafting-progression.md
// (wiki-verified; UNVERIFIED rows there use the researched approximations).
// Fields: type: tool|weapon|bow|block|wall|material|armor|consumable|ammo|summon
// pickPower/axePower/hammerPower %, useTime ticks, damage, knockback,
// placeTile/placeWall (tile/wall name), bodySlot: head|chest|legs, defense,
// stack max, value (sell, in copper coins).

import { HERBS, sproutTile } from './herbs.js';

export const ITEMS = {};
function item(id, def) {
  ITEMS[id] = { id, name: def.name ?? id, stack: def.stack ?? 9999, value: def.value ?? 0, ...def };
  return ITEMS[id];
}

// --- blocks -------------------------------------------------------------------
const block = (id, name, tileName, extra = {}) =>
  item(id, { name, type: 'block', useTime: 15, placeTile: tileName, ...extra });
block('dirt', 'Dirt Block', 'dirt');
block('stone', 'Stone Block', 'stone');
block('wood', 'Wood', 'wood', { value: 10 });
block('sand', 'Sand Block', 'sand');
block('snow', 'Snow Block', 'snow');
block('ice', 'Ice Block', 'ice');
block('mud', 'Mud Block', 'mud');
block('clay', 'Clay Block', 'clay');
block('ash', 'Ash Block', 'ash');
block('obsidian', 'Obsidian', 'obsidian', { value: 20 });
block('hellstone', 'Hellstone', 'hellstone');
block('copperOre', 'Copper Ore', 'copperOre', { value: 50 });
block('ironOre', 'Iron Ore', 'ironOre', { value: 100 });
block('silverOre', 'Silver Ore', 'silverOre', { value: 150 });
block('goldOre', 'Gold Ore', 'goldOre', { value: 300 });
block('demonite', 'Demonite Ore', 'demonite', { value: 800 });
block('torch', 'Torch', 'torch', { useTime: 10, value: 5 });
block('platform', 'Wood Platform', 'platform', { useTime: 10 });
block('workbench', 'Work Bench', 'workbench', { value: 30 });
block('furnace', 'Furnace', 'furnace', { value: 300 });
block('anvil', 'Iron Anvil', 'anvil', { value: 5000 });
block('bottlePlaced', 'Placed Bottle', 'bottle');
block('chest', 'Chest', 'chest', { value: 100 });
block('door', 'Wooden Door', 'door', { value: 40 });
block('hellforgeItem', 'Hellforge', 'hellforge', { value: 5000 });
block('chair', 'Wooden Chair', 'chair', { value: 60 });
block('table', 'Wooden Table', 'table', { value: 120 });
block('campfire', 'Campfire', 'campfire', { value: 150 });
block('lantern', 'Lantern', 'lantern', { value: 300 });
block('candle', 'Candle', 'candle', { value: 100 });
block('sawmill', 'Sawmill', 'sawmill', { value: 500 });
block('loom', 'Loom', 'loom', { value: 400 });
block('bed', 'Bed', 'bed', { value: 2000 });
item('silk', { name: 'Silk', type: 'material', value: 200 });

// --- walls ---------------------------------------------------------------------
// Wall items place SOLID plank/brick tiles that block movement (players expect a "wall" to be
// solid). Worldgen house backing still uses the background wall layer directly.
item('woodWall', { name: 'Wood Wall', type: 'block', useTime: 10, placeWall: 'woodWall' });   // v4.2 e2e fix: wall items place BACKGROUND walls (they used to place solid blocks, so a player could never build a valid NPC house)
item('dirtWall', { name: 'Dirt Wall', type: 'block', useTime: 10, placeWall: 'dirtWall' });
item('stoneWall', { name: 'Stone Wall', type: 'block', useTime: 10, placeWall: 'stoneWall' });

// --- materials -------------------------------------------------------------------
item('gel', { name: 'Gel', type: 'material', value: 5 });
item('lens', { name: 'Lens', type: 'material', value: 50 });
item('cobweb', { name: 'Cobweb', type: 'material', stack: 9999 });
item('fallenStar', { name: 'Fallen Star', type: 'material', value: 500 });
item('shadowScale', { name: 'Shadow Scale', type: 'material', value: 100 });
item('rottenChunk', { name: 'Rotten Chunk', type: 'material', value: 10 });
item('ruby', { name: 'Ruby', type: 'material', value: 3000 });
item('diamond', { name: 'Diamond', type: 'material', value: 4000 });
item('chain', { name: 'Chain', type: 'material', value: 10 });
item('glass', { name: 'Glass', type: 'material' });
item('bottle', { name: 'Bottle', type: 'material', value: 20 });
item('goldCrown', { name: 'Gold Crown', type: 'material', value: 5000 });
const bar = (id, name, value) => item(id, { name, type: 'material', value });
bar('copperBar', 'Copper Bar', 150);
bar('ironBar', 'Iron Bar', 300);
bar('silverBar', 'Silver Bar', 600);
bar('goldBar', 'Gold Bar', 1200);
bar('demoniteBar', 'Demonite Bar', 3000);
bar('hellstoneBar', 'Hellstone Bar', 4000);

// --- pickaxes (power%, damage, useTime — research 04 §5) ---------------------------
const pick = (id, name, power, dmg, useTime, value) =>
  item(id, { name, type: 'tool', tool: 'pickaxe', pickPower: power, damage: dmg, useTime, knockback: 2, stack: 1, value });
pick('woodPickaxe', 'Wood Pickaxe', 30, 3, 26, 50);
pick('copperPickaxe', 'Copper Pickaxe', 35, 4, 23, 500);
pick('ironPickaxe', 'Iron Pickaxe', 40, 5, 20, 1000);
pick('silverPickaxe', 'Silver Pickaxe', 45, 6, 19, 2000);
pick('goldPickaxe', 'Gold Pickaxe', 55, 6, 20, 4000);
pick('nightmarePickaxe', 'Nightmare Pickaxe', 65, 9, 20, 8000);
pick('moltenPickaxe', 'Molten Pickaxe', 100, 12, 23, 16000);

// --- axes ---------------------------------------------------------------------------
const axe = (id, name, power, dmg, useTime, value) =>
  item(id, { name, type: 'tool', tool: 'axe', axePower: power, damage: dmg, useTime, knockback: 3, stack: 1, value });
axe('woodAxe', 'Wood Axe', 30, 2, 33, 50);
axe('copperAxe', 'Copper Axe', 35, 3, 30, 400);
axe('ironAxe', 'Iron Axe', 45, 5, 27, 800);
axe('goldAxe', 'Gold Axe', 55, 7, 26, 3200);
axe('moltenHamaxe', 'Molten Hamaxe', 150, 20, 27, 12000);

// --- hammers --------------------------------------------------------------------------
const hammer = (id, name, power, dmg, useTime, value) =>
  item(id, { name, type: 'tool', tool: 'hammer', hammerPower: power, damage: dmg, useTime, knockback: 5.5, stack: 1, value });
hammer('woodenHammer', 'Wooden Hammer', 25, 2, 25, 50);
hammer('copperHammer', 'Copper Hammer', 35, 4, 23, 450);
hammer('ironHammer', 'Iron Hammer', 45, 7, 22, 900);

// --- shortswords: fast cursor-aimed stab (research 08 useStyle 13) ------------------------
const shortsword = (id, name, dmg, useTime, value, kb = 4) =>
  item(id, { name, type: 'weapon', weapon: 'shortsword', damage: dmg, useTime, knockback: kb, stack: 1, value });
// research 08 §1.2 (verified): Copper 5/13/kb4, Iron 8/12/kb4, Gold 12/11/kb5. Silver is not in the table -> interpolated (tuned).
shortsword('copperShortsword', 'Copper Shortsword', 5, 13, 400);
shortsword('ironShortsword', 'Iron Shortsword', 8, 12, 900);
shortsword('silverShortsword', 'Silver Shortsword', 10, 12, 1800, 4.5);
shortsword('goldShortsword', 'Gold Shortsword', 12, 11, 3600, 5);

// --- swords (broadsword arc; damage/useTime/kb — research 04 §5) -------------------------
const sword = (id, name, dmg, useTime, kb, value) =>
  item(id, { name, type: 'weapon', weapon: 'sword', damage: dmg, useTime, knockback: kb, stack: 1, value });
sword('woodenSword', 'Wooden Sword', 7, 20, 5, 100);
sword('copperSword', 'Copper Broadsword', 9, 21, 5.5, 600);
sword('ironSword', 'Iron Broadsword', 12, 20, 5.5, 1200);
sword('silverSword', 'Silver Broadsword', 14, 20, 6, 2400);
sword('goldSword', 'Gold Broadsword', 15, 18, 6.5, 4800);
sword('lightsBane', "Light's Bane", 16, 20, 5, 9000);
sword('volcano', 'Volcano', 40, 40, 6.5, 27000);
ITEMS.lightsBane.element = 'shadow';
ITEMS.volcano.element = 'fire';
// elemental blades (Understone originals — the elements the owner asked for)
sword('frostbrand', 'Frostbrand', 17, 20, 5.5, 12000);
ITEMS.frostbrand.element = 'ice';
sword('stormblade', 'Stormblade', 19, 19, 5.5, 16000);
ITEMS.stormblade.element = 'lightning';
ITEMS.stormblade.proc = 'chainLightning';
sword('tideEdge', 'Tide Edge', 15, 18, 5, 10000);
ITEMS.tideEdge.element = 'water';

// --- bows + ammo ----------------------------------------------------------------------------
const bow = (id, name, dmg, useTime, value) =>
  item(id, { name, type: 'weapon', weapon: 'bow', damage: dmg, useTime, knockback: 1, stack: 1, value, ammo: 'arrow' });
bow('woodenBow', 'Wooden Bow', 4, 30, 100);
bow('copperBow', 'Copper Bow', 6, 29, 500);
bow('ironBow', 'Iron Bow', 8, 28, 1000);
bow('goldBow', 'Gold Bow', 11, 26, 4000);
bow('demonBow', 'Demon Bow', 14, 25, 8000);
bow('moltenFury', 'Molten Fury', 31, 22, 20000);
ITEMS.demonBow.element = 'shadow';
ITEMS.moltenFury.element = 'fire';
bow('glacierBow', 'Glacier Bow', 12, 26, 9000);
ITEMS.glacierBow.element = 'ice';
bow('tempestBow', 'Tempest Bow', 14, 25, 14000);
ITEMS.tempestBow.element = 'lightning';
ITEMS.tempestBow.proc = 'chainLightning';
bow('silverBow', 'Silver Bow', 9, 27, 2400);

// --- magic weapons (mana-powered; research 08 verified behaviors) -------------------------
const magic = (id, name, dmg, mana, useTime, value, extra = {}) =>
  item(id, { name, type: 'weapon', weapon: 'magic', damage: dmg, mana, useTime, knockback: 3, stack: 1, value, ...extra });
magic('rubyStaff', 'Ruby Staff', 21, 7, 28, 8000, { element: 'fire', bolt: 'bolt' });
magic('diamondStaff', 'Diamond Staff', 23, 8, 26, 12000, { element: 'lightning', bolt: 'bolt', proc: 'chainLightning' });
magic('vilethorn', 'Vilethorn', 10, 10, 28, 9000, { element: 'shadow', bolt: 'thorn' });
magic('waterBolt', 'Water Bolt', 19, 10, 17, 15000, { element: 'water', bolt: 'bounce' });
magic('flowerOfFire', 'Flower of Fire', 48, 12, 16, 20000, { element: 'fire', bolt: 'lob' });
magic('demonScythe', 'Demon Scythe', 35, 14, 20, 25000, { element: 'shadow', bolt: 'scythe' });
item('lesserManaPotion', { name: 'Lesser Mana Potion', type: 'consumable', use: 'mana', mana: 50, useTime: 20, stack: 30, value: 100 });

// --- boomerang + tier-completing melee (research 08) ---------------------------------------
item('enchantedBoomerang', { name: 'Enchanted Boomerang', type: 'weapon', weapon: 'boomerang', damage: 17, useTime: 20, knockback: 8, stack: 1, value: 8000 });
// flail damage = ACTUAL base (research 08 §1.4: tooltip is 2x). Sunfury 32/45/kb6.75/+7% crit, Ball O' Hurt 15/45/kb5.5. The flail
// already hits 2-3x per throw (out + back through the 10-tick i-frames), so 'tooltip' numbers would triple-dip.
item('sunfury', { name: 'Sunfury', type: 'weapon', weapon: 'flail', damage: 32, useTime: 45, knockback: 6.75, critInnate: 0.07, stack: 1, value: 27000 });
ITEMS.sunfury.element = 'fire';
item('darkLance', { name: 'Dark Lance', type: 'weapon', weapon: 'spear', damage: 27, useTime: 24, knockback: 6.5, stack: 1, value: 24000 });
ITEMS.darkLance.element = 'shadow';
item('bladeOfGrass', { name: 'Blade of Grass', type: 'weapon', weapon: 'sword', damage: 18, useTime: 20, knockback: 4.5, stack: 1, value: 13000 });
ITEMS.bladeOfGrass.element = 'water';
item('vine', { name: 'Vine', type: 'material', value: 400 });

// --- fishing (Angler's trade) --------------------------------------------------------
item('fishingRod', { name: 'Fishing Rod', type: 'tool', tool: 'rod', use: 'fish', useTime: 15, stack: 1, value: 500 });
item('fish', { name: 'Bass', type: 'consumable', use: 'heal', heal: 15, useTime: 20, stack: 30, value: 100 });
item('goldenCarp', { name: 'Golden Carp', type: 'material', value: 3000 });
item('crate', { name: 'Wooden Crate', type: 'consumable', use: 'crate', useTime: 20, stack: 30, value: 500 });

// --- boss summons & end-game ----------------------------------------------------------
item('abeemination', { name: 'Abeemination', type: 'summon', boss: 'queenBee', stack: 20, value: 2500 });
item('guideVoodooDoll', { name: 'Guide Voodoo Doll', type: 'summon', boss: 'wallOfFlesh', stack: 1, value: 10000 });
item('pwnhammer', { name: 'Pwnhammer', type: 'tool', tool: 'hammer', hammerPower: 80, damage: 26, useTime: 22, knockback: 7.5, stack: 1, value: 39000 });

// --- explosives (Demolitionist's trade): thrown, fused, destroy terrain -------------
item('bomb', { name: 'Bomb', type: 'consumable', use: 'throw', damage: 60, blastTiles: 4, fuse: 180, useTime: 25, stack: 99, value: 750 });
item('dynamite', { name: 'Dynamite', type: 'consumable', use: 'throw', damage: 175, blastTiles: 7, fuse: 240, useTime: 25, stack: 99, value: 2500 });
item('woodenArrow', { name: 'Wooden Arrow', type: 'ammo', ammoType: 'arrow', damage: 5, value: 1 });
item('flamingArrow', { name: 'Flaming Arrow', type: 'ammo', ammoType: 'arrow', damage: 7, value: 2, fire: true });

// --- v4.1 ranged: guns + bullets, Unholy Arrows (research 08 §1.7/1.8; knockback/sell values are tuned, not sourced) ---
item('unholyArrow', { name: 'Unholy Arrow', type: 'ammo', ammoType: 'arrow', damage: 12, pierce: 4, falloff: 0.95, value: 25 });   // research 08: dmg 12, pierces 4, -5%/pierce
item('musketBall', { name: 'Musket Ball', type: 'ammo', ammoType: 'bullet', damage: 7, value: 7 });                               // research 08: dmg 7
item('flintlockPistol', { name: 'Flintlock Pistol', type: 'weapon', weapon: 'gun', ammo: 'bullet', damage: 13, useTime: 16, knockback: 3, critInnate: 0.06, stack: 1, value: 2000 }); // 13 dmg / use 16 / +6% crit
item('musket', { name: 'Musket', type: 'weapon', weapon: 'gun', ammo: 'bullet', damage: 31, useTime: 32, knockback: 4.5, critInnate: 0.08, stack: 1, value: 10000 });          // 31 dmg / use 32 / +8% crit

// --- v4.1 summoner class (research 08 §1.10: Slime Staff dmg 8). Mana 10 / use 36 / kb 3 are wiki-recalled, NOT in the research folder (tuned). ---
item('slimeStaff', { name: 'Slime Staff', type: 'weapon', weapon: 'summon', minion: 'slime', damage: 8, mana: 10, useTime: 36, knockback: 3, stack: 1, value: 10000 });

// --- v4.1 alchemy: bottled water + two documented potions (research 04 §4: Regeneration +2 HP/s, Ironskin +8 def, 8 min) ---
item('daybloom', { name: 'Daybloom', type: 'material', value: 200 });
item('mushroom', { name: 'Mushroom', type: 'material', value: 100 });
item('bottledWater', { name: 'Bottled Water', type: 'material', value: 20 });
item('ironskinPotion', { name: 'Ironskin Potion', type: 'consumable', use: 'buff', buff: 'ironskin', useTime: 17, stack: 30, value: 200 });
item('regenerationPotion', { name: 'Regeneration Potion', type: 'consumable', use: 'buff', buff: 'regeneration', useTime: 17, stack: 30, value: 200 });

// --- armor (defense per piece — research 04 §6) ------------------------------------------------
const armor = (id, name, slot, def, value) =>
  item(id, { name, type: 'armor', bodySlot: slot, defense: def, stack: 1, value });
armor('woodHelmet', 'Wood Helmet', 'head', 1, 30);
armor('woodBreastplate', 'Wood Breastplate', 'chest', 1, 45);
armor('woodGreaves', 'Wood Greaves', 'legs', 0, 35);
armor('copperHelmet', 'Copper Helmet', 'head', 1, 750);
armor('copperChainmail', 'Copper Chainmail', 'chest', 2, 1250);
armor('copperGreaves', 'Copper Greaves', 'legs', 1, 1000);
armor('ironHelmet', 'Iron Helmet', 'head', 2, 1500);
armor('ironChainmail', 'Iron Chainmail', 'chest', 3, 2500);
armor('ironGreaves', 'Iron Greaves', 'legs', 2, 2000);
armor('silverHelmet', 'Silver Helmet', 'head', 3, 3000);
armor('silverChainmail', 'Silver Chainmail', 'chest', 4, 5000);
armor('silverGreaves', 'Silver Greaves', 'legs', 3, 4000);
armor('goldHelmet', 'Gold Helmet', 'head', 4, 6000);
armor('goldChainmail', 'Gold Chainmail', 'chest', 5, 10000);
armor('goldGreaves', 'Gold Greaves', 'legs', 4, 8000);
armor('shadowHelmet', 'Shadow Helmet', 'head', 6, 12000);
armor('shadowScalemail', 'Shadow Scalemail', 'chest', 7, 20000);
armor('shadowGreaves', 'Shadow Greaves', 'legs', 6, 16000);
armor('moltenHelmet', 'Molten Helmet', 'head', 8, 18000);
armor('moltenBreastplate', 'Molten Breastplate', 'chest', 9, 30000);
armor('moltenGreaves', 'Molten Greaves', 'legs', 8, 24000);
// class-flavored sets (Terraria's "soft classes" are armor set bonuses per damage type)
armor('jungleHat', 'Jungle Hat', 'head', 5, 6000);        // MAGE set: -16% mana cost
armor('jungleShirt', 'Jungle Shirt', 'chest', 6, 10000);
armor('junglePants', 'Jungle Pants', 'legs', 6, 8000);   // research 04 §6: Jungle 5/6/6
armor('rangerHood', 'Ranger Hood', 'head', 3, 6000);      // RANGER set: +15% ranged damage
armor('rangerJerkin', 'Ranger Jerkin', 'chest', 5, 10000);
armor('rangerLeggings', 'Ranger Leggings', 'legs', 4, 8000);
// feet armor (boots) — the 4th armor slot on the paper-doll
armor('leatherBoots', 'Leather Boots', 'feet', 1, 400);
armor('ironBoots', 'Iron Boots', 'feet', 2, 1200);
armor('goldBoots', 'Gold Boots', 'feet', 3, 4000);
armor('moltenBoots', 'Molten Boots', 'feet', 4, 18000);

// --- accessories (equip in the 5 accessory slots; effects via .accessory) ---------------
const accessory = (id, name, value, acc) =>
  item(id, { name, type: 'accessory', accessory: acc, stack: 1, value });
accessory('hermesBoots', 'Hermes Boots', 8000, { moveSpeed: 1.6 });          // sprint
accessory('cloudInABottle', 'Cloud in a Bottle', 8000, { extraJumps: 1 });    // double jump
accessory('bandOfRegen', 'Band of Regeneration', 6000, { regen: 1 });         // +1 hp/s
accessory('luckyHorseshoe', 'Lucky Horseshoe', 5000, { noFallDamage: true });
accessory('shackle', 'Shackle', 800, { defense: 1 });
accessory('obsidianShield', 'Obsidian Shield', 12000, { defense: 2, noFallDamage: true });
accessory('amuletOfMight', 'Amulet of Might', 15000, { defense: 2, critBonus: 0.05 });
accessory('feralRing', 'Feral Ring', 10000, { moveSpeed: 1.15, critBonus: 0.03 });

// --- consumables / specials ---------------------------------------------------------------------
item('lifeCrystal', { name: 'Life Crystal', type: 'consumable', use: 'lifeCrystal', stack: 99, value: 7500 });
item('manaCrystal', { name: 'Mana Crystal', type: 'consumable', use: 'manaCrystal', stack: 99, value: 2500 });
item('magicMirror', { name: 'Magic Mirror', type: 'consumable', use: 'magicMirror', useTime: 90, stack: 1, value: 10000 });
item('lesserHealingPotion', { name: 'Lesser Healing Potion', type: 'consumable', use: 'heal', heal: 50, useTime: 30, stack: 30, value: 300 });
item('grapplingHook', { name: 'Grappling Hook', type: 'tool', tool: 'grapple', use: 'grapple', useTime: 8, stack: 1, value: 6000 });
item('hook', { name: 'Hook', type: 'material', value: 1000 });
item('bedroll', { name: 'Bedroll', type: 'block', placeTile: 'spawnPoint', useTime: 15, stack: 5, value: 800 });
item('stinger', { name: 'Stinger', type: 'material', value: 200 });
// spears (thrust) + flail (thrown ball on chain) — research 08 weapon classes
item('spear', { name: 'Spear', type: 'weapon', weapon: 'spear', damage: 8, useTime: 31, knockback: 6.5, stack: 1, value: 1500 });
item('trident', { name: 'Trident', type: 'weapon', weapon: 'spear', damage: 14, useTime: 31, knockback: 6, stack: 1, value: 5000 });
ITEMS.trident.element = 'water';
item('ballOHurt', { name: "Ball O' Hurt", type: 'weapon', weapon: 'flail', damage: 15, useTime: 45, knockback: 5.5, stack: 1, value: 10000 });
ITEMS.ballOHurt.element = 'shadow';
item('acorn', { name: 'Acorn', type: 'block', placeTile: 'sapling', useTime: 15 }); // sapling handled as treeTrunk seed
item('suspiciousEye', { name: 'Suspicious Looking Eye', type: 'summon', boss: 'eyeOfCthulhu', stack: 20, value: 2500 });
item('slimeCrown', { name: 'Slime Crown', type: 'summon', boss: 'kingSlime', stack: 20, value: 2500 });
item('wormFood', { name: 'Worm Food', type: 'summon', boss: 'eaterOfWorlds', stack: 20, value: 2500 });

// dev/starter kit per progression gate 1: copper pick + axe + shortsword
export const STARTER_ITEMS = [
  ['woodPickaxe', 1],
  ['woodAxe', 1],
  ['woodenSword', 1],
];

// =====================================================================================================================
// v4.2 CONTENT: herbs + full alchemy set, vault guardian, rot boss, procession event, comet ore.
// Every number marked [T] is OUR tuning (research/terraria has no value for it) - listed in _reports/CONTENT_2026-12-08.md.
// =====================================================================================================================
// --- herbs: seeds plant a sprout tile; ripe plants drop the herb (entities/events.js grows them) ---------------------
for (const [id, h] of Object.entries(HERBS)) {
  item(h.seed, { name: `${h.name} Seed`, type: 'block', placeTile: sproutTile(id), useTime: 12, stack: 99, value: Math.round(h.value / 4) });
  if (!ITEMS[id]) item(id, { name: h.name, type: 'material', value: h.value });
}
item('alchemyTable', { name: 'Alchemy Table', type: 'block', placeTile: 'alchemyTable', useTime: 15, stack: 99, value: 20000 });   // research 04: 1/3 chance per ingredient is not consumed (crafting.js)

// --- potions [T numbers; durations 8 min like the documented Ironskin/Regeneration unless noted] ------------------
const potion = (id, name, buff, value = 250) => item(id, { name, type: 'consumable', use: 'buff', buff, useTime: 17, stack: 30, value });
item('healingPotion', { name: 'Healing Potion', type: 'consumable', use: 'heal', heal: 100, useTime: 30, stack: 30, value: 900 });   // [T] 2x the Lesser (research 04: 50)
item('manaPotion', { name: 'Mana Potion', type: 'consumable', use: 'mana', mana: 100, useTime: 20, stack: 30, value: 300 });          // [T] 2x the Lesser (50)
potion('swiftnessPotion', 'Swiftness Potion', 'swiftness');
potion('nightsightPotion', 'Nightsight Potion', 'nightsight');
potion('seekerPotion', 'Seeker Potion', 'seeker');
potion('prospectorPotion', 'Prospector Potion', 'prospector');
potion('featherfallPotion', 'Featherfall Potion', 'featherfall');
potion('hawkeyePotion', 'Hawkeye Potion', 'hawkeye');
potion('gillbreathPotion', 'Gillbreath Potion', 'gillbreath');
potion('cinderskinPotion', 'Cinderskin Potion', 'cinderskin', 400);
potion('lodesightPotion', 'Lodesight Potion', 'lodesight', 400);

// --- Cairnwarden (vault guardian) ------------------------------------------------------------------------------------
item('wardenSigil', { name: 'Warden Sigil', type: 'summon', boss: 'cairnwarden', stack: 20, value: 5000 });
item('wardenCore', { name: 'Warden Core', type: 'material', value: 8000 });
item('runeShard', { name: 'Rune Shard', type: 'material', value: 600 });
item('runeblade', { name: 'Runeblade', type: 'weapon', weapon: 'sword', damage: 26, useTime: 19, knockback: 6, element: 'lightning', stack: 1, value: 30000 });                  // [T]
bow('runeRepeater', 'Rune Repeater', 18, 20, 30000);                  // [T]
item('cairnStaff', { name: 'Cairn Staff', type: 'weapon', weapon: 'magic', damage: 32, mana: 12, useTime: 22, knockback: 4, element: 'lightning', bolt: 'bolt', stack: 1, value: 30000 });  // [T]
accessory('runewardCharm', 'Runeward Charm', 20000, { defense: 3, regen: 1 });       // crafted from the Warden Core

// --- Sporemother (evil-tier rot boss) -----------------------------------------------------------------------------
item('rotseed', { name: 'Rotseed', type: 'summon', boss: 'sporemother', stack: 20, value: 4000 });
item('sporeheart', { name: 'Sporeheart', type: 'material', value: 9000 });             // gates the Wall of Flesh (hell passage) - see bosses.js + recipes.js
item('blightScale', { name: 'Blight Scale', type: 'material', value: 700 });
item('rotcapStaff', { name: 'Rotcap Staff', type: 'weapon', weapon: 'magic', damage: 27, mana: 9, useTime: 20, knockback: 3, element: 'shadow', bolt: 'thorn', stack: 1, value: 28000 });    // [T]
accessory('sporeShroud', 'Spore Shroud', 18000, { defense: 2, moveSpeed: 1.1, noFallDamage: true });   // [T]

// --- the Lantern Procession (invasion) -------------------------------------------------------------------------------
item('processionLantern', { name: 'Procession Lantern', type: 'summon', boss: 'procession', stack: 20, value: 3000 });
item('lanternShard', { name: 'Lantern Shard', type: 'material', value: 500 });
item('pallidCloth', { name: 'Pallid Cloth', type: 'material', value: 400 });
item('marchbreaker', { name: 'Marchbreaker', type: 'weapon', weapon: 'spear', damage: 30, useTime: 24, knockback: 6.5, stack: 1, value: 26000 });                                   // [T]
accessory('bannerSash', "Bearer's Sash", 15000, { defense: 2, critBonus: 0.04 });                                                                                                    // [T] Standard-Bearer drop
accessory('captainsCrest', "Captain's Crest", 22000, { defense: 3, moveSpeed: 1.1 });                                                                                                // [T] Captain drop

// --- comet (falling-star event) ore + gear ---------------------------------------------------------------------------
block('starmetalOre', 'Starmetal Ore', 'starmetalOre', { value: 400 });
item('starmetalBar', { name: 'Starmetal Bar', type: 'material', value: 1600 });
pick('starmetalPickaxe', 'Starmetal Pickaxe', 60, 9, 17, 20000);          // [T]
item('starmetalBlade', { name: 'Starmetal Blade', type: 'weapon', weapon: 'sword', damage: 22, useTime: 20, knockback: 5.5, element: 'lightning', stack: 1, value: 22000 });    // [T]
armor('starmetalHelmet', 'Starmetal Helmet', 'head', 5, 14000);
armor('starmetalBreastplate', 'Starmetal Breastplate', 'chest', 6, 22000);
armor('starmetalGreaves', 'Starmetal Greaves', 'legs', 5, 18000);                  // set bonus (inventory.classBonus): +12% magic damage, -10% mana cost  [T]
