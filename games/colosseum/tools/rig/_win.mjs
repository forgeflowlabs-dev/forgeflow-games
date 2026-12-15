// node _win.mjs [--port=N] — set the rig Chrome window to normal 1600x900 (stands lane helper)
import { browser } from "./cdp.mjs";
const port = +(process.argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9334);
const b = await browser(port);
const t = (await b.send("Target.getTargets")).targetInfos.find((x) => x.type === "page" && /colosseum/.test(x.url));
const { windowId } = await b.send("Browser.getWindowForTarget", { targetId: t.targetId });
await b.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
await b.send("Browser.setWindowBounds", { windowId, bounds: { left: 40, top: 40, width: 1600, height: 900 } });
console.log(JSON.stringify(await b.send("Browser.getWindowBounds", { windowId })));
b.close(); process.exit(0);
