// node launch.mjs <profileName> [--port N] [--size WxH] [--flag=...]
// Starts the separate audit Chrome and prints what GPU/display it really got.
import path from "node:path";
import { launchChrome, browser, HERE, sleep } from "./cdp.mjs";

const a = process.argv.slice(2);
const name = a[0] || "cold";
const port = +(a.find((x) => x.startsWith("--port="))?.split("=")[1] || 9333);
const sizeArg = a.find((x) => x.startsWith("--size="));
const size = sizeArg ? sizeArg.split("=")[1].split("x").map(Number) : null;
const extra = a.filter((x) => x.startsWith("--") && !x.startsWith("--port=") && !x.startsWith("--size="));

const info = await launchChrome({
  port, profile: path.join(HERE, "profiles", name), extra,
  maximized: !size, size, pos: size ? [40, 40] : null,
});
await sleep(600);
const b = await browser(port);
const sys = await b.send("SystemInfo.getInfo");
const g = sys.gpu;
console.log(JSON.stringify({
  pid: info.pid, chrome: info.version.Browser, port,
  devices: g.devices.map((d) => ({ vendor: d.vendorString, device: d.deviceString, driver: d.driverVersion })),
  activeHint: g.auxAttributes && { glRenderer: g.auxAttributes.glRenderer, glVendor: g.auxAttributes.glVendor, softwareRendering: g.auxAttributes.softwareRendering, passthroughCmdDecoder: g.auxAttributes.passthroughCmdDecoder },
  featureStatus: g.featureStatus,
  model: sys.modelName, cmd: sys.commandLine,
}, null, 1));
b.close();
