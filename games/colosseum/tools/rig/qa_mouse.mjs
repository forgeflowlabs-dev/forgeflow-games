// node qa_mouse.mjs --port=9335  QA lane: LMB/RMB in a live bout via real CDP mouse events; Space in the pause menu.
import { page, sleep } from "./cdp.mjs";
const port = +(process.argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9335);
const p = await page(port);
if (!(await p.eval("!!(__FFG3D__.match && __FFG3D__.match.state === 'fight')"))) { console.log("no fight"); process.exit(0); }
await p.eval(`(() => { const C = __FFG3D__.match.combat; window.__QEV__ = []; if (!C.__q2) { const em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __QEV__.push(e); return e; }; C.__q2 = 1; } return 1; })()`);
const drain = () => p.eval(`__QEV__.splice(0).filter(e => (e.id || e.attacker) === 'player').map(e => e.type + (e.move ? ':' + e.move : ''))`);
const st = () => p.eval(`({ lock: !!document.pointerLockElement, fails: __FFG3D__.input.lockFails, blocked: __FFG3D__.input.lockBlocked, ph: __FFG3D__.match.player.phase })`);
const m = (type, button, buttons) => p.send("Input.dispatchMouseEvent", { type, x: 1280, y: 660, button, buttons, clickCount: 1 });
for (let i = 0; i < 4; i++) {
  await drain();
  await m("mousePressed", "left", 1); await sleep(60); await m("mouseReleased", "left", 0); await sleep(900);
  console.log("LMB click", i, JSON.stringify(await st()), JSON.stringify(await drain()));
}
await m("mousePressed", "right", 2); await sleep(500);
console.log("RMB held: blocking =", await p.eval("__FFG3D__.match.player.blocking"));
await m("mouseReleased", "right", 0); await sleep(600);
// pause, then Space
await p.send("Input.dispatchKeyEvent", { type: "keyDown", code: "Escape", key: "Escape", windowsVirtualKeyCode: 27 });
await p.send("Input.dispatchKeyEvent", { type: "keyUp", code: "Escape", key: "Escape", windowsVirtualKeyCode: 27 });
await sleep(500);
const a = await p.eval("({paused: __PAUSE__.paused, focus: document.activeElement && (document.activeElement.textContent||'').trim().slice(0,30)})");
await p.send("Input.dispatchKeyEvent", { type: "keyDown", code: "Space", key: " ", windowsVirtualKeyCode: 32 });
await p.send("Input.dispatchKeyEvent", { type: "keyUp", code: "Space", key: " ", windowsVirtualKeyCode: 32 });
await sleep(500);
const b = await p.eval("({paused: __PAUSE__.paused})");
console.log("before Space:", JSON.stringify(a), "after Space:", JSON.stringify(b), "events:", JSON.stringify(await drain()));
if (b.paused) await p.eval("__PAUSE__.resume()");
p.close(); process.exit(0);
