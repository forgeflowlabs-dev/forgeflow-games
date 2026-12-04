/**
 * FFG runtime — 3d/backgammon_sfx.js  (ES module)
 * Procedural board-game sound effects (Web Audio, no asset files): a wooden "tock"
 * when a piece is set down, a heavier clack + thud for captures, a falling-piece
 * knock, castling double-tap, a rising chime for promotion, a check sting.
 * Scaled by window.FFG.sfxVolume (the shell's Settings slider / mute). Every call is
 * wrapped so a missing or blocked AudioContext can never throw into the game.
 */
export function createBackgammonSfx() {
  let ctx = null, bus = null, noiseBuf = null;

  function vol() { const v = (typeof window !== "undefined" && window.FFG && window.FFG.sfxVolume != null) ? window.FFG.sfxVolume : 1; return Math.max(0, Math.min(1, v)); }
  function ensure() {
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        bus = ctx.createDynamicsCompressor(); bus.threshold.value = -14; bus.ratio.value = 4;
        bus.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.4), ctx.sampleRate);
        const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === "suspended") ctx.resume();
      return vol() > 0;
    } catch (e) { return false; }
  }
  function tone(freq, t, dur, gain, type, endFreq) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || "sine"; o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.03);
  }
  function burst(t, dur, freq, q, gain, type) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type || "bandpass"; f.frequency.value = freq; f.Q.value = q || 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, gain), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.2); s.stop(t + dur + 0.02);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function run(fn) { try { if (ensure()) fn(ctx.currentTime, vol()); } catch (e) {} }

  return {
    unlock() { ensure(); },
    place(power) { run((t, v) => { const p = power || 1; tone(rnd(150, 185), t, 0.11, 0.5 * v * p, "sine", 85); burst(t, 0.04, rnd(2000, 2700), 1.1, 0.34 * v * p); tone(rnd(780, 900), t, 0.025, 0.07 * v, "triangle"); }); },
    capture(power) { run((t, v) => { const p = power || 1; tone(rnd(95, 120), t, 0.2, 0.8 * v * p, "sine", 55); burst(t, 0.1, rnd(1100, 1500), 0.7, 0.5 * v * p, "lowpass"); burst(t + 0.025, 0.05, 2600, 1.2, 0.3 * v); tone(rnd(160, 190), t + 0.045, 0.1, 0.35 * v, "sine", 90); }); },
    fall(power) { run((t, v) => { const p = power || 1; tone(rnd(70, 90), t, 0.22, 0.6 * v * p, "sine", 45); burst(t, 0.12, 900, 0.6, 0.32 * v * p, "lowpass"); }); },
    castle() { run((t, v) => { tone(165, t, 0.1, 0.45 * v, "sine", 90); burst(t, 0.04, 2300, 1.1, 0.3 * v); tone(145, t + 0.13, 0.1, 0.45 * v, "sine", 82); burst(t + 0.13, 0.04, 2100, 1.1, 0.3 * v); }); },
    promote() { run((t, v) => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, t + i * 0.07, 0.38, 0.16 * v, "triangle")); burst(t + 0.2, 0.3, 5200, 1.5, 0.05 * v, "highpass"); }); },
    check() { run((t, v) => { tone(880, t, 0.16, 0.18 * v, "square", 820); tone(660, t + 0.12, 0.2, 0.16 * v, "square", 600); }); },
    select() { run((t, v) => { tone(rnd(1180, 1280), t, 0.04, 0.12 * v, "triangle"); burst(t, 0.015, 3200, 1.4, 0.1 * v); }); },
    roll() { run((t, v) => { for (let i = 0; i < 9; i++) { const tt = t + i * 0.055 + Math.random() * 0.02; burst(tt, 0.03, rnd(1500, 3200), 1.3, (0.22 - i * 0.015) * v); tone(rnd(520, 760), tt, 0.03, (0.09 - i * 0.006) * v, "triangle"); } tone(rnd(140, 170), t + 0.52, 0.12, 0.35 * v, "sine", 85); burst(t + 0.52, 0.04, 2200, 1.1, 0.3 * v); }); },
    land() { run((t, v) => { tone(rnd(160, 200), t, 0.09, 0.3 * v, "sine", 90); burst(t, 0.03, rnd(2200, 3000), 1.2, 0.22 * v); }); },
    cube() { run((t, v) => { tone(rnd(190, 230), t, 0.14, 0.5 * v, "sine", 95); burst(t, 0.05, 1700, 0.9, 0.34 * v); tone(rnd(880, 990), t + 0.04, 0.2, 0.1 * v, "triangle"); }); },
    end(win) { run((t, v) => { const n = win ? [392, 494, 587, 784] : [392, 349, 311, 262]; n.forEach((f, i) => tone(f, t + i * 0.16, 0.5, 0.17 * v, "triangle")); }); },
  };
}
