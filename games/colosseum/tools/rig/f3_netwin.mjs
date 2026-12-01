// f3_netwin.mjs (fix-3 lane): the winner after the kill -- net shed? standing clear of the corpse?
// node f3_netwin.mjs --bout=g4 [--net=1] [--port=9333]
// The rig bot fights; the player is kept alive. With --net=1 the opponent's hp is cut to 1 only once the
// player is netted (so he wins while caught, the critic's g4 case); otherwise as soon as they meet.
// After the kill: screenshots at +0.5, +2, +4, +7 s (shots/f3_win_<bout>/) and, each time, whether the
// net drape is still on the winner, where it is, the victor's offset from his sim mark, and the
// smallest distance from his feet to any low bone of a corpse.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), bout = arg("bout", "g4"), wantNet = arg("net", "0") === "1";
const dir = path.join(HERE, "shots", `f3_win_${bout}`); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(__FFG3D__.match ? __FFG3D__.__test.endMatch() : 0, 1)`);
for (let i = 0; i < 40; i++) { await sleep(250); if (await p.eval(`!__FFG3D__.match && !__FFG3D__.bout`)) break; }
await sleep(800);
await p.eval('window.__NW__ = 0');
await p.eval(`(async () => { __FFG3D__.__test.menu('none'); await __FFG3D__.__test.startMatch(${JSON.stringify(bout)}); __BOT__.start(); return 1; })()`);
for (let i = 0; i < 120; i++) { await sleep(250); if (await p.eval(`!!(__FFG3D__.match && __FFG3D__.match.state === 'fight')`)) break; }
let st = null, netted = false;
for (let i = 0; i < 400; i++) {
  await sleep(150);
  st = await p.eval(`(() => { const m = __FFG3D__.match; if (!m) return 'nomatch'; if (m.state !== 'fight') return m.state;
    m.player.hp = Math.max(m.player.hp, 60);
    const foes = m.combat.fighters.filter((f) => f.team !== m.player.team && f.alive);
    if (!foes.length) return 'won';
    const near = foes.some((f) => Math.hypot(f.x - m.player.x, f.z - m.player.z) < 2.4);
    // (test only: after ~20 s with no catch, the catch is forced -- netT set as the sim's own net hit would)
    if (${wantNet} && near && !(m.player.netT > 0) && (window.__NW__ = (window.__NW__ || 0) + 1) > 130) m.player.netT = 3.0;
    const caught = m.player.netT > 0;
    if (${wantNet} ? caught : near) for (const f of foes) f.hp = Math.min(f.hp, 1);
    return caught ? 'caught' : 'fight'; })()`);
  if (st === 'caught') netted = true;
  if (st !== 'fight' && st !== 'caught') break;
}
console.log("state after fight:", st, "player was netted:", netted);
await p.eval("__BOT__.stop()");
const probe = () => p.eval(`(() => { const G = __FFG3D__, b = G.bout, m = G.match; if (!b) return null;
  const pr = b.actors.get(m.player.id); const a = pr && pr.actor; if (!a) return null;
  const d = a._drape; let dr = null;
  if (d) { const V = a.root.position.constructor, w = new V(); d.getWorldPosition(w); dr = { visible: d.visible, onHim: d.parent === a.root, y: +w.y.toFixed(2), sy: +d.scale.y.toFixed(3), dist: +Math.hypot(w.x - a.root.position.x, w.z - a.root.position.z).toFixed(2) }; }
  let minD = 9; const V = a.root.position.constructor, v = new V();
  for (const o of b.actors.values()) { if (o.fighter.alive) continue; o.actor.model.updateMatrixWorld(true); o.actor.model.traverse((x) => { if (!x.isBone) return; v.setFromMatrixPosition(x.matrixWorld); if (v.y < 0.7) minD = Math.min(minD, Math.hypot(v.x - a.root.position.x, v.z - a.root.position.z)); }); }
  return { state: m.state, netT: +(m.player.netT || 0).toFixed(2), drape: dr, triumph: a.triumph, clear: pr.victorClear || null, minCorpseBoneD: +minD.toFixed(2) }; })()`);
const t0 = Date.now();
for (const at of [500, 2000, 4000, 7000]) {
  while (Date.now() - t0 < at) await sleep(50);
  const r = await probe();
  const im = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 75, clip: { x: 0, y: 0, width: await p.eval("innerWidth"), height: await p.eval("innerHeight"), scale: 0.6 } });
  fs.writeFileSync(path.join(dir, `t${at}.jpg`), Buffer.from(im.data, "base64"));
  console.log(at, JSON.stringify(r));
}
p.close(); process.exit(0);
