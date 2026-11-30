// node post_cost.mjs --label=<name> [--scale=0.85] [--rounds=3] [--ms=3000] [--port=9333]
// GPU cost of the post chain, measured as a controlled difference: title
// screen, menu hidden, camera parked on a fight-like view of the sand, render
// scale pinned; then alternately post ON and post OFF (plain render), several
// rounds, GPU median from the recorder's timer queries (load the page with
// boot.mjs first). Interleaving cancels most of the drift another program
// using the same GPU adds. Writes runs/<label>_postcost.json.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE, stats } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "postcost"), port = +arg("port", 9333), scale = +arg("scale", 0.85);
const rounds = +arg("rounds", 3), ms = +arg("ms", 3000);
const p = await page(port);
const setup = await p.eval(`(() => { const G = __FFG3D__; if (G.match) G.__test.endMatch(); G.__test.menu('none');
  G.__test.setCamera(Math.PI * 0.82, 0.12, 9);
  G.res.pinned = true; G.res.apply(${scale});
  return { res: G.res.stats(), post: G.post.stats(), canvas: [G.renderer.domElement.width, G.renderer.domElement.height], vis: document.visibilityState }; })()`);
console.log("setup", JSON.stringify(setup));
await sleep(2500);
async function measure() {
  const t0 = await p.eval("performance.now()");
  await sleep(ms);
  const r = await p.eval(`(() => { const R = __AUD__, t0 = ${t0}; const g = R.gpu.filter((x) => x[0] >= t0).map((x) => x[1]);
    const raf = R.raf.filter((t) => t >= t0); const iv = []; for (let i = 1; i < raf.length; i++) iv.push(raf[i] - raf[i - 1]);
    return { g, iv, vis: document.visibilityState, post: __FFG3D__.post.stats().passes, canvas: [__FFG3D__.renderer.domElement.width, __FFG3D__.renderer.domElement.height] }; })()`);
  const g = stats(r.g) || {}, f = stats(r.iv) || {};
  return { gpu: g.median, gpuP90: g.p90, frame: f.median, n: g.n, vis: r.vis, canvas: r.canvas };
}
const rows = [];
for (let i = 0; i < rounds; i++) {
  await p.eval("__FFG3D__.post.setEnabled(true)"); await sleep(1200);
  const on = await measure();
  await p.eval("__FFG3D__.post.setEnabled(false)"); await sleep(1200);
  const off = await measure();
  rows.push({ on, off, diff: on.gpu != null && off.gpu != null ? +(on.gpu - off.gpu).toFixed(2) : null });
  console.log(`round ${i + 1}: post ON gpu ${on.gpu} ms (p90 ${on.gpuP90}, frame ${on.frame}) | OFF gpu ${off.gpu} ms (p90 ${off.gpuP90}, frame ${off.frame}) | chain ${rows.at(-1).diff} ms  canvas ${on.canvas}`);
}
await p.eval("__FFG3D__.post.setEnabled(true); __FFG3D__.res.pinned = false; true");
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const out = { label, scale, setup, rows, onMedian: med(rows.map((r) => r.on.gpu)), offMedian: med(rows.map((r) => r.off.gpu)), chainMedian: med(rows.map((r) => r.diff)) };
fs.writeFileSync(path.join(HERE, "runs", `${label}_postcost.json`), JSON.stringify(out, null, 1));
console.log(`POST CHAIN: median ON ${out.onMedian} ms, OFF ${out.offMedian} ms, chain cost ${out.chainMedian} ms (scale ${scale})`);
p.close(); process.exit(0);
