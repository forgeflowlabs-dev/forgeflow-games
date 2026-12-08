/**
 * FFG runtime — 3d/dominoes_sfx.js  (ES module)
 * Procedural tabletop sound effects (Web Audio, no asset files): the hard "clack" of a bone tile set on the table,
 * a soft slide, a draw from the boneyard, a shuffle of face-down tiles, a double knock for a pass, a select tick and
 * win / lose phrases. Scaled by window.FFG.sfxVolume (the shell's Settings slider / mute). Every call is wrapped so a
 * missing or blocked AudioContext can never throw into the game.
 */
export function createDominoesSfx() {
  let ctx = null, bus = null, noiseBuf = null;
  function vol() { const v = (typeof window !== "undefined" && window.FFG && window.FFG.sfxVolume != null) ? window.FFG.sfxVolume : 1; return Math.max(0, Math.min(1, v)); }
  function ensure() {
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        bus = ctx.createDynamicsCompressor(); bus.threshold.value = -14; bus.ratio.value = 4; bus.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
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
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.03);
  }
  function burst(t, dur, freq, q, gain, type) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type || "bandpass"; f.frequency.value = freq; f.Q.value = q || 0.9;
    const g = ctx.createGain(); g.gain.setValueAtTime(Math.max(0.0002, gain), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.02);
  }
  function sweep(t, dur, f0, f1, gain) {   // filtered noise that glides: a tile sliding on cloth
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 0.7; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.02);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function run(fn) { try { if (ensure()) fn(ctx.currentTime, vol()); } catch (e) {} }
  return {
    unlock() { ensure(); },
    /** a tile set down on the table (power 0..1.3) */
    place(power) { run((t, v) => { const p = power || 1; tone(rnd(190, 230), t, 0.07, 0.45 * v * p, "sine", 110); burst(t, 0.03, rnd(2600, 3400), 1.2, 0.42 * v * p, "highpass"); burst(t, 0.05, rnd(900, 1300), 0.8, 0.26 * v * p); tone(rnd(1500, 1800), t, 0.02, 0.07 * v, "triangle"); }); },
    slide() { run((t, v) => { sweep(t, 0.16, rnd(900, 1200), rnd(2200, 2800), 0.16 * v); }); },
    draw() { run((t, v) => { sweep(t, 0.1, 700, 1500, 0.14 * v); tone(rnd(160, 190), t + 0.1, 0.06, 0.28 * v, "sine", 100); burst(t + 0.1, 0.025, 2400, 1.1, 0.24 * v, "highpass"); }); },
    shuffle() { run((t, v) => { for (let i = 0; i < 12; i++) { const tt = t + i * 0.07 + Math.random() * 0.025; burst(tt, 0.05, rnd(900, 2400), 0.8, 0.12 * v); if (i % 3 === 0) tone(rnd(150, 200), tt, 0.03, 0.08 * v, "sine", 100); } }); },
    knock() { run((t, v) => { for (let i = 0; i < 2; i++) { tone(rnd(110, 130), t + i * 0.16, 0.1, 0.55 * v, "sine", 70); burst(t + i * 0.16, 0.04, 1500, 0.9, 0.3 * v, "lowpass"); } }); },
    select() { run((t, v) => { tone(rnd(1180, 1280), t, 0.04, 0.1 * v, "triangle"); burst(t, 0.015, 3200, 1.4, 0.09 * v); }); },
    hint() { run((t, v) => { tone(880, t, 0.12, 0.09 * v, "triangle"); tone(1175, t + 0.08, 0.16, 0.08 * v, "triangle"); }); },
    end(win) { run((t, v) => { const n = win ? [392, 494, 587, 784] : [392, 349, 311, 262]; n.forEach((f, i) => tone(f, t + i * 0.16, 0.5, 0.17 * v, "triangle")); }); },
  };
}
