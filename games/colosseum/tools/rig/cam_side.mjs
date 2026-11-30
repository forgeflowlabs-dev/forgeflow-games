// node cam_side.mjs [--port=N] [--bout=t2] [--seconds=40]
// Camera-side check: over a bout played by the rig bot with the mouse untouched,
// how often is the locked opponent NEARER the lens than the player (i.e. the
// camera is on the wrong side and the player is seen from the front)?
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), bout = arg("bout", "t2"), seconds = +arg("seconds", 40);
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
await p.eval("__BOT__.start()");
let n = 0, wrong = 0, longest = 0, run = 0; const t0 = Date.now();
while ((Date.now() - t0) / 1000 < seconds) {
  await sleep(100);
  const s = await p.eval(`(() => { const G = __FFG3D__, m = G.match; if (!m || m.state !== "fight" || !m.player) return null;
    const pl = m.player, foes = m.combat.hostilesTo(pl.team).filter((f) => f.alive); if (!foes.length || !pl.alive) return null;
    let t = foes[0], bd = 1e9; for (const f of foes) { const d = Math.hypot(f.x - pl.x, f.z - pl.z); if (d < bd) { bd = d; t = f; } }
    const c = G.camera.position; return { dT: Math.hypot(t.x - c.x, t.z - c.z), dP: Math.hypot(pl.x - c.x, pl.z - c.z) }; })()`);
  if (!s) { if (n > 20) break; continue; }
  n++; if (s.dT < s.dP - 0.25) { wrong++; run++; longest = Math.max(longest, run); } else run = 0;
}
await p.eval("__BOT__.stop()");
console.log(JSON.stringify({ bout, samples: n, wrongSide: wrong, pct: n ? +(100 * wrong / n).toFixed(1) : null, longestRunSeconds: +(longest * 0.1).toFixed(1) }));
p.close(); process.exit(0);
