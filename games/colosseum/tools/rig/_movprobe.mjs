import { page, sleep } from "./cdp.mjs";
const p = await page(9555);
console.log(JSON.stringify(await p.eval(`({ lock: !!document.pointerLockElement, state: __FFG3D__.match && __FFG3D__.match.state })`)));
await p.eval(`window.__MV = []; window.addEventListener("mousemove", (e) => __MV.push([e.movementX, e.movementY]), true)`);
const y0 = await p.eval("__FFG3D__.combatCam.yaw");
let x = 800;
for (let i = 0; i < 120; i++) { x += 20; await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: 400 + i }); await sleep(10); }
await sleep(100);
const r = await p.eval(`({ n: __MV.length, sumX: __MV.reduce((a, m) => a + m[0], 0), sumY: __MV.reduce((a, m) => a + m[1], 0), tail: __MV.slice(-5), yaw: __FFG3D__.combatCam.yaw })`);
console.log(JSON.stringify({ ...r, dyaw: r.yaw - y0, expected: -r.sumX * 0.0022 }));
p.close(); process.exit(0);
