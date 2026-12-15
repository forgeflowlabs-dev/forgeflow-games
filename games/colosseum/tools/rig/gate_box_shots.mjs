// node gate_box_shots.mjs --label=<dir> [--port=9334] [--bouts=t1,g1,c1]
// Critic-pass photographs (crowd + dressing lane, 2026-11-30): for each bout,
// in FIGHT, opens every gate (the test of "an open gate is a flat poster"),
// waits for the leaves to finish, and saves the player's own frame plus crops
// around each gate and each box that is on screen (projected from world
// points). HUD hidden for the capture. Load the page with boot.mjs first.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "gates"), port = +arg("port", 9334);
const bouts = String(arg("bouts", "t1,g1,c1")).split(",").filter(Boolean);
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
const front = async () => {
  const v = await p.eval("document.visibilityState");
  if (v !== "visible") { execFileSync("node", [path.join(HERE, "front.mjs"), `--port=${port}`]); await sleep(800); }
};
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));

const RECTS = `(() => {
  const G = __FFG3D__, cam = G.camera, W = innerWidth, H = innerHeight;
  const V = cam.position.constructor; cam.updateMatrixWorld();
  const P = (x, y, z) => { const v = new V(x, y, z).project(cam); return (v.z > -1 && v.z < 1) ? [(v.x * 0.5 + 0.5) * W, (1 - (v.y * 0.5 + 0.5)) * H] : null; };
  const box = (pts, minW, minH) => { const q = pts.map((a) => P(...a)).filter(Boolean); if (q.length < pts.length) return null;
    const x0 = Math.min(...q.map((a) => a[0])), x1 = Math.max(...q.map((a) => a[0])), y0 = Math.min(...q.map((a) => a[1])), y1 = Math.max(...q.map((a) => a[1]));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = Math.max(minW, (x1 - x0) * 1.5), h = Math.max(minH, (y1 - y0) * 1.5);
    if (cx < 0 || cx > W || cy < 0 || cy > H) return null;
    return { x: Math.max(0, Math.min(W - w, cx - w / 2)), y: Math.max(0, Math.min(H - h, cy - h / 2)), width: Math.min(w, W), height: Math.min(h, H) }; };
  const out = {};
  for (const id in G.gates.gates) { const g = G.gates.gates[id], q = g.group.position, s = g.width / 2;
    const t = Math.atan2(-q.x, -q.z), cx = Math.cos(t), sx = Math.sin(t);
    out["gate_" + id] = box([[q.x - cx * s, 0, q.z + sx * s], [q.x + cx * s, 0, q.z - sx * s], [q.x - cx * s, 3.4, q.z + sx * s], [q.x + cx * s, 3.4, q.z - sx * s]], 360, 220); }
  out.box_north = box([[-7, 4, -26.8], [7, 4, -26.8], [-7, 9.5, -26.8], [7, 9.5, -26.8]], 480, 260);
  out.box_south = box([[-5, 4, 26.8], [5, 4, 26.8], [-5, 9.5, 26.8], [5, 9.5, 26.8]], 420, 240);
  return { W, H, out };
})()`;

async function capture(tag) {
  await p.eval(`__FFG3D__.__test.menu('none')`);
  await p.eval(`(() => { document.querySelectorAll('#hud, .hud, [id^=hud]').forEach((e) => e.style.visibility = 'hidden'); })()`);
  await sleep(60);
  const r = await p.eval(RECTS);
  const full = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 82, clip: { x: 0, y: 0, width: r.W, height: r.H, scale: 1 } });
  fs.writeFileSync(path.join(dir, `${tag}_full.jpg`), Buffer.from(full.data, "base64"));
  const got = [];
  for (const [k, c] of Object.entries(r.out)) {
    if (!c) continue;
    const s = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 88, clip: { ...c, scale: 2 } });
    fs.writeFileSync(path.join(dir, `${tag}_${k}.jpg`), Buffer.from(s.data, "base64"));
    got.push(k);
  }
  await p.eval(`(() => { document.querySelectorAll('#hud, .hud, [id^=hud]').forEach((e) => e.style.visibility = ''); })()`);
  console.log(tag, got.join(","));
}

for (const id of bouts) {
  await front();
  await p.eval(`__FFG3D__.__test.menu('none')`);
  await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(id)})`);
  await p.eval(`__FFG3D__.__test.menu('none')`);
  await p.eval("__BOT__.start()");
  for (let i = 0; i < 240; i++) {
    if (i % 8 === 0) await front();
    const s = await p.eval("__FFG3D__.match && __FFG3D__.match.state");
    if (s === "fight") break;
    await sleep(250);
  }
  await sleep(1500);
  await capture(`${id}_shut`);
  await p.eval(`(() => { for (const id in __FFG3D__.gates.gates) __FFG3D__.gates.open(id); })()`);
  await sleep(4200);
  await capture(`${id}_open`);
  await sleep(2500);
  await capture(`${id}_open2`);
  await p.eval("__BOT__.stop && __BOT__.stop()");
}
p.close();
