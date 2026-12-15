// Understone water / liquid audit (v4.2 World lane).  Library + CLI:
//   node games/understone/water_audit.mjs [seedCount=24] [width=3400]   -> prints a per-defect table across seeds, exit 1 if any defect
// Generates worlds exactly like the game (generateWorld -> Liquids.settleAll(40) -> N live ticks) and maps liquid tiles vs terrain.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));
const { World, T, TILES, W_ } = await imp('js/world/world.js');
const { generateWorld } = await imp('js/world/worldgen.js');
const { Liquids } = await imp('js/world/liquids.js');

export const DEFECTS = ['inSolid', 'airborne', 'spill', 'inStructure', 'wrongBiome', 'skyWater', 'shallowLava', 'obsidianSeal'];

const blocks = (world, x, y) => {
  if (!world.inBounds(x, y)) return true;
  const i = TILES[world.tiles[y * world.w + x]];
  return i.solid && !i.platform;
};

// biome of a column from world.biomes (set by worldgen)
export function biomeAt(world, x) {
  const b = world.biomes; if (!b) return 'forest';
  const inR = (rs) => rs.some(([a, c]) => x >= a && x < c);
  if (x < b.oceanW + 8 || x >= world.w - b.oceanW - 8) return 'ocean';
  if (inR(b.desert)) return 'desert';
  if (inR(b.snow)) return 'snow';
  if (inR(b.graveyard)) return 'graveyard';
  return 'forest';
}

// rectangles that are man-made (house interiors, mining town, vault, sky houses); worldgen registers them in world.structureRects
export function inStructure(world, x, y) {
  for (const r of world.structureRects ?? []) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return true;
  return world.walls[y * world.w + x] === W_.woodWall;
}

export function auditWater(world, { sample = 6 } = {}) {
  const { w, h } = world;
  const found = Object.fromEntries(DEFECTS.map((d) => [d, []]));
  const push = (d, x, y, extra = '') => { if (found[d].length < 200) found[d].push({ x, y, extra }); else found[d].overflow = (found[d].overflow ?? 0) + 1; found[d].n = (found[d].n ?? 0) + 1; };
  const count = (d) => found[d].n ?? found[d].length;
  // column "sky open": no solid cell above (so rain would reach it)
  const skyTop = new Int16Array(w);
  for (let x = 0; x < w; x++) { let y = 0; while (y < h && !blocks(world, x, y)) y++; skyTop[x] = y; }
  const lavaMinY = Math.floor(h * 0.45);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, amt = world.liquid[i];
    if (amt === 0) continue;
    const type = world.liquidType[i];
    if (blocks(world, x, y)) { push('inSolid', x, y, `tile=${TILES[world.tiles[i]].name}`); continue; }
    // airborne: open below, nothing underneath to hold it (or different liquid is handled by crossContact)
    if (y + 1 < h && !blocks(world, x, y + 1)) {
      const bi = i + w;
      if (world.liquid[bi] < 255 && (world.liquid[bi] === 0 || world.liquidType[bi] === type)) push('airborne', x, y, `amt=${amt} below=${world.liquid[bi]}`);
    } else if (amt >= 8) {
      // resting on a floor: should not leave an open, empty side neighbour (it would spill)
      for (const dx of [-1, 1]) {
        const nx = x + dx;
        if (!blocks(world, nx, y) && world.liquid[y * w + nx] === 0) { push('spill', x, y, `amt=${amt} dx=${dx}`); break; }
      }
    }
    if (inStructure(world, x, y)) push('inStructure', x, y, `type=${type}`);
    const open = skyTop[x] >= y;
    if (type === 0 && open) {
      const b = biomeAt(world, x);
      if (b === 'desert' || b === 'snow' || b === 'graveyard') push('wrongBiome', x, y, b);
      // sky water: an open-air lake above the normal surface line (not ocean)
      if (b !== 'ocean' && y < world.surface[x] - 1) push('skyWater', x, y, `surface=${world.surface[x]}`);
    }
    if (type === 1 && y < lavaMinY && y < h * 0.7) push('shallowLava', x, y);
  }
  // water sitting directly against lava (should have turned to obsidian): cell-level adjacency check
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x;
    if (world.liquid[i] >= 32 && world.liquid[i + 1] >= 32 && world.liquidType[i] !== world.liquidType[i + 1]) push('obsidianSeal', x, y, 'water|lava touching');
  }
  const summary = {}; for (const d of DEFECTS) summary[d] = count(d);
  return { summary, found };
}

export function buildWorld(seed, width = 3400, { settle = 40, ticks = 600 } = {}) {
  const world = new World(width, 600, seed);
  const liquids = new Liquids(world);
  generateWorld(world, () => {});
  liquids.settleAll(settle);
  for (let t = 0; t < ticks; t++) liquids.tick();
  return { world, liquids };
}

// does the liquid ever stop moving? run `ticks` live ticks, return active-set size + total volume drift
export function settleProbe(world, liquids, ticks = 3000) {
  const vol = () => { let s = 0; for (let i = 0; i < world.liquid.length; i++) s += world.liquid[i]; return s; };
  const v0 = vol(), a0 = liquids.active.length;
  for (let t = 0; t < ticks; t++) liquids.tick();
  return { active0: a0, active1: liquids.active.length, vol0: v0, vol1: vol() };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const n = +(process.argv[2] ?? 24), width = +(process.argv[3] ?? 3400);
  const totals = Object.fromEntries(DEFECTS.map((d) => [d, 0]));
  let bad = 0;
  console.log(`seed  ${DEFECTS.map((d) => d.padStart(12)).join('')}   unsettled(active after 3000t)`);
  for (let s = 1; s <= n; s++) {
    const seed = s * 7919 + 13;
    const { world, liquids } = buildWorld(seed, width);
    const { summary, found } = auditWater(world);
    const pr = settleProbe(world, liquids, 1500);
    for (const d of DEFECTS) totals[d] += summary[d];
    const any = DEFECTS.some((d) => summary[d] > 0);
    if (any) bad++;
    console.log(`${String(seed).padStart(6)} ${DEFECTS.map((d) => String(summary[d]).padStart(12)).join('')}   ${pr.active1}`);
    if (process.env.DETAIL && any) for (const d of DEFECTS) if (summary[d]) console.log('   ', d, found[d].slice(0, 5).map((f) => `(${f.x},${f.y}) ${f.extra}`).join(' | '));
  }
  console.log('TOTAL', JSON.stringify(totals), `worlds with defects: ${bad}/${n}`);
  process.exit(bad ? 1 : 0);
}
