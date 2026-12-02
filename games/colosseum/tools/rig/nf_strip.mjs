// (new-fight lane copy of ship_strip.mjs: output under shots/new_fight/runs/<label>)
// (ship-screen lane copy of duel_strip.mjs: + ship_rec_ext.js, --pre=<js file> run before the bout)
// node ship_strip.mjs --port=9334 --bout=v1 --label=<dir> [--seconds=40] [--every=2] [--width=640]
//                     [--nodirector] [--full] [--mode=<first director mode index>] [--modelen=5]
// Duel-onscreen lane (2026-12-01). Plays one bout and photographs CONSECUTIVE
// real-play frames from the player's camera, each one `--every` sim ticks
// after the last (2 = 30 frames per sim second), cropped around the fighters
// (--full: the whole view). The world is held between frames (boot.js
// FRAME_HOLD) so the screenshot cost never skips a frame; every frame is drawn
// by the shipped pipeline. The player is the scripted director in duel_rec.js
// pressing real keys (or nobody with --nodirector: the player stands).
// Out: shots/<label>/f_#####.jpg + rows.json (the recorder's row per frame:
// sim time, events, phases, moves, weapon tips, feet, crop box).
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const flag = (k) => process.argv.includes(`--${k}`);
const port = +arg("port", 9334), bout = arg("bout", "v1"), label = arg("label", `strip_${bout}`);
const secs = +arg("seconds", 40), every = +arg("every", 2), W = +arg("width", 640);
const dir = path.join(HERE, "shots", "new_fight", "runs", label); fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) if (/^f_\d+\.jpg$/.test(f)) fs.unlinkSync(path.join(dir, f));
const p = await page(port);
// release every fight key a previous run may have left down
await p.eval(`(() => { for (const c of ["KeyW","KeyA","KeyS","KeyD","KeyJ","KeyK","KeyE","ShiftLeft","Space"]) window.dispatchEvent(new KeyboardEvent("keyup", { code: c, key: c, bubbles: true })); if (window.__DREC__) window.__DREC__.director = null; return 1; })()`);
await p.eval(fs.readFileSync(path.join(HERE, "duel_rec.js"), "utf8"));
await p.eval(fs.readFileSync(path.join(HERE, "ship_rec_ext.js"), "utf8"));
for (const f of (arg("pre", "") || "").split(",").filter(Boolean)) await p.eval(fs.readFileSync(path.join(HERE, f), "utf8"));
if (flag("nodirector")) await p.eval("(__DREC__.director = null, 1)");
// --side: draw the held frames from a lens square to the line between the
// player and his nearest foe (diagnosis of poses; the proof strips use the
// player's own camera)
await p.eval(flag("side") ? `(__FFG3D__.__test.hold.cam = (cam) => {
  const m = __FFG3D__.match; if (!m || !m.player) return; const p = m.player;
  const fs = m.combat.hostilesTo(p.team); if (!fs.length) return;
  let f = fs[0], bd = 1e9; for (const x of fs) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
  const mx = (p.x + f.x) / 2, mz = (p.z + f.z) / 2, dx = (f.x - p.x) / (bd || 1), dz = (f.z - p.z) / (bd || 1);
  const S = window.__SIDE_SIGN__ || 1, D = 4.2;
  cam.position.set(mx - dz * D * S, 1.25, mz + dx * D * S); cam.lookAt(mx, 0.95, mz); cam.updateMatrixWorld(true);
}, 1)` : "(__FFG3D__.__test.hold.cam = null, 1)");
if (arg("mode", null) != null) await p.eval(`(__DREC__.mode = ${+arg("mode", 0)}, 1)`);
await p.eval(`(__DREC__.modeLen = ${+arg("modelen", 5)}, __DREC__.modes = ${arg("modes", null) ? JSON.stringify(arg("modes", "").split(",")) : "null"}, 1)`);
await p.eval(`(__FFG3D__.__test.hold.on = false, __FFG3D__.__test.hold.onFrame = __DREC__.onFrame, __FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
// the entry ceremony runs in real time; the hold starts with the fight
for (let i = 0; i < 400; i++) { const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'"); if (st === "fight") break; await sleep(100); }
await p.eval("(__DREC__.rows.length = 0, __FFG3D__.__test.hold.on = true, 1)");
const vp = await p.eval("({w: innerWidth, h: innerHeight})");
const maxFrames = Math.round(secs * 60 / every);
const index = [];
let lastBox = null, endAt = -1;
for (let i = 0; i < maxFrames; i++) {
  const d0 = await p.eval(`(__FFG3D__.__test.hold.steps = ${every}, __FFG3D__.__test.hold.drawn)`);
  let row = null;
  for (let k = 0; k < 200; k++) {
    const r = await p.eval(`(() => { const H = __FFG3D__.__test.hold; if (H.drawn === ${d0}) return null; const R = __DREC__.rows[__DREC__.rows.length - 1]; return R ? { i: R.i, t: R.t, box: R.box, state: R.state, ev: R.ev.map((e) => e.type + (e.move ? ':' + e.move : '') + (e.kind ? ':' + e.kind : '')) } : { none: 1 }; })()`);
    if (r) { row = r; break; }
    await sleep(4);
  }
  if (!row) { console.log("no frame drawn; stop"); break; }
  await sleep(20);  // let the compositor present the frame just drawn
  let clip;
  if (flag("full") || !row.box) clip = { x: 0, y: 0, width: vp.w, height: vp.h, scale: Math.min(1, W / vp.w) };
  else {
    let b = row.box;
    if (lastBox) b = { x0: lastBox.x0 * 0.7 + b.x0 * 0.3, y0: lastBox.y0 * 0.7 + b.y0 * 0.3, x1: lastBox.x1 * 0.7 + b.x1 * 0.3, y1: lastBox.y1 * 0.7 + b.y1 * 0.3 };
    lastBox = b;
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    let w = Math.max(420, (b.x1 - b.x0) * 1.45), h = Math.max(320, (b.y1 - b.y0) * 1.2);
    if (w / h < 4 / 3) w = h * 4 / 3; else h = w * 3 / 4;
    w = Math.min(w, vp.w); h = Math.min(h, vp.h);
    const x = Math.max(0, Math.min(vp.w - w, cx - w / 2)), y = Math.max(0, Math.min(vp.h - h, cy - h / 2));
    clip = { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h), scale: Math.min(1, W / w) };
  }
  const shot = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 72, clip });
  const name = `f_${String(i).padStart(5, "0")}.jpg`;
  fs.writeFileSync(path.join(dir, name), Buffer.from(shot.data, "base64"));
  index.push({ frame: name, row: row.i, t: row.t, ev: row.ev, clip });
  if (row.state !== "fight" && endAt < 0) endAt = i + 45;
  if (endAt >= 0 && i >= endAt) break;
  if (i % 150 === 0) process.stdout.write(`${i} t=${row.t} `);
}
// (the director must stop with the strip: left on hold.onFrame it kept pressing keys in real time,
// and the next run's fresh key set never released them - a guard stuck down)
await p.eval("(__FFG3D__.__test.hold.on = false, __FFG3D__.__test.hold.cam = null, __FFG3D__.__test.hold.onFrame = null, __DREC__.releaseAll(), 1)");
const rows = await p.eval("__DREC__.rows");
const log = await p.eval("__DREC__.log");
const herr = await p.eval("__FFG3D__.__test.hold.err");
fs.writeFileSync(path.join(dir, "rows.json"), JSON.stringify({ bout, every, vp, index, rows, log, err: herr }));
console.log(`\n${JSON.stringify({ label, frames: index.length, rows: rows.length, err: herr })}`);
p.close(); process.exit(0);
