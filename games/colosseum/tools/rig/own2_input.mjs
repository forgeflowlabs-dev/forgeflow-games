// Critic-2 lane helper (2026-12-07). node own2_input.mjs --port=9335 <cmd> [args]
//  focus "<css>"          real mouse click in the centre of the element
//  type "<text>"          Input.insertText into the focused element (what an IME/keyboard does)
//  keys "<Code,Code,...>" [gapMs]  real key taps in order
//  reload                 page reload, waits for buttons
import { page, sleep } from "./cdp.mjs";
const argv = process.argv.slice(2);
const port = +(argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9335);
const a = argv.filter((x) => !x.startsWith("--port="));
const p = await page(port);
const VK = (c) => c.startsWith("Key") ? c.charCodeAt(3) : ({ Space: 32, Escape: 27, Enter: 13, Tab: 9, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Backspace: 8, ShiftLeft: 16 })[c] || 0;
const KEY = (c) => c.startsWith("Key") ? c.slice(3).toLowerCase() : c === "Space" ? " " : c === "ShiftLeft" ? "Shift" : c;
if (a[0] === "focus") {
  const r = await p.eval(`(() => { const e = document.querySelector(${JSON.stringify(a[1])}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  if (!r) { console.log("no element"); process.exit(1); }
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await p.send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", clickCount: 1 });
  console.log(JSON.stringify(r));
} else if (a[0] === "type") { await p.send("Input.insertText", { text: a[1] }); console.log("ok"); }
else if (a[0] === "keys") {
  for (const c of a[1].split(",")) {
    await p.send("Input.dispatchKeyEvent", { type: "keyDown", code: c, key: KEY(c), windowsVirtualKeyCode: VK(c) });
    await sleep(60);
    await p.send("Input.dispatchKeyEvent", { type: "keyUp", code: c, key: KEY(c), windowsVirtualKeyCode: VK(c) });
    await sleep(+(a[2] || 150));
  }
  console.log("ok");
} else if (a[0] === "reload") {
  await p.send("Page.reload", { ignoreCache: true });
  for (let i = 0; i < 120; i++) { await sleep(250); try { if (await p.eval("!!(window.__FFG3D__ && document.querySelectorAll('button').length > 0)")) break; } catch (e) { /* loading */ } }
  await sleep(3000); console.log("reloaded");
}
p.close(); process.exit(0);
