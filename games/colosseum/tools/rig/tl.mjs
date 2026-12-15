// node tl.mjs [--n=15] — per-second median frame interval timeline of the game page (+ GPU timer median)
import { page } from "./cdp.mjs";
const n = +(process.argv.find((x) => x.startsWith("--n="))?.split("=")[1] || 15);
const p = await page(9333);
console.log(await p.eval(`(async()=>{const R=__AUD__;const out=[];for(let k=0;k<${n};k++){const t0=performance.now();await new Promise(r=>setTimeout(r,1000));const raf=R.raf.filter(t=>t>=t0);const iv=[];for(let i=1;i<raf.length;i++)iv.push(raf[i]-raf[i-1]);iv.sort((a,b)=>a-b);const g=R.gpu.filter(x=>x[0]>=t0).map(x=>x[1]).sort((a,b)=>a-b);out.push(Math.round(iv[iv.length>>1]||0)+'/'+Math.round(g[g.length>>1]||0))}return out.join(' ')})()`));
p.close(); process.exit(0);
