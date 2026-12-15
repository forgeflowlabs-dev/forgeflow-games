// node ui_icons.mjs [--port=9334] [out.jpg]  — reloads the game, lays the whole UI icon
// sprite, the laurel meter and the emblem set out on one sheet, and photographs it.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const port = +((process.argv.find((x) => x.startsWith("--port=")) || "").split("=")[1] || 9334);
const out = path.join(HERE, "shots", process.argv.find((x) => x.endsWith(".jpg")) || "ui_icons.jpg");
const p = await page(port);
await p.send("Page.reload", { ignoreCache: true });
for (let i = 0; i < 120; i++) { await sleep(500); try { if (await p.eval("!!document.getElementById('cl-icons') && !!document.querySelector('#menu button')")) break; } catch (e) { /* loading */ } }
await sleep(800);
await p.eval(`(async () => {
  const I = await import("/games/colosseum/runtime/ui/icons.js");
  const T = await import("/games/colosseum/runtime/ui/theme.js");
  const d = document.createElement("div");
  d.className = "cl-root";
  d.style.cssText = "position:fixed;inset:0;z-index:999999;background:#1a110a;padding:20px;display:flex;flex-wrap:wrap;gap:10px;align-content:flex-start;overflow:auto";
  for (const n of I.ICON_NAMES) d.insertAdjacentHTML("beforeend", '<div style="width:100px;text-align:center;color:#c9b891;font:12px serif"><div style="font-size:64px;color:#e2b659">' + I.icon(n) + '</div>' + n + '</div>');
  for (const a of ["murmillo","thraex","retiarius","secutor","hoplomachus","dimachaerus","paegniarius","provocator","crupellarius","eques","scissor","minotaur"])
    d.insertAdjacentHTML("beforeend", '<div style="width:100px;text-align:center;color:#c9b891;font:12px serif"><span class="cl-roundel" style="width:72px;height:72px">' + T.emblem(a) + '</span><br>' + a + '</div>');
  d.insertAdjacentHTML("beforeend", '<div style="width:600px;height:40px;display:flex;color:#f2cd6e"><svg viewBox="0 0 200 24" style="flex:1"><use href="#cli-sprig_r"/></svg><svg viewBox="0 0 200 24" style="flex:1"><use href="#cli-sprig"/></svg></div>');
  document.body.appendChild(d);
  return true;
})()`);
await sleep(400);
const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 85 });
fs.writeFileSync(out, Buffer.from(r.data, "base64"));
await p.eval("document.body.lastElementChild.remove(); true");
console.log(out);
p.close(); process.exit(0);
