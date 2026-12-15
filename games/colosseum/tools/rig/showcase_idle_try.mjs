// node showcase_idle_try.mjs --port=9337 --name=<clip|default> [--from=0 --to=1.3 --rate=0.5] --out=<shots-relative.jpg> [--clip=x,y,w,h]
// Puts the showcase man in a candidate held stance (showcase.setIdle), waits
// for the rebuild and the glide, photographs him.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9337), name = arg("name", "default");
const cfg = name === "default" ? null : { name, from: +arg("from", 0), to: +arg("to", 0), rate: +arg("rate", 1) };
const out = path.join(HERE, "shots", arg("out", "idle_try.jpg")); fs.mkdirSync(path.dirname(out), { recursive: true });
const p = await page(port);
// (a DevTools viewport override ends with the session that set it: set it here)
const [vw, vh] = String(arg("size", "1280x720")).split("x").map(Number);
await p.send("Emulation.setDeviceMetricsOverride", { width: vw, height: vh, deviceScaleFactor: 1, mobile: false });
await p.eval(`__FFG3D__.showcase.setIdle(${JSON.stringify(cfg)})`);
await sleep(500);
for (let i = 0; i < 300; i++) {
  await sleep(400);
  const s = await p.eval(`(() => { const s = __FFG3D__.showcase; if (s._glide < 1 && s._shotKey) s._glide = 1; const a = s.actor; return [s.state().building, a && a.idleClip ? a.idleClip.name : null]; })()`);
  if (s[0] === false && (cfg ? s[1] === cfg.name : true)) break;
}
const f0 = await p.eval("__FFG3D__.stats().frames");
for (let i = 0; i < 200; i++) { await sleep(250); if ((await p.eval("__FFG3D__.stats().frames")) - f0 >= 10) break; }
const c = arg("clip", null);
const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80, ...(c ? { clip: (() => { const v = c.split(",").map(Number); return { x: v[0], y: v[1], width: v[2], height: v[3], scale: 1 }; })() } : {}) });
fs.writeFileSync(out, Buffer.from(r.data, "base64"));
console.log(out);
p.close();
process.exit(0);
