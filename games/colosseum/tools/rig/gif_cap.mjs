// node gif_cap.mjs --port=N --bout=g1 --label=name [--frames=70] [--scale=0.5]
// Captures consecutive frames of real play (rig bot as the player) from the
// moment the fighters meet, for a moving proof clip. Frames -> shots/<label>/f_###.jpg
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), bout = arg("bout", "g1"), label = arg("label", "gif"), N = +arg("frames", 70), scale = +arg("scale", 0.5);
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
await p.eval("__BOT__.start()");
const near = `(() => { const m = __FFG3D__.match; if (!m || m.state !== "fight" || !m.player) return 99; let d = 99; for (const f of m.combat.hostilesTo(m.player.team)) if (f.alive) d = Math.min(d, Math.hypot(f.x - m.player.x, f.z - m.player.z)); return d; })()`;
for (let i = 0; i < 300; i++) { if ((await p.eval(near)) < 3.2) break; await sleep(100); }
const vp = await p.eval("({w: innerWidth, h: innerHeight})");
const t0 = Date.now(); const times = [];
for (let i = 0; i < N; i++) {
  if (i % 5 === 0) { const st = await p.eval(`(() => { const m = __FFG3D__.match; return m ? m.state : "none"; })()`); if (st !== "fight" && i > 10) { /* keep 8 more frames of the ending */ if (!globalThis._end) globalThis._end = i + 8; } }
  if (globalThis._end && i >= globalThis._end) break;
  const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 62, clip: { x: Math.round(vp.w * 0.2), y: Math.round(vp.h * 0.12), width: Math.round(vp.w * 0.6), height: Math.round(vp.h * 0.76), scale } });
  fs.writeFileSync(path.join(dir, `f_${String(i).padStart(3, "0")}.jpg`), Buffer.from(r.data, "base64")); times.push(Date.now() - t0);
}
await p.eval("__BOT__.stop()");
fs.writeFileSync(path.join(dir, "times.json"), JSON.stringify(times));
console.log(JSON.stringify({ label, frames: N, seconds: +(times[times.length - 1] / 1000).toFixed(1), size: [Math.round(vp.w * scale), Math.round(vp.h * scale)] }));
p.close(); process.exit(0);
