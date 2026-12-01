// node showcase_kit.mjs --port=9337 [--kit=lorica,galea,...] [--screen=arms] [--size=1600x900] [--out=file.jpg] [--eval="<js>"]
// Fresh profile, buy + equip the listed kit, open a screen, wait for the
// showcase rebuild and print (and optionally evaluate / photograph). For quick looks.
import fs from "node:fs";
import { page, sleep } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9337), kit = String(arg("kit", "")).split(",").filter(Boolean), screen = arg("screen", "arms");
const [W, H] = String(arg("size", "1600x900")).split("x").map(Number);
const base = arg("url", "http://localhost:8788/games/colosseum/index.html?rscale=1");
const p = await page(port);
await p.send("Page.enable"); await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "warning") errs.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
const ev = async (js) => { try { return await p.eval(js); } catch (e) { return "ERR " + e.message; } };
await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
if (arg("keep", null) === null) {
  await p.send("Storage.clearDataForOrigin", { origin: new URL(base).origin, storageTypes: "all" });
  await p.send("Page.navigate", { url: base });
  for (let i = 0; i < 240; i++) { await sleep(500); if ((await ev("window.__FFG3D__ && __FFG3D__.__test.menuButtons().length > 0 ? 1 : 0")) === 1) break; }
  await sleep(2000);
}
const SLOT = { manica: ["armour", "arm"], ocreae: ["armour", "legs"], galea: ["armour", "helmet"], lorica: ["armour", "torso"], scutum: ["shield", "shield"], parmula: ["shield", "shield"] };
await ev("(__FFG3D__.inventory.gold = 9000)");
for (const id of kit) {
  const [kind, slot] = SLOT[id] || ["weapon", "weapon"];
  await ev(`(() => { const t = __FFG3D__.__test; t.buy(${JSON.stringify(kind)}, ${JSON.stringify(id)}); return t.equipItem(${JSON.stringify(slot)}, ${JSON.stringify(id)}); })()`);
}
if (["arms", "smith", "training"].includes(screen)) await ev(`(() => { const G = __FFG3D__; G.__test.menu("none"); G.armoury.show(${JSON.stringify(screen)}); return 1; })()`);
else await ev(`(() => { const G = __FFG3D__; if (G.armoury.open) G.armoury.hide(); G.__test.menu(${JSON.stringify(screen)}); return 1; })()`);
await sleep(800);
for (let i = 0; i < 200; i++) { const b = await ev("__FFG3D__.showcase.state().building"); if (b !== true) break; await sleep(300); }
await sleep(800);
await ev("(__FFG3D__.showcase._glide = 1)");
await sleep(1500);
const extra = arg("eval", null);
const out = { state: await ev("__FFG3D__.showcase.state()"), eval: extra ? await ev(extra) : undefined, castErrors: await ev("__FFG3D__.cast.errors"), errs };
if (arg("out", null)) { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 82 }); fs.writeFileSync(arg("out"), Buffer.from(r.data, "base64")); }
console.log(JSON.stringify(out, null, 1));
p.close();
process.exit(0);
