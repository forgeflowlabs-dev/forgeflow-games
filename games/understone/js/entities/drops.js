// World item drops: physics-simulated pickups with magnet attraction.
// Terraria feel: items pop out with a small random velocity, settle on ground,
// fly to the player when close (grab range ~2.5 tiles after a short delay).

import { TILE, PHYS } from '../config.js';
import { moveEntity } from './physics.js';
import { ITEMS } from '../items/items.js';
import { itemIcon } from '../core/assets.js';

const GRAB_RANGE = 2.5 * TILE;
const MAGNET_SPEED = 5;
const PICKUP_DELAY = 30;     // ticks before it can be grabbed
const LIFETIME = 60 * 60 * 5; // 5 min despawn
const MAX_DROPS = 300;        // hard cap: oldest drop evicted (bomb/pot/crate spam must not tank the tick)

export class Drops {
  constructor(world) {
    this.world = world;
    this.items = [];
    this.onPickup = [];       // fn(itemId, count)
    this.onFull = [];         // fn(itemId) - an item is in reach but the pack has no room (throttled)
    this._fullAt = -1e9; this.t = 0;
  }

  spawn(itemId, count, px, py, burst = true) {
    if (!ITEMS[itemId] || count <= 0) return;
    if (this.items.length >= MAX_DROPS) this.items.shift();
    this.items.push({
      id: itemId, count,
      x: px - 6, y: py - 6, w: 12, h: 12,
      vx: burst ? (Math.random() - 0.5) * 3 : 0,
      vy: burst ? -2 - Math.random() * 1.5 : 0,
      age: 0,
    });
  }

  // spawn from a dug tile (top-left tile px coords)
  spawnFromTile(tx, ty, itemId, count = 1) {
    this.spawn(itemId, count, tx * TILE + TILE / 2, ty * TILE + TILE / 2);
  }

  tick(player, inventory) {
    const { world } = this;
    this.t++;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const d = this.items[i];
      d.age++;
      if (d.age > LIFETIME) { this.items.splice(i, 1); continue; }

      const dx = (player.x) - (d.x + d.w / 2);
      const dy = (player.y) - (d.y + d.h / 2);
      const dist = Math.hypot(dx, dy);

      if (!player.dead && d.age > PICKUP_DELAY && dist < GRAB_RANGE && !inventory.canFitAny(d.id)) {
        // pack is full for this item: do NOT magnet (it would call add() -> onChange every tick and rubber-band
        // the item through the player). Terraria leaves it on the ground; tell the player (throttled).
        if (this.t - this._fullAt > 180) { this._fullAt = this.t; for (const fn of this.onFull) fn(d.id); }
      }
      if (!player.dead && d.age > PICKUP_DELAY && dist < GRAB_RANGE && inventory.canFitAny(d.id)) {
        // magnet toward player
        const dd = dist || 1;                 // dist can be exactly 0 -> NaN position
        d.vx = (dx / dd) * MAGNET_SPEED;
        d.vy = (dy / dd) * MAGNET_SPEED;
        d.x += d.vx; d.y += d.vy;             // no tile collision while magneting
        if (dist < 14) {
          const before = d.count;
          const leftover = inventory.add(d.id, before);
          if (leftover < before) for (const fn of this.onPickup) fn(d.id, before - leftover);   // partial pickups notify too
          if (leftover === 0) this.items.splice(i, 1);
          else d.count = leftover;
        }
        continue;
      }

      // normal physics
      d.vy = Math.min(d.vy + PHYS.gravity * 0.7, 7);
      if (Math.abs(d.vx) > 0.02) d.vx *= 0.98; else d.vx = 0;
      moveEntity(world, d, {});
    }
  }

  draw(ctx, camera, alpha) {
    const [ox, oy] = camera.frameOrigin(alpha);
    const z = camera.zoom;
    for (const d of this.items) {
      const sx = (d.x - ox) * z, sy = (d.y - oy) * z;
      const bob = Math.sin((d.age + d.x) * 0.05) * 1.5 * z;
      const icon = itemIcon(d.id);
      if (icon) {
        ctx.imageSmoothingEnabled = false;
        const s = 14 * z;
        ctx.drawImage(icon, sx - (s - d.w * z) / 2, sy + bob - (s - d.h * z) / 2, s, s);
        // fallen stars twinkle
        if (d.id === 'fallenStar' && (d.age & 8)) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.5;
          ctx.drawImage(icon, sx - (s * 1.4 - d.w * z) / 2, sy + bob - (s * 1.4 - d.h * z) / 2, s * 1.4, s * 1.4);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
      } else {
        ctx.fillStyle = '#d8c878';
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(sx, sy + bob, d.w * z, d.h * z);
        ctx.strokeRect(sx + 0.5, sy + bob + 0.5, d.w * z, d.h * z);
      }
      if (d.count > 1) {
        ctx.fillStyle = '#fff';
        ctx.font = `${9 * z}px monospace`;
        ctx.fillText(d.count, sx + 1, sy + bob - 2);
      }
    }
  }
}
