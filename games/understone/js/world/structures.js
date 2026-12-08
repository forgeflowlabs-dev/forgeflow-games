// v4.2 World: ORIGINAL structures + natural herbs. (Own design - not a copy of any other game's dungeon.)
//
// THE CAIRN VAULT  (world.structures.vault = { x, y, w, h, entranceX, entranceY, arena:{x,y,w,h}, ... } - all TILE coords)
//   A sealed brick reliquary 76 x 60 tiles, buried ~0.34 of the world depth under the graveyard ring (one per world).
//   - SHELL: vaultBrick (Gold-class pick, 55%) - iron/silver cannot tunnel in from the side. Backing wall: vaultWall (monsters may spawn).
//   - ENTRANCE: the "pilgrim shaft", a 3-wide vertical shaft from the surface (two cairn towers + lanterns mark it) down to a
//     vaultGate seal (Iron pick breaks it). Solid zig-zag stone-brick ledges every 4 rows (drop through the 1-wide gap, <= 3 tiles per step; jump-ladder back up).
//   - Rooms: Gate Hall -> stair hole -> Trap Gallery (spike beds + stepping platforms + a cache) -> descending ramp-shaft (platforms)
//     -> the ARENA (51 x 27 interior, sigil stone at the centre, ledges, torches) -> a door to the Warden's cache (2 chests).
//     Side wing: Reliquary A + B off the Gate Hall (chests, pots).  Boss: the Cairnwarden (guardians.js) is summoned inside `arena`.
//
// HERBS (worldgen places RIPE blooms; js/world/herbnature.js regrows them; js/items/herbs.js owns the data + tile registration):
//   daybloom (grass, forest)  duskthistle (corrupt grass + rare forest grass)  sandsage (desert sand)  frostcress (snow surface + ice caves)
//   emberpetal (graveyard ash + underworld ash)  glowroot (cave stone/mud, below 28% depth)  mushroom (cave floor, below 20% depth)
import { T, W_, TILES } from './world.js';
import { HERBS, bloomTile, soilOk } from '../items/herbs.js';

export const VAULT = { W: 76, H: 60, DEPTH: 0.34, SHAFT_X: 11, LEDGE_EVERY: 4 };

// Loot as DATA (ids validated against ITEMS in selftest_world). [id, count]
export const VAULT_LOOT = {
  reliquaryA: [['goldBar', 5], ['lesserHealingPotion', 4], ['torch', 20], ['ironskinPotion', 2], ['bandOfRegen', 1]],
  reliquaryB: [['magicMirror', 1], ['goldBar', 4], ['bomb', 6], ['glowrootSeed', 3], ['feralRing', 1]],
  gallery:    [['obsidianShield', 1], ['silverBar', 8], ['lesserHealingPotion', 3], ['daybloomSeed', 4]],
  cacheA:     [['lifeCrystal', 1], ['demonite', 10], ['goldBar', 8], ['cloudInABottle', 1]],
  cacheB:     [['amuletOfMight', 1], ['hermesBoots', 1], ['lesserHealingPotion', 5], ['ironskinPotion', 3]],
};

export function placeVault(world, rand, { forestBand, bw }) {
  const { w, h } = world;
  const { W, H } = VAULT;
  const mid = (w / 2) | 0;
  const side = rand() < 0.5 ? -1 : 1;
  // centred under the graveyard ring (mid +/- 1.5 bands), clear of the ocean margin, ~2 columns of jitter so it is not a fixed offset
  let cx = mid + side * Math.round(1.5 * bw) + ((rand() * 30 - 15) | 0);
  cx = Math.max(world.biomes.oceanW + 60 + W / 2, Math.min(w - world.biomes.oceanW - 60 - W / 2, cx));
  const vx = (cx - W / 2) | 0;
  const vy = Math.round(h * VAULT.DEPTH);
  const set = (x, y, id) => { if (world.inBounds(x, y)) world.tiles[y * w + x] = id; };
  const wall = (x, y, id) => { if (world.inBounds(x, y)) world.walls[y * w + x] = id; };
  const R = (rx, ry) => [vx + rx, vy + ry];
  // 1. solid shell + backing wall everywhere in the box
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { set(vx + x, vy + y, T.vaultBrick); wall(vx + x, vy + y, W_.vaultWall); }
  const carve = (rx, ry, cw, ch) => { for (let y = ry; y < ry + ch; y++) for (let x = rx; x < rx + cw; x++) set(vx + x, vy + y, T.air); };
  const put = (rx, ry, id) => set(vx + rx, vy + ry, id);
  const fill = (rx, ry, cw, ch, id) => { for (let y = ry; y < ry + ch; y++) for (let x = rx; x < rx + cw; x++) put(x, y, id); };

  // 2. rooms
  carve(3, 2, 20, 10);          // gate hall      x3..22  y2..11
  carve(26, 2, 22, 10);         // reliquary A    x26..47
  carve(52, 2, 21, 10);         // reliquary B    x52..72
  carve(23, 8, 3, 4);           // door gate hall <-> A
  carve(48, 8, 4, 4);           // door A <-> B
  carve(3, 14, 70, 11);         // trap gallery   x3..72 y14..24
  carve(4, 12, 4, 2);           // stair hole gate hall -> gallery
  carve(66, 25, 5, 32);         // descent shaft  x66..70 y25..56
  carve(12, 30, 51, 27);        // ARENA          x12..62 y30..56
  carve(63, 54, 3, 3);          // arena doorway (3 tall: the doors below fill it exactly)
  carve(3, 48, 8, 9);           // Warden's cache x3..10 y48..56
  carve(11, 54, 1, 3);          // cache doorway
  // 3. the seal + pilgrim shaft
  const gx = VAULT.SHAFT_X;
  fill(gx, 0, 3, 2, T.vaultGate);
  let top = h; for (let y = 0; y < vy; y++) { if (world.isSolid(vx + gx + 1, y)) { top = y; break; } }
  const shaftTop = Math.min(top, vy - 2);
  for (let y = shaftTop; y < vy; y++) for (let x = vx + gx; x < vx + gx + 3; x++) { set(x, y, T.air); wall(x, y, W_.none); }
  // Pilgrim stair: SOLID stone-brick ledges every LEDGE_EVERY rows, each 2 of the 3 columns wide, alternating sides (zig-zag).
  // A player walks to the 1-wide gap (the hitbox is 14 px) and drops one short step; holding Down never free-falls (solid, not one-way);
  // the same ledges are a jump-ladder back UP (spacing 4 < the ~5-tile jump). Torches on every other ledge light the way.
  let li = 0;
  for (let y = vy - 3; y > shaftTop + 2; y -= VAULT.LEDGE_EVERY, li++) {
    const left = li % 2 === 0, c0 = left ? gx : gx + 1;
    for (let x = c0; x < c0 + 2; x++) set(vx + x, y, T.stoneBrick);
    if (li % 2 === 0) set(vx + (left ? gx : gx + 2), y - 1, T.torch);
  }
  // cairn towers + lanterns above the shaft mouth (the marker you can see from the surface). Built UP from the ground at each tower column.
  const groundAt = (x) => { let y = 0; while (y < h && !world.isSolid(x, y)) y++; return y; };
  for (const [tx0, tw] of [[vx + gx - 4, 2], [vx + gx + 5, 2]]) {
    const g0 = Math.min(groundAt(tx0), groundAt(tx0 + 1));
    for (let k = 1; k <= 7; k++) for (let x = tx0; x < tx0 + tw; x++) { if (k > 5 && x > tx0) continue; set(x, g0 - k, T.stoneBrick); }
    set(tx0, g0 - 8, T.lantern);
    for (let x = tx0; x < tx0 + tw; x++) for (let y = g0; y < groundAt(x); y++) set(x, y, T.dirt);   // no hover: tower base sits on ground
  }

  // 4. furniture, traps, loot
  const chests = [];
  const chest = (rx, ry, key) => { put(rx, ry, T.chest); chests.push({ tx: vx + rx, ty: vy + ry, key }); };
  for (const rx of [6, 12, 18]) put(rx, 2, T.lantern);                      // gate hall
  put(5, 11, T.pot); put(19, 11, T.pot);
  for (const rx of [30, 38, 44]) put(rx, 2, T.lantern);                     // reliquary A
  put(31, 11, T.pot); put(36, 11, T.pot); chest(45, 11, 'reliquaryA');
  for (const rx of [56, 64]) put(rx, 2, T.lantern);                         // reliquary B
  fill(57, 11, 4, 1, T.vaultSpikes); put(69, 11, T.torch); chest(70, 11, 'reliquaryB');   // chest guarded by a spike bed
  for (const [a, bw2] of [[14, 6], [30, 8], [47, 4], [58, 5]]) {            // gallery: spike beds with stepping platforms above
    fill(a, 24, bw2, 1, T.vaultSpikes);
    fill(a + 1, 20, Math.max(2, bw2 - 2), 1, T.platform);
  }
  for (const rx of [8, 24, 40, 56]) put(rx, 14, T.lantern);
  put(70, 22, T.torch); chest(71, 24, 'gallery');                           // gallery cache at the east end
  for (const ry of [33, 41, 49]) fill(66, ry, 5, 1, T.platform);            // descent shaft landings
  put(64, 54, T.door); put(64, 55, T.door); put(64, 56, T.door);
  // arena: sigil stone, ledges, torches
  put(37, 56, T.sigilStone);
  fill(16, 48, 9, 1, T.platform); fill(50, 48, 9, 1, T.platform); fill(29, 40, 15, 1, T.platform); fill(14, 36, 6, 1, T.platform); fill(55, 36, 6, 1, T.platform);
  for (const rx of [13, 24, 50, 61]) put(rx, 56, T.torch);
  for (const rx of [20, 37, 54]) put(rx, 31, T.lantern);
  // cache: door, chests
  put(11, 54, T.door); put(11, 55, T.door); put(11, 56, T.door);
  chest(5, 56, 'cacheA'); chest(8, 56, 'cacheB'); put(6, 49, T.lantern);

  // 5. chest contents NOW (world.chests exists before generation in main.js) + recorded for tests / re-seeding
  world.vaultLoot = chests.map((c) => ({ tx: c.tx, ty: c.ty, items: VAULT_LOOT[c.key] }));
  if (world.chests) for (const c of world.vaultLoot) { const slots = world.chests.ensure(c.tx, c.ty); c.items.forEach(([id, n], k) => { slots[k] = { id, count: n }; }); }

  const rect = { x: vx, y: vy, w: W, h: H };
  world.structureRects.push({ kind: 'vault', ...rect });
  world.structures.vault = {
    ...rect,
    entranceX: vx + gx + 1, entranceY: vy - 1,          // tile just above the seal, centre of the shaft
    seal: { x: vx + gx, y: vy, w: 3, h: 2 },
    shaft: { x: vx + gx, w: 3, topY: shaftTop },
    arena: { x: vx + 12, y: vy + 30, w: 51, h: 27 },
    sigil: { x: vx + 37, y: vy + 56 },
    chests: chests.map((c) => ({ tx: c.tx, ty: c.ty })),
    spawnInside: { x: vx + 8, y: vy + 11 },               // standing tile in the gate hall (tests / fast-forward helpers)
  };
  world.vaultShaftCols = { x0: vx + gx, x1: vx + gx + 2, top: shaftTop };
  return world.structures.vault;
}

// ---------------------------------------------------------------------------------------------------------------------------
// herbs: ripe blooms on valid soil. `quota` per species scales with world width. Everything placed is `soilOk` per the Content data.
export function placeHerbs(world, rand, { forestBand, sky = true } = {}) {
  const { w, h } = world;
  const bt = (id) => T[bloomTile(id)];
  if (bt('daybloom') == null) return {};
  const counts = {};
  const inVault = (x, y) => (world.structureRects ?? []).some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  const freeAbove = (x, y) => world.tiles[(y - 1) * w + x] === T.air && world.liquid[(y - 1) * w + x] === 0;
  const near = new Map();   // key species -> placed x list for spacing
  const place = (id, x, y) => {      // y = cell the plant occupies
    if (!world.inBounds(x, y) || world.tiles[y * w + x] !== T.air || world.liquid[y * w + x] !== 0) return false;
    if (world.walls[y * w + x] === W_.woodWall || inVault(x, y)) return false;
    const below = world.tiles[(y + 1) * w + x];
    if (!soilOk(id, below, y, h)) return false;
    const list = near.get(id) ?? []; near.set(id, list);
    for (const [px, py] of list) if (Math.abs(px - x) < 6 && Math.abs(py - y) < 6) return false;
    // never beside a sapling / on a platform stack: keep plants off tiles that are not plain floor
    list.push([x, y]);
    world.tiles[y * w + x] = bt(id);
    counts[id] = (counts[id] ?? 0) + 1;
    return true;
  };
  const surfaceCells = (xa, xb) => { const out = []; for (let x = xa; x < xb; x++) { let y = 0; while (y < h && !world.isSolid(x, y)) y++; if (y > 0 && y < h * 0.3) out.push([x, y - 1]); } return out; };
  const b = world.biomes;
  const inSeg = (x, segs) => segs.some((s) => x >= s[0] && x < s[1]);
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // --- surface herbs, chosen by what the surface tile under them actually is (biome rules fall out of the soil lists)
  const all = shuffle(surfaceCells(b.oceanW + 12, w - b.oceanW - 12));
  const quota = { daybloom: Math.round(w / 38), duskthistleSurf: Math.round(w / 90), sandsage: Math.round(w / 50), frostcress: Math.round(w / 55), emberpetalSurf: Math.round(w / 90) };
  const used = { daybloom: 0, duskthistleSurf: 0, sandsage: 0, frostcress: 0, emberpetalSurf: 0 };
  for (const [x, y] of all) {
    const floor = TILES[world.tiles[(y + 1) * w + x]].name;
    if (floor === 'grass' && used.daybloom < quota.daybloom && inSeg(x, b.forest) && place('daybloom', x, y)) used.daybloom++;
    else if (floor === 'corruptGrass' && place('duskthistle', x, y)) used.duskthistleSurf++;
    else if (floor === 'grass' && used.duskthistleSurf < quota.duskthistleSurf && rand() < 0.15 && place('duskthistle', x, y)) used.duskthistleSurf++;
    else if (floor === 'sand' && inSeg(x, b.desert) && used.sandsage < quota.sandsage && place('sandsage', x, y)) used.sandsage++;
    else if (floor === 'snow' && used.frostcress < quota.frostcress && place('frostcress', x, y)) used.frostcress++;
    else if (floor === 'ash' && used.emberpetalSurf < quota.emberpetalSurf && place('emberpetal', x, y)) used.emberpetalSurf++;
  }
  // --- underground: scan cave floors (air over solid), species by soil + depth
  const caveQuota = { glowroot: Math.round(w / 55), mushroom: Math.round(w / 30), frostcress: Math.round(w / 140), emberpetal: Math.round(w / 100) };
  const got = { glowroot: 0, mushroom: 0, frostcress: 0, emberpetal: 0 };
  for (let tries = 0; tries < w * 14; tries++) {
    const x = (6 + rand() * (w - 12)) | 0, y = (h * 0.2 + rand() * (h * 0.78)) | 0;
    if (world.tiles[y * w + x] !== T.air || world.liquid[y * w + x] !== 0) continue;
    const floor = TILES[world.tiles[(y + 1) * w + x]].name;
    const deep = y / h;
    if (floor === 'ash' && deep > LAYER_HELL - 0.01 && got.emberpetal < caveQuota.emberpetal && place('emberpetal', x, y)) got.emberpetal++;
    else if ((floor === 'ice' || floor === 'snow') && deep > 0.25 && got.frostcress < caveQuota.frostcress && place('frostcress', x, y)) got.frostcress++;
    else if (floor === 'mud' || floor === 'stone' || floor === 'dirt') {
      if (deep > 0.28 && got.glowroot < caveQuota.glowroot && rand() < 0.4 && place('glowroot', x, y)) got.glowroot++;
      else if (deep > 0.2 && got.mushroom < caveQuota.mushroom && place('mushroom', x, y)) got.mushroom++;
    }
    if (got.glowroot >= caveQuota.glowroot && got.mushroom >= caveQuota.mushroom && got.emberpetal >= caveQuota.emberpetal && got.frostcress >= caveQuota.frostcress) break;
  }
  return counts;
}
const LAYER_HELL = 0.88;
