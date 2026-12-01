// f3_overlap.mjs (fix-3 lane, 2026-11-30): does the animal's drawn body pass through the man?
// node f3_overlap.mjs --port=9333 --bout=c2 [--seconds=20] [--shots=1] [--off=1 = keep-out disabled, baseline]
// The rig bot fights the bout's animal; both are kept alive (hp floors) for --seconds. Every 200 ms the
// beast's skinned mesh is sampled (every 6th vertex) and the vertices inside the man's body column
// (within 0.20 m of the line through his hips, between 0.05 m and his chest height) are counted.
// Reports the share of samples with any vertex inside, the worst count, and the view push (rec.beastPush).
// With --shots=1 it also writes a screenshot every 1 s to shots/f3_ov_<bout>/. Read-only on the game
// except the hp floors (test only).
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), bout = arg("bout", "c2"), secs = +arg("seconds", 20), shots = arg("shots", "0") === "1", off = arg("off", "0") === "1";
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(__FFG3D__.match ? __FFG3D__.__test.endMatch() : 0, 1)`);
for (let i = 0; i < 40; i++) { await sleep(250); if (await p.eval(`!__FFG3D__.match && !__FFG3D__.bout`)) break; }
await sleep(1000);
await p.eval(`(async () => { __FFG3D__.__test.menu('none'); await __FFG3D__.__test.startMatch(${JSON.stringify(bout)}); __BOT__.start(); return 1; })()`);
for (let i = 0; i < 120; i++) { await sleep(250); if (await p.eval(`!!(__FFG3D__.match && __FFG3D__.match.state === 'fight')`)) break; }
const dir = path.join(HERE, "shots", `f3_ov_${bout}${off ? '_off' : ''}`);
if (shots) fs.mkdirSync(dir, { recursive: true });
const S = [];
const t0 = Date.now();
let k = 0;
while (Date.now() - t0 < secs * 1000) {
  const r = await p.eval(`(() => {
    const m = __FFG3D__.match, b = __FFG3D__.bout; if (!m || !b || m.state !== 'fight') return null;
    m.player.hp = Math.max(m.player.hp, 80);
    let br = null, pr = null;
    for (const r of b.actors.values()) { if (r.fighter.isBeast) br = r; else if (r.fighter === m.player) pr = r; }
    if (!br || !pr) return null;
    br.fighter.hp = Math.max(br.fighter.hp, 30);
    if (${off}) br.actor.bodyHalfW = null;   // --off=1: the keep-out disabled (baseline)
    const a = br.actor, V = a.root.position.constructor, v = new V();
    // the man's body: capsules along his skeleton (torso 0.16 m, limbs 0.10 m, head 0.12 m)
    pr.actor.root.updateMatrixWorld(true);
    const B = (n) => { const x = pr.actor.bones && pr.actor.bones.get('mixamorig' + n); return x ? new V().setFromMatrixPosition(x.matrixWorld) : null; };
    const segs = [['Hips', 'Spine2', 0.16], ['Spine2', 'Neck', 0.15], ['Neck', 'Head', 0.1], ['Head', 'HeadTop_End', 0.12],
      ['LeftUpLeg', 'LeftLeg', 0.1], ['LeftLeg', 'LeftFoot', 0.08], ['RightUpLeg', 'RightLeg', 0.1], ['RightLeg', 'RightFoot', 0.08],
      ['LeftArm', 'LeftForeArm', 0.08], ['LeftForeArm', 'LeftHand', 0.07], ['RightArm', 'RightForeArm', 0.08], ['RightForeArm', 'RightHand', 0.07]]
      .map(([p, q, r]) => [B(p), B(q), r]).filter((s) => s[0] && s[1]);
    const segD = (pt, A, C) => { const ab = C.clone().sub(A), t = Math.max(0, Math.min(1, pt.clone().sub(A).dot(ab) / Math.max(1e-9, ab.lengthSq()))); return pt.distanceTo(A.clone().addScaledVector(ab, t)); };
    a.model.updateMatrixWorld(true);
    let inside = 0, n = 0, zs = [];
    const inv = a.root.matrixWorld.clone().invert(), lv = new V();
    a.model.traverse((o) => { if (!o.isSkinnedMesh) return; const c = o.geometry.attributes.position.count; for (let i = 0; i < c; i += 6) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); n++;
      for (const [A, C, r] of segs) if (segD(v, A, C) < r) { inside++; lv.copy(v).applyMatrix4(inv); zs.push(+lv.z.toFixed(2)); break; } } });
    const d = Math.hypot(br.fighter.x - m.player.x, br.fighter.z - m.player.z);
    return { inside, n, d: +d.toFixed(2), push: br.beastPush || 0, pushMax: br.beastPushMax || 0, hw: a.bodyHalfW, ph: br.fighter.phase, zmax: zs.length ? Math.max(...zs) : null, zmin: zs.length ? Math.min(...zs) : null };
  })()`);
  if (r) S.push(r);
  if (shots && r && k % 5 === 0) {
    const vp = await p.eval('({ w: innerWidth, h: innerHeight })');
    const im = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 75, clip: { x: vp.w * 0.2, y: vp.h * 0.25, width: vp.w * 0.6, height: vp.h * 0.7, scale: 0.8 } });
    fs.writeFileSync(path.join(dir, `f_${String(k).padStart(3, '0')}_in${r.inside}.jpg`), Buffer.from(im.data, 'base64'));
  }
  k++;
  await sleep(200);
}
await p.eval("__BOT__.stop()");
const near = S.filter((s) => s.d < 2.5);
const hit = S.filter((s) => s.inside > 0);
console.log(JSON.stringify({ bout, off, samples: S.length, near: near.length, withInside: hit.length, shareInside: S.length ? +(hit.length / S.length).toFixed(3) : null,
  worstInside: Math.max(0, ...S.map((s) => s.inside)), meanPush: S.length ? +(S.reduce((a, s) => a + s.push, 0) / S.length).toFixed(3) : 0,
  pushMax: Math.max(0, ...S.map((s) => s.pushMax)), halfW: S[0] && S[0].hw, minD: Math.min(...S.map((s) => s.d)),
  insideZ: hit.map((s) => [s.inside, s.zmin, s.zmax, s.d, s.ph]).slice(0, 25) }));
p.close(); process.exit(0);
