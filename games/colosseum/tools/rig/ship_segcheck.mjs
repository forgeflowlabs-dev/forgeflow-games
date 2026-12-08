// Ship-screen lane: the Settings segmented rows at 844x390 (phone): each button's text fits its box.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const p = await page(9334);
await p.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 2, mobile: true, screenWidth: 844, screenHeight: 390 });
await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/index.html?ffg_touch=1" });
for (let i = 0; i < 300; i++) { await sleep(250); if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test && document.querySelectorAll('#menu button').length)").catch(() => false)) break; }
await sleep(2000);
await clickText(p, "Settings"); await sleep(900);
await p.eval(`(() => { const lab = [...document.querySelectorAll('#menu .cl-field .lab')].find((e) => /Difficulty/.test(e.textContent)); lab.scrollIntoView({ block: 'center' }); return 1; })()`);
await sleep(300);
const r = await p.eval(`[...document.querySelectorAll('#menu .cl-set .cl-seg > button')].map((b) => ({ t: b.textContent.trim(), w: b.clientWidth, sw: b.scrollWidth, h: b.clientHeight, sh: b.scrollHeight, fs: getComputedStyle(b).fontSize, fits: b.scrollWidth <= b.clientWidth + 1 && b.scrollHeight <= b.clientHeight + 1 }))`);
const s = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 84 });
fs.writeFileSync(path.join(HERE, "shots", "ship_screen", "ui_phone", "07_settings_segs_fixed.jpg"), Buffer.from(s.data, "base64"));
console.log(JSON.stringify(r, null, 0));
await p.send("Emulation.clearDeviceMetricsOverride"); await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
p.close(); process.exit(0);
