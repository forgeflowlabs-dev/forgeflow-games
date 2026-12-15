/**
 * FFG runtime - 3d/aether_sfx.js  (ES module)
 * Procedural sound effects for Aether Isles (Web Audio, no asset files): dice rattle, card deal / flip, build thunk,
 * citadel chord, trade chime, storm rumble + thunder, spirit whoosh, steal, relic shimmer, victory / defeat phrases.
 * Scaled by window.FFG.sfxVolume (the shell's Settings slider / mute). Every call is wrapped so a missing or blocked
 * AudioContext can never throw into the game.
 */
export function createAetherSfx() {
  let ctx = null, bus = null, noiseBuf = null;
  const log = [];
  function vol() { const v = (typeof window !== "undefined" && window.FFG && window.FFG.sfxVolume != null) ? window.FFG.sfxVolume : 1; return Math.max(0, Math.min(1, v)); }
  function ensure() {
    try {
      if (!ctx && typeof navigator !== "undefined" && navigator.userActivation && !navigator.userActivation.hasBeenActive) return false;   // no sound (and no autoplay warning) before the first click or tap
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        bus = ctx.createDynamicsCompressor(); bus.threshold.value = -14; bus.ratio.value = 4; bus.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.2), ctx.sampleRate);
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
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  function sweep(t, dur, f0, f1, gain, q) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = q || 0.7; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function run(name, fn) { log.push(name); if (log.length > 60) log.shift(); try { if (ensure()) fn(ctx.currentTime, vol()); } catch (e) {} }
  const chord = (t, v, notes, dur, g, type) => notes.forEach((f, i) => tone(f, t + i * 0.045, dur, g * v, type || "triangle"));
  return {
    unlock() { ensure(); },
    log() { return log.slice(); },
    /** dice rattling in a cup and landing */
    dice() { run("dice", (t, v) => { for (let i = 0; i < 9; i++) { const tt = t + i * 0.065 + Math.random() * 0.02; burst(tt, 0.04, rnd(1400, 3200), 1.4, (0.1 + 0.02 * i) * v, "highpass"); tone(rnd(300, 460), tt, 0.03, 0.06 * v, "square", 200); } burst(t + 0.62, 0.07, 800, 0.9, 0.3 * v); tone(190, t + 0.62, 0.09, 0.3 * v, "sine", 100); }); },
    /** a card dealt into the hand */
    deal() { run("deal", (t, v) => { sweep(t, 0.09, 1800, 4200, 0.13 * v, 1.1); tone(rnd(600, 720), t + 0.07, 0.05, 0.05 * v, "triangle"); }); },
    flip() { run("flip", (t, v) => { sweep(t, 0.12, 900, 3000, 0.16 * v); tone(rnd(900, 1100), t + 0.1, 0.07, 0.07 * v, "triangle"); }); },
    select() { run("select", (t, v) => { tone(rnd(1180, 1280), t, 0.04, 0.08 * v, "triangle"); burst(t, 0.015, 3200, 1.4, 0.07 * v); }); },
    error() { run("error", (t, v) => { tone(160, t, 0.12, 0.2 * v, "square", 110); tone(130, t + 0.1, 0.14, 0.18 * v, "square", 90); }); },
    /** a bridge laid: wooden thunk */
    road() { run("road", (t, v) => { tone(rnd(150, 180), t, 0.1, 0.5 * v, "sine", 80); burst(t, 0.05, rnd(900, 1300), 0.8, 0.3 * v); burst(t + 0.05, 0.03, 2800, 1.2, 0.12 * v, "highpass"); }); },
    /** an outpost raised */
    settle() { run("settle", (t, v) => { tone(rnd(120, 140), t, 0.16, 0.6 * v, "sine", 62); burst(t, 0.07, rnd(700, 1000), 0.7, 0.34 * v); chord(t + 0.1, v, [523, 659, 784], 0.34, 0.1); }); },
    /** a crystal citadel: deeper thunk and a bright open chord */
    city() { run("city", (t, v) => { tone(95, t, 0.22, 0.7 * v, "sine", 50); burst(t, 0.09, 600, 0.7, 0.4 * v); chord(t + 0.1, v, [392, 494, 587, 784, 988], 0.7, 0.11); tone(1568, t + 0.38, 0.5, 0.05 * v, "sine"); }); },
    /** production sparkle: one soft bell per card batch */
    gain() { run("gain", (t, v) => { tone(rnd(1040, 1240), t, 0.22, 0.06 * v, "sine"); tone(rnd(1560, 1860), t + 0.05, 0.2, 0.035 * v, "sine"); }); },
    trade() { run("trade", (t, v) => { [784, 988, 1175].forEach((f, i) => tone(f, t + i * 0.07, 0.25, 0.1 * v, "triangle")); burst(t, 0.03, 4200, 1.5, 0.06 * v, "highpass"); }); },
    bank() { run("bank", (t, v) => { tone(660, t, 0.14, 0.09 * v, "triangle"); tone(880, t + 0.08, 0.2, 0.09 * v, "triangle"); }); },
    /** a 7: low rumble + thunder crack */
    storm() { run("storm", (t, v) => { sweep(t, 1.1, 180, 70, 0.55 * v, 0.5); burst(t + 0.15, 0.6, 120, 0.4, 0.35 * v, "lowpass"); burst(t + 0.38, 0.09, 3000, 0.9, 0.5 * v, "highpass"); tone(55, t + 0.4, 0.8, 0.45 * v, "sine", 38); }); },
    whoosh() { run("whoosh", (t, v) => { sweep(t, 0.7, 300, 2600, 0.22 * v, 0.9); tone(220, t, 0.5, 0.05 * v, "sine", 520); }); },
    steal() { run("steal", (t, v) => { sweep(t, 0.16, 2400, 700, 0.14 * v); tone(330, t + 0.08, 0.1, 0.1 * v, "triangle", 240); }); },
    relic() { run("relic", (t, v) => { [659, 784, 988, 1319, 1568].forEach((f, i) => tone(f, t + i * 0.06, 0.55, 0.075 * v, "sine")); sweep(t, 0.4, 600, 5000, 0.08 * v, 1.2); }); },
    current() { run("current", (t, v) => { sweep(t, 0.9, 400, 1800, 0.14 * v, 0.8); [523, 784].forEach((f, i) => tone(f, t + 0.2 + i * 0.12, 0.5, 0.07 * v, "sine")); }); },
    turn() { run("turn", (t, v) => { tone(880, t, 0.1, 0.08 * v, "triangle"); tone(1175, t + 0.09, 0.16, 0.08 * v, "triangle"); }); },
    hint() { run("hint", (t, v) => { tone(880, t, 0.12, 0.09 * v, "triangle"); tone(1175, t + 0.08, 0.16, 0.08 * v, "triangle"); }); },
    award() { run("award", (t, v) => { [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.09, 0.4, 0.1 * v, "triangle")); }); },
    end(win) { run(win ? "win" : "lose", (t, v) => { const n = win ? [392, 494, 587, 784, 988, 1175] : [392, 349, 311, 262]; n.forEach((f, i) => tone(f, t + i * 0.16, 0.6, 0.15 * v, "triangle")); if (win) chord(t + 1.0, v, [523, 659, 784, 1047], 1.2, 0.1); }); },
  };
}
