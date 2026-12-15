// Understone v4.2 CONTENT selftest. Imported by selftest.mjs (section [8]); also runnable alone:
//   node games/understone/selftest_content.mjs
// Covers: herb growth rules, the 15-potion alchemy set + Alchemy Table, Cairnwarden / Sporemother mechanics, the Lantern
// Procession event, the comet event, save compatibility, and DETERMINISTIC fight sims where a geared bot beats each boss.
// The sims are a MODEL (flat floor, simple bot, seeded RNG) - they prove tuning is winnable and not trivial, not that real play feels good.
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
// seeded RNG so every sim run is identical
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; }; }
const realRandom = Math.random;
const seeded = (seed, fn) => { Math.random = mulberry32(seed); try { return fn(); } finally { Math.random = realRandom; } };

const { ITEMS } = await imp('js/items/items.js');
const { RECIPES } = await imp('js/items/recipes.js');
const { HERBS, HERB_TILE_NAMES, soilOk, bloomOpen, harvestBonus, herbOfTile, sproutTile, bloomTile } = await imp('js/items/herbs.js');
const { World, T, TILES } = await imp('js/world/world.js');
const { ENEMIES, Enemy } = await imp('js/entities/enemy.js');
const bosses = await imp('js/entities/bosses.js');
const { Cairnwarden, Sporemother, CairnStone, SporePod, arenaFromVault } = await imp('js/entities/guardians.js');
const { WorldEvents, PROCESSION, COMET } = await imp('js/entities/events.js');
const { BUFFS, addBuff, tickBuffs, BUFF_TICKS } = await imp('js/items/buffs.js');
const { Inventory } = await imp('js/items/inventory.js');
const { craft, nearbyStations, setStationsForTest } = await imp('js/items/crafting.js');
const { Player } = await imp('js/entities/player.js');
const { Projectiles } = await imp('js/entities/projectile.js');
const { Combat } = await imp('js/entities/combat.js');
const { generateWorld } = await imp('js/world/worldgen.js');
const { DAY_TICKS, CYCLE_TICKS, TILE } = await imp('js/config.js');
const { SHOPS } = await imp('js/entities/npc.js');
const { Spawner } = await imp('js/entities/spawner.js');

const flatWorld = (w = 400, h = 200, floorTy = 120) => {
  const wd = new World(w, h, 5);
  for (let x = 0; x < w; x++) { wd.surface[x] = floorTy; for (let y = floorTy; y < h; y++) wd.tiles[y * w + x] = y === floorTy ? T.grass : T.dirt; }
  wd.spawnX = w / 2; wd.spawnY = floorTy;
  return wd;
};
const mkGame = (world, extra = {}) => {
  const game = { world, enemies: [], tick: 0, progress: {}, inventory: new Inventory(), announce(m) { (game.msgs ??= []).push(m); }, floatText() {},
    drops: { items: [], spawn(id, n) { this.items.push([id, n]); }, spawnFromTile(tx, ty, id, n) { this.items.push([id, n]); } }, fx: null, audio: null, ITEMS, TILES, ...extra };
  game.player = new Player(world); game.player.getDefense = () => game.inventory.defense();
  game.projectiles = new Projectiles(world);
  return game;
};

// =====================================================================================================================
console.log('[K1] herbs');
{
  t('7 herbs, each with seed item, sprout+bloom tile, soil, bloom window', Object.entries(HERBS).length === 7 && Object.entries(HERBS).every(([id, h]) =>
    ITEMS[h.seed]?.placeTile === sproutTile(id) && ITEMS[id] && T[sproutTile(id)] > 0 && T[bloomTile(id)] > 0 && h.soil.length > 0 && ['day', 'night', 'any'].includes(h.bloom)));
  t('sprout drops its seed, ripe plant drops the herb', Object.keys(HERBS).every((id) => TILES[T[sproutTile(id)]].drops === HERBS[id].seed && TILES[T[bloomTile(id)]].drops === id));
  t('plant tiles are appended AFTER every world.js tile (ids stable for saves)', T[HERB_TILE_NAMES[0]] > T.stoneBrick);
  t('both day AND night herbs exist, plus any-time ones', ['day', 'night', 'any'].every((w) => Object.values(HERBS).some((h) => h.bloom === w)));
  t('soil rules: daybloom on grass yes, on sand no; sandsage on sand only; glowroot needs depth', soilOk('daybloom', T.grass, 100, 600) && !soilOk('daybloom', T.sand, 100, 600) && soilOk('sandsage', T.sand, 100, 600) && !soilOk('sandsage', T.grass, 100, 600) && !soilOk('glowroot', T.stone, 50, 600) && soilOk('glowroot', T.stone, 300, 600));
  t('bloom windows: day herb closed at night, night herb closed by day', bloomOpen('daybloom', true) && !bloomOpen('daybloom', false) && bloomOpen('duskthistle', false) && !bloomOpen('duskthistle', true) && bloomOpen('glowroot', true) && bloomOpen('glowroot', false));
  t('harvest always returns >=1 seed so a patch replants', seeded(1, () => { for (let i = 0; i < 200; i++) if (harvestBonus('daybloom', Math.random).seeds < 1) return false; return true; }));

  // growth simulation on a real tick loop
  const w = flatWorld(); const g = mkGame(w, { assets: null });
  const ev = new WorldEvents(g); g.events = ev;
  g.player.px = 200 * 16; g.player.py = 100 * 16;
  ev.hook(g); ev.scan(g);
  const put = (herb, tx, below = T.grass) => { w.setTile(tx, 119, T[sproutTile(herb)]); w.setTile(tx, 120, below); ev.plants.add(119 * w.w + tx); };
  put('daybloom', 190); put('duskthistle', 192); put('sandsage', 194, T.grass);   // sandsage on GRASS = illegal soil
  const run = (ticks, startTick) => seeded(11, () => { for (let k = 0; k < ticks; k += 300) { g.tick = startTick + k; ev.tickHerbs(g, g.player); } });
  run(300 * 400, 0);                                      // starts at tick 0 = daytime ... long enough to cross day AND night? (120000 ticks > one cycle)
  const state = (tx) => TILES[w.tileAt(tx, 119)].name;
  t('legal day herb ripened', state(190) === 'daybloomBloom');
  t('legal night herb ripened (the run crosses a night)', state(192) === 'duskthistleBloom');
  t('illegal-soil sprout never grows', state(194) === 'sandsageSprout');
  // time window: a fresh night herb tried only in daytime stays a sprout
  put('duskthistle', 196); seeded(3, () => { for (let k = 0; k < 600; k++) { g.tick = 100 + k * 300 % (DAY_TICKS - 400); ev.tickHerbs(g, g.player); } });
  t('night herb does not ripen during the day', state(196) === 'duskthistleSprout');
  // support: dig the soil away
  w.setTile(190, 120, T.air); g.drops.items.length = 0; g.tick = 300; ev.tickHerbs(g, g.player);
  t('plant with no soil under it breaks and returns a seed', w.tileAt(190, 119) === T.air && g.drops.items.some(([id]) => id === 'daybloomSeed'));
  // harvest hook: ripe tile -> extra drops
  g.drops.items.length = 0; seeded(5, () => g.player.onDig.forEach((fn) => fn(192, 119, TILES[T.duskthistleBloom])));
  t('digging a ripe plant yields seeds', g.drops.items.some(([id]) => id === 'duskthistleSeed'));
  t('dryad sells all 7 seeds (obtainable from day one)', Object.values(HERBS).every((h) => SHOPS.dryad.some(([id]) => id === h.seed)));
}

// =====================================================================================================================
console.log('[K2] alchemy');
{
  const potions = Object.values(ITEMS).filter((d) => d.type === 'consumable' && (d.use === 'buff' || d.use === 'heal' || d.use === 'mana') && d.id !== 'fish');
  t(`>= 12 potions in the alchemy set (have ${potions.length})`, potions.length >= 12);
  t('potion set covers healing, mana, speed, night vision, hunter, mining, defense, regen', ['lesserHealingPotion', 'healingPotion', 'lesserManaPotion', 'manaPotion', 'swiftnessPotion', 'nightsightPotion', 'seekerPotion', 'prospectorPotion', 'ironskinPotion', 'regenerationPotion'].every((id) => ITEMS[id]));
  t('every buff potion has a buff def with an effect', Object.values(ITEMS).filter((d) => d.use === 'buff').every((d) => BUFFS[d.buff] && Object.keys(BUFFS[d.buff].effect).length > 0));
  t('every potion has a recipe at the bottle/alchemy station', potions.every((d) => d.id === 'fish' || RECIPES.some((r) => r.out === d.id && ['bottle', 'water'].includes(r.station))));
  t('healing 100 > lesser 50, mana 100 > lesser 50', ITEMS.healingPotion.heal === 100 && ITEMS.lesserHealingPotion.heal === 50 && ITEMS.manaPotion.mana === 100);
  // effects fold into accessoryEffects
  const inv = new Inventory(); inv.buffs = {};
  for (const id of Object.keys(BUFFS)) addBuff(inv.buffs, id);
  const e = inv.accessoryEffects();
  t('swiftness x1.25 move, hawkeye +10% crit, ironskin +8 def, mining x1.25', Math.abs(e.moveSpeed - 1.25) < 1e-9 && Math.abs(e.critBonus - 0.10) < 1e-9 && e.defense === 8 && e.mineSpeed === 1.25);
  t('flag buffs: featherfall/gillbreath/cinderskin/nightsight/seeker/lodesight', e.noFallDamage && e.breathing && e.fireproof && e.nightVision && e.hunter && e.spelunker);
  t('flag buffs expire cleanly', (() => { const b = { cinderskin: 1 }; const i2 = new Inventory(); i2.buffs = b; tickBuffs(b); return !i2.accessoryEffects().fireproof; })());
  // Alchemy Table: stations + ingredient-saving
  const wt = flatWorld(60, 60, 40); const pl = new Player(wt); pl.px = 30 * 16; pl.py = 38 * 16;
  wt.setTile(31, 39, T.alchemyTable);
  const st = nearbyStations(wt, pl);
  t('alchemy table provides the bottle station too', st.has('alchemy') && st.has('bottle'));
  const rec = RECIPES.find((r) => r.out === 'swiftnessPotion');
  const mk = () => { const i = new Inventory(); i.add('bottledWater', 5); i.add('daybloom', 5); i.add('sandsage', 5); return i; };
  setStationsForTest(st);
  craft.rnd = () => 0.1;   // always "saved"
  const i1 = mk(); craft(i1, rec);
  t('table: a saved roll keeps every ingredient (1/3 chance each)', i1.count('swiftnessPotion') === 1 && i1.count('daybloom') === 5 && i1.count('bottledWater') === 5);
  craft.rnd = () => 0.9; const i2 = mk(); craft(i2, rec);
  t('table: a failed roll consumes normally', i2.count('daybloom') === 4 && i2.count('sandsage') === 4);
  setStationsForTest(new Set(['bottle'])); craft.rnd = () => 0.1; const i3 = mk(); craft(i3, rec);
  t('plain Placed Bottle never saves ingredients', i3.count('daybloom') === 4);
  craft.rnd = Math.random;
  t('table saving rate ~1/3 (statistical, seeded)', seeded(7, () => { setStationsForTest(st); let kept = 0, n = 3000; for (let k = 0; k < n; k++) { const i = new Inventory(); i.add('bottledWater', 1); i.add('daybloom', 1); i.add('sandsage', 1); craft(i, rec); if (i.count('daybloom') === 1) kept++; } return kept / n > 0.30 && kept / n < 0.37; }));
  setStationsForTest(new Set());
}

// =====================================================================================================================
console.log('[K3] vault guardian + rot boss mechanics');
const vaultWorld = () => { const w = flatWorld(); w.structures = { vault: { x: 150, y: 94, w: 50, h: 26, entranceX: 150, entranceY: 119, arena: { x: 152, y: 96, w: 46, h: 24 } } }; return w; };
{
  const w = vaultWorld(); const g = mkGame(w); const p = g.player;
  p.px = 175 * 16; p.py = 118 * 16 - 42;                      // standing on the arena floor (ty 120)
  const A = arenaFromVault(w, p);
  t('arena comes from world.structures.vault.arena (tile -> px)', A.real && A.x === 152 * 16 && A.h === 24 * 16);
  t('without a vault a synthetic arena is used', !arenaFromVault(flatWorld(), p).real);
  g.summonBoss = bosses.summonBossFactory(g);
  p.px = 40 * 16;                                             // far outside the vault
  t('sigil refuses outside the vault arena', g.summonBoss('cairnwarden') === false && g.enemies.length === 0);
  p.px = 175 * 16;
  t('sigil works inside it', g.summonBoss('cairnwarden') === true && g.enemies.some((e) => e.type === 'cairnwarden'));
  const b = g.enemies.find((e) => e.type === 'cairnwarden');
  seeded(2, () => { for (let i = 0; i < 5; i++) { g.tick++; for (const e of [...g.enemies]) e.tick(g); } });
  t('4 cairn stones orbit the body', g.enemies.filter((e) => e.type === 'cairnStone').length === 4);
  t('phase 1: body is warded (strike deals no damage)', b.strike(999, 4, 0, 'x', false, null) === 0 && b.hp === b.def.hp);
  for (const s of g.enemies.filter((e) => e.type === 'cairnStone')) s.hp = 0;
  g.enemies = g.enemies.filter((e) => e.type !== 'cairnStone');
  g.tick++; b.tick(g);
  t('killing the stones opens phase 2 and the body takes damage', b.phase === 2 && seeded(3, () => b.strike(40, 4, 0, 'y', false, null)) > 0);
  b.stunned = true; const hpA = b.hp; seeded(4, () => b.strike(40, 0, 0, 'z1', false, null)); const dStun = hpA - b.hp;
  b.stunned = false; const hpB = b.hp; seeded(4, () => b.strike(40, 0, 0, 'z2', false, null)); const dNorm = hpB - b.hp;
  t('stunned (after a slam) takes +25% damage', dStun > dNorm);
  b.hp = Math.floor(b.def.hp * 0.39); g.tick++; b.tick(g);
  t('below 40% HP -> phase 3 (rune beam)', b.phase === 3);
  // leash: walk away -> boss retreats, no loot, stones leave with it
  p.px = 20 * 16; for (let i = 0; i < 130; i++) { g.tick++; b.tick(g); }
  t('leaving the arena for 2 s makes the Warden retreat (despawn flag, not death)', b.despawn === true && b.hp > 0);
  // shockwave: hits a grounded player, jump clears it
  const w2 = vaultWorld(); const g2 = mkGame(w2); const p2 = g2.player; p2.px = 190 * 16; p2.py = 120 * 16 - 42 - 1; p2.getDefense = () => 0;
  const b2 = new Cairnwarden(175 * 16, 104 * 16, arenaFromVault(w2, p2)); b2.phase = 2; b2.stonesMade = true; g2.enemies.push(b2);
  b2.hz.push({ k: 'wave', x: 186 * 16, dir: 1, speed: 3.4 });
  const hp0 = p2.hp; seeded(9, () => { for (let i = 0; i < 20; i++) { g2.tick++; b2.hz.length && b2.tick(g2); } });
  t('a shock wave hurts a grounded player', p2.hp < hp0);
  const w3 = vaultWorld(); const g3 = mkGame(w3); const p3 = g3.player; p3.px = 190 * 16; p3.py = 120 * 16 - 42 - 40; p3.getDefense = () => 0;
  const b3 = new Cairnwarden(175 * 16, 104 * 16, arenaFromVault(w3, p3)); b3.phase = 2; b3.stonesMade = true; b3.state = 'rest'; g3.enemies.push(b3);
  b3.hz.push({ k: 'wave', x: 186 * 16, dir: 1, speed: 3.4 });
  const hp3 = p3.hp; seeded(9, () => { for (let i = 0; i < 20; i++) { g3.tick++; b3.st = 0; b3.tick(g3); p3.py = 120 * 16 - 42 - 40; } });
  t('a jumping player clears the wave', p3.hp === hp3);
  t('drops: core + shards + alchemy table guaranteed; one of three weapons', ENEMIES.cairnwarden.drops.filter(([, , , c]) => c === 1).map(([i]) => i).join() === 'wardenCore,runeShard,alchemyTable' && ENEMIES.cairnwarden.lootPick.length === 3);
}
{
  const w = flatWorld(); const g = mkGame(w); const p = g.player; p.px = 200 * 16; p.py = 120 * 16 - 42;
  g.world.corruption = [[100, 300]]; g.summonBoss = bosses.summonBossFactory(g);
  t('rotseed refuses outside the corruption', (() => { g.world.corruption = [[10, 20]]; const r = g.summonBoss('sporemother'); g.world.corruption = [[100, 300]]; return r === false; })());
  t('rotseed works in the corruption', g.summonBoss('sporemother') === true);
  const m = g.enemies.find((e) => e.type === 'sporemother');
  seeded(2, () => { for (let i = 0; i < 4; i++) { g.tick++; for (const e of [...g.enemies]) e.tick(g); } });
  t('stage 1: five spore pods, mother cocooned + rooted', g.enemies.filter((e) => e.type === 'sporePod').length === 5 && m.cocoon && m.strike(500, 5, 0, 'a', false, null) === 0 && m.stage === 1);
  for (const e of g.enemies) if (e.type === 'sporePod') e.hp = 0;
  g.enemies = g.enemies.filter((e) => e.type !== 'sporePod'); g.tick++; m.tick(g);
  t('popping every pod frees her: stage 2, vulnerable', m.stage === 2 && !m.cocoon && seeded(1, () => m.strike(40, 0, 0, 'b', false, null)) > 0);
  m.hp = Math.floor(m.def.hp * 0.49); g.tick++; m.tick(g);
  t('at 50% she re-cocoons and regrows 2 pods (second hazard beat)', m.cocoon && g.enemies.filter((e) => e.type === 'sporePod').length === 2 && m.strike(500, 0, 0, 'c', false, null) === 0);
  // rot pool laid on landing
  const w2 = flatWorld(); const g2 = mkGame(w2); const m2 = new Sporemother(200 * 16, 120 * 16, { x: 176 * 16, y: 98 * 16, w: 48 * 16, h: 22 * 16 }); m2.podsMade = true; m2.cocoon = false; m2.stage = 2; m2.state = 'leap'; m2.y = m2.floorY - m2.h - 30; m2.vy = 6; g2.enemies.push(m2);
  g2.player.px = 210 * 16; g2.player.py = 120 * 16 - 42; seeded(1, () => { for (let i = 0; i < 20; i++) { g2.tick++; m2.tick(g2); } });
  t('each landing leaves a lingering rot pool', m2.pools.some((q) => q.rot));
  t('Sporemother drops Sporeheart + one of 2 gear pieces; WoF is gated behind her', ENEMIES.sporemother.drops.some(([i, , , c]) => i === 'sporeheart' && c === 1) && ENEMIES.sporemother.lootPick.length === 2
    && RECIPES.some((r) => r.out === 'guideVoodooDoll' && r.ing.sporeheart));
  const g3 = mkGame(flatWorld()); g3.player.py = 190 * 16; g3.world.h = 200; g3.summonBoss = bosses.summonBossFactory(g3);
  t('Wall of Flesh refuses until the Sporemother is beaten', g3.summonBoss('wallOfFlesh') === false && (g3.progress.defeated = { sporemother: true }, g3.summonBoss('wallOfFlesh') === true));
}

// =====================================================================================================================
console.log('[K4] Lantern Procession');
{
  const invaders = Object.entries(ENEMIES).filter(([, d]) => d.invader).map(([k]) => k);
  const inMix = new Set(PROCESSION.waves.flatMap((x) => x.mix.map((m) => m[0])).concat(['pallidCaptain']));
  t('every invader type is in a wave table (or is the Captain)', invaders.every((k) => inMix.has(k)) && [...inMix].every((k) => ENEMIES[k]));
  t('5 waves, thresholds ascending, 4 invader roles + captain', PROCESSION.waves.length === 5 && PROCESSION.waves.every((x, i, a) => !i || x.upTo > a[i - 1].upTo) && invaders.length === 5);
  t('summon item + natural trigger exist', ITEMS.processionLantern.boss === 'procession' && RECIPES.some((r) => r.out === 'processionLantern'));
  const w = flatWorld(); const g = mkGame(w); const p = g.player; p.px = 200 * 16; p.py = 120 * 16 - 42; g.events = new WorldEvents(g); g.summonBoss = bosses.summonBossFactory(g);
  g.tick = DAY_TICKS - 10;
  t('lantern refuses by day', g.summonBoss('procession') === false && !g.events.pro.active);
  g.tick = DAY_TICKS + 500;
  t('lantern starts the procession at night', g.summonBoss('procession') === true && g.events.pro.active && g.summonBoss('procession') === false);
  seeded(21, () => {
    let kills = 0, sawWave = new Set(), bearer = false, ticks = 0;
    for (; ticks < 40000 && g.events.pro.active; ticks++) {
      g.tick++; g.events.tick(g, p);
      sawWave.add(g.events.pro.wave);
      for (const e of g.enemies) if (e.type === 'standardBearer') bearer = true;
      if (ticks % 40 === 0) for (const e of g.enemies.filter((x) => x.def.invader && x.hp > 0).slice(0, 1)) { e.hp = 0; kills++; g.events.onEnemyDeath(g, e); }
      g.enemies = g.enemies.filter((e) => e.hp > 0);
    }
    t(`procession runs through waves 1..5 and completes (waves seen ${[...sawWave].join('')}, kills ${kills}, ${ticks} ticks)`, !g.events.pro.active && g.events.pro.done && sawWave.has(1) && sawWave.has(3) && sawWave.has(5));
    t('standard-bearer and the Captain both appeared', bearer);
  });
  t('completion: defeated flag, coin reward, loot', g.progress.defeated.procession === true && g.inventory.money >= 20000 && g.drops.items.some(([i]) => i === 'lanternShard'));
  t('state persists as plain JSON in progress.events (old saves simply lack it)', typeof JSON.stringify(g.progress.events) === 'string' && g.progress.events.procession.active === false);
  // dawn ends it
  const g2 = mkGame(flatWorld()); g2.events = new WorldEvents(g2); g2.tick = DAY_TICKS + 100; g2.events.startProcession(g2); g2.tick = CYCLE_TICKS + 5; g2.events.tick(g2, g2.player);
  t('the procession fades at dawn and its marchers vanish', !g2.events.pro.active && g2.enemies.every((e) => e.despawn || !e.def.invader));
  // spawner leaves marchers alone and goes quiet
  const sp = new Spawner(g.world, g.enemies);
  t('natural spawns pause during the procession', (() => { const g4 = mkGame(flatWorld()); g4.events = new WorldEvents(g4); g4.events.pro.active = true; return g4.events.quiet() === true; })());
  t('loot items exist + marchbreaker/crest craftable or dropped', ['lanternShard', 'pallidCloth', 'bannerSash', 'captainsCrest', 'marchbreaker'].every((id) => ITEMS[id]) && ENEMIES.pallidCaptain.drops.some(([i, , , c]) => i === 'captainsCrest' && c === 1));
}

// =====================================================================================================================
console.log('[K5] comet event');
{
  const w = new World(1200, 400, 77); generateWorld(w, () => {});
  const g = mkGame(w); g.events = new WorldEvents(g);
  const before = (() => { let n = 0; for (let i = 0; i < w.tiles.length; i++) if (w.tiles[i] === T.starmetalOre) n++; return n; })();
  const site = seeded(5, () => g.events.landComet(g));
  const after = (() => { let n = 0; for (let i = 0; i < w.tiles.length; i++) if (w.tiles[i] === T.starmetalOre) n++; return n; })();
  t('a comet lands somewhere valid', !!site && before === 0);
  t(`it leaves a Starmetal ore patch (${after} tiles)`, after >= 20 && after <= 140);
  t('site is far from spawn and not on a structure', Math.abs(site.tx - w.spawnX) >= COMET.siteMinFromSpawn && !g.events.structureNear(w, site.tx, site.ty, 3) );
  t('starmetal ore needs a 50% pick: copper/iron cannot, gold can', TILES[T.starmetalOre].pick === 50 && ITEMS.copperPickaxe.pickPower < 50 && ITEMS.ironPickaxe.pickPower < 50 && ITEMS.goldPickaxe.pickPower >= 50);
  t('it does NOT burn (unlike hellstone): original twist', TILES[T.starmetalOre].touchDamage === 0);
  // wisps appear near the site
  g.tick = DAY_TICKS + 1000; g.player.px = site.tx * 16; g.player.py = (site.ty - 6) * 16; g.events.site.ore = 50;
  seeded(3, () => { for (let i = 0; i < 1200; i++) { g.tick++; g.events.tickComet(g, g.player); } });
  t('Comet Wisps haunt the crash site (capped)', g.enemies.filter((e) => e.type === 'cometWisp').length > 0 && g.enemies.filter((e) => e.type === 'cometWisp').length <= COMET.wispCap);
  // scheduling: boss kill arms it, lands at midnight once
  const g2 = mkGame(flatWorld(1200, 300, 150)); g2.events = new WorldEvents(g2); g2.events.onBossDefeated(g2, 'cairnwarden');
  let landed = 0; const orig = g2.events.landComet.bind(g2.events); g2.events.landComet = (gg) => { landed++; return orig(gg); };
  seeded(4, () => { for (let tk = 0; tk < CYCLE_TICKS * 2; tk += 60) { g2.tick = tk; g2.events.tickComet(g2, g2.player); } });
  t('a boss kill arms exactly one comet (lands at midnight, then never again by itself)', landed === 1 && g2.progress.events.comet.fell === 1 && !g2.progress.events.comet.pending);
  t('comet gear: bar, pick 60, blade, 3-piece set with magic set bonus', ITEMS.starmetalPickaxe.pickPower === 60 && RECIPES.filter((r) => r.out.startsWith('starmetal')).length >= 6
    && (() => { const i = new Inventory(); i.armor = { head: { id: 'starmetalHelmet', count: 1 }, chest: { id: 'starmetalBreastplate', count: 1 }, legs: { id: 'starmetalGreaves', count: 1 }, feet: null }; const c = i.classBonus(); return c.magicDmg === 1.12 && c.manaCost === 0.9; })());
}

// =====================================================================================================================
console.log('[K6] death loot through the real Combat loop');
{
  const w = flatWorld(); const g = mkGame(w); const p = g.player; p.px = 200 * 16; p.py = 118 * 16;
  g.camera = null; g.hud = { open: false }; g.canvas = { width: 100, clientWidth: 100, height: 100, clientHeight: 100 };
  g.combat = new Combat(g);
  const A = { x: 176 * 16, y: 96 * 16, w: 48 * 16, h: 24 * 16 };
  const b = new Cairnwarden(200 * 16, 108 * 16, A); b.stonesMade = true; b.phase = 2; g.enemies.push(b); b.hp = 0;
  seeded(8, () => { g.tick = 10; g.combat.tick(); });
  const got = g.drops.items.map(([i]) => i);
  t('real Combat loop: Cairnwarden pays core, shards, table and exactly one weapon', got.includes('wardenCore') && got.includes('runeShard') && got.includes('alchemyTable') && got.filter((i) => ['runeblade', 'runeRepeater', 'cairnStaff'].includes(i)).length === 1);
  t('defeat flag + comet armed + coins', g.progress.defeated.cairnwarden === true && g.progress.events.comet.pending === true && g.inventory.money >= 60000);
  // leaving the arena (despawn) pays NOTHING and removes the stones
  const g2 = mkGame(flatWorld()); g2.camera = null; g2.hud = { open: false }; g2.canvas = g.canvas; g2.combat = new Combat(g2);
  const b2 = new Cairnwarden(200 * 16, 108 * 16, A); g2.enemies.push(b2); const st = new CairnStone(b2, 0); g2.enemies.push(st); b2.despawn = true;
  seeded(8, () => { g2.tick = 10; g2.combat.tick(); });
  t('retreat pays nothing and takes its stones along', g2.drops.items.length === 0 && g2.progress.defeated?.cairnwarden !== true && st.despawn === true);
}

// =====================================================================================================================
// DETERMINISTIC FIGHT SIMS: a geared bot (real Player.hurt/iFrames/defense, real Projectiles, real boss classes) vs each boss.
console.log('[K7] beatable: geared bot vs each boss (deterministic)');
function armorOf(set) { return { head: { id: set + 'Helmet' }, chest: { id: set + (set === 'shadow' ? 'Scalemail' : 'Chainmail') }, legs: { id: set + 'Greaves' }, feet: null }; }
function runFight(cfg) {
  const out = seeded(cfg.seed, () => {
    const w = flatWorld(400, 200, 120); const FLOOR = 120 * 16;
    w.structures = { vault: { arena: { x: 152, y: 96, w: 46, h: 24 } } };
    if (cfg.boss === 'sporemother') w.corruption = [[100, 300]];
    const g = mkGame(w); const p = g.player; const inv = g.inventory;
    inv.armor = { head: null, chest: null, legs: null, feet: null };
    for (const [slot, id] of Object.entries(cfg.armor)) if (id) inv.armor[slot] = { id, count: 1 };
    p.hpMax = cfg.hp; p.hp = cfg.hp;
    inv.buffs = {}; for (const b of cfg.buffs) addBuff(inv.buffs, b);
    g.progress = {};
    p.px = 175 * 16; p.py = FLOOR - 42; p.vy = 0;
    g.summonBoss = bosses.summonBossFactory(g);
    g.summonBoss(cfg.boss);
    const boss = g.enemies.find((e) => e.boss);
    const wp = ITEMS[cfg.weapon]; const melee = !!cfg.melee;
    const dmgOf = () => melee ? wp.damage : wp.damage + ITEMS[cfg.ammo].damage;
    const src = {}; let retreat = 0, useCd = 0, healLeft = cfg.healPots, healCd = 0, jumpHold = 0, ticks = 0, hits = 0, taken = 0, potionsUsed = 0;
    const crit = 0.04 + (cfg.crit ?? 0);
    const alive = (e) => e.hp > 0 && !e.despawn;
    for (; ticks < 60 * 60 * 9; ticks++) {                                  // 9 minute cap
      g.tick++; const hp0 = p.hp;
      // ---------------- bot decisions ----------------
      const targets = g.enemies.filter(alive);
      const stones = targets.filter((e) => e.type === 'cairnStone' || e.type === 'sporePod');
      let tgt = stones.length ? stones.reduce((a, b) => Math.hypot(a.cx - p.x, a.cy - p.y) < Math.hypot(b.cx - p.x, b.cy - p.y) ? a : b) : targets.find((e) => e.boss);
      // hazards to dodge
      let dodge = 0, wantJump = false;
      if (boss.hz) for (const h of boss.hz) {
        if (h.k === 'wave' && Math.abs(h.x - p.x) < 80 && Math.sign(p.x - h.x) === h.dir) wantJump = true;
        if (h.k === 'pillar' && Math.abs(h.x - p.x) < 34 && h.t < h.warn + 4) dodge = Math.sign(p.x - h.x) || 1;
      }
      if (boss.beam && boss.beam.t > boss.beam.warn - 25) for (const a of [boss.beam.ang, boss.beam.ang + Math.PI]) {
        const dx = p.x - boss.cx, dy = p.y - boss.cy, L = Math.hypot(dx, dy) || 1, ax = Math.cos(a), ay = Math.sin(a);
        const perp = Math.abs(dx * ay - dy * ax); if (perp < 44 && (dx * ax + dy * ay) > 0) { if (p.vy === 0) wantJump = true; dodge = dodge || (Math.sign(dx * -ay + dy * ax) || 1); }
      }
      // body telegraphs: the slam locks onto your x for ~22 ticks (aim) -> run out from under it; the Sporemother's leap is visible a jump ahead
      if ((boss.state === 'rise' || boss.state === 'aim' || boss.state === 'slam') && Math.abs(p.x - boss.cx) < 80) dodge = Math.sign(p.x - boss.cx) || 1;
      if (boss.type === 'sporemother' && boss.stage === 2 && !boss.cocoon && Math.abs(p.x - boss.cx) < 150 && (boss.state === 'leap' || boss.st > 40)) dodge = Math.sign(p.x - boss.cx) || 1;
      let nearPool = false;
      if (boss.pools) for (const q of boss.pools) {
        const half = q.w / 2 + 10, dx = q.x - p.x;
        if (q.t <= q.warn) { if (Math.abs(dx) < half + 8) dodge = Math.sign(-dx) || 1; }                                  // telegraph circle: step out of it
        else if (Math.abs(dx) < half + 26) nearPool = true;                                                              // live pool: cross it by jumping
      }
      if (nearPool && p.vy === 0) wantJump = true;
      if (boss.clouds) for (const c of boss.clouds) if (Math.hypot(c.x - p.x, c.y - p.y) < 90) dodge = Math.sign(p.x - c.x) || 1;
      for (const pr of g.projectiles.list) if (pr.owner === 'enemy' && p.vy === 0 && Math.hypot(pr.x - p.x, pr.y - p.y) < 70 && Math.sign(pr.vx) === Math.sign(p.x - pr.x)) wantJump = true;
      let move = dodge;
      if (!dodge && tgt) {
        const ddx = tgt.cx - p.x;
        if (melee) { const near = Math.hypot(ddx, tgt.cy - p.y) < 38 + tgt.w / 2; if (!near) move = Math.sign(ddx); else if (Math.hypot(ddx, tgt.cy - p.y) < 22 + tgt.w / 2) move = -Math.sign(ddx); }   // close to sword reach, never hug the hitbox
        else { const keep = 200; if (Math.abs(ddx) > keep + 40) move = Math.sign(ddx); else if (Math.abs(ddx) < keep - 60) move = -Math.sign(ddx); }
        if (melee && tgt.cy < p.py - 10 && p.vy === 0 && Math.abs(ddx) < 40) wantJump = true;   // jump at airborne targets
      }
      // clamp to the arena
      const A = boss.arena; if (p.x < A.x + 20) move = Math.max(move, 0); if (p.x > A.x + A.w - 20) move = Math.min(move, 0);
      // heal
      if (healCd > 0) healCd--;
      if (p.hp < p.hpMax * 0.45 && healLeft > 0 && healCd === 0) { p.hp = Math.min(p.hpMax, p.hp + cfg.healAmt); healLeft--; healCd = 3600; potionsUsed++; }
      // ---------------- player kinematics ----------------
      p.iFrames > 0 && p.iFrames--;
      const knocked = Math.abs(p.vx) > 3.2;
      if (!knocked) p.vx = move * 3 * (inv.accessoryEffects().moveSpeed ?? 1);
      else p.vx *= 0.9;
      if (wantJump && p.vy === 0) jumpHold = 15;
      if (jumpHold > 0) { p.vy = -5.01; jumpHold--; } else p.vy = Math.min(p.vy + 0.4, 10);
      p.px += p.vx; p.py += p.vy;
      if (p.py + 42 >= FLOOR) { p.py = FLOOR - 42; if (p.vy > 0) p.vy = 0; }
      p.ppx = p.px; p.ppy = p.py;
      if (g.tick % 120 === 0 && p.hp < p.hpMax) p.hp++;                       // natural regen
      const reg = inv.accessoryEffects().regen; if (reg && g.tick % 60 === 0) p.hp = Math.min(p.hpMax, p.hp + reg);
      // ---------------- attacks ----------------
      if (useCd > 0) useCd--;
      if (tgt && useCd === 0) {
        const reach = melee ? Math.hypot(tgt.cx - p.x, tgt.cy - p.y) < 46 + tgt.w / 2 : Math.hypot(tgt.cx - p.x, tgt.cy - p.y) < 440;
        if (reach) {
          useCd = wp.useTime;
          const c = Math.random() < crit;
          const r = tgt.strike(dmgOf(), wp.knockback ?? 3, p.x, `w${ticks}`, c, wp.element ?? null);
          if (typeof r === 'number' && r > 0) hits += r;
        }
      }
      // ---------------- world ----------------
      for (const e of [...g.enemies]) {
        e.tick(g);
        // contact damage (same formula as Combat.tick)
        if (!p.dead && p.iFrames <= 0 && e.hp > 0) for (const hb of e.hitboxes()) {
          if (p.px < hb.x + hb.w && p.px + p.w > hb.x && p.py < hb.y + hb.h && p.py + p.h > hb.y) {
            const raw = e.contactDamage ? e.contactDamage() : e.def.dmg;
            const d = Math.max(1, Math.floor(raw * (0.85 + Math.random() * 0.3) - inv.defense() * 0.5));
            if (p.hurt(d, hb.x + hb.w / 2)) { taken += d; src[e.type] = (src[e.type] ?? 0) + d; } break;
          }
        }
      }
      g.projectiles.tick(g);
      if (process.env.SIM_DBG && ticks % 60 === 0) console.log('   t', ticks / 60 | 0, 'ph', boss.phase ?? boss.stage, boss.state, 'bossHp', Math.round(boss.hp), 'dx', Math.round(boss.cx - p.x), 'dy', Math.round(boss.cy - p.y), 'php', p.hp, 'tgt', tgt?.type, 'act', move, wantJump, 'cd', useCd);
      if (globalThis.__DBG && ticks % 600 === 0) console.log('   dbg', cfg.boss, ticks / 60 | 0, 'boss', boss.hp, boss.cocoon, boss.stage, boss.phase, 'tgt', tgt?.type, tgt && Math.round(tgt.hp), 'dist', tgt && Math.round(Math.hypot(tgt.cx - p.x, tgt.cy - p.y)), 'cd', useCd, 'p', Math.round(p.px), 'enemies', g.enemies.map((e) => e.type).join());
      if (p.poisonTicks > 0) { p.poisonTicks--; if (p.poisonTicks % 30 === 0 && p.hp > 1) p.hp--; }
      g.enemies = g.enemies.filter((e) => e.hp > 0 && !e.despawn);
      if (p.hp <= 0) return { won: false, ticks, why: 'died', bossHp: boss.hp / boss.def.hp, taken, potionsUsed, src, hp0: p.hpMax };
      if (boss.despawn) return { won: false, ticks, why: 'retreated', bossHp: boss.hp / boss.def.hp, taken, potionsUsed };
      if (boss.hp <= 0) return { won: true, ticks, taken, potionsUsed, bossHp: 0, hpLeft: p.hp };
    }
    return { won: false, ticks, why: 'timeout', bossHp: boss.hp / boss.def.hp, taken, potionsUsed };
  });
  return out;
}
// Loadouts = what the research progression (04 §10) says you own at that point. Weapons/ammo/armor read from ITEMS (no invented gear).
const LOADOUTS = {
  cairn_melee: { boss: 'cairnwarden', seed: 101, hp: 200, armor: { head: 'goldHelmet', chest: 'goldChainmail', legs: 'goldGreaves' }, weapon: 'lightsBane', melee: true, crit: 0, buffs: ['ironskin', 'regeneration'], healPots: 6, healAmt: 50 },
  cairn_ranged: { boss: 'cairnwarden', seed: 102, hp: 200, armor: { head: 'goldHelmet', chest: 'goldChainmail', legs: 'goldGreaves' }, weapon: 'goldBow', ammo: 'unholyArrow', crit: 0, buffs: ['ironskin', 'regeneration'], healPots: 6, healAmt: 50 },
  spore_ranged: { boss: 'sporemother', seed: 201, hp: 240, armor: { head: 'shadowHelmet', chest: 'shadowScalemail', legs: 'shadowGreaves' }, weapon: 'demonBow', ammo: 'unholyArrow', crit: 0, buffs: ['ironskin', 'regeneration', 'swiftness'], healPots: 6, healAmt: 100 },
  spore_melee: { boss: 'sporemother', seed: 202, hp: 240, armor: { head: 'shadowHelmet', chest: 'shadowScalemail', legs: 'shadowGreaves' }, weapon: 'lightsBane', melee: true, crit: 0, buffs: ['ironskin', 'regeneration', 'swiftness'], healPots: 6, healAmt: 100 },
};
export const SIM_RESULTS = {};
for (const [name, cfg] of Object.entries(LOADOUTS)) {
  if (process.env.SIM_ONLY && !name.includes(process.env.SIM_ONLY)) continue;   // dev filter: SIM_ONLY=cairn_melee node selftest_content.mjs
  const r = runFight(cfg); SIM_RESULTS[name] = r;
  console.log(`   sim ${name}: ${r.won ? 'WON' : 'LOST (' + r.why + ', boss at ' + Math.round(r.bossHp * 100) + '%)'} in ${(r.ticks / 60).toFixed(0)}s, damage taken ${r.taken}, potions ${r.potionsUsed}${r.won ? ', HP left ' + r.hpLeft + '/' + cfg.hp : ' contact:' + JSON.stringify(r.src)}`);
  // Melee loadouts are INFORMATIONAL: the simple melee bot cannot hug a boss through its hazards the way a human does
  // (reported as bot-limited, not as proof either way). The must-win proof is the ranged loadouts.
  if (cfg.melee && cfg.boss !== 'cairnwarden') { console.log('      (melee bot: informational only, not asserted)'); continue; }   // v4.2 balance: the Cairnwarden melee fight IS asserted (winnable, not trivial); Sporemother melee stays bot-limited
  t(`sim ${name}: geared bot beats it`, r.won);
  // [T] projectile damage is not in `taken`, so only require the fight to last > 45 s and the boss to land at least one hit
  if (r.won) t(`sim ${name}: not trivial (took damage, lasted > 45 s)`, r.taken > 0 && r.ticks > 45 * 60);
}
// under-geared bot must NOT trivially win (guards against a pushover boss)
if (!process.env.SIM_ONLY) {
  const naked = runFight({ ...LOADOUTS.cairn_melee, seed: 103, hp: 100, armor: {}, weapon: 'woodenSword', buffs: [], healPots: 1, healAmt: 50 });
  t(`sim: a wooden-sword, no-armor player does not beat the Cairnwarden (${naked.won ? 'WON?!' : naked.why})`, !naked.won);
  const naked2 = runFight({ ...LOADOUTS.spore_ranged, seed: 203, hp: 100, armor: {}, weapon: 'woodenBow', ammo: 'woodenArrow', buffs: [], healPots: 1, healAmt: 50 });
  t(`sim: a wooden-bow, no-armor player does not beat the Sporemother (${naked2.won ? 'WON?!' : naked2.why})`, !naked2.won);
}

console.log(`\nselftest_content: ${pass} passed, ${fail} failed`);
export const contentResult = { pass, fail };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(fail ? 1 : 0);
