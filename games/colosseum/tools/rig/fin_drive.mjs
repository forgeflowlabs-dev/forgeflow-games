// Finish lane copy of the critic own_drive.mjs: port default 9334, and `nav <url> WxH mobile` turns on
// touch emulation BEFORE the page loads (a real phone has touch at load; own_drive set it after).
// node fin_drive.mjs --port=9334 <cmd> [args]
//  nav <url> [WxH]         set viewport, load, watch boot 12 s for exceptions, install error trap
//  click "<text>"          real mouse click on a visible button by text prefix
//  key <Code> [holdMs]     real key via CDP Input (keyDown, hold, keyUp)
//  eval "<js>"             evaluate, print JSON
//  shot <file.jpg>         one screenshot
//  burst <dir> <n> [everyNth] [prefix]  consecutive frames from Page.startScreencast
//  errs                    print the in-page error trap
//  size WxH [mobile]       set viewport
import fs from "node:fs"; import path from "node:path";
import { page, sleep } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const argv = process.argv.slice(2);
const port = +(argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9334);
const a = argv.filter((x) => !x.startsWith("--port="));
const cmd = a[0];
const p = await page(port);
const TRAP = `(() => { if (window.__OWNERR__) return 1; window.__OWNERR__ = [];
  addEventListener('error', (e) => __OWNERR__.push({ t: Date.now(), exc: String(e.message) + ' @' + (e.filename||'') + ':' + e.lineno }));
  addEventListener('unhandledrejection', (e) => __OWNERR__.push({ t: Date.now(), rej: String(e.reason && (e.reason.stack || e.reason)) }));
  const ce = console.error.bind(console); console.error = (...r) => { __OWNERR__.push({ t: Date.now(), console: r.map(String).join(' ').slice(0, 400) }); ce(...r); };
  const cw = console.warn.bind(console); console.warn = (...r) => { __OWNERR__.push({ t: Date.now(), warn: r.map(String).join(' ').slice(0, 300) }); cw(...r); };
  return 1; })()`;
async function setSize(s, mobile) {
  const [w, h] = s.split("x").map(Number);
  await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
}
if (cmd === "nav") {
  if (a[2]) await setSize(a[2], a[3] === "mobile");
  await p.send("Emulation.setTouchEmulationEnabled", { enabled: a[3] === "mobile", maxTouchPoints: a[3] === "mobile" ? 5 : 1 });
  const errs = [];
  await p.send("Runtime.enable"); await p.send("Page.enable");
  p.on("Runtime.exceptionThrown", (e) => errs.push({ exc: e.exceptionDetails && (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text) }));
  p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "warning") errs.push({ [e.type]: (e.args || []).map((x) => x.value || x.description).join(" ").slice(0, 300) }); });
  await p.send("Page.addScriptToEvaluateOnNewDocument", { source: TRAP });
  await p.send("Page.navigate", { url: a[1] });
  const t0 = Date.now(); let ready = false;
  for (let i = 0; i < 120; i++) { await sleep(250); try { ready = await p.eval("!!(window.__FFG3D__ && document.querySelectorAll('button').length > 0)"); } catch (e) { ready = false; } if (ready) break; }
  const bootMs = Date.now() - t0;
  await sleep(4000);
  await p.eval(TRAP);
  console.log(JSON.stringify({ bootMs, ready, errs }, null, 1));
} else if (cmd === "size") { await setSize(a[1], a[2] === "mobile"); console.log("ok"); }
else if (cmd === "click") { const r = await clickText(p, a[1]); await sleep(+(a[2] || 800)); console.log(JSON.stringify(r)); }
else if (cmd === "key") {
  const code = a[1], hold = +(a[2] || 60);
  const key = code.startsWith("Key") ? code.slice(3).toLowerCase() : code === "Space" ? " " : code;
  const vk = code.startsWith("Key") ? code.charCodeAt(3) : code === "Space" ? 32 : code === "Escape" ? 27 : code === "Enter" ? 13 : 0;
  await p.send("Input.dispatchKeyEvent", { type: "keyDown", code, key, windowsVirtualKeyCode: vk });
  await sleep(hold);
  await p.send("Input.dispatchKeyEvent", { type: "keyUp", code, key, windowsVirtualKeyCode: vk });
  console.log("ok");
} else if (cmd === "eval") { console.log(JSON.stringify(await p.eval(a[1]), null, 1)); }
else if (cmd === "shot") {
  const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80 });
  fs.mkdirSync(path.dirname(a[1]), { recursive: true }); fs.writeFileSync(a[1], Buffer.from(r.data, "base64")); console.log(a[1]);
} else if (cmd === "burst") {
  const dir = a[1], n = +(a[2] || 30), nth = +(a[3] || 1), pre = a[4] || "f";
  fs.mkdirSync(dir, { recursive: true });
  let k = 0; const meta = [];
  await p.send("Page.enable");
  const done = new Promise((res) => {
    p.on("Page.screencastFrame", async (e) => {
      if (k < n) {
        const name = `${pre}_${String(k).padStart(3, "0")}.jpg`;
        fs.writeFileSync(path.join(dir, name), Buffer.from(e.data, "base64"));
        meta.push({ k, ts: e.metadata.timestamp, name });
        k++;
      }
      p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
      if (k >= n) res();
    });
  });
  await p.send("Page.startScreencast", { format: "jpeg", quality: 70, everyNthFrame: nth });
  await Promise.race([done, sleep(60000)]);
  await p.send("Page.stopScreencast");
  fs.writeFileSync(path.join(dir, `${pre}_meta.json`), JSON.stringify(meta));
  console.log(JSON.stringify({ frames: k, span_s: meta.length ? +(meta[meta.length - 1].ts - meta[0].ts).toFixed(2) : 0 }));
} else if (cmd === "errs") { console.log(JSON.stringify(await p.eval("window.__OWNERR__ || 'no trap'"), null, 1)); }
p.close(); process.exit(0);
