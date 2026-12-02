// node nf_intro.mjs --port=9334 --bout=v1 [--w=1536 --h=798] [--phone] [--label=<dir>] [--every=0.3]
// New-fight lane (2026-12-01): THE OPENING SHOT, from the bout's first frame to its first FIGHT frame,
// in held real-play frames (boot.js FRAME_HOLD: two sim ticks per drawn frame, every frame drawn by the
// shipped pipeline). Every frame records the lens (fov, position, yaw/pitch) and, for every body on
// the sand, its screen box (feet to crown, CSS px) and whether it is inside the view and above the
// intro card; a picture is taken every `--every` s. The viewport is pinned (Emulation) at W x H.
// Out: shots/new_fight/runs/<label>/i_###.jpg + intro.json (per frame + summary: lens jumps, the
// player's man off screen, the men's centre, their size, under the card).
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const flag = (k) => process.argv.includes(`--${k}`);
const port = +arg("port", 9334), bout = arg("bout", "v1"), phone = flag("phone");
const W = +arg("w", phone ? 844 : 1536), H = +arg("h", phone ? 390 : 798), every = +arg("every", 0.3);
const label = arg("label", `intro_${bout}_${W}x${H}`);
const dir = path.join(HERE, "shots", "new_fight", "runs", label); fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) if (/^i_\d+\.jpg$/.test(f)) fs.unlinkSync(path.join(dir, f));
const p = await page(port);
const errs = [];
await p.send("Runtime.enable");
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push("[error] " + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: phone, screenWidth: W, screenHeight: H });
await p.eval("(window.dispatchEvent(new Event('resize')), 1)");
await sleep(400);
// the per-frame recorder (installed on FRAME_HOLD.onFrame)
await p.eval(`(() => {
  const G = window.__FFG3D__;
  window.__NFI__ = { rows: [] };
  G.__test.hold.onFrame = (steps) => {
    const m = G.match, b = G.bout, cam = G.camera;
    if (!m || !b || !cam) return;
    const V = (x, y, z) => { const v = cam.position.clone().set(x, y, z).project(cam); return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight, v.z]; };
    const men = [];
    for (const [id, rec] of b.actors) {
      const a = rec.actor, f = rec.fighter;
      if (!a || !f || !f.alive) continue;
      const P = a.root ? a.root.position : a.pos;
      const h = rec.mounted ? 2.9 : f.isBeast ? 1.1 : 1.85;
      const lo = V(P.x, P.y, P.z), hi = V(P.x, P.y + h, P.z);
      men.push({ id, team: f.team, beast: !!f.isBeast, feet: lo.map((x, i) => +x.toFixed(i === 2 ? 5 : 1)), crown: hi.map((x, i) => +x.toFixed(i === 2 ? 5 : 1)) });
    }
    const card = document.querySelector("#hd-intro .hd-band");
    const cr = card && card.getBoundingClientRect();
    const op = card ? +getComputedStyle(document.querySelector("#hd-intro")).opacity : 0;
    const d = new cam.position.constructor(); cam.getWorldDirection(d);
    window.__NFI__.rows.push({ t: +m.time.toFixed(3), state: m.state, st: +m.stateT.toFixed(3), steps, fov: +cam.fov.toFixed(3),
      cam: [+cam.position.x.toFixed(3), +cam.position.y.toFixed(3), +cam.position.z.toFixed(3)], yaw: +Math.atan2(d.x, d.z).toFixed(4), pitch: +Math.asin(-d.y).toFixed(4),
      men, card: cr && cr.height > 4 ? { top: +cr.top.toFixed(1), bottom: +cr.bottom.toFixed(1), op } : null, intro: G.combatCam && G.combatCam.info ? G.combatCam.info.intro || null : null });
  };
  return 1;
})()`);
await p.eval(`(__FFG3D__.__test.hold.on = true, __FFG3D__.__test.hold.steps = 0, __FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}).then(() => 1))`);
const shots = [];
let nextShot = 0, guard = 0;
for (;;) {
  const r = await p.eval(`(async () => { const H = __FFG3D__.__test.hold; const d0 = H.drawn; H.steps = 2; for (let k = 0; k < 400 && H.drawn === d0; k++) await new Promise((r) => setTimeout(r, 2)); const m = __FFG3D__.match; const R = __NFI__.rows; return m ? { s: m.state, t: m.time, n: R.length } : null; })()`);
  if (!r) { if (++guard > 200) break; await sleep(20); continue; }
  if (r.t >= nextShot - 1e-6) {
    await sleep(25);
    const shot = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 74 });
    const name = `i_${String(shots.length).padStart(3, "0")}.jpg`;
    fs.writeFileSync(path.join(dir, name), Buffer.from(shot.data, "base64"));
    shots.push({ name, t: +r.t.toFixed(3), state: r.s, row: r.n - 1 });
    nextShot += every;
  }
  if (r.s === "fight") { // the first fight frame: one more picture, then stop
    if (shots[shots.length - 1].state !== "fight") {
      const shot = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 74 });
      const name = `i_${String(shots.length).padStart(3, "0")}.jpg`;
      fs.writeFileSync(path.join(dir, name), Buffer.from(shot.data, "base64"));
      shots.push({ name, t: +r.t.toFixed(3), state: r.s, row: r.n - 1, first_fight: true });
    }
    break;
  }
  if (r.t > 20) break;
}
// (only the held frames: one per two sim ticks; frame 0 is the cut from the menu into the bout)
const rows = (await p.eval("__NFI__.rows")).filter((r) => r.steps > 0);
await p.eval("(__FFG3D__.__test.hold.on = false, __FFG3D__.__test.hold.onFrame = null, 1)");
await p.send("Emulation.clearDeviceMetricsOverride");
await p.eval("(window.dispatchEvent(new Event('resize')), 1)");
// ---- summary ----
const S = { bout, W, H, frames: rows.length, maxFovStep: 0, maxFovStepAt: null, maxYawStepDeg: 0, maxYawStepAt: null, maxCamStepM: 0, maxCamStepAt: null,
  playerOff: 0, anyOff: 0, underCard: 0, cardFrames: 0, centre: [], sizePx: [] };
for (let i = 1; i < rows.length; i++) {
  const a = rows[i - 1], b = rows[i];
  if (a.t < 0.1 || b.t <= a.t) continue;   // (the cut from the menu / the last bout into this one)
  const df = Math.abs(b.fov - a.fov); if (df > S.maxFovStep) { S.maxFovStep = +df.toFixed(3); S.maxFovStepAt = b.t; }
  const dy = Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw))) * 180 / Math.PI; if (dy > S.maxYawStepDeg) { S.maxYawStepDeg = +dy.toFixed(2); S.maxYawStepAt = b.t; }
  const dc = Math.hypot(b.cam[0] - a.cam[0], b.cam[1] - a.cam[1], b.cam[2] - a.cam[2]); if (dc > S.maxCamStepM) { S.maxCamStepM = +dc.toFixed(3); S.maxCamStepAt = b.t; }
}
for (const r of rows) {
  const vis = (m) => { const xs = [m.feet[0], m.crown[0]], ys = [m.feet[1], m.crown[1]]; return m.feet[2] < 1 && Math.max(...xs) > 0 && Math.min(...xs) < W && Math.max(...ys) > 0 && Math.min(...ys) < H; };
  const pl = r.men.find((m) => m.id === "player");
  if (pl && !vis(pl)) S.playerOff++;
  if (r.men.some((m) => !vis(m))) S.anyOff++;
  if (r.card && r.card.op > 0.5) { S.cardFrames++; if (r.men.some((m) => Math.max(m.feet[1], m.crown[1]) > r.card.top)) S.underCard++; }
}
// per picture: the men's centre (x as a share of the width) and their height on screen
for (const s of shots) {
  let r = null; for (const x of rows) if (!r || Math.abs(x.t - s.t) < Math.abs(r.t - s.t)) r = x;
  if (!r || !r.men.length) continue;
  const xs = r.men.flatMap((m) => [m.feet[0], m.crown[0]]), ys = r.men.flatMap((m) => [m.feet[1], m.crown[1]]);
  s.centreX = +(((Math.min(...xs) + Math.max(...xs)) / 2) / W).toFixed(3);
  s.spanX = +((Math.max(...xs) - Math.min(...xs)) / W).toFixed(3);
  s.manPx = r.men.filter((m) => !m.beast).map((m) => +Math.abs(m.feet[1] - m.crown[1]).toFixed(0));
  s.fov = r.fov; s.card = r.card;
  s.men = r.men.map((m) => ({ id: m.id, x: +(m.feet[0] / W).toFixed(3), yFeet: +(m.feet[1] / H).toFixed(3), yCrown: +(m.crown[1] / H).toFixed(3) }));
}
fs.writeFileSync(path.join(dir, "intro.json"), JSON.stringify({ summary: S, shots, rows, errs }, null, 0));
console.log(JSON.stringify({ label, summary: S, errs: errs.slice(0, 5), shots: shots.map((s) => `${s.t}:${s.state}:cx${s.centreX}:span${s.spanX}:px${s.manPx}`) }));
p.close(); process.exit(0);
