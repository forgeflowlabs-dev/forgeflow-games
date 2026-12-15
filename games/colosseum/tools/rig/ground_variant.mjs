// node ground_variant.mjs [--rounds=3] [--ms=3000] [--port=9333]
// Interleaved GPU cost of the ground-shadow TARGET's own settings, on the
// title scene with the camera parked as in ground_cost.mjs (run that first or
// any boot.mjs load): 1024 x4 MSAA (shipped) / 1024 no MSAA / 512 no MSAA /
// target not drawn at all (lower bound). Prints medians and paired deltas.
import { page, sleep, stats } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const rounds = +arg("rounds", 3), ms = +arg("ms", 3000), port = +arg("port", 9333);
const p = await page(port);
await p.eval(`(() => { const G = __FFG3D__; G.__test.menu('none'); G.__test.setCamera(Math.PI * 0.82, 0.12, 9); G.res.pinned = true; G.res.apply(0.85);
  const gs = G.grounding.ground, R = gs.rt.constructor, upd = G.grounding.update.bind(G.grounding);
  const make = (size, samples) => { gs.rt.dispose(); gs.rt = new R(size, size, { depthBuffer: false, stencilBuffer: false, generateMipmaps: false, samples });
    gs.size = size; gs.cleared = false; gs.uniforms.uGround.value = gs.rt.texture; G.grounding.update = upd; };
  window.__GV__ = { set(v) { if (v === "off") { G.grounding.update = () => G.grounding.sandDamage.flush(); gs._clear(); return v; }
    const [s, m] = v.split("x").map(Number); make(s, m); return v; } };
  return true; })()`);
async function measure() {
  const t0 = await p.eval("performance.now()"); await sleep(ms);
  const r = await p.eval(`__AUD__.gpu.filter((x) => x[0] >= ${t0}).map((x) => x[1])`);
  return (stats(r) || {}).median;
}
const V = ["1024x4", "1024x0", "512x0", "off"], rows = [];
for (let i = 0; i < rounds; i++) for (const v of (i % 2 ? [...V].reverse() : V)) {
  await p.eval(`__GV__.set(${JSON.stringify(v)})`); await sleep(1500);
  const g = await measure(); rows.push({ i, v, g }); console.log(`round ${i + 1} ${v.padEnd(7)} gpu ${g} ms`);
}
await p.eval(`__GV__.set("1024x4"); __FFG3D__.res.pinned = false; true`);
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s[s.length >> 1]; };
console.log("medians", JSON.stringify(Object.fromEntries(V.map((v) => [v, med(rows.filter((r) => r.v === v).map((r) => r.g))]))));
p.close(); process.exit(0);
