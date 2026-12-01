// node showcase_burst.mjs --port=9337 --label=<dir> [--size=1280x720] [--n=6] [--every=600] [--setup="<js>"] [--clip=x,y,w,h]
// A burst of screenshots of whatever the rig Chrome shows (after an optional
// setup expression), for judging a pose over time. shots/<label>/burst_<i>.jpg
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9337), label = arg("label", "burst"), n = +arg("n", 6), every = +arg("every", 600);
const size = arg("size", null), setup = arg("setup", null), clip = arg("clip", null), wait = +arg("wait", 1500);
const out = path.join(HERE, "shots", label); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
if (size) { const [w, h] = size.split("x").map(Number); await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); }
if (setup) console.log("setup:", JSON.stringify(await p.eval(setup).catch((e) => "ERR " + e.message)));
await sleep(wait);
const c = clip ? clip.split(",").map(Number) : null;
for (let i = 0; i < n; i++) {
  const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80, ...(c ? { clip: { x: c[0], y: c[1], width: c[2], height: c[3], scale: 1 } } : {}) });
  fs.writeFileSync(path.join(out, `burst_${i}.jpg`), Buffer.from(r.data, "base64"));
  await sleep(every);
}
if (arg("keep", null) === null) await p.send("Emulation.clearDeviceMetricsOverride");
console.log(out);
p.close();
process.exit(0);
