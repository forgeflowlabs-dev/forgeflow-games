// Finish-3 lane: phone checks in ONE CDP session (metrics override lives with the session).
// node fin3_phone.mjs --port=9334 --size=844x390 [--touch] --dir=shots/finish3/phone --bouts=t2,g3,j1
import fs from "node:fs"; import path from "node:path"; import { page, sleep } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const [W, H] = arg("size", "844x390").split("x").map(Number), touch = process.argv.includes("--touch");
const p = await page(+arg("port", 9334)); const dir = arg("dir", "shots/finish3/phone"); fs.mkdirSync(dir, { recursive: true });
await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: touch });
if (touch) await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await p.send("Page.enable"); await p.send("Page.reload", { ignoreCache: true });
const ready = async () => { for (let i = 0; i < 160; i++) { await sleep(250); try { if (await p.eval("!!(window.__FFG3D__ && document.querySelectorAll('button').length > 2)")) return; } catch (e) { /* loading */ } } };
await ready(); await sleep(2500);
await p.eval("window.__OWNERR__ = []; window.addEventListener('error', (e) => window.__OWNERR__.push(String(e.message))); 1");
const shot = async (n) => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 75 }); fs.writeFileSync(path.join(dir, n), Buffer.from(r.data, "base64")); };
const log = [];
await p.eval("__FFG3D__.__test.menu('hub')"); await sleep(1500);
await shot("ludus.jpg");
log.push({ ludus: await p.eval(`(() => { const out = {}; const sc = [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)); out.scrollers = sc.map((e) => [e.className, e.scrollHeight, e.clientHeight]); out.btns = [...document.querySelectorAll('.cl-dest > .cl-btn')].map((b) => { const r = b.getBoundingClientRect(); return [b.innerText.trim().slice(0, 18), Math.round(r.top), Math.round(r.bottom)]; }); out.vh = innerHeight; return out; })()`) });
for (const id of arg("bouts", "t2,g3,j1").split(",")) {
  await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('${id}'), 1)`);
  let st = "", k = 0; const t0 = Date.now();
  while (Date.now() - t0 < 40000) { st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'"); if (st === "fight") break; await sleep(150); }
  // the BEGIN banner is up for the first second of the fight
  for (; k < 3; k++) { await shot(`${id}_begin${k}.jpg`); await sleep(350); }
  await sleep(2500); await shot(`${id}_fight.jpg`);
  const ov = await p.eval(`(() => { const R = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; };
    return { foe: R('#hd-foe'), banner: R('#hd-bannermain'), foesleft: R('#hd-foesleft'), medal: getComputedStyle(document.getElementById('hd-mymedal')).getPropertyValue('--bust').slice(0, 60) }; })()`);
  log.push({ id, st, ov });
}
log.push({ errs: await p.eval("window.__OWNERR__") });
fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify(log, null, 1)); console.log(JSON.stringify(log));
await p.send("Emulation.clearDeviceMetricsOverride"); if (touch) await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
p.close(); process.exit(0);
