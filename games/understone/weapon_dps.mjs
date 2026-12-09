// Understone v4.3 (Feel): MEASURED weapon DPS parity table, driven through the REAL Combat.tick / Projectiles / minions.
//   node games/understone/weapon_dps.mjs            prints the table (also exported as dpsTable() for selftest_curve/feel)
// A stationary dummy (huge HP, no defense, no dodge, no knockback) stands at each class's natural range; the attack button is
// held for 20 s; DPS = damage dealt / 20 s (bows/guns include the cheapest ammo). hit-stop = the real FX engine's freeze total.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));
if (typeof document === 'undefined') {
  globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
  globalThis.window = globalThis;
  globalThis.localStorage = { getItem() { return null; }, setItem() {} };
}
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }

const { ITEMS } = await imp('js/items/items.js');
const { World, T, TILES } = await imp('js/world/world.js');
const { ENEMIES, Enemy } = await imp('js/entities/enemy.js');
const { Inventory } = await imp('js/items/inventory.js');
const { Player } = await imp('js/entities/player.js');
const { Projectiles } = await imp('js/entities/projectile.js');
const { Combat } = await imp('js/entities/combat.js');
const { FX } = await imp('js/render/fx.js');
const { mouse } = await imp('js/core/input.js');

const flatWorld = (w = 400, h = 200, floorTy = 120) => {
  const wd = new World(w, h, 5);
  for (let x = 0; x < w; x++) { wd.surface[x] = floorTy; for (let y = floorTy; y < h; y++) wd.tiles[y * w + x] = y === floorTy ? T.grass : T.dirt; }
  wd.spawnX = w / 2; wd.spawnY = floorTy;
  return wd;
};
// natural range (px from the player's centre to the dummy's centre) for each weapon class
const RANGE = { sword: 26, shortsword: 30, spear: 52, flail: 70, boomerang: 90, bow: 150, gun: 220, magic: 200, summon: 40 };
const RANGE_ITEM = { vilethorn: 100 };      // the thorn spike reaches ~9 tiles
const AIM_LIFT = { bow: 4 };                  // arrows drop (gravity .07): aim a touch high like a player does

export function measure(id, { seconds = 20, seed = 3, ammo = null } = {}) {
  const real = Math.random; Math.random = mulberry32(seed);
  try {
    const def = ITEMS[id]; const w = flatWorld(); const FLOOR = 120 * 16;
    const g = { world: w, enemies: [], tick: 0, progress: {}, inventory: new Inventory(), announce() {}, drops: { items: [], spawn() {}, spawnFromTile() {} }, audio: null, ITEMS, TILES };
    g.player = new Player(w); const p = g.player; p.getDefense = () => 0;
    g.projectiles = new Projectiles(w);
    g.fx = new FX(); g.fx.hitStopOn = true;
    g.hud = { open: false };
    const inv = g.inventory;
    inv.slots[0] = { id, count: 1 };
    if (def.ammo) inv.slots[1] = { id: ammo ?? (def.ammo === 'arrow' ? 'woodenArrow' : 'musketBall'), count: 9999 };
    inv.selected = 0;
    p.hpMax = p.hp = 1e9; p.iFrames = 1e9; p.mana = p.manaMax = 1e6; p.facing = 1;
    p.px = 200 * 16; p.py = FLOOR - p.h; p.vy = 0; p.ppx = p.px; p.ppy = p.py;
    const dummy = new Enemy('zombie', p.x + (RANGE_ITEM[id] ?? RANGE[def.weapon]), FLOOR);
    dummy.def = { ...dummy.def, hp: 1e9, def: 0, dodge: 0, kbResist: 1, dmg: 0, element: null }; dummy.hp = 1e9; dummy.tick = () => {};
    g.enemies.push(dummy);
    const aimX = dummy.cx, aimY = dummy.cy - (AIM_LIFT[def.weapon] ?? 0);
    g.camera = { screenToWorld: () => [aimX, aimY], viewW: () => 800, viewH: () => 600 };
    g.canvas = { width: 100, clientWidth: 100, height: 100, clientHeight: 100 };
    g.combat = new Combat(g);
    mouse.left = true;
    let frozen = 0, stops = 0;
    const origHS = g.fx.hitStopMs.bind(g.fx);
    g.fx.hitStopMs = (ms, o) => { const r = origHS(ms, o); if (r > 0) { stops++; frozen += r; } return r; };
    const hp0 = dummy.hp;
    const N = seconds * 60;
    for (let i = 0; i < N; i++) {
      g.tick = 1000 + i;
      if (p.swingTimer > 0) p.swingTimer--; if (p.swinging > 0) p.swinging--;
      // the real game rebuilds this adapter each tick from the inventory (main.js); the fields combat reads are the item's own
      p.heldItem = { ...def, id };
      p.mana = p.manaMax; p.iFrames = 1e9; dummy._tick = g.tick;
      g.fx.timeStep(16.667);                                    // hit-stop clock (stops are what we count; sim time stays fixed here)
      g.combat.tick();
      g.projectiles.tick(g);
      dummy.x = dummy.x; dummy.vx = 0; dummy.vy = 0;
    }
    const dealt = hp0 - dummy.hp;
    return { id, cls: def.weapon, listed: +(((def.damage + (def.ammo ? (ITEMS[ammo ?? (def.ammo === 'arrow' ? 'woodenArrow' : 'musketBall')].damage) : 0)) / def.useTime) * 60).toFixed(1),
      measured: +(dealt / seconds).toFixed(1), stopsPerSec: +(stops / seconds).toFixed(2), frozenPct: +(frozen / (seconds * 1000) * 100).toFixed(1) };
  } finally { Math.random = real; }
}

export const SET = ['woodenSword', 'copperSword', 'ironSword', 'goldSword', 'copperShortsword', 'ironShortsword', 'goldShortsword', 'spear', 'trident', 'darkLance',
  'woodenBow', 'ironBow', 'goldBow', 'demonBow', 'flintlockPistol', 'musket', 'rubyStaff', 'diamondStaff', 'waterBolt', 'vilethorn', 'ballOHurt', 'sunfury', 'enchantedBoomerang', 'slimeStaff'];
export function dpsTable(ids = SET) { return ids.filter((i) => ITEMS[i]).map((i) => { try { return measure(i); } catch (e) { return { id: i, error: String(e.message ?? e) }; } }); }

if (process.argv[1] && process.argv[1].endsWith('weapon_dps.mjs')) {
  const pad = (s, n) => String(s).padEnd(n);
  console.log(pad('weapon', 20) + pad('class', 11) + pad('listed', 8) + pad('measured', 10) + pad('stops/s', 9) + 'frozen%');
  for (const r of dpsTable()) console.log(r.error ? `${r.id}: ERROR ${r.error}` : pad(r.id, 20) + pad(r.cls, 11) + pad(r.listed, 8) + pad(r.measured, 10) + pad(r.stopsPerSec, 9) + r.frozenPct);
}
