// Thronedrift — adaptive music layers. The three stock beds (music.js) carry the
// melody; this procedural WebAudio layer sits UNDER them and follows the fight:
//   intensity 0..1  ->  pulse kick, offbeat tom, hi-hat ticks (more layers as it rises)
//   danger    0..1  ->  low detuned drone + heartbeat when hearts are low
// Everything is synthesized (no asset files). Scheduling is a look-ahead timer on
// the shared AudioContext, so it keeps time even when frames stall.
import { audioGraph } from "./audio.js";

const BPM = 96, STEP = 60 / BPM / 4;     // 16th-note grid
export const MusicLayers = {
  intensity: 0, danger: 0, _i: 0, _d: 0, on: true, started: false, _step: 0, _next: 0, _timer: null, _drone: null, volume: 0.5,

  start() {
    if (this.started) return;
    const g = audioGraph(); if (!g) return;
    this.g = g; this.started = true;
    const c = g.ctx;
    this._bus = c.createGain(); this._bus.gain.value = 0; this._bus.connect(g.out);
    // drone: two detuned saws through a lowpass, only audible with danger
    this._droneGain = c.createGain(); this._droneGain.gain.value = 0;
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 220;
    for (const [f, d] of [[55, -6], [55.7, 7]]) { const o = c.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = d; o.connect(lp); o.start(); }
    lp.connect(this._droneGain); this._droneGain.connect(this._bus);
    this._next = c.currentTime + 0.1;
    this._timer = setInterval(() => this._sched(), 40);
  },

  setLevels(intensity, danger) { this.intensity = Math.max(0, Math.min(1, intensity)); this.danger = Math.max(0, Math.min(1, danger)); },
  setEnabled(on) { this.on = !!on; },
  setVolume(v) { this.volume = v; },

  _sched() {
    const g = this.g; if (!g) return;
    const c = g.ctx;
    // smooth the control signals + master bus level
    this._i += (this.intensity - this._i) * 0.08; this._d += (this.danger - this._d) * 0.08;
    const lvl = this.on ? 0.55 * (0.4 + this.volume) : 0;
    this._bus.gain.setTargetAtTime(lvl, c.currentTime, 0.2);
    this._droneGain.gain.setTargetAtTime(this._d * 0.2, c.currentTime, 0.4);
    if (c.state !== "running") return;
    while (this._next < c.currentTime + 0.15) { this._play(this._step, this._next); this._next += STEP; this._step = (this._step + 1) % 16; }
  },

  _play(step, t) {
    const i = this._i, d = this._d, c = this.g.ctx;
    const hit = (freq, dur, vol, type = "sine", slide = 0) => {
      const o = c.createOscillator(), a = c.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
      a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(a); a.connect(this._bus); o.start(t); o.stop(t + dur + 0.02);
    };
    const tick = (vol, freq) => {
      const len = Math.floor(c.sampleRate * 0.04), b = c.createBuffer(1, len, c.sampleRate), ch = b.getChannelData(0);
      for (let k = 0; k < len; k++) ch[k] = (Math.random() * 2 - 1) * (1 - k / len);
      const s = c.createBufferSource(); s.buffer = b;
      const f = c.createBiquadFilter(); f.type = "highpass"; f.frequency.value = freq;
      const a = c.createGain(); a.gain.value = vol;
      s.connect(f); f.connect(a); a.connect(this._bus); s.start(t);
    };
    if (i > 0.18 && (step === 0 || step === 8)) hit(110, 0.22, 0.5 * Math.min(1, i * 1.4), "sine", -70);                 // kick
    if (i > 0.45 && (step === 6 || step === 14)) hit(150, 0.12, 0.28 * i, "triangle", -60);                              // tom
    if (i > 0.35 && step % 2 === 0) tick(0.07 + 0.1 * i, 6500);                                                          // hat
    if (i > 0.7 && step % 4 === 2) tick(0.1, 3800);                                                                      // off-beat shaker
    if (d > 0.2 && (step === 0 || step === 3)) hit(62, 0.18, 0.5 * d, "sine", -20);                                      // heartbeat
  },
};
