// node showcase_pose.mjs --port=9337 --label=<dir> --clips=ss_idle_relaxed:0,0.3,0.6;ss_guard_idle:0,1 [--size=1280x720] [--tab=arms] [--reload]
// Holds the showcase man on single frames of candidate stance clips (via
// __FFG3D__.showcase.setIdle) and photographs each: shots/<dir>/<clip>@<t>.jpg.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const port = +arg("port", 9337), label = arg("label", "pose"), tab = arg("tab", "arms");
const [w, h] = String(arg("size", "1280x720")).split("x").map(Number);
const clip = arg("clip", null);
const out = path.join(HERE, "shots", label); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
const ev = async (js) => { try { return await p.eval(js); } catch (e) { return "ERR " + e.message; } };
await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
if (arg("reload")) {
  await p.send("Page.reload", { ignoreCache: true });
  for (let i = 0; i < 240; i++) { await sleep(500); if ((await ev("window.__FFG3D__ && __FFG3D__.__test.menuButtons().length > 0 ? 1 : 0")) === 1) break; }
  await sleep(2000);
}
await ev(`(() => { const G = __FFG3D__; G.__test.menu("none"); ${tab === "hub" ? 'G.__test.menu("hub")' : `G.armoury.show(${JSON.stringify(tab)})`}; return 1; })()`);
for (const part of String(arg("clips", "ss_idle_relaxed:0")).split(";")) {
  const [name, ts] = part.split(":");
  const times = (ts || "0").split(",").map(Number);
  await ev(`__FFG3D__.showcase.setIdle({ name: ${JSON.stringify(name)}, from: ${times[0]}, to: ${times[0] + 1e-4} })`);
  for (let i = 0; i < 60; i++) { await sleep(300); const s = await ev(`(() => { const a = __FFG3D__.actors.player; return a && a.idleClip && a.idleClip.name === ${JSON.stringify(name)} ? 1 : 0; })()`); if (s === 1) break; }
  for (const t of times) {
    await ev(`(() => { const a = __FFG3D__.actors.player; a.idleClip.from = ${t}; a.idleClip.to = ${t + 1e-4}; return 1; })()`);
    await sleep(1800);
    const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80, ...(clip ? { clip: (() => { const c = clip.split(",").map(Number); return { x: c[0], y: c[1], width: c[2], height: c[3], scale: 1 }; })() } : {}) });
    fs.writeFileSync(path.join(out, `${name}@${t.toFixed(2)}.jpg`), Buffer.from(r.data, "base64"));
  }
}
await ev("__FFG3D__.showcase.setIdle(null)");
await p.send("Emulation.clearDeviceMetricsOverride");
console.log(out);
p.close();
process.exit(0);
