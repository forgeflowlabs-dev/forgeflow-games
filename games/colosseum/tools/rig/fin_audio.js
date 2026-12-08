// Finish lane (2026-12-07): THE COMBAT SOUNDS, MEASURED (nobody can listen). Evaluated in the game page
// (node fin_drive.mjs --port=9334 eval @fin_audio.js -> returns JSON). Every cue the fight fires is rendered
// in an OfflineAudioContext exactly as boot.js fires it (the sample or the synth.js foley, its gain, its bus
// volume, a man 1.2 m away), alone and in the bundles one sim event fires together (a hit = the hit sample +
// the thud + the hurt voice). Peak and RMS (first 0.3 s) in dBFS, BEFORE the master limiter, at master 0.8.
// The bars the lead set: no cue louder than the hit, nothing clipping (peak < 0 dBFS).
(async () => {
  const A = __FFG3D__.audio;
  const syn = await import(new URL("runtime/core/synth.js", location.href).href);
  const SR = 48000;
  const vol = Object.assign({ master: 0.8, sfx: 0.9, voice: 0.85 }, A.volumes || {});
  const dist = 1 / (1 + 1.2 * 1.2 * 0.012);
  const bufs = new Map();
  async function buf(name) {
    if (bufs.has(name)) return bufs.get(name);
    let b = A.buffers && A.buffers.get(name);
    if (!b) { const r = await fetch(`${A.base || "assets/audio"}/sfx/${name}.ogg`); const ab = await r.arrayBuffer(); b = await new OfflineAudioContext(1, SR, SR).decodeAudioData(ab); }
    bufs.set(name, b); return b;
  }
  const CUE = { swing: ["sword_swing_1", "sword_swing_2", "sword_swing_3"], hit: ["sword_hit_1", "sword_hit_2", "sword_hit_3"], block: ["block_1", "block_2", "block_3"],
    shield_break: ["shield_break"], effort: ["vo_effort_1", "vo_effort_2", "vo_effort_3", "vo_effort_4"], hurt: ["vo_hurt_1", "vo_hurt_2", "vo_hurt_3", "vo_hurt_4"],
    death: ["vo_death_1", "vo_death_2", "vo_death_3", "vo_death_4"], click: ["ui_click"] };
  const VOICE = new Set(["effort", "hurt", "death"]);
  // the trims audio.js applies at play() / foley() (read from the page's own module when it exports them; else these)
  const TRIM = { block: 0.55, shield_break: 0.5, death: 0.72 }, FTRIM = { thud: 0.78, ring: 0.6 };
  const useTrim = !location.search.includes("untrimmed");
  // one render: a list of parts { s: cue | f: foley kind, gain, rate, weight, bright, when, v: variant index }
  async function render(parts) {
    const ctx = new OfflineAudioContext(1, Math.round(SR * 2.0), SR);
    for (const p of parts) {
      const busV = p.f ? vol.sfx : VOICE.has(p.s) ? vol.voice : vol.sfx;
      const tr = useTrim ? (p.f ? FTRIM[p.f] : TRIM[p.s]) ?? 1 : 1;
      const g = ctx.createGain(); g.gain.value = Math.min(2, (p.gain ?? 1) * tr * dist) * busV * vol.master; g.connect(ctx.destination);
      if (p.f) syn.playFoley(ctx, g, p.f, { weight: p.weight ?? 0.5, when: p.when || 0, bright: p.bright ?? 1 });
      else { const names = CUE[p.s]; const b = await buf(names[(p.v || 0) % names.length]); const src = ctx.createBufferSource(); src.buffer = b; src.playbackRate.value = p.rate ?? 1; src.connect(g); src.start(p.when || 0); }
    }
    const out = await ctx.startRendering(); const d = out.getChannelData(0);
    let pk = 0, ss = 0; const n = Math.round(SR * 0.3);
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; }
    // RMS over the loudest 0.3 s window (hop 10 ms)
    let best = 0; for (let s0 = 0; s0 + n <= d.length; s0 += SR / 100) { let s = 0; for (let i = s0; i < s0 + n; i++) s += d[i] * d[i]; if (s > best) best = s; }
    ss = best;
    const db = (x) => x > 0 ? +(20 * Math.log10(x)).toFixed(1) : -120;
    return { peak: db(pk), rms: db(Math.sqrt(ss / n)) };
  }
  const W = 0.5;   // a light's MOVE_WEIGHT is about this; heavy 1.0
  const cues = {
    "hit (light)": [{ s: "hit", gain: 0.7 + W * 0.3 }],
    "hit (heavy)": [{ s: "hit", gain: 1.0 }],
    "thud": [{ f: "thud", gain: 0.9 }],
    "hurt voice": [{ s: "hurt", gain: 0.45 + W * 0.4 }],
    "block (shield)": [{ s: "block", gain: 0.7 }],
    "block (shield, heavy)": [{ s: "block", gain: 0.95 }],
    "block (blade) ring+block": [{ f: "ring", gain: 0.45, weight: 0.1, bright: 1.25 }, { s: "block", gain: 0.35, rate: 1.4 }],
    "parry ring": [{ f: "ring", gain: 1.0, weight: 0.6 }],
    "parry ring (heavy)": [{ f: "ring", gain: 1.0, weight: 1 }],
    "whoosh (light)": [{ f: "whoosh", gain: 0.55 + W * 0.45, weight: W }],
    "whoosh (heavy)": [{ f: "whoosh", gain: 1.0, weight: 1 }],
    "swing sample": [{ s: "swing", gain: 0.55 }],
    "effort voice": [{ s: "effort", gain: 0.55, rate: 0.95 }],
    "kicked thud": [{ f: "thud", gain: 1.0 }],
    "scuff": [{ f: "scuff", gain: 0.7 }],
    "tick (parry miss)": [{ f: "tick", gain: 0.6 }],
    "riposte ring": [{ f: "ring", gain: 0.25, weight: 0.2, when: 0.04 }],
    "death voice": [{ s: "death", gain: 1.0 }],
    "shield break": [{ s: "shield_break", gain: 1.0 }],
    "clash ring": [{ f: "ring", gain: 0.9, weight: 1, bright: 0.8 }],
  };
  const bundles = {
    "EVENT hit (light): hit + thud + hurt": [{ s: "hit", gain: 0.7 + W * 0.3 }, { f: "thud", gain: 0.9 }, { s: "hurt", gain: 0.45 + W * 0.4 }],
    "EVENT hit (heavy): hit + thud + hurt": [{ s: "hit", gain: 1.0 }, { f: "thud", gain: 0.9 }, { s: "hurt", gain: 0.85 }],
    "EVENT riposte hit: hit + ring + thud + hurt": [{ s: "hit", gain: 1.0 }, { f: "ring", gain: 0.25, weight: 0.2, when: 0.04 }, { f: "thud", gain: 0.9 }, { s: "hurt", gain: 0.85 }],
    "EVENT kicked (guarded): thud + block + hurt": [{ f: "thud", gain: 1.0 }, { s: "block", gain: 0.55, rate: 0.8 }, { s: "hurt", gain: 0.4 }],
    "EVENT parry: ring + whoosh of the blow": [{ f: "ring", gain: 1.0, weight: 1 }, { f: "whoosh", gain: 1.0, weight: 1 }],
    "EVENT kill: hit + death + thud": [{ s: "hit", gain: 1.0 }, { s: "death", gain: 1.0 }, { f: "thud", gain: 0.9 }],
    "WORST: two men hit at once + clash": [{ s: "hit", gain: 1.0 }, { s: "hit", gain: 1.0, v: 1 }, { f: "thud", gain: 1.0 }, { s: "hurt", gain: 0.85 }, { s: "hurt", gain: 0.85, v: 1 }, { f: "ring", gain: 0.9, weight: 1, bright: 0.8 }],
  };
  const out = { setup: { sampleRate: SR, volumes: vol, distance_m: 1.2, note: "pre-limiter; master limiter threshold -3 dBFS, ratio 20" }, cues: {}, bundles: {} };
  for (const [k, v] of Object.entries(cues)) {
    // the loudest of the sample's variants
    let worst = null;
    const variants = v.some((p) => p.s) ? 4 : 1;
    for (let i = 0; i < variants; i++) { const r = await render(v.map((p) => ({ ...p, v: i }))); if (!worst || r.peak > worst.peak) worst = r; }
    out.cues[k] = worst;
  }
  for (const [k, v] of Object.entries(bundles)) out.bundles[k] = await render(v);
  const hitPk = Math.max(out.cues["hit (light)"].peak, out.cues["hit (heavy)"].peak);
  out.louderThanHit = Object.entries(out.cues).filter(([k, r]) => !k.startsWith("hit") && r.peak > hitPk + 0.05).map(([k, r]) => `${k} ${r.peak} > hit ${hitPk}`);
  out.clipping = [...Object.entries(out.cues), ...Object.entries(out.bundles)].filter(([, r]) => r.peak >= 0).map(([k, r]) => `${k} ${r.peak}`);
  return JSON.stringify(out);
})()
