// Finish lane: g4 - walk at the net man until he nets you, then record until you are free (net_free).
// node fin_net.mjs --port=9334 [--out=shots/finish/net]
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), out = path.join(HERE, arg("out", "shots/finish/net"));
const p = await page(port);
await p.send("Page.enable");
await p.eval("location.reload(), 1"); await sleep(9000);
await p.eval("(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('g4'), 1)");
for (let i = 0; i < 120; i++) { if ((await p.eval("__FFG3D__.match ? __FFG3D__.match.state : ''")) === "fight") break; await sleep(200); }
await p.eval("__FFG3D__.__test.menu('none'); window.__NE__ = []; (() => { const C = __FFG3D__.match.combat, em = C.emit.bind(C); C.emit = (t, d) => { if (/^net/.test(t)) __NE__.push({ t: +C.time.toFixed(2), type: t, id: d && (d.id || d.target) }); return em(t, d); }; })(); 1");
const key = (type, code) => p.send("Input.dispatchKeyEvent", { type, code, key: code.replace("Key", "").toLowerCase(), windowsVirtualKeyCode: code.charCodeAt(3) });
await key("keyDown", "KeyW");
let netted = false;
for (let i = 0; i < 200 && !netted; i++) { const ev = await p.eval("__NE__.filter(e => e.type === 'net_hit').length"); if (ev) netted = true; else await sleep(100); }
await key("keyUp", "KeyW");
fs.mkdirSync(out, { recursive: true });
const frames = [];
p.on("Page.screencastFrame", (e) => { frames.push({ data: e.data, ts: e.metadata.timestamp }); p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); });
await p.send("Page.startScreencast", { format: "jpeg", quality: 75, everyNthFrame: 1 });
for (let i = 0; i < 100; i++) { const fr = await p.eval("__NE__.some(e => e.type === 'net_free')"); if (fr) break; await sleep(100); }
await sleep(1500);
await p.send("Page.stopScreencast");
frames.forEach((f, i) => fs.writeFileSync(path.join(out, `f_${String(i).padStart(3, "0")}.jpg`), Buffer.from(f.data, "base64")));
fs.writeFileSync(path.join(out, "f_meta.json"), JSON.stringify(frames.map((f, i) => ({ k: i, ts: f.ts, name: `f_${String(i).padStart(3, "0")}.jpg` }))));
console.log(JSON.stringify({ netted, frames: frames.length, net: await p.eval("__NE__") }));
p.close(); process.exit(0);
