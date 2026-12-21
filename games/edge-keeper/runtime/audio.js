/** Procedural SFX + local music bed. Original synthesis; music from GrokUI library, not antics. */

const MUSIC_URL = './assets/audio/music.mp3';

let ctx = null;
let bus = null;
let conv = null;
let muted = false;
let musicEl = null;
let musicWant = false;

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    bus = ctx.createGain();
    bus.gain.value = 0.9;
    conv = ctx.createConvolver();
    conv.buffer = impulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    const dry = ctx.createGain();
    dry.gain.value = 0.85;
    bus.connect(dry);
    bus.connect(conv);
    conv.connect(wet);
    dry.connect(ctx.destination);
    wet.connect(ctx.destination);
    try {
      window.__AUDIO_CTX__ = ctx;
    } catch {
      /* ignore */
    }
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function impulse(c, secs = 1.4, decay = 3.2) {
  const n = Math.floor(c.sampleRate * secs);
  const buf = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let s = (0x9e3779b9 + ch * 17) >>> 0;
    let prev = 0;
    for (let i = 0; i < n; i++) {
      s = (Math.imul(s ^ (s >>> 13), 2246822519) + 0x165667b1) >>> 0;
      const white = ((s >>> 8) / 8388608) - 1;
      const bright = white - prev * 0.62;
      prev = white;
      d[i] = bright * Math.pow(1 - i / n, decay);
    }
  }
  return buf;
}

export function isMuted() {
  return muted;
}

export function setMuted(v) {
  muted = !!v;
  try {
    localStorage.setItem('edgekeep_mute', muted ? '1' : '0');
  } catch {
    /* ignore */
  }
  if (muted) {
    if (ctx) ctx.suspend();
    if (musicEl) musicEl.pause();
  } else {
    ac();
    if (musicWant) playMusicEl();
  }
}

export function loadMute() {
  try {
    muted = localStorage.getItem('edgekeep_mute') === '1' || localStorage.getItem('sideout_mute') === '1';
  } catch {
    muted = false;
  }
  return muted;
}

function envGain(c, t, a, d, peak) {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  g.gain.setValueAtTime(0, t + a + d + 0.002);
  return g;
}

function tone(type, f0, f1, a, d, peak) {
  if (muted) return;
  const c = ac();
  if (!c || !bus) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + a + d);
  const g = envGain(c, t, a, d, peak);
  o.connect(g);
  g.connect(bus);
  o.start(t);
  o.stop(t + a + d + 0.05);
}

function noiseHit({ d = 0.1, peak = 0.12, f = 1200, q = 1, sweepTo = 0 } = {}) {
  if (muted) return;
  const c = ac();
  if (!c || !bus) return;
  const t = c.currentTime;
  const n = Math.max(1, (c.sampleRate * (d + 0.08)) | 0);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(f, t);
  if (sweepTo) bp.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), t + d);
  bp.Q.value = q;
  const g = envGain(c, t, 0.004, d, peak);
  src.connect(bp);
  bp.connect(g);
  g.connect(bus);
  src.start(t);
  src.stop(t + d + 0.08);
}

export function sfx(kind, opts = {}) {
  if (muted) return;
  switch (kind) {
    case 'hit': {
      const s = Math.max(0, Math.min(1, opts.speed ?? 0.3));
      const f = 170 + 300 * s;
      tone('triangle', f * 2.2, f, 0.004, 0.085, 0.28);
      tone('square', f * 4.1, f * 2, 0.002, 0.035, 0.09);
      break;
    }
    case 'wall':
      noiseHit({ d: 0.05, peak: 0.08, f: 2600, q: 1.4, sweepTo: 1200 });
      break;
    case 'miss':
      tone('sawtooth', 233, 150, 0.006, 0.5, 0.22);
      tone('sawtooth', 220, 141, 0.006, 0.5, 0.22);
      noiseHit({ d: 0.16, peak: 0.12, f: 900, q: 0.7, sweepTo: 180 });
      break;
    case 'shatter':
      noiseHit({ d: 0.28, peak: 0.16, f: 500, q: 0.6, sweepTo: 90 });
      tone('square', 90, 48, 0.01, 0.32, 0.1);
      break;
    case 'place':
      tone('triangle', 640, 880, 0.006, 0.1, 0.08);
      break;
    case 'refuse':
      tone('square', 140, 110, 0.004, 0.08, 0.05);
      break;
    case 'ball':
      tone('square', 880, 1320, 0.006, 0.12, 0.06);
      tone('triangle', 1320, 990, 0.01, 0.14, 0.04);
      break;
    case 'go':
      tone('square', 440, 440, 0.006, 0.1, 0.08);
      tone('square', 660, 660, 0.01, 0.14, 0.07);
      break;
    case 'over':
      tone('triangle', 330, 247, 0.02, 0.35, 0.08);
      tone('sine', 196, 130, 0.03, 0.5, 0.06);
      break;
    case 'tick':
      tone('square', 700, 700, 0.003, 0.04, 0.03);
      break;
    case 'cache':
      tone('triangle', 620, 1240, 0.004, 0.12, 0.2);
      tone('square', 1560, 1560, 0.003, 0.1, 0.1);
      break;
    case 'trap':
      tone('sawtooth', 420, 180, 0.005, 0.28, 0.18);
      noiseHit({ d: 0.12, peak: 0.1, f: 700, q: 0.8, sweepTo: 240 });
      break;
    case 'dud':
      noiseHit({ d: 0.09, peak: 0.1, f: 420, q: 2.2, sweepTo: 260 });
      tone('sine', 190, 150, 0.004, 0.11, 0.08);
      break;
    case 'expire':
      tone('triangle', 740, 370, 0.005, 0.16, 0.09);
      break;
    case 'peg':
    case 'spin':
      noiseHit({ d: 0.07, peak: 0.08, f: 1400, q: 1.2, sweepTo: 700 });
      break;
    case 'warp':
      tone('sine', 240, 980, 0.004, 0.16, 0.16);
      tone('triangle', 980, 220, 0.01, 0.18, 0.1);
      noiseHit({ d: 0.1, peak: 0.08, f: 900, q: 0.8, sweepTo: 280 });
      break;
    default:
      break;
  }
}

function ensureMusic() {
  if (musicEl) return musicEl;
  musicEl = new Audio(MUSIC_URL);
  musicEl.loop = true;
  musicEl.preload = 'auto';
  musicEl.volume = 0.22;
  try {
    window.__GAME_AUDIO__ = window.__GAME_AUDIO__ || [];
    if (!window.__GAME_AUDIO__.includes(musicEl)) window.__GAME_AUDIO__.push(musicEl);
  } catch {
    /* ignore */
  }
  return musicEl;
}

function playMusicEl() {
  const el = ensureMusic();
  const p = el.play();
  if (p && p.catch) p.catch(() => {});
}

export function startMusic() {
  musicWant = true;
  if (muted) return;
  ac();
  playMusicEl();
}

export function stopMusic() {
  musicWant = false;
  if (musicEl) {
    musicEl.pause();
    musicEl.currentTime = 0;
  }
}

export function unlock() {
  ac();
  if (musicWant && !muted) playMusicEl();
}
