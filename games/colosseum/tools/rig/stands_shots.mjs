// node stands_shots.mjs --label=<dir> [--port=9334] [--bouts=t1,g1,c1] [--n=3] [--title] [--entry]
// Crowd/arena-band photographs from the player's own camera (crowd + dressing
// lane, 2026-11-30). For each bout: one frame during the ENTRY walk, then --n
// frames in FIGHT, ~2.5 s apart. Each frame is saved full (1600x900 page
// pixels, HUD hidden for the capture) plus three crops located by projecting
// world points of the stands: the nearest crowd rows (podium tier), the middle
// tiers and the top tier. Load the page with boot.mjs first.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const label = arg("label", "stands"), port = +arg("port", 9334), n = +arg("n", 3);
const bouts = String(arg("bouts", "t1,g1,c1")).split(",").filter(Boolean);
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
const front = async () => {
  const v = await p.eval("document.visibilityState");
  if (v !== "visible") { execFileSync("node", [path.join(HERE, "front.mjs"), `--port=${port}`]); await sleep(800); }
};
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));

// Screen rectangles for a band of the stands: project points of the band on
// the bowl at the camera's look bearing +-, and box them.
const BANDS = `(() => {
  const G = __FFG3D__, cam = G.camera, W = innerWidth, H = innerHeight;
  const V = cam.position.constructor; cam.updateMatrixWorld();
  const P = (x, y, z) => { const v = new V(x, y, z).project(cam); return (v.z > -1 && v.z < 1) ? [(v.x * 0.5 + 0.5) * W, (1 - (v.y * 0.5 + 0.5)) * H] : null; };
  const d = new V(); cam.getWorldDirection(d); const yaw = Math.atan2(d.z, d.x);
  // bands: [a/b offset from floor edge, y range]
  const band = (r0, r1, y0, y1) => { const pts = [];
    for (let k = -6; k <= 6; k++) { const t = yaw + k * 0.04; const c = Math.cos(t), s = Math.sin(t);
      for (const [r, y] of [[r0, y0], [r1, y1], [r0, y1], [r1, y0]]) { const q = P((43.5 + r) * c, y, (27.5 + r) * s); if (q) pts.push(q); } }
    if (!pts.length) return null;
    let x0 = Math.min(...pts.map((q) => q[0])), x1 = Math.max(...pts.map((q) => q[0])), yy0 = Math.min(...pts.map((q) => q[1])), yy1 = Math.max(...pts.map((q) => q[1]));
    const cx = (x0 + x1) / 2, cy = (yy0 + yy1) / 2, w = 520, h = Math.max(160, Math.min(320, yy1 - yy0 + 40));
    return { x: Math.max(0, Math.min(W - w, cx - w / 2)), y: Math.max(0, Math.min(H - h, cy - h / 2)), width: w, height: h, visible: cy > -50 && cy < H + 50 }; };
  return { W, H, near: band(1.4, 7.0, 4.0, 8.0), mid: band(9, 31, 8, 21), top: band(33, 46, 22, 31) };
})()`;

async function capture(tag) {
  if (!tag.startsWith("title")) await p.eval(`__FFG3D__.__test.menu('none')`);
  await p.eval(`(() => { const h = document.querySelectorAll('#hud, .hud, [id^=hud]'); h.forEach((e) => e.style.visibility = 'hidden'); return h.length; })()`);
  await sleep(60);
  const b = await p.eval(BANDS);
  const full = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 82, clip: { x: 0, y: 0, width: b.W, height: b.H, scale: 1 } });
  fs.writeFileSync(path.join(dir, `${tag}_full.jpg`), Buffer.from(full.data, "base64"));
  for (const k of ["near", "mid", "top"]) {
    const r = b[k]; if (!r || !r.visible) continue;
    const c = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 88, clip: { x: r.x, y: r.y, width: r.width, height: r.height, scale: 2 } });
    fs.writeFileSync(path.join(dir, `${tag}_${k}.jpg`), Buffer.from(c.data, "base64"));
  }
  await p.eval(`(() => { document.querySelectorAll('#hud, .hud, [id^=hud]').forEach((e) => e.style.visibility = ''); })()`);
  const st = await p.eval(`(() => { const s = __FFG3D__.stats(); return { calls: s.drawCalls, tris: s.triangles, tod: s.timeOfDay, state: __FFG3D__.match && __FFG3D__.match.state }; })()`);
  console.log(tag, JSON.stringify(st));
}

if (arg("title")) {
  await front();
  await p.eval(`__FFG3D__.__test.menu('title')`);
  await sleep(2500);
  await capture("title");
}
for (const id of bouts) {
  await front();
  await p.eval(`__FFG3D__.__test.menu('none')`);
  await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(id)})`);
  await p.eval(`__FFG3D__.__test.menu('none')`);
  await p.eval("__BOT__.start()");
  let shotEntry = !arg("entry");
  for (let i = 0, k = 0; i < 240 && k < n; i++) {
    if (i % 8 === 0) await front();
    const s = await p.eval("__FFG3D__.match && __FFG3D__.match.state");
    if (!shotEntry && s === "entry") { await sleep(1800); await capture(`${id}_entry`); shotEntry = true; continue; }
    if (s === "fight") { await sleep(k === 0 ? 1500 : 2500); await capture(`${id}_f${k}`); k++; continue; }
    if (s === "end" || s === "results") break;
    await sleep(250);
  }
  await p.eval("__BOT__.stop && __BOT__.stop()");
}
p.close();
