/**
 * Dungeon Forge — runtime/3d/audio.js
 * Music (OGG loops per mode/theme) + SFX. File-based where the pack has a
 * good sound; procedural WebAudio blips fill the gaps. Everything lazy —
 * nothing plays until the first user gesture.
 */

const REL = new URL("../../", import.meta.url).href;
const V = new URL(import.meta.url).search;
const D = await import("../sim/dungeon.js" + V);   // cell types → footstep surface

const MUSIC = {
  menu: "music_menu.ogg",
  build: "music_build.ogg",
  fantasy: "music_fantasy.ogg",
  scifi: "music_scifi.ogg",
  victory: "music_victory.ogg",
  gameover: "music_gameover.ogg",
};

const FILES = {
  door_open: "sfx_door_open.ogg",
  door_close: "sfx_door_close.ogg",
  chest: "sfx_creak.ogg",
  swing: "sfx_knife.ogg",
  step1: "sfx_step1.ogg",
  step2: "sfx_step2.ogg",
  ui: "sfx_ui_click.ogg",
  confirm: "sfx_ui_confirm.ogg",
  error: "sfx_ui_error.ogg",
  hit: "sfx_punch.ogg",
  hurt: "sfx_hit_soft.ogg",
  place: "sfx_ui_click.ogg",
  cloth: "sfx_cloth.ogg",
};

export class GameAudio {
  constructor(game) {
    this.g = game;
    this.enabled = true;
    this.musicOn = true;
    this.cur = null;
    this.curName = null;
    this.buffers = new Map();
    this.ctx = null;
    this._stepFlip = false;
    document.addEventListener("pointerdown", () => this._ensureCtx(), { once: true });
    document.addEventListener("keydown", () => this._ensureCtx(), { once: true });
  }

  _ensureCtx() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5 * (this._sfxVol != null ? this._sfxVol : 1);
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
    if (this._wantMusic) { const w = this._wantMusic; this._wantMusic = null; this.music(w); }
  }

  /** Settings hook: 0..1 for each channel. */
  setVolumes(music, sfx) {
    this._musicVol = music; this._sfxVol = sfx;
    if (this.master) this.master.gain.value = 0.5 * sfx;
    if (this.cur && this.cur.el) this.cur.el.volume = (this.cur.base || 0.3) * music;
  }

  music(name) {
    if (!MUSIC[name]) return;
    if (this.curName === name) return;
    if (!this.ctx) { this._wantMusic = name; return; }
    this.curName = name;
    if (this.cur) { try { const c = this.cur; c.el.pause(); } catch (e) {} this.cur = null; }
    if (!this.musicOn) return;
    const el = new Audio(REL + "assets/audio/" + MUSIC[name]);
    el.loop = name !== "victory" && name !== "gameover";
    const base = name === "build" || name === "menu" ? 0.32 : 0.28;
    el.volume = base * (this._musicVol != null ? this._musicVol : 1);
    el.play().catch(() => {});
    this.cur = { el, base };
  }

  toggleMusic() {
    this.musicOn = !this.musicOn;
    if (!this.musicOn && this.cur) { this.cur.el.pause(); this.cur = null; const n = this.curName; this.curName = null; this._wantMusic = n; }
    else if (this.musicOn) { const n = this.curName || this._wantMusic; this.curName = null; if (n) this.music(n); }
    return this.musicOn;
  }

  async _buffer(file) {
    if (this.buffers.has(file)) return this.buffers.get(file);
    const p = fetch(REL + "assets/audio/" + file)
      .then((r) => r.arrayBuffer())
      .then((ab) => this.ctx.decodeAudioData(ab))
      .catch(() => null);
    this.buffers.set(file, p);
    return p;
  }

  async _playFile(file, vol = 0.7, rate = 1) {
    if (!this.ctx || !this.enabled) return;
    const buf = await this._buffer(file);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(g); g.connect(this.master);
    src.start();
  }

  _blip(freq, dur = 0.12, type = "square", vol = 0.2, slide = 0) {
    if (!this.ctx || !this.enabled) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), this.ctx.currentTime + dur);
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + dur);
    o.connect(g); g.connect(this.master);
    o.start(); o.stop(this.ctx.currentTime + dur + 0.02);
  }

  // ── procedural synth layers (1.16.0) ───────────────────────────────────────
  // Everything below is generated with WebAudio at play time (no new audio files,
  // nothing to license). A combat sound is a stack of 2-4 short layers: a noise
  // body (swoosh / thud / crackle), a pitched tone (impact weight / chime) and,
  // where it helps, one of the existing Kenney CC0 one-shots for realism.
  // Voices are capped so a crowd fight can't blow out the mix or the CPU.

  _noiseBuf() {
    if (this._nb) return this._nb;
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * 1.2);
    const b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; lp += (w - lp) * 0.45; d[i] = lp * 1.6; }   // slightly dark noise
    return (this._nb = b);
  }

  _voiceOk(prio = 1) {
    this._voices = this._voices || 0;
    return this._voices < (prio > 1 ? 40 : 26);
  }
  _voice(node, stopAt) {
    this._voices = (this._voices || 0) + 1;
    node.onended = () => { this._voices--; };
    node.stop(stopAt);
  }

  /** Filtered noise burst. f0→f1 sweeps the filter; `at` = seconds from now. */
  _noise(dur, type, f0, f1, q, vol, at = 0, attack = 0.005) {
    if (!this.ctx || !this.enabled || !this._voiceOk()) return;
    const ctx = this.ctx, t0 = ctx.currentTime + at;
    const src = ctx.createBufferSource(); src.buffer = this._noiseBuf(); src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0, Math.random() * 0.8); this._voice(src, t0 + dur + 0.03);
  }

  /** Pitched tone with optional slide + delay. */
  _tone(freq, dur, type, vol, slideTo = 0, at = 0, attack = 0.004) {
    if (!this.ctx || !this.enabled || !this._voiceOk()) return;
    const ctx = this.ctx, t0 = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(25, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); this._voice(o, t0 + dur + 0.03);
  }

  /** Briefly dip the music under a big hit so it lands (restores itself). */
  _duck(amount = 0.35, ms = 180) {
    const c = this.cur; if (!c || !c.el) return;
    const base = (c.base || 0.3) * (this._musicVol != null ? this._musicVol : 1);
    c.el.volume = base * (1 - amount);
    clearTimeout(this._duckT);
    this._duckT = setTimeout(() => { try { if (this.cur === c) c.el.volume = base; } catch (e) {} }, ms);
  }

  _gate(name, ms) {                                   // drop a repeat of the same cue inside `ms`
    const t = performance.now(); this._last = this._last || {};
    if (t - (this._last[name] || -1e9) < ms) return false;
    this._last[name] = t; return true;
  }

  /** Footstep by what is underfoot: stone (fantasy), metal deck (sci-fi), water, lava. */
  step() {
    if (!this.ctx || !this.enabled) return;
    if (!this._gate("step", 90)) return;
    this._stepFlip = !this._stepFlip;
    let surf = "stone";
    try {
      const esc = this.g.escape, me = esc && esc.run && esc.me && esc.me();
      if (me) {
        const ct = D.cellType(esc.d, me.f, Math.floor(me.x / 4), Math.floor(me.z / 4));
        surf = ct === D.CT.WATER ? "water" : ct === D.CT.LAVA ? "lava" : esc.d.theme === "scifi" ? "metal" : "stone";
      }
    } catch (e) {}
    const k = this._stepFlip ? 1 : 0.9;
    if (surf === "water") { this._noise(0.22, "bandpass", 700, 1800, 0.9, 0.2 * k); this._noise(0.12, "highpass", 2500, 4200, 0.7, 0.07, 0.04); return; }
    if (surf === "lava") { this._noise(0.2, "bandpass", 500, 1400, 0.8, 0.12 * k); this._noise(0.3, "highpass", 3000, 6000, 0.6, 0.06); return; }
    if (surf === "metal") {
      this._playFile(this._stepFlip ? FILES.step1 : FILES.step2, 0.2, 1.25);
      this._tone(this._stepFlip ? 1480 : 1320, 0.09, "square", 0.025, 0, 0.0);
      this._noise(0.07, "highpass", 3200, 5000, 0.8, 0.05);
      return;
    }
    this._playFile(this._stepFlip ? FILES.step1 : FILES.step2, 0.3 * k, this._stepFlip ? 1 : 0.92);
    this._noise(0.06, "lowpass", 380, 160, 0.7, 0.1 * k);          // dull stone thud under the sample
  }

  sfx(name) {
    this._ensureCtx();
    switch (name) {
      case "door_open": return this._playFile(FILES.door_open, 0.8);
      case "door_close": return this._playFile(FILES.door_close, 0.8);
      case "chest": this._playFile(FILES.chest, 0.8); return this._tone(1568, 0.5, "triangle", 0.05, 1760, 0.25);
      // ── melee ──
      case "swing": {            // whoosh: rising band-passed noise + faint blade ring
        if (!this._gate("swing", 60)) return;
        this._noise(0.17, "bandpass", 420, 2400, 1.1, 0.34, 0, 0.03);
        this._noise(0.1, "highpass", 3000, 6500, 0.7, 0.07, 0.04);
        this._tone(520, 0.1, "sine", 0.05, 250);
        return this._playFile(FILES.swing, 0.45, 1.25);
      }
      case "swing_heavy": {      // finisher / two-hander: lower, longer, with weight
        if (!this._gate("swing", 60)) return;
        this._noise(0.28, "bandpass", 220, 1500, 0.9, 0.42, 0, 0.06);
        this._noise(0.16, "lowpass", 900, 200, 0.7, 0.14, 0.05);
        this._tone(180, 0.2, "sine", 0.08, 70);
        return this._playFile(FILES.swing, 0.55, 0.85);
      }
      case "hit": {              // flesh/armour impact: thump + crack + file punch
        if (!this._gate("hit", 30)) return;
        this._tone(150, 0.12, "sine", 0.34, 52);
        this._noise(0.09, "lowpass", 2400, 500, 0.8, 0.28);
        this._noise(0.04, "highpass", 2800, 4000, 0.7, 0.12);
        return this._playFile(FILES.hit, 0.55, 1.05);
      }
      case "hit_heavy": {
        if (!this._gate("hit", 30)) return;
        this._tone(105, 0.24, "sine", 0.5, 38);
        this._noise(0.14, "lowpass", 2000, 260, 0.8, 0.4);
        this._noise(0.06, "highpass", 2200, 3600, 0.7, 0.16);
        this._tone(70, 0.3, "triangle", 0.2, 40, 0.01);
        this._duck(0.3, 140);
        return this._playFile(FILES.hit, 0.9, 0.75);
      }
      case "clang": {            // blocked / armoured: metal ring
        this._tone(1180, 0.35, "square", 0.07, 1130); this._tone(1750, 0.28, "square", 0.045, 1700, 0.005);
        this._noise(0.06, "highpass", 3500, 6000, 0.8, 0.16);
        return this._playFile(FILES.hit, 0.5, 1.4);
      }
      case "hurt": {
        this._playFile(FILES.hurt, 0.9); this._tone(120, 0.16, "sine", 0.3, 55);
        return this._noise(0.12, "lowpass", 1500, 300, 0.8, 0.22);
      }
      case "bash": {             // shield bash: boom + clang
        this._tone(95, 0.22, "sine", 0.5, 45); this._noise(0.1, "lowpass", 1800, 300, 0.8, 0.3);
        this._tone(900, 0.25, "square", 0.05, 860, 0.01); this._duck(0.25, 140);
        return this._playFile(FILES.hit, 0.8, 0.8);
      }
      case "crush": {            // overhead smash: sub boom + stone rumble + debris
        this._tone(70, 0.5, "sine", 0.7, 28); this._noise(0.5, "lowpass", 900, 120, 0.7, 0.45);
        this._noise(0.25, "highpass", 1800, 3500, 0.6, 0.15, 0.04); this._tone(45, 0.6, "triangle", 0.3, 28);
        this._duck(0.45, 320);
        return this._playFile(FILES.hit, 1.0, 0.55);
      }
      case "eattack": {          // enemy strike: lower, rawer whoosh
        if (!this._gate("eattack", 120)) return;
        this._noise(0.2, "bandpass", 300, 1300, 0.9, 0.2, 0, 0.04); this._tone(140, 0.14, "sawtooth", 0.07, 80);
        return this._playFile(FILES.swing, 0.35, 0.7);
      }
      case "ewind": {            // enemy tell: a short rising growl you can react to
        if (!this._gate("ewind", 200)) return;
        this._tone(110, 0.28, "sawtooth", 0.07, 190); return this._noise(0.28, "bandpass", 300, 900, 1.2, 0.07, 0, 0.12);
      }
      case "ewind_boss": {
        this._tone(60, 0.55, "sawtooth", 0.16, 130); this._tone(90, 0.55, "square", 0.06, 200);
        return this._noise(0.55, "bandpass", 180, 1100, 1.4, 0.14, 0, 0.3);
      }
      // ── spells ──
      case "fire": {             // cast: whoosh + ember crackle
        this._noise(0.32, "bandpass", 300, 1800, 0.9, 0.3, 0, 0.05);
        this._tone(210, 0.3, "sawtooth", 0.1, 90); this._tone(95, 0.34, "sine", 0.18, 50);
        for (let i = 0; i < 3; i++) this._noise(0.03, "highpass", 3000, 5000, 0.8, 0.07, 0.05 + i * 0.06);
        return;
      }
      case "frost": {            // glassy shimmer + icy whoosh
        this._noise(0.3, "highpass", 2000, 7000, 0.8, 0.16, 0, 0.05);
        this._tone(1350, 0.2, "triangle", 0.12, 920); this._tone(1980, 0.25, "sine", 0.07, 2400, 0.04);
        return this._tone(880, 0.3, "sine", 0.07, 1320, 0.03);
      }
      case "bolt": {             // arcane: zap + hum
        this._tone(720, 0.16, "sawtooth", 0.1, 380); this._tone(1440, 0.12, "sine", 0.06, 720);
        return this._noise(0.14, "bandpass", 1200, 3200, 1.4, 0.12);
      }
      case "impact_fire": {
        this._tone(90, 0.3, "sine", 0.3, 40); this._noise(0.4, "lowpass", 2200, 260, 0.7, 0.3);
        for (let i = 0; i < 4; i++) this._noise(0.025, "highpass", 3200, 5200, 0.8, 0.06, 0.06 + i * 0.05);
        return this._duck(0.2, 120);
      }
      case "impact_frost": {
        this._noise(0.12, "highpass", 3500, 8000, 0.7, 0.2); this._tone(2200, 0.18, "triangle", 0.07, 1500);
        return this._tone(1600, 0.25, "sine", 0.05, 1100, 0.03);
      }
      case "impact_arcane": {
        this._tone(480, 0.2, "sawtooth", 0.1, 160); this._noise(0.14, "bandpass", 1500, 700, 1.3, 0.16);
        return this._tone(110, 0.16, "sine", 0.2, 55);
      }
      case "impact_knife": return this._noise(0.12, "bandpass", 900, 500, 1.0, 0.14) || this._tone(300, 0.1, "square", 0.05, 160);
      case "explosion": {
        this._tone(60, 0.7, "sine", 0.6, 25); this._noise(0.7, "lowpass", 2600, 150, 0.7, 0.55);
        this._noise(0.35, "highpass", 1500, 4000, 0.6, 0.2, 0.03); this._duck(0.5, 450);
        return this._playFile(FILES.hit, 1.0, 0.5);
      }
      case "javelin": this._noise(0.15, "bandpass", 700, 3200, 1.2, 0.3); this._tone(900, 0.12, "sine", 0.08, 400); return this._playFile(FILES.swing, 0.7, 1.5);
      case "rumble": this._tone(48, 0.7, "sawtooth", 0.24, 34); this._tone(85, 0.5, "triangle", 0.18, 50); return this._noise(0.7, "lowpass", 400, 90, 0.8, 0.28, 0, 0.1);
      // ── life & death ──
      case "jump": this._noise(0.12, "bandpass", 400, 1100, 0.9, 0.09); return this._tone(300, 0.14, "sine", 0.1, 520);
      case "land": this._tone(110, 0.1, "sine", 0.2, 60); return this._noise(0.08, "lowpass", 800, 200, 0.7, 0.12);
      case "die": this._tone(220, 0.8, "sawtooth", 0.2, 50); this._noise(0.6, "lowpass", 1800, 120, 0.8, 0.25); return this._tone(80, 0.9, "sine", 0.3, 30);
      case "edie": {
        if (!this._gate("edie", 50)) return;
        this._tone(260, 0.4, "sawtooth", 0.1, 70); this._noise(0.45, "lowpass", 1800, 180, 0.8, 0.28);
        this._noise(0.3, "highpass", 2500, 900, 0.6, 0.07, 0.08); return this._tone(90, 0.35, "sine", 0.25, 40);
      }
      case "pickup": {           // generic sparkle (potion / loot / key)
        this._tone(1318, 0.12, "triangle", 0.12); this._tone(1760, 0.16, "triangle", 0.12, 0, 0.07); return this._tone(2637, 0.24, "sine", 0.06, 0, 0.13);
      }
      case "coin": this._tone(1568, 0.08, "square", 0.06); return this._tone(2093, 0.18, "square", 0.06, 0, 0.06);
      case "levelup": {
        const n = [523, 659, 784, 1047, 1319];
        n.forEach((f, i) => { this._tone(f, 0.34, "triangle", 0.16, 0, i * 0.07); this._tone(f * 2, 0.3, "sine", 0.04, 0, i * 0.07 + 0.02); });
        this._noise(0.9, "highpass", 3000, 9000, 0.6, 0.08, 0.1, 0.3); return this._duck(0.3, 600);
      }
      case "key": this._tone(880, 0.09, "triangle", 0.2); return this._tone(1320, 0.14, "triangle", 0.2, 0, 0.09);
      case "unlock": this._playFile(FILES.confirm, 0.7); return this._tone(660, 0.16, "triangle", 0.16, 880);
      case "lock": return this._tone(440, 0.14, "triangle", 0.16, 330);
      case "denied": case "error": return this._playFile(FILES.error, 0.6);
      case "place": return this._playFile(FILES.place, 0.4, 1.3);
      case "erase": this._noise(0.14, "bandpass", 600, 300, 0.8, 0.22); return this._tone(240, 0.1, "square", 0.1, 160);
      case "potion": this._noise(0.2, "bandpass", 500, 1600, 1.0, 0.1); return this._tone(520, 0.25, "sine", 0.2, 780);
      case "aggro": return this._tone(180, 0.3, "sawtooth", 0.1, 240);
      case "stairs": return this._playFile(FILES.cloth, 0.7);
      case "win": this._tone(523, 0.18, "triangle", 0.22); this._tone(659, 0.18, "triangle", 0.22, 0, 0.14); return this._tone(784, 0.4, "triangle", 0.24, 0, 0.3);
      case "ui": return this._playFile(FILES.ui, 0.4);
      case "confirm": return this._playFile(FILES.confirm, 0.6);
      case "step": return this.step();
      default: return this._blip(500, 0.08, "square", 0.1);
    }
  }
}
