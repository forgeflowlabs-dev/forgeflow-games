// Injected on demand (node ev.mjs @pass_probe.js) into a page loaded with
// boot.mjs. Accounts for where a frame's time goes, which the recorder's one
// frame-wide timer query cannot:
//   * GL traffic per frame: texture uploads (calls + bytes), buffer uploads
//     (calls + bytes), shader compiles / program links, draw calls and the
//     vertices/indices they submit (skinned programs counted apart);
//   * per-pass wall time of the three things the game renders each frame
//     (grounding = damage stamps + ground-shadow target + static-map bake
//     request, the post chain = shadow map + scene + post passes) and, with
//     finish mode on, each pass bracketed by gl.finish() so the GPU work of
//     that pass is inside its own number (pipelining is lost: use only for
//     attribution, never for the frame rate);
//   * the gap between the end of one frame's script and the start of the next
//     (time the main thread spends outside rAF: present/backpressure, GC, tasks).
// Read-only to the game apart from the wrappers, which call straight through.
// window.__PP__.on(finish) / .off() / .take() -> per-frame rows since the last take.
(() => {
  if (window.__PP__) return "already";
  const G = window.__FFG3D__;
  const gl = G.renderer.getContext();
  const P = window.__PP__ = { rows: [], cur: null, finish: false, active: false };
  const C = WebGL2RenderingContext.prototype;
  const bytesOf = (args) => {
    for (const a of args) if (a && a.byteLength !== undefined) return a.byteLength;
    for (const a of args) if (a && (a.width || a.videoWidth)) return (a.width || a.videoWidth) * (a.height || a.videoHeight) * 4;
    return 0;
  };
  const wrap = (name, fn) => {
    const orig = C[name];
    if (!orig || orig.__pp) return;
    const w = function (...args) { if (P.cur) fn(P.cur, args, this); return orig.apply(this, args); };
    w.__pp = true; C[name] = w;
  };
  let curProg = null;
  const skinProg = new WeakMap();
  wrap("texImage2D", (c, a) => { c.texN++; c.texB += bytesOf(a); });
  wrap("texSubImage2D", (c, a) => { c.texN++; c.texB += bytesOf(a); });
  wrap("texImage3D", (c, a) => { c.texN++; c.texB += bytesOf(a); });
  wrap("texSubImage3D", (c, a) => { c.texN++; c.texB += bytesOf(a); });
  wrap("compressedTexImage2D", (c, a) => { c.texN++; c.texB += bytesOf(a); });
  wrap("bufferData", (c, a) => { c.bufN++; c.bufB += typeof a[1] === "number" ? a[1] : bytesOf(a); });
  wrap("bufferSubData", (c, a) => { c.bufN++; c.bufB += bytesOf(a); });
  wrap("compileShader", (c) => { c.compiles++; });
  wrap("linkProgram", (c) => { c.links++; });
  wrap("generateMipmap", (c) => { c.mips++; });
  wrap("useProgram", (c, a) => { curProg = a[0]; c.progSwitch++; });
  const sk = (p) => { let v = skinProg.get(p); if (v === undefined) { v = false; try { v = !!gl.getUniformLocation(p, "boneTexture"); } catch (e) { /* */ } skinProg.set(p, v); } return v; };
  wrap("drawElements", (c, a) => { c.draws++; c.idx += a[1]; if (curProg && sk(curProg)) { c.skDraws++; c.skIdx += a[1]; } });
  wrap("drawArrays", (c, a) => { c.draws++; c.idx += a[2]; });
  wrap("drawElementsInstanced", (c, a) => { c.draws++; c.idx += a[1] * a[4]; });
  wrap("drawArraysInstanced", (c, a) => { c.draws++; c.idx += a[2] * a[3]; });
  wrap("readPixels", (c) => { c.reads++; });

  const fresh = () => ({ t: performance.now(), gap: 0, texN: 0, texB: 0, bufN: 0, bufB: 0, compiles: 0, links: 0, mips: 0, progSwitch: 0, draws: 0, idx: 0, skDraws: 0, skIdx: 0, reads: 0,
    ground: 0, post: 0, f0: 0, renders: 0, bake: 0, frame: 0 });
  let lastEnd = 0;
  // frame boundaries: piggy-back on the recorder's head/tail ordering with our own rAF pair
  // We are injected long after boot, so our rAF callback runs AFTER the game's
  // in every frame: one row = from the end of one game frame to the end of the
  // next (the next frame's game work plus the idle gap before it). 'gap' = the
  // time from our callback to the start of the next frame's first callback
  // (the recorder's head timestamp), i.e. how long the main thread waited.
  function tail(ts) {
    requestAnimationFrame(tail);
    const now = performance.now();
    const c = P.cur;
    if (c) { const R = window.__AUD__; const h = R.raf[R.raf.length - 1]; c.gap = lastEnd && h > lastEnd ? h - lastEnd : 0; c.frame = now - c.t; c.bake = G.grounding.stats.baked ? 1 : 0; P.rows.push(c); if (P.rows.length > 20000) P.rows.shift(); }
    lastEnd = now;
    P.cur = P.active ? fresh() : null;
  }
  requestAnimationFrame(tail);

  // gl.finish() returned in ~2 ms on this ANGLE/D3D11 path while the frame was
  // GPU-bound (measured 2026-11-30), so it does not wait for the GPU here. A
  // 1-pixel readPixels from the canvas does: the pixel cannot be returned
  // before every command ahead of it has executed.
  const px = new Uint8Array(4);
  const fin = () => {
    if (!P.finish) return;
    const fb = gl.getParameter(gl.FRAMEBUFFER_BINDING), rfb = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rfb);
    if (gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) !== fb) gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb);
  };
  const gr = G.grounding;
  const gu = gr.update.bind(gr);
  gr.update = (dt) => { fin(); const t = performance.now(); gu(dt); fin(); if (P.cur) P.cur.ground += performance.now() - t; };
  const pr = G.post.render.bind(G.post);
  G.post.render = (...a) => { fin(); const t = performance.now(); const r = pr(...a); fin(); if (P.cur) P.cur.post += performance.now() - t; return r; };
  const rr = G.renderer.render.bind(G.renderer);
  G.renderer.render = (s, cam) => { if (P.cur) P.cur.renders++; return rr(s, cam); };

  P.on = (finish = false) => { P.finish = !!finish; P.active = true; return true; };
  P.off = () => { P.active = false; P.finish = false; return true; };
  P.take = () => { const r = P.rows; P.rows = []; return r; };
  P.summary = (rows) => {
    rows = rows || P.take();
    const k = Object.keys(fresh()).filter((x) => x !== "t");
    const out = { n: rows.length };
    for (const key of k) {
      const v = rows.map((r) => r[key]).sort((a, b) => a - b);
      if (!v.length) continue;
      out[key] = { med: +v[v.length >> 1].toFixed(2), p90: +v[Math.floor(v.length * 0.9)].toFixed(2), max: +v[v.length - 1].toFixed(2), sum: +v.reduce((a, b) => a + b, 0).toFixed(1) };
    }
    return out;
  };
  return "pass probe installed";
})();
