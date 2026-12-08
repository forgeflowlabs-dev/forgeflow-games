// Critic lane: walk to the foe and kick (E) by real keys, with a frame burst; prints kick events and frame indices.
import fs from "node:fs"; import path from "node:path"; import { page, sleep, HERE } from "./cdp.mjs";
const p = await page(9335); await p.send("Page.enable");
const VK = { KeyW: 87, KeyE: 69 }; const k = (t, c) => p.send("Input.dispatchKeyEvent", { type: t, code: c, key: c.slice(3).toLowerCase(), windowsVirtualKeyCode: VK[c] });
await p.eval(`(() => { const C = __FFG3D__.match.combat; window.__OK__ = []; const em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __OK__.push({ w: Date.now() / 1000, t: +C.time.toFixed(2), type: t, id: d && d.id, attacker: d && d.attacker, target: d && d.target, move: d && d.move, guarded: d && d.guarded }); return e; }; return 1; })()`);
const frames = []; p.on("Page.screencastFrame", (e) => { frames.push({ data: e.data, ts: e.metadata.timestamp }); p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); });
await p.send("Page.startScreencast", { format: "jpeg", quality: 75, everyNthFrame: 1 });
for (let i = 0; i < 6; i++) {
  for (let j = 0; j < 40; j++) { const d = await p.eval("(() => { const m = __FFG3D__.match, q = m.player, f = m.combat.hostilesTo(q.team).find((x) => x.alive); return f ? Math.hypot(f.x - q.x, f.z - q.z) : 0; })()"); if (d < 1.4) break; await k("keyDown", "KeyW"); await sleep(80); }
  await k("keyUp", "KeyW"); await k("keyDown", "KeyE"); await sleep(70); await k("keyUp", "KeyE"); await sleep(1100);
}
await p.send("Page.stopScreencast");
const dir = path.join(HERE, "shots", "own", "kick"); fs.mkdirSync(dir, { recursive: true });
frames.forEach((f, i) => fs.writeFileSync(path.join(dir, `f_${String(i).padStart(3, "0")}.jpg`), Buffer.from(f.data, "base64")));
fs.writeFileSync(path.join(dir, "f_meta.json"), JSON.stringify(frames.map((f, i) => ({ k: i, ts: f.ts, name: `f_${String(i).padStart(3, "0")}.jpg` }))));
const ev = await p.eval("__OK__");
for (const e of ev) if (["swing", "kicked", "kick_whiff", "react", "hit", "block"].includes(e.type)) console.log("frame", frames.findIndex((f) => f.ts >= e.w), e.t, e.type, e.id || "", e.attacker || "", e.target || "", e.move || "", e.guarded ?? "");
p.close(); process.exit(0);
