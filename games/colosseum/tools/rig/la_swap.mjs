// node la_swap.mjs --port=9333 --bout=g1 --out=la_swap
// Lane A (2026-11-30): a side swap, forced. In a running duel (rig bot stopped, mouse untouched) the
// opponent is moved to the far side of the player (behind him, 1.4 m away), as when two men trade places;
// the screen is photographed at 0, 0.15, 0.3, 0.5, 0.75, 1.0 and 1.5 s after, with the camera's off-axis
// angle and lock state at each frame: does the rig swing round behind the player, and smoothly?
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), bout = arg("bout", "g1"), out = arg("out", "la_swap");
const dir = path.join(HERE, "shots", out); fs.mkdirSync(dir, { recursive: true });
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
if (await p.eval("!!__FFG3D__.match")) {
  await p.eval("__FFG3D__.__test.endMatch()");
  for (let i = 0; i < 40; i++) { await sleep(250); if (await p.eval("!__FFG3D__.match && !__FFG3D__.bout")) break; }
  await sleep(1200);
}
await p.eval(`(async () => { __FFG3D__.__test.menu('none'); await __FFG3D__.__test.startMatch(${JSON.stringify(bout)}); __BOT__.start(); return 1; })()`);
for (let i = 0; i < 200; i++) {
  await sleep(200);
  const d = await p.eval(`(() => { const m = __FFG3D__.match; if (!m || m.state !== "fight") return null; const t = m.combat.hostilesTo(m.player.team)[0]; return Math.hypot(t.x - m.player.x, t.z - m.player.z); })()`);
  if (d != null && d < 2.2) break;
}
await sleep(1500);
await p.eval("__BOT__.stop()");
await sleep(1200);                      // settle behind him first
const info = () => p.eval(`(() => { const G = __FFG3D__, cc = G.combatCam; return { off: cc.info.offAxisDeg, lock: cc.info.locking, assist: cc.info.assisting }; })()`);
const vp = await p.eval("({ w: innerWidth, h: innerHeight })");
const snap = async (name) => {
  const img = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 72, clip: { x: 0, y: 0, width: vp.w, height: vp.h, scale: 0.5 } });
  fs.writeFileSync(path.join(dir, name), Buffer.from(img.data, "base64"));
};
const log = [];
log.push({ t: "before", ...(await info()) }); await snap("00_before.jpg");
// the swap: the opponent goes to the player's far side (behind his back)
await p.eval(`(() => { const m = __FFG3D__.match, pl = m.player, t = m.combat.hostilesTo(pl.team)[0];
  const bx = t.x - pl.x, bz = t.z - pl.z, L = Math.hypot(bx, bz) || 1;
  t.x = pl.x - bx / L * 1.4; t.z = pl.z - bz / L * 1.4; t.facing = Math.atan2(pl.x - t.x, pl.z - t.z); return 1; })()`);
const t0 = Date.now();
let k = 1;
for (const at of [0, 150, 300, 500, 750, 1000, 1500]) {
  const wait = at - (Date.now() - t0); if (wait > 0) await sleep(wait);
  log.push({ t: at, ...(await info()) });
  await snap(`${String(k++).padStart(2, "0")}_t${at}.jpg`);
}
fs.writeFileSync(path.join(dir, "log.json"), JSON.stringify(log, null, 1));
console.log(JSON.stringify(log));
p.close(); process.exit(0);
