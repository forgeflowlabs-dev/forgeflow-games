// node latency.mjs --label=<name> --clicks="A|B|C"
// Input-to-response latency by path. Real (trusted) key and mouse events are
// sent through Chrome's input pipeline; the page timestamps the event when it
// arrives and the first frame in which the player's state has changed.
// "response" = the frame the game rendered with the new state; the picture
// reaches the screen one display refresh after that.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE, stats } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const label = arg("label", "latency");
const p = await page(9333);
for (const step of String(arg("clicks", "")).split("|").filter(Boolean)) { let r; for (let i = 0; i < 25; i++) { r = await clickText(p, step); if (!r.miss) break; await sleep(300); } console.log("click", step, r.miss ? "MISS" : "ok"); await sleep(900); }
for (let i = 0; i < 160; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === "fight") break; await sleep(250); }
await sleep(600);
await p.eval(`(() => { const L = window.__LAT__ = { ev: [], st: [], last: "" };
  for (const t of ["keydown", "mousedown", "mouseup"]) window.addEventListener(t, (e) => L.ev.push([t, e.code || ("b" + e.button), performance.now()]), true);
  (function loop() { const m = __FFG3D__.match, q = m && m.player; if (q) { const s = q.phase + "|" + (q.blocking ? 1 : 0); if (s !== L.last) { L.st.push([s, performance.now()]); L.last = s; } } requestAnimationFrame(loop); })(); })()`);
const key = async (code, vk, holdMs) => { await p.send("Input.dispatchKeyEvent", { type: "keyDown", key: code, code, windowsVirtualKeyCode: vk }); await sleep(holdMs); await p.send("Input.dispatchKeyEvent", { type: "keyUp", key: code, code, windowsVirtualKeyCode: vk }); };
const mouse = async (button, holdMs) => { const b = button === 0 ? "left" : "right"; await p.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 900, y: 500, button: b, clickCount: 1 }); await sleep(holdMs); await p.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 900, y: 500, button: b, clickCount: 1 }); };
const idle = async () => { for (let i = 0; i < 60; i++) { const s = await p.eval("(() => { const q = __FFG3D__.match && __FFG3D__.match.player; return q ? (q.phase === 'idle' && q.canAttack() && q.stamina > 40) : false; })()"); if (s) return true; await sleep(120); } return false; };
const TESTS = [
  ["keyboard attack (J)", () => key("KeyJ", 74, 60), "keydown", "KeyJ", (s) => s.startsWith("windup")],
  ["mouse attack (LMB click, 90 ms press)", () => mouse(0, 90), "mousedown", "b0", (s) => s.startsWith("windup")],
  ["mouse attack (LMB click, 150 ms press)", () => mouse(0, 150), "mousedown", "b0", (s) => s.startsWith("windup")],
  ["block (Shift)", () => key("ShiftLeft", 16, 260), "keydown", "ShiftLeft", (s) => s.endsWith("|1")],
  ["block (RMB)", () => mouse(2, 260), "mousedown", "b2", (s) => s.endsWith("|1")],
  ["dodge (Space)", () => key("Space", 32, 60), "keydown", "Space", (s) => s.startsWith("dodge")],
];
const out = {};
for (const [name, act, evType, evCode, hit] of TESTS) {
  const lat = [];
  for (let i = 0; i < 9; i++) {
    if (!(await idle())) break;
    await sleep(350 + ((i * 137) % 90));          // vary where in the frame the press lands
    const mark = await p.eval("performance.now()");
    await act();
    await sleep(700);
    const L = await p.eval(`(() => { const L = __LAT__; return { ev: L.ev.filter((e) => e[2] >= ${mark}), st: L.st.filter((s) => s[1] >= ${mark}) }; })()`);
    const e = L.ev.find((x) => x[0] === evType && x[1] === evCode);
    const s = e && L.st.find((x) => x[1] >= e[2] && hit(x[0]));
    if (e && s) lat.push(+(s[1] - e[2]).toFixed(1));
    await sleep(900);
  }
  out[name] = { samples: lat, ...(stats(lat) || {}) };
  console.log(`${name.padEnd(42)} n=${lat.length} median=${out[name].median} min=${out[name].min} max=${out[name].max}  [${lat.join(", ")}]`);
}
const env = await p.eval("({ dpr: __FFG3D__.renderer.getPixelRatio(), q: __FFG3D__.quality, state: __FFG3D__.match && __FFG3D__.match.state, hp: __FFG3D__.match && __FFG3D__.match.player && __FFG3D__.match.player.hp })");
fs.writeFileSync(path.join(HERE, "runs", `${label}_latency.json`), JSON.stringify({ label, env, out }, null, 1));
console.log(JSON.stringify(env));
p.close(); process.exit(0);
