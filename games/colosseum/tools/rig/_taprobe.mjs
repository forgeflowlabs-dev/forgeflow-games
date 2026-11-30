import { page, sleep } from "./cdp.mjs";
const p = await page(9555);
await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await p.eval(`__FFG3D__.__test.menu('none'); __FFG3D__.__test.startMatch("t1")`); await p.eval(`__FFG3D__.__test.menu('none')`);
for (let i = 0; i < 200; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === "fight") break; await sleep(200); }
await sleep(600);
await p.eval(`(() => { const L = window.__TT = []; for (const t of ["touchstart","touchend","mousedown","blur","pointerdown"]) window.addEventListener(t, (e) => L.push([t, e.target && (e.target.id || e.target.tagName), performance.now() | 0, JSON.stringify({ act: __FFG3D__.input._touch.act, attack: __FFG3D__.input._touch.attack })]), true); const i = __FFG3D__.input, oc = i.clear.bind(i); i.clear = () => { L.push(["CLEAR", new Error().stack.split(String.fromCharCode(10))[2].trim().slice(0, 90)]); oc(); }; })()`);
for (let k = 0; k < 40; k++) { await p.eval("__FFG3D__.match.player.hp = __FFG3D__.match.player.maxHp"); if (await p.eval("__FFG3D__.match.player.phase === 'idle' && __FFG3D__.match.player.canAttack()")) break; await sleep(100); }
const W = await p.eval("innerWidth"), H = await p.eval("innerHeight");
await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: W * 0.75, y: H * 0.6, id: 1 }] });
await sleep(80);
await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
const seq = []; for (let i = 0; i < 8; i++) { seq.push(await p.eval("__FFG3D__.match.player.phase + ' ' + __FFG3D__.input._touch.attack + ' paused=' + __PAUSE__.paused")); await sleep(40); }
console.log(JSON.stringify(seq));
console.log(JSON.stringify(await p.eval("__TT"), null, 0));
await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
p.close(); process.exit(0);
