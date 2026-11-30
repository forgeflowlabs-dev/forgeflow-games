import { page, sleep } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const p = await page(9555);
if (await p.eval("__PAUSE__.paused")) { await clickText(p, "Resume"); await sleep(500); }
console.log(JSON.stringify(await p.eval(`({ lock: !!document.pointerLockElement, paused: __PAUSE__.paused })`)));
await p.eval(`window.__MV = []; window.addEventListener("mousemove", (e) => { if (document.pointerLockElement) __MV.push([e.movementX, e.movementY]); }, true)`);
const y0 = await p.eval("__FFG3D__.combatCam.yaw");
let x = 700;
for (let i = 0; i < 60; i++) { x += 20; await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: 400 }); await sleep(12); }
await sleep(60);
const r = await p.eval(`({ n: __MV.length, sumX: __MV.reduce((a, m) => a + m[0], 0), sumY: __MV.reduce((a, m) => a + m[1], 0), tail: __MV.slice(-3), yaw: __FFG3D__.combatCam.yaw, lock: !!document.pointerLockElement })`);
console.log(JSON.stringify({ ...r, dyaw: +(r.yaw - y0).toFixed(4), expected: +(-r.sumX * 0.0022).toFixed(4) }));
p.close(); process.exit(0);
