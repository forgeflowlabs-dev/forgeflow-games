// v72 (2026-12-08): play a bout with the v72 driver (v72_driver.js) in the rig Chrome, film it (screencast,
// every frame with its wall-clock stamp) and keep the frames around each MOMENT (drama.log) as strips.
//   node v72_play.mjs --port=9334 --bout=t2 --seconds=60 --label=<name> [--drama=off] [--touch] [--late=0.09]
// Out: shots/v72cc/<label>/ (moment frames m<i>_<kind>_<k>.jpg) and shots/v72cc/<label>.json
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "t2"), secs = +arg("seconds", 60), label = arg("label", `play_${bout}`);
const OUT = path.join(HERE, "shots", "v72cc"); const DIR = path.join(OUT, label); fs.mkdirSync(DIR, { recursive: true });
const p = await page(port);
const errs = [];
await p.send("Runtime.enable");
// the viewport (and touch) in THIS session, then a fresh load so the game boots with them (--nav=<url>)
if (arg("size", null)) {
  const [w, h] = arg("size").split("x").map(Number), mobile = process.argv.includes("--touch");
  await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
  await p.send("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
}
if (arg("nav", null)) {
  await p.send("Page.navigate", { url: arg("nav") });
  for (let i = 0; i < 600; i++) { await sleep(200); try { if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test && __FFG3D__.stats().frames > 30)")) break; } catch (e) { /* loading */ } }
  await sleep(1500);
}
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails && (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text) || "").slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push((e.args || []).map((x) => x.value || x.description).join(" ").slice(0, 300)); });
// the setting under test
await p.eval(`(() => { const inv = __FFG3D__.inventory; inv.settings.drama = ${arg("drama", "on") === "off" ? "false" : "true"}; return 1; })()`);
await p.eval(`(window.__V72OPT__ = { late: ${+arg("late", 0.09)}, runAt: ${+arg("runAt", 18)}, runS: ${+arg("runS", 9)}, touch: ${process.argv.includes("--touch")} }, 1)`);
await p.eval(`(__FFG3D__.__test.menu('none'), window.__V72P__ = __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
await p.eval("Promise.resolve(window.__V72P__).then(() => 1)");
// skip the ceremony with a key press (the game's own skip)
await sleep(800);
await p.eval(`(window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', key: 'j' })), setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyJ', key: 'j' })), 60), 1)`);
await p.eval(fs.readFileSync(path.join(HERE, "v72_driver.js"), "utf8"));
const timeOrigin = await p.eval("performance.timeOrigin");
// film
const frames = []; let filming = true;
await p.send("Page.enable");
p.on("Page.screencastFrame", (e) => {
  if (filming) frames.push({ ts: e.metadata.timestamp * 1000 - timeOrigin, data: e.data });
  if (frames.length > 2600) frames.splice(0, frames.length - 2600);
  p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
});
await p.send("Page.startScreencast", { format: "jpeg", quality: 72, everyNthFrame: 1 });
const t0 = Date.now();
while (Date.now() - t0 < secs * 1000) {
  await sleep(1000);
  const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'");
  if (st === "done" || st === "none" || st === "verdict" || st === "exit") break;
}
filming = false;
await p.send("Page.stopScreencast").catch(() => {});
const R = await p.eval(`(() => { const R = window.__V72__ || {}; const m = __FFG3D__.match; const A = __FFG3D__.audio;
  return { frames: R.frames, ev: R.ev, presses: R.presses, mode: R.mode, derrs: R.errs, moments: __FFG3D__.drama.log,
    mood: m && m.mood ? m.mood.snapshot() : null, state: m ? m.state : null, ownErr: window.__OWNERR__ || [],
    crowdLog: (A.sfxLog || []).filter((x) => /^crowd:/.test(x.cue)), drama: { enabled: __FFG3D__.drama.enabled },
    view: [innerWidth, innerHeight] }; })()`);
await p.eval("(__FFG3D__.__test.hold.onFrame = null, ['KeyW','KeyS','KeyA','ShiftLeft','Space','KeyJ'].forEach((c) => window.dispatchEvent(new KeyboardEvent('keyup', { code: c }))), 1)");
// MEASURE each slow-down / stop on the frame record: real length, sim time it covered, steps per frame
const F = R.frames || [];
const meas = (R.moments || []).map((mo, i) => {
  if (mo.real1 == null) return { i, kind: mo.kind, note: "no end recorded" };
  const inside = F.filter((f) => f[0] >= mo.real0 && f[0] <= mo.real1);
  return { i, kind: mo.kind, realS: +((mo.real1 - mo.real0) / 1000).toFixed(3), simS: mo.sim1 != null ? +(mo.sim1 - mo.sim).toFixed(4) : null,
    frames: inside.length, steps: inside.map((f) => f[1]).join(""), minScale: inside.length ? Math.min(...inside.map((f) => f[2])) : null };
});
// keep the frames from 0.4 s before to 0.9 s after each moment
let kept = 0;
(R.moments || []).forEach((mo, i) => {
  const sel = frames.filter((f) => f.ts >= mo.real0 - 400 && f.ts <= mo.real0 + 900);
  sel.forEach((f, k) => { fs.writeFileSync(path.join(DIR, `m${String(i).padStart(2, "0")}_${mo.kind}_${String(k).padStart(3, "0")}_${Math.round(f.ts - mo.real0)}.jpg`), Buffer.from(f.data, "base64")); kept++; });
});
const out = { label, bout, secs, drama: R.drama, view: R.view, state: R.state, mood: R.mood, moments: R.moments, measured: meas, presses: R.presses, mode: R.mode,
  events: R.ev, crowdLog: R.crowdLog, frameCount: F.length, framesFilmed: frames.length, keptFrames: kept, errors: errs, ownErr: R.ownErr, driverErrs: R.derrs,
  frameLog: F };
fs.writeFileSync(path.join(OUT, `${label}.json`), JSON.stringify(out));
console.log(JSON.stringify({ label, state: R.state, moments: (R.moments || []).map((m) => m.kind + (m.slowed ? "*" : "") + (m.frozen ? "#" : "")).join(" "), measured: meas, presses: (R.presses || []).length, mood: R.mood, errors: errs.length, ownErr: (R.ownErr || []).length, kept }, null, 1));
p.close(); process.exit(0);
