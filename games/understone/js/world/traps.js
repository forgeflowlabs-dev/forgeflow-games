// v4.3 Dungeons: RUNTIME for the discovery structures (js/world/dungeons.js builds them; this file makes them live).
//   - traps (all telegraphed, all dodgeable, all weaker than the Cairn Vault's):
//       dart traps  (dartTrapL/R)  line-of-sight along their row, ~0.4 s wind-up flash, slow visible dart, 110-tick cooldown
//       lava spouts (lavaSpout)    ember glow for 0.6 s, then one drop falls straight down; a drop every ~3.5 s while you are near
//       pressure plates            'trap' = loose rocks in the ceiling fall 0.7 s after the plate sinks (dust + thud first),
//                                  'flood' = water spouts pour a limited volume after a rumble, 'switch' = a rune plate: all plates of a vault open its gate
//   - themed rosters (enemies placed when you come near, replaced after a cooldown) + a spawner theme hook (spawner.js: game.dungeonTheme)
//   - hints: motes drifting toward an undiscovered structure, a faint hum, a one-time message, a small map glimmer; entering it reveals its rooms on the map
//   - QA: game.qa.list() / find(kind) / tp(idOrKind) / dig(idOrKind) and ?dungeon=<kind> on the URL
// Pure-ish: `step(game)` only needs world, player, enemies, fx?, audio?, liquids?, map?, announce? (selftest_dungeons drives it with stubs).
import { TILE } from '../config.js';
import { T, TILES, W_ } from './world.js';
import './dungeontiles.js';
import { KINDS } from './dungeons.js';
import { Enemy } from '../entities/enemy.js';

export const TRAP = {
  dartRange: 15, dartWind: 24, dartCooldown: 110, dartSpeed: 3.2, dartDamage: 11,
  lavaPeriod: 210, lavaWind: 36, lavaDamage: 18, lavaRange: 24,
  rockDelay: 42, rockDamage: 22,
  floodDelay: 70, floodEvery: 8, floodOnWarn: true,
  rosterNear: 38, rosterCooldown: 18000, rosterMax: 14,
  hintRange: 72, soundRange: 46, senseRange: 26,
};

// enemies the spawner may pick while the player is inside / right next to a dungeon of that kind (theme hook for spawner.js)
export const THEME = {
  camp: ['skeleton', 'caveBat', 'zombie'], mine: ['spider', 'caveBat', 'skeleton'], fossil: ['giantWorm', 'caveBat', 'blueSlime'],
  crypt: ['skeleton', 'skeletonArcher', 'ghost', 'cursedSkull'], nest: ['spider', 'spider', 'giantBat'], grove: ['blueSlime', 'caveBat', 'motherSlime'],
  geode: ['caveBat', 'graniteElemental', 'blackSlime'], temple: ['ghost', 'skeleton', 'caveBat'], puzzle: ['skeleton', 'ghost', 'skeletonArcher'],
  forge: ['lavaSlime', 'fireImp', 'graniteElemental', 'hellbat'],
};

// ------------------------------------------------------------------------------------------------------------------------------
// SPRITES (16x16, drawn once; assets.furniture is the tile drawer's per-tile-name sprite table, same convention as the herb tiles)
function paint(name, c) {
  const px = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  const bricks = (base, mortar, hi, rows = 4) => {
    px(0, 0, 16, 16, base);
    for (let r = 0; r < 16; r += rows) { px(0, r, 16, 1, mortar); const off = (r / rows) % 2 ? 4 : 0; for (let x = off; x < 16 + 8; x += 8) px(x, r, 1, rows, mortar); px(1, r + 1, 14, 1, hi); }
    px(0, 15, 16, 1, mortar);
  };
  switch (name) {
    case 'cryptBrick': bricks('#5a5560', '#38343f', 'rgba(255,255,255,0.10)'); break;
    case 'templeBrick': bricks('#3f6a6a', '#27484a', 'rgba(160,255,230,0.12)'); px(7, 6, 2, 3, '#58e8c8'); break;
    case 'forgeBrick': bricks('#4d3b3b', '#2a1f20', 'rgba(255,140,80,0.10)'); px(3, 9, 5, 1, '#c8501e'); px(8, 10, 2, 1, '#ff8a3a'); break;
    case 'geodeShell': px(0, 0, 16, 16, '#6a5a78'); for (const [x, y] of [[2, 3], [10, 2], [6, 9], [12, 12], [3, 13]]) { px(x, y, 3, 2, '#9a86c8'); px(x, y, 1, 1, '#d8c8ff'); } break;
    case 'fossilBone': px(0, 0, 16, 16, '#d9ceb0'); px(0, 5, 16, 2, '#bdb08c'); px(0, 11, 16, 1, '#bdb08c'); px(5, 0, 1, 16, '#c8bc9c'); px(11, 3, 1, 10, '#efe6c8'); break;
    case 'crystalBlue': px(0, 0, 16, 16, '#2a5a8a'); c.fillStyle = '#7ad0ff'; c.beginPath(); c.moveTo(8, 1); c.lineTo(14, 8); c.lineTo(8, 15); c.lineTo(2, 8); c.fill(); px(6, 4, 2, 6, '#dff6ff'); break;
    case 'puzzleGate': px(0, 0, 16, 16, '#4a4030'); for (const x of [1, 5, 9, 13]) px(x, 0, 2, 16, '#b89a52'); px(0, 7, 16, 2, '#8a7438'); px(6, 6, 4, 4, '#7ad0c8'); break;
    case 'looseRock': px(0, 0, 16, 16, '#6e6259'); px(1, 1, 14, 14, '#85796f'); px(3, 2, 4, 2, '#a89c90'); c.strokeStyle = '#3a322c'; c.lineWidth = 1; c.beginPath(); c.moveTo(8, 1); c.lineTo(6, 6); c.lineTo(9, 9); c.lineTo(7, 15); c.stroke(); px(0, 15, 16, 1, '#4a423a'); break;
    case 'dartTrapL': case 'dartTrapR': { bricks('#615a63', '#38343f', 'rgba(255,255,255,0.08)'); const L = name === 'dartTrapL'; px(L ? 0 : 9, 6, 7, 4, '#16121a'); px(L ? 0 : 15, 7, 1, 2, '#c8381e'); px(L ? 6 : 9, 5, 1, 6, '#2a242e'); break; }
    case 'lavaSpout': bricks('#5a4034', '#2a1f20', 'rgba(255,140,80,0.10)'); px(5, 11, 6, 5, '#1a1210'); px(6, 13, 4, 3, '#ff8a3a'); px(7, 14, 2, 2, '#ffe08a'); break;
    case 'waterSpout': bricks('#3f6a6a', '#27484a', 'rgba(160,255,230,0.12)'); px(5, 11, 6, 5, '#0f2a30'); px(6, 13, 4, 3, '#58b8e8'); px(7, 14, 2, 2, '#dff6ff'); break;
    case 'pressurePlate': px(2, 12, 12, 3, '#c9a25a'); px(2, 12, 12, 1, '#e8cc8a'); px(3, 13, 1, 1, '#5a4020'); px(12, 13, 1, 1, '#5a4020'); px(1, 15, 14, 1, '#6a5028'); break;
    case 'pressurePlateDown': px(2, 14, 12, 1, '#8a7040'); px(1, 15, 14, 1, '#6a5028'); break;
    case 'switchPlate': px(2, 12, 12, 3, '#2a5a5a'); px(2, 12, 12, 1, '#7ad0c8'); px(6, 13, 4, 1, '#7ad0c8'); px(1, 15, 14, 1, '#1a3a3a'); c.globalAlpha = 0.35; px(3, 8, 10, 4, '#7ad0c8'); c.globalAlpha = 1; break;
    case 'switchPlateDown': px(2, 14, 12, 1, '#7ad0c8'); px(1, 15, 14, 1, '#1a3a3a'); c.globalAlpha = 0.4; px(3, 10, 10, 4, '#7affe8'); c.globalAlpha = 1; break;
    case 'runeSlab': px(2, 2, 12, 12, '#3a4048'); px(2, 2, 12, 1, '#5a6068'); px(7, 4, 2, 8, '#505868'); px(5, 6, 6, 2, '#505868'); break;
    case 'runeSlabLit': px(2, 2, 12, 12, '#2a4a4a'); px(2, 2, 12, 1, '#7ad0c8'); px(7, 4, 2, 8, '#7affe8'); px(5, 6, 6, 2, '#7affe8'); c.globalAlpha = 0.3; px(0, 0, 16, 16, '#7affe8'); c.globalAlpha = 1; break;
    case 'rustSpikes': for (let i = 0; i < 4; i++) { c.fillStyle = '#9a7a62'; c.beginPath(); c.moveTo(i * 4, 16); c.lineTo(i * 4 + 2, 5); c.lineTo(i * 4 + 4, 16); c.fill(); px(i * 4 + 2, 5, 1, 2, '#e0d0c0'); } px(0, 14, 16, 2, '#5a4a3a'); break;
    case 'rail': px(0, 13, 16, 1, '#a8a098'); px(0, 15, 16, 1, '#a8a098'); for (const x of [1, 6, 11]) px(x, 13, 3, 3, '#6a4a2a'); break;
    case 'minecart': px(2, 6, 12, 7, '#6a6a72'); px(2, 6, 12, 1, '#a0a0a8'); px(4, 8, 8, 3, '#8a5a30'); px(4, 13, 3, 3, '#2a2a30'); px(10, 13, 3, 3, '#2a2a30'); px(0, 15, 16, 1, '#a8a098'); break;
    case 'mineBeam': px(5, 0, 6, 16, '#7a5a38'); px(5, 0, 1, 16, '#9a7a50'); px(10, 0, 1, 16, '#4a3420'); px(7, 3, 2, 1, '#4a3420'); px(7, 10, 2, 1, '#4a3420'); break;
    case 'shroomStem': px(6, 0, 4, 16, '#c8d8e0'); px(6, 0, 1, 16, '#e8f4f8'); px(9, 0, 1, 16, '#8aa0a8'); break;
    case 'glowShroom': px(7, 8, 2, 8, '#c8d8e0'); c.fillStyle = '#58e0ff'; c.beginPath(); c.ellipse(8, 7, 7, 5, 0, Math.PI, 0); c.fill(); px(1, 7, 14, 2, '#2a98c0'); px(4, 4, 2, 2, '#dff8ff'); px(9, 3, 2, 2, '#dff8ff'); px(11, 5, 1, 1, '#fff'); break;
    case 'crystalCluster': for (const [x, h, col] of [[2, 7, '#8a6ad8'], [6, 12, '#b9a0ff'], [10, 9, '#9a80f0'], [13, 5, '#d8c8ff']]) { c.fillStyle = col; c.beginPath(); c.moveTo(x, 16); c.lineTo(x + 1.5, 16 - h); c.lineTo(x + 3, 16); c.fill(); } break;
    case 'templeLamp': px(6, 10, 4, 5, '#27484a'); px(5, 14, 6, 2, '#1a3a3c'); px(7, 5, 2, 5, '#58e8c8'); px(6, 7, 4, 2, '#a8fff0'); c.globalAlpha = 0.25; px(2, 1, 12, 12, '#58e8c8'); c.globalAlpha = 1; break;
    case 'sarcophagus': px(1, 6, 14, 10, '#8a8078'); px(1, 6, 14, 2, '#aaa098'); px(3, 9, 10, 1, '#5a544e'); px(7, 8, 2, 7, '#5a544e'); px(0, 15, 16, 1, '#4a443e'); break;
    case 'bonePile': px(2, 12, 12, 4, '#d8d0b8'); px(4, 10, 3, 3, '#efe6c8'); px(5, 10, 1, 1, '#2a2620'); px(6, 10, 1, 1, '#2a2620'); px(9, 9, 5, 2, '#d8d0b8'); px(11, 12, 4, 1, '#a8a088'); break;
    case 'tent': c.fillStyle = '#a07a50'; c.beginPath(); c.moveTo(0, 16); c.lineTo(8, 2); c.lineTo(16, 16); c.fill(); c.fillStyle = '#c09a6a'; c.beginPath(); c.moveTo(8, 2); c.lineTo(16, 16); c.lineTo(10, 16); c.fill(); px(6, 9, 4, 7, '#3a2a1a'); px(7, 0, 1, 3, '#6a4a2a'); break;
    case 'fossilSkull': px(3, 5, 11, 9, '#d9ceb0'); px(1, 9, 6, 5, '#d9ceb0'); px(5, 7, 3, 3, '#2a2620'); px(10, 11, 3, 2, '#bdb08c'); px(2, 13, 1, 2, '#efe6c8'); break;
    case 'eggSac': c.fillStyle = '#9acb8a'; c.beginPath(); c.ellipse(8, 11, 5, 5, 0, 0, Math.PI * 2); c.fill(); px(6, 9, 2, 2, '#d8ffc8'); px(9, 12, 2, 2, '#6a9a5a'); px(7, 3, 2, 3, '#dedede'); break;
    case 'forgeGlow': px(4, 11, 8, 5, '#2a1f20'); px(5, 12, 6, 3, '#c8501e'); px(6, 13, 4, 1, '#ffe08a'); c.globalAlpha = 0.3; px(2, 4, 12, 10, '#ff8a3a'); c.globalAlpha = 1; break;
    default: px(0, 0, 16, 16, TILES[T[name]]?.color ?? '#f0f');
  }
}
export const SPRITE_NAMES = ['cryptBrick', 'templeBrick', 'forgeBrick', 'geodeShell', 'fossilBone', 'crystalBlue', 'puzzleGate', 'looseRock', 'dartTrapL', 'dartTrapR', 'lavaSpout', 'waterSpout',
  'pressurePlate', 'pressurePlateDown', 'switchPlate', 'switchPlateDown', 'runeSlab', 'runeSlabLit', 'rustSpikes', 'rail', 'minecart', 'mineBeam', 'shroomStem', 'glowShroom', 'crystalCluster',
  'templeLamp', 'sarcophagus', 'bonePile', 'tent', 'fossilSkull', 'eggSac', 'forgeGlow'];

// ------------------------------------------------------------------------------------------------------------------------------
export class DungeonSystem {
  constructor(game) {
    this.g = game;
    this.world = game.world;
    this.darts = [];          // {x,y,vx,vy,life,kind,dmg}
    this.rocks = [];          // falling trap boulders {x,y,vy,w,h,hit}
    this.pending = [];        // delayed actions {at, fn}
    this.pours = [];          // flood spouts {x,y,left,next}
    this.trapState = new Map();   // "x,y" -> {phase,t}
    this.traps = [];          // nearby trap tiles (refreshed)
    this.lastScan = -999;
    this.rosterAt = new Map(); // "id:i" -> tick
    this.t = 0;
    this.injectSprites(game);
    game.dungeons = this;
    this.spawnEnemy = (type, x, y) => { try { const e = new Enemy(type, x, y); game.enemies?.push(e); return e; } catch (_) { return null; } };
    game.dungeonTheme = (tx, ty) => this.themeAt(tx, ty);
    game.qa = this.makeQA();
    this.urlKind = null;
    try { const q = new URLSearchParams(globalThis.location?.search ?? ''); this.urlKind = q.get('dungeon'); } catch (_) { /* node */ }
  }

  get list() { return this.world.structures?.dungeons ?? []; }

  injectSprites(g) {
    const furn = g.assets?.furniture;
    if (!furn || typeof document === 'undefined') return;
    for (const name of SPRITE_NAMES) {
      const cv = document.createElement('canvas'); cv.width = 16; cv.height = 16;
      paint(name, cv.getContext('2d'));
      furn[name] = cv;
    }
  }

  // ---- lookups ----------------------------------------------------------------------------------------------------------
  at(tx, ty, m = 0) { for (const d of this.list) if (tx >= d.x - m && tx < d.x + d.w + m && ty >= d.y - m && ty < d.y + d.h + m) return d; return null; }
  themeAt(tx, ty) {
    const d = this.at(tx, ty, 14); if (!d) return null;
    const pool = THEME[d.kind]; return pool ? pool[(Math.random() * pool.length) | 0] : null;
  }
  plateAt(tx, ty) { for (const d of this.list) for (const p of d.plates ?? []) if (p.x === tx && p.y === ty) return [d, p]; return null; }

  // ---- main tick --------------------------------------------------------------------------------------------------------
  tick() { this.step(this.g); }
  step(g) {
    const p = g.player; if (!p) return;
    const t = (this.t = (this.t ?? 0) + 1);
    if (this.urlKind && t > 30) { const k = this.urlKind; this.urlKind = null; this.g.qa.tp(k); }
    // delayed actions (rock fall, flood start)
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].at <= t) { const a = this.pending.splice(i, 1)[0]; a.fn(); }
    if (!p.dead) this.checkPlates(g);
    if (t - this.lastScan >= 15) { this.scanTraps(g); this.lastScan = t; }
    this.tickTraps(g, t);
    this.tickProjectiles(g);
    this.tickRocks(g);
    this.tickPours(g, t);
    if (t % 10 === 0) this.tickDungeons(g, t);
  }

  // ---- plates -----------------------------------------------------------------------------------------------------------
  checkPlates(g) {
    const p = g.player, w = this.world;
    const row = Math.floor((p.py + p.h - 1) / TILE);
    for (let tx = Math.floor(p.px / TILE); tx <= Math.floor((p.px + p.w - 1) / TILE); tx++) {
      const id = w.tileAt(tx, row);
      if (id !== T.pressurePlate && id !== T.switchPlate) continue;
      const hit = this.plateAt(tx, row); if (!hit) continue;
      this.press(g, hit[0], hit[1]);
    }
  }
  press(g, d, pl) {
    const w = this.world, t = this.t;
    const isSwitch = pl.kind === 'switch';
    w.setTile(pl.x, pl.y, isSwitch ? T.switchPlateDown : T.pressurePlateDown);
    g.audio?.play?.('thud', { volume: 0.5, rate: 0.7 });
    g.fx?.sparks?.(pl.x * TILE + 8, pl.y * TILE + 12, '#e8cc8a', 6);
    if (isSwitch) {
      if (pl.slab) w.setTile(pl.slab[0], pl.slab[1], T.runeSlabLit);
      const all = d.plates.filter((q) => q.kind === 'switch');
      const done = all.filter((q) => w.tileAt(q.x, q.y) === T.switchPlateDown).length;
      if (pl.rocks) this.armRocks(g, pl.rocks, 'The ceiling shudders...');
      if (done >= all.length) this.openGate(g, d, all[0]);
      else g.announce?.(`A rune glows (${done}/${all.length}).`);
    } else if (pl.kind === 'flood') {
      g.announce?.('Water rushes behind the walls!');
      for (const [sx, sy] of pl.targets) { g.fx?.spawn?.(9, sx * TILE + 8, (sy - 1) * TILE + 12, 0, 0.3, 40, 2, '#58b8e8'); }
      this.pending.push({ at: t + TRAP.floodDelay, fn: () => { for (const [sx, sy] of pl.targets) this.pours.push({ x: sx, y: sy, left: pl.volume ?? 30, next: 0 }); } });
    } else {
      this.armRocks(g, pl.targets, 'Click... the ceiling groans!');
    }
  }
  armRocks(g, cells, msg) {
    const t = this.t;
    if (msg) g.announce?.(msg);
    for (const [x, y] of cells) { g.fx?.sparks?.(x * TILE + 8, y * TILE + 14, '#b8a898', 4); }
    this.pending.push({ at: t + Math.round(TRAP.rockDelay / 2), fn: () => { for (const [x, y] of cells) g.fx?.digDust?.(x * TILE + 8, y * TILE + 14, '#8a7a6a'); g.audio?.play?.('thud', { volume: 0.5, rate: 0.5 }); } });
    this.pending.push({ at: t + TRAP.rockDelay, fn: () => {
      for (const [x, y] of cells) if (this.world.tileAt(x, y) === T.looseRock) { this.world.setTile(x, y, T.air); this.rocks.push({ x: x * TILE + 1, y: y * TILE + 1, vy: 0.5, w: TILE - 2, h: TILE - 2, hit: false }); }
    } });
  }
  openGate(g, d, first) {
    const w = this.world;
    const gate = first?.gate ?? d.plates.find((q) => q.gate)?.gate ?? [];
    let n = 0;
    for (const [gx, gy, gw, gh] of gate) for (let y = gy; y < gy + gh; y++) for (let x = gx; x < gx + gw; x++) if (w.tileAt(x, y) === T.puzzleGate) { w.setTile(x, y, T.air); n++; g.fx?.sparks?.(x * TILE + 8, y * TILE + 8, '#7affe8', 3); }
    if (n) { g.announce?.('The rune gate grinds open.'); g.audio?.play?.('powerup', { volume: 0.7, rate: 0.7 }); }
    d.gateOpen = true;
    return n;
  }

  // ---- dart traps + lava spouts ----------------------------------------------------------------------------------------------
  scanTraps(g) {
    const p = g.player, w = this.world;
    const cx = Math.floor((p.px + p.w / 2) / TILE), cy = Math.floor(p.py / TILE);
    const out = [];
    for (let y = Math.max(0, cy - 26); y <= Math.min(w.h - 1, cy + 26); y++) for (let x = Math.max(0, cx - 40); x <= Math.min(w.w - 1, cx + 40); x++) {
      const id = w.tiles[y * w.w + x];
      if (id === T.dartTrapL || id === T.dartTrapR || id === T.lavaSpout) out.push([x, y, id]);
    }
    this.traps = out;
  }
  losClear(x0, y0, x1) {   // along row y0 from tile x0 toward x1 (exclusive of the trap tile itself)
    const w = this.world, s = Math.sign(x1 - x0);
    for (let x = x0 + s; x !== x1; x += s) if (w.isSolid(x, y0)) return false;
    return true;
  }
  tickTraps(g, t) {
    const p = g.player; if (p.dead) return;
    const pcx = p.px + p.w / 2, pcy = p.py + p.h / 2;
    for (const [x, y, id] of this.traps) {
      const key = `${x},${y}`; let st = this.trapState.get(key); if (!st) { st = { phase: 'idle', at: t - ((x * 7 + y * 13) % TRAP.lavaPeriod) }; this.trapState.set(key, st); }
      if (id === T.lavaSpout) {
        if (Math.abs(pcx - (x * TILE + 8)) > TRAP.lavaRange * TILE || Math.abs(pcy - y * TILE) > 20 * TILE) continue;
        const age = t - st.at;
        if (age >= TRAP.lavaPeriod - TRAP.lavaWind && age % 4 === 0) g.fx?.ember?.(x * TILE + 8, (y + 1) * TILE - 2, '#ff8a3a');       // wind-up: embers gather
        if (age >= TRAP.lavaPeriod) { st.at = t; this.darts.push({ x: x * TILE + 8, y: (y + 1) * TILE + 2, vx: 0, vy: 0.6, g: 0.1, life: 160, kind: 'lava', dmg: TRAP.lavaDamage }); }
        continue;
      }
      // dart trap
      const left = id === T.dartTrapL, mx = x * TILE + 8 + (left ? -9 : 9), my = y * TILE + 8;
      if (st.phase === 'wind') {
        if (t - st.at === Math.floor(TRAP.dartWind / 2)) g.fx?.sparks?.(mx, my, '#ff5a3a', 3);
        if (t - st.at >= TRAP.dartWind) { this.darts.push({ x: mx, y: my, vx: (left ? -1 : 1) * TRAP.dartSpeed, vy: 0, life: 200, kind: 'dart', dmg: TRAP.dartDamage }); g.audio?.play?.('thud', { volume: 0.25, rate: 2 }); st.phase = 'cool'; st.at = t; }
        continue;
      }
      if (st.phase === 'cool') { if (t - st.at >= TRAP.dartCooldown) st.phase = 'idle'; continue; }
      const dx = pcx - mx;
      if (Math.sign(dx) !== (left ? -1 : 1) || Math.abs(dx) > TRAP.dartRange * TILE || Math.abs(pcy - my) > 20) continue;
      if (!this.losClear(x, y, Math.floor(pcx / TILE))) continue;
      st.phase = 'wind'; st.at = t; g.fx?.sparks?.(mx, my, '#ffd75a', 5);
    }
  }
  tickProjectiles(g) {
    const p = g.player, w = this.world;
    for (let i = this.darts.length - 1; i >= 0; i--) {
      const d = this.darts[i];
      d.life--; if (d.g) d.vy += d.g;
      d.x += d.vx; d.y += d.vy;
      const tx = Math.floor(d.x / TILE), ty = Math.floor(d.y / TILE);
      if (d.life <= 0 || w.isSolid(tx, ty)) { if (d.kind === 'lava') g.fx?.sparks?.(d.x, d.y, '#ff8a3a', 5); this.darts.splice(i, 1); continue; }
      if (d.kind === 'lava' && w.liquid[ty * w.w + tx] > 0) { this.darts.splice(i, 1); continue; }
      if (!p.dead && d.x > p.px && d.x < p.px + p.w && d.y > p.py && d.y < p.py + p.h) {
        const def = p.getDefense ? p.getDefense() : 0;
        if (p.hurt(Math.max(1, Math.floor(d.dmg - def * 0.5)), d.x)) this.darts.splice(i, 1);
      }
    }
  }
  tickRocks(g) {
    const p = g.player, w = this.world;
    for (let i = this.rocks.length - 1; i >= 0; i--) {
      const r = this.rocks[i];
      r.vy = Math.min(r.vy + 0.4, 9); r.y += r.vy;
      const bx = Math.floor((r.x + r.w / 2) / TILE), by = Math.floor((r.y + r.h) / TILE);
      if (!p.dead && !r.hit && r.x < p.px + p.w && r.x + r.w > p.px && r.y < p.py + p.h && r.y + r.h > p.py) { r.hit = true; p.hurt(TRAP.rockDamage, r.x + r.w / 2); }
      if (w.isSolid(bx, by) || w.isPlatform(bx, by) || r.y > w.h * TILE) {
        g.fx?.digDust?.(r.x + 7, r.y + 12, '#8a7a6a'); g.fx?.sparks?.(r.x + 7, r.y + 12, '#b8a898', 4); g.audio?.play?.('thud', { volume: 0.5, rate: 0.8 });
        this.rocks.splice(i, 1);
      }
    }
  }
  tickPours(g, t) {
    const w = this.world;
    for (let i = this.pours.length - 1; i >= 0; i--) {
      const s = this.pours[i];
      if (t < s.next) continue;
      if (s.left <= 0) { this.pours.splice(i, 1); continue; }
      const idx = (s.y) * w.w + s.x;
      if (!w.isSolid(s.x, s.y) && w.liquid[idx] < 255) {
        w.liquid[idx] = 255; w.liquidType[idx] = 0; g.liquids?.wake?.(s.x, s.y); s.left--;
        g.fx?.splash?.(s.x * TILE + 8, s.y * TILE + 4, 0, 1, 0.4);
      }
      s.next = t + TRAP.floodEvery;
    }
  }

  // ---- per-dungeon: roster, hints, discovery ----------------------------------------------------------------------------------------
  tickDungeons(g, t) {
    const p = g.player, w = this.world; if (p.dead) return;
    const ptx = Math.floor((p.px + p.w / 2) / TILE), pty = Math.floor((p.py + p.h / 2) / TILE);
    for (const d of this.list) {
      const dx = (d.cx ?? d.x + d.w / 2) - ptx, dy = (d.cy ?? d.y + d.h / 2) - pty;
      const dist = Math.hypot(dx, dy * 1.4);
      const inside = ptx >= d.x && ptx < d.x + d.w && pty >= d.y && pty < d.y + d.h;
      if (!d.found) {
        if (inside && this.insideRoom(d, ptx, pty)) this.discover(g, d);
        else if (dist < TRAP.hintRange) this.hint(g, d, t, dist, dx, dy);
      }
      if (dist < TRAP.rosterNear + d.w / 2) this.roster(g, d, t);
    }
  }
  insideRoom(d, tx, ty) {      // standing in an open cell that carries THIS structure's own backing wall = you are inside its rooms (a natural cave crossing the box does not count)
    return !TILES[this.world.tileAt(tx, ty)].solid && this.world.wallAt(tx, ty) === W_[KINDS[d.kind]?.wall];
  }
  discover(g, d) {
    d.found = true;
    const total = this.list.length, n = this.list.filter((q) => q.found).length;
    g.announce?.(`Discovered: ${d.name}  (${n}/${total})`);
    g.audio?.play?.('powerup', { volume: 0.55, rate: 0.85 });
    g.map?.reveal?.(Math.round(d.cx ?? d.x + d.w / 2), Math.round(d.cy ?? d.y + d.h / 2), Math.ceil(d.w * 0.75), Math.ceil(d.h * 0.75), true);
  }
  hint(g, d, t, dist, dx, dy) {
    const p = g.player, near = 1 - dist / TRAP.hintRange;
    // motes drifting toward the structure (on screen, through the rock)
    if (g.fx && Math.random() < 0.03 + near * 0.18) {
      const L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      g.fx.spawn(7, p.x + (Math.random() - 0.5) * 18 * TILE, p.y + (Math.random() - 0.5) * 10 * TILE, ux * 0.22, uy * 0.22 - 0.04, 100, 1, d.hint?.color ?? '#fff');
    }
    if (dist < TRAP.soundRange && t % 420 < 10 && g.audio) g.audio.play('thud', { volume: 0.06 + 0.12 * (1 - dist / TRAP.soundRange), rate: 0.45, throttleMs: 2000 });
    if (dist < TRAP.senseRange && !d.sensed) {
      d.sensed = true;
      g.announce?.(d.hint?.text ?? KINDS[d.kind]?.hint ?? 'You sense something below.');
      g.map?.reveal?.(Math.round(d.cx), Math.round(d.cy), 7, 5, true);             // a small glimmer on the map where the structure lies
    }
  }
  roster(g, d, t) {
    const list = g.enemies; if (!list || !d.spawns) return;
    let live = 0; for (const e of list) if (e.dungeonId === d.id) live++;
    if (list.length > 80) return;
    d.spawns.forEach((s, i) => {
      const key = `${d.id}:${i}`;
      if (list.some((e) => e.dungeonId === d.id && e.rosterIdx === i)) return;
      if (t - (this.rosterAt.get(key) ?? -1e9) < TRAP.rosterCooldown) return;
      if (live >= TRAP.rosterMax) return;
      if (s.water && this.world.liquid[s.y * this.world.w + s.x] < 128) return;
      if (!this.spawnEnemy) return;
      const e = this.spawnEnemy(s.type, s.x * TILE + 8, (s.y + 1) * TILE);
      if (e) { e.dungeonId = d.id; e.rosterIdx = i; this.rosterAt.set(key, t); live++; }
    });
  }

  // ---- drawing (darts, lava drops, falling boulders) ----------------------------------------------------------------------------------
  draw(ctx, camera, alpha) {
    if (!this.darts.length && !this.rocks.length) return;
    const [ox, oy] = camera.frameOrigin(alpha), z = camera.zoom;
    for (const d of this.darts) {
      const sx = (d.x - ox) * z, sy = (d.y - oy) * z;
      if (d.kind === 'lava') {
        ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = '#ff8a3a'; ctx.beginPath(); ctx.arc(sx, sy, 3.2 * z, 0, 6.3); ctx.fill();
        ctx.fillStyle = '#ffe08a'; ctx.beginPath(); ctx.arc(sx, sy - z, 1.6 * z, 0, 6.3); ctx.fill(); ctx.globalCompositeOperation = 'source-over';
      } else {
        const s = Math.sign(d.vx);
        ctx.strokeStyle = '#2a2420'; ctx.lineWidth = 2 * z; ctx.beginPath(); ctx.moveTo(sx - s * 7 * z, sy); ctx.lineTo(sx + s * 3 * z, sy); ctx.stroke();
        ctx.fillStyle = '#e8d8b8'; ctx.fillRect(sx + s * 2 * z - z, sy - z, 3 * z, 2 * z);
      }
    }
    for (const r of this.rocks) {
      const sx = (r.x - ox) * z, sy = (r.y - oy) * z;
      const spr = this.g.assets?.furniture?.looseRock;
      if (spr) ctx.drawImage(spr, sx - z, sy - z, TILE * z, TILE * z); else { ctx.fillStyle = '#85796f'; ctx.fillRect(sx, sy, r.w * z, r.h * z); }
    }
  }

  // ---- QA ---------------------------------------------------------------------------------------------------------------------------
  makeQA() {
    const sys = this;
    const pick = (q) => (typeof q === 'number' ? sys.list.find((d) => d.id === q) : sys.list.find((d) => d.kind === q) ?? null);
    return {
      list: () => sys.list.map((d) => ({ id: d.id, kind: d.kind, name: d.name, x: d.x, y: d.y, w: d.w, h: d.h, tier: d.tier, found: d.found, entry: d.entry })),
      find: (kind, from) => { const p = sys.g.player; const ref = from ?? { x: p.x / TILE, y: p.y / TILE }; let best = null, bd = 1e9; for (const d of sys.list) { if (kind && d.kind !== kind) continue; const dd = Math.hypot(d.cx - ref.x, d.cy - ref.y); if (dd < bd) { bd = dd; best = d; } } return best; },
      tp: (q, where = 'entry') => {
        const d = pick(q) ?? (typeof q === 'string' ? sys.list.find((x) => x.kind === q) : null); if (!d) return null;
        const p = sys.g.player, e = where === 'above' ? { x: d.entry.x, y: Math.max(2, sys.world.surface[d.entry.x] - 3) } : d.entry;
        p.px = e.x * TILE + 1; p.py = e.y * TILE - p.h + 16; p.ppx = p.px; p.ppy = p.py; p.vx = 0; p.vy = 0; p.fallStartTy = Math.floor(p.py / TILE);
        return d.id;
      },
      // dig a 1-wide shaft from the surface to the entry (what a player would do), for tests and screenshots
      dig: (q) => { const d = pick(q); if (!d) return 0; let n = 0; const x = d.entry.x; for (let y = sys.world.surface[x] - 1; y <= d.entry.y; y++) { if (sys.world.isSolid(x, y)) { sys.world.setTile(x, y, T.air); n++; } } return n; },
    };
  }
}
