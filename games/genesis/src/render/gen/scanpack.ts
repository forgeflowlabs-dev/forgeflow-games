// GENESIS — the surface packs' file format (_harness/fetch-surfaces.mjs writes them, scans.worker.ts reads them).
export interface ScanLayer { id: string; tile: [number, number]; at: number; len: number }
export interface ScanPack { group: string; size: [number, number]; layers: ScanLayer[]; body: Uint8Array }

/** the packs' byte pattern (fetch-surfaces.mjs maskByte) */
export const scanMask = (i: number): number => (i * 131 + 89 + (i >> 8) * 17) & 255;

/** null when it is not a pack (an error page, a cut-off download) */
export function readScanPack(ab: ArrayBuffer): ScanPack | null {
  const u = new Uint8Array(ab);
  if (u.length < 8 || String.fromCharCode(u[0], u[1], u[2], u[3]) !== 'GSC1') return null;
  const n = new DataView(ab).getUint32(4, true);
  if (8 + n > u.length) return null;
  const ix = JSON.parse(new TextDecoder().decode(u.subarray(8, 8 + n))) as Omit<ScanPack, 'body'>;
  const body = u.subarray(8 + n);
  if (ix.layers.some((l) => l.at < 0 || l.at + l.len > body.length)) return null;
  return { ...ix, body };
}

export function unpackLayer(body: Uint8Array, l: ScanLayer): Uint8Array {
  const out = new Uint8Array(l.len);
  for (let i = 0; i < l.len; i++) out[i] = body[l.at + i] ^ scanMask(l.at + i);
  return out;
}
