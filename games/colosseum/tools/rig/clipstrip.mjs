// node clipstrip.mjs --port=9555 --clip=death [--fracs=0,0.25,0.5,0.75,1] [--facing=1.57] [--dead] [--label=x]
//
// Freeze the title fighter (actors.player) at chosen fractions of one clip and
// photograph each pose, cropped around the body, into shots/strip/<label>_<i>.jpg.
// Uses the game's own Actor: playOnce() then the action is parked at the time
// with timeScale 0, so the per-frame procedural layers (guard, sword, spine,
// triumph) run on it exactly as in play. --dead calls actor.die() instead, so
// the corpse rules apply. Prints head height and sword-hand position per frame.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const port = +arg("port", 9333), clip = arg("clip", "death"), label = arg("label", clip);
const fracs = String(arg("fracs", "0,0.2,0.4,0.6,0.8,1")).split(",").map(Number);
const facing = +arg("facing", Math.PI / 2);
const p = await page(port);
const J = JSON.stringify;
await p.eval(`(() => { const T = __FFG3D__.__test; T.menu('none'); T.placeActor('player', 0, 0, ${facing}); T.setCamera(0, 0.10, 5.0); return 1; })()`);
const out = path.join(HERE, "shots", "strip"); fs.mkdirSync(out, { recursive: true });
const rows = [];
for (let i = 0; i < fracs.length; i++) {
  const r = await p.eval(`(async () => { const G = __FFG3D__, a = G.actors.player, V = G.camera.position.constructor;
    a.dead = false; a.triumph = false;
    if (${J(!!arg("dead"))} && ${J(clip)} === "death") a.die({ fade: 0 }); else a.playOnce(${J(clip)}, { then: null, fade: 0 });
    a.mixer.stopAllAction(); const act = a.current; act.reset(); act.setLoop(2200, 1); act.clampWhenFinished = true; act.play();
    act.setEffectiveWeight(1); const d = act.getClip().duration; act.time = Math.min(d - 1e-4, ${fracs[i]} * d); act.timeScale = 0;
    if (${J(!!arg("triumph"))}) a.triumph = true;
    await new Promise((res) => setTimeout(res, 450));
    a.model.updateWorldMatrix(true, true);
    const bone = (re) => { let b = null; a.model.traverse((o) => { if (!b && o.isBone && re.test(o.name)) b = o; }); return b; };
    const h = bone(/^Head$/i).getWorldPosition(new V()), hand = bone(/^RightHand$/i).getWorldPosition(new V()).sub(a.root.position);
    const c = Math.cos(-a.visualFacing), s = Math.sin(-a.visualFacing);
    const q = a.root.position.clone(); q.y = 1.0; q.project(G.camera);
    return { frac: ${fracs[i]}, t: +act.time.toFixed(2), headY: +h.y.toFixed(2), handFwd: +(hand.x * s + hand.z * c).toFixed(2), handUp: +hand.y.toFixed(2),
      sx: (q.x * .5 + .5) * innerWidth, sy: (1 - (q.y * .5 + .5)) * innerHeight }; })()`);
  rows.push(r);
  const w = 520, h = 620;
  const shot = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80, clip: { x: Math.max(0, r.sx - w / 2), y: Math.max(0, r.sy - h * 0.55), width: w, height: h, scale: 0.8 } });
  fs.writeFileSync(path.join(out, `${label}_${i}.jpg`), Buffer.from(shot.data, "base64"));
}
await p.eval(`(() => { const a = __FFG3D__.actors.player; a.dead = false; a.triumph = false; a.mixer.stopAllAction(); a.currentName = null; a.current = null; a.play("idle"); return 1; })()`);
console.log(J(rows.map(({ sx, sy, ...k }) => k)));
p.close(); process.exit(0);
