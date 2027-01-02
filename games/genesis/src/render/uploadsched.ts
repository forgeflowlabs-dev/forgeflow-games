// GENESIS — ROADMAP-60FPS step 4: NO UPLOADS INSIDE RENDER PASSES (`?upsched=0` = as before; default on).
//
// three uploads a changed buffer when the first r.render() of the frame that draws it walks the scene (a shadow
// cascade's, after the cascade before it has drawn into the same atlas), and a changed texture at the draw that binds
// it. On ANGLE-Metal (the owner's M5) an upload or blit with draws pending in the open render encoder ENDS the render
// pass: store and reload of every attachment (the 4096² D32F shadow atlas, the 4x MSAA rgba16f hdr). Here every
// upload the game itself schedules goes up in the renderer's 'uploads' slot, after the frame's updates and before
// the shadow pass — between passes, where no encoder is open on a target that is drawn again:
//  - buffers (earlyAttr): a registered attribute (ring members: bodies, vegetation, roads, building pages, decals,
//    particles; terrain page batches) whose GL buffer three already made takes its needsUpdate here instead: the
//    ranges three would send are sent by gl.bufferSubData on the COPY_WRITE_BUFFER target (no vertex-array or
//    element binding touched), three's version is left as it is (it finds the buffer current), and the attribute's
//    onUploadCallback runs as after three's own upload;
//  - textures (texUpload): an owner's data texture flagged changed is uploaded by renderer.initTexture here;
//  - work (scheduleUpload): an owner's own GL upload (the city-lights cube's texSubImage + generateMipmap).
// Same bytes, same texels, uploaded before the passes of the frame that first draws them. A change made between the
// flush and the end of that frame's passes (a pass that writes during post) goes up the old way, at its draw. Until the renderer has flushed once (node tests, no renderer) all of
// it is immediate, as before.

import type { BufferAttribute, Texture, WebGLRenderer } from 'three';
import { perfSwitch } from './perfswitch.ts';

export const UPSCHED = perfSwitch('upsched', true);
const FRESH_RANGE = perfSwitch('freshrange');

let gl: WebGL2RenderingContext | null = null;
/** the renderer has flushed at least once: scheduling is live */
let live = false;
/** inside or after this frame's flush: changes go up the old way */
let flushedThisFrame = false;

const tasks: (() => void)[] = [];
const texs = new Set<Texture>();
/** textures of which only some rows changed */
const texRows = new Map<Texture, { rows: Uint8Array; width: number }>();
const attrs = new Set<BufferAttribute>();
const bufOf = new WeakMap<BufferAttribute, WebGLBuffer>();
/** ranges [start, count, ...] (array elements) taken from three's updateRanges, per pending attribute (empty: whole) */
const rangesOf = new WeakMap<BufferAttribute, number[]>();
const isIdx = new WeakSet<BufferAttribute>();
/** pending attributes whose ranges are read at the flush (three adds them after its needsUpdate); those that got a
 *  needsUpdate while holding no range; those of them that got a range afterwards */
const late = new Set<BufferAttribute>();
const lateWhole = new Set<BufferAttribute>();
const lateRanged = new Set<BufferAttribute>();
/** an index buffer bound to COPY_WRITE_BUFFER raised a GL error on this browser: index updates stay with three */
let indexOk = true;
let indexChecked = false;

/** stats for the report / tests: uploads done in the slot this frame */
export const UPSCHED_STATS = { bufs: 0, bytes: 0, texs: 0, tasks: 0, late: 0, rows: 0 };

/** the renderer's context; scheduling starts with the first flush */
export function setUploadGL(g: WebGL2RenderingContext | null): void { gl = g; }

/** attributes three has not uploaded yet whose array is mostly empty, by their array (earlyGeo) */
const fresh = new WeakMap<object, BufferAttribute>();
/** GL buffers deleted since (watchFresh) */
const gone = new WeakSet<object>();
let freshGl: WebGL2RenderingContext | null = null;
/**
 * (stage 1, lane fps-water, `?freshrange=0`) a new ground page holds 16 patches and is drawn with one or two in it: three's
 * bufferData sent 13 whole arrays (1.9 MB) per page, mostly zeros. The buffer is made at its size (the browser clears
 * it) and only the ranges written so far are sent. `gl.bufferData` is wrapped for exactly those arrays
 */
function watchFresh(g: WebGL2RenderingContext): void {
  if (freshGl === g || typeof g.bufferData !== 'function') return;
  freshGl = g;
  // (lane life: a world replaced by a loaded one disposes its geometry while changes to it still wait here; the flush
  // then bound the deleted buffer — and an attribute drawn again later kept sending its changes to it)
  if (typeof g.deleteBuffer === 'function') {
    const del = g.deleteBuffer.bind(g);
    (g as unknown as { deleteBuffer: unknown }).deleteBuffer = (b: WebGLBuffer | null): void => { if (b) gone.add(b); del(b); };
  }
  const make = g.bufferData.bind(g) as (t: number, d: unknown, u: number) => void;
  (g as unknown as { bufferData: unknown }).bufferData = (t: number, d: unknown, u: number, ...rest: unknown[]): void => {
    const a = d !== null && typeof d === 'object' ? fresh.get(d) : undefined;
    if (!a) { (make as (...x: unknown[]) => void)(t, d, u, ...rest); return; }
    fresh.delete(d as object);
    const arr = a.array as unknown as ArrayBufferView & { length: number; BYTES_PER_ELEMENT: number };
    const rs = a.updateRanges.map((r): [number, number] => [r.start, Math.min(arr.length, r.start + r.count)]).sort((x, y) => x[0] - y[0]);
    const n = rs.reduce((s, r) => s + r[1] - r[0], 0);
    if (!rs.length || n > arr.length * 0.75) { make(t, d, u); return; }
    make(t, arr.byteLength, u);
    let cs = rs[0][0], ce = rs[0][1];
    const send = () => { g.bufferSubData(t, cs * arr.BYTES_PER_ELEMENT, arr, cs, ce - cs); };
    for (const [s, e] of rs) { if (s <= ce) ce = Math.max(ce, e); else { send(); cs = s; ce = e; } }
    send();
  };
}

/** a frame's passes are done (the end of renderer.render): changes from here on wait for the next flush */
export function uploadFrameBegin(): void { flushedThisFrame = false; }

function deferring(): boolean { return UPSCHED && live && !flushedThisFrame && !!gl; }

/** run `fn` (an owner's GL upload) in the uploads slot; immediately when not scheduling */
export function scheduleUpload(fn: () => void): void {
  if (deferring()) tasks.push(fn); else fn();
}

/** a data texture's contents changed (replaces `tex.needsUpdate = true` at the owner) */
export function texUpload(tex: Texture): void {
  tex.needsUpdate = true;
  texRows.delete(tex);
  if (deferring()) texs.add(tex);
}

/**
 * a data texture (RGBA float) whose array now differs from the last one sent only in the rows marked in `rows`; `width` =
 * array elements a row. They go up as a few blocks in the uploads slot; where that cannot be done the texture goes up whole
 */
export function texUploadRows(tex: Texture, rows: Uint8Array, width: number): void {
  if (!deferring() || texs.has(tex)) { texUpload(tex); return; }
  const had = texRows.get(tex);
  if (had && had.rows.length === rows.length) { for (let i = 0; i < rows.length; i++) had.rows[i] |= rows[i]; return; }
  texRows.set(tex, { rows: rows.slice(), width });
}

/** the texture goes away: nothing of it is owed any more */
export function texForget(tex: Texture): void { texRows.delete(tex); texs.delete(tex); }

/** the blocks [first row, row after the last] to send: runs of changed rows, joined over gaps of up to `gap` rows (a call costs more than 32 kB) */
export function rowBlocks(rows: Uint8Array, gap = 8): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < rows.length; y++) {
    if (!rows[y]) continue;
    const last = out[out.length - 1];
    if (last && y - last[1] <= gap) last[1] = y + 1; else out.push([y, y + 1]);
  }
  return out;
}

function sendRows(r: WebGLRenderer, t: Texture, rows: Uint8Array, width: number): boolean {
  const props = r.properties.get(t) as { __webglTexture?: WebGLTexture; __version?: number };
  if (!props.__webglTexture || props.__version !== t.version || !gl) return false;
  const img = t.image as { data: Float32Array };
  r.state.bindTexture(gl.TEXTURE_2D, props.__webglTexture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
  for (const [y0, y1] of rowBlocks(rows)) {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, width / 4, y1 - y0, gl.RGBA, gl.FLOAT, img.data, y0 * width);
    UPSCHED_STATS.rows += y1 - y0;
  }
  return true;
}

/**
 * register a buffer attribute whose updates go up in the uploads slot (its first upload — three's bufferData — still
 * happens at its first draw, which is when its GL buffer becomes known here)
 */
export function earlyAttr(a: BufferAttribute, isIndex = false, ringMember = false, lateRanges = false): void {
  if (!UPSCHED) return;
  const o = a as unknown as { __early?: boolean; onUploadCallback: () => void; updateRanges: { start: number; count: number }[] };
  if (o.__early) return;
  o.__early = true;
  if (isIndex) isIdx.add(a);
  const prevCb = o.onUploadCallback;
  o.onUploadCallback = function (this: unknown) {
    // (three calls this right after its bufferData / bufferSubData, the attribute's buffer still bound)
    if (!bufOf.has(a) && gl) {
      const b = gl.getParameter(isIndex ? gl.ELEMENT_ARRAY_BUFFER_BINDING : gl.ARRAY_BUFFER_BINDING) as WebGLBuffer | null;
      if (b) bufOf.set(a, b);
      // (stage 1, lane fps-water, `?freshrange=0` = as before) three's first upload sends the whole array but leaves the
      // ranges noted until then on the attribute: a new ground page filled with 16 patches sent all of itself a second
      // time with its next landing (half of every byte bufferSubData moved in a zoom)
      if (FRESH_RANGE) a.clearUpdateRanges();
    }
    prevCb.call(a);
  };
  if (lateRanges) {
    const add = a.addUpdateRange;
    a.addUpdateRange = function (this: BufferAttribute, start: number, count: number): void {
      // (a range after a range-less needsUpdate is that update's own range: three's order)
      if (lateWhole.has(a)) lateRanged.add(a);
      add.call(this, start, count);
    };
  }
  const proto = Object.getPrototypeOf(a) as object;
  let d: PropertyDescriptor | undefined;
  for (let p: object | null = proto; p && !d; p = Object.getPrototypeOf(p)) d = Object.getOwnPropertyDescriptor(p, 'needsUpdate');
  const set = d?.set;
  if (!set) return;
  Object.defineProperty(a, 'needsUpdate', {
    configurable: true,
    set(v: boolean) {
      // (a ring member: the ring sends every write through mark() with its ranges. A bare needsUpdate with no ranges
      // reaches a member three still holds after the ring moved on (BatchedMesh.setGeometryAt fetches the attribute
      // before its addUpdateRange, which the ring intercepts): it would re-send the WHOLE array into a buffer the GPU
      // may still read. Dropped; the ring's dirty list has those bytes for when the member is next installed.)
      if (v === true && ringMember && bufOf.has(a) && o.updateRanges.length === 0) return;
      // (PERF s18, the owner's 'large flat triangles' on 9a6b6521) an attribute three's BatchedMesh writes itself:
      // setGeometryAt sets needsUpdate FIRST and adds its update range AFTER. Taking the ranges here found none (so the
      // whole array went up — and then the range three added next was left on the attribute, and the NEXT landing
      // sent that stale range instead of its own: every patch landed one landing late, and until then its slot drew
      // the vertices of the patch that had the slot before). Such an attribute is only noted here; its ranges are
      // read at the flush, when three has added them.
      if (v === true && lateRanges && deferring() && bufOf.has(a) && (indexOk || !isIdx.has(a))) {
        if (!attrs.has(a)) lateWhole.delete(a);
        // (no range may follow at all — a plain whole-array needsUpdate: remembered; any range added later clears it)
        if (o.updateRanges.length === 0) lateWhole.add(a);
        late.add(a);
        attrs.add(a);
        return;
      }
      if (v === true && deferring() && bufOf.has(a) && (indexOk || !isIdx.has(a))) {
        // take the ranges three would have sent; an empty list means the whole array
        let r = rangesOf.get(a);
        if (!r) { r = []; rangesOf.set(a, r); }
        const ur = o.updateRanges;
        if (!attrs.has(a)) r.length = 0;
        if (ur.length === 0) { r.length = 0; r.push(0, a.array.length); }
        else for (const x of ur) r.push(x.start, x.count);
        a.clearUpdateRanges();
        attrs.add(a);
        return;
      }
      set.call(a, v);
    },
  });
}

/** the 'uploads' slot: every scheduled upload of this frame goes up now (renderer.render, before the shadow pass) */
export function flushUploads(r: WebGLRenderer): void {
  UPSCHED_STATS.bufs = 0; UPSCHED_STATS.bytes = 0; UPSCHED_STATS.texs = 0; UPSCHED_STATS.tasks = 0; UPSCHED_STATS.rows = 0;
  flushedThisFrame = true;
  if (!UPSCHED) return;
  if (!gl) gl = r.getContext() as WebGL2RenderingContext;
  live = true;
  if (gl) watchFresh(gl);
  if (attrs.size && gl) {
    const g = gl;
    for (const a of attrs) {
      const b = bufOf.get(a);
      let r0 = rangesOf.get(a);
      if (late.has(a)) {
        // (the ranges three added after its needsUpdate; none, or a needsUpdate that came with none: the whole array)
        const ur = (a as unknown as { updateRanges: { start: number; count: number }[] }).updateRanges;
        if (!r0) { r0 = []; rangesOf.set(a, r0); }
        r0.length = 0;
        if (ur.length === 0 || (lateWhole.has(a) && !lateRanged.has(a))) r0.push(0, a.array.length);
        else for (const x of ur) r0.push(x.start, x.count);
        a.clearUpdateRanges();
        late.delete(a); lateWhole.delete(a); lateRanged.delete(a);
      }
      // (its buffer is gone: three makes and fills a new one if it is ever drawn again)
      if (b && gone.has(b)) { bufOf.delete(a); if (r0) r0.length = 0; (a as unknown as { version: number }).version++; continue; }
      if (!b || !r0) { (a as unknown as { version: number }).version++; continue; }
      const first = isIdx.has(a) && indexChecked === false;
      if (first) { indexChecked = true; while (g.getError() !== g.NO_ERROR) { /* clear */ } }
      g.bindBuffer(g.COPY_WRITE_BUFFER, b);
      if (first && g.getError() !== g.NO_ERROR) { indexOk = false; (a as unknown as { version: number }).version++; r0.length = 0; continue; }
      const arr = a.array as unknown as ArrayBufferView & { length: number; BYTES_PER_ELEMENT: number };
      // (ranges merged into one sorted pass: overlapping marks send their bytes once)
      const rs: [number, number][] = [];
      for (let k = 0; k < r0.length; k += 2) rs.push([r0[k], Math.min(arr.length, r0[k] + r0[k + 1])]);
      rs.sort((x, y) => x[0] - y[0]);
      let cs = -1, ce = -1;
      const send = () => { if (ce > cs) { g.bufferSubData(g.COPY_WRITE_BUFFER, cs * arr.BYTES_PER_ELEMENT, arr, cs, ce - cs); UPSCHED_STATS.bytes += (ce - cs) * arr.BYTES_PER_ELEMENT; } };
      for (const [s, e] of rs) { if (s <= ce) ce = Math.max(ce, e); else { send(); cs = s; ce = e; } }
      send();
      r0.length = 0;
      UPSCHED_STATS.bufs++;
      try { (a as unknown as { onUploadCallback: () => void }).onUploadCallback(); } catch { /* owner's */ }
    }
    attrs.clear();
    g.bindBuffer(g.COPY_WRITE_BUFFER, null);
  }
  for (const fn of tasks) { try { fn(); } catch { /* owner's */ } UPSCHED_STATS.tasks++; }
  tasks.length = 0;
  for (const [t, w] of texRows) if (!sendRows(r, t, w.rows, w.width)) { t.needsUpdate = true; texs.add(t); }
  texRows.clear();
  for (const t of texs) {
    const img = (t as unknown as { image: unknown }).image as { complete?: boolean } | null;
    if (!img || (t as unknown as { isRenderTargetTexture?: boolean }).isRenderTargetTexture || img.complete === false) continue;
    try { r.initTexture(t); UPSCHED_STATS.texs++; } catch { /* left to three at its draw */ }
  }
  texs.clear();
}

/** (only an array whose every write is a noted range: a BatchedMesh's, made empty and filled by setGeometryAt) */
function noteFresh(a: BufferAttribute): void { if (FRESH_RANGE && a.updateRanges.length) fresh.set(a.array, a); }

/** every attribute and the index of a geometry (a BatchedMesh page, after its first addGeometry made them) */
export function earlyGeo(geo: { attributes: Record<string, unknown>; index: unknown }): void {
  if (!UPSCHED) return;
  for (const a of new Set(Object.values(geo.attributes))) { earlyAttr(a as BufferAttribute, false, false, true); noteFresh(a as BufferAttribute); }
  if (geo.index) { earlyAttr(geo.index as BufferAttribute, true, false, true); noteFresh(geo.index as BufferAttribute); }
}

/** (tests) forget the scheduler's state */
export function uploadSchedReset(): void { live = false; flushedThisFrame = false; tasks.length = 0; texs.clear(); texRows.clear(); attrs.clear(); late.clear(); lateWhole.clear(); lateRanged.clear(); gl = null; }
