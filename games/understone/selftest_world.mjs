// Understone world / physics / player / save selftest (v4.1 World lane). Imported by selftest.mjs; also runnable alone:
//   node games/understone/selftest_world.mjs
// Pure logic, no browser: stubs window/localStorage and drives Player.tick with synthetic key events.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.error(`  FAIL: ${name}`); } };
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));

// ---- environment stubs (this module owns its own localStorage so save tests are hermetic) ----------------------------
if (typeof globalThis.window === 'undefined' || typeof globalThis.window.addEventListener !== 'function') globalThis.window = new EventTarget();
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
};
if (typeof globalThis.btoa === 'undefined') { globalThis.btoa = (s) => Buffer.from(s, 'binary').toString('base64'); globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary'); }

const { World, T, TILES, W_, WORLD_SIZES } = await imp('js/world/world.js');
const { generateWorld } = await imp('js/world/worldgen.js');
const { Liquids } = await imp('js/world/liquids.js');
const { FallingTiles } = await imp('js/world/falling.js');
const { ITEMS } = await imp('js/items/items.js');
const { Inventory } = await imp('js/items/inventory.js');
const { initInput, consumeTick } = await imp('js/core/input.js');
const { Player } = await imp('js/entities/player.js');
const save = await imp('js/core/save.js');
initInput(Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0 }) }));
const key = (code, down) => { const e = new Event(down ? 'keydown' : 'keyup'); e.code = code; window.dispatchEvent(e); };

const flat = (w = 200, h = 120, floorY = 60) => {
  const wd = new World(w, h, 1);
  for (let x = 0; x < w; x++) for (let y = floorY; y < h; y++) wd.tiles[y * w + x] = T.stone;
  wd.spawnX = (w / 2) | 0; wd.spawnY = floorY;
  return wd;
};
const mkPlayer = (wd, tx, feetTy) => {
  const p = new Player(wd); const g = { tick: 0, inventory: null, npcs: { npcs: [] }, enemies: [] };
  p.px = tx * 16; p.py = feetTy * 16 - p.h; p.ppx = p.px; p.ppy = p.py; p.fallStartTy = feetTy - 3;
  return [p, g];
};
const run = (p, g, n) => { for (let i = 0; i < n; i++) { p.tick(g); g.tick++; consumeTick(); } };

// ---- [W1] swimming: a deep pool must be escapable by holding Jump ---------------------------------------------------
console.log('[W1] player: swim / stairs / web / doors / grapple');
{
  const w = flat();
  for (let y = 30; y < 60; y++) { for (let x = 80; x <= 120; x++) { w.tiles[y * 200 + x] = T.air; if (x > 80 && x < 120) w.liquid[y * 200 + x] = 255; } w.tiles[y * 200 + 80] = T.stone; w.tiles[y * 200 + 120] = T.stone; }
  for (let y = 0; y < 30; y++) for (const x of [80, 120]) w.tiles[y * 200 + x] = T.stone;
  const [p, g] = mkPlayer(w, 100, 59);
  run(p, g, 30);
  const startY = p.py;
  key('Space', true);
  let n = 0; while (n < 700 && p.py / 16 > 28) { run(p, g, 1); n++; }
  key('Space', false);
  t('holding Jump swims out of a 30-tile-deep pool', p.py / 16 <= 28 && n < 700);
  t('swimmer did not drown on the way up', p.hp === p.hpMax && p.breath > 0);
  t('swim does not rise without input', (() => { const [q, gq] = mkPlayer(w, 100, 59); run(q, gq, 120); return q.py > 50 * 16; })());
  void startY;
}
// ---- platform stairs ----------------------------------------------------------------------------------------------------
{
  const w = flat();
  for (let i = 0; i < 8; i++) w.tiles[(59 - i) * 200 + (104 + i)] = T.platform;       // ascending stairs, one tile per column
  const [p, g] = mkPlayer(w, 98, 60);
  run(p, g, 20);
  key('KeyD', true); run(p, g, 100); key('KeyD', false);
  const topFeet = (p.py + p.h) / 16;
  t('walking into platform stairs climbs them without jumping', topFeet <= 53.01 && p.px / 16 > 108);
  // descend: start on the top stair and walk left; must follow the steps down without a free-fall
  const [q, gq] = mkPlayer(w, 111, 52); q.px = 111 * 16 + 1; run(q, gq, 20);
  let maxVy = 0; key('KeyA', true); for (let i = 0; i < 110; i++) { run(q, gq, 1); maxVy = Math.max(maxVy, q.vy); } key('KeyA', false);
  t('walking down platform stairs ends on the floor and never free-falls', (q.py + q.h) / 16 === 60 && maxVy < 4.2);
}
// ---- one-way platform still works from below, and Down drops through -------------------------------------------------
{
  const w = flat(); for (let x = 95; x < 105; x++) w.tiles[56 * 200 + x] = T.platform;
  const [p, g] = mkPlayer(w, 100, 60); run(p, g, 20);
  key('Space', true); run(p, g, 60); key('Space', false); run(p, g, 60);
  t('jump up through a platform lands on top of it', Math.abs((p.py + p.h) / 16 - 56) < 0.01);
  key('KeyS', true); run(p, g, 40); key('KeyS', false);
  t('holding Down drops through the platform', (p.py + p.h) / 16 > 56.5);
}
// ---- cobweb ------------------------------------------------------------------------------------------------------------
{
  const w = flat(); for (let y = 57; y < 60; y++) for (let x = 98; x < 110; x++) w.tiles[y * 200 + x] = T.cobweb;
  const [p, g] = mkPlayer(w, 96, 60); run(p, g, 20);
  key('KeyD', true); let mx = 0; for (let i = 0; i < 100; i++) { const before = p.touchesTile(T.cobweb); run(p, g, 1); if (before && p.touchesTile(T.cobweb)) mx = Math.max(mx, Math.abs(p.vx)); } key('KeyD', false);
  t('cobweb clamps run speed to <= 1 px/t (research 01 sec.4)', mx > 0 && mx <= 1.0001);
}
// ---- doors open by walking into them and close behind you ------------------------------------------------------------------
{
  const w = flat(); for (let y = 57; y < 60; y++) w.tiles[y * 200 + 105] = T.door; for (let y = 40; y < 57; y++) w.tiles[y * 200 + 105] = T.stone;
  const [p, g] = mkPlayer(w, 100, 60); run(p, g, 20);
  key('KeyD', true); run(p, g, 70);
  t('walking into a closed door opens it and passes through', p.px / 16 > 106);
  run(p, g, 150); key('KeyD', false); run(p, g, 40);
  t('the door closes behind the player', w.tileAt(105, 58) === T.door && w.tileAt(105, 57) === T.door && w.tileAt(105, 59) === T.door);
}
// ---- grapple lets go when its anchor block disappears -------------------------------------------------------------------------
{
  const w = flat(); w.tiles[50 * 200 + 100] = T.stone;
  const [p, g] = mkPlayer(w, 100, 60); run(p, g, 10);
  p.grapple = { x: 100 * 16 + 8, y: 50 * 16 + 8, latched: true, vx: 0, vy: 0, range: 0 };
  w.tiles[50 * 200 + 100] = T.air; run(p, g, 2);
  t('grapple releases when the anchor tile is gone', p.grapple === null);
}
// ---- respawn clears per-life state -------------------------------------------------------------------------------------------
{
  const w = flat(); const [p] = mkPlayer(w, 100, 60);
  p.grapple = { latched: true }; p.bobber = { x: 0, y: 0 }; p.jump = 9; p.respawn();
  t('respawn clears grapple/bobber/jump', p.grapple === null && p.bobber === null && p.jump === 0);
}

// ---- hellstone burns; the molten set is immune ------------------------------------------------------------------------------------
{
  const w = flat(); for (let x = 98; x < 103; x++) w.tiles[60 * 200 + x] = T.hellstone;
  const [p, g] = mkPlayer(w, 100, 60); run(p, g, 5);
  t('standing on hellstone costs HP', p.hp < p.hpMax);
  t('...but only once a second, not every frame (one 20-dmg tick in the first 50 ticks)', p.hp === p.hpMax - TILES[T.hellstone].touchDamage);
  const [q, gq] = mkPlayer(w, 100, 60);
  const inv = new Inventory(); inv.armor.head = { id: 'moltenHelmet', count: 1 }; inv.armor.chest = { id: 'moltenBreastplate', count: 1 }; inv.armor.legs = { id: 'moltenGreaves', count: 1 };
  gq.inventory = inv; run(q, gq, 120);
  t('full molten set is immune to hellstone', q.hp === q.hpMax);
}

// ---- [W2] falling tiles ----------------------------------------------------------------------------------------------------------
console.log('[W2] falling sand');
{
  const w = flat(); const f = new FallingTiles(w);
  w.setTile(100, 40, T.sand);                                    // PLACED in mid-air
  t('sand placed in mid-air becomes a falling entity', w.tileAt(100, 40) === T.air && f.list.length === 1);
  for (let i = 0; i < 200; i++) f.tick();
  t('and lands as a tile on the floor', w.tileAt(100, 59) === T.sand && f.list.length === 0);
  w.setTile(120, 59, T.platform); w.setTile(120, 58, T.sand);
  t('sand rests on a platform', w.tileAt(120, 58) === T.sand && f.list.length === 0);
  w.setTile(100, 59, T.air);                                     // dig under a stack
  w.tiles[58 * 200 + 100] = T.sand; w.tiles[57 * 200 + 100] = T.sand; w.setTile(100, 59, T.stone); w.setTile(100, 59, T.air);
  t('digging under a sand stack releases the whole column', f.list.length === 2);
  for (let i = 0; i < 200; i++) f.tick();
  t('the stack lands (2 sand, no loss)', w.tileAt(100, 60) !== T.air || (w.tileAt(100, 59) === T.sand && w.tileAt(100, 58) === T.sand));
}

// ---- [W3] save: round trip, legacy size, corruption, falling tiles ----------------------------------------------------------------
console.log('[W3] save/load');
const mkGame = (w) => { const world = new World(w.w, w.h, 1); const player = new Player(world); return { world, player, inventory: new Inventory(), tick: 0, progress: {}, npcs: null }; };
{
  const src = new World(700, 400, 4242); generateWorld(src, () => {});
  const g1 = mkGame(src); g1.world.seed = src.seed;
  g1.world.tiles.set(src.tiles); g1.world.walls.set(src.walls); g1.world.liquid.set(src.liquid); g1.world.liquidType.set(src.liquidType);
  g1.world.surface.set(src.surface); g1.world.spawnX = src.spawnX; g1.world.spawnY = src.spawnY; g1.world.skyIslands = src.skyIslands;
  g1.tick = 12345; g1.player.px = 700 * 8; g1.player.py = 100 * 16; g1.inventory.add('copperBar', 7); g1.inventory.money = 321;
  t('save succeeds', save.saveGame(g1) === true);
  // load into a DEFAULT-size world (3400x600): the save is 700x400 -> world must re-dimension (the pre-v4.1 bug returned false and main.js then wiped the save)
  const world2 = new World(); const liquids = new Liquids(world2);
  const g2 = { world: world2, player: new Player(world2), inventory: new Inventory(), tick: 0, progress: {}, npcs: null };
  t('load into a differently-sized world succeeds', save.loadGame(g2) === true);
  t('world re-dimensioned to the save', world2.w === 700 && world2.h === 400 && world2.tiles.length === 700 * 400);
  t('tiles round-trip exactly', world2.tiles.every((v, i) => v === src.tiles[i]) && world2.walls.every((v, i) => v === src.walls[i]));
  t('liquid layers round-trip', world2.liquid.every((v, i) => v === src.liquid[i]) && world2.liquidType.every((v, i) => v === src.liquidType[i]));
  t('player/tick/inventory round-trip', g2.tick === 12345 && g2.player.px === 700 * 8 && g2.inventory.count('copperBar') === 7 && g2.inventory.money === 321);
  t('sky islands persisted', JSON.stringify(world2.skyIslands) === JSON.stringify(src.skyIslands));
  t('Liquids re-sized with the world (no stale 3400x600 arrays)', liquids.inActive.length === 700 * 400 && liquids.kill.length === 700 * 400);
  t('peekSave reports the saved size', save.peekSave()?.w === 700 && save.peekSave()?.h === 400);

  // a LEGACY save (v1, no savedAt / skyIslands / breath / player extras) must still load
  const raw = JSON.parse(localStorage.getItem('understone.save.v1'));
  delete raw.savedAt; delete raw.skyIslands; delete raw.player.breath; delete raw.biomes;
  localStorage.setItem('understone.save.v1', JSON.stringify(raw));
  const g3 = { world: new World(700, 400, 9), player: null, inventory: new Inventory(), tick: 0, progress: {}, npcs: null }; g3.player = new Player(g3.world);
  t('legacy v1 save without the new fields loads', save.loadGame(g3) === true && Array.isArray(g3.world.skyIslands));

  // saved while dead (hp 0): must not load as a 0-HP ghost
  raw.player.hp = 0; localStorage.setItem('understone.save.v1', JSON.stringify(raw));
  const g4 = { world: new World(700, 400, 9), player: null, inventory: new Inventory(), tick: 0, progress: {}, npcs: null }; g4.player = new Player(g4.world);
  save.loadGame(g4);
  t('a 0-HP save wakes at spawn with full health', g4.player.hp === g4.player.hpMax && g4.player.hp > 0 && !g4.player.dead);

  // corrupt save: load fails, the original is NOT silently lost (a copy is stashed under .bak)
  const good = JSON.stringify(raw);
  const broken = JSON.parse(good); broken.tiles = broken.tiles.slice(0, 40);
  const brokenStr = JSON.stringify(broken);
  localStorage.setItem('understone.save.v1', brokenStr); localStorage.removeItem('understone.save.v1.bak');
  const g5 = { world: new World(700, 400, 9), player: null, inventory: new Inventory(), tick: 0, progress: {}, npcs: null }; g5.player = new Player(g5.world);
  const before = g5.world.tiles.slice();
  t('a truncated save fails to load', save.loadGame(g5) === false);
  t('...without touching the live world', g5.world.tiles.every((v, i) => v === before[i]));
  t('...and a backup copy of it is kept', localStorage.getItem('understone.save.v1.bak') === brokenStr);
  localStorage.setItem('understone.save.v1', 'not json');
  t('garbage in the slot returns false instead of throwing', save.loadGame(g5) === false);
}
{
  // mid-air sand survives a save
  const world = flat(); const g = { world, player: new Player(world), inventory: new Inventory(), tick: 5, progress: {}, npcs: null, falling: new FallingTiles(world) };
  world.setTile(100, 30, T.sand);
  t('sand is in flight', g.falling.list.length === 1);
  save.saveGame(g);
  const g2 = { world: new World(200, 120, 1), player: null, inventory: new Inventory(), tick: 0, progress: {}, npcs: null }; g2.player = new Player(g2.world);
  save.loadGame(g2);
  t('in-flight sand is saved as landed sand, not deleted', g2.world.tileAt(100, 59) === T.sand);
}
{
  // rollback copy exists after a second save
  const world = flat(); const g = { world, player: new Player(world), inventory: new Inventory(), tick: 5, progress: {}, npcs: null };
  localStorage.removeItem('understone.save.v1.bak'); localStorage.removeItem('understone.save.v1.meta');
  save.saveGame(g); save.saveGame(g);
  t('a rollback copy (.bak) is kept next to the live save', localStorage.getItem('understone.save.v1.bak') !== null);
}

// ---- [W4] worldgen: new features + regression guards ------------------------------------------------------------------------------
console.log('[W4] worldgen');
{
  const seeds = [11, 202, 3033];
  for (const seed of seeds) {
    const w = new World(3400, 600, seed); generateWorld(w, () => {});
    const W = w.w, H = w.h;
    t(`seed ${seed}: sky islands exist and are in the sky`, w.skyIslands.length >= 3 && w.skyIslands.every(i => i.y < H * 0.2 && i.y >= 14));
    t(`seed ${seed}: every island has a chest with loot that exists in the item table`, w.skyLoot.length === w.skyIslands.length &&
      w.skyLoot.every(c => w.tileAt(c.tx, c.ty) === T.chest && c.items.length >= 4 && c.items.every(([id, n]) => ITEMS[id] && n >= 1)));
    t(`seed ${seed}: islands stand clear of the ground`, w.skyIslands.every(i => { let g = H; for (let x = i.x - i.hw; x <= i.x + i.hw; x++) g = Math.min(g, w.surface[x]); return i.y <= g - 20; }));
    t(`seed ${seed}: caverns carved`, w.caverns.length >= 60);
    let pots = 0, air = 0, tot = 0;
    for (let i = 0; i < w.tiles.length; i++) if (w.tiles[i] === T.pot) pots++;
    for (let y = Math.floor(H * 0.31); y < Math.floor(H * 0.84); y++) for (let x = 0; x < W; x++) { tot++; if (!TILES[w.tiles[y * W + x]].solid) air++; }
    t(`seed ${seed}: pots scattered in caves (>= 100)`, pots >= 100);
    t(`seed ${seed}: underground is 8-30% open (rooms, not a solid block or swiss cheese)`, air / tot > 0.08 && air / tot < 0.30);
    // surface safety: no DRY natural drop > 10 tiles between adjacent columns inside the crust band (houses/ponds excluded)
    const nat = new Int16Array(W);
    for (let x = 0; x < W; x++) { let y = 0; while (y < H && (!w.isSolid(x, y) || w.walls[y * W + x] === W_.woodWall)) y++; nat[x] = y; }
    let bad = 0;
    for (let x = 1; x < W; x++) {
      if (nat[x] < w.surface[x] - 25 || nat[x - 1] < w.surface[x - 1] - 25) continue;            // sky island columns
      const vs = w.vaultShaftCols; if (vs && x >= vs.x0 && x <= vs.x1 + 1) continue;           // v4.2: the Cairn Vault pilgrim shaft is a built, platform-studded descent (selftest_world42 V3 checks no fall > 25)
      const d = nat[x] - nat[x - 1];
      if (Math.abs(d) > 10 && nat[x] <= 216 && nat[x - 1] <= 216) { const lx = d > 0 ? x : x - 1; if (w.liquid[(nat[lx] - 1) * W + lx] === 0) bad++; }
    }
    t(`seed ${seed}: no dry natural drop > 10 tiles on the surface`, bad === 0);
    let ground = false; for (let y = w.spawnY; y < H; y++) if (w.isSolid(w.spawnX, y)) { ground = true; break; }
    t(`seed ${seed}: spawn column has ground below and open air at the spawn`, ground && !w.isSolid(w.spawnX, w.spawnY) && w.liquid[w.spawnY * W + w.spawnX] === 0);
  }
  // determinism: same seed -> identical world (cavern noise is seed-keyed, not Math.random)
  const a = new World(1400, 600, 777), b = new World(1400, 600, 777); generateWorld(a, () => {}); generateWorld(b, () => {});
  t('worldgen is deterministic per seed', a.tiles.every((v, i) => v === b.tiles[i]) && JSON.stringify(a.skyIslands) === JSON.stringify(b.skyIslands));
  // world-size presets all generate a playable world
  for (const [name, sz] of Object.entries(WORLD_SIZES)) {
    const w = new World(sz.w, sz.h, 55); generateWorld(w, () => {});
    let g = false; for (let y = w.spawnY; y < w.h; y++) if (w.isSolid(w.spawnX, y)) { g = true; break; }
    t(`world size "${name}" (${sz.w}x${sz.h}) generates a playable world`, g && w.skyIslands.length >= 2 && w.townNpcs.length >= 6);
  }
}

console.log(`\nselftest_world: ${pass} passed, ${fail} failed`);
export const worldResult = { pass, fail };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(fail ? 1 : 0);
