// GENESIS — layered ambience at the camera (CONTRACT §17). Each layer of the scene (scene.ts) drives a BED: a few
// WebAudio nodes (looping synthesized textures from the bank, filtered noise, oscillators) whose level glides toward
// the probe's target; beds that stay silent for a few seconds are torn down and rebuilt when needed, so a desert at
// noon does not pay for frogs. Some beds also SCHEDULE calls through the shared voice budget: birds of the biome by day
// (songbirds, larks, gulls, ducks, parrots, woodpeckers, doves, hawks), owls at night, surf waves breaking toward the
// shore, distant thunder rolls, the heartbeat on an airless world, whistlers in space.
//
// Where a recording is at hand (field.ts) a layer plays it instead: each such layer has a second bed beside its
// synthesized one (named with a '+'), and the two cross-fade when the recording has been decoded, so a place starts to
// sound at once and turns real a moment later. Living things rest: a chorus, a field of crickets or a caller falls
// silent for a while now and then (`breath`), so a quiet place is quiet.
//
// Levels are smoothed over seconds, so at 1000x a day that passes in a seventh of a second averages into a dim mix of
// day and night rather than flickering. The whole ambience passes a "hush" lowpass that closes in snow, fog and under
// water.

import type { AudioScene, BirdPalette, SceneLayers } from './scene.ts';
import type { BufferBank } from './bank.ts';
import { bq, bufSrc, Knob, osc } from './synth.ts';
import { SpatialOut } from './spatial.ts';

export interface PlayOpts {
  t: number;
  dest?: AudioNode;
  level: number;
  size?: number;
  count?: number;
  variant?: string;
  pri?: number;
}

/** what the ambience needs from the engine */
export interface AmbienceHost {
  play(cue: string, o: PlayOpts): number;
  rand(): number;
}

type BuildFn = (b: Bed, now: number) => boolean;
type TickFn = (b: Bed, level: number, now: number, dt: number) => void;

/** one ambience layer: its nodes exist only while it is (or was recently) audible */
class Bed {
  readonly name: string;
  readonly out: GainNode;
  readonly ctx: BaseAudioContext;
  readonly bank: BufferBank;
  private readonly kOut: Knob;
  private readonly buildFn: BuildFn;
  readonly tickFn: TickFn | null;
  readonly gain: number;
  readonly tau: number;
  srcs: AudioScheduledSourceNode[] = [];
  nodes: AudioNode[] = [];
  knobs: Record<string, Knob> = {};
  built = false;
  level = 0;
  private silentFor = 0;
  /** moves the bed's spatial output (set by its build) */
  place: ((now: number) => void) | null = null;
  /** free state for the tick (gust phases, next event times) */
  st: Record<string, number> = {};
  readonly rand: () => number;

  constructor(ctx: BaseAudioContext, bank: BufferBank, dest: AudioNode, name: string, gain: number, tau: number, build: BuildFn, tick: TickFn | null, rand: () => number) {
    this.ctx = ctx; this.bank = bank; this.name = name; this.gain = gain; this.tau = tau; this.rand = rand;
    this.buildFn = build; this.tickFn = tick;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest);
    this.kOut = new Knob(this.out.gain);
  }

  /** a looping bank texture → (filter) → gain → `dest` (default: the bed's output); null while the buffer renders */
  loop(name: string, gain: number, rate = 1, filter?: [BiquadFilterType, number, number?], now = this.ctx.currentTime, dest: AudioNode = this.out): { g: GainNode; f: BiquadFilterNode | null } | null {
    const buf = this.bank.get(name);
    if (!buf) return null;
    const s = bufSrc(this.ctx, buf, now, null, rate, true, this.rand() * buf.duration);
    const g = this.ctx.createGain();
    g.gain.value = gain;
    let f: BiquadFilterNode | null = null;
    if (filter) { f = bq(this.ctx, filter[0], filter[1], filter[2] ?? 0.707); s.connect(f); f.connect(g); this.nodes.push(f); }
    else s.connect(g);
    g.connect(dest);
    this.srcs.push(s);
    this.nodes.push(g);
    return { g, f };
  }

  /**
   * a recorded loop (field.ts) → (filters) → gain → `dest`; false while it is being decoded. `heads` plays the same mono
   * loop from several points at once, spread left to right: a wide sound for the memory of a narrow one.
   */
  clip(id: string, gain: number, o: { rate?: number; filters?: [BiquadFilterType, number, number?, number?][]; heads?: number; dest?: AudioNode; now: number }): { g: GainNode; f: BiquadFilterNode[] } | null {
    const bank = this.bank.field, buf = bank?.get(id), info = bank?.info(id);
    if (!bank || !buf || !info) return null;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const f: BiquadFilterNode[] = (o.filters ?? []).map((x) => bq(this.ctx, x[0], x[1], x[2] ?? 0.707, x[3] ?? 0));
    let head: AudioNode = g;
    for (let i = f.length - 1; i >= 0; i--) { f[i].connect(head); head = f[i]; }
    const [a, b] = info.loop ?? [0, buf.duration];
    const n = o.heads ?? 1, at = this.rand();
    for (let i = 0; i < n; i++) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = a; src.loopEnd = Math.min(b, buf.duration);
      // never quite the same speed twice: two heads of one loop drift apart and the whole does not come round again
      src.playbackRate.value = (o.rate ?? 1) * (1 + (i - (n - 1) / 2) * 0.021);
      src.start(o.now, a + ((at + i / n * 0.93) % 1) * (src.loopEnd - a));
      if (n > 1) {
        const pan = this.ctx.createStereoPanner();
        pan.pan.value = -0.75 + 1.5 * i / (n - 1);
        src.connect(pan); pan.connect(head);
        this.nodes.push(pan);
      } else src.connect(head);
      this.srcs.push(src);
    }
    g.connect(o.dest ?? this.out);
    this.nodes.push(g, ...f);
    bank.pin(id);
    this.onTeardown.push(() => bank.unpin(id));
    return { g, f };
  }

  /**
   * 0..1, slowly: living things sing for `on` seconds and rest for `off` (each time a little different); `low` is what
   * is left of them while they rest
   */
  breath(now: number, dt: number, on: number, off: number, low = 0): number {
    const st = this.st;
    if (st.brNext === undefined) { st.brOn = 1; st.br = 1; st.brNext = now + on * (0.5 + this.rand()); }
    if (now >= st.brNext) { st.brOn = st.brOn ? 0 : 1; st.brNext = now + (st.brOn ? on : off) * (0.6 + 0.8 * this.rand()); }
    st.br += ((st.brOn ? 1 : low) - st.br) * (1 - Math.exp(-dt / 2.5));
    return st.br;
  }

  /** run when the bed is torn down (extra nodes a build made: a spatial output) */
  onTeardown: (() => void)[] = [];

  /** an oscillator → gain → out */
  tone(type: OscillatorType, hz: number, gain: number, now: number, detune = 0, dest: AudioNode = this.out): OscillatorNode {
    const o = osc(this.ctx, type, hz, now, 1e9, detune);
    const g = this.ctx.createGain();
    g.gain.value = gain;
    o.connect(g);
    g.connect(dest);
    this.srcs.push(o);
    this.nodes.push(g);
    return o;
  }

  /** a slow sine LFO onto a parameter */
  lfo(p: AudioParam, rate: number, depth: number, now: number): void {
    const o = osc(this.ctx, 'sine', rate, now, 1e9);
    const g = this.ctx.createGain();
    g.gain.value = depth;
    o.connect(g);
    g.connect(p);
    this.srcs.push(o);
    this.nodes.push(g);
  }

  drive(target: number, now: number, dt: number): void {
    const k = 1 - Math.exp(-dt / Math.max(0.05, this.tau));
    this.level += (target - this.level) * k;
    if (this.level < 1e-4 && target <= 0) this.level = 0;
    if (!this.built && target > 0.003) {
      this.built = this.buildFn(this, now);
      // a build that waits for a buffer leaves nothing half made behind
      if (!this.built && (this.srcs.length || this.nodes.length)) this.teardown(now);
    }
    if (!this.built) return;
    this.kOut.set(this.level * this.gain, now, 0.08);
    if (this.tickFn) this.tickFn(this, this.level, now, dt);
    if (this.level < 0.002 && target <= 0.002) {
      this.silentFor += dt;
      if (this.silentFor > 4) this.teardown(now);
    } else this.silentFor = 0;
  }

  teardown(now: number): void {
    for (const s of this.srcs) { try { s.stop(now + 0.05); } catch { /* stopped */ } }
    const nodes = this.nodes, srcs = this.srcs;
    setTimeout(() => { for (const n of [...srcs, ...nodes]) { try { n.disconnect(); } catch { /* gone */ } } }, 200);
    for (const f of this.onTeardown) { try { f(); } catch { /* gone */ } }
    this.onTeardown = [];
    this.place = null;
    this.srcs = [];
    this.nodes = [];
    this.knobs = {};
    this.built = false;
    this.silentFor = 0;
    this.st = {};
  }
}

const BIRD_CALLS: (keyof BirdPalette)[] = ['song', 'lark', 'jungle', 'gull', 'water', 'taiga', 'desert', 'raptor'];

export class Ambience {
  private readonly ctx: BaseAudioContext;
  private readonly bank: BufferBank;
  private readonly host: AmbienceHost;
  private readonly input: GainNode;
  private readonly hush: BiquadFilterNode;
  private readonly kHush: Knob;
  private readonly beds: Bed[] = [];
  private readonly byName = new Map<string, Bed>();
  private river: [number, number, number, number] | null = null;
  private waves = 0;
  /** layers that have a recording: layer → the clip, once the packs are here */
  private readonly real = new Map<string, string>();
  private readonly hrtf: boolean;
  private targets: SceneLayers | null = null;
  private birds: BirdPalette | null = null;
  private coast: [number, number, number] | null = null;
  private windN = 0;
  private dusk = 0;
  private night = 0;
  private starActivity = 0;
  /** real seconds since a sim lightning strike was heard (the distant-roll scheduler stands back while real ones sound) */
  thunderQuiet = 1e9;

  constructor(ctx: BaseAudioContext, bank: BufferBank, dest: AudioNode, host: AmbienceHost, hrtf: boolean) {
    this.ctx = ctx; this.bank = bank; this.host = host; this.hrtf = hrtf;
    this.input = ctx.createGain();
    this.hush = bq(ctx, 'lowpass', 18000, 0.6);
    this.input.connect(this.hush);
    this.hush.connect(dest);
    this.kHush = new Knob(this.hush.frequency);
    this.makeBeds();
  }

  /** a bed that plays recording `clip` for `layer` in place of the synthesized bed of that name */
  private realBed(layer: string, clip: string, gain: number, tau: number, build: BuildFn, tick: TickFn | null = null): void {
    this.bed(`${layer}+`, gain, tau, build, tick);
    this.real.set(layer, clip);
  }

  /** a spatial output for a bed: it is dropped with the bed */
  private placed(b: Bed): SpatialOut {
    const so = new SpatialOut(this.ctx, b.out, this.hrtf);
    b.onTeardown.push(() => so.dispose());
    return so;
  }

  private bed(name: string, gain: number, tau: number, build: BuildFn, tick: TickFn | null = null): void {
    const b = new Bed(this.ctx, this.bank, this.input, name, gain, tau, build, tick, () => this.host.rand());
    this.beds.push(b);
    this.byName.set(name, b);
  }

  private makeBeds(): void {
    const ctx = this.ctx;
    const host = this.host;
    // ── wind: heard only when it really blows (scene.ts WIND_FROM). Air over an ear, not a roar: a soft band per ear
    // that swells and dies with its own gusts, and a faint whistle in a gale ──
    this.bed('wind', 0.5, 1.6, (b, now) => {
      if (!this.bank.get('pink')) return false;
      for (const side of [-1, 1]) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = side * 0.7;
        const hp = bq(ctx, 'highpass', 150, 0.6);
        pan.connect(hp); hp.connect(b.out);
        b.nodes.push(pan, hp);
        const low = b.loop('pink', 0.5, side < 0 ? 0.9 : 0.97, ['bandpass', 380, 0.9], now, pan);
        const high = b.loop('pink', 0.1, side < 0 ? 1 : 0.96, ['bandpass', 700, 3], now, pan);
        if (!low || !high || !low.f || !high.f) return false;
        const s = side < 0 ? 'L' : 'R';
        b.knobs[`lowF${s}`] = new Knob(low.f.frequency); b.knobs[`highF${s}`] = new Knob(high.f.frequency);
        b.knobs[`highQ${s}`] = new Knob(high.f.Q); b.knobs[`low${s}`] = new Knob(low.g.gain); b.knobs[`high${s}`] = new Knob(high.g.gain);
      }
      return true;
    }, (b, _level, now, dt) => {
      const t = this.targets;
      if (!t) return;
      for (const s of ['L', 'R']) {
        // gusts: a random walk toward targets that change every few seconds
        const g = this.gust(b, s, now, dt);
        b.knobs[`low${s}`]?.set(0.1 + 0.9 * g * g, now, 0.25);
        b.knobs[`lowF${s}`]?.set(260 + 420 * g * (0.5 + this.windN), now, 0.3);
        b.knobs[`high${s}`]?.set(0.9 * t.windPitch * t.windPitch * Math.pow(g, 2), now, 0.3);
        b.knobs[`highF${s}`]?.set(420 + 700 * t.windPitch * (0.5 + 0.7 * g), now, 0.4);
        b.knobs[`highQ${s}`]?.set(3 + 9 * t.windPitch, now, 0.4);
      }
    });
    // leaves and standing crops: what a breeze is heard in
    const rustle = (layer: string, clip: string, gain: number, lp: number, synth: [BiquadFilterType, number, number]): void => {
      this.bed(layer, gain * 1.3, 1.6, (b, now) => {
        const a = b.loop('pink', 0, 0.9, synth, now);
        if (!a) return false;
        b.knobs.g = new Knob(a.g.gain);
        return true;
      }, (b, _l, now, dt) => { const g = this.gust(b, 'L', now, dt); b.knobs.g?.set(g * g, now, 0.4); });
      this.realBed(layer, clip, gain, 1.6, (b, now) => {
        const c = b.clip(clip, 0, { heads: 2, filters: [['lowpass', lp]], now });
        if (!c) return false;
        b.knobs.g = new Knob(c.g.gain); b.knobs.f = new Knob(c.f[0].frequency);
        return true;
      }, (b, _l, now, dt) => { const g = this.gust(b, 'L', now, dt); b.knobs.g?.set(0.12 + 1.1 * g * g, now, 0.4); b.knobs.f?.set(lp * (0.45 + 0.55 * g), now, 0.5); });
    };
    rustle('leaves', 'wind.leaves', 0.85, 7000, ['bandpass', 1900, 0.7]);
    rustle('crops', 'wind.crops', 0.45, 8000, ['bandpass', 3600, 0.8]);
    // ── surf: waves rising, breaking and hissing back, from the direction of the shore ──
    this.bed('surf', 0.6, 1.5, (b, now) => {
      if (!this.bank.get('pink') || !this.bank.get('white')) return false;
      const hp = bq(ctx, 'highpass', 110, 0.6);
      hp.connect(b.out); b.nodes.push(hp);
      const so = new SpatialOut(ctx, hp, this.hrtf);
      const wave = b.loop('pink', 0.15, 1, ['lowpass', 900, 0.6], now, so.input);
      const hiss = b.loop('white', 0.05, 1, ['highpass', 2600, 0.7], now, so.input);
      if (!wave || !hiss) { so.dispose(); return false; }
      b.onTeardown.push(() => so.dispose());
      b.place = (t) => this.toShore(so, t);
      b.st.next = now + 0.2;
      b.knobs.wave = new Knob(wave.g.gain); b.knobs.hiss = new Knob(hiss.g.gain);
      return true;
    }, (b, level, now) => {
      b.place?.(now);
      if (now < b.st.next || level < 0.005) return;
      // schedule one wave: swell, crash, backwash hiss
      const rise = 1.1 + host.rand() * 1.2;
      const peak = 0.75 + host.rand() * 0.35;
      const t0 = now + 0.05;
      const wave = b.knobs.wave.p, hiss = b.knobs.hiss.p;
      wave.cancelScheduledValues(t0);
      wave.setTargetAtTime(peak, t0, rise / 3);
      wave.setTargetAtTime(0.32, t0 + rise, 0.45);
      wave.setTargetAtTime(0.12, t0 + rise + 1.6, 1.1);
      hiss.cancelScheduledValues(t0);
      hiss.setTargetAtTime(0.06, t0, 0.3);
      hiss.setTargetAtTime(0.75 * peak, t0 + rise * 0.9, 0.12);
      hiss.setTargetAtTime(0.04, t0 + rise + 0.35, 1.0);
      b.st.next = t0 + rise + 2.2 + host.rand() * 3.6 / (0.6 + this.windN);
    });
    // the real one: a rocky shore, as loud and as bright as its waves are high; in a storm a second set of waves runs
    // between the first
    this.realBed('surf', 'sea.surf', 0.42, 1.8, (b, now) => {
      const so = this.placed(b);
      const a = b.clip('sea.surf', 1, { filters: [['lowpass', 2500], ['highpass', 190], ['highshelf', 1100, 0.7, 12]], dest: so.input, now });
      const c = b.clip('sea.surf', 0, { rate: 1.07, heads: 2, filters: [['lowpass', 6000], ['highpass', 220], ['highshelf', 1100, 0.7, 9]], now });
      if (!a || !c) return false;
      b.knobs.f = new Knob(a.f[0].frequency); b.knobs.more = new Knob(c.g.gain);
      b.place = (t) => this.toShore(so, t);
      return true;
    }, (b, _l, now) => {
      b.place?.(now);
      b.knobs.f?.set(2600 + 9000 * this.waves, now, 1);
      b.knobs.more?.set(0.75 * this.waves * this.waves, now, 1);
    });
    // small water against a bank: a lake on a quiet day
    this.bed('lap', 0.8, 1.8, (b, now) => {
      const so = this.placed(b);
      const a = b.loop('babble', 0.5, 0.55, ['bandpass', 700, 0.7], now, so.input);
      if (!a) return false;
      b.knobs.g = new Knob(a.g.gain);
      b.place = (t) => this.toShore(so, t);
      return true;
    }, (b, _l, now, dt) => { b.place?.(now); const g = this.gust(b, 'L', now, dt); b.knobs.g?.set(0.1 + 0.9 * g * g, now, 0.4); });
    this.realBed('lap', 'sea.lap', 0.3, 1.8, (b, now) => {
      const so = this.placed(b);
      if (!b.clip('sea.lap', 1, { filters: [['highpass', 200]], dest: so.input, now })) return false;
      b.place = (t) => this.toShore(so, t);
      return true;
    }, (b, _l, now) => b.place?.(now));
    // ── open sea: waves all around, rising and falling; nothing at all on a mirror ──
    this.bed('sea', 0.9, 2.5, (b, now) => {
      const hp = bq(ctx, 'highpass', 130, 0.6);
      hp.connect(b.out); b.nodes.push(hp);
      const g = b.loop('pink', 0.3, 0.85, ['lowpass', 700, 0.7], now, hp);
      const h = b.loop('white', 0.02, 0.9, ['bandpass', 2600, 0.6], now, hp);
      if (!g || !h) return false;
      b.knobs.g = new Knob(g.g.gain); b.knobs.h = new Knob(h.g.gain);
      return true;
    }, (b, _l, now, dt) => { const g = this.gust(b, 'L', now, dt); b.knobs.g?.set(0.12 + 0.6 * g * g, now, 0.6); b.knobs.h?.set(0.01 + 0.1 * Math.pow(g, 3), now, 0.5); });
    this.realBed('sea', 'sea.surf', 0.45, 2.5, (b, now) => {
      const a = b.clip('sea.surf', 1, { rate: 0.9, heads: 2, filters: [['lowpass', 1500], ['highpass', 140]], now });
      if (!a) return false;
      b.knobs.f = new Knob(a.f[0].frequency);
      return true;
    }, (b, _l, now) => b.knobs.f?.set(700 + 2500 * this.waves, now, 1.5));
    // ── running water, where it runs ──
    // (the low end is the sea's: what runs is heard by its babble)
    const running = (layer: string, clip: string, gain: number, synth: [string, number, number, [BiquadFilterType, number, number]][]): void => {
      this.bed(layer, gain * 0.9, 1.5, (b, now) => {
        const so = this.placed(b);
        for (const [n, g, rate, f] of synth) if (!b.loop(n, g, rate, f, now, so.input)) return false;
        b.place = (t) => this.toRiver(so, t);
        return true;
      }, (b, _l, now) => b.place?.(now));
      this.realBed(layer, clip, gain, 1.5, (b, now) => {
        const so = this.placed(b);
        if (!b.clip(clip, 1, { filters: [['highpass', 420]], dest: so.input, now })) return false;
        b.place = (t) => this.toRiver(so, t);
        return true;
      }, (b, _l, now) => b.place?.(now));
    };
    running('stream', 'water.stream', 0.25, [['babble', 0.9, 1, ['highpass', 300, 0.7]]]);
    running('river', 'water.river', 0.24, [['babble', 0.6, 0.7, ['highpass', 200, 0.7]], ['pink', 0.35, 1, ['bandpass', 900, 0.6]]]);
    // ── birds: calls scheduled by the biome palette (the bed itself is silent; calls play through the budget) ──
    this.bed('birds', 1, 2.2, () => true, (b, level, now, dt) => {
      const pal = this.birds;
      if (!pal || level < 0.01) return;
      const br = b.breath(now, dt, 40, 14, 0.15);
      // Poisson arrivals, a dawn chorus a little busier
      // (the recorded chorus carries a wood by itself: single callers then come seldom, near, and one at a time)
      const chorus = this.chorusShare();
      const rate = level * br * (1.1 + 1.3 * this.dusk) * (this.bank.field?.loaded ? 0.28 - 0.14 * chorus : 1);
      if (host.rand() > rate * dt) return;
      let x = host.rand(), call: keyof BirdPalette = 'song';
      for (const k of BIRD_CALLS) { x -= pal[k]; if (x <= 0) { call = k; break; } }
      this.call(`bird.${call}`, Math.sqrt(level) * (0.16 + 0.26 * host.rand()), now, 0.85, b.out);
    });
    // a wood in spring, and the sparser, higher voices of the cold forests: recorded choruses under the single callers
    const chorus = (layer: string, clip: string, gain: number): void => this.realBed(layer, clip, gain, 3, (b, now) => {
      const c = b.clip(clip, 1, { now });
      if (!c) return false;
      b.knobs.g = new Knob(c.g.gain);
      return true;
    }, (b, _l, now, dt) => b.knobs.g?.set(b.breath(now, dt, 50, 16, 0.12), now, 0.5));
    chorus('chorus', 'birds.forest', 0.22);
    chorus('taiga', 'birds.taiga', 0.2);
    // owls by night, where there are trees
    this.bed('owls', 1, 3, () => true, (_b, level, now, dt) => {
      if (level < 0.02 || host.rand() > level * 0.12 * dt) return;
      this.call('bird.night', level * 0.4, now, 0.7, this.input);
    });
    // ── insects, frogs ──
    this.bed('insects', 0.2, 2.5, (b, now) => {
      const a = b.loop('crickets', 0.8, 1, undefined, now);
      const c = b.loop('crickets', 0.45, 1.035, ['highpass', 3000], now);
      return !!a && !!c;
    });
    this.bed('cicadas', 0.16, 2.5, (b, now) => {
      const g = b.loop('cicadas', 0.9, 1, undefined, now);
      if (!g) return false;
      b.lfo(g.g.gain, 0.06, 0.25, now);
      return true;
    });
    const insects = (layer: string, clip: string, gain: number, on: number, off: number): void => this.realBed(layer, clip, gain, 2.5, (b, now) => {
      const c = b.clip(clip, 1, { heads: 2, now });
      if (!c) return false;
      b.knobs.g = new Knob(c.g.gain);
      return true;
    }, (b, _l, now, dt) => b.knobs.g?.set(b.breath(now, dt, on, off, 0.2), now, 0.5));
    insects('insects', 'insects.night', 0.22, 45, 15);
    insects('cicadas', 'insects.day', 0.16, 30, 20);
    this.bed('frogs', 0.3, 2.5, (b, now) => !!b.loop('frogs', 0.9, 1, undefined, now));
    // ── precipitation ──
    this.bed('rain', 0.6, 0.8, (b, now) => {
      const p = b.loop('patter', 0.6, 1, ['highpass', 500, 0.7], now);
      const body = b.loop('pink', 0.3, 1, ['lowpass', 2600, 0.6], now);
      const roar = b.loop('brown', 0.0, 1, ['lowpass', 420, 0.7], now);
      if (!p || !body || !roar) return false;
      b.knobs.patter = new Knob(p.g.gain); b.knobs.body = new Knob(body.g.gain); b.knobs.roar = new Knob(roar.g.gain);
      return true;
    }, (b, level, now) => {
      b.knobs.patter?.set(0.65 * Math.pow(level, 0.7), now, 0.3);
      b.knobs.body?.set(0.35 * Math.pow(level, 1.2), now, 0.3);
      b.knobs.roar?.set(0.22 * Math.pow(level, 2.2), now, 0.3);
    });
    // the real one: rain on hard and soft ground, brighter as it comes down harder
    this.realBed('rain', 'rain', 0.45, 0.9, (b, now) => {
      const c = b.clip('rain', 1, { heads: 2, filters: [['lowpass', 6000]], now });
      if (!c) return false;
      b.knobs.f = new Knob(c.f[0].frequency); b.knobs.g = new Knob(c.g.gain);
      return true;
    }, (b, level, now) => { b.knobs.f?.set(2500 + 12000 * Math.pow(level, 0.8), now, 0.5); b.knobs.g?.set(0.45 + 0.75 * level, now, 0.5); });
    this.bed('hail', 0.55, 0.6, (b, now) => !!b.loop('hail', 0.9, 1, ['highpass', 250], now));
    this.bed('snow', 0.16, 2, (b, now) => !!b.loop('pink', 0.8, 0.8, ['lowpass', 1300, 0.6], now));
    this.bed('sand', 0.4, 1, (b, now) => {
      const g = b.loop('white', 0.6, 1, ['bandpass', 2800, 0.8], now), low = b.loop('brown', 0, 1, ['lowpass', 250], now);
      if (!g || !low) return false;
      b.lfo(g.g.gain, 0.4, 0.3, now);
      b.knobs.f = new Knob(g.f!.frequency); b.knobs.low = new Knob(low.g.gain);
      return true;
    }, (b, level, now) => {
      // a few grains on a breeze are all hiss; the storm has the weight of the air behind it
      b.knobs.f?.set(4600 - 1800 * Math.min(1, level * 2), now, 1);
      b.knobs.low?.set(0.45 * level * level, now, 1);
    });
    this.bed('ash', 0.25, 1.5, (b, now) => !!b.loop('pink', 0.6, 0.85, ['lowpass', 1500], now) && !!b.loop('patter', 0.2, 0.5, ['lowpass', 1800], now));
    this.bed('acid', 0.3, 1, (b, now) => !!b.loop('white', 0.35, 1, ['highpass', 5200], now) && !!b.loop('crackle', 0.25, 1.4, ['highpass', 3500], now));
    this.bed('blood', 0.4, 1.5, (b, now) => !!b.loop('brown', 0.7, 0.8, ['lowpass', 130], now) && !!b.loop('patter', 0.4, 0.75, ['lowpass', 2400], now));
    // ── distant thunder (only while no real strike is being heard) ──
    this.bed('thunder', 1, 1, () => true, (_b, level, now, dt) => {
      if (level <= 0 || this.thunderQuiet < 8) return;
      if (host.rand() > (level / 60) * dt) return;
      this.call('thunder', 0.3 + 0.35 * host.rand(), now, 1, this.input, 0.4, this.bank.field?.has('thunder.far.0') ? 0 : 1200, 'far');
    });
    // ── fire, lava, crowds, streams ──
    this.bed('fire', 0.55, 0.8, (b, now) => !!b.loop('crackle', 0.7, 1, undefined, now) && !!b.loop('pink', 0.22, 0.8, ['bandpass', 320, 0.7], now));
    this.realBed('fire', 'fire', 1, 0.8, (b, now) => !!b.clip('fire', 1.3, { heads: 2, now }) && !!b.loop('crackle', 0.16, 0.9, ['lowpass', 2600], now) && !!b.loop('pink', 0.2, 0.8, ['bandpass', 320, 0.7], now));
    this.bed('lava', 0.55, 1.2, (b, now) => {
      const g = b.loop('brown', 0.7, 0.9, ['lowpass', 90, 0.9], now);
      if (!g || !b.loop('lava', 0.8, 1, undefined, now)) return false;
      b.lfo(g.g.gain, 0.17, 0.25, now);
      return true;
    });
    this.bed('crowd', 0.2, 2, (b, now) => !!b.loop('murmur', 1, 1, ['bandpass', 1000, 0.6], now));
    this.bed('underwater', 0.22, 0.4, (b, now) => !!b.loop('brown', 0.8, 0.8, ['lowpass', 320, 0.8], now) && !!b.loop('babble', 0.35, 0.45, ['lowpass', 900], now));
    this.realBed('underwater', 'sea.under', 0.25, 0.5, (b, now) => !!b.clip('sea.under', 1, { heads: 2, now }) && !!b.loop('babble', 0.2, 0.4, ['lowpass', 700], now));
    this.bed('quake', 0.65, 0.5, (b, now) => {
      const g = b.loop('brown', 0.9, 0.7, ['lowpass', 70, 1], now);
      const r = b.loop('crackle', 0.25, 0.7, ['lowpass', 700], now);
      if (!g || !r) return false;
      b.lfo(g.g.gain, 6.5, 0.45, now);
      b.lfo(r.g.gain, 9, 0.15, now);
      return true;
    });
    // ── space: a deep beating hum, a whisper of solar wind, whistlers when the star is active ──
    this.bed('space', 0.1, 2.5, (b, now) => {
      if (!this.bank.get('brown') || !this.bank.get('pink')) return false;
      // a hum built on 55 Hz with its harmonics (small speakers cannot play a pure 41 Hz; the harmonics carry it),
      // two near-unison partials beating slowly, a little drift
      const lp = bq(ctx, 'lowpass', 520, 0.7);
      lp.connect(b.out);
      b.nodes.push(lp);
      b.tone('sine', 55, 0.3, now, 0, lp);
      b.tone('sine', 55.35, 0.24, now, 0, lp);
      b.tone('sine', 82.4, 0.14, now, 0, lp);
      b.tone('sine', 110.2, 0.1, now, 0, lp);
      const tri = b.tone('triangle', 164.8, 0.05, now, 0, lp);
      b.lfo(tri.detune, 0.03, 12, now);
      const n = b.loop('brown', 0.3, 0.6, ['lowpass', 120, 0.8], now);
      const w = b.loop('pink', 0.06, 1, ['bandpass', 2200, 10], now);
      if (!n || !w || !w.f) return false;
      b.lfo(w.f.frequency, 0.025, 900, now);
      return true;
    }, (_b, level, now, dt) => {
      if (level < 0.05) return;
      const rate = 0.02 + this.starActivity * 0.5;
      if (host.rand() < rate * level * dt) this.call('bed.whistler', 0.5 * level, now, 0.4, this.input);
    });
    // ── an airless world: silence, and the god's own heartbeat ──
    this.bed('heartbeat', 0.26, 1.5, (b, now) => {
      if (!this.bank.get('heartbeat') || !this.bank.get('brown')) return false;
      b.loop('brown', 0.12, 0.4, ['lowpass', 55, 0.8], now);
      b.st.next = now + 0.3;
      return true;
    }, (b, level, now) => {
      if (level < 0.02 || now < b.st.next) return;
      const buf = this.bank.get('heartbeat');
      if (!buf) return;
      const t = now + 0.03;
      const s = bufSrc(ctx, buf, t, t + buf.duration, 1);
      const f = bq(ctx, 'lowpass', 260, 0.7);
      const g = ctx.createGain();
      g.gain.value = 0.9;
      s.connect(f); f.connect(g); g.connect(b.out);
      s.onended = () => { try { g.disconnect(); f.disconnect(); } catch { /* gone */ } };
      // a resting heart, ~58 beats a minute, never quite regular
      b.st.next = t + 60 / (56 + host.rand() * 5);
    });
  }

  /** 0..1: how much of the birdsong here the recorded choruses carry */
  private chorusShare(): number {
    return Math.min(1, (this.byName.get('chorus+')?.level ?? 0) + (this.byName.get('taiga+')?.level ?? 0));
  }

  /** a gust per ear: 0..1, drifting toward a new strength every few seconds */
  private gust(b: Bed, s: string, now: number, dt: number): number {
    const t = this.targets, k = t ? t.gust : 0.3;
    if (now >= (b.st[`next${s}`] ?? 0)) { b.st[`goal${s}`] = Math.pow(this.host.rand(), 1.3); b.st[`next${s}`] = now + 1.5 + this.host.rand() * 4 / (0.5 + k); }
    const g0 = b.st[`g${s}`] ?? 0.4;
    return b.st[`g${s}`] = g0 + ((b.st[`goal${s}`] ?? 0.4) - g0) * (1 - Math.exp(-dt * (0.35 + 0.9 * k)));
  }

  /** the shore's place for a spatial bed, and the river's */
  private toShore(so: SpatialOut, now: number): void {
    const c = this.coast;
    so.place(c ? [c[0] * 40, c[1] * 40, c[2] * 40] : [0, 0, -40], 1, now, c ? 0.3 : 0.6);
  }
  private toRiver(so: SpatialOut, now: number): void {
    const c = this.river;
    so.place(c ? [c[0], c[1], c[2]] : [0, 0, -30], 1, now, c ? 0.5 / (1 + c[3] / 40) : 0.5);
  }

  /** an ambient call through the voice budget, panned at random (and sometimes far: quieter, darker) */
  private call(cue: string, level: number, now: number, spread: number, dest: AudioNode, pri = 1, lowpass = 0, variant = ''): void {
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = (this.host.rand() * 2 - 1) * spread;
    let head: AudioNode = pan;
    let lp: BiquadFilterNode | null = null;
    const far = this.host.rand() < 0.4;
    if (far || lowpass) {
      lp = bq(this.ctx, 'lowpass', lowpass || 2600 + this.host.rand() * 3000, 0.7);
      lp.connect(pan);
      head = lp;
    }
    pan.connect(dest);
    const end = this.host.play(cue, { t: now + 0.02, dest: head, level: level * (far ? 0.55 : 1), pri, variant });
    const done = Math.max(0.5, (end || now + 3) - now + 0.5);
    setTimeout(() => { try { pan.disconnect(); lp?.disconnect(); } catch { /* gone */ } }, done * 1000 + 300);
  }

  /** apply a probe (null: nothing heard — everything fades) and advance smoothing; call every frame */
  update(scene: AudioScene | null, coastLocal: [number, number, number] | null, starActivity: number, now: number, dt: number, riverLocal: [number, number, number, number] | null = null): void {
    this.targets = scene?.layers ?? null;
    this.birds = scene?.birds ?? null;
    this.coast = coastLocal;
    this.river = riverLocal;
    this.waves = scene?.waves ?? 0;
    this.windN = scene ? Math.min(1, scene.windSpeed / 20) : 0;
    this.dusk = scene?.dusk ?? 0;
    this.night = scene ? 1 - scene.day : 0;
    this.starActivity = starActivity;
    this.thunderQuiet += dt;
    const L = this.targets;
    const z = (k: keyof SceneLayers): number => (L ? L[k] : 0);
    // owls: night over woodland (the palettes of the tree birds), near the ground
    const woods = scene ? Math.min(1, scene.birds.song + scene.birds.taiga + scene.birds.jungle) : 0;
    const owl = scene ? this.night * scene.inAir * woods * (1 - Math.min(1, z('rain') * 1.5)) / (1 + (scene.alt / 160) ** 2) : 0;
    const want: Record<string, number> = {
      wind: z('wind'), leaves: z('leaves'), crops: z('crops'), lap: z('lap'), river: z('river'), surf: z('surf'), sea: z('sea'), birds: z('birds'), owls: owl, insects: z('insects'),
      cicadas: z('cicadas'), frogs: z('frogs'), rain: z('rain'), hail: z('hail'), snow: z('snow'), sand: z('sand'),
      ash: z('ash'), acid: z('acid'), blood: z('blood'), thunder: z('thunderRate'), fire: z('fire'), lava: z('lava'),
      crowd: z('crowd'), stream: z('stream'), underwater: z('underwater'), quake: z('quake'), space: z('space'),
      heartbeat: z('heartbeat'),
    };
    // in a town the sea, the wood and the field stand behind its walls and its people
    const built = scene?.town ?? 0;
    for (const k of ['surf', 'lap', 'sea', 'leaves', 'crops']) want[k] *= 1 - 0.65 * built;
    want.birds *= 1 - 0.45 * built;
    want.cicadas *= 1 - 0.4 * built;
    // where a recording has been decoded it takes its layer over from the synthesized bed
    const field = this.bank.field;
    if (field?.loaded) {
      const pal = this.birds, cold = pal ? Math.min(1, pal.taiga + pal.raptor * 0.5) : 0, wood = pal ? Math.min(1, pal.song + pal.jungle * 0.6 + pal.water * 0.5) : 0;
      // (a chorus wants trees: over grass the single larks and buntings sing alone)
      want.chorus = want.birds * wood * (scene?.trees ?? 0);
      want.taiga = want.birds * cold * (scene?.trees ?? 0);
      for (const [layer, clip] of this.real) {
        const w = want[layer] ?? 0;
        if (w > 0.003 && field.has(clip) && field.get(clip)) { want[`${layer}+`] = w; want[layer] = 0; }
      }
    }
    for (const b of this.beds) b.drive(want[b.name] ?? 0, now, dt);
    // the hush: snow and fog soften the world, water closes over it
    const h = L ? L.hush : 0;
    this.kHush.set(600 + 17400 * Math.pow(1 - Math.min(1, h), 2.2), now, 0.3);
  }

  /** where point sources (emitters) join the ambience: before the hush, so water and snow close over them too */
  get inputNode(): AudioNode { return this.input; }

  /** a real strike was just heard */
  heardThunder(): void { this.thunderQuiet = 0; }

  levels(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const b of this.beds) out[b.name] = Math.round(b.level * 1000) / 1000;
    return out;
  }

  activeBeds(): number {
    let n = 0;
    for (const b of this.beds) if (b.built) n++;
    return n;
  }

  stop(): void {
    const now = this.ctx.currentTime;
    for (const b of this.beds) if (b.built) b.teardown(now);
  }
}
