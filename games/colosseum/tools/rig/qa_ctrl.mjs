// node qa_ctrl.mjs --port=9335 [--bout=t2]
// QA lane (2026-12-01): drives the desktop controls with REAL CDP key / mouse events in a live
// bout and reports which sim events each press produced. Also checks nothing fires while paused.
import { page, sleep } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9335), bout = arg("bout", "t2");
const p = await page(port);
await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push("[error] " + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
const K = { KeyW: ["w", 87], KeyA: ["a", 65], KeyS: ["s", 83], KeyD: ["d", 68], KeyJ: ["j", 74], KeyK: ["k", 75], KeyE: ["e", 69], ShiftLeft: ["Shift", 16], Space: [" ", 32], Escape: ["Escape", 27] };
const kd = (c) => p.send("Input.dispatchKeyEvent", { type: "keyDown", code: c, key: K[c][0], windowsVirtualKeyCode: K[c][1] });
const ku = (c) => p.send("Input.dispatchKeyEvent", { type: "keyUp", code: c, key: K[c][0], windowsVirtualKeyCode: K[c][1] });
const hold = async (c, ms) => { await kd(c); await sleep(ms); await ku(c); };
await p.eval(`(__FFG3D__.match && __FFG3D__.__test.endMatch(), 1)`); await sleep(2500);
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
for (let i = 0; i < 300; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state === 'fight'")) break; await sleep(100); }
// freeze the foe so he does not interfere: he stands and does nothing (test-only, logged)
await p.eval(`(() => { const m = __FFG3D__.match; window.__QEV__ = []; const C = m.combat; const em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __QEV__.push({ st: +C.time.toFixed(3), ...e }); return e; }; return 1; })()`);
const drain = () => p.eval(`__QEV__.splice(0).filter(e => (e.id || e.attacker) === 'player').map(e => e.type + (e.move ? ':' + e.move : '') + (e.step ? ':' + e.step : '') + (e.upgrade ? ':UPG' : ''))`);
const pst = () => p.eval(`(() => { const f = __FFG3D__.match.player; return { ph: f.phase, st: +f.stamina.toFixed(0), blk: f.blocking }; })()`);
const rest = async () => { for (let i = 0; i < 40; i++) { const s = await pst(); if (s.ph === 'idle' && s.st > 60) break; await sleep(150); } };
const out = {};
const test = async (name, fn) => { await rest(); await drain(); await fn(); await sleep(900); out[name] = await drain(); console.log(name.padEnd(28), JSON.stringify(out[name])); };
await test("J tap (light)", () => hold("KeyJ", 60));
await test("K tap (heavy)", () => hold("KeyK", 60));
await test("J hold 400ms (heavy by hold)", () => hold("KeyJ", 400));
await test("J hold 120ms (stays light)", () => hold("KeyJ", 120));
await test("E (kick)", () => hold("KeyE", 60));
await test("W+J (thrust)", async () => { await kd("KeyW"); await sleep(120); await hold("KeyJ", 60); await sleep(100); await ku("KeyW"); });
await test("Shift tap (parry attempt)", () => hold("ShiftLeft", 90));
await test("Shift hold 800 (block)", async () => { await kd("ShiftLeft"); await sleep(400); out.blockingWhileHeld = (await pst()).blk; await sleep(400); await ku("ShiftLeft"); });
await test("Space+A (step side)", async () => { await kd("KeyA"); await sleep(60); await hold("Space", 60); await ku("KeyA"); });
await test("Space+S (step back)", async () => { await kd("KeyS"); await sleep(60); await hold("Space", 60); await ku("KeyS"); });
await test("Space+W (step in)", async () => { await kd("KeyW"); await sleep(60); await hold("Space", 60); await ku("KeyW"); });
await test("Space alone", () => hold("Space", 60));
// mouse: left click attack, right hold guard (CDP mouse at centre)
const cx = 1280, cy = 660;
const mouse = (type, button, buttons) => p.send("Input.dispatchMouseEvent", { type, x: cx, y: cy, button, buttons, clickCount: 1 });
await test("LMB click", async () => { await mouse("mousePressed", "left", 1); await sleep(60); await mouse("mouseReleased", "left", 0); });
await test("LMB hold 400ms", async () => { await mouse("mousePressed", "left", 1); await sleep(400); await mouse("mouseReleased", "left", 0); });
// pause: Escape, then press every verb, then resume
await rest(); await drain();
await hold("Escape", 50); await sleep(400);
out.pausedState = await p.eval(`({ paused: window.__PAUSE__ && window.__PAUSE__.paused, screen: __FFG3D__.__test.menuButtons().slice(0, 4) })`);
for (const c of ["KeyJ", "KeyK", "KeyE", "Space", "ShiftLeft"]) await hold(c, 80);
await hold("KeyJ", 400);
await sleep(300);
const duringPause = await drain();
await p.eval(`window.__PAUSE__.resume()`); await sleep(1200);
const afterResume = await drain();
out.pause = { duringPause, afterResume };
console.log("pause:", JSON.stringify(out.pausedState), "events while paused:", JSON.stringify(duringPause), "after resume:", JSON.stringify(afterResume));
console.log("errors", JSON.stringify(errs));
p.close(); process.exit(0);
