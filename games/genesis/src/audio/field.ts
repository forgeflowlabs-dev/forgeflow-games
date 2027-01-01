// GENESIS — the recordings: real water, birds, insects, leaves, rain, stone and wood, in place of synthesized noise.
//
// They come in packs made by _harness/fetch-private.mjs: `recordings/open.pack` (CC0 / CC BY, in the repository, credited in
// ui/credits.ts) and, when the build machine has it, `private/sound.pack` (professional recordings licensed for use
// inside the finished game: ignored by git, one packed file in the build, never loose sound files). A clip that is in
// neither, not decoded yet, or not playable here (Ogg Opus needs Safari 18.4) simply is not there: every caller keeps
// its synthesized sound for that case, so the game is whole without this file.
//
// The packs are fetched once, at low priority, after play has begun. Each clip is decoded by itself, one at a time,
// when a place first needs it, at the sample rate it was made for (an OfflineAudioContext decodes to its own rate: a
// surf loop at 24 kHz takes half the memory it would at 48). Decoded clips stay under BUDGET_BYTES: the least recently
// used one that no bed is playing goes first.

/** one clip of a pack: seconds `dur`, looped between `loop[0]` and `loop[1]` when it is a loop */
export interface ClipInfo { id: string; at: number; len: number; ch: number; sr: number; dur: number; loop?: [number, number] }
interface Entry extends ClipInfo { body: Uint8Array; buf: AudioBuffer | null; asked: boolean; failed: boolean; pins: number; used: number; bytes: number; refusedAt: number }

/** decoded clips held at once; with the packed files (about 6 MB) the recordings stay under 40 MB */
export const BUDGET_BYTES = 32e6;

/** the packs' byte pattern (_harness/fetch-private.mjs maskByte) */
export function maskByte(i: number): number { return (i * 167 + (i >> 8) * 59 + 91) & 255; }

/** read a pack: its clips and the bytes they point into (null: not a pack) */
export function readPack(ab: ArrayBuffer): { clips: ClipInfo[]; body: Uint8Array } | null {
  const u = new Uint8Array(ab);
  if (u.length < 9 || String.fromCharCode(u[0], u[1], u[2], u[3]) !== 'GSP1') return null;
  const n = new DataView(ab).getUint32(4, true);
  if (8 + n > u.length) return null;
  const ix = JSON.parse(new TextDecoder().decode(u.subarray(8, 8 + n))) as { clips: ClipInfo[] };
  const body = u.subarray(8 + n);
  return { clips: ix.clips.filter((c) => c.at >= 0 && c.at + c.len <= body.length), body };
}

/** a clip's own bytes, readable again */
export function unpackClip(body: Uint8Array, c: ClipInfo): ArrayBuffer {
  const out = new Uint8Array(c.len);
  for (let i = 0; i < c.len; i++) out[i] = body[c.at + i] ^ maskByte(c.at + i);
  return out.buffer;
}

/** the packs this build has: the open one always, the private one when it was there at build time */
export function packUrls(): string[] {
  const out = [new URL('./recordings/open.pack', import.meta.url).href];
  try {
    const own = import.meta.glob<string>('../../private/sound.pack', { query: '?url', import: 'default', eager: true });
    out.push(...Object.values(own));
  } catch { /* not built by Vite (tests): the open pack alone */ }
  return out;
}

export interface FieldOptions {
  urls?: string[];
  fetch?: (url: string) => Promise<ArrayBuffer>;
  decode?: (data: ArrayBuffer, c: ClipInfo) => Promise<AudioBuffer>;
  budget?: number;
}

const fetchPack = async (url: string): Promise<ArrayBuffer> => {
  const r = await fetch(url, { priority: 'low' } as RequestInit);
  if (!r.ok) throw new Error(`${r.status}`);
  return r.arrayBuffer();
};

const decodeAt = async (data: ArrayBuffer, c: ClipInfo): Promise<AudioBuffer> => {
  // an offline context decodes to its own rate and never touches the speakers; a browser that refuses the rate fails
  // here once and the clip stays synthesized (at 48 kHz it would take two to four times the memory)
  return new OfflineAudioContext(c.ch, 1, c.sr).decodeAudioData(data);
};

export class FieldBank {
  private readonly o: Required<FieldOptions>;
  private readonly clips = new Map<string, Entry>();
  /** 'bird.song' → its variants 'bird.song.0', … */
  private readonly groups = new Map<string, string[]>();
  private queue: Entry[] = [];
  private busy = false;
  private loading: Promise<void> | null = null;
  private clock = 0;
  /** decoded bytes held now, and the most so far */
  bytes = 0;
  peakBytes = 0;
  packedBytes = 0;
  evicted = 0;

  constructor(o: FieldOptions = {}) {
    this.o = { urls: o.urls ?? packUrls(), fetch: o.fetch ?? fetchPack, decode: o.decode ?? decodeAt, budget: o.budget ?? BUDGET_BYTES };
  }

  /** fetch the packs (once); a pack that cannot be had is no error */
  load(): Promise<void> {
    return this.loading ??= (async () => {
      for (const url of this.o.urls) {
        try { this.add(await this.o.fetch(url)); } catch { /* without it: the synthesized sound */ }
      }
    })();
  }

  /** take a pack in; a later pack's clip replaces an earlier one's of the same name */
  add(ab: ArrayBuffer): void {
    const p = readPack(ab);
    if (!p) return;
    this.packedBytes += p.body.length;
    const groups = new Set<string>();
    for (const c of p.clips) {
      const g = /^(.*)\.\d+$/.exec(c.id)?.[1];
      if (g && !groups.has(g)) { groups.add(g); this.groups.set(g, []); }
      if (g) this.groups.get(g)!.push(c.id);
      this.clips.set(c.id, { ...c, body: p.body, buf: null, asked: false, failed: false, pins: 0, used: 0, bytes: 0, refusedAt: -1e9 });
    }
  }

  get loaded(): boolean { return this.clips.size > 0; }
  has(id: string): boolean { const e = this.clips.get(id); return !!e && !e.failed; }
  info(id: string): ClipInfo | null { return this.clips.get(id) ?? null; }

  /** the decoded clip, or null (and it is asked for: try again in a moment) */
  get(id: string): AudioBuffer | null {
    const e = this.clips.get(id);
    if (!e || e.failed) return null;
    e.used = ++this.clock;
    if (!e.buf) this.ask(e);
    return e.buf;
  }

  /** decoded already? (asks for nothing) */
  ready(id: string): boolean { return !!this.clips.get(id)?.buf; }

  /** a decoded variant of a group at random (`r` 0..1), or null; the ones missing are asked for, one at a time */
  pick(group: string, r: number): AudioBuffer | null {
    const ids = this.groups.get(group);
    if (!ids) return this.get(group);
    const have: Entry[] = [];
    let missing: Entry | null = null;
    for (const id of ids) {
      const e = this.clips.get(id)!;
      if (e.buf) have.push(e); else if (!e.failed && !missing) missing = e;
    }
    if (missing) this.ask(missing);
    if (!have.length) return null;
    const e = have[Math.min(have.length - 1, Math.floor(r * have.length))];
    e.used = ++this.clock;
    return e.buf;
  }

  /** a bed plays this clip: it stays decoded until `unpin` */
  pin(id: string): void { const e = this.clips.get(id); if (e) e.pins++; }
  unpin(id: string): void { const e = this.clips.get(id); if (e && e.pins > 0) { e.pins--; e.used = ++this.clock; } }

  private ask(e: Entry): void {
    if (e.asked || e.buf || e.failed || this.clock - e.refusedAt < 400) return;
    e.asked = true;
    this.queue.push(e);
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length) {
        const e = this.queue.shift()!;
        try {
          const buf = await this.o.decode(unpackClip(e.body, e), e);
          const bytes = buf.length * buf.numberOfChannels * 4;
          this.room(bytes);
          if (this.bytes + bytes > this.o.budget) { e.refusedAt = this.clock; continue; } // everything held is playing
          e.buf = buf; e.bytes = bytes;
          this.bytes += bytes;
          this.peakBytes = Math.max(this.peakBytes, this.bytes);
        } catch { e.failed = true; } finally { e.asked = false; }
      }
    } finally { this.busy = false; }
  }

  /** let go of the least recently used clips no bed plays until `want` bytes fit */
  private room(want: number): void {
    while (this.bytes + want > this.o.budget) {
      let old: Entry | null = null;
      for (const e of this.clips.values()) if (e.buf && !e.pins && (!old || e.used < old.used)) old = e;
      if (!old) return;
      old.buf = null;
      this.bytes -= old.bytes;
      this.evicted++;
    }
  }

  /** nothing waits to be decoded (renders and tests) */
  get idle(): boolean { return !this.busy && !this.queue.length; }

  state(): { clips: number; decoded: number; bytes: number; peakBytes: number; packedBytes: number; evicted: number; failed: string[] } {
    let decoded = 0; const failed: string[] = [];
    for (const e of this.clips.values()) { if (e.buf) decoded++; if (e.failed) failed.push(e.id); }
    return { clips: this.clips.size, decoded, bytes: this.bytes, peakBytes: this.peakBytes, packedBytes: this.packedBytes, evicted: this.evicted, failed };
  }
}
