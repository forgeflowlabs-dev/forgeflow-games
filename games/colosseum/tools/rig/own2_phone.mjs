// Critic-2 lane: the opening shot and the first fight seconds at a given size, in ONE CDP session (the
// metrics override lives as long as the session). Real clicks from the ludus.
// node own2_phone.mjs --port=9335 --size=844x390 [--touch] --bouts="Wooden Swords|First Sand|The Hunt Begins|Gregatim|The Opening Card" --tag=phone
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9335), [W, H] = arg("size", "844x390").split("x").map(Number), touch = process.argv.includes("--touch"), tag = arg("tag", "phone");
const p = await page(port);
await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: touch });
if (touch) await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await p.send("Page.enable");
await p.send("Page.reload", { ignoreCache: true });
for (let i = 0; i < 160; i++) { await sleep(250); try { if (await p.eval("!!(window.__FFG3D__ && document.querySelectorAll('button').length > 2)")) break; } catch (e) { /* loading */ } }
await sleep(3000);
const outDir = path.join(HERE, "shots", "own2", tag); fs.mkdirSync(outDir, { recursive: true });
const shot = async (n) => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 75 }); fs.writeFileSync(path.join(outDir, n), Buffer.from(r.data, "base64")); };
await shot("00_title.jpg");
const log = [];
for (const bout of arg("bouts", "First Sand").split("|")) {
  const key = bout.replace(/\W+/g, "_");
  log.push([bout, (await clickText(p, "Continue/Return to the Ludus")).label]); await sleep(1800);
  await shot(`${key}_ludus.jpg`);
  log.push([bout, (await clickText(p, "Enter the Arena")).label]); await sleep(900);
  log.push([bout, (await clickText(p, bout)).label]);
  const t0 = Date.now(); let k = 0, st = "";
  while (Date.now() - t0 < 60000) {
    st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'");
    if (k < 12 && (Date.now() - t0) > k * 1500) { await shot(`${key}_o${String(k).padStart(2, "0")}_${st}.jpg`); k++; }
    if (st === "fight" && k >= 12) break;
    await sleep(100);
  }
  await sleep(2500); await shot(`${key}_fight.jpg`);
  log.push([bout, "state " + st, "openingShots " + k]);
  await p.send("Page.reload", { ignoreCache: true });
  for (let i = 0; i < 160; i++) { await sleep(250); try { if (await p.eval("!!(window.__FFG3D__ && document.querySelectorAll('button').length > 2)")) break; } catch (e) { /* loading */ } }
  await sleep(3000);
  log.push([bout, "after reload: " + (await p.eval("[...document.querySelectorAll('button')].filter(b=>b.offsetParent).map(b=>b.innerText.trim().slice(0,20)).join('|')"))]);
}
log.push(["errs", JSON.stringify(await p.eval("window.__OWNERR__ || null"))]);
console.log(JSON.stringify(log, null, 0));
await p.send("Emulation.clearDeviceMetricsOverride"); if (touch) await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
p.close(); process.exit(0);
