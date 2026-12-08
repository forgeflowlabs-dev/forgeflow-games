// WebAudio SFX pool + music with crossfade. Files: assets/audio/sfx/*.ogg, music/*.ogg.
// Audio unlocks on first user gesture (browser autoplay policy).

export const SYNTH_SFX = ['splash', 'land', 'lowHp', 'thud', 'boss'];   // procedural (AudioEngine.synth) — no file needed
export const SFX = ['dig0', 'dig1', 'dig2', 'chop', 'place', 'doorOpen', 'doorClose', 'hurt', 'hit',
  'slimeHit', 'death', 'pickup', 'coins', 'craft', 'swing', 'jump', 'uiClick', 'uiOpen', 'uiClose', 'powerup', 'boom'];
// music tracks are full songs (own Suno catalog) — loaded LAZILY per track, never all at once
const MUSIC = ['title', 'day', 'night', 'underground', 'corruption', 'boss', 'hell', 'victory'];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();
    this.musicGain = null;
    this.sfxGain = null;
    this.currentMusic = null;      // {name, source, gain}
    this.enabled = true;
    this.musicVolume = 0.35;
    this.sfxVolume = 0.7;
    this.lastPlay = new Map();     // throttle repeated sfx
    // Browsers (iOS Safari especially) only let an AudioContext start/resume INSIDE a user gesture, and may re-suspend it
    // after a tab switch or phone call — so keep resuming on gestures until it is actually running.
    const unlock = () => {
      this.init();
      if (this.ctx && this.ctx.state !== 'running') this.ctx.resume?.().catch(() => {});
    };
    for (const ev of ['pointerdown', 'touchend', 'keydown', 'click']) window.addEventListener(ev, unlock, { passive: true });
    // never play into the void while the tab/app is hidden (phones keep the audio thread alive otherwise)
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend?.().catch(() => {});
      else if (this.enabled) this.ctx.resume?.().catch(() => {});
    });
  }

  async init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicVolume;
    this.musicGain.connect(this.ctx.destination);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.sfxVolume;
    this.sfxGain.connect(this.ctx.destination);
    // SFX are tiny — load them all now. Music streams in on demand (see music()).
    await Promise.all(SFX.map(n => this.load(`assets/audio/sfx/${n}.ogg`, `sfx:${n}`)));
  }

  async load(path, key) {
    if (this.buffers.has(key)) return this.buffers.get(key);
    try {
      const res = await fetch(path);
      if (!res.ok) return null;
      const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
      this.buffers.set(key, buf);
      return buf;
    } catch { return null; /* missing audio is non-fatal */ }
  }

  play(name, { volume = 1, rate = 1, throttleMs = 60 } = {}) {
    if (!this.ctx || !this.enabled) return;
    const now = performance.now();
    if (now - (this.lastPlay.get(name) ?? 0) < throttleMs) return;
    this.lastPlay.set(name, now);
    const buf = this.buffers.get(`sfx:${name}`);
    if (!buf) { this.synth(name, volume, rate); return; }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g); g.connect(this.sfxGain);
    src.start();
  }

  // Tiny procedural effects for events that have no recorded sample (no extra asset files needed).
  synth(name, volume = 1, rate = 1) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime;
    const out = c.createGain(); out.connect(this.sfxGain);
    const noise = (dur, hp, lp) => {
      const n = Math.max(1, Math.floor(c.sampleRate * dur)), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = c.createBufferSource(); src.buffer = b;
      const f1 = c.createBiquadFilter(); f1.type = 'highpass'; f1.frequency.value = hp;
      const f2 = c.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = lp;
      src.connect(f1); f1.connect(f2); f2.connect(out); src.start(t);
    };
    const tone = (f0, f1, dur, type = 'sine') => {
      const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      o.connect(out); o.start(t); o.stop(t + dur + 0.02);
    };
    out.gain.setValueAtTime(volume * 0.5, t);
    if (name === 'splash') { noise(0.35, 500, 5000); out.gain.exponentialRampToValueAtTime(0.001, t + 0.38); }
    else if (name === 'land') { tone(120 * rate, 45, 0.12, 'triangle'); noise(0.08, 100, 900); out.gain.exponentialRampToValueAtTime(0.001, t + 0.14); }
    else if (name === 'lowHp') { tone(70, 55, 0.16, 'sine'); out.gain.exponentialRampToValueAtTime(0.001, t + 0.2); }
    else if (name === 'thud') { tone(90, 40, 0.2, 'sine'); out.gain.exponentialRampToValueAtTime(0.001, t + 0.22); }
    else if (name === 'boss') { tone(55, 30, 1.2, 'sawtooth'); out.gain.exponentialRampToValueAtTime(0.001, t + 1.3); }
    else { out.disconnect(); }
  }

  stopMusic(fade = 1) {
    this.pendingMusic = null;
    const old = this.currentMusic; if (!old) return;
    old.gain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + fade);
    setTimeout(() => { try { old.source.stop(); } catch (_) { /* already stopped */ } }, fade * 1000 + 100);
    this.currentMusic = null;
  }

  async music(name) {
    if (!this.ctx || !this.enabled) return;
    if (this.currentMusic?.name === name || this.pendingMusic === name) return;
    this.pendingMusic = name;
    const buf = await this.load(`assets/audio/music/${name}.ogg`, `music:${name}`);
    if (this.pendingMusic !== name) return;      // superseded while loading
    this.pendingMusic = null;
    // fade out old
    if (this.currentMusic) {
      const old = this.currentMusic;
      old.gain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 1.5);
      setTimeout(() => { try { old.source.stop(); } catch {} }, 1700);
      this.currentMusic = null;
    }
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = name !== 'victory';
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime(1, this.ctx.currentTime + 1.5);
    src.connect(g); g.connect(this.musicGain);
    src.start();
    this.currentMusic = { name, source: src, gain: g };
  }
}
