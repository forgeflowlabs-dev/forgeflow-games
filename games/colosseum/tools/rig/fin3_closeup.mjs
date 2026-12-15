// Finish-3 lane: an in-page close-up of a fighter from a chosen side, rendered by the game's own renderer
// (the main camera is moved for one render and restored in the same task; no post pass).
// node fin3_closeup.mjs --port=9334 --id=player --out=shots/finish3/x.jpg [--side=1] [--dist=4] [--h=1.9] [--ahead=0] [--look=1.6]
import fs from "node:fs"; import path from "node:path"; import { page } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const p = await page(+arg("port", 9334));
const js = `(() => { const G = __FFG3D__, B = G.bout; const rec = B && B.actors.get(${JSON.stringify(arg("id", "player"))}); if (!rec) return null;
  const a = rec.dismounted && rec.rider ? rec.rider : rec.actor; const c = G.camera, r = G.renderer; const P = c.position.clone(), Q = c.quaternion.clone(), F = c.fov;
  const o = a.root.getWorldPosition(c.position.clone()); const yaw = rec.actor.visualFacing ?? 0; const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const side = ${+arg("side", 1)}, d = ${+arg("dist", 4)}, ah = ${+arg("ahead", 0)};
  c.position.set(o.x + rx * side * d + fx * ah, ${+arg("h", 1.9)}, o.z + rz * side * d + fz * ah); c.fov = ${+arg("fov", 45)}; c.updateProjectionMatrix();
  c.lookAt(o.x + fx * ${+arg("lookAhead", 0.6)}, ${+arg("look", 1.6)}, o.z + fz * ${+arg("lookAhead", 0.6)}); c.updateMatrixWorld(true);
  if (G.colosseum.updateVisibility) G.colosseum.updateVisibility(c); r.render(G.scene, c); const url = r.domElement.toDataURL('image/jpeg', 0.85);
  c.position.copy(P); c.quaternion.copy(Q); c.fov = F; c.updateProjectionMatrix(); return url; })()`;
const url = await p.eval(js);
if (!url) { console.log("no actor"); process.exit(1); }
const out = arg("out", "shots/finish3/closeup.jpg"); fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.from(url.split(",")[1], "base64")); console.log(out); p.close(); process.exit(0);
