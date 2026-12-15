// node contender.mjs start [--port=9339] | on | off | stop
// A SECOND GPU client on the Intel chip, under the rig's control: a separate
// Chrome (own profile, own GPU process) showing gpu_load.html, a full-window
// fragment load redrawn every animation frame (--steps=N sets its weight;
// --url= can point it at the cast test bench instead, as another agent's lane
// runs it). on/off = window.__on (off: rAF keeps running, nothing is drawn),
// so contention switches in a frame for an interleaved A/B. (Page lifecycle
// freezing was tried first: after one freeze/unfreeze the page's rAF never
// came back.) Never touches any other Chrome.
import path from "node:path";
import { launchChrome, browser, page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9339), cmd = process.argv[2];
const URL = arg("url", `http://localhost:8788/games/colosseum/tools/rig/gpu_load.html?steps=${arg("steps", 48)}`);
if (cmd === "start") {
  await launchChrome({ port, profile: path.join(HERE, "profiles", "perf7_load"), maximized: false, size: [1600, 900], pos: [120, 80] });
  await sleep(800);
  const p = await page(port); await p.send("Page.enable"); await p.send("Page.navigate", { url: URL }); await sleep(6000);
  console.log(await p.eval("(() => { const c = document.querySelector('canvas'); let r = null; try { const gl = c.getContext('webgl2', { antialias: false }); const e = gl.getExtension('WEBGL_debug_renderer_info'); r = gl.getParameter(e.UNMASKED_RENDERER_WEBGL); } catch (e) { r = String(e); } return JSON.stringify({ canvas: c && [c.width, c.height], r, vis: document.visibilityState }); })()"));
  p.close();
} else if (cmd === "on" || cmd === "off") {
  const p = await page(port); console.log(cmd, await p.eval(`(window.__on = ${cmd === "on"}, window.__frames)`)); p.close();
} else if (cmd === "stop") {
  try { const b = await browser(port); await b.send("Browser.close"); console.log("closed contender on", port); } catch (e) { console.log("no contender on", port); }
}
process.exit(0);
