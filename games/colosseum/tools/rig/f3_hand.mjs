// f3_hand.mjs (fix-3 lane): close shots of one hand from 4 sides. node f3_hand.mjs <who> <R|L> <outdir> [hideKit]
import fs from "node:fs"; import path from "node:path";
import { page } from "./cdp.mjs";
const [who, side, out, hide] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const p = await page(9333);
const res = await p.eval(`(() => {
  const G = __FFG3D__, b = G.bout; let rec = null;
  for (const [id, r] of b.actors) if (id.includes(${JSON.stringify(who)})) rec = r;
  if (!rec) return { err: [...b.actors.keys()] };
  const a = rec.actor; const hb = a.bones.get("mixamorig${side === "L" ? "Left" : "Right"}Hand");
  a.root.updateMatrixWorld(true);
  const V = a.root.position.constructor; const h = new V().setFromMatrixPosition(hb.matrixWorld);
  const e = hb.matrixWorld.elements; const z = new V(e[8], e[9], e[10]).normalize(), y = new V(e[4], e[5], e[6]).normalize(), x = new V(e[0], e[1], e[2]).normalize();
  const c = h.clone().addScaledVector(y, 0.07);
  const hidden = [];
  if (${!!hide}) { for (const k of ["weapon","shield"]) { const w = a.kit[k]; if (w && w.holder) { hidden.push(w.holder); w.holder.visible = false; } } }
  const cam = G.camera, keep = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov };
  const shots = {};
  const dirs = { palm: z.clone(), back: z.clone().negate(), thumbside: x.clone(), pinky: x.clone().negate() };
  for (const [k, d] of Object.entries(dirs)) {
    cam.position.copy(c).addScaledVector(d, 0.42); cam.fov = 30; cam.updateProjectionMatrix(); cam.lookAt(c); cam.updateMatrixWorld(true);
    G.renderer.setRenderTarget(null); G.renderer.render(G.scene, cam); shots[k] = G.renderer.domElement.toDataURL("image/jpeg", 0.85);
  }
  for (const hh of hidden) hh.visible = true;
  cam.position.copy(keep.p); cam.quaternion.copy(keep.q); cam.fov = keep.fov; cam.updateProjectionMatrix();
  return { shots };
})()`);
if (res.err) { console.log(JSON.stringify(res)); process.exit(1); }
for (const [k, u] of Object.entries(res.shots)) fs.writeFileSync(path.join(out, `${who}_${side}_${k}${hide ? "_nokit" : ""}.jpg`), Buffer.from(u.split(",")[1], "base64"));
console.log("ok"); p.close(); process.exit(0);
