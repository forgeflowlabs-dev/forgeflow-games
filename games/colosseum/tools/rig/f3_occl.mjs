// f3_occl.mjs (fix-3 lane): how often does the player's own shield hide the opponent from the camera?
// node f3_occl.mjs --bout=t2 [--seconds=25] [--kit=spatha,scutum] [--shots=1] [--off=1] [--cam=<CAM key or key.sub>=<value>, experiments, this page only] [--port=9333]
// Optionally buys + equips the kit first (throwaway rig profile), starts the bout with the rig bot, keeps
// both alive (hp floors), and every 150 ms projects the opponent's head, chest and hips into the camera and
// asks whether the line from the lens to each passes through the player's shield (its mesh's world bounding
// box, tested exactly against the segment). Reports the share of fight samples with head+chest hidden and
// the longest such stretch, plus camera readings. Screenshots every ~1 s with --shots=1 (shots/f3_occl_<bout>/).
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), bout = arg("bout", "t2"), secs = +arg("seconds", 25), kit = arg("kit", ""), shots = arg("shots", "0") === "1";
const tag = arg("tag", ""), off = arg("off", "0") === "1", cam = arg("cam", "");
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(__FFG3D__.match ? __FFG3D__.__test.endMatch() : 0, 1)`);
for (let i = 0; i < 40; i++) { await sleep(250); if (await p.eval(`!__FFG3D__.match && !__FFG3D__.bout`)) break; }
if (kit) {
  const r = await p.eval(`(() => { const T = __FFG3D__.__test; const out = [];
    for (const id of ${JSON.stringify(kit.split(","))}) { const kind = id === 'scutum' || id === 'parmula' ? 'shield' : 'weapon';
      try { out.push([id, T.buy(kind, id), T.equipItem(kind, id)]); } catch (e) { out.push([id, String(e)]); } }
    return out; })()`);
  console.log("kit", JSON.stringify(r).slice(0, 400));
}
await sleep(800);
// --off=1: the camera's shield-occlusion response disabled for this page (A/B baseline); --off=0 restores it
console.log("occl", await p.eval(`(async () => { const M = await import('/games/colosseum/runtime/view/bout.js'); M.CAM.occl.hold = ${off} ? 1e9 : 0.12; const c = ${JSON.stringify(cam)}; if (c) { const [k, v] = c.split('='); const [a, b] = k.split('.'); if (b) M.CAM[a][b] = +v; else M.CAM[a] = +v; } return [M.CAM.occl.hold, M.CAM.shoulder, M.CAM.lock.phi]; })()`));
await p.eval(`(async () => { __FFG3D__.__test.menu('none'); await __FFG3D__.__test.startMatch(${JSON.stringify(bout)}); __BOT__.start(); return 1; })()`);
for (let i = 0; i < 120; i++) { await sleep(250); if (await p.eval(`!!(__FFG3D__.match && __FFG3D__.match.state === 'fight')`)) break; }
const dir = path.join(HERE, "shots", `f3_occl_${bout}${tag}`);
if (shots) fs.mkdirSync(dir, { recursive: true });
const S = [];
const t0 = Date.now();
let k = 0;
while (Date.now() - t0 < secs * 1000) {
  const r = await p.eval(`(() => {
    const G = __FFG3D__, m = G.match, b = G.bout; if (!m || !b || m.state !== 'fight') return null;
    m.player.hp = Math.max(m.player.hp, 80);
    const pr = b.actors.get(m.player.id); if (!pr) return null;
    let tr = null, bd = 1e9;
    for (const r of b.actors.values()) { const f = r.fighter; if (f.team === m.player.team || !f.alive) continue; f.hp = Math.max(f.hp, 30); const d = Math.hypot(f.x - m.player.x, f.z - m.player.z); if (d < bd) { bd = d; tr = r; } }
    if (!tr) return null;
    const sh = pr.actor.kit && pr.actor.kit.shield && pr.actor.kit.shield.holder;
    if (!sh || !sh.visible) return { noShield: true };
    const V = G.camera.position.constructor, cam = G.camera.position.clone();
    // shield: its mesh's own box in its own frame (exact OBB test via the inverse matrix)
    let mesh = null; sh.traverse((o) => { if (!mesh && o.isMesh) mesh = o; });
    mesh.updateWorldMatrix(true, false);
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox, inv = mesh.matrixWorld.clone().invert();
    const hits = (P) => { const a = cam.clone().applyMatrix4(inv), c = P.clone().applyMatrix4(inv); let t0 = 0, t1 = 1; const d = c.clone().sub(a);
      for (const ax of ['x', 'y', 'z']) { if (Math.abs(d[ax]) < 1e-9) { if (a[ax] < bb.min[ax] || a[ax] > bb.max[ax]) return false; continue; }
        let u = (bb.min[ax] - a[ax]) / d[ax], w = (bb.max[ax] - a[ax]) / d[ax]; if (u > w) [u, w] = [w, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, w); if (t0 > t1) return false; } return true; };
    const ta = tr.actor, B = (n) => { const x = ta.bones && ta.bones.get && ta.bones.get('mixamorig' + n); return x ? new V().setFromMatrixPosition(x.matrixWorld) : null; };
    const head = B('Head') || new V(tr.fighter.x, 1.65, tr.fighter.z), chest = B('Spine2') || new V(tr.fighter.x, 1.3, tr.fighter.z), hips = B('Hips') || new V(tr.fighter.x, 0.95, tr.fighter.z);
    const cc = G.combatCam;
    return { h: hits(head), c: hits(chest), p: hits(hips), d: +bd.toFixed(2), blk: !!m.player.blocking, occl: cc && cc.info ? cc.info.occl : null, shoulder: cc && cc.info ? cc.info.shoulder : null };
  })()`);
  if (r) S.push(r);
  if (shots && r && k % 7 === 0) {
    const im = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 70, clip: { x: 0, y: 0, width: await p.eval('innerWidth'), height: await p.eval('innerHeight'), scale: 0.5 } });
    fs.writeFileSync(path.join(dir, `${String(k).padStart(3, '0')}_${r.h && r.c ? 'HID' : 'ok'}.jpg`), Buffer.from(im.data, 'base64'));
  }
  k++;
  await sleep(150);
}
await p.eval("__BOT__.stop()");
const T = S.filter((s) => !s.noShield);
const hid = T.map((s) => s.h && s.c);
let run = 0, best = 0; for (const x of hid) { run = x ? run + 1 : 0; best = Math.max(best, run); }
console.log(JSON.stringify({ bout, tag, off, samples: T.length, noShield: S.length - T.length, headChestHidden: T.length ? +(hid.filter(Boolean).length / T.length).toFixed(3) : null,
  anyHidden: T.length ? +(T.filter((s) => s.h || s.c || s.p).length / T.length).toFixed(3) : null, longestHiddenSamples: best, longestHiddenS: +(best * 0.15 + best * 0.02).toFixed(2),
  blockShare: T.length ? +(T.filter((s) => s.blk).length / T.length).toFixed(2) : null }));
p.close(); process.exit(0);
