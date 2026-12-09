// v72 (2026-12-08): THE CROWD'S NEW CALLS, MEASURED the way fin_audio.js measures the fight's cues. Evaluated in
// the game page (node fin_drive.mjs --port=9334 eval @v72_audio.js). Each crowdCall kind is rendered in an
// OfflineAudioContext through synth.js playCrowdCall exactly as audio.js crowdCall wires it (CROWD_CALL_LEVEL x
// the largest gain drama.js passes, the crowd bus volume, master 0.8), plus the reverb send taken as a DRY copy
// at 0.45 (an upper bound: the real send goes through the bowl's impulse, which spreads it out). Peak and RMS
// (loudest 0.3 s) in dBFS before the master limiter. Bars: no call louder than the heavy hit, no clipping, also
// with a call stacked on the event it answers (riposte hit + cheer, parry + cheer, kill + cheer).
(async () => {
  const A = __FFG3D__.audio;
  const syn = await import(new URL("runtime/core/synth.js", location.href).href);
  const au = await import(new URL("runtime/core/audio.js", location.href).href);
  const LVL = au.CROWD_CALL_LEVEL;
  const SR = 48000;
  const vol = Object.assign({ master: 0.8, sfx: 0.9, voice: 0.85, crowd: 0.7 }, A.volumes || {});
  const dist = 1 / (1 + 1.2 * 1.2 * 0.012);
  const bufs = new Map();
  async function buf(name) {
    if (bufs.has(name)) return bufs.get(name);
    let b = A.buffers && A.buffers.get(name);
    if (!b) { const r = await fetch(`${A.base || "assets/audio"}/sfx/${name}.ogg`); b = await new OfflineAudioContext(1, SR, SR).decodeAudioData(await r.arrayBuffer()); }
    bufs.set(name, b); return b;
  }
  const CUE = { hit: ["sword_hit_1", "sword_hit_2", "sword_hit_3"], hurt: ["vo_hurt_1", "vo_hurt_2", "vo_hurt_3", "vo_hurt_4"], death: ["vo_death_1", "vo_death_2", "vo_death_3", "vo_death_4"] };
  const VOICE = new Set(["hurt", "death"]);
  const TRIM = { death: 0.72 }, FTRIM = { thud: 0.78, ring: 0.6 };
  async function render(parts, secs = 3.2) {
    const ctx = new OfflineAudioContext(1, Math.round(SR * secs), SR);
    for (const p of parts) {
      const g = ctx.createGain(); g.connect(ctx.destination);
      if (p.call) {
        // crowdCall: gain x level -> crowd bus -> master; + the reverb send (0.45) as a dry copy
        g.gain.value = Math.min(1.5, p.gain * (LVL[p.call] ?? 0.5)) * vol.crowd * vol.master * (1 + 0.45);
        syn.playCrowdCall(ctx, g, p.call, { dur: p.dur, when: p.when || 0 });
        continue;
      }
      const busV = p.f ? vol.sfx : VOICE.has(p.s) ? vol.voice : vol.sfx;
      const tr = (p.f ? FTRIM[p.f] : TRIM[p.s]) ?? 1;
      g.gain.value = Math.min(2, (p.gain ?? 1) * tr * dist) * busV * vol.master;
      if (p.f) syn.playFoley(ctx, g, p.f, { weight: p.weight ?? 0.5, when: p.when || 0, bright: p.bright ?? 1 });
      else { const b = await buf(CUE[p.s][(p.v || 0) % CUE[p.s].length]); const src = ctx.createBufferSource(); src.buffer = b; src.connect(g); src.start(p.when || 0); }
    }
    const d = (await ctx.startRendering()).getChannelData(0);
    let pk = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; }
    const n = Math.round(SR * 0.3); let best = 0;
    for (let s0 = 0; s0 + n <= d.length; s0 += SR / 100) { let s = 0; for (let i = s0; i < s0 + n; i++) s += d[i] * d[i]; if (s > best) best = s; }
    const db = (x) => x > 0 ? +(20 * Math.log10(x)).toFixed(1) : -120;
    return { peak: db(pk), rms: db(Math.sqrt(best / n)) };
  }
  const out = { setup: { sampleRate: SR, volumes: vol, CROWD_CALL_LEVEL: LVL, note: "pre-limiter; reverb send counted as a dry copy at 0.45 (upper bound)" }, ref: {}, calls: {}, stacked: {} };
  let hit = null;
  for (let v = 0; v < 3; v++) { const r = await render([{ s: "hit", gain: 1.0, v }], 2); if (!hit || r.peak > hit.peak) hit = r; }
  out.ref["hit (heavy)"] = hit;
  // the largest gain drama.js passes for each kind; the synth is seeded per call, so 4 renders each
  const calls = { ooh: { call: "ooh", gain: 1.0 }, cheer: { call: "cheer", gain: 1.0 }, boo: { call: "boo", gain: 1.0, dur: 2.4 }, murmur: { call: "murmur", gain: 0.8, dur: 2.2 }, chant: { call: "chant", gain: 0.9 } };
  for (const [k, c] of Object.entries(calls)) { let w = null; for (let i = 0; i < 4; i++) { const r = await render([c]); if (!w || r.peak > w.peak) w = r; } out.calls[k] = w; }
  const W = 0.5;
  out.stacked["riposte hit + cheer"] = await render([{ s: "hit", gain: 1.0 }, { f: "ring", gain: 0.25, weight: 0.2, when: 0.04 }, { f: "thud", gain: 0.9 }, { s: "hurt", gain: 0.85 }, { call: "cheer", gain: 0.85 }]);
  out.stacked["perfect parry ring + cheer"] = await render([{ f: "ring", gain: 1.0, weight: 1 }, { f: "whoosh", gain: 1.0, weight: 1 }, { call: "cheer", gain: 1.0 }]);
  out.stacked["light hit + ooh (close call)"] = await render([{ s: "hit", gain: 0.7 + W * 0.3 }, { f: "thud", gain: 0.9 }, { call: "ooh", gain: 1.0 }]);
  out.stacked["kill + cheer"] = await render([{ s: "hit", gain: 1.0 }, { s: "death", gain: 1.0 }, { f: "thud", gain: 0.9 }, { call: "cheer", gain: 0.85 }]);
  out.stacked["boo + chant overlap (worst crowd)"] = await render([{ call: "boo", gain: 1.0, dur: 2.4 }, { call: "chant", gain: 0.9 }, { call: "cheer", gain: 1.0 }]);
  out.louderThanHeavyHit = Object.entries(out.calls).filter(([, r]) => r.peak > hit.peak + 0.05).map(([k, r]) => `${k} ${r.peak} > ${hit.peak}`);
  out.clipping = [...Object.entries(out.calls), ...Object.entries(out.stacked)].filter(([, r]) => r.peak >= 0).map(([k, r]) => `${k} ${r.peak}`);
  return JSON.stringify(out);
})()
