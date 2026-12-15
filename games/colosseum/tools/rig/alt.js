// In-page rapid interleaved A/B (inject with ev.mjs @alt.js, then
// node ev.mjs "__ALT__.run(cycles, windowMs, variants)").
// The environment on this PC (other agents' Blender / Chrome on the same Intel
// chip, package power shared with a saturated CPU) swings the frame rate by
// 5x within seconds, so variants are rotated every `windowMs` (first 25% of
// each window discarded) for `cycles` rounds, rotation order shifted each
// round. Per variant: every frame interval it owned, and per-window medians.
// variants: [{ name, on: "js", off: "js" }]
(() => {
  const st = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const q = (p) => +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1);
    return { n: s.length, mean: +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(1), med: q(0.5), p90: q(0.9), p99: q(0.99), max: q(1), over50: +(s.filter((x) => x > 50).length / s.length).toFixed(3), over100: +(s.filter((x) => x > 100).length / s.length).toFixed(3) }; };
  const ev = (js) => { if (js) (0, eval)(js); };
  const ALT = window.__ALT__ = {};
  ALT.run = async (cycles, windowMs, variants) => {
    const R = window.__AUD__;
    const rec = variants.map(() => ({ iv: [], wins: [], gpu: [] }));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let c = 0; c < cycles; c++) {
      for (let j = 0; j < variants.length; j++) {
        const i = (j + c) % variants.length, v = variants[i];
        ev(v.on);
        await sleep(windowMs * 0.25);
        const t0 = performance.now();
        await sleep(windowMs * 0.75);
        const raf = R.raf.filter((t) => t > t0), iv = [];
        for (let k = 1; k < raf.length; k++) iv.push(raf[k] - raf[k - 1]);
        rec[i].iv.push(...iv);
        const s = st(iv); if (s) rec[i].wins.push(s.med);
        rec[i].gpu.push(...R.gpu.filter((g) => g[0] > t0).map((g) => g[1]));
        ev(v.off);
      }
    }
    return variants.map((v, i) => ({ name: v.name, frames: st(rec[i].iv), winMedians: st(rec[i].wins), gpu: st(rec[i].gpu) }));
  };
  return "alt installed";
})();
