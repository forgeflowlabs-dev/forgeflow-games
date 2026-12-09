// Colosseum — synthesised audio: the cornu, and the crowd.
//
// These two are SYNTHESISED rather than sourced because a regex over all 6,481
// audio files on the F: drive found exactly zero of either. That is not a
// compromise in either case:
//
//   THE CORNU is a conical-bore G-horn with essentially no valve articulation —
//   a stack of sawtooth partials through a formant filter reproduces it closely,
//   and general SFX libraries do not carry ancient instruments at all.
//
//   THE CROWD has to REACT. A recording of 50,000 people is a fixed thing; this
//   crowd hushes when the gate grinds, swells as a fighter presses, and breaks
//   on a kill. A granular bed driven by the same excitement value that drives
//   the visual crowd keeps sight and sound in lockstep by construction.

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// The cornu
// ---------------------------------------------------------------------------

/** The signals a Roman arena actually used, as scale degrees over a root. */
export const CALLS = {
  // Long, rising, ceremonial — the gates are opening.
  fanfare: { notes: [0, 0, 7, 7, 12], durs: [0.55, 0.28, 0.75, 0.3, 1.5], gap: 0.06 },
  // Short and flat — begin.
  begin: { notes: [7, 7, 12], durs: [0.3, 0.3, 1.1], gap: 0.05 },
  // Three rising calls — a fresh fighter enters.
  tertiarius: { notes: [0, 5, 9, 12], durs: [0.34, 0.34, 0.34, 1.2], gap: 0.05 },
  // Two low blasts — another wave.
  wave: { notes: [0, 0], durs: [0.7, 1.0], gap: 0.12 },
  // Falling, sombre — a man is dead.
  death: { notes: [12, 7, 3, 0], durs: [0.5, 0.5, 0.55, 2.0], gap: 0.04 },
  // Rising triumph.
  victory: { notes: [0, 4, 7, 12, 12], durs: [0.3, 0.3, 0.3, 0.5, 1.6], gap: 0.04 },
};

/**
 * One cornu note.
 *
 * Built from 7 sawtooth-ish partials with amplitude falling as ~1/n, which is
 * what gives brass its bite, then rolled off at ~2.4 kHz so it reads as a wide
 * conical bore rather than a trumpet. Vibrato deliberately arrives ~250 ms in —
 * a real player does not vibrate the front of the note, and starting it
 * immediately is the single thing that makes synth brass sound fake.
 */
function cornuNote(ctx, dest, freq, t0, dur, gain = 0.5) {
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(dest);

  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(900, t0);
  // The filter opening is the "blat" at the front of a brass attack.
  lp.frequency.linearRampToValueAtTime(2400, t0 + 0.09);
  lp.frequency.linearRampToValueAtTime(1700, t0 + dur);
  lp.Q.value = 0.8;
  lp.connect(out);

  // A gentle formant bump around 1.1 kHz gives the horn its throat.
  const form = ctx.createBiquadFilter();
  form.type = "peaking";
  form.frequency.value = 1100;
  form.Q.value = 1.1;
  form.gain.value = 6;
  form.connect(lp);

  const vib = ctx.createOscillator();
  const vibAmt = ctx.createGain();
  vib.frequency.value = 5.2;
  vibAmt.gain.setValueAtTime(0, t0);
  vibAmt.gain.setValueAtTime(0, t0 + 0.25);          // no vibrato on the attack
  vibAmt.gain.linearRampToValueAtTime(freq * 0.006, t0 + Math.min(dur, 0.55));
  vib.connect(vibAmt);
  vib.start(t0);
  vib.stop(t0 + dur + 0.2);

  const oscs = [];
  for (let n = 1; n <= 7; n++) {
    const o = ctx.createOscillator();
    o.type = n === 1 ? "sawtooth" : "triangle";
    o.frequency.setValueAtTime(freq * n, t0);
    // Two horns a hair apart — Roman signals were played in pairs, and the
    // detune is most of the "big stone building" impression.
    o.detune.setValueAtTime(n === 1 ? 0 : (n % 2 ? 5 : -5), t0);
    vibAmt.connect(o.frequency);
    const g = ctx.createGain();
    g.gain.value = (1 / n) * 0.55;
    o.connect(g);
    g.connect(form);
    o.start(t0);
    o.stop(t0 + dur + 0.25);
    oscs.push(o);
  }

  // Brass envelope: fast but not instant attack, long body, natural release.
  const peak = gain;
  out.gain.setValueAtTime(0.0001, t0);
  out.gain.exponentialRampToValueAtTime(peak, t0 + 0.055);
  out.gain.setValueAtTime(peak, t0 + dur * 0.72);
  out.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.18);

  return out;
}

/**
 * Sound a call. `root` defaults to G2 — the cornu was a big low horn.
 * @returns {number} seconds the call will take
 */
export function playCall(ctx, dest, callId, { root = 98, gain = 0.42, when = 0 } = {}) {
  const c = CALLS[callId] || CALLS.fanfare;
  let t = (when || ctx.currentTime) + 0.02;
  for (let i = 0; i < c.notes.length; i++) {
    const f = root * Math.pow(2, c.notes[i] / 12);
    cornuNote(ctx, dest, f, t, c.durs[i], gain);
    t += c.durs[i] + c.gap;
  }
  return t - ctx.currentTime;
}

// ---------------------------------------------------------------------------
// The crowd
// ---------------------------------------------------------------------------

/**
 * A living crowd bed.
 *
 * Construction: filtered pink-ish noise for the murmur of thousands, three
 * parallel band-passes at roughly the formant regions of massed human voice
 * (300 / 900 / 2500 Hz), each gain-modulated independently so the texture
 * breathes instead of hissing. Excitement opens the upper bands and lifts the
 * whole bed; a roar is a fast envelope on top of it.
 *
 * Deliberately driven by the SAME excitement value as the visual crowd, so what
 * you hear and what you see cannot drift apart.
 */
/**
 * COMBAT FOLEY THE SAMPLE SET LACKS (duel-onscreen lane, 2026-12-01). The
 * shipped SFX have sword whooshes, flesh hits and shield thuds, but nothing
 * for blade meeting blade (the parry used the block sample pitched up — the
 * spec asks for "a distinct ring, not the block sound pitched up"), nothing
 * for a kick landing, and one whoosh for every blow. These are synthesised
 * on the spot: no file, no licence. Each returns its length in seconds.
 *   ring    steel on steel: four inharmonic partials of a struck bar over a
 *           bright click — the parry (and a clash)
 *   thud    a foot or a shield boss into a body: a pitch-dropping low thump
 *           under a muffled slap — the kick / bash
 *   whoosh  air past a blade, by weight: a light cut is short and high, a
 *           heavy is long, low and loud
 *   scuff   a quick-step's feet in the sand
 *   tick    a dry tap (a guard pressed on nothing: the missed parry)
 */
let _noiseBuf = null;
function noise(ctx) {
  if (_noiseBuf && _noiseBuf.sampleRate === ctx.sampleRate) return _noiseBuf;
  const len = Math.floor(ctx.sampleRate * 1.2);
  _noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = _noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return _noiseBuf;
}
function env(ctx, g, t0, a, peak, dec) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dec);
}
export function playFoley(ctx, dest, kind, { weight = 0.5, when = 0, bright = 1 } = {}) {
  const t0 = ctx.currentTime + when;
  if (kind === "ring") {
    const base = 1850 * (0.92 + Math.random() * 0.16) * bright;
    const parts = [[1, 0.5, 0.9], [2.76, 0.32, 0.65], [5.4, 0.18, 0.4], [8.93, 0.1, 0.22]];
    for (const [k, amp, dec] of parts) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = base * k;
      env(ctx, g, t0, 0.002, amp * 0.55, dec * (0.8 + weight * 0.5));
      o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dec * 1.4 + 0.05);
    }
    const n = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = noise(ctx); hp.type = "highpass"; hp.frequency.value = 3500;
    env(ctx, g, t0, 0.001, 0.5, 0.05);
    n.connect(hp); hp.connect(g); g.connect(dest); n.start(t0, Math.random() * 0.5, 0.08);
    return 1.0;
  }
  if (kind === "thud") {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(95, t0); o.frequency.exponentialRampToValueAtTime(42, t0 + 0.16);
    env(ctx, g, t0, 0.004, 0.9, 0.2);
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + 0.3);
    const n = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), gn = ctx.createGain();
    n.buffer = noise(ctx); lp.type = "lowpass"; lp.frequency.value = 900;
    env(ctx, gn, t0, 0.002, 0.55, 0.09);
    n.connect(lp); lp.connect(gn); gn.connect(dest); n.start(t0, Math.random() * 0.5, 0.15);
    return 0.3;
  }
  if (kind === "whoosh") {
    const w = Math.max(0, Math.min(1, weight));
    const dur = 0.16 + w * 0.3;
    const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = noise(ctx); bp.type = "bandpass"; bp.Q.value = 1.4 + w;
    const f0 = 2600 - w * 1500, f1 = 900 - w * 450;
    bp.frequency.setValueAtTime(f1, t0); bp.frequency.exponentialRampToValueAtTime(f0, t0 + dur * 0.55);
    bp.frequency.exponentialRampToValueAtTime(f1 * 0.8, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.35 + w * 0.5, t0 + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    n.connect(bp); bp.connect(g); g.connect(dest); n.start(t0, Math.random() * 0.4, dur + 0.05);
    return dur;
  }
  if (kind === "scuff") {
    const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = noise(ctx); bp.type = "bandpass"; bp.frequency.value = 1400; bp.Q.value = 0.7;
    env(ctx, g, t0, 0.01, 0.45, 0.22);
    n.connect(bp); bp.connect(g); g.connect(dest); n.start(t0, Math.random() * 0.5, 0.3);
    return 0.25;
  }
  if (kind === "tick") {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "triangle"; o.frequency.value = 520;
    env(ctx, g, t0, 0.002, 0.3, 0.05);
    o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + 0.08);
    return 0.08;
  }
  return 0;
}

/**
 * THE CROWD'S VOICE (v72, 2026-12-08): what thousands of people SAY, synthesised (no file, no licence).
 * The bed below is the stands' breath; these are their words: a crowd of `n` detuned voices (sawtooth
 * glottal sources at the pitch spread of a mixed crowd) through shared vowel formant filters, with a breath
 * of band-passed noise. Each returns its length in seconds.
 *   ooh     the gasp of a close call: a quick intake, then a rising-falling "oooh" (vowel u -> o)
 *   murmur  a grumble: low chatter, the stands turning to each other (a stall begins)
 *   boo     a long low "boooo" from a staggered crowd (a stall or a runner); `dur` sets its length
 *   cheer   a bright rising "aaah!" (a riposte, a perfect parry, a guard broken)
 *   chant   four stamps of thousands of feet with "HEI!" on the off-beats (a great stretch)
 * Levels are measured offline (tools/rig/v72_audio.js): nothing louder than the heavy hit.
 */
function crowdVoices(ctx, dest, { t0, n = 14, f0 = [130, 300], glide = null, vibrato = 5.5, spread = 0.18 }) {
  const sum = ctx.createGain(); sum.gain.value = 1 / Math.sqrt(n);
  const oscs = [];
  for (let i = 0; i < n; i++) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sawtooth";
    const f = f0[0] + Math.random() * (f0[1] - f0[0]);
    const on = t0 + Math.random() * spread;
    o.frequency.setValueAtTime(f, t0);
    if (glide) for (const [dt, k] of glide) o.frequency.linearRampToValueAtTime(f * k, t0 + dt);
    // each voice wavers on its own: a crowd, not an organ
    const lfo = ctx.createOscillator(), la = ctx.createGain();
    lfo.frequency.value = vibrato * (0.7 + Math.random() * 0.6); la.gain.value = f * 0.012;
    lfo.connect(la); la.connect(o.frequency);
    g.gain.setValueAtTime(0, t0); g.gain.setValueAtTime(0, on); g.gain.linearRampToValueAtTime(0.7 + Math.random() * 0.3, on + 0.06);
    o.connect(g); g.connect(sum);
    oscs.push(o, lfo);
  }
  sum.connect(dest);
  return { oscs, start: (t1) => { for (const o of oscs) { o.start(t0); o.stop(t1); } } };
}
function formants(ctx, src, dest, list) {
  // list: [[freq Hz, Q, gain, [ [dt, freq], ... ] ]]
  const out = [];
  for (const [f, q, g, moves, t0] of list) {
    const bp = ctx.createBiquadFilter(), gg = ctx.createGain();
    bp.type = "bandpass"; bp.frequency.value = f; bp.Q.value = q; gg.gain.value = g;
    if (moves) for (const [dt, fr] of moves) bp.frequency.linearRampToValueAtTime(fr, t0 + dt);
    src.connect(bp); bp.connect(gg); gg.connect(dest); out.push(bp);
  }
  return out;
}
export function playCrowdCall(ctx, dest, kind, { when = 0, dur = 1.6, n = 14 } = {}) {
  const t0 = ctx.currentTime + when;
  const env = ctx.createGain(); env.gain.value = 0; env.connect(dest);
  const vox = ctx.createGain(); vox.gain.value = 1;
  if (kind === "ooh") {
    // the intake: a short rising breath
    const nb = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ng = ctx.createGain();
    nb.buffer = noise(ctx); bp.type = "bandpass"; bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(900, t0); bp.frequency.exponentialRampToValueAtTime(2600, t0 + 0.22);
    ng.gain.setValueAtTime(0.0001, t0); ng.gain.exponentialRampToValueAtTime(0.35, t0 + 0.12); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
    nb.connect(bp); bp.connect(ng); ng.connect(dest); nb.start(t0, Math.random() * 0.5, 0.4);
    const T = 1.25, v = t0 + 0.14;
    const c = crowdVoices(ctx, vox, { t0: v, n, f0: [150, 330], glide: [[0.3, 1.12], [T, 0.82]], spread: 0.12 });
    formants(ctx, vox, env, [[330, 5, 1.0, [[0.4, 420], [T, 380]], v], [760, 6, 0.5, [[0.4, 880], [T, 800]], v], [2400, 4, 0.06, null, v]]);
    env.gain.setValueAtTime(0, v); env.gain.linearRampToValueAtTime(0.9, v + 0.22); env.gain.setTargetAtTime(0, v + 0.45, 0.28);
    c.start(v + T + 0.2);
    return T + 0.35;
  }
  if (kind === "boo") {
    const T = Math.max(0.8, dur);
    const c = crowdVoices(ctx, vox, { t0, n: n + 4, f0: [95, 190], glide: [[T * 0.3, 1.0], [T, 0.88]], vibrato: 4, spread: 0.45 });
    formants(ctx, vox, env, [[300, 5, 1.0, null, t0], [640, 6, 0.42, null, t0], [2300, 4, 0.04, null, t0]]);
    env.gain.setValueAtTime(0, t0); env.gain.linearRampToValueAtTime(0.85, t0 + 0.35);
    env.gain.setValueAtTime(0.85, t0 + T - 0.4); env.gain.linearRampToValueAtTime(0, t0 + T);
    c.start(t0 + T + 0.05);
    return T;
  }
  if (kind === "murmur") {
    // chatter: low voiced noise, gated in syllables
    const T = Math.max(0.8, dur);
    const nb = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), bp = ctx.createBiquadFilter(), am = ctx.createGain();
    nb.buffer = noise(ctx); nb.loop = true; lp.type = "lowpass"; lp.frequency.value = 900; bp.type = "bandpass"; bp.frequency.value = 520; bp.Q.value = 0.8;
    const syl = ctx.createOscillator(), sg = ctx.createGain();
    syl.frequency.value = 4.6; sg.gain.value = 0.35; am.gain.value = 0.55;
    syl.connect(sg); sg.connect(am.gain);
    nb.connect(lp); lp.connect(bp); bp.connect(am); am.connect(env);
    const c = crowdVoices(ctx, vox, { t0, n: 8, f0: [110, 220], glide: [[T, 0.95]], vibrato: 7, spread: 0.6 });
    formants(ctx, vox, env, [[480, 4, 0.35, null, t0], [1100, 5, 0.12, null, t0]]);
    env.gain.setValueAtTime(0, t0); env.gain.linearRampToValueAtTime(0.6, t0 + 0.5); env.gain.setValueAtTime(0.6, t0 + T - 0.5); env.gain.linearRampToValueAtTime(0, t0 + T);
    nb.start(t0); nb.stop(t0 + T + 0.05); syl.start(t0); syl.stop(t0 + T + 0.05); c.start(t0 + T + 0.05);
    return T;
  }
  if (kind === "cheer") {
    const T = 1.4;
    const c = crowdVoices(ctx, vox, { t0, n: n + 2, f0: [190, 420], glide: [[0.35, 1.18], [T, 1.05]], vibrato: 6.5, spread: 0.1 });
    formants(ctx, vox, env, [[760, 5, 1.0, null, t0], [1250, 6, 0.55, null, t0], [2700, 4, 0.12, null, t0]]);
    const nb = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), ng = ctx.createGain();
    nb.buffer = noise(ctx); hp.type = "bandpass"; hp.frequency.value = 2200; hp.Q.value = 0.6;
    ng.gain.setValueAtTime(0.0001, t0); ng.gain.exponentialRampToValueAtTime(0.3, t0 + 0.15); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + T);
    nb.connect(hp); hp.connect(ng); ng.connect(env); nb.start(t0, Math.random() * 0.2, T);
    env.gain.setValueAtTime(0, t0); env.gain.linearRampToValueAtTime(0.85, t0 + 0.12); env.gain.setTargetAtTime(0, t0 + 0.5, 0.35);
    c.start(t0 + T + 0.05);
    return T;
  }
  if (kind === "chant") {
    // STAMP, STAMP-HEI, STAMP, STAMP-HEI at 2 beats a second
    const beat = 0.5, beats = 4;
    env.gain.value = 1;
    for (let b = 0; b < beats; b++) {
      const tb = t0 + b * beat;
      // thousands of feet: a low thump smeared over 40 ms
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(70, tb); o.frequency.exponentialRampToValueAtTime(38, tb + 0.18);
      og.gain.setValueAtTime(0.0001, tb); og.gain.exponentialRampToValueAtTime(0.6, tb + 0.035); og.gain.exponentialRampToValueAtTime(0.0001, tb + 0.3);
      o.connect(og); og.connect(env); o.start(tb); o.stop(tb + 0.35);
      const nb = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), ng = ctx.createGain();
      nb.buffer = noise(ctx); lp.type = "lowpass"; lp.frequency.value = 420;
      ng.gain.setValueAtTime(0.0001, tb); ng.gain.exponentialRampToValueAtTime(0.5, tb + 0.04); ng.gain.exponentialRampToValueAtTime(0.0001, tb + 0.2);
      nb.connect(lp); lp.connect(ng); ng.connect(env); nb.start(tb, Math.random() * 0.5, 0.25);
      if (b % 2 === 1) {
        const tv = tb + 0.25, vb = ctx.createGain(), ve = ctx.createGain();
        const c = crowdVoices(ctx, vb, { t0: tv, n: 10, f0: [150, 300], glide: [[0.18, 0.9]], spread: 0.04 });
        formants(ctx, vb, ve, [[560, 5, 1.0, null, tv], [1750, 6, 0.4, null, tv]]);
        ve.gain.setValueAtTime(0, tv); ve.gain.linearRampToValueAtTime(0.8, tv + 0.03); ve.gain.setTargetAtTime(0, tv + 0.1, 0.06);
        ve.connect(env); c.start(tv + 0.4);
      }
    }
    return beats * beat + 0.3;
  }
  return 0;
}

export class CrowdVoice {
  constructor(ctx, dest) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest);

    // --- the noise bed ---------------------------------------------------
    const len = Math.floor(ctx.sampleRate * 4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    // Pink-ish noise via a cheap running-sum filter — white noise alone reads
    // as radio static, not people.
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.0990460;
      b1 = 0.96300 * b1 + w * 0.2965164;
      b2 = 0.57000 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
    }
    this.src = ctx.createBufferSource();
    this.src.buffer = buf;
    this.src.loop = true;

    this.bands = [];
    for (const [freq, q, g] of [[300, 0.9, 0.55], [900, 1.2, 0.40], [2500, 1.6, 0.16]]) {
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = freq;
      f.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = g;
      this.src.connect(f);
      f.connect(gain);
      gain.connect(this.out);
      this.bands.push({ f, gain, base: g });
    }
    this.src.start();

    // A slow wobble on the mid band keeps the bed from sounding static.
    this.lfo = ctx.createOscillator();
    this.lfoAmt = ctx.createGain();
    this.lfo.frequency.value = 0.13;
    this.lfoAmt.gain.value = 0.06;
    this.lfo.connect(this.lfoAmt);
    this.lfoAmt.connect(this.bands[1].gain.gain);
    this.lfo.start();

    this.level = 0;
  }

  /** Fade the bed in over `s` seconds. */
  start(s = 2.0) {
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.linearRampToValueAtTime(0.22, t + s);
  }

  stop(s = 1.2) {
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.linearRampToValueAtTime(0, t + s);
  }

  /**
   * Track the visual crowd's excitement, 0..1. Higher excitement lifts the bed
   * and opens the bright band, which is what "thousands of people getting
   * louder AND shriller" actually is.
   */
  setExcitement(v) {
    const t = this.ctx.currentTime;
    const e = Math.max(0, Math.min(1, v));
    this.level = e;
    this.out.gain.setTargetAtTime(0.16 + e * 0.34, t, 0.5);
    this.bands[2].gain.gain.setTargetAtTime(this.bands[2].base + e * 0.42, t, 0.4);
    this.bands[1].gain.gain.setTargetAtTime(this.bands[1].base + e * 0.22, t, 0.4);
  }

  /**
   * A surge on top of the bed — a hit landing, a kill, a gate opening.
   * @param {number} strength 0..1
   * @param {number} attack seconds to peak (a gasp is slow, a roar is fast)
   */
  surge(strength = 1, attack = 0.18) {
    const t = this.ctx.currentTime;
    const g = this.out.gain;
    const peak = Math.min(0.85, 0.2 + strength * 0.55);
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(peak, t + attack);
    g.setTargetAtTime(0.16 + this.level * 0.34, t + attack + 0.15, 0.9);

    // Open the bright band with the surge so the roar has edge.
    const hi = this.bands[2].gain.gain;
    hi.cancelScheduledValues(t);
    hi.setValueAtTime(hi.value, t);
    hi.linearRampToValueAtTime(this.bands[2].base + strength * 0.9, t + attack);
    hi.setTargetAtTime(this.bands[2].base + this.level * 0.42, t + attack + 0.2, 0.8);
  }

  /**
   * The hush before something big — the mob dropping to a murmur is far more
   * dramatic than any noise you can add.
   */
  hush(depth = 0.75, hold = 0.8) {
    const t = this.ctx.currentTime;
    const g = this.out.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.16 * (1 - depth), t + 0.35);
    g.setTargetAtTime(0.16 + this.level * 0.34, t + 0.35 + hold, 0.7);
  }

  dispose() {
    try { this.src.stop(); this.lfo.stop(); } catch (e) { /* already stopped */ }
    this.out.disconnect();
  }
}
