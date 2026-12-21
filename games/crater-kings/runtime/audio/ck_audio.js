/**
 * Crater Kings — Procedural Web Audio Synthesizer, Canyon Echo Bus, Dynamic Soundtrack & Voice Limiter.
 *
 * Fixes & Upgrades:
 * - Universal gesture unlock (`unlock()`) wired to capture-phase pointerdown/keydown/click/touchstart on `window`
 *   so clicking ANY menu button immediately wakes Chrome's AudioContext with live music & tactile UI SFX.
 * - Canyon Slapback Echo send (`DelayNode` + `BiquadFilter` + feedback) so cannon shots & impacts echo across cliffs.
 * - Lookahead-scheduled 112 BPM original soundtrack ("Iron Canyon Overture" on menu + "Salvo Command" in match)
 *   with warm detuned brass chords, bassline pulse, war-drums (kick, rim, shaker), and automatic explosion ducking.
 * - Priority voice pool (`VOICE_CAP = 20`, `VOICE_FRAME_BUDGET = 4`) + brickwall `DynamicsCompressor` limiter.
 */

export const VOICE_CAP = 20;
export const VOICE_FRAME_BUDGET = 4;
export const VOICE_TIER = Object.freeze({
  whistle: 0,
  debris: 1,
  terrain: 2,
  cannon: 3,
  hit: 4,
  own: 5,
});

export function voiceScore(tier, gain) {
  const g = +gain;
  return tier + (g > 0 ? Math.min(0.99, g) : 0);
}

export function voicePlan(live, cand, now, cap = VOICE_CAP, budget = VOICE_FRAME_BUDGET) {
  const n = Math.max(1, cand.n | 0);
  if (n > cap) return null;
  const lower = (a, b) => a.score < b.score || (a.score === b.score && a.start < b.start);
  const victims = [];
  let used = 0;
  let inFrame = 0;
  for (let i = 0; i < live.length; i++) {
    const v = live[i];
    if (v.end <= now) continue;
    used += v.n || 1;
    if (v.frame === cand.frame) inFrame++;
  }
  if (inFrame >= budget) {
    let vi = -1;
    for (let i = 0; i < live.length; i++) {
      const v = live[i];
      if (v.end <= now || v.frame !== cand.frame) continue;
      if (vi < 0 || lower(v, live[vi])) vi = i;
    }
    if (vi < 0 || !(cand.score > live[vi].score)) return null;
    victims.push(vi);
    used -= live[vi].n || 1;
  }
  while (used + n > cap) {
    let vi = -1;
    for (let i = 0; i < live.length; i++) {
      const v = live[i];
      if (v.end <= now || victims.includes(i)) continue;
      if (vi < 0 || lower(v, live[vi])) vi = i;
    }
    if (vi < 0 || !(cand.score > live[vi].score)) return null;
    victims.push(vi);
    used -= live[vi].n || 1;
  }
  return victims;
}

function midiToHz(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

export class CraterAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.limiter = null;
    this.sfxBus = null;
    this.echoIn = null;
    this.musicBus = null;
    this.musicDuck = null;
    this.windGain = null;
    this.windFilter = null;
    this.noiseBuf = null;
    this.brownBuf = null;

    this.sfxVolume = 0.88;
    this.musicVolume = 0.55;
    this.muted = false;
    this.mood = "menu"; // 'menu' | 'planning' | 'action'

    this._pool = {
      live: [],
      frame: 1,
      frameWall: -1e9,
      admitted: 0,
      stolen: 0,
      rejected: 0,
      peakVoices: 0,
    };
    this._lastWhistleAt = 0;
    this._lastTreadAt = 0;
    this._lastHoverAt = 0;
    this._lastAimTickAt = 0;
    this._musicTimer = null;
    this._nextStepTime = 0;
    this._musicStep = 0;
    this._unlockBound = false;
    this.eventsPlayed = [];
  }

  /**
   * Bind capture-phase listeners on `window` so the VERY FIRST click, tap, or keypress anywhere
   * on the page wakes Web Audio immediately (even on HTML menu buttons & sliders).
   */
  installGestureUnlock() {
    if (this._unlockBound || typeof window === "undefined") return;
    this._unlockBound = true;
    const wake = () => {
      this.unlock();
    };
    for (const ev of ["pointerdown", "mousedown", "keydown", "touchstart", "click"]) {
      window.addEventListener(ev, wake, { capture: true, passive: true });
    }
  }

  unlock() {
    const ctx = this.init();
    if (ctx && ctx.state === "suspended" && !this.muted) {
      try {
        const p = ctx.resume();
        if (p && typeof p.then === "function") {
          p.then(() => {
            if (this._nextStepTime < ctx.currentTime) {
              this._nextStepTime = ctx.currentTime + 0.04;
            }
          }).catch(() => {});
        }
      } catch (e) {}
    }
    return ctx;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended" && !this.muted) {
        try { this.ctx.resume(); } catch (e) {}
      }
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      const ctx = new AC();
      this.ctx = ctx;

      // Brickwall peak limiter preventing clipping during 6-shell volleys
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -5.5;
      limiter.knee.value = 6.0;
      limiter.ratio.value = 14.0;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.14;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.96;

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = this.sfxVolume;

      // Canyon slapback echo bus for cannon blasts & tectonic impacts
      const echoIn = ctx.createGain();
      echoIn.gain.value = 0.34;
      const delay = ctx.createDelay(0.6);
      delay.delayTime.value = 0.21;
      const echoFilter = ctx.createBiquadFilter();
      echoFilter.type = "bandpass";
      echoFilter.frequency.value = 620;
      echoFilter.Q.value = 0.85;
      const echoFb = ctx.createGain();
      echoFb.gain.value = 0.28;
      echoIn.connect(delay);
      delay.connect(echoFilter);
      echoFilter.connect(echoFb);
      echoFb.connect(delay);
      echoFilter.connect(sfxBus);

      const musicDuck = ctx.createGain();
      musicDuck.gain.value = 1.0;

      const musicBus = ctx.createGain();
      musicBus.gain.value = this.musicVolume;

      sfxBus.connect(limiter);
      musicBus.connect(musicDuck);
      musicDuck.connect(limiter);
      limiter.connect(master);
      master.connect(ctx.destination);

      this.limiter = limiter;
      this.master = master;
      this.sfxBus = sfxBus;
      this.echoIn = echoIn;
      this.musicBus = musicBus;
      this.musicDuck = musicDuck;

      this._buildNoiseBuffers(ctx);
      this._startWindBed(ctx);
      this._nextStepTime = ctx.currentTime + 0.05;
      this._startMusicScheduler();

      window.addEventListener("mutechange", (ev) => {
        const m = !!(ev.detail && ev.detail.muted);
        this.setMuted(m);
      });
    } catch (e) {
      this.ctx = null;
    }
    return this.ctx;
  }

  setSceneMood(mood) {
    if (mood === "menu" || mood === "planning" || mood === "action") {
      this.mood = mood;
    }
  }

  _duckMusic(amount = 0.42, releaseSec = 0.65) {
    if (!this.ctx || !this.musicDuck) return;
    const now = this.ctx.currentTime;
    try {
      this.musicDuck.gain.cancelScheduledValues(now);
      this.musicDuck.gain.setValueAtTime(Math.min(this.musicDuck.gain.value, amount), now);
      this.musicDuck.gain.exponentialRampToValueAtTime(1.0, now + releaseSec);
    } catch (e) {}
  }

  _buildNoiseBuffers(ctx) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 1.8);
    const white = ctx.createBuffer(1, len, sr);
    const brown = ctx.createBuffer(1, len, sr);
    const wd = white.getChannelData(0);
    const bd = brown.getChannelData(0);
    let last = 0;
    let seed = 0x51f2a9c3;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    };
    for (let i = 0; i < len; i++) {
      const w = rnd();
      wd[i] = w;
      last = (last + 0.032 * w) / 1.032;
      bd[i] = Math.max(-1, Math.min(1, last * 3.4));
    }
    this.noiseBuf = white;
    this.brownBuf = brown;
  }

  _startWindBed(ctx) {
    if (!this.brownBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.brownBuf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 340;
    filter.Q.value = 1.5;

    const gain = ctx.createGain();
    gain.gain.value = 0.045;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    src.start();
    this.windFilter = filter;
    this.windGain = gain;
  }

  setWindAmbience(windVal) {
    if (!this.ctx || !this.windGain || !this.windFilter) return;
    const mag = Math.min(1, Math.abs(windVal || 0) / 11);
    const now = this.ctx.currentTime;
    try {
      this.windFilter.frequency.setTargetAtTime(270 + mag * 420, now, 0.25);
      this.windGain.gain.setTargetAtTime(0.032 + mag * 0.07, now, 0.25);
    } catch (e) {}
  }

  // ── Dynamic Original Soundtrack (112 BPM Lookahead Sequencer) ──────────────

  _startMusicScheduler() {
    if (this._musicTimer) clearInterval(this._musicTimer);
    const stepDur = 60 / 112 / 2; // eighth-note grid (~0.2678s)

    // 32-step (4-bar) heroic D-minor / Bb / C / A7 artillery command progression
    const bassProg = [
      38, -1, 38, 38, 45, -1, 41, -1, // Dm
      34, -1, 34, 34, 41, -1, 46, -1, // Bb
      36, -1, 36, 36, 43, -1, 48, -1, // C
      33, -1, 38, -1, 37, -1, 45, 43, // A7 -> Dm turnaround
    ];

    // Menu brass melody (bold, memorable heroic horn motif)
    const menuLead = [
      62, -1, 65, 69, -1, 67, 65, -1,
      62, -1, 58, 62, -1, 65, 69, -1,
      67, -1, 72, 69, -1, 67, 65, 64,
      62, -1, -1, 57, 62, -1, -1, -1,
    ];

    // Tactical planning motif (tense staccato marimba/synth brass)
    const planLead = [
      62, -1, 69, -1, 65, -1, 62, -1,
      58, -1, 65, -1, 62, -1, 69, -1,
      67, -1, 72, -1, 67, -1, 64, -1,
      65, -1, 64, -1, 62, -1, 57, -1,
    ];

    // Warm brass pad chords triggered at start of each 8-step bar
    const barChords = [
      [50, 57, 62, 65], // Dm
      [46, 53, 58, 62], // Bb
      [48, 55, 60, 64], // C
      [45, 52, 57, 61], // A
    ];

    this._musicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== "running" || this.muted || this.musicVolume <= 0.01) return;
      const now = this.ctx.currentTime;
      if (this._nextStepTime < now - 0.1) this._nextStepTime = now + 0.02;

      while (this._nextStepTime < now + 0.16) {
        this._scheduleMusicStep(this._musicStep, this._nextStepTime, stepDur, {
          bassProg,
          menuLead,
          planLead,
          barChords,
        });
        this._musicStep = (this._musicStep + 1) % 32;
        this._nextStepTime += stepDur;
      }
    }, 65);
  }

  _scheduleMusicStep(step, t, stepDur, data) {
    const ctx = this.ctx;
    const isMenu = this.mood === "menu";
    const isAction = this.mood === "action";
    const inBar = step % 8;
    const barIdx = Math.floor(step / 8) % 4;

    // 1. Warm Brass Chord Swell at the downbeat of every bar
    if (inBar === 0) {
      const chord = data.barChords[barIdx];
      const dur = stepDur * 7.6;
      for (let i = 0; i < chord.length; i++) {
        const osc = ctx.createOscillator();
        const flt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(midiToHz(chord[i]) * (i % 2 === 0 ? 1.002 : 0.998), t);
        flt.type = "lowpass";
        flt.frequency.setValueAtTime(isMenu ? 920 : 680, t);
        flt.frequency.exponentialRampToValueAtTime(360, t + dur);
        const peak = isMenu ? 0.068 : 0.046;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.18);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(flt);
        flt.connect(g);
        g.connect(this.musicBus);
        osc.start(t);
        osc.stop(t + dur + 0.03);
      }
    }

    // 2. Canyon War-Drum Kick (beats 0, 3, 6 in menu/planning; driving 0, 2, 4, 6 in action)
    const kickHit = isAction ? inBar % 2 === 0 : inBar === 0 || inBar === 3 || inBar === 6;
    if (kickHit) {
      const kick = ctx.createOscillator();
      const kg = ctx.createGain();
      kick.type = "sine";
      kick.frequency.setValueAtTime(inBar === 0 ? 112 : 92, t);
      kick.frequency.exponentialRampToValueAtTime(34, t + 0.19);
      kg.gain.setValueAtTime(inBar === 0 ? 0.34 : 0.24, t);
      kg.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      kick.connect(kg);
      kg.connect(this.musicBus);
      kick.start(t);
      kick.stop(t + 0.24);
    }

    // 3. Crisp Field-Snare / Rimshot on backbeats (inBar === 4, plus 7 turnaround)
    if (inBar === 4 || (step === 31 && !isMenu)) {
      if (this.noiseBuf) {
        const sn = ctx.createBufferSource();
        sn.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 1480;
        bp.Q.value = 1.3;
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(isAction ? 0.22 : 0.15, t);
        sg.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        sn.connect(bp);
        bp.connect(sg);
        sg.connect(this.musicBus);
        sn.start(t);
        sn.stop(t + 0.16);
      }
    } else if (this.noiseBuf && inBar % 2 === 1) {
      // Subtle metallic shaker off-beats
      const sh = ctx.createBufferSource();
      sh.buffer = this.noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 5200;
      const hg = ctx.createGain();
      hg.gain.setValueAtTime(0.045, t);
      hg.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      sh.connect(hp);
      hp.connect(hg);
      hg.connect(this.musicBus);
      sh.start(t);
      sh.stop(t + 0.065);
    }

    // 4. Driving Low Brass / Synth Bassline
    const bassNote = data.bassProg[step];
    if (bassNote > 0) {
      const bOsc = ctx.createOscillator();
      const bFlt = ctx.createBiquadFilter();
      const bG = ctx.createGain();
      bOsc.type = "sawtooth";
      bOsc.frequency.setValueAtTime(midiToHz(bassNote), t);
      bFlt.type = "lowpass";
      bFlt.frequency.setValueAtTime(420, t);
      bFlt.frequency.exponentialRampToValueAtTime(150, t + stepDur * 0.9);
      bG.gain.setValueAtTime(0.22, t);
      bG.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 0.95);
      bOsc.connect(bFlt);
      bFlt.connect(bG);
      bG.connect(this.musicBus);
      bOsc.start(t);
      bOsc.stop(t + stepDur);
    }

    // 5. Lead Horn / Tactical Marimba Motif
    const leadNote = isMenu ? data.menuLead[step] : data.planLead[step];
    if (leadNote > 0 && !isAction) {
      const lOsc = ctx.createOscillator();
      const lOsc2 = ctx.createOscillator();
      const lFlt = ctx.createBiquadFilter();
      const lG = ctx.createGain();
      lOsc.type = isMenu ? "sawtooth" : "triangle";
      lOsc2.type = "triangle";
      const hz = midiToHz(leadNote);
      lOsc.frequency.setValueAtTime(hz, t);
      lOsc2.frequency.setValueAtTime(hz * 1.004, t);

      lFlt.type = "lowpass";
      lFlt.frequency.setValueAtTime(isMenu ? 1650 : 1250, t);
      lFlt.frequency.exponentialRampToValueAtTime(520, t + stepDur * 1.5);

      const dur = isMenu ? stepDur * 1.65 : stepDur * 0.85;
      lG.gain.setValueAtTime(0.001, t);
      lG.gain.linearRampToValueAtTime(isMenu ? 0.14 : 0.11, t + 0.022);
      lG.gain.exponentialRampToValueAtTime(0.001, t + dur);

      lOsc.connect(lFlt);
      lOsc2.connect(lFlt);
      lFlt.connect(lG);
      lG.connect(this.musicBus);
      lOsc.start(t);
      lOsc2.start(t);
      lOsc.stop(t + dur + 0.02);
      lOsc2.stop(t + dur + 0.02);
    }
  }

  setVolumes({ sfx, music }) {
    if (sfx != null) {
      this.sfxVolume = Math.max(0, Math.min(1, sfx));
      if (window.FFG) window.FFG.sfxVolume = this.sfxVolume;
      if (this.sfxBus && this.ctx) this.sfxBus.gain.setValueAtTime(this.sfxVolume, this.ctx.currentTime);
    }
    if (music != null) {
      this.musicVolume = Math.max(0, Math.min(1, music));
      if (this.musicBus && this.ctx) this.musicBus.gain.setValueAtTime(this.musicVolume, this.ctx.currentTime);
    }
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.master && this.ctx) {
      this.master.gain.setValueAtTime(this.muted ? 0 : 0.96, this.ctx.currentTime);
    }
  }

  nextFrame() {
    this._pool.frame++;
    this._pool.frameWall = performance.now();
  }

  _openVoice(tier, gain, nodeCount, durationSec, panX = 0, withEcho = false) {
    this._logEvent(tier, gain);
    if (!this.ctx) this.init();
    if (!this.ctx || this.muted || this.sfxVolume <= 0.001) return null;
    if (this.ctx.state === "suspended") {
      try { this.ctx.resume(); } catch (e) {}
    }

    const P = this._pool;
    const now = this.ctx.currentTime;
    const wall = performance.now();
    if (wall - P.frameWall > 18) {
      P.frame++;
      P.frameWall = wall;
    }
    P.live = P.live.filter((v) => v.end > now);

    const cand = { score: voiceScore(tier, gain), n: nodeCount || 1, frame: P.frame };
    const victims = voicePlan(P.live, cand, now, VOICE_CAP, VOICE_FRAME_BUDGET);
    if (!victims) {
      P.rejected++;
      return null;
    }

    let t0 = now;
    if (victims.length) {
      victims.sort((a, b) => b - a);
      for (const idx of victims) {
        const v = P.live[idx];
        P.live.splice(idx, 1);
        P.stolen++;
        const fadeEnd = now + 0.006;
        if (v.out) {
          try {
            v.out.gain.cancelScheduledValues(now);
            v.out.gain.setValueAtTime(v.out.gain.value, now);
            v.out.gain.linearRampToValueAtTime(0, fadeEnd);
          } catch (e) {}
        }
        for (const s of v.srcs || []) {
          try { s.stop(fadeEnd); } catch (e) {}
        }
        t0 = Math.max(t0, fadeEnd);
      }
    }

    const out = this.ctx.createGain();
    out.gain.setValueAtTime(Math.min(1.0, gain), t0);

    if (this.ctx.createStereoPanner) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.88, Math.min(0.88, panX)), t0);
      out.connect(panner);
      panner.connect(this.sfxBus);
      if (withEcho && this.echoIn) panner.connect(this.echoIn);
    } else {
      out.connect(this.sfxBus);
      if (withEcho && this.echoIn) out.connect(this.echoIn);
    }

    const handle = {
      score: cand.score,
      start: t0,
      end: t0 + durationSec,
      n: cand.n,
      frame: P.frame,
      out,
      srcs: [],
    };
    P.live.push(handle);
    P.admitted++;
    if (P.live.length > P.peakVoices) P.peakVoices = P.live.length;
    return handle;
  }

  _logEvent(tier, gain) {
    if (this.eventsPlayed.length > 240) this.eventsPlayed.shift();
    this.eventsPlayed.push({ tier, gain: Math.round(gain * 100) / 100, at: Math.round(performance.now()) });
  }

  _panForWorldX(worldX) {
    return Math.max(-0.85, Math.min(0.85, (worldX || 0) / 95));
  }

  // ── Combat SFX ─────────────────────────────────────────────────────────────

  playLaunch(weaponId = "standard", worldX = 0, isOwn = false) {
    this.eventsPlayed.push({ kind: "launch", weaponId, at: Math.round(performance.now()) });
    this._duckMusic(0.45, 0.55);
    const v = this._openVoice(
      isOwn ? VOICE_TIER.own : VOICE_TIER.cannon,
      isOwn ? 0.96 : 0.82,
      2,
      0.62,
      this._panForWorldX(worldX),
      true
    );
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;

    // 1. Sub/low cannon body punch
    const body = ctx.createOscillator();
    const bodyG = ctx.createGain();
    body.type = weaponId === "buster" ? "sawtooth" : "sine";
    const fStart = weaponId === "buster" ? 118 : weaponId === "cluster" ? 168 : 142;
    const fEnd = weaponId === "buster" ? 28 : 38;
    const dur = weaponId === "buster" ? 0.5 : 0.36;
    body.frequency.setValueAtTime(fStart, t0);
    body.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);
    bodyG.gain.setValueAtTime(0.92, t0);
    bodyG.gain.exponentialRampToValueAtTime(0.001, t0 + dur);

    if (weaponId === "buster") {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(380, t0);
      body.connect(lp);
      lp.connect(bodyG);
    } else {
      body.connect(bodyG);
    }
    bodyG.connect(v.out);
    body.start(t0);
    body.stop(t0 + dur + 0.02);

    // 2. Crisp propellant transient crack + breech clank
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(weaponId === "cluster" ? 1650 : weaponId === "buster" ? 760 : 1220, t0);
    bp.Q.value = 1.05;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.82, t0);
    ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(v.out);
    noise.start(t0);
    noise.stop(t0 + 0.22);

    v.srcs.push(body, noise);
  }

  playWhistle(weaponId = "standard", worldX = 0, closeness = 0.5) {
    const nowMs = performance.now();
    if (nowMs - this._lastWhistleAt < 190) return;
    this._lastWhistleAt = nowMs;
    const gain = Math.min(0.32, 0.1 + closeness * 0.22);
    const v = this._openVoice(VOICE_TIER.whistle, gain, 1, 0.36, this._panForWorldX(worldX), false);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    const base = weaponId === "buster" ? 560 : weaponId === "cluster" ? 980 : 810;
    osc.frequency.setValueAtTime(base, t0);
    osc.frequency.exponentialRampToValueAtTime(base * 0.52, t0 + 0.33);
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.62, t0 + 0.07);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.34);
    osc.connect(g);
    g.connect(v.out);
    osc.start(t0);
    osc.stop(t0 + 0.35);
    v.srcs.push(osc);
  }

  playSplit(worldX = 0) {
    this.eventsPlayed.push({ kind: "split", at: Math.round(performance.now()) });
    const v = this._openVoice(VOICE_TIER.cannon, 0.68, 2, 0.3, this._panForWorldX(worldX), true);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(560, t0);
    osc.frequency.exponentialRampToValueAtTime(140, t0 + 0.13);
    g.gain.setValueAtTime(0.75, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15);
    osc.connect(g);
    g.connect(v.out);
    osc.start(t0);
    osc.stop(t0 + 0.16);

    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1700;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.56, t0);
    ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
    n.connect(hp);
    hp.connect(ng);
    ng.connect(v.out);
    n.start(t0);
    n.stop(t0 + 0.24);
    v.srcs.push(osc, n);
  }

  playImpact(impactType = "terrain_break", weaponId = "standard", worldX = 0, isOwnShot = false) {
    this.eventsPlayed.push({ kind: "impact", impactType, weaponId, at: Math.round(performance.now()) });
    this._duckMusic(0.38, 0.72);
    const pan = this._panForWorldX(worldX);

    if (impactType === "near_miss") {
      const v = this._openVoice(VOICE_TIER.hit, 0.76, 2, 0.34, pan, false);
      if (!v) return;
      const ctx = this.ctx;
      const t0 = v.start;

      const snap = ctx.createOscillator();
      const sg = ctx.createGain();
      snap.type = "sawtooth";
      snap.frequency.setValueAtTime(2450, t0);
      snap.frequency.exponentialRampToValueAtTime(340, t0 + 0.055);
      sg.gain.setValueAtTime(0.78, t0);
      sg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.065);
      snap.connect(sg);
      sg.connect(v.out);
      snap.start(t0);
      snap.stop(t0 + 0.07);

      const grit = ctx.createBufferSource();
      grit.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(3100, t0 + 0.03);
      bp.Q.value = 2.8;
      const gg = ctx.createGain();
      gg.gain.setValueAtTime(0.001, t0);
      gg.gain.linearRampToValueAtTime(0.5, t0 + 0.04);
      gg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      grit.connect(bp);
      bp.connect(gg);
      gg.connect(v.out);
      grit.start(t0);
      grit.stop(t0 + 0.3);

      v.srcs.push(snap, grit);
      return;
    }

    if (impactType === "direct_hit" || impactType === "splash_hit") {
      const isDirect = impactType === "direct_hit";
      const tier = isOwnShot ? VOICE_TIER.own : VOICE_TIER.hit;
      const v = this._openVoice(tier, isDirect ? 0.98 : 0.88, 3, 0.68, pan, true);
      if (!v) return;
      const ctx = this.ctx;
      const t0 = v.start;

      const clang = ctx.createOscillator();
      const cg = ctx.createGain();
      clang.type = "square";
      clang.frequency.setValueAtTime(isDirect ? 710 : 520, t0);
      clang.frequency.exponentialRampToValueAtTime(215, t0 + 0.24);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 980;
      bp.Q.value = 3.0;
      cg.gain.setValueAtTime(isDirect ? 0.72 : 0.48, t0);
      cg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.27);
      clang.connect(bp);
      bp.connect(cg);
      cg.connect(v.out);
      clang.start(t0);
      clang.stop(t0 + 0.29);

      const sub = ctx.createOscillator();
      const subG = ctx.createGain();
      sub.type = "sine";
      sub.frequency.setValueAtTime(weaponId === "buster" ? 102 : 130, t0);
      sub.frequency.exponentialRampToValueAtTime(28, t0 + 0.48);
      subG.gain.setValueAtTime(0.94, t0);
      subG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
      sub.connect(subG);
      subG.connect(v.out);
      sub.start(t0);
      sub.stop(t0 + 0.52);

      const chime = ctx.createOscillator();
      const chG = ctx.createGain();
      chime.type = "triangle";
      chime.frequency.setValueAtTime(isDirect ? 1320 : 1046, t0 + 0.02);
      chime.frequency.setValueAtTime(isDirect ? 1760 : 1318, t0 + 0.08);
      chG.gain.setValueAtTime(0.001, t0);
      chG.gain.linearRampToValueAtTime(isOwnShot ? 0.48 : 0.28, t0 + 0.025);
      chG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
      chime.connect(chG);
      chG.connect(v.out);
      chime.start(t0);
      chime.stop(t0 + 0.24);

      v.srcs.push(clang, sub, chime);
      return;
    }

    const isBuster = weaponId === "buster";
    const isCluster = weaponId === "cluster";
    const dur = isBuster ? 0.76 : isCluster ? 0.36 : 0.56;
    const v = this._openVoice(VOICE_TIER.terrain, isBuster ? 0.9 : isCluster ? 0.62 : 0.78, 2, dur + 0.05, pan, true);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;

    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(isBuster ? 84 : isCluster ? 138 : 104, t0);
    thud.frequency.exponentialRampToValueAtTime(isBuster ? 22 : 34, t0 + dur * 0.86);
    tg.gain.setValueAtTime(isBuster ? 0.95 : 0.78, t0);
    tg.gain.exponentialRampToValueAtTime(0.001, t0 + dur * 0.92);
    thud.connect(tg);
    tg.connect(v.out);
    thud.start(t0);
    thud.stop(t0 + dur);

    const rock = ctx.createBufferSource();
    rock.buffer = this.brownBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(isBuster ? 660 : 980, t0);
    lp.frequency.exponentialRampToValueAtTime(190, t0 + dur);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.84, t0);
    rg.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    rock.connect(lp);
    lp.connect(rg);
    rg.connect(v.out);
    rock.start(t0);
    rock.stop(t0 + dur);

    v.srcs.push(thud, rock);
  }

  playTankSlide(worldX = 0) {
    const v = this._openVoice(VOICE_TIER.debris, 0.48, 1, 0.32, this._panForWorldX(worldX), false);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;
    const src = ctx.createBufferSource();
    src.buffer = this.brownBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 480;
    bp.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.3);
    src.connect(bp);
    bp.connect(g);
    g.connect(v.out);
    src.start(t0);
    src.stop(t0 + 0.31);
    v.srcs.push(src);
  }

  /** v12 fall landing: heavy steel clank (two detuned square partials) over a low thud, louder for bigger falls. */
  playLandingClank(worldX = 0, strength = 1.0) {
    const st = Math.max(0.3, Math.min(1.5, strength));
    const v = this._openVoice(VOICE_TIER.hit, 0.7 * st, 2, 0.55, this._panForWorldX(worldX), true);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
    g.connect(v.out);
    for (const f of [187, 263]) {
      const o = ctx.createOscillator();
      o.type = "square";
      o.frequency.setValueAtTime(f, t0);
      o.frequency.exponentialRampToValueAtTime(f * 0.82, t0 + 0.45);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1400;
      o.connect(lp);
      lp.connect(g);
      o.start(t0);
      o.stop(t0 + 0.5);
      v.srcs.push(o);
    }
    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(92, t0);
    thud.frequency.exponentialRampToValueAtTime(38, t0 + 0.32);
    tg.gain.setValueAtTime(0.9, t0);
    tg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36);
    thud.connect(tg);
    tg.connect(v.out);
    thud.start(t0);
    thud.stop(t0 + 0.37);
    v.srcs.push(thud);
  }

  /** v12 rust: short fizzing hiss (water on hot, corroding steel). */
  playRustHiss(worldX = 0) {
    const v = this._openVoice(VOICE_TIER.debris, 0.35, 1, 0.5, this._panForWorldX(worldX), false);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;
    const src = ctx.createBufferSource();
    src.buffer = this.brownBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 2600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.4, t0 + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
    src.connect(hp);
    hp.connect(g);
    g.connect(v.out);
    src.start(t0);
    src.stop(t0 + 0.46);
    v.srcs.push(src);
  }

  /** 2026-12 canyon storm: a short wind howl when the storm hits a tank (band-passed noise with a rising, falling sweep). */
  playStormGust(worldX = 0) {
    const now = performance.now();
    if (now - (this._lastGustAt || 0) < 140) return; // several tanks hit at once = one gust
    this._lastGustAt = now;
    const v = this._openVoice(VOICE_TIER.debris, 0.42, 1, 1.0, this._panForWorldX(worldX), false);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 6;
    bp.frequency.setValueAtTime(380, t0);
    bp.frequency.exponentialRampToValueAtTime(900, t0 + 0.35);
    bp.frequency.exponentialRampToValueAtTime(300, t0 + 0.95);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.55, t0 + 0.22);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.98);
    src.connect(bp);
    bp.connect(g);
    g.connect(v.out);
    src.start(t0);
    src.stop(t0 + 1.0);
    v.srcs.push(src);
  }

  playTreadStep(worldX = 0) {
    const now = performance.now();
    if (now - this._lastTreadAt < 88) return;
    this._lastTreadAt = now;
    const v = this._openVoice(VOICE_TIER.debris, 0.32, 1, 0.09, this._panForWorldX(worldX), false);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(96, t0);
    osc.frequency.exponentialRampToValueAtTime(50, t0 + 0.075);
    g.gain.setValueAtTime(0.42, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.085);
    osc.connect(g);
    g.connect(v.out);
    osc.start(t0);
    osc.stop(t0 + 0.09);
    v.srcs.push(osc);
  }

  // ── Tactile Command-Deck UI SFX ────────────────────────────────────────────

  playUiHover() {
    const now = performance.now();
    if (now - this._lastHoverAt < 55) return;
    this._lastHoverAt = now;
    if (!this.ctx || this.ctx.state !== "running") return;
    const v = this._openVoice(VOICE_TIER.whistle, 0.16, 1, 0.045, 0, false);
    if (!v) return;
    const t0 = v.start;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1180, t0);
    osc.frequency.exponentialRampToValueAtTime(1560, t0 + 0.032);
    g.gain.setValueAtTime(0.28, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.038);
    osc.connect(g);
    g.connect(v.out);
    osc.start(t0);
    osc.stop(t0 + 0.042);
    v.srcs.push(osc);
  }

  playUiClick() {
    const v = this._openVoice(VOICE_TIER.own, 0.38, 1, 0.09, 0, false);
    if (!v) return;
    const t0 = v.start;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(520, t0);
    osc.frequency.exponentialRampToValueAtTime(840, t0 + 0.04);
    g.gain.setValueAtTime(0.45, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.075);
    osc.connect(g);
    g.connect(v.out);
    osc.start(t0);
    osc.stop(t0 + 0.082);
    v.srcs.push(osc);
  }

  playAimTick(pitchNorm = 0.5) {
    const now = performance.now();
    if (now - this._lastAimTickAt < 48) return;
    this._lastAimTickAt = now;
    const v = this._openVoice(VOICE_TIER.whistle, 0.18, 1, 0.04, 0, false);
    if (!v) return;
    const t0 = v.start;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    const f = 360 + Math.max(0, Math.min(1, pitchNorm)) * 460;
    osc.frequency.setValueAtTime(f, t0);
    g.gain.setValueAtTime(0.25, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.032);
    osc.connect(g);
    g.connect(v.out);
    osc.start(t0);
    osc.stop(t0 + 0.036);
    v.srcs.push(osc);
  }

  playUiLock(isReady = true) {
    const v = this._openVoice(VOICE_TIER.own, 0.58, 2, 0.24, 0, false);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;

    // Hydraulic breech lock clunk + brass confirmation tone
    const clunk = ctx.createOscillator();
    const cg = ctx.createGain();
    clunk.type = "sawtooth";
    clunk.frequency.setValueAtTime(160, t0);
    clunk.frequency.exponentialRampToValueAtTime(58, t0 + 0.09);
    cg.gain.setValueAtTime(0.5, t0);
    cg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1);
    clunk.connect(cg);
    cg.connect(v.out);
    clunk.start(t0);
    clunk.stop(t0 + 0.11);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(isReady ? 523.25 : 349.23, t0 + 0.03);
    osc.frequency.setValueAtTime(isReady ? 783.99 : 261.63, t0 + 0.09);
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.5, t0 + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
    osc.connect(g);
    g.connect(v.out);
    osc.start(t0);
    osc.stop(t0 + 0.23);
    v.srcs.push(clunk, osc);
  }

  playCountdownTick(urgent = false) {
    const v = this._openVoice(VOICE_TIER.own, urgent ? 0.36 : 0.2, 1, 0.1, 0, false);
    if (!v) return;
    const t0 = v.start;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(urgent ? 987.77 : 659.25, t0);
    g.gain.setValueAtTime(0.42, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.085);
    osc.connect(g);
    g.connect(v.out);
    osc.start(t0);
    osc.stop(t0 + 0.095);
    v.srcs.push(osc);
  }

  playMatchEnd(victory = true) {
    this._duckMusic(0.25, 1.4);
    const v = this._openVoice(VOICE_TIER.own, 0.72, 2, 0.9, 0, true);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;
    const notes = victory ? [587.33, 739.99, 880.0, 1174.66] : [440.0, 415.3, 392.0, 293.66];
    for (let i = 0; i < notes.length; i++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sawtooth";
      const flt = ctx.createBiquadFilter();
      flt.type = "lowpass";
      flt.frequency.value = 1400;
      const nt = t0 + i * 0.13;
      o.frequency.setValueAtTime(notes[i], nt);
      g.gain.setValueAtTime(0.001, nt);
      g.gain.linearRampToValueAtTime(0.32, nt + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, nt + (i === notes.length - 1 ? 0.48 : 0.16));
      o.connect(flt);
      flt.connect(g);
      g.connect(v.out);
      o.start(nt);
      o.stop(nt + 0.5);
      v.srcs.push(o);
    }
  }

  playPing(worldX = 0) {
    const v = this._openVoice(VOICE_TIER.own, 0.52, 1, 0.26, this._panForWorldX(worldX), false);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, t0);
    osc.frequency.setValueAtTime(1318.5, t0 + 0.08);
    g.gain.setValueAtTime(0.44, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
    osc.connect(g);
    g.connect(v.out);
    osc.start(t0);
    osc.stop(t0 + 0.25);
    v.srcs.push(osc);
  }

  /**
   * AAA Metallic Armor Ricochet Ping (`spang!` FM bell sweep when front glacis deflects damage).
   */
  playRicochet(worldX = 0) {
    const v = this._openVoice(VOICE_TIER.hit, 0.72, 2, 0.38, this._panForWorldX(worldX), true);
    if (!v) return;
    const ctx = this.ctx;
    const t0 = v.start;

    const mod = ctx.createOscillator();
    const modG = ctx.createGain();
    const car = ctx.createOscillator();
    const g = ctx.createGain();

    mod.type = "sine";
    mod.frequency.setValueAtTime(2480, t0);
    mod.frequency.exponentialRampToValueAtTime(720, t0 + 0.28);
    modG.gain.setValueAtTime(950, t0);
    modG.gain.exponentialRampToValueAtTime(20, t0 + 0.28);

    car.type = "triangle";
    car.frequency.setValueAtTime(1780, t0);
    car.frequency.exponentialRampToValueAtTime(640, t0 + 0.34);

    g.gain.setValueAtTime(0.65, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);

    mod.connect(modG);
    modG.connect(car.frequency);
    car.connect(g);
    g.connect(v.out);

    mod.start(t0);
    car.start(t0);
    mod.stop(t0 + 0.36);
    car.stop(t0 + 0.36);
    v.srcs.push(mod, car);
  }

  /**
   * AAA Speed-of-Sound Delayed Canyon Shockwave (`distance / 340 m/s` acoustic sub-bass roll!).
   */
  playDistanceDelayedBoom(worldX = 0, distanceM = 60, scale = 1.0) {
    const delaySec = Math.min(0.42, Math.max(0.05, distanceM / 340));
    setTimeout(() => {
      if (this.muted || !this.ctx) return;
      const v = this._openVoice(VOICE_TIER.terrain, Math.min(0.88, 0.55 * scale), 1, 0.65, this._panForWorldX(worldX), true);
      if (!v) return;
      const ctx = this.ctx;
      const t0 = v.start;
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = "sine";
      sub.frequency.setValueAtTime(74, t0);
      sub.frequency.exponentialRampToValueAtTime(24, t0 + 0.58);
      sg.gain.setValueAtTime(0.75 * Math.min(1.3, scale), t0);
      sg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6);
      sub.connect(sg);
      sg.connect(v.out);
      sub.start(t0);
      sub.stop(t0 + 0.62);
      v.srcs.push(sub);
    }, Math.round(delaySec * 1000));
  }

  /**
   * Tactical Walkie-Talkie Squelch + Commander Radio Voice Callout!
   */
  playRadioCallout(phrase, voiceEnabled = true) {
    if (this.muted || this.sfxVolume <= 0.05) return;
    const nowMs = performance.now();
    if (this._lastRadioAt && nowMs - this._lastRadioAt < 2200) return;
    this._lastRadioAt = nowMs;

    // Crisp 2-tone walkie-talkie squelch chirp
    const v = this._openVoice(VOICE_TIER.own, 0.28, 1, 0.12, 0, false);
    if (v && this.ctx) {
      const t0 = v.start;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "square";
      o.frequency.setValueAtTime(1480, t0);
      o.frequency.setValueAtTime(1920, t0 + 0.045);
      g.gain.setValueAtTime(0.16, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1);
      o.connect(g);
      g.connect(v.out);
      o.start(t0);
      o.stop(t0 + 0.11);
      v.srcs.push(o);
    }

    if (!voiceEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(phrase);
      utt.rate = 1.14;
      utt.pitch = 0.84;
      utt.volume = Math.min(0.75, this.sfxVolume * 0.72);
      window.speechSynthesis.speak(utt);
    } catch (e) {}
  }

  getStats() {
    return {
      initialized: !!this.ctx,
      state: this.ctx ? this.ctx.state : "uninitialized",
      muted: this.muted,
      mood: this.mood,
      sfxVolume: this.sfxVolume,
      musicVolume: this.musicVolume,
      pool: {
        liveCount: this._pool.live.length,
        peakVoices: this._pool.peakVoices,
        admitted: this._pool.admitted,
        stolen: this._pool.stolen,
        rejected: this._pool.rejected,
      },
      recentEvents: this.eventsPlayed.slice(-20),
    };
  }
}
