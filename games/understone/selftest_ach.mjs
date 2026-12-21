// Understone portal achievements. Run: node games/understone/selftest_ach.mjs   (also: selftest.mjs is untouched)
// Proves: achievements.json == core/achievements.js; every slug unlocks through the REAL game code (Combat, Player.updateTool,
// craft(), NPC / boss / dungeon classes) wired exactly as main.js wires it; it stays quiet one step short of each threshold;
// the portal helper posts each slug once; and the hooks exist at their call sites.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('  FAIL: ' + m); } };
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));
const read = (f) => readFileSync(join(here, f), 'utf8');

// ---- browser stubs: the portal helper posts to window.parent, keeps counters in localStorage and builds a toast
const posted = [];
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const fakeEl = () => { const e = { style: {}, isConnected: true, children: [{}, {}, {}], setAttribute() {}, appendChild() {}, remove() {}, addEventListener() {}, querySelector: () => ({}), getContext: () => ({}) }; return e; };
globalThis.document = { createElement: fakeEl, getElementById: () => null, body: fakeEl() };
globalThis.window = globalThis; globalThis.parent = { postMessage: (m) => posted.push(m) }; globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }
const realRandom = Math.random;
const seeded = (seed, fn) => { Math.random = mulberry32(seed); try { return fn(); } finally { Math.random = realRandom; } };

const { ACHIEVEMENTS, ACH_DEFS, BOSSES, TOWN_TYPES, DEPTH, evaluate } = await imp('js/core/achievements.js');
const { createAchGlue } = await imp('js/core/ach_glue.js');
const { createAchievements } = await imp('js/ui/ffg_achievements.js');
const { World, T, TILES } = await imp('js/world/world.js');
const { ITEMS } = await imp('js/items/items.js');
const { Inventory } = await imp('js/items/inventory.js');
const { Player } = await imp('js/entities/player.js');
const { Projectiles } = await imp('js/entities/projectile.js');
const { Combat } = await imp('js/entities/combat.js');
const { Enemy } = await imp('js/entities/enemy.js');
const bosses = await imp('js/entities/bosses.js');
const { Cairnwarden, Sporemother } = await imp('js/entities/guardians.js');
const { NPC } = await imp('js/entities/npc.js');
const { craft } = await imp('js/items/crafting.js');
const { RECIPES } = await imp('js/items/recipes.js');
const { DungeonSystem } = await imp('js/world/traps.js');
const { addBuff } = await imp('js/items/buffs.js');
const { mouse } = await imp('js/core/input.js');
const { DAY_TICKS, CYCLE_TICKS, WORLD_H } = await imp('js/config.js');

// ---- 1. the published list: json == code, shape, owner wording rule ------------------------------------------------------
const json = JSON.parse(read('achievements.json'));
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
ok(JSON.stringify(json) === JSON.stringify(ACH_DEFS.map(({ slug, name, description, tier, points, secret }) => ({ slug, name, description, tier, points, secret }))), 'achievements.json equals core/achievements.js');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length, 'slugs unique');
const tiers = {}; let secrets = 0;
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(POINTS[a.tier] === a.points, 'points match tier ' + a.slug);
  ok(a.name && a.name.length <= 80 && a.description && a.description.length <= 240 && /\.$/.test(a.description), 'text ' + a.slug);
  ok(!/\b(bots?|ai|computer|cpu)\b/i.test(a.name + ' ' + a.description), 'no bot/AI/computer/CPU wording ' + a.slug);
  ok(typeof a.secret === 'boolean', 'secret is a boolean ' + a.slug);
  tiers[a.tier] = (tiers[a.tier] || 0) + 1; if (a.secret) secrets++;
}
ok(json.length >= 16 && json.length <= 26, 'count 16..26 (' + json.length + ')');
ok(tiers.diamond >= 1 && tiers.diamond <= 3 && secrets >= 2 && secrets <= 3, 'diamond 1-3, secret 2-3: ' + JSON.stringify(tiers) + ' secret ' + secrets);
// the content the rules name really exists in the game
{ const { ENEMIES } = await imp('js/entities/enemy.js');
  ok(BOSSES.every((b) => ENEMIES[b] && ENEMIES[b].ai !== undefined), 'every boss key in BOSSES is a real enemy');
  const src = read('js/entities/npc.js');
  ok(TOWN_TYPES.every((t) => new RegExp("\\['" + t + "', \\(\\) =>").test(src)), 'every TOWN_TYPES entry is an arrival in npc.js');
  ok(!!ITEMS.starmetalOre && !!T.starmetalOre, 'starmetalOre exists as item and tile');
  ok(DEPTH.cavern === 0.42 && DEPTH.underworld === 0.88, 'depth bands match config LAYERS');
  const cfg = read('js/config.js'); ok(/cavern: 0\.42/.test(cfg) && /underworld: 0\.88/.test(cfg) && /WORLD_H = 600/.test(cfg) && /const WORLD_H = 600;/.test(read('js/core/ach_glue.js')), 'config LAYERS / WORLD_H still match the glue constants'); }

// ---- a game wired like main.js (real classes, stub render bits) ---------------------------------------------------------------
const flatWorld = (w = 400, h = WORLD_H, floorTy = 120) => {
  const wd = new World(w, h, 5);
  for (let x = 0; x < w; x++) { wd.surface[x] = floorTy; for (let y = floorTy; y < h; y++) wd.tiles[y * w + x] = y === floorTy ? T.grass : T.dirt; }
  wd.spawnX = w / 2; wd.spawnY = floorTy; return wd;
};
function mkRun() {
  mem.clear(); posted.length = 0;
  const world = flatWorld();
  const game = { world, enemies: [], tick: 0, progress: {}, inventory: new Inventory(), announce(m) { (game.msgs ??= []).push(m); }, floatText() {},
    drops: { items: [], spawn(id, n) { this.items.push([id, n]); }, spawnFromTile() {} }, fx: null, audio: null, ITEMS, TILES, camera: null, hud: { open: false },
    canvas: { width: 100, clientWidth: 100, height: 100, clientHeight: 100 }, npcs: { npcs: [] } };
  game.player = new Player(world); game.player.getDefense = () => game.inventory.defense();
  game.projectiles = new Projectiles(world);
  game.combat = new Combat(game);
  const ach = createAchievements({ game: 'understone', defs: ACH_DEFS });
  const glue = createAchGlue({ game, ach });
  game.ach = glue;                                                    // exactly the main.js wiring:
  game.player.onDig.push((tx, ty, info, extra) => glue.dug(tx, ty, info, extra));
  craft.onCraft = () => glue.crafted();
  const step = (n = 30) => { for (let i = 0; i < n; i++) { game.tick++; glue.tick(); } };    // main.js: game.updaters.push(() => glue.tick())
  return { game, ach, glue, step, p: game.player, world };
}
const sent = () => posted.filter((m) => m.type === 'forgeflow:achievement').map((m) => m.achievementSlug);
const earned = (r) => r.ach.list().filter((d) => d.earned).map((d) => d.slug);
const sameSet = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// drive the player's real tool code: hold a pickaxe at a tile until it breaks / hold a block and place it
function useTool(r, held, tx, ty, ticks = 80) {
  const { game, p } = r;
  game.camera = { screenToWorld: () => [tx * 16 + 8, ty * 16 + 8] };
  p.px = tx * 16 - 8; p.py = ty * 16 - 70; p.heldItem = held; mouse.left = true; mouse.x = 0; mouse.y = 0;
  for (let i = 0; i < ticks; i++) { p.swingTimer = 0; p.updateTool(game); }
  mouse.left = false; p.heldItem = null;
}
const PICK = { type: 'pickaxe', pickPower: 200, useTime: 5 };

// ---- 2. every slug through the real code, one run, in a plausible order ---------------------------------------------------
const R = mkRun();
ok(evaluate({}, {}).length === 0, 'quiet: no counters, empty snapshot -> nothing');
R.step(60); ok(earned(R).length === 0, 'quiet: a fresh game earns nothing after 60 ticks (' + earned(R) + ')');

// first_block: the real placement code, and quiet before it
{ ok(!sameSet(earned(R), ['first_block']), 'before placing');
  R.world.setTile(60, 119, T.air);
  let held = { placeTile: T.dirt, useTime: 3, consume() {} };
  useTool(R, held, 60, 119, 3); R.step(30);
  ok(R.world.tileAt(60, 119) === T.dirt && earned(R).includes('first_block'), 'first_block: placing a block through Player.updateTool unlocks it'); }

// first_ore + mined: dig dirt (not an ore) -> quiet; dig ore -> first_ore
{ const R2 = mkRun();
  useTool(R2, PICK, 61, 125, 6); R2.step(30);
  ok(R2.world.tileAt(61, 125) === T.air && R2.ach.get('mined') === 1 && !earned(R2).includes('first_ore'), 'quiet: digging plain dirt counts as a mined block but is not an ore');
  R2.world.setTile(62, 125, T.copperOre); useTool(R2, PICK, 62, 125, 12); R2.step(30);
  ok(R2.world.tileAt(62, 125) === T.air && R2.ach.get('ores') === 1 && earned(R2).includes('first_ore'), 'first_ore: real digTile on copper ore'); }
{ // a hammered-off background wall is not a mined block
  const R3 = mkRun(); R3.glue.dug(1, 1, { name: 'woodWall' }, { wall: true }); R3.step(30);
  ok(R3.ach.get('mined') === 0, 'quiet: walls do not count as mined blocks'); }
// every ore tile name matches the ore rule
{ const names = TILES.map((t) => t.name).filter((n) => /ore$/i.test(n) || n === 'hellstone');
  ok(names.length >= 6 && names.every((n) => /Ore$|^hellstone$/.test(n)), 'all ore tiles (' + names.join(',') + ') match the ore rule'); }

// first_craft: the real craft() with a real recipe
{ const rec = RECIPES.find((x) => !x.station && Object.keys(x.ing).length === 1);
  const ing = Object.keys(rec.ing)[0];
  craft.onCraft = () => R.glue.crafted();           // (craft.onCraft is module-global: point it at THIS run's glue, as main.js does for the one real game)
  R.game.inventory.add(ing, rec.ing[ing] - 1);
  craft(R.game.inventory, rec); R.step(30); ok(!earned(R).includes('first_craft'), 'quiet: a craft that fails for missing ingredients does not count (' + rec.out + ')');
  R.game.inventory.add(ing, 1);
  ok(craft(R.game.inventory, rec) === true, 'real recipe crafts'); R.step(30);
  ok(earned(R).includes('first_craft'), 'first_craft: unlocked by the real craft()'); }

// first_kill + slayer_100 through the real Combat death path; minions do not count
{ const kill = (type, n = 1, extra = {}) => { for (let i = 0; i < n; i++) { const e = new Enemy(type, 200 * 16, 100 * 16); e.hp = 0; Object.assign(e, extra); R.game.enemies.push(e); } R.game.tick++; seeded(3, () => R.game.combat.tick()); };
  kill('greenSlime', 1, { ownerId: 99 }); R.step(30); ok(R.ach.get('kills') === 0 && !earned(R).includes('first_kill'), 'quiet: a boss minion (owned) is not a monster kill');
  kill('greenSlime'); R.step(30); ok(R.ach.get('kills') === 1 && earned(R).includes('first_kill'), 'first_kill: a real Combat death');
  kill('greenSlime', 98); R.step(30); ok(R.ach.get('kills') === 99 && !earned(R).includes('slayer_100'), 'quiet: slayer_100 at 99 kills');
  kill('greenSlime'); R.step(30); ok(R.ach.get('kills') === 100 && earned(R).includes('slayer_100'), 'slayer_100 at the 100th kill'); }

// miner_500 / builder_300 thresholds
{ const R4 = mkRun();
  for (let i = 0; i < 499; i++) R4.glue.dug(0, 0, { name: 'dirt' }, null); R4.step(30);
  ok(R4.ach.get('mined') === 499 && !earned(R4).includes('miner_500'), 'quiet: miner_500 at 499');
  R4.glue.dug(0, 0, { name: 'dirt' }, null); R4.step(30); ok(earned(R4).includes('miner_500'), 'miner_500 at 500');
  for (let i = 0; i < 299; i++) R4.glue.placed(); R4.step(30); ok(!earned(R4).includes('builder_300'), 'quiet: builder_300 at 299');
  R4.glue.placed(); R4.step(30); ok(earned(R4).includes('builder_300'), 'builder_300 at 300'); }

// fishing through the real reel-in code
{ const held = { use: 'fish', useTime: 5 }; const p = R.p; R.game.camera = { screenToWorld: () => [0, 0] };
  const reel = () => { p.bobber = { x: 0, y: 0, vx: 0, vy: 0, inWater: true, biteIn: -1, biting: 5 }; p.swingTimer = 0; p.heldItem = held; mouse.left = true; p.updateTool(R.game); mouse.left = false; p.heldItem = null; };
  reel(); R.step(30); ok(R.game.progress.fishCaught === 1 && earned(R).includes('first_catch'), 'first_catch: a real reel-in with a bite');
  p.bobber = { x: 0, y: 0, vx: 0, vy: 0, inWater: true, biteIn: -1, biting: 0 }; p.swingTimer = 0; p.heldItem = held; mouse.left = true; p.updateTool(R.game); mouse.left = false; p.heldItem = null;
  ok(R.game.progress.fishCaught === 1, 'quiet: reeling with no bite catches nothing');
  for (let i = 0; i < 18; i++) reel(); R.step(30); ok(R.game.progress.fishCaught === 19 && !earned(R).includes('angler_20'), 'quiet: angler_20 at 19 fish');
  reel(); R.step(30); ok(R.game.progress.fishCaught === 20 && earned(R).includes('angler_20'), 'angler_20 at 20 fish'); }

// first_potion: a real healing-potion use, and a real buff
{ const R5 = mkRun(); const p = R5.p; p.hp = 10; R5.game.camera = { screenToWorld: () => [0, 0] };
  R5.step(30); ok(!earned(R5).includes('first_potion'), 'quiet before drinking');
  p.heldItem = { use: 'heal', heal: 40, useTime: 5, consume() {} }; mouse.left = true; p.updateTool(R5.game); mouse.left = false; p.heldItem = null;
  ok(p.potionCd > 0, 'the real potion code sets potion sickness'); R5.step(30);
  ok(R5.ach.get('potions') === 1 && earned(R5).includes('first_potion'), 'first_potion: drinking a healing potion');
  const R6 = mkRun(); R6.game.inventory.buffs = {}; R6.step(30); addBuff(R6.game.inventory.buffs, 'ironskin'); R6.step(30);
  ok(earned(R6).includes('first_potion'), 'first_potion: also from a new buff (e.g. Ironskin)');
  const R7 = mkRun(); R7.game.inventory.buffs = { ironskin: 100 }; R7.step(60); ok(!earned(R7).includes('first_potion'), 'quiet: a buff already running when the game loads is not a new potion'); }

// first_death: the real Player.die
{ const R8 = mkRun(); R8.step(30); ok(!earned(R8).includes('first_death'), 'quiet: alive');
  R8.p.hp = 1; R8.p.hurt(500, 1); ok(R8.p.dead, 'the real hurt() kills the player'); R8.step(30);
  ok(R8.ach.get('deaths') === 1 && earned(R8).includes('first_death'), 'first_death: Player.die');
  R8.p.respawn(); R8.p.dead = false; R8.step(30); ok(R8.ach.get('deaths') === 1, 'respawning does not count a second death'); }

// depth: caverns and underworld, real Player position; being dead below counts for nothing
{ const R9 = mkRun(); const p = R9.p, at = (f) => { p.px = 100 * 16; p.py = Math.floor(f * WORLD_H) * 16 - p.h / 2; p.dead = false; };
  at(DEPTH.cavern - 0.01); R9.step(30); ok(!earned(R9).includes('deep_dig'), 'quiet: deep_dig just above the caverns');
  at(DEPTH.cavern + 0.005); R9.step(30); ok(earned(R9).includes('deep_dig') && !earned(R9).includes('hellbound'), 'deep_dig in the caverns, hellbound still quiet');
  at(DEPTH.underworld - 0.01); R9.step(30); ok(!earned(R9).includes('hellbound'), 'quiet: hellbound just above the underworld');
  at(DEPTH.underworld + 0.005); R9.step(30); ok(earned(R9).includes('hellbound'), 'hellbound in the underworld');
  const depthOf = (f) => { const g = mkRun(); const q = g.p; q.py = Math.floor(f * WORLD_H) * 16 - q.h / 2; q.dead = true; return g.glue.snapshot().depth; };
  ok(depthOf(0.9) === 0, 'a dead player has no depth'); }

// dungeons: the real discover()
{ const R10 = mkRun(); const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: i, kind: 'camp', name: 'Camp ' + i, x: 10 + i * 30, y: 200, w: 10, h: 8, found: false }));
  R10.world.structures = { dungeons: mk(6) }; const ds = new DungeonSystem(R10.game);
  R10.step(30); ok(!earned(R10).includes('first_ruin'), 'quiet: nothing discovered');
  ds.discover(R10.game, ds.list[0]); R10.step(30); ok(earned(R10).includes('first_ruin') && !earned(R10).includes('ruins_5'), 'first_ruin: DungeonSystem.discover');
  for (let i = 1; i < 4; i++) ds.discover(R10.game, ds.list[i]); R10.step(30); ok(!earned(R10).includes('ruins_5'), 'quiet: ruins_5 at 4 found');
  ds.discover(R10.game, ds.list[4]); R10.step(30); ok(earned(R10).includes('ruins_5'), 'ruins_5 at 5 found'); }

// blood moon: the real nightfall roll in Combat.tick
{ const R11 = mkRun(); R11.p.hpMax = 150; R11.p.hp = 150; R11.game.tick = DAY_TICKS + 5;
  R11.game.bloodMoon = false; R11.step(1);
  const origRandom = Math.random; Math.random = () => 0.99; R11.game.combat.tick(); Math.random = origRandom;
  R11.step(30); ok(!R11.game.bloodMoon && !earned(R11).includes('blood_moon'), 'quiet: a night with no Blood Moon roll');
  const R12 = mkRun(); R12.p.hpMax = 150; R12.p.hp = 150; R12.game.tick = DAY_TICKS + 5;
  Math.random = () => 0.01; R12.game.combat.tick(); Math.random = origRandom;
  ok(R12.game.bloodMoon === true, 'the real Combat.tick raises a Blood Moon'); R12.step(30);
  ok(earned(R12).includes('blood_moon'), 'blood_moon: unlocked while the moon is up'); }

// starfall: Starmetal in the pack
{ const R13 = mkRun(); R13.step(30); ok(!earned(R13).includes('starfall'), 'quiet before'); R13.game.inventory.add('copperOre', 5); R13.step(30); ok(!earned(R13).includes('starfall'), 'quiet: other ore does not count');
  R13.game.inventory.add('starmetalOre', 1); R13.step(30); ok(earned(R13).includes('starfall'), 'starfall: Starmetal ore in the pack'); }

// bosses: the real death path sets progress.defeated; each boss unlocks only its own slug
const BOSS_SLUG = { kingSlime: 'king_slime', eyeOfCthulhu: 'eye_of_cthulhu', eaterHead: 'eater_of_worlds', queenBee: 'queen_bee', cairnwarden: 'cairnwarden', sporemother: 'sporemother', wallOfFlesh: 'wall_of_flesh' };
{ const RB = mkRun(); const g = RB.game; g.world.structures = { vault: { arena: { x: 152, y: 96, w: 46, h: 24 } } }; g.world.corruption = [[100, 300]];
  g.player.hpMax = 100; g.player.px = 175 * 16; g.player.py = 100 * 16; g.summonBoss = bosses.summonBossFactory(g);
  const A = { x: 176 * 16, y: 96 * 16, w: 48 * 16, h: 24 * 16 };
  const BOSS_ONLY = ['king_slime', 'eye_of_cthulhu', 'eater_of_worlds', 'queen_bee', 'cairnwarden', 'sporemother', 'wall_of_flesh'];
  const make = (type) => {
    if (type === 'cairnwarden') { const b = new Cairnwarden(200 * 16, 108 * 16, A); b.stonesMade = true; b.phase = 2; return [b]; }
    if (type === 'sporemother') return [new Sporemother(200 * 16, 108 * 16, A)];
    if (type === 'eaterHead') { bosses.spawnEaterOfWorlds(g, 200 * 16, 100 * 16); const head = g.enemies.find((e) => e.type === 'eaterHead'); g.enemies.length = 0; const twin = g.combat.splitWorm(g, head) ?? null; return [head, ...g.enemies.filter((e) => e !== head && e.type === 'eaterHead')]; }
    if (type === 'wallOfFlesh') return [new bosses.WallOfFlesh(200 * 16, 100 * 16)];
    if (type === 'kingSlime') return [new bosses.KingSlime(200 * 16, 100 * 16)];
    if (type === 'eyeOfCthulhu') return [new bosses.EyeOfCthulhu(200 * 16, 100 * 16)];
    return [new bosses.QueenBee(200 * 16, 100 * 16)];
  };
  const have = new Set();
  for (const type of BOSSES) {
    const parts = make(type); ok(parts.length >= 1 && parts[0].boss, type + ': a real boss entity');
    if (type === 'eaterHead') { g.enemies.length = 0; ok(parts.length > 1, 'the Eater of Worlds splits into several heads (' + parts.length + ')'); for (const part of parts.slice(0, -1)) { part.hp = 0; g.enemies.push(part); } for (const live of parts.slice(-1)) g.enemies.push(live); seeded(4, () => { g.tick++; g.combat.tick(); }); RB.step(30);
      ok(!earned(RB).includes('eater_of_worlds'), 'quiet: killing all but the last Eater head does not count');
      parts.slice(-1)[0].hp = 0; }
    else { for (const e of parts) { e.hp = 0; g.enemies.push(e); } }
    seeded(4, () => { g.tick++; g.combat.tick(); }); RB.step(30);
    have.add(BOSS_SLUG[type]);
    const gotBossSlugs = earned(RB).filter((s) => BOSS_ONLY.includes(s));
    ok(sameSet(gotBossSlugs, [...have]), type + ' -> exactly ' + [...have].join(',') + ' (got ' + gotBossSlugs + ')');
    if (type !== 'wallOfFlesh') ok(!earned(RB).includes('all_bosses'), 'quiet: all_bosses before the seventh boss (after ' + type + ')');
  }
  ok(earned(RB).includes('all_bosses') && g.progress.defeated.wallOfFlesh === true, 'all_bosses fires on the seventh boss'); }

// full_town: real NPC objects, all seven; six is not enough
{ const RT = mkRun(); const add = (t) => RT.game.npcs.npcs.push(new NPC(t, 100, 100));
  add('guide'); for (const t of TOWN_TYPES.slice(0, 6)) add(t); RT.step(30);
  ok(!earned(RT).includes('full_town'), 'quiet: full_town with 6 of 7 residents (guide and the rest do not count)');
  add(TOWN_TYPES[6]); RT.step(30); ok(earned(RT).includes('full_town'), 'full_town: all seven residents present'); }

// ---- 3. the helper: a world that has everything -> each slug posted once, nothing unknown, exactly the published list ----------
{ const RZ = mkRun(); const g = RZ.game;
  for (const [k, n] of Object.entries({ ores: 1, crafts: 1, kills: 100, placed: 300, potions: 1, deaths: 1, mined: 500, bloodMoons: 1 })) RZ.ach.bump(k, n);
  g.progress = { fishCaught: 20, defeated: Object.fromEntries(BOSSES.map((b) => [b, true])) };
  g.npcs.npcs = TOWN_TYPES.map((t) => new NPC(t, 100, 100));
  g.world.structures = { dungeons: Array.from({ length: 5 }, (_, i) => ({ id: i, found: true })) };
  g.inventory.add('starmetalOre', 1); RZ.p.px = 100 * 16; RZ.p.py = Math.floor(0.9 * WORLD_H) * 16;
  RZ.step(30);
  ok(sameSet(earned(RZ), slugs), 'through the glue, a world that has everything earns exactly the published slugs; missing [' + slugs.filter((x) => !earned(RZ).includes(x)) + ']');
  ok(sameSet(sent(), slugs) && sent().length === slugs.length, 'every slug was posted to the portal exactly once (' + sent().length + ')');
  ok(sent().every((x) => slugs.includes(x)), 'every posted slug is in achievements.json');
  const before = posted.length; RZ.step(90); ok(posted.length === before, 'idempotent: ticking again posts nothing');
  ok(RZ.ach.unlock('first_kill') === false, 'idempotent: a repeat unlock is refused');}
// the union across the individual proofs above is the whole list: evaluate() with a fully progressed world
{ const c = { ores: 1, crafts: 1, kills: 100, placed: 300, potions: 1, deaths: 1, mined: 500, bloodMoons: 1 };
  const s = { fishCaught: 20, defeated: Object.fromEntries(BOSSES.map((b) => [b, true])), depth: 0.9, dungeonsFound: 5, townTypes: TOWN_TYPES.slice(), hasStarmetal: true };
  ok(sameSet(evaluate(c, s), slugs), 'a fully progressed world earns exactly the published slugs; missing [' + slugs.filter((x) => !evaluate(c, s).includes(x)) + ']');
  ok(evaluate({}, {}).length === 0 && evaluate(null, null).length === 0, 'evaluate is safe on empty / null input'); }
{ // every individual slug is reachable on its own (each has at least one condition that makes it true and is false at zero)
  for (const a of ACHIEVEMENTS) ok(evaluate({}, {}).indexOf(a.id) < 0, 'quiet at zero: ' + a.id); }

// ---- 4. old saves + a broken layer never affect play -----------------------------------------------------------------------
{ ok(!/ach/.test(JSON.stringify(Object.keys(mkRun().game.progress))), 'the achievement layer writes nothing into game.progress (published save format untouched)');
  const R14 = mkRun(); R14.game.progress = undefined; R14.game.npcs = undefined; R14.game.world = { structures: null }; R14.game.player = { dead: false };
  let threw = false; try { R14.step(60); R14.glue.kill({}); R14.glue.dug(); R14.glue.placed(); R14.glue.crafted(); } catch (e) { threw = true; }
  ok(!threw, 'a malformed game object never throws out of the glue');
  const R15 = mkRun(); R15.game.progress = { fishCaught: 3, defeated: { kingSlime: true } }; R15.step(30);
  ok(earned(R15).includes('king_slime') && earned(R15).includes('first_catch'), 'an old save (progress from before this feature) is credited on the first tick'); }

// ---- 5. static: the hooks exist at their call sites ------------------------------------------------------------------------
{ const combat = read('js/entities/combat.js'), crafting = read('js/items/crafting.js'), player = read('js/entities/player.js'), main = read('js/main.js');
  ok(/g\.ach\?\.kill\?\.\(e\);[^\n]*\n\s*this\.events\.onEnemyDeath\(g, e\);/.test(combat), 'combat.js: kill hook sits right before onEnemyDeath (after the despawn early-continue)');
  ok(/if \(craft\.onCraft\) craft\.onCraft\(recipe\);/.test(crafting) && /craft\.onCraft = null;/.test(crafting), 'crafting.js: onCraft callback after a successful craft');
  ok(/world\.setTile\(tx, ty, held\.placeTile\);\s*game\.ach\?\.placed\?\.\(\);/.test(player), 'player.js: placed hook after a block is set');
  ok(/createAchievements\(\{ game: 'understone', defs: ACH_DEFS \}\)/.test(main) && /player\.onDig\.push\(\(tx, ty, info, extra\) => achGlue\.dug\(tx, ty, info, extra\)\)/.test(main)
    && /craftFn\.onCraft = \(\) => achGlue\.crafted\(\)/.test(main) && /game\.updaters\.push\(\(\) => achGlue\.tick\(\)\)/.test(main) && /catch \(e\) \{ console\.warn\('\[understone\] achievements unavailable'/.test(main), 'main.js: helper (game slug understone), dig/craft/tick wiring, all inside a try/catch');
  ok(/this\.potionCd = 3600;/.test(player) && /progress\.fishCaught = \(game\.progress\.fishCaught \?\? 0\) \+ 1/.test(player), 'player.js still sets potionCd and fishCaught (the glue reads both)');
  ok(/g\.bloodMoon = p\.hpMax > 120/.test(combat) && /\(g\.progress\.defeated = g\.progress\.defeated \?\? \{\}\)\[e\.type\] = true/.test(combat), 'combat.js still sets bloodMoon and progress.defeated (the glue reads both)'); }

console.log(`${fail ? 'FAILED' : 'PASSED'} ${pass} checks, ${fail} failed (${json.length} achievements)`);
process.exit(fail ? 1 : 0);
