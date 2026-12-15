/**
 * FFG runtime — 3d/rummikub_sfx.js  (ES module)
 * Procedural Rummikub sound effects (Web Audio, no asset files): the click-clack of a tile
 * set down, a lighter tick when one is picked up, the rustle of drawing, a soft buzz for a
 * move that is not allowed, a chime when a turn is played, a win / lose phrase.
 * Scaled by window.FFG.sfxVolume (the shell's Settings slider / mute). Every call is
 * wrapped so a missing or blocked AudioContext can never throw into the game.
 */
export function createRummikubSfx() {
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
    place(power) { run((t, v) => { const p = power || 1; tone(rnd(300, 360), t, 0.07, 0.34 * v * p, "triangle", 170); burst(t, 0.035, rnd(2600, 3400), 1.2, 0.3 * v * p); tone(rnd(1500, 1800), t, 0.018, 0.06 * v, "square"); }); },
    pick() { run((t, v) => { tone(rnd(900, 1050), t, 0.04, 0.10 * v, "triangle"); burst(t, 0.02, 3600, 1.4, 0.10 * v); }); },
    select() { run((t, v) => { tone(rnd(1180, 1280), t, 0.04, 0.12 * v, "triangle"); burst(t, 0.015, 3200, 1.4, 0.1 * v); }); },
    draw() { run((t, v) => { for (let i = 0; i < 4; i++) burst(t + i * 0.04, 0.05, rnd(1800, 3000), 0.8, 0.12 * v, "bandpass"); tone(rnd(220, 260), t + 0.15, 0.08, 0.25 * v, "sine", 140); }); },
    shuffle() { run((t, v) => { for (let i = 0; i < 14; i++) burst(t + i * 0.035, 0.05, rnd(1400, 3600), 0.7, (0.06 + Math.random() * 0.05) * v, "bandpass"); }); },
    bad() { run((t, v) => { tone(190, t, 0.16, 0.22 * v, "sawtooth", 130); tone(150, t + 0.1, 0.18, 0.18 * v, "sawtooth", 110); }); },
    turn() { run((t, v) => { tone(660, t, 0.18, 0.12 * v, "triangle"); tone(880, t + 0.09, 0.26, 0.12 * v, "triangle"); }); },
    meld() { run((t, v) => { [523.25, 659.25, 783.99].forEach((f, i) => tone(f, t + i * 0.06, 0.3, 0.13 * v, "triangle")); burst(t, 0.06, 2800, 1.2, 0.2 * v); }); },
    joker() { run((t, v) => { [659.25, 830.6, 987.77, 1318.5].forEach((f, i) => tone(f, t + i * 0.05, 0.34, 0.11 * v, "sine")); burst(t + 0.15, 0.25, 5200, 1.5, 0.05 * v, "highpass"); }); },
    end(win) { run((t, v) => { const n = win ? [392, 494, 587, 784] : [392, 349, 311, 262]; n.forEach((f, i) => tone(f, t + i * 0.16, 0.5, 0.17 * v, "triangle")); }); },
  };
}
