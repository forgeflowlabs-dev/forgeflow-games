/**
 * FFG runtime — 3d/ffg_boardmusic.js  (ES module, one copy per board game)
 *
 * Procedural, per-game music for the board games. No audio files, no licences: every sound is synthesised with Web Audio.
 * Each game has its OWN composition (key, scale, chord progression, tempo, instruments, rhythm) in two moods:
 *     "menu" — calm, sparse, slower  (title screen / pause menu)
 *     "play" — fuller, with rhythm and a melody (during a game)
 * and a deterministic-but-evolving generator (seeded per bar, phrases repeat every 2 cycles, new layers enter as the
 * piece goes round) so it does not sound like a 20-second loop.
 *
 *   const music = createGameMusic("backgammon", getVolume01);   // game key: checkers|backgammon|chess|dominoes|mahjong|rummikub
 *   music.armOnGesture();   // starts as soon as the browser allows audio (first click / key / touch)
 *   music.setMode("menu" | "play");  music.start(); music.stop(); music.setVolume(v);
 *
 * The scheduler is separate from the context so tests can render a score offline:
 *   renderScore(offlineCtx, offlineCtx.destination, "dominoes", "play", seconds)
 * Everything is wrapped so a missing/blocked AudioContext never throws into the game.
 */

const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
function mkRng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ── synth rig ─────────────────────────────────────────────────────────────────
function makeCore(ctx) {
  const sr = ctx.sampleRate;
  const noise = ctx.createBuffer(1, sr * 2, sr);
  const d = noise.getChannelData(0); const r = mkRng(7); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
  // soft hall impulse: decaying stereo noise, darkening with time
  const len = Math.floor(sr * 2.6), ir = ctx.createBuffer(2, len, sr), rr = mkRng(11);
  for (let ch = 0; ch < 2; ch++) {
    const dd = ir.getChannelData(ch); let lp = 0;
    for (let i = 0; i < len; i++) { const x = i / len, a = Math.pow(1 - x, 2.6); lp += (((rr() * 2 - 1) * a) - lp) * (0.55 - 0.45 * x); dd[i] = lp * 1.6; }
  }
  return { ctx, noise, ir };
}
function makeRig(c, dest) {
  const ctx = c.ctx;
  const trackGain = ctx.createGain(); trackGain.gain.value = 1; trackGain.connect(dest);
  const conv = ctx.createConvolver(); conv.buffer = c.ir;
  const wetOut = ctx.createGain(); wetOut.gain.value = 0.9; conv.connect(wetOut); wetOut.connect(trackGain);
  const dry = ctx.createGain(); dry.gain.value = 1; dry.connect(trackGain);
  return { trackGain, out: { dry, wet: conv } };
}
function finish(c, out, node, wet) {
  node.connect(out.dry);
  if (wet) { const s = c.ctx.createGain(); s.gain.value = wet; node.connect(s); s.connect(out.wet); }
}
function noiseSrc(c, t, dur) { const s = c.ctx.createBufferSource(); s.buffer = c.noise; s.loop = true; s.start(t, Math.random() * 1.5); s.stop(t + dur); return s; }
function env(g, t, peak, att, len) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + att); g.gain.exponentialRampToValueAtTime(0.0002, t + len); }
function osc(c, type, f, t, stop) { const o = c.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.start(t); o.stop(stop); return o; }

const INST = {
  piano(c, out, t, f, dur, v, o) {
    const ctx = c.ctx, lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = Math.min(9000, f * 6 + 900);
    const g = ctx.createGain(); lp.connect(g);
    const len = Math.min(4.2, 0.9 + dur * 1.1) * (f < 200 ? 1.35 : 1);
    env(g, t, 0.26 * v, 0.006, len);
    [[1, 1], [2, 0.42], [3, 0.2], [4, 0.09], [5, 0.04]].forEach(([k, a]) => {
      const os = osc(c, "sine", f * k * (1 + 0.00028 * k * k), t, t + len + 0.05);
      const pg = ctx.createGain(); pg.gain.setValueAtTime(a, t); pg.gain.exponentialRampToValueAtTime(a * 0.04, t + len / (1 + 0.6 * (k - 1)));
      os.connect(pg); pg.connect(lp);
    });
    const hn = noiseSrc(c, t, 0.05), hb = ctx.createBiquadFilter(); hb.type = "bandpass"; hb.frequency.value = clamp(f * 4, 1200, 5000);
    const hg = ctx.createGain(); env(hg, t, 0.035 * v, 0.002, 0.04); hn.connect(hb); hb.connect(hg); hg.connect(g);
    finish(c, out, g, (o && o.wet) != null ? o.wet : 0.26);
  },
  epiano(c, out, t, f, dur, v, o) {
    const ctx = c.ctx, g = ctx.createGain(), len = Math.min(3, 0.8 + dur * 1.0);
    env(g, t, 0.24 * v, 0.004, len);
    [[1, 1, 0], [1, 0.55, 4], [2, 0.3, -3], [4, 0.1, 0]].forEach(([k, a, det], i) => {
      const os = osc(c, "sine", f * k, t, t + len + 0.05); os.detune.value = det;
      const pg = ctx.createGain(); pg.gain.setValueAtTime(a, t); pg.gain.exponentialRampToValueAtTime(a * (i === 3 ? 0.01 : 0.1), t + len * (i === 3 ? 0.18 : 0.85));
      os.connect(pg); pg.connect(g);
    });
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3800; g.connect(lp);
    finish(c, out, lp, (o && o.wet) != null ? o.wet : 0.3);
  },
  marimba(c, out, t, f, dur, v, o) {
    const ctx = c.ctx, g = ctx.createGain(), len = clamp(0.5 + 80 / f, 0.35, 1.2);
    env(g, t, 0.3 * v, 0.003, len);
    [[1, 1, 1], [3.93, 0.3, 0.13], [9.9, 0.08, 0.05]].forEach(([k, a, dl]) => {
      const os = osc(c, "sine", f * k, t, t + len + 0.05), pg = ctx.createGain();
      pg.gain.setValueAtTime(a, t); pg.gain.exponentialRampToValueAtTime(a * 0.02, t + len * dl + 0.02); os.connect(pg); pg.connect(g);
    });
    finish(c, out, g, (o && o.wet) != null ? o.wet : 0.28);
  },
  vibes(c, out, t, f, dur, v, o) {
    const ctx = c.ctx, g = ctx.createGain(), len = Math.min(2.6, 1.0 + dur);
    env(g, t, 0.22 * v, 0.004, len);
    const lfo = osc(c, "sine", 5.2, t, t + len + 0.05), lg = ctx.createGain(); lg.gain.value = 0.05 * v; lfo.connect(lg); lg.connect(g.gain);
    [[1, 1], [4, 0.14]].forEach(([k, a], i) => {
      const os = osc(c, "sine", f * k, t, t + len + 0.05), pg = ctx.createGain();
      pg.gain.setValueAtTime(a, t); pg.gain.exponentialRampToValueAtTime(a * 0.05, t + len * (i ? 0.3 : 0.95)); os.connect(pg); pg.connect(g);
    });
    finish(c, out, g, (o && o.wet) != null ? o.wet : 0.34);
  },
  // plucked strings: guitar / oud / zheng / cello — saw+square through a sweeping low-pass
  pluck(c, out, t, f, dur, v, o) {
    o = o || {};
    const ctx = c.ctx, len = o.len != null ? o.len : clamp(0.5 + dur * 0.9, 0.45, 2.2), g = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.Q.value = o.q != null ? o.q : 1.2;
    lp.frequency.setValueAtTime(clamp(f * (o.bright || 7), 800, 7000), t); lp.frequency.exponentialRampToValueAtTime(clamp(f * (o.dark || 1.6), 200, 2400), t + len * 0.55);
    env(g, t, (o.gain || 0.16) * v, 0.004, len);
    const a = osc(c, o.wave || "sawtooth", f, t, t + len + 0.05), b = osc(c, "square", f, t, t + len + 0.05); b.detune.value = 6;
    if (o.slide) { a.frequency.setValueAtTime(f * Math.pow(2, o.slide / 12), t); a.frequency.exponentialRampToValueAtTime(f, t + 0.06); }
    const bg = ctx.createGain(); bg.gain.value = 0.35; a.connect(lp); b.connect(bg); bg.connect(lp); lp.connect(g);
    finish(c, out, g, o.wet != null ? o.wet : 0.2);
  },
  bass(c, out, t, f, dur, v, o) {
    const ctx = c.ctx, g = ctx.createGain(), lp = ctx.createBiquadFilter(), len = Math.min(dur * 1.05 + 0.15, 2.5);
    lp.type = "lowpass"; lp.frequency.value = (o && o.cut) || 520;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.34 * v, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.12 * v, t + Math.min(0.3, len * 0.5)); g.gain.exponentialRampToValueAtTime(0.0002, t + len);
    const a = osc(c, "sine", f, t, t + len + 0.05), b = osc(c, "triangle", f * 2, t, t + len + 0.05), bg = ctx.createGain(); bg.gain.value = 0.3;
    a.connect(lp); b.connect(bg); bg.connect(lp); lp.connect(g); finish(c, out, g, 0.04);
  },
  pad(c, out, t, f, dur, v, o) {
    const ctx = c.ctx, att = (o && o.att) || 0.9, rel = (o && o.rel) || 1.3, len = dur + rel, g = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = (o && o.cut) || 1100; lp.Q.value = 0.5;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.1 * v, t + att); g.gain.setValueAtTime(0.1 * v, t + Math.max(att, dur)); g.gain.exponentialRampToValueAtTime(0.0002, t + len);
    [[-7, "sawtooth"], [7, "sawtooth"]].forEach(([det, w]) => { const os = osc(c, w, f, t, t + len + 0.05); os.detune.value = det; os.connect(lp); });
    const sub = osc(c, "sine", f / 2, t, t + len + 0.05), sg = ctx.createGain(); sg.gain.value = 0.5; sub.connect(sg); sg.connect(lp);
    if (o && o.vib) { const l = osc(c, "sine", 5.1, t, t + len + 0.05), lg = ctx.createGain(); lg.gain.value = 5; l.connect(lg); l.frequency.value = 5.1; lg.connect(lp.detune); }
    lp.connect(g); finish(c, out, g, 0.5);
  },
  flute(c, out, t, f, dur, v, o) {
    const ctx = c.ctx, len = dur + 0.2, g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2 * v, t + 0.09); g.gain.setValueAtTime(0.2 * v, t + Math.max(0.09, dur - 0.05)); g.gain.exponentialRampToValueAtTime(0.0002, t + len);
    const a = osc(c, "sine", f, t, t + len + 0.05), b = osc(c, "triangle", f, t, t + len + 0.05), bg = ctx.createGain(); bg.gain.value = 0.18;
    const vib = osc(c, "sine", 5, t, t + len + 0.05), vg = ctx.createGain(); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(7, t + 0.35); vib.connect(vg); vg.connect(a.detune); vg.connect(b.detune);
    a.connect(g); b.connect(bg); bg.connect(g);
    const n = noiseSrc(c, t, len), nb = ctx.createBiquadFilter(); nb.type = "bandpass"; nb.frequency.value = clamp(f * 2, 800, 5000); nb.Q.value = 2; const ng = ctx.createGain(); env(ng, t, 0.03 * v, 0.05, len); n.connect(nb); nb.connect(ng); ng.connect(g);
    finish(c, out, g, (o && o.wet) != null ? o.wet : 0.4);
  },
  bell(c, out, t, f, dur, v) {
    const ctx = c.ctx, g = ctx.createGain(), len = 4.2; env(g, t, 0.17 * v, 0.008, len);
    [[1, 1], [2.76, 0.4], [5.4, 0.16]].forEach(([k, a], i) => { const os = osc(c, "sine", f * k, t, t + len + 0.05), pg = ctx.createGain(); pg.gain.setValueAtTime(a, t); pg.gain.exponentialRampToValueAtTime(a * 0.03, t + len / (1 + i)); os.connect(pg); pg.connect(g); });
    finish(c, out, g, 0.6);
  },
  // percussion (freq ignored)
  kick(c, out, t, f, dur, v) { const g = c.ctx.createGain(), o = osc(c, "sine", 130, t, t + 0.3); o.frequency.exponentialRampToValueAtTime(46, t + 0.14); env(g, t, 0.6 * v, 0.003, 0.26); o.connect(g); finish(c, out, g, 0.05); },
  timp(c, out, t, f, dur, v) { const g = c.ctx.createGain(), o = osc(c, "sine", 82, t, t + 1.6); o.frequency.exponentialRampToValueAtTime(58, t + 0.5); env(g, t, 0.55 * v, 0.006, 1.4); o.connect(g); const n = noiseSrc(c, t, 0.08), nl = c.ctx.createBiquadFilter(); nl.type = "lowpass"; nl.frequency.value = 400; const ng = c.ctx.createGain(); env(ng, t, 0.22 * v, 0.002, 0.07); n.connect(nl); nl.connect(ng); ng.connect(g); finish(c, out, g, 0.45); },
  hat(c, out, t, f, dur, v) { const n = noiseSrc(c, t, 0.08), hp = c.ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 7000; const g = c.ctx.createGain(); env(g, t, 0.1 * v, 0.001, 0.045); n.connect(hp); hp.connect(g); finish(c, out, g, 0.05); },
  shaker(c, out, t, f, dur, v) { const n = noiseSrc(c, t, 0.12), bp = c.ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 6200; bp.Q.value = 0.9; const g = c.ctx.createGain(); env(g, t, 0.11 * v, 0.012, 0.085); n.connect(bp); bp.connect(g); finish(c, out, g, 0.08); },
  brush(c, out, t, f, dur, v) { const n = noiseSrc(c, t, 0.25), bp = c.ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 3200; bp.Q.value = 0.7; const g = c.ctx.createGain(); env(g, t, 0.09 * v, 0.03, 0.2); n.connect(bp); bp.connect(g); finish(c, out, g, 0.1); },
  wood(c, out, t, f, dur, v) { const g = c.ctx.createGain(), o = osc(c, "sine", 1250, t, t + 0.12); o.frequency.exponentialRampToValueAtTime(900, t + 0.05); env(g, t, 0.22 * v, 0.001, 0.07); o.connect(g); finish(c, out, g, 0.18); },
  dum(c, out, t, f, dur, v) { const g = c.ctx.createGain(), o = osc(c, "sine", 175, t, t + 0.3); o.frequency.exponentialRampToValueAtTime(95, t + 0.11); env(g, t, 0.5 * v, 0.002, 0.24); o.connect(g); finish(c, out, g, 0.18); },
  tek(c, out, t, f, dur, v) { const n = noiseSrc(c, t, 0.1), bp = c.ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 2600; bp.Q.value = 1.6; const g = c.ctx.createGain(); env(g, t, 0.26 * v, 0.001, 0.06); n.connect(bp); bp.connect(g); const o = osc(c, "sine", 420, t, t + 0.08), og = c.ctx.createGain(); env(og, t, 0.1 * v, 0.001, 0.05); o.connect(og); og.connect(g); finish(c, out, g, 0.16); },
};
INST.cello = (c, out, t, f, dur, v, o) => INST.pluck(c, out, t, f, dur, v, Object.assign({ wave: "sawtooth", bright: 4.5, dark: 1.8, len: Math.min(0.45, dur * 0.9 + 0.12), gain: 0.2, wet: 0.15 }, o));
INST.oud = (c, out, t, f, dur, v, o) => INST.pluck(c, out, t, f, dur, v, Object.assign({ wave: "sawtooth", bright: 5.5, dark: 1.3, slide: 0.6, gain: 0.17, wet: 0.24 }, o));
INST.zheng = (c, out, t, f, dur, v, o) => INST.pluck(c, out, t, f, dur, v, Object.assign({ wave: "triangle", bright: 9, dark: 2.2, len: clamp(1.1 + dur, 1.1, 2.4), gain: 0.2, q: 2, wet: 0.36 }, o));
INST.guitar = (c, out, t, f, dur, v, o) => INST.pluck(c, out, t, f, dur, v, Object.assign({ wave: "sawtooth", bright: 6, dark: 1.5, len: clamp(0.6 + dur * 0.6, 0.6, 1.6), gain: 0.15, wet: 0.2 }, o));
INST.strings = (c, out, t, f, dur, v, o) => INST.pad(c, out, t, f, dur, v, Object.assign({ cut: 2200, att: 0.5, rel: 1.0, vib: true }, o));

// ── chord / scale helpers ─────────────────────────────────────────────────────
const CHORD = { maj: [0, 4, 7], min: [0, 3, 7], dom7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], sus2: [0, 2, 7], five: [0, 7, 12] };
const chordNotes = (ch) => CHORD[ch.q].map((i) => ch.r + i);
function foldRoot(m, lo) { while (m < lo) m += 12; while (m >= lo + 12) m -= 12; return m; }
function voicing(ch, base) { // close voicing starting at the octave of `base`
  const r = foldRoot(ch.r, base), out = [r]; for (const i of CHORD[ch.q].slice(1)) { let m = r + i; out.push(m); } return out;
}
function chordAt(score, bar, beat) { const e = score.prog[bar % score.prog.length], cs = Array.isArray(e) ? e : [e]; return cs[Math.min(cs.length - 1, Math.floor(beat / (score.bpb / cs.length)))]; }
function arpNote(ch, idx, oct) { const t = chordNotes(ch).slice(0, 3 + (CHORD[ch.q].length > 3 ? 1 : 0)); const n = t.length; return t[((idx % n) + n) % n] + 12 * (Math.floor(idx / n) + (oct || 0)); }

// ── melody generator ─────────────────────────────────────────────────────────
function melodyBar(score, L, bar, cyc, st) {
  const rng = mkRng(hash(score.name + L.inst) ^ Math.imul(bar + 1, 2654435761) ^ Math.imul((cyc >> 1) + 3, 40503));
  const beatDur = 60 / score.bpm, ev = [];
  if (rng() < (L.rest != null ? L.rest : 0.25)) return ev;
  const cells = L.cells, cell = cells[Math.floor(rng() * cells.length)];
  const scale = score.scale, [lo, hi] = L.range;
  const scaleNotes = []; for (let m = lo; m <= hi; m++) if (scale.includes(((m - score.key) % 12 + 12) % 12)) scaleNotes.push(m);
  if (!st.last) st.last = scaleNotes[Math.floor(scaleNotes.length / 2)];
  const lastBarOfPhrase = (bar % (L.phrase || 4)) === (L.phrase || 4) - 1;
  cell.forEach(([b, d], i) => {
    const ch = chordAt(score, bar, b), tones = []; chordNotes(ch).forEach((m) => { for (let o = -36; o <= 36; o += 12) { const x = m + o; if (x >= lo && x <= hi) tones.push(x); } });
    let n;
    const strong = Math.abs(b % score.bpb) < 0.01 || Math.abs(b - score.bpb / 2) < 0.01;
    const last = i === cell.length - 1 && lastBarOfPhrase;
    if (last || (strong && rng() < 0.65)) { const near = tones.slice().sort((a, c) => Math.abs(a - st.last) - Math.abs(c - st.last)); n = near[Math.floor(rng() * Math.min(2, near.length))]; if (last) { const roots = tones.filter((m) => (m - ch.r) % 12 === 0); if (roots.length) n = roots.sort((a, c) => Math.abs(a - st.last) - Math.abs(c - st.last))[0]; } }
    else {
      const idx = scaleNotes.reduce((bi, m, k) => (Math.abs(m - st.last) < Math.abs(scaleNotes[bi] - st.last) ? k : bi), 0), r = rng();
      const step = r < 0.58 ? (rng() < 0.5 ? 1 : -1) : r < 0.84 ? (rng() < 0.5 ? 2 : -2) : r < 0.93 ? 0 : (rng() < 0.5 ? 3 : -3);
      let k = clamp(idx + step, 0, scaleNotes.length - 1); if (st.dir && rng() < 0.3) k = clamp(idx + st.dir, 0, scaleNotes.length - 1);
      n = scaleNotes[k]; st.dir = Math.sign(k - idx) || st.dir;
    }
    if (n == null) return;
    st.last = n; ev.push({ beat: b, dur: d * beatDur, midi: n, vel: (strong ? 0.9 : 0.72) * (0.9 + rng() * 0.2) });
  });
  return ev;
}

// ── scheduling one bar ───────────────────────────────────────────────────────
function scheduleBar(c, out, score, track, bar, cyc, t0) {
  const bd = 60 / score.bpm, sw = score.swing || 0;
  const at = (b) => t0 + (b + ((Math.abs((b * 2) % 2 - 1) < 0.001) ? sw : 0)) * bd;
  const play = (inst, t, midi, dur, vel, o) => { try { INST[inst](c, out, t, hz(midi), dur, vel, o); } catch (e) { /* never throw into the game */ } };
  for (const L of score.layers) {
    if (L.on && !L.on(bar % score.prog.length, cyc)) continue;
    const role = L.role, v0 = (L.vel != null ? L.vel : 0.7);
    if (role === "pad") {
      const ch = chordAt(score, bar, 0), notes = voicing(ch, L.base || 52);
      const half = Array.isArray(score.prog[bar % score.prog.length]);
      if (half) { for (let h = 0; h < score.prog[bar % score.prog.length].length; h++) { const c2 = score.prog[bar % score.prog.length][h]; voicing(c2, L.base || 52).forEach((m) => play(L.inst, at(h * score.bpb / score.prog[bar % score.prog.length].length), m, score.bpb * bd / score.prog[bar % score.prog.length].length, v0, L.o)); } }
      else notes.forEach((m) => play(L.inst, t0, m, score.bpb * bd, v0, L.o));
    } else if (role === "bass") {
      for (const [b, ti, d, vv] of L.pattern) { const ch = chordAt(score, bar, b), tn = chordNotes(ch), root = foldRoot(ch.r, L.base || 36); const m = ti === 0 ? root : foldRoot(tn[ti % tn.length], L.base || 36) + (foldRoot(tn[ti % tn.length], L.base || 36) < root ? 12 : 0); play(L.inst, at(b), m, d * bd, (vv != null ? vv : 0.8) * v0 / 0.7, L.o); }
    } else if (role === "comp") {
      for (const [b, d, vv] of L.hits) { const ch = chordAt(score, bar, b), notes = voicing(ch, L.base || 55); notes.forEach((m, i) => play(L.inst, at(b) + i * (L.strum || 0), m, d * bd, (vv != null ? vv : 0.6) * v0 / 0.7, L.o)); }
    } else if (role === "arp") {
      const div = L.div || 0.5, steps = L.steps, n = Math.floor(score.bpb / div);
      for (let i = 0; i < n; i++) { const b = i * div, ch = chordAt(score, bar, b), s = steps[i % steps.length]; if (s == null) continue; play(L.inst, at(b), arpNote(ch, s, L.oct || 0) + (L.shift || 0), div * bd * 1.5, v0 * (i % 2 ? 0.8 : 1), L.o); }
    } else if (role === "melody") {
      const ev = melodyBar(score, L, bar, cyc, track.mel[L.inst] || (track.mel[L.inst] = {}));
      for (const e of ev) play(L.inst, at(e.beat), e.midi, e.dur, e.vel * v0 / 0.7, L.o);
    } else if (role === "perc") {
      const div = L.div || 0.5, g = L.grid, n = Math.floor(score.bpb / div);
      for (let i = 0; i < n; i++) { const ch = g[i % g.length]; if (ch === ".") continue; play(L.inst, at(i * div), 60, 0.1, (ch === "o" ? 0.5 : ch === "X" ? 1.15 : 0.9) * v0 / 0.7, L.o); }
    } else if (role === "bells") {
      if (bar % (L.every || 4) === 0) { const ch = chordAt(score, bar, 0); play("bell", t0, foldRoot(ch.r, L.base || 74), 3, v0); if (L.fifth) play("bell", t0 + bd * 1.5, foldRoot(ch.r + 7, L.base || 74), 3, v0 * 0.7); }
    }
  }
}

// ── the compositions ─────────────────────────────────────────────────────────
const N = (r, q) => ({ r, q });
const C = {
  // melody rhythm cells: [beat, lengthInBeats]
  flow: [[[0, 1.5], [1.5, 0.5], [2, 1], [3, 1]], [[0, 1], [1, 1], [2, 2]], [[0.5, 0.5], [1, 1], [2, 1], [3, 1]], [[0, 2], [2, 1], [3, 1]], [[0, 0.5], [0.5, 0.5], [1, 1], [2, 2]]],
  slow: [[[0, 2], [2, 2]], [[0, 3], [3, 1]], [[1, 1.5], [2.5, 1.5]], [[0, 4]], [[0.5, 1.5], [2, 2]]],
  eighths: [[[0, 0.5], [0.5, 0.5], [1, 0.5], [1.5, 0.5], [2, 1], [3, 1]], [[0, 1], [1, 0.5], [1.5, 0.5], [2, 0.5], [2.5, 0.5], [3, 1]], [[0, 0.5], [0.5, 0.5], [1, 1], [2, 0.5], [2.5, 0.5], [3, 1]], [[0, 1.5], [1.5, 0.5], [2, 0.5], [2.5, 0.5], [3, 1]]],
  swingy: [[[0, 1], [1.5, 0.5], [2, 1], [3.5, 0.5]], [[0.5, 0.5], [1, 1], [2.5, 0.5], [3, 1]], [[0, 0.5], [0.5, 0.5], [1.5, 1], [3, 1]], [[1, 1], [2, 0.5], [2.5, 1.5]]],
};
const cyc1 = (b, cy) => cy >= 1, cyc2 = (b, cy) => cy >= 2, always = () => true;
const SCORES = {
  // CHECKERS — porch-swing folk: plucked guitar, oom-pah bass, marimba tune, shaker (C major, swung)
  checkers: {
    play: {
      name: "ck-play", bpm: 104, bpb: 4, swing: 0.09, key: 60, scale: [0, 2, 4, 5, 7, 9, 11], gain: 1.0,
      prog: [N(60, "maj"), N(57, "min"), N(53, "maj"), N(55, "dom7"), N(60, "maj"), N(53, "maj"), N(55, "dom7"), N(60, "maj")],
      layers: [
        { role: "pad", inst: "pad", vel: 0.35, base: 52, o: { cut: 900 } },
        { role: "bass", inst: "bass", vel: 0.8, pattern: [[0, 0, 0.9, 0.9], [1, 2, 0.8, 0.6], [2, 0, 0.9, 0.8], [3, 2, 0.8, 0.6]] },
        { role: "comp", inst: "guitar", vel: 0.55, strum: 0.014, base: 55, hits: [[1, 0.9, 0.6], [3, 0.9, 0.55]] },
        { role: "arp", inst: "guitar", vel: 0.45, steps: [0, 1, 2, 1, 0, 1, 2, 3], div: 0.5, oct: 1, on: cyc1 },
        { role: "melody", inst: "marimba", vel: 0.8, range: [67, 86], cells: C.swingy, rest: 0.12, on: (b, cy) => cy >= 1 },
        { role: "perc", inst: "shaker", vel: 0.55, grid: "o.xo.xo.", div: 0.5 },
        { role: "perc", inst: "wood", vel: 0.45, grid: "..o...o.", div: 0.5, on: cyc2 },
      ],
    },
    menu: {
      name: "ck-menu", bpm: 72, bpb: 4, swing: 0.04, key: 60, scale: [0, 2, 4, 5, 7, 9, 11], gain: 0.9,
      prog: [N(60, "maj7"), N(57, "min7"), N(53, "maj7"), N(55, "dom7")],
      layers: [
        { role: "pad", inst: "pad", vel: 0.55, base: 52, o: { cut: 800 } },
        { role: "arp", inst: "guitar", vel: 0.45, steps: [0, 1, 2, 3], div: 1, oct: 1, o: { len: 1.8 } },
        { role: "melody", inst: "piano", vel: 0.7, range: [64, 81], cells: C.slow, rest: 0.35, phrase: 4 },
      ],
    },
  },
  // BACKGAMMON — tavla lounge: oud melody in D Phrygian dominant over a darbuka maqsum groove
  backgammon: {
    play: {
      name: "bg-play", bpm: 92, bpb: 4, swing: 0, key: 62, scale: [0, 1, 4, 5, 7, 8, 10], gain: 1.0,
      prog: [N(62, "maj"), N(62, "maj"), N(63, "maj"), N(62, "maj"), N(55, "min"), N(63, "maj"), N(55, "min"), N(62, "maj")],
      layers: [
        { role: "pad", inst: "strings", vel: 0.4, base: 50 },
        { role: "bass", inst: "bass", vel: 0.8, pattern: [[0, 0, 1.4, 0.95], [1.5, 2, 0.8, 0.6], [3, 0, 0.8, 0.7]] },
        { role: "arp", inst: "oud", vel: 0.4, steps: [0, 2, 1, 2, 0, 2, 1, 2], div: 0.5, oct: 1, on: cyc1 },
        { role: "melody", inst: "oud", vel: 0.9, range: [62, 84], cells: C.flow, rest: 0.1, on: always, o: { slide: 1.2 } },
        { role: "perc", inst: "dum", vel: 0.8, grid: "x...x...", div: 0.5 },
        { role: "perc", inst: "tek", vel: 0.7, grid: ".x.x..x.", div: 0.5 },
        { role: "perc", inst: "tek", vel: 0.35, grid: "..o...o.", div: 0.5, on: cyc2 },
      ],
    },
    menu: {
      name: "bg-menu", bpm: 62, bpb: 4, swing: 0, key: 62, scale: [0, 1, 4, 5, 7, 8, 10], gain: 0.95,
      prog: [N(62, "maj"), N(63, "maj"), N(62, "maj"), N(55, "min")],
      layers: [
        { role: "pad", inst: "strings", vel: 0.55, base: 50 },
        { role: "bass", inst: "bass", vel: 0.6, pattern: [[0, 0, 3.6, 0.8]] },
        { role: "melody", inst: "oud", vel: 0.8, range: [62, 82], cells: C.slow, rest: 0.3, o: { slide: 1.5 } },
        { role: "perc", inst: "dum", vel: 0.35, grid: "x.......", div: 0.5 },
      ],
    },
  },
  // WARBOARD CHESS — tactical, dark: low cello ostinato, timpani, strings, sparse piano (A minor)
  chess: {
    play: {
      name: "ch-play", bpm: 78, bpb: 4, swing: 0, key: 57, scale: [0, 2, 3, 5, 7, 8, 10], gain: 1.0,
      prog: [N(57, "min"), N(53, "maj"), N(48, "maj"), N(55, "maj"), N(57, "min"), N(53, "maj"), N(52, "maj"), N(52, "maj")],
      layers: [
        { role: "pad", inst: "strings", vel: 0.5, base: 48 },
        { role: "bass", inst: "bass", vel: 0.7, base: 33, pattern: [[0, 0, 3.8, 0.9]] },
        { role: "arp", inst: "cello", vel: 0.62, steps: [0, 0, 2, 0, 0, 2, 1, 2], div: 0.5, oct: -1, on: cyc1 },
        { role: "perc", inst: "timp", vel: 0.8, grid: "x.......", div: 0.5, on: cyc1 },
        { role: "perc", inst: "timp", vel: 0.5, grid: "......o.", div: 0.5, on: cyc2 },
        { role: "melody", inst: "piano", vel: 0.8, range: [69, 88], cells: C.slow, rest: 0.2, phrase: 4 },
      ],
    },
    menu: {
      name: "ch-menu", bpm: 60, bpb: 4, swing: 0, key: 57, scale: [0, 2, 3, 5, 7, 8, 10], gain: 0.95,
      prog: [N(57, "min"), N(53, "maj"), N(48, "maj"), N(52, "maj")],
      layers: [
        { role: "pad", inst: "strings", vel: 0.6, base: 45 },
        { role: "perc", inst: "timp", vel: 0.4, grid: "x.......", div: 0.5 },
        { role: "melody", inst: "piano", vel: 0.75, range: [64, 84], cells: C.slow, rest: 0.4 },
      ],
    },
  },
  // DOMINOES — smoky jazz lounge: electric piano, walking bass, brushes, vibes (F major, swung)
  dominoes: {
    play: {
      name: "dm-play", bpm: 88, bpb: 4, swing: 0.13, key: 65, scale: [0, 2, 4, 5, 7, 9, 11], gain: 1.0,
      prog: [N(65, "maj7"), N(62, "min7"), [N(67, "min7"), N(60, "dom7")], N(65, "maj7"), N(70, "maj7"), N(67, "min7"), [N(67, "min7"), N(60, "dom7")], N(65, "maj7")],
      layers: [
        { role: "pad", inst: "pad", vel: 0.28, base: 50, o: { cut: 800 } },
        { role: "bass", inst: "bass", vel: 0.85, pattern: [[0, 0, 0.95, 0.95], [1, 2, 0.95, 0.75], [2, 1, 0.95, 0.8], [3, 2, 0.95, 0.75]] },
        { role: "comp", inst: "epiano", vel: 0.6, base: 57, hits: [[0, 1.5, 0.6], [2.5, 1, 0.5]] },
        { role: "perc", inst: "hat", vel: 0.55, grid: "x.xxx.xx", div: 0.5 },
        { role: "perc", inst: "brush", vel: 0.5, grid: ".x.x", div: 1 },
        { role: "melody", inst: "vibes", vel: 0.85, range: [72, 91], cells: C.swingy, rest: 0.18, on: cyc1 },
      ],
    },
    menu: {
      name: "dm-menu", bpm: 66, bpb: 4, swing: 0.1, key: 65, scale: [0, 2, 4, 5, 7, 9, 11], gain: 0.95,
      prog: [N(65, "maj7"), N(62, "min7"), N(67, "min7"), N(60, "dom7")],
      layers: [
        { role: "pad", inst: "pad", vel: 0.45, base: 50, o: { cut: 750 } },
        { role: "comp", inst: "epiano", vel: 0.55, base: 55, hits: [[0, 3, 0.6]] },
        { role: "bass", inst: "bass", vel: 0.6, pattern: [[0, 0, 1.9, 0.85], [2, 2, 1.9, 0.7]] },
        { role: "melody", inst: "epiano", vel: 0.75, range: [67, 86], cells: C.slow, rest: 0.35 },
      ],
    },
  },
  // MAHJONG — tea-garden: zheng runs, bamboo flute, singing bowls (D major pentatonic)
  mahjong: {
    play: {
      name: "mj-play", bpm: 70, bpb: 4, swing: 0, key: 62, scale: [0, 2, 4, 7, 9], gain: 1.0,
      prog: [N(62, "five"), N(59, "min"), N(67, "sus2"), N(69, "sus2"), N(62, "five"), N(59, "min"), N(67, "sus2"), N(69, "sus2")],
      layers: [
        { role: "pad", inst: "pad", vel: 0.35, base: 50, o: { cut: 900, att: 1.4 } },
        { role: "bells", inst: "bell", vel: 0.55, every: 4, base: 74, fifth: true },
        { role: "arp", inst: "zheng", vel: 0.6, steps: [0, 1, 2, 1, 2, 3, 2, 1], div: 0.5, oct: 1, on: (b, cy) => cy >= 1 },
        { role: "melody", inst: "flute", vel: 0.85, range: [69, 90], cells: C.slow, rest: 0.18, phrase: 4 },
        { role: "perc", inst: "wood", vel: 0.35, grid: "o.......", div: 0.5, on: cyc2 },
      ],
    },
    menu: {
      name: "mj-menu", bpm: 54, bpb: 4, swing: 0, key: 62, scale: [0, 2, 4, 7, 9], gain: 0.95,
      prog: [N(62, "five"), N(59, "min"), N(67, "sus2"), N(69, "sus2")],
      layers: [
        { role: "pad", inst: "pad", vel: 0.5, base: 50, o: { cut: 800, att: 1.6 } },
        { role: "bells", inst: "bell", vel: 0.6, every: 2, base: 74, fifth: true },
        { role: "melody", inst: "flute", vel: 0.75, range: [69, 88], cells: C.slow, rest: 0.45 },
      ],
    },
  },
  // RUMMIKUB — bright bossa: marimba and vibes over a bossa bass, shaker and clave (G major)
  rummikub: {
    play: {
      name: "rk-play", bpm: 112, bpb: 4, swing: 0, key: 67, scale: [0, 2, 4, 5, 7, 9, 11], gain: 1.0,
      prog: [N(67, "maj7"), N(64, "min7"), N(69, "min7"), N(62, "dom7"), N(67, "maj7"), N(60, "maj7"), [N(69, "min7"), N(62, "dom7")], N(67, "maj7")],
      layers: [
        { role: "pad", inst: "pad", vel: 0.25, base: 50, o: { cut: 1000 } },
        { role: "bass", inst: "bass", vel: 0.85, pattern: [[0, 0, 1.2, 0.95], [1.5, 2, 0.8, 0.7], [2, 0, 1.2, 0.8], [3.5, 2, 0.5, 0.65]] },
        { role: "comp", inst: "epiano", vel: 0.5, base: 57, hits: [[0, 0.8, 0.55], [1.5, 0.5, 0.5], [3, 0.8, 0.5]] },
        { role: "arp", inst: "marimba", vel: 0.5, steps: [0, 1, 2, 3, 2, 1, 2, 1], div: 0.5, oct: 1, on: cyc1 },
        { role: "perc", inst: "shaker", vel: 0.55, grid: "xoxoxoxo", div: 0.5 },
        { role: "perc", inst: "wood", vel: 0.5, grid: "x..x..x.", div: 0.5 },
        { role: "melody", inst: "vibes", vel: 0.85, range: [72, 93], cells: C.eighths, rest: 0.1, on: always },
      ],
    },
    menu: {
      name: "rk-menu", bpm: 78, bpb: 4, swing: 0, key: 67, scale: [0, 2, 4, 5, 7, 9, 11], gain: 0.95,
      prog: [N(67, "maj7"), N(64, "min7"), N(69, "min7"), N(62, "dom7")],
      layers: [
        { role: "pad", inst: "pad", vel: 0.5, base: 50, o: { cut: 850 } },
        { role: "arp", inst: "marimba", vel: 0.5, steps: [0, 1, 2, 3], div: 1, oct: 1 },
        { role: "melody", inst: "vibes", vel: 0.7, range: [72, 91], cells: C.slow, rest: 0.4 },
      ],
    },
  },
  // ELYSIUM REALMS — luminous fantasy: harp arpeggios, celesta tune, glowing strings (D Lydian)
  elysium: {
    play: {
      name: "el-play", bpm: 68, bpb: 4, swing: 0, key: 62, scale: [0, 2, 4, 6, 7, 9, 11], gain: 1.0,
      prog: [N(62, "maj7"), N(57, "maj"), N(59, "min7"), N(67, "maj7"), N(62, "maj7"), N(64, "min7"), N(67, "maj7"), N(57, "maj")],
      layers: [
        { role: "pad", inst: "strings", vel: 0.42, base: 50, o: { att: 1.1 } },
        { role: "bass", inst: "bass", vel: 0.6, pattern: [[0, 0, 3.8, 0.8]] },
        { role: "arp", inst: "zheng", vel: 0.55, steps: [0, 1, 2, 3, 2, 1, 2, 1], div: 0.5, oct: 1 },
        { role: "bells", inst: "bell", vel: 0.5, every: 4, base: 78, fifth: true },
        { role: "melody", inst: "marimba", vel: 0.85, range: [74, 93], cells: C.slow, rest: 0.15, phrase: 4, on: cyc1 },
        { role: "melody", inst: "flute", vel: 0.55, range: [62, 81], cells: C.slow, rest: 0.4, phrase: 4, on: cyc2 },
      ],
    },
    menu: {
      name: "el-menu", bpm: 56, bpb: 4, swing: 0, key: 62, scale: [0, 2, 4, 6, 7, 9, 11], gain: 0.95,
      prog: [N(62, "maj7"), N(57, "maj"), N(59, "min7"), N(67, "maj7")],
      layers: [
        { role: "pad", inst: "strings", vel: 0.55, base: 50, o: { att: 1.5 } },
        { role: "bells", inst: "bell", vel: 0.6, every: 2, base: 78, fifth: true },
        { role: "arp", inst: "zheng", vel: 0.4, steps: [0, 2, 1, 3], div: 1, oct: 1 },
        { role: "melody", inst: "vibes", vel: 0.6, range: [72, 91], cells: C.slow, rest: 0.45 },
      ],
    },
  },
  // AETHER ISLES — airy sky adventure: bright plucks, flute, soft pulse (E major / mixolydian colour)
  aether: {
    play: {
      name: "ae-play", bpm: 98, bpb: 4, swing: 0, key: 64, scale: [0, 2, 4, 5, 7, 9, 10], gain: 1.0,
      prog: [N(64, "maj"), N(71, "maj"), N(61, "min"), N(69, "maj"), N(64, "maj"), N(62, "min7"), N(69, "maj"), N(71, "dom7")],
      layers: [
        { role: "pad", inst: "strings", vel: 0.35, base: 52, o: { att: 0.8, cut: 2600 } },
        { role: "bass", inst: "bass", vel: 0.75, pattern: [[0, 0, 1.4, 0.9], [2, 2, 1.4, 0.7]] },
        { role: "arp", inst: "marimba", vel: 0.5, steps: [0, 1, 2, 1, 3, 2, 1, 2], div: 0.5, oct: 1, on: cyc1 },
        { role: "melody", inst: "flute", vel: 0.85, range: [71, 92], cells: C.flow, rest: 0.15, phrase: 4 },
        { role: "perc", inst: "shaker", vel: 0.4, grid: "x.xox.xo", div: 0.5, on: cyc1 },
        { role: "perc", inst: "kick", vel: 0.45, grid: "x...x...", div: 0.5, on: cyc2 },
      ],
    },
    menu: {
      name: "ae-menu", bpm: 70, bpb: 4, swing: 0, key: 64, scale: [0, 2, 4, 5, 7, 9, 10], gain: 0.95,
      prog: [N(64, "maj"), N(71, "maj"), N(61, "min"), N(69, "maj")],
      layers: [
        { role: "pad", inst: "strings", vel: 0.5, base: 52, o: { att: 1.2, cut: 2200 } },
        { role: "arp", inst: "marimba", vel: 0.4, steps: [0, 1, 2, 3], div: 1, oct: 1 },
        { role: "melody", inst: "flute", vel: 0.7, range: [71, 90], cells: C.slow, rest: 0.4 },
      ],
    },
  },
  // TWO CARD POKER - smoky lounge jazz: walking bass, brushed swing, e-piano comping, vibes and piano lines (C major, ii-V-I-vi turnaround)
  poker: {
    play: {
      name: "tcp-play", bpm: 92, bpb: 4, swing: 0.16, key: 60, scale: [0, 2, 4, 5, 7, 9, 11], gain: 1.0,
      prog: [N(62, "min7"), N(55, "dom7"), N(60, "maj7"), N(57, "dom7"), N(62, "min7"), N(55, "dom7"), N(60, "maj7"), [N(60, "maj7"), N(55, "dom7")]],
      layers: [
        { role: "pad", inst: "strings", vel: 0.18, base: 52, o: { att: 1.2, cut: 1400 } },
        { role: "bass", inst: "bass", vel: 0.85, base: 36, pattern: [[0, 0, 0.95, 0.9], [1, 2, 0.95, 0.65], [2, 1, 0.95, 0.7], [3, 3, 0.9, 0.65]] },
        { role: "comp", inst: "epiano", vel: 0.5, base: 55, strum: 0.012, hits: [[0.5, 0.7, 0.55], [2.5, 0.6, 0.5], [3.5, 0.5, 0.42]] },
        { role: "perc", inst: "brush", vel: 0.5, grid: "x.xxx.xx", div: 0.5 },
        { role: "perc", inst: "hat", vel: 0.45, grid: ".x.x", div: 1 },
        { role: "perc", inst: "kick", vel: 0.22, grid: "x...", div: 1, on: cyc1 },
        { role: "melody", inst: "vibes", vel: 0.7, range: [64, 84], cells: C.swingy, rest: 0.28, phrase: 4, on: cyc1 },
        { role: "melody", inst: "piano", vel: 0.55, range: [57, 76], cells: C.flow, rest: 0.4, phrase: 4, on: cyc2 },
      ],
    },
    menu: {
      name: "tcp-menu", bpm: 64, bpb: 4, swing: 0.1, key: 60, scale: [0, 2, 4, 5, 7, 9, 11], gain: 0.95,
      prog: [N(62, "min7"), N(55, "dom7"), N(60, "maj7"), N(57, "dom7")],
      layers: [
        { role: "pad", inst: "strings", vel: 0.3, base: 50, o: { att: 1.6, cut: 1200 } },
        { role: "bass", inst: "bass", vel: 0.6, base: 36, pattern: [[0, 0, 1.9, 0.8], [2, 2, 1.8, 0.6]] },
        { role: "comp", inst: "epiano", vel: 0.42, base: 55, strum: 0.02, hits: [[1.5, 1.6, 0.5]] },
        { role: "perc", inst: "brush", vel: 0.3, grid: "x.x.x.x.", div: 0.5 },
        { role: "melody", inst: "piano", vel: 0.75, range: [62, 80], cells: C.slow, rest: 0.35, phrase: 4 },
      ],
    },
  },
};

// ── track runner (real time) and offline render ──────────────────────────────
function newTrack() { return { mel: {}, bar: 0, t: 0 }; }
function scheduleUntil(c, out, score, track, until) {
  const bd = 60 / score.bpm * score.bpb;
  while (track.t < until) {
    const cyc = Math.floor(track.bar / score.prog.length);
    scheduleBar(c, out, score, track, track.bar, cyc, track.t);
    track.bar++; track.t += bd;
  }
}
export function renderScore(ctx, dest, game, mode, seconds) {
  const c = makeCore(ctx), rig = makeRig(c, dest), score = SCORES[game][mode], tr = newTrack(); tr.t = 0.05;
  rig.trackGain.gain.value = score.gain || 1;
  scheduleUntil(c, rig.out, score, tr, seconds);
  return score;
}
export const GAMES = Object.keys(SCORES);
export function scoreInfo(game, mode) { const s = SCORES[game][mode]; return { name: s.name, bpm: s.bpm, bars: s.prog.length, layers: s.layers.map((l) => l.role + ":" + (l.inst || "")) }; }

export function createGameMusic(game, getVolume) {
  const defs = SCORES[game] || SCORES.checkers;
  let ctx = null, core = null, master = null, comp = null, track = null, rig = null, timer = null;
  let want = false, mode = "menu", curMode = null, vol = 0.3, armed = false, retired = [];
  const volume = () => clamp(typeof getVolume === "function" ? +getVolume() : vol, 0, 1);
  const level = () => volume() * 0.9;   // 0.3 (the shell default) → 0.27: a clear but unobtrusive background

  function ensure() {
    if (ctx) return true;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      core = makeCore(ctx); master = ctx.createGain(); master.gain.value = level();
      comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3.5; comp.attack.value = 0.01; comp.release.value = 0.3;
      master.connect(comp); comp.connect(ctx.destination); return true;
    } catch (e) { ctx = null; return false; }
  }
  function begin(m) {
    if (!ctx) return;
    const now = ctx.currentTime;
    if (rig) { const old = rig; old.trackGain.gain.cancelScheduledValues(now); old.trackGain.gain.setValueAtTime(old.trackGain.gain.value, now); old.trackGain.gain.linearRampToValueAtTime(0.0001, now + 1.4); retired.push({ rig: old, until: now + 3 }); }
    curMode = m; const score = defs[m];
    rig = makeRig(core, master); rig.trackGain.gain.setValueAtTime(0.0001, now); rig.trackGain.gain.linearRampToValueAtTime(score.gain || 1, now + 1.6);
    track = newTrack(); track.t = now + 0.15;
  }
  function tick() {
    if (!ctx || !want || !track) return;
    try {
      const now = ctx.currentTime;
      scheduleUntil(core, rig.out, defs[curMode], track, now + 1.6);
      retired = retired.filter((r) => { if (now > r.until) { try { r.rig.trackGain.disconnect(); } catch (e) { /* */ } return false; } return true; });
    } catch (e) { /* ignore */ }
  }
  const api = {
    start() {
      want = true;
      if (!ensure()) return;
      try { if (ctx.state === "suspended") ctx.resume(); } catch (e) { /* */ }
      try { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(level(), ctx.currentTime, 0.15); } catch (e) { /* */ }
      if (!timer) { if (curMode !== mode || !track) begin(mode); tick(); timer = setInterval(tick, 150); }
    },
    stop() {
      want = false; if (timer) { clearInterval(timer); timer = null; }
      try { if (master && ctx) { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12); } } catch (e) { /* */ }
      track = null; curMode = null;
    },
    setMode(m) {
      if (m !== "menu" && m !== "play") return; mode = m;
      if (want && ctx && curMode !== m) begin(m);
    },
    setVolume(v) { vol = v; try { if (master && ctx && want) master.gain.setTargetAtTime(level(), ctx.currentTime, 0.1); } catch (e) { /* */ } },
    isPlaying() { return want; },
    state() { return { game, want, mode, curMode, ctx: ctx ? ctx.state : null, time: ctx ? +ctx.currentTime.toFixed(2) : 0, bars: track ? track.bar : 0, volume: +volume().toFixed(2) }; },
    get mode() { return mode; },
    /** Browsers only allow sound after a user gesture: start on the first click / key / touch anywhere. */
    armOnGesture() {
      if (armed) return; armed = true; want = true;
      const go = () => { api.start(); if (ctx && ctx.state === "running") { for (const ev of ["pointerdown", "pointerup", "keydown", "touchend", "click"]) window.removeEventListener(ev, go, true); armed = false; } };
      for (const ev of ["pointerdown", "pointerup", "keydown", "touchend", "click"]) window.addEventListener(ev, go, true);
      try { api.start(); } catch (e) { /* */ }
    },
  };
  return api;
}
// backwards-compatible name used by the older per-game wiring
export const createClassicalMusic = (v) => createGameMusic("checkers", () => (v != null ? v * 2 : 0.3));
