// Herb / alchemy plants (v4.2 Content). PURE DATA + tile registration; the growth tick lives in entities/events.js.
//
// Two tiles per herb:  <id>Sprout  (planted seed, grows)  and  <id>Bloom  (ripe, harvest for the herb + seeds).
// A sprout only ripens while (a) the soil under it is valid for that herb, (b) the world clock is inside the herb's bloom
// window ('day' | 'night' | 'any'), and (c) the depth rule is met. Wrong soil / wrong time = it just waits (nothing is lost).
//
// WORLD-LANE CONTRACT: worldgen may place `T[<id>Bloom]` (ripe herb) on valid soil; the names are exported in HERB_TILE_NAMES.
// The plant tiles are appended to the tile registry HERE (world.js is not this lane). Tile ids are persisted in saves, so
// they must stay appended after every world.js tile: import order guarantees it (this module imports world.js first).
// If the world lane later moves these into world.js, ensureTile() finds the existing names and does nothing.

import { TILES, T } from '../world/world.js';

// Soil = tile NAMES a herb may stand on. bloom: when the ripe flower opens. minDepth: fraction of world height (0..1).
// grow = per-5-second chance a legal sprout ripens (so the mean ripening time is ~5s/grow) - [T] tuning.
export const HERBS = {
  daybloom:    { name: 'Daybloom',    bloom: 'day',   soil: ['grass', 'dirt'],                 grow: 0.10, color: '#f2c94c', stem: '#4caf50', seed: 'daybloomSeed',    value: 200 },
  duskthistle: { name: 'Duskthistle', bloom: 'night', soil: ['grass', 'dirt', 'corruptGrass'], grow: 0.10, color: '#8a6ad8', stem: '#3e6a58', seed: 'duskthistleSeed', value: 250 },
  sandsage:    { name: 'Sandsage',    bloom: 'day',   soil: ['sand'],                          grow: 0.10, color: '#e8a850', stem: '#9aa860', seed: 'sandsageSeed',    value: 250 },
  frostcress:  { name: 'Frostcress',  bloom: 'any',   soil: ['snow', 'ice'],                   grow: 0.07, color: '#9fe0f0', stem: '#6aa8b8', seed: 'frostcressSeed',  value: 250 },
  emberpetal:  { name: 'Emberpetal',  bloom: 'night', soil: ['ash'],                           grow: 0.10, color: '#ff7a3a', stem: '#8a3a2a', seed: 'emberpetalSeed',  value: 400 },
  glowroot:    { name: 'Glowroot',    bloom: 'any',   soil: ['stone', 'dirt', 'mud', 'clay'],  grow: 0.07, color: '#7affc8', stem: '#2a8a6a', seed: 'glowrootSeed',    value: 300, minDepth: 0.28 },
  mushroom:    { name: 'Mushroom',    bloom: 'any',   soil: ['stone', 'mud', 'dirt'],          grow: 0.08, color: '#d8c0a0', stem: '#a89070', seed: 'sporeSeed',       value: 100, minDepth: 0.2 },
};

export const sproutTile = (id) => id + 'Sprout';
export const bloomTile = (id) => id + 'Bloom';
export const HERB_TILE_NAMES = Object.keys(HERBS).flatMap((id) => [sproutTile(id), bloomTile(id)]);
export const ALCHEMY_TABLE_TILE = 'alchemyTable';

// replicates world.js tile() (that helper is module-private); same defaults
function ensureTile(name, props = {}) {
  if (name in T) return T[name];
  const id = TILES.length;
  T[name] = id;
  TILES.push({
    id, name,
    solid: props.solid ?? false,
    platform: false,
    mult: props.mult ?? 100,                 // plants snap on one swing
    pick: props.pick ?? 0,
    grassTo: null,
    axe: false, hammer: false,
    drops: 'drops' in props ? props.drops : name,
    lightEmit: props.lightEmit ?? null,
    lightBlock: props.lightBlock ?? false,
    color: props.color ?? '#f0f',
    merge: props.merge ?? 'soil',
    falls: false,
    touchDamage: 0,
    station: props.station ?? null,
    frameStyle: props.frameStyle ?? 'cross',
  });
  return id;
}

for (const [id, h] of Object.entries(HERBS)) {
  ensureTile(sproutTile(id), { drops: h.seed, color: h.stem });
  const glow = id === 'glowroot' ? [0.25, 0.9, 0.65] : id === 'emberpetal' ? [0.8, 0.35, 0.1] : null;
  ensureTile(bloomTile(id), { drops: id, color: h.color, lightEmit: glow });
}
ensureTile(ALCHEMY_TABLE_TILE, { mult: 1.5, color: '#6a4a8a', station: 'alchemy', drops: 'alchemyTable' });
// v4.2 comet ore (entities/events.js lands it from the sky): needs a gold-class pick (50%), does NOT burn (original twist: it hums)
ensureTile('starmetalOre', { solid: true, mult: 1, pick: 50, color: '#7ad0ff', lightEmit: [0.25, 0.55, 0.9], lightBlock: true, merge: 'rock', frameStyle: 'blob' });

// ---- helpers shared by events.js + tests ------------------------------------------------------------------------
export function herbOfTile(tileId) {
  const n = TILES[tileId]?.name;
  if (!n) return null;
  for (const id of Object.keys(HERBS)) {
    if (n === sproutTile(id)) return { id, stage: 'sprout' };
    if (n === bloomTile(id)) return { id, stage: 'bloom' };
  }
  return null;
}

// may this herb stand on the tile id `soilId` at world row `ty` (of `worldH` rows)?
export function soilOk(herbId, soilId, ty, worldH) {
  const h = HERBS[herbId];
  if (!h || soilId == null) return false;
  if (!h.soil.includes(TILES[soilId]?.name)) return false;
  if (h.minDepth && ty / worldH < h.minDepth) return false;
  return true;
}

// is the bloom window open at this tick? (isDay is injected so this stays import-light)
export function bloomOpen(herbId, isDayNow) {
  const w = HERBS[herbId]?.bloom;
  return w === 'any' || (w === 'day' && isDayNow) || (w === 'night' && !isDayNow);
}

// extra harvest roll for a ripe plant: yields herb x(1..3) via the tile's own drop (1) + this bonus, and seeds
export function harvestBonus(herbId, rnd) {
  const h = HERBS[herbId];
  const extraHerb = rnd() < 0.5 ? 1 : 0;                       // tile drop already gave 1  -> 1-2 herbs
  const seeds = 1 + (rnd() < 0.5 ? 1 : 0);                     // 1-2 seeds so a patch always replants itself
  return { herb: extraHerb, seed: h.seed, seeds };
}

// 16x16 sprite painter shared with the renderer (assets.furniture[name]); ctx is a 2d context of a 16x16 canvas
export function paintHerb(c, herbId, ripe) {
  const h = HERBS[herbId];
  const px = (x, y, w, hh, col) => { c.fillStyle = col; c.fillRect(x, y, w, hh); };
  if (!ripe) {                          // sprout: two leaves + a hint of the flower colour
    px(7, 9, 2, 7, h.stem); px(4, 8, 3, 2, h.stem); px(9, 7, 3, 2, h.stem); px(7, 6, 2, 2, h.color);
    return;
  }
  if (herbId === 'mushroom') {          // cap
    px(7, 9, 2, 7, '#e8dcc8'); px(3, 6, 10, 4, h.color); px(2, 8, 12, 2, '#b89870'); px(5, 6, 2, 2, '#fff'); px(9, 7, 2, 2, '#fff');
    return;
  }
  px(7, 6, 2, 10, h.stem); px(4, 11, 3, 2, h.stem); px(9, 9, 3, 2, h.stem);
  px(5, 2, 6, 5, h.color); px(7, 1, 2, 7, h.color); px(7, 3, 2, 2, '#fff8d8');
  if (herbId === 'glowroot' || herbId === 'emberpetal') { px(6, 3, 4, 3, h.color); c.globalAlpha = 0.3; px(3, 0, 10, 8, h.color); c.globalAlpha = 1; }
}
export function paintAlchemyTable(c) {
  const px = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  px(1, 8, 14, 3, '#7a5a9a'); px(1, 8, 14, 1, '#a88ac8'); px(2, 11, 2, 5, '#4a3466'); px(12, 11, 2, 5, '#4a3466');
  px(3, 4, 3, 4, '#9fe0f0'); px(4, 3, 1, 1, '#ddd'); px(8, 5, 3, 3, '#e86d8a'); px(9, 4, 1, 1, '#ddd'); px(12, 6, 2, 2, '#7affc8');
}
export function paintStarmetal() { /* solid tile: rendered by the blob drawer from its colour */ }
