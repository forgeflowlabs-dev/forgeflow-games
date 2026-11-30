// node stands_cost.mjs --label=<name> [--port=9334] [--bout=v1]
// GPU cost of the stands and the arena band in a live duel, by controlled
// comparison (same method as toggles.mjs): measure, flip one thing off,
// measure, flip it back, measure. GPU ms are from the recorder's timer
// queries, so load the page with boot.mjs first. Nothing persists.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE, stats } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "stands_cost"), port = +arg("port", 9334), bout = arg("bout", "v1");
const scale = arg("scale", null), reps = +arg("reps", 1);
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`__FFG3D__.__test.menu('none')`);
await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(bout)})`);
await p.eval(`__FFG3D__.__test.menu('none')`);
await p.eval("__BOT__.passive = true; __BOT__.start()");
for (let i = 0; i < 200; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === "fight") break; await sleep(250); }
await sleep(2500);
await p.eval("__BOT__.stop()");
// Freeze the fight where it stands (pause), so every reading sees the same frame.
await p.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await p.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await sleep(1500);
// Optional: pin the render scale (the resolution scaler only ratchets down).
if (scale) {
  const v = +scale;
  console.log("pinned", JSON.stringify(await p.eval(`(()=>{const g=__FFG3D__;g.renderer.setPixelRatio(${v});g.renderer.setSize(innerWidth,innerHeight,false);g.post.resize(innerWidth*${v},innerHeight*${v});return [g.renderer.domElement.width,g.renderer.domElement.height]})()`)));
  await sleep(1500);
}

async function measure(ms = 3000) {
  const t0 = await p.eval("performance.now()");
  await sleep(ms);
  const r = await p.eval(`(()=>{const R=__AUD__,t0=${t0};const g=R.gpu.filter(x=>x[0]>=t0).map(x=>x[1]);const raf=R.raf.filter(t=>t>=t0);const iv=[];for(let i=1;i<raf.length;i++)iv.push(raf[i]-raf[i-1]);const G=__FFG3D__;return{g,iv,draws:G.renderer.info.render.calls,tris:G.renderer.info.render.triangles,res:G.res.stats().cur,state:G.match&&G.match.state}})()`);
  const g = stats(r.g) || {}, f = stats(r.iv) || {};
  return { gpu: g.median, gpuP90: g.p90, frame: f.median, n: g.n, draws: r.draws, tris: r.tris, res: r.res, state: r.state };
}
const C = "__FFG3D__.colosseum";
const T = [
  ["crowd hidden", "__FFG3D__.crowd.group.visible=false", "__FFG3D__.crowd.group.visible=true"],
  ["dressing hidden (banners, awning, boxes, braziers)", `${C}.dressing.group.visible=false`, `${C}.dressing.group.visible=true`],
  ["podium wall hidden", `${C}.parts.podium.visible=false`, `${C}.parts.podium.visible=true`],
  ["cavea (seating stone) hidden", `${C}.parts.cavea.visible=false`, `${C}.parts.cavea.visible=true`],
  ["gates hidden", "__FFG3D__.gates.group.visible=false", "__FFG3D__.gates.group.visible=true"],
  ["arena structure hidden (whole colosseum group)", `${C}.group.visible=false`, `${C}.group.visible=true`],
];
const rows = [];
let base = await measure();
const info = await p.eval(`(()=>{const s=__FFG3D__.stats();return {budget:s.budget,gpu:s.gpu,res:s.res,draws:s.drawCalls,tris:s.triangles,crowd:s.crowd}})()`);
console.log("INFO", JSON.stringify(info));
console.log(`baseline: gpu ${base.gpu} ms (p90 ${base.gpuP90})  frame ${base.frame} ms  draws ${base.draws}  tris ${base.tris}  res ${base.res}  state ${base.state}`);
for (let rep = 0; rep < reps; rep++) for (const [name, on, off] of T) {
  await p.eval(on); await sleep(1500);
  const m = await measure();
  await p.eval(off); await sleep(1500);
  const b2 = await measure(2500);
  const ref = (base.gpu + b2.gpu) / 2;
  const row = { name, gpu: m.gpu, baseBefore: base.gpu, baseAfter: b2.gpu, savedMs: +(ref - m.gpu).toFixed(2), savedPct: +(100 * (ref - m.gpu) / ref).toFixed(0), draws: m.draws, tris: m.tris };
  rows.push(row);
  console.log(`${name.padEnd(52)} gpu ${String(m.gpu).padStart(6)}  (base ${base.gpu} / ${b2.gpu})  cost ${String(row.savedMs).padStart(5)} ms ${String(row.savedPct).padStart(3)}%  draws ${m.draws} tris ${m.tris}`);
  base = b2;
}
fs.writeFileSync(path.join(HERE, "runs", `${label}_cost.json`), JSON.stringify({ label, bout, info, base, rows }, null, 1));
p.close();
process.exit(0);
