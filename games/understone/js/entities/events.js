// v4.2 CONTENT - world systems driven from Combat.tick/draw (so no main.js edits are needed):
//   1. HERBS      grow / ripen / support-check / harvest bonus (js/items/herbs.js has the data)
//   2. PROCESSION the "Lantern Procession" night invasion: waves, progress bar, summon item + natural trigger, loot
//   3. COMET      original falling-star event: a comet crashes at night, leaving Starmetal ore + Comet Wisps
//   4. OVERLAYS   Nightsight / Seeker / Lodesight potion visuals, the invasion bar, the comet marker
// State that must survive a save lives in game.progress.events (progress is saved verbatim - no save-format change).

import { TILE, DAY_TICKS, NIGHT_TICKS, CYCLE_TICKS } from '../config.js';
import { T, TILES } from '../world/world.js';
import { isDay } from '../render/background.js';
import { Enemy, ENEMIES } from './enemy.js';
import { HERBS, herbOfTile, soilOk, bloomOpen, harvestBonus, paintHerb, paintAlchemyTable, sproutTile, bloomTile, ALCHEMY_TABLE_TILE } from '../items/herbs.js';

export const PROCESSION = {
  goal: 120,                 // points to fill the bar [T]
  captainAt: 0.8,            // the Pallid Captain marches in at 80% [T]
  spawnEvery: 75,            // ticks between spawns while under the cap [T]
  naturalChance: 0.25,       // per night, after the Cairnwarden has fallen, hp>=160, def>=8 [T]
  maxAlive: (wave) => Math.min(10, 4 + wave * 1.5 | 0),
  // wave 1..5 by progress fraction; weights per type
  waves: [
    { upTo: 0.20, mix: [['lanternWisp', 60], ['cairnPikeman', 40]] },
    { upTo: 0.45, mix: [['lanternWisp', 40], ['cairnPikeman', 35], ['bellringer', 25]] },
    { upTo: 0.70, mix: [['lanternWisp', 25], ['cairnPikeman', 30], ['bellringer', 25], ['standardBearer', 20]] },
    { upTo: 0.90, mix: [['cairnPikeman', 35], ['bellringer', 30], ['standardBearer', 20], ['lanternWisp', 15]] },
    { upTo: 9, mix: [['cairnPikeman', 40], ['bellringer', 30], ['standardBearer', 30]] },
  ],
};
export const COMET = { chanceAfterEye: 1 / 6, radius: 5, siteMinFromSpawn: 80, wispRange: 46, wispCap: 4, wispEvery: 260 };

const wrand = (list, r = Math.random()) => { const tot = list.reduce((a, x) => a + x[1], 0); let v = r * tot; for (const [id, w] of list) { v -= w; if (v <= 0) return id; } return list[0][0]; };

export class WorldEvents {
  constructor(game) {
    this.g = game;
    this.plants = new Set(); this._tilesRef = null;
    this.pro = { active: false, pts: 0, wave: 1, spawnAt: 0, captain: false, side: 1, done: false };
    this.site = null;                    // comet crash site {tx,ty,r,ore}
    this.cometSeen = -1; this.lastNight = -1; this.wispAt = 0; this._hooked = false;
    this.hint = null;
    this.injectSprites(game);
  }

  get st() { const p = (this.g.progress = this.g.progress ?? {}); return (p.events = p.events ?? {}); }

  // ---- sprites for the plant tiles (assets.furniture is the tile drawer's cross-style table) ---------------------------
  injectSprites(g) {
    const furn = g.assets?.furniture;
    if (!furn || typeof document === 'undefined') return;
    const make = (fn) => { const c = document.createElement('canvas'); c.width = 16; c.height = 16; fn(c.getContext('2d')); return c; };
    for (const id of Object.keys(HERBS)) {
      furn[sproutTile(id)] = make((c) => paintHerb(c, id, false));
      furn[bloomTile(id)] = make((c) => paintHerb(c, id, true));
    }
    furn[ALCHEMY_TABLE_TILE] = make(paintAlchemyTable);
  }

  hook(g) {
    if (this._hooked || !g.player) return;
    this._hooked = true;
    g.world.onTileChanged?.push((tx, ty) => {
      const k = ty * g.world.w + tx;
      if (herbOfTile(g.world.tiles[k])) this.plants.add(k); else this.plants.delete(k);
    });
    // harvest bonus: ripe plant -> extra herb + seeds so a patch replants itself
    g.player.onDig.push((tx, ty, info) => {
      if (!info?.name?.endsWith('Bloom')) return;
      const id = info.name.slice(0, -5);
      if (!HERBS[id]) return;
      const b = harvestBonus(id, Math.random);
      if (b.herb) g.drops?.spawnFromTile(tx, ty, id, b.herb);
      g.drops?.spawnFromTile(tx, ty, b.seed, b.seeds);
    });
  }

  scan(g) {
    const w = g.world, tiles = w.tiles;
    this._tilesRef = tiles; this.plants.clear();
    const ids = new Set(Object.keys(HERBS).flatMap((h) => [T[sproutTile(h)], T[bloomTile(h)]]));
    for (let i = 0; i < tiles.length; i++) if (ids.has(tiles[i])) this.plants.add(i);
  }

  // ---- 1. herbs --------------------------------------------------------------------------------------------------------
  tickHerbs(g, p) {
    if (g.tick % 300 !== 0) return;
    const w = g.world, day = isDay(g.tick);
    const ptx = p.x / TILE, pty = p.y / TILE;
    for (const k of [...this.plants]) {
      const tx = k % w.w, ty = (k / w.w) | 0;
      if (Math.abs(tx - ptx) > 140 || Math.abs(ty - pty) > 90) continue;     // only simulate near the player (cheap)
      const h = herbOfTile(w.tiles[k]);
      if (!h) { this.plants.delete(k); continue; }
      const below = w.tileAt(tx, ty + 1);
      if (below === T.air || !TILES[below].solid) {                           // support dug out from under it
        w.setTile(tx, ty, T.air);
        g.drops?.spawnFromTile(tx, ty, HERBS[h.id].seed, 1);
        continue;
      }
      if (h.stage === 'sprout' && soilOk(h.id, below, ty, w.h) && bloomOpen(h.id, day) && Math.random() < HERBS[h.id].grow) {
        w.setTile(tx, ty, T[bloomTile(h.id)]);
        g.fx?.sparks(tx * TILE + 8, ty * TILE + 8, HERBS[h.id].color, 4);
      }
    }
  }

  // ---- 2. Lantern Procession -------------------------------------------------------------------------------------------
  startProcession(g) {
    if (this.pro.active) { g.announce?.('The procession is already on the march.'); return false; }
    if (isDay(g.tick)) { g.announce?.('The lantern only lights after dusk...'); return false; }
    if (g.enemies.some((e) => e.boss)) return false;
    this.begin(g, true);
    return true;
  }
  begin(g, summoned) {
    Object.assign(this.pro, { active: true, pts: 0, wave: 1, spawnAt: g.tick + 180, captain: false, done: false, side: Math.random() < 0.5 ? -1 : 1 });
    this.sync();
    g.announce?.(summoned ? 'The Lantern Procession marches!' : 'Lanterns glow on the horizon... the Lantern Procession approaches!');
    g.fx?.addTrauma(0.3);
  }
  sync() { this.st.procession = { active: this.pro.active, pts: this.pro.pts, wave: this.pro.wave, captain: this.pro.captain, side: this.pro.side }; }
  restore() {
    const s = this.st.procession;
    if (s?.active && !this.pro.active) Object.assign(this.pro, s, { spawnAt: 0 });
  }
  quiet() { return this.pro.active; }                   // Spawner skips its natural rolls while the procession is on

  waveFor(frac) { return PROCESSION.waves.findIndex((w) => frac < w.upTo) + 1; }

  spawnInvader(g, type, p) {
    const w = g.world;
    const tx = Math.floor(p.x / TILE) + this.pro.side * (44 + ((Math.random() * 10) | 0));
    if (tx < 4 || tx > w.w - 4) return false;
    const surfaceY = w.surface?.[tx];
    if (surfaceY == null) return false;
    const flyer = ENEMIES[type].ai === 'flyer';
    // stay on the surface band the player is on (the march follows the player underground only by walking)
    const ty = Math.min(surfaceY, Math.floor(p.y / TILE) + 6);
    const e = new Enemy(type, tx * TILE + TILE / 2, (flyer ? ty - 8 : ty) * TILE);
    e.invader = true; e.aggro = true; e.aggroTimer = 9999;
    g.enemies.push(e);
    return e;
  }

  tickProcession(g, p) {
    const P = this.pro;
    if (!P.active) return;
    if (isDay(g.tick)) { P.active = false; this.sync(); g.announce?.('The procession fades with the dawn.'); for (const e of g.enemies) if (e.def.invader) e.despawn = true; return; }
    if (p.dead) return;
    // aura: any Standard-Bearer within 14 tiles hardens its marchers (+25% damage) - kill the banner first
    const bearers = g.enemies.filter((e) => e.type === 'standardBearer' && e.hp > 0);
    for (const e of g.enemies) {
      if (!e.def.invader || e.type === 'standardBearer') continue;
      const near = bearers.some((b) => Math.abs(b.cx - e.cx) < 14 * TILE && Math.abs(b.cy - e.cy) < 8 * TILE);
      if (near && !e.buffed) { e.buffed = true; e.contactDamage = () => Math.round(e.def.dmg * 1.25); }
      else if (!near && e.buffed) { e.buffed = false; delete e.contactDamage; }
    }
    const frac = P.pts / PROCESSION.goal;
    P.wave = Math.min(5, this.waveFor(frac));
    const alive = g.enemies.filter((e) => e.def.invader && e.hp > 0);
    if (!P.captain && frac >= PROCESSION.captainAt) {
      P.captain = true;
      const c = this.spawnInvader(g, 'pallidCaptain', p);
      if (c) g.announce?.('The Pallid Captain leads the march!');
    }
    if (P.pts >= PROCESSION.goal && !alive.some((e) => e.type === 'pallidCaptain') && P.captain) return this.finishProcession(g, p);
    if (g.tick >= P.spawnAt && alive.length < PROCESSION.maxAlive(P.wave) && P.pts < PROCESSION.goal) {
      P.spawnAt = g.tick + PROCESSION.spawnEvery;
      let type = wrand(PROCESSION.waves[P.wave - 1].mix);
      const bearerCap = P.wave >= 4 ? 2 : 1;
      if (type === 'standardBearer' && bearers.length >= bearerCap) type = 'cairnPikeman';
      this.spawnInvader(g, type, p);
    }
    if (g.tick % 120 === 0) this.sync();
  }

  onEnemyDeath(g, e) {
    if (e.def.invader && this.pro.active) {
      this.pro.pts = Math.min(PROCESSION.goal, this.pro.pts + (e.def.pts ?? 1));
      if (e.type === 'pallidCaptain') this.pro.pts = PROCESSION.goal;
      this.sync();
    }
  }
  finishProcession(g, p) {
    const P = this.pro;
    P.active = false; P.done = true; this.sync();
    (g.progress.defeated = g.progress.defeated ?? {}).procession = true;
    g.announce?.('The Lantern Procession has been driven back!');
    g.inventory.money += 20000;
    g.drops?.spawn('lanternShard', 6, p.x, p.py - 10);
    g.drops?.spawn('pallidCloth', 6, p.x, p.py - 10);
    g.audio?.play('coins', { volume: 0.6 });
  }

  // ---- 3. comet ---------------------------------------------------------------------------------------------------------
  onBossDefeated(g, type) {
    if (['eaterHead', 'cairnwarden', 'sporemother'].includes(type)) { const c = (this.st.comet = this.st.comet ?? {}); if (!c.fell) c.pending = true; }
  }
  tickComet(g, p) {
    const c = (this.st.comet = this.st.comet ?? {});
    const cyc = g.tick % CYCLE_TICKS, night = cyc >= DAY_TICKS;
    const nightIdx = Math.floor(g.tick / CYCLE_TICKS);
    if (night && this.lastNight !== nightIdx) {
      this.lastNight = nightIdx;
      this.cometTonight = !!c.pending || (g.progress?.defeated?.eyeOfCthulhu && Math.random() < COMET.chanceAfterEye);
    }
    if (!night) this.cometTonight = false;
    // lands at midnight so the player has time to notice it
    if (this.cometTonight && cyc >= DAY_TICKS + NIGHT_TICKS / 2) {
      this.cometTonight = false;
      const site = this.landComet(g);
      if (site) { c.pending = false; c.fell = (c.fell ?? 0) + 1; }
    }
    if (this.site && g.tick % 300 === 0) this.site.ore = this.countOre(g, this.site);
    if (this.site?.ore > 8 && !p.dead && g.tick >= this.wispAt) {
      this.wispAt = g.tick + COMET.wispEvery;
      const near = Math.abs(p.x / TILE - this.site.tx) < COMET.wispRange && Math.abs(p.y / TILE - this.site.ty) < 40;
      if (near && g.enemies.filter((e) => e.type === 'cometWisp').length < COMET.wispCap) {
        const a = Math.random() * Math.PI * 2;
        const e = new Enemy('cometWisp', p.x + Math.cos(a) * 36 * TILE, p.y - 6 * TILE + Math.sin(a) * 10 * TILE);
        if (!g.world.isSolid(Math.floor(e.cx / TILE), Math.floor(e.cy / TILE))) g.enemies.push(e);
      }
    }
  }
  countOre(g, s) {
    let n = 0;
    for (let y = s.ty - 8; y <= s.ty + 10; y++) for (let x = s.tx - 10; x <= s.tx + 10; x++) if (g.world.tileAt(x, y) === T.starmetalOre) n++;
    return n;
  }
  structureNear(w, tx, ty, r) {
    const bad = new Set([T.wood, T.plankWall, T.chest, T.door, T.doorOpen, T.bed, T.workbench, T.stoneBrick, T.demonAltar, T.lifeCrystal]);
    for (let y = ty - r; y <= ty + r; y++) for (let x = tx - r; x <= tx + r; x++) if (bad.has(w.tileAt(x, y))) return true;
    return false;
  }
  // pick a surface site away from spawn / structures / ocean, carve a bowl, fill it with Starmetal Ore
  landComet(g, forceTx = null) {
    const w = g.world, R = COMET.radius;
    const oceanW = (w.biomes?.oceanW ?? 80) + 40;
    for (let attempt = 0; attempt < 60; attempt++) {
      const tx = forceTx ?? (oceanW + ((Math.random() * (w.w - 2 * oceanW)) | 0));
      if (forceTx == null && Math.abs(tx - (w.spawnX ?? w.w / 2)) < COMET.siteMinFromSpawn) continue;
      const ty = w.surface?.[tx];
      if (!ty || this.structureNear(w, tx, ty, 14)) { if (forceTx != null) return null; continue; }
      for (let y = ty - R - 1; y <= ty + R + 2; y++) for (let x = tx - R - 2; x <= tx + R + 2; x++) {
        if (!w.inBounds(x, y)) continue;
        const d = Math.hypot(x - tx, y - (ty + 1));
        if (d <= R) w.setTile(x, y, (y >= ty + 2 && d > 1.2 && d <= R - 0.5) ? T.starmetalOre : (y >= ty + 1 && d <= R - 0.5 ? T.starmetalOre : T.air));
        else if (d <= R + 1.6 && y >= ty && Math.random() < 0.7) w.setTile(x, y, T.starmetalOre);
      }
      this.site = { tx, ty, r: R, ore: 0 }; this.site.ore = this.countOre(g, this.site);
      const sc = (this.st.comet = this.st.comet ?? {}); sc.site = { tx, ty };
      g.announce?.(`A comet has crashed to the ${tx < w.w / 2 ? 'west' : 'east'}! Starmetal ore glows where it fell.`);
      g.fx?.addTrauma(0.4);
      return this.site;
    }
    return null;
  }

  // ---- driver ------------------------------------------------------------------------------------------------------------
  tick(g, p) {
    this.hook(g);
    if (this._tilesRef !== g.world.tiles) { this.scan(g); this.restore(); }
    if (!this.site) { const s = this.st.comet?.site; if (s) this.site = { tx: s.tx, ty: s.ty, r: COMET.radius, ore: this.countOre(g, s) }; }
    this.tickHerbs(g, p);
    // natural procession at nightfall (after the Cairnwarden): same night-index guard as the blood-moon roll
    const night = !isDay(g.tick), idx = Math.floor(g.tick / CYCLE_TICKS);
    if (night && this._proNight !== idx) {
      this._proNight = idx;
      if (!this.pro.active && g.progress?.defeated?.cairnwarden && p.hpMax >= 160 && g.inventory.defense() >= 8 && !g.bloodMoon && !g.enemies.some((e) => e.boss) && Math.random() < PROCESSION.naturalChance) this.begin(g, false);
    }
    this.tickProcession(g, p);
    this.tickComet(g, p);
  }

  // ---- overlays (drawn above lighting from Combat.draw) -----------------------------------------------------------------
  draw(ctx, camera, alpha) {
    const g = this.g, p = g.player;
    if (!p) return;
    const [ox, oy] = camera.frameOrigin(alpha), z = camera.zoom;
    const fx = g.inventory?.accessoryEffects?.() ?? {};
    const px = (p.x - ox) * z, py = (p.y - oy) * z;
    if (fx.nightVision) {
      const r = 15 * TILE * z, gr = ctx.createRadialGradient(px, py, r * 0.1, px, py, r);
      gr.addColorStop(0, 'rgba(190,210,255,0.34)'); gr.addColorStop(1, 'rgba(190,210,255,0)');
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = gr; ctx.fillRect(px - r, py - r, r * 2, r * 2); ctx.restore();
    }
    if (fx.hunter) {
      ctx.save(); ctx.strokeStyle = 'rgba(255,90,70,0.9)'; ctx.fillStyle = 'rgba(255,90,70,0.9)'; ctx.lineWidth = 1.5 * z;
      for (const e of g.enemies) {
        if (Math.abs(e.cx - p.x) > 52 * TILE || Math.abs(e.cy - p.y) > 32 * TILE) continue;
        const sx = (e.cx - ox) * z, sy = (e.cy - oy) * z;
        ctx.strokeRect(sx - e.w * z / 2 - 2 * z, sy - e.h * z / 2 - 2 * z, e.w * z + 4 * z, e.h * z + 4 * z);
      }
      ctx.restore();
    }
    if (fx.spelunker) {
      ctx.save(); const t = g.tick, w = g.world, ptx = Math.floor(p.x / TILE), pty = Math.floor(p.y / TILE);
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(t * 0.12);
      for (let y = pty - 24; y <= pty + 24; y++) for (let x = ptx - 40; x <= ptx + 40; x++) {
        const id = w.tileAt(x, y); if (!id) continue;
        const info = TILES[id];
        if (/Ore$|^demonite$|^lifeCrystal$|^chest$/.test(info.name) || info.name === 'hellstone') {
          ctx.strokeStyle = info.name === 'chest' ? '#ffe070' : '#ffffff'; ctx.lineWidth = 1.5 * z;
          ctx.strokeRect((x * TILE - ox) * z + 1, (y * TILE - oy) * z + 1, TILE * z - 2, TILE * z - 2);
        }
      }
      ctx.restore();
    }
    for (const e of g.enemies) if (e.drawOverlay) e.drawOverlay(ctx, camera, alpha);
    // buffed marchers get a gold marker
    if (this.pro.active) for (const e of g.enemies) if (e.buffed) { ctx.fillStyle = '#ffd24a'; ctx.fillRect((e.cx - ox) * z - 2 * z, (e.y - oy) * z - 12 * z, 4 * z, 4 * z); }
    // invasion bar (top centre, below the boss bar slot)
    if (this.pro.active) {
      const W = Math.min(300, ctx.canvas.width * 0.5), x = (ctx.canvas.width - W) / 2, y = 64, f = Math.min(1, this.pro.pts / PROCESSION.goal);
      ctx.save();
      ctx.fillStyle = 'rgba(10,8,20,0.7)'; ctx.fillRect(x - 6, y - 22, W + 12, 40);
      ctx.fillStyle = '#ffd890'; ctx.font = '600 12px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`Lantern Procession  -  Wave ${this.pro.wave}${this.pro.captain ? '  -  the Captain marches' : ''}`, ctx.canvas.width / 2, y - 6);
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x, y, W, 8);
      ctx.fillStyle = '#ffb040'; ctx.fillRect(x, y, W * f, 8);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.strokeRect(x + 0.5, y + 0.5, W, 8);
      ctx.restore();
    }
  }
}
