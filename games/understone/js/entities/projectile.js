// Projectiles: player arrows (gravity arc) + enemy fireballs.
// Model per research 05 §9: {velocity, gravity flag, pierce, lifetime, damage, owner}.

import { TILE } from '../config.js';
import { TILES } from '../world/world.js';
import { K } from '../render/fx.js';

export class Projectiles {
  constructor(world) {
    this.world = world;
    this.list = [];
  }

  // player arrow toward a point
  // `opts`: { crit (chance), pierce (enemies), falloff (dmg kept per extra pierce), gravity, kind, speedMult }
  spawnArrow(x, y, tx, ty, speed, damage, kb, element = null, proc = null, opts = {}) {
    const dx = tx - x, dy = ty - y;
    const d = Math.hypot(dx, dy) || 1;
    this.list.push({
      kind: opts.kind ?? (element === 'fire' ? 'flamingArrow' : 'arrow'), owner: 'player', element, proc,
      x, y, vx: (dx / d) * speed, vy: (dy / d) * speed,
      gravity: opts.gravity ?? 0.07, damage, kb, pierce: opts.pierce ?? 1, falloff: opts.falloff ?? 1, life: 600,
      crit: opts.crit ?? 0.04,
      w: 4, h: 4, key: `arrow${Math.random()}`,
    });
  }

  // magic bolt with per-weapon behavior (research 08): bounce (Water Bolt),
  // lob (Flower of Fire), scythe (accelerating disc), bolt (gem staves)
  spawnMagic(held, x, y, tx, ty) {
    const dx = tx - x, dy = ty - y;
    const d = Math.hypot(dx, dy) || 1;
    const b = held.bolt;
    const spec = {
      bolt: { speed: 8, gravity: 0, pierce: 1, life: 300, bounce: 0 },
      bounce: { speed: 5, gravity: 0, pierce: 9, life: 1800, bounce: 5 },
      lob: { speed: 6.5, gravity: 0.12, pierce: 1, life: 900, bounce: 5 },
      scythe: { speed: 1.2, gravity: 0, pierce: 5, life: 200, bounce: 0, accel: 1.06, accelFor: 70 },
    }[b] ?? { speed: 8, gravity: 0, pierce: 1, life: 300, bounce: 0 };
    this.list.push({
      kind: b === 'scythe' ? 'demonScythe' : b === 'lob' ? 'fireball' : `magic-${held.element ?? 'arcane'}`,
      owner: 'player', element: held.element, proc: held.proc,
      x, y, vx: (dx / d) * spec.speed, vy: (dy / d) * spec.speed,
      gravity: spec.gravity, damage: held.damage, kb: held.knockback ?? 3, crit: 0.04 + (held.critBonus ?? 0),
      pierce: spec.pierce, life: spec.life, bounce: spec.bounce,
      accel: spec.accel, accelFor: spec.accelFor,
      w: 8, h: 8, key: `magic${Math.random()}`,
    });
  }

  spawnEnemy(kind, x, y, tx, ty, speed, damage) {
    const dx = tx - x, dy = ty - y;
    const d = Math.hypot(dx, dy) || 1;
    this.list.push({
      kind, owner: 'enemy',
      x, y, vx: (dx / d) * speed, vy: (dy / d) * speed,
      gravity: 0, damage, kb: 4, pierce: 1, life: 420,
      solidProof: kind === 'laser',      // demonic lasers burn through terrain
      w: 8, h: 8, key: `e${Math.random()}`,
    });
  }

  solidAt(px, py) {
    const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
    if (!this.world.inBounds(tx, ty)) return true;
    return TILES[this.world.tiles[ty * this.world.w + tx]].solid;
  }

  tick(game) {
    const p = game.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const pr = this.list[i];
      pr.life--;
      pr.vy += pr.gravity;
      if (pr.accel && pr.accelFor > 0) { pr.vx *= pr.accel; pr.vy *= pr.accel; pr.accelFor--; }
      const nx = pr.x + pr.vx, ny = pr.y + pr.vy;
      if (!pr.solidProof && this.solidAt(nx, ny)) {
        if (pr.bounce > 0) {
          pr.bounce--;
          // reflect on the blocking axis
          if (this.solidAt(nx, pr.y)) pr.vx = -pr.vx * 0.9;
          if (this.solidAt(pr.x, ny)) pr.vy = -pr.vy * (pr.gravity ? 0.75 : 0.9);
          if (pr.gravity && Math.abs(pr.vy) < 1.2) pr.vy = -1.2; // keep lobs lively
          game.fx?.sparks(pr.x, pr.y, pr.element === 'water' ? '#7db7e8' : '#ffd75a', 2);
        } else {
          this.list.splice(i, 1); continue;
        }
      } else {
        pr.x = nx; pr.y = ny;
      }
      if (pr.life <= 0) { this.list.splice(i, 1); continue; }
      // elemental flight trails
      if (pr.element && game.fx) {
        if (pr.element === 'fire') game.fx.fireTrail(pr.x, pr.y, Math.sign(pr.vx));
        else if (pr.element === 'ice' && (pr.life & 1)) game.fx.spawn(K.FROST, pr.x, pr.y, 0, 0, 10, 1);
        else if (pr.element === 'lightning' && Math.random() < 0.3) game.fx.sparks(pr.x, pr.y, '#cfd8ff', 1);
        else if (pr.element === 'shadow') game.fx.shadowWisp(pr.x, pr.y);
      }

      if (pr.owner === 'player') {
        // swept test: fast projectiles move up to 9px/tick, enough to hop clean over a 9-12px enemy
        // (Pinky, babies, bees). Sample the segment travelled this tick, not just the end point.
        const ox0 = pr.x - pr.vx, oy0 = pr.y - pr.vy;
        for (const e of game.enemies) {
          let hit = false;
          for (const hb of e.hitboxes()) {
            for (const f of [1, 0.5, 0]) {
              const sx = ox0 + (pr.x - ox0) * f, sy = oy0 + (pr.y - oy0) * f;
              if (sx > hb.x && sx < hb.x + hb.w && sy > hb.y && sy < hb.y + hb.h) { hit = true; break; }
            }
            if (hit) break;
          }
          if (hit) {
            const crit = Math.random() < (pr.crit ?? 0.04);
            const result = e.strike(pr.damage, pr.kb, pr.x - pr.vx * 3, pr.key + (pr.pierce > 1 ? `#${e.id}` : ''), crit, pr.element);
            game.combat?.hitFeedback(game, e, result, crit, pr.element, pr.proc, 'ranged');
            if (result !== 0 && result !== 'dodge') {
              if (--pr.pierce <= 0) { this.list.splice(i, 1); }
              else if (pr.falloff < 1) pr.damage = Math.max(1, Math.floor(pr.damage * pr.falloff));   // Unholy Arrow: -5%/pierce
            }
            break;
          }
        }
      } else if (!p.dead) {
        if (pr.x > p.px && pr.x < p.px + p.w && pr.y > p.py && pr.y < p.py + p.h) {
          const def = p.getDefense ? p.getDefense() : 0;
          if (p.hurt(Math.max(1, Math.floor(pr.damage * (0.85 + Math.random() * 0.3) - def * 0.5)), pr.x)) {
            if (pr.kind === 'stinger') p.poisonTicks = Math.max(p.poisonTicks ?? 0, 600); // Poisoned 10s
            this.list.splice(i, 1);
          }
        }
      }
    }
  }

  draw(ctx, camera, alpha) {
    const [ox, oy] = camera.frameOrigin(alpha);
    const z = camera.zoom;
    for (const pr of this.list) {
      const sx = (pr.x - ox) * z, sy = (pr.y - oy) * z;
      if (pr.kind === 'fireball') {
        ctx.fillStyle = '#ff8a3a';
        ctx.beginPath(); ctx.arc(sx, sy, 4 * z, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,200,80,0.5)';
        ctx.beginPath(); ctx.arc(sx - pr.vx * 1.5, sy - pr.vy * 1.5, 3 * z, 0, Math.PI * 2); ctx.fill();
      } else if (pr.kind === 'laser') {
        const d = Math.hypot(pr.vx, pr.vy) || 1;
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = '#ff3a4a';
        ctx.lineWidth = 2.5 * z;
        ctx.beginPath();
        ctx.moveTo(sx - (pr.vx / d) * 10 * z, sy - (pr.vy / d) * 10 * z);
        ctx.lineTo(sx + (pr.vx / d) * 6 * z, sy + (pr.vy / d) * 6 * z);
        ctx.stroke();
        ctx.strokeStyle = '#ffd0d0';
        ctx.lineWidth = z;
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      } else if (pr.kind === 'stinger') {
        const d = Math.hypot(pr.vx, pr.vy) || 1;
        ctx.strokeStyle = '#a8d43a';
        ctx.lineWidth = 2 * z;
        ctx.beginPath();
        ctx.moveTo(sx - (pr.vx / d) * 4 * z, sy - (pr.vy / d) * 4 * z);
        ctx.lineTo(sx + (pr.vx / d) * 3 * z, sy + (pr.vy / d) * 3 * z);
        ctx.stroke();
      } else if (pr.kind?.startsWith('magic-')) {
        const col = { fire: '#ff9a3c', ice: '#a8e6ff', lightning: '#dfe4ff', water: '#7db7e8', shadow: '#b968ff', arcane: '#e8c8ff' }[pr.element ?? 'arcane'] ?? '#e8c8ff';
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(sx, sy, 3.5 * z, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(sx, sy, 1.5 * z, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      } else if (pr.kind === 'demonScythe') {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(pr.life * 0.35);
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = '#b968ff';
        ctx.lineWidth = 3 * z;
        ctx.beginPath(); ctx.arc(0, 0, 7 * z, 0.3, Math.PI * 1.5); ctx.stroke();
        ctx.strokeStyle = '#efe0ff';
        ctx.lineWidth = 1.2 * z;
        ctx.beginPath(); ctx.arc(0, 0, 7 * z, 0.5, Math.PI * 1.3); ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
        ctx.restore();
      } else if (pr.kind === 'bullet') {
        const d = Math.hypot(pr.vx, pr.vy) || 1;
        ctx.strokeStyle = 'rgba(255,230,150,0.55)';
        ctx.lineWidth = 1.5 * z;
        ctx.beginPath(); ctx.moveTo(sx - (pr.vx / d) * 9 * z, sy - (pr.vy / d) * 9 * z); ctx.lineTo(sx, sy); ctx.stroke();
        ctx.fillStyle = '#fff2b8';
        ctx.beginPath(); ctx.arc(sx, sy, 1.8 * z, 0, Math.PI * 2); ctx.fill();
      } else if (pr.kind === 'sand') {
        ctx.fillStyle = '#d9c07a';
        ctx.fillRect(sx - 2 * z, sy - 2 * z, 4 * z, 4 * z);
        ctx.fillStyle = 'rgba(217,192,122,0.4)';
        ctx.fillRect(sx - pr.vx * 1.2 - z, sy - pr.vy * 1.2 - z, 2 * z, 2 * z);
      } else if (pr.kind === 'scythe') {
        // spinning purple crescent
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(pr.life * 0.3);
        ctx.strokeStyle = '#b968ff';
        ctx.lineWidth = 2.5 * z;
        ctx.beginPath(); ctx.arc(0, 0, 5 * z, 0.4, Math.PI * 1.4); ctx.stroke();
        ctx.strokeStyle = '#efe0ff';
        ctx.lineWidth = 1 * z;
        ctx.beginPath(); ctx.arc(0, 0, 5 * z, 0.6, Math.PI * 1.2); ctx.stroke();
        ctx.restore();
      } else {
        // arrow: short line along velocity
        const d = Math.hypot(pr.vx, pr.vy) || 1;
        ctx.strokeStyle = pr.kind === 'flamingArrow' ? '#ffb45a' : pr.kind === 'unholyArrow' ? '#b57aff' : '#d8c8a8';
        ctx.lineWidth = 2 * z;
        ctx.beginPath();
        ctx.moveTo(sx - (pr.vx / d) * 6 * z, sy - (pr.vy / d) * 6 * z);
        ctx.lineTo(sx + (pr.vx / d) * 4 * z, sy + (pr.vy / d) * 4 * z);
        ctx.stroke();
      }
    }
  }
}
