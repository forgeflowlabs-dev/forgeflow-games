// Colosseum — the audio system.
//
// One AudioContext, four mixer buses (music / sfx / crowd / voice) so the
// settings screen can move each independently, and a pooled decode cache so a
// clash of steel never allocates mid-fight.
//
// AUTOPLAY: browsers refuse to start an AudioContext without a user gesture.
// Rather than fight it, everything queued before the first gesture is held and
// released on unlock — so a horn cued during the loading screen still sounds,
// just at the right moment.
//
// SPATIALISATION is deliberately cheap: a stereo pan and a distance rolloff
// computed from the listener, not a PannerNode per source. At the ranges a
// gladiator fight happens over, full HRTF costs CPU for something nobody can
// hear, and the panning is what actually helps the player locate a second
// attacker.

import { CrowdVoice, playCall, playFoley, playCrowdCall } from "./synth.js";
import { clamp } from "./util.js";

const MUSIC = ["menu", "ludus", "prematch", "combat", "combat2", "boss", "victory", "defeat"];

const SFX = [
  "sword_swing_1", "sword_swing_2", "sword_swing_3",
  "sword_hit_1", "sword_hit_2", "sword_hit_3",
  "block_1", "block_2", "block_3", "shield_break",
  "step_sand_1", "step_sand_2", "step_sand_3", "step_sand_4",
  "beast_roar_1", "beast_roar_2",
  "gate_iron", "stone_grind",
  "ui_click", "ui_confirm", "ui_back", "coin", "equip",
  "vo_effort_1", "vo_effort_2", "vo_effort_3", "vo_effort_4",
  "vo_hurt_1", "vo_hurt_2", "vo_hurt_3", "vo_hurt_4",
  "vo_death_1", "vo_death_2", "vo_death_3", "vo_death_4",
];

/** Named cues -> the variants they may pick from. */
const CUE = {
  swing: ["sword_swing_1", "sword_swing_2", "sword_swing_3"],
  hit: ["sword_hit_1", "sword_hit_2", "sword_hit_3"],
  block: ["block_1", "block_2", "block_3"],
  parry: ["block_1", "block_2"],
  shield_break: ["shield_break"],
  step: ["step_sand_1", "step_sand_2", "step_sand_3", "step_sand_4"],
  beast: ["beast_roar_1", "beast_roar_2"],
  gate: ["gate_iron"],
  trapdoor: ["stone_grind"],
  click: ["ui_click"],
  confirm: ["ui_confirm"],
  back: ["ui_back"],
  coin: ["coin"],
  equip: ["equip"],
  effort: ["vo_effort_1", "vo_effort_2", "vo_effort_3", "vo_effort_4"],
  // NOTE: DRY_CUES below excludes the UI cues from the arena reverb.
  hurt: ["vo_hurt_1", "vo_hurt_2", "vo_hurt_3", "vo_hurt_4"],
  death: ["vo_death_1", "vo_death_2", "vo_death_3", "vo_death_4"],
};
/**
 * Cues that must NOT be sent to the arena reverb.
 *
 * The convolver models an 87 x 55 m stone bowl. That is right for anything
 * happening ON the sand and wrong for anything happening in the player's
 * interface — a menu click with a 2.6 s tail sounds like the UI is being
 * operated from inside the building.
 */
const DRY_CUES = new Set(["click", "confirm", "back", "coin", "equip"]);

/**
 * LEVEL TRIMS (finish lane, 2026-12-07), measured, since nobody can listen: tools/rig/fin_audio.js renders
 * every combat cue offline exactly as boot.js fires it. Before these, a heavy block peaked at -1.4 dBFS and a
 * shield break at -0.9 against the heavy HIT's -6.2 (the flesh blow was not the loudest thing in a fight),
 * and a heavy hit's own bundle (hit + thud + hurt) reached +0.9 dBFS before the limiter. Each trim brings
 * its cue's loudest variant under the heavy hit; the hit itself is unchanged. Applied at play() / foley().
 */
const CUE_TRIM = { block: 0.55, parry: 0.55, shield_break: 0.5, death: 0.72 };
const FOLEY_TRIM = { thud: 0.78, ring: 0.6 };
/** (v72) The crowd's words (crowdCall), level per call before the call's own gain; set from the offline
 *  measurement (tools/rig/v72_audio.js): every call's loudest render stays under the heavy hit. */
export const CROWD_CALL_LEVEL = { ooh: 0.5, murmur: 0.45, boo: 0.5, cheer: 0.5, chant: 0.5 };


export class Audio {
  constructor({ base = "assets/audio", volumes = null } = {}) {
    this.base = base;
    this.ctx = null;
    this.unlocked = false;
    this.buffers = new Map();
    this.pending = [];
    this.crowd = null;
    this.currentMusic = null;
    this.musicEl = null;
    this._musicPool = new Map();
    this.listener = { x: 0, z: 0, yaw: 0 };
    this._lastStep = 0;

    this.volumes = Object.assign(
      { master: 0.8, music: 0.5, sfx: 0.9, crowd: 0.7, voice: 0.85 },
      volumes || {}
    );

    // The first gesture anywhere unlocks audio.
    this._unlock = () => this.unlock();
    for (const ev of ["pointerdown", "keydown", "touchstart"]) {
      window.addEventListener(ev, this._unlock, { once: false, passive: true });
    }
  }

  // -- lifecycle -----------------------------------------------------------

  unlock() {
    if (this.unlocked) return true;
    try {
      this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) { return false; }
    if (this.ctx.state === "suspended") this.ctx.resume();

    this.master = this.ctx.createGain();
    this.master.gain.value = this.volumes.master;

    // A limiter on the master. Peaks were running hot — the verdict fanfare
    // stacked over a crowd surge clips a naive chain — and clipping in a
    // browser is a nasty crackle rather than a warm squash.
    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3.0;
    this.limiter.knee.value = 0.0;
    this.limiter.ratio.value = 20.0;   // brick wall
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.18;
    this.master.connect(this.limiter);
    this.limiter.connect(this.ctx.destination);

    this.bus = {};
    for (const b of ["music", "sfx", "crowd", "voice"]) {
      const g = this.ctx.createGain();
      g.gain.value = this.volumes[b];
      g.connect(this.master);
      this.bus[b] = g;
    }

    this._buildReverb();

    this.crowd = new CrowdVoice(this.ctx, this.bus.crowd);
    this.unlocked = true;

    for (const ev of ["pointerdown", "keydown", "touchstart"]) {
      window.removeEventListener(ev, this._unlock);
    }

    // Release anything that was cued before the gesture.
    const q = this.pending.splice(0);
    for (const fn of q) { try { fn(); } catch (e) { /* a stale cue is harmless */ } }
    return true;
  }

  /** Decode every SFX. Music streams via <audio> and is not decoded. */
  async preload(onProgress = null) {
    if (!this.unlocked) this.unlock();
    if (!this.ctx) return { loaded: 0, failed: SFX.length };
    let loaded = 0, failed = 0;
    await Promise.all(SFX.map(async (name) => {
      try {
        const r = await fetch(`${this.base}/sfx/${name}.ogg`);
        if (!r.ok) throw new Error(`${r.status}`);
        const ab = await r.arrayBuffer();
        this.buffers.set(name, await this.ctx.decodeAudioData(ab));
        loaded++;
      } catch (e) {
        failed++;
      }
      if (onProgress) onProgress((loaded + failed) / SFX.length);
    }));
    return { loaded, failed };
  }

  /**
   * Convolution reverb for the bowl, with the impulse response SYNTHESISED
   * rather than shipped.
   *
   * The game was bone dry. Every sword hit, every footfall and every shout
   * landed as if it happened in a padded room, inside an 87 x 55 m stone
   * ellipse walled by four tiers of travertine — the one acoustic fact a
   * player would notice without being able to name it.
   *
   * Generating the IR beats shipping one on every axis that matters here: a
   * decent hall IR is 200-500 KB of WAV, it would need a licence entry, and a
   * generated one can be DERIVED FROM THE ARENA'S OWN DIMENSIONS. The model:
   *
   *  - Predelay from the real geometry. The near cavea wall is ~27 m off the
   *    centre of the sand, so the first reflection arrives at 2 x 27 / 343 =
   *    ~157 ms. That gap is what makes a space read as large rather than
   *    merely wet.
   *  - A handful of discrete early reflections at the ellipse's major and
   *    minor axis distances, because an ellipse has strong specular returns
   *    that a pure noise tail does not reproduce.
   *  - An exponentially decaying noise tail, RT60 ~2.6 s. Stone is
   *    reflective, but 40,000 bodies and a sand floor absorb enormously — a
   *    bare stone bowl would ring for 6 s and be unlistenable under gameplay.
   *  - Low-passed progressively through the tail, since air and soft bodies
   *    eat high frequencies faster than lows. Without this the tail hisses.
   *  - Decorrelated L/R so it images wide instead of collapsing to a point.
   */
  _buildReverb() {
    try {
      const ctx = this.ctx;
      const sr = ctx.sampleRate;
      const rt60 = 2.6;
      const preDelay = 0.157;                      // 2 x 27 m / 343 m/s
      const len = Math.floor(sr * (preDelay + rt60));
      const ir = ctx.createBuffer(2, len, sr);
      const pre = Math.floor(sr * preDelay);

      // Early reflections: distance in metres -> delay, amplitude by 1/r.
      const early = [27, 34, 43.5, 55, 62, 78];

      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        let lp = 0;
        for (let i = pre; i < len; i++) {
          const t = (i - pre) / sr;
          // -60 dB over rt60 seconds.
          const env = Math.pow(10, (-3 * t) / rt60);
          const white = Math.random() * 2 - 1;
          // Progressive low-pass: coefficient tightens as the tail ages.
          const a = 0.30 - 0.22 * Math.min(1, t / rt60);
          lp += a * (white - lp);
          d[i] = lp * env;
        }
        for (const metres of early) {
          // Slight per-channel offset decorrelates the image.
          const idx = Math.floor((2 * metres / 343) * sr) + pre + (ch ? 61 : 0);
          if (idx < len) d[idx] += (ch ? -0.55 : 0.55) / (metres / 27);
        }
      }

      this.convolver = ctx.createConvolver();
      this.convolver.buffer = ir;
      this.reverbSend = ctx.createGain();
      this.reverbSend.gain.value = 0.34;          // wet trim
      this.reverbSend.connect(this.convolver);
      // Post-master so the wet path is limited alongside the dry.
      this.convolver.connect(this.master);
      this.reverbTailSeconds = rt60;
      return true;
    } catch (e) {
      // No reverb is survivable; a dead AudioContext is not.
      console.warn("[audio] reverb unavailable:", e && e.message);
      this.convolver = null;
      this.reverbSend = null;
      return false;
    }
  }

  setVolume(bus, v) {
    this.volumes[bus] = clamp(v, 0, 1);
    if (!this.unlocked) return;
    if (bus === "master") this.master.gain.value = this.volumes.master;
    else if (this.bus[bus]) this.bus[bus].gain.value = this.volumes[bus];
    if (bus === "music" && this.musicEl) this.musicEl.volume = this.volumes.music * this.volumes.master;
  }

  // -- sfx -----------------------------------------------------------------

  /**
   * Fire a cue.
   * @param {string} cue  a key of CUE
   * @param {object} opts { x, z, gain, rate, bus }
   */
  play(cue, opts = {}) {
    if (cue !== "step") this._log(cue, opts);
    if (!this.unlocked) {
      if (this.pending.length < 40) this.pending.push(() => this.play(cue, opts));
      return null;
    }
    const names = CUE[cue];
    if (!names || !names.length) return null;
    const name = names[(Math.random() * names.length) | 0];
    const buf = this.buffers.get(name);
    if (!buf) return null;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    // Pitch variation keeps a flurry of blows from sounding like one sample on
    // repeat — the single cheapest fix for "why does this sound so fake".
    src.playbackRate.value = opts.rate ?? (0.92 + Math.random() * 0.16);

    const g = this.ctx.createGain();
    let gain = (opts.gain ?? 1) * (CUE_TRIM[cue] ?? 1);

    // Cheap spatialisation: pan + distance rolloff relative to the listener.
    let node = g;
    if (opts.x !== undefined && opts.z !== undefined && this.ctx.createStereoPanner) {
      const dx = opts.x - this.listener.x;
      const dz = opts.z - this.listener.z;
      const dist = Math.hypot(dx, dz);
      gain *= 1 / (1 + dist * dist * 0.012);
      const rel = Math.atan2(dx, dz) - this.listener.yaw;
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = clamp(Math.sin(rel), -1, 1) * 0.8;
      g.connect(pan);
      node = pan;
    }

    g.gain.value = clamp(gain, 0, 2);
    src.connect(g);
    const busName = opts.bus || (cue.startsWith("vo_") || ["effort", "hurt", "death"].includes(cue) ? "voice" : "sfx");
    node.connect(this.bus[busName]);

    // Reverb send. The wet/dry ratio rises with distance, which is what
    // actually communicates depth: a blow at your feet is nearly dry, the same
    // blow across the sand is mostly the bowl answering it. `dry: true` opts a
    // cue out entirely — UI clicks must not sound like they happen in a
    // cathedral.
    if (this.reverbSend && !opts.dry && !DRY_CUES.has(cue)) {
      const dist = (opts.x !== undefined && opts.z !== undefined)
        ? Math.hypot(opts.x - this.listener.x, opts.z - this.listener.z) : 8;
      const wet = clamp(0.16 + dist * 0.020, 0.16, 0.62) * (opts.wet ?? 1);
      const sendGain = this.ctx.createGain();
      sendGain.gain.value = clamp(gain, 0, 2) * wet;
      node.connect(sendGain);
      sendGain.connect(this.reverbSend);
    }
    src.start();
    return src;
  }

  /**
   * A synthesised combat foley cue (synth.js playFoley: ring / thud / whoosh /
   * scuff / tick), placed and sent to the bowl exactly like a sample.
   * Every call is logged (sfxLog) so a rig can check event -> sound order.
   * @param {string} kind
   * @param {object} opts { x, z, gain, weight, when }
   */
  foley(kind, opts = {}) {
    this._log(`~${kind}`, opts);
    if (!this.unlocked) return 0;
    const g = this.ctx.createGain();
    let gain = (opts.gain ?? 1) * (FOLEY_TRIM[kind] ?? 1), node = g;
    if (opts.x !== undefined && opts.z !== undefined && this.ctx.createStereoPanner) {
      const dx = opts.x - this.listener.x, dz = opts.z - this.listener.z, dist = Math.hypot(dx, dz);
      gain *= 1 / (1 + dist * dist * 0.012);
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = clamp(Math.sin(Math.atan2(dx, dz) - this.listener.yaw), -1, 1) * 0.8;
      g.connect(pan); node = pan;
    }
    g.gain.value = clamp(gain, 0, 2);
    node.connect(this.bus.sfx);
    if (this.reverbSend) {
      const s = this.ctx.createGain(); s.gain.value = clamp(gain, 0, 2) * 0.3;
      node.connect(s); s.connect(this.reverbSend);
    }
    try { return playFoley(this.ctx, g, kind, opts); } catch (e) { return 0; }
  }

  /** Rig: the last cues fired, with the time they fired (performance.now). */
  _log(cue, opts) {
    const L = this.sfxLog || (this.sfxLog = []);
    L.push({ cue, at: +performance.now().toFixed(1), gain: opts && opts.gain != null ? +(+opts.gain).toFixed(2) : null });
    if (L.length > 200) L.shift();
  }

  /** Footsteps, rate-limited by distance travelled rather than by timer. */
  step(x, z, speed) {
    if (speed < 0.4) return;
    const now = this.ctx ? this.ctx.currentTime : 0;
    const interval = clamp(0.62 - speed * 0.07, 0.26, 0.62);
    if (now - this._lastStep < interval) return;
    this._lastStep = now;
    this.play("step", { x, z, gain: clamp(speed / 4, 0.15, 0.6) });
  }

  // -- horns ---------------------------------------------------------------

  /** Sound a cornu call. Returns its length in seconds. */
  horn(call = "fanfare", gain = 0.42) {
    if (!this.unlocked) {
      this.pending.push(() => this.horn(call, gain));
      return 0;
    }
    return playCall(this.ctx, this.bus.music, call, { gain });
  }

  // -- crowd ---------------------------------------------------------------

  crowdStart() { if (this.unlocked) this.crowd.start(); }
  crowdStop() { if (this.unlocked) this.crowd.stop(); }
  crowdExcitement(v) { if (this.unlocked) this.crowd.setExcitement(v); }
  crowdSurge(s, attack) { if (this.unlocked) this.crowd.surge(s, attack); }
  crowdHush(d, hold) { if (this.unlocked) this.crowd.hush(d, hold); }
  /**
   * (v72) What the stands SAY (synth.js playCrowdCall: ooh / murmur / boo / cheer / chant), on the crowd bus
   * (the "The Crowd" volume) with the bowl's reverb, at CROWD_CALL_LEVEL x gain. Logged like every cue.
   * Returns the call's length in seconds (0 before the first gesture).
   */
  crowdCall(kind, { gain = 1, dur, when = 0 } = {}) {
    this._log(`crowd:${kind}`, { gain });
    if (!this.unlocked) return 0;
    const g = this.ctx.createGain();
    g.gain.value = clamp(gain * (CROWD_CALL_LEVEL[kind] ?? 0.5), 0, 1.5);
    g.connect(this.bus.crowd);
    if (this.reverbSend) { const s = this.ctx.createGain(); s.gain.value = 0.45; g.connect(s); s.connect(this.reverbSend); }
    const calls = this._calls || (this._calls = {});
    (calls[kind] || (calls[kind] = [])).push(g);
    if (calls[kind].length > 6) calls[kind].shift();
    try { return playCrowdCall(this.ctx, g, kind, { dur, when }); } catch (e) { return 0; }
  }

  /** (v72) Cut every call of this kind still sounding (the boos stop the instant someone attacks): 0.12 s fade. */
  crowdCallStop(kind) {
    this._log(`crowd:${kind}:stop`, {});
    if (!this.unlocked || !this._calls || !this._calls[kind]) return;
    const t = this.ctx.currentTime;
    for (const g of this._calls[kind]) { try { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 0.12); } catch (e) { /* gone */ } }
    this._calls[kind] = [];
  }

  // -- music ---------------------------------------------------------------

  /**
   * Music streams through <audio> rather than the graph: these are 1.5-2 MB
   * tracks and decoding them all into memory would cost ~100 MB for no benefit.
   */
  music(name, { loop = true, fade = 1.4 } = {}) {
    if (!MUSIC.includes(name)) return;
    if (this.currentMusic === name) return;
    const prev = this.musicEl;
    let el = this._musicPool.get(name);
    if (!el) {
      el = new window.Audio(`${this.base}/music/${name}.mp3`);
      el.preload = "auto";
      this._musicPool.set(name, el);
    }
    el.loop = loop;
    el.currentTime = 0;
    el.volume = 0;
    el.play().catch(() => { /* pre-gesture; the next call retries */ });
    this.musicEl = el;
    this.currentMusic = name;

    const target = this.volumes.music * this.volumes.master;
    const t0 = performance.now();
    const prevV = prev ? prev.volume : 0;
    const step = () => {
      const f = Math.min(1, (performance.now() - t0) / (fade * 1000));
      el.volume = target * f;
      if (prev && prev !== el) prev.volume = prevV * (1 - f);
      if (f < 1) requestAnimationFrame(step);
      else if (prev && prev !== el) prev.pause();
    };
    requestAnimationFrame(step);
  }

  stopMusic(fade = 1.0) {
    const el = this.musicEl;
    if (!el) return;
    const t0 = performance.now();
    const v0 = el.volume;
    this.currentMusic = null;
    const step = () => {
      const f = Math.min(1, (performance.now() - t0) / (fade * 1000));
      el.volume = v0 * (1 - f);
      if (f < 1) requestAnimationFrame(step);
      else el.pause();
    };
    requestAnimationFrame(step);
  }

  /** Where the player is, for panning. */
  setListener(x, z, yaw) {
    this.listener.x = x;
    this.listener.z = z;
    this.listener.yaw = yaw;
  }

  stats() {
    return {
      unlocked: this.unlocked,
      buffers: this.buffers.size,
      of: SFX.length,
      music: this.currentMusic,
      pending: this.pending.length,
      volumes: { ...this.volumes },
    };
  }
}
