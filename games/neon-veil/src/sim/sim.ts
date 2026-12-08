// Neon Veil simulation core. Pure (no DOM / WebGL): ships, weapons, projectiles, pickups, rings, bosses.
import { Quaternion, Vector3 } from 'three';
import { DIFFICULTY, HULLS, SLOT_WEAPONS, WEAPONS, WORLD, type DifficultyDef, type DifficultyId, type HullDef, type WeaponId } from './config';
import { City, type CityParams } from './city';
import { emptyFlightInput, forwardOf, makeFlight, stepFlight } from './flight';
import { newLock, updateLock } from './lock';
import { Rng, clamp } from './rng';
import type { Pickup, PlayerControls, Projectile, Ring, Ship, ShipKind, SimEvent } from './types';
import { updateAI, updateTurret } from './ai';

export interface PlayerMods { speedMul: number; energyMul: number; dmgMul: number; hpMul: number; shieldMul: number; ammoMul: number }
export const NO_MODS: PlayerMods = { speedMul: 1, energyMul: 1, dmgMul: 1, hpMul: 1, shieldMul: 1, ammoMul: 1 };

export interface SimOpts {
  seed: number;
  difficulty: DifficultyId;
  city: CityParams;
  playerHull: string;
  callsign?: string;
  mods?: PlayerMods;
  paint?: number; trail?: number;
  unlocked?: WeaponId[];
  respawnPlayer?: boolean;
  botRespawn?: boolean;
  crates?: number;
  noPlayer?: boolean; // headless bot-vs-bot soak
}
export interface SpawnSpec {
  kind: ShipKind; team: number; hull: string; name?: string; tag?: string;
  pos?: Vector3; quat?: Quaternion; ai?: boolean; skill?: number; leader?: number;
  parent?: number; offset?: Vector3; hpMul?: number;
}
export interface SimStats {
  shots: number; hits: number; kills: number; deaths: number; damageTaken: number; damageDealt: number;
  rings: number; pickups: number; time: number; maxSpeed: number; railKills: number; decoysWorked: number; empHits: number; mineKills: number; collisions: number;
}

const V = () => new Vector3();
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _q = new Quaternion();
const col = { nx: 0, ny: 0, nz: 0, pen: 0 };
const _p = new Vector3();
// collision probes in hull-radius units (local space, nose = -z): body, nose, tail, wingtips
const PROBES = [{ x: 0, z: 0, r: 0.85 }, { x: 0, z: -1.45, r: 0.55 }, { x: 0, z: 1.3, r: 0.55 }, { x: -1.2, z: 0.3, r: 0.5 }, { x: 1.2, z: 0.3, r: 0.5 }];

export class Sim {
  t = 0;
  rng: Rng;
  city: City;
  diff: DifficultyDef;
  ships: Ship[] = [];
  projectiles: Projectile[] = [];
  pickups: Pickup[] = [];
  rings: Ring[] = [];
  events: SimEvent[] = [];
  player!: Ship;
  nextId = 1;
  stats: SimStats = { shots: 0, hits: 0, kills: 0, deaths: 0, damageTaken: 0, damageDealt: 0, rings: 0, pickups: 0, time: 0, maxSpeed: 0, railKills: 0, decoysWorked: 0, empHits: 0, mineKills: 0, collisions: 0 };
  unlocked: WeaponId[];
  playerMods: PlayerMods;
  paused = false;
  dmgScale = 1; ammoScale = 1;
  boundsT = 0;
  spawnPts: Vector3[] = [];
  onKill: ((k: Extract<SimEvent, { t: 'kill' }>) => void) | null = null;

  constructor(public opts: SimOpts) {
    this.rng = new Rng(opts.seed ^ 0x9e3779b9);
    this.city = new City(opts.city);
    this.diff = DIFFICULTY[opts.difficulty];
    this.unlocked = opts.unlocked ?? SLOT_WEAPONS.slice();
    this.playerMods = opts.mods ?? NO_MODS;
    for (let i = 0; i < 14; i++) this.spawnPts.push(this.findOpenPoint(260 + i * 18));
    if (!opts.noPlayer) {
      this.player = this.spawn({ kind: 'player', team: 0, hull: opts.playerHull, name: opts.callsign || 'PILOT', pos: this.findStart(), quat: new Quaternion() });
    }
    const crates = opts.crates ?? 18;
    const kinds = ['repair', 'ammo', 'ammo', 'shield', 'boost', 'rocket', 'flak', 'rail', 'mine', 'emp'];
    for (let i = 0; i < crates; i++) this.addPickup(kinds[i % kinds.length], this.findOpenPoint(60 + this.rng.next() * 560, 25, 190));
  }

  emit(e: SimEvent) { this.events.push(e); }

  /** Random point in open air (not inside a building) at a given distance from the origin. */
  /** A start point with a clear runway ahead (-Z), nearest to the map centre. */
  findStart(): Vector3 {
    for (let r = 0; r < 700; r += 20) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2, x = Math.cos(a) * r, z = 160 + Math.sin(a) * r;
        if (Math.abs(x) > this.city.half - 80 || Math.abs(z) > this.city.half - 160) continue;
        const y = Math.max(this.city.heightAt(x, z) + 50, 110);
        if (y > WORLD.ceiling - 80 || this.city.collideSphere(x, y, z, 30, col)) continue;
        if (this.city.blocked(x, y, z, x, y, z - 260)) continue;
        return new Vector3(x, y, z);
      }
    }
    return new Vector3(0, 300, 160);
  }

  findOpenPoint(dist: number, yMin = 40, yMax = 180): Vector3 {
    const half = this.city.half - 40;
    for (let tries = 0; tries < 40; tries++) {
      const a = this.rng.next() * Math.PI * 2;
      const d = tries < 20 ? dist : this.rng.range(80, half);
      const x = clamp(Math.cos(a) * d, -half, half), z = clamp(Math.sin(a) * d, -half, half);
      const h = this.city.heightAt(x, z);
      const y = Math.max(h + 30, this.rng.range(yMin, yMax));
      if (y < WORLD.ceiling - 40 && !this.city.collideSphere(x, y, z, 24, col)) return new Vector3(x, y, z);
    }
    return new Vector3(0, 120, 0);
  }

  addPickup(kind: string, pos: Vector3, temp = false) {
    const p: Pickup = { id: this.nextId++, kind, pos, respawn: 0, active: true, temp };
    this.pickups.push(p);
    return p;
  }

  addRing(pos: Vector3, quat: Quaternion, idx: number, radius = WORLD.ringRadius) {
    const r: Ring = { id: this.nextId++, pos, quat, passed: false, active: true, idx, radius };
    this.rings.push(r);
    return r;
  }

  spawn(spec: SpawnSpec): Ship {
    const hull: HullDef = HULLS[spec.hull] ?? HULLS.drone;
    const isPlayerSide = spec.team === 0;
    const m = spec.kind === 'player' ? this.playerMods : NO_MODS;
    const hpMul = (spec.hpMul ?? 1) * m.hpMul * (isPlayerSide || spec.kind === 'turret' && spec.team === 0 ? 1 : this.diff.enemyHpMul);
    const f = makeFlight(hull);
    f.pos.copy(spec.pos ?? this.spawnPts[this.rng.int(0, this.spawnPts.length - 1)] ?? new Vector3(0, 100, 0));
    if (spec.quat) f.quat.copy(spec.quat); else f.quat.setFromAxisAngle(new Vector3(0, 1, 0), this.rng.next() * 6.28);
    forwardOf(f.quat, _a); f.vel.copy(_a).multiplyScalar(f.speed);
    const ammo = {} as Record<WeaponId, number>;
    for (const w of Object.keys(WEAPONS) as WeaponId[]) {
      const base = WEAPONS[w].ammo;
      ammo[w] = base < 0 ? -1 : Math.round(base * hull.ammoMul * m.ammoMul * (spec.kind === 'player' && w !== 'cannon' ? this.ammoScale : 1));
    }
    if (spec.kind !== 'player') { ammo.rocket = Math.max(ammo.rocket, 8); ammo.decoy = Math.max(ammo.decoy, 4); ammo.mine = Math.max(ammo.mine, 3); ammo.rail = Math.max(ammo.rail, 6); }
    const maxHp = hull.hp * hpMul;
    const dmgMul = this.dmgScale * (spec.kind === 'player' ? m.dmgMul : isPlayerSide ? 1 : this.diff.enemyDamageMul) * hull.damageMul;
    const s: Ship = {
      id: this.nextId++, kind: spec.kind, team: spec.team, hull, name: spec.name ?? hull.name, tag: spec.tag ?? '',
      f, hp: maxHp, maxHp, shield: hull.shield * m.shieldMul, maxShield: hull.shield * m.shieldMul, shieldDelay: 0,
      aegis: 0, aegisCd: 0, emp: 0, ammo, sel: 'cannon', cd: {}, heat: 0, overheat: 0,
      input: emptyFlightInput(), fire: false, alive: true, respawn: 0, invuln: 1.5,
      kills: 0, deaths: 0, score: 0, damageDealt: 0,
      ai: null, lock: newLock(), incoming: 0, lastAttacker: -1, lastHitT: -99,
      dmgMul, dmgTakenMul: spec.kind === 'player' ? this.diff.playerDamageTakenMul : 1, speedMul: spec.kind === 'player' ? m.speedMul : 1, energyMul: spec.kind === 'player' ? m.energyMul : 1,
      parent: spec.parent ?? -1, offset: spec.offset ?? null, parts: null,
      trail: this.opts.trail ?? 0, paint: spec.kind === 'player' ? (this.opts.paint ?? 0) : 0, boss: null,
      turretAim: new Vector3(0, 1, 0), ringsPassed: 0, spawnPos: f.pos.clone(),
    };
    if (spec.kind === 'turret') s.invuln = 0;
    if (spec.ai !== false && spec.kind !== 'player' && spec.kind !== 'turret' && spec.kind !== 'freighter') {
      s.ai = {
        state: 'patrol', target: -1, think: Math.random() * 0.3, wp: f.pos.clone(), stateT: 0, flankSide: this.rng.sign(),
        cover: null, evadeDir: V(), skill: spec.skill ?? 1, leader: spec.leader ?? -1, fireWin: 0, fireOK: true, lastHp: maxHp, avoidT: 0, path: [], pathI: 0,
      };
    }
    if (spec.hull === 'gunship') s.boss = { phase: 1, t: 0, beamT: 0 };
    if (spec.hull === 'leviathan') {
      s.boss = { phase: 1, t: 0, beamT: 6 };
      s.parts = [-130, -65, 0, 65, 130].map((z) => ({ x: 0, y: 0, z, r: 46 })).concat([{ x: 0, y: 34, z: 70, r: 30 }]);
    }
    this.ships.push(s);
    this.emit({ t: 'spawn', ship: s.id });
    return s;
  }

  shipById(id: number): Ship | undefined { for (const s of this.ships) if (s.id === id) return s; return undefined; }
  enemiesOf(team: number): Ship[] { return this.ships.filter((s) => s.alive && s.team !== team); }

  // ---------------------------------------------------------------- player controls
  applyPlayer(c: PlayerControls) {
    const p = this.player;
    if (!p || !p.alive) return;
    p.input = c.flight; p.fire = c.fire;
    if (c.select && this.unlocked.includes(c.select)) p.sel = c.select;
    if (c.cycle) {
      const list = this.unlocked;
      let i = list.indexOf(p.sel);
      i = (i + c.cycle + list.length) % list.length;
      p.sel = list[i];
    }
    if (c.shield) this.useAegis(p);
    if (c.decoy) this.useDecoy(p);
    this.assist = c.assist;
  }
  assist = true;

  useAegis(s: Ship) {
    if (s.aegisCd > 0 || s.emp > 0) return;
    s.aegis = WEAPONS.shield.life; s.aegisCd = 9;
    this.emit({ t: 'shieldblock', ship: s.id, pos: s.f.pos });
  }
  useDecoy(s: Ship) {
    if (s.ammo.decoy === 0 || (s.cd.decoy ?? 0) > 0) return;
    if (s.ammo.decoy > 0) s.ammo.decoy--;
    s.cd.decoy = 1;
    forwardOf(s.f.quat, _a);
    const pos = s.f.pos.clone().addScaledVector(_a, -8);
    const pr = this.addProjectile('decoy', s, pos, V(), WEAPONS.decoy.life);
    pr.vel.copy(s.f.vel).multiplyScalar(0.25);
    this.emit({ t: 'decoy', ship: s.id, pos });
  }

  // ---------------------------------------------------------------- projectiles / weapons
  addProjectile(kind: WeaponId, owner: Ship, pos: Vector3, vel: Vector3, life: number, dmg = 0, target = -1): Projectile {
    if (this.projectiles.length >= WORLD.maxProjectiles) {
      // recycle the oldest harmless projectile rather than growing without bound
      const i = this.projectiles.findIndex((p) => p.kind === 'cannon');
      if (i >= 0) this.projectiles.splice(i, 1); else this.projectiles.shift();
    }
    const p: Projectile = { id: this.nextId++, kind, owner: owner.id, team: owner.team, pos: pos.clone(), prev: pos.clone(), vel: vel.clone(), life, age: 0, target, dmg, alive: true, bait: -1 };
    this.projectiles.push(p);
    return p;
  }

  muzzleDir(s: Ship, out: Vector3) {
    if (s.kind === 'turret') return out.copy(s.turretAim).normalize();
    return forwardOf(s.f.quat, out);
  }

  tryFire(s: Ship): boolean {
    if (!s.alive || s.emp > 0 || s.overheat > 0) return false;
    const w = s.sel, def = WEAPONS[w];
    if (def.rate <= 0 || (s.cd[w] ?? 0) > 0) return false;
    if (s.ammo[w] === 0) return false;
    const dir = this.muzzleDir(s, _a).clone();
    const right = _b.set(1, 0, 0).applyQuaternion(s.f.quat);
    const dmg = def.damage * s.dmgMul;
    const isP = s === this.player;
    s.cd[w] = 1 / def.rate;
    if (s.ammo[w] > 0) s.ammo[w]--;
    if (isP) this.stats.shots++;
    switch (w) {
      case 'cannon': {
        s.heat += def.heat; if (s.heat >= 1) { s.heat = 1; s.overheat = WORLD.overheatLock; this.emit({ t: 'msg', text: s === this.player ? 'CANNON OVERHEAT' : '' }); }
        const side = (s.cd.alt = ((s.cd.alt ?? 0) + 1) % 2) ? 1 : -1;
        const pos = s.f.pos.clone().addScaledVector(dir, s.hull.radius * 1.2).addScaledVector(right, side * s.hull.radius * 0.55);
        const spread = 0.004;
        dir.x += (Math.random() - 0.5) * spread; dir.y += (Math.random() - 0.5) * spread; dir.z += (Math.random() - 0.5) * spread; dir.normalize();
        const vel = dir.clone().multiplyScalar(def.speed).addScaledVector(s.f.vel, 0.4);
        this.addProjectile('cannon', s, pos, vel, def.life, dmg);
        this.emit({ t: 'shot', ship: s.id, weapon: w, pos, dir });
        break;
      }
      case 'rocket': {
        const pos = s.f.pos.clone().addScaledVector(dir, s.hull.radius * 1.3).addScaledVector(right, (s.cd.alt = ((s.cd.alt ?? 0) + 1) % 2) ? 2 : -2);
        const target = s.lock.locked ? s.lock.target : -1;
        const vel = dir.clone().multiplyScalar(def.speed * 0.6).add(s.f.vel);
        this.addProjectile('rocket', s, pos, vel, def.life, dmg, target);
        this.emit({ t: 'shot', ship: s.id, weapon: w, pos, dir });
        if (target >= 0) { s.lock.locked = false; s.lock.t = 0.3; }
        break;
      }
      case 'flak': {
        const pos = s.f.pos.clone().addScaledVector(dir, s.hull.radius * 1.3);
        this.addProjectile('flak', s, pos, dir.clone().multiplyScalar(def.speed).add(s.f.vel), def.life, dmg);
        this.emit({ t: 'shot', ship: s.id, weapon: w, pos, dir });
        break;
      }
      case 'mine': {
        const pos = s.f.pos.clone().addScaledVector(dir, -s.hull.radius * 2.2);
        const pr = this.addProjectile('mine', s, pos, s.f.vel.clone().multiplyScalar(0.15), def.life, dmg);
        pr.age = 0;
        this.emit({ t: 'shot', ship: s.id, weapon: w, pos, dir: dir.clone().negate() });
        break;
      }
      case 'rail': this.fireRail(s, dir, dmg); break;
      case 'emp': this.fireEmp(s); break;
      default: return false;
    }
    return true;
  }

  private fireRail(s: Ship, dir: Vector3, dmg: number) {
    const from = s.f.pos.clone().addScaledVector(dir, s.hull.radius * 1.4);
    let len = WEAPONS.rail.lockRange;
    // shorten at the first building/floor hit (coarse march, then refined)
    if (this.city.blocked(from.x, from.y, from.z, from.x + dir.x * len, from.y + dir.y * len, from.z + dir.z * len)) {
      let lo = 0, hi = len;
      for (let i = 0; i < 14; i++) {
        const mid = (lo + hi) / 2;
        if (this.city.blocked(from.x, from.y, from.z, from.x + dir.x * mid, from.y + dir.y * mid, from.z + dir.z * mid)) hi = mid; else lo = mid;
      }
      len = hi;
    }
    const to = from.clone().addScaledVector(dir, len);
    for (const o of this.ships) {
      if (!o.alive || o.team === s.team || o === s || o.invuln > 0 && o.kind === 'player') continue;
      const hit = this.shipSegHit(o, from, to);
      if (hit) {
        this.damage(o, dmg, s, 'rail', hit);
        if (s === this.player) this.stats.hits++;
        if (!o.alive && s === this.player) this.stats.railKills++;
      }
    }
    this.emit({ t: 'rail', ship: s.id, from, to });
    this.emit({ t: 'shot', ship: s.id, weapon: 'rail', pos: from, dir });
  }

  private fireEmp(s: Ship) {
    const r = WEAPONS.emp.splash;
    this.emit({ t: 'emp', ship: s.id, pos: s.f.pos.clone() });
    for (const o of this.ships) {
      if (!o.alive || o.team === s.team || o.kind === 'turret' && !o.tag) continue;
      if (o.f.pos.distanceTo(s.f.pos) < r + o.hull.radius) {
        o.emp = o.boss ? 1.6 : 4.5; o.lock = newLock();
        this.damage(o, WEAPONS.emp.damage, s, 'emp', o.f.pos);
        if (s === this.player) this.stats.empHits++;
      }
    }
    for (const p of this.projectiles) if (p.alive && p.team !== s.team && (p.kind === 'rocket' || p.kind === 'mine') && p.pos.distanceTo(s.f.pos) < r) { p.alive = false; this.emit({ t: 'explode', pos: p.pos.clone(), radius: 8, kind: 'small' }); }
  }

  /** Segment vs ship hit volume. Returns hit point or null. */
  shipSegHit(o: Ship, a: Vector3, b: Vector3): Vector3 | null {
    if (o.parts) {
      for (const p of o.parts) {
        _c.set(p.x, p.y, p.z).applyQuaternion(o.f.quat).add(o.f.pos);
        const h = segSphere(a, b, _c, p.r);
        if (h) return h;
      }
      return null;
    }
    return segSphere(a, b, o.f.pos, o.hull.radius + 0.8);
  }

  damage(v: Ship, amount: number, attacker: Ship | null, weapon: WeaponId | 'collision', pos: Vector3) {
    if (!v.alive || amount <= 0) return;
    if (v.invuln > 0) return;
    if (v.aegis > 0) { this.emit({ t: 'shieldblock', ship: v.id, pos: pos.clone() }); return; }
    amount *= v.dmgTakenMul;
    if (v.boss && v.hull.id === 'leviathan' && this.ships.some((s) => s.alive && s.tag === 'emitter' && s.parent === v.id)) amount *= 0.06;
    if (attacker) { attacker.damageDealt += amount; if (attacker === this.player) this.stats.damageDealt += amount; }
    if (v === this.player) this.stats.damageTaken += amount;
    let onShield = false;
    if (v.shield > 0) {
      const ab = Math.min(v.shield, amount);
      v.shield -= ab; amount -= ab; onShield = true;
    }
    v.shieldDelay = WORLD.shieldRegenDelay;
    v.lastHitT = this.t; if (attacker) v.lastAttacker = attacker.id;
    this.emit({ t: 'hit', victim: v.id, attacker: attacker?.id ?? -1, pos: pos.clone(), amount, shield: onShield && amount <= 0, weapon });
    v.hp -= amount;
    if (v.hp <= 0) this.killShip(v, attacker, weapon);
  }

  killShip(v: Ship, killer: Ship | null, weapon: WeaponId | 'collision' | 'bounds') {
    if (!v.alive) return;
    v.alive = false; v.hp = 0; v.deaths++;
    const big = v.hull.id === 'leviathan' ? 'capital' : 'ship';
    this.emit({ t: 'explode', pos: v.f.pos.clone(), radius: Math.max(14, v.hull.radius * 4.5), kind: big });
    const ev = { t: 'kill' as const, victim: v.id, killer: killer?.id ?? -1, weapon };
    this.emit(ev);
    if (killer && killer !== v) {
      killer.kills++; killer.score += v.kind === 'boss' ? 1000 : v.kind === 'turret' ? 150 : 100;
      if (killer === this.player) this.stats.kills++;
      if (weapon === 'mine' && killer === this.player) this.stats.mineKills++;
    }
    if (v === this.player) { this.stats.deaths++; v.respawn = this.opts.respawnPlayer ? WORLD.respawnDelay : 1e9; }
    else if (this.opts.botRespawn && v.team !== 0 && v.kind === 'bot') v.respawn = 4;
    else v.respawn = 1e9;
    if (v.kind !== 'turret' && this.rng.chance(0.3) && v.team !== 0) this.addPickup(this.rng.pick(['repair', 'ammo', 'rocket', 'shield', 'boost']), v.f.pos.clone(), true);
    // children turrets die with a capital
    for (const o of this.ships) if (o.parent === v.id && o.alive) this.killShip(o, killer, weapon);
    this.onKill?.(ev);
  }

  explodeAt(pos: Vector3, radius: number, dmg: number, owner: Ship | undefined, team: number, weapon: WeaponId, kind: 'missile' | 'flak' | 'mine') {
    this.emit({ t: 'explode', pos: pos.clone(), radius, kind });
    for (const o of this.ships) {
      if (!o.alive || o.team === team && o.kind !== 'player' || o.team === team) continue;
      const d = o.f.pos.distanceTo(pos) - o.hull.radius;
      if (d > radius) continue;
      const fall = 1 - clamp(d / radius, 0, 1) * 0.7;
      this.damage(o, dmg * fall, owner ?? null, weapon, pos);
      if (owner === this.player) this.stats.hits++;
    }
  }

  // ---------------------------------------------------------------- stepping
  step(dtIn: number) {
    if (this.paused) return;
    let left = Math.min(dtIn, 0.1);
    while (left > 1e-6) { const dt = Math.min(left, 1 / 30); this.sub(dt); left -= dt; }
  }

  private sub(dt: number) {
    this.t += dt; this.stats.time += dt;
    this.updateShips(dt);
    this.updateProjectiles(dt);
    this.updatePickups(dt);
    this.updateRings();
    this.collide(dt);
    // retire dead non-player bodies after the kill has been consumed
    if (this.ships.length > 60) this.ships = this.ships.filter((s) => s.alive || s === this.player || s.respawn < 1e8);
  }

  private updateShips(dt: number) {
    const p = this.player;
    for (const s of this.ships) {
      if (!s.alive) {
        s.respawn -= dt;
        if (s.respawn <= 0 && s.respawn > -1e8) this.respawnShip(s);
        continue;
      }
      s.invuln = Math.max(0, s.invuln - dt); s.emp = Math.max(0, s.emp - dt); s.aegis = Math.max(0, s.aegis - dt); s.aegisCd = Math.max(0, s.aegisCd - dt);
      for (const k in s.cd) if (s.cd[k] > 0) s.cd[k] -= dt;
      s.heat = Math.max(0, s.heat - WORLD.heatCool * dt); s.overheat = Math.max(0, s.overheat - dt);
      if (s.overheat > 0 && s.overheat - dt <= 0) s.heat = 0.3;
      s.shieldDelay -= dt;
      if (s.shieldDelay <= 0 && s.shield < s.maxShield) s.shield = Math.min(s.maxShield, s.shield + WORLD.shieldRegenRate * dt * (s.kind === 'player' ? 1 : 0.7));
      s.incoming = 0;

      if (s.kind === 'turret') { this.mountTurret(s); updateTurret(this, s, dt); continue; }
      if (s.boss && s.hull.id === 'leviathan') { this.updateLeviathan(s, dt); continue; }
      if (s.kind === 'freighter') { this.updateFreighter(s, dt); stepFlight(s.f, s.input, s.hull, dt, true); continue; }
      if (s.ai) updateAI(this, s, dt);
      if (s.emp > 0) { s.input = { ...s.input, pitch: s.input.pitch * 0.2, yaw: s.input.yaw * 0.2, boost: false }; s.fire = false; }
      stepFlight(s.f, s.input, s.hull, dt, s === p ? this.assist : true, { speedMul: s.speedMul, energyMul: s.energyMul });
      if (s === p && s.f.speed > this.stats.maxSpeed) this.stats.maxSpeed = s.f.speed;
      // missile lock for the selected rocket
      if (s.sel === 'rocket' && s.emp <= 0 && (s === p || s.ai)) {
        const def = WEAPONS.rocket;
        const lm = s.ai ? this.diff.lockTimeMul : s.hull.id === 'phantom' ? 0.65 : 1;
        const cands = this.ships.filter((o) => o.alive && o.team !== s.team && o.team !== 2 && o.invuln <= 0).map((o) => ({ id: o.id, pos: o.f.pos }));
        const prevT = s.lock.target, prevL = s.lock.locked;
        forwardOf(s.f.quat, _a);
        updateLock(s.lock, s.f.pos, _a, cands, { range: def.lockRange, cone: def.lockCone, time: def.lockTime * lm }, dt, (c) => this.city.blocked(s.f.pos.x, s.f.pos.y, s.f.pos.z, c.pos.x, c.pos.y, c.pos.z));
        if (s === p && (prevT !== s.lock.target || prevL !== s.lock.locked)) this.emit({ t: 'lock', ship: s.id, target: s.lock.target, locked: s.lock.locked });
      } else if (s.lock.target >= 0 && s.sel !== 'rocket') { s.lock = newLock(); }
      if (s.fire) this.tryFire(s);
      // bounds: soft push + damage if you linger outside
      const half = this.city.half;
      const out = Math.abs(s.f.pos.x) > half || Math.abs(s.f.pos.z) > half;
      if (out) {
        s.f.vel.x -= Math.sign(s.f.pos.x) * (Math.abs(s.f.pos.x) > half ? 40 : 0) * dt;
        s.f.vel.z -= Math.sign(s.f.pos.z) * (Math.abs(s.f.pos.z) > half ? 40 : 0) * dt;
        if (s === p) {
          this.boundsT += dt;
          if (this.boundsT < dt * 1.5) this.emit({ t: 'warn', ship: s.id, kind: 'bounds' });
          if (this.boundsT > 6) this.damage(s, 12 * dt, null, 'collision', s.f.pos);
        }
      } else if (s === p) this.boundsT = 0;
      // hard wall just past the city edge: the distant backdrop skyline has no colliders, so never let a ship reach it
      { const lim = half * 1.08;
        if (Math.abs(s.f.pos.x) > lim) { s.f.pos.x = Math.sign(s.f.pos.x) * lim; if (s.f.vel.x * Math.sign(s.f.pos.x) > 0) s.f.vel.x *= -0.3; }
        if (Math.abs(s.f.pos.z) > lim) { s.f.pos.z = Math.sign(s.f.pos.z) * lim; if (s.f.vel.z * Math.sign(s.f.pos.z) > 0) s.f.vel.z *= -0.3; } }
      if (s.f.pos.y > WORLD.ceiling) { s.f.pos.y = WORLD.ceiling; s.f.vel.y = Math.min(0, s.f.vel.y); }
      if (s === p && s.hp < s.maxHp * 0.25 && Math.floor(this.t * 2) !== Math.floor((this.t - dt) * 2)) this.emit({ t: 'warn', ship: s.id, kind: 'lowhp' });
    }
    // missile threat detection
    for (const pr of this.projectiles) {
      if (!pr.alive || pr.kind !== 'rocket' || pr.target < 0) continue;
      const t = this.shipById(pr.target);
      if (t && t.alive) {
        const d = t.f.pos.distanceTo(pr.pos);
        if (t.incoming === 0 || d < t.incoming) t.incoming = d;
      }
    }
    if (p && p.alive && p.incoming > 0 && Math.floor(this.t * 3) !== Math.floor((this.t - dt) * 3)) this.emit({ t: 'warn', ship: p.id, kind: 'missile' });
  }

  respawnShip(s: Ship) {
    const pos = s === this.player ? new Vector3(0, 95, 160) : this.findFarPoint(s);
    s.alive = true; s.hp = s.maxHp; s.shield = s.maxShield; s.invuln = 2.5; s.emp = 0; s.aegis = 0; s.heat = 0; s.overheat = 0;
    s.f.pos.copy(pos); s.f.speed = s.hull.minSpeed * 1.6; s.f.throttle = 0.55; s.f.energy = s.hull.energy; s.f.quat.identity();
    if (s !== this.player) s.f.quat.setFromAxisAngle(new Vector3(0, 1, 0), this.rng.next() * 6.28);
    forwardOf(s.f.quat, _a); s.f.vel.copy(_a).multiplyScalar(s.f.speed);
    s.lock = newLock(); s.respawn = 0;
    for (const w of Object.keys(WEAPONS) as WeaponId[]) { const b = WEAPONS[w].ammo; if (b >= 0) s.ammo[w] = Math.max(s.ammo[w], Math.round(b * s.hull.ammoMul * 0.5)); }
    if (s.ai) { s.ai.state = 'patrol'; s.ai.target = -1; s.ai.lastHp = s.maxHp; }
    this.emit({ t: 'spawn', ship: s.id });
  }

  findFarPoint(s: Ship): Vector3 {
    let best = this.spawnPts[0], bd = -1;
    for (let i = 0; i < 6; i++) {
      const c = this.spawnPts[this.rng.int(0, this.spawnPts.length - 1)];
      let d = 1e9;
      for (const o of this.ships) if (o.alive && o !== s) d = Math.min(d, o.f.pos.distanceTo(c));
      if (d > bd) { bd = d; best = c; }
    }
    return best.clone();
  }

  private mountTurret(s: Ship) {
    if (s.parent < 0 || !s.offset) return;
    const par = this.shipById(s.parent);
    if (!par || !par.alive) return;
    s.f.pos.copy(s.offset).applyQuaternion(par.f.quat).add(par.f.pos);
    s.f.quat.copy(par.f.quat);
  }

  private updateFreighter(s: Ship, dt: number) {
    const a = s.ai ?? null; void a;
    // follows a mission-supplied path stored in turretAim as target waypoint list on the sim
    const wp = this.freighterPath[s.id];
    if (!wp || !wp.length) { s.input = emptyFlightInput(); return; }
    const tgt = wp[Math.min(s.ringsPassed, wp.length - 1)];
    if (s.f.pos.distanceTo(tgt) < 60 && s.ringsPassed < wp.length - 1) s.ringsPassed++;
    steerToward(s, tgt, 1.0);
    s.input.throttleDelta = 0; s.f.throttle = 0.7; void dt;
  }
  freighterPath: Record<number, Vector3[]> = {};

  private updateLeviathan(s: Ship, dt: number) {
    const b = s.boss!;
    const ratio = s.hp / s.maxHp;
    const phase = ratio > 0.66 ? 1 : ratio > 0.33 ? 2 : 3;
    if (phase !== b.phase) {
      b.phase = phase;
      this.emit({ t: 'boss', phase, text: phase === 2 ? 'LEVIATHAN: HULL BREACHED - LAUNCHING WINGS' : 'LEVIATHAN: CORE EXPOSED - MAIN BATTERY FIRING FAST' });
    }
    // slow patrol circle over the bay
    const a = this.t * 0.02;
    const cx = Math.cos(a) * 240, cz = Math.sin(a) * 240;
    s.f.pos.set(cx, 200 + Math.sin(this.t * 0.1) * 6, cz);
    s.f.quat.setFromAxisAngle(new Vector3(0, 1, 0), -a - Math.PI / 2);
    s.f.vel.set(-Math.sin(a) * 4.8, 0, Math.cos(a) * 4.8);
    // shield regens only while emitters live
    if (this.ships.some((o) => o.alive && o.tag === 'emitter' && o.parent === s.id)) s.shield = Math.min(s.maxShield, s.shield + 30 * dt);
    b.t += dt; b.beamT -= dt;
    if (phase >= 2 && b.t > (phase === 3 ? 14 : 22)) {
      b.t = 0;
      const wing = this.ships.filter((o) => o.alive && o.team === 1 && o.kind === 'bot').length;
      if (wing < 8) for (let i = 0; i < 2; i++) this.spawn({ kind: 'bot', team: 1, hull: i ? 'raider' : 'drone', pos: s.f.pos.clone().add(new Vector3(this.rng.range(-80, 80), -30, this.rng.range(-80, 80))), skill: 1 });
    }
    const pl = this.player;
    if (pl && pl.alive && b.beamT <= 0) {
      b.beamT = phase === 3 ? 7 : 11;
      this.emit({ t: 'warn', ship: pl.id, kind: 'beam' });
      this.beamQueue.push({ at: this.t + 2.2, from: s.id });
    }
    this.beamQueue = this.beamQueue.filter((q) => {
      if (q.at > this.t) return true;
      if (pl && pl.alive) {
        const lead = pl.f.pos.clone().addScaledVector(pl.f.vel, 0.6);
        for (let i = 0; i < 3; i++) {
          const from = s.f.pos.clone().add(new Vector3((i - 1) * 24, 20, 0).applyQuaternion(s.f.quat));
          const dir = lead.clone().sub(from).normalize();
          dir.x += (i - 1) * 0.02;
          this.addProjectile('flak', s, from, dir.multiplyScalar(300), 3, 42 * s.dmgMul);
        }
        this.emit({ t: 'shot', ship: s.id, weapon: 'rail', pos: s.f.pos.clone(), dir: new Vector3(0, 0, 1) });
      }
      return false;
    });
  }
  beamQueue: { at: number; from: number }[] = [];

  private updateProjectiles(dt: number) {
    const ps = this.projectiles;
    for (const pr of ps) {
      if (!pr.alive) continue;
      pr.age += dt; pr.life -= dt;
      pr.prev.copy(pr.pos);
      if (pr.kind === 'mine') {
        pr.vel.multiplyScalar(Math.exp(-1.5 * dt));
        pr.pos.addScaledVector(pr.vel, dt);
        if (pr.age > 1.0) for (const o of this.ships) {
          if (!o.alive || o.team === pr.team || o.kind === 'turret') continue;
          if (o.f.pos.distanceTo(pr.pos) < 20 + o.hull.radius) { pr.alive = false; this.explodeAt(pr.pos, WEAPONS.mine.splash + 8, pr.dmg, this.shipById(pr.owner), pr.team, 'mine', 'mine'); break; }
        }
        if (pr.life <= 0 && pr.alive) { pr.alive = false; this.emit({ t: 'explode', pos: pr.pos.clone(), radius: 8, kind: 'small' }); }
        continue;
      }
      if (pr.kind === 'decoy') { pr.vel.multiplyScalar(Math.exp(-0.9 * dt)); pr.vel.y -= 4 * dt; pr.pos.addScaledVector(pr.vel, dt); if (pr.life <= 0) pr.alive = false; continue; }
      if (pr.kind === 'rocket') this.steerRocket(pr, dt);
      pr.pos.addScaledVector(pr.vel, dt);
      if (pr.life <= 0) {
        pr.alive = false;
        if (pr.kind === 'rocket') this.explodeAt(pr.pos, WEAPONS.rocket.splash * 0.6, pr.dmg * 0.4, this.shipById(pr.owner), pr.team, 'rocket', 'missile');
        else if (pr.kind === 'flak') this.explodeAt(pr.pos, WEAPONS.flak.splash, pr.dmg, this.shipById(pr.owner), pr.team, 'flak', 'flak');
        continue;
      }
      // hit ships
      let hitShip: Ship | null = null; let hitPos: Vector3 | null = null;
      for (const o of this.ships) {
        if (!o.alive || o.team === pr.team || o.id === pr.owner) continue;
        if (pr.kind === 'flak') {
          if (o.f.pos.distanceTo(pr.pos) < 16 + o.hull.radius && o.kind !== 'turret' || this.shipSegHit(o, pr.prev, pr.pos)) { hitShip = o; hitPos = pr.pos; break; }
          continue;
        }
        if (o.parts ? false : o.f.pos.distanceToSquared(pr.pos) > (o.hull.radius + 14) ** 2 && o.f.pos.distanceToSquared(pr.prev) > (o.hull.radius + 14) ** 2) continue;
        const h = this.shipSegHit(o, pr.prev, pr.pos);
        if (h) { hitShip = o; hitPos = h; break; }
      }
      if (hitShip && hitPos) {
        pr.alive = false;
        const owner = this.shipById(pr.owner);
        if (pr.kind === 'cannon') { if (owner === this.player) this.stats.hits++; this.damage(hitShip, pr.dmg, owner ?? null, 'cannon', hitPos); this.emit({ t: 'explode', pos: hitPos.clone(), radius: 3, kind: 'small' }); }
        else if (pr.kind === 'rocket') this.explodeAt(hitPos, WEAPONS.rocket.splash, pr.dmg, owner, pr.team, 'rocket', 'missile'), this.damage(hitShip, pr.dmg * 0.5, owner ?? null, 'rocket', hitPos);
        else if (pr.kind === 'flak') this.explodeAt(pr.pos, WEAPONS.flak.splash, pr.dmg, owner, pr.team, 'flak', 'flak');
        continue;
      }
      // hit world
      if (pr.pos.y < WORLD.floor || this.city.collideSphere(pr.pos.x, pr.pos.y, pr.pos.z, 0.6, col)) {
        pr.alive = false;
        const owner = this.shipById(pr.owner);
        if (pr.kind === 'rocket') this.explodeAt(pr.pos, WEAPONS.rocket.splash * 0.7, pr.dmg * 0.6, owner, pr.team, 'rocket', 'missile');
        else if (pr.kind === 'flak') this.explodeAt(pr.pos, WEAPONS.flak.splash * 0.7, pr.dmg * 0.6, owner, pr.team, 'flak', 'flak');
        else this.emit({ t: 'explode', pos: pr.pos.clone(), radius: 3, kind: 'small' });
      }
    }
    // swap-remove dead
    let w = 0;
    for (let i = 0; i < ps.length; i++) if (ps[i].alive) ps[w++] = ps[i];
    ps.length = w;
  }

  private steerRocket(pr: Projectile, dt: number) {
    const def = WEAPONS.rocket;
    // decoys steal rockets that pass close
    if (pr.target >= 0 && pr.bait < 0) {
      for (const d of this.projectiles) {
        if (d.alive && d.kind === 'decoy' && d.team !== pr.team && d.pos.distanceTo(pr.pos) < 170 && this.rng.chance(0.9 * dt * 4)) { pr.bait = d.id; if (pr.target === this.player?.id) this.stats.decoysWorked++; break; }
      }
    }
    let tgt: Vector3 | null = null;
    if (pr.bait >= 0) { const d = this.projectiles.find((x) => x.id === pr.bait && x.alive); if (d) tgt = d.pos; else pr.bait = -2; }
    if (!tgt && pr.target >= 0 && pr.bait !== -2) { const t = this.shipById(pr.target); if (t && t.alive) tgt = t.f.pos; }
    const speed = Math.min(def.speed, pr.vel.length() + 160 * dt);
    if (tgt && pr.age > 0.35) {
      _a.copy(tgt).sub(pr.pos).normalize();
      _b.copy(pr.vel).normalize();
      const ang = Math.acos(clamp(_a.dot(_b), -1, 1));
      const turn = Math.min(ang, def.homing * dt);
      if (ang > 1e-4) { _c.crossVectors(_b, _a).normalize(); _q.setFromAxisAngle(_c, turn); _b.applyQuaternion(_q); }
      pr.vel.copy(_b).multiplyScalar(speed);
      if (pr.pos.distanceTo(tgt) < 6) pr.life = Math.min(pr.life, 0.02);
    } else if (pr.vel.length() > 1e-3) pr.vel.setLength(speed);
  }

  private updatePickups(dt: number) {
    for (const k of this.pickups) {
      if (!k.active) { k.respawn -= dt; if (k.respawn <= 0 && !k.temp) k.active = true; continue; }
      for (const s of this.ships) {
        if (!s.alive || s.kind === 'turret' || s.kind === 'freighter' || (s.team !== 0 && !s.ai)) continue;
        if (s.f.pos.distanceTo(k.pos) < WORLD.crateRadius + s.hull.radius) { this.collect(k, s); break; }
      }
    }
    this.pickups = this.pickups.filter((k) => !(k.temp && !k.active));
  }

  collect(k: Pickup, s: Ship) {
    k.active = false; k.respawn = WORLD.crateRespawn;
    switch (k.kind) {
      case 'repair': s.hp = Math.min(s.maxHp, s.hp + s.maxHp * 0.4); break;
      case 'shield': s.shield = s.maxShield; s.aegisCd = 0; break;
      case 'boost': s.f.energy = s.hull.energy * s.energyMul; break;
      case 'ammo': for (const w of ['rocket', 'flak', 'rail', 'mine', 'emp', 'decoy'] as WeaponId[]) if (s.ammo[w] >= 0) s.ammo[w] += Math.ceil(WEAPONS[w].ammo * 0.3); break;
      default: { const w = k.kind as WeaponId; if (WEAPONS[w] && s.ammo[w] >= 0) s.ammo[w] += Math.ceil(WEAPONS[w].ammo * 0.5); }
    }
    if (s === this.player) this.stats.pickups++;
    this.emit({ t: 'pickup', ship: s.id, kind: k.kind });
  }

  private updateRings() {
    const p = this.player;
    if (!p || !p.alive) return;
    const active = this.rings.filter((r) => r.active && !r.passed);
    if (!active.length) return;
    for (const r of active) {
      _a.copy(p.f.pos).sub(r.pos);
      _b.set(0, 0, 1).applyQuaternion(r.quat); // ring normal
      const d1 = _a.dot(_b);
      const prev = _c.copy(p.f.pos).addScaledVector(p.f.vel, -1 / 60).sub(r.pos).dot(_b);
      if (d1 * prev <= 0 && Math.abs(d1 - prev) < 40) {
        const radial = _a.addScaledVector(_b, -d1).length();
        if (radial < r.radius + p.hull.radius) {
          r.passed = true; p.ringsPassed++; this.stats.rings++;
          this.emit({ t: 'ring', ship: p.id, idx: r.idx, total: this.rings.length });
        }
      }
    }
  }

  private collide(dt: number) {
    for (const s of this.ships) {
      if (!s.alive || s.kind === 'turret' || s.boss && s.hull.id === 'leviathan') continue;
      const R = s.hull.radius;
      // The visible airframe is ~1.5x the hull radius in span and in length, so test the body
      // plus nose, tail and both wingtips - otherwise wings and nose sink into walls first.
      const probes = R < 6 ? PROBES : PROBES.slice(0, 1);
      let hitOnce = false;
      for (const pr of probes) {
        _p.set(pr.x * R, 0, pr.z * R).applyQuaternion(s.f.quat).add(s.f.pos);
        if (!this.city.collideSphere(_p.x, _p.y, _p.z, R * pr.r, col)) continue;
        const n = _a.set(col.nx, col.ny, col.nz);
        s.f.pos.addScaledVector(n, col.pen + 0.05);
        const vn = s.f.vel.dot(n);
        if (vn < 0) {
          const imp = -vn;
          s.f.vel.addScaledVector(n, -vn * (1 + 0.5));
          s.f.speed = Math.max(s.hull.minSpeed * 0.8, s.f.speed * 0.7);
          if (!hitOnce && imp > 6 && s.invuln <= 0) {
            hitOnce = true;
            const dmg = s.maxHp * 0.3 * clamp(imp / s.hull.maxSpeed, 0, 1.4) * (s.kind === 'player' ? 1 : 0.8);
            this.damage(s, dmg, null, 'collision', s.f.pos);
            if (s === this.player) this.stats.collisions++;
            this.emit({ t: 'crash', ship: s.id, pos: s.f.pos.clone(), speed: imp });
          }
          // steer the nose along the slide so you do not stick to the wall
          s.f.quat.premultiply(_q.setFromUnitVectors(_b.copy(forwardOf(s.f.quat, _b)), _c.copy(forwardOf(s.f.quat, _c)).addScaledVector(n, 0.35).normalize()));
        }
      }
    }
    // ship vs ship
    for (let i = 0; i < this.ships.length; i++) {
      const a = this.ships[i];
      if (!a.alive || a.kind === 'turret') continue;
      for (let j = i + 1; j < this.ships.length; j++) {
        const b = this.ships[j];
        if (!b.alive || b.kind === 'turret' || a.parent === b.id || b.parent === a.id) continue;
        if (a.boss && a.hull.id === 'leviathan' || b.boss && b.hull.id === 'leviathan') continue;
        const rr = a.hull.radius + b.hull.radius;
        const d2 = a.f.pos.distanceToSquared(b.f.pos);
        if (d2 < rr * rr * 0.8) {
          const d = Math.sqrt(d2) || 1;
          _a.copy(a.f.pos).sub(b.f.pos).divideScalar(d);
          a.f.pos.addScaledVector(_a, (rr - d) * 0.5); b.f.pos.addScaledVector(_a, -(rr - d) * 0.5);
          _b.copy(a.f.vel).sub(b.f.vel);
          const rel = _b.length();
          if (rel > 12 && a.invuln <= 0 && b.invuln <= 0) {
            this.damage(a, 14 + rel * 0.25, b, 'collision', a.f.pos); this.damage(b, 14 + rel * 0.25, a, 'collision', b.f.pos);
          }
        }
      }
    }
    void dt;
  }
}

export function segSphere(a: Vector3, b: Vector3, c: Vector3, r: number): Vector3 | null {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const fx = a.x - c.x, fy = a.y - c.y, fz = a.z - c.z;
  const A = dx * dx + dy * dy + dz * dz;
  const B = 2 * (fx * dx + fy * dy + fz * dz);
  const C = fx * fx + fy * fy + fz * fz - r * r;
  if (C <= 0) return new Vector3(a.x, a.y, a.z);
  if (A < 1e-9) return null;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const t = (-B - Math.sqrt(disc)) / (2 * A);
  if (t < 0 || t > 1) return null;
  return new Vector3(a.x + dx * t, a.y + dy * t, a.z + dz * t);
}

/** Set a ship's flight input so it turns toward a world point (shared by AI, freighters). */
export function steerToward(s: Ship, target: Vector3, turnScale = 1, aimErr = 0) {
  const lp = _a.copy(target).sub(s.f.pos);
  _q.copy(s.f.quat).invert();
  lp.applyQuaternion(_q); // local space: -z forward, +x right, +y up
  const len = lp.length() || 1;
  const x = lp.x / len + aimErr, y = lp.y / len + aimErr * 0.5, z = -lp.z / len;
  const behind = z < 0;
  const yawIn = behind && Math.abs(x) < 0.15 ? 1 : x * 3.2;
  const pitIn = behind && Math.abs(y) < 0.15 ? 1 : y * 3.2;
  s.input.yaw = clamp(yawIn, -1, 1) * turnScale;
  s.input.pitch = clamp(pitIn, -1, 1) * turnScale;
  // bank into the turn
  s.input.roll = clamp(x * 2.2 - (behind ? 0 : 0), -1, 1) * turnScale;
}
