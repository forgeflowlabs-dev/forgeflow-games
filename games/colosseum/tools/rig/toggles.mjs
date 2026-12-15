// node toggles.mjs --label=<name> [--scene=title|fight] [--clicks="A|B"] [--scale=0.6875]
// GPU cost attribution by controlled comparison. For each switch the running
// build exposes: measure baseline -> flip it -> measure -> flip it back. Uses the
// GPU timer query already running in the recorder, so the numbers are GPU time
// for the game's own frame, not wall-clock guesses. Nothing persists.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE, stats } from "./cdp.mjs";
import { clickText } from "./click.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const label = arg("label", "toggles"), scene = arg("scene", "title"), scale = +arg("scale", 0.6875);
const p = await page(9333);
if (arg("clicks")) for (const step of String(arg("clicks")).split("|")) { let r; for (let i = 0; i < 25; i++) { r = await clickText(p, step); if (!r.miss) break; await sleep(300); } console.log("click", step, r.miss ? "MISS" : "ok"); await sleep(900); }
if (scene === "fight") {
  await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
  await p.eval("__BOT__.passive = true; __BOT__.start()");
  for (let i = 0; i < 160; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === "fight") break; await sleep(250); }
  for (let i = 0; i < 80; i++) { const d = await p.eval("(() => { const m = __FFG3D__.match; if (!m || !m.player) return 99; const f = m.combat.hostilesTo(m.player.team)[0]; return f ? Math.hypot(f.x - m.player.x, f.z - m.player.z) : 99; })()"); if (d < 2.2) break; await sleep(250); }
  await sleep(1200);
  await p.eval("__BOT__.stop()");
  await p.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await p.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(1500);
}
const pin = (v) => `(()=>{const g=__FFG3D__;g.renderer.setPixelRatio(${v});g.renderer.setSize(innerWidth,innerHeight,false);g.post.resize(innerWidth*${v},innerHeight*${v});return [g.renderer.domElement.width,g.renderer.domElement.height]})()`;
const info = await p.eval(`(()=>{const g=__FFG3D__,c=g.post.composer;return{state:g.match?g.match.state:null,hud:(document.getElementById("hud").innerText||"").replace(/\\s+/g," ").slice(0,60),canvas:[g.renderer.domElement.width,g.renderer.domElement.height],rt:[c.renderTarget1.width,c.renderTarget1.height],rtSamples:c.renderTarget1.samples,composerPR:c._pixelRatio,rendererPR:g.renderer.getPixelRatio(),bloomHalf:[g.post.bloom.renderTargetBright.width,g.post.bloom.renderTargetBright.height],shadowMap:[g.sky.sun.shadow.mapSize.x,g.sky.sun.shadow.mapSize.y],shadowType:g.renderer.shadowMap.type,matIds:[g.colosseum.mat.travertine.id,g.crowd._impostorMat?g.crowd._impostorMat.id:null],skyOrder:g.sky.mesh.renderOrder,draws:g.renderer.info.render.calls,tris:g.renderer.info.render.triangles}})()`);
console.log("STATE", JSON.stringify(info));
console.log("pinned scale", scale, JSON.stringify(await p.eval(pin(scale))));
await sleep(1500);

async function measure(ms = 2600) {
  const t0 = await p.eval("performance.now()");
  await sleep(ms);
  const r = await p.eval(`(()=>{const R=__AUD__,t0=${t0};const g=R.gpu.filter(x=>x[0]>=t0).map(x=>x[1]);const raf=R.raf.filter(t=>t>=t0);const iv=[];for(let i=1;i<raf.length;i++)iv.push(raf[i]-raf[i-1]);const G=__FFG3D__;return{g,iv,draws:G.renderer.info.render.calls,tris:G.renderer.info.render.triangles}})()`);
  const g = stats(r.g) || {}, f = stats(r.iv) || {};
  return { gpu: g.median, gpuP90: g.p90, frame: f.median, n: g.n, draws: r.draws, tris: r.tris };
}
const SKY0 = info.skyOrder;
const T = [
  ["composer pixel-ratio fix (GPU-01)", "__FFG3D__.post.composer.setPixelRatio(1)", `__FFG3D__.post.composer.setPixelRatio(${info.composerPR})`],
  ["post chain off", "__FFG3D__.post.setEnabled(false)", "__FFG3D__.post.setEnabled(true)"],
  ["bloom off", "__FFG3D__.post.bloom.enabled=false", "__FFG3D__.post.bloom.enabled=true"],
  ["composer MSAA 4x -> 0", "(()=>{const c=__FFG3D__.post.composer;for(const t of[c.renderTarget1,c.renderTarget2]){t.samples=0;t.dispose();}})()", "(()=>{const c=__FFG3D__.post.composer;for(const t of[c.renderTarget1,c.renderTarget2]){t.samples=4;t.dispose();}})()"],
  ["shadows off", "__FFG3D__.sky.setShadowQuality('low')", "__FFG3D__.sky.setShadowQuality('high')"],
  ["shadow filter 16-tap -> 1-tap", "(()=>{const g=__FFG3D__;g.renderer.shadowMap.type=0;g.scene.traverse(o=>{const m=o.material;if(m)(Array.isArray(m)?m:[m]).forEach(x=>x.needsUpdate=true)})})()", "(()=>{const g=__FFG3D__;g.renderer.shadowMap.type=2;g.scene.traverse(o=>{const m=o.material;if(m)(Array.isArray(m)?m:[m]).forEach(x=>x.needsUpdate=true)})})()"],
  ["shadow map not redrawn each frame", "__FFG3D__.sky.sun.shadow.autoUpdate=false", "__FFG3D__.sky.sun.shadow.autoUpdate=true"],
  ["crowd hidden", "__FFG3D__.crowd.group.visible=false", "__FFG3D__.crowd.group.visible=true"],
  ["crowd drawn before stone", "__FFG3D__.crowd.group.traverse(o=>o.renderOrder=-10)", "__FFG3D__.crowd.group.traverse(o=>o.renderOrder=0)"],
  ["sky drawn last", "__FFG3D__.sky.mesh.renderOrder=1000", `__FFG3D__.sky.mesh.renderOrder=${SKY0}`],
  ["hidden exterior not drawn", "(()=>{const p=__FFG3D__.colosseum.parts;[p.arches,p.statues,p.pilasters,p.shields,p.masts,p.substructure,p.ground,...(p.columns||[])].forEach(m=>m&&(m.visible=false))})()", "(()=>{const p=__FFG3D__.colosseum.parts;[p.arches,p.statues,p.pilasters,p.shields,p.masts,p.substructure,p.ground,...(p.columns||[])].forEach(m=>m&&(m.visible=true))})()"],
  ["sand: plain material", "(()=>{const g=__FFG3D__,s=g.colosseum.parts.sand;window.__sandMat=s.material;s.material=g.colosseum.mat.sand})()", "__FFG3D__.colosseum.parts.sand.material=window.__sandMat"],
  ["arena structure hidden (everything but sand/crowd/actors)", "__FFG3D__.colosseum.group.visible=false", "__FFG3D__.colosseum.group.visible=true"],
];
const rows = [];
let base = await measure();
console.log(`baseline @${scale}: gpu ${base.gpu} ms  frame ${base.frame} ms  draws ${base.draws} tris ${base.tris}`);
for (const [name, on, off] of T) {
  let err = null;
  try { await p.eval(on); } catch (e) { err = e.message.slice(0, 120); }
  await sleep(1700);
  const m = await measure();
  try { await p.eval(off); } catch (e) { err = (err || "") + " revert:" + e.message.slice(0, 120); }
  await sleep(1700);
  const b2 = await measure(2000);
  const ref = (base.gpu + b2.gpu) / 2;
  rows.push({ name, gpu: m.gpu, baseBefore: base.gpu, baseAfter: b2.gpu, savedMs: +(ref - m.gpu).toFixed(1), savedPct: +(100 * (ref - m.gpu) / ref).toFixed(0), frame: m.frame, tris: m.tris, draws: m.draws, err });
  console.log(`${name.padEnd(58)} gpu ${String(m.gpu).padStart(6)} ms  (base ${base.gpu} / ${b2.gpu})  saved ${String(rows.at(-1).savedMs).padStart(5)} ms ${String(rows.at(-1).savedPct).padStart(3)}%  frame ${m.frame}  tris ${m.tris}${err ? "  ERR " + err : ""}`);
  base = b2;
}
// The cheap fixes together, then how much resolution that buys back.
const COMBO = ["__FFG3D__.post.composer.setPixelRatio(1)", T[3][1], T[5][1], T[8][1], T[9][1], T[10][1]];
for (const js of COMBO) { try { await p.eval(js); } catch (e) { console.log("combo err", e.message.slice(0, 100)); } }
await sleep(2500);
for (const v of [scale, 1.0, 1.25]) {
  await p.eval(pin(v)); await p.eval("__FFG3D__.post.composer.setPixelRatio(1)"); await sleep(1800);
  const m = await measure(2600);
  rows.push({ name: `COMBINED cheap fixes @ scale ${v}`, gpu: m.gpu, frame: m.frame, tris: m.tris, draws: m.draws });
  console.log(`COMBINED (ratio fix + MSAA 0 + 1-tap shadow + crowd first + sky last + exterior hidden) @${v}: gpu ${m.gpu} ms  frame ${m.frame} ms  tris ${m.tris}`);
}
fs.writeFileSync(path.join(HERE, "runs", `${label}_toggles.json`), JSON.stringify({ label, scene, scale, info, rows }, null, 1));
p.close(); process.exit(0);
