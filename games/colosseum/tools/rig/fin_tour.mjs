// Finish lane: a screen tour in ONE DevTools session (an emulated size holds only while its session lives).
// node fin_tour.mjs --port=9334 --size=844x390 [--touch] --out=shots/finish/tour/phone
// Fresh save -> title -> Begin -> ludus (name field) -> Suggest -> card -> t2 intro + fight HUD -> t1 result (by the bot).
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), [w, h] = arg("size", "844x390").split("x").map(Number), touch = process.argv.includes("--touch");
const out = path.join(HERE, arg("out", "shots/finish/tour/phone")); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
await p.send("Page.enable"); await p.send("Runtime.enable");
const errs = []; p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 200)));
await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: touch });
await p.send("Emulation.setTouchEmulationEnabled", { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/index.html" });
await sleep(9000);
await p.eval("localStorage.removeItem('colosseum_save_v1'); location.reload(); 1"); await sleep(10000);
const shot = async (n) => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80 }); fs.writeFileSync(path.join(out, n), Buffer.from(r.data, "base64")); };
const click = async (t) => { const r = await clickText(p, t); await sleep(900); return r; };
await shot("01_title.jpg");
await click("Begin"); await shot("02_hub_unnamed.jpg");
await click("Suggest"); await shot("03_hub_named.jpg");
const name = await p.eval("__FFG3D__.inventory.name");
await click("Enter the Arena"); await shot("04_card.jpg");
await p.eval("(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('t2'), 1)");
for (let i = 0; i < 100; i++) { if ((await p.eval("__FFG3D__.match ? __FFG3D__.match.state : ''")) === "entry") break; await sleep(100); }
await sleep(1500); await shot("05_intro_card.jpg");
for (let i = 0; i < 150; i++) { if ((await p.eval("__FFG3D__.match ? __FFG3D__.match.state : ''")) === "fight") break; await sleep(100); }
await p.eval("__FFG3D__.__test.menu('none')"); await sleep(1600); await shot("06_fight_hud.jpg");
await sleep(2500); await shot("07_fight_hud_b.jpg");
console.log(JSON.stringify({ out: path.relative(HERE, out), name, viewport: await p.eval("[innerWidth, innerHeight, document.documentElement.className]"), errs }));
await p.send("Emulation.clearDeviceMetricsOverride"); await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
p.close(); process.exit(0);
