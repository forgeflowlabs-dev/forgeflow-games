// Finish-3 lane: start j1 by the test hook, wait for the charge, and report each rider's lance
// direction against his horse's forward (deg) and the right-hand height above the saddle; shots.
// node fin3_lance.mjs --port=9334 --dir=shots/finish3/lance [--bout=j1]
import fs from "node:fs"; import path from "node:path"; import { page, sleep } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const p = await page(+arg("port", 9334)); const dir = arg("dir", "shots/finish3/lance"); fs.mkdirSync(dir, { recursive: true });
await p.eval(`__FFG3D__.__test.menu('none')`);
await p.eval(`__FFG3D__.__test.startMatch('${arg("bout", "j1")}')`);
const probe = `(() => { const B = __FFG3D__.bout, m = __FFG3D__.match; if (!B || !m || !m.joust) return null; const out = { st: m.state, js: m.joust.state, gap: +Math.abs(m.joust.riders.player.x - m.joust.riders.opponent.x).toFixed(2), r: {} };
  const V = (B.actors.values().next().value.actor.root.position.constructor);
  for (const [id, rec] of B.actors) { if (!rec.mounted) continue; const h = rec.lance; if (!h) continue; h.updateMatrixWorld(true);
    const e = h.matrixWorld.elements; const y = new V(e[4], e[5], e[6]).normalize(); const yaw = rec.actor.visualFacing; const f = new V(Math.sin(yaw), 0, Math.cos(yaw));
    const hp = new V(); h.getWorldPosition(hp); const rp = new V(); rec.actor.root.getWorldPosition(rp);
    let hand = null; rec.rider.model.traverse((o) => { if (!hand && o.isBone && /RightHand$/.test(o.name)) hand = o; }); const hw = new V(); if (hand) hand.getWorldPosition(hw);
    let sh = null; rec.rider.model.traverse((o) => { if (!sh && o.isBone && /RightArm$/.test(o.name)) sh = o; }); const sw = new V(); if (sh) sh.getWorldPosition(sw);
    out.r[id] = { fwdDeg: +(Math.acos(Math.max(-1, Math.min(1, y.dot(f)))) * 180 / Math.PI).toFixed(1), pitchDeg: +(Math.asin(y.y) * 180 / Math.PI).toFixed(1), holdY: +hp.y.toFixed(2), handY: +hw.y.toFixed(2), shoulderY: +sw.y.toFixed(2), handFwd: +((hw.x - sw.x) * f.x + (hw.z - sw.z) * f.z).toFixed(2), dismounted: !!rec.dismounted }; }
  return out; })()`;
const log = []; let shots = 0;
for (let i = 0; i < 3000 && shots < 12; i++) {
  const s = await p.eval(probe);
  if (s && s.js === "charge") {
    log.push(s);
    if ((s.gap < 30 && shots < 4) || (s.gap < 10 && shots < 12)) { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 75 }); fs.writeFileSync(path.join(dir, `c_${String(shots).padStart(2, "0")}_gap${s.gap}.jpg`), Buffer.from(r.data, "base64")); shots++; }
  }
  await sleep(40);
}
fs.writeFileSync(path.join(dir, "lance.json"), JSON.stringify(log, null, 0));
console.log(JSON.stringify(log.filter((_, i) => i % 8 === 0).slice(0, 12)));
p.close(); process.exit(0);
