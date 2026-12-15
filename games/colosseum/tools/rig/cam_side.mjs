// node cam_side.mjs [--port=N] [--bout=t2] [--seconds=40 | --seconds=0 (the whole duel)] [--runs=1] [--shots=<label>]
// Camera-side check: over a bout played by the rig bot with the mouse untouched,
//  - how often is the locked opponent NEARER the lens than the player (i.e. the
//    camera is on the wrong side and the player is seen from the front)?
//  - (2026-11-30, lock-on) the OFF-AXIS angle: between the camera's forward and
//    the player -> target bearing, every rendered frame of the fight; its
//    distribution, the share within 35 deg, the longest run past 35 deg, and
//    how fast the view turned (deg/s per frame: the "snap" check), plus how
//    often the lock-on engaged.
// --shots=<label>: photographs shots/<label>/ whenever a lock engages (the
// frame it engaged, +0.25 s, +0.5 s): what a side swap looks like.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), bout = arg("bout", "t2"), seconds = +arg("seconds", 40), runs = +arg("runs", 1);
const shots = arg("shots", null);
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
// per-frame recorder (in the page): camera yaw, off-axis, wrong side, lock state
await p.eval(`(() => {
  const R = window.__CAMREC__ = window.__CAMREC__ || {};
  R.rows = []; R.on = false; R.locks = 0; R.lastLock = false; R.lockTimes = [];
  if (R.raf) cancelAnimationFrame(R.raf);
  const tick = () => {
    R.raf = requestAnimationFrame(tick);
    if (!R.on) return;
    const G = __FFG3D__, m = G.match; if (!m || m.state !== "fight" || !m.player || !m.player.alive) return;
    const pl = m.player, foes = m.combat.hostilesTo(pl.team).filter((f) => f.alive); if (!foes.length) return;
    const cc = G.combatCam, id = cc.targetId;
    let t = foes.find((f) => f.id === id) || null;
    if (!t) { let bd = 1e9; for (const f of foes) { const d = Math.hypot(f.x - pl.x, f.z - pl.z); if (d < bd) { bd = d; t = f; } } }
    const c = G.camera.position, e = G.camera.matrixWorld.elements;
    const fx = -e[8], fz = -e[10];                      // camera forward (world, horizontal)
    const camYaw = Math.atan2(fx, fz), bearing = Math.atan2(t.x - pl.x, t.z - pl.z);
    const off = Math.abs(Math.atan2(Math.sin(camYaw - bearing), Math.cos(camYaw - bearing))) * 180 / Math.PI;
    const dT = Math.hypot(t.x - c.x, t.z - c.z), dP = Math.hypot(pl.x - c.x, pl.z - c.z);
    const lk = !!(cc.info && cc.info.locking);
    if (lk && !R.lastLock) { R.locks++; R.lockTimes.push(performance.now()); }
    R.lastLock = lk;
    R.rows.push([performance.now(), +camYaw.toFixed(4), +off.toFixed(1), dT < dP - 0.25 ? 1 : 0, lk ? 1 : 0, +Math.hypot(t.x - pl.x, t.z - pl.z).toFixed(2)]);
  };
  R.raf = requestAnimationFrame(tick);
  return 1;
})()`);
const all = [];
let shotN = 0;
for (let run = 0; run < runs; run++) {
  if (await p.eval("!!__FFG3D__.match")) {
    await p.eval("__FFG3D__.__test.endMatch()");
    for (let i = 0; i < 40; i++) { await sleep(250); if (await p.eval("!__FFG3D__.match && !__FFG3D__.bout")) break; }
    await sleep(1200);
  }
  await p.eval(`(async () => { __FFG3D__.__test.menu('none'); await __FFG3D__.__test.startMatch(${JSON.stringify(bout)}); __BOT__.start(); __CAMREC__.rows = []; __CAMREC__.on = true; return 1; })()`);
  const t0 = Date.now();
  let seen = false, lastLocks = 0;
  for (;;) {
    await sleep(100);
    const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'");
    if (st === "fight") seen = true;
    if (seen && st !== "fight") break;
    if (seconds > 0 && (Date.now() - t0) / 1000 > seconds + 12) break;
    if ((Date.now() - t0) / 1000 > 240) break;
    if (shots && shotN < 12) {
      const L = await p.eval("__CAMREC__.locks");
      if (L > lastLocks) {
        lastLocks = L;
        const dir = path.join(HERE, "shots", shots); fs.mkdirSync(dir, { recursive: true });
        for (const dt of [0, 250, 250]) {
          if (dt) await sleep(dt);
          const vp = await p.eval("({ w: innerWidth, h: innerHeight })");
          const img = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 70, clip: { x: 0, y: 0, width: vp.w, height: vp.h, scale: 0.5 } });
          fs.writeFileSync(path.join(dir, `lock${String(shotN).padStart(2, "0")}_${dt ? "b" : "a"}${Date.now() % 1000}.jpg`), Buffer.from(img.data, "base64"));
        }
        shotN++;
      }
    }
  }
  await p.eval("(__BOT__.stop(), __CAMREC__.on = false, 1)");
  const rows = await p.eval("__CAMREC__.rows");
  const locks = await p.eval("__CAMREC__.locks");
  all.push({ rows, locks });
}
// statistics over every fight frame of every run
const rows = all.flatMap((r) => r.rows);
const n = rows.length;
const offs = rows.map((r) => r[2]).sort((a, b) => a - b);
const pct = (q) => (n ? offs[Math.min(n - 1, Math.floor(q * n))] : null);
const within35 = rows.filter((r) => r[2] <= 35).length;
const wrong = rows.filter((r) => r[3]).length;
let longest = 0, run = 0, runStart = 0, longestWrong = 0, wrun = 0, wStart = 0;
const rates = [];
for (let i = 0; i < n; i++) {
  const r = rows[i];
  if (r[2] > 35) { if (!run) runStart = r[0]; run = 1; longest = Math.max(longest, r[0] - runStart); } else run = 0;
  if (r[3]) { if (!wrun) wStart = r[0]; wrun = 1; longestWrong = Math.max(longestWrong, r[0] - wStart); } else wrun = 0;
  if (i > 0 && r[0] - rows[i - 1][0] > 1 && r[0] - rows[i - 1][0] < 100) {
    const dy = Math.abs(Math.atan2(Math.sin(r[1] - rows[i - 1][1]), Math.cos(r[1] - rows[i - 1][1])));
    rates.push(dy / ((r[0] - rows[i - 1][0]) / 1000) * 180 / Math.PI);
  }
}
rates.sort((a, b) => a - b);
const rp = (q) => (rates.length ? +rates[Math.min(rates.length - 1, Math.floor(q * rates.length))].toFixed(0) : null);
const hist = {};
for (const o of offs) { const b = o < 15 ? "0-15" : o < 25 ? "15-25" : o < 35 ? "25-35" : o < 60 ? "35-60" : o < 90 ? "60-90" : o < 135 ? "90-135" : "135-180"; hist[b] = (hist[b] || 0) + 1; }
for (const k of Object.keys(hist)) hist[k] = +(100 * hist[k] / n).toFixed(1);
console.log(JSON.stringify({
  bout, runs, frames: n, seconds: n ? +((rows.reduce((a, r, i) => a + (i ? Math.min(100, r[0] - rows[i - 1][0]) : 0), 0)) / 1000).toFixed(1) : 0,
  within35pct: n ? +(100 * within35 / n).toFixed(1) : null,
  offAxisDeg: { p50: pct(0.5), p90: pct(0.9), p95: pct(0.95), max: n ? offs[n - 1] : null }, offAxisHistPct: hist,
  longestOver35s: +(longest / 1000).toFixed(2),
  wrongSidePct: n ? +(100 * wrong / n).toFixed(1) : null, longestWrongSideS: +(longestWrong / 1000).toFixed(2),
  locks: all.reduce((a, r) => a + r.locks, 0),
  viewTurnDegPerS: { p50: rp(0.5), p95: rp(0.95), p99: rp(0.99), max: rp(1) },
}));
p.close(); process.exit(0);
