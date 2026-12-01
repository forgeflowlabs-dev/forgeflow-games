// In-page GPU cost by synchronous, fully drained renders (inject with ev.mjs @sync_cost.js).
// window.__SC__.run(n, variants) renders the CURRENT scene n times per variant,
// variants interleaved A,B,C,A,B,C..., each render bracketed by a 1-pixel
// readPixels (which cannot return before the GPU has executed everything ahead
// of it). The sim is not stepped: call with the bout paused for a still scene.
// Returns per variant the median ms of: ground pass (grounding.update), the
// post chain (shadow map + scene + post passes) and the whole frame.
// variants: [{ name, on: "js", off: "js" }] — on/off are evaluated around each sample.
(() => {
  const G = window.__FFG3D__;
  const gl = G.renderer.getContext();
  const px = new Uint8Array(4);
  const sync = () => {
    const rfb = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rfb);
  };
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return +s[s.length >> 1].toFixed(2); };
  const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };
  const SC = window.__SC__ = {};
  SC.frame = () => {
    sync();
    const t0 = performance.now();
    G.renderer.info.reset();
    G.colosseum.updateVisibility(G.camera);
    G.grounding.update(1 / 50);
    sync();
    const t1 = performance.now();
    G.post.render();
    sync();
    const t2 = performance.now();
    return [t1 - t0, t2 - t1, t2 - t0];
  };
  SC.run = (n, variants, reps = 3) => {
    const res = variants.map(() => ({ g: [], p: [], f: [] }));
    for (let r = 0; r < n; r++) {
      variants.forEach((v, i) => {
        if (v.on) (0, eval)(v.on);
        SC.frame();                       // warm: the switch's own first frame (uploads, links) is not a sample
        for (let k = 0; k < reps; k++) { const [g, p, f] = SC.frame(); res[i].g.push(g); res[i].p.push(p); res[i].f.push(f); }
        if (v.off) (0, eval)(v.off);
      });
    }
    return variants.map((v, i) => ({ name: v.name, n: res[i].f.length, ground: med(res[i].g), post: med(res[i].p), frame: med(res[i].f), frameP10: q(res[i].f, 0.1), frameP90: q(res[i].f, 0.9) }));
  };
  return "sync cost installed";
})();
