// node alt_node.mjs --conf=<file.mjs> [--cycles=6] [--win=1500] [--label=x]
// Like alt.js, but driven from Node so a variant can also switch the contender
// Chrome (contender.mjs) on and off. conf exports VARIANTS = [{ name, page: "js on", pageOff: "js off", contender: true|false }].
// The game page must be loaded with boot.mjs (recorder).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { page, sleep, HERE, stats } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const conf = await import(pathToFileURL(path.resolve(arg("conf"))).href);
const cycles = +arg("cycles", 6), win = +arg("win", 1500);
const p = await page(9333);
let q = null; try { q = await page(+arg("cport", 9339)); } catch (e) { q = null; }
let cState = null;
const contend = async (on) => { if (!q || cState === on) return; await q.eval(`window.__on = ${on}`); cState = on; };
if (conf.SETUP) console.log("setup", JSON.stringify(await p.eval(conf.SETUP)));
const V = conf.VARIANTS, rec = V.map(() => ({ iv: [], wins: [], gpu: [], work: [] }));
for (let c = 0; c < cycles; c++) for (let j = 0; j < V.length; j++) {
  const i = (j + c) % V.length, v = V[i];
  await contend(!!v.contender);
  if (v.page) await p.eval(v.page);
  await sleep(win * 0.3);
  const t0 = await p.eval("performance.now()");
  await sleep(win);
  const r = await p.eval(`(() => { const R = __AUD__, t0 = ${t0}; const raf = R.raf.filter((t) => t > t0), iv = []; for (let k = 1; k < raf.length; k++) iv.push(raf[k] - raf[k - 1]);
    const off = R.raf.length - R.work.length; const w = []; for (let k = 0; k < R.work.length; k++) if (R.raf[k + off] > t0) w.push(R.work[k]);
    return { iv, w, g: R.gpu.filter((x) => x[0] > t0).map((x) => x[1]) }; })()`);
  if (v.pageOff) await p.eval(v.pageOff);
  rec[i].iv.push(...r.iv); rec[i].gpu.push(...r.g); rec[i].work.push(...r.w);
  const s = stats(r.iv); if (s) rec[i].wins.push(s.median);
}
await contend(false);
if (conf.TEARDOWN) await p.eval(conf.TEARDOWN);
const out = V.map((v, i) => { const f = stats(rec[i].iv) || {}; const iv = rec[i].iv;
  return { name: v.name, n: f.n, mean: f.mean, med: f.median, p90: f.p90, p99: f.p99, max: f.max, over50: +(iv.filter((x) => x > 50).length / iv.length).toFixed(3), over100: +(iv.filter((x) => x > 100).length / iv.length).toFixed(3),
    winMed: stats(rec[i].wins)?.median, wins: rec[i].wins.map((x) => Math.round(x)).join(","), gpu: stats(rec[i].gpu)?.median, work: stats(rec[i].work)?.median }; });
for (const o of out) console.log(o.name.padEnd(30), `mean ${o.mean} med ${o.med} p90 ${o.p90} p99 ${o.p99} max ${o.max} >50 ${o.over50} >100 ${o.over100} | windows ${o.wins} | gpu ${o.gpu} work ${o.work}`);
fs.writeFileSync(path.join(HERE, "runs", `${arg("label", "altnode")}_alt.json`), JSON.stringify(out, null, 1));
p.close(); if (q) q.close(); process.exit(0);
