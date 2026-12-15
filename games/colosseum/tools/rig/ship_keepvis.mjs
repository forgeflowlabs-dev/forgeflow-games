// (ship-screen lane copy: restores to MAXIMIZED, the size the runs were taken at)
// node ship_keepvis.mjs [--port=N] [--seconds=S] — stands lane helper: while a timed
// run is going, restore the rig window (normal, 1600x900) whenever something
// minimizes it. Logs each restore so a run can be discounted around it.
import { browser, sleep } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? +a.slice(k.length + 3) : d; };
const port = arg("port", 9334), secs = arg("seconds", 120);
const b = await browser(port);
const t = (await b.send("Target.getTargets")).targetInfos.find((x) => x.type === "page" && /colosseum/.test(x.url));
const { windowId } = await b.send("Browser.getWindowForTarget", { targetId: t.targetId });
const t0 = Date.now();
while (Date.now() - t0 < secs * 1000) {
  const { bounds } = await b.send("Browser.getWindowBounds", { windowId });
  if (bounds.windowState === "minimized") {
    await b.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
    await b.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "maximized" } });
    console.log(`restored at ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  await sleep(250);
}
b.close(); process.exit(0);
