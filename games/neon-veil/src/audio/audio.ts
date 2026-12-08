// Fully procedural Web Audio: engine voices with doppler, 3D positional SFX, cockpit tones, adaptive generative music.
// No audio files are shipped. The context is created lazily on a user gesture.
import type { Vector3, Quaternion } from 'three';
import type { Ship } from '../sim/types';
import type { Sim } from '../sim/sim';
import type { WeaponId } from '../sim/config';

export type MusicState = 'off' | 'hangar' | 'cruise' | 'combat' | 'boss' | 'victory' | 'defeat';

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const MINOR = [0, 2, 3, 5, 7, 8, 10], PHRYG = [0, 1, 3, 5, 7, 8, 10], MAJOR = [0, 2, 4, 5, 7, 9, 11];
interface MusicCfg { bpm: number; root: number; scale: number[]; prog: number[]; pad: number; bass: number; arp: number; drums: number; hat: number; lead: number; swing: number }
const MUSIC: Record<Exclude<MusicState, 'off'>, MusicCfg> = {
  hangar: { bpm: 84, root: 45, scale: MINOR, prog: [0, 5, 3, 4], pad: 0.9, bass: 0.35, arp: 0.55, drums: 0, hat: 0, lead: 0, swing: 0 },
  cruise: { bpm: 104, root: 43, scale: MINOR, prog: [0, 3, 5, 4], pad: 0.7, bass: 0.8, arp: 0.7, drums: 0.35, hat: 0.5, lead: 0, swing: 0 },
  combat: { bpm: 128, root: 41, scale: MINOR, prog: [0, 5, 3, 6], pad: 0.55, bass: 1, arp: 0.9, drums: 1, hat: 1, lead: 0.35, swing: 0 },
  boss: { bpm: 144, root: 40, scale: PHRYG, prog: [0, 1, 0, 5], pad: 0.6, bass: 1, arp: 1, drums: 1, hat: 1, lead: 0.9, swing: 0 },
  victory: { bpm: 112, root: 48, scale: MAJOR, prog: [0, 4, 5, 3], pad: 0.9, bass: 0.6, arp: 0.9, drums: 0.4, hat: 0.4, lead: 0.8, swing: 0 },
  defeat: { bpm: 66, root: 40, scale: MINOR, prog: [0, 5, 3, 6], pad: 1, bass: 0.3, arp: 0.2, drums: 0, hat: 0, lead: 0, swing: 0 },
};

interface EngVoice { o1: OscillatorNode; o2: OscillatorNode; g: GainNode; f: BiquadFilterNode; pan: PannerNode | null; shipId: number; lastDist: number }

export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode; musicBus!: GainNode; sfxBus!: GainNode; reverb!: ConvolverNode; revSend!: GainNode; comp!: DynamicsCompressorNode;
  noise!: AudioBuffer;
  vol = { master: 0.6, music: 0.7, sfx: 0.9, mute: false };
  private musicState: MusicState = 'off'; private pendingState: MusicState = 'off';
  private nextStep = 0; private step = 0; private bar = 0; private timer: number | null = null;
  intensity = 0.5; private intensitySm = 0.5;
  private engine: { o1: OscillatorNode; o2: OscillatorNode; n: AudioBufferSourceNode; ng: GainNode; g: GainNode; f: BiquadFilterNode } | null = null;
  private voices: EngVoice[] = [];
  private lockOsc: OscillatorNode | null = null; private lockGain: GainNode | null = null; private lockBeepT = 0;
  private warnT = 0;
  private lastShot: Record<string, number> = {};
  private padNodes: { o: OscillatorNode[]; g: GainNode; f: BiquadFilterNode } | null = null;
  private delay!: DelayNode; private delayFb!: GainNode;

  get ready() { return !!this.ctx; }

  /** Must be called from a user gesture (click / key / touch). */
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    (window as unknown as Record<string, unknown>).__AUDIO_CTX__ = c;
    this.master = c.createGain(); this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 5; this.comp.attack.value = 0.004; this.comp.release.value = 0.2;
    this.musicBus = c.createGain(); this.sfxBus = c.createGain();
    this.musicBus.connect(this.comp); this.sfxBus.connect(this.comp); this.comp.connect(this.master); this.master.connect(c.destination);
    // noise + small reverb IR
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ir = c.createBuffer(2, c.sampleRate * 1.6, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const a = ir.getChannelData(ch); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / a.length, 2.6); }
    this.reverb = c.createConvolver(); this.reverb.buffer = ir; this.revSend = c.createGain(); this.revSend.gain.value = 0.22;
    this.revSend.connect(this.reverb); this.reverb.connect(this.comp);
    this.delay = c.createDelay(1); this.delay.delayTime.value = 0.28; this.delayFb = c.createGain(); this.delayFb.gain.value = 0.38;
    this.delay.connect(this.delayFb); this.delayFb.connect(this.delay); this.delay.connect(this.musicBus);
    this.applyVolumes();
    this.buildEngine();
    this.buildLock();
    this.timer = window.setInterval(() => this.tickMusic(), 25);
  }

  setVolumes(master: number, music: number, sfx: number, mute: boolean) { this.vol = { master, music, sfx, mute }; this.applyVolumes(); }
  private applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.mute ? 0 : this.vol.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.vol.music * 0.5, t, 0.05); this.sfxBus.gain.setTargetAtTime(this.vol.sfx, t, 0.05);
  }
  suspend() { void this.ctx?.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume(); }

  // ----------------------------------------------------------------- helpers
  private env(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  private panner(pos: Vector3 | null, out: AudioNode): AudioNode {
    const c = this.ctx!;
    if (!pos) return out;
    const p = c.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 45; p.rolloffFactor = 1.25; p.maxDistance = 4000;
    this.setPos(p, pos); p.connect(out); return p;
  }
  private setPos(p: PannerNode, pos: Vector3) {
    if (p.positionX) { const t = this.ctx!.currentTime; p.positionX.setValueAtTime(pos.x, t); p.positionY.setValueAtTime(pos.y, t); p.positionZ.setValueAtTime(pos.z, t); } else (p as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(pos.x, pos.y, pos.z);
  }
  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, dest: AudioNode, t = this.ctx!.currentTime) {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this.env(g, t, 0.004, vol, dur); o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  private burst(dur: number, vol: number, f0: number, f1: number, q: number, dest: AudioNode, kind: BiquadFilterType = 'bandpass', t = this.ctx!.currentTime) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = kind; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    this.env(g, t, 0.003, vol, dur); s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  private rate(key: string, ms: number) { const n = performance.now(); if (n - (this.lastShot[key] ?? 0) < ms) return false; this.lastShot[key] = n; return true; }
  private near(pos: Vector3 | null, listener: Vector3 | null, max = 1400) { return !pos || !listener || pos.distanceTo(listener) < max; }
  listenerPos: Vector3 | null = null;

  // ----------------------------------------------------------------- listener / loop
  setListener(pos: Vector3, fwd: Vector3, up: Vector3) {
    if (!this.ctx) return;
    this.listenerPos = pos;
    const l = this.ctx.listener, t = this.ctx.currentTime;
    if (l.positionX) { l.positionX.setValueAtTime(pos.x, t); l.positionY.setValueAtTime(pos.y, t); l.positionZ.setValueAtTime(pos.z, t); l.forwardX.setValueAtTime(fwd.x, t); l.forwardY.setValueAtTime(fwd.y, t); l.forwardZ.setValueAtTime(fwd.z, t); l.upX.setValueAtTime(up.x, t); l.upY.setValueAtTime(up.y, t); l.upZ.setValueAtTime(up.z, t); }
    else (l as unknown as { setPosition(x: number, y: number, z: number): void; setOrientation(...a: number[]): void }).setPosition(pos.x, pos.y, pos.z);
  }

  private buildEngine() {
    const c = this.ctx!;
    const o1 = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(), n = c.createBufferSource(), ng = c.createGain(), nf = c.createBiquadFilter();
    o1.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 400; g.gain.value = 0;
    n.buffer = this.noise; n.loop = true; nf.type = 'bandpass'; nf.frequency.value = 900; nf.Q.value = 0.6; ng.gain.value = 0;
    o1.connect(f); o2.connect(f); f.connect(g); n.connect(nf); nf.connect(ng); ng.connect(g); g.connect(this.sfxBus);
    o1.start(); o2.start(); n.start();
    this.engine = { o1, o2, n, ng, g, f };
    for (let i = 0; i < 6; i++) {
      const a = c.createOscillator(), b = c.createOscillator(), vg = c.createGain(), vf = c.createBiquadFilter();
      a.type = 'sawtooth'; b.type = 'triangle'; vf.type = 'lowpass'; vf.frequency.value = 500; vg.gain.value = 0;
      const p = c.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 40; p.rolloffFactor = 1.3; p.maxDistance = 3500;
      a.connect(vf); b.connect(vf); vf.connect(vg); vg.connect(p); p.connect(this.sfxBus); a.start(); b.start();
      this.voices.push({ o1: a, o2: b, g: vg, f: vf, pan: p, shipId: -1, lastDist: 0 });
    }
  }
  private buildLock() {
    const c = this.ctx!;
    this.lockOsc = c.createOscillator(); this.lockGain = c.createGain(); this.lockOsc.type = 'square'; this.lockOsc.frequency.value = 1180; this.lockGain.gain.value = 0;
    this.lockOsc.connect(this.lockGain); this.lockGain.connect(this.sfxBus); this.lockOsc.start();
  }

  /** Per-frame: engine pitch by throttle, doppler on other ships, lock + warning tones. */
  update(dt: number, sim: Sim | null, camPos: Vector3, camFwd: Vector3, camUp: Vector3, lockState: 0 | 1 | 2, lockProg: number, incoming: number) {
    if (!this.ctx) return;
    this.setListener(camPos, camFwd, camUp);
    const c = this.ctx, t = c.currentTime;
    this.intensitySm += (this.intensity - this.intensitySm) * Math.min(1, dt * 0.8);
    const e = this.engine!;
    const p = sim?.player;
    if (sim && p && p.alive) {
      const sp = p.f.speed / p.hull.boostSpeed, th = p.f.throttle;
      const f = 38 + th * 34 + sp * 70 + (p.f.boosting ? 22 : 0);
      e.o1.frequency.setTargetAtTime(f, t, 0.08); e.o2.frequency.setTargetAtTime(f * 0.5, t, 0.08);
      e.f.frequency.setTargetAtTime(260 + sp * 1300 + (p.f.boosting ? 900 : 0), t, 0.1);
      e.g.gain.setTargetAtTime(0.055 + th * 0.03 + (p.f.boosting ? 0.04 : 0), t, 0.1);
      e.ng.gain.setTargetAtTime(0.35 + sp * 0.6 + (p.f.boosting ? 0.8 : 0), t, 0.1);
    } else e.g.gain.setTargetAtTime(0, t, 0.2);
    // other ships: nearest six, with doppler from radial velocity
    if (sim && p) {
      const list = sim.ships.filter((s) => s.alive && s !== p && s.kind !== 'turret' && s.hull.id !== 'leviathan').map((s) => ({ s, d: s.f.pos.distanceTo(camPos) })).sort((a, b) => a.d - b.d).slice(0, this.voices.length);
      this.voices.forEach((v, i) => {
        const it = list[i];
        if (!it) { v.g.gain.setTargetAtTime(0, t, 0.1); v.shipId = -1; return; }
        const s = it.s;
        const rel = s.f.vel.clone().sub(p.f.vel); const dir = s.f.pos.clone().sub(camPos).normalize();
        const vr = rel.dot(dir); // + = receding
        const dop = 300 / (300 + vr);
        const base = 46 + (s.f.speed / s.hull.boostSpeed) * 60 + (s.hull.maxSpeed > 100 ? 12 : 0) + (s.id % 5) * 3;
        v.o1.frequency.setTargetAtTime(base * dop, t, 0.05); v.o2.frequency.setTargetAtTime(base * 1.51 * dop, t, 0.05);
        v.f.frequency.setTargetAtTime(500 + 600 * dop, t, 0.1);
        if (v.pan) this.setPos(v.pan, s.f.pos);
        const big = s.hull.id === 'gunship' ? 2.4 : s.kind === 'freighter' ? 2 : 1;
        v.g.gain.setTargetAtTime(Math.min(0.14, 0.05 * big) * (1 - Math.min(1, it.d / 1500)), t, 0.1); v.shipId = s.id;
      });
    }
    // lock tone
    this.lockBeepT -= dt;
    if (lockState === 2) { this.lockGain!.gain.setTargetAtTime(0.05, t, 0.01); this.lockOsc!.frequency.setTargetAtTime(1500, t, 0.01); }
    else if (lockState === 1) {
      this.lockGain!.gain.setTargetAtTime(0, t, 0.01);
      if (this.lockBeepT <= 0) { this.lockBeepT = 0.38 - lockProg * 0.28; this.tone('square', 900 + lockProg * 400, 900 + lockProg * 400, 0.05, 0.06, this.sfxBus); }
    } else this.lockGain!.gain.setTargetAtTime(0, t, 0.02);
    // incoming missile warning
    this.warnT -= dt;
    if (incoming > 0 && this.warnT <= 0) { this.warnT = 0.1 + Math.min(0.5, incoming / 900); this.tone('sawtooth', 1320, 1320, 0.09, 0.08, this.sfxBus); this.tone('sawtooth', 990, 990, 0.09, 0.07, this.sfxBus, t + 0.1); }
  }

  // ----------------------------------------------------------------- one-shots
  ui(kind: 'click' | 'hover' | 'ok' | 'back' | 'deny' | 'level' | 'achieve') {
    if (!this.ctx) return;
    const d = this.sfxBus;
    switch (kind) {
      case 'hover': this.tone('sine', 1500, 1700, 0.035, 0.03, d); break;
      case 'click': this.tone('triangle', 900, 1400, 0.07, 0.08, d); break;
      case 'ok': this.tone('triangle', 600, 900, 0.09, 0.09, d); this.tone('triangle', 900, 1350, 0.12, 0.08, d, this.ctx.currentTime + 0.07); break;
      case 'back': this.tone('triangle', 800, 500, 0.1, 0.08, d); break;
      case 'deny': this.tone('square', 200, 150, 0.16, 0.07, d); break;
      case 'level': [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.1, d, this.ctx!.currentTime + i * 0.09)); break;
      case 'achieve': [784, 988, 1175].forEach((f, i) => this.tone('sine', f, f * 1.01, 0.3, 0.1, d, this.ctx!.currentTime + i * 0.1)); break;
    }
  }
  weapon(w: WeaponId, pos: Vector3 | null, own = false) {
    if (!this.ctx) return;
    if (!this.near(pos, this.listenerPos)) return;
    if (w === 'cannon' && !this.rate(own ? 'cannonP' : 'cannonE', own ? 45 : 80)) return;
    const out = this.panner(own ? null : pos, this.sfxBus), v = own ? 1 : 0.7;
    switch (w) {
      case 'cannon': this.tone('square', 1100, 260, 0.09, 0.07 * v, out); this.burst(0.05, 0.05 * v, 5000, 1500, 0.8, out); break;
      case 'rocket': this.burst(0.5, 0.14 * v, 900, 200, 0.7, out, 'bandpass'); this.tone('sawtooth', 220, 90, 0.4, 0.07 * v, out); break;
      case 'rail': this.tone('sawtooth', 2400, 60, 0.5, 0.16 * v, out); this.burst(0.25, 0.18 * v, 8000, 300, 0.5, out, 'highpass'); this.tone('sine', 90, 40, 0.5, 0.25 * v, out); break;
      case 'flak': this.burst(0.18, 0.2 * v, 1400, 200, 0.6, out); this.tone('square', 200, 60, 0.15, 0.1 * v, out); break;
      case 'mine': this.tone('sine', 300, 150, 0.2, 0.1 * v, out); this.tone('triangle', 1200, 1200, 0.06, 0.05, out, this.ctx.currentTime + 0.12); break;
      case 'emp': this.tone('sawtooth', 1800, 90, 0.8, 0.16 * v, out); this.burst(0.7, 0.14 * v, 6000, 200, 0.4, out, 'highpass'); break;
      default: break;
    }
  }
  explosion(radius: number, pos: Vector3 | null) {
    if (!this.ctx) return;
    if (!this.near(pos, this.listenerPos, 2400)) return;
    if (!this.rate('boom', 30)) return;
    const out = this.panner(pos, this.sfxBus);
    const big = Math.min(1, radius / 60), v = 0.15 + big * 0.5;
    this.burst(0.5 + big * 1.6, v, 2400, 70, 0.5, out, 'lowpass'); this.tone('sine', 110 - big * 40, 28, 0.7 + big * 1.2, v * 1.2, out);
    this.burst(0.2, v * 0.5, 7000, 1000, 0.7, out, 'highpass');
    const s = this.ctx.createGain(); s.gain.value = 0.35; out.connect(s); s.connect(this.revSend);
  }
  hit(onShield: boolean, mine: boolean, pos: Vector3 | null) {
    if (!this.ctx || !this.rate(mine ? 'hitM' : 'hitE', 40)) return;
    if (!this.near(pos, this.listenerPos, 900)) return;
    const out = this.panner(mine ? null : pos, this.sfxBus);
    if (onShield) { this.tone('sine', 1800, 700, 0.12, mine ? 0.12 : 0.06, out); this.burst(0.08, 0.05, 6000, 3000, 1, out); }
    else { this.burst(0.1, mine ? 0.2 : 0.09, 3000, 400, 0.8, out); this.tone('triangle', 240, 80, 0.12, mine ? 0.15 : 0.07, out); }
  }
  pickup() { if (!this.ctx) return; [660, 880, 1320].forEach((f, i) => this.tone('triangle', f, f, 0.14, 0.09, this.sfxBus, this.ctx!.currentTime + i * 0.06)); }
  ring(idx: number) { if (!this.ctx) return; const f = 520 * Math.pow(1.0595, Math.min(14, idx)); this.tone('sine', f, f * 2, 0.35, 0.14, this.sfxBus); this.tone('triangle', f * 1.5, f * 3, 0.3, 0.07, this.sfxBus); }
  kill() { if (!this.ctx) return; this.tone('square', 1200, 1800, 0.08, 0.08, this.sfxBus); this.tone('square', 1800, 2400, 0.1, 0.08, this.sfxBus, this.ctx.currentTime + 0.08); }
  shield() { if (!this.ctx) return; this.tone('sine', 300, 1000, 0.45, 0.15, this.sfxBus); this.burst(0.4, 0.07, 3000, 6000, 1, this.sfxBus, 'bandpass'); }
  decoy() { if (!this.ctx) return; this.burst(0.5, 0.1, 6000, 2000, 0.6, this.sfxBus, 'highpass'); }
  siren() { if (!this.ctx) return; for (let i = 0; i < 4; i++) this.tone('sawtooth', 500, 900, 0.3, 0.1, this.sfxBus, this.ctx.currentTime + i * 0.32); }
  alarm() { if (!this.ctx || !this.rate('alarm', 900)) return; this.tone('square', 440, 440, 0.12, 0.07, this.sfxBus); this.tone('square', 330, 330, 0.12, 0.07, this.sfxBus, this.ctx.currentTime + 0.14); }
  crash(speed: number) { if (!this.ctx) return; this.burst(0.35, 0.3 * Math.min(1, speed / 60), 1800, 120, 0.7, this.sfxBus, 'lowpass'); this.tone('sine', 90, 30, 0.4, 0.3, this.sfxBus); }
  decoyLaunch() { this.decoy(); }

  // ----------------------------------------------------------------- music
  setMusic(s: MusicState) { if (s !== this.musicState) this.pendingState = s; if (this.musicState === 'off' && this.ctx) { this.musicState = s; this.pendingState = s; this.step = 0; this.bar = 0; this.nextStep = this.ctx.currentTime + 0.05; } }
  get music() { return this.musicState; }
  private tickMusic() {
    const c = this.ctx; if (!c || this.musicState === 'off' || c.state !== 'running') return;
    while (this.nextStep < c.currentTime + 0.14) {
      const cfg = MUSIC[this.musicState as Exclude<MusicState, 'off'>];
      this.playStep(cfg, this.step, this.nextStep);
      const sec = 60 / cfg.bpm / 4;
      this.nextStep += sec; this.step++;
      if (this.step % 16 === 0) { this.bar++; if (this.pendingState !== this.musicState) { this.musicState = this.pendingState; this.step = 0; this.bar = 0; } if (this.musicState === 'off') return; }
    }
  }
  private playStep(cfg: MusicCfg, step: number, t: number) {
    const c = this.ctx!, s16 = step % 16, chordIdx = Math.floor(step / 16) % 4;
    const deg = cfg.prog[chordIdx];
    const note = (d: number, oct = 0) => cfg.root + cfg.scale[((d % 7) + 7) % 7] + 12 * (Math.floor(d / 7) + oct);
    const I = 0.35 + 0.65 * this.intensitySm; // combat intensity scales drum/arp density
    const dest = this.musicBus;
    // pad on bar start
    if (s16 === 0 && cfg.pad > 0) {
      const root = note(deg, 1);
      const len = (60 / cfg.bpm) * 4;
      for (const d of [0, 2, 4]) {
        for (const det of [-6, 6]) {
          const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
          o.type = 'sawtooth'; o.frequency.value = mtof(note(deg + d, 1)); o.detune.value = det; f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1500 + I * 1500, t + len * 0.6);
          g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.045 * cfg.pad, t + len * 0.3); g.gain.linearRampToValueAtTime(0.0001, t + len);
          o.connect(f); f.connect(g); g.connect(dest); o.start(t); o.stop(t + len + 0.1);
        }
      }
      void root;
    }
    // bass (8ths with octave)
    if (cfg.bass > 0 && s16 % 2 === 0) {
      const oct = s16 % 8 === 6 ? 1 : 0;
      if (s16 % 4 === 0 || I > 0.7) {
        const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
        o.type = 'sawtooth'; o.frequency.value = mtof(note(deg, -1) + oct * 12); f.type = 'lowpass'; f.frequency.setValueAtTime(900 + I * 700, t); f.frequency.exponentialRampToValueAtTime(180, t + 0.18); f.Q.value = 6;
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16 * cfg.bass, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        o.connect(f); f.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.25);
      }
    }
    // arp
    if (cfg.arp > 0 && (s16 % 2 === 0 || I > 0.8 && cfg.arp > 0.8)) {
      const pat = [0, 2, 4, 2, 5, 4, 2, 4];
      const d = deg + pat[(s16 >> 1) % 8] + (Math.floor(step / 32) % 2 ? 2 : 0);
      const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
      o.type = 'square'; o.frequency.value = mtof(note(d, 2)); f.type = 'lowpass'; f.frequency.setValueAtTime(3200 * (0.5 + I * 0.5), t); f.frequency.exponentialRampToValueAtTime(700, t + 0.14);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05 * cfg.arp, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(f); f.connect(g); g.connect(dest); g.connect(this.delay); o.start(t); o.stop(t + 0.22);
    }
    // drums
    if (cfg.drums > 0) {
      const kick = s16 % 4 === 0 || (I > 0.8 && s16 === 10);
      if (kick && (cfg.drums >= 1 || s16 % 8 === 0)) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.5 * cfg.drums, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.24); }
      if ((s16 === 4 || s16 === 12) && cfg.drums >= 0.9) this.noiseHit(t, 0.16, 1800, 0.22 * cfg.drums, 'bandpass', dest);
    }
    if (cfg.hat > 0 && s16 % 2 === 1 || cfg.hat > 0.9 && I > 0.6 && s16 % 2 === 0) this.noiseHit(t, 0.04, 8000, 0.05 * cfg.hat, 'highpass', dest);
    // lead motif on bar boundaries
    if (cfg.lead > 0 && (s16 === 0 || s16 === 6 || s16 === 10) && (chordIdx % 2 === 0 || cfg.lead > 0.7)) {
      const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
      const d = deg + (s16 === 0 ? 4 : s16 === 6 ? 6 : 5);
      o.type = 'sawtooth'; o.frequency.value = mtof(note(d, 2)); f.type = 'lowpass'; f.frequency.value = 2400;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06 * cfg.lead, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(f); f.connect(g); g.connect(dest); g.connect(this.delay); o.start(t); o.stop(t + 0.55);
    }
  }
  private noiseHit(t: number, dur: number, freq: number, vol: number, type: BiquadFilterType, dest: AudioNode) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  dispose() { if (this.timer) clearInterval(this.timer); void this.ctx?.close(); this.ctx = null; }
}
void (null as unknown as Ship); void (null as unknown as Quaternion);
