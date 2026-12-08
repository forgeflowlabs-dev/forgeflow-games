// Finish lane copy of the critic own_roll.mjs (port 9334, frames under shots/finish/roll). Rolls by REAL keys (CDP Input) in a live bout, each with a burst of consecutive frames.
// node own_roll.mjs --port=9335 --bout=t2 --tag=bare [--seq=back,left,right,fwd,twice,buffered,wall]
// The bout must already be in 'fight'. Frames: shots/own/roll/<tag>_<name>/f_###.jpg, events in ev.json.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), tag = arg("tag", "bare");
const seq = arg("seq", "back,left,right,fwd,twice,buffered").split(",");
const p = await page(port);
const VK = { KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, KeyJ: 74, Space: 32 };
const k = (type, c) => p.send("Input.dispatchKeyEvent", { type, code: c, key: c === "Space" ? " " : c.slice(3).toLowerCase(), windowsVirtualKeyCode: VK[c] });
await p.send("Page.enable");
let frames = null;
p.on("Page.screencastFrame", (e) => { if (frames) frames.push({ data: e.data, ts: e.metadata.timestamp }); p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); });
await p.send("Page.startScreencast", { format: "jpeg", quality: 75, everyNthFrame: 1 });
await p.eval(`(() => { const m = __FFG3D__.match; window.__OR__ = []; const C = m.combat; if (!C.__or) { const em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __OR__.push({ w: Date.now() / 1000, t: +C.time.toFixed(3), type: t, id: d && d.id, step: d && d.step, dist: d && d.dist, dur: d && d.duration, move: d && d.move, attacker: d && d.attacker, target: d && d.target }); return e; }; C.__or = 1; } return 1; })()`);
const pos = () => p.eval(`(() => { const m = __FFG3D__.match, q = m.player; const f = m.combat.hostilesTo(q.team).find((x) => x.alive); return { x: +q.x.toFixed(2), z: +q.z.toFixed(2), st: +q.stamina.toFixed(0), ph: q.phase, d: f ? +Math.hypot(f.x - q.x, f.z - q.z).toFixed(2) : null, r: Math.hypot(q.x, q.z).toFixed(1) }; })()`);
const report = [];
for (const name of seq) {
  // let breath come back
  for (let i = 0; i < 40; i++) { const s = await pos(); if (s.st > 60 && s.ph !== "dodge") break; await sleep(100); }
  if (name === "wall") {
    // walk toward the nearest wall (away from centre) for up to 8 s, then roll into it
    const dirKey = "KeyS"; await k("keyDown", dirKey);
    let last = null; for (let i = 0; i < 160; i++) { const s = await pos(); if (last && Math.hypot(s.x - last.x, s.z - last.z) < 0.03) break; last = s; await sleep(150); }
  }
  const before = await pos();
  frames = [];
  await sleep(200);
  const dir = { back: "KeyS", left: "KeyA", right: "KeyD", fwd: "KeyW", twice: "KeyS", buffered: "KeyA", wall: "KeyS" }[name];
  if (name === "buffered") { await k("keyDown", "KeyJ"); await sleep(60); await k("keyUp", "KeyJ"); await sleep(60); }
  if (name !== "wall") await k("keyDown", dir);
  await k("keyDown", "Space"); await sleep(70); await k("keyUp", "Space");
  if (name === "twice") { await sleep(640); await k("keyDown", "Space"); await sleep(70); await k("keyUp", "Space"); }
  if (name === "buffered") { await sleep(250); await k("keyDown", "KeyJ"); await sleep(60); await k("keyUp", "KeyJ"); }
  await sleep(name === "twice" ? 1500 : 1000);
  await k("keyUp", dir);
  await sleep(500);
  const got = frames; frames = null;
  const after = await pos();
  const dirOut = path.join(HERE, "shots", "finish", "roll", `${tag}_${name}`);
  fs.mkdirSync(dirOut, { recursive: true });
  got.forEach((f, i) => fs.writeFileSync(path.join(dirOut, `f_${String(i).padStart(3, "0")}.jpg`), Buffer.from(f.data, "base64")));
  fs.writeFileSync(path.join(dirOut, "f_meta.json"), JSON.stringify(got.map((f, i) => ({ k: i, ts: f.ts, name: `f_${String(i).padStart(3, "0")}.jpg` }))));
  const ev = await p.eval("__OR__.splice(0)");
  fs.writeFileSync(path.join(dirOut, "ev.json"), JSON.stringify(ev));
  const dodges = ev.filter((e) => e.type === "dodge" && e.id === "player");
  report.push({ name, frames: got.length, span: got.length ? +(got[got.length - 1].ts - got[0].ts).toFixed(2) : 0, before, after, moved: +Math.hypot(after.x - before.x, after.z - before.z).toFixed(2), dodges: dodges.map((d) => ({ step: d.step, dist: d.dist && +d.dist.toFixed(2), dur: d.dur, fr: got.findIndex((f) => f.ts >= d.w) })), others: ev.filter((e) => e.type !== "dodge" || e.id !== "player").map((e) => `${e.t} ${e.type} ${e.id || e.attacker || ""} ${e.move || ""}`).slice(0, 8) });
}
await p.send("Page.stopScreencast");
console.log(JSON.stringify(report, null, 1));
p.close(); process.exit(0);
