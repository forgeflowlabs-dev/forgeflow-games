// tools/cast/author_look.mjs — bigger single looks at an authored clip in the cast bench (768x480 jpg).
//   node tools/cast/author_look.mjs <clip> <body> <t1,t2,..> <cam1,cam2,..> [--weapon=gladius|hasta|trident] [--shield=scutum|parmula|none] [--port=9777] [--out=name]
// One image per (t, cam) -> tools/cast/qc/look_<out|clip>_<body>_<cam>_<t>.jpg. Uses author_qc.mjs's page helper.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { page, sleep } from "../rig/cdp.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (k, d = null) => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
const [clip, body, ts, cams] = argv.filter((x) => !x.startsWith("--"));
const port = +flag("port", 9777);
const src = fs.readFileSync(path.join(HERE, "author_qc.mjs"), "utf8");
const HELPER = src.slice(src.indexOf("const HELPER = String.raw`") + 26, src.indexOf("true`;") + 4);
const p = await page(port);
try {
  {   // always a fresh page: the bench caches every GLB and the manifest it has loaded

    await p.send("Page.enable"); await p.send("Runtime.enable");
    await p.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/tools/cast/viewer.html?clean=1&pause=1&t=" + Date.now() });
    for (let i = 0; i < 160; i++) { await sleep(250); try { if (await p.eval("window.__CAST__ ? window.__CAST__.ready.then(() => true) : false")) break; } catch (e) { /* loading */ } }
    await p.eval(HELPER);
  }
  const weapon = flag("weapon", "gladius"), shield = flag("shield", "scutum");
  await p.eval(`__CAST__.load(${JSON.stringify(body)}, ${JSON.stringify({ weapon: "gladius", shield })})`);
  await p.eval(`__AQ.weapon(${JSON.stringify(weapon)})`);
  const guard = flag("guard", "ss_guard_idle");
  await p.eval(`(() => { const f = __CAST__.S.body.parent; f.position.set(0, 0, 0); f.rotation.set(0, 0, 0); f.updateMatrixWorld(true); return true; })()`);
  const lift = await p.eval(`__CAST__.fitGround(${JSON.stringify(guard)})`);
  await p.eval(`__CAST__.setLift(${lift}); __CAST__.rootMotion(true); __CAST__.play(${JSON.stringify(clip)}, { fade: 0, loop: false }).then(() => __CAST__.pause(true))`);
  for (const t of ts.split(",")) for (const cam of cams.split(",")) {
    await p.eval(`__CAST__.setTime(${+t}); __CAST__.cam(${JSON.stringify(cam)}); __CAST__.render()`);
    await sleep(120);
    await p.eval(`__CAST__.setTime(${+t}); __CAST__.cam(${JSON.stringify(cam)}); __CAST__.render()`);
    const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 84, clip: { x: 0, y: 0, width: 1280, height: 800, scale: 0.6 } });
    const f = path.join(HERE, "qc", `look_${flag("out", clip)}_${body}_${cam}_${t}.jpg`);
    fs.writeFileSync(f, Buffer.from(r.data, "base64"));
    console.log(f);
  }
} finally { p.close(); }
