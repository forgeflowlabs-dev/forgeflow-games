// node winwatch.mjs [--seconds=20] [--port=N] — restore the rig window, then log
// every change of its window state and of document.hidden. A minimized window
// hides the page and stops rAF, which voids any timing taken meanwhile.
import { browser, page, sleep } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), seconds = +arg("seconds", 20);
const b = await browser(port);
const t = await b.send("Target.getTargets");
const id = t.targetInfos.find((x) => x.type === "page").targetId;
const w0 = await b.send("Browser.getWindowForTarget", { targetId: id });
if (w0.bounds.windowState !== "maximized") {
  await b.send("Browser.setWindowBounds", { windowId: w0.windowId, bounds: { windowState: "normal" } });
  await b.send("Browser.setWindowBounds", { windowId: w0.windowId, bounds: { windowState: "maximized" } });
}
const p = await page(port);
let last = null; const t0 = Date.now(); let changes = 0;
while (Date.now() - t0 < seconds * 1000) {
  const w = await b.send("Browser.getWindowForTarget", { targetId: id });
  const hidden = await p.eval("document.hidden");
  const s = `${w.bounds.windowState} hidden=${hidden}`;
  if (s !== last) { console.log(((Date.now() - t0) / 1000).toFixed(1), s); if (last !== null) changes++; last = s; }
  await sleep(250);
}
console.log(JSON.stringify({ seconds, changes }));
process.exit(0);
