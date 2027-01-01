// GENESIS — unpacks a pack of surface pictures off the main thread (see scans.ts): fetch, unmask, and the Basis transcoder
// (three/examples/jsm/libs/basis, Apache 2.0, Binomial LLC) turns each layer into the block format this graphics card reads.
import BASIS from 'three/examples/jsm/libs/basis/basis_transcoder.js';
import wasmUrl from 'three/examples/jsm/libs/basis/basis_transcoder.wasm?url';
import { readScanPack, unpackLayer } from './scanpack.ts';

interface Ktx2 {
  isValid(): boolean; startTranscoding(): boolean; getLevels(): number; close(): void; delete(): void;
  getImageLevelInfo(l: number, a: number, f: number): { origWidth: number; origHeight: number };
  getImageTranscodedSizeInBytes(l: number, a: number, f: number, fmt: number): number;
  transcodeImage(dst: Uint8Array, l: number, a: number, f: number, fmt: number, u: number, c0: number, c1: number): number;
}
interface Basis { initializeBasis(): void; KTX2File: new (u: Uint8Array) => Ktx2 }

const post = (m: unknown, t: Transferable[] = []): void => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, t);
let basis: Promise<Basis> | null = null;
const load = (): Promise<Basis> => basis ??= (async () => {
  const wasmBinary = await (await fetch(wasmUrl)).arrayBuffer();
  const m = await (BASIS as unknown as (o: object) => Promise<Basis>)({ wasmBinary });
  m.initializeBasis();
  return m;
})();

self.onmessage = (e: MessageEvent<{ group: string; url: string; fmt: number }>) => {
  const { group, url, fmt } = e.data;
  void (async () => {
    try {
      const [b, r] = await Promise.all([load(), fetch(url, { priority: 'low' } as RequestInit)]);
      if (!r.ok) throw new Error(`${r.status}`);
      const ab = await r.arrayBuffer();
      const pack = readScanPack(ab);
      if (!pack) throw new Error('not a pack');
      post({ group, size: pack.size, layers: pack.layers.map((l) => ({ id: l.id, tile: l.tile })), bytes: ab.byteLength });
      for (let i = 0; i < pack.layers.length; i++) {
        const f = new b.KTX2File(unpackLayer(pack.body, pack.layers[i]));
        try {
          if (!f.isValid() || !f.startTranscoding()) throw new Error(`layer ${i}`);
          const levels: { w: number; h: number; data: Uint8Array }[] = [];
          for (let l = 0; l < f.getLevels(); l++) {
            const info = f.getImageLevelInfo(l, 0, 0);
            const data = new Uint8Array(f.getImageTranscodedSizeInBytes(l, 0, 0, fmt));
            if (!f.transcodeImage(data, l, 0, 0, fmt, 0, -1, -1)) throw new Error(`layer ${i} level ${l}`);
            levels.push({ w: info.origWidth, h: info.origHeight, data });
          }
          post({ group, layer: i, levels }, levels.map((x) => x.data.buffer as ArrayBuffer));
        } finally { f.close(); f.delete(); }
      }
      post({ group, done: true });
    } catch (err) { post({ group, error: String(err) }); }
  })();
};
