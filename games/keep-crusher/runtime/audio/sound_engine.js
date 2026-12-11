/**
 * Keep Crusher — AAA Procedural Stereo Reverb Web Audio Engine
 * Features:
 * - Master DynamicsCompressorNode limiter + polyphonic impact voice throttling (zero clipping!)
 * - Procedural 1.65s Stereo Castle Valley Convolution Reverb (ConvolverNode + early reflections)
 * - 3D World-Space StereoPannerNode spatialization
 * - Authentic multi-stage Trebuchet whip, Catapult skein twang, Bombard sub-punch + Doppler whistle,
 *   Terracotta Greek Fire shatter, Water Splash / Lava Hiss, Chain Snap & Multi-Voice Dorian Score
 */

export class SiegeSoundEngine {
  constructor() {
    this.ctx = null;
    this.compressor = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.reverbConvolver = null;
    this.reverbGain = null;
    this.musicGain = null;
    this.muted = false;
    this.musicMuted = false;
    this.noiseBuffer = null;
    this.whistleNodes = null;
    this.musicTimer = null;
    this.lastCreakTime = 0;
    this.recentImpacts = [];
    this.volumes = { master: 0.82, sfx: 0.88, music: 0.17 };
    this.chargeNodes = null;
    this.lastLockTime = 0;
    this.whistleApexPassed = false;
  }

  /** Volume sliders (0..1 each). Master/SFX/Music are independent of the mute toggles. */
  setVolumes({ master, sfx, music } = {}) {
    if (typeof master === 'number') this.volumes.master = 0.82 * Math.max(0, Math.min(1, master));
    if (typeof sfx === 'number') this.volumes.sfx = 0.88 * Math.max(0, Math.min(1, sfx));
    if (typeof music === 'number') this.volumes.music = 0.17 * Math.max(0, Math.min(1, music));
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, t, 0.04);
    this.sfxGain.gain.setTargetAtTime(this.volumes.sfx, t, 0.04);
    this.musicGain.gain.setTargetAtTime(this.musicMuted ? 0 : this.volumes.music, t, 0.06);
  }

  _noiseBurst({ t, dur, type = 'lowpass', f0 = 800, f1 = 200, q = 0.8, gain = 0.3, dest = null }) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.setValueAtTime(f0, t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    filt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filt).connect(g).connect(dest || this.sfxGain);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.02);
  }

  /**
   * Muzzle blast body layered under every launch: sub-thump + air-pressure burst + engine timbre.
   * (Black-powder engines already fire a full explosion; this adds the chest-hit for the others.)
   */
  playMuzzleBlast(engineId = 'trebuchet', tension = 0.8) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const k = 0.55 + tension * 0.6;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    const isPowder = engineId === 'bombard' || engineId === 'hellfire_mortar';
    sub.frequency.setValueAtTime(isPowder ? 72 : 58, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.26);
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.linearRampToValueAtTime(0.42 * k, t + 0.008);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    sub.connect(sg).connect(this.sfxGain);
    sub.start(t);
    sub.stop(t + 0.36);
    // Air-pressure burst
    this._noiseBurst({ t, dur: isPowder ? 0.42 : 0.22, f0: isPowder ? 2600 : 1400, f1: 180, gain: (isPowder ? 0.34 : 0.2) * k });
    if (engineId === 'storm_ballista') {
      // Bowstring thrum
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(196, t);
      o.frequency.exponentialRampToValueAtTime(110, t + 0.3);
      g.gain.setValueAtTime(0.16 * k, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      o.connect(g).connect(this.sfxGain);
      o.start(t);
      o.stop(t + 0.34);
    } else if (engineId === 'dragon_fireball') {
      // Dragon-maw roar: detuned saws through a sweeping low-pass
      for (const det of [0, 7]) {
        const o = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(92 + det, t);
        o.frequency.exponentialRampToValueAtTime(48, t + 0.5);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1800, t);
        lp.frequency.exponentialRampToValueAtTime(220, t + 0.5);
        g.gain.setValueAtTime(0.08 * k, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
        o.connect(lp).connect(g).connect(this.sfxGain);
        o.start(t);
        o.stop(t + 0.54);
      }
    }
  }

  /** Continuous rising "winch strain" tone while Hold-to-Charge is active. */
  startChargeSweep() {
    this.init();
    if (!this.ctx || this.muted || this.chargeNodes) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'square';
    osc.frequency.value = 110;
    osc2.frequency.value = 110 * 1.505;
    bp.type = 'bandpass';
    bp.frequency.value = 600;
    bp.Q.value = 3.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.08);
    lfo.frequency.value = 9;
    lfoGain.gain.value = 0.018;
    lfo.connect(lfoGain).connect(g.gain);
    osc.connect(bp);
    osc2.connect(bp);
    bp.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc2.start(t);
    lfo.start(t);
    this.chargeNodes = { osc, osc2, bp, g, lfo };
  }

  updateChargeSweep(tension01 = 0.5) {
    if (!this.chargeNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 95 + tension01 * 260;
    this.chargeNodes.osc.frequency.setTargetAtTime(f, t, 0.03);
    this.chargeNodes.osc2.frequency.setTargetAtTime(f * 1.505, t, 0.03);
    this.chargeNodes.bp.frequency.setTargetAtTime(420 + tension01 * 1500, t, 0.03);
    this.chargeNodes.lfo.frequency.setTargetAtTime(6 + tension01 * 10, t, 0.05);
  }

  stopChargeSweep() {
    if (!this.chargeNodes || !this.ctx) return;
    const n = this.chargeNodes;
    this.chargeNodes = null;
    const t = this.ctx.currentTime;
    try {
      n.g.gain.cancelScheduledValues(t);
      n.g.gain.setTargetAtTime(0.0001, t, 0.025);
      n.osc.stop(t + 0.12);
      n.osc2.stop(t + 0.12);
      n.lfo.stop(t + 0.12);
    } catch {
      // ignore
    }
  }

  /** Crisp mechanical sight-lock tick when the reticle locks onto a new block / defender. */
  playTargetLock(isPriority = false) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = performance.now();
    if (now - this.lastLockTime < 70) return;
    this.lastLockTime = now;
    const t = this.ctx.currentTime;
    const ticks = isPriority ? [0, 0.045] : [0];
    for (const off of ticks) {
      const o = this.ctx.createOscillator();
      const hp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(isPriority ? 2350 : 1750, t + off);
      hp.type = 'highpass';
      hp.frequency.value = 900;
      g.gain.setValueAtTime(0.05, t + off);
      g.gain.exponentialRampToValueAtTime(0.0008, t + off + 0.03);
      o.connect(hp).connect(g).connect(this.sfxGain);
      o.start(t + off);
      o.stop(t + off + 0.035);
    }
  }

  /** Rising stinger for combo streak milestones (x3, x5, x8...). */
  playComboStinger(level = 1) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const base = 392 * Math.pow(2, Math.min(8, level) / 12);
    [0, 4, 7].forEach((semi, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(base * Math.pow(2, semi / 12), t + i * 0.05);
      g.gain.setValueAtTime(0.0001, t + i * 0.05);
      g.gain.linearRampToValueAtTime(0.09, t + i * 0.05 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.05 + 0.32);
      o.connect(g).connect(this.sfxGain);
      o.start(t + i * 0.05);
      o.stop(t + i * 0.05 + 0.34);
    });
  }

  /** Kill-cam: slowed sub-boom + low brass chord when the final objective / king falls. */
  playKillCamBoom() {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(64, t);
    sub.frequency.exponentialRampToValueAtTime(22, t + 1.4);
    sg.gain.setValueAtTime(0.5, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    sub.connect(sg).connect(this.sfxGain);
    sub.start(t);
    sub.stop(t + 1.55);
    this._noiseBurst({ t, dur: 1.2, f0: 900, f1: 60, gain: 0.3 });
    [146.83, 220.0, 293.66].forEach((f) => {
      const o = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t + 0.25);
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      g.gain.setValueAtTime(0.0001, t + 0.25);
      g.gain.linearRampToValueAtTime(0.05, t + 0.5);
      g.gain.exponentialRampToValueAtTime(0.001, t + 2.1);
      o.connect(lp).connect(g).connect(this.sfxGain);
      o.start(t + 0.25);
      o.stop(t + 2.15);
    });
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    // Master Limiter / Compressor prevents digital clipping during huge chain-reaction blasts!
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -10;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.18;
    this.compressor.connect(this.ctx.destination);

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volumes.master;
    this.masterGain.connect(this.compressor);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.volumes.sfx;
    this.sfxGain.connect(this.masterGain);

    // Procedural 1.65s Stereo Castle Courtyard Impulse Response Reverb!
    this.reverbConvolver = this.ctx.createConvolver();
    this.reverbConvolver.buffer = this._buildCourtyardReverbImpulse(1.65);
    this.reverbGain = this.ctx.createGain();
    this.reverbGain.gain.value = 0.28;
    this.sfxGain.connect(this.reverbConvolver);
    this.reverbConvolver.connect(this.reverbGain);
    this.reverbGain.connect(this.masterGain);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicMuted ? 0 : this.volumes.music;
    this.musicGain.connect(this.masterGain);

    // 2s Pink/White Hybrid Noise Buffer
    const len = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let b0 = 0,
      b1 = 0,
      b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.32) * 0.65;
    }

    this._startAmbientMusicLoop();
  }

  _buildCourtyardReverbImpulse(durationSec = 1.65) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const impulse = this.ctx.createBuffer(2, len, rate);
    const earlySamples = [Math.floor(rate * 0.024), Math.floor(rate * 0.049), Math.floor(rate * 0.086)];

    for (let ch = 0; ch < 2; ch++) {
      const out = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const tNorm = i / len;
        const env = Math.pow(1 - tNorm, 2.75);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.62 + white * 0.38;
        out[i] = lp * env * 0.42;
      }
      // Inject stone courtyard wall early reflections
      earlySamples.forEach((idx, k) => {
        const offset = idx + ch * 130;
        if (offset < len) {
          out[offset] += (ch === 0 ? 0.55 : -0.5) / (k + 1.2);
        }
      });
    }
    return impulse;
  }

  _createPanner(worldPos) {
    if (!this.ctx || !this.ctx.createStereoPanner || !worldPos) return this.sfxGain;
    const panner = this.ctx.createStereoPanner();
    // Map world Z (-14..+14) cleanly to stereo field (-0.72..+0.72)
    panner.pan.value = Math.max(-0.75, Math.min(0.75, (worldPos[2] || 0) / 14.0));
    panner.connect(this.sfxGain);
    return panner;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, this.ctx.currentTime, 0.04);
    }
  }

  setMusicMuted(musicMuted) {
    this.musicMuted = Boolean(musicMuted);
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(this.musicMuted ? 0 : this.volumes.music, this.ctx.currentTime, 0.08);
    }
  }

  playUiClick(pitch = 520) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, t);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.32, t + 0.055);
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.07);
  }

  /** Low timber/stone groan right before a loaded keystone or heavy block gives way. */
  playStructureCreak(pos = null, intensity = 0.6) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = performance.now();
    if (now - (this.lastStructureCreak || 0) < 260) return;
    this.lastStructureCreak = now;
    const t = this.ctx.currentTime;
    const dest = this._createPanner(pos);
    const amp = Math.min(1, Math.max(0.2, intensity));
    const osc = this.ctx.createOscillator();
    const filt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    const f0 = 58 + Math.random() * 26;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.linearRampToValueAtTime(f0 * 1.45, t + 0.18);
    osc.frequency.linearRampToValueAtTime(f0 * 0.82, t + 0.42);
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(260, t);
    filt.frequency.linearRampToValueAtTime(520, t + 0.2);
    filt.Q.value = 7;
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.16 * amp, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.46);
    osc.connect(filt).connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + 0.48);
  }

  playTensionCreak(tension01 = 0.5) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = performance.now();
    if (now - this.lastCreakTime < 95) return;
    this.lastCreakTime = now;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sawtooth';
    const baseF = 82 + tension01 * 92 + Math.random() * 16;
    osc.frequency.setValueAtTime(baseF, t);
    osc.frequency.linearRampToValueAtTime(baseF * 1.18, t + 0.065);

    filt.type = 'bandpass';
    filt.frequency.value = 410 + tension01 * 360;
    filt.Q.value = 5.5;

    g.gain.setValueAtTime(0.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);

    osc.connect(filt).connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  playLaunch(engineId = 'trebuchet', tension = 0.8) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;

    if (engineId === 'bombard' || engineId === 'hellfire_mortar') {
      // Ferocious black-powder / volcanic mortar cannon boom + Doppler whistle!
      this.playExplosion(engineId === 'hellfire_mortar' ? 1.3 : 1.15, [-24, 2.5, 0]);
      this.startProjectileWhistle(engineId === 'hellfire_mortar' ? 480 : 720);
      return;
    }

    if (engineId === 'dragon_fireball') {
      this.playFireShatter([-24, 3.8, 0]);
      this.startProjectileWhistle(520);
      return;
    }

    if (engineId === 'storm_ballista') {
      this.playLightningArc([-24, 2.8, 0]);
      this.startProjectileWhistle(840);
      return;
    }

    if (engineId === 'catapult') {
      // Twisted sinew skein twang + heavy oak crossbar slam!
      const twang = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      twang.type = 'sawtooth';
      twang.frequency.setValueAtTime(152, t);
      twang.frequency.exponentialRampToValueAtTime(84, t + 0.24);
      tg.gain.setValueAtTime(0.28 * tension, t);
      tg.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      twang.connect(tg).connect(this.sfxGain);
      twang.start(t);
      twang.stop(t + 0.27);
    } else {
      // War Trebuchet: Iron latch release + massive counterweight drop + leather sling whip-crack!
      const drop = this.ctx.createOscillator();
      const dg = this.ctx.createGain();
      drop.type = 'sine';
      drop.frequency.setValueAtTime(92, t);
      drop.frequency.exponentialRampToValueAtTime(31, t + 0.3);
      dg.gain.setValueAtTime(0.45 * tension, t);
      dg.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      drop.connect(dg).connect(this.sfxGain);
      drop.start(t);
      drop.stop(t + 0.33);

      // Whip snap at t + 0.14s
      const snapSrc = this.ctx.createBufferSource();
      snapSrc.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1850;
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.001, t + 0.13);
      sg.gain.linearRampToValueAtTime(0.28, t + 0.145);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
      snapSrc.connect(hp).connect(sg).connect(this.sfxGain);
      snapSrc.start(t + 0.13);
      snapSrc.stop(t + 0.2);
    }

    // Sling / Arm Air Whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(250, t);
    bp.frequency.exponentialRampToValueAtTime(1250, t + 0.18);
    bp.Q.value = 1.8;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.01, t);
    ng.gain.linearRampToValueAtTime(0.3, t + 0.08);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    src.connect(bp).connect(ng).connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.3);

    this.startProjectileWhistle(560);
  }

  startProjectileWhistle(baseFreq = 560) {
    if (!this.ctx || this.muted) return;
    this.stopProjectileWhistle();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const air = this.ctx.createBufferSource();
    const airBp = this.ctx.createBiquadFilter();
    const airG = this.ctx.createGain();
    osc.type = 'sine';
    osc2.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, t);
    osc2.frequency.setValueAtTime(baseFreq * 1.007, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.045, t + 0.12);
    air.buffer = this.noiseBuffer;
    air.loop = true;
    airBp.type = 'bandpass';
    airBp.frequency.value = baseFreq * 2;
    airBp.Q.value = 6;
    airG.gain.setValueAtTime(0.0001, t);
    airG.gain.linearRampToValueAtTime(0.06, t + 0.15);
    osc.connect(g);
    osc2.connect(g);
    g.connect(this.sfxGain);
    air.connect(airBp).connect(airG).connect(this.sfxGain);
    osc.start(t);
    osc2.start(t);
    air.start(t);
    this.whistleNodes = { osc, osc2, gain: g, air, airBp, airG, peakY: -Infinity };
    this.whistleApexPassed = false;
  }

  /**
   * Classic incoming-shell whistle: after the apex the tone glides DOWN and swells louder as the
   * shot drops toward the castle, so the player hears it coming in.
   */
  updateProjectileWhistle(speed = 25, height = 8, vy = 0) {
    if (!this.whistleNodes || !this.ctx) return;
    const n = this.whistleNodes;
    const t = this.ctx.currentTime;
    n.peakY = Math.max(n.peakY, height);
    let freq;
    let gain;
    if (vy >= 0) {
      freq = 380 + speed * 9 + height * 6;
      gain = 0.035;
    } else {
      this.whistleApexPassed = true;
      const fall = Math.max(0, Math.min(1, 1 - height / Math.max(1, n.peakY)));
      freq = 1150 - fall * 720;
      gain = 0.035 + fall * 0.07;
    }
    freq = Math.max(200, Math.min(1400, freq));
    n.osc.frequency.setTargetAtTime(freq, t, 0.05);
    n.osc2.frequency.setTargetAtTime(freq * 1.007, t, 0.05);
    n.airBp.frequency.setTargetAtTime(freq * 2.1, t, 0.05);
    n.gain.gain.setTargetAtTime(gain, t, 0.08);
    n.airG.gain.setTargetAtTime(gain * 1.1, t, 0.08);
  }

  stopProjectileWhistle() {
    if (!this.whistleNodes || !this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      this.whistleNodes.gain.gain.setTargetAtTime(0.0001, t, 0.03);
      this.whistleNodes.osc.stop(t + 0.08);
      this.whistleNodes.osc2?.stop(t + 0.08);
      this.whistleNodes.airG?.gain.setTargetAtTime(0.0001, t, 0.03);
      this.whistleNodes.air?.stop(t + 0.08);
    } catch {
      // ignore
    }
    this.whistleNodes = null;
  }

  playAbility(abilityName, pos = null) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const dest = this._createPanner(pos);

    if (abilityName === 'tri_split') {
      [680, 900, 1140].forEach((f, idx) => {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(f, t + idx * 0.03);
        o.frequency.exponentialRampToValueAtTime(f * 0.65, t + idx * 0.03 + 0.18);
        g.gain.setValueAtTime(0.16, t + idx * 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.03 + 0.2);
        o.connect(g).connect(dest);
        o.start(t + idx * 0.03);
        o.stop(t + idx * 0.03 + 0.21);
      });
    } else if (abilityName === 'drill_booster') {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1750, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.38, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      src.connect(lp).connect(g).connect(dest);
      src.start(t);
      src.stop(t + 0.5);
    } else if (abilityName === 'pitch_rain' || abilityName === 'supernova_split') {
      this.playFireShatter(pos);
    } else if (abilityName === 'blizzard_freeze') {
      this.playImpact('ice', 1.25, pos);
    } else if (abilityName === 'anvil_drop' || abilityName === 'grapple_yank') {
      this.playImpact('iron', 1.2, pos);
    } else {
      this.playImpact('stone', 0.95, pos);
    }
  }

  playLightningArc(pos = null) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const dest = this._createPanner(pos);

    // Crackling electric arc zap!
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2800, t);
    bp.frequency.exponentialRampToValueAtTime(750, t + 0.24);
    bp.Q.value = 3.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    src.connect(bp).connect(g).connect(dest);
    src.start(t);
    src.stop(t + 0.28);

    const zOsc = this.ctx.createOscillator();
    const zg = this.ctx.createGain();
    zOsc.type = 'sawtooth';
    zOsc.frequency.setValueAtTime(920, t);
    zOsc.frequency.exponentialRampToValueAtTime(180, t + 0.18);
    zg.gain.setValueAtTime(0.18, t);
    zg.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    zOsc.connect(zg).connect(dest);
    zOsc.start(t);
    zOsc.stop(t + 0.22);
  }

  playWarPowerHorn(powerId = 'flaming_arrows') {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Heroic deep war-horn blast + elemental layer!
    [146.83, 220.0, 293.66].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.detune.value = (idx - 1) * 6;
      osc.frequency.setValueAtTime(f, t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(420, t);
      lp.frequency.linearRampToValueAtTime(1450, t + 0.18);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      osc.connect(lp).connect(g).connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.68);
    });
    if (powerId === 'seismic_quake') {
      this.playExplosion(1.1, [16, 0, 0]);
    } else if (powerId === 'meteor_barrage') {
      this.playFireShatter([16, 12, 0]);
    }
  }

  playFireShatter(pos = null) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const dest = this._createPanner(pos);

    // Terracotta amphora crack + roaring Greek Fire flame ignition!
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1450;
    bp.Q.value = 3.2;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.3, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    crack.connect(bp).connect(cg).connect(dest);
    crack.start(t);
    crack.stop(t + 0.16);

    const whoosh = this.ctx.createBufferSource();
    whoosh.buffer = this.noiseBuffer;
    const wbp = this.ctx.createBiquadFilter();
    wbp.type = 'bandpass';
    wbp.frequency.setValueAtTime(220, t);
    wbp.frequency.exponentialRampToValueAtTime(640, t + 0.25);
    wbp.Q.value = 1.4;
    const wg = this.ctx.createGain();
    wg.gain.setValueAtTime(0.34, t);
    wg.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    whoosh.connect(wbp).connect(wg).connect(dest);
    whoosh.start(t);
    whoosh.stop(t + 0.58);
  }

  playMoatSplash(isLava = false, pos = null) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const dest = this._createPanner(pos);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    if (isLava) {
      // Viscous magma steam hiss
      filt.type = 'highpass';
      filt.frequency.value = 1900;
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    } else {
      // Water plunge splash
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(340, t);
      filt.frequency.exponentialRampToValueAtTime(920, t + 0.28);
      filt.Q.value = 2.0;
      g.gain.setValueAtTime(0.28, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    }
    src.connect(filt).connect(g).connect(dest);
    src.start(t);
    src.stop(t + 0.45);
  }

  playConstraintSnap(pos = null) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const dest = this._createPanner(pos);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(440, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.12);
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  playImpact(audioType = 'stone', intensity = 1.0, pos = null) {
    this.init();
    if (!this.ctx || this.muted) return;

    // Polyphonic voice throttling (max 4 impacts per 45ms window)
    const now = performance.now();
    this.recentImpacts = this.recentImpacts.filter((ts) => now - ts < 45);
    if (this.recentImpacts.length >= 4) return;
    this.recentImpacts.push(now);

    const t = this.ctx.currentTime;
    const amp = Math.min(1.0, Math.max(0.15, intensity));
    const dest = this._createPanner(pos);

    if (audioType === 'explosive') {
      this.playExplosion(amp, pos);
      return;
    }

    if (audioType === 'iron') {
      [295, 438, 665, 952].forEach((f, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = i % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime((0.2 * amp) / (i + 1), t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
        osc.connect(g).connect(dest);
        osc.start(t);
        osc.stop(t + 0.38);
      });
      return;
    }

    if (audioType === 'ice') {
      [1520, 2180, 3200].forEach((f, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f + Math.random() * 180, t + i * 0.015);
        g.gain.setValueAtTime(0.13 * amp, t + i * 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(g).connect(dest);
        osc.start(t + i * 0.015);
        osc.stop(t + 0.24);
      });
    }

    // Transient + Body + Tail impact synthesis for Wood Splinter vs Cut Stone Crack
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    if (audioType === 'wood') {
      filt.type = 'bandpass';
      filt.frequency.value = 720 + Math.random() * 320;
      filt.Q.value = 2.6;
      g.gain.setValueAtTime(0.3 * amp, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    } else {
      // Heavy granite body thud + crack
      const thud = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(84, t);
      thud.frequency.exponentialRampToValueAtTime(36, t + 0.16);
      tg.gain.setValueAtTime(0.26 * amp, t);
      tg.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      thud.connect(tg).connect(dest);
      thud.start(t);
      thud.stop(t + 0.19);

      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(620, t);
      filt.frequency.exponentialRampToValueAtTime(120, t + 0.26);
      g.gain.setValueAtTime(0.34 * amp, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    }

    src.connect(filt).connect(g).connect(dest);
    src.start(t);
    src.stop(t + 0.3);
  }

  /**
   * Weighty first contact of a shot (power 0..1 = speed x mass): sub thump + crack/splinter layer on top of the regular
   * material sound, so a boulder slam feels heavier than a drill tap.
   */
  playHeavyHit(audioType = 'stone', power = 0.5, pos = null) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = performance.now();
    if (this._lastHeavyHitMs && now - this._lastHeavyHitMs < 70) return;
    this._lastHeavyHitMs = now;
    const t = this.ctx.currentTime;
    const p = Math.max(0.15, Math.min(1, power));
    const dest = this._createPanner(pos);
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(96 + 40 * (1 - p), t);
    sub.frequency.exponentialRampToValueAtTime(30, t + 0.3);
    sg.gain.setValueAtTime(0.5 * p, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    sub.connect(sg).connect(dest);
    sub.start(t);
    sub.stop(t + 0.36);
    const crack = audioType === 'wood' ? { f0: 2600, f1: 500, q: 1.4, dur: 0.16 } : audioType === 'iron' ? { f0: 5200, f1: 1400, q: 2.2, dur: 0.2 } : { f0: 3400, f1: 300, q: 1.1, dur: 0.18 };
    this._noiseBurst({ t, dur: crack.dur, type: 'bandpass', f0: crack.f0, f1: crack.f1, q: crack.q, gain: 0.34 * p + 0.06, dest });
    if (p > 0.55) this._noiseBurst({ t: t + 0.03, dur: 0.38, type: 'lowpass', f0: 900, f1: 90, q: 0.7, gain: 0.3 * p, dest });
  }

  /** A garrison unit is struck but stays up: armour clang + short low "oof". */
  playArmorHit(power = 0.5, pos = null) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = performance.now();
    if (this._lastArmorMs && now - this._lastArmorMs < 55) return;
    this._lastArmorMs = now;
    const t = this.ctx.currentTime;
    const p = Math.max(0.2, Math.min(1, power));
    const dest = this._createPanner(pos);
    [420, 690, 1180, 1710].forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i % 2 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f * (0.97 + Math.random() * 0.06), t);
      g.gain.setValueAtTime((0.2 * p) / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(g).connect(dest);
      osc.start(t);
      osc.stop(t + 0.32);
    });
    const oof = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    oof.type = 'triangle';
    oof.frequency.setValueAtTime(190, t);
    oof.frequency.exponentialRampToValueAtTime(92, t + 0.14);
    og.gain.setValueAtTime(0.16 * p, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    oof.connect(og).connect(dest);
    oof.start(t);
    oof.stop(t + 0.18);
  }

  /** A garrison unit goes down: heavy crunch, falling "aah" and a short low boom (bosses stay deeper and longer). */
  playEntityKO(pos = null, isBoss = false) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const dest = this._createPanner(pos);
    const sc = isBoss ? 1.4 : 1.0;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(120 / sc, t);
    sub.frequency.exponentialRampToValueAtTime(34, t + 0.4);
    sg.gain.setValueAtTime(0.46, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.44);
    sub.connect(sg).connect(dest);
    sub.start(t);
    sub.stop(t + 0.46);
    [310, 470, 870].forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f / sc, t);
      g.gain.setValueAtTime(0.16 / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(g).connect(dest);
      osc.start(t);
      osc.stop(t + 0.4);
    });
    const aah = this.ctx.createOscillator();
    const ag = this.ctx.createGain();
    aah.type = 'sawtooth';
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    aah.frequency.setValueAtTime(300 / sc, t + 0.02);
    aah.frequency.exponentialRampToValueAtTime(110 / sc, t + 0.5);
    ag.gain.setValueAtTime(0.0001, t);
    ag.gain.linearRampToValueAtTime(0.1, t + 0.05);
    ag.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
    aah.connect(lp).connect(ag).connect(dest);
    aah.start(t);
    aah.stop(t + 0.54);
    this._noiseBurst({ t, dur: 0.3, type: 'bandpass', f0: 2200, f1: 400, q: 1.2, gain: 0.3, dest });
  }

  playExplosion(scale = 1.0, pos = null) {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const dest = this._createPanner(pos);

    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(108, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + 0.58);
    sg.gain.setValueAtTime(0.52 * Math.min(1.25, scale), t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.64);
    sub.connect(sg).connect(dest);
    sub.start(t);
    sub.stop(t + 0.66);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1450, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.88);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.46 * Math.min(1.2, scale), t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.92);
    src.connect(lp).connect(ng).connect(dest);
    src.start(t);
    src.stop(t + 0.94);
  }

  playCoinBurst() {
    this.init();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    [987.77, 1318.5, 1567.98].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.055);
      g.gain.setValueAtTime(0.14, t + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.055 + 0.24);
      osc.connect(g).connect(this.sfxGain);
      osc.start(t + i * 0.055);
      osc.stop(t + i * 0.055 + 0.26);
    });
  }

  playVictoryFanfare() {
    this.init();
    if (!this.ctx || this.muted) return;
    this.stopProjectileWhistle();
    const t = this.ctx.currentTime;
    // Rich 2-voice detuned royal brass fanfare
    const notes = [
      { f: 392.0, d: 0.0, len: 0.16 },
      { f: 523.25, d: 0.16, len: 0.16 },
      { f: 659.25, d: 0.32, len: 0.18 },
      { f: 783.99, d: 0.5, len: 0.58 }
    ];
    for (const n of notes) {
      for (const det of [-4, 4]) {
        const osc = this.ctx.createOscillator();
        const filt = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.detune.value = det;
        osc.frequency.setValueAtTime(n.f, t + n.d);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(650, t + n.d);
        filt.frequency.linearRampToValueAtTime(2100, t + n.d + 0.06);
        g.gain.setValueAtTime(0.11, t + n.d);
        g.gain.exponentialRampToValueAtTime(0.001, t + n.d + n.len);
        osc.connect(filt).connect(g).connect(this.sfxGain);
        osc.start(t + n.d);
        osc.stop(t + n.d + n.len + 0.02);
      }
    }
  }

  playDefeatHorn() {
    this.init();
    if (!this.ctx || this.muted) return;
    this.stopProjectileWhistle();
    const t = this.ctx.currentTime;
    [196, 146.83].forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t + i * 0.35);
      lp.type = 'lowpass';
      lp.frequency.value = 600;
      g.gain.setValueAtTime(0.18, t + i * 0.35);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.35 + 0.58);
      osc.connect(lp).connect(g).connect(this.sfxGain);
      osc.start(t + i * 0.35);
      osc.stop(t + i * 0.35 + 0.6);
    });
  }

  _startAmbientMusicLoop() {
    if (this.musicTimer) return;
    // Multi-voice D Dorian medieval war-camp progression (Drum + Fifth Drone + Plucked Lute Arpeggio)
    const motif = [293.66, 349.23, 440.0, 392.0, 329.63, 440.0, 349.23, 293.66];
    let step = 0;
    this.musicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || this.musicMuted) return;
      const t = this.ctx.currentTime;

      // Frame war-drum pulse on downbeats
      if (step % 2 === 0) {
        const drum = this.ctx.createOscillator();
        const dg = this.ctx.createGain();
        drum.type = 'sine';
        drum.frequency.setValueAtTime(step % 4 === 0 ? 74 : 58, t);
        drum.frequency.exponentialRampToValueAtTime(34, t + 0.24);
        dg.gain.setValueAtTime(0.22, t);
        dg.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        drum.connect(dg).connect(this.musicGain);
        drum.start(t);
        drum.stop(t + 0.3);

        // Warm low D2 fifth drone pad
        const drone = this.ctx.createOscillator();
        const dlp = this.ctx.createBiquadFilter();
        const drg = this.ctx.createGain();
        drone.type = 'sawtooth';
        drone.frequency.setValueAtTime(73.42, t);
        dlp.type = 'lowpass';
        dlp.frequency.value = 260;
        drg.gain.setValueAtTime(0.001, t);
        drg.gain.linearRampToValueAtTime(0.07, t + 0.4);
        drg.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
        drone.connect(dlp).connect(drg).connect(this.musicGain);
        drone.start(t);
        drone.stop(t + 1.85);
      }

      // Plucked Dorian lute melody + harmony note
      const f = motif[step % motif.length];
      const lute = this.ctx.createOscillator();
      const lg = this.ctx.createGain();
      lute.type = 'triangle';
      lute.frequency.setValueAtTime(f, t + 0.18);
      lg.gain.setValueAtTime(0.12, t + 0.18);
      lg.gain.exponentialRampToValueAtTime(0.001, t + 0.95);
      lute.connect(lg).connect(this.musicGain);
      lute.start(t + 0.18);
      lute.stop(t + 0.98);

      step++;
    }, 950);
  }
}
