/**
 * FFG runtime — 3d/elysium_sfx.js  (ES module)
 * Procedural sound effects for Elysium Realms (Web Audio, no asset files): a stone tile set down, a tile rotating, a tile
 * drawn from the bag, a Guardian / follower placed, a feature-complete chime (rises with the size of the feature), a score
 * tick, the Awaken shimmer, a Guardian tier-up fanfare, a Wanderer whoosh, an error buzz, and win / lose phrases.
 * Scaled by window.FFG.sfxVolume (the shell's Settings slider / mute). Every call is wrapped so a missing or blocked
 * AudioContext can never throw into the game.
 */
export function createElysiumSfx() {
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
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.03);
  }
  function burst(t, dur, freq, q, gain, type) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type || "bandpass"; f.frequency.value = freq; f.Q.value = q || 0.9;
    const g = ctx.createGain(); g.gain.setValueAtTime(Math.max(0.0002, gain), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.02);
  }
  function sweep(t, dur, f0, f1, gain) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 0.7; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.02);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];   // C major pentatonic-ish ladder
  function run(fn) { try { if (ensure()) fn(ctx.currentTime, vol()); } catch (e) {} }
  return {
    unlock() { ensure(); },
    /** a stone tile set down on the realm */
    place() { run((t, v) => { tone(rnd(120, 150), t, 0.12, 0.5 * v, "sine", 70); burst(t, 0.05, rnd(700, 1000), 0.9, 0.3 * v); burst(t, 0.03, 2800, 1.2, 0.2 * v, "highpass"); tone(rnd(900, 1100), t + 0.02, 0.1, 0.06 * v, "triangle"); }); },
    rotate() { run((t, v) => { tone(rnd(1000, 1080), t, 0.05, 0.1 * v, "triangle"); burst(t, 0.03, 2200, 1.3, 0.1 * v); }); },
    draw() { run((t, v) => { sweep(t, 0.16, 500, 1600, 0.16 * v); tone(rnd(300, 340), t + 0.1, 0.05, 0.1 * v, "triangle"); }); },
    select() { run((t, v) => { tone(rnd(1180, 1280), t, 0.04, 0.1 * v, "triangle"); }); },
    /** a follower or Guardian set down on a feature */
    piece(guardian) { run((t, v) => { tone(guardian ? 196 : 262, t, 0.1, 0.4 * v, "sine", guardian ? 120 : 160); burst(t, 0.03, 1500, 1, 0.22 * v, "lowpass"); if (guardian) { tone(784, t + 0.06, 0.28, 0.08 * v, "triangle"); tone(1175, t + 0.12, 0.3, 0.06 * v, "triangle"); } }); },
    recall() { run((t, v) => { sweep(t, 0.2, 1500, 500, 0.14 * v); }); },
    /** a road / city / temple finished: arpeggio length follows its size (n tiles) */
    complete(n) { run((t, v) => { const k = Math.max(3, Math.min(8, 2 + (n | 0))); for (let i = 0; i < k; i++) tone(NOTES[i], t + i * 0.07, 0.42, 0.14 * v, "triangle"); tone(NOTES[0] / 2, t, 0.6, 0.2 * v, "sine"); }); },
    tick(i) { run((t, v) => { tone(660 + Math.min(12, i | 0) * 40, t, 0.05, 0.1 * v, "square"); }); },
    /** an Awakening (pure affinity): a sparkling glide */
    awaken() { run((t, v) => { for (let i = 0; i < 9; i++) tone(rnd(1400, 2800) + i * 100, t + i * 0.045, 0.3, 0.06 * v, "sine"); tone(392, t, 0.7, 0.14 * v, "sine"); tone(587, t + 0.05, 0.7, 0.12 * v, "sine"); tone(784, t + 0.1, 0.8, 0.12 * v, "sine"); }); },
    tierUp() { run((t, v) => { [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.09, 0.4, 0.15 * v, "triangle")); burst(t + 0.4, 0.3, 4000, 1, 0.05 * v, "highpass"); }); },
    wanderer() { run((t, v) => { sweep(t, 0.55, 300, 2200, 0.2 * v); tone(330, t + 0.2, 0.5, 0.1 * v, "triangle"); tone(495, t + 0.28, 0.5, 0.1 * v, "triangle"); }); },
    mulligan() { run((t, v) => { tone(260, t, 0.16, 0.18 * v, "sawtooth", 150); burst(t, 0.08, 500, 1, 0.12 * v); }); },
    error() { run((t, v) => { tone(160, t, 0.14, 0.22 * v, "sawtooth", 110); }); },
    hint() { run((t, v) => { tone(880, t, 0.12, 0.09 * v, "triangle"); tone(1175, t + 0.08, 0.16, 0.08 * v, "triangle"); }); },
    end(win) { run((t, v) => { const n = win ? [392, 494, 587, 784, 988] : [392, 349, 311, 262]; n.forEach((f, i) => tone(f, t + i * 0.16, 0.55, 0.17 * v, "triangle")); }); },
  };
}
