// World generation. Pass order mirrors Terraria's structure (simplified):
//   1. surface heightmap  2. soil/stone strata  3. caves (TileRunner walks)
//   4. ore veins  5. biomes (desert/snow strips, underworld)  6. surface grass + trees
//   7. pockets of sand/clay/mud  8. underground cabins + chests  9. life crystals + pots
//   10. spawn point
// Constants tuned per research/terraria/02-world-generation.md; where the doc gives
// Terraria's values for a 4200x1200 small world, we scale to WORLD_W x WORLD_H.

import { LAYERS } from '../config.js';
import { T, W_, TILES } from './world.js';
import { placeVault, placeHerbs } from './structures.js';
import { placeDungeons, dungeonRects } from './dungeons.js';

// --- deterministic PRNG (mulberry32) ---------------------------------------
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 1D value noise with cubic smoothing, few octaves — surface silhouette
function valueNoise1D(rand, n, { octaves = 4, amp = 1, freq = 1 / 96 } = {}) {
  const out = new Float32Array(n);
  for (let o = 0; o < octaves; o++) {
    const f = freq * 2 ** o;
    const a = amp / 2 ** o;
    const period = Math.max(2, Math.round(1 / f));
    const knots = [];
    for (let i = 0; i <= Math.ceil(n / period) + 1; i++) knots.push(rand() * 2 - 1);
    for (let x = 0; x < n; x++) {
      const k = x / period;
      const i = k | 0;
      const t = k - i;
      const s = t * t * (3 - 2 * t);
      out[x] += (knots[i] * (1 - s) + knots[i + 1] * s) * a;
    }
  }
  return out;
}

// 2D value noise (integer-hash lattice, smooth interpolation) -> -1..1. Used for cavern edges.
function hash2(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}
export function vnoise2(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed), c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
}

// --- TileRunner: Terraria's random-walk carver/placer -----------------------
// Walks from (x,y) with a blob of `strength` size for `steps` steps, applying fn.
function tileRunner(world, rand, x, y, strength, steps, fn) {
  let dx = rand() * 2 - 1, dy = rand() * 2 - 1;
  while (steps-- > 0 && strength > 0) {
    const r = Math.max(1, Math.sqrt(strength) * 0.5);
    const x0 = Math.max(1, (x - r) | 0), x1 = Math.min(world.w - 2, (x + r) | 0);
    const y0 = Math.max(1, (y - r) | 0), y1 = Math.min(world.h - 2, (y + r) | 0);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const ddx = tx - x, ddy = ty - y;
        if (ddx * ddx + ddy * ddy <= r * r) fn(tx, ty);
      }
    }
    x += dx; y += dy;
    dx += (rand() * 2 - 1) * 0.5; dy += (rand() * 2 - 1) * 0.5;
    dx = Math.max(-2, Math.min(2, dx));
    dy = Math.max(-2, Math.min(2, dy));
    strength *= 0.99 + rand() * 0.005;
    if (rand() < 0.02) strength *= 0.9;
  }
}


// --- hydrostatic basin fill ---------------------------------------------------------------------------------------
// Every liquid in a fresh world is placed by this function so it is AT REST: all pass-through (non-solid) cells that are
// 4-connected to the seed with y >= `level` get a full cell of liquid. By construction no filled cell has an open,
// unfilled neighbour (sides/below), so the liquid sim has nothing to move and nothing floats, drains or spills.
// Returns the filled cell count, or 0 (nothing written) if the basin leaks past `cap` cells, leaves [yMin,yMax], or touches
// a different liquid. (v4.2: the old code wrote liquid per column / per carve step - on slopes and at overlaps that made
// floating water, spills, flooded caves and water that the sim then drained for minutes.)
function fillBasin(world, TILES, seeds, level, type, { cap = 2000, yMax = world.h - 2, yMin = 0, xMin = 0, xMax = world.w - 1, avoid = null, mark } = {}) {
  const { w, h } = world;
  const q = [], seen = [];
  const pass = (x, y) => x >= 0 && y >= 0 && x < w && y < h && !TILES[world.tiles[y * w + x]].solid;
  for (const [sx, sy] of seeds) {
    const i = sy * w + sx;
    if (sy < level || !pass(sx, sy) || mark[i]) continue;
    mark[i] = 1; q.push(i); seen.push(i);
  }
  let ok = true;
  for (let qi = 0; qi < q.length && ok; qi++) {
    const i = q[qi], x = i % w, y = (i / w) | 0;
    if (avoid && avoid(x, y)) { ok = false; world._fillWhy = `avoid at ${x},${y}`; break; }
    if (q.length > cap || y > yMax || y < yMin || x < xMin || x > xMax) { ok = false; world._fillWhy = `${q.length > cap ? 'cap' : y > yMax ? 'yMax' : x < xMin || x > xMax ? 'box' : 'yMin'} at ${x},${y} n=${q.length}`; break; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {   // never above `level`: the surface row is exactly `level`
      const nx = x + dx, ny = y + dy, ni = ny * w + nx;
      if (ny < level || !pass(nx, ny) || mark[ni]) continue;
      mark[ni] = 1; q.push(ni); seen.push(ni);
    }
  }
  if (ok) {   // never touch another liquid (water+lava would turn to obsidian / lava would vanish)
    for (const i of seen) {
      const x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx;
        if (world.liquid[ni] > 0 && world.liquidType[ni] !== type) { ok = false; world._fillWhy = `foreign liquid at ${nx},${ny}`; break; }
      }
      if (!ok) break;
    }
  }
  for (const i of seen) mark[i] = 0;
  if (!ok) return 0;
  for (const i of seen) { world.liquid[i] = 255; world.liquidType[i] = type; }
  return seen.length;
}

// ----------------------------------------------------------------------------
export function generateWorld(world, onProgress = () => {}) {
  const rand = rng(world.seed);
  const { w, h } = world;
  world.structureRects = [];     // man-made rectangles (houses, cabins, mining town, vault): no liquid may exist inside
  world.structures = {};         // named structures for other lanes: { vault: {...} }
  const set = (tx, ty, id) => { world.tiles[ty * w + tx] = id; };
  const get = (tx, ty) => world.tiles[ty * w + tx];

  // --- 1. surface heightmap --------------------------------------------------
  onProgress(0.05, 'Raising mountains…');
  const surfaceAvg = h * LAYERS.surfaceTop + h * 0.06;
  const noise = valueNoise1D(rand, w, { octaves: 5, amp: h * 0.05, freq: 1 / 110 });
  const surface = world.surface;
  for (let x = 0; x < w; x++) surface[x] = Math.round(surfaceAvg + noise[x]);
  // flatten spawn area (center ±25)
  const mid = (w / 2) | 0;
  const midY = surface[mid];
  for (let x = mid - 25; x <= mid + 25; x++) {
    const t = Math.min(1, Math.abs(x - mid) / 25);
    surface[x] = Math.round(midY * (1 - t) + surface[x] * t);
  }
  // oceans: scoop both edges below waterline
  const oceanW = (w * 0.055) | 0;
  for (let x = 0; x < oceanW; x++) {
    const t = 1 - x / oceanW; // 1 at edge → 0 inland
    surface[x] += Math.round(t * t * h * 0.045);
    surface[w - 1 - x] += Math.round(t * t * h * 0.045);
  }
  // biome-distinct surface CHARACTER so you're not climbing the same plateau everywhere.
  // Keyed to the same ring bands as step 5 (forest center → graveyard → desert → snow); the
  // safety pass (9.5) later smooths any seam between bands, so exact blending isn't needed.
  const bandW = Math.floor((mid - oceanW) / 4);   // same band width as the step-5 biome ring
  const duneN = valueNoise1D(rand, w, { octaves: 2, amp: h * 0.030, freq: 1 / 210 });  // desert: smooth flowing dunes
  const rollN = valueNoise1D(rand, w, { octaves: 3, amp: h * 0.045, freq: 1 / 70 });   // snow: tall rolling hills
  const jagN = valueNoise1D(rand, w, { octaves: 5, amp: h * 0.030, freq: 1 / 34 });    // graveyard: restless, uneven
  for (let x = oceanW; x < w - oceanW; x++) {
    const d = Math.abs(x - mid);
    if (d <= bandW) continue;                                  // forest: keep the gentle base terrain
    else if (d <= 2 * bandW) surface[x] += Math.round(jagN[x] * 0.7);   // graveyard
    else if (d <= 3 * bandW) surface[x] += Math.round(duneN[x]);        // desert
    else surface[x] += Math.round(rollN[x]);                           // snow
  }

  // ocean beach: the sea is poured to ONE flat level (seaLevel) and must stop at a shore. A 4-wide dune at/above the waterline
  // closes the basin on both sides (before this the water was poured to the same height over whatever ground followed, so any lowland
  // beside the ocean was flooded or water hung over slopes and spilled inland for minutes after load).
  const seaLevel = (surfaceAvg + 2) | 0;
  const beachX = oceanW + 6;
  for (let k = 0; k < 4; k++) for (const bx of [beachX + k, w - 1 - beachX - k]) surface[bx] = Math.min(surface[bx], seaLevel - 1);
  // ...and the ground behind the dune may sink below the waterline only gently (<=0.35 tile per column), so the shore is a beach, not a
  // 30-tile cliff into a sunken plain (the old ocean flooded such plains through tunnels under a thin dune)
  for (let k = 4; k <= 120; k++) for (const bx of [beachX + k, w - 1 - beachX - k]) surface[bx] = Math.min(surface[bx], Math.round(seaLevel - 1 + (k - 3) * 0.35));

  // --- 2. strata: dirt above stone, with dithered transition ------------------
  onProgress(0.15, 'Laying strata…');
  const stoneLine = h * LAYERS.underground;
  for (let x = 0; x < w; x++) {
    const s = surface[x];
    const localStone = stoneLine + noise[x] * 0.4 + (rand() - 0.5) * 6;
    for (let y = s; y < h; y++) {
      let id;
      if (y < localStone) id = T.dirt;
      else id = T.stone;
      // dithered dirt/stone boundary band
      if (Math.abs(y - localStone) < 5 && rand() < 0.35) id = id === T.dirt ? T.stone : T.dirt;
      set(x, y, id);
    }
    // natural walls behind everything just below the surface (cave mouths read as
    // dirt-backed caves, not black holes — matches Terraria's surface readability)
    for (let y = s + 1; y < h - 1; y++) {
      world.walls[y * w + x] = y < localStone + 4 ? W_.dirtNatural : W_.stoneNatural;
    }
  }

  // --- 3. caves ---------------------------------------------------------------
  onProgress(0.3, 'Hollowing caves…');
  const carve = (tx, ty) => {
    set(tx, ty, T.air);
  };
  const caveCount = Math.round(w * h / 12500);   // thinner tunnel mesh than v4.0 (was /9000) now that real caverns (3b) carry the cave feel
  for (let i = 0; i < caveCount; i++) {
    const x = 10 + rand() * (w - 20);
    const yFrac = LAYERS.underground + rand() * (LAYERS.underworld - LAYERS.underground);
    const y = yFrac * h;
    tileRunner(world, rand, x, y, 4 + rand() * 14, 40 + rand() * 160, carve);
  }
  // surface cave entrances
  for (let i = 0; i < w / 140; i++) {
    const x = (20 + rand() * (w - 40)) | 0;
    tileRunner(world, rand, x, surface[x] + 2, 3 + rand() * 4, 60 + rand() * 80, carve);
  }
  // small worm tunnels connecting
  for (let i = 0; i < caveCount * 1.1; i++) {
    const x = 10 + rand() * (w - 20);
    const y = (LAYERS.underground + rand() * (LAYERS.underworld - LAYERS.underground)) * h;
    tileRunner(world, rand, x, y, 2 + rand() * 3, 80 + rand() * 120, carve);
  }
  // --- 3b. caverns + chasms ---------------------------------------------------------------------
  // The worm tunnels above are 2-4 tiles wide, so the whole underground read as a mesh of thin
  // spaghetti with no rooms (verified on a rendered 3400x600 map). Terraria's underground is mostly
  // open caverns joined by tunnels plus deep vertical chasms. Rooms are noise-edged ellipses (so the
  // outline is organic, not a circle); lower caverns (below 72% of the world) pool lava like Terraria's
  // cavern lava lakes. Nothing here can reach the surface: rooms start below underground+0.03 and
  // chasms start 6+ tiles under the crust, so the surface safety pass (9.5) still guarantees no natural fall.
  const noiseSeed = (world.seed ^ 0x9e3779b9) | 0;
  const caveTop = (LAYERS.underground + 0.03) * h, caveBot = (LAYERS.underworld - 0.035) * h;
  const lavaCaveY = h * 0.72;
  const carveBlob = (cx, cy, rx, ry, rough, lava) => {
    const x0 = Math.max(3, Math.floor(cx - rx - 3)), x1 = Math.min(w - 4, Math.ceil(cx + rx + 3));
    const y0 = Math.max(3, Math.floor(cy - ry - 3)), y1 = Math.min(h - 4, Math.ceil(cy + ry + 3));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const nx = (tx - cx) / rx, ny = (ty - cy) / ry;
        const d = nx * nx + ny * ny + vnoise2(tx / 5.5, ty / 4, noiseSeed) * rough;
        if (d >= 1) continue;
        set(tx, ty, T.air);
      }
    }
  };
  world.caverns = [];
  const cavernCount = Math.round(w / 40);
  const lavaCaverns = [];
  for (let i = 0; i < cavernCount; i++) {
    const cx = 18 + rand() * (w - 36);
    const cy = caveTop + rand() * (caveBot - caveTop);
    const rx = 8 + rand() * 20, ry = 5 + rand() * 9, rough = 0.35 + rand() * 0.5;
    const lava = cy > lavaCaveY && rand() < 0.55;
    carveBlob(cx, cy, rx, ry, rough, lava);
    for (let l = 1 + ((rand() * 3) | 0); l > 0; l--) {
      carveBlob(cx + (rand() - 0.5) * rx * 1.7, cy + (rand() - 0.5) * ry * 1.3, rx * (0.35 + rand() * 0.4), ry * (0.5 + rand() * 0.5), rough, lava);
    }
    tileRunner(world, rand, cx, cy, 8 + rand() * 8, 50 + rand() * 90, carve);       // tunnels out to neighbours
    world.caverns.push([cx | 0, cy | 0, rx | 0, ry | 0]);
    if (lava) lavaCaverns.push([cx | 0, cy | 0, rx | 0, ry | 0]);
  }
  const chasmCount = Math.max(2, Math.round(w / 420));
  for (let i = 0; i < chasmCount; i++) {
    const cx0 = oceanW + 40 + rand() * (w - 2 * oceanW - 80);
    if (Math.abs(cx0 - w / 2) < 40) continue;
    let cxp = cx0, wd = 2 + rand() * 2.5;
    const top = surface[cx0 | 0] + 6, len = 60 + rand() * 140;
    for (let y = top; y < top + len && y < h * 0.8; y++) {
      cxp += (rand() - 0.5) * 0.9;
      wd = Math.max(1.6, Math.min(5.5, wd + (rand() - 0.5) * 0.6));
      for (let tx = Math.round(cxp - wd / 2); tx <= Math.round(cxp + wd / 2); tx++) if (tx > 2 && tx < w - 3) set(tx, y, T.air);
    }
  }

  // (underground water pools and cavern lava lakes are poured by the hydrology pass below, after all carving)

  // --- 4. ore veins ------------------------------------------------------------
  onProgress(0.45, 'Seeding ores…');
  const ore = (id, minFrac, maxFrac, countPer10k, strength, steps) => {
    const y0 = minFrac * h, y1 = maxFrac * h;
    const count = Math.round((w * (y1 - y0)) / 10000 * countPer10k);
    for (let i = 0; i < count; i++) {
      const x = rand() * w, y = y0 + rand() * (y1 - y0);
      tileRunner(world, rand, x, y, strength, steps, (tx, ty) => {
        const cur = get(tx, ty);
        if (cur === T.stone || cur === T.dirt) set(tx, ty, id);
      });
    }
  };
  // depth bands per research 02 (scaled): copper shallow → gold deep
  ore(T.copperOre, LAYERS.surfaceTop, LAYERS.cavern + 0.1, 9, 5, 6);
  ore(T.ironOre,   LAYERS.surfaceTop + 0.05, LAYERS.cavern + 0.2, 8, 5, 6);
  ore(T.silverOre, LAYERS.underground, LAYERS.underworld, 6, 4, 6);
  ore(T.goldOre,   LAYERS.cavern, LAYERS.underworld, 5, 4, 5);
  ore(T.demonite,  LAYERS.cavern + 0.1, LAYERS.underworld, 1.6, 3, 4);

  // clay pockets near surface, mud in lower cavern
  ore(T.clay, LAYERS.surfaceTop, LAYERS.underground + 0.05, 6, 5, 5);
  ore(T.mud,  LAYERS.cavern, LAYERS.underworld, 5, 7, 7);
  // gems (small rare pockets, cavern)
  ore(T.rubyOre,    LAYERS.cavern, LAYERS.underworld, 0.8, 2, 3);
  ore(T.diamondOre, LAYERS.cavern + 0.1, LAYERS.underworld, 0.6, 2, 3);

  // --- 5. biomes ----------------------------------------------------------------
  onProgress(0.6, 'Painting biomes…');
  // Difficulty RING around the central spawn (spawnX = mid). Forest (easy) hugs the spawn; going out
  // in EITHER direction you cross graveyard → desert → snow (hardest), MIRRORED on both sides so
  // exploring either way ramps up the same. Each band is ~1/4 of the half-world (~6 screens), and the
  // spawn keeps a full forest band of buffer before anything dangerous. Enemies are biome-gated in the
  // spawner (see pickType): forest = slimes only, graveyard = undead, desert = wasps, snow = worst.
  const bw = Math.floor((mid - oceanW) / 4);           // band width in tiles (~233)
  const mkRange = (a, b) => [Math.max(0, a) | 0, b | 0];
  const forestBand = mkRange(mid - bw, mid + bw);
  const gyL = mkRange(mid - 2 * bw, mid - bw), gyR = mkRange(mid + bw, mid + 2 * bw);
  const deL = mkRange(mid - 3 * bw, mid - 2 * bw), deR = mkRange(mid + 2 * bw, mid + 3 * bw);
  const snL = mkRange(oceanW + 11, mid - 3 * bw), snR = mkRange(mid + 3 * bw, w - oceanW - 11);  // clear the ocean margin (spawner classifies ±(oceanW+10) as ocean)
  // each biome is a list of x-intervals (mirrored pairs); forest is the default gap between them
  world.biomes = { forest: [forestBand], graveyard: [gyL, gyR], desert: [deL, deR], snow: [snL, snR], oceanW };
  const inSeg = (x, s) => x >= s[0] && x < s[1];
  for (let x = 0; x < w; x++) {
    const inDesert = inSeg(x, deL) || inSeg(x, deR);
    const inSnow = inSeg(x, snL) || inSeg(x, snR);
    const inGrave = inSeg(x, gyL) || inSeg(x, gyR);
    if (!inDesert && !inSnow && !inGrave) continue;
    const depthLimit = stoneLine + h * 0.06 + noise[x] * 0.3;
    for (let y = surface[x]; y < depthLimit; y++) {
      const cur = get(x, y);
      if (inDesert) {
        if (cur === T.dirt || cur === T.grass) set(x, y, T.sand);
        else if (cur === T.stone && rand() < 0.7) set(x, y, T.sand);
      } else if (inSnow) {
        if (cur === T.dirt || cur === T.grass) set(x, y, T.snow);
        else if (cur === T.stone) set(x, y, T.ice);
      } else if (inGrave) {                              // graveyard: barren gray ash ground
        if (cur === T.dirt || cur === T.grass) set(x, y, T.ash);
        else if (cur === T.stone && rand() < 0.4) set(x, y, T.ash);
      }
    }
  }
  // graveyard atmosphere: sparse cobwebs strung through the shallow ground
  for (const s of [gyL, gyR]) {
    for (let x = s[0]; x < s[1]; x++) {
      for (let y = surface[x]; y < surface[x] + 22 && y < h; y++) {
        if (get(x, y) === T.air && rand() < 0.02) set(x, y, T.cobweb);
      }
    }
  }

  // corruption: 1-2 strips (research 02: 200-600 wide, never near center), evil purple
  const strips = 1 + (rand() < 0.5 ? 1 : 0);
  world.corruption = [];
  for (let s = 0; s < strips; s++) {
    const cw2 = 90 + (rand() * 60) | 0;
    let cx0 = 0, placed = false;
    for (let tries = 0; tries < 60; tries++) {
      cx0 = (oceanW + 20 + rand() * (w - 2 * oceanW - cw2 - 40)) | 0;
      // keep corruption ENTIRELY outside the safe spawn forest — its stronger mobs (eaterOfSouls)
      // must never bleed into the beginner area (graveyard-tier distance from spawn or deeper)
      const clearOfForest = cx0 + cw2 < mid - bw || cx0 > mid + bw;
      const farFromOthers = world.corruption.every(([a, bb]) => cx0 + cw2 < a - 30 || cx0 > bb + 30);
      if (clearOfForest && farFromOthers) { placed = true; break; }
    }
    if (!placed) continue;   // couldn't find a spot clear of the forest — skip this strip, never bleed into spawn
    world.corruption.push([cx0, cx0 + cw2]);
    const depthTo = stoneLine + h * 0.1;
    for (let x = cx0; x < cx0 + cw2 && x < w; x++) {
      for (let y = surface[x]; y < depthTo; y++) {
        const cur = get(x, y);
        if (cur === T.grass) set(x, y, T.corruptGrass);
        else if (cur === T.stone) set(x, y, T.ebonstone);
        else if (cur === T.sand) set(x, y, T.ebonstone);
      }
    }
    // chasms: 2-3 narrow vertical clefts
    for (let c2 = 0; c2 < 2 + (rand() * 2 | 0); c2++) {
      const chx = cx0 + 10 + rand() * (cw2 - 20);
      tileRunner(world, rand, chx, surface[chx | 0] + 4, 3 + rand() * 2, 60 + rand() * 50, (tx2, ty2) => {
        if (ty2 > surface[tx2] + 2) set(tx2, ty2, T.air);
      });
    }
  }

  // underworld: ash + hellstone + lava pools
  const hellY = (h * LAYERS.underworld) | 0;
  for (let x = 0; x < w; x++) {
    for (let y = hellY; y < h; y++) {
      const cur = get(x, y);
      if (cur === T.stone || cur === T.dirt) {
        set(x, y, rand() < 0.06 ? T.hellstone : T.ash);
      }
    }
  }
  // big hell caverns with lava
  for (let i = 0; i < w / 90; i++) {
    const x = rand() * w;
    const y = hellY + rand() * (h - hellY) * 0.7;
    tileRunner(world, rand, x, y, 8 + rand() * 12, 60 + rand() * 90, carve);
  }
  // guaranteed lava sea band (research 02: lava sea near the bottom in every world)
  const seaTop = (hellY + (h - hellY) * 0.62) | 0;
  const seaBottom = (hellY + (h - hellY) * 0.82) | 0;
  for (let x = 4; x < w - 4; x++) {
    const wobble = Math.round(Math.sin(x * 0.05) * 2 + (rand() - 0.5) * 2);
    for (let y = seaTop + wobble; y < seaBottom; y++) {
      if (!world.inBounds(x, y)) continue;
      set(x, y, T.air);       // (the ceiling wobbles; the lava surface itself is one flat level, poured in the hydrology pass)
    }
  }

  // --- 5a. the Cairn Vault (js/world/structures.js): placed after ALL carving so no tunnel can cut its shell, before hydrology so no liquid
  // can find its shaft. Cabins / altars / crystals / the mining town below all avoid its rectangle.
  placeVault(world, rand, { forestBand, bw });
  const vaultR = world.structures.vault;
  const sh0 = world.vaultShaftCols;
  // v4.3: the underground discovery structures (js/world/dungeons.js) - placed right after the vault, before hydrology so no basin fill can reach them.
  // Their own lakes / lava moats are poured at rest inside the builder with the same hydrostatic fill (passed in).
  const mark = new Uint8Array(w * h);
  const __t0 = performance.now(); placeDungeons(world, rng((world.seed ^ 0x5eed7a11) >>> 0), { fillBasin, mark }); world.__dungeonMs = performance.now() - __t0;
  const dRects = dungeonRects(world, 0);
  const avoidVault = (x, y) => (x >= vaultR.x - 3 && x < vaultR.x + vaultR.w + 3 && y >= vaultR.y - 3 && y < vaultR.y + vaultR.h + 3) || (x >= sh0.x0 - 2 && x <= sh0.x1 + 2)   // liquid must never reach the vault or its shaft
    || dRects.some((r) => x >= r.x - 4 && x < r.x + r.w + 4 && y >= r.y - 4 && y < r.y + r.h + 4);                                                                      // ...nor a dungeon (v4.3)
  const hitsVault = (x0, y0, x1, y1, m = 3) => (x1 >= vaultR.x - m && x0 <= vaultR.x + vaultR.w + m && y1 >= vaultR.y - m && y0 <= vaultR.y + vaultR.h + m)
    || dRects.some((r) => x1 >= r.x - m - 3 && x0 <= r.x + r.w + m + 3 && y1 >= r.y - m - 3 && y0 <= r.y + r.h + m + 3);

  // ocean floor: sand, sealed solid so no cave / tunnel / cave mouth can open into the sea (a sea cave would drain the ocean into the
  // tunnel network for the whole session). Air under the floor becomes sand (top 12) then stone (next 6).
  for (const xx of [beachX + 3, w - 1 - beachX - 3]) for (let y = seaLevel; y < h * 0.45; y++) if (!TILES[get(xx, y)].solid) set(xx, y, T.stone);   // the wall column: nothing crosses it
  for (let x = 0; x < beachX + 4; x++) {
    for (const xx of [x, w - 1 - x]) {
      for (let y = surface[xx]; y < surface[xx] + 18 && y < h; y++) {
        const cur = get(xx, y);
        if (y < surface[xx] + 12) set(xx, y, T.sand);
        else if (cur === T.air) set(xx, y, T.stone);
      }
      for (let y = surface[xx] + 18; y < h * 0.45; y++) if (!TILES[get(xx, y)].solid) set(xx, y, T.stone);   // no tunnel may reach the sea from below either
    }
  }

  // --- 5b. HYDROLOGY: every liquid is poured here, last among the carving passes, as an at-rest hydrostatic fill ---------
  // (see fillBasin). Replaces the per-carve-step liquid writes of v4.0/4.1.
  onProgress(0.7, 'Filling lakes…');
  world.hydrology = { ocean: 0, pools: 0, lavaLakes: 0, hellLava: 0 };
  // hell: all open air at/below one level is lava (communicating vessels - every connected cave shares the level)
  {
    const lvl = (hellY + (h - hellY) * 0.45) | 0;
    for (let y = lvl; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      if (!TILES[get(x, y)].solid) { world.liquid[y * w + x] = 255; world.liquidType[y * w + x] = 1; world.hydrology.hellLava++; }
    }
    world.hellLavaLevel = lvl;
  }
  // ocean: one fill per coast, boxed to the sea columns (a leak out of the box is a failure, never a flood)
  {
    const sides = [[0, beachX + 2, [...Array(beachX).keys()]], [w - 1 - beachX - 2, w - 1, [...Array(beachX).keys()].map((k) => w - 1 - k)]];
    for (const [x0, x1, cols] of sides) {
      const seeds = cols.map((x) => [x, seaLevel]);
      const n = fillBasin(world, TILES, seeds, seaLevel, 0, { cap: 60000, yMax: (h * 0.4) | 0, xMin: x0, xMax: x1, avoid: avoidVault, mark });
      world.hydrology.ocean += n;
      if (!n) (world.hydrology.oceanFail ??= []).push(world._fillWhy);
    }
  }
  // cavern lava lakes (lower caverns) and underground fishable water pools: fill from a floor point of a real cavern
  {
    const floorOf = (cx, cy, rx) => {   // first solid cell below a point in the cavern, scanning a few columns for a flat-ish floor
      for (let tries = 0; tries < 6; tries++) {
        const x = (cx + (rand() - 0.5) * rx * 1.2) | 0;
        if (x < 3 || x > w - 4 || TILES[get(x, cy)].solid) continue;
        let y = cy; while (y < h - 3 && !TILES[get(x, y + 1)].solid) y++;
        if (y - cy < 40) return [x, y];
      }
      return null;
    };
    for (const [cx, cy, rx] of lavaCaverns) {
      const f = floorOf(cx, cy, rx); if (!f) continue;
      const lv = f[1] - 1 - ((rand() * 3) | 0);
      if (fillBasin(world, TILES, [[f[0], lv]], lv, 1, { cap: 1500, yMin: (h * 0.6) | 0, yMax: (hellY - 2), avoid: avoidVault, mark })) world.hydrology.lavaLakes++;
    }
    const poolTarget = Math.round(w / 140);
    const top = (LAYERS.underground + 0.04) * h, bot = h * 0.66;
    for (let tries = 0; tries < poolTarget * 40 && world.hydrology.pools < poolTarget; tries++) {
      const c = world.caverns[(rand() * world.caverns.length) | 0];
      if (c[1] < top || c[1] > bot) continue;
      const f = floorOf(c[0], c[1], c[2]); if (!f) continue;
      const lv = f[1] - ((rand() * 4) | 0);
      if (fillBasin(world, TILES, [[f[0], lv]], lv, 0, { cap: 900, yMin: top | 0, yMax: bot | 0, avoid: avoidVault, mark })) world.hydrology.pools++;
    }
  }

  // --- 6. grass + trees -----------------------------------------------------------
  onProgress(0.75, 'Growing the forest…');
  for (let x = 0; x < w; x++) {
    const y = surface[x];
    if (get(x, y) === T.dirt) set(x, y, T.grass);
  }
  let lastTree = -10;
  for (let x = 8; x < w - 8; x++) {
    if (x - lastTree < 4) continue;
    if (Math.abs(x - mid) < 8) continue; // keep spawn clear-ish
    const y = surface[x];
    if (get(x, y) !== T.grass && get(x, y) !== T.snow && get(x, y) !== T.jungleGrass) continue;
    if (get(x, y - 1) !== T.air) continue;
    if (rand() > 0.28) continue;
    const height = 6 + (rand() * 8) | 0;
    let ok = true;
    for (let t = 1; t <= height + 2 && ok; t++) if (get(x, y - t) !== T.air) ok = false;
    if (!ok) continue;
    for (let t = 1; t <= height; t++) set(x, y - t, T.treeTrunk);
    // leaf crown
    for (let ly = -2; ly <= 1; ly++) for (let lx = -2; lx <= 2; lx++) {
      const ty = y - height - 1 + ly, tx = x + lx;
      if (Math.abs(lx) + Math.abs(ly) <= 3 && get(tx, ty) === T.air) set(tx, ty, T.treeLeaves);
    }
    lastTree = x;
  }

  // --- 8. underground cabins + chests ----------------------------------------------
  onProgress(0.85, 'Furnishing lost cabins…');
  const cabins = [];
  const clearLiquidRect = (r) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (world.inBounds(x, y)) world.liquid[y * w + x] = 0; };
  const cabinCount = Math.round(w / 130);
  for (let i = 0; i < cabinCount; i++) {
    const cx = (30 + rand() * (w - 60)) | 0;
    const cy = ((LAYERS.underground + 0.03 + rand() * (LAYERS.underworld - LAYERS.underground - 0.1)) * h) | 0;
    const cw = 8 + (rand() * 5) | 0, ch = 5 + (rand() * 2) | 0;
    if (hitsVault(cx - 8, cy - ch - 1, cx + 8, cy + 1)) continue;
    // hollow room with wood shell + wood walls
    for (let y = cy - ch; y <= cy; y++) for (let x = cx - (cw / 2 | 0); x <= cx + (cw / 2 | 0); x++) {
      if (!world.inBounds(x, y)) continue;
      const isShell = y === cy - ch || y === cy || x === cx - (cw / 2 | 0) || x === cx + (cw / 2 | 0);
      set(x, y, isShell ? T.wood : T.air);
      world.walls[y * w + x] = W_.woodWall;
    }
    world.structureRects.push({ kind: 'cabin', x: cx - (cw / 2 | 0), y: cy - ch, w: (cw / 2 | 0) * 2 + 1, h: ch + 1 });
    // chest + torch inside
    const chestX = cx - (cw / 2 | 0) + 2;
    set(chestX, cy - 1, T.chest);
    set(cx + 1, cy - 1, T.torch);
    cabins.push([chestX, cy - 1]);
  }
  world.genChests = cabins; // chests.js seeds loot from these
  for (const r of world.structureRects) clearLiquidRect(r);

  // demon altars in cavern caves + hellforges in the underworld
  let altars = 0;
  for (let tries = 0; tries < 4000 && altars < Math.round(w / 250); tries++) {
    const x = (10 + rand() * (w - 20)) | 0;
    const y = ((LAYERS.cavern + rand() * (LAYERS.underworld - LAYERS.cavern - 0.05)) * h) | 0;
    if (get(x, y) === T.air && !hitsVault(x, y, x, y, 1) && world.liquid[y * w + x] === 0 && world.isSolid(x, y + 1) && get(x, y - 1) === T.air) {
      set(x, y, T.demonAltar);
      altars++;
    }
  }
  let forges = 0;
  for (let tries = 0; tries < 4000 && forges < Math.round(w / 300); tries++) {
    const x = (10 + rand() * (w - 20)) | 0;
    const y = (hellY + 5 + rand() * (world.hellLavaLevel - hellY - 8)) | 0;   // above the lava surface
    if (get(x, y) === T.air && world.isSolid(x, y + 1) && world.liquid[y * w + x] === 0) {
      set(x, y, T.hellforge);
      forges++;
    }
  }

  // pots in caves (rejection-sampled until the target count is met — the old single pass only landed ~5-13 per world)
  {
    const target = Math.round(w * h / 9000);
    let placed = 0;
    for (let tries = 0; tries < target * 120 && placed < target; tries++) {
      const x = (5 + rand() * (w - 10)) | 0;
      const y = ((LAYERS.underground * h) + rand() * (h * LAYERS.underworld - LAYERS.underground * h)) | 0;
      if (get(x, y) === T.air && world.liquid[y * w + x] === 0 && get(x, y + 1) !== T.air && world.isSolid(x, y + 1)) { set(x, y, T.pot); placed++; }
    }
  }

  // --- 9. life crystals ---------------------------------------------------------------
  const crystals = Math.round(w / 110);
  for (let i = 0; i < crystals; i++) {
    for (let tries = 0; tries < 40; tries++) {
      const x = (10 + rand() * (w - 20)) | 0;
      const y = ((LAYERS.cavern + rand() * (LAYERS.underworld - LAYERS.cavern)) * h) | 0;
      if (get(x, y) === T.air && !hitsVault(x, y, x, y, 1) && world.liquid[y * w + x] === 0 && world.isSolid(x, y + 1)) { set(x, y, T.lifeCrystal); break; }
    }
  }

  // --- 9.4 settlements: discoverable towns (explore far → find people) --------------------
  // A reusable house builder; registers the chest for loot seeding and returns the door tile.
  world.townNpcs = [];
  const buildHouse = (hx, groundY, hw = 12, hh = 7, furnish = true) => {
    const top = groundY - hh;
    for (let x = hx; x < hx + hw; x++) {
      // level the ground under the house
      for (let y = groundY + 1; y <= groundY + 3; y++) if (get(x, y) === T.air) set(x, y, T.dirt);
      for (let y = top; y <= groundY; y++) {
        const shell = (x === hx || x === hx + hw - 1 || y === top || y === groundY);
        set(x, y, shell ? T.wood : T.air);
        world.walls[y * w + x] = W_.woodWall;
      }
    }
    // 3-tall doorway carved into the left wall
    set(hx, groundY - 1, T.door); set(hx, groundY - 2, T.door); set(hx, groundY - 3, T.door);
    if (furnish) {
      set(hx + 2, groundY - 1, T.torch);
      set(hx + 4, groundY - 1, T.chair);
      set(hx + 6, groundY - 1, T.table);
      if (rand() < 0.6) {
        set(hx + hw - 3, groundY - 1, T.chest);
        world.genChests = world.genChests ?? [];
        world.genChests.push([hx + hw - 3, groundY - 1]);
      } else {
        set(hx + hw - 3, groundY - 1, T.workbench);
      }
    }
    world.structureRects.push({ kind: 'house', x: hx, y: top, w: hw, h: hh + 1 });
    return [hx, groundY - 1];
  };

  // surface outposts at the far ends (abandoned hamlets — ready housing + loot)
  const outposts = [];
  for (const fx of [0.16, 0.84]) {
    const ox2 = (w * fx) | 0;
    if (ox2 < oceanW + 30 || ox2 > w - oceanW - 60) continue;
    const gy = surface[ox2] - 1;
    buildHouse(ox2, gy);
    buildHouse(ox2 + 15, surface[ox2 + 15] - 1, 10, 6);
    outposts.push(ox2);
  }
  // far outposts host residents (reward for traveling): Angler west, Wizard east
  if (outposts.length > 0) {
    world.townNpcs.push({ type: 'angler', x: (outposts[0] + 5) * 16, y: (surface[outposts[0]] - 2) * 16 });
  }
  if (outposts.length > 1) {
    world.townNpcs.push({ type: 'wizard', x: (outposts[1] + 5) * 16, y: (surface[outposts[1]] - 2) * 16 });
  }

  // spawn-side village — a real town a short walk from spawn so you actually MEET merchants/
  // traders early (Merchant, Nurse, Demolitionist east; a Dryad keeps a grove to the west).
  {
    // Homesteads SPREAD across the forest on both sides of spawn (not one 16-tile-apart cluster) —
    // each is its own house with woods between, so the town feels lived-in and you discover residents
    // as you explore. Offsets are in tiles from spawn centre; the forest band is ~380 tiles each way.
    const homesteads = [
      ['merchant', mid + 58], ['nurse', mid - 74], ['demolitionist', mid + 152], ['dryad', mid - 168],
    ];
    for (const [type, hxp] of homesteads) {
      if (hxp < oceanW + 24 || hxp + 14 > w - oceanW - 24) continue;
      buildHouse(hxp, surface[hxp] - 1, 12, 7);
      world.townNpcs.push({ type, x: (hxp + 5) * 16, y: (surface[hxp] - 2) * 16 });
    }
  }

  // underground mining town: carved chamber in the cavern with resident traders
  {
    const roomW = 46, roomH = 13;
    let mx = 0, my = 0;
    for (let tries = 0; tries < 40; tries++) {
      mx = (w * (0.3 + rand() * 0.4)) | 0;
      my = ((LAYERS.cavern + 0.05 + rand() * 0.15) * h) | 0;
      if (!hitsVault(mx, my - roomH, mx + roomW, my, 6)) break;
    }
    for (let x = mx; x < mx + roomW; x++) {
      for (let y = my - roomH; y <= my; y++) {
        if (!world.inBounds(x, y)) continue;
        const shell = (y === my || y === my - roomH || x === mx || x === mx + roomW - 1);
        set(x, y, shell ? T.stone : T.air);
        world.walls[y * w + x] = W_.stoneNatural;
      }
    }
    // two cabins inside + lanterns + a walkway
    buildHouse(mx + 4, my - 1, 12, 7);
    buildHouse(mx + 22, my - 1, 12, 7);
    for (let x = mx + 2; x < mx + roomW - 2; x += 6) set(x, my - roomH + 1, T.lantern);
    set(mx + 38, my - 1, T.campfire);
    world.townNpcs.push({ type: 'oldMiner', x: (mx + 9) * 16, y: (my - 1) * 16 });
    world.townNpcs.push({ type: 'deepTrader', x: (mx + 27) * 16, y: (my - 1) * 16 });
    world.structureRects.push({ kind: 'miningTown', x: mx, y: my - roomH, w: roomW, h: roomH + 1 });
    world.miningTown = [mx, my];
  }

  // --- 9.5 surface SAFETY pass: seal EVERY natural fall-through on the walkable surface ---
  // Owner rule: you may fall only through gaps YOU dig — never through natural ground.
  //
  // The traps are steep DOWNWARD drops — sheer cliffs and one-sided bowls where you walk off a
  // ledge and free-fall. We eliminate them by SLOPE-LIMITING the surface heightmap: no column's
  // surface may sit more than STEP tiles below its neighbour on either side. Any steeper drop is
  // ramped up into a walkable staircase (grass crust + dirt beneath) so the player always steps
  // down, never free-falls. Two sweeps (left→right then right→left) each only ever RAISE a
  // column (min y wins), so the result is stable and preserves upward walls you jump UP (those
  // aren't falls) and all gentle terrain — only sheer down-drops are ramped. Surface heights are
  // read from a SNAPSHOT (`orig`) so a raised column never re-anchors the sweep.
  {
    const STEP = 2;        // max tiles the surface may drop per column before we ramp it
    const orig = new Int16Array(w);
    // Treat BUILT structures (house shells/roofs — uniquely backed by woodWall) as transparent to the
    // surface heightmap, so the ramp is computed from NATURAL ground only and never buries an outpost.
    for (let x = 0; x < w; x++) {
      let y = 0;
      while (y < h && (!world.isSolid(x, y) || world.walls[y * w + x] === W_.woodWall)) y++;
      orig[x] = y;
    }
    // the vault's pilgrim shaft is a deliberate 3-wide pit: measure and fill-protect it as if it were still ground
    const sh = world.vaultShaftCols;
    if (sh) for (let x = sh.x0; x <= sh.x1; x++) orig[x] = sh.top;
    const surfaceBand = h * (LAYERS.underground + 0.08); // only ramp the near-surface crust
    const safe = new Int16Array(w);
    for (let x = 0; x < w; x++) safe[x] = orig[x];
    // left→right, then right→left: a column can be at most STEP below the higher of its safe
    // neighbours; being far ABOVE a neighbour (an upward wall) is fine and left alone.
    for (let x = 1; x < w; x++) if (orig[x] <= surfaceBand && safe[x] > safe[x - 1] + STEP) safe[x] = safe[x - 1] + STEP;
    for (let x = w - 2; x >= 0; x--) if (orig[x] <= surfaceBand && safe[x] > safe[x + 1] + STEP) safe[x] = safe[x + 1] + STEP;
    for (let x = 0; x < w; x++) {
      if (sh && x >= sh.x0 && x <= sh.x1) continue;
      if (safe[x] >= orig[x]) continue;
      for (let y = safe[x]; y < orig[x] && y < h - 1; y++) {
        if (world.walls[y * w + x] === W_.woodWall) continue;   // never bury a built structure
        set(x, y, y === safe[x] ? T.grass : T.dirt);
      }
    }
  }

  // --- 9.6 surface ponds: fishable water INLAND, FOREST BAND ONLY, one flat waterline ---------------------------------------
  // A pond is a bowl cut into level ground: the waterline is the HIGHER of the two rim tops, the bowl is carved under it and the
  // water is poured by fillBasin (hydrostatic - nothing spills, floats on a slope, or fills a cave below). Every candidate is validated
  // (flat rims, solid floor, no house/outpost/tree trunk base nearby, forest grass only) and simply skipped if it fails.
  world.ponds = [];
  {
    const hasHouse = (x) => { for (let y = 0; y < h * 0.3; y++) if (world.walls[y * w + x] === W_.woodWall) return true; return false; };
    const firstSolidY = (x) => { let y = 0; while (y < h && !world.isSolid(x, y)) y++; return y; };
    const f0 = forestBand[0] + 12, f1 = forestBand[1] - 12;
    const pondCount = 4 + (rand() * 3 | 0);
    for (let p = 0, tries = 0; p < pondCount && tries < 160; tries++) {
      const pw2 = 10 + (rand() * 12 | 0);
      let px2 = p === 0 && tries === 0 ? mid - 90 : (f0 + rand() * (f1 - f0 - pw2)) | 0;
      if (Math.abs(px2 + pw2 / 2 - mid) < 30) continue;                      // keep the spawn column clear
      if (px2 < f0 || px2 + pw2 > f1) continue;
      let bad = false, lo = 1e9, hi = -1e9;
      for (let x = px2 - 2; x <= px2 + pw2 + 2 && !bad; x++) {
        if (hasHouse(x)) bad = true;
        const fy = firstSolidY(x); lo = Math.min(lo, fy); hi = Math.max(hi, fy);
        if (get(x, fy) !== T.grass) bad = true;                              // only on forest grass (no sand / snow / ash / corruption)
      }
      if (bad || hi - lo > 8 || Math.abs(firstSolidY(px2 - 1) - firstSolidY(px2 + pw2)) > 3) continue;   // near-level ground only (rims within 3, hills inside get carved)
      if (world.ponds.some((q) => px2 < q.x + q.w + 8 && px2 + pw2 > q.x - 8)) continue;
      const level = Math.max(firstSolidY(px2 - 1), firstSolidY(px2 + pw2));   // waterline row = lower of the rims
      // plan the bowl: depth per column, must have solid floor + no cave right under it
      const plan = []; let ok = true;
      for (let x = px2; x < px2 + pw2 && ok; x++) {
        const t = (x - px2) / (pw2 - 1);
        const depth = Math.max(2, Math.round((2 + (rand() * 3 | 0)) * Math.sin(t * Math.PI)) + 1);
        for (let k = 0; k <= 3; k++) if (!world.isSolid(x, level + depth + k)) ok = false;
        plan.push(depth);
      }
      if (!ok) continue;
      for (let x = px2 - 1; x <= px2 + pw2; x++) for (let k = 0; k <= 2; k++) if (!world.isSolid(x, level + k)) ok = false;   // rims must be solid beside the water rows
      if (!ok) continue;
      const fy0 = []; for (let i = 0; i < pw2; i++) fy0.push(firstSolidY(px2 + i));
      for (let i = 0; i < pw2; i++) {
        const x = px2 + i;
        if (get(x, fy0[i] - 1) === T.treeTrunk) {   // a tree rooted in the bowl: remove trunk and its whole crown (no floating leaves)
          for (let y = fy0[i] - 1; y > fy0[i] - 24; y--) {
            if (get(x, y) === T.treeTrunk) set(x, y, T.air);
            for (let dx = -3; dx <= 3; dx++) if (world.inBounds(x + dx, y) && get(x + dx, y) === T.treeLeaves) set(x + dx, y, T.air);
          }
        }
      }
      for (let i = 0; i < pw2; i++) {
        const x = px2 + i;
        for (let y = Math.min(fy0[i], level); y < level + plan[i]; y++) {
          set(x, y, T.air); if (y < level) world.walls[y * w + x] = W_.none;
        }
      }
      // trees whose crown overhangs the bowl but trunk stands outside are fine; trunks whose BASE was removed are cleared above
      const n = fillBasin(world, TILES, [[px2 + (pw2 >> 1), level]], level, 0, { cap: 900, yMin: 0, avoid: avoidVault, mark });
      if (!n) { (world.hydrology.pondFail ??= []).push(world._fillWhy);   // should not happen after validation; refill the bowl with dirt rather than leave a dry pit
        for (let i = 0; i < pw2; i++) for (let y = level; y < level + plan[i]; y++) set(px2 + i, y, y === level ? T.grass : T.dirt);
        continue;
      }
      world.ponds.push({ x: px2, w: pw2, level, depth: Math.max(...plan) });
      p++;
    }
  }

  // --- 9.7 sky islands: floating dirt islands in the open sky with a small house + loot chest -----------------
  // (Terraria's floating islands / skyware chest). Placed AFTER the safety pass because that pass reads
  // 'first solid from the top' as the ground and an island would be mistaken for it.
  world.skyIslands = [];
  world.skyLoot = [];
  {
    const count = Math.max(2, Math.round(w / 850));
    const seg = (w - 2 * (oceanW + 60)) / count;
    for (let i = 0; i < count; i++) {
      const hw = 15 + ((rand() * 8) | 0);                                   // half width
      let cx = Math.round(oceanW + 60 + seg * (i + 0.2 + rand() * 0.6));
      if (Math.abs(cx - mid) < hw + 12) cx += (cx < mid ? -1 : 1) * (hw + 24);   // never directly over spawn
      if (cx - hw < oceanW + 30 || cx + hw > w - oceanW - 30) continue;
      // keep clear of the tallest ground below (hills reach up toward the sky layer)
      let ground = h; for (let x = cx - hw; x <= cx + hw; x++) ground = Math.min(ground, surface[x]);
      const topY = Math.max(Math.round(h * 0.07), Math.min(Math.round(h * 0.115) + ((rand() * 12) | 0), ground - 34));
      if (topY < 14) continue;
      const depthMax = 6 + ((rand() * 4) | 0);
      for (let dx = -hw; dx <= hw; dx++) {
        const t = Math.abs(dx) / hw;
        const thick = Math.max(1, Math.round(depthMax * (1 - t ** 1.6)));
        const top = topY + (Math.abs(dx) <= 7 ? 0 : Math.round(vnoise2(dx / 4, i * 7.3, noiseSeed) * 1.4));   // flat under the house, ragged at the rim
        for (let k = 0; k < thick; k++) {
          const y = top + k, x = cx + dx;
          if (!world.inBounds(x, y)) continue;
          set(x, y, k === 0 ? T.grass : (k < 3 || rand() < 0.5 ? T.dirt : T.stone));
        }
      }
      const hx = cx - 4;
      buildHouse(hx, topY - 1, 9, 6, false);
      const chx = hx + 6, chy = topY - 2;
      set(chx, chy, T.chest);
      set(hx + 2, topY - 2, T.torch);
      set(hx + 4, topY - 5, T.lantern);
      // loot — deliberately better than the surface cabins, Terraria-style
      const prime = ['luckyHorseshoe', 'cloudInABottle', 'hermesBoots'][(rand() * 3) | 0];
      const items = [[prime, 1], ['goldBar', 3 + ((rand() * 4) | 0)], ['fallenStar', 2 + ((rand() * 3) | 0)],
        ['torch', 10 + ((rand() * 10) | 0)], ['lesserHealingPotion', 2 + ((rand() * 2) | 0)]];
      world.skyLoot.push({ tx: chx, ty: chy, items });
      if (world.chests) {
        const slots = world.chests.ensure(chx, chy);
        items.forEach(([id, count], k) => { slots[k] = { id, count }; });
      }
      world.skyIslands.push({ x: cx, y: topY, hw });
    }
  }

  // --- 9.8 herbs: ripe blooms on valid soil (species by biome / depth / soil, see structures.js) ---
  world.herbCounts = placeHerbs(world, rand, { forestBand });

  // --- 9.9 liquid sanity sweep: no liquid inside solid cells or man-made rooms --------------------------------------------
  for (const r of world.structureRects) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (world.inBounds(x, y)) world.liquid[y * w + x] = 0;
  for (let i = 0; i < world.liquid.length; i++) if (world.liquid[i] && TILES[world.tiles[i]].solid && !TILES[world.tiles[i]].platform) world.liquid[i] = 0;

  // --- 10. spawn ------------------------------------------------------------------------
  world.spawnX = mid;
  world.spawnY = surface[mid] - 3;
  onProgress(1, 'World ready');
  // everything is dirty once
  world.dirty.clear();
  const CH = 32;
  for (let cy = 0; cy < Math.ceil(h / CH); cy++)
    for (let cx = 0; cx < Math.ceil(w / CH); cx++)
      world.dirty.add(cy * 4096 + cx);
}
