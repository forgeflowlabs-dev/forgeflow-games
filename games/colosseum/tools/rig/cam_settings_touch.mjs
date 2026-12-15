// node cam_settings_touch.mjs --port=9555
// (1) Settings page: camera controls present, persist to the NEW keys, and
//     the controls text is generated from the live binds (screenshot).
// (2) Touch: with touch emulation, a right-half tap still attacks, a hold
//     still guards, the left-half stick still moves, assist defaults to strong,
//     no pointer lock is requested, and a tap on Resume does not attack.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const port = +(process.argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9555);
const p = await page(port);
await p.send("Page.bringToFront");
const J = JSON.stringify, out = {};
const dir = path.join(HERE, "shots", "cam_settings"); fs.mkdirSync(dir, { recursive: true });
const shot = async (n) => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80 }); fs.writeFileSync(path.join(dir, n), Buffer.from(r.data, "base64")); };

await p.eval(`(() => { const T = __FFG3D__.__test; if (__FFG3D__.match) T.endMatch(); ["colosseum_cam_sens","colosseum_cam_invert_y","colosseum_cam_assist"].forEach((k) => localStorage.removeItem(k)); T.menu('settings'); return 1; })()`);
await sleep(400);
await p.eval(`document.querySelector("#menu").scrollTop = 9999`);
await sleep(200); await shot("settings_bottom.jpg");
out.controlsText = await p.eval(`(() => { const t = document.querySelector("#menu").innerText; const i = t.indexOf("CONTROLS"); return t.slice(i, i + 900).split(String.fromCharCode(10)).filter(Boolean).join(" | "); })()`);
await clickText(p, "Look up/down"); await sleep(250);
const asBtn = await p.eval(`(() => { const b = [...document.querySelectorAll("#menu button")].find((x) => /Assist strong/i.test(x.textContent)); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
if (asBtn) { await p.send("Input.dispatchMouseEvent", { type: "mousePressed", x: asBtn[0], y: asBtn[1], button: "left", clickCount: 1 }); await sleep(50); await p.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: asBtn[0], y: asBtn[1], button: "left", clickCount: 1 }); await sleep(250); }
await p.eval(`(() => { const s = document.querySelector('#menu input[aria-label="Mouse look sensitivity"]'); s.value = "150"; s.dispatchEvent(new Event("input")); return 1; })()`);
out.saved = await p.eval(`({ sens: localStorage.getItem("colosseum_cam_sens"), invertY: localStorage.getItem("colosseum_cam_invert_y"), assist: localStorage.getItem("colosseum_cam_assist"), live: { sens: __FFG3D__.input.camSens, invertY: __FFG3D__.input.camInvertY, assist: __FFG3D__.input.camAssist }, oldKeysStillThere: { binds: localStorage.getItem("colosseum_binds") !== null, strafe: localStorage.getItem("colosseum_invert_strafe") } })`);
console.log("SETTINGS", J(out.saved));
console.log("CONTROLS TEXT", out.controlsText);
// restore defaults for the rest of the session
await p.eval(`(() => { ["colosseum_cam_sens","colosseum_cam_invert_y","colosseum_cam_assist"].forEach((k) => localStorage.removeItem(k)); const i = __FFG3D__.input; i.camSens = 1; i.camInvertY = false; i.camAssistSaved = null; __FFG3D__.__test.menu('none'); return 1; })()`);

// ---- touch
await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await p.eval(`__FFG3D__.__test.startMatch("t1")`); await p.eval(`__FFG3D__.__test.menu('none')`);
for (let i = 0; i < 200; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === "fight") break; await sleep(200); }
await sleep(500);
const W = await p.eval("innerWidth"), H = await p.eval("innerHeight");
const touch = async (type, pts) => p.send("Input.dispatchTouchEvent", { type, touchPoints: pts });
const idle = async () => { for (let i = 0; i < 60; i++) { await p.eval("__FFG3D__.match.player.hp = __FFG3D__.match.player.maxHp"); if (await p.eval("__FFG3D__.match.player.phase === 'idle' && __FFG3D__.match.player.canAttack()")) return; await sleep(100); } };
await idle();
await touch("touchStart", [{ x: W * 0.75, y: H * 0.6, id: 1 }]); await sleep(80); await touch("touchEnd", []); await sleep(120);
const tap = await p.eval(`({ phase: __FFG3D__.match.player.phase, lock: !!document.pointerLockElement, touchSeen: __FFG3D__.input.touchSeen, assist: __FFG3D__.input.camAssist })`);
await idle();
await touch("touchStart", [{ x: W * 0.75, y: H * 0.6, id: 2 }]); await sleep(450);
const hold = await p.eval(`({ blocking: __FFG3D__.match.player.blocking })`);
await touch("touchEnd", []); await sleep(200);
const x0 = await p.eval("[__FFG3D__.match.player.x, __FFG3D__.match.player.z]");
await touch("touchStart", [{ x: W * 0.2, y: H * 0.6, id: 3 }]); await sleep(30);
for (let i = 1; i <= 6; i++) { await touch("touchMove", [{ x: W * 0.2, y: H * 0.6 - i * 12, id: 3 }]); await sleep(30); }
await sleep(700);
const x1 = await p.eval("[__FFG3D__.match.player.x, __FFG3D__.match.player.z]");
await touch("touchEnd", []); await sleep(200);
// pause, tap Resume with a touch, check no attack
await p.eval("__PAUSE__.pause()"); await sleep(300);
await p.eval("__FFG3D__.match.player.stamina = __FFG3D__.match.player.maxStamina");
const rb = await p.eval(`(() => { const b = [...document.querySelectorAll("#menu button")].find((x) => /^Resume/.test(x.textContent.trim())); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const before = await p.eval("({ phase: __FFG3D__.match.player.phase, st: Math.round(__FFG3D__.match.player.stamina) })");
await touch("touchStart", [{ x: rb[0], y: rb[1], id: 4 }]); await sleep(70); await touch("touchEnd", []); await sleep(300);
let after = await p.eval("({ paused: __PAUSE__.paused, phase: __FFG3D__.match.player.phase, st: Math.round(__FFG3D__.match.player.stamina) })");
const resumedByTap = !after.paused;
if (after.paused) { await clickText(p, "Resume"); await sleep(250); after = await p.eval("({ paused: __PAUSE__.paused, phase: __FFG3D__.match.player.phase, st: Math.round(__FFG3D__.match.player.stamina) })"); }
out.touch = { tap, holdGuards: hold.blocking, stickMoved: +Math.hypot(x1[0] - x0[0], x1[1] - x0[1]).toFixed(2), resume: { resumedByTap, before, after } };
console.log("TOUCH", J(out.touch));
await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
await p.eval(`(() => { const T = __FFG3D__.__test; if (__FFG3D__.match) T.endMatch(); return 1; })()`);
fs.writeFileSync(path.join(HERE, "runs", "cam_settings_touch.json"), JSON.stringify(out, null, 1));
p.close(); process.exit(0);
