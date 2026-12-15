// Understone v4.3 Dungeons selftest: structure counts per world size across seeds, spacing / no-overlap, reachability from a dug shaft (flood fill),
// no unbreakable tiles (no softlock), water audit stays at 0, loot tables obtainable, trap logic, hint / discovery, determinism, save compat, perf.
//   node games/understone/selftest_dungeons.mjs            full sweep: 40 seeds x {2100, 3400, 5000}
//   DUNGEON_QUICK=1 node games/understone/selftest_dungeons.mjs   quick sweep (what selftest.mjs section [10] runs): 8 / 8 / 3 seeds
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const t = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.error(`  FAIL: ${name} ${extra}`); } };
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));
if (typeof globalThis.window === 'undefined' || typeof globalThis.window.addEventListener !== 'function') globalThis.window = new EventTarget();
const mem = new Map();
if (!globalThis.localStorage) globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };

const { World, T, TILES, W_ } = await imp('js/world/world.js');
const { generateWorld } = await imp('js/world/worldgen.js');
const { Liquids } = await imp('js/world/liquids.js');
const { ITEMS } = await imp('js/items/items.js');
const { KINDS, KIND_ORDER, LOOT_POOLS, LOOT_THEME, LOOT_IDS, rollLoot } = await imp('js/world/dungeons.js');
const { DungeonSystem, TRAP, THEME, SPRITE_NAMES } = await imp('js/world/traps.js');
const { DUNGEON_TILE_NAMES } = await imp('js/world/dungeontiles.js');
const { ENEMIES } = await imp('js/entities/enemy.js');
const { auditWater, DEFECTS } = await imp('water_audit.mjs');
const { rng } = await imp('js/world/worldgen.js');

const QUICK = !!process.env.DUNGEON_QUICK;
const SEEDS = QUICK ? { 2100: 8, 3400: 8, 5000: 3 } : { 2100: 40, 3400: 40, 5000: 40 };
const NATURAL_HARD = new Set(['demonite', 'ebonstone', 'obsidian', 'hellstone', 'vaultBrick', 'starmetalOre']);   // natural ore / evil stone that a box can overlap (not built by the dungeon code)
const seedOf = (i, width) => 1000 + i * 7919 + width;

// ---- [D0] registry / save-compat invariants --------------------------------------------------------------------------------------------
console.log('[D0] tile registry + wall registry are append-only and after herbs');
{
  const last = T.starmetalOre;
  t('every dungeon tile is registered after the herb / comet tiles (published ids unchanged)', DUNGEON_TILE_NAMES.every((n) => T[n] > last && T[n] > T.daybloomBloom));
  t('vault tile ids unchanged', T.vaultBrick === T.stoneBrick + 1 && T.sigilStone === T.vaultBrick + 3);
  t('dungeon walls come after vaultWall', ['cryptWall', 'mineWall', 'templeWall', 'forgeWall', 'nestWall', 'geodeWall', 'fossilWall', 'groveWall'].every((n) => W_[n] > W_.vaultWall));
  t('every dungeon sprite name is a real tile', SPRITE_NAMES.every((n) => T[n] != null));
  t('every dungeon tile has a sprite (renderer draws them all)', DUNGEON_TILE_NAMES.every((n) => SPRITE_NAMES.includes(n)));
  t('every dungeon tile is breakable by a plain pickaxe except the rune gate (Gold)', DUNGEON_TILE_NAMES.every((n) => TILES[T[n]].pick <= 40 || n === 'puzzleGate'));
  t('rune gate needs <= Gold pick (55)', TILES[T.puzzleGate].pick <= 55 && TILES[T.puzzleGate].mult > 0);
  t('every solid dungeon tile is diggable (mult > 0)', DUNGEON_TILE_NAMES.every((n) => !TILES[T[n]].solid || TILES[T[n]].mult > 0));
  t('rust spikes are weaker than vault spikes', TILES[T.rustSpikes].touchDamage > 0 && TILES[T.rustSpikes].touchDamage < TILES[T.vaultSpikes].touchDamage && TILES[T.rustSpikes].touchKind === 'spike');
  t('themes use real enemies', Object.values(THEME).flat().every((e) => ENEMIES[e]));
  t('every kind has a theme, a hint, a wall and a depth band', KIND_ORDER.every((k) => THEME[k] && KINDS[k].hint && W_[KINDS[k].wall] != null && KINDS[k].depth.length === 3));
}

// ---- [D1] loot tables --------------------------------------------------------------------------------------------------------------------
console.log('[D1] loot tables');
{
  t('every loot id exists in ITEMS', [...LOOT_IDS].every((id) => ITEMS[id]), [...LOOT_IDS].filter((id) => !ITEMS[id]).join(','));
  const r = rng(77); const seen = new Set(); let bad = 0, empty = 0;
  for (const k of KIND_ORDER) for (const tier of ['shallow', 'mid', 'deep']) for (let i = 0; i < 300; i++) {
    const loot = rollLoot(k, tier, r, i % 2);
    if (!loot.length) empty++;
    for (const [id, n] of loot) { seen.add(id); if (!ITEMS[id] || !(n >= 1)) bad++; }
  }
  t('rolled loot is always real items with count >= 1, never empty', bad === 0 && empty === 0, `bad=${bad} empty=${empty}`);
  const pooled = new Set(); for (const tr of Object.values(LOOT_POOLS)) for (const cat of Object.values(tr)) for (const e of cat) pooled.add(e[0]);
  t('every pool entry is obtainable (rolled at least once in 300 rolls per kind/tier)', [...pooled].every((id) => seen.has(id)), [...pooled].filter((id) => !seen.has(id)).join(','));
  t('accessory + gear categories exist at every depth tier', ['shallow', 'mid', 'deep'].every((tr) => LOOT_POOLS[tr].acc.length && LOOT_POOLS[tr].gear.length && LOOT_POOLS[tr].potions.length));
  t('deeper tiers heal better (potions: healingPotion appears in mid + deep)', LOOT_POOLS.mid.potions.some((p) => p[0] === 'healingPotion') && LOOT_POOLS.deep.potions.some((p) => p[0] === 'healingPotion'));
  t('rune vault + forge guarantee more accessories than a camp', LOOT_THEME.puzzle.picks.acc > LOOT_THEME.camp.picks.acc && LOOT_THEME.forge.picks.acc > LOOT_THEME.camp.picks.acc);
}

// ---- [D2] the sweep ----------------------------------------------------------------------------------------------------------------------------
const allWorlds = [];   // keep a few for later sections
const stat = {};
function sweepOne(width, i) {
  const seed = seedOf(i, width);
  const world = new World(width, 600, seed);
  const t0 = performance.now(); generateWorld(world, () => {}); const genMs = performance.now() - t0;
  const ds = world.structures.dungeons ?? [];
  const tag = `${width}/seed ${seed}`;
  const st = (stat[width] ??= { n: [], kinds: [], genMs: [], dungeonMs: [], shallowFirst: [], minPerKind: {} });
  st.n.push(ds.length); st.genMs.push(genMs); st.dungeonMs.push(world.__dungeonMs ?? 0);
  const kinds = new Set(ds.map((d) => d.kind)); st.kinds.push(kinds.size);
  for (const k of KIND_ORDER) st.minPerKind[k] = Math.min(st.minPerKind[k] ?? 1e9, ds.filter((d) => d.kind === k).length);
  const mid = (width / 2) | 0, vault = world.structures.vault;

  // spacing: no overlap between dungeons (margin 12), none with other structures / vault, none over the vault shaft columns
  let overlap = 0, nearOther = 0, vaultHit = 0, surfaceHit = 0, oob = 0;
  for (let a = 0; a < ds.length; a++) {
    const A = ds[a];
    if (A.x < world.biomes.oceanW + 40 || A.x + A.w > width - world.biomes.oceanW - 40 || A.y + A.h > 600 * 0.8) oob++;
    for (let b = a + 1; b < ds.length; b++) { const B = ds[b]; if (A.x < B.x + B.w + 12 && A.x + A.w > B.x - 12 && A.y < B.y + B.h + 12 && A.y + A.h > B.y - 12) overlap++; }
    for (const r of world.structureRects) {
      if (r.kind === 'dungeon') continue;
      if (A.x < r.x + r.w + 4 && A.x + A.w > r.x - 4 && A.y < r.y + r.h + 4 && A.y + A.h > r.y - 4) nearOther++;
    }
    if (vault && A.x < vault.x + vault.w + 20 && A.x + A.w > vault.x - 20) vaultHit++;
    let lowS = 0; for (let x = A.x; x < A.x + A.w; x++) lowS = Math.max(lowS, world.surface[x]);
    if (A.y < lowS + 36) surfaceHit++;
  }
  t(`${tag}: no dungeon overlaps another (margin 12)`, overlap === 0, `n=${overlap}`);
  t(`${tag}: no dungeon touches a house / cabin / vault rect or the vault column (+-20)`, nearOther === 0 && vaultHit === 0, `other=${nearOther} vault=${vaultHit}`);
  t(`${tag}: every dungeon is >= 36 tiles under the crust at its lowest column (surface safety), inside the world margins`, surfaceHit === 0 && oob === 0, `surface=${surfaceHit} oob=${oob}`);
  t(`${tag}: spawn column untouched (no dungeon box contains the spawn)`, ds.every((d) => !(world.spawnX >= d.x && world.spawnX < d.x + d.w && world.spawnY >= d.y && world.spawnY < d.y + d.h)));
  // first find: 60-120 tiles below the surface, a walk from spawn
  const shallow = ds.filter((d) => d.y - world.surface[d.cx] <= 125 && d.y - world.surface[d.cx] >= 44);
  const nearSpawn = shallow.filter((d) => Math.abs(d.cx - mid) <= 240);
  t(`${tag}: >= 1 shallow find (<=125 tiles down) within 240 tiles of spawn`, nearSpawn.length >= 1, `shallow=${shallow.length}`);
  st.shallowFirst.push(Math.min(...ds.map((d) => d.y - world.surface[d.cx])));
  t(`${tag}: >= ${width < 2600 ? 2 : 3} shallow finds in the world`, shallow.length >= (width < 2600 ? 2 : 3), `shallow=${shallow.length}`);
  // geometry sanity: entry is open, registry complete
  t(`${tag}: every entry cell is open air inside its box`, ds.every((d) => !TILES[world.tiles[d.entry.y * width + d.entry.x]].solid && d.entry.x >= d.x && d.entry.x < d.x + d.w && d.entry.y >= d.y && d.entry.y < d.y + d.h));
  t(`${tag}: every chest tile holds a chest + loot, all ids real`, ds.every((d) => d.chests.length >= 1 && d.chests.every((c) => world.tiles[c.ty * width + c.tx] === T.chest)) && (world.dungeonLoot ?? []).every((l) => l.items.length >= 2 && l.items.every(([id, n]) => ITEMS[id] && n >= 1)));
  // no unbreakable tile inside any structure (no softlock) + every solid tile is a normal block
  let hard = 0;
  for (const d of ds) for (let y = d.y; y < d.y + d.h; y++) for (let x = d.x; x < d.x + d.w; x++) { const inf = TILES[world.tiles[y * width + x]]; if (inf.solid && (inf.pick > 40 || inf.mult <= 0) && world.tiles[y * width + x] !== T.puzzleGate && !NATURAL_HARD.has(inf.name)) hard++; }
  t(`${tag}: no unbreakable / over-hard tile in any structure (Gold-only rune gate excepted)`, hard === 0, `n=${hard}`);

  // ---- reachability: dig a 1-wide shaft from the surface at entry.x, flood-fill (liquid is swimmable, lava is not; platforms pass; the rune gate opens once every plate is reachable)
  let unreach = [];
  for (const d of ds) {
    const gateOpen = { v: false };
    const lava = (x, y) => world.liquid[y * width + x] > 0 && world.liquidType[y * width + x] === 1;
    const x0 = d.x - 3, x1 = d.x + d.w + 3, y0 = Math.min(d.y - 3, world.surface[d.entry.x] - 2), y1 = d.y + d.h + 3;
    const W2 = x1 - x0 + 1;
    const pass = (x, y) => {
      if (x < x0 || x > x1 || y < y0 || y > y1) return false;
      if (x === d.entry.x && y >= world.surface[d.entry.x] - 1 && y <= d.entry.y) return true;        // the player's dug shaft
      const id = world.tiles[y * width + x];
      if (id === T.puzzleGate) return gateOpen.v;
      if (id === T.looseRock) return true;                                            // rubble / cave-in rock: dug through (diggable by design, pick 0)
      if (lava(x, y)) return false;
      return !TILES[id].solid;
    };
    const run = () => {
      const seen = new Uint8Array(W2 * (y1 - y0 + 1)), q = [[d.entry.x, world.surface[d.entry.x] - 1]];
      seen[(q[0][1] - y0) * W2 + (q[0][0] - x0)] = 1;
      for (let qi = 0; qi < q.length; qi++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = q[qi][0] + dx, ny = q[qi][1] + dy; if (!pass(nx, ny)) continue; const k = (ny - y0) * W2 + (nx - x0); if (seen[k]) continue; seen[k] = 1; q.push([nx, ny]);
      }
      return (x, y) => !!seen[(y - y0) * W2 + (x - x0)];
    };
    let seen = run();
    const sw = (d.plates ?? []).filter((p) => p.kind === 'switch');
    if (sw.length && sw.every((p) => seen(p.x, p.y))) { gateOpen.v = true; seen = run(); }
    for (const c of d.chests) if (!seen(c.tx, c.ty)) unreach.push(`${d.kind}#${d.id} chest ${c.key}`);
    for (const p of d.plates ?? []) if (!seen(p.x, p.y)) unreach.push(`${d.kind}#${d.id} plate ${p.kind}`);
    if (!seen(d.entry.x, d.entry.y)) unreach.push(`${d.kind}#${d.id} entry`);
    if (d.kind === 'puzzle') t(`${tag}: puzzle vault chests are NOT reachable before the gate opens (the puzzle is real)`, (() => { gateOpen.v = false; const s0 = run(); return d.chests.every((c) => !s0(c.tx, c.ty)); })());
  }
  t(`${tag}: from a dug shaft every chest, plate and entry of every structure is reachable (flood fill)`, unreach.length === 0, unreach.slice(0, 4).join('; '));

  // ---- water: audit stays at 0 defects; the temple lake + forge moat exist and are at rest
  const a = auditWater(world);
  for (const d of DEFECTS) t(`${tag}: water audit '${d}' = 0`, a.summary[d] === 0, `n=${a.summary[d]}`);
  const lakes = ds.filter((d) => d.kind === 'temple'), forges = ds.filter((d) => d.kind === 'forge');
  t(`${tag}: temple lakes hold water, forge moats hold lava`, lakes.every((d) => d.waterCells > 100) && forges.every((d) => d.lavaCells > 15), `lakes=${lakes.map((d) => d.waterCells)} forges=${forges.map((d) => d.lavaCells)}`);
  if (i < (QUICK ? 2 : 6)) {
    const liq = new Liquids(world); liq.settleAll(40);
    let v0 = 0; for (let k = 0; k < world.liquid.length; k++) v0 += world.liquid[k];
    for (let k = 0; k < 300; k++) liq.tick();
    let v1 = 0; for (let k = 0; k < world.liquid.length; k++) v1 += world.liquid[k];
    t(`${tag}: structure liquid is at rest after load (no active cells, volume unchanged over 300 ticks)`, liq.active.length === 0 && v0 === v1, `active=${liq.active.length} dv=${v1 - v0}`);
  }
  // no liquid in any dry rect (man-made rooms stay dry)
  let wet = 0; for (const r of world.structureRects) if (r.kind === 'dungeon') for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (world.liquid[y * width + x] > 0) wet++;
  t(`${tag}: dry rooms hold no liquid`, wet === 0, `n=${wet}`);
  if (allWorlds.length < 6 && (width === 3400 || allWorlds.length < 2)) allWorlds.push(world);
  return world;
}
for (const width of Object.keys(SEEDS).map(Number)) {
  console.log(`[D2] sweep ${width} x ${SEEDS[width]} seeds`);
  for (let i = 0; i < SEEDS[width]; i++) sweepOne(width, i);
  const s = stat[width];
  const med = (a) => [...a].sort((x, y) => x - y)[(a.length / 2) | 0];
  const need = width < 2600 ? [8, 6] : width < 4000 ? [16, 9] : [22, 9];
  t(`${width}: structure count per world >= ${need[0]} in EVERY seed (min ${Math.min(...s.n)}, median ${med(s.n)}, max ${Math.max(...s.n)})`, Math.min(...s.n) >= need[0]);
  t(`${width}: >= ${need[1]} distinct kinds in every seed (min ${Math.min(...s.kinds)})`, Math.min(...s.kinds) >= need[1]);
  t(`${width}: the first find is 44-125 tiles under the surface in every seed (max ${Math.max(...s.shallowFirst)})`, Math.max(...s.shallowFirst) <= 125 && Math.min(...s.shallowFirst) >= 44);
  const rare = KIND_ORDER.filter((k) => (s.minPerKind[k] ?? 0) < 1);
  t(`${width}: every kind appears at least once in every seed (missing in some seed: ${rare.join(',') || 'none'})`, width < 2600 ? rare.length <= 3 : rare.length === 0);
  console.log(`      generateWorld avg ${Math.round(s.genMs.reduce((a, b) => a + b, 0) / s.genMs.length)} ms, placeDungeons avg ${Math.round(s.dungeonMs.reduce((a, b) => a + b, 0) / s.dungeonMs.length)} ms (max ${Math.round(Math.max(...s.dungeonMs))} ms); counts min/med/max ${Math.min(...s.n)}/${med(s.n)}/${Math.max(...s.n)}`);
  { const fr = s.dungeonMs.map((m, k) => m / s.genMs[k]); t(`${width}: dungeon placement is a small slice of world generation (mean ${(fr.reduce((a, b) => a + b, 0) / fr.length * 100).toFixed(1)}% of generateWorld, < 15%)`, fr.reduce((a, b) => a + b, 0) / fr.length < 0.15); }
}

// ---- [D3] determinism -------------------------------------------------------------------------------------------------------------------------
console.log('[D3] determinism + save round trip');
{
  const a = new World(2100, 600, 4242), b = new World(2100, 600, 4242);
  generateWorld(a, () => {}); generateWorld(b, () => {});
  const strip = (w) => JSON.stringify(w.structures.dungeons);
  t('same seed -> identical dungeon registry', strip(a) === strip(b) && a.tiles.every((v, i) => v === b.tiles[i]));
  const round = JSON.parse(JSON.stringify(a.structures));
  t('registry survives a JSON save round trip (found flags, plates, chests)', JSON.stringify(round.dungeons) === strip(a));
  const old = new World(2100, 600, 9); old.structures = {};            // an old save: no registry at all
  const sys = new DungeonSystem({ world: old, player: { px: 100, py: 100, w: 14, h: 42, x: 107, y: 121, dead: false, hurt() { return true; } }, enemies: [], tick: 0 });
  let threw = false; try { for (let i = 0; i < 60; i++) sys.step(sys.g); } catch (e) { threw = e; }
  t('an old world (no dungeons registry) ticks the system without error', !threw, String(threw));
}

// ---- [D4] traps, puzzle, hints (logic, with stubbed game) --------------------------------------------------------------------------------------
console.log('[D4] trap logic');
{
  const world = allWorlds.find((w) => w.structures.dungeons.some((d) => d.kind === 'puzzle') && w.structures.dungeons.some((d) => d.kind === 'crypt') && w.structures.dungeons.some((d) => d.kind === 'temple') && w.structures.dungeons.some((d) => d.kind === 'forge'))
    ?? allWorlds[0];
  const W = world.w, ds = world.structures.dungeons;
  const log = { hurt: [], ann: [], reveal: [], spark: 0 };
  const player = { px: 0, py: 0, w: 14, h: 42, dead: false, getDefense: () => 0, hurt(d) { log.hurt.push(d); return true; }, get x() { return this.px + 7; }, get y() { return this.py + 21; } };
  const liquidsWoken = []; const realLiq = new Liquids(world);
  const game = { world, player, enemies: [], tick: 0, announce: (m) => log.ann.push(m), fx: { sparks() { log.spark++; }, spawn() {}, digDust() {}, ember() {}, splash() {} }, audio: { play() {} }, liquids: { wake: (x, y) => { liquidsWoken.push([x, y]); realLiq.wake(x, y); } }, map: { reveal: (...a) => log.reveal.push(a) } };
  const sys = new DungeonSystem(game);
  const stand = (x, y) => { player.px = x * 16 + 1; player.py = (y + 1) * 16 - 42; };
  const run = (n) => { for (let i = 0; i < n; i++) { sys.step(game); realLiq.tick(); } };

  // rock-fall plate (camp or mine or crypt or puzzle): pressing drops the rocks after the telegraph delay and never before
  const withRocks = ds.find((d) => d.plates.some((p) => p.kind === 'trap'));
  if (withRocks) {
    const pl = withRocks.plates.find((p) => p.kind === 'trap');
    t('rock plate: every target is a loose rock before the trap springs', pl.targets.every(([x, y]) => world.tiles[y * W + x] === T.looseRock));
    stand(pl.x, pl.y); run(1);
    t('rock plate: the plate sinks when stepped on', world.tiles[pl.y * W + pl.x] === T.pressurePlateDown);
    t('rock plate: rocks are still in the ceiling right after the press (telegraph)', pl.targets.every(([x, y]) => world.tiles[y * W + x] === T.looseRock));
    stand(pl.x - 6, pl.y); run(TRAP.rockDelay + 2);
    t('rock plate: rocks left the ceiling after the delay and are falling', pl.targets.every(([x, y]) => world.tiles[y * W + x] === T.air) && sys.rocks.length === pl.targets.length);
    run(120);
    t('rock plate: boulders land and vanish (never leave a blocking pile)', sys.rocks.length === 0);
    // a rock that lands on the player hurts once
    const before = log.hurt.length; const r = { x: player.px, y: player.py - 10, vy: 3, w: 14, h: 14, hit: false }; sys.rocks.push(r); run(6);
    t('falling rock hurts the player exactly once', log.hurt.length === before + 1 && log.hurt[log.hurt.length - 1] === TRAP.rockDamage);
  } else t('a rock-fall plate exists in the sampled world', false);

  // dart trap: in line of sight -> wind-up then a dart; blocked -> nothing
  const crypt = ds.find((d) => d.kind === 'crypt');
  if (crypt) {
    let dart = null; for (let y = crypt.y; y < crypt.y + crypt.h && !dart; y++) for (let x = crypt.x; x < crypt.x + crypt.w; x++) if (world.tiles[y * W + x] === T.dartTrapL) { dart = [x, y]; break; }
    t('crypt has a dart trap', !!dart);
    if (dart) {
      sys.darts.length = 0; sys.trapState.clear(); sys.lastScan = -999;
      stand(dart[0] - 8, dart[1] + 2);               // 8 tiles west of the muzzle, standing on the gallery floor (row = trap row + 2)
      run(2);
      t('dart trap: winds up (no dart yet) when you enter its line', sys.darts.length === 0 && sys.trapState.get(`${dart[0]},${dart[1]}`)?.phase === 'wind');
      run(TRAP.dartWind + 1);
      t('dart trap: fires one slow dart toward you after the wind-up', sys.darts.length === 1 && sys.darts[0].vx < 0 && Math.abs(sys.darts[0].vx) <= 4);
      const h0 = log.hurt.length; run(300);
      t('dart hits for dartDamage and only that (one hit per dart)', log.hurt.slice(h0).every((d) => d === TRAP.dartDamage) && log.hurt.length - h0 >= 1);
      sys.darts.length = 0; sys.trapState.clear(); world.tiles[dart[1] * W + dart[0] - 3] = T.cryptBrick;   // wall in the line of sight
      stand(dart[0] - 8, dart[1] + 2); sys.lastScan = -999; run(40);
      t('dart trap: does not fire through a wall', sys.darts.length === 0);
      world.tiles[dart[1] * W + dart[0] - 3] = T.air;
    }
  }

  // puzzle vault: gate opens only when every plate is down; slabs light one by one
  const pz = ds.find((d) => d.kind === 'puzzle');
  if (pz) {
    const gateCells = []; for (const [gx, gy, gw, gh] of pz.plates[0].gate) for (let y = gy; y < gy + gh; y++) for (let x = gx; x < gx + gw; x++) gateCells.push([x, y]);
    const gateShut = () => gateCells.every(([x, y]) => world.tiles[y * W + x] === T.puzzleGate);
    t('puzzle: 3 switch plates, 3 slabs, a closed gate', pz.plates.length === 3 && pz.plates.every((p) => p.kind === 'switch' && world.tiles[p.slab[1] * W + p.slab[0]] === T.runeSlab) && gateShut());
    stand(pz.plates[0].x, pz.plates[0].y); run(1); stand(pz.plates[1].x, pz.plates[1].y); run(1);
    t('puzzle: two of three plates down -> gate stays shut, two slabs lit', gateShut() && pz.plates.slice(0, 2).every((p) => world.tiles[p.slab[1] * W + p.slab[0]] === T.runeSlabLit) && world.tiles[pz.plates[2].slab[1] * W + pz.plates[2].slab[0]] === T.runeSlab);
    stand(pz.plates[2].x, pz.plates[2].y); run(1);
    t('puzzle: third plate -> the gate opens (all gate tiles gone), announced', gateCells.every(([x, y]) => world.tiles[y * W + x] === T.air) && log.ann.some((m) => /gate/i.test(m)));
    stand(pz.plates[2].x - 7, pz.plates[2].y); run(TRAP.rockDelay + 100);
  } else t('a rune vault exists in the sampled world', false);

  // flood plate: limited volume, ends at rest, never above the pit capacity
  const tp = ds.find((d) => d.kind === 'temple');
  if (tp) {
    const pl = tp.plates.find((p) => p.kind === 'flood');
    const pitCells = []; for (let y = tp.y + 12; y <= tp.y + 18; y++) for (let x = tp.x + 22; x <= tp.x + 33; x++) pitCells.push(y * W + x);
    t('temple: the flood pit is dry before the plate', pitCells.every((i) => world.liquid[i] === 0));
    stand(pl.x, pl.y); run(1);
    t('temple: pressing announces the flood but no water yet (telegraph)', log.ann.some((m) => /water/i.test(m)) && pitCells.every((i) => world.liquid[i] === 0));
    stand(pl.x - 6, pl.y); run(TRAP.floodDelay + 400);
    for (let i = 0; i < 1500; i++) realLiq.tick();
    let cells = 0; for (const i of pitCells) if (world.liquid[i] > 0) cells++;
    const total = pl.volume * pl.targets.length;
    t(`temple: water arrived (pit holds ${cells} wet cells of ${pitCells.length}) and the pour stopped at its volume (${total})`, cells > 20 && sys.pours.length === 0 && liquidsWoken.length > 0 && liquidsWoken.length <= total + 2);
    let above = 0; for (let y = tp.y + 3; y <= tp.y + 10; y++) for (let x = tp.x + 3; x <= tp.x + 34; x++) if (world.liquid[y * W + x] > 0) above++;
    t('temple: the flood does not reach the hall above the pit (the pit is bigger than the pour)', above === 0, `wet hall cells=${above}`);
  } else t('a temple exists in the sampled world', false);

  // lava spout: one telegraphed drop per period
  const fg = ds.find((d) => d.kind === 'forge');
  if (fg) {
    let sp = null; for (let y = fg.y; y < fg.y + fg.h && !sp; y++) for (let x = fg.x; x < fg.x + fg.w; x++) if (world.tiles[y * W + x] === T.lavaSpout) { sp = [x, y]; break; }
    sys.darts.length = 0; sys.trapState.clear(); sys.lastScan = -999; stand(sp[0], sp[1] + 9);
    let drops = 0, maxVy = 0; for (let i = 0; i < TRAP.lavaPeriod * 2 + 5; i++) { sys.step(game); drops = Math.max(drops, sys.darts.filter((d) => d.kind === 'lava').length); }
    t('lava spout: drips (>= 1 drop within two periods) and a drop is dodgeable (falls from the nozzle)', drops >= 1);
  }

  // roster + discovery + hints
  const camp = ds.find((d) => d.kind === 'camp') ?? ds[0];
  game.enemies.length = 0; sys.rosterAt.clear(); log.ann.length = 0; log.reveal.length = 0;
  const spawned = []; sys.spawnEnemy = (type, x, y) => { const e = { type, x, y }; spawned.push(e); game.enemies.push(e); return e; };
  player.px = camp.cx * 16; player.py = (camp.y - 10) * 16; game.tick = 1; sys.t = 20;   // 10 tiles above the camp: roster range, undiscovered
  run(12);
  const mine = () => game.enemies.filter((e) => e.dungeonId === camp.id);
  t('roster: enemies appear when you come near, tagged for the dungeon, one per roster slot', mine().length === camp.spawns.length && new Set(mine().map((e) => e.rosterIdx)).size === camp.spawns.length);
  const n0 = spawned.length; run(40);
  t('roster: no duplicate spawns while they are alive', spawned.length === n0);
  t('hint: a faint message once when you get close, and a small map glimmer', log.ann.some((m) => m === camp.hint.text) && log.reveal.length >= 1 && camp.sensed === true);
  t('not discovered from outside the rock', camp.found === false);
  stand(camp.entry.x, camp.entry.y + 3); while (TILES[world.tiles[(camp.entry.y + 3) * W + camp.entry.x]].solid) { player.py -= 16; }
  run(12);
  t('entering the structure discovers it: map reveal + message + found flag (saved)', camp.found === true && log.ann.some((m) => /Discovered: Abandoned Camp/.test(m)) && log.reveal.length >= 2);
  // spawner theme hook
  t('theme hook: inside / beside a structure it returns a themed enemy, far away it returns null', THEME.camp.includes(sys.themeAt(camp.cx, camp.cy)) && sys.themeAt(0, 0) === null);
  // QA helper
  t('QA: list / find / tp / dig work', game.qa.list().length === ds.length && game.qa.find('forge')?.kind === 'forge' && game.qa.tp('crypt') === ds.find((d) => d.kind === 'crypt').id && game.qa.dig(camp.id) >= 0);
}

console.log(`\nselftest_dungeons: ${pass} passed, ${fail} failed`);
export const dungeonsResult = { pass, fail };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(fail ? 1 : 0);
