// Fully procedural Web Audio: SFX + adaptive, beat-synced layered music. No samples, no files.
// Created lazily on the first user gesture (browser autoplay rules). Volumes are master/music/sfx (0..1).
const PENT = [0, 2, 4, 7, 9];
const MINOR = [0, 3, 7], MAJOR = [0, 4, 7];
// i - VI - III - VII style loops (semitone root offsets + chord quality)
const PROGS = {
  menu: [[0, MINOR], [8, MAJOR], [3, MAJOR], [10, MAJOR]],
  play: [[0, MINOR], [8, MAJOR], [3, MAJOR], [10, MAJOR]],
  play2: [[0, MINOR], [5, MINOR], [8, MAJOR], [7, MAJOR]],
  boss: [[0, MINOR], [1, MAJOR], [0, MINOR], [10, MAJOR]],
  over: [[0, MINOR], [8, MAJOR], [5, MINOR], [7, MAJOR]],
};
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class AudioEngine {
  constructor(vol = {}) {
    this.vol = Object.assign({ master: 0.8, music: 0.7, sfx: 0.9 }, vol);
    this.ctx = null; this.ready = false; this.voices = 0; this.last = {};
    this.mode = "off"; this.nextMode = null; this.intensity = 0.2; this.cur = { i: 0.2 };
    this.step = 0; this.nextT = 0; this.rootBase = 45; this.timer = null; this.layers = {}; this.chain = 0; this.seed = 7;
    this.stepDur = 60 / 120 / 4;
  }
  get supported() { return !!(window.AudioContext || window.webkitAudioContext); }

  unlock() {
    if (this.ctx) { if (this.ctx.state === "suspended") this.ctx.resume(); return this.ready; }
    if (!this.supported) return false;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const c = this.ctx = new AC({ latencyHint: "interactive" });
      this.master = c.createGain(); this.comp = c.createDynamicsCompressor();
      this.comp.threshold.value = -14; this.comp.knee.value = 14; this.comp.ratio.value = 5; this.comp.attack.value = 0.004; this.comp.release.value = 0.2;
      this.musicBus = c.createGain(); this.sfxBus = c.createGain();
      this.master.connect(this.comp); this.comp.connect(c.destination);
      this.musicBus.connect(this.master); this.sfxBus.connect(this.master);
      // reverb send
      this.rev = c.createConvolver(); this.rev.buffer = this.impulse(1.8, 2.4); this.revIn = c.createGain(); this.revIn.gain.value = 0.55; this.revOut = c.createGain(); this.revOut.gain.value = 0.5;
      this.revIn.connect(this.rev); this.rev.connect(this.revOut); this.revOut.connect(this.master);
      this.noiseBuf = this.makeNoise(2);
      for (const n of ["kick", "hat", "snare", "bass", "pad", "arp", "lead", "fx"]) { const g = c.createGain(); g.gain.value = 0; g.connect(this.musicBus); this.layers[n] = g; }
      this.applyVolumes();
      this.ready = true;
      this.startScheduler();
    } catch (e) { this.ready = false; }
    return this.ready;
  }
  impulse(sec, decay) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }
  makeNoise(sec) { const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; return b; }
  setVolumes(v) { Object.assign(this.vol, v); this.applyVolumes(); }
  applyVolumes() { if (!this.ready) return; const t = this.ctx.currentTime; this.master.gain.setTargetAtTime(this.vol.master, t, 0.05); this.musicBus.gain.setTargetAtTime(this.vol.music * 0.78, t, 0.05); this.sfxBus.gain.setTargetAtTime(this.vol.sfx, t, 0.05); }
  suspend() { if (this.ctx && this.ctx.state === "running") this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === "suspended") this.ctx.resume(); }

  // ------------------------------------------------------------------ primitives
  voiceOk(name, minGap, cap = 36) {
    if (!this.ready) return false;
    const t = this.ctx.currentTime;
    if (this.last[name] && t - this.last[name] < minGap) return false;
    if (this.voices > cap) return false;
    this.last[name] = t; return true;
  }
  tone(o) {
    const c = this.ctx, t0 = (o.t != null ? o.t : c.currentTime), osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || "sine"; osc.frequency.setValueAtTime(o.f0, t0);
    if (o.f1 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t0 + (o.sweep || o.dur));
    if (o.detune) osc.detune.value = o.detune;
    const a = o.attack || 0.004, peak = o.gain != null ? o.gain : 0.1;
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    let node = osc;
    if (o.lp) { const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(o.lp, t0); if (o.lp1) f.frequency.exponentialRampToValueAtTime(o.lp1, t0 + o.dur); f.Q.value = o.q || 0.8; node.connect(f); node = f; }
    node.connect(g); g.connect(o.dest || this.sfxBus); if (o.rev) { const s = c.createGain(); s.gain.value = o.rev; g.connect(s); s.connect(this.revIn); }
    osc.start(t0); osc.stop(t0 + o.dur + 0.05); this.voices++; osc.onended = () => { this.voices--; };
  }
  noise(o) {
    const c = this.ctx, t0 = (o.t != null ? o.t : c.currentTime), src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    src.buffer = this.noiseBuf; src.loop = true; f.type = o.type || "bandpass"; f.frequency.setValueAtTime(o.f0 || 2000, t0); if (o.f1) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t0 + o.dur); f.Q.value = o.q || 0.9;
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(o.gain != null ? o.gain : 0.1, t0 + (o.attack || 0.003)); g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    src.connect(f); f.connect(g); g.connect(o.dest || this.sfxBus); if (o.rev) { const s = c.createGain(); s.gain.value = o.rev; g.connect(s); s.connect(this.revIn); }
    src.start(t0, Math.random() * 1.5); src.stop(t0 + o.dur + 0.05); this.voices++; src.onended = () => { this.voices--; };
  }

  // ------------------------------------------------------------------ SFX
  combo(n) { return midi(69 + PENT[n % 5] + 12 * Math.min(2, Math.floor(n / 5))); }
  sfx(name, a = {}) {
    if (!this.ready) return;
    const R = Math.random;
    switch (name) {
      case "shoot": if (!this.voiceOk("shoot", 0.03, 24)) return; this.tone({ type: "square", f0: 900 * (0.95 + R() * 0.1), f1: 260, dur: 0.07, gain: 0.028, lp: 3200 }); break;
      case "hit": if (!this.voiceOk("hit", 0.02)) return; this.noise({ f0: 2600, f1: 900, dur: 0.05, gain: 0.04 }); break;
      case "kill": { if (!this.voiceOk("kill", 0.025, 40)) return; const f = this.combo(a.chain || 0); this.tone({ type: "triangle", f0: f * 2, f1: f, dur: 0.16, gain: 0.07, rev: 0.15 }); this.noise({ f0: 1800, f1: 300, dur: 0.12, gain: 0.05 }); if (a.big) this.sfx("bigkill"); break; }
      case "bigkill": this.tone({ type: "sawtooth", f0: 160, f1: 36, dur: 0.5, gain: 0.12, lp: 900 }); this.noise({ type: "lowpass", f0: 1500, f1: 80, dur: 0.6, gain: 0.14, rev: 0.25 }); break;
      case "geom": { if (!this.voiceOk("geom", 0.045, 30)) return; const f = midi(84 + PENT[(a.n || 0) % 5]); this.tone({ type: "sine", f0: f, f1: f * 1.01, dur: 0.09, gain: 0.035 }); break; }
      case "mult": this.tone({ type: "triangle", f0: 660, dur: 0.12, gain: 0.05 }); this.tone({ type: "triangle", f0: 990, dur: 0.18, gain: 0.05, t: this.ctx.currentTime + 0.07 }); break;
      case "bomb": this.noise({ type: "lowpass", f0: 3500, f1: 60, dur: 1.4, gain: 0.3, rev: 0.4 }); this.tone({ type: "sine", f0: 120, f1: 28, dur: 1.2, gain: 0.45 }); this.tone({ type: "sawtooth", f0: 520, f1: 70, dur: 0.9, gain: 0.08, lp: 1500 }); break;
      case "hurt": this.tone({ type: "sawtooth", f0: 420, f1: 50, dur: 0.55, gain: 0.16, lp: 1400 }); this.noise({ f0: 1400, f1: 120, dur: 0.5, gain: 0.18, rev: 0.2 }); break;
      case "death": this.tone({ type: "sawtooth", f0: 300, f1: 24, dur: 2.0, gain: 0.2, lp: 800, lp1: 60, rev: 0.4 }); this.noise({ type: "lowpass", f0: 2400, f1: 40, dur: 1.8, gain: 0.3, rev: 0.5 }); break;
      case "pickup": { const t = this.ctx.currentTime; [0, 4, 7, 12].forEach((s, i) => this.tone({ type: "triangle", f0: midi(72 + s), dur: 0.18, gain: 0.06, t: t + i * 0.055, rev: 0.2 })); break; }
      case "warn": if (!this.voiceOk("warn", 0.2)) return; this.tone({ type: "square", f0: 180, f1: 140, dur: 0.22, gain: 0.04, lp: 700 }); break;
      case "spawn": if (!this.voiceOk("spawn", 0.05, 24)) return; this.tone({ type: "sine", f0: 300, f1: 900, dur: 0.18, gain: 0.025, rev: 0.2 }); break;
      case "ui_move": if (!this.voiceOk("ui_move", 0.025)) return; this.tone({ type: "square", f0: 1500, dur: 0.03, gain: 0.03, lp: 5000 }); break;
      case "ui_select": { const t = this.ctx.currentTime; this.tone({ type: "triangle", f0: 660, dur: 0.1, gain: 0.07 }); this.tone({ type: "triangle", f0: 1320, dur: 0.16, gain: 0.07, t: t + 0.06 }); break; }
      case "ui_back": this.tone({ type: "triangle", f0: 700, f1: 380, dur: 0.14, gain: 0.06 }); break;
      case "card": { const t = this.ctx.currentTime; [0, 7, 12, 16].forEach((s, i) => this.tone({ type: "sine", f0: midi(76 + s), dur: 0.6, gain: 0.05, t: t + i * 0.04, rev: 0.5 })); break; }
      case "wave": { const t = this.ctx.currentTime; this.noise({ type: "highpass", f0: 400, f1: 6000, dur: 0.9, gain: 0.07, attack: 0.5 }); this.tone({ type: "sawtooth", f0: 110, f1: 220, dur: 0.8, gain: 0.07, lp: 1200, attack: 0.4 }); this.tone({ type: "sine", f0: 70, f1: 40, dur: 0.6, gain: 0.3, t: t + 0.85 }); break; }
      case "clear": { const t = this.ctx.currentTime; [0, 4, 7, 11, 12].forEach((s, i) => this.tone({ type: "triangle", f0: midi(69 + s), dur: 0.5, gain: 0.07, t: t + i * 0.09, rev: 0.4 })); break; }
      case "boss": this.tone({ type: "sawtooth", f0: 55, f1: 41, dur: 2.6, gain: 0.2, lp: 400, attack: 0.6, rev: 0.4 }); this.noise({ type: "lowpass", f0: 600, f1: 60, dur: 2.2, gain: 0.16, attack: 0.8 }); break;
      case "bossphase": this.noise({ f0: 6000, f1: 200, dur: 1.2, gain: 0.25, rev: 0.4 }); this.tone({ type: "sawtooth", f0: 800, f1: 50, dur: 1.0, gain: 0.12, lp: 2000 }); break;
      case "bossdie": this.noise({ type: "lowpass", f0: 4000, f1: 30, dur: 3, gain: 0.35, rev: 0.6 }); this.tone({ type: "sine", f0: 90, f1: 20, dur: 2.6, gain: 0.5 }); { const t = this.ctx.currentTime; [0, 4, 7, 12, 16].forEach((s, i) => this.tone({ type: "triangle", f0: midi(60 + s), dur: 1.2, gain: 0.07, t: t + 1.2 + i * 0.12, rev: 0.6 })); } break;
      case "laser": this.tone({ type: "sawtooth", f0: 90, f1: 90, dur: a.dur || 0.5, gain: 0.07, lp: 1500, lp1: 400 }); this.noise({ f0: 3000, dur: a.dur || 0.5, gain: 0.05 }); break;
      case "charge": this.tone({ type: "sine", f0: 200, f1: 1800, dur: a.dur || 1.0, gain: 0.04, rev: 0.2 }); break;
      case "chain": if (!this.voiceOk("chain", 0.05)) return; this.noise({ type: "highpass", f0: 3000, dur: 0.18, gain: 0.07 }); this.tone({ type: "sawtooth", f0: 1800, f1: 300, dur: 0.14, gain: 0.04 }); break;
      case "blink": this.tone({ type: "sine", f0: 250, f1: 2400, dur: 0.18, gain: 0.07 }); this.noise({ type: "highpass", f0: 2000, dur: 0.15, gain: 0.05 }); break;
      case "dash": this.noise({ type: "bandpass", f0: 400, f1: 4000, dur: 0.22, gain: 0.1 }); break;
      case "shield": this.tone({ type: "sine", f0: 1320, dur: 0.6, gain: 0.07, rev: 0.4 }); this.tone({ type: "sine", f0: 1980, dur: 0.5, gain: 0.04, rev: 0.4 }); break;
      case "shieldbreak": this.noise({ f0: 5000, f1: 500, dur: 0.4, gain: 0.15, rev: 0.4 }); this.tone({ type: "sine", f0: 1320, f1: 330, dur: 0.4, gain: 0.08 }); break;
      case "block": if (!this.voiceOk("block", 0.04)) return; this.tone({ type: "square", f0: 2200, f1: 1800, dur: 0.04, gain: 0.025 }); break;
      case "reveal": this.tone({ type: "sawtooth", f0: 140, f1: 500, dur: 0.25, gain: 0.08, lp: 1200 }); break;
      case "snipe": this.noise({ f0: 5000, f1: 800, dur: 0.12, gain: 0.12 }); this.tone({ type: "square", f0: 1400, f1: 200, dur: 0.1, gain: 0.05 }); break;
      case "explode": if (!this.voiceOk("explode", 0.05)) return; this.noise({ type: "lowpass", f0: 2400, f1: 100, dur: 0.5, gain: 0.18, rev: 0.2 }); this.tone({ type: "sine", f0: 100, f1: 30, dur: 0.5, gain: 0.2 }); break;
      case "implode": this.tone({ type: "sawtooth", f0: 40, f1: 240, dur: 0.7, gain: 0.1, lp: 600 }); break;
      case "slow": this.tone({ type: "sine", f0: 900, f1: 120, dur: 0.9, gain: 0.08, rev: 0.4 }); break;
      case "lifegain": { const t = this.ctx.currentTime; [0, 7, 12, 19].forEach((s, i) => this.tone({ type: "sine", f0: midi(72 + s), dur: 0.7, gain: 0.07, t: t + i * 0.08, rev: 0.5 })); break; }
      case "ach": { const t = this.ctx.currentTime; [0, 5, 9, 12].forEach((s, i) => this.tone({ type: "triangle", f0: midi(74 + s), dur: 0.35, gain: 0.06, t: t + i * 0.07, rev: 0.4 })); break; }
      default: break;
    }
  }

  // ------------------------------------------------------------------ music
  /** mode: menu | play | boss | over | off ; intensity 0..1 ; root: 0..11 semitone shift per wave band */
  setMusic(mode, intensity, root) {
    this.intensity = Math.max(0, Math.min(1, intensity));
    if (root != null) this.rootShift = root;
    if (mode !== this.mode && mode !== this.nextMode) this.nextMode = mode;
  }
  startScheduler() {
    if (this.timer) return;
    this.nextT = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.tick(), 30);
  }
  tick() {
    if (!this.ready || this.ctx.state !== "running") { if (this.ready) this.nextT = Math.max(this.nextT, this.ctx.currentTime + 0.05); return; }
    const c = this.ctx;
    // smooth intensity
    this.cur.i += (this.intensity - this.cur.i) * 0.04;
    while (this.nextT < c.currentTime + 0.14) { this.scheduleStep(this.nextT); this.nextT += this.stepDur; this.step++; }
  }
  targets(mode, i) {
    // layer target gains per mode / intensity
    const t = { kick: 0, hat: 0, snare: 0, bass: 0, pad: 0, arp: 0, lead: 0, fx: 0 };
    if (mode === "menu") { t.pad = 0.55; t.arp = 0.28; t.bass = 0.35; t.kick = 0.22; t.hat = 0.16; t.lead = 0.0; }
    else if (mode === "play") { t.pad = 0.4; t.bass = 0.5; t.kick = i > 0.05 ? 0.75 : 0; t.hat = i > 0.22 ? 0.4 : 0; t.snare = i > 0.4 ? 0.55 : 0; t.arp = i > 0.3 ? 0.4 : 0; t.lead = i > 0.62 ? 0.45 : 0; t.fx = i > 0.8 ? 0.4 : 0; }
    else if (mode === "boss") { t.pad = 0.35; t.bass = 0.7; t.kick = 0.9; t.hat = 0.55; t.snare = 0.7; t.arp = 0.5; t.lead = 0.4 + 0.2 * i; t.fx = 0.5; }
    else if (mode === "over") { t.pad = 0.6; t.lead = 0.2; }
    return t;
  }
  scheduleStep(t) {
    const c = this.ctx, s = this.step % 16, bar = Math.floor(this.step / 16);
    // mode change only on a bar line (beat-synced)
    if (s === 0 && this.nextMode) { this.mode = this.nextMode; this.nextMode = null; this.stepDur = 60 / (this.mode === "menu" ? 96 : this.mode === "boss" ? 142 : this.mode === "over" ? 70 : 126 + Math.round(this.cur.i * 8)) / 4; this.bossRiser = this.mode === "boss"; }
    const mode = this.mode; if (mode === "off") { for (const k in this.layers) this.layers[k].gain.setTargetAtTime(0, t, 0.3); return; }
    const tg = this.targets(mode, this.cur.i);
    for (const k in this.layers) this.layers[k].gain.setTargetAtTime(tg[k], t, 0.25);
    const prog = PROGS[mode === "play" ? (Math.floor(bar / 8) % 2 ? "play2" : "play") : mode] || PROGS.play;
    const [off, ch] = prog[bar % 4], root = this.rootBase + (this.rootShift || 0) + off;
    const L = this.layers, i = this.cur.i, sd = this.stepDur;
    // ---- drums
    if (mode !== "over") {
      const fourFloor = mode !== "menu";
      if ((fourFloor && s % 4 === 0) || (!fourFloor && (s === 0 || s === 8)) || (mode === "boss" && (s === 10 || s === 14))) this.kick(t, L.kick, mode === "boss" ? 1.1 : 1);
      if (s % 4 === 2) this.hat(t, L.hat, 0.5, 0.05); else if (i > 0.5 || mode === "boss") { if (s % 2 === 1) this.hat(t, L.hat, 0.25, 0.03); }
      if (s === 4 || s === 12) this.snare(t, L.snare);
    }
    // ---- bass (offbeat pulse + octave jumps)
    if (mode !== "over") {
      const pat = mode === "boss" ? [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0] : [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0];
      if (pat[s]) { const n = root + (s % 8 === 6 ? 12 : 0) + (s === 11 ? 7 : 0); this.bassNote(t, L.bass, midi(n - 12), sd * (mode === "boss" ? 1.6 : 2.6), mode === "boss"); }
    }
    // ---- pad chord on the bar line
    if (s === 0) { const pd = sd * 16 * 1.02; ch.forEach((iv, k) => { this.padNote(t, L.pad, midi(root + 12 + iv + (k === 2 ? 0 : 0)), pd, k); }); if (mode === "over" || mode === "menu") this.padNote(t, L.pad, midi(root + 24), pd, 3); }
    // ---- arp
    if (mode !== "over" && (mode === "menu" || i > 0.3 || mode === "boss")) {
      const seq = [0, 1, 2, 1, 2, 1, 0, 2, 1, 0, 1, 2, 1, 2, 0, 1][s], pat = (bar % 4 === 3) ? 12 : 0;
      if (s % 2 === 0 || mode === "boss" || i > 0.6) this.arpNote(t, L.arp, midi(root + 24 + ch[seq] + (s >= 8 ? 12 : 0) + pat * 0), sd * 1.5);
    }
    // ---- lead motif (every 2nd bar, pentatonic-ish on the minor scale)
    if ((mode === "play" || mode === "boss" || mode === "over") && bar % 2 === 1) {
      const mot = [[0, 0], [4, 3], [6, 5], [8, 7], [11, 5], [12, 3]].find((m) => m[0] === s);
      if (mot) this.leadNote(t, L.lead, midi(root + 36 + [0, 3, 5, 7, 10, 12, 15, 17][mot[1] % 8]), sd * (mode === "over" ? 7 : 3));
    }
    if (this.bossRiser && s === 0) { this.bossRiser = false; this.noiseRise(t, L.fx, sd * 16); }
    if (s === 12 && bar % 4 === 3 && i > 0.7) this.noiseRise(t, L.fx, sd * 4);
  }
  // instruments (all routed through a layer gain node)
  kick(t, d, v) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = "sine"; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); g.gain.setValueAtTime(0.9 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28); o.connect(g); g.connect(d); o.start(t); o.stop(t + 0.3); }
  hat(t, d, v, dur) { const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noiseBuf; f.type = "highpass"; f.frequency.value = 7500; g.gain.setValueAtTime(0.28 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.02); s.connect(f); f.connect(g); g.connect(d); s.start(t, Math.random()); s.stop(t + dur + 0.05); }
  snare(t, d) { const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noiseBuf; f.type = "bandpass"; f.frequency.value = 1900; f.Q.value = 0.7; g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2); s.connect(f); f.connect(g); g.connect(d); s.start(t, Math.random()); s.stop(t + 0.25); const o = c.createOscillator(), g2 = c.createGain(); o.type = "triangle"; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.1); g2.gain.setValueAtTime(0.35, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.12); o.connect(g2); g2.connect(d); o.start(t); o.stop(t + 0.15); }
  bassNote(t, d, f, dur, grit) { const c = this.ctx, o = c.createOscillator(), fl = c.createBiquadFilter(), g = c.createGain(); o.type = grit ? "sawtooth" : "sawtooth"; o.frequency.value = f; fl.type = "lowpass"; fl.Q.value = grit ? 7 : 4; fl.frequency.setValueAtTime(grit ? 1400 : 900, t); fl.frequency.exponentialRampToValueAtTime(140, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.4, t + 0.006); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(fl); fl.connect(g); g.connect(d); o.start(t); o.stop(t + dur + 0.05); const sub = c.createOscillator(), sg = c.createGain(); sub.type = "sine"; sub.frequency.value = f; sg.gain.setValueAtTime(0.0001, t); sg.gain.linearRampToValueAtTime(0.3, t + 0.01); sg.gain.exponentialRampToValueAtTime(0.001, t + dur); sub.connect(sg); sg.connect(d); sub.start(t); sub.stop(t + dur + 0.05); }
  padNote(t, d, f, dur, k) { const c = this.ctx, g = c.createGain(), fl = c.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.setValueAtTime(500, t); fl.frequency.linearRampToValueAtTime(1800 + this.cur.i * 1500, t + dur * 0.5); fl.frequency.linearRampToValueAtTime(600, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.1, t + dur * 0.3); g.gain.linearRampToValueAtTime(0.0001, t + dur); fl.connect(g); g.connect(d); const rv = c.createGain(); rv.gain.value = 0.5; g.connect(rv); rv.connect(this.revIn); for (const dt of [-9, 8]) { const o = c.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = dt + k; o.connect(fl); o.start(t); o.stop(t + dur + 0.1); } }
  arpNote(t, d, f, dur) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter(); o.type = "square"; o.frequency.value = f; fl.type = "lowpass"; fl.frequency.setValueAtTime(3600, t); fl.frequency.exponentialRampToValueAtTime(600, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.1, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(fl); fl.connect(g); g.connect(d); const rv = c.createGain(); rv.gain.value = 0.25; g.connect(rv); rv.connect(this.revIn); o.start(t); o.stop(t + dur + 0.05); }
  leadNote(t, d, f, dur) { const c = this.ctx, o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter(); o.type = "sawtooth"; o2.type = "square"; o.frequency.value = f; o2.frequency.value = f * 1.005; fl.type = "lowpass"; fl.frequency.value = 3400; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.13, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(fl); o2.connect(fl); fl.connect(g); g.connect(d); const rv = c.createGain(); rv.gain.value = 0.5; g.connect(rv); rv.connect(this.revIn); o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05); }
  noiseRise(t, d, dur) { const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noiseBuf; f.type = "bandpass"; f.Q.value = 1.2; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(7000, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.35, t + dur * 0.95); g.gain.linearRampToValueAtTime(0.0001, t + dur); s.connect(f); f.connect(g); g.connect(d); s.start(t, Math.random()); s.stop(t + dur + 0.05); }
}
