// VECTOR STORM core simulation. Pure (no DOM, no THREE): the renderer, audio and HUD only read its state
// and drain its event queue. Deterministic for a given seed + input stream.
import { ARENA, DIFFICULTY, SHIPS, ENEMIES, BOSSES, MUTATORS, CARD_BY_ID, MAX_ENEMIES } from "./data.js";
import { RNG, TAU, clamp, angDiff, hashStr } from "./util.js";
import * as SC from "./scoring.js";
import { drawCards, pickCard, computeStats, instantEffect } from "./upgrades.js";
import { planWave, EVENTS, newTypesAt, isBossWave } from "./director.js";
import { makeEnemy, updateEnemy, hitboxes, onDeath, DEFS } from "./enemies.js";
import { makeBoss, updateBoss, bossHitboxes } from "./bosses.js";
export const MAX_BOMBS = 3; // owner rule: never carry more than 3 bombs


export const mutatorForSeed = (seed) => MUTATORS[((seed >>> 4) % (MUTATORS.length - 1)) + 1];
const CELL = 100, COLS = Math.ceil(ARENA.W / CELL) + 1, ROWS = Math.ceil(ARENA.H / CELL) + 1;
const MAX_EB = 700, MAX_PB = 420, MAX_GEOMS = 320;

export class Sim {
  constructor(o = {}) {
    this.mode = o.mode || "survival";
    this.diffId = o.difficulty || "normal";
    this.diff = DIFFICULTY[this.diffId] || DIFFICULTY.normal;
    this.seed = (o.seed != null ? o.seed : 12345) >>> 0;
    this.mutator = this.mode === "daily" ? (o.mutator || mutatorForSeed(this.seed)) : MUTATORS[0];
    this.mods = this.mutator.mods || {};
    this.shipId = this.mode === "daily" ? "delta" : (o.ship || "delta");
    this.ship = SHIPS.find((s) => s.id === this.shipId) || SHIPS[0];
    this.profile = o.profile || { maxWave: 1, pinwheels: 0 };
    this.god = !!o.god;
    this.W = ARENA.W; this.H = ARENA.H;
    this.rng = new RNG(this.seed ^ 0xa5a5);          // gameplay randomness (spawns, drops, patterns)
    this.draftRng = new RNG(this.seed ^ 0x5151);
    this.speedMul = this.diff.speed * (this.mods.speed || 1);
    this.hpMul = this.diff.hp * (this.mods.hp || 1);
    this.bossHpMul = this.diff.hp;
    this.bulletMul = this.diff.bullet;
    this.bossRate = 1 + (this.diffId === "hard" ? 0.1 : this.diffId === "insane" ? 0.22 : this.diffId === "easy" ? -0.15 : 0);
    this.scoreMul = this.diff.score * (this.mods.score || 1);

    this.t = 0; this.phase = "intro"; this.phaseT = 0;
    this.ev = []; this.achDone = new Set();
    this.picks = Object.assign({}, o.picks || {});
    this.stats = computeStats(this.shipId, this.picks, { speed: this.mods.speed, dmg: this.mods.dmg });
    const lives = Math.max(1, this.ship.lives + this.diff.lives + (this.mods.lives || 0) + (this.picks.plating || 0));
    this.player = {
      x: this.W / 2, y: this.H / 2, vx: 0, vy: 0, aim: 0, r: 13, lives, bombs: Math.min(MAX_BOMBS, this.ship.bombs + (this.mods.bombs || 0) + 2 * (this.picks.munitions || 0)),
      inv: 2.2, fireCd: 0, dashT: 0, dashA: 0, abilityCd: 0, shield: this.stats.shieldCd > 0, shieldCd: 0, od: 0, odCd: this.stats.overdriveCd, boost: 0,
      dead: false, thrust: 0, moving: false, bombCoreCount: 0, hurtT: 0, ax: 1, ay: 0,
    };
    this.sc = SC.newScore();
    this.enemies = []; this.pb = []; this.eb = []; this.geoms = []; this.pups = []; this.beams = []; this.drones = [];
    this.gwells = []; this.swarm = []; this.delayed = [];
    this.hash = new Array(COLS * ROWS); for (let i = 0; i < this.hash.length; i++) this.hash[i] = [];
    this.boxes = [];
    this.slowT = 0; this.vacuum = 0; this.bombFx = null; this.blackout = 0;
    this.wave = 0; this.plan = null; this.wt = 0; this.pending = []; this.bossSpawned = false; this.boss = null; this.bossHitless = true;
    this.event = null; this.rainT = 0; this.waveBombless = true; this.wavesNoDeath = 0; this.lostLifeThisWave = false;
    this.nextLifeAt = 50000; this.nextBombAt = 25000;
    this.draft = null; this.bossesKilled = 0; this.bossRushKills = 0;
    this.run = { kills: 0, bombs: 0, geoms: 0, pinwheels: 0, deaths: 0, bosses: 0, hits: 0, maxMult: 1, bestChain: 0 };
    this.recentKills = []; this.lastKillT = -9;
    this.assistLast = 0;
    this.skipUsed = false;
    this.tut = null;
    this.timeBonus = 0;
    this.finalScore = 0;
    this.startedAt = 0;
    if (this.mode === "tutorial") { this.tut = { step: 0, prog: 0, t: 0, need: 1, spawned: false, bombed: false }; this.player.lives = 99; this.phase = "tutorial"; this.wave = 0; this.emit({ k: "tut", step: 0 }); }
    else this.startWave(o.startWave || 1);
    this.emit({ k: "start", mode: this.mode });
  }

  // ------------------------------------------------------------------ utility
  emit(e) { this.ev.push(e); }
  drain() { const e = this.ev; this.ev = []; return e; }
  ach(slug) { if (this.achDone.has(slug)) return; this.achDone.add(slug); this.emit({ k: "ach", slug }); }
  enemyById(id) { for (const e of this.enemies) if (e.id === id) return e; return null; }
  nearestEnemy(x, y, range, ignoreWarp = true) {
    let best = null, bd = range * range;
    for (const e of this.enemies) { if (e.dead || (ignoreWarp && e.warp > 0) || e.type === "anomaly" || e.hidden) continue; const d = (e.x - x) ** 2 + (e.y - y) ** 2; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  get alive() { return this.phase !== "dead" && this.phase !== "over"; }

  // ------------------------------------------------------------------ waves / director
  startWave(n) {
    this.wave = n; this.wt = 0; this.bossSpawned = false; this.boss = null; this.event = null; this.rainT = 0; this.blackout = 0; this.bossHitless = true;
    this.plan = planWave(this.seed, n, this.mode, this.diffId, this.mutator);
    this.pending = this.plan.groups.map((g) => Object.assign({}, g));
    this.phase = "intro"; this.phaseT = this.mode === "bossrush" ? 2.6 : 2.0;
    this.lostLifeThisWave = false;
    if (n > this.run.maxWave || !this.run.maxWave) this.run.maxWave = n;
    const types = newTypesAt(n);
    this.emit({ k: "wave", n, boss: this.plan.boss, bossIndex: this.plan.bossIndex, event: this.plan.event, newTypes: types, mode: this.mode });
    if (this.mode !== "bossrush" && this.mode !== "tutorial") {
      for (const [w, s] of [[3, "reach_wave_3"], [5, "reach_wave_5"], [7, "reach_wave_7"], [9, "reach_wave_9"], [10, "survive_all"], [15, "wave_15"], [25, "wave_25"]]) if (n >= w) this.ach(s);
    }
    if (n === 1) this.waveBombless = true;
  }

  spawnPoint(pattern, minD = 460) {
    const P = this.player, W = this.W, H = this.H, rng = this.rng;
    for (let tries = 0; tries < 14; tries++) {
      let x, y;
      if (pattern === "ring") { const a = rng.angle(), r = 560 + rng.next() * 240; x = P.x + Math.cos(a) * r; y = P.y + Math.sin(a) * r; }
      else if (pattern === "corner") { x = rng.chance(0.5) ? 90 : W - 90; y = rng.chance(0.5) ? 90 : H - 90; }
      else { const side = rng.int(4); if (side === 0) { x = rng.range(80, W - 80); y = 70; } else if (side === 1) { x = rng.range(80, W - 80); y = H - 70; } else if (side === 2) { x = 70; y = rng.range(80, H - 80); } else { x = W - 70; y = rng.range(80, H - 80); } }
      x = clamp(x, 60, W - 60); y = clamp(y, 60, H - 60);
      if ((x - P.x) ** 2 + (y - P.y) ** 2 > minD * minD) return [x, y];
    }
    const a = rng.angle(); return [clamp(P.x + Math.cos(a) * 700, 60, W - 60), clamp(P.y + Math.sin(a) * 700, 60, H - 60)];
  }

  spawnEnemy(type, x, y, o = {}) {
    if (this.enemies.length >= MAX_ENEMIES + 40) return null;
    const e = makeEnemy(type, x, y, this, o);
    this.enemies.push(e);
    if (e.warp > 0.3) this.emit({ k: "spawn", x, y, type, col: e.def.col, r: e.r });
    return e;
  }

  spawnGroup(g) {
    if (this.enemies.length >= MAX_ENEMIES) return;
    const [ax, ay] = this.spawnPoint(g.pattern || "edge", g.type === "kamikaze" ? 560 : 440);
    const tight = g.type === "swarm" ? 46 : 80;
    let n = g.n;
    for (let i = 0; i < n; i++) {
      const x = clamp(ax + this.rng.range(-tight, tight), 50, this.W - 50), y = clamp(ay + this.rng.range(-tight, tight), 50, this.H - 50);
      this.spawnEnemy(g.type, x, y);
    }
    if (g.type === "well" || g.type === "nest") this.emit({ k: "warn", x: ax, y: ay, kind: "big" });
    if (this.event && this.event.id === "surge" && !g.dup) this.pending.push({ type: g.type, n: Math.max(1, Math.ceil(g.n * 0.7)), t: this.wt + 1.3, pattern: g.pattern, dup: true });
  }

  nonStaticAlive() { let n = 0; for (const e of this.enemies) if (!e.dead && e.type !== "anomaly") n++; return n; }

  updateDirector(dt) {
    if (this.phase === "intro") { this.phaseT -= dt; if (this.phaseT <= 0) { this.phase = "wave"; this.emit({ k: "go", n: this.wave }); } return; }
    if (this.phase === "clear") {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        if (this.mode === "bossrush" && this.bossRushKills >= BOSSES.length) { this.victory(); return; }
        this.openDraft();
      }
      return;
    }
    if (this.phase !== "wave" || this.holdDirector) return;   // holdDirector: test/sandbox hook (no spawns, no wave end)
    this.wt += dt;
    const plan = this.plan;
    if (plan.boss && !this.bossSpawned && this.wt >= 1.2) {
      this.bossSpawned = true;
      const b = makeBoss(plan.bossIndex, plan.bossCycle, this);
      this.boss = b; this.enemies.push(b); this.run.bossStartHits = this.run.hits;
      this.emit({ k: "bossspawn", x: b.x, y: b.y, index: b.bossIndex, name: b.def.name });
    }
    // schedule
    this.pending.sort((a, b) => a.t - b.t);
    while (this.pending.length && this.pending[0].t <= this.wt) { this.spawnGroup(this.pending.shift()); }
    // events
    if (plan.event && !this.event && this.wt >= 5) this.startEvent(plan.event);
    if (this.event) this.updateEvent(dt);
    // wave complete?
    if (this.pending.length === 0 && (!plan.boss || (this.bossSpawned && !this.boss))) {
      if (this.nonStaticAlive() <= (plan.boss ? 0 : 2) || this.wt > plan.span + 55) {
        this.completeWave();
      }
    }
  }

  startEvent(id) {
    const def = EVENTS[id];
    this.event = { id, t: 0, dur: def.dur };
    this.emit({ k: "event", id, name: def.name, sub: def.sub });
    if (id === "blackout") this.blackout = 1;
    if (id === "gravstorm") {
      const n = 2 + Math.floor(this.wave / 10);
      for (let i = 0; i < n; i++) { const [x, y] = this.spawnPoint("ring", 420); const a = this.spawnEnemy("anomaly", x, y, { warp: 0.8 }); if (a) a.st.life = def.dur; }
    }
  }
  updateEvent(dt) {
    const ev = this.event; ev.t += dt;
    if (ev.id === "rain") {
      this.rainT -= dt;
      if (this.rainT <= 0) {
        this.rainT = 0.75;
        const x = clamp(this.player.x + this.rng.range(-650, 650), 40, this.W - 40);
        this.addBeam({ x, y: 0, a: Math.PI / 2, w: 46, warn: 0.95, fire: 0.3, rain: true });
        if (this.rng.chance(0.3)) this.addBeam({ x: 0, y: clamp(this.player.y + this.rng.range(-400, 400), 40, this.H - 40), a: 0, w: 46, warn: 0.95, fire: 0.3, rain: true });
      }
    }
    if (ev.t >= ev.dur) { this.emit({ k: "eventend", id: ev.id }); if (ev.id === "blackout") this.blackout = 0; this.event = null; }
  }

  completeWave() {
    // dissolve what is left into geoms
    for (const e of this.enemies.slice()) if (!e.dead && e.type !== "boss") this.killEnemy(e, { pop: true });
    this.eb.length = 0; this.beams.length = 0;
    if (this.event) { if (this.event.id === "blackout") this.blackout = 0; this.event = null; this.emit({ k: "eventend" }); }
    this.vacuum = 2.4;
    const bonus = this.wave * 250 * (this.mode === "bossrush" ? 0 : 1);
    this.sc.score += bonus;
    if (this.wave === 5 && this.waveBombless && this.mode === "survival") this.ach("no_bomb_run");
    if (!this.lostLifeThisWave) this.wavesNoDeath++; else this.wavesNoDeath = 0;
    if (this.wavesNoDeath >= 5) this.ach("no_death_world");
    this.phase = "clear"; this.phaseT = 2.6;
    this.emit({ k: "clear", n: this.wave, bonus });
    this.checkScoreAch();
  }

  openDraft() {
    const cards = drawCards(this.draftRng, this.picks, 3, this.wave);
    if (!cards.length) { this.nextWave(); return; }
    this.draft = { cards, wave: this.wave };
    this.phase = "draft"; this.phaseT = 0;
    this.emit({ k: "draft", cards });
  }
  nextWave() { this.draft = null; this.startWave(this.wave + 1); }

  pickCard(i) {
    if (this.phase !== "draft" || !this.draft) return false;
    const c = this.draft.cards[i]; if (!c) return false;
    if (!pickCard(this.picks, c.id)) return false;
    const inst = instantEffect(c.id);
    const P = this.player;
    P.lives = Math.min(9, P.lives + inst.lives); P.bombs = Math.min(MAX_BOMBS, P.bombs + inst.bombs);
    const keepShield = P.shield;
    this.stats = computeStats(this.shipId, this.picks, { speed: this.mods.speed, dmg: this.mods.dmg });
    if (this.stats.shieldCd > 0 && !keepShield) P.shield = true;
    if (!this.stats.overdriveCd) P.odCd = 0; else if (P.odCd <= 0) P.odCd = this.stats.overdriveCd;
    this.emit({ k: "card", id: c.id, level: c.level });
    this.ach("first_card");
    if (this.stats.drones >= 3) this.ach("drone_squad");
    if (this.mode === "tutorial") { this.tutNext(); return true; }
    this.nextWave();
    return true;
  }
  skipDraft() {
    if (this.phase !== "draft") return false;
    this.player.bombs = Math.min(MAX_BOMBS, this.player.bombs + 1);
    if (this.mode === "tutorial") { this.tutNext(); return true; }
    this.nextWave(); return true;
  }

  /** N key: skip ahead to a wave the player has reached before. */
  skipWave() {
    if (this.mode !== "survival" || this.phase !== "wave" || this.plan.boss) return false;
    if (this.wave + 1 > (this.profile.maxWave || 1) || isBossWave(this.wave + 1, this.mode)) return false;
    this.completeWave(); this.phaseT = 0.2; this.ach("wave_skip"); return true;
  }

  victory() {
    this.phase = "victory";
    if (this.mode === "bossrush") { this.timeBonus = Math.max(0, Math.floor((1500 - this.t) * 40)); this.sc.score += this.timeBonus; this.ach("boss_rush_clear"); }
    this.finalScore = this.sc.score;
    this.emit({ k: "victory", score: this.sc.score });
  }

  // ------------------------------------------------------------------ projectiles / hazards
  fireBullet(x, y, a, spd, o = {}) {
    if (this.eb.length >= MAX_EB) return null;
    const s = spd * this.bulletMul;
    const b = { x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, a, r: o.r || 7, kind: o.kind || "orb", life: o.life || 5, dmg: 1 };
    this.eb.push(b); return b;
  }
  clearEnemyBullets() { let n = 0; for (const b of this.eb) { if (n++ < 40) this.emit({ k: "spark", x: b.x, y: b.y, col: "hostile", n: 2 }); } this.eb.length = 0; }
  addBeam(o) {
    const b = Object.assign({ x: 0, y: 0, a: 0, w: 24, warn: 1, fire: 0.4, t: 0, rot: 0, len: 3400, dead: false, hitDone: false }, o);
    this.beams.push(b); return b;
  }
  addMine(x, y) { if (this.enemies.length < MAX_ENEMIES + 30) this.spawnEnemy("mine", x, y, { warp: 0.25 }); }
  mineBlast(x, y) {
    this.emit({ k: "boom", x, y, r: 110, col: "yellow" });
    const P = this.player; if ((P.x - x) ** 2 + (P.y - y) ** 2 < (110 + P.r) ** 2) this.hurt();
  }
  wellCollapse(e) {
    this.ach("gravity_well_kill");
    this.delayed.push({ t: 0.7, fn: () => {
      this.emit({ k: "boom", x: e.x, y: e.y, r: 300, col: "white", big: true });
      this.blast(e.x, e.y, 300, 6, 20, true);
    }, x: e.x, y: e.y });
    this.emit({ k: "implode", x: e.x, y: e.y });
  }
  pullPlayer(x, y, R, k, dt) {
    const P = this.player, dx = x - P.x, dy = y - P.y, d = Math.hypot(dx, dy) || 1;
    if (d > R) return; const f = (1 - d / R) ** 1.2 * 900 * k;
    P.vx += (dx / d) * f * dt; P.vy += (dy / d) * f * dt;
  }
  knockPlayer(x, y, R) {
    const P = this.player, dx = P.x - x, dy = P.y - y, d = Math.hypot(dx, dy) || 1;
    if (d < R) { const f = (1 - d / R) * 900; P.vx += (dx / d) * f; P.vy += (dy / d) * f; }
  }

  // ------------------------------------------------------------------ damage / kills
  hurt() {
    const P = this.player;
    if (P.dead || P.inv > 0) return false;
    if (this.god) return false;
    if (P.shield) { P.shield = false; P.shieldCd = this.stats.shieldCd; P.inv = 0.9; this.emit({ k: "shieldbreak", x: P.x, y: P.y }); this.blast(P.x, P.y, 240, 0, 2, false); return true; }
    this.run.hits++; this.bossHitless = false; this.lostLifeThisWave = true;
    if (this.mode === "tutorial") { P.inv = 1.5; this.emit({ k: "hurt", x: P.x, y: P.y, lives: P.lives }); this.blast(P.x, P.y, 240, 0, 2, false); return true; }
    P.lives--; this.run.deaths++;
    SC.loseLife(this.sc, this.stats.keepFrac);
    this.emit({ k: "hurt", x: P.x, y: P.y, lives: P.lives });
    this.blast(P.x, P.y, 300, 0, 3, false);
    if (this.mode !== "bossrush") this.eb.length = 0; else for (const b of this.eb) { if ((b.x - P.x) ** 2 + (b.y - P.y) ** 2 < 300 * 300) b.life = 0; }
    if (P.lives <= 0) { this.die(); return true; }
    P.inv = 2.4 + (this.stats.lastStand ? 1 + this.stats.lastStand : 0);
    P.hurtT = 0.4;
    if (this.stats.lastStand) this.slowT = Math.max(this.slowT, 1 + this.stats.lastStand);
    return true;
  }
  die() {
    const P = this.player; P.dead = true; this.phase = "dead"; this.phaseT = 2.0;
    this.emit({ k: "death", x: P.x, y: P.y });
    this.finalScore = this.sc.score;
  }

  /** Area damage. boss gets bossDmg; others get dmg (99 = kill). */
  blast(x, y, R, bossDmg, dmg, clearBullets) {
    for (const e of this.enemies.slice()) {
      if (e.dead || e.warp > 0 && e.type !== "boss") continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d > R + e.r) continue;
      if (e.type === "boss") { if (bossDmg > 0) this.damageEnemy(e, bossDmg, { src: "blast" }); }
      else if (e.type === "anomaly") continue;
      else this.damageEnemy(e, dmg, { src: "blast", noChain: true });
    }
    if (clearBullets) for (let i = this.eb.length - 1; i >= 0; i--) { const b = this.eb[i]; if ((b.x - x) ** 2 + (b.y - y) ** 2 < R * R) { b.life = 0; } }
  }

  damageEnemy(e, dmg, o = {}) {
    if (e.dead) return false;
    if (e.type === "anomaly") return false;
    if (e.type === "boss") {
      if (e.warp > 0 || e.invuln > 0) { this.emit({ k: "spark", x: e.x, y: e.y, col: "white", n: 2 }); return false; }
    } else if (e.warp > 0) return false;
    if (e.type === "mimic" && e.st.mode === "hidden") { e.st.mode = "lunge"; e.st.t = 1.2; e.hidden = false; this.emit({ k: "reveal", x: e.x, y: e.y }); }
    e.hp -= dmg; e.flash = 0.09;
    if (e.type === "boss") this.emit({ k: "bosshit", x: e.x, y: e.y });
    else this.emit({ k: "hit", x: o.x != null ? o.x : e.x, y: o.y != null ? o.y : e.y, col: e.def.col, big: e.r >= 20 });
    if (e.hp <= 0) { if (e.type === "boss") this.killBoss(e); else this.killEnemy(e, o); return true; }
    return true;
  }

  killEnemy(e, o = {}) {
    if (e.dead) return;
    e.dead = true;
    const def = e.def;
    onDeath(e, this);
    let pts = 0;
    if (!o.pop) {
      const surge = this.event && this.event.id === "surge" ? 1.5 : 1;
      pts = SC.addKill(this.sc, def.pts, this.scoreMul * surge, this.stats.chainWindow);
      this.run.kills++; this.ach("first_kill");
      if (e.type === "pinwheel") { this.run.pinwheels++; if ((this.profile.pinwheels || 0) + this.run.pinwheels >= 20) this.ach("pinwheel_clear"); }
      this.recentKills.push(this.t); while (this.recentKills.length && this.recentKills[0] < this.t - 1) this.recentKills.shift();
      if (this.recentKills.length >= 5) this.ach("multikill_5");
      if (o.chainKill) { o.chainKill.n++; }
      // bomb core
      if (this.stats.bombCoreKills) { this.player.bombCoreCount++; if (this.player.bombCoreCount >= this.stats.bombCoreKills) { this.player.bombCoreCount = 0; this.player.bombs = Math.min(MAX_BOMBS, this.player.bombs + 1); this.emit({ k: "bombgain", x: this.player.x, y: this.player.y }); } }
      this.checkScoreAch();
    }
    let ng = def.geoms || 0;
    if (ng && this.stats.geomLuck && this.rng.chance(this.stats.geomLuck * 0.6)) ng += Math.max(1, Math.round(ng * this.stats.geomLuck));
    if (o.pop && ng) ng = Math.max(1, Math.ceil(ng * 0.5));
    for (let i = 0; i < ng; i++) this.addGeom(e.x, e.y);
    this.dropPower(e);
    this.emit({ k: "kill", x: e.x, y: e.y, col: def.col, r: e.r, type: e.type, pts, shape: def.shape, big: e.r >= 20, pop: !!o.pop, a: e.spin || e.a });
    if (e.type === "snake") this.emit({ k: "snakeboom", x: e.x, y: e.y, trail: e.st.trail.slice(0, 40) });
  }

  killBoss(e) {
    if (e.dead) return; e.dead = true;
    const def = e.def;
    this.run.bosses++; this.bossesKilled++;
    const pts = SC.addKill(this.sc, def.pts, this.scoreMul, this.stats.chainWindow);
    this.run.kills++;
    for (let i = 0; i < 40; i++) this.addGeom(e.x + this.rng.range(-60, 60), e.y + this.rng.range(-60, 60));
    this.pups.push({ kind: "bomb", x: e.x, y: e.y, vx: 0, vy: 0, life: 25 }); this.pups.push({ kind: "life", x: e.x + 40, y: e.y, vx: 0, vy: 0, life: 25 });
    this.emit({ k: "bossdie", x: e.x, y: e.y, name: def.name, index: e.bossIndex, pts, r: e.r, col: def.col });
    this.clearEnemyBullets(); this.beams.length = 0;
    for (const o of this.enemies) if (o !== e && !o.dead) this.killEnemy(o, { pop: true });
    const i = e.bossIndex;
    if (i === 0) this.ach("boss_world1"); else if (i === 1) this.ach("boss_world2"); else if (i === 2) this.ach("boss_world3"); else if (i === 4) this.ach("boss_hivemind"); else if (i === 5) this.ach("boss_eclipse");
    if (this.bossHitless) this.ach("world_3_no_hit");
    if (this.mode === "bossrush") this.bossRushKills++;
    this.boss = null;
    this.checkScoreAch();
  }

  addGeom(x, y) {
    if (this.geoms.length >= MAX_GEOMS) this.geoms.shift();
    const a = this.rng.angle(), s = 60 + this.rng.next() * 160;
    this.geoms.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 11, v: 1 });
  }
  dropPower(e) {
    if (e.type === "boss" || e.type === "mine" || e.type === "shard" || e.type === "pod" || e.type === "swarm") return;
    const p = Math.min(0.06, 0.012 + e.def.cost * 0.006);
    if (!this.rng.chance(p)) return;
    const r = this.rng.next();
    const kind = r < 0.5 ? "od" : r < 0.88 ? "bomb" : "life";
    this.pups.push({ kind, x: e.x, y: e.y, vx: 0, vy: 0, life: 14 });
  }

  checkScoreAch() {
    const s = this.sc.score;
    if (this.mode === "tutorial") return;
    if (s >= 50000) this.ach("score_50k"); if (s >= 100000) this.ach("score_100k"); if (s >= 500000) this.ach("score_500k");
    const m = this.sc.mult; if (m >= 25) this.ach("multiplier_25"); if (m >= 50) this.ach("multiplier_50"); if (m >= 99) this.ach("multiplier_max");
    if (this.sc.multHoldT >= 15) this.ach("long_combo_15s");
    const P = this.player;
    while (s >= this.nextLifeAt) { P.lives = Math.min(9, P.lives + 1); this.lifeStep = (this.lifeStep || 100000) * 1.5; this.nextLifeAt += this.lifeStep; this.emit({ k: "lifegain", x: P.x, y: P.y }); }
    while (s >= this.nextBombAt) { P.bombs = Math.min(MAX_BOMBS, P.bombs + 1); this.bombStep = (this.bombStep || 30000) * 1.3; this.nextBombAt += this.bombStep; this.emit({ k: "bombgain", x: P.x, y: P.y }); }
  }

  // ------------------------------------------------------------------ player actions
  doBomb() {
    const P = this.player;
    if (P.bombs <= 0 || P.dead) return false;
    P.bombs--; this.run.bombs++; this.waveBombless = false; this.ach("first_bomb");
    if (this.mode === "tutorial") this.tut.bombed = true;
    const R = 560 * this.stats.bombRadius, type = this.stats.bombType;
    P.inv = Math.max(P.inv, 0.7);
    this.emit({ k: "bomb", x: P.x, y: P.y, r: R, type });
    if (type === "nova") { this.blast(P.x, P.y, R, 70, 99, true); }
    else if (type === "emp") {
      this.clearEnemyBullets();
      for (const e of this.enemies) if (!e.dead) { e.frozen = 3; if (e.type === "boss") this.damageEnemy(e, 40, { src: "bomb" }); else if (e.type !== "anomaly") this.damageEnemy(e, 2, { src: "bomb" }); }
      this.emit({ k: "ring", x: P.x, y: P.y, r: 1200, col: "teal", big: true });
    } else if (type === "singularity") { this.bombFx = { t: 1.0, x: P.x, y: P.y, R }; this.emit({ k: "implode", x: P.x, y: P.y }); }
    else if (type === "cluster") {
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, cx = P.x + Math.cos(a) * 320, cy = P.y + Math.sin(a) * 320; this.delayed.push({ t: 0.08 * i + 0.1, fn: () => { this.emit({ k: "boom", x: cx, y: cy, r: 220, col: "white" }); this.blast(cx, cy, 220, 18, 99, true); } }); }
      this.blast(P.x, P.y, 200, 25, 99, true);
    }
    return true;
  }
  doAbility(mx, my) {
    const P = this.player;
    if (P.abilityCd > 0 || P.dead) return false;
    const ab = this.ship.ability, st = this.stats;
    P.abilityCd = st.abilityCd;
    if (ab === "dash") { const l = Math.hypot(mx, my); P.dashA = l > 0.2 ? Math.atan2(my, mx) : P.aim; P.dashT = 0.2; P.inv = Math.max(P.inv, 0.32); this.emit({ k: "dash", x: P.x, y: P.y, a: P.dashA }); }
    else if (ab === "timeslow") { this.slowT = Math.max(this.slowT, 3.2); this.emit({ k: "slowfield", x: P.x, y: P.y }); }
    else if (ab === "pulse") { this.blast(P.x, P.y, 430, 5, 2, true); for (const e of this.enemies) { if (e.dead || e.type === "boss" || e.type === "well" || e.type === "anomaly") continue; const dx = e.x - P.x, dy = e.y - P.y, d = Math.hypot(dx, dy) || 1; if (d < 450) { e.vx += (dx / d) * 700; e.vy += (dy / d) * 700; } } P.inv = Math.max(P.inv, 0.5); this.emit({ k: "ring", x: P.x, y: P.y, r: 430, col: "player", big: false }); this.emit({ k: "pulsewave", x: P.x, y: P.y }); }
    else if (ab === "blink") {
      const l = Math.hypot(mx, my), a = l > 0.2 ? Math.atan2(my, mx) : P.aim, D = 300;
      const ox = P.x, oy = P.y; P.x = clamp(P.x + Math.cos(a) * D, 20, this.W - 20); P.y = clamp(P.y + Math.sin(a) * D, 20, this.H - 20);
      P.inv = Math.max(P.inv, 0.35);
      // cut through enemies along the path
      const vx = P.x - ox, vy = P.y - oy, L2 = vx * vx + vy * vy || 1;
      for (const e of this.enemies.slice()) { if (e.dead || e.warp > 0 || e.type === "anomaly") continue; const t = clamp(((e.x - ox) * vx + (e.y - oy) * vy) / L2, 0, 1); const cx = ox + vx * t, cy = oy + vy * t; if ((e.x - cx) ** 2 + (e.y - cy) ** 2 < (e.r + 26) ** 2) this.damageEnemy(e, e.type === "boss" ? 12 : 4, { src: "blink" }); }
      this.emit({ k: "blink", x: ox, y: oy, x2: P.x, y2: P.y, col: "player", mine: true });
    }
    this.emit({ k: "ability", ship: this.ship.id });
    return true;
  }

  // ------------------------------------------------------------------ main step
  step(dt, inp = {}) {
    if (this.phase === "over") return;
    this.t += dt;
    const P = this.player;
    // time scales
    let edt = dt;
    if (this.slowT > 0) { this.slowT -= dt; edt = dt * 0.38; }
    if (this.mode === "tutorial") this.updateTutorial(dt);
    else this.updateDirector(dt);
    if (this.phase === "draft") { this.hashAndCleanup(); return; }
    if (this.phase === "dead") { this.phaseT -= dt; this.updateParticlesOnly(dt); if (this.phaseT <= 0) { this.phase = "over"; this.emit({ k: "over", score: this.sc.score }); } return; }
    if (this.phase === "victory") { this.updatePlayer(dt, inp); this.updateBullets(dt, edt); this.updatePickups(dt); this.cleanup(); return; }

    this.updatePlayer(dt, inp);
    this.updateGravity(edt);
    this.updateBullets(dt, edt);
    this.updateEnemies(edt);
    this.updateBeams(edt);
    this.buildHash();
    this.collide(dt, edt);
    this.updatePickups(dt);
    this.updateBombFx(dt);
    // delayed
    for (let i = this.delayed.length - 1; i >= 0; i--) { const d = this.delayed[i]; d.t -= dt; if (d.t <= 0) { this.delayed.splice(i, 1); d.fn(); } }
    SC.tickChain(this.sc, dt);
    if (this.sc.mult !== this._lastMult) { if (this._lastMult && this.sc.mult > this._lastMult) { this.emit({ k: "mult", v: this.sc.mult }); } this._lastMult = this.sc.mult; this.checkScoreAch(); }
    if (this.sc.multHoldT >= 15) this.ach("long_combo_15s");
    this.run.maxMult = Math.max(this.run.maxMult, this.sc.maxMult); this.run.bestChain = this.sc.bestChain;
    if (inp.skip) this.skipWave();
    this.cleanup();
  }

  updateParticlesOnly(dt) { for (const e of this.enemies) { e.x += e.vx * dt; e.y += e.vy * dt; } this.cleanup(); }

  updatePlayer(dt, inp) {
    const P = this.player, st = this.stats;
    if (P.dead) return;
    if (P.inv > 0) P.inv -= dt; if (P.hurtT > 0) P.hurtT -= dt;
    if (P.abilityCd > 0) P.abilityCd -= dt;
    if (P.boost > 0) P.boost -= dt;
    // shield recharge
    if (st.shieldCd > 0 && !P.shield) { P.shieldCd -= dt; if (P.shieldCd <= 0) { P.shield = true; this.emit({ k: "shieldup", x: P.x, y: P.y }); } }
    // overdrive card
    if (st.overdriveCd > 0) { if (P.od > 0) P.od -= dt; else { P.odCd -= dt; if (P.odCd <= 0) { P.od = st.overdriveDur; P.odCd = st.overdriveCd; this.emit({ k: "overdrive", x: P.x, y: P.y }); } } }
    // movement
    let mx = inp.mx || 0, my = inp.my || 0; const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
    P.moving = ml > 0.1;
    const spd = st.speed * (P.boost > 0 ? 1.12 : 1);
    if (P.dashT > 0) { P.dashT -= dt; P.vx = Math.cos(P.dashA) * 1150; P.vy = Math.sin(P.dashA) * 1150; }
    else { const tx = mx * spd, ty = my * spd, k = Math.min(1, (ml > 0.05 ? 11 : 7) * dt); P.vx += (tx - P.vx) * k; P.vy += (ty - P.vy) * k; }
    P.x += P.vx * dt; P.y += P.vy * dt;
    const m = 18;
    if (P.x < m) { P.x = m; P.vx = Math.max(0, P.vx); } else if (P.x > this.W - m) { P.x = this.W - m; P.vx = Math.min(0, P.vx); }
    if (P.y < m) { P.y = m; P.vy = Math.max(0, P.vy); } else if (P.y > this.H - m) { P.y = this.H - m; P.vy = Math.min(0, P.vy); }
    P.thrust = Math.hypot(P.vx, P.vy) / Math.max(1, spd);
    // aim (+ assist)
    const al = Math.hypot(inp.ax || 0, inp.ay || 0);
    let aimOn = al > 0.25;
    if (aimOn) {
      let a = Math.atan2(inp.ay, inp.ax);
      const as = inp.assist || 0;
      if (as > 0) {
        let best = null, bd = 1e9; const cone = 0.18 + 0.32 * as;
        for (const e of this.enemies) { if (e.dead || e.warp > 0 || e.type === "anomaly" || e.hidden) continue; const dx = e.x - P.x, dy = e.y - P.y, d = Math.hypot(dx, dy); if (d > 950) continue; const da = Math.abs(angDiff(a, Math.atan2(dy, dx))) - Math.atan2(e.r, d); if (da < cone && da + d * 0.0004 < bd) { bd = da + d * 0.0004; best = e; } }
        if (best) { const ta = Math.atan2(best.y - P.y, best.x - P.x); a += angDiff(a, ta) * as * 0.7; }
      }
      P.aim = a; P.ax = Math.cos(a); P.ay = Math.sin(a);
    } else if (ml > 0.2 && !inp.fire) { /* keep aim; renderer may bank */ }
    // firing
    P.fireCd -= dt;
    const firing = !!inp.fire;
    if (firing && P.fireCd <= 0) this.shoot();
    if (inp.bomb) this.doBomb();
    if (inp.ability) this.doAbility(mx, my);
    // drones
    const nd = st.drones; this.drones.length = 0;
    for (let i = 0; i < nd; i++) {
      const a = this.t * 2.6 + (i * TAU) / nd;
      const d = { x: P.x + Math.cos(a) * 78, y: P.y + Math.sin(a) * 78, a, cd: (P._dcd && P._dcd[i]) || 0 };
      this.drones.push(d);
    }
    if (!P._dcd) P._dcd = [];
    for (let i = 0; i < nd; i++) {
      P._dcd[i] = (P._dcd[i] || 0) - dt;
      if (P._dcd[i] <= 0) { const d = this.drones[i], t = this.nearestEnemy(d.x, d.y, 480); if (t && this.pb.length < MAX_PB) { P._dcd[i] = 0.5; const a = Math.atan2(t.y - d.y, t.x - d.x); this.pb.push(this.mkBullet(d.x, d.y, a, st.bspeed * 0.9, st.dmg * 0.5, 0.8, { pierce: 0 })); } }
    }
    // magnet / vacuum handled in updatePickups
    // thrust trail event
    if (P.thrust > 0.15) this.emit({ k: "thrust", x: P.x, y: P.y, vx: P.vx, vy: P.vy, a: P.aim, t: P.thrust });
  }

  // Homing Rounds: only bullets that are already roughly pointing at an enemy bend toward it
  // (forward cone + short range), so it assists aim instead of replacing it.
  homingTarget(b) {
    const L = b.homing, range = 260 + 55 * L, cone = 0.75 + 0.2 * L, cur = Math.atan2(b.vy, b.vx);
    let best = null, bd = range * range;
    for (const e of this.enemies) {
      if (e.dead || e.warp > 0) continue;
      const dx = e.x - b.x, dy = e.y - b.y, d2 = dx * dx + dy * dy;
      if (d2 >= bd || Math.abs(angDiff(cur, Math.atan2(dy, dx))) > cone) continue;
      bd = d2; best = e;
    }
    return best;
  }

  mkBullet(x, y, a, spd, dmg, size, o = {}) {
    const st = this.stats;
    return { x, y, px: x, py: y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, a, r: 5 * st.bsize * size, dmg: st.homing ? dmg * (1 - 0.08 * st.homing) : dmg, life: 1.25, pierce: o.pierce != null ? o.pierce : st.pierce, homing: st.homing, ric: st.ricochet, hit: [], tg: null, tgT: 0, chain: o.chain !== false };
  }
  shoot() {
    const P = this.player, st = this.stats;
    if (this.pb.length > MAX_PB - 12) return;
    const rate = st.fireRate * (P.boost > 0 ? 1.6 : 1) * (P.od > 0 ? 1.8 : 1);
    P.fireCd = 1 / rate; if (P.fireCd < 0.02) P.fireCd = 0.02;
    const n = st.shots, fan = st.fan;
    for (let i = 0; i < n; i++) {
      const off = n === 1 ? (this.rng.next() - 0.5) * 0.03 : (i - (n - 1) / 2) * fan;
      const a = P.aim + off;
      this.pb.push(this.mkBullet(P.x + Math.cos(a) * 18, P.y + Math.sin(a) * 18, a, st.bspeed, st.dmg, 1));
    }
    if (st.rear) { const dirs = st.rear >= 2 ? [Math.PI, Math.PI / 2, -Math.PI / 2] : [Math.PI]; for (const o of dirs) { const a = P.aim + o; this.pb.push(this.mkBullet(P.x, P.y, a, st.bspeed * 0.9, st.dmg * 0.6, 0.85, { chain: false })); } }
    this.emit({ k: "shoot", x: P.x, y: P.y, a: P.aim, n });
  }

  updateGravity(dt) {
    this.gwells.length = 0;
    for (const e of this.enemies) {
      if (e.dead || e.warp > 0 || e.frozen > 0) continue;
      if (e.type === "well" || e.type === "anomaly") this.gwells.push({ x: e.x, y: e.y, R: e.st.pullR, k: e.type === "well" ? 1 : 0.8, e });
      else if (e.type === "boss" && e.def.pull) this.gwells.push({ x: e.x, y: e.y, R: e.def.pull, k: 0.8, e });
    }
    if (this.swarmCount) { /* noop */ }
    this.swarm.length = 0; for (const e of this.enemies) if (e.type === "swarm" && !e.dead && e.warp <= 0) this.swarm.push(e);
    if (!this.gwells.length) return;
    const P = this.player;
    for (const w of this.gwells) {
      if (!P.dead && P.dashT <= 0) this.pullPlayer(w.x, w.y, w.R, w.k, dt);
      for (const b of this.pb) { const dx = w.x - b.x, dy = w.y - b.y, d = Math.hypot(dx, dy) || 1; if (d < w.R) { const f = (1 - d / w.R) * 2600 * w.k * dt; b.vx += (dx / d) * f; b.vy += (dy / d) * f; } }
      for (const b of this.eb) { const dx = w.x - b.x, dy = w.y - b.y, d = Math.hypot(dx, dy) || 1; if (d < w.R) { const f = (1 - d / w.R) * 1500 * w.k * dt; b.vx += (dx / d) * f; b.vy += (dy / d) * f; } }
      for (const e of this.enemies) { if (e.dead || e.type === "well" || e.type === "anomaly" || e.type === "boss" || e.warp > 0) continue; const dx = w.x - e.x, dy = w.y - e.y, d = Math.hypot(dx, dy) || 1; if (d < w.R * 0.8) { const f = (1 - d / (w.R * 0.8)) * 180 * dt; e.x += (dx / d) * f; e.y += (dy / d) * f; } }
    }
  }

  updateBullets(dt, edt) {
    const P = this.player, st = this.stats;
    for (let i = 0; i < this.pb.length; i++) {
      const b = this.pb[i];
      b.px = b.x; b.py = b.y;
      if (b.homing) {
        b.tgT -= dt;
        if (!b.tg || b.tg.dead || b.tgT <= 0) { b.tg = this.homingTarget(b); b.tgT = 0.2; }
        if (b.tg) { const sp = Math.hypot(b.vx, b.vy), cur = Math.atan2(b.vy, b.vx), want = Math.atan2(b.tg.y - b.y, b.tg.x - b.x), na = cur + clamp(angDiff(cur, want), -dt * (1.3 + 0.7 * b.homing), dt * (1.3 + 0.7 * b.homing)); b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp; }
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.x < 0 || b.x > this.W) { if (b.ric > 0) { b.ric--; b.vx = -b.vx; b.x = clamp(b.x, 1, this.W - 1); b.hit.length = 0; this.emit({ k: "spark", x: b.x, y: b.y, col: "player", n: 2 }); } else { b.life = 0; this.emit({ k: "wallhit", x: b.x, y: b.y }); } }
      if (b.y < 0 || b.y > this.H) { if (b.ric > 0) { b.ric--; b.vy = -b.vy; b.y = clamp(b.y, 1, this.H - 1); b.hit.length = 0; this.emit({ k: "spark", x: b.x, y: b.y, col: "player", n: 2 }); } else { b.life = 0; this.emit({ k: "wallhit", x: b.x, y: b.y }); } }
    }
    for (let i = 0; i < this.eb.length; i++) {
      const b = this.eb[i];
      b.x += b.vx * edt; b.y += b.vy * edt; b.life -= edt;
      if (b.x < -20 || b.x > this.W + 20 || b.y < -20 || b.y > this.H + 20) b.life = 0;
      if (!P.dead) {
        const dx = b.x - P.x, dy = b.y - P.y, rr = b.r + P.r * 0.75;
        if (dx * dx + dy * dy < rr * rr) { if (P.inv <= 0) { b.life = 0; this.hurt(); } }
      }
      // drones block
      for (let k = 0; k < this.drones.length; k++) { const d = this.drones[k]; if ((b.x - d.x) ** 2 + (b.y - d.y) ** 2 < (b.r + 11) ** 2) { b.life = 0; this.emit({ k: "spark", x: b.x, y: b.y, col: "player", n: 3 }); break; } }
    }
    void st;
  }

  updateEnemies(edt) {
    // boss first so patterns spawn into this frame
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i]; if (e.dead) continue;
      if (e.type === "boss") updateBoss(e, edt, this); else updateEnemy(e, edt, this);
    }
  }

  updateBeams(edt) {
    const P = this.player;
    for (const b of this.beams) {
      b.t += edt;
      if (b.follow) { if (b.follow.dead) { b.dead = true; continue; } b.x = b.follow.x; b.y = b.follow.y; }
      if (b.t > b.warn) b.a += b.rot * edt;
      if (b.t > b.warn + b.fire) { b.dead = true; continue; }
      if (b.t > b.warn && !P.dead && P.inv <= 0) {
        const dx = P.x - b.x, dy = P.y - b.y, ca = Math.cos(b.a), sa = Math.sin(b.a), along = dx * ca + dy * sa, perp = Math.abs(-dx * sa + dy * ca);
        if (along > 0 && along < b.len && perp < b.w / 2 + P.r * 0.7) this.hurt();
      }
    }
  }

  updateBombFx(dt) {
    const f = this.bombFx; if (!f) return;
    f.t -= dt;
    for (const e of this.enemies) { if (e.dead || e.type === "boss" || e.type === "well" || e.type === "anomaly") continue; const dx = f.x - e.x, dy = f.y - e.y, d = Math.hypot(dx, dy) || 1; if (d < 800) { const s = 900 * dt; e.x += (dx / d) * Math.min(s, d); e.y += (dy / d) * Math.min(s, d); } }
    for (const b of this.eb) { const dx = f.x - b.x, dy = f.y - b.y, d = Math.hypot(dx, dy) || 1; if (d < 800) { b.x += (dx / d) * Math.min(900 * dt, d); b.y += (dy / d) * Math.min(900 * dt, d); } }
    if (f.t <= 0) { this.emit({ k: "boom", x: f.x, y: f.y, r: f.R * 1.2, col: "white", big: true }); this.blast(f.x, f.y, f.R * 1.2, 90, 99, true); this.bombFx = null; }
  }

  updatePickups(dt) {
    const P = this.player;
    const mag = this.vacuum > 0 ? 9999 : Math.max(this.stats.magnet, this.mode === "tutorial" ? 340 : 0);
    if (this.vacuum > 0) this.vacuum -= dt;
    for (const g of this.geoms) {
      g.life -= dt; g.x += g.vx * dt; g.y += g.vy * dt; g.vx *= 1 - 2.2 * dt; g.vy *= 1 - 2.2 * dt;
      if (g.x < 8 || g.x > this.W - 8) g.vx = -g.vx; if (g.y < 8 || g.y > this.H - 8) g.vy = -g.vy;
      g.x = clamp(g.x, 8, this.W - 8); g.y = clamp(g.y, 8, this.H - 8);
      if (P.dead) continue;
      const dx = P.x - g.x, dy = P.y - g.y, d = Math.hypot(dx, dy) || 1;
      if (d < mag) { const s = (this.vacuum > 0 ? 1500 : 620) * (1 - d / (mag + 1)) + 260; g.x += (dx / d) * s * dt; g.y += (dy / d) * s * dt; }
      if (d < 24) {
        g.life = 0;
        const up = SC.addGeoms(this.sc, g.v);
        this.run.geoms++;
        this.emit({ k: "geom", x: g.x, y: g.y, up });
        if (up) this.checkScoreAch();
      }
    }
    for (const p of this.pups) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (P.dead) continue;
      const dx = P.x - p.x, dy = P.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d < 200) { p.x += (dx / d) * 300 * dt; p.y += (dy / d) * 300 * dt; }
      if (d < 28) {
        p.life = 0;
        if (p.kind === "life") { P.lives = Math.min(9, P.lives + 1); this.ach("extra_life"); }
        else if (p.kind === "bomb") P.bombs = Math.min(MAX_BOMBS, P.bombs + 1);
        else { P.boost = 8; this.ach("speed_boost"); }
        this.emit({ k: "pickup", kind: p.kind, x: p.x, y: p.y });
      }
    }
  }

  // ------------------------------------------------------------------ spatial hash + collisions
  buildHash() {
    for (let i = 0; i < this.hash.length; i++) this.hash[i].length = 0;
    this.boxes.length = 0;
    const push = (e, x, y, r, part, blk) => { const bx = { e, x, y, r, part, blk: !!blk }; this.boxes.push(bx);
      const rr = r + 10, x0 = clamp(Math.floor((x - rr) / CELL), 0, COLS - 1), x1 = clamp(Math.floor((x + rr) / CELL), 0, COLS - 1), y0 = clamp(Math.floor((y - rr) / CELL), 0, ROWS - 1), y1 = clamp(Math.floor((y + rr) / CELL), 0, ROWS - 1);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) this.hash[cy * COLS + cx].push(bx); };
    for (const e of this.enemies) {
      if (e.dead || e.warp > 0 && e.type !== "boss") continue;
      if (e.type === "boss") bossHitboxes(e, push); else if (e.type === "anomaly") continue; else hitboxes(e, push);
    }
  }

  collide(dt, edt) {
    const P = this.player;
    // player bullets vs enemies
    for (let i = 0; i < this.pb.length; i++) {
      const b = this.pb[i]; if (b.life <= 0) continue;
      const cx = clamp(Math.floor(b.x / CELL), 0, COLS - 1), cy = clamp(Math.floor(b.y / CELL), 0, ROWS - 1);
      const cell = this.hash[cy * COLS + cx];
      for (let k = 0; k < cell.length && b.life > 0; k++) {
        const hb = cell[k], e = hb.e; if (e.dead) continue;
        const dx = b.x - hb.x, dy = b.y - hb.y, rr = hb.r + b.r;
        if (dx * dx + dy * dy > rr * rr) continue;
        if (hb.blk) { b.life = 0; this.emit({ k: "spark", x: b.x, y: b.y, col: "teal", n: 3 }); this.emit({ k: "block", x: b.x, y: b.y }); break; }
        if (b.hit.indexOf(e.id) >= 0) continue;
        if (e.type === "guardian") { const ang = Math.atan2(b.y - e.y, b.x - e.x); if (Math.abs(angDiff(e.st.sh, ang)) < 1.2) { b.life = 0; this.emit({ k: "spark", x: b.x, y: b.y, col: "teal", n: 3 }); this.emit({ k: "block", x: b.x, y: b.y }); break; } }
        b.hit.push(e.id);
        const ok = this.damageEnemy(e, b.dmg, { x: b.x, y: b.y });
        if (ok && b.chain && this.stats.chainChance && this.rng.next() < this.stats.chainChance) this.chainFrom(e, this.stats.chainJumps, b.dmg * 0.7);
        if (b.pierce > 0) b.pierce--; else b.life = 0;
      }
    }
    // enemy contact with player
    if (!P.dead && P.inv <= 0) {
      for (let i = 0; i < this.boxes.length; i++) {
        const hb = this.boxes[i]; if (hb.blk) continue; const e = hb.e; if (e.dead || e.frozen > 0 && false) continue;
        let rr = hb.r;
        if (e.type === "well") rr *= 0.5; if (e.type === "mine" || e.type === "pod" && false) continue;
        if (e.type === "mimic" && e.st.mode === "hidden") rr *= 0.8;
        const dx = P.x - hb.x, dy = P.y - hb.y, r2 = rr + P.r * 0.8;
        if (dx * dx + dy * dy < r2 * r2) {
          if (e.type === "mimic" && e.st.mode === "hidden") { e.st.mode = "lunge"; e.st.t = 1; e.hidden = false; }
          this.hurt();
          if (e.type !== "boss" && e.type !== "well" && e.type !== "nest" && e.type !== "guardian") this.killEnemy(e, { noScore: false });
          break;
        }
      }
    }
    // dash / pulse trample: dash damages weak things
    if (P.dashT > 0 && this.ship.ability === "dash") for (const e of this.enemies) { if (e.dead || e.warp > 0 || e.type === "boss" || e.type === "well" || e.type === "anomaly") continue; if ((e.x - P.x) ** 2 + (e.y - P.y) ** 2 < (e.r + 30) ** 2) this.damageEnemy(e, 1, { src: "dash" }); }
    void dt; void edt;
  }

  chainFrom(src, jumps, dmg) {
    const pts = [[src.x, src.y]]; let cur = src; const used = new Set([src.id]); const co = { n: 0 };
    for (let j = 0; j < jumps; j++) {
      let best = null, bd = 230 * 230;
      for (const e of this.enemies) { if (e.dead || used.has(e.id) || e.warp > 0 || e.type === "anomaly" || e.hidden) continue; const d = (e.x - cur.x) ** 2 + (e.y - cur.y) ** 2; if (d < bd) { bd = d; best = e; } }
      if (!best) break; used.add(best.id); pts.push([best.x, best.y]); this.damageEnemy(best, dmg, { noChain: true, chainKill: co }); cur = best;
    }
    if (pts.length > 1) this.emit({ k: "chain", pts });
    if (co.n >= 5) this.ach("chain_lightning_5");
  }

  // ------------------------------------------------------------------ cleanup
  cleanup() {
    // cleanup the world arrays (swap-remove would reorder; keep order stable for determinism)
    let w = 0;
    for (let i = 0; i < this.enemies.length; i++) { const e = this.enemies[i]; if (!e.dead) this.enemies[w++] = e; }
    this.enemies.length = w;
    w = 0; for (let i = 0; i < this.pb.length; i++) { const b = this.pb[i]; if (b.life > 0) this.pb[w++] = b; } this.pb.length = w;
    w = 0; for (let i = 0; i < this.eb.length; i++) { const b = this.eb[i]; if (b.life > 0) this.eb[w++] = b; } this.eb.length = w;
    w = 0; for (let i = 0; i < this.geoms.length; i++) { const b = this.geoms[i]; if (b.life > 0) this.geoms[w++] = b; } this.geoms.length = w;
    w = 0; for (let i = 0; i < this.pups.length; i++) { const b = this.pups[i]; if (b.life > 0) this.pups[w++] = b; } this.pups.length = w;
    w = 0; for (let i = 0; i < this.beams.length; i++) { const b = this.beams[i]; if (!b.dead) this.beams[w++] = b; } this.beams.length = w;
    if (this.boss && this.boss.dead) this.boss = null;
  }
  hashAndCleanup() { this.cleanup(); }

  // ------------------------------------------------------------------ tutorial
  updateTutorial(dt) {
    const T = this.tut, P = this.player;
    if (this.phase === "draft") return;
    T.t += dt;
    const spawnAt = (type, n, minD = 420) => { for (let i = 0; i < n; i++) { const [x, y] = this.spawnPoint("ring", minD); this.spawnEnemy(type, x, y); } };
    switch (T.step) {
      case 0: // move
        if (!T.start) T.start = { x: P.x, y: P.y, d: 0, px: P.x, py: P.y };
        T.start.d += Math.hypot(P.x - T.start.px, P.y - T.start.py); T.start.px = P.x; T.start.py = P.y; T.prog = Math.min(1, T.start.d / 600);
        if (T.prog >= 1) this.tutNext(); break;
      case 1: // shoot
        if (!T.spawned) { T.spawned = true; T.kills0 = this.run.kills; spawnAt("drifter", 4, 380); }
        T.prog = Math.min(1, (this.run.kills - T.kills0) / 4); if (T.prog >= 1) this.tutNext(); break;
      case 2: // geoms
        if (!T.spawned) { T.spawned = true; T.m0 = this.sc.mult; spawnAt("drifter", 6, 360); }
        T.prog = Math.min(1, (this.sc.mult - T.m0) / 2); if (T.prog >= 1 && this.geoms.length < 3) this.tutNext(); else if (T.spawned && this.enemies.length === 0 && this.geoms.length === 0 && T.prog < 1) { T.spawned = false; } break;
      case 3: // dodge types
        if (!T.spawned) { T.spawned = true; T.kills0 = this.run.kills; spawnAt("seeker", 3, 460); spawnAt("weaver", 2, 460); }
        T.prog = Math.min(1, (this.run.kills - T.kills0) / 5); if (T.prog >= 1) this.tutNext(); else if (this.enemies.length === 0) T.spawned = false; break;
      case 4: // bomb
        if (!T.spawned) { T.spawned = true; T.bombed = false; P.bombs = Math.max(P.bombs, 1); for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, x = clamp(P.x + Math.cos(a) * 340, 60, this.W - 60), y = clamp(P.y + Math.sin(a) * 340, 60, this.H - 60); this.spawnEnemy("drifter", x, y, { warp: 0.4 }); } }
        T.prog = T.bombed ? 1 : 0; if (T.bombed) { T.waitT = (T.waitT || 0) + dt; if (T.waitT > 1.6) this.tutNext(); } break;
      case 5: // draft
        if (!T.spawned) { T.spawned = true; for (const e of this.enemies) e.dead = true; this.cleanup(); const cards = drawCards(this.draftRng, this.picks, 3, 1); this.draft = { cards, wave: 0 }; this.phase = "draft"; this.emit({ k: "draft", cards }); }
        break;
      case 6: // done
        T.doneT = (T.doneT || 0) + dt; if (T.doneT > 0.1 && !T.fin) { T.fin = true; this.ach("tutorial_done"); this.finalScore = this.sc.score; this.phase = "victory"; this.emit({ k: "victory", score: this.sc.score, tutorial: true }); }
        break;
      default: break;
    }
    // keep a tame stream of bullets away
    if (T.step < 6 && this.phase === "tutorial") this.phase = "wave";
    for (let i = 0; i < 0; i++) void i;
  }
  tutNext() { const T = this.tut; T.step++; T.prog = 0; T.spawned = false; T.t = 0; T.waitT = 0; this.phase = T.step >= 6 ? "wave" : "wave"; this.draft = null; this.emit({ k: "tut", step: T.step }); }

  // ------------------------------------------------------------------ summary
  summary() {
    return {
      mode: this.mode, difficulty: this.diffId, ship: this.shipId, score: Math.floor(this.finalScore || this.sc.score), wave: this.wave, time: this.t,
      kills: this.run.kills, bosses: this.run.bosses, maxMult: this.run.maxMult, bombs: this.run.bombs, geoms: this.run.geoms, pinwheels: this.run.pinwheels,
      deaths: this.run.deaths, bestChain: this.run.bestChain, hits: this.run.hits, won: this.phase === "victory", dailyKey: this.dailyKey || null, timeBonus: this.timeBonus,
      picks: Object.assign({}, this.picks), mutator: this.mutator.id,
    };
  }
}

void hashStr; void CARD_BY_ID; void ENEMIES; void DEFS;
