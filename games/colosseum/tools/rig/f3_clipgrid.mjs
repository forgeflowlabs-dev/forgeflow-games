// f3_clipgrid.mjs (fix-3 lane): every clip of the bout's animal at 5 points of its length, seen from the side.
// node f3_clipgrid.mjs --out=f3_cg_t3 [--view=side|front] [--port=9333]   (a bout with an animal must be running; it is frozen
// for the shots by pausing the animal's mixer, then the mixer is handed back). Writes shots/<out>/<clip>_<frac>.jpg
import fs from "node:fs";
import path from "node:path";
import { page, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), out = arg("out", "f3_cg"), view = arg("view", "side");
const dir = path.join(HERE, "shots", out); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
const r = await p.eval(`(() => {
  const G = __FFG3D__, b = G.bout; const rec = [...b.actors.values()].find((r) => r.fighter.isBeast); if (!rec) return { err: 'no beast' };
  const a = rec.actor, mx = a.mixer, shots = {};
  const saved = mx._actions.map((x) => [x, x.enabled, x.weight, x.time, x.paused, x.isRunning()]);
  const f = a.facing, s = Math.sin(f), c = Math.cos(f), root = a.root.position, D = Math.max(3, (a.length || 2) * 1.7);
  const cam = G.camera, keep = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov };
  const clips = [...new Set(mx._actions.map((x) => x.getClip()))];
  for (const clip of clips) for (const fr of [0, 0.25, 0.5, 0.75, 1]) {
    for (const x of mx._actions) { x.enabled = false; }
    const act = mx.clipAction(clip, a.model); act.enabled = true; act.setEffectiveWeight(1); act.paused = false; act.play(); act.time = clip.duration * fr * 0.999;
    mx.update(0); a.root.updateMatrixWorld(true);
    if (${JSON.stringify(view)} === 'front') cam.position.set(root.x + s * D, 1.9, root.z + c * D); else cam.position.set(root.x + c * D, 1.0, root.z - s * D); cam.fov = 35; cam.updateProjectionMatrix(); cam.lookAt(root.x, 0.6, root.z); cam.updateMatrixWorld(true);
    G.renderer.setRenderTarget(null); G.renderer.render(G.scene, cam);
    shots[clip.name.replace(/\\W+/g, '') + '_' + fr] = G.renderer.domElement.toDataURL('image/jpeg', 0.75);
  }
  for (const [x, en, w, t, pz] of saved) { x.enabled = en; x.weight = w; x.time = t; x.paused = pz; }
  cam.position.copy(keep.p); cam.quaternion.copy(keep.q); cam.fov = keep.fov; cam.updateProjectionMatrix();
  return { shots };
})()`);
if (r.err) { console.log(r.err); process.exit(1); }
for (const [k, u] of Object.entries(r.shots)) fs.writeFileSync(path.join(dir, k + ".jpg"), Buffer.from(u.split(",")[1], "base64"));
console.log(Object.keys(r.shots).join(" "));
p.close(); process.exit(0);
