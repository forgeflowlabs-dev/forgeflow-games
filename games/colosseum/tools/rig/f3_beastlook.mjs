// f3_beastlook.mjs (fix-3 lane): side photographs of the bout's animal with the clip it is playing.
// node f3_beastlook.mjs --bout=t3 --out=f3_bl_t3 [--n=24] [--every=300] [--port=9333]
// Starts the bout with the rig bot, keeps both alive (hp floors), and every --every ms renders the animal
// from its side (no post chain) into shots/<out>/NNN_<clip>_<t>.jpg. Read-only apart from the hp floors.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), bout = arg("bout", "t3"), out = arg("out", "f3_bl_" + bout), n = +arg("n", 24), every = +arg("every", 300);
const dir = path.join(HERE, "shots", out); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(__FFG3D__.match ? __FFG3D__.__test.endMatch() : 0, 1)`);
for (let i = 0; i < 40; i++) { await sleep(250); if (await p.eval(`!__FFG3D__.match && !__FFG3D__.bout`)) break; }
await sleep(800);
await p.eval(`(async () => { __FFG3D__.__test.menu('none'); await __FFG3D__.__test.startMatch(${JSON.stringify(bout)}); __BOT__.start(); return 1; })()`);
for (let i = 0; i < 120; i++) { await sleep(250); if (await p.eval(`!!(__FFG3D__.match && __FFG3D__.match.state === 'fight')`)) break; }
const log = [];
for (let k = 0; k < n; k++) {
  const r = await p.eval(`(() => {
    const G = __FFG3D__, m = G.match, b = G.bout; if (!m || !b) return null;
    m.player.hp = Math.max(m.player.hp, 80);
    const rec = [...b.actors.values()].find((r) => r.fighter.isBeast); if (!rec) return null;
    rec.fighter.hp = Math.max(rec.fighter.hp, 30);
    const a = rec.actor, f = a.visualFacing != null ? a.visualFacing : a.facing, s = Math.sin(f), c = Math.cos(f);
    const root = a.root.position, D = Math.max(3, (a.length || 2) * 1.7);
    const mid = { x: root.x, y: 0.7, z: root.z };
    const cam = G.camera, keep = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov };
    cam.position.set(mid.x + c * D, 1.0, mid.z - s * D); cam.fov = 35; cam.updateProjectionMatrix(); cam.lookAt(mid.x, mid.y, mid.z); cam.updateMatrixWorld(true);
    G.renderer.setRenderTarget(null); G.renderer.render(G.scene, cam);
    const url = G.renderer.domElement.toDataURL("image/jpeg", 0.8);
    cam.position.copy(keep.p); cam.quaternion.copy(keep.q); cam.fov = keep.fov; cam.updateProjectionMatrix();
    const act = a.current;
    return { url, clip: a.currentName, t: act ? +act.time.toFixed(2) : null, paused: act ? act.paused : null, ph: rec.fighter.phase, st: m.state };
  })()`);
  if (r) {
    fs.writeFileSync(path.join(dir, `${String(k).padStart(3, "0")}_${String(r.clip).replace(/\W+/g, "")}_${r.t}${r.paused ? "P" : ""}_${r.ph}.jpg`), Buffer.from(r.url.split(",")[1], "base64"));
    log.push([k, r.clip, r.t, r.paused, r.ph, r.st]);
  }
  await sleep(every);
}
await p.eval("__BOT__.stop()");
console.log(JSON.stringify(log));
p.close(); process.exit(0);
