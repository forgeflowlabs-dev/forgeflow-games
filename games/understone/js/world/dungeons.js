// v4.3 Dungeons: ORIGINAL underground discovery structures, found while digging and cave-hopping. (Own designs - none is a copy of another game's dungeon.)
//
//   camp          Abandoned Camp      small decoy nook: bedroll, campfire, crates, a chest (sometimes rigged with a falling-rock plate)
//   mine          Collapsed Mine      timber shaft + drifts, rails + minecarts, an ore stash, a cave-in plate, two chests, spike pit
//   fossil        Fossil Bed          excavation site: bone ribs, scaffolding, gem veins, a satchel chest
//   crypt         Buried Crypt        brick galleries, dart-trap gallery, spike beds, burial cells, a rock-fall plate, two chests
//   nest          Spider Nest         web-choked cavern, egg sacs, spiders, a webbed chest
//   grove         Glow Grove          open mushroom cavern: glow lighting, herbs, a hidden chest, peaceful
//   geode         Crystal Geode       sealed crystal hollow: glow light, gem ore in the shell, a chest (rarely a life crystal)
//   temple        Sunken Temple       lamp-lit hall with a flood trap (plate -> water spouts), a lake of piranhas, a dry chest island
//   puzzle        Rune Vault          three trap-guarded plates open a rune gate onto two accessory chests (Gold pick forces the gate)
//   forge         Ancient Forge       deep hall with a lava-moat dais: hellforge + anvil + furnace, lava drips, a rare chest
//
// PLACEMENT (placeDungeons, called from worldgen after the Cairn Vault and before hydrology): per-kind depth band + weight + quota scaled with world
// width, rectangles never overlap each other / the vault / other structures (margin), a guaranteed shallow find near spawn, a 'first find' 60-120
// tiles below the surface. Every structure is sealed in solid ground (you dig in; never a natural fall-through), every brick is breakable with
// a plain pickaxe (no softlock; only the rune gate needs a Gold pick as a fallback), spike pits are shallow, falls are <= 10 tiles.
// Registry: world.structures.dungeons = [{ id, kind, name, x,y,w,h, entry:{x,y}, chests, plates, spawns, links ..., found }]  (saved additively)
import { T, TILES, W_ } from './world.js';
import './dungeontiles.js';
import { bloomTile } from '../items/herbs.js';

// ------------------------------------------------------------------------------------------------------------------------------------
// kinds: size, depth band, weight, quota per 3400 tiles of width, hint text + hint particle colour
// depth: [mode, a, b]  'surf' = tiles below the local surface;  'frac' = fraction of world height (top row of the structure)
export const KINDS = {
  camp:   { name: 'Abandoned Camp',  w: 26, h: 13, depth: ['surf', 48, 120],   weight: 4, quota: 4,   wall: 'mineWall',  tier: 'shallow', color: '#ffb35a', hint: 'You smell old woodsmoke drifting up through the rock.' },
  mine:   { name: 'Collapsed Mine',  w: 48, h: 38, depth: ['surf', 56, 120],   weight: 3, quota: 3,   wall: 'mineWall',  tier: 'shallow', color: '#d8c8a0', hint: 'A faint scrape of pickaxes echoes from below.' },
  fossil: { name: 'Fossil Bed',      w: 46, h: 20, depth: ['surf', 60, 130],   weight: 2, quota: 2,   wall: 'fossilWall',tier: 'shallow', color: '#efe6c8', hint: 'The stone here is full of pale bone.' },
  crypt:  { name: 'Buried Crypt',    w: 62, h: 32, depth: ['frac', 0.36, 0.55],weight: 3, quota: 3,   wall: 'cryptWall', tier: 'mid',     color: '#b8c8ff', hint: 'A cold draught and a distant, patient rattling.' },
  nest:   { name: 'Spider Nest',     w: 42, h: 28, depth: ['frac', 0.36, 0.6], weight: 2, quota: 2,   wall: 'nestWall',  tier: 'mid',     color: '#f0f0f0', hint: 'White threads float up out of the ground.' },
  grove:  { name: 'Glow Grove',      w: 46, h: 24, depth: ['frac', 0.38, 0.62],weight: 2, quota: 2,   wall: 'groveWall', tier: 'mid',     color: '#58e0ff', hint: 'A soft blue light pulses somewhere below.' },
  geode:  { name: 'Crystal Geode',   w: 30, h: 22, depth: ['frac', 0.4, 0.7],  weight: 2, quota: 2,   wall: 'geodeWall', tier: 'mid',     color: '#c8a8ff', hint: 'The rock chimes faintly. Something hollow glitters beneath.' },
  temple: { name: 'Sunken Temple',   w: 62, h: 40, depth: ['frac', 0.42, 0.66],weight: 1.5, quota: 1.5, wall: 'templeWall',tier: 'mid',   color: '#58e8c8', hint: 'You hear water, deep inside the stone.' },
  puzzle: { name: 'Rune Vault',      w: 50, h: 30, depth: ['frac', 0.44, 0.7], weight: 1.2, quota: 1.5, wall: 'cryptWall', tier: 'mid',    color: '#7ad0c8', hint: 'Pale runes flicker in the rock, a rhythm like a lock.' },
  forge:  { name: 'Ancient Forge',   w: 56, h: 34, depth: ['frac', 0.56, 0.76],weight: 1.5, quota: 1.5, wall: 'forgeWall', tier: 'deep',  color: '#ff8a3a', hint: 'The ground radiates a dull heat. Embers drift up.' },
};
export const KIND_ORDER = Object.keys(KINDS);

// ------------------------------------------------------------------------------------------------------------------------------------
// LOOT as DATA (ids validated against ITEMS in selftest_dungeons). rollLoot(kind, tier, rand) -> [[id,count]...]
// depth tiers: shallow (<0.42 of world height), mid (<0.62), deep.
export const LOOT_POOLS = {
  shallow: {
    potions: [['lesserHealingPotion', 4, 1, 3], ['ironskinPotion', 2, 1, 2], ['swiftnessPotion', 2, 1, 2], ['nightsightPotion', 2, 1, 2], ['featherfallPotion', 1, 1, 1]],
    ores:    [['copperBar', 4, 3, 8], ['ironBar', 4, 3, 6], ['silverBar', 2, 2, 5], ['bomb', 2, 2, 5], ['torch', 3, 8, 16]],
    gear:    [['ironBow', 2], ['ironSword', 2], ['ironHelmet', 2], ['ironChainmail', 2], ['ironGreaves', 2], ['silverSword', 1], ['copperHammer', 2], ['leatherBoots', 1]],
    acc:     [['shackle', 3], ['luckyHorseshoe', 2], ['hermesBoots', 1]],
  },
  mid: {
    potions: [['healingPotion', 3, 1, 2], ['lesserHealingPotion', 3, 2, 4], ['regenerationPotion', 2, 1, 2], ['ironskinPotion', 2, 2, 3], ['hawkeyePotion', 1, 1, 2], ['seekerPotion', 1, 1, 2], ['gillbreathPotion', 1, 1, 2]],
    ores:    [['silverBar', 4, 4, 8], ['goldBar', 4, 3, 7], ['bomb', 2, 3, 6], ['dynamite', 1, 1, 2], ['ruby', 1, 1, 3]],
    gear:    [['goldBow', 2], ['silverSword', 2], ['goldSword', 1], ['goldHelmet', 2], ['goldChainmail', 2], ['goldGreaves', 2], ['silverHelmet', 2], ['goldBoots', 1], ['volcano', 1]],
    acc:     [['bandOfRegen', 3], ['feralRing', 2], ['cloudInABottle', 3], ['hermesBoots', 3], ['magicMirror', 2], ['obsidianShield', 1]],
  },
  deep: {
    potions: [['healingPotion', 4, 2, 4], ['regenerationPotion', 2, 2, 3], ['ironskinPotion', 2, 2, 3], ['cinderskinPotion', 2, 1, 2], ['lodesightPotion', 1, 1, 2], ['prospectorPotion', 1, 1, 2]],
    ores:    [['goldBar', 4, 5, 10], ['demoniteBar', 2, 3, 6], ['hellstoneBar', 1, 2, 4], ['dynamite', 1, 2, 4], ['diamond', 1, 1, 2]],
    gear:    [['demonBow', 2], ['vilethorn', 1], ['flowerOfFire', 1], ['darkLance', 1], ['goldHelmet', 1], ['shadowHelmet', 1], ['shadowScalemail', 1], ['shadowGreaves', 1]],
    acc:     [['amuletOfMight', 2], ['obsidianShield', 3], ['cloudInABottle', 3], ['hermesBoots', 2], ['bandOfRegen', 2], ['magicMirror', 2], ['feralRing', 2]],
  },
};
// theme extras: guaranteed items per kind (before the random picks). [id, min, max]
export const LOOT_THEME = {
  camp:   { fixed: [['torch', 6, 12], ['woodenArrow', 15, 30], ['campfire', 1, 1]], picks: { potions: 1, ores: 1, gear: 0, acc: 0.12 } },
  mine:   { fixed: [['bomb', 3, 6], ['torch', 10, 20], ['ironBar', 4, 8]], picks: { potions: 1, ores: 2, gear: 1, acc: 0.18 } },
  fossil: { fixed: [['ruby', 1, 3], ['clay', 8, 14]], picks: { potions: 1, ores: 1, gear: 0, acc: 0.15 } },
  crypt:  { fixed: [['lesserHealingPotion', 2, 4], ['goldBar', 2, 5]], picks: { potions: 1, ores: 1, gear: 1, acc: 0.45 } },
  nest:   { fixed: [['silk', 4, 8], ['cobweb', 8, 16]], picks: { potions: 1, ores: 1, gear: 1, acc: 0.35 } },
  grove:  { fixed: [['sporeSeed', 3, 6], ['glowrootSeed', 2, 4], ['mushroom', 4, 8]], picks: { potions: 2, ores: 0, gear: 0, acc: 0.3 } },
  geode:  { fixed: [['ruby', 2, 4], ['diamond', 1, 2]], picks: { potions: 1, ores: 1, gear: 0, acc: 0.3 } },
  temple: { fixed: [['gillbreathPotion', 1, 2], ['goldBar', 3, 6]], picks: { potions: 2, ores: 1, gear: 1, acc: 0.8 } },
  puzzle: { fixed: [['healingPotion', 2, 3]], picks: { potions: 1, ores: 1, gear: 1, acc: 1.5 } },
  forge:  { fixed: [['cinderskinPotion', 1, 2], ['hellstoneBar', 3, 6]], picks: { potions: 1, ores: 1, gear: 2, acc: 1.0 } },
};
export const LOOT_IDS = new Set();
for (const t of Object.values(LOOT_POOLS)) for (const k of Object.keys(t)) for (const e of t[k]) LOOT_IDS.add(e[0]);
for (const t of Object.values(LOOT_THEME)) for (const f of t.fixed) if (f[2] > 0) LOOT_IDS.add(f[0]);

export function rollLoot(kind, tier, rand, bonus = 0) {
  const pools = LOOT_POOLS[tier], th = LOOT_THEME[kind], out = [];
  const add = (id, n) => { const e = out.find((o) => o[0] === id); if (e) e[1] += n; else out.push([id, n]); };
  const range = (a, b) => a + ((rand() * (b - a + 1)) | 0);
  for (const [id, a, b] of th.fixed) if (b > 0) add(id, range(a, b));
  const wpick = (list) => { let r = rand() * list.reduce((s, e) => s + e[1], 0); for (const e of list) { r -= e[1]; if (r <= 0) return e; } return list[0]; };
  for (const [cat, n] of Object.entries(th.picks)) {
    let count = Math.floor(n) + (rand() < n - Math.floor(n) ? 1 : 0);
    if (cat === 'acc' || cat === 'gear') count += bonus > 0 && cat === 'acc' ? 1 : 0;
    for (let k = 0; k < count; k++) {
      if (cat === 'gear' || cat === 'acc') { const e = wpick(pools[cat].map((x) => [x[0], x[1] ?? 1])); if (!out.some((o) => o[0] === e[0])) add(e[0], 1); }
      else { const list = pools[cat]; const e = wpick(list.map((x) => [x, x[1]])); const x = e[0]; add(x[0], range(x[2], x[3])); }
    }
  }
  return out.filter((o) => o[1] > 0);
}

// ------------------------------------------------------------------------------------------------------------------------------------
// Box: a local coordinate frame over the world arrays + the registry record under construction
class Box {
  constructor(world, rand, rec, wallName) {
    this.world = world; this.rand = rand; this.rec = rec;
    this.x = rec.x; this.y = rec.y; this.w = rec.w; this.h = rec.h;
    this.carved = new Uint8Array(rec.w * rec.h);
    this.wallId = W_[wallName];
    this.brick = T.stone;
  }
  in(lx, ly) { return lx >= 0 && ly >= 0 && lx < this.w && ly < this.h; }
  set(lx, ly, id) { if (this.in(lx, ly)) this.world.tiles[(this.y + ly) * this.world.w + this.x + lx] = id; }
  get(lx, ly) { return this.in(lx, ly) ? this.world.tiles[(this.y + ly) * this.world.w + this.x + lx] : T.stone; }
  wall(lx, ly, id) { if (this.in(lx, ly)) this.world.walls[(this.y + ly) * this.world.w + this.x + lx] = id; }
  fill(lx, ly, w, h, id) { for (let y = ly; y < ly + h; y++) for (let x = lx; x < lx + w; x++) this.set(x, y, id); }
  // rooms [[x,y,w,h],...]: a brick ring is laid wherever nothing has been carved, then the interiors are cleared and walled
  rooms(list, brick = this.brick, wallId = this.wallId) {
    for (const [rx, ry, rw, rh] of list) {
      for (let y = ry - 1; y <= ry + rh; y++) for (let x = rx - 1; x <= rx + rw; x++) {
        if (!this.in(x, y) || this.carved[y * this.w + x]) continue;
        const inner = x >= rx && x < rx + rw && y >= ry && y < ry + rh;
        if (!inner) { this.set(x, y, brick); this.wall(x, y, wallId); }
      }
    }
    for (const [rx, ry, rw, rh] of list) {
      for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) {
        if (!this.in(x, y)) continue;
        this.set(x, y, T.air); this.wall(x, y, wallId); this.carved[y * this.w + x] = 1;
      }
    }
    this.rec.rooms.push(...list);
  }
  // organic cavity: noise-edged ellipse (+ optional lobes); returns the mask list. A 1-thick stone seal is laid around it where the neighbour is air.
  blob(cx, cy, rx, ry, rough, wallId = this.wallId) {
    const cells = [];
    for (let y = Math.floor(cy - ry - 2); y <= Math.ceil(cy + ry + 2); y++) for (let x = Math.floor(cx - rx - 2); x <= Math.ceil(cx + rx + 2); x++) {
      if (!this.in(x, y)) continue;
      const nx = (x - cx) / rx, ny = (y - cy) / ry;
      const n = (Math.sin(x * 1.7 + this.rec.id) + Math.cos(y * 2.3 - x * 0.6) + Math.sin(y * 0.9 + x * 0.35)) / 3;
      if (nx * nx + ny * ny + n * rough < 1) cells.push([x, y]);
    }
    for (const [x, y] of cells) { this.set(x, y, T.air); this.wall(x, y, wallId); this.carved[y * this.w + x] = 1; }
    return cells;
  }
  seal(cells, id = this.brick) {   // stone ring around a blob wherever the neighbour is open
    for (const [x, y] of cells) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!this.in(nx, ny) || this.carved[ny * this.w + nx]) continue;
      if (this.get(nx, ny) === T.air || !TILES[this.get(nx, ny)].solid) { this.set(nx, ny, id); this.wall(nx, ny, this.wallId); }
    }
  }
  // a standing spot has an air cell with a solid floor below
  standOk(lx, ly) { return TILES[this.get(lx, ly)].solid === false && !TILES[this.get(lx, ly + 1)].platform && TILES[this.get(lx, ly + 1)].solid; }
  chest(lx, ly, key) { this.set(lx, ly, T.chest); this.rec.chests.push({ lx, ly, key: key ?? this.rec.kind }); }
  spawn(type, lx, ly) { this.rec.spawns.push({ type, lx, ly }); }
  plate(lx, ly, kind, targets = [], extra = {}) { this.set(lx, ly, kind === 'switch' ? T.switchPlate : T.pressurePlate); this.rec.plates.push({ lx, ly, kind, targets, ...extra }); }
  platform(lx, ly, w) { for (let x = lx; x < lx + w; x++) this.set(x, ly, T.platform); }
  torch(lx, ly) { this.set(lx, ly, T.torch); }
  lantern(lx, ly) { this.set(lx, ly, T.lantern); }
  entry(lx, ly) { this.rec.entryL = { lx, ly }; }
  dry(lx, ly, w, h) { this.rec.dryRects.push({ lx, ly, w, h }); }
}

// ------------------------------------------------------------------------------------------------------------------------------------
// BUILDERS (local coordinates, y down). rooms() takes interior rectangles; rows below an interior's last row are the floor ring.
const BUILD = {
  camp(B, rand) {
    B.brick = T.stone;
    B.rooms([[3, 3, 20, 6], [6, 1, 12, 2], [20, 1, 3, 2]]);       // nook: floor row 9 (interior rows 3..8), dome rows 1..2
    B.fill(1, 9, 24, 3, T.stone);
    for (const x of [4, 5]) B.set(x, 8, T.pot);
    B.set(10, 8, T.campfire); B.set(7, 8, T.bed); B.set(14, 8, T.tent); B.set(3, 8, T.bonePile);
    B.torch(8, 5); B.torch(18, 5);
    const rigged = rand() < 0.5;
    B.chest(21, 8, 'camp');
    if (rigged) { B.plate(17, 8, 'trap', [[20, 2], [21, 2]]); for (const x of [20, 21]) B.set(x, 2, T.looseRock); B.set(15, 7, T.bonePile); }
    else B.set(17, 8, T.pot);
    B.spawn('skeleton', 12, 8); if (rand() < 0.6) B.spawn('caveBat', 14, 5);
    B.entry(12, 3);
  },
  mine(B, rand) {
    B.brick = T.stone;
    // shaft x21..23 rows 1..33, drifts L1 (3..20, 9..13), R1 (24..43, 17..21), L2 (3..20, 25..29), R2 (24..43, 29..32)
    B.rooms([[21, 1, 3, 32], [4, 9, 17, 5], [24, 17, 20, 5], [4, 25, 17, 5], [24, 28, 20, 5]]);
    for (const y of [6, 12, 18, 24, 30]) B.platform(y % 12 === 6 ? 22 : 21, y, 2);          // landings every 6 rows: no fall > 6 tiles
    // timber + rails + carts (drifts' floors are rows 14 / 22 / 30 / 33)
    const drift = (x0, x1, floorY) => {
      for (let x = x0; x <= x1; x++) B.set(x, floorY - 1, T.rail);
      for (let x = x0 + 3; x < x1; x += 7) for (let y = floorY - 5; y < floorY - 1; y++) B.set(x, y, T.mineBeam);
    };
    drift(4, 20, 14); drift(24, 43, 22); drift(4, 20, 30); drift(24, 43, 33);
    B.set(6, 13, T.minecart); B.set(38, 21, T.minecart); B.set(18, 29, T.minecart);
    for (const [x, y] of [[10, 10], [16, 10], [30, 18], [38, 18], [8, 26], [14, 26], [34, 29]]) B.torch(x, y);
    // ore stash in the dead end of the first drift (a Terraria-style pocket, but a stash: ore tiles plus a pot)
    const ore = [T.copperOre, T.ironOre, T.silverOre];
    for (let y = 10; y <= 13; y++) for (let x = 1; x <= 3; x++) B.set(x, y, ore[(x + y + (rand() * 2 | 0)) % 3]);
    B.set(4, 13, T.pot); B.set(5, 13, T.pot);
    // the cave-in: stone + loose rock choke the second drift; the plate before it drops more rock from the roof (telegraphed)
    for (let y = 18; y <= 21; y++) for (let x = 32; x <= 34; x++) B.set(x, y, T.looseRock);      // rubble (dig through it; it never falls: only the plate's ceiling rocks do)
    B.set(33, 17, T.looseRock); B.set(32, 17, T.looseRock);
    B.plate(27, 21, 'trap', [[28, 16], [29, 16], [30, 16]]); for (const x of [28, 29, 30]) B.set(x, 16, T.looseRock);
    B.set(26, 20, T.cobweb); B.set(36, 19, T.cobweb);
    B.chest(41, 21, 'mine');
    // spike pit in the third drift: 4 wide, 1 deep, a ledge over it
    B.fill(9, 29, 4, 1, T.rustSpikes); B.platform(8, 27, 6);
    for (const x of [15, 16]) B.set(x, 26, T.cobweb);
    B.chest(41, 32, 'mineDeep'); B.set(26, 32, T.bonePile);
    B.spawn('caveBat', 10, 11); B.spawn('spider', 30, 21); B.spawn('spider', 14, 29); B.spawn('caveBat', 36, 31);
    B.entry(22, 2);
  },
  fossil(B, rand) {
    B.brick = T.stone;
    B.rooms([[3, 4, 40, 11]]);                         // interior rows 4..14, floor row 15
    for (const x of [13, 17, 21, 25, 29]) { const hgt = 2 + ((x * 7) % 2); for (let y = 15 - hgt; y < 15; y++) B.set(x, y, T.fossilBone); B.set(x + 1, 15 - hgt, T.fossilBone); }
    for (const x of [13, 21, 29]) for (let y = 4; y < 4 + 2; y++) B.set(x + 2, y, T.fossilBone);        // hanging ribs
    B.platform(6, 12, 7); B.platform(33, 12, 7); B.platform(19, 10, 8);                                 // scaffolding
    B.set(37, 14, T.fossilSkull); B.set(8, 14, T.bonePile); B.set(24, 14, T.bonePile);
    B.set(5, 14, T.pot); B.set(40, 14, T.pot);
    for (const [x, y] of [[3, 7], [2, 11], [43, 8], [44, 12], [20, 16], [27, 16]]) B.set(x, y, rand() < 0.5 ? T.rubyOre : T.diamondOre);
    B.torch(7, 7); B.torch(36, 7); B.lantern(23, 5);
    B.chest(41, 14, 'fossil');
    B.spawn('caveBat', 20, 9); B.spawn('giantWorm', 30, 14);
    B.entry(8, 5);
  },
  crypt(B, rand) {
    B.brick = T.cryptBrick;
    // E: entry hall rows 3..9; S: stair shaft x4..6 rows 10..16; G: gallery rows 17..22; cells below (rows 25..29) with doorways x..+1 rows 23..24
    B.rooms([[3, 3, 22, 7], [4, 10, 3, 7], [3, 17, 56, 6], [9, 25, 13, 5], [26, 25, 13, 5], [43, 25, 13, 5], [14, 23, 2, 2], [31, 23, 2, 2], [48, 23, 2, 2]]);
    B.platform(5, 13, 2);
    // hall furniture
    B.set(8, 9, T.sarcophagus); B.set(17, 9, T.sarcophagus); B.set(12, 9, T.bonePile); B.torch(5, 6); B.torch(22, 6); B.lantern(13, 3);
    // gallery: spike bed A (jumpable, 2 wide: a 3-wide bed left only a ~1.5-tick takeoff window in live play) with torches; the far dart-trap gauntlet; plate + rock fall before the last cell
    B.fill(19, 22, 2, 1, T.rustSpikes); B.platform(16, 20, 8);   // bed A + a ledge 2 tiles above it: the fair way across (live play: a running jump clears a whole spike tile with only ~0.2 tiles to spare)
    for (const x of [8, 28, 40]) B.lantern(x, 17);
    B.set(59, 21, T.dartTrapL);                                                         // east ring wall of the gallery, row 21 (mid-body height for a standing player): fires west along the gallery
    B.set(35, 22, T.rustSpikes); B.set(36, 22, T.rustSpikes); B.platform(33, 20, 7);   // bed B + its ledge
    B.plate(45, 22, 'trap', [[47, 16], [48, 16], [49, 16]]); for (const x of [47, 48, 49]) B.set(x, 16, T.looseRock);
    // cells
    for (const [cx0, cx1] of [[9, 21], [26, 38], [43, 55]]) { B.set(cx0 + 2, 29, T.sarcophagus); B.set(cx1 - 2, 29, T.sarcophagus); B.torch(cx0 + 6, 27); }
    B.chest(20, 29, 'cryptMinor');
    B.set(29, 29, T.rustSpikes); B.chest(36, 29, 'cryptBeyond');                   // chest behind a spike bed: jump it
    B.set(46, 29, T.bonePile);
    B.chest(53, 29, 'crypt');
    B.spawn('skeleton', 14, 21); B.spawn('skeleton', 32, 21); B.spawn('skeletonArcher', 52, 21); B.spawn('skeleton', 14, 8); B.spawn('ghost', 48, 27);
    B.entry(11, 4);
  },
  nest(B, rand) {
    const cells = B.blob(21, 14, 17, 9, 0.5);
    for (const l of [[10, 17, 7, 6], [32, 12, 7, 6], [21, 5, 9, 4]]) cells.push(...B.blob(l[0], l[1], l[2], l[3], 0.4));
    B.seal(cells);
    const set = new Set(cells.map(([x, y]) => y * B.w + x));
    const air = (x, y) => set.has(y * B.w + x);
    for (const [x, y] of cells) { if (rand() < 0.25) B.set(x, y, T.cobweb); }
    for (const [x, y] of cells) {
      if (!air(x, y) || B.get(x, y) === T.cobweb) continue;
      if (!air(x, y + 1) && rand() < 0.12) B.set(x, y, T.eggSac);
      else if (!air(x, y + 1) && rand() < 0.03) B.set(x, y, T.bonePile);
    }
    // the cache: a webbed chest at the lowest column near the centre
    let cx = 21, cy = 14; while (air(cx, cy + 1)) cy++;
    B.set(cx, cy, T.chest); B.rec.chests.push({ lx: cx, ly: cy, key: 'nest' });
    for (const dx of [-2, -1, 1, 2]) { if (air(cx + dx, cy)) B.set(cx + dx, cy, T.cobweb); if (air(cx + dx, cy - 1)) B.set(cx + dx, cy - 1, T.cobweb); }
    for (const dx of [-3, 3, 7, -8]) { let y = 12; while (air(cx + dx, y + 1) && y < 24) y++; if (air(cx + dx, y)) B.spawn('spider', cx + dx, y); }
    B.spawn('giantBat', 18, 9);
    for (const [lx, ly] of [[21, 6], [12, 18], [34, 13]]) if (air(lx, ly) && B.get(lx, ly) !== T.chest) B.set(lx, ly, T.eggSac);
    // entry: top of the upper lobe
    let ey = 0; while (!air(21, ey) && ey < B.h) ey++;
    B.entry(21, ey);
  },
  grove(B, rand) {
    const cells = B.blob(23, 12, 19, 8, 0.45);
    cells.push(...B.blob(10, 14, 8, 5, 0.3), ...B.blob(36, 13, 8, 5, 0.3));
    B.seal(cells);
    const set = new Set(cells.map(([x, y]) => y * B.w + x));
    const air = (x, y) => set.has(y * B.w + x);
    for (const [x, y] of cells) { if (!air(x, y + 1)) { B.set(x, y + 1, T.mud); } }          // mud floor under every floor cell
    const bloom = (id) => T[bloomTile(id)];
    const floors = cells.filter(([x, y]) => air(x, y) && !air(x, y + 1)).sort((a, b) => a[0] - b[0]);
    let last = -9;
    for (const [x, y] of floors) {
      if (x - last < 3) continue;
      const r = rand();
      if (r < 0.34) { const hgt = 2 + ((rand() * 4) | 0); let ok = true; for (let k = 0; k <= hgt; k++) if (!air(x, y - k)) ok = false; if (!ok) continue; for (let k = 0; k < hgt; k++) B.set(x, y - k, T.shroomStem); B.set(x, y - hgt, T.glowShroom); last = x; }
      else if (r < 0.52) { B.set(x, y, T.glowShroom); last = x; }
      else if (r < 0.62 && bloom('mushroom') != null) { B.set(x, y, bloom('mushroom')); last = x; }
      else if (r < 0.7 && bloom('glowroot') != null) { B.set(x, y, bloom('glowroot')); last = x; }
    }
    // the hidden chest: under the biggest cap, near the east lobe floor
    const east = floors.filter(([x]) => x > 30).sort((a, b) => b[1] - a[1])[0] ?? floors[floors.length - 1];
    B.chest(east[0] + 0, east[1], 'grove'); B.set(east[0] - 1, east[1] - 1, T.glowShroom); B.set(east[0] - 1, east[1], T.shroomStem);
    // safety pass: a bloom must stand on mud (the chest/cap decor above can replace the floor under one)
    for (let y = 0; y < B.h - 1; y++) for (let x = 0; x < B.w; x++) { const v = B.get(x, y); if ((v === bloom('mushroom') || v === bloom('glowroot')) && v != null && B.get(x, y + 1) !== T.mud) B.set(x, y, T.air); }
    B.spawn('blueSlime', 12, 12); B.spawn('caveBat', 24, 9); B.spawn('blueSlime', 36, 12); B.spawn('caveBat', 18, 8);
    let ey = 0; while (!air(23, ey) && ey < B.h) ey++;
    B.entry(23, ey);
  },
  geode(B, rand) {
    // outer shell ellipse (14,11) -> geodeShell, inner hollow (9,6.5) -> air
    const cx = 15, cy = 11;
    for (let y = 0; y < B.h; y++) for (let x = 0; x < B.w; x++) {
      const nx = (x - cx) / 14, ny = (y - cy) / 10.5, d = nx * nx + ny * ny;
      const n = Math.sin(x * 1.3 + B.rec.id) * 0.06 + Math.cos(y * 1.1) * 0.05;
      if (d + n < 1) { B.set(x, y, T.geodeShell); B.wall(x, y, B.wallId); }
    }
    const cells = [];
    for (let y = 0; y < B.h; y++) for (let x = 0; x < B.w; x++) {
      const nx = (x - cx) / 9.2, ny = (y - cy) / 6.4, d = nx * nx + ny * ny + (Math.sin(x * 2.1 + y) * 0.07);
      if (d < 1) { B.set(x, y, T.air); B.wall(x, y, B.wallId); cells.push([x, y]); B.carved[y * B.w + x] = 1; }
    }
    const set = new Set(cells.map(([x, y]) => y * B.w + x));
    const air = (x, y) => set.has(y * B.w + x);
    for (const [x, y] of cells) {
      if (!air(x, y + 1) && rand() < 0.55) B.set(x, y, T.crystalCluster);
      else if (!air(x, y - 1) && rand() < 0.4) B.set(x, y, T.crystalCluster);
      else if (!air(x - 1, y) && rand() < 0.15) B.set(x, y, T.crystalCluster);
    }
    for (let i = 0; i < 5; i++) { const x = 8 + ((rand() * 14) | 0); const y = 8 + ((rand() * 8) | 0); if (air(x, y)) { B.set(x, y, T.crystalBlue); if (air(x, y + 1)) B.set(x, y + 1, T.crystalBlue); } }
    for (let i = 0; i < 8; i++) { const a = rand() * Math.PI * 2; const x = Math.round(cx + Math.cos(a) * 11.5), y = Math.round(cy + Math.sin(a) * 8.5); if (B.get(x, y) === T.geodeShell) B.set(x, y, rand() < 0.5 ? T.rubyOre : T.diamondOre); }
    // floor cell for the chest
    let fx = 15, fy = 11; while (air(fx, fy + 1)) fy++;
    B.chest(fx, fy, 'geode');
    if (rand() < 0.4) { let lx = fx + 4, ly = fy; while (air(lx, ly + 1) && ly < B.h - 1) ly++; if (air(lx, ly) && B.get(lx, ly) === T.air) B.set(lx, ly, T.lifeCrystal); }
    if (rand() < 0.4) B.spawn('graniteElemental', fx - 4, fy);
    let ey = 0; while (!air(15, ey) && ey < B.h) ey++;
    B.entry(15, ey);
  },
  temple(B, rand) {
    B.brick = T.templeBrick;
    // A: hall rows 3..10 (floor ring row 11); C: flood pit under A's east end rows 12..18, reached by a 3-wide hole; S: shaft x13..15 down to
    // B: the lake hall rows 20..31 (floor ring row 32).  The lake is poured at rest to row 24 (rows 24..31 water, 4 rows of air above).
    B.rooms([[3, 3, 32, 8], [13, 11, 3, 9], [22, 12, 12, 7], [22, 11, 3, 1], [3, 20, 56, 12]]);
    B.dry(2, 2, 34, 10);   // A (hall)
    B.dry(21, 11, 14, 9);  // C (flood pit): dry until the plate is pressed
    for (const x of [6, 12, 18, 24, 30]) B.set(x, 5, T.templeLamp);
    B.set(7, 10, T.sarcophagus); B.set(31, 10, T.bonePile); B.chest(34, 10, 'templeHall');
    // the flood pit: plate before the chest; two spouts in the ceiling (solid, visible) pour a limited volume (36 cells of an 84-cell pit: about 3 rows deep, the ledges at rows 15 and 13 stay dry, so the player can always climb out)
    B.set(27, 11, T.waterSpout); B.set(31, 11, T.waterSpout);
    B.plate(29, 18, 'flood', [[27, 12], [31, 12]], { volume: 18 });
    B.chest(32, 18, 'temple'); B.set(23, 18, T.bonePile); B.set(33, 18, T.templeLamp); B.set(22, 15, T.templeLamp);
    B.platform(24, 15, 3); B.platform(22, 13, 2);   // two dry steps: floor (feet 19) -> ledge (feet 15, rise 4) -> step (feet 13) -> hall floor via the hole (feet 11)
    // the lake: stepping platforms just above the waterline, a dry dais with the main chest, dart traps over the surface
    B.platform(9, 23, 4); B.platform(22, 23, 5); B.platform(35, 23, 4);
    B.fill(48, 24, 11, 8, T.templeBrick); B.fill(48, 23, 11, 1, T.templeBrick);
    B.set(2, 21, T.dartTrapR); B.set(59, 21, T.dartTrapL);
    for (const x of [10, 25, 40, 53]) B.set(x, 30, T.templeLamp);
    B.chest(52, 22, 'templeDais'); B.set(55, 22, T.templeLamp); B.set(50, 22, T.bonePile);
    B.rec.water = { seed: [30, 28], level: 24, box: [3, 20, 58, 32] };
    B.rec.waterSpawns = ['piranha', 'piranha', 'piranha'];
    B.spawn('ghost', 20, 6); B.spawn('skeleton', 28, 10);
    B.entry(8, 5);
  },
  puzzle(B, rand) {
    B.brick = T.cryptBrick;
    // P1/P2/P3 plate chambers (rows 3..10); shafts to the corridor L (rows 14..19); gate x39..40; treasure T
    B.rooms([[3, 3, 11, 8], [17, 3, 11, 8], [31, 3, 11, 8], [8, 11, 3, 3], [22, 11, 3, 3], [36, 11, 3, 3], [3, 14, 36, 6], [41, 14, 7, 6]]);
    for (const x of [8, 22, 36]) { B.platform(x, 12, 3); B.platform(x + 0, 16, 2); }
    // gate (2 wide x 5 tall) between L and the treasure room
    B.fill(39, 15, 2, 5, T.puzzleGate);
    // slabs above the gate readout
    for (let i = 0; i < 3; i++) B.set(33 + i * 2, 15, T.runeSlab);
    // chamber hazards + plates
    B.set(12, 10, T.rustSpikes); B.plate(13, 10, 'switch', [], { slab: [33, 15], gate: [[39, 15, 2, 5]] });                 // P1: spike bed before the plate
    B.set(28, 9, T.dartTrapL); B.plate(18, 10, 'switch', [], { slab: [35, 15], gate: [[39, 15, 2, 5]] });                             // P2: dart gauntlet
    B.plate(40, 10, 'switch', [], { slab: [37, 15], gate: [[39, 15, 2, 5]] });                                                        // P3: rock fall behind you
    for (const x of [39, 40, 41]) B.set(x, 2, T.looseRock);
    B.rec.plates[2].rocks = [[39, 2], [40, 2], [41, 2]];
    for (const [x, y] of [[6, 6], [24, 6], [38, 6], [6, 16], [30, 16], [44, 16]]) B.torch(x, y);
    B.chest(44, 19, 'puzzle'); B.chest(46, 19, 'puzzle2'); B.lantern(45, 14);
    B.spawn('skeleton', 12, 18); B.spawn('ghost', 26, 15); B.spawn('skeletonArcher', 32, 18);
    B.entry(5, 4);
  },
  forge(B, rand) {
    B.brick = T.forgeBrick;
    // U: upper hall rows 3..10; D: shaft x6..8 rows 11..18; F: forge hall rows 19..30 (x3..52).  Everything stands on row 27: ledges (rows 28..30,
    // x3..13 / x43..52) and the island (x24..32).  Lava troughs fill rows 29..30 between them; one-way bridges at row 28 cross them.
    B.rooms([[3, 3, 50, 8], [6, 11, 3, 8], [3, 19, 50, 12]]);
    B.dry(2, 2, 52, 10);
    B.dry(2, 18, 52, 10);
    B.fill(3, 28, 11, 3, T.forgeBrick); B.fill(43, 28, 10, 3, T.forgeBrick); B.fill(24, 28, 9, 3, T.forgeBrick);
    B.platform(14, 28, 10); B.platform(33, 28, 10);
    B.set(28, 27, T.hellforge); B.set(26, 27, T.anvil); B.set(30, 27, T.furnace);
    B.chest(24, 27, 'forge'); B.chest(48, 27, 'forgeSide');
    for (const x of [17, 21, 36, 40]) B.set(x, 18, T.lavaSpout);                         // ceiling spouts: telegraphed drips onto the bridges
    for (const x of [8, 20, 34, 46]) B.set(x, 22, T.forgeGlow);
    for (const x of [6, 15, 25, 38, 48]) B.torch(x, 6);
    B.set(5, 27, T.bonePile);
    B.rec.lava = { seeds: [[18, 30], [38, 30]], level: 29, box: [14, 28, 42, 31] };
    B.spawn('lavaSlime', 10, 27); B.spawn('fireImp', 22, 22); B.spawn('graniteElemental', 46, 27); B.spawn('fireImp', 38, 22);
    B.entry(8, 5);
  },
};

// ------------------------------------------------------------------------------------------------------------------------------------
// PLACEMENT
function biomeAtX(world, x) {
  const b = world.biomes; if (!b) return 'forest';
  const inR = (rs) => rs.some(([a, c]) => x >= a && x < c);
  if (x < b.oceanW + 8 || x >= world.w - b.oceanW - 8) return 'ocean';
  if (inR(b.desert)) return 'desert';
  if (inR(b.snow)) return 'snow';
  if (inR(b.graveyard)) return 'graveyard';
  return 'forest';
}

export function placeDungeons(world, rand, ctx) {
  const { w, h } = world;
  const list = (world.structures.dungeons = []);
  world.dungeonLoot = [];
  const oceanW = world.biomes.oceanW, mid = (w / 2) | 0;
  const vault = world.structures.vault;
  const margin = 12;
  const rects = () => [...(world.structureRects ?? []), ...list.map((d) => ({ x: d.x, y: d.y, w: d.w, h: d.h }))];
  const overlaps = (x, y, bw, bh) => rects().some((r) => x < r.x + r.w + margin && x + bw > r.x - margin && y < r.y + r.h + margin && y + bh > r.y - margin);
  const vaultCol = (x, bw) => vault && x + bw > vault.x - 24 && x < vault.x + vault.w + 24;           // never stack above / below the vault or its pilgrim shaft
  const scale = Math.max(0.35, w / 3400);
  const counts = {};
  let seq = 0;

  const tryPlace = (kind, opts = {}) => {
    const K = KINDS[kind];
    for (let attempt = 0; attempt < (opts.attempts ?? 90); attempt++) {
      let x = opts.xRange ? (opts.xRange[0] + rand() * (opts.xRange[1] - opts.xRange[0])) | 0 : (oceanW + 70 + rand() * (w - 2 * oceanW - 140 - K.w)) | 0;
      if (x < oceanW + 50 || x + K.w > w - oceanW - 50) continue;
      if (vaultCol(x, K.w)) continue;
      // same-kind spacing: variety across the world
      if (list.some((d) => d.kind === kind && Math.abs(d.x - x) < (opts.sameGap ?? 180))) continue;
      const cxm = x + (K.w >> 1);
      const s = world.surface[cxm];
      let y;
      if (K.depth[0] === 'surf') y = s + K.depth[1] + ((rand() * (K.depth[2] - K.depth[1])) | 0);
      else y = ((K.depth[1] + rand() * (K.depth[2] - K.depth[1])) * h) | 0;
      if (opts.yRange) y = s + opts.yRange[0] + ((rand() * (opts.yRange[1] - opts.yRange[0])) | 0);
      // never above the crust (the safety pass owns the surface) and never into the underworld
      let topSurface = h; for (let xx = x; xx < x + K.w; xx++) topSurface = Math.min(topSurface, world.surface[xx]);
      let lowSurface = 0; for (let xx = x; xx < x + K.w; xx++) lowSurface = Math.max(lowSurface, world.surface[xx]);
      if (y < lowSurface + 36 || y + K.h > h * 0.8) continue;
      if (overlaps(x, y, K.w, K.h)) continue;
      // must be embedded in solid ground (not floating in a cavern): >= 62% solid before carving, no liquid
      let solid = 0, n = 0;
      for (let yy = y; yy < y + K.h; yy += 2) for (let xx = x; xx < x + K.w; xx += 2) { n++; if (world.isSolid(xx, yy)) solid++; }
      if (solid / n < 0.62) continue;
      // biome bias: crypt likes the graveyard ring, nest likes corruption, temple likes the desert / snow rings (soft, never forbidden)
      const b = biomeAtX(world, cxm);
      if (!opts.any) {
        if (kind === 'crypt' && b !== 'graveyard' && rand() < 0.5) continue;
        if (kind === 'temple' && b !== 'desert' && b !== 'snow' && rand() < 0.5) continue;
      }
      build(kind, x, y);
      return list[list.length - 1];
    }
    return null;
  };

  function build(kind, x, y) {
    const K = KINDS[kind];
    const id = ++seq;
    const rec = { id, kind, name: K.name, x, y, w: K.w, h: K.h, tier: null, rooms: [], chests: [], plates: [], spawns: [], dryRects: [], found: false, sensed: false };
    const frac = (y + K.h / 2) / h;
    rec.tier = frac < 0.42 ? 'shallow' : frac < 0.62 ? 'mid' : 'deep';
    const B = new Box(world, rand, rec, K.wall);
    BUILD[kind](B, rand);
    // water / lava (poured at rest by the shared hydrostatic fill)
    if (rec.water) {
      const ww = rec.water, bx = ww.box;
      const n = ctx.fillBasin(world, TILES, [[x + ww.seed[0], y + ww.seed[1]]], y + ww.level, 0, { cap: 4000, yMin: y, yMax: y + K.h, xMin: x + bx[0], xMax: x + bx[2], mark: ctx.mark });
      rec.waterCells = n;
      if (!n) { /* a failed pour leaves a dry lake: still valid */ }
    }
    if (rec.lava) {
      const L = rec.lava; let n = 0;
      for (const [sx, sy] of L.seeds) n += ctx.fillBasin(world, TILES, [[x + sx, y + sy]], y + L.level, 1, { cap: 1500, yMin: y, yMax: y + K.h, xMin: x + L.box[0], xMax: x + L.box[2], mark: ctx.mark });
      rec.lavaCells = n;
    }
    // chests
    rec.chestsAbs = rec.chests.map((c) => ({ tx: x + c.lx, ty: y + c.ly, key: c.key }));
    for (const c of rec.chestsAbs) {
      const rich = ['crypt', 'temple', 'forge', 'puzzle', 'puzzle2', 'forgeSide', 'mineDeep', 'nest', 'grove', 'geode', 'cryptBeyond'].includes(c.key);
      const items = rollLoot(kind, rec.tier, rand, rich ? 1 : 0);
      c.items = items;
      world.dungeonLoot.push({ id, kind, tx: c.tx, ty: c.ty, items });
      if (world.chests) { const slots = world.chests.ensure(c.tx, c.ty); items.forEach(([iid, n], k) => { if (k < slots.length) slots[k] = { id: iid, count: n }; }); }
    }
    // absolute coordinates for everything else
    rec.platesAbs = rec.plates.map((p) => ({ ...p, x: x + p.lx, y: y + p.ly, targets: p.targets.map(([a, b]) => [x + a, y + b]), slab: p.slab ? [x + p.slab[0], y + p.slab[1]] : null,
      gate: p.gate ? p.gate.map(([a, b, c, d]) => [x + a, y + b, c, d]) : null, rocks: p.rocks ? p.rocks.map(([a, b]) => [x + a, y + b]) : null }));
    rec.spawnsAbs = rec.spawns.map((s) => ({ type: s.type, x: x + s.lx, y: y + s.ly }));
    if (rec.waterSpawns && rec.waterCells) {
      const cells = []; for (let yy = y + rec.water.level + 1; yy < y + K.h; yy++) for (let xx = x + 10; xx < x + K.w - 10; xx += 3) if (world.liquid[yy * w + xx] > 128) cells.push([xx, yy]);
      rec.waterSpawns.forEach((t, k) => { const c = cells[(k * 7 + 3) % Math.max(1, cells.length)]; if (c) rec.spawnsAbs.push({ type: t, x: c[0], y: c[1], water: true }); });
    }
    rec.entry = { x: x + (rec.entryL?.lx ?? (K.w >> 1)), y: y + (rec.entryL?.ly ?? 3) };
    rec.cx = x + (K.w >> 1); rec.cy = y + (K.h >> 1);
    rec.hint = { x: rec.cx, y: rec.cy, color: K.color, text: K.hint };
    // man-made dry rectangles: no liquid may ever be inside them (worldgen sweep + audit)
    const dry = rec.dryRects.length ? rec.dryRects.map((r) => ({ kind: 'dungeon', x: x + r.lx, y: y + r.ly, w: r.w, h: r.h })) : [{ kind: 'dungeon', x, y, w: K.w, h: K.h }];
    for (const r of dry) world.structureRects.push(r);
    // strip transient builder fields before the record is saved
    for (const k of ['chests', 'plates', 'spawns', 'entryL', 'dryRects', 'water', 'lava', 'waterSpawns']) delete rec[k];
    rec.chests = rec.chestsAbs.map((c) => ({ tx: c.tx, ty: c.ty, key: c.key })); delete rec.chestsAbs;
    rec.plates = rec.platesAbs; delete rec.platesAbs;
    rec.spawns = rec.spawnsAbs; delete rec.spawnsAbs;
    list.push(rec);
    counts[kind] = (counts[kind] ?? 0) + 1;
    return rec;
  }

  // 1) guaranteed finds a short walk from spawn, 60-120 tiles below the surface (the "dig down, find something" promise)
  const near = [['camp', -1], ['mine', 1], ['camp', 1], ['mine', -1]];
  for (const [kind, side] of near) {
    const lo = Math.max(oceanW + 80, mid + side * 190), hi = mid + side * 45;
    const a = Math.min(lo, hi), b = Math.max(lo, hi);
    tryPlace(kind, { xRange: [a, b - KINDS[kind].w], yRange: [58, 100], sameGap: 90, attempts: 160, any: true });
  }
  // 2) quota per kind (scaled with world width), weighted: every kind that has a quota gets at least one try
  const want = {};
  for (const k of KIND_ORDER) want[k] = Math.max(1, Math.round(KINDS[k].quota * scale * (w < 2600 ? 1.0 : 1)));
  for (const k of KIND_ORDER) {
    let have = counts[k] ?? 0;
    for (let guard = 0; have < want[k] && guard < want[k] * 6; guard++) if (tryPlace(k, { sameGap: Math.min(260, w / (want[k] + 1) * 0.7) })) have = counts[k] ?? 0;
  }
  // 3) a few extras (decoys), weighted by rarity
  const extra = Math.round(scale * 4);
  const total = KIND_ORDER.reduce((s, k) => s + KINDS[k].weight, 0);
  for (let i = 0; i < extra; i++) {
    let r = rand() * total, pick = KIND_ORDER[0];
    for (const k of KIND_ORDER) { r -= KINDS[k].weight; if (r <= 0) { pick = k; break; } }
    tryPlace(pick, { sameGap: 140, attempts: 40 });
  }
  world.dungeonCounts = counts;
  return list;
}

// every cell a dungeon claims (bounding rects + margin), used by later worldgen passes (cabins / altars / liquids) to stay clear
export function dungeonRects(world, m = 0) { return (world.structures?.dungeons ?? []).map((d) => ({ x: d.x - m, y: d.y - m, w: d.w + 2 * m, h: d.h + 2 * m })); }
