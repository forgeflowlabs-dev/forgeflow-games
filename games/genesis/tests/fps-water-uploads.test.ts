// Stage 1, lane fps-water, item 4: what the GPU already holds is not sent again. (1) a field texture the packing worker
// refilled sends only its changed rows, and the GPU's copy still equals a whole refill; (2) a ground page's first upload
// (bufferData: the whole page) leaves no ranges behind that would send it all a second time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BufferAttribute, type Texture, type WebGLRenderer } from 'three';
import { Sim } from '../src/sim/sim.ts';
import { WorldView } from '../src/client/worldview.ts';
import { FieldTextures } from '../src/render/planet/fieldtex.ts';
import { FIELD_ROW, FieldPacker, TEX_NAMES, handlePackMessage, type PackReply, type PackState } from '../src/render/planet/fieldpack.ts';
import { UPSCHED_STATS, earlyAttr, flushUploads, rowBlocks, uploadFrameBegin, uploadSchedReset } from '../src/render/uploadsched.ts';

/** a renderer that keeps what each texture / buffer on the GPU holds, and counts the bytes sent */
function fakeGpu() {
  const held = new Map<object, Float32Array>(), props = new Map<object, { __webglTexture?: object; __version?: number }>();
  let bound: object | null = null, buf: object | null = null;
  const s = { tex: 0, calls: 0, sub: [] as [number, number][] };
  const gl = new Proxy({
    texSubImage2D: (_t: number, _l: number, x: number, y: number, w: number, h: number, _f: number, _ty: number, d: Float32Array, off: number) => {
      held.get(bound!)!.set(d.subarray(off, off + w * h * 4), (y * w + x) * 4); s.tex += w * h * 16; s.calls++;
    },
    bindBuffer: (_t: number, b: object | null) => { buf = b; }, getParameter: () => buf, getError: () => 0,
    bufferSubData: (_t: number, at: number, _a: Float32Array, from: number, n: number) => { s.sub.push([from, n]); assert.equal(at, from * 4); },
    pixelStorei: () => {},
  } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (k === 'NO_ERROR' ? 0 : k) });
  const r = {
    getContext: () => gl, state: { bindTexture: (_t: number, t: object) => { bound = t; } },
    properties: { get: (t: object) => { let p = props.get(t); if (!p) props.set(t, p = {}); return p; } },
    initTexture: (t: Texture) => {
      const p = r.properties.get(t); if (p.__version === t.version) return;
      p.__webglTexture ??= {}; p.__version = t.version;
      const d = (t.image as { data: Float32Array }).data; held.set(p.__webglTexture, d.slice()); s.tex += d.byteLength; s.calls++;
    },
  };
  return { r: r as unknown as WebGLRenderer, s, gl, holds: (t: Texture) => held.get(r.properties.get(t).__webglTexture!)! };
}

test('field textures: only changed rows go up; the GPU copy equals a whole refill', () => {
  uploadSchedReset();
  const gpu = fakeGpu(), sim = new Sim({ seed: 11, scenario: 'sandbox', overrides: { n: 48 } }), view = new WorldView();
  view.apply(sim.snapshot({ full: true }), 0);
  const pv = view.planet(sim.u.planets[0].id)!, state: PackState = new Map();
  let land: ((r: PackReply) => void) | null = null, whole = 0;
  const ft = new FieldTextures(pv, { send: (m: never) => { const x = handlePackMessage(state, m); if (x) land!(x.reply); }, listen: (_i: number, f: never) => { land = f; }, unlisten: () => {} } as never);
  flushUploads(gpu.r);
  let stamp = sim.u.stamp;
  const frame = () => {
    uploadFrameBegin();
    const v0 = TEX_NAMES.map((n) => ft.tex[n].image.data);
    ft.update();
    void v0;
    flushUploads(gpu.r);
  };
  frame();
  for (const n of TEX_NAMES) gpu.r.initTexture(ft.tex[n]);
  for (let k = 0; k < 3; k++) { for (const f of pv.fields.keys()) pv.fieldVersion.set(f, (pv.fieldVersion.get(f) ?? 0) + 1); frame(); }
  gpu.s.tex = 0; gpu.s.calls = 0;
  let refilled = 0;
  const landed = (ft as unknown as { landedTex: (...a: unknown[]) => void }), was = landed.landedTex;
  landed.landedTex = function (this: unknown, ...a: unknown[]) { refilled++; was.apply(this, a); };
  for (let k = 0; k < 24; k++) {
    sim.step(10);
    view.apply(sim.snapshot({ since: stamp }), k + 1); stamp = sim.u.stamp;
    frame(); frame();
  }
  whole = refilled * ft.tex.A.image.data!.byteLength;
  const fresh = new FieldPacker(pv.grid, pv.params.radius);
  fresh.fields = pv.fields; fresh.surfaceVersion = pv.fieldVersion.get('surface') ?? 0; fresh.palette = (ft as unknown as { packer: FieldPacker }).packer.palette; fresh.grad = pv.ground.grad as Float32Array;
  for (const n of TEX_NAMES) {
    if (n === 'O') continue;   // (its palette is the page's)
    fresh.fill(n);
    assert.deepEqual(Buffer.compare(Buffer.from(gpu.holds(ft.tex[n]).buffer), Buffer.from(fresh.out[n].buffer)), 0, `${n}: the GPU holds what a whole refill would`);
  }
  console.log(`refills ${refilled}, whole ${(whole / 1e6).toFixed(1)} MB, sent ${(gpu.s.tex / 1e6).toFixed(1)} MB in ${gpu.s.calls} calls`);
  assert.ok(refilled > 20, `${refilled} refills`);
  assert.ok(gpu.s.tex < whole * 0.8, `${gpu.s.tex} of ${whole} bytes`);
  uploadSchedReset();
});

test('rows are joined into few blocks', () => {
  const rows = new Uint8Array(100); rows[3] = rows[5] = rows[40] = rows[99] = 1;
  assert.deepEqual(rowBlocks(rows, 8), [[3, 6], [40, 41], [99, 100]]);
  assert.equal(FIELD_ROW, 256);
});

test('a page made with 16 patches in it sends only the next patch, not itself again', () => {
  uploadSchedReset();
  const gpu = fakeGpu(), a = new BufferAttribute(new Float32Array(1600), 4);
  earlyAttr(a, false, false, true);
  const land = (k: number) => { a.needsUpdate = true; a.addUpdateRange(k * 100, 100); };
  for (let k = 0; k < 15; k++) land(k);
  flushUploads(gpu.r);
  // three: bufferData of the whole array at the first draw, then the callback with the buffer bound
  (gpu.gl as unknown as { bindBuffer(t: number, b: object): void }).bindBuffer(0, {});
  (a as unknown as { onUploadCallback(): void }).onUploadCallback();
  uploadFrameBegin();
  land(15);
  flushUploads(gpu.r);
  assert.deepEqual(gpu.s.sub, [[1500, 100]]);
  assert.equal(UPSCHED_STATS.bytes, 400);
  uploadSchedReset();
});
