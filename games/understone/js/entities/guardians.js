// v4.2 CONTENT bosses - two ORIGINAL fights (not clones of any Terraria boss; names, art and mechanics are our own).
//
//  CAIRNWARDEN  (vault guardian, "dungeon-tier"): a stone idol that guards the underground Vault.
//     Phase 1 WARD    - the body is immune while four orbiting cairn stones live; the stones pelt you and breathe in/out.
//     Phase 2 EXPOSED - shatter the ward and the body can be hurt; it hovers, then SLAMS the floor (two shock waves you must
//                       jump) and sits stunned (+25% damage taken) while rune pillars rain down on telegraphed columns.
//     Phase 3 ENRAGED (<40% HP) - faster slams and a rotating two-armed rune beam sweeps the arena.
//     ARENA RULE: the fight lives inside the vault arena; leave it for 2 s and the Warden retreats (sigil spent, no loot).
//
//  SPOREMOTHER  (evil-tier, rot/spore boss): fought in TWO STAGES with hazards instead of a chase.
//     Stage 1 BLOOM - she is rooted + cocooned (immune). Pop the five floating spore pods; meanwhile lingering spore POOLS erupt
//                     under telegraph circles and toxic CLOUDS drift through the arena.
//     Stage 2 ROT   - she tears free and leaps after you; every landing leaves a long-lived ROT POOL (the floor shrinks).
//                     At 50% she re-cocoons until two regrown pods are popped.
//
// Hazards are entity-level (not tiles), so nothing here edits the world. All numbers are [T] (our tuning) - see the report.

import { TILE } from '../config.js';
import { Enemy, ENEMIES } from './enemy.js';

ENEMIES.cairnwarden = { name: 'Cairnwarden', ai: 'boss', hp: 2400, dmg: 30, def: 12, kbResist: 1, coins: 60000, w: 52, h: 58, color: '#7c8090',
  drops: [['wardenCore', 1, 1, 1.0], ['runeShard', 8, 14, 1.0], ['alchemyTable', 1, 1, 1.0]], lootPick: ['runeblade', 'runeRepeater', 'cairnStaff'] };
ENEMIES.cairnStone = { name: 'Cairn Stone', ai: 'boss', hp: 130, dmg: 12, def: 10, kbResist: 1, coins: 0, w: 22, h: 22, color: '#8c909c', drops: [['runeShard', 1, 1, 0.3]] };
ENEMIES.sporemother = { name: 'Sporemother', ai: 'boss', hp: 4200, dmg: 28, def: 8, kbResist: 1, coins: 70000, w: 60, h: 62, color: '#7a5a8a',
  element: 'shadow', drops: [['sporeheart', 1, 1, 1.0], ['blightScale', 6, 12, 1.0]], lootPick: ['sporeShroud', 'rotcapStaff'] };
ENEMIES.sporePod = { name: 'Spore Pod', ai: 'boss', hp: 110, dmg: 8, def: 3, kbResist: 1, coins: 0, w: 22, h: 22, color: '#b070d0', drops: [['mushroom', 1, 2, 0.5]] };

// ---- shared helpers -----------------------------------------------------------------------------------------------------
export function hitPlayer(g, raw, fromX) {
  const p = g.player;
  if (!p || p.dead) return false;
  const def = p.getDefense ? p.getDefense() : 0;
  const dmg = Math.max(1, Math.floor(raw * (0.85 + Math.random() * 0.3) - def * 0.5));
  if (p.hurt(dmg, fromX)) { g.floatText?.(p.x, p.py - 10, dmg, '#e86d6d'); return true; }
  return false;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};
export function arenaFromVault(world, p) {
  const v = world.structures?.vault?.arena;
  if (v) return { x: v.x * TILE, y: v.y * TILE, w: v.w * TILE, h: v.h * TILE, real: true };
  // no vault in this world (older save / stub): a synthetic arena standing on the player's floor
  return { x: p.x - 24 * TILE, y: p.py + p.h - 24 * TILE, w: 48 * TILE, h: 24 * TILE, real: false };
}
const outsideArena = (p, A, m) => p.x < A.x - m || p.x > A.x + A.w + m || p.y < A.y - m || p.y > A.y + A.h + m;

// ============================ CAIRNWARDEN ======================================================================================
export class CairnStone extends Enemy {
  constructor(boss, idx) {
    super('cairnStone', boss.cx, boss.cy);
    this.ownerId = boss.id; this.boss_ = boss; this.idx = idx;
    this.shotAt = 60 + idx * 35;
  }
  tick(g) {
    this._tick = g.tick; this.px = this.x; this.py = this.y;
    const b = this.boss_;
    if (!b || b.hp <= 0 || b.despawn) { this.despawn = true; return; }
    const ang = b.orbit + (this.idx * Math.PI) / 2;
    const r = 96 + 26 * Math.sin(b.orbit * 0.7);           // breathes in and out (wide enough that a swordsman can work a stone without touching the body)
    this.x = b.cx + Math.cos(ang) * r - this.w / 2;
    this.y = b.cy + Math.sin(ang) * r * 0.8 - this.h / 2;
    if (g.tick >= this.shotAt && !g.player.dead) {
      this.shotAt = g.tick + 170;
      g.projectiles?.spawnEnemy('laser', this.cx, this.cy, g.player.x, g.player.y, 3.4, 16);   // v4.2 e2e balance: 18 cost a melee player ~100 HP before the body could even be hit
      const pr = g.projectiles?.list[g.projectiles.list.length - 1]; if (pr) pr.life = 240;
    }
  }
  draw(ctx, camera, alpha) {
    const [ox, oy] = camera.frameOrigin(alpha), z = camera.zoom;
    const cx = (this.cx - ox) * z, cy = (this.cy - oy) * z, r = this.w / 2 * z;
    ctx.fillStyle = '#6e7280'; ctx.beginPath(); ctx.moveTo(cx - r, cy + r * 0.7); ctx.lineTo(cx - r * 0.6, cy - r); ctx.lineTo(cx + r * 0.7, cy - r * 0.8); ctx.lineTo(cx + r, cy + r * 0.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#9aa0b0'; ctx.fillRect(cx - r * 0.5, cy - r * 0.7, r * 0.5, r * 0.3);
    ctx.fillStyle = '#7affd8'; ctx.fillRect(cx - z, cy - 3 * z, 2 * z, 6 * z); ctx.fillRect(cx - 3 * z, cy - z, 6 * z, 2 * z);
    this.drawHpBar(ctx, this.x, this.y, ox, oy, z);
  }
}

export class Cairnwarden extends Enemy {
  constructor(x, y, arena) {
    super('cairnwarden', x, y);
    this.boss = true;
    this.arena = arena;
    this.floorY = arena.y + arena.h;
    this.phase = 1; this.state = 'hover'; this.st = 0; this.orbit = 0; this.leash = 0;
    this.hz = [];            // hazards: {k:'pillar'|'wave'}
    this.beam = null; this.beamAt = 0; this.pillarAt = 0; this.stunned = false; this.stonesMade = false; this.flash = 0;
    this.x = arena.x + arena.w / 2 - this.w / 2;
    this.y = arena.y + arena.h * 0.3;
    this.px = this.x; this.py = this.y;
  }
  contactDamage() { return this.phase === 1 ? 10 : this.state === 'slam' ? 28 : 12; }   // v4.2 balance: while the ward is up the body is a shield, the stones are the threat (melee must be able to work a stone)
  stones(g) { return g.enemies.filter((e) => e.type === 'cairnStone' && e.ownerId === this.id && e.hp > 0); }
  warded() { return this.phase === 1; }
  hint(g) { return this.warded() ? `WARDED - smash the ${this.stones(g).length} orbiting cairn stones` : null; }   // shown under the boss bar (hud.js)

  strike(raw, kb, fromX, key, crit, el) {
    if (this.warded()) {
      this.flash = 8;
      if ((this._tick ?? 0) % 20 === 0) this._g?.floatText?.(this.cx, this.y - 8, 'warded', '#9ad8ff');
      return 0;
    }
    return super.strike(raw * (this.stunned ? 1.25 : 1), 0, fromX, key, crit, el);   // no knockback: a stone idol does not budge
  }

  tick(g) {
    this._g = g; this._tick = g.tick; this.px = this.x; this.py = this.y;
    const p = g.player, A = this.arena;
    this.st++; this.orbit += 0.025 * (this.phase === 3 ? 1.3 : 1);
    // ---- arena rule ----
    if (p.dead || outsideArena(p, A, 6 * TILE)) {
      if (++this.leash > (p.dead ? 30 : 120)) { this.despawn = true; g.announce?.(p.dead ? 'The Cairnwarden sinks back into the vault.' : 'The Cairnwarden retreats - the vault does not follow.'); return; }
    } else this.leash = 0;
    // ---- spawn the ward ----
    if (!this.stonesMade) { this.stonesMade = true; for (let i = 0; i < 4; i++) g.enemies.push(new CairnStone(this, i)); g.announce?.('Runes flare - the Cairnwarden stirs!'); }
    if (this.phase === 1 && this.stones(g).length === 0) { this.phase = 2; this.state = 'hover'; this.st = 0; g.announce?.('The ward shatters!'); g.fx?.addTrauma(0.5); }
    if (this.phase === 2 && this.hp <= this.def.hp * 0.4) { this.phase = 3; this.state = 'hover'; this.st = 0; this.beamAt = g.tick + 120; g.announce?.('The Cairnwarden\'s runes burn white!'); g.fx?.addTrauma(0.5); }
    const hoverY = this.floorY - 7.5 * TILE;               // low enough that a jumping swordsman reaches the stones and the stunned body
    if (g.tick >= (this.sideAt ?? 0)) { this.sideAt = g.tick + 260; this.side = Math.random() < 0.5 ? -1 : 1; }
    const tx = clamp(p.x + (this.phase === 1 || this.state === 'hover' ? (this.side ?? 1) * 150 : 0), A.x + 40, A.x + A.w - 40);   // hover BESIDE the player, not on top of them
    // ---- movement / attack state machine ----
    if (this.phase === 1 || this.state === 'hover') {
      this.stunned = false;
      this.vx += Math.sign(tx - this.cx) * 0.06; this.vy += Math.sign(hoverY - this.cy) * 0.07;
      this.vx = clamp(this.vx, -1.7, 1.7); this.vy = clamp(this.vy, -1.5, 1.5);
      if (this.phase >= 2 && this.st > (this.phase === 3 ? 70 : 115)) { this.state = 'rise'; this.st = 0; }
    } else if (this.state === 'rise') {
      this.vy = -3.2; this.vx = clamp((p.x - this.cx) * 0.04, -1.6, 1.6);
      if (this.y <= A.y + 8 || this.st > 40) { this.state = 'aim'; this.st = 0; }
    } else if (this.state === 'aim') {
      this.vy = 0; this.vx = this.st < 14 ? clamp((p.x - this.cx) * 0.09, -2.2, 2.2) : 0;     // tracks you, then LOCKS for 8 ticks: that is the dodge window
      if (this.st > 22) { this.state = 'slam'; this.st = 0; this.vx = 0; }
    } else if (this.state === 'slam') {
      this.vy = 10; this.vx = 0;
      if (this.y + this.h >= this.floorY) {
        this.y = this.floorY - this.h; this.vy = 0;
        this.state = 'rest'; this.st = 0; this.stunned = true;
        g.fx?.addTrauma(0.6); g.audio?.play('thud', { volume: 0.8 });
        for (const dir of [-1, 1]) this.hz.push({ k: 'wave', x: this.cx, dir, speed: this.phase === 3 ? 4.2 : 3.4 });
      }
    } else if (this.state === 'rest') {
      this.vx = 0; this.vy = 0;
      if (this.st > (this.phase === 3 ? 42 : 60)) { this.state = 'hover'; this.st = 0; }
    }
    this.x += this.vx; this.y += this.vy;
    this.x = clamp(this.x, A.x, A.x + A.w - this.w);
    this.y = clamp(this.y, A.y, this.floorY - this.h);
    this.facing = Math.sign(this.vx) || this.facing;

    // ---- rune pillar rain (telegraphed columns) ----
    if (this.phase >= 2 && !p.dead && g.tick >= this.pillarAt) {
      this.pillarAt = g.tick + (this.phase === 3 ? 80 : 120);
      const n = this.phase === 3 ? 3 : 2;
      for (let i = 0; i < n; i++) this.hz.push({ k: 'pillar', x: clamp(p.x + (i === 0 ? 0 : (Math.random() - 0.5) * 220), A.x + 12, A.x + A.w - 12), t: 0, warn: 48, live: 14 });
    }
    // ---- rotating rune beam (phase 3) ----
    if (this.phase === 3 && !this.beam && g.tick >= this.beamAt) this.beam = { ang: Math.random() * Math.PI, dir: Math.random() < 0.5 ? -1 : 1, t: 0, warn: 70, live: 210 };
    if (this.beam) {
      const b = this.beam; b.t++;
      if (b.t > b.warn) b.ang += b.dir * 0.011;
      if (b.t > b.warn + b.live) { this.beam = null; this.beamAt = g.tick + 330; }
      else if (b.t > b.warn && !p.dead) {
        for (const a of [b.ang, b.ang + Math.PI]) {
          if (segDist(p.x, p.y, this.cx, this.cy, this.cx + Math.cos(a) * 520, this.cy + Math.sin(a) * 520) < 13) { hitPlayer(g, 26, this.cx); break; }
        }
      }
    }
    // ---- hazards ----
    for (let i = this.hz.length - 1; i >= 0; i--) {
      const h = this.hz[i];
      if (h.k === 'wave') {
        h.x += h.dir * h.speed;
        if (h.x < A.x || h.x > A.x + A.w) { this.hz.splice(i, 1); continue; }
        const feet = p.py + p.h;
        if (!p.dead && Math.abs(p.x - h.x) < 13 && feet >= this.floorY - 18 && feet <= this.floorY + 6) hitPlayer(g, 24, h.x);
      } else {
        h.t++;
        if (h.t > h.warn + h.live) { this.hz.splice(i, 1); continue; }
        if (h.t > h.warn && !p.dead && Math.abs(p.x - h.x) < 15) hitPlayer(g, 22, h.x);
      }
    }
    if (this.flash > 0) this.flash--;
  }

  // telegraphs + hazards render ABOVE the lighting pass (Combat.draw) so they stay readable in a dark vault
  drawOverlay(ctx, camera, alpha) {
    const [ox, oy] = camera.frameOrigin(alpha), z = camera.zoom;
    const A = this.arena;
    // hazards under the body
    for (const h of this.hz) {
      if (h.k === 'pillar') {
        const live = h.t > h.warn;
        ctx.fillStyle = live ? 'rgba(180,230,255,0.75)' : `rgba(255,120,80,${0.15 + 0.25 * (h.t / h.warn)})`;
        ctx.fillRect((h.x - 14 - ox) * z, (A.y - oy) * z, 28 * z, A.h * z);
      } else {
        ctx.fillStyle = 'rgba(160,220,255,0.85)';
        ctx.fillRect((h.x - 9 - ox) * z, (this.floorY - 18 - oy) * z, 18 * z, 18 * z);
      }
    }
    if (this.beam) {
      const b = this.beam, live = b.t > b.warn;
      ctx.lineWidth = (live ? 8 : 2) * z; ctx.strokeStyle = live ? 'rgba(200,240,255,0.9)' : 'rgba(255,120,80,0.5)';
      for (const a of [b.ang, b.ang + Math.PI]) {
        ctx.beginPath(); ctx.moveTo((this.cx - ox) * z, (this.cy - oy) * z);
        ctx.lineTo((this.cx + Math.cos(a) * 520 - ox) * z, (this.cy + Math.sin(a) * 520 - oy) * z); ctx.stroke();
      }
    }
  }

  draw(ctx, camera, alpha) {
    const [ox, oy] = camera.frameOrigin(alpha), z = camera.zoom;
    const t = this._tick ?? 0;
    // body: stacked stone blocks with a glowing rune core
    const sx = (this.x - ox) * z, sy = (this.y - oy) * z, w = this.w * z, h = this.h * z;
    const base = this.flash > 0 ? '#b8c8e8' : this.stunned ? '#8a7a6a' : '#6a6e7c';
    ctx.fillStyle = base; ctx.fillRect(sx + w * 0.12, sy, w * 0.76, h);
    ctx.fillStyle = '#585c6a'; ctx.fillRect(sx, sy + h * 0.18, w, h * 0.22); ctx.fillRect(sx + w * 0.08, sy + h * 0.66, w * 0.84, h * 0.2);
    ctx.fillStyle = '#9096a6'; ctx.fillRect(sx + w * 0.12, sy, w * 0.76, 3 * z);
    const glow = this.warded() ? '#7affd8' : this.phase === 3 ? '#ffffff' : '#ff9a5a';
    ctx.fillStyle = glow;
    ctx.fillRect(sx + w * 0.25, sy + h * 0.24, w * 0.14, h * 0.08); ctx.fillRect(sx + w * 0.61, sy + h * 0.24, w * 0.14, h * 0.08);
    ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 0.1); ctx.fillRect(sx + w * 0.44, sy + h * 0.5, w * 0.12, h * 0.16); ctx.globalAlpha = 1;
    if (this.warded()) { ctx.strokeStyle = 'rgba(122,255,216,0.55)'; ctx.lineWidth = 2 * z; ctx.beginPath(); ctx.arc(sx + w / 2, sy + h / 2, w * 0.75, 0, Math.PI * 2); ctx.stroke(); }
  }
}

// ============================ SPOREMOTHER ======================================================================================
export class SporePod extends Enemy {
  constructor(boss, ax, ay, idx) {
    super('sporePod', ax, ay);
    this.ownerId = boss.id; this.boss_ = boss; this.ax = ax; this.ay = ay; this.idx = idx;
    this.shotAt = 80 + idx * 40;
    this.x = ax - this.w / 2; this.y = ay - this.h / 2;
  }
  tick(g) {
    this._tick = g.tick; this.px = this.x; this.py = this.y;
    const b = this.boss_;
    if (!b || b.hp <= 0 || b.despawn) { this.despawn = true; return; }
    const t = g.tick + this.idx * 37;
    this.x = this.ax + Math.sin(t * 0.021) * 38 - this.w / 2;
    this.y = this.ay + Math.sin(t * 0.033) * 10 - this.h / 2;
    if (g.tick >= this.shotAt && !g.player.dead && Math.abs(g.player.x - this.cx) < 520) {
      this.shotAt = g.tick + 150;
      g.projectiles?.spawnEnemy('stinger', this.cx, this.cy, g.player.x, g.player.y, 3.2, 12);
    }
  }
  draw(ctx, camera, alpha) {
    const [ox, oy] = camera.frameOrigin(alpha), z = camera.zoom;
    const cx = (this.cx - ox) * z, cy = (this.cy - oy) * z, r = 11 * z * (1 + 0.06 * Math.sin((this._tick ?? 0) * 0.15));
    ctx.fillStyle = '#7a3a9a'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c890e8'; ctx.beginPath(); ctx.arc(cx - r * 0.3, cy - r * 0.3, r * 0.45, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffe890'; ctx.fillRect(cx - z, cy + r * 0.2, 2 * z, 2 * z);
    this.drawHpBar(ctx, this.x, this.y, ox, oy, z);
  }
}

export class Sporemother extends Enemy {
  constructor(x, y, arena) {
    super('sporemother', x, y);
    this.boss = true;
    this.arena = arena; this.floorY = arena.y + arena.h;
    this.stage = 1; this.regrown = false; this.cocoon = true;
    this.pools = []; this.clouds = []; this.poolAt = 0; this.leash = 0; this.st = 0; this.flash = 0; this.podsMade = false;
    this.x = arena.x + arena.w / 2 - this.w / 2; this.y = this.floorY - this.h;
    this.px = this.x; this.py = this.y;
  }
  contactDamage() { return this.stage === 2 && !this.cocoon ? 28 : 4; }   // rooted / cocooned: a husk, not a weapon
  pods(g) { return g.enemies.filter((e) => e.type === 'sporePod' && e.ownerId === this.id && e.hp > 0); }
  hint(g) { return this.cocoon ? `COCOONED - pop the ${this.pods(g).length} spore pods` : null; }   // shown under the boss bar (hud.js)

  spawnPods(g, n) {
    const A = this.arena;
    for (let i = 0; i < n; i++) {
      const fx = (i + 0.5) / n;                                          // spread across the arena
      const ax = A.x + A.w * (0.12 + 0.76 * fx);
      const ay = this.floorY - (i % 2 === 0 ? 2.6 : 5.2) * TILE - (i === 2 ? 1 : 0) * TILE;   // half within a sword jump, half higher
      g.enemies.push(new SporePod(this, ax, ay, i));
    }
  }

  strike(raw, kb, fromX, key, crit, el) {
    if (this.cocoon) { this.flash = 8; if ((this._tick ?? 0) % 20 === 0) this._g?.floatText?.(this.cx, this.y - 8, 'cocooned', '#c890e8'); return 0; }
    return super.strike(raw, this.stage === 2 ? kb * 0.5 : 0, fromX, key, crit, el);
  }

  tick(g) {
    this._g = g; this._tick = g.tick; this.px = this.x; this.py = this.y;
    const p = g.player, A = this.arena;
    this.st++;
    if (p.dead || outsideArena(p, A, 8 * TILE)) {
      if (++this.leash > (p.dead ? 30 : 180)) { this.despawn = true; g.announce?.('The Sporemother withers back into the rot.'); return; }
    } else this.leash = 0;
    if (!this.podsMade) { this.podsMade = true; this.spawnPods(g, 5); g.announce?.('The Sporemother blooms!'); }
    const alive = this.pods(g).length;
    if (this.cocoon && alive === 0) {
      this.cocoon = false;
      if (this.stage === 1) { this.stage = 2; this.state = 'crawl'; g.announce?.('She tears free of the ground!'); g.fx?.addTrauma(0.6); }
      else g.announce?.('The cocoon bursts - she is open again!');
      this.st = 0;
    }
    if (this.stage === 2 && !this.cocoon && !this.regrown && this.hp <= this.def.hp * 0.5) {
      this.regrown = true; this.cocoon = true; this.spawnPods(g, 2); g.announce?.('The Sporemother regrows her cocoon!');
    }
    if (this.stage === 1) {
      // rooted at the floor, pools + clouds are the hazard
      this.vx = 0; this.vy = 0; this.y = this.floorY - this.h;
    } else {
      // leap after the player; each landing lays a rot pool
      if (this.state === 'crawl') {
        this.vx *= 0.9;
        if (this.st > (this.cocoon ? 90 : 62)) { this.state = 'leap'; this.st = 0; const dir = Math.sign(p.x - this.cx) || 1; this.vx = dir * (this.cocoon ? 2 : 2.6); this.vy = -8.5; this.facing = dir; }
      } else if (this.state === 'leap') {
        this.vy += 0.4;
        if (this.y + this.h >= this.floorY && this.vy > 0) {
          this.y = this.floorY - this.h; this.vy = 0; this.vx = 0; this.state = 'crawl'; this.st = 0;
          g.fx?.addTrauma(0.35);
          this.pools.push({ x: this.cx, w: 70, t: 0, warn: 0, live: 540, dmg: 15, rot: true });
          if (this.pools.filter((q) => q.rot).length > 6) this.pools.splice(this.pools.findIndex((q) => q.rot), 1);
        }
      }
      this.x += this.vx; this.y += this.vy;
      this.x = clamp(this.x, A.x, A.x + A.w - this.w); this.y = Math.min(this.y, this.floorY - this.h);
    }
    // eruption pools (telegraphed) - stage 1 and, slower, during the re-cocoon
    if ((this.stage === 1 || this.cocoon) && !p.dead && g.tick >= this.poolAt) {
      this.poolAt = g.tick + (this.stage === 1 ? 95 : 140);
      this.pools.push({ x: clamp(p.x + (Math.random() - 0.5) * 60, A.x + 30, A.x + A.w - 30), w: 56, t: 0, warn: 50, live: 200, dmg: 13 });
    }
    // drifting toxic clouds
    if (this.stage === 1 && this.clouds.length < 3 && g.tick % 240 === 0) this.clouds.push({ x: A.x + (Math.random() < 0.5 ? 0 : A.w), y: this.floorY - (3 + Math.random() * 4) * TILE, vx: 0, life: 900 });
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const c = this.clouds[i];
      c.vx += Math.sign(p.x - c.x) * 0.004; c.vx = clamp(c.vx, -0.7, 0.7); c.x += c.vx; c.life--;
      if (c.life <= 0) { this.clouds.splice(i, 1); continue; }
      if (!p.dead && Math.hypot(p.x - c.x, p.y - c.y) < 26) { if (hitPlayer(g, 12, c.x)) p.poisonTicks = Math.max(p.poisonTicks ?? 0, 300); }
    }
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const q = this.pools[i]; q.t++;
      if (q.t > q.warn + q.live) { this.pools.splice(i, 1); continue; }
      const feet = p.py + p.h;
      if (q.t > q.warn && !p.dead && Math.abs(p.x - q.x) < q.w / 2 + 6 && feet >= this.floorY - 10) hitPlayer(g, q.dmg, q.x);
    }
    if (this.flash > 0) this.flash--;
  }

  drawOverlay(ctx, camera, alpha) {
    const [ox, oy] = camera.frameOrigin(alpha), z = camera.zoom, t = this._tick ?? 0;
    for (const q of this.pools) {
      const live = q.t > q.warn;
      const x0 = (q.x - q.w / 2 - ox) * z, y0 = (this.floorY - 8 - oy) * z;
      ctx.fillStyle = live ? (q.rot ? 'rgba(90,60,110,0.85)' : 'rgba(150,230,90,0.75)') : `rgba(220,255,120,${0.12 + 0.25 * (q.t / q.warn)})`;
      ctx.beginPath(); ctx.ellipse(x0 + q.w * z / 2, y0 + 6 * z, q.w * z / 2, (live ? 7 : 4) * z, 0, 0, Math.PI * 2); ctx.fill();
    }
    for (const c of this.clouds) {
      ctx.fillStyle = 'rgba(150,210,90,0.35)';
      for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc((c.x + Math.cos(t * 0.05 + k * 1.6) * 12 - ox) * z, (c.y + Math.sin(t * 0.06 + k * 2.1) * 8 - oy) * z, 14 * z, 0, Math.PI * 2); ctx.fill(); }
    }
  }

  draw(ctx, camera, alpha) {
    const [ox, oy] = camera.frameOrigin(alpha), z = camera.zoom, t = this._tick ?? 0;
    const sx = (this.x - ox) * z, sy = (this.y - oy) * z, w = this.w * z, h = this.h * z;
    // body: fungal stalk + big spotted cap; cocoon = pale husk around it
    ctx.fillStyle = this.flash > 0 ? '#e8d8f8' : '#8a6a5a'; ctx.fillRect(sx + w * 0.3, sy + h * 0.45, w * 0.4, h * 0.55);
    ctx.fillStyle = this.stage === 2 ? '#7a2a5a' : '#6a4a8a'; ctx.beginPath(); ctx.ellipse(sx + w / 2, sy + h * 0.38, w * 0.55, h * 0.38, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#e8d0f0'; for (const [a, b] of [[0.28, 0.3], [0.55, 0.22], [0.7, 0.34]]) { ctx.beginPath(); ctx.arc(sx + w * a, sy + h * b, 3.5 * z, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#ffe070'; ctx.fillRect(sx + w * 0.38, sy + h * 0.55, 3 * z, 3 * z); ctx.fillRect(sx + w * 0.58, sy + h * 0.55, 3 * z, 3 * z);
    if (this.cocoon) { ctx.strokeStyle = `rgba(200,150,230,${0.5 + 0.2 * Math.sin(t * 0.1)})`; ctx.lineWidth = 3 * z; ctx.beginPath(); ctx.ellipse(sx + w / 2, sy + h / 2, w * 0.68, h * 0.62, 0, 0, Math.PI * 2); ctx.stroke(); }
  }
}

// ---- summon helpers (called from bosses.js summonBossFactory) -----------------------------------------------------------
export function summonCairnwarden(game) {
  const p = game.player;
  const A = arenaFromVault(game.world, p);
  if (A.real && (p.x < A.x - 4 * TILE || p.x > A.x + A.w + 4 * TILE || p.y < A.y - 4 * TILE || p.y > A.y + A.h + 4 * TILE)) {
    game.announce?.('The sigil only answers inside the vault arena.'); return false;
  }
  const b = new Cairnwarden(A.x + A.w / 2, A.y + A.h * 0.5, A);
  game.enemies.push(b);
  game.announce?.('The Cairnwarden awakens!');
  return b;
}
export function summonSporemother(game) {
  const p = game.player;
  const ptx = p.x / TILE;
  if (!(game.world.corruption ?? []).some(([a, b]) => ptx >= a && ptx <= b)) { game.announce?.('The rotseed only sprouts in corrupted ground...'); return false; }
  const A = { x: p.x - 24 * TILE, y: p.py + p.h - 22 * TILE, w: 48 * TILE, h: 22 * TILE, real: false };
  const b = new Sporemother(A.x + A.w / 2, A.y + A.h, A);
  game.enemies.push(b);
  return b;
}
