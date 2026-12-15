// v71 view lane: navigate the rig tab. node v71_nav.mjs --port=9335 [--url=...] [--clear] [--w=1536 --h=798] [--touch]
import { page, sleep } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const p = await page(+arg("port", 9335));
const w = +arg("w", 0), h = +arg("h", 0), touch = process.argv.includes("--touch");
if (w) await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: touch });
else await p.send("Emulation.clearDeviceMetricsOverride");
await p.send("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
if (process.argv.includes("--clear")) { await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/blank.html" }).catch(() => {}); await sleep(300); await p.send("Storage.clearDataForOrigin", { origin: "http://localhost:8788", storageTypes: "local_storage,indexeddb,cache_storage" }); }
await p.send("Page.navigate", { url: arg("url", "http://localhost:8788/games/colosseum/index.html") });
for (let i = 0; i < 200; i++) { await sleep(250); try { if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test)")) break; } catch (e) {} }
await sleep(1500);
console.log("ready", await p.eval("location.href"));
p.close(); process.exit(0);
