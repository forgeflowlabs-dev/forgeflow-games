// node showcase_title.mjs --port=9337 --label=<dir> [--size=1920x1080] [--n=3] [--every=8000]
// Reloads the game (profile kept), photographs the title mood shot n times as
// the lens drifts, then a close look at the title tiger (arena orbit on the
// credits screen, camera aimed by __test.setCamera). shots/<dir>/...
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9337), label = arg("label", "title"), n = +arg("n", 3), every = +arg("every", 8000);
const [w, h] = String(arg("size", "1920x1080")).split("x").map(Number);
const out = path.join(HERE, "shots", label); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
const ev = async (js) => { try { return await p.eval(js); } catch (e) { return "ERR " + e.message; } };
await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/index.html?rscale=1" });
for (let i = 0; i < 400; i++) { await sleep(500); if ((await ev("window.__FFG3D__ && __FFG3D__.showcase && __FFG3D__.showcase.actor && !__FFG3D__.showcase.state().building && __FFG3D__.__test.menuButtons().length ? 1 : 0")) === 1) break; }
const shot = async (name) => {
  const f0 = await ev("__FFG3D__.stats().frames");
  for (let i = 0; i < 200; i++) { await sleep(250); if ((await ev("__FFG3D__.stats().frames")) - f0 >= 6) break; }
  const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80 });
  fs.writeFileSync(path.join(out, name), Buffer.from(r.data, "base64"));
};
await ev("(() => { const s = __FFG3D__.showcase; s._glide = 1; return 1; })()");
for (let i = 0; i < n; i++) { await shot(`title_${i}.jpg`); await sleep(every); }
// the tiger, close, under the arena orbit (credits screen)
const tiger = await ev(`(() => { const G = __FFG3D__; G.__test.menu("credits"); const b = G.actors.beast; return b ? { pos: [b.root.position.x, b.root.position.z], visible: b.root.visible, clip: b.currentName } : null; })()`);
if (tiger) {
  const [tx, tz] = tiger.pos;
  await ev(`(() => { __FFG3D__.__test.menu("none"); return 1; })()`);
  for (const [i, [dx, dz]] of [[3.5, 3.0], [-3.5, 2.5], [0.5, -4.5]].entries()) {
    await ev(`__FFG3D__.showcase.debugCamera([${tx + dx}, 1.5, ${tz + dz}], [${tx}, 0.35, ${tz}], 40)`);
    await shot(`tiger_${i}.jpg`);
  }
  await ev("__FFG3D__.showcase.debugCamera(null)");
}
await ev(`(() => { __FFG3D__.__test.menu("title"); return 1; })()`);
console.log(JSON.stringify({ tiger }));
await p.send("Emulation.clearDeviceMetricsOverride");
p.close();
process.exit(0);
