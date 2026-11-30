// node boot.mjs --url=<url> --label=<name> [--trace] [--clear] [--settle=4000] [--port=N]
// Loads the game from a cold navigation with the passive recorder injected,
// waits for the title screen, and writes runs/<label>_boot.json (+ a Chrome trace).
import fs from "node:fs";
import path from "node:path";
import { page, browser, sleep, HERE, stats } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const url = arg("url"), label = arg("label", "run"), port = +arg("port", 9333);
const settle = +arg("settle", 4000);
fs.mkdirSync(path.join(HERE, "runs"), { recursive: true });
fs.mkdirSync(path.join(HERE, "traces"), { recursive: true });

export const TRACE_CATS = [
  "devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame",
  "v8", "v8.execute", "disabled-by-default-v8.gc", "blink.user_timing", "loading", "latencyInfo",
  "gpu", "viz", "cc", "benchmark", "rail", "toplevel", "input",
];

export async function traceStart(b) {
  await b.send("Tracing.start", { transferMode: "ReturnAsStream", streamFormat: "json", traceConfig: { recordMode: "recordUntilFull", includedCategories: TRACE_CATS } });
}
export async function traceStop(b, file) {
  const done = b.once("Tracing.tracingComplete");
  await b.send("Tracing.end");
  const { stream } = await done;
  const fd = fs.openSync(file, "w");
  for (;;) {
    const r = await b.send("IO.read", { handle: stream, size: 4 << 20 });
    fs.writeSync(fd, r.base64Encoded ? Buffer.from(r.data, "base64") : r.data);
    if (r.eof) break;
  }
  fs.closeSync(fd);
  await b.send("IO.close", { handle: stream });
  return fs.statSync(file).size;
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("boot.mjs")) {
  const p = await page(port);
  const b = arg("trace") ? await browser(port) : null;
  await p.send("Page.enable"); await p.send("Network.enable"); await p.send("Runtime.enable");
  if (arg("clear")) {
    await p.send("Network.clearBrowserCache");
    await p.send("Storage.clearDataForOrigin", { origin: new URL(url).origin, storageTypes: "all" });
  }
  await p.send("Page.addScriptToEvaluateOnNewDocument", { source: fs.readFileSync(path.join(HERE, "recorder.js"), "utf8") });

  const reqs = new Map(); const cons = []; const errs = [];
  p.on("Network.requestWillBeSent", (e) => { if (!reqs.has(e.requestId)) reqs.set(e.requestId, { url: e.request.url, t0: e.timestamp, type: e.type, init: e.initiator && e.initiator.type }); });
  p.on("Network.responseReceived", (e) => {
    const r = reqs.get(e.requestId); if (!r) return;
    const h = Object.fromEntries(Object.entries(e.response.headers).map(([k, v]) => [k.toLowerCase(), v]));
    Object.assign(r, { status: e.response.status, disk: !!e.response.fromDiskCache, proto: e.response.protocol, cc: h["cache-control"], enc: h["content-encoding"] || "", tResp: e.timestamp });
  });
  p.on("Network.loadingFinished", (e) => { const r = reqs.get(e.requestId); if (r) { r.t1 = e.timestamp; r.bytes = e.encodedDataLength; } });
  p.on("Network.loadingFailed", (e) => { const r = reqs.get(e.requestId); if (r) { r.failed = e.errorText; r.t1 = e.timestamp; } });
  p.on("Runtime.consoleAPICalled", (e) => cons.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)));
  p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 400)));

  if (b) await traceStart(b);
  const wall0 = Date.now();
  await p.send("Page.navigate", { url });
  let marks = null;
  for (let i = 0; i < 480; i++) {
    await sleep(250);
    try { marks = await p.eval("window.__AUD__ ? window.__AUD__.marks : null"); } catch (e) { marks = null; }
    if (marks && marks.title) break;
  }
  const wallTitle = Date.now() - wall0;
  await sleep(settle);
  let traceBytes = 0;
  if (b) traceBytes = await traceStop(b, path.join(HERE, "traces", `${label}_boot.json`));

  const snap = await p.eval(`(() => {
    const R = window.__AUD__, G = window.__FFG3D__;
    const nav = performance.getEntriesByType("navigation")[0];
    let gpu = null;
    try { const gl = G.renderer.getContext(); const e = gl.getExtension("WEBGL_debug_renderer_info"); gpu = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (e) { gpu = "ERR " + e.message; }
    const c = G ? G.renderer.domElement : null;
    return {
      marks: R.marks, raf: R.raf, work: R.work, steps: R.steps, long: R.long, loaf: R.loaf, ev: R.ev, gpuMs: R.gpu,
      nav: nav ? { responseStart: nav.responseStart, domInteractive: nav.domInteractive, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd } : null,
      gpu, dpr: window.devicePixelRatio, inner: [innerWidth, innerHeight], screen: [screen.width, screen.height],
      canvas: c ? [c.width, c.height] : null, stats: G ? G.stats() : null,
      bootErrors: window.__BOOT_ERRORS__ || null, visibility: document.visibilityState,
      heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null,
      quality: G ? G.quality : null, post: G && G.post && G.post.stats ? G.post.stats() : null,
    };
  })()`);

  const list = [...reqs.values()].filter((r) => !r.url.startsWith("data:") && !r.url.startsWith("blob:"));
  const tNav = Math.min(...list.map((r) => r.t0));
  for (const r of list) { r.s = +((r.t0 - tNav) * 1000).toFixed(0); r.e = r.t1 ? +((r.t1 - tNav) * 1000).toFixed(0) : null; delete r.t0; delete r.t1; delete r.tResp; r.url = r.url.replace(/^https?:\/\/[^/]+\//, "").replace(/^colosseum\//, ""); }
  const out = { label, url, wallTitleMs: wallTitle, traceBytes, snap, requests: list, console: cons, exceptions: errs };
  fs.writeFileSync(path.join(HERE, "runs", `${label}_boot.json`), JSON.stringify(out));

  const iv = []; for (let i = 1; i < snap.raf.length; i++) iv.push(snap.raf[i] - snap.raf[i - 1]);
  const afterTitle = []; for (let i = 1; i < snap.raf.length; i++) if (snap.raf[i] > snap.marks.title + 800) afterTitle.push(snap.raf[i] - snap.raf[i - 1]);
  const bytes = list.reduce((a, r) => a + (r.bytes || 0), 0);
  const byExt = {};
  for (const r of list) { const x = (r.url.split("?")[0].split(".").pop() || "?").slice(0, 5); byExt[x] = byExt[x] || { n: 0, kb: 0, disk: 0 }; byExt[x].n++; byExt[x].kb += (r.bytes || 0) / 1024; if (r.disk) byExt[x].disk++; }
  for (const k in byExt) byExt[k].kb = Math.round(byExt[k].kb);
  console.log(JSON.stringify({
    label, gpu: snap.gpu, dpr: snap.dpr, inner: snap.inner, canvas: snap.canvas, quality: snap.quality, visibility: snap.visibility,
    marks: Object.fromEntries(Object.entries(snap.marks).map(([k, v]) => [k, Math.round(v)])),
    nav: snap.nav && Object.fromEntries(Object.entries(snap.nav).map(([k, v]) => [k, Math.round(v)])),
    requests: list.length, transferredKB: Math.round(bytes / 1024), lastRequestEndMs: Math.max(...list.map((r) => r.e || 0)), byExt,
    failed: list.filter((r) => r.failed || (r.status && r.status >= 400)).map((r) => `${r.status || r.failed} ${r.url}`),
    longTasks: { n: snap.long.length, totalMs: Math.round(snap.long.reduce((a, x) => a + x[1], 0)), top: [...snap.long].sort((a, c) => c[1] - a[1]).slice(0, 8) },
    rafAll: stats(iv), rafAfterTitle: stats(afterTitle),
    stats: snap.stats, post: snap.post, heapMB: snap.heap, exceptions: errs, bootErrors: snap.bootErrors, traceMB: +(traceBytes / 1e6).toFixed(1),
    consoleTail: cons.slice(-14),
  }, null, 1));
  p.close(); if (b) b.close();
  process.exit(0);
}
