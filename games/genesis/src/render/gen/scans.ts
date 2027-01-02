// GENESIS — photographed surfaces: loads the packs of ground, bark and wall pictures after the first picture and hands them
// to the shaders as compressed array textures (stage 1, lane surfaces).
//
// Two sets with the same layers (_harness/surfaces.json): `private/*.scan` (Quixel Megascans the owner may use inside his
// finished games; ignored by git, this repository is public) when the build machine has them, else the CC0 set of Poly
// Haven in ./scans/. Until a pack is on the graphics card — and for good where the card reads none of the formats or the
// download fails — the shaders draw the noise they always drew (`uScanOn` 0).
//
// MEMORY: 2048² with mips at 4 bits a pixel = 2.8 MB a layer (RGBA8 would be 22). One layer a frame goes up, in the uploads
// slot before any pass; the worker's copies are dropped as they go.

import { DataArrayTexture, Texture, Vector4, type IUniform, type WebGLRenderer } from 'three';
import { perfGiven, perfSwitchNote } from '../perfswitch.ts';
import { scheduleUpload } from '../uploadsched.ts';

export type ScanGroup = 'ground' | 'leaves' | 'bark' | 'walls' | 'things';
const GROUPS: ScanGroup[] = ['ground', 'leaves', 'bark', 'walls', 'things'];

const empty = (): DataArrayTexture => { const t = new DataArrayTexture(new Uint8Array([137, 137, 137, 255]), 1, 1, 1); t.needsUpdate = true; return t; };
const vec = (n: number): Vector4[] => Array.from({ length: n }, () => new Vector4(1, 1, 0, 0));
/** the shaders' side: texture, 0/1 ready, 1 / tile size per layer */
export const SCAN_UNIFORMS: Record<string, IUniform> = {
  uScan: { value: empty() }, uScanOn: { value: 0 }, uScanK: { value: vec(10) },
  uScanLeaf: { value: null }, // the foliage atlas (leaftex.ts leafUniform: the painted one until the pack is ready)
  uScanBark: { value: empty() }, uScanBarkOn: { value: 0 }, uScanBarkK: { value: vec(4) },
  uScanWall: { value: empty() }, uScanWallOn: { value: 0 }, uScanWallK: { value: vec(11) },
  uScanThing: { value: empty() }, uScanThingOn: { value: 0 }, uScanThingK: { value: vec(2) }, // (lane town, life/things.ts: one sheet, colour and normal + roughness)
};
/** the three.js side of a picture this file uploads itself */
export const handed = (g: ScanGroup): Texture => (g === 'leaves' ? new Texture() : new DataArrayTexture());
const NAME: Record<ScanGroup, string> = { ground: 'uScan', leaves: 'uScanLeaf', bark: 'uScanBark', walls: 'uScanWall', things: 'uScanThing' };

/** epoch: counts the packs that became ready (the ground's tile cache bakes anew); own: the private set is in this build */
export const SCAN_STATE = { started: false, epoch: 0, own: false, format: '', downloadBytes: 0, gpuBytes: 0, ready: [] as ScanGroup[], errors: [] as string[] };

if (typeof window !== 'undefined') (window as unknown as { __SCANS__: object }).__SCANS__ = SCAN_STATE;

/** the packs of this build: the private one where it was there at build time, else the open one */
export function scanUrls(): Partial<Record<ScanGroup, string>> {
  const out: Partial<Record<ScanGroup, string>> = {};
  const own = import.meta.glob<string>('../../../private/*.scan', { query: '?url', import: 'default' , eager: true });
  const open = import.meta.glob<string>('./scans/*.scan', { query: '?url', import: 'default', eager: true });
  const pick = (m: Record<string, string>, g: string): string | undefined => Object.entries(m).find(([k]) => k.endsWith(`/${g}.scan`))?.[1];
  for (const g of GROUPS) {
    const mine = pick(own, g), url = mine ?? pick(open, g);
    if (mine) SCAN_STATE.own = true;
    if (url) out[g] = url;
  }
  return out;
}

interface Fmt { name: string; fmt: number; gl: number; /** with alpha (8 bits a pixel): the leaves */ fmtA: number; glA: number }
/** the 4-bit sRGB format to unpack to; ETC1S data IS ETC, so cards that read it natively (Apple, phones) get it bit for bit */
export function pickFormat(gl: WebGL2RenderingContext): Fmt | null {
  const etc = gl.getExtension('WEBGL_compressed_texture_etc') as { COMPRESSED_SRGB8_ETC2: number; COMPRESSED_SRGB8_ALPHA8_ETC2_EAC: number } | null;
  const astc = gl.getExtension('WEBGL_compressed_texture_astc');
  const s3 = gl.getExtension('WEBGL_compressed_texture_s3tc') && gl.getExtension('WEBGL_compressed_texture_s3tc_srgb') as { COMPRESSED_SRGB_S3TC_DXT1_EXT: number; COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT: number } | null;
  // (`?scanfmt=bc1`: a card that reads both shows what most PCs get)
  if (etc && (astc || !s3) && !(s3 && perfGiven('scanfmt', 'bc1'))) return { name: 'etc2', fmt: 0, gl: etc.COMPRESSED_SRGB8_ETC2, fmtA: 1, glA: etc.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC };
  if (s3) return { name: 'bc1', fmt: 2, gl: s3.COMPRESSED_SRGB_S3TC_DXT1_EXT, fmtA: 3, glA: s3.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT };
  return null;
}

type Msg = { group: ScanGroup; size?: [number, number]; layers?: { id: string; tile: [number, number] }[]; bytes?: number; layer?: number; levels?: { w: number; h: number; data: Uint8Array }[]; done?: boolean; error?: string };

/** begin (once): the packs one after the other, in order of need */
export function startScans(r: WebGLRenderer, wanted: ScanGroup[] = GROUPS): void {
  if (SCAN_STATE.started || typeof Worker === 'undefined') return;
  SCAN_STATE.started = true;
  const gl = r.getContext() as WebGL2RenderingContext;
  const f = pickFormat(gl);
  const urls = scanUrls();
  const todo = wanted.filter((g) => urls[g]);
  if (!f || !todo.length) { perfSwitchNote('scans', f ? '0(no packs)' : '0(no texture format)'); return; }
  SCAN_STATE.format = f.name;
  let w: Worker;
  try { w = new Worker(new URL('./scans.worker.ts', import.meta.url), { type: 'module', name: 'genesis-scans' }); } catch { return; }
  const tex = new Map<ScanGroup, WebGLTexture>();
  const tiles = new Map<ScanGroup, [number, number][]>();
  const next = (): void => {
    const g = todo.shift();
    if (g) w.postMessage({ group: g, url: new URL(urls[g]!, document.baseURI).href, fmt: g === 'leaves' ? f.fmtA : f.fmt });
    else w.terminate();
  };
  const fail = (g: ScanGroup, why: string): void => {
    SCAN_STATE.errors.push(`${g}: ${why}`);
    console.warn(`[genesis] ${g} pictures not used (${why}): the drawn surfaces stay`);
    const t = tex.get(g); if (t) { gl.deleteTexture(t); tex.delete(g); }
  };
  // one job a frame (scheduleUpload runs all that are due: each job books the next)
  const jobs: (() => void)[] = []; let booked = false;
  const book = (j: () => void): void => { jobs.push(j); if (!booked) { booked = true; run(); } };
  const run = (): void => scheduleUpload(() => {
    jobs.shift()?.();
    if (jobs.length) requestAnimationFrame(run); else booked = false;
  });
  w.onerror = () => { SCAN_STATE.errors.push('worker'); w.terminate(); };
  w.onmessage = (e: MessageEvent<Msg>) => {
    const m = e.data, g = m.group;
    if (m.error) { fail(g, m.error); next(); return; }
    if (m.layers) {
      SCAN_STATE.downloadBytes += m.bytes ?? 0;
      tiles.set(g, m.layers.map((l) => l.tile));
      const [sw, sh] = m.size!, n = m.layers.length;
      book(() => {
        const t = gl.createTexture()!;
        const levels = 1 + Math.floor(Math.log2(Math.max(sw, sh)));
        for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++) { /* drain */ }
        const leaf = g === 'leaves', at = leaf ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY;
        r.state.bindTexture(at, t);
        if (leaf) gl.texStorage2D(at, levels, f.glA, sw, sh); else gl.texStorage3D(at, levels, f.gl, sw, sh, n);
        gl.texParameteri(at, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(at, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        const an = gl.getExtension('EXT_texture_filter_anisotropic');
        if (an) gl.texParameterf(at, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
        r.state.unbindTexture();
        if (gl.getError() !== gl.NO_ERROR) { gl.deleteTexture(t); fail(g, 'no memory'); return; }
        tex.set(g, t);
      });
      return;
    }
    if (m.levels) {
      const { layer = 0, levels } = m;
      book(() => {
        const t = tex.get(g); if (!t) return;
        const leaf = g === 'leaves';
        r.state.bindTexture(leaf ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY, t);
        levels.forEach((l, i) => {
          if (leaf) gl.compressedTexSubImage2D(gl.TEXTURE_2D, i, 0, 0, l.w, l.h, f.glA, l.data);
          else gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, i, 0, 0, layer, l.w, l.h, 1, f.gl, l.data);
          SCAN_STATE.gpuBytes += l.data.byteLength;
        });
        r.state.unbindTexture();
      });
      return;
    }
    if (m.done) {
      book(() => {
        const t = tex.get(g);
        if (t) {
          if (gl.getError() !== gl.NO_ERROR) fail(g, 'the card refused the format');
          else {
            const u = SCAN_UNIFORMS[NAME[g]];
            // (a texture object three.js has nothing to upload for, version 0: into the placeholder's own it wrote the grey
            // placeholder again when the pack came before the surface was first drawn. The painted atlas stays what far
            // crowns take their colours from, so only the array placeholders go)
            const old = u.value as Texture | null;
            u.value = handed(g);
            if (g !== 'leaves') old?.dispose();
            const p = r.properties.get(u.value as object) as { __webglTexture?: WebGLTexture; __webglInit?: boolean };
            p.__webglTexture = t; p.__webglInit = true;
            if (g !== 'leaves') {
              const k = SCAN_UNIFORMS[`${NAME[g]}K`].value as Vector4[];
              tiles.get(g)!.forEach((s, i) => k[i]?.set(1 / s[0], 1 / s[1], 0, 0));
              SCAN_UNIFORMS[`${NAME[g]}On`].value = 1;
            }
            SCAN_STATE.ready.push(g); if (g === 'ground') SCAN_STATE.epoch++;
            perfSwitchNote('scans', `1(${SCAN_STATE.ready.join('+')},${SCAN_STATE.format},${(SCAN_STATE.gpuBytes / 1048576).toFixed(0)}MB,${SCAN_STATE.own ? 'own' : 'open'})`);
          }
        }
      });
      next();
    }
  };
  next();
}
