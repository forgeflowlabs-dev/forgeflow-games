// Finish lane: an armoured old-save player (fixtures/armoured_save.json: spatha, scutum, galea, manica, ocreae,
// lorica) throws blows by real keys in a bout; the frames are recorded. node fin_strike.mjs --port=9334 --bout=t4
//   [--keys="KeyK:420,KeyJ:80,KeyJ:80"] [--out=shots/finish/shield/t4] [--fixture=armoured_save.json]
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "t4"), out = path.join(HERE, arg("out", `shots/finish/shield/${bout}`));
const keys = arg("keys", "KeyK:420,wait:700,KeyJ:80,wait:350,KeyJ:80,wait:350,KeyJ:80").split(",");
const fx = JSON.parse(fs.readFileSync(path.join(HERE, "fixtures", arg("fixture", "armoured_save.json")), "utf8"));
const p = await page(port);
await p.send("Page.enable");
const save = typeof fx.colosseum_save_v1 === "string" ? fx.colosseum_save_v1 : JSON.stringify(fx.colosseum_save_v1);
await p.eval(`localStorage.setItem('colosseum_save_v1', ${JSON.stringify(save)}); location.reload(); 1`);
await sleep(9000);
for (let i = 0; i < 60; i++) { try { if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test)")) break; } catch {} await sleep(250); }
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
for (let i = 0; i < 120; i++) { const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'"); if (st === "fight") break; await sleep(200); }
await p.eval("__FFG3D__.__test.menu('none')");
// walk him in to his man
const key = (type, code) => p.send("Input.dispatchKeyEvent", { type, code, key: code.replace("Key", "").toLowerCase(), windowsVirtualKeyCode: code.startsWith("Key") ? code.charCodeAt(3) : 0 });
await key("keyDown", "KeyW");
for (let i = 0; i < 40; i++) { const d = await p.eval("(() => { const m = __FFG3D__.match; const p = m.player; const f = m.combat.hostilesTo(p.team)[0]; return f ? Math.hypot(f.x - p.x, f.z - p.z) : 99; })()"); if (d < 2.0) break; await sleep(150); }
await key("keyUp", "KeyW");
fs.mkdirSync(out, { recursive: true });
const frames = [];
p.on("Page.screencastFrame", (e) => { frames.push({ data: e.data, ts: e.metadata.timestamp }); p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); });
await p.send("Page.startScreencast", { format: "jpeg", quality: 75, everyNthFrame: 1 });
for (const k of keys) { const [code, ms] = k.split(":"); if (code === "wait") { await sleep(+ms); continue; } await key("keyDown", code); await sleep(+ms); await key("keyUp", code); }
await sleep(1200);
await p.send("Page.stopScreencast");
frames.forEach((f, i) => fs.writeFileSync(path.join(out, `f_${String(i).padStart(3, "0")}.jpg`), Buffer.from(f.data, "base64")));
fs.writeFileSync(path.join(out, "f_meta.json"), JSON.stringify(frames.map((f, i) => ({ k: i, ts: f.ts, name: `f_${String(i).padStart(3, "0")}.jpg` }))));
const errs = await p.eval("(window.__OWNERR__ || []).filter((e) => e.exc).slice(-3)").catch(() => []);
console.log(JSON.stringify({ out: path.relative(HERE, out), frames: frames.length, errs }));
p.close(); process.exit(0);
