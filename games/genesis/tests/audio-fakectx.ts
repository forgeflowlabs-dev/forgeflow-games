// A stand-in for WebAudio in Node (tests/audio-*.test.ts): nodes that connect to anything and parameters that remember the
// last value they were sent toward. It makes no sound; it lets the real engine run its frames.
export class FakeParam {
  value: number;
  constructor(v = 0) { this.value = v; }
  setValueAtTime(v: number): this { this.value = v; return this; }
  linearRampToValueAtTime(v: number): this { this.value = v; return this; }
  exponentialRampToValueAtTime(v: number): this { this.value = v; return this; }
  setTargetAtTime(v: number): this { this.value = v; return this; }
  setValueCurveAtTime(): this { return this; }
  cancelScheduledValues(): this { return this; }
  cancelAndHoldAtTime(): this { return this; }
}
const PARAMS = ['gain', 'frequency', 'Q', 'detune', 'pan', 'delayTime', 'playbackRate', 'offset', 'threshold', 'knee', 'ratio', 'attack', 'release',
  'positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ'];
export class FakeNode extends EventTarget {
  kind: string; ctx: FakeContext; [k: string]: unknown;
  constructor(ctx: FakeContext, kind: string) {
    super();
    this.ctx = ctx; this.kind = kind;
    for (const p of PARAMS) this[p] = new FakeParam(p === 'gain' || p === 'playbackRate' ? 1 : 0);
    ctx.made.push(this);
  }
  connect(d: unknown): unknown { return d; }
  disconnect(): void { /* nothing to undo */ }
  start(): void { this.started = true; }
  stop(): void { this.stopped = true; }
  setPeriodicWave(): void { /* silent */ }
}
export class FakeBuffer {
  numberOfChannels: number; length: number; sampleRate: number; duration: number; private ch: Float32Array<ArrayBuffer>[] = [];
  constructor(ch: number, length: number, sampleRate: number) { this.numberOfChannels = ch; this.length = length; this.sampleRate = sampleRate; this.duration = length / sampleRate; }
  getChannelData(c: number): Float32Array<ArrayBuffer> { return this.ch[c] ??= new Float32Array(this.length); }
  copyToChannel(d: Float32Array, c: number): void { this.getChannelData(c).set(d.subarray(0, this.length)); }
}
/** `resume()` works only while `allowed`; `system(state)` is the system changing it from outside */
export class FakeContext extends EventTarget {
  sampleRate = 48000; currentTime = 0; state = 'suspended'; allowed = true; resumes = 0;
  made: FakeNode[] = [];
  destination = {}; listener = new FakeNode(this, 'listener');
  system(s: string): void { this.state = s; this.dispatchEvent(new Event('statechange')); }
  async resume(): Promise<void> { this.resumes++; if (!this.allowed) throw new Error('not allowed'); if (this.state !== 'running') this.system('running'); }
  async suspend(): Promise<void> { this.system('suspended'); }
  async close(): Promise<void> { this.state = 'closed'; }
  createBuffer(ch: number, n: number, sr: number): FakeBuffer { return new FakeBuffer(ch, n, sr); }
  createPeriodicWave(): object { return new FakeWave(); }
  createGain(): FakeNode { return new FakeNode(this, 'gain'); }
  createBiquadFilter(): FakeNode { return new FakeNode(this, 'biquad'); }
  createOscillator(): FakeNode { return new FakeNode(this, 'osc'); }
  createBufferSource(): FakeNode { return new FakeNode(this, 'source'); }
  createStereoPanner(): FakeNode { return new FakeNode(this, 'pan'); }
  createPanner(): FakeNode { return new FakeNode(this, 'panner'); }
  createConvolver(): FakeNode { return new FakeNode(this, 'convolver'); }
  createDelay(): FakeNode { return new FakeNode(this, 'delay'); }
  createDynamicsCompressor(): FakeNode { return new FakeNode(this, 'compressor'); }
  createWaveShaper(): FakeNode { return new FakeNode(this, 'shaper'); }
  createConstantSource(): FakeNode { return new FakeNode(this, 'constant'); }
  createChannelSplitter(): FakeNode { return new FakeNode(this, 'splitter'); }
  createChannelMerger(): FakeNode { return new FakeNode(this, 'merger'); }
  createAnalyser(): FakeNode { const n = new FakeNode(this, 'analyser'); n.getFloatTimeDomainData = () => undefined; return n; }
  async decodeAudioData(): Promise<FakeBuffer> { return new FakeBuffer(1, 48000, 48000); }
}
class FakeWave { /* a handle */ }
/** put the fakes where the engine looks for WebAudio; returns the contexts it makes */
export function installFakeAudio(): FakeContext[] {
  const made: FakeContext[] = [];
  class AudioContext extends FakeContext { constructor() { super(); made.push(this); } }
  Object.assign(globalThis, { AudioContext, PeriodicWave: FakeWave });
  return made;
}
