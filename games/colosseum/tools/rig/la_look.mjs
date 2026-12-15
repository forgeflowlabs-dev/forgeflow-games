// node la_look.mjs --port=9333 --out=<name> [--who=<fighter id|player|beast>] [--views=front,side,back,rhand,lhand,wide] [--fov=30]
// Close looks at one fighter of the bout that is running NOW (lane A, 2026-11-30):
// renders the live scene from cameras placed around him (no post chain) and
// writes shots/<out>/<who>_<view>.jpg. Nothing in the game is changed.
import fs from "node:fs";
import path from "node:path";
import { page, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), out = arg("out", "look"), who = arg("who", "player");
const views = String(arg("views", "front,side,back,rhand,lhand")).split(",");
const fov = +arg("fov", 30);
const dir = path.join(HERE, "shots", out); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
// optional: start a bout (rig bot plays), wait for the fight and the men within --dist m, then --after ms
if (arg("bout")) {
  await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
  await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(arg("bout"))}), __BOT__.start(), 1)`);
  const dist = +arg("dist", 3), t0 = Date.now();
  for (;;) {
    const d = await p.eval(`(() => { const m = __FFG3D__.match; if (!m || m.state !== "fight" || !m.player) return null; const fs = m.combat.hostilesTo(m.player.team).filter((f) => f.alive); if (!fs.length) return null; return Math.min(...fs.map((f) => Math.hypot(f.x - m.player.x, f.z - m.player.z))); })()`);
    if (d != null && d < dist) break;
    if (Date.now() - t0 > 60000) { console.log("timeout waiting for the fight"); break; }
    await new Promise((r) => setTimeout(r, 150));
  }
  await new Promise((r) => setTimeout(r, +arg("after", 0)));
  if (arg("stopbot")) await p.eval("__BOT__.stop()");
}
const reps = +arg("repeat", 1), every = +arg("every", 500);
const summary = [];
for (let rep = 0; rep < reps; rep++) {
const res = await p.eval(`(() => {
  const G = __FFG3D__, b = G.bout; if (!b) return { err: "no bout" };
  let rec = null;
  for (const [id, r] of b.actors) {
    if (${JSON.stringify(who)} === "beast" ? r.fighter && r.fighter.isBeast : id === ${JSON.stringify(who)} || id.includes(${JSON.stringify(who)})) { rec = r; break; }
  }
  if (!rec) return { err: "no such fighter", ids: [...b.actors.keys()] };
  const a = rec.actor, f = a.visualFacing, s = Math.sin(f), c = Math.cos(f);
  const wp = (o) => { const v = new o.position.constructor(); o.updateWorldMatrix(true, false); v.setFromMatrixPosition(o.matrixWorld); return v; };
  const bone = (n) => { let x = null; a.model.traverse((o) => { if (!x && o.isBone && o.name === n) x = o; }); return x; };
  const root = a.root.position;
  const H = a.height || 1.8;
  const shot = (eye, look, fv) => {
    const cam = G.camera, keep = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov };
    cam.position.set(eye[0], eye[1], eye[2]); cam.fov = fv; cam.updateProjectionMatrix();
    cam.lookAt(look[0], look[1], look[2]); cam.updateMatrixWorld(true);
    if (G.colosseum && G.colosseum.updateVisibility) G.colosseum.updateVisibility(cam);
    G.renderer.setRenderTarget(null);
    G.renderer.render(G.scene, cam);
    const url = G.renderer.domElement.toDataURL("image/jpeg", 0.88);
    cam.position.copy(keep.p); cam.quaternion.copy(keep.q); cam.fov = keep.fov; cam.updateProjectionMatrix();
    return url;
  };
  // [fwd, left, up] in his frame
  const P = (o, base) => [base.x + o[0] * s + o[1] * c, base.y + o[2], base.z + o[0] * c - o[1] * s];
  const mid = { x: root.x, y: root.y + H * 0.55, z: root.z };
  const outv = {};
  const want = ${JSON.stringify(views)};
  const D = Math.max(2.2, (a.length || H) * 1.5);
  for (const v of want) {
    let eye, look;
    if (v === "front") { eye = P([D, 0.3, 0.1], mid); look = [mid.x, mid.y, mid.z]; }
    else if (v === "side") { eye = P([0.2, D, 0.1], mid); look = [mid.x, mid.y, mid.z]; }
    else if (v === "rside") { eye = P([0.2, -D, 0.1], mid); look = [mid.x, mid.y, mid.z]; }
    else if (v === "back") { eye = P([-D, -0.4, 0.3], mid); look = [mid.x, mid.y, mid.z]; }
    else if (v === "wide") { eye = P([D * 1.6, D * 0.8, 0.8], mid); look = [mid.x, mid.y, mid.z]; }
    else if (v === "top") { eye = P([0.6, 0.3, D * 1.4], mid); look = [mid.x, root.y, mid.z]; }
    else if (v === "rhand" || v === "lhand") {
      const hb = bone(v === "rhand" ? "mixamorigRightHand" : "mixamorigLeftHand"); if (!hb) continue;
      const h = wp(hb); eye = P([0.75, v === "rhand" ? -0.45 : 0.45, 0.25], h); look = [h.x, h.y, h.z];
    } else if (v === "head" || v === "headside") {
      const hb = bone("mixamorigHead"); if (!hb) continue;
      const h = wp(hb); h.y += 0.08; eye = P(v === "head" ? [0.75, 0.15, 0.05] : [0.15, 0.75, 0.05], h); look = [h.x, h.y, h.z];
    } else if (v === "full") { eye = P([3.2, 0.6, -0.1], mid); look = [mid.x, mid.y - 0.05, mid.z]; }
    else if (v === "fullback") { eye = P([-3.2, -0.6, -0.1], mid); look = [mid.x, mid.y - 0.05, mid.z]; }
    else continue;
    outv[v] = shot(eye, look, v.endsWith("hand") || v.startsWith("head") ? 34 : ${fov});
  }
  return { id: a.root.name, shots: outv, debug: a.debug ? a.debug() : null, ph: rec.fighter ? [rec.fighter.phase, !!rec.fighter.blocking, a.debug ? (a.debug().override || {}).kind : null] : null };
})()`);
if (res.err) { console.log(JSON.stringify(res)); process.exit(1); }
for (const [v, url] of Object.entries(res.shots)) fs.writeFileSync(path.join(dir, `${who}_${reps > 1 ? String(rep).padStart(2, '0') + '_' : ''}${v}.jpg`), Buffer.from(url.split(",")[1], "base64"));
summary.push({ rep, ph: res.ph, id: res.id, views: Object.keys(res.shots), kit: res.debug && res.debug.kit, lowAim: res.debug && res.debug.lowAim });
  if (rep < reps - 1) await new Promise((r) => setTimeout(r, every));
}
console.log(JSON.stringify(summary));
p.close(); process.exit(0);
