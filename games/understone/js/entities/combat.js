// Combat glue: melee swings, bow firing, enemy contact damage, deaths → drops,
// floating damage numbers, blood moon event.
// Damage taken by player: floor(atk±15% − defense/2), min 1 (research 05 §2).

import { TILE, PHYS } from '../config.js';
import { mouse, wasPressed } from '../core/input.js';
import { isDay, segFrac } from '../render/background.js';
import { moveEntity } from './physics.js';
import { BUFFS, addBuff, tickBuffs } from '../items/buffs.js';
import { WorldEvents } from './events.js';

// true if a solid tile sits on the segment a→b (so a melee strike can't reach through a wall).
// One-tile grace at each end so hits that graze a wall corner still land.
function wallBetween(world, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const dist = Math.hypot(dx, dy);
  const steps = Math.ceil(dist / 6);
  if (steps <= 2) return false;
  for (let i = 1; i < steps; i++) {
    const x = ax + dx * (i / steps), y = ay + dy * (i / steps);
    if (world.isSolid(Math.floor(x / TILE), Math.floor(y / TILE))) return true;
  }
  return false;
}

export class Combat {
  constructor(game) {
    this.game = game;
    this.texts = [];              // floating damage numbers
    this.swingHit = new Set();    // enemies hit by the current swing
    this.lastSwingId = 0;
    this.lastNightCheck = -1;
    this.events = game.events = new WorldEvents(game);   // v4.2: herbs, Lantern Procession, comet, potion overlays
    // damage numbers: `big` = crit; `size` (px) lets heavy hits / kills render larger; each number pops in, drifts sideways and fades
    game.floatText = (x, y, txt, color, big, size = 0) => {
      if (this.texts.length > 60) this.texts.shift();
      this.texts.push({ x, y, txt: String(txt), color, big: !!big, size, life: 45, vy: big ? -1.5 : -1.2, vx: (Math.random() - 0.5) * 0.7, age: 0 });
    };
  }

  // base 4% crit (research 05 §2.1) + the held item's innate/reforge/accessory bonus. Every weapon class
  // goes through here so Amulet of Might / Keen etc. work for spears, flails, bows and magic, not just swords.
  critChance(held) { return 0.04 + (held?.critBonus ?? 0) + (this.innateCrit ?? 0); }

  // ---- explosives: fused, bouncing, terrain-destroying (Terraria bombs) ------------
  throwBomb(x, y, vx, vy, held) {
    this.bombs = this.bombs ?? [];
    this.bombs.push({ x: x - 5, y: y - 5, w: 10, h: 10, vx, vy, fuse: held.fuse ?? 180, dmg: held.damage ?? 60, blastTiles: held.blastTiles ?? 4, dynamite: held.name === 'Dynamite' });
  }

  tickBombs(g) {
    if (!this.bombs?.length) return;
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.fuse--;
      b.vy = Math.min(b.vy + 0.3, 9);
      b.vx *= 0.995;
      const preVx = b.vx, preVy = b.vy;
      moveEntity(g.world, b, {});
      if (b.vx === 0 && Math.abs(preVx) > 0.5) b.vx = -preVx * 0.4;   // bounce
      if (b.vy === 0 && Math.abs(preVy) > 1) b.vy = -preVy * 0.45;
      // fuse sparks
      if (b.fuse % 4 === 0) g.fx?.sparks(b.x + 5, b.y - 2, '#ffd75a', 1);
      if (b.fuse <= 0) {
        this.bombs.splice(i, 1);
        this.explode(g, b.x + 5, b.y + 5, b.blastTiles, b.dmg);
      }
    }
  }

  explode(g, x, y, blastTiles, dmg) {
    const w = g.world;
    const ctx2 = Math.floor(x / 16), cty = Math.floor(y / 16);
    const r = blastTiles;
    const loot = new Map();
    for (let ty = cty - r; ty <= cty + r; ty++) {
      for (let tx = ctx2 - r; tx <= ctx2 + r; tx++) {
        if (!w.inBounds(tx, ty)) continue;
        if ((tx - ctx2) ** 2 + (ty - cty) ** 2 > r * r) continue;
        const id = w.tileAt(tx, ty);
        if (id === 0) continue;
        const info = g.TILES[id];
        if ((info.pick ?? 0) >= 65 || info.name === 'chest' || info.name === 'demonAltar') continue; // blast-proof
        w.setTile(tx, ty, 0);
        if (info.drops && g.ITEMS[info.drops]) loot.set(info.drops, (loot.get(info.drops) ?? 0) + 1);
      }
    }
    // drop the rubble as consolidated stacks
    for (const [itemId, n] of loot) g.drops.spawn(itemId, n, x, y);
    // damage entities by proximity
    const blastPx = r * 16;
    for (const e of g.enemies) {
      const d = Math.hypot(e.cx - x, e.cy - y);
      if (d < blastPx + 20) {
        e._tick = g.tick;
        const dealt = e.strike(dmg * (1 - d / (blastPx + 40)), 8, x, `boom${g.tick}`, false, 'fire');
        if (typeof dealt === 'number' && dealt > 0) g.floatText(e.cx, e.y - 8, dealt, '#ffb45a');
      }
    }
    const p = g.player;
    const pd = Math.hypot(p.x - x, p.y - y);
    if (pd < blastPx + 10 && !p.dead) {
      p.hurt(Math.max(10, Math.round(dmg * 0.6 * (1 - pd / (blastPx + 30)))), x);
    }
    // spectacle
    for (let k = 0; k < 20; k++) g.fx?.fire(x + (Math.random() - 0.5) * blastPx, y + (Math.random() - 0.5) * blastPx, 1, 20);
    for (let k = 0; k < 8; k++) g.fx?.smoke(x + (Math.random() - 0.5) * blastPx, y + (Math.random() - 0.5) * blastPx);
    g.fx?.sparks(x, y, '#ffd75a', 12);
    g.fx?.hitStop(4);
    g.fx?.addTrauma(0.55);
    g.audio?.play('boom', { volume: 1 });
  }

  drawBombs(ctx, camera, alpha) {
    if (!this.bombs?.length) return;
    const [ox, oy] = camera.frameOrigin(alpha);
    const z = camera.zoom;
    for (const b of this.bombs) {
      ctx.fillStyle = b.dynamite ? '#c03a3a' : '#3a3a44';
      if (b.dynamite) ctx.fillRect((b.x - ox) * z, (b.y - oy) * z, 6 * z, 12 * z);
      else { ctx.beginPath(); ctx.arc((b.x + 5 - ox) * z, (b.y + 5 - oy) * z, 5 * z, 0, Math.PI * 2); ctx.fill(); }
      // fuse
      ctx.strokeStyle = '#c8a05a';
      ctx.lineWidth = z;
      ctx.beginPath();
      ctx.moveTo((b.x + 5 - ox) * z, (b.y - 2 - oy) * z);
      ctx.lineTo((b.x + 7 - ox) * z, (b.y - 5 - oy) * z);
      ctx.stroke();
    }
  }

  // chain lightning (research 10 §2e): nearest-enemy jumps, 30% falloff, 6-tile range
  chainLightning(g, from, baseDmg) {
    const hit = new Set([from.id]);
    let cur = from, dmg = baseDmg;
    for (let jump = 0; jump < 3; jump++) {
      let best = null, bestD = 96;
      for (const e of g.enemies) {
        if (hit.has(e.id)) continue;
        const d = Math.hypot(e.cx - cur.cx, e.cy - cur.cy);
        if (d < bestD) { best = e; bestD = d; }
      }
      if (!best) break;
      g.fx?.boltStrike(cur.cx, cur.cy, best.cx, best.cy);
      dmg = Math.max(1, Math.floor(dmg * 0.7));
      best._tick = g.tick;
      const r = best.strike(dmg, 2, cur.cx, `chain${g.tick}${jump}`, false, 'lightning');
      if (typeof r === 'number' && r > 0) g.floatText(best.cx, best.y - 8, r, '#cfd8ff');
      hit.add(best.id);
      cur = best;
    }
  }

  // ---- v4.3 hit-stop sizing ---------------------------------------------------------------------------------------
  // How long (real ms) the game freezes for one player->enemy hit. Heavier on slow weapons, crits, kills and boss hits; tiny for
  // rapid weapons (short swords, repeaters) and projectiles so DPS-per-real-second is not hurt; none for minion pokes.
  // The anti-chain cooldown lives in FX (ordinary hits cannot start a new freeze within HITSTOP_GAP_MS of the last one).
  hitStopMsFor(held, e, crit, killed, src) {
    if (src === 'minion') return 0;
    const ut = held?.useTime ?? 20;
    let ms = ut >= 26 ? 85 : ut >= 18 ? 62 : ut >= 12 ? 42 : 24;          // heavy / normal / quick / rapid
    if (src === 'ranged') ms *= 0.6;                                      // arrows, bullets, bolts: a nick, not a thud
    if (crit) ms += 40;
    if (e.boss) ms += 18;                                                 // the big ones feel heavier
    if (killed) ms = Math.max(ms, e.boss ? 120 : 100);                    // killing blow: ~0.1 s
    return Math.min(ms, 130);
  }

  // shared feedback for any player→enemy strike result (melee + projectiles). `src`: 'melee' (default) | 'ranged' | 'minion'.
  hitFeedback(g, e, result, crit, element = null, proc = null, src = null) {
    if (result === 'dodge') {
      g.floatText(e.cx, e.y - 8, 'MISS', '#a8a8b8');
      g.audio?.play('swing', { volume: 0.25, rate: 1.4 });
      return;
    }
    if (result <= 0) return;
    const held = g.player?.heldItem;
    src = src ?? (held && (held.weapon === 'bow' || held.weapon === 'gun' || held.weapon === 'magic' || held.weapon === 'boomerang') ? 'ranged' : 'melee');
    const killed = e.hp <= 0;
    const eMult = e.lastElementMult ?? 1;
    const color = crit ? '#ffe24a' : eMult > 1 ? '#8ae8a0' : eMult < 1 ? '#8a9ab8' : '#e8a86d';
    // number size scales with how much of the victim's health the hit took (11..15 px), crits are 16 px+
    const frac = Math.min(1, result / Math.max(1, e.def.hp));
    g.floatText(e.cx + (Math.random() - 0.5) * 8, e.y - 8, result, color, crit, crit ? 0 : Math.round(11 + frac * 5));
    const dirX = Math.sign(e.cx - (g.player?.x ?? e.cx)) || 1;
    const hitCol = e.def.color ?? '#c8c8c8';
    const heavy = crit || killed || (e.boss && frac > 0.02);
    // impact sparks (element-coloured) + victim-coloured chips thrown away from the attacker + a bright slash streak on crits
    g.fx?.sparks(e.cx, e.cy, element === 'fire' ? '#ff9a3c' : element === 'ice' ? '#a8e6ff'
      : element === 'lightning' ? '#cfd8ff' : element === 'shadow' ? '#b968ff' : '#ffd75a', crit ? 7 : 4);
    g.fx?.hitBurst(e.cx, e.cy, dirX, hitCol, crit ? 8 : killed ? 10 : 4, crit || killed ? 1.3 : 1);
    if (crit) g.fx?.slashStreak(e.cx, e.cy, dirX > 0 ? -0.5 : Math.PI + 0.5);
    // screen shake: a nudge on every melee hit, more on crits and kills (Screen Shake setting + reduced-motion respected in main.js)
    g.fx?.addTrauma(crit ? 0.3 : killed ? 0.22 : src === 'melee' ? 0.06 : 0.02);
    // sound layering: base hit (rate follows weapon weight) + a low thump under crits/kills; boss hits get a deeper layer
    const rate = src === 'melee' ? ((held?.useTime ?? 20) >= 26 ? 0.82 : 1) : 1.1;
    g.audio?.play(e.def.ai === 'slime' ? 'slimeHit' : 'hit', { volume: 0.7, rate });
    if (crit || killed || e.boss) g.audio?.play('thud', { volume: killed ? 0.55 : 0.4, rate: e.boss ? 0.7 : 1, throttleMs: 90 });
    if (element === 'fire') e.burnTicks = Math.max(e.burnTicks ?? 0, 180);        // On Fire! 3s
    if (element === 'ice') e.chillTicks = Math.max(e.chillTicks ?? 0, 120);       // slow 2s
    if (element === 'water') g.fx?.splash(e.cx, e.y, 0, -1, 1);
    if (proc === 'chainLightning' && Math.random() < 0.3) this.chainLightning(g, e, Math.max(4, result));
    // the freeze itself (FX applies the Hit-stop setting, reduced-motion default, the 180 ms cap and the anti-chain gap)
    const ms = this.hitStopMsFor(held, e, crit, killed, src);
    if (ms > 0) g.fx?.hitStopMs(ms * (element === 'lightning' ? 1.1 : 1), { force: killed || crit });
  }

  // Split a worm piece in two: back half of its segments becomes a new head. The HP pool is conserved (A + B = old hp).
  splitWorm(g, e) {
    const half = Math.floor(e.segs.length / 2);
    const tail = e.segs.splice(half);
    const head = tail.shift();
    const Cls = e.constructor;
    const b = new Cls('eaterHead', head.x + e.w / 2, head.y + e.h);
    b.boss = true; b.segs = tail;
    const hpA = Math.ceil(e.hp / 2), hpB = Math.floor(e.hp / 2);
    e.hp = hpA; e.def = { ...e.def, hp: hpA };
    b.hp = hpB; b.def = { ...b.def, hp: hpB };
    b.x = head.x; b.y = head.y;
    b.vx = -e.vx + (Math.random() - 0.5) * 2; b.vy = -e.vy - 1;
    g.enemies.push(b);
    g.fx?.addTrauma(0.2);
    g.audio?.play('hit', { volume: 0.8, rate: 0.6 });
  }

  // ---- minions (summoner class): hop toward the nearest enemy in range, else follow the player ------------------------
  tickMinions(g, p) {
    const list = this.minions;
    if (!list?.length) return;
    const held = p.heldItem;
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (p.dead) { list.splice(i, 1); continue; }
      m.px = m.x; m.py = m.y;
      // nearest enemy within 22 tiles that isn't a ghost-wall-phaser we can't reach (keep it simple: any enemy)
      let tgt = null, bd = 22 * TILE;
      for (const e of g.enemies) {
        const d = Math.hypot(e.cx - (m.x + m.w / 2), e.cy - (m.y + m.h / 2));
        if (d < bd) { bd = d; tgt = e; }
      }
      const away = Math.hypot(p.x - (m.x + m.w / 2), p.py - m.y);
      if (away > 40 * TILE) { m.x = p.x - m.w / 2; m.y = p.py - 20; m.vx = 0; m.vy = 0; }       // lost: snap to the player
      const goalX = tgt ? tgt.cx : p.x + (((m.id * 37) % 5) - 2) * 10;
      m.vy = Math.min(m.vy + PHYS.gravity, PHYS.maxFall);
      if (m.grounded) {
        m.vx *= 0.8;
        if (--m.hop <= 0 && (tgt || Math.abs(goalX - (m.x + m.w / 2)) > 60)) {
          m.hop = tgt ? 22 : 50;   // v4.3 feel: was 30 (a hit every 0.5 s: ~5.7 DPS for a 10-mana staff, measured)
          m.vy = tgt && tgt.cy < m.y - 40 ? -8 : -6;
          m.vx = Math.sign(goalX - (m.x + m.w / 2)) * 2.4;
        }
      }
      const b = { x: m.x, y: m.y, vx: m.vx, vy: m.vy, w: m.w, h: m.h };
      const fl = moveEntity(g.world, b, {});
      m.x = b.x; m.y = b.y; m.vx = b.vx; m.vy = b.vy; m.grounded = fl.down && m.vy === 0;
      // contact: bonk (shares the enemy's 10-tick per-source i-frames), bounce off
      for (const e of g.enemies) {
        for (const hb of e.hitboxes()) {
          if (m.x < hb.x + hb.w && m.x + m.w > hb.x && m.y < hb.y + hb.h && m.y + m.h > hb.y) {
            const cb = g.inventory.classBonus();
            const crit = Math.random() < this.critChance(null);
            const r = e.strike(Math.round(m.dmg * (cb.summonDmg ?? 1)), m.kb, m.x, `minion${m.id}`, crit, null);
            this.hitFeedback(g, e, r, crit, null, null, 'minion');
            if (r !== 0) { m.vy = -3; m.vx = -Math.sign(e.cx - m.x) * 1.3; m.hop = Math.min(m.hop, 6); }   // v4.3 feel: a short bounce + quick re-hop (was -4/-2: a hit every ~1 s)
            break;
          }
        }
      }
      // un-summon if the staff leaves the hotbar entirely (Terraria: minions persist; we keep them while ANY staff exists)
      if (!held && !g.inventory.slots.some((s) => s && g.ITEMS[s.id]?.weapon === 'summon')) list.splice(i, 1);
    }
  }

  // ---- potion buffs: persisted in game.progress.buffs, folded into Inventory.accessoryEffects() ---------
  tickBuffs(g, p, atk) {
    g.progress = g.progress ?? {};
    const buffs = g.progress.buffs = g.progress.buffs ?? {};
    g.inventory.buffs = buffs;                        // re-link every tick: a save load replaces game.progress
    if (this.itemCd > 0) this.itemCd--;
    const held = p.heldItem, def = g.inventory.heldDef();
    if (def?.use === 'buff' && held && atk && !p.dead && !(this.itemCd > 0)) {
      if (addBuff(buffs, def.buff)) {
        this.itemCd = held.useTime ?? 17;
        g.floatText?.(p.x, p.py - 12, BUFFS[def.buff].name, BUFFS[def.buff].color);
        g.audio?.play('powerup', { volume: 0.6 });
        g.fx?.sparks(p.x, p.py + 10, BUFFS[def.buff].color, 8);
        held.consume?.();
      }
    }
    for (const id of tickBuffs(buffs)) g.announce?.(`${BUFFS[id]?.name ?? id} has worn off.`);
  }

  // ---- world events driven from here (natural Eye of Cthulhu) ---------------------------------------------
  tickEvents(g, p) {
    if (!this._fullHooked && g.drops?.onFull) {      // "Inventory full" notice (throttled inside Drops)
      this._fullHooked = true;
      g.drops.onFull.push((id) => g.floatText?.(g.player.x, g.player.py - 22, `Inventory full (${g.ITEMS[id]?.name ?? id})`, '#e8a86d'));
    }
    if (this.eocAt != null && g.tick >= this.eocAt) {
      this.eocAt = null;
      if (!isDay(g.tick) && !p.dead && g.summonBoss) g.summonBoss('eyeOfCthulhu');   // factory refuses if a boss is up
    }
  }

  // research 04 §10 gate 5: natural EoC = 1/3 per night if >=200 max HP, >10 defense, >=4 town NPCs, not yet beaten.
  rollNaturalEye(g, p) {
    const ok = p.hpMax >= 200 && g.inventory.defense() > 10 && (g.npcs?.npcs?.length ?? 0) >= 4
      && !g.progress?.defeated?.eyeOfCthulhu && !g.enemies.some((e) => e.boss);
    if (!ok || Math.random() >= 1 / 3) return;
    this.eocAt = g.tick + 600 + Math.floor(Math.random() * 3600);        // somewhere in the first part of the night
    g.announce?.('You feel an evil presence watching you...');
  }

  // ---- v4.3 quick heal (H) / quick mana (J): drink without leaving the weapon in your hand. Same rules as the held potion
  //      (60 s potion sickness for healing, no-op at full) -------------------------------------------------------------------
  quickUse(g, p, kind) {
    if (p.dead || g.hud?.open) return false;
    const inv = g.inventory;
    if (kind === 'heal' && (p.potionCd > 0 || p.hp >= p.hpMax)) return false;
    if (kind === 'mana' && p.mana >= p.manaMax) return false;
    const key = kind === 'heal' ? 'heal' : 'mana';
    let best = null;
    const need = kind === 'heal' ? p.hpMax - p.hp : p.manaMax - p.mana;
    for (let i = 0; i < inv.slots.length; i++) {
      const s = inv.slots[i]; const d = s && g.ITEMS[s.id];
      if (!d || d.use !== kind || d.type !== 'consumable' || s.id === 'fish') continue;
      const amt = d[key] ?? 50;
      // smallest potion that covers the missing amount; if none does, the strongest
      const score = amt >= need ? 1e6 - amt : amt;
      if (!best || score > best.score) best = { i, id: s.id, amt, score };
    }
    if (!best) { if (g.tick % 30 === 0) g.floatText(p.x, p.py - 12, kind === 'heal' ? 'no healing potion' : 'no mana potion', '#a8a8b8'); return false; }
    if (kind === 'heal') { p.hp = Math.min(p.hpMax, p.hp + best.amt); p.potionCd = 3600; g.floatText(p.x, p.py - 12, `+${best.amt}`, '#6de86d'); }
    else { p.mana = Math.min(p.manaMax, p.mana + best.amt); g.floatText(p.x, p.py - 12, '+mana', '#6a9ae8'); }
    g.audio?.play('powerup', { volume: 0.6, rate: kind === 'mana' ? 1.2 : 1 });
    g.fx?.sparks(p.x, p.py + 10, kind === 'heal' ? '#6de86d' : '#6a9ae8', 8);
    inv.remove(best.id, 1);
    return true;
  }

  // ---- v4.3 fair death penalty: you lose a quarter of your coins, but they spill at the spot as a purse you can walk back to
  //      (persisted in game.progress.purse, so a reload does not erase it). No item loss, no XP, same 10 s respawn. ------------
  tickDeath(g, p) {
    const prog = g.progress = g.progress ?? {};
    if (p.dead && !this._wasDead) {
      const lost = Math.floor(g.inventory.money * 0.25);
      if (lost > 0) {
        g.inventory.money -= lost;
        prog.purse = { x: p.x, y: p.py + p.h - 8, coins: (prog.purse?.coins ?? 0) + lost };   // a second death before recovery merges (never duplicates)
        g.announce?.(`You dropped ${lost} coins where you fell - go get them back.`);
      }
    }
    this._wasDead = p.dead;
    const pu = prog.purse;
    if (pu && !p.dead && Math.hypot(p.x - pu.x, p.y - pu.y) < 28) {
      g.inventory.money += pu.coins;
      g.floatText(p.x, p.py - 14, `+${pu.coins} coins recovered`, '#ffd24a');
      g.audio?.play('coins', { volume: 0.7 });
      g.fx?.sparks(pu.x, pu.y, '#ffd24a', 10);
      delete prog.purse;
    }
  }

  tick() {
    const g = this.game, p = g.player;
    this.tickDeath(g, p);
    if (wasPressed('quickHeal')) this.quickUse(g, p, 'heal');
    if (wasPressed('quickMana')) this.quickUse(g, p, 'mana');
    // the attack button only counts when the inventory/crafting panel is closed (otherwise a sword swung while you
    // clicked around your own pack). Same rule player.updateTool applies to mining/placing.
    const atk = mouse.left && !g.hud?.open;
    this.innateCrit = g.inventory.heldDef()?.critInnate ?? 0;   // Sunfury/Flintlock/Musket etc. (research 08)
    this.tickBombs(g);
    this.tickBuffs(g, p, atk);
    this.tickEvents(g, p);
    this.events.tick(g, p);

    // ---- blood moon roll at nightfall (1/9 if player > 120 max HP) --------------
    const night = !isDay(g.tick);
    const nightIndex = Math.floor(g.tick / (54000 + 32400));
    if (night && this.lastNightCheck !== nightIndex) {
      this.lastNightCheck = nightIndex;
      g.bloodMoon = p.hpMax > 120 && Math.random() < 1 / 9;
      if (g.bloodMoon) g.announce?.('The Blood Moon is rising…');
      else this.rollNaturalEye(g, p);
    }
    if (!night) g.bloodMoon = false;

    // ---- melee swing --------------------------------------------------------------
    const held = p.heldItem;
    if (held?.weapon === 'sword' && atk && !p.dead) {
      if (p.swingTimer <= 0) {
        p.swingTimer = held.useTime;
        p.swinging = held.useTime;
        this.lastSwingId++;
        this.swingHit.clear();
        g.audio?.play('swing', { volume: 0.5 });
      }
    }
    if (held?.weapon === 'sword' && p.swinging > held.useTime * 0.3) {
      // active swing window: arc box in front + above
      const reach = 42, up = 30;
      const bx = p.facing > 0 ? p.px + p.w - 6 : p.px - reach + 6;
      const box = { x: bx, y: p.py - up + 8, w: reach, h: p.h + up - 10 };
      // elemental trail along the blade arc (research 10 recipes)
      if (held.element && g.fx) {
        const prog = 1 - p.swinging / held.useTime;               // 0→1 over the swing
        const ang = (-1.9 + prog * 2.4) * p.facing;               // overhead → forward arc
        const bxp = p.x + Math.cos(ang) * reach * 0.8 * p.facing;
        const byp = p.py + 10 + Math.sin(ang) * reach * 0.55;
        if (held.element === 'fire') g.fx.fireTrail(bxp, byp, p.facing);
        else if (held.element === 'ice' && (g.tick & 1)) g.fx.mist(bxp, byp);
        else if (held.element === 'lightning' && Math.random() < 0.4) g.fx.sparks(bxp, byp, '#cfd8ff', 1);
        else if (held.element === 'shadow') g.fx.shadowWisp(bxp, byp);
        else if (held.element === 'water' && (g.tick & 1)) g.fx.bubble(bxp, byp);
      }
      for (const e of g.enemies) {
        if (this.swingHit.has(e.id)) continue;
        if (wallBetween(g.world, p.x, p.py + p.h * 0.4, e.cx, e.cy)) continue;  // no hitting through walls
        for (const hb of e.hitboxes()) {
          if (box.x < hb.x + hb.w && box.x + box.w > hb.x && box.y < hb.y + hb.h && box.y + box.h > hb.y) {
            const crit = Math.random() < this.critChance(held);
            const result = e.strike(held.damage, held.knockback ?? 4, p.x, `swing${this.lastSwingId}`, crit, held.element);
            this.hitFeedback(g, e, result, crit, held.element, held.proc);
            if (result !== 0) this.swingHit.add(e.id);
            break;
          }
        }
      }
    }

    // ---- spear: extend-and-retract thrust, hits through its arc (research 08) ----------
    if (held?.weapon === 'spear' && atk && !p.dead && p.swingTimer <= 0) {
      p.swingTimer = Math.round(held.useTime * 0.85);   // v4.3 feel: the next thrust may start while the spear is still retracting (class identity: reach + a quicker poke)
      p.swinging = held.useTime;
      const [wx, wy] = g.camera.screenToWorld(
        mouse.x * (g.canvas.width / g.canvas.clientWidth),
        mouse.y * (g.canvas.height / g.canvas.clientHeight));
      const dx = wx - p.x, dy = wy - p.y;
      const d = Math.hypot(dx, dy) || 1;
      this.spear = { dirX: dx / d, dirY: dy / d, total: held.useTime, id: ++this.lastSwingId, held, hit: new Set() };
      g.audio?.play('swing', { volume: 0.5 });
    }
    if (this.spear) {
      const s = this.spear;
      const prog = 1 - p.swinging / s.total;
      if (p.swinging <= 0) this.spear = null;
      else {
        const ext = Math.sin(prog * Math.PI) * (s.short ? 42 : 78);  // shortsword stab vs 5-tile spear
        const tipX = p.x + s.dirX * ext, tipY = p.y + s.dirY * ext;
        s.tipX = tipX; s.tipY = tipY; s.ext = ext;
        // v4.3 feel: the WHOLE shaft hits (tip + two points down it), and each enemy is struck ONCE per thrust. The old tip-only
        // check re-struck an enemy every 10 ticks while the tip sat inside it: measured 2x (Spear) to 2.3x (Dark Lance) its listed DPS.
        const pts = [[tipX, tipY], [p.x + s.dirX * ext * 0.7, p.y + s.dirY * ext * 0.7], [p.x + s.dirX * ext * 0.45, p.y + s.dirY * ext * 0.45]];
        for (const e of g.enemies) {
          if (s.hit?.has(e.id)) continue;
          if (wallBetween(g.world, p.x, p.py + p.h * 0.4, e.cx, e.cy)) continue;  // no thrusting through walls
          let touched = false;
          for (const hb of e.hitboxes()) {
            for (const [qx, qy] of pts) if (qx > hb.x - 6 && qx < hb.x + hb.w + 6 && qy > hb.y - 6 && qy < hb.y + hb.h + 6) { touched = true; break; }
            if (touched) break;
          }
          if (!touched) continue;
          const crit = Math.random() < this.critChance(s.held);
          const r = e.strike(s.held.damage, s.held.knockback ?? 6, p.x, `spear${s.id}`, crit, s.held.element);
          this.hitFeedback(g, e, r, crit, s.held.element, s.held.proc);
          if (r !== 0 && s.hit) s.hit.add(e.id);
        }
      }
    }

    // ---- flail: thrown ball on a chain, out then back, infinite pierce -------------------
    if (held?.weapon === 'flail' && atk && !p.dead && !this.flail && p.swingTimer <= 0) {
      p.swingTimer = held.useTime;
      const [wx, wy] = g.camera.screenToWorld(
        mouse.x * (g.canvas.width / g.canvas.clientWidth),
        mouse.y * (g.canvas.height / g.canvas.clientHeight));
      const dx = wx - p.x, dy = wy - p.y;
      const d = Math.hypot(dx, dy) || 1;
      this.flail = { x: p.x, y: p.y, vx: (dx / d) * 9, vy: (dy / d) * 9, out: true, id: ++this.lastSwingId, held, hits: new Map() };
      g.audio?.play('swing', { volume: 0.6 });
    }
    if (this.flail) {
      const f = this.flail;
      if (f.out) {
        f.x += f.vx; f.y += f.vy;
        const tx = Math.floor(f.x / 16), ty = Math.floor(f.y / 16);
        const hitTile = g.world.isSolid(tx, ty);
        if (hitTile || Math.hypot(f.x - p.x, f.y - p.y) > 110) f.out = false;
      } else {
        const dx = p.x - f.x, dy = p.y - f.y;
        const d = Math.hypot(dx, dy) || 1;
        f.x += (dx / d) * 11; f.y += (dy / d) * 11;
        if (d < 14) this.flail = null;
      }
      if (this.flail) {
        for (const e of g.enemies) {
          for (const hb of e.hitboxes()) {
            if (f.x > hb.x - 8 && f.x < hb.x + hb.w + 8 && f.y > hb.y - 8 && f.y < hb.y + hb.h + 8) {
              // v4.3 feel: one hit on the way out, one on the way back (the ball used to re-strike every 10 ticks while it sat in the target: ~2.3x listed DPS)
              const n = f.hits?.get(e.id) ?? 0, leg = f.out ? 0 : 1;
              if (f.hits && ((n >> leg) & 1)) break;
              if (f.hits) f.hits.set(e.id, n | (1 << leg));
              const crit = Math.random() < this.critChance(f.held);
              const r = e.strike(f.held.damage, f.held.knockback ?? 7, f.x, `flail${f.id}-${Math.floor(g.tick / 10)}`, crit, f.held.element);
              this.hitFeedback(g, e, r, crit, f.held.element, f.held.proc);
              break;
            }
          }
        }
        if (f.held.element === 'shadow' && (g.tick & 1)) g.fx?.shadowWisp(f.x, f.y);
      }
    }

    // ---- magic weapons: mana-gated bolts (gem staves, Vilethorn, Water Bolt…) -----------
    if (held?.weapon === 'magic' && atk && !p.dead && p.swingTimer <= 0) {
      if (p.mana < (held.mana ?? 5)) {
        if (g.tick % 30 === 0) g.floatText(p.x, p.py - 12, 'no mana', '#6a8ac8');
      } else {
        p.mana -= held.mana ?? 5;
        p.manaRegenDelay = 45;                       // casting pauses regen
        p.swingTimer = held.useTime;
        p.swinging = held.useTime;
        const [wx, wy] = g.camera.screenToWorld(
          mouse.x * (g.canvas.width / g.canvas.clientWidth),
          mouse.y * (g.canvas.height / g.canvas.clientHeight));
        if (held.bolt === 'thorn') {
          // Vilethorn: through-wall thorn spike along the aim line
          const dx = wx - p.x, dy = wy - p.y;
          const d = Math.hypot(dx, dy) || 1;
          this.thorn = { dirX: dx / d, dirY: dy / d, total: held.useTime, id: ++this.lastSwingId, held };
        } else {
          g.projectiles.spawnMagic(held, p.x, p.py + 10, wx, wy);
        }
        g.audio?.play('swing', { volume: 0.4, rate: 1.3 });
      }
    }
    if (this.thorn) {
      const th = this.thorn;
      const prog = 1 - p.swinging / th.total;
      if (p.swinging <= 0) this.thorn = null;
      else {
        const ext = Math.sin(prog * Math.PI) * 150;   // ~9 tiles, pierces terrain
        th.ext = ext;
        for (let seg = 0.3; seg <= 1; seg += 0.35) {
          const tx2 = p.x + th.dirX * ext * seg, ty2 = p.y + th.dirY * ext * seg;
          for (const e of g.enemies) {
            for (const hb of e.hitboxes()) {
              if (tx2 > hb.x - 6 && tx2 < hb.x + hb.w + 6 && ty2 > hb.y - 6 && ty2 < hb.y + hb.h + 6) {
                const crit = Math.random() < this.critChance(th.held);
                const r = e.strike(th.held.damage, 2, p.x, `thorn${th.id}`, crit, th.held.element);
                this.hitFeedback(g, e, r, crit, th.held.element);
                break;
              }
            }
          }
          if ((g.tick & 1)) g.fx?.shadowWisp(tx2, ty2);
        }
      }
    }

    // ---- boomerang: out, spin, return, catch ---------------------------------------------
    if (held?.weapon === 'boomerang' && atk && !p.dead && !this.boomerang && p.swingTimer <= 0) {
      p.swingTimer = held.useTime;
      const [wx, wy] = g.camera.screenToWorld(
        mouse.x * (g.canvas.width / g.canvas.clientWidth),
        mouse.y * (g.canvas.height / g.canvas.clientHeight));
      const dx = wx - p.x, dy = wy - p.y;
      const d = Math.hypot(dx, dy) || 1;
      this.boomerang = { x: p.x, y: p.py + 10, vx: (dx / d) * 10, vy: (dy / d) * 10, out: true, id: ++this.lastSwingId, held, spin: 0 };
      g.audio?.play('swing', { volume: 0.6 });
    }
    if (this.boomerang) {
      const bm = this.boomerang;
      bm.spin += 0.5;
      if (bm.out) {
        bm.x += bm.vx; bm.y += bm.vy;
        bm.vx *= 0.96; bm.vy *= 0.96;
        const tx2 = Math.floor(bm.x / 16), ty2 = Math.floor(bm.y / 16);
        if (g.world.isSolid(tx2, ty2) || Math.hypot(bm.vx, bm.vy) < 3) bm.out = false;
      } else {
        const dx = p.x - bm.x, dy = p.y - bm.y;
        const d = Math.hypot(dx, dy) || 1;
        bm.x += (dx / d) * 11; bm.y += (dy / d) * 11;
        if (d < 16) this.boomerang = null;    // caught
      }
      if (this.boomerang) {
        for (const e of g.enemies) {
          for (const hb of e.hitboxes()) {
            if (bm.x > hb.x - 8 && bm.x < hb.x + hb.w + 8 && bm.y > hb.y - 8 && bm.y < hb.y + hb.h + 8) {
              const crit = Math.random() < this.critChance(bm.held);
              const r = e.strike(bm.held.damage, bm.held.knockback ?? 8, bm.x, `bmr${bm.id}-${Math.floor(g.tick / 10)}`, crit, bm.held.element);
              this.hitFeedback(g, e, r, crit, bm.held.element);
              if (bm.out) bm.out = false;      // bounce back on hit
              break;
            }
          }
        }
      }
    }

    // ---- shortsword: quick stab (short spear mechanic, research 08 useStyle 13) -----------
    if (held?.weapon === 'shortsword' && atk && !p.dead && p.swingTimer <= 0) {
      p.swingTimer = held.useTime;
      p.swinging = held.useTime;
      const [wx, wy] = g.camera.screenToWorld(
        mouse.x * (g.canvas.width / g.canvas.clientWidth),
        mouse.y * (g.canvas.height / g.canvas.clientHeight));
      const dx = wx - p.x, dy = wy - p.y;
      const d = Math.hypot(dx, dy) || 1;
      this.spear = { dirX: dx / d, dirY: dy / d, total: held.useTime, id: ++this.lastSwingId, held, short: true };
      g.audio?.play('swing', { volume: 0.45, rate: 1.3 });
    }

    // ---- summoner: Slime Staff conjures a hopping slime minion (1 slot) that chases and bonks enemies ----------
    this.minions = this.minions ?? [];
    if (held?.weapon === 'summon' && atk && !p.dead && p.swingTimer <= 0) {
      const slots = 1;
      if (p.mana < (held.mana ?? 10)) {
        if (g.tick % 30 === 0) g.floatText(p.x, p.py - 12, 'no mana', '#6a8ac8');
      } else if (this.minions.length >= slots) {
        if (g.tick % 30 === 0) g.floatText(p.x, p.py - 12, 'minion limit', '#a8a8b8');
      } else {
        p.mana -= held.mana ?? 10; p.manaRegenDelay = 45;
        p.swingTimer = held.useTime; p.swinging = held.useTime;
        this.minions.push({ id: ++this.lastSwingId, x: p.x - 6, y: p.py - 10, w: 16, h: 12, vx: 0, vy: 0, px: p.x - 6, py: p.py - 10,
          dmg: held.damage, kb: held.knockback ?? 3, hop: 0, grounded: false });
        g.fx?.sparks(p.x, p.py - 6, '#7ddc9a', 10);
        g.audio?.play('powerup', { volume: 0.5, rate: 1.4 });
        g.floatText(p.x, p.py - 14, 'Slime minion', '#7ddc9a');
      }
    }
    this.tickMinions(g, p);

    // ---- bow firing ------------------------------------------------------------------
    if (held?.weapon === 'bow' && atk && !p.dead && p.swingTimer <= 0) {
      const ammo = g.inventory.firstAmmo('arrow');
      if (ammo) {
        p.swingTimer = held.useTime;
        p.swinging = held.useTime;
        const [wx, wy] = g.camera.screenToWorld(
          mouse.x * (g.canvas.width / g.canvas.clientWidth),
          mouse.y * (g.canvas.height / g.canvas.clientHeight));
        const ammoDef = g.ITEMS[ammo.id];
        g.projectiles.spawnArrow(p.x, p.py + 12, wx, wy, 9,
          held.damage + (ammoDef.damage ?? 0), held.knockback ?? 2,
          held.element ?? (ammoDef.fire ? 'fire' : null), held.proc,
          { crit: this.critChance(held), pierce: ammoDef.pierce ?? 1, falloff: ammoDef.falloff ?? 1,
            kind: ammoDef.pierce > 1 ? 'unholyArrow' : undefined });
        g.inventory.consumeAmmo(ammo);
      }
    }

    // ---- guns: flat, fast bullets; total damage = gun + bullet (research 08 §1.8), innate crit from the item ------
    if (held?.weapon === 'gun' && atk && !p.dead && p.swingTimer <= 0) {
      const ammo = g.inventory.firstAmmo('bullet');
      if (ammo) {
        const cb = g.inventory.classBonus();
        const [wx, wy] = g.camera.screenToWorld(
          mouse.x * (g.canvas.width / g.canvas.clientWidth),
          mouse.y * (g.canvas.height / g.canvas.clientHeight));
        p.swingTimer = held.useTime;
        p.swinging = held.useTime;
        const dmg = Math.round((held.damage + (g.ITEMS[ammo.id].damage ?? 0)) * cb.rangedDmg);
        g.projectiles.spawnArrow(p.x, p.py + 12, wx, wy, 12, dmg, held.knockback ?? 3, null, null,
          { crit: this.critChance(held), gravity: 0.01, kind: 'bullet' });
        g.inventory.consumeAmmo(ammo);
        g.audio?.play('swing', { volume: 0.55, rate: 0.6 });
        g.fx?.sparks(p.x + p.facing * 14, p.py + 12, '#ffd75a', 3);
        g.fx?.addTrauma(0.04);
      } else if (g.tick % 45 === 0) g.floatText(p.x, p.py - 12, 'no bullets', '#a8a8b8');
    }

    // ---- enemy ticks, contact damage, deaths --------------------------------------------
    const defStat = p.getDefense ? p.getDefense() : 0;
    for (let i = g.enemies.length - 1; i >= 0; i--) {
      const e = g.enemies[i];
      // elemental debuffs
      if (e.burnTicks > 0) {
        e.burnTicks--;
        if (e.burnTicks % 30 === 0) { e.hp -= 2; g.floatText(e.cx, e.y - 8, 2, '#ff9a3c'); } // ~4 dps
        g.fx?.burning(e);
      }
      if (e.chillTicks > 0) {
        e.chillTicks--;
        e.vx *= 0.6;
        if (g.tick % 4 === 0) g.fx?.mist(e.x + Math.random() * e.w, e.y + Math.random() * e.h);
      }
      e.tick(g);
      // contact damage
      if (!p.dead && p.iFrames <= 0) {
        for (const hb of e.hitboxes()) {
          if (p.px < hb.x + hb.w && p.px + p.w > hb.x && p.py < hb.y + hb.h && p.py + p.h > hb.y) {
            const raw = e.contactDamage ? e.contactDamage() : e.def.dmg;
            const variance = 0.85 + Math.random() * 0.3;
            const dmg = Math.max(1, Math.floor(raw * variance - defStat * 0.5));
            if (p.hurt(dmg, hb.x + hb.w / 2)) {
              e.onHitPlayer?.(g);
              g.floatText(p.x, p.py - 10, dmg, '#e86d6d');
              if (e.def.poison) p.poisonTicks = Math.max(p.poisonTicks ?? 0, 480);
            }
            break;
          }
        }
      }
      // Eater of Worlds: splits when hurt (research 05 §7.3) - each piece keeps fighting, boss dies when ALL pieces die
      if (e.type === 'eaterHead' && e.hp > 0 && e.segs && e.segs.length >= 8 && e.hp <= e.def.hp * 0.75) this.splitWorm(g, e);
      // death
      if (e.hp <= 0 || e.despawn) {
        g.enemies.splice(i, 1);
        for (const m of g.enemies) if (m.ownerId === e.id) m.despawn = true;      // v4.2: a boss's stones/pods leave with it
        if (e.despawn) continue;          // silent despawn (EoC at dawn, WoF escape). A flag, not a magic hp value:
                                          // a real kill that overshoots to exactly -1 used to eat its loot + coins.
        // mother slime splits into babies
        if (e.def.splitsInto) {
          const EnemyC = e.constructor;
          for (let k = 0; k < 2 + (Math.random() < 0.5 ? 1 : 0); k++) {
            const b = new EnemyC(e.def.splitsInto, e.cx + (Math.random() - 0.5) * 20, e.y + e.h);
            b.vy = -4; b.vx = (Math.random() - 0.5) * 3;
            g.enemies.push(b);
          }
        }
        const def = e.def;
        g.fx?.hitBurst(e.cx, e.cy, 1, def.color ?? '#c8c8c8', e.boss ? 24 : 12, e.boss ? 1.8 : 1.2);   // v4.3 death burst in the victim's colour
        g.fx?.hitBurst(e.cx, e.cy, -1, def.color ?? '#c8c8c8', e.boss ? 24 : 8, e.boss ? 1.8 : 1.2);
        g.inventory.money += def.coins;
        if (def.coins > 0) g.audio?.play('coins', { volume: 0.5 });
        g.ach?.kill?.(e);                                                       // portal achievements (optional layer)
        this.events.onEnemyDeath(g, e);
        if (def.lootPick) g.drops.spawn(def.lootPick[Math.floor(Math.random() * def.lootPick.length)], 1, e.cx, e.cy);   // v4.2: one guaranteed weapon/accessory
        for (const [itemId, lo, hi, chance] of def.drops ?? []) {
          if (Math.random() < chance) {
            const n = lo + Math.floor(Math.random() * (hi - lo + 1));
            g.drops.spawn(itemId, n, e.cx, e.cy);
          }
        }
        if (e.boss) {
          // the boss's minions die with it (Terraria: servants/bees vanish when the boss falls)
          const minion = e.type === 'eyeOfCthulhu' ? 'servant' : e.type === 'queenBee' ? 'bee' : null;
          if (minion) for (const m of g.enemies) if (m.type === minion) m.despawn = true;   // flag, never splice mid-loop
          g.progress = g.progress ?? {};
          const piecesLeft = e.type === 'eaterHead' && g.enemies.some((o) => o.type === 'eaterHead');
          if (!piecesLeft) g.progress.bossKills = (g.progress.bossKills ?? 0) + 1;
          if (!piecesLeft) {
            g.fx?.slowMo(600, 0.3);                       // v4.3: the killing blow on a boss plays out in slow motion
            g.fx?.addTrauma(0.6);
            (g.progress.defeated = g.progress.defeated ?? {})[e.type] = true;     // natural-spawn gates read this
            g.announce?.(`${def.name} has been defeated!`);
            this.events.onBossDefeated(g, e.type);
          }
          if (def.name === 'Wall of Flesh' && !g.progress.hardmode) {
            g.progress.hardmode = true;
            setTimeout(() => g.announce?.('⚔ The ancient spirits of light and dark have been released. You have conquered the underworld! ⚔'), 4000);
            g.audio?.music('victory');
            g.fx?.addTrauma(0.6);
          }
          if (def.name === 'Eater of Worlds' && e.segs) {
            // every segment drops materials (research 05: 2-5 demonite + 1-2 scales @50% each)
            for (const s of e.segs) {
              if (Math.random() < 0.5) g.drops.spawn('demonite', 2 + (Math.random() * 4 | 0), s.x + e.w / 2, s.y + e.h / 2);
              if (Math.random() < 0.5) g.drops.spawn('shadowScale', 1 + (Math.random() * 2 | 0), s.x + e.w / 2, s.y + e.h / 2);
            }
          }
        }
      }
    }

    // ---- floating texts ---------------------------------------------------------------------
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.y += t.vy; t.vy *= 0.96; t.age = (t.age ?? 0) + 1; t.life--;
      if (t.life <= 0) this.texts.splice(i, 1);
    }
  }

  draw(ctx, camera, alpha) {
    const [ox, oy] = camera.frameOrigin(alpha);
    const z = camera.zoom;
    const p = this.game.player;
    this.drawBombs(ctx, camera, alpha);
    // spear shaft
    if (this.spear?.ext > 2) {
      const s = this.spear;
      ctx.strokeStyle = '#8a6238';
      ctx.lineWidth = 3 * z;
      ctx.beginPath();
      ctx.moveTo((p.x - ox) * z, (p.y - oy) * z);
      ctx.lineTo((s.tipX - ox) * z, (s.tipY - oy) * z);
      ctx.stroke();
      ctx.fillStyle = s.held.element === 'water' ? '#7db7e8' : '#c9ccd8';
      ctx.beginPath();
      ctx.arc((s.tipX - ox) * z, (s.tipY - oy) * z, 3.5 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    // vilethorn spike
    if (this.thorn?.ext > 4) {
      const th = this.thorn;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#7a2bd9';
      ctx.lineWidth = 3 * z;
      ctx.beginPath();
      ctx.moveTo((p.x - ox) * z, (p.y - oy) * z);
      ctx.lineTo((p.x + th.dirX * th.ext - ox) * z, (p.y + th.dirY * th.ext - oy) * z);
      ctx.stroke();
      ctx.strokeStyle = '#efe0ff';
      ctx.lineWidth = 1 * z;
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
    // boomerang
    if (this.boomerang) {
      const bm = this.boomerang;
      ctx.save();
      ctx.translate((bm.x - ox) * z, (bm.y - oy) * z);
      ctx.rotate(bm.spin);
      ctx.fillStyle = '#8ab4e8';
      ctx.fillRect(-6 * z, -1.5 * z, 12 * z, 3 * z);
      ctx.fillRect(-1.5 * z, -6 * z, 3 * z, 12 * z);
      ctx.restore();
    }
    // flail chain + ball
    if (this.flail) {
      const f = this.flail;
      ctx.strokeStyle = '#9a9aa8';
      ctx.lineWidth = 1.5 * z;
      ctx.setLineDash([3 * z, 2 * z]);
      ctx.beginPath();
      ctx.moveTo((p.x - ox) * z, (p.y - oy) * z);
      ctx.lineTo((f.x - ox) * z, (f.y - oy) * z);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = f.held.element === 'shadow' ? '#5a3a7a' : '#6a6a74';
      ctx.beginPath();
      ctx.arc((f.x - ox) * z, (f.y - oy) * z, 6 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b968ff';
      for (let a = 0; a < 6; a++) {
        const ang = a * Math.PI / 3 + this.game.tick * 0.2;
        ctx.fillRect((f.x - ox) * z + Math.cos(ang) * 7 * z - z, (f.y - oy) * z + Math.sin(ang) * 7 * z - z, 2 * z, 2 * z);
      }
    }
    for (const m of this.minions ?? []) {
      const ix = m.px + (m.x - m.px) * alpha, iy = m.py + (m.y - m.py) * alpha;
      const sq = Math.max(0.75, Math.min(1.25, 1 - m.vy * 0.04));
      const w = m.w * (2 - sq) * z, h = m.h * sq * z;
      ctx.fillStyle = 'rgba(110,230,150,0.85)';
      ctx.beginPath(); ctx.ellipse((ix + m.w / 2 - ox) * z, (iy + m.h - oy) * z - h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.ellipse((ix + m.w / 2 - ox) * z - w * 0.2, (iy + m.h - oy) * z - h * 0.7, w * 0.12, h * 0.1, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1a3a22';
      ctx.fillRect((ix + m.w / 2 - ox) * z - w * 0.2, (iy + m.h - oy) * z - h * 0.55, 2 * z, 2 * z);
      ctx.fillRect((ix + m.w / 2 - ox) * z + w * 0.1, (iy + m.h - oy) * z - h * 0.55, 2 * z, 2 * z);
    }
    const pu = this.game.progress?.purse;
    if (pu) {                                         // dropped-coins purse (v4.3 death penalty)
      const bob = Math.sin(this.game.tick * 0.08) * 2;
      ctx.fillStyle = '#c9972b'; ctx.beginPath(); ctx.arc((pu.x - ox) * z, (pu.y - 5 + bob - oy) * z, 6 * z, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#3a2a08'; ctx.lineWidth = z; ctx.stroke();
      ctx.fillStyle = '#ffe27a'; ctx.fillRect((pu.x - 1.5 - ox) * z, (pu.y - 8 + bob - oy) * z, 3 * z, 5 * z);
    }
    ctx.textAlign = 'center'; ctx.lineJoin = 'round';
    for (const t of this.texts) {
      // pop-in (starts 1.5x and settles over 6 ticks), sideways drift, fade-out; crits are gold, larger and outlined harder
      const pop = 1 + Math.max(0, 6 - t.age) / 6 * (t.big ? 0.7 : 0.4);
      const px = (t.big ? 17 : (t.size || 11)) * z * pop;
      ctx.font = `bold ${px}px 'Segoe UI', sans-serif`;
      ctx.globalAlpha = Math.min(1, t.life / 20);
      const x = (t.x + (t.vx ?? 0) * t.age - ox) * z, y = (t.y - oy) * z;
      ctx.lineWidth = Math.max(2, px * 0.2); ctx.strokeStyle = t.big ? '#7a3a00' : 'rgba(0,0,0,0.85)';
      ctx.strokeText(t.txt, x, y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.txt, x, y);
    }
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
    this.events?.draw(ctx, camera, alpha);
  }
}
