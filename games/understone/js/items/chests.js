// Chest storage + worldgen loot seeding.
// Loot pools follow research/terraria/02 chest tables in spirit, restricted to items
// that exist in the v1 database (accessories deferred — Magic Mirror IS included).

import { rng } from '../world/worldgen.js';
import { LAYERS, WORLD_H } from '../config.js';

export const CHEST_SLOTS = 20;

// Loot as DATA (so reachability.mjs can prove every id is real). [id, weight]
export const CHEST_PRIMARY = {
  shallow: [['magicMirror', 14], ['lifeCrystal', 16], ['ironBow', 20], ['ironSword', 20], ['ironPickaxe', 30]],
  deep: [['magicMirror', 14], ['lifeCrystal', 16], ['goldBow', 20], ['silverSword', 20], ['goldPickaxe', 30]],
};
// one extra accessory roll (vanilla: accessories live in chests, not just on an anvil)
export const CHEST_ACCESSORY = {
  shallow: { chance: 0.12, pool: [['shackle', 3], ['luckyHorseshoe', 2], ['hermesBoots', 1]] },
  deep: { chance: 0.22, pool: [['cloudInABottle', 3], ['hermesBoots', 3], ['bandOfRegen', 3], ['feralRing', 2], ['obsidianShield', 1], ['amuletOfMight', 1]] },
};
export const CHEST_FILLERS = [  // [id, chance, min, span, deepOnly]
  ['torch', 0.9, 5, 10], ['woodenArrow', 0.8, 15, 20], ['silverBar', 0.6, 2, 4, 'shallowOnly'], ['goldBar', 0.6, 2, 4, 'deepOnly'],
  ['gel', 0.5, 3, 6], ['bomb', 0.35, 2, 4], ['wood', 0.4, 10, 15], ['musketBall', 0.25, 20, 30],
  ['lesserHealingPotion', 0.3, 1, 3], ['ironskinPotion', 0.15, 1, 2, 'deepOnly'], ['swiftnessPotion', 0.1, 1, 2], ['nightsightPotion', 0.1, 1, 2], ['daybloomSeed', 0.12, 2, 3], ['glowrootSeed', 0.1, 2, 3, 'deepOnly'],
  ['flamingArrow', 0.3, 10, 15, 'deepOnly'], ['demonite', 0.2, 3, 6, 'deepOnly'], ['waterBolt', 0.12, 1, 0, 'deepOnly'],
];
export const CHEST_LOOT_IDS = new Set([
  ...Object.values(CHEST_PRIMARY).flat().map((x) => x[0]),
  ...Object.values(CHEST_ACCESSORY).flatMap((a) => a.pool.map((x) => x[0])),
  ...CHEST_FILLERS.map((f) => f[0]),
]);

export class Chests {
  constructor(world) {
    this.world = world;
    this.map = new Map();     // "tx,ty" → [{id,count}|null × CHEST_SLOTS]
  }

  key(tx, ty) { return `${tx},${ty}`; }
  get(tx, ty) { return this.map.get(this.key(tx, ty)) ?? null; }

  ensure(tx, ty) {
    const k = this.key(tx, ty);
    if (!this.map.has(k)) this.map.set(k, new Array(CHEST_SLOTS).fill(null));
    return this.map.get(k);
  }

  isEmpty(tx, ty) {
    const c = this.get(tx, ty);
    return !c || c.every(s => !s);
  }

  remove(tx, ty) { this.map.delete(this.key(tx, ty)); }

  // seed loot for all worldgen cabin chests (world.genChests = [[tx,ty],...])
  seedWorldLoot() {
    const rand = rng(this.world.seed ^ 0x5eed);
    const pick = (list) => {
      let r = rand() * list.reduce((a, x) => a + x[1], 0);
      for (const x of list) { r -= x[1]; if (r <= 0) return x[0]; }
      return list[0][0];
    };
    for (const [tx, ty] of this.world.genChests ?? []) {
      const slots = this.ensure(tx, ty);
      const depthFrac = ty / WORLD_H;
      const deep = depthFrac > LAYERS.cavern;
      const tier = deep ? 'deep' : 'shallow';
      let i = 0;
      const put = (id, count) => { if (i < CHEST_SLOTS) slots[i++] = { id, count }; };

      put(pick(CHEST_PRIMARY[tier]), 1);
      const acc = CHEST_ACCESSORY[tier];
      if (rand() < acc.chance) put(pick(acc.pool), 1);
      for (const [id, chance, min, span, only] of CHEST_FILLERS) {
        if (only === 'deepOnly' && !deep) continue;
        if (only === 'shallowOnly' && deep) continue;
        if (rand() < chance) put(id, min + (span ? (rand() * span | 0) : 0));
      }
    }
  }
}
