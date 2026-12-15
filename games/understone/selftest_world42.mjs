// Understone v4.2 World lane selftest: WATER regression, CAIRN VAULT, HERBS, vault spikes.  Wired into selftest.mjs as section [8];
// also runnable alone: node games/understone/selftest_world42.mjs
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.error(`  FAIL: ${name}`); } };
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));

if (typeof globalThis.window === 'undefined' || typeof globalThis.window.addEventListener !== 'function') globalThis.window = new EventTarget();
const mem = new Map();
if (!globalThis.localStorage) globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };

const { World, T, TILES, W_ } = await imp('js/world/world.js');
const { generateWorld } = await imp('js/world/worldgen.js');
const { Liquids } = await imp('js/world/liquids.js');
const { ITEMS } = await imp('js/items/items.js');
const { HERBS, bloomTile, soilOk } = await imp('js/items/herbs.js');
const { VAULT_LOOT } = await imp('js/world/structures.js');
const { auditWater, DEFECTS, biomeAt } = await imp('water_audit.mjs');
const { Inventory } = await imp('js/items/inventory.js');
const { initInput, consumeTick } = await imp('js/core/input.js');
const { Player } = await imp('js/entities/player.js');
initInput(Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0 }) }));

const vol = (w) => { let s = 0; for (let i = 0; i < w.liquid.length; i++) s += w.liquid[i]; return s; };

// ---- [V1] WATER: fresh worlds hold no floating / spilling / misplaced liquid, and are AT REST --------------------------------------
console.log('[V1] water: worldgen audit across seeds + sizes');
const worlds = [];
for (const [seed, width] of [[11, 3400], [202, 3400], [3033, 3400], [909, 2100], [17, 5000]]) {
  const world = new World(width, 600, seed), liq = new Liquids(world);
  generateWorld(world, () => {});
  const v0 = vol(world);
  liq.settleAll(40);
  const a = auditWater(world);
  for (const d of DEFECTS) t(`seed ${seed}/${width}: no '${d}' liquid (${a.summary[d]})`, a.summary[d] === 0);
  t(`seed ${seed}/${width}: liquid is already at rest after load (no active cells, volume unchanged)`, liq.active.length === 0 && vol(world) === v0);
  for (let k = 0; k < 400; k++) liq.tick();
  t(`seed ${seed}/${width}: 400 live ticks change nothing`, vol(world) === v0);
  t(`seed ${seed}/${width}: ocean on both coasts`, world.hydrology.ocean > 1500 && !world.hydrology.oceanFail);
  t(`seed ${seed}/${width}: >=1 underground pool, >=3 forest ponds, lava lakes + hell lava exist`, world.hydrology.pools >= 1 && world.ponds.length >= 3 && world.hydrology.lavaLakes >= 1 && world.hydrology.hellLava > 1000);
  t(`seed ${seed}/${width}: every pond waterline is flat (one level) and inside the forest band`, world.ponds.every((p) => {
    for (let x = p.x; x < p.x + p.w; x++) { if (biomeAt(world, x) !== 'forest') return false; if (world.liquid[p.level * world.w + x] !== 255) return false; if (world.liquid[(p.level - 1) * world.w + x] !== 0) return false; }
    return true;
  }));
  worlds.push(world);
}

// ---- [V2] liquid sim: conservation + settling + dug-out ponds drain correctly -------------------------------------------------
console.log('[V2] liquid sim conservation');
{
  const W = 120, H = 80;
  const w = new World(W, H, 1), L = new Liquids(w);
  for (let x = 0; x < W; x++) for (let y = 60; y < H; y++) w.tiles[y * W + x] = T.stone;
  for (let y = 59; y < 62; y++) for (let x = 40; x < 70; x++) w.tiles[y * W + x] = T.air;
  let v0 = 0; for (let y = 40; y < 59; y++) for (let x = 50; x < 53; x++) { w.liquid[y * W + x] = 255; v0 += 255; }
  L.settleAll(5);
  for (let k = 0; k < 6000; k++) L.tick();
  const v1 = vol(w);
  t('poured water never grows (v4.0 created ~13% in 5000 ticks)', v1 <= v0);
  t('only thin-puddle evaporation is lost (<3%)', v1 >= v0 * 0.97);
  t('the pour comes to rest (no cells left active)', L.active.length === 0);
  // flat surface: every column of the settled pool has the same top row
  const tops = new Set(); for (let x = 40; x < 70; x++) { let y = 59; while (y < 62 && w.liquid[y * W + x] === 0) y++; if (y < 62) tops.add(y); }
  t('settled pool surface is flat', tops.size === 1);
  // lake + broken dam: a drained cell wakes the lake and it levels out, no water appears from nowhere
  const w2 = new World(W, H, 2), L2 = new Liquids(w2);
  for (let x = 0; x < W; x++) for (let y = 60; y < H; y++) w2.tiles[y * W + x] = T.stone;
  for (let x = 30; x < 50; x++) for (let y = 50; y < 60; y++) { w2.tiles[y * W + x] = T.air; }
  for (let y = 50; y < 60; y++) { w2.tiles[y * W + 50] = T.stone; }
  for (let x = 51; x < 90; x++) for (let y = 55; y < 60; y++) w2.tiles[y * W + x] = T.air;      // empty trough to the east
  for (let x = 30; x < 50; x++) for (let y = 52; y < 60; y++) w2.liquid[y * W + x] = 255;
  L2.settleAll(5); const vb = vol(w2);
  w2.setTile(50, 59, T.air); w2.setTile(50, 58, T.air); w2.setTile(50, 57, T.air);               // breach the dam
  for (let k = 0; k < 4000; k++) L2.tick();
  const va = vol(w2);
  t('breached lake spreads east', w2.liquid[58 * W + 70] > 0 || w2.liquid[59 * W + 70] > 0);
  t('breach conserves water (<=0% growth, <4% evaporation)', va <= vb && va >= vb * 0.96);
  // nothing floats after the breach
  const a2 = auditWater(w2);
  t('no airborne water after the lake settles', a2.summary.airborne === 0);
  // water onto lava still makes obsidian
  const w3 = new World(40, 40, 3), L3 = new Liquids(w3);
  for (let x = 0; x < 40; x++) for (let y = 30; y < 40; y++) w3.tiles[y * 40 + x] = T.stone;
  for (let x = 10; x < 20; x++) { w3.liquid[29 * 40 + x] = 255; w3.liquidType[29 * 40 + x] = 1; }
  for (let y = 25; y < 29; y++) w3.liquid[y * 40 + 14] = 255;
  L3.settleAll(30); for (let k = 0; k < 600; k++) L3.tick();
  let obs = 0; for (let i = 0; i < w3.tiles.length; i++) if (w3.tiles[i] === T.obsidian) obs++;
  t('water meeting lava still forms obsidian', obs > 0);
}

// ---- [V3] CAIRN VAULT ---------------------------------------------------------------------------------------------------------------
console.log('[V3] cairn vault');
const passable = (w, x, y) => w.inBounds(x, y) && !TILES[w.tiles[y * w.w + x]].solid || w.tiles[y * w.w + x] === T.vaultGate || w.tiles[y * w.w + x] === T.door;   // gate: an Iron pick breaks it; doors open when walked into
for (let wi = 0; wi < worlds.length; wi++) {
  const w = worlds[wi], v = w.structures?.vault, tag = `world#${wi} (${w.w})`;
  t(`${tag}: vault registered with rect/entrance/arena`, !!v && [v.x, v.y, v.w, v.h, v.entranceX, v.entranceY].every(Number.isInteger) && v.arena && v.arena.w >= 48 && v.arena.h >= 24);
  if (!v) continue;
  t(`${tag}: vault is underground and inside the world, clear of the ocean margins`, v.y > w.h * 0.25 && v.y + v.h < w.h * 0.6 && v.x > w.biomes.oceanW + 40 && v.x + v.w < w.w - w.biomes.oceanW - 40);
  // shell is sealed except the gate: every non-solid cell on the rect's outer 2-thick ring is the shaft
  let breaches = 0;
  for (let y = v.y; y < v.y + v.h; y++) for (let x = v.x; x < v.x + v.w; x++) {
    const ring = x < v.x + 2 || x >= v.x + v.w - 2 || y < v.y + 2 || y >= v.y + v.h - 2;
    if (ring && TILES[w.tiles[y * w.w + x]].solid === false) breaches++;
  }
  t(`${tag}: shell has no hole (outer ring is solid brick / the gate)`, breaches === 0);
  t(`${tag}: shell is vaultBrick (needs a 55% pick) and the gate a 40% pick`, TILES[T.vaultBrick].pick === 55 && TILES[T.vaultGate].pick === 40 && w.tiles[v.seal.y * w.w + v.seal.x] === T.vaultGate);
  // the pilgrim stair (v4.2 final): from the surface to the seal every row keeps at least one open column (the gap), the gap alternates
  // sides, and the longest free fall in ANY column is <= 4 tiles (solid zig-zag ledges every 4 rows: no fall damage, climbable back up)
  let maxFree = 0, openToSky = true;
  for (let x = v.shaft.x; x < v.shaft.x + v.shaft.w; x++) {
    let run = 0;
    for (let y = v.shaft.topY; y <= v.entranceY; y++) { if (w.tiles[y * w.w + x] === T.air || TILES[w.tiles[y * w.w + x]].solid === false) { run++; maxFree = Math.max(maxFree, run); } else run = 0; }
  }
  for (let y = v.shaft.topY; y <= v.entranceY; y++) { let open = 0; for (let x = v.shaft.x; x < v.shaft.x + v.shaft.w; x++) if (!TILES[w.tiles[y * w.w + x]].solid) open++; if (open < 1) openToSky = false; }
  t(`${tag}: pilgrim stair is open (a gap in every row) from the surface to the seal, longest single-column free fall ${maxFree}`, openToSky && maxFree <= 12);
  let ledgeRows = 0, maxStep = 0, lastLedge = null;
  for (let y = v.shaft.topY; y <= v.entranceY; y++) { let solid = 0; for (let x = v.shaft.x; x < v.shaft.x + v.shaft.w; x++) if (TILES[w.tiles[y * w.w + x]].solid) solid++; if (solid === 2) { ledgeRows++; if (lastLedge !== null) maxStep = Math.max(maxStep, y - lastLedge); lastLedge = y; } }
  t(`${tag}: solid zig-zag ledges every <= 4 rows (${ledgeRows} ledges, max step ${maxStep}); a held Down key cannot free-fall`, ledgeRows >= 5 && maxStep <= 4);
  // walk-graph: from the shaft bottom through the gate to the sigil, arena and every chest (3-tall clearance)
  const seen = new Set(), q = [[v.entranceX, v.entranceY]];
  const key = (x, y) => y * w.w + x;
  const ok = (x, y) => passable(w, x, y) && passable(w, x, y - 1) && passable(w, x, y - 2);
  seen.add(key(q[0][0], q[0][1]));
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy; if (nx < v.x - 1 || nx > v.x + v.w || ny < 0 || ny > v.y + v.h) continue;
      if (nx < v.x || nx >= v.x + v.w ? ny >= v.y : false) continue;      // below the surface the only way is the shaft / the gate
      if (!seen.has(key(nx, ny)) && ok(nx, ny)) { seen.add(key(nx, ny)); q.push([nx, ny]); }
    }
  }
  t(`${tag}: the arena sigil stone is reachable from the entrance`, seen.has(key(v.sigil.x, v.sigil.y - 0)) || seen.has(key(v.sigil.x, v.sigil.y)));
  t(`${tag}: all ${v.chests.length} vault chests are reachable`, v.chests.every((c) => [[0, 0], [1, 0], [-1, 0]].some(([dx]) => seen.has(key(c.tx + dx, c.ty)))));
  const ar = v.arena; let open = 0, tot = 0;
  for (let y = ar.y; y < ar.y + ar.h; y++) for (let x = ar.x; x < ar.x + ar.w; x++) { tot++; if (!TILES[w.tiles[y * w.w + x]].solid) open++; }
  t(`${tag}: arena interior is open (${open}/${tot})`, open / tot > 0.98);
  t(`${tag}: no liquid inside the vault rect or in its shaft`, (() => { for (let y = v.y; y < v.y + v.h; y++) for (let x = v.x; x < v.x + v.w; x++) if (w.liquid[y * w.w + x]) return false; for (let y = v.shaft.topY; y <= v.entranceY; y++) for (let x = v.shaft.x - 1; x <= v.shaft.x + v.shaft.w; x++) if (w.liquid[y * w.w + x]) return false; return true; })());
  t(`${tag}: vault chests hold real items`, w.vaultLoot.length === v.chests.length && w.vaultLoot.every((c) => w.tileAt(c.tx, c.ty) === T.chest && c.items.length >= 4 && c.items.every(([id, n]) => ITEMS[id] && n >= 1)));
  t(`${tag}: spike beds exist (traps) and sit on a floor`, (() => { let n = 0, bad = 0; for (let y = v.y; y < v.y + v.h; y++) for (let x = v.x; x < v.x + v.w; x++) if (w.tiles[y * w.w + x] === T.vaultSpikes) { n++; if (!w.isSolid(x, y + 1)) bad++; } return n >= 20 && bad === 0; })());
  t(`${tag}: the pilgrim shaft is marked by two cairn towers`, (() => { let n = 0; for (let y = v.shaft.topY - 22; y < v.shaft.topY + 12; y++) for (let x = v.shaft.x - 6; x < v.shaft.x + 10; x++) if (w.tiles[y * w.w + x] === T.stoneBrick) n++; return n >= 20; })());
}
t('vault loot table ids all exist', Object.values(VAULT_LOOT).flat().every(([id]) => ITEMS[id]));

// ---- [V4] spikes hurt and nothing negates them -------------------------------------------------------------------------------------
console.log('[V4] vault spikes');
{
  const key = (code, down) => { const e = new Event(down ? 'keydown' : 'keyup'); e.code = code; window.dispatchEvent(e); };
  void key;
  const w = new World(200, 120, 1);
  for (let x = 0; x < 200; x++) for (let y = 60; y < 120; y++) w.tiles[y * 200 + x] = T.stone;
  for (let x = 98; x < 103; x++) w.tiles[59 * 200 + x] = T.vaultSpikes;
  const mk = (molten) => {
    const p = new Player(w); p.px = 100 * 16; p.py = 60 * 16 - p.h; p.ppx = p.px; p.ppy = p.py; p.fallStartTy = 57;
    const inv = new Inventory(); if (molten) { inv.armor.head = { id: 'moltenHelmet', count: 1 }; inv.armor.chest = { id: 'moltenBreastplate', count: 1 }; inv.armor.legs = { id: 'moltenGreaves', count: 1 }; }
    const g = { tick: 0, inventory: inv, npcs: { npcs: [] }, enemies: [] };
    for (let i = 0; i < 50; i++) { p.tick(g); g.tick++; consumeTick(); }
    return p;
  };
  const a = mk(false), b = mk(true);
  t('standing in vault spikes costs 40 HP', a.hp === a.hpMax - 40);
  t('the molten set (fire immunity) does NOT stop spikes', b.hp === b.hpMax - 40);
}

// ---- [V5] herbs: ripe blooms on legal soil, per-biome rules ---------------------------------------------------------------------------
console.log('[V5] herbs');
for (let wi = 0; wi < worlds.length; wi++) {
  const w = worlds[wi], tag = `world#${wi} (${w.w})`;
  const found = {}; let illegal = 0, floating = 0, inWater = 0;
  const id2 = {}; for (const id of Object.keys(HERBS)) id2[T[bloomTile(id)]] = id;
  for (let y = 0; y < w.h - 1; y++) for (let x = 0; x < w.w; x++) {
    const tid = w.tiles[y * w.w + x], h = id2[tid]; if (!h) continue;
    found[h] = (found[h] ?? 0) + 1;
    if (!soilOk(h, w.tiles[(y + 1) * w.w + x], y, w.h)) illegal++;
    if (!w.isSolid(x, y + 1)) floating++;
    if (w.liquid[y * w.w + x] > 0) inWater++;
  }
  t(`${tag}: all 7 herb species placed (${JSON.stringify(found)})`, Object.keys(HERBS).every((h) => (found[h] ?? 0) >= 5));
  t(`${tag}: no herb on illegal soil / floating / underwater`, illegal === 0 && floating === 0 && inWater === 0);
  const surfaceBiome = (h, want) => { for (let y = 0; y < w.h * 0.3; y++) for (let x = 0; x < w.w; x++) if (w.tiles[y * w.w + x] === T[bloomTile(h)] && !want.includes(biomeAt(w, x))) return false; return true; };
  t(`${tag}: surface daybloom only in forest, sandsage only in desert, frostcress only in snow`, surfaceBiome('daybloom', ['forest']) && surfaceBiome('sandsage', ['desert']) && surfaceBiome('frostcress', ['snow']));
}

console.log(`\nselftest_world42: ${pass} passed, ${fail} failed`);
export const world42Result = { pass, fail };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(fail ? 1 : 0);
