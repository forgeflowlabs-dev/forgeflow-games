// Natural herb regrowth (v4.2 World). Herbs picked from the wild come back: every couple of seconds a few random spots near the
// player are tried, and a SPROUT is planted on legal soil (soil / depth rules come from items/herbs.js; the sprout ripens in
// entities/events.js tickHerbs when the bloom window is open). A patch never gets denser than MAX_NEAR of one species within 24 tiles,
// so an over-farmed field slowly refills but cannot be spammed into a carpet. Pure logic, no browser: unit-tested in selftest_world42.
import { T, TILES, W_ } from './world.js';
import { HERBS, sproutTile, bloomTile, soilOk } from '../items/herbs.js';

export const HERB_NATURE = { every: 120, attempts: 14, radiusX: 110, radiusY: 60, chance: 0.12, maxNear: 2, nearX: 24, nearY: 10 };

export class HerbNature {
  constructor(world, rnd = Math.random) {
    this.world = world; this.rnd = rnd;
    this.ids = Object.keys(HERBS);
    this.planted = 0;
  }

  // how many sprouts/blooms of `id` stand within the window around (tx,ty)
  countNear(id, tx, ty) {
    const w = this.world, sp = T[sproutTile(id)], bl = T[bloomTile(id)];
    let n = 0;
    for (let y = Math.max(0, ty - HERB_NATURE.nearY); y <= Math.min(w.h - 1, ty + HERB_NATURE.nearY); y++)
      for (let x = Math.max(0, tx - HERB_NATURE.nearX); x <= Math.min(w.w - 1, tx + HERB_NATURE.nearX); x++) {
        const t = w.tiles[y * w.w + x]; if (t === sp || t === bl) n++;
      }
    return n;
  }

  // try one spot; returns the herb id planted or null
  trySpot(tx, ty) {
    const w = this.world;
    if (!w.inBounds(tx, ty + 1) || w.tiles[ty * w.w + tx] !== T.air || w.liquid[ty * w.w + tx] > 0) return null;
    if (w.walls[ty * w.w + tx] === W_.woodWall) return null;
    const below = w.tiles[(ty + 1) * w.w + tx];
    if (!TILES[below].solid || TILES[below].platform) return null;
    for (const dy of [-1, -2]) if (!w.inBounds(tx, ty + dy) || TILES[w.tiles[(ty + dy) * w.w + tx]].solid) return null;   // room to grow
    const order = this.ids.slice().sort(() => this.rnd() - 0.5);
    for (const id of order) {
      if (!soilOk(id, below, ty, w.h)) continue;
      if (this.countNear(id, tx, ty) >= HERB_NATURE.maxNear) continue;
      w.setTile(tx, ty, T[sproutTile(id)]);
      this.planted++;
      return id;
    }
    return null;
  }

  tick(game) {
    if (game.tick % HERB_NATURE.every !== 0) return;
    const p = game.player; if (!p || p.dead) return;
    const w = this.world, ptx = (p.x / 16) | 0, pty = (p.y / 16) | 0;
    for (let k = 0; k < HERB_NATURE.attempts; k++) {
      if (this.rnd() > HERB_NATURE.chance) continue;                   // ~2 tries per 2 s window: a picked field refills over minutes
      const tx = ptx + (((this.rnd() * 2 - 1) * HERB_NATURE.radiusX) | 0), ty0 = pty + (((this.rnd() * 2 - 1) * HERB_NATURE.radiusY) | 0);
      if (tx < 2 || tx >= w.w - 2 || ty0 < 2 || ty0 >= w.h - 3) continue;
      // drop to the first floor below this random point (a floor within 12 tiles), so spots land on real ground, not mid-air
      let ty = ty0; while (ty < w.h - 2 && ty - ty0 < 12 && !TILES[w.tiles[(ty + 1) * w.w + tx]].solid) ty++;
      this.trySpot(tx, ty);
    }
  }
}
