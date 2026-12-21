/**
 * FFG runtime - 3d/pk_sfx.js (ES module). Procedural Poker sound effects (Web Audio, no sample files, no licences):
 * card slide / flip / deal / shuffle riffle, chip clack / stack / throw, UI click / select / error, turn ping,
 * win / big win / lose / push, straight-flush fanfare. Scaled by window.FFG.sfxVolume (Settings slider and the page mute).
 * Every call is wrapped so a blocked AudioContext can never throw into the game.
 */
// sounds that belong to the table (cards, chips, results).  They play only while a hand is really on (tableLive());
// the title scene deals cards behind the menu, and there the owner wants ONLY the music.  UI feedback (click / select / error) is not gated.
const UI_SOUNDS = new Set(["click", "select", "error"]);
export function createSfx() {
  let ctx = null, bus = null, noiseBuf = null, muted = false, tableLive = () => true; const played = {};
  const vol = () => Math.max(0, Math.min(1, (typeof window !== "undefined" && window.FFG && window.FFG.sfxVolume != null) ? window.FFG.sfxVolume : 1));
  function ensure() {
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(ctx.destination);
        bus = ctx.createGain(); bus.gain.value = 0.9; bus.connect(comp);
        noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
        const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === "suspended") ctx.resume();
      return !muted && vol() > 0;
    } catch (e) { return false; }
  }
  const T0 = () => ctx.currentTime + 0.005;
  function tone(freq, t, dur, gain, type, endFreq) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || "sine"; o.frequency.setValueAtTime(freq, t); if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    const gv = gain * vol(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gv), t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.03);
  }
  function burst(t, dur, freq, q, gain, type, f1) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; const f = ctx.createBiquadFilter(); f.type = type || "bandpass"; f.frequency.setValueAtTime(freq, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur); f.Q.value = q || 0.9;
    const g = ctx.createGain(), gv = gain * vol(); g.gain.setValueAtTime(Math.max(0.0002, gv), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.02);
  }
  // every sound goes through run(name, fn): the table gate first, then the count (tests read it), then the audio graph
  const run = (name, fn) => { try { if (!UI_SOUNDS.has(name) && !tableLive()) return; played[name] = (played[name] || 0) + 1; if (ensure()) fn(T0()); } catch (e) { /* never throw into the game */ } };
  const api = {
    unlock() { try { ensure(); } catch (e) { /* */ } },
    setMuted(m) { muted = !!m; },
    isMuted() { return muted || vol() <= 0; },
    /** fn() -> true while a hand is in play; table sounds are silent otherwise (menu title scene, lobby) */
    setTableLive(fn) { tableLive = typeof fn === "function" ? fn : () => true; },
    counts() { return Object.assign({}, played); },
    resetCounts() { for (const k of Object.keys(played)) delete played[k]; },
    cardSlide() { run("cardSlide", (t) => { burst(t, 0.16, 3200, 0.8, 0.22, "bandpass", 1100); burst(t + 0.1, 0.04, 900, 1.2, 0.15, "lowpass"); }); },
    cardFlip() { run("cardFlip", (t) => { burst(t, 0.05, 4200, 1.4, 0.2, "highpass"); tone(190, t, 0.07, 0.12, "triangle", 120); burst(t + 0.07, 0.05, 2400, 1.2, 0.1); }); },
    cardDeal() { run("cardDeal", (t) => { burst(t, 0.13, 2800, 0.9, 0.2, "bandpass", 900); burst(t + 0.115, 0.035, 1500, 2, 0.12); }); },
    shuffle() { run("shuffle", (t) => { for (let i = 0; i < 14; i++) burst(t + i * 0.045 + Math.random() * 0.01, 0.05, 2400 + Math.random() * 1600, 1.1, 0.07 + i % 3 * 0.015, "bandpass"); }); },
    chip(n) { run("chip", (t) => { const k = Math.max(1, Math.min(4, n || 1)); for (let i = 0; i < k; i++) { const tt = t + i * (0.045 + Math.random() * 0.02); const f = 2100 + Math.random() * 900; burst(tt, 0.035, f * 1.7, 4, 0.22, "bandpass"); tone(f, tt, 0.06, 0.1, "sine", f * 0.8); } }); },
    chipStack() { run("chipStack", (t) => { for (let i = 0; i < 6; i++) { const tt = t + i * 0.05; burst(tt, 0.03, 3800 + i * 160, 4, 0.18, "bandpass"); tone(1900 + i * 90, tt, 0.05, 0.07, "sine"); } }); },
    chipThrow() { run("chipThrow", (t) => { burst(t, 0.2, 700, 0.8, 0.1, "bandpass", 2600); }); },
    click() { run("click", (t) => { tone(880, t, 0.05, 0.08, "triangle", 620); burst(t, 0.02, 3000, 2, 0.05); }); },
    select() { run("select", (t) => { tone(660, t, 0.07, 0.09, "sine"); tone(990, t + 0.05, 0.08, 0.07, "sine"); }); },
    error() { run("error", (t) => { tone(160, t, 0.18, 0.12, "sawtooth", 110); }); },
    turn() { run("turn", (t) => { tone(784, t, 0.12, 0.07, "sine"); tone(1175, t + 0.09, 0.2, 0.06, "sine"); }); },
    /** low-time warning: one short, dry clock tick (a table sound: silent on the menu, follows the sfx volume and mute) */
    tick() { run("tick", (t) => { burst(t, 0.03, 5200, 6, 0.2, "bandpass"); tone(1320, t, 0.045, 0.07, "square", 900); }); },
    bell() { run("bell", (t) => { tone(1568, t, 0.9, 0.08, "sine"); tone(3136 * 0.99, t, 0.5, 0.03, "sine"); }); },
    win() { run("win", (t) => { [523, 659, 784].forEach((f, i) => tone(f, t + i * 0.09, 0.4, 0.1, "triangle")); tone(1047, t + 0.28, 0.6, 0.09, "sine"); }); },
    bigWin() { run("bigWin", (t) => { [523, 659, 784, 1047, 1319].forEach((f, i) => { tone(f, t + i * 0.08, 0.6, 0.11, "triangle"); tone(f * 2, t + i * 0.08 + 0.02, 0.3, 0.03, "sine"); }); for (let i = 0; i < 8; i++) { burst(t + 0.2 + i * 0.07, 0.03, 4200, 4, 0.15); } }); },
    fanfare() { run("fanfare", (t) => { [392, 523, 659, 784, 1047].forEach((f, i) => { tone(f, t + i * 0.11, 0.55, 0.11, "square"); tone(f * 0.5, t + i * 0.11, 0.55, 0.07, "triangle"); }); tone(1319, t + 0.6, 1.1, 0.1, "sine"); }); },
    lose() { run("lose", (t) => { [330, 262, 196].forEach((f, i) => tone(f, t + i * 0.14, 0.5, 0.1, "triangle", f * 0.95)); }); },
    push() { run("push", (t) => { tone(440, t, 0.14, 0.08, "sine"); tone(440, t + 0.18, 0.14, 0.08, "sine"); }); },
    check() { run("check", (t) => { tone(150, t, 0.07, 0.16, "triangle", 90); burst(t, 0.04, 700, 1.5, 0.2, "lowpass"); tone(150, t + 0.12, 0.07, 0.13, "triangle", 90); burst(t + 0.12, 0.04, 700, 1.5, 0.16, "lowpass"); }); },
    allIn() { run("allIn", (t) => { for (let i = 0; i < 10; i++) { burst(t + i * 0.04, 0.04, 3000 + i * 150, 4, 0.18, "bandpass"); tone(1700 + i * 110, t + i * 0.04, 0.06, 0.06, "sine"); } tone(220, t, 0.5, 0.1, "triangle", 330); }); },
    fold() { run("fold", (t) => { burst(t, 0.25, 1800, 0.6, 0.12, "bandpass", 500); }); },
  };
  return api;
}
