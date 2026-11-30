import { page, sleep } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const p = await page(9555);
await p.send("Page.bringToFront");
await p.eval(`(() => { const T = window.__TL = []; const t0 = performance.now(); const G = __FFG3D__;
  document.addEventListener("pointerlockchange", () => T.push(["plc", +(performance.now()-t0).toFixed(0), !!document.pointerLockElement]));
  document.addEventListener("pointerlockerror", () => T.push(["ple", +(performance.now()-t0).toFixed(0)]));
  window.addEventListener("mousemove", (e) => T.push(["mv", +(performance.now()-t0).toFixed(0), e.movementX, !!document.pointerLockElement, +G.combatCam.yaw.toFixed(3)]), true);
  document.addEventListener("visibilitychange", () => T.push(["vis", +(performance.now()-t0).toFixed(0), document.visibilityState]));
  window.addEventListener("blur", () => T.push(["blur", +(performance.now()-t0).toFixed(0)]));
  return 1; })()`);
console.log("state", JSON.stringify(await p.eval(`({ lock: !!document.pointerLockElement, paused: __PAUSE__.paused, fails: __FFG3D__.input.lockFails, blocked: __FFG3D__.input.lockBlocked })`)));
// click the canvas to take the lock
await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 700, y: 400 });
await p.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 700, y: 400, button: "left", clickCount: 1 });
await sleep(50);
await p.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 700, y: 400, button: "left", clickCount: 1 });
await sleep(400);
let x = 700;
for (let i = 0; i < 30; i++) { x += 20; await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: 400 }); await sleep(12); }
await sleep(300);
console.log(JSON.stringify(await p.eval(`({ tl: __TL.filter((r) => r[0] !== "mv").concat([__TL.filter((r) => r[0] === "mv").slice(0, 3), __TL.filter((r) => r[0] === "mv").slice(-3)]), lock: !!document.pointerLockElement, paused: __PAUSE__.paused, yaw: __FFG3D__.combatCam.yaw })`)));
p.close(); process.exit(0);
