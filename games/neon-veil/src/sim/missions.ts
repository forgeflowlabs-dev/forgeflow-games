// Mission definitions + objective tracker. Pure logic driven by sim events.
import { Quaternion, Vector3 } from 'three';
import { DIFFICULTY, type SkyId } from './config';
import { Rng, hashString } from './rng';
import { randomHandles } from './handles';
import type { Sim } from './sim';
import type { Ship, SimEvent } from './types';

export type Script = 'rings' | 'sweep' | 'convoy' | 'canyon' | 'assault' | 'blackout' | 'aces' | 'leviathan' | 'dogfight' | 'ringrun' | 'survival' | 'free';
export interface ObjectiveDef { id: string; text: string; kind: 'kill' | 'rings' | 'survive' | 'escort' | 'boss' | 'tagged' | 'wave' | 'killsLimit'; target: number; tag?: string; optional?: boolean }
export interface MissionDef {
  id: string; title: string; sub: string; briefing: string[];
  sky: SkyId; seed: number; density: number; heightScale: number; rain: boolean;
  script: Script; objectives: ObjectiveDef[];
  par: number; xp: number; timeLimit?: number; lives: number; wingmen: number;
  medalRule: 'time' | 'waves'; reward?: string; open?: boolean;
  forceHull?: string; modifier?: string;
}

export const CAMPAIGN: MissionDef[] = [
  { id: 'm1', title: 'FIRST LIGHT', sub: 'Training run', script: 'rings', sky: 'sunset', seed: 1101, density: 0.8, heightScale: 0.8, rain: false, par: 130, xp: 260, lives: 3, wingmen: 0, medalRule: 'time',
    briefing: ['Welcome to the Veil, pilot.', 'Thread the marked rings across the city, then clear two practice drones.', 'Hold your aim on a target to lock rockets. Hold RMB for afterburner.'],
    objectives: [{ id: 'r', text: 'Fly through the rings', kind: 'rings', target: 8 }, { id: 'k', text: 'Destroy practice drones', kind: 'kill', target: 2 }] },
  { id: 'm2', title: 'OUTLAW SWEEP', sub: 'Intercept', script: 'sweep', sky: 'night', seed: 2202, density: 0.95, heightScale: 1, rain: true, par: 190, xp: 340, lives: 3, wingmen: 0, medalRule: 'time',
    briefing: ['Outlaw raiders are stripping the lower districts.', 'Hunt down all six. They will run for cover between the towers: do not let them lose you.'],
    objectives: [{ id: 'k', text: 'Destroy the outlaws', kind: 'kill', target: 6 }] },
  { id: 'm3', title: 'IRON CONVOY', sub: 'Escort', script: 'convoy', sky: 'sunset', seed: 3303, density: 0.9, heightScale: 1, rain: false, par: 260, xp: 430, lives: 3, wingmen: 1, medalRule: 'time',
    briefing: ['A fuel freighter must cross the city to the far dock.', 'Raiders will go for the freighter first. Keep it alive until it reaches the end of the route.'],
    objectives: [{ id: 'e', text: 'Escort the freighter to the dock', kind: 'escort', target: 1 }, { id: 'k', text: 'Destroy the raiders', kind: 'kill', target: 8, optional: true }] },
  { id: 'm4', title: 'NEEDLE', sub: 'Canyon run', script: 'canyon', sky: 'night', seed: 4404, density: 1, heightScale: 1.25, rain: true, par: 120, xp: 480, timeLimit: 170, lives: 2, wingmen: 0, medalRule: 'time',
    briefing: ['The core districts are packed shoulder to shoulder.', 'Fly the rings through the canyons before the time limit. Drones will try to knock you off the line.'],
    objectives: [{ id: 'r', text: 'Clear the course', kind: 'rings', target: 14 }] },
  { id: 'm5', title: 'BREAK THE LINE', sub: 'Assault', script: 'assault', sky: 'storm', seed: 5505, density: 0.9, heightScale: 1.1, rain: true, par: 280, xp: 560, lives: 3, wingmen: 2, medalRule: 'time', reward: 'hull:bulwark',
    briefing: ['Outlaw flak batteries on the rooftops are closing the sector.', 'Destroy all four batteries. Wingmen will cover you: stay out of the flak lanes and use rockets.'],
    objectives: [{ id: 't', text: 'Destroy flak batteries', kind: 'tagged', tag: 'battery', target: 4 }, { id: 'k', text: 'Destroy the interceptors', kind: 'kill', target: 4, optional: true }] },
  { id: 'm6', title: 'BLACKOUT', sub: 'Survive', script: 'blackout', sky: 'storm', seed: 6606, density: 1, heightScale: 1.1, rain: true, par: 240, xp: 700, lives: 3, wingmen: 1, medalRule: 'time',
    briefing: ['The grid is down. Everything out there is hunting.', 'Survive the raider waves, then bring down the Warden gunship when it arrives.'],
    objectives: [{ id: 's', text: 'Survive the blackout', kind: 'survive', target: 120 }, { id: 'b', text: 'Destroy the Warden gunship', kind: 'boss', target: 1 }] },
  { id: 'm7', title: 'SHADOW WING', sub: 'Ace hunt', script: 'aces', sky: 'sunset', seed: 7707, density: 0.85, heightScale: 1, rain: false, par: 300, xp: 820, lives: 3, wingmen: 2, medalRule: 'time',
    briefing: ['Four outlaw aces fly as one wing. They flank, hide behind towers and fire countermeasures.', 'Break the wing. Isolate one at a time.'],
    objectives: [{ id: 'k', text: 'Destroy the ace wing', kind: 'kill', target: 4, tag: 'ace' }] },
  { id: 'm8', title: 'LEVIATHAN', sub: 'Capital ship', script: 'leviathan', sky: 'storm', seed: 8808, density: 0.35, heightScale: 0.4, rain: true, par: 420, xp: 1100, lives: 3, wingmen: 2, medalRule: 'time',
    briefing: ['The outlaw capital ship is above the bay.', 'Phase one: burn out the four shield emitters on its spine. Phase two: crack the hull. Watch for the main battery warning.'],
    objectives: [{ id: 'e', text: 'Destroy shield emitters', kind: 'tagged', tag: 'emitter', target: 4 }, { id: 'b', text: 'Destroy the Leviathan', kind: 'boss', target: 1 }] },
];

export const MODE_DEFS: Record<string, MissionDef> = {
  dogfight: { id: 'dogfight', title: 'FREE DOGFIGHT', sub: 'Deathmatch vs rival pilots', script: 'dogfight', sky: 'sunset', seed: 9001, density: 0.9, heightScale: 1, rain: false, par: 240, xp: 300, lives: 99, wingmen: 0, medalRule: 'time', open: true,
    briefing: ['Free-for-all against rival pilots.', 'First to 15 kills wins. Respawns are instant-ish.'], objectives: [{ id: 'k', text: 'Reach 15 kills', kind: 'killsLimit', target: 15 }] },
  ringrun: { id: 'ringrun', title: 'RING RUN', sub: 'Time trial', script: 'ringrun', sky: 'night', seed: 9002, density: 1, heightScale: 1.1, rain: true, par: 95, xp: 260, lives: 99, wingmen: 0, medalRule: 'time', open: true,
    briefing: ['Pure speed. Sixteen rings through the megacity. Beat your best.'], objectives: [{ id: 'r', text: 'Clear the course', kind: 'rings', target: 16 }] },
  survival: { id: 'survival', title: 'SURVIVAL', sub: 'Endless waves', script: 'survival', sky: 'storm', seed: 9003, density: 0.9, heightScale: 1, rain: true, par: 0, xp: 200, lives: 3, wingmen: 0, medalRule: 'waves', open: true,
    briefing: ['Waves of outlaws, each harder than the last.', 'Crates drop between waves. Three lives.'], objectives: [{ id: 'w', text: 'Survive the waves', kind: 'wave', target: 99 }] },
  free: { id: 'free', title: 'FREE FLIGHT', sub: 'Sandbox', script: 'free', sky: 'sunset', seed: 9004, density: 0.9, heightScale: 1, rain: false, par: 0, xp: 0, lives: 99, wingmen: 0, medalRule: 'time', open: true,
    briefing: ['No objectives. Learn the city.'], objectives: [] },
};

export function todayKey(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

export const DAILY_MODIFIERS = [
  { id: 'glass', name: 'GLASS CANNON', text: 'Everyone deals double damage.' },
  { id: 'scarce', name: 'LOW AMMO', text: 'Rockets, rails and mines are scarce. Cannon only, mostly.' },
  { id: 'fog', name: 'BLACKOUT FOG', text: 'Thick fog. Lock range feels short.' },
  { id: 'hard', name: 'HOT ZONE', text: 'One difficulty tier harder.' },
];

/** Seeded daily challenge: same date -> same setup for everyone. */
export function dailyDef(date: string): MissionDef {
  const r = new Rng(hashString('neonveil-' + date));
  const base = r.pick([MODE_DEFS.survival, MODE_DEFS.ringrun, MODE_DEFS.dogfight]);
  const mod = r.pick(DAILY_MODIFIERS);
  return { ...base, id: 'daily-' + date, title: 'DAILY CHALLENGE', sub: `${base.title} / ${mod.name}`, sky: r.pick(['sunset', 'night', 'storm'] as SkyId[]), seed: r.int(1, 2e9), density: r.range(0.75, 1), heightScale: r.range(0.8, 1.2), rain: r.chance(0.5), modifier: mod.id, forceHull: r.pick(['wraith', 'viper', 'bulwark', 'phantom', 'tempest']), briefing: [`${date} - seeded for every pilot.`, mod.text], open: true, lives: Math.min(3, base.lives) };
}

export interface ObjState { def: ObjectiveDef; progress: number; done: boolean; failed: boolean }
export interface MissionResult { won: boolean; medal: number; score: number; xp: number; time: number; kills: number; deaths: number; rings: number; wave: number; accuracy: number }

export class MissionRunner {
  status: 'running' | 'won' | 'lost' = 'running';
  objs: ObjState[];
  elapsed = 0;
  lives: number;
  wave = 0;
  toasts: string[] = [];
  nextWaveT = 3;
  scheduled: { at: number; fn: () => void }[] = [];
  freighter: Ship | null = null;
  boss: Ship | null = null;
  kills = 0;
  endDelay = 0;
  rng: Rng;
  constructor(public sim: Sim, public def: MissionDef) {
    this.objs = def.objectives.map((o) => ({ def: o, progress: 0, done: false, failed: false }));
    this.lives = def.lives;
    this.rng = new Rng(def.seed + 7);
    this.setup();
  }
  toast(t: string) { this.toasts.push(t); }
  at(sec: number, fn: () => void) { this.scheduled.push({ at: sec, fn }); }

  private bots(hull: string, n: number, opts: { tag?: string; skill?: number; team?: number } = {}) {
    const sim = this.sim, pl = sim.player;
    const out: Ship[] = [];
    for (let i = 0; i < n; i++) {
      let pos = sim.findOpenPoint(420 + i * 30);
      for (let k = 0; k < 8 && pl && pos.distanceTo(pl.f.pos) < 380; k++) pos = sim.findOpenPoint(sim.rng.range(300, 650));
      out.push(sim.spawn({ kind: 'bot', team: opts.team ?? 1, hull, pos, tag: opts.tag, skill: opts.skill ?? 1, name: randomHandles(1, { upper: true, maxLen: 12, guest: 0, rng: () => sim.rng.next() })[0] }));
    }
    return out;
  }

  private rings(count: number) {
    const sim = this.sim;
    let p = new Vector3(0, 95, 90), dirA = Math.PI * 1.5;
    for (let i = 0; i < count; i++) {
      let best: Vector3 | null = null;
      for (let t = 0; t < 40 && !best; t++) {
        const a = dirA + this.rng.range(-0.9, 0.9), d = this.rng.range(150, 230);
        const c = new Vector3(p.x + Math.cos(a) * d, this.rng.range(45, 150), p.z + Math.sin(a) * d);
        if (Math.abs(c.x) > sim.city.half - 70 || Math.abs(c.z) > sim.city.half - 70) continue;
        const col = { nx: 0, ny: 0, nz: 0, pen: 0 };
        if (sim.city.collideSphere(c.x, c.y, c.z, 34, col)) continue;
        best = c; dirA = a;
      }
      if (!best) { dirA += 1.9; best = p.clone().add(new Vector3(Math.cos(dirA) * 160, 0, Math.sin(dirA) * 160)); best.y = this.rng.range(60, 140); }
      const dir = best.clone().sub(p).normalize();
      sim.addRing(best, new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), dir), i);
      p = best;
    }
  }

  private wingmen(n: number) {
    const pl = this.sim.player;
    for (let i = 0; i < n; i++) this.sim.spawn({ kind: 'wing', team: 0, hull: i % 2 ? 'viper' : 'wraith', name: i % 2 ? 'NOVA' : 'KESTREL', pos: pl.f.pos.clone().add(new Vector3((i % 2 ? 1 : -1) * 50, 6, 60 + i * 15)), quat: pl.f.quat.clone(), leader: pl.id, skill: 1.1 });
  }

  private setup() {
    const sim = this.sim, d = this.def;
    this.wingmen(d.wingmen);
    switch (d.script) {
      case 'rings': this.rings(8); this.at(25, () => this.bots('drone', 2, { skill: 0.7 })); this.toast('Fly through the glowing rings'); break;
      case 'sweep': this.bots('raider', 4); this.at(35, () => this.bots('drone', 2)); break;
      case 'convoy': this.setupConvoy(); break;
      case 'canyon': this.rings(14); this.at(15, () => this.bots('drone', 2, { skill: 0.9 })); this.at(60, () => this.bots('drone', 2)); break;
      case 'assault': this.setupAssault(); break;
      case 'blackout': this.bots('raider', 3); this.at(25, () => this.bots('raider', 3)); this.at(60, () => this.bots('raider', 3)); this.at(75, () => this.spawnGunship()); break;
      case 'aces': this.bots('ace', 4, { tag: 'ace', skill: 1.8 }); break;
      case 'leviathan': this.setupLeviathan(); break;
      case 'dogfight': this.bots('raider', 5); sim.opts.botRespawn = true; sim.opts.respawnPlayer = true; break;
      case 'ringrun': this.rings(16); break;
      case 'survival': break;
      case 'free': this.bots('drone', 3, { skill: 0.6 }); sim.opts.botRespawn = true; sim.opts.respawnPlayer = true; break;
    }
    sim.opts.respawnPlayer = sim.opts.respawnPlayer || d.lives > 1;
  }

  private setupConvoy() {
    const sim = this.sim;
    const path = [new Vector3(-560, 175, -420), new Vector3(-200, 175, -150), new Vector3(200, 175, 150), new Vector3(560, 175, 420)];
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, -1), path[1].clone().sub(path[0]).normalize());
    const f = sim.spawn({ kind: 'freighter', team: 0, hull: 'freighter', name: 'IRON HAULER', pos: path[0].clone(), quat: q, ai: false });
    sim.freighterPath[f.id] = path;
    this.freighter = f;
    this.at(12, () => this.bots('raider', 3)); this.at(60, () => this.bots('raider', 3)); this.at(110, () => this.bots('raider', 2)); this.at(110, () => this.bots('drone', 2));
    // player starts at the freighter
    sim.player.f.pos.copy(path[0]).add(new Vector3(40, 10, 70));
  }

  private setupAssault() {
    const sim = this.sim;
    const tall = [...sim.city.buildings].filter((b) => b.h > 70 && Math.hypot(b.x, b.z) > 220).sort((a, b) => b.h - a.h);
    const picks: typeof tall = [];
    for (const b of tall) if (picks.length < 4 && picks.every((p) => Math.hypot(p.x - b.x, p.z - b.z) > 260)) picks.push(b);
    for (const b of picks) sim.spawn({ kind: 'turret', team: 1, hull: 'turret', tag: 'battery', name: 'FLAK BATTERY', pos: new Vector3(b.x, b.h + 8, b.z), ai: false });
    this.at(20, () => this.bots('raider', 2)); this.at(70, () => this.bots('raider', 2));
  }

  private spawnGunship() {
    const sim = this.sim;
    const g = sim.spawn({ kind: 'boss', team: 1, hull: 'gunship', name: 'WARDEN', pos: sim.findOpenPoint(560, 120, 200), skill: 1.4, tag: 'boss' });
    g.boss = g.boss ?? { phase: 1, t: 0, beamT: 0 };
    this.boss = g;
    sim.emit({ t: 'boss', phase: 1, text: 'WARDEN GUNSHIP INBOUND' });
  }

  private setupLeviathan() {
    const sim = this.sim;
    const lev = sim.spawn({ kind: 'boss', team: 1, hull: 'leviathan', name: 'LEVIATHAN', pos: new Vector3(240, 200, 0), ai: false });
    this.boss = lev;
    const em = [[-100, 40], [-35, 40], [35, 40], [100, 40]];
    em.forEach(([z, y], i) => sim.spawn({ kind: 'turret', team: 1, hull: 'turret', tag: 'emitter', name: 'EMITTER', parent: lev.id, offset: new Vector3(i % 2 ? 18 : -18, y, z), pos: lev.f.pos.clone(), hpMul: 0.8, ai: false }));
    [[-120, 20], [-60, 24], [0, 28], [60, 24], [120, 20], [20, -30]].forEach(([z, y], i) => sim.spawn({ kind: 'turret', team: 1, hull: 'turret', tag: 'gun', name: 'BATTERY', parent: lev.id, offset: new Vector3(i % 2 ? 30 : -30, y, z), pos: lev.f.pos.clone(), hpMul: 0.5, ai: false }));
    sim.player.f.pos.set(-120, 160, 220);
    this.at(30, () => this.bots('raider', 2));
  }

  private spawnWave() {
    this.wave++;
    const n = Math.min(2 + Math.floor(this.wave * 0.9), 9);
    const hull = this.wave < 3 ? 'drone' : 'raider';
    this.bots(hull, n, { skill: Math.min(1.8, 0.8 + this.wave * 0.1) });
    if (this.wave % 5 === 0) this.bots('ace', 1, { skill: 1.6 });
    if (this.wave > 1) for (let i = 0; i < 2; i++) this.sim.addPickup(this.rng.pick(['repair', 'ammo', 'rocket', 'shield']), this.sim.findOpenPoint(200, 40, 150), true);
    this.toast(`WAVE ${this.wave}`);
  }

  private obj(kind: ObjectiveDef['kind']) { return this.objs.filter((o) => o.def.kind === kind); }

  /** Feed events from the sim step (call after sim.step, before the events array is cleared). */
  update(dt: number) {
    if (this.status !== 'running') { this.endDelay -= dt; return; }
    const sim = this.sim;
    this.elapsed += dt;
    for (const e of sim.events) this.onEvent(e);
    for (let i = this.scheduled.length - 1; i >= 0; i--) if (this.elapsed >= this.scheduled[i].at) { this.scheduled[i].fn(); this.scheduled.splice(i, 1); }
    if (this.def.script === 'survival') {
      const alive = sim.ships.some((s) => s.alive && s.team === 1);
      if (!alive) { this.nextWaveT -= dt; if (this.nextWaveT <= 0) { this.spawnWave(); this.nextWaveT = 4; } }
      for (const o of this.obj('wave')) o.progress = this.wave;
    }
    for (const o of this.obj('survive')) { o.progress = Math.min(o.def.target, this.elapsed); if (o.progress >= o.def.target) o.done = true; }
    for (const o of this.obj('escort')) {
      const f = this.freighter;
      if (f && !f.alive) { o.failed = true; }
      else if (f && f.ringsPassed >= (sim.freighterPath[f.id]?.length ?? 9) - 1 && f.f.pos.distanceTo(sim.freighterPath[f.id][f.ringsPassed]) < 90) { o.done = true; o.progress = 1; }
      else if (f) o.progress = Math.min(0.99, f.ringsPassed / ((sim.freighterPath[f.id]?.length ?? 4) - 1));
    }
    for (const o of this.obj('boss')) if (this.boss && !this.boss.alive) { o.done = true; o.progress = 1; }
    for (const o of this.obj('tagged')) o.progress = Math.min(o.def.target, this.countTagDead(o.def.tag!));
    for (const o of this.obj('tagged')) if (o.progress >= o.def.target) o.done = true;
    // outcomes
    if (this.objs.some((o) => o.failed && !o.def.optional)) return this.finish('lost');
    const req = this.objs.filter((o) => !o.def.optional);
    if (req.length && req.every((o) => o.done)) return this.finish('won');
    if (this.def.timeLimit && this.elapsed > this.def.timeLimit) return this.finish('lost');
    if (sim.player && !sim.player.alive && sim.player.respawn > 1e8) return this.finish(this.def.script === 'survival' && this.wave >= 3 ? 'won' : 'lost');
  }
  private deadTags = new Map<string, number>();
  private countTagDead(tag: string) { return this.deadTags.get(tag) ?? 0; }

  private onEvent(e: SimEvent) {
    const sim = this.sim;
    if (e.t === 'kill') {
      const v = sim.shipById(e.victim);
      if (!v) return;
      if (v.tag) this.deadTags.set(v.tag, (this.deadTags.get(v.tag) ?? 0) + 1);
      if (v === sim.player) {
        this.lives--;
        if (this.lives < 0) { sim.opts.respawnPlayer = false; sim.player.respawn = 1e9; } else this.toast(`LIVES LEFT ${Math.max(0, this.lives)}`);
        return;
      }
      if (v.team === 1 && (v.kind === 'bot' || v.kind === 'boss')) {
        if (e.killer === sim.player?.id || sim.ships.find((s) => s.id === e.killer)?.team === 0) this.kills++;
        for (const o of this.objs) {
          if ((o.def.kind === 'kill' || o.def.kind === 'killsLimit') && (!o.def.tag || o.def.tag === v.tag)) {
            if (o.def.kind === 'killsLimit' && e.killer !== sim.player?.id) continue;
            o.progress++; if (o.progress >= o.def.target) o.done = true;
          }
        }
      }
    } else if (e.t === 'ring') {
      for (const o of this.obj('rings')) { o.progress = Math.min(o.def.target, o.progress + 1); if (o.progress >= o.def.target) o.done = true; }
    }
  }

  finish(s: 'won' | 'lost') {
    this.status = s; this.endDelay = 2.5;
    this.sim.events.push({ t: 'msg', text: s === 'won' ? 'MISSION COMPLETE' : 'MISSION FAILED' });
  }

  result(): MissionResult {
    const st = this.sim.stats, d = this.def;
    const won = this.status === 'won';
    const time = this.elapsed;
    const deaths = st.deaths;
    let medal = 0;
    if (won) {
      medal = 1;
      if (d.medalRule === 'waves') medal = this.wave >= 10 ? 3 : this.wave >= 6 ? 2 : 1;
      else if (d.par > 0) { if (time <= d.par * 1.25 || deaths === 0) medal = 2; if (time <= d.par && deaths === 0) medal = 3; if (d.open && time <= d.par) medal = Math.max(medal, 3); }
    }
    const bossB = this.boss && !this.boss.alive ? 1500 : 0;
    const score = Math.max(0, Math.round(st.kills * 100 + st.rings * 50 + bossB + (won && d.par ? Math.max(0, d.par - time) * 5 : 0) + this.wave * 150 - deaths * 150 + st.damageDealt * 0.1));
    const xpMul = DIFFICULTY[this.sim.opts.difficulty].xpMul;
    const xp = Math.round(((won ? d.xp : d.xp * 0.25) + st.kills * 12 + this.wave * 40 + medal * 60) * xpMul);
    return { won, medal, score, xp, time, kills: st.kills, deaths, rings: st.rings, wave: this.wave, accuracy: st.shots ? st.hits / st.shots : 0 };
  }
}
