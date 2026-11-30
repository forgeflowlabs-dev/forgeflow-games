// node critic_still.mjs --port=N --out=<dir> [--tag=name]
// Critic lane: high-resolution crop of every fighter on screen RIGHT NOW (head-to-foot
// box from the sim position, 2x device scale), plus one full frame. For close looks
// at grips, shield straps, helmets, feet. Pair with __PAUSE__.pause() to freeze a pose.
import fs from "node:fs";
import path from "node:path";
import { page, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), out = path.join(HERE, "shots", arg("out", "stills")), tag = arg("tag", "s");
fs.mkdirSync(out, { recursive: true });
const p = await page(port);
const s = await p.eval(`(() => { const G = __FFG3D__, m = G.match; if (!m) return null; const cam = G.camera, W = innerWidth, H = innerHeight;
  const proj = (x, y, z) => { const e = cam.matrixWorldInverse.elements, pe = cam.projectionMatrix.elements;
    const vx = e[0]*x + e[4]*y + e[8]*z + e[12], vy = e[1]*x + e[5]*y + e[9]*z + e[13], vz = e[2]*x + e[6]*y + e[10]*z + e[14], vw = e[3]*x + e[7]*y + e[11]*z + e[15];
    const cx = pe[0]*vx + pe[4]*vy + pe[8]*vz + pe[12]*vw, cy = pe[1]*vx + pe[5]*vy + pe[9]*vz + pe[13]*vw, cw = pe[3]*vx + pe[7]*vy + pe[11]*vz + pe[15]*vw;
    return [(cx / cw * 0.5 + 0.5) * W, (1 - (cy / cw * 0.5 + 0.5)) * H, cw]; };
  return { W, H, f: m.combat.fighters.map((a) => ({ id: a.id, phase: a.phase, foot: proj(a.x, -0.05, a.z), head: proj(a.x, 2.05, a.z) })) }; })()`);
if (!s) { console.log("no match"); process.exit(0); }
const full = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 85 });
fs.writeFileSync(path.join(out, `${tag}_full.jpg`), Buffer.from(full.data, "base64"));
for (const f of s.f) {
  if (f.foot[2] <= 0 || f.head[2] <= 0) continue;
  const h = Math.abs(f.foot[1] - f.head[1]); const w = h * 1.1;
  const x = Math.max(0, f.foot[0] - w / 2), y = Math.max(0, f.head[1] - h * 0.08);
  const ww = Math.min(s.W - x, w), hh = Math.min(s.H - y, h * 1.12);
  if (ww < 20 || hh < 20) continue;
  const c = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 90, clip: { x, y, width: ww, height: hh, scale: Math.min(3, 700 / hh) } });
  fs.writeFileSync(path.join(out, `${tag}_${f.id}.jpg`), Buffer.from(c.data, "base64"));
  console.log(`${tag}_${f.id}.jpg`, f.phase);
}
p.close(); process.exit(0);
