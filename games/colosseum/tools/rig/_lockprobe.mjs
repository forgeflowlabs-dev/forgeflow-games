import { page, sleep } from "./cdp.mjs";
const p = await page(9555);
await p.send("Page.bringToFront");
await p.eval(`__FFG3D__.__test.menu('none'); __FFG3D__.__test.startMatch("t1")`);
await p.eval(`__FFG3D__.__test.menu('none')`);
for (let i = 0; i < 100; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === "fight") break; await sleep(200); }
const st = () => p.eval(`({ lock: !!document.pointerLockElement, il: __FFG3D__.input.pointerLocked, fails: __FFG3D__.input.lockFails, blocked: __FFG3D__.input.lockBlocked, phase: __FFG3D__.match.player.phase, paused: __PAUSE__.paused, focus: document.hasFocus(), yaw: +__FFG3D__.combatCam.yaw.toFixed(3) })`);
console.log("before", JSON.stringify(await st()));
await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 700, y: 400 });
await p.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 700, y: 400, button: "left", clickCount: 1 });
await sleep(60);
await p.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 700, y: 400, button: "left", clickCount: 1 });
await sleep(400);
console.log("after click", JSON.stringify(await st()));
for (let i = 1; i <= 10; i++) { await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 700 + i * 10, y: 400 }); await sleep(20); }
await sleep(200);
console.log("after move", JSON.stringify(await st()));
p.close(); process.exit(0);
