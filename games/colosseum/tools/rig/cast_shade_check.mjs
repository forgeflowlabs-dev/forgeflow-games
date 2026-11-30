// node cast_shade_check.mjs --label=<dir> [--tod=afternoon] [--port=9333]
// Spec 3.4 tuning rule: a fighter's cast shadow on sunlit sand must match
// wall-shaded sand within +-6 % (value). Exact form of the check: on the
// title scene, photograph the showcase fighter's shadow (A), then the same
// frame with the sun switched off (B) — B is, at every pixel, the sand as it
// looks in wall shade. Inside the fighter's shadow A/B must be ~1.0; on lit
// sand A/B is the sun's contribution (>> 1). Points are sampled along the
// projected shadow of the body (0.5-1.5 m up); each 7x7 patch reports A/B.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "cast_shade"), port = +arg("port", 9333), tod = arg("tod", "afternoon");
const dir = path.join(HERE, "shots", label); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
const pts = await p.eval(`(() => { const G = __FFG3D__; G.__test.menu('none'); G.__test.setTimeOfDay(${JSON.stringify(tod)});
  const a = G.actors.player; if (!a) return null;
  const h = document.getElementById('hud'); if (h) h.style.visibility = 'hidden';
  const s = G.sky.sunDir, P0 = a.root.position;
  // Bring the showcase fighter to the orbit centre so the camera can get close.
  const t = G.__test.camTarget ? G.__test.camTarget() : null;
  if (a.pos) a.pos.set(0, 0, 0); P0.set(0, 0, 0);
  // Orbit until the whole projected shadow line is in frame, closest view.
  const cam = G.camera, V = cam.position.constructor, k = 1 / s.y;
  const ok = () => { cam.updateMatrixWorld(); for (let y = 0.5; y <= 1.5; y += 0.25) { const v = new V(P0.x - s.x * k * y, 0.01, P0.z - s.z * k * y).project(cam); if (!(v.z > -1 && v.z < 1 && Math.abs(v.x) < 0.8 && Math.abs(v.y) < 0.8)) return false; } return true; };
  for (const dist of [8, 11, 15, 20, 28]) for (let i = 0; i < 16; i++) { G.__test.setCamera(i / 16 * Math.PI * 2, 0.35, dist); if (ok()) return { th: i, dist }; }
  return false; })()`);
if (!pts) { console.log("no showcase fighter"); process.exit(2); }
await sleep(1500);
const proj = `(() => { const G = __FFG3D__, cam = G.camera, W = innerWidth, H = innerHeight, s = G.sky.sunDir, a = G.actors.player, P0 = a.root.position;
  cam.updateMatrixWorld(); const V = cam.position.constructor, k = 1 / s.y, out = [];
  for (let y = 0.5; y <= 1.5001; y += 0.1) { const v = new V(P0.x - s.x * k * y, 0.01, P0.z - s.z * k * y).project(cam);
    out.push({ y: +y.toFixed(1), x: (v.x * 0.5 + 0.5) * W, yy: (1 - (v.y * 0.5 + 0.5)) * H, lit: G.sky.sunlitAt(P0.x - s.x * k * y, P0.z - s.z * k * y) }); }
  return { W, H, out }; })()`;
const A0 = await p.eval(proj);
const shot = async (n) => { const r = await p.send("Page.captureScreenshot", { format: "png" }); const f = path.join(dir, n); fs.writeFileSync(f, Buffer.from(r.data, "base64")); return f; };
const fa = await shot("sun_on.png");
await p.eval("(() => { const G = __FFG3D__; G.__castShadeI = G.sky.sun.intensity; G.sky.sun.intensity = 0; return true; })()");
await sleep(700);
const fb = await shot("sun_off.png");
await p.eval("(() => { const G = __FFG3D__; G.sky.sun.intensity = G.__castShadeI; const h = document.getElementById('hud'); if (h) h.style.visibility = ''; return true; })()");
fs.writeFileSync(path.join(dir, "points.json"), JSON.stringify(A0));
const py = `import json,sys
import numpy as np
from PIL import Image
a=np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(float); b=np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(float)
P=json.load(open(sys.argv[3])); s=a.shape[1]/P['W']
rows=[]
for q in P['out']:
  x=int(q['x']*s); y=int(q['yy']*s)
  if x<4 or y<4 or x>a.shape[1]-4 or y>a.shape[0]-4: continue
  va=a[y-3:y+4,x-3:x+4].max(2).mean()/255; vb=b[y-3:y+4,x-3:x+4].max(2).mean()/255
  rows.append({'h':q['y'],'lit':q['lit'],'valOn':round(va,3),'valSunOff':round(vb,3),'ratio':round(va/max(vb,1e-3),3)})
print(json.dumps(rows))`;
const rows = JSON.parse(execFileSync("python", ["-c", py, fa, fb, path.join(dir, "points.json")], { encoding: "utf8" }));
for (const r of rows) console.log(`shadow of body at ${r.h} m  lit-sand ${r.lit}  value sun-on ${r.valOn}  sun-off ${r.valSunOff}  ratio ${r.ratio}`);
const inside = rows.filter((r) => r.lit && r.ratio < 1.3).map((r) => r.ratio).sort();
console.log(inside.length ? `CAST/SHADE: ${inside.length} points inside the shadow, median ratio ${inside[inside.length >> 1]} (rule: 0.94-1.06)` : "CAST/SHADE: no points landed inside the shadow");
p.close(); process.exit(0);
