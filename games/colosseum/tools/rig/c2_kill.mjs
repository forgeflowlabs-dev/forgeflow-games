// c2_kill.mjs: critic-2 copy of la_kill.mjs (writes shots/c2_kill_<bout>/, adds fight frames every 0.5 s). Read-only on the game.
// node la_kill.mjs --port=9333 --bout=t3
// Lane A (2026-11-30): the rig bot fights the bout's animal; once they meet, the animal's hp is cut to 1 (and
// the player's kept up) so the kill comes quickly. After the kill the body is photographed at +1.5 s and +6 s
// (shots/la_kill_<bout>/) and its clip state printed: does the corpse lie on the sand and stay there?
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), bout = arg("bout", "t3");
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(__FFG3D__.match ? __FFG3D__.__test.endMatch() : 0, 1)`);
for (let i = 0; i < 40; i++) { await sleep(250); if (await p.eval(`!__FFG3D__.match && !__FFG3D__.bout`)) break; }
await sleep(1500);
console.log(JSON.stringify(await p.eval(`(async () => { __FFG3D__.__test.menu('none'); const r = await __FFG3D__.__test.startMatch(${JSON.stringify(bout)}); __BOT__.start(); return r; })()`)));
let r = null;
for (let i = 0; i < 160; i++) {
  await sleep(250);
  r = await p.eval(`(()=>{const m=__FFG3D__.match; const b=m&&m.combat&&m.combat.fighters.find(f=>f.isBeast); if(b&&!b.alive) return 'dead'; if(!m||m.state!=='fight') return 'wait:'+(m&&m.state); if(!b) return 'nobeast'; if(Math.hypot(b.x-m.player.x,b.z-m.player.z)<2.6){ b.hp=Math.min(b.hp,1); } m.player.hp=Math.max(m.player.hp,60); return 'alive'})()`);
  if (i % 8 === 0) console.log(i, r);
  if (r === 'alive' && i % 2 === 0) { const d = path.join(HERE, 'shots', `c2_kill_${bout}`); fs.mkdirSync(d, { recursive: true }); const vp = await p.eval('({ w: innerWidth, h: innerHeight })'); const im = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 75, clip: { x: vp.w * 0.2, y: vp.h * 0.25, width: vp.w * 0.6, height: vp.h * 0.7, scale: 0.8 } }); fs.writeFileSync(path.join(d, `fight_${String(i).padStart(3, '0')}.jpg`), Buffer.from(im.data, 'base64')); }
  if (r === "dead") break;
}
console.log("animal:", r);
await p.eval("__BOT__.stop()");
const state = () => p.eval(`(()=>{const r=[...__FFG3D__.bout.actors.values()].find(r=>r.fighter.isBeast); if(!r) return 'gone'; const a=r.actor; a.model.updateMatrixWorld(true);
  const V=a.root.position.constructor, v=new V(); let hi=-1e9; a.model.traverse(o=>{ if(!o.isSkinnedMesh) return; const n=o.geometry.attributes.position.count; for(let i=0;i<n;i+=5){ o.getVertexPosition(i,v); v.applyMatrix4(o.matrixWorld); if(v.y>hi) hi=v.y; } });
  return {dead:a.dead, playing:a.currentName, t:a.current&&+a.current.time.toFixed(2), dur:a.current&&+a.current.getClip().duration.toFixed(2), running:a.current&&a.current.isRunning(), noseShift:a.noseShift, topY:+hi.toFixed(2), match:__FFG3D__.match&&__FFG3D__.match.state}; })()`);
const look = (tag) => {
  const out = execFileSync(process.execPath, [path.join(HERE, "la_look.mjs"), `--port=${port}`, `--out=c2_kill_${bout}`, "--who=beast", "--views=side,wide,top"], { encoding: "utf8" });
  for (const v of ["side", "wide", "top"]) {
    const f = path.join(HERE, "shots", `c2_kill_${bout}`, `beast_${v}.jpg`);
    if (fs.existsSync(f)) fs.renameSync(f, f.replace(".jpg", `_${tag}.jpg`));
  }
  return out.trim().slice(0, 100);
};
await sleep(1500);
console.log("t+1.5", JSON.stringify(await state())); look("t1");
await sleep(3500);
console.log("t+6", JSON.stringify(await state())); look("t2");
p.close(); process.exit(0);
