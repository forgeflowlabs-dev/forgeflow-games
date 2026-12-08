// World + player persistence in localStorage.
// Tile/wall layers are RLE-compressed (worlds are mostly long runs) then base64'd.
// Typical compressed world ≈ 100-400 KB — well inside the localStorage budget.

import { TILES } from '../world/world.js';

const KEY = 'understone.save.v1';          // PUBLISHED key — never renamed; old saves must keep loading
const BAK_KEY = KEY + '.bak';             // additive: copy of an older/unreadable save (never read automatically)
const META_KEY = KEY + '.meta';           // additive: {bakAt} bookkeeping for the timed backup rotation
const BAK_EVERY_MS = 15 * 60 * 1000;      // keep a rollback copy no newer than this

// --- RLE: Uint16Array → Uint8Array stream [count u16][value u16]... ---------------
function rleEncode16(arr) {
  const out = [];
  let i = 0;
  while (i < arr.length) {
    const v = arr[i];
    let run = 1;
    while (i + run < arr.length && arr[i + run] === v && run < 0xffff) run++;
    out.push(run & 0xff, run >> 8, v & 0xff, v >> 8);
    i += run;
  }
  return new Uint8Array(out);
}
function rleDecode16(bytes, length) {
  const out = new Uint16Array(length);
  let oi = 0;
  for (let i = 0; i + 3 < bytes.length; i += 4) {
    const run = bytes[i] | (bytes[i + 1] << 8);
    const v = bytes[i + 2] | (bytes[i + 3] << 8);
    out.fill(v, oi, oi + run);
    oi += run;
  }
  if (oi !== length) throw new Error(`corrupt tile layer (${oi} != ${length})`);   // truncated/garbled save
  return out;
}
function rleEncode8(arr) {
  const out = [];
  let i = 0;
  while (i < arr.length) {
    const v = arr[i];
    let run = 1;
    while (i + run < arr.length && arr[i + run] === v && run < 0xffff) run++;
    out.push(run & 0xff, run >> 8, v);
    i += run;
  }
  return new Uint8Array(out);
}
function rleDecode8(bytes, length) {
  const out = new Uint8Array(length);
  let oi = 0;
  for (let i = 0; i + 2 < bytes.length; i += 3) {
    const run = bytes[i] | (bytes[i + 1] << 8);
    out.fill(bytes[i + 2], oi, oi + run);
    oi += run;
  }
  if (oi !== length) throw new Error(`corrupt liquid layer (${oi} != ${length})`);
  return out;
}

function b64(bytes) {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}
function unb64(str) {
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function hasSave() {
  try { return localStorage.getItem(KEY) !== null; } catch { return false; }
}
export function deleteSave() {
  try { localStorage.removeItem(KEY); } catch {}
}

// Cheap look at the stored save (title screen: "Continue" label, size picker, diagnostics).
export function peekSave() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (!d || d.v !== 1) return null;
    return { w: d.w, h: d.h, seed: d.seed, tick: d.tick, savedAt: d.savedAt ?? null };
  } catch { return null; }
}

// Sand/gravel that is mid-air at save time lives only in FallingTiles.list (its cell was already
// cleared) — saving world.tiles as-is would silently delete it. Land each one at the column's resting
// cell in a COPY of the tile layer (the live world is untouched; it keeps falling).
function tilesWithFalling(game) {
  const { world } = game;
  const list = game.falling?.list;
  if (!list || !list.length) return world.tiles;
  const t = world.tiles.slice();
  const supports = (x, y) => y >= world.h || TILES[t[y * world.w + x]].solid || TILES[t[y * world.w + x]].platform;
  for (const f of list) {
    const tx = Math.floor((f.x + f.w / 2) / 16);
    let ty = Math.floor((f.y + f.h / 2) / 16);
    if (tx < 0 || tx >= world.w || ty < 0) continue;
    while (ty < world.h && !supports(tx, ty + 1)) ty++;
    for (; ty >= 0; ty--) if (t[ty * world.w + tx] === 0) break;   // stack on top if the rest cell filled up
    if (ty >= 0 && ty < world.h && t[ty * world.w + tx] === 0) t[ty * world.w + tx] = f.tileId;
  }
  return t;
}

export function saveGame(game) {
  const { world, player, inventory } = game;
  const chests = {};
  if (world.chests) for (const [k, v] of world.chests.map) chests[k] = v;
  const data = {
    v: 1,
    savedAt: Date.now(),
    seed: world.seed, w: world.w, h: world.h,
    tick: game.tick,
    tiles: b64(rleEncode16(tilesWithFalling(game))),
    walls: b64(rleEncode16(world.walls)),
    liquid: b64(rleEncode8(world.liquid)),
    liquidType: b64(rleEncode8(world.liquidType)),
    surface: Array.from(world.surface),
    spawn: [world.spawnX, world.spawnY],
    corruption: world.corruption ?? [],
    biomes: world.biomes ?? null,
    skyIslands: world.skyIslands ?? [],
    structures: world.structures ?? {},               // v4.2: { vault: {...} } (additive - older saves simply have none)
    structureRects: world.structureRects ?? [],
    ponds: world.ponds ?? [],
    npcs: (game.npcs?.npcs ?? []).map(n => ({ type: n.type, x: n.x, y: n.y, homeX: n.homeX })),
    progress: game.progress ?? {},
    player: {
      x: player.px, y: player.py, hp: player.hp, hpMax: player.hpMax,
      mana: player.mana, manaMax: player.manaMax,
      potionCd: player.potionCd, poisonTicks: player.poisonTicks,   // persist status timers (no reload-cheese of potion sickness)
      breath: player.breath,
    },
    inv: {
      slots: inventory.slots, armor: inventory.armor, accessories: inventory.accessories,
      hands: inventory.hands,
      selected: inventory.selected, money: inventory.money,
    },
    chests,
  };
  let json;
  try { json = JSON.stringify(data); } catch (e) { console.warn('save serialize failed', e); return false; }
  const ls = (() => { try { return localStorage; } catch { return null; } })();
  if (!ls) return false;
  // rollback copy: keep the previous save as <key>.bak, refreshed at most every BAK_EVERY_MS, so one
  // bad autosave (or a future bug like the pre-v4.1 size-mismatch wipe) can't be the only copy.
  let prev = null;
  try {
    prev = ls.getItem(KEY);
    const meta = JSON.parse(ls.getItem(META_KEY) || '{}');
    if (prev && (!ls.getItem(BAK_KEY) || Date.now() - (meta.bakAt ?? 0) > BAK_EVERY_MS)) {
      try { ls.setItem(BAK_KEY, prev); ls.setItem(META_KEY, JSON.stringify({ bakAt: Date.now() })); }
      catch { try { ls.removeItem(BAK_KEY); } catch {} }                 // no room for a copy: the real save wins
    }
  } catch { /* backup is best-effort */ }
  try {
    ls.setItem(KEY, json);
    return true;
  } catch (e) {
    // quota: drop the rollback copy and retry once — the live save matters more than its backup
    try { ls.removeItem(BAK_KEY); ls.setItem(KEY, json); return true; }
    catch (e2) { console.warn('save failed', e2); return false; }
  }
}

// Unreadable save → keep a copy before the caller (main.js) wipes the slot and starts a new world.
function stashUnreadable(raw, why) {
  console.warn('understone: save unreadable, kept a backup copy —', why);
  try { localStorage.setItem(BAK_KEY, raw); } catch {}
}

// restores into freshly-constructed world/player/inventory objects.
// The world is re-dimensioned to the SAVE's size (saves from before the 2100→3400 width change are
// 2100 wide; they used to be rejected here and then wiped by the fresh-world branch in main.js).
export function loadGame(game) {
  let raw, data;
  try { raw = localStorage.getItem(KEY); data = JSON.parse(raw); } catch (e) { if (raw) stashUnreadable(raw, e.message); return false; }
  if (!data || data.v !== 1) { if (raw && data) stashUnreadable(raw, `unknown save version ${data?.v}`); return false; }
  const { world, player, inventory } = game;
  const W = data.w | 0, H = data.h | 0;
  if (!(W >= 100 && H >= 100 && W <= 20000 && H <= 4000 && W * H <= 48e6)) { stashUnreadable(raw, `bad dimensions ${data.w}x${data.h}`); return false; }
  let tiles, walls, liquid, liquidType;
  try {                                                      // decode BEFORE touching the live world
    tiles = rleDecode16(unb64(data.tiles), W * H);
    walls = rleDecode16(unb64(data.walls), W * H);
    liquid = rleDecode8(unb64(data.liquid), W * H);
    liquidType = rleDecode8(unb64(data.liquidType), W * H);
    if (!Array.isArray(data.surface) || data.surface.length !== W) throw new Error('bad surface');
    if (!Array.isArray(data.spawn) || !data.player || !data.inv) throw new Error('missing sections');
  } catch (e) { stashUnreadable(raw, e.message); return false; }

  if (W !== world.w || H !== world.h) {
    world.resize(W, H);
    const tr = game.tileRenderer;                            // chunk grid caches the old size
    if (tr) { tr.cw = Math.ceil(W / 32); tr.ch = Math.ceil(H / 32); tr.chunks?.clear?.(); }
  }
  world.seed = data.seed;
  world.tiles.set(tiles);
  world.walls.set(walls);
  world.liquid.set(liquid);
  world.liquidType.set(liquidType);
  world.surface.set(Int16Array.from(data.surface));
  world.spawnX = data.spawn[0]; world.spawnY = data.spawn[1];
  world.corruption = data.corruption ?? [];
  world.biomes = data.biomes ?? null;
  world.skyIslands = data.skyIslands ?? [];
  world.structures = data.structures ?? {};
  world.structureRects = data.structureRects ?? [];
  world.ponds = data.ponds ?? [];
  game._savedNpcs = data.npcs ?? [];
  game.progress = data.progress ?? {};
  game.tick = data.tick ?? 0;
  const P = data.player;
  player.px = Math.max(0, Math.min(P.x, W * 16 - player.w)); player.py = Math.max(0, Math.min(P.y, H * 16 - player.h));
  player.ppx = player.px; player.ppy = player.py;
  player.vx = 0; player.vy = 0;
  player.hpMax = P.hpMax ?? player.hpMax; player.hp = P.hp ?? player.hpMax;
  player.mana = P.mana ?? player.mana; player.manaMax = P.manaMax ?? player.manaMax;
  player.potionCd = P.potionCd ?? 0; player.poisonTicks = P.poisonTicks ?? 0;
  player.breath = P.breath ?? player.breath;
  if (!(player.hp > 0)) {                                    // saved mid-death (beforeunload on the death screen): wake at spawn, don't load a 0-HP ghost
    player.respawn();
  }
  player.fallStartTy = (player.py / 16) | 0;
  if (Array.isArray(data.inv.slots)) inventory.slots = data.inv.slots;
  inventory.armor = { head: null, chest: null, legs: null, feet: null, ...data.inv.armor };
  inventory.accessories = data.inv.accessories ?? new Array(5).fill(null);
  inventory.hands = { mainhand: null, offhand: null, ...data.inv.hands };
  inventory.selected = data.inv.selected ?? 0;
  inventory.money = data.inv.money ?? 0;
  if (world.chests) {
    world.chests.map.clear();
    for (const [k, v] of Object.entries(data.chests ?? {})) world.chests.map.set(k, v);
  }
  // repaint everything
  const CH = 32;
  for (let cy = 0; cy < Math.ceil(world.h / CH); cy++)
    for (let cx = 0; cx < Math.ceil(world.w / CH); cx++)
      world.dirty.add(cy * 4096 + cx);
  inventory.changed();
  return true;
}
