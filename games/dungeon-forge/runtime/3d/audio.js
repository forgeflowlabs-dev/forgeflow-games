/**
 * Dungeon Forge — runtime/3d/audio.js
 * Music + ambience + SFX (rewritten 2026-12-08, "dark-fantasy dungeon crawl").
 *
 *  MUSIC  streamed OGG loops (Kevin MacLeod, CC BY 4.0 - see CREDITS.md) through a WebAudio
 *         graph:  per delve STYLE (crypt / cavern / fortress / sci-fi) an EXPLORE loop and a
 *         COMBAT loop that crossfade by live threat level (chasing enemies near you, being hurt),
 *         plus a BOSS loop when a boss is hunting you; menu loop; victory / defeat stingers.
 *  AMBIENCE  procedural beds per style (drips, distant echoes, torch crackle, cave wind,
 *         machinery hum, vents) generated in code - no files.
 *  SFX    procedural layers + the Kenney CC0 one-shots, through one soft limiter.
 *  BUS    sfx -> toneBus(LP) -> master -> mix(compressor) -> out;  music -> musicBus -> duck -> mix;
 *         ambience -> ambBus -> mix.  Master / music / sfx sliders in Settings drive the three gains.
 * Everything is lazy - nothing plays until the first user gesture.
 */

const REL = new URL("../../", import.meta.url).href;
const V = new URL(import.meta.url).search;
const D = await import("../sim/dungeon.js" + V);   // cell types → footstep surface
let deriveStyle = null;
try { ({ deriveStyle } = await import("./env_art.js" + V)); } catch (e) { deriveStyle = null; }

// explore / combat loop per delve style (all pre-normalised in loudness; see _reports/PICKER_AIM_AUDIO_2026-12-08.md)
const STYLE_MUSIC = {
  crypt:    { exp: "music_crypt.ogg",    cmb: "music_crypt_c.ogg" },
  cavern:   { exp: "music_cavern.ogg",   cmb: "music_cavern_c.ogg" },
  fortress: { exp: "music_fortress.ogg", cmb: "music_fortress_c.ogg" },
  scifi:    { exp: "music_scifi.ogg",    cmb: "music_scifi_c.ogg" },
};
const MUSIC_FILES = { menu: "music_menu.ogg", boss: "music_boss.ogg", victory: "music_victory.ogg", defeat: "music_defeat.ogg" };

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

// ambience bed recipe per style: wind = band-passed brown noise level, hum = machinery, rates are events per second
const AMB = {
  crypt:    { wind: 0.030, windF: 260, hum: 0, hiss: 0, drip: 0.20, echo: 0.045, crackle: 0.35, beep: 0, clunk: 0 },
  cavern:   { wind: 0.085, windF: 420, hum: 0, hiss: 0, drip: 0.34, echo: 0.060, crackle: 0.18, beep: 0, clunk: 0 },
  fortress: { wind: 0.040, windF: 330, hum: 0, hiss: 0, drip: 0.07, echo: 0.050, crackle: 1.10, beep: 0, clunk: 0 },
  scifi:    { wind: 0.000, windF: 300, hum: 1,  hiss: 0.016, drip: 0.04, echo: 0.030, crackle: 0, beep: 0.035, clunk: 0.07 },
};

export class GameAudio {
  constructor(game) {
    this.g = game;
    this.enabled = true;
    this.musicOn = true;
    this.curName = null;
    this.scene = null;
    this.buffers = new Map();
    this.ctx = null;
    this._stepFlip = false;
    this._threat = 0; this._boss = 0; this._hurtUntil = 0; this._thrT = 0;
    document.addEventListener("pointerdown", () => this._ensureCtx(), { once: true });
    document.addEventListener("keydown", () => this._ensureCtx(), { once: true });
  }

  /** Build the output graph on a (real or offline) AudioContext. */
  _initGraph(ctx) {
    this.ctx = ctx;
    this.mix = ctx.createDynamicsCompressor();             // soft safety limiter: tames stacked hits so nothing clips
    this.mix.threshold.value = -12; this.mix.knee.value = 14; this.mix.ratio.value = 6; this.mix.attack.value = 0.004; this.mix.release.value = 0.2;
    this.out = ctx.createGain(); this.out.gain.value = 0.92;
    this.mix.connect(this.out); this.out.connect(ctx.destination);
    this.master = ctx.createGain();                         // SFX bus
    this.toneBus = ctx.createBiquadFilter(); this.toneBus.type = "lowpass"; this.toneBus.frequency.value = 7800; this.toneBus.Q.value = 0.4;   // takes the fizz off saw/square layers
    this.toneBus.connect(this.master); this.master.connect(this.mix);
    this.musicBus = ctx.createGain(); this.duckG = ctx.createGain();
    this.musicBus.connect(this.duckG); this.duckG.connect(this.mix);
    this.ambBus = ctx.createGain(); this.ambBus.connect(this.mix);
    this._applyVol();
  }

  _ensureCtx() {
    if (!this.ctx) {
      let c; try { c = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
      this._initGraph(c);
    }
    if (this.ctx.resume && this.ctx.state === "suspended") this.ctx.resume();
    if (this._wantMusic) { const w = this._wantMusic; this._wantMusic = null; this.music(w[0], w[1]); }
  }

  _applyVol() {
    if (!this.ctx) return;
    const m = this._masterVol != null ? this._masterVol : 1, mu = this._musicVol != null ? this._musicVol : 1, sf = this._sfxVol != null ? this._sfxVol : 1;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(0.9 * sf * m, t, 0.03);
    this.musicBus.gain.setTargetAtTime(0.9 * mu * m, t, 0.05);
    this.ambBus.gain.setTargetAtTime(0.9 * sf * m, t, 0.05);
  }

  /** Settings hook: 0..1 for each channel (master optional). */
  setVolumes(music, sfx, master) {
    this._musicVol = music; this._sfxVol = sfx; if (master != null) this._masterVol = master;
    this._applyVol();
  }

  // ── music scenes ───────────────────────────────────────────────────────────
  _layer(file, loop, base = 1) {
    const el = new Audio(REL + "assets/audio/" + file);
    el.loop = loop; el.preload = "auto";
    const gain = this.ctx.createGain(); gain.gain.value = 0;
    let src = null;
    try { src = this.ctx.createMediaElementSource(el); src.connect(gain); gain.connect(this.musicBus); } catch (e) { src = null; el.volume = 0; }
    return { el, src, gain, file, cur: 0, tgt: 0, base, playing: false, idle: 0 };
  }
  _layerPlay(L) { if (!L.playing) { L.playing = true; const p = L.el.play(); if (p && p.catch) p.catch(() => { L.playing = false; }); } }
  _layerStop(L) { try { L.el.pause(); } catch (e) {} L.playing = false; }
  _layerKill(L) {
    try { L.el.pause(); L.el.removeAttribute("src"); L.el.load(); } catch (e) {}
    try { if (L.src) L.src.disconnect(); L.gain.disconnect(); } catch (e) {}
  }
  _retire(sc) {
    if (!sc) return;
    for (const L of sc.layers) L.tgt = 0;
    sc.retiring = true; sc.rate = 1.4;
    setTimeout(() => { for (const L of sc.layers) this._layerKill(L); if (this._old) this._old = this._old.filter((x) => x !== sc); }, 2200);
    (this._old = this._old || []).push(sc);
  }

  /** name: menu | build | fantasy | scifi (a delve; pass the dungeon for its art style) | victory | gameover */
  music(name, dungeon) {
    if (name === "gameover") name = "defeat";
    if (dungeon) this._lastDungeon = dungeon;
    if (!this.ctx) { this._wantMusic = [name, dungeon]; this.curName = null; return; }
    const sig = name + (dungeon ? ":" + (dungeon.name || "") : "");
    if (this.curName === sig) return;
    this.curName = sig;
    if (name === "victory" || name === "defeat") { this._sting(name); return; }
    const old = this.scene; this.scene = null;
    if (old) this._retire(old);
    if (!this.musicOn) { this._ambStop(); return; }
    let sc;
    if (name === "menu" || name === "build") {
      const L = this._layer(MUSIC_FILES.menu, true, name === "build" ? 0.7 : 1);
      sc = { kind: "flat", name, layers: [L], main: L, rate: 1.6 };
      L.tgt = 1; this._layerPlay(L);
      this._ambStop();
    } else {
      const style = (deriveStyle && dungeon ? deriveStyle(dungeon) : null) || (name === "scifi" ? "scifi" : "crypt");
      const M = STYLE_MUSIC[style] || STYLE_MUSIC.crypt;
      const exp = this._layer(M.exp, true), cmb = this._layer(M.cmb, true), boss = this._layer(MUSIC_FILES.boss, true);
      sc = { kind: "delve", name, style, layers: [exp, cmb, boss], exp, cmb, boss, rate: 1.6 };
      exp.tgt = 1; this._layerPlay(exp);
      cmb.el.load(); boss.el.load();                      // buffer them so the crossfade is instant
      this._threat = 0; this._boss = 0;
      this._ambStart(style);
    }
    this.scene = sc;
  }

  _sting(name) {
    const sc = this.scene;
    if (sc) for (const L of sc.layers) L.tgt = 0;           // the stinger owns the moment
    if (sc) sc.hold = performance.now() + 14000;
    this._ambQuiet(4);
    const L = this._layer(MUSIC_FILES[name], false, 1);
    L.tgt = 1; L.cur = 1; L.gain.gain.value = 1; this._layerPlay(L);
    L.el.onended = () => { this._layerKill(L); if (this.scene && sc && this.scene === sc) { sc.hold = 0; } };
    (this._stings = this._stings || []).push(L);
  }

  toggleMusic() {
    this.musicOn = !this.musicOn;
    const n = this.curName; this.curName = null;
    if (!this.musicOn) { if (this.scene) { this._retire(this.scene); this.scene = null; } this._wantMusic = n ? [n.split(":")[0], this._lastDungeon] : null; }
    else if (this._wantMusic) { const w = this._wantMusic; this._wantMusic = null; this.music(w[0], w[1]); }
    return this.musicOn;
  }

  /** Per-frame: threat -> crossfade, layer gain smoothing. Called from the game loop. */
  update(dt) {
    if (!this.ctx) return;
    const sc = this.scene;
    if (sc && sc.kind === "delve") {
      this._thrT -= dt;
      if (this._thrT <= 0) { this._thrT = 0.2; this._sampleThreat(); }
      const th = this._threat, bs = this._boss;
      const calm = (1 - bs) * Math.cos(th * Math.PI / 2), fight = (1 - bs) * Math.sin(th * Math.PI / 2);
      sc.exp.tgt = sc.hold && performance.now() < sc.hold ? 0 : calm;
      sc.cmb.tgt = sc.hold && performance.now() < sc.hold ? 0 : fight;
      sc.boss.tgt = sc.hold && performance.now() < sc.hold ? 0 : bs;
      sc.rate = 1.2;
    } else if (sc && sc.kind === "flat") sc.main.tgt = 1;
    const groups = [sc].concat(this._old || []);
    for (const g of groups) {
      if (!g) continue;
      for (const L of g.layers) {
        const k = 1 - Math.exp(-dt * (g.rate || 1.4));
        L.cur += (L.tgt - L.cur) * k;
        if (Math.abs(L.tgt - L.cur) < 0.002) L.cur = L.tgt;
        L.gain.gain.value = L.cur * L.base;
        if (!g.retiring && !(g.hold && performance.now() < g.hold)) {
          if (L.tgt > 0 || L.cur > 0) { L.idle = 0; this._layerPlay(L); }
          else if (L.playing && (L.idle += dt) > 4) this._layerStop(L);       // silent layers rest (CPU) and resume on demand
        }
      }
    }
    if (this._stings) this._stings = this._stings.filter((L) => L.el && L.el.src);
  }

  _sampleThreat() {
    let want = 0, boss = 0;
    try {
      const esc = this.g.escape;
      const me = esc && esc.run && esc.ready && esc.me && esc.me();
      if (me && me.alive && this.g.mode === "escape") {
        let n = 0;
        for (const e of esc.run.enemies) {
          if (!e.alive || e.f !== me.f || e.state !== "chase") continue;
          const d2 = (e.x - me.x) ** 2 + (e.z - me.z) ** 2;
          const isBoss = !!(e.K && e.K.boss);
          if (d2 < 20 * 20) n += isBoss ? 3 : 1;
          if (isBoss && d2 < 26 * 26) boss = 1;
        }
        want = Math.min(1, n / 3.2);
        if (performance.now() < this._hurtUntil) want = Math.max(want, 0.65);
      }
    } catch (e) { want = 0; boss = 0; }
    // quick up, slow down: music should rise with the fight and linger after it
    const dt = 0.2;
    this._threat += (want - this._threat) * (1 - Math.exp(-dt / (want > this._threat ? 0.9 : 5.5)));
    this._boss += (boss - this._boss) * (1 - Math.exp(-dt / (boss > this._boss ? 1.2 : 6)));
    if (this._threat < 0.01) this._threat = 0;
  }

  // ── ambience beds ───────────────────────────────────────────────────────────
  _brownBuf() {
    if (this._bb) return this._bb;
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * 8);
    const b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.2; }
    const xf = Math.floor(ctx.sampleRate * 0.5);              // crossfade the loop seam
    for (let i = 0; i < xf; i++) { const t = i / xf; d[len - xf + i] = d[len - xf + i] * (1 - t) + d[i] * t; }
    return (this._bb = b);
  }
  _reverbIn() {
    if (this._rv) return this._rv;
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * 2.6);
    const imp = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = imp.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    const conv = ctx.createConvolver(); conv.buffer = imp;
    const inG = ctx.createGain(), wet = ctx.createGain(); wet.gain.value = 0.9;
    inG.connect(conv); conv.connect(wet); wet.connect(this.ambBus);
    return (this._rv = inG);
  }

  _ambStart(style) {
    this._ambStop();
    const R = AMB[style] || AMB.crypt, ctx = this.ctx, t0 = ctx.currentTime;
    const A = { style, R, g: ctx.createGain(), nodes: [], timer: null, quiet: 0 };
    A.g.gain.value = 0; A.g.connect(this.ambBus); A.g.gain.setTargetAtTime(1, t0, 1.8);
    const keep = (n) => { A.nodes.push(n); return n; };
    if (R.wind > 0) {                                           // slow-breathing cave wind
      const src = keep(ctx.createBufferSource()); src.buffer = this._brownBuf(); src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = R.windF; bp.Q.value = 0.8;
      const lfoF = keep(ctx.createOscillator()); lfoF.frequency.value = 0.063; const lfoFg = ctx.createGain(); lfoFg.gain.value = R.windF * 0.55; lfoF.connect(lfoFg); lfoFg.connect(bp.frequency);
      const g = ctx.createGain(); g.gain.value = R.wind;
      const lfoA = keep(ctx.createOscillator()); lfoA.frequency.value = 0.11; const lfoAg = ctx.createGain(); lfoAg.gain.value = R.wind * 0.6; lfoA.connect(lfoAg); lfoAg.connect(g.gain);
      src.connect(bp); bp.connect(g); g.connect(A.g);
      src.start(0, Math.random() * 6); lfoF.start(); lfoA.start(); A.nodes.push(src);
    }
    if (R.hum) {                                                // sci-fi: machinery hum + vent hiss
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 240; lp.Q.value = 0.7;
      const hg = ctx.createGain(); hg.gain.value = 0.03;
      for (const [f, ty] of [[55, "sawtooth"], [55.35, "sawtooth"], [110.2, "triangle"]]) { const o = keep(ctx.createOscillator()); o.type = ty; o.frequency.value = f; const og = ctx.createGain(); og.gain.value = ty === "triangle" ? 0.5 : 1; o.connect(og); og.connect(lp); o.start(); }
      const tr = keep(ctx.createOscillator()); tr.frequency.value = 0.18; const trg = ctx.createGain(); trg.gain.value = 0.018; tr.connect(trg); trg.connect(hg.gain); tr.start();
      lp.connect(hg); hg.connect(A.g);
    }
    if (R.hiss) {
      const src = keep(ctx.createBufferSource()); src.buffer = this._noiseBuf(); src.loop = true;
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 3800;
      const g = ctx.createGain(); g.gain.value = R.hiss; src.connect(hp); hp.connect(g); g.connect(A.g); src.start(0, Math.random());
    }
    A.timer = setInterval(() => this._ambTick(A), 200);
    this._amb = A;
  }
  _ambStop() {
    const A = this._amb; if (!A) return; this._amb = null;
    clearInterval(A.timer);
    try { A.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.5); } catch (e) {}
    setTimeout(() => { for (const n of A.nodes) { try { n.stop(); } catch (e) {} try { n.disconnect(); } catch (e) {} } try { A.g.disconnect(); } catch (e) {} }, 2600);
  }
  /** Stingers: let the bed sit back for a few seconds. */
  _ambQuiet(sec) { const A = this._amb; if (!A) return; const t = this.ctx.currentTime; A.g.gain.setTargetAtTime(0.25, t, 0.2); A.g.gain.setTargetAtTime(1, t + sec, 1.5); }
  _ambTick(A) {
    if (!this.ctx || !this.enabled || this._amb !== A || document.hidden) return;
    const R = A.R, dt = 0.2, ev = (rate) => Math.random() < rate * dt;
    if (ev(R.drip)) this._amDrip(A);
    if (ev(R.echo)) this._amEcho(A);
    if (R.crackle && ev(R.crackle)) this._amCrackle(A);
    if (R.beep && ev(R.beep)) this._amBeep(A);
    if (R.clunk && ev(R.clunk)) this._amEcho(A, true);
  }
  _amSend(node, dry, wet) {
    const A = this._amb; if (!A) return;
    const d = this.ctx.createGain(); d.gain.value = dry; node.connect(d); d.connect(A.g);
    const w = this.ctx.createGain(); w.gain.value = wet; node.connect(w); w.connect(this._reverbIn());
  }
  _amDrip(A) {                                                   // water drip: tiny falling sine "plink" into a big room
    if (!this._voiceOk()) return;
    const ctx = this.ctx, t = ctx.currentTime + Math.random() * 0.1, f = 1100 + Math.random() * 1500;
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sine"; o.frequency.setValueAtTime(f * 1.25, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05 + Math.random() * 0.03, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g); this._amSend(g, 0.5, 1.1); o.start(t); this._voice(o, t + 0.2);
  }
  _amEcho(A, metal) {                                            // far-off thud / clink with a long tail
    if (!this._voiceOk()) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sine";
    const f = metal ? 520 + Math.random() * 380 : 52 + Math.random() * 30;
    o.frequency.setValueAtTime(f, t); if (!metal) o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.4);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(metal ? 0.012 : 0.07, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + (metal ? 0.7 : 0.55));
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = metal ? 3200 : 300;
    o.connect(lp); lp.connect(g); this._amSend(g, 0.15, 1.4); o.start(t); this._voice(o, t + 0.9);
  }
  _amCrackle(A) {                                                // torch / fire: a few quick tick-pops
    const n = 1 + (Math.random() * 3 | 0);
    for (let i = 0; i < n; i++) {
      if (!this._voiceOk()) return;
      const ctx = this.ctx, t = ctx.currentTime + i * (0.012 + Math.random() * 0.05);
      const src = ctx.createBufferSource(); src.buffer = this._noiseBuf(); src.loop = true;
      const hp = ctx.createBiquadFilter(); hp.type = "bandpass"; hp.frequency.value = 2200 + Math.random() * 3200; hp.Q.value = 0.9;
      const g = ctx.createGain(); const v = 0.018 + Math.random() * 0.035, len = 0.004 + Math.random() * 0.012;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.0015); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(hp); hp.connect(g); this._amSend(g, 0.7, 0.18); src.start(t, Math.random()); this._voice(src, t + len + 0.02);
    }
  }
  _amBeep(A) {                                                   // distant console chirp
    if (!this._voiceOk()) return;
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sine"; o.frequency.value = [1320, 1760, 988][Math.random() * 3 | 0];
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.012, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g); this._amSend(g, 0.3, 0.9); o.start(t); this._voice(o, t + 0.22);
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
    const g = this.ctx.createGain(); g.gain.value = vol * 0.85;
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
    o.connect(g); g.connect(this.toneBus);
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
    o.connect(g); g.connect(this.toneBus);
    o.start(t0); this._voice(o, t0 + dur + 0.03);
  }

  /** Dip the music (and the ambience bed a little) under a big hit so it lands, then swell back. */
  _duck(amount = 0.35, ms = 180) {
    if (!this.ctx || !this.duckG) return;
    const t = this.ctx.currentTime, g = this.duckG.gain;
    g.cancelScheduledValues(t); g.setTargetAtTime(1 - amount, t, 0.018); g.setTargetAtTime(1, t + ms / 1000, 0.28);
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
        this._noise(0.17, "bandpass", 420, 2400, 1.1, 0.7, 0, 0.03);
        this._noise(0.1, "highpass", 3000, 6500, 0.7, 0.07, 0.04);
        this._tone(520, 0.1, "sine", 0.05, 250);
        return this._playFile(FILES.swing, 0.45, 1.25);
      }
      case "swing_heavy": {      // finisher / two-hander: lower, longer, with weight
        if (!this._gate("swing", 60)) return;
        this._noise(0.28, "bandpass", 220, 1500, 0.9, 0.75, 0, 0.06);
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
        this._tone(1180, 0.35, "triangle", 0.09, 1130); this._tone(1750, 0.28, "sine", 0.05, 1700, 0.005);
        this._noise(0.06, "highpass", 3500, 6000, 0.8, 0.16);
        return this._playFile(FILES.hit, 0.5, 1.4);
      }
      case "hurt": {
        this._hurtUntil = performance.now() + 5000;
        this._playFile(FILES.hurt, 0.9); this._tone(120, 0.16, "sine", 0.3, 55);
        return this._noise(0.12, "lowpass", 1500, 300, 0.8, 0.22);
      }
      case "bash": {             // shield bash: boom + clang
        this._tone(95, 0.22, "sine", 0.5, 45); this._noise(0.1, "lowpass", 1800, 300, 0.8, 0.3);
        this._tone(900, 0.25, "triangle", 0.06, 860, 0.01); this._duck(0.25, 140);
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
        this._noise(0.2, "bandpass", 300, 1300, 0.9, 0.5, 0, 0.04); this._tone(140, 0.14, "sawtooth", 0.14, 80);
        return this._playFile(FILES.swing, 0.35, 0.7);
      }
      case "ewind": {            // enemy tell: a short rising growl you can react to
        if (!this._gate("ewind", 200)) return;
        this._tone(110, 0.28, "sawtooth", 0.2, 190); return this._noise(0.28, "bandpass", 300, 900, 1.2, 0.22, 0, 0.12);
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
        this._tone(720, 0.16, "triangle", 0.3, 380); this._tone(1440, 0.12, "sine", 0.12, 720);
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
      case "die": if (this._gate("defeat", 20000) && this.g.mode === "escape") setTimeout(() => this._sting("defeat"), 700);
        this._tone(220, 0.8, "sawtooth", 0.2, 50); this._noise(0.6, "lowpass", 1800, 120, 0.8, 0.25); return this._tone(80, 0.9, "sine", 0.3, 30);
      case "edie": {
        if (!this._gate("edie", 50)) return;
        this._tone(260, 0.4, "sawtooth", 0.1, 70); this._noise(0.45, "lowpass", 1800, 180, 0.8, 0.28);
        this._noise(0.3, "highpass", 2500, 900, 0.6, 0.07, 0.08); return this._tone(90, 0.35, "sine", 0.25, 40);
      }
      case "pickup": {           // generic sparkle (potion / loot / key)
        this._tone(1318, 0.12, "triangle", 0.12); this._tone(1760, 0.16, "triangle", 0.12, 0, 0.07); return this._tone(2637, 0.24, "sine", 0.06, 0, 0.13);
      }
      case "coin": this._tone(1568, 0.08, "triangle", 0.07); return this._tone(2093, 0.18, "sine", 0.07, 0, 0.06);
      case "levelup": {
        const n = [523, 659, 784, 1047, 1319];
        n.forEach((f, i) => { this._tone(f, 0.34, "triangle", 0.16, 0, i * 0.07); this._tone(f * 2, 0.3, "sine", 0.04, 0, i * 0.07 + 0.02); });
        this._noise(0.9, "highpass", 3000, 9000, 0.6, 0.08, 0.1, 0.3); return this._duck(0.3, 600);
      }
      case "key": this._tone(880, 0.09, "triangle", 0.2); return this._tone(1320, 0.14, "triangle", 0.2, 0, 0.09);
      case "unlock": this._tone(392, 0.1, "triangle", 0.16); this._tone(587, 0.12, "triangle", 0.16, 0, 0.08); return this._tone(784, 0.22, "sine", 0.15, 0, 0.16);
      case "lock": return this._tone(440, 0.14, "triangle", 0.16, 330);
      case "denied": case "error": if (!this._gate("ui", 60)) return; this._tone(220, 0.13, "triangle", 0.16, 196); return this._tone(196, 0.16, "triangle", 0.14, 165, 0.1);
      case "place": if (!this._gate("ui", 30)) return; this._tone(494, 0.07, "sine", 0.4, 440); return this._noise(0.03, "lowpass", 900, 400, 0.7, 0.2);
      case "erase": this._noise(0.14, "bandpass", 600, 300, 0.8, 0.22); return this._tone(240, 0.1, "triangle", 0.1, 160);
      case "potion": this._noise(0.2, "bandpass", 500, 1600, 1.0, 0.1); return this._tone(520, 0.25, "sine", 0.2, 780);
      case "aggro": return this._tone(180, 0.3, "sawtooth", 0.1, 240);
      case "stairs": return this._playFile(FILES.cloth, 0.7);
      case "win": this._tone(523, 0.18, "triangle", 0.22); this._tone(659, 0.18, "triangle", 0.22, 0, 0.14); return this._tone(784, 0.4, "triangle", 0.24, 0, 0.3);
      case "ui": if (!this._gate("ui", 30)) return; return this._tone(660, 0.07, "sine", 0.36, 600);
      case "confirm": if (!this._gate("ui", 60)) return; this._tone(523, 0.1, "triangle", 0.15); return this._tone(784, 0.16, "sine", 0.15, 0, 0.07);
      case "step": return this.step();
      default: return this._blip(500, 0.08, "triangle", 0.08);
    }
  }
}
