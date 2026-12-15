// node mon.mjs --mode=new|old [--bout=c3] [--seconds=70] [--nostart]
// Starts a bout (test hook, menu hidden, scale unpinned) and prints one line per
// second: match state, game time, frame-interval median/max, GPU timer median,
// GPU speed index (gpu_index.js: fixed synthetic load in a separate context),
// render scale, programs/textures/geometries and new program links that second.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const p = await page(9333);
await p.eval(fs.readFileSync(path.join(HERE, "gpu_index.js"), "utf8"));
const mode = arg("mode", "new"), bout = arg("bout", "c3"), secs = +arg("seconds", 70);
if (!arg("nostart")) {
  await p.eval(`(()=>{const G=__FFG3D__;if(G.match)G.__test.endMatch();G.cast.mode=${JSON.stringify(mode)};G.res.pinned=false;G.__test.menu('none');return 1})()`);
  await sleep(1500);
  p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(bout)})`).catch(() => {});
}
const rows = [];
for (let s = 0; s < secs; s++) {
  const r = await p.eval(`(async()=>{const R=__AUD__,G=__FFG3D__;const t0=performance.now();const l0=(R.links||[]).length;await new Promise(r=>setTimeout(r,1000));const raf=R.raf.filter(t=>t>=t0);const iv=[];for(let i=1;i<raf.length;i++)iv.push(raf[i]-raf[i-1]);iv.sort((a,b)=>a-b);const g=R.gpu.filter(x=>x[0]>=t0).map(x=>x[1]).sort((a,b)=>a-b);const m=G.match;const i=G.renderer.info;
    return [m?m.state:'-', m?+m.time.toFixed(1):null, Math.round(iv[iv.length>>1]||0), Math.round(iv[iv.length-1]||0), Math.round(g[g.length>>1]||0), __GI__.once(), +G.res.scale.toFixed(2), i.programs.length, i.memory.textures, i.memory.geometries, (R.links||[]).length-l0, G.grounding.bakes]})()`);
  rows.push(r);
  console.log(String(s).padStart(3), r.join(" "));
}
fs.writeFileSync(path.join(HERE, "runs", `${arg("label", "mon")}_mon.json`), JSON.stringify(rows));
p.close(); process.exit(0);
