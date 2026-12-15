/**
 * FFG runtime — 3d/mahjong_sfx.js  (ES module)
 * Procedural mahjong-solitaire sound effects (Web Audio, no asset files): the dry clack of a tile being lifted, the
 * double clack + soft chime of a matched pair, a rattle for the shuffle, a muted knock for a blocked tile, a hint ping.
 * Scaled by window.FFG.sfxVolume (the shell's Settings slider / mute). Every call is wrapped so a missing or blocked
 * AudioContext can never throw into the game.
 */
export function createMahjongSfx() {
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
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.03);
  }
  function burst(t, dur, freq, q, gain, type) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type || "bandpass"; f.frequency.value = freq; f.Q.value = q || 0.9;
    const g = ctx.createGain(); g.gain.setValueAtTime(Math.max(0.0002, gain), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.2); s.stop(t + dur + 0.02);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function run(fn) { try { if (ensure()) fn(ctx.currentTime, vol()); } catch (e) {} }
  function clack(t, v, p, f) { tone(rnd(190, 240) * (f || 1), t, 0.07, 0.42 * v * p, "sine", 110); burst(t, 0.035, rnd(2400, 3300), 1.2, 0.34 * v * p); tone(rnd(1500, 1800), t, 0.02, 0.06 * v, "triangle"); }
  return {
    unlock() { ensure(); },
    select() { run((t, v) => { clack(t, v, 0.7, 1.15); }); },
    deselect() { run((t, v) => { tone(rnd(300, 330), t, 0.05, 0.16 * v, "sine", 220); burst(t, 0.02, 2600, 1.2, 0.1 * v); }); },
    blocked() { run((t, v) => { tone(rnd(96, 110), t, 0.1, 0.42 * v, "sine", 62); burst(t, 0.05, 700, 0.7, 0.18 * v, "lowpass"); }); },
    match() { run((t, v) => { clack(t, v, 1, 1); clack(t + 0.075, v, 0.9, 0.92); [784, 1175].forEach((f, i) => tone(f, t + 0.11 + i * 0.045, 0.34, 0.11 * v, "triangle")); burst(t + 0.14, 0.2, 5200, 1.4, 0.04 * v, "highpass"); }); },
    undo() { run((t, v) => { tone(520, t, 0.09, 0.14 * v, "triangle", 360); tone(390, t + 0.07, 0.11, 0.12 * v, "triangle", 280); clack(t + 0.02, v, 0.5, 1.1); }); },
    hint() { run((t, v) => { tone(988, t, 0.28, 0.13 * v, "sine"); tone(1480, t + 0.07, 0.34, 0.09 * v, "sine"); }); },
    shuffle() { run((t, v) => { for (let i = 0; i < 14; i++) { const tt = t + i * 0.038 + Math.random() * 0.018; burst(tt, 0.03, rnd(1300, 3200), 1.1, (0.2 - i * 0.008) * v); tone(rnd(180, 260), tt, 0.04, (0.12 - i * 0.004) * v, "sine", 120); } tone(rnd(150, 180), t + 0.6, 0.12, 0.3 * v, "sine", 90); }); },
    warn() { run((t, v) => { tone(392, t, 0.18, 0.16 * v, "triangle"); tone(311, t + 0.16, 0.26, 0.15 * v, "triangle"); }); },
    end(win) { run((t, v) => { const n = win ? [523, 659, 784, 1047, 1319] : [392, 349, 311, 262]; n.forEach((f, i) => tone(f, t + i * 0.15, 0.55, 0.16 * v, "triangle")); if (win) burst(t + 0.5, 0.6, 5500, 1.4, 0.05 * v, "highpass"); }); },
  };
}
