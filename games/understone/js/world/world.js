// World tile store — flat typed arrays, no per-tile objects.
// Coordinates: tx, ty in tiles; index = ty * W + tx. (0,0) is top-left.

import { WORLD_W, WORLD_H } from '../config.js';

// ---------------------------------------------------------------------------
// Tile registry. Order matters (IDs are persisted in saves — append only!).
// Mining model (research 03, source-verified): every block = 100 damage points;
// damage per swing = floor(pickPower × mult). mult: 2 soft, 1 default, 0.5 hard.
// pick = minimum pickaxe power % (0 damage below it).
// grassTo = tile id the block converts to when the grass coat is stripped
// (grass costs one full 100-damage cycle before the block underneath takes damage).
// ---------------------------------------------------------------------------
export const T = {}; // name → id
export const TILES = [];
function tile(name, props = {}) {
  const id = TILES.length;
  T[name] = id;
  TILES.push({
    id, name,
    solid: props.solid ?? true,
    platform: props.platform ?? false,   // one-way
    mult: props.mult ?? 1,               // pick damage multiplier
    pick: props.pick ?? 0,               // min pickaxe power %
    grassTo: props.grassTo ?? null,      // grass coat: strips to this tile first
    axe: props.axe ?? false,             // chopped, not mined
    hammer: props.hammer ?? false,       // hammered (background objects)
    drops: 'drops' in props ? props.drops : name, // item key granted on dig (explicit null = nothing)
    lightEmit: props.lightEmit ?? null,  // [r,g,b] 0-1 emission
    lightBlock: props.lightBlock ?? (props.solid ?? true), // attenuates light strongly
    color: props.color ?? '#f0f',        // placeholder/minimap swatch
    merge: props.merge ?? 'soil',        // autotile merge family
    falls: props.falls ?? false,         // sand-style falling tile
    touchDamage: props.touchDamage ?? 0, // hellstone/meteorite style
    touchKind: props.touchKind ?? 'burn',// 'burn' (fireproof / molten set immune) | 'spike' (nothing negates it)
    station: props.station ?? null,      // crafting station key
    frameStyle: props.frameStyle ?? 'blob', // blob | platform | cross | none
  });
  return id;
}

tile('air',        { solid: false, drops: null, lightBlock: false, color: 'transparent', frameStyle: 'none' });
tile('dirt',       { mult: 2, color: '#8a5a2b' });
tile('grass',      { mult: 2, grassTo: 'dirt', drops: 'dirt', color: '#4caf50' });
tile('stone',      { mult: 1, color: '#7d7d85', merge: 'rock' });
tile('wood',       { mult: 1, color: '#a97c50', merge: 'wood' });      // planks (placed)
tile('treeTrunk',  { solid: false, axe: true, drops: null, color: '#6b4a2a', frameStyle: 'cross' }); // drops handled by tree fell logic
tile('treeLeaves', { solid: false, drops: null, lightBlock: false, color: '#3e8948', frameStyle: 'cross' });
tile('sand',       { mult: 2, falls: true, color: '#d9c07a' });
tile('snow',       { mult: 2, color: '#e8f0f5' });
tile('ice',        { mult: 1, color: '#a8d5e8', merge: 'rock' });
tile('mud',        { mult: 2, color: '#5c4a3a' });
tile('jungleGrass',{ mult: 2, grassTo: 'mud', drops: 'mud', color: '#2e9e3e' });
tile('clay',       { mult: 2, color: '#b0673f' });
tile('ash',        { mult: 2, color: '#44404a' });
tile('hellstone',  { mult: 0.5, pick: 65, touchDamage: 20, lightEmit: [0.9, 0.4, 0.1], color: '#c33', merge: 'rock' });
tile('obsidian',   { mult: 0.5, pick: 55, color: '#241c3a', merge: 'rock' });
tile('copperOre',  { mult: 1, color: '#c87533', merge: 'rock' });
tile('ironOre',    { mult: 1, color: '#b5a642', merge: 'rock' });
tile('silverOre',  { mult: 1, color: '#c0c0c8', merge: 'rock' });
tile('goldOre',    { mult: 1, color: '#e6c34a', merge: 'rock' });
tile('demonite',   { mult: 1, pick: 55, color: '#7a4fd0', merge: 'rock' });
tile('torch',      { solid: false, mult: 100, lightEmit: [1.0, 0.95, 0.8], lightBlock: false, color: '#ffd27a', frameStyle: 'cross' });
tile('platform',   { solid: false, platform: true, mult: 2, color: '#9a7448', frameStyle: 'platform', merge: 'wood' });
tile('workbench',  { solid: false, platform: true, mult: 1.5, station: 'workbench', color: '#8f6b40', frameStyle: 'cross' });
tile('furnace',    { solid: false, mult: 1.5, station: 'furnace', lightEmit: [0.8, 0.5, 0.2], color: '#6e6e78', frameStyle: 'cross' });
tile('anvil',      { solid: false, mult: 1.5, station: 'anvil', color: '#5a5a64', frameStyle: 'cross' });
tile('bottle',     { solid: false, mult: 100, station: 'bottle', lightBlock: false, color: '#9fd0e8', frameStyle: 'cross' });
tile('chest',      { solid: false, mult: 1.5, drops: null, color: '#c9a25a', frameStyle: 'cross' });   // contents handled by chests.js
tile('door',       { solid: true, mult: 1.5, color: '#87643c', frameStyle: 'cross' });
tile('doorOpen',   { solid: false, mult: 1.5, drops: 'door', color: '#87643c', frameStyle: 'cross' });
tile('lifeCrystal',{ solid: false, mult: 1.5, lightEmit: [0.9, 0.2, 0.3], color: '#e83a5a', frameStyle: 'cross' });
tile('cobweb',     { solid: false, mult: 100, drops: 'cobweb', lightBlock: false, color: '#dedede', frameStyle: 'cross' });
tile('pot',        { solid: false, mult: 100, drops: null, color: '#a8825a', frameStyle: 'cross' }); // loot handled by onDig special-case
tile('spawnPoint', { solid: false, mult: 1.5, drops: null, color: '#e8e0c0', frameStyle: 'cross' }); // bed-lite
tile('demonAltar', { solid: false, mult: 0, drops: null, lightEmit: [0.35, 0.1, 0.4], color: '#8a3fa0', frameStyle: 'cross', station: 'altar' }); // unbreakable pre-HM
tile('rubyOre',    { mult: 1, drops: 'ruby', color: '#e03a4e', merge: 'rock' });
tile('diamondOre', { mult: 1, drops: 'diamond', color: '#bfe8f0', merge: 'rock' });
tile('hellforge',  { solid: false, mult: 1.5, station: 'hellforge', drops: 'hellforgeItem', lightEmit: [0.95, 0.45, 0.1], color: '#d2622a', frameStyle: 'cross' });
tile('sapling',    { solid: false, mult: 100, drops: 'acorn', lightBlock: false, color: '#5a8a3a', frameStyle: 'cross' });
tile('ebonstone',  { mult: 0.5, pick: 65, drops: 'stone', color: '#4a4258', merge: 'rock' });
tile('corruptGrass', { mult: 2, grassTo: 'dirt', drops: 'dirt', color: '#7a68a8' });
tile('chair',      { solid: false, mult: 1.5, color: '#96703f', frameStyle: 'cross' }); // housing comfort item
tile('table',      { solid: false, platform: true, mult: 1.5, color: '#8a6a42', frameStyle: 'cross' });
tile('campfire',   { solid: false, mult: 1.5, lightEmit: [1.0, 0.75, 0.4], lightBlock: false, color: '#e08a3a', frameStyle: 'cross' }); // regen aura
tile('lantern',    { solid: false, mult: 100, lightEmit: [0.95, 0.9, 0.7], lightBlock: false, color: '#e8d08a', frameStyle: 'cross' });
tile('candle',     { solid: false, mult: 100, lightEmit: [0.85, 0.75, 0.5], lightBlock: false, color: '#e8e0b0', frameStyle: 'cross' });
tile('sawmill',    { solid: false, mult: 1.5, station: 'sawmill', color: '#7a5c36', frameStyle: 'cross' });
tile('loom',       { solid: false, mult: 1.5, station: 'loom', color: '#a08a68', frameStyle: 'cross' });
tile('bed',        { solid: false, mult: 1.5, color: '#b04a5a', frameStyle: 'cross' }); // spawn set on interact
// solid, buildable "wall" tiles placed by the Wood/Dirt/Stone Wall items — these BLOCK movement
// (unlike the background wall layer, which worldgen still uses for house backing). Distinct
// plank/brick colours so they read as walls, not raw blocks. (appended — keeps tile IDs stable)
tile('plankWall',  { mult: 1, color: '#7c5632', merge: 'wood', drops: 'woodWall' });
tile('packedDirt', { mult: 2, color: '#6e4a28', drops: 'dirtWall' });
tile('stoneBrick', { mult: 1, color: '#61616a', merge: 'rock', drops: 'stoneWall' });
// --- v4.2 World: the Cairn Vault (original underground structure; see worldgen "vault") -----------------------------------
// vaultBrick: shell + pillars, needs a Gold-class pick (55%) - iron/silver cannot dig into a vault from the side.
// vaultGate : the intended way in (seal at the bottom of the pilgrim shaft) - an Iron pick (40%) breaks it.
// vaultSpikes: floor trap, non-solid, 40 dmg on touch that nothing negates. sigilStone: unbreakable floor rune in the arena centre.
tile('vaultBrick',  { mult: 0.5, pick: 55, drops: 'stone', color: '#4b4a63', merge: 'rock' });
tile('vaultGate',   { mult: 1, pick: 40, drops: null, color: '#a8884a', merge: 'rock' });
tile('vaultSpikes', { solid: false, mult: 100, drops: null, touchDamage: 40, touchKind: 'spike', lightBlock: false, color: '#c9ced8', frameStyle: 'cross' });
tile('sigilStone',  { solid: false, mult: 0, drops: null, lightEmit: [0.35, 0.85, 0.75], lightBlock: false, color: '#7adcc8', frameStyle: 'cross' });

// --- walls ---
export const W_ = {}; // name → wall id
export const WALLS = [];
function wall(name, props = {}) {
  const id = WALLS.length;
  W_[name] = id;
  WALLS.push({
    id, name,
    natural: props.natural ?? false,  // natural walls: enemies can spawn, not player-removable bonus
    drops: props.drops ?? (props.natural ? null : name),
    color: props.color ?? '#333',
  });
  return id;
}
wall('none',       { natural: true, color: 'transparent' });
wall('dirtNatural',{ natural: true, color: '#4a2f17' });
wall('stoneNatural',{ natural: true, color: '#3c3c42' });
wall('dirtWall',   { color: '#553a1e' });
wall('stoneWall',  { color: '#46464e' });
wall('woodWall',   { color: '#5e4326' });
wall('vaultWall',  { natural: true, color: '#2c2b3c' });   // v4.2: Cairn Vault backing (natural: monsters may spawn inside)
// v4.3 Dungeons: backing walls for the underground discovery structures (js/world/dungeons.js). All natural: themed monsters may spawn in them.
wall('cryptWall',  { natural: true, color: '#35303a' });
wall('mineWall',   { natural: true, color: '#3a2d22' });
wall('templeWall', { natural: true, color: '#1f3a3c' });
wall('forgeWall',  { natural: true, color: '#3a2424' });
wall('nestWall',   { natural: true, color: '#3b3b40' });
wall('geodeWall',  { natural: true, color: '#2e2442' });
wall('fossilWall', { natural: true, color: '#3b352a' });
wall('groveWall',  { natural: true, color: '#1d3140' });

// ---------------------------------------------------------------------------
// World state
// ---------------------------------------------------------------------------
// World-size presets (width only — every depth rule keys off WORLD_H = 600, so height stays fixed).
// `medium` is the shipped default (WORLD_W). A title-screen picker can pass these to `new World(w, h, seed)`;
// load() adopts whatever size the SAVE holds, so a save never depends on the preset in effect today.
export const WORLD_SIZES = {
  small:  { w: 2100, h: WORLD_H, label: 'Small' },
  medium: { w: WORLD_W, h: WORLD_H, label: 'Medium' },
  large:  { w: 5000, h: WORLD_H, label: 'Large' },
};

export class World {
  constructor(w = WORLD_W, h = WORLD_H, seed = (Math.random() * 2 ** 31) | 0) {
    this.w = w; this.h = h; this.seed = seed;
    this.tiles = new Uint16Array(w * h);       // tile ids (0 = air)
    this.walls = new Uint16Array(w * h);       // wall ids (0 = none)
    this.liquid = new Uint8Array(w * h);       // 0-255 amount
    this.liquidType = new Uint8Array(w * h);   // 0=water 1=lava
    this.spawnX = (w / 2) | 0;                 // tile coords, set by worldgen
    this.spawnY = 0;
    this.surface = new Int16Array(w);          // surface height per column (worldgen fills)
    this.dirty = new Set();                    // chunk keys needing re-render
    this.onTileChanged = [];                   // fn(tx,ty) subscribers (lighting, liquids, autotile)
    this.onResize = [];                        // fn(world) subscribers whose per-tile caches depend on w*h
  }

  // Re-dimension an EMPTY world in place (used by save.loadGame when a save was made at a different
  // size than the freshly-constructed default — e.g. pre-2026-07-06 saves are 2100 wide). Everything
  // that holds a per-column / per-tile array registers in `onResize` and rebuilds itself.
  resize(w, h) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.tiles = new Uint16Array(w * h);
    this.walls = new Uint16Array(w * h);
    this.liquid = new Uint8Array(w * h);
    this.liquidType = new Uint8Array(w * h);
    this.surface = new Int16Array(w);
    this.spawnX = (w / 2) | 0;
    this.dirty.clear();
    for (const fn of this.onResize) fn(this);
  }
  idx(tx, ty) { return ty * this.w + tx; }
  inBounds(tx, ty) { return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h; }

  tileAt(tx, ty) { return this.inBounds(tx, ty) ? this.tiles[ty * this.w + tx] : T.air; }
  wallAt(tx, ty) { return this.inBounds(tx, ty) ? this.walls[ty * this.w + tx] : 0; }
  infoAt(tx, ty) { return TILES[this.tileAt(tx, ty)]; }

  isSolid(tx, ty) {
    if (!this.inBounds(tx, ty)) return true;   // world border is solid
    return TILES[this.tiles[ty * this.w + tx]].solid;
  }
  isPlatform(tx, ty) {
    if (!this.inBounds(tx, ty)) return false;
    return TILES[this.tiles[ty * this.w + tx]].platform;
  }

  setTile(tx, ty, id, { silent = false } = {}) {
    if (!this.inBounds(tx, ty)) return;
    const i = ty * this.w + tx;
    if (this.tiles[i] === id) return;
    this.tiles[i] = id;
    if (!silent) this.notifyChanged(tx, ty);
  }
  setWall(tx, ty, id, { silent = false } = {}) {
    if (!this.inBounds(tx, ty)) return;
    this.walls[ty * this.w + tx] = id;
    if (!silent) this.notifyChanged(tx, ty);
  }

  notifyChanged(tx, ty) {
    // mark 3x3 of chunks around the tile dirty (autotile frames of neighbors change too)
    this.markDirty(tx, ty);
    for (const fn of this.onTileChanged) fn(tx, ty);
  }
  markDirty(tx, ty) {
    // Mark the chunk containing each of the 3x3 neighbor tiles (autotile frames of
    // adjacent tiles change too; Set dedupes when they share a chunk).
    const CH = 32;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = tx + dx, y = ty + dy;
      if (!this.inBounds(x, y)) continue;
      this.dirty.add(((y / CH) | 0) * 4096 + ((x / CH) | 0));
    }
  }
}
