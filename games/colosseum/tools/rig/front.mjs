// node front.mjs [--port=N] — if the rig Chrome's window was minimized (the page
// is then hidden and rAF stops, so every timing is void), restore and maximize
// it. Touches only the rig Chrome on its own debugging port.
import { browser } from "./cdp.mjs";
const port = +(process.argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9333);
const b = await browser(port);
const t = await b.send("Target.getTargets");
const pg = t.targetInfos.find((x) => x.type === "page");
const w = await b.send("Browser.getWindowForTarget", { targetId: pg.targetId });
const before = w.bounds.windowState;
if (before !== "maximized") {
  await b.send("Browser.setWindowBounds", { windowId: w.windowId, bounds: { windowState: "normal" } });
  await b.send("Browser.setWindowBounds", { windowId: w.windowId, bounds: { windowState: "maximized" } });
}
const after = (await b.send("Browser.getWindowForTarget", { targetId: pg.targetId })).bounds.windowState;
console.log(JSON.stringify({ before, after }));
process.exit(0);
