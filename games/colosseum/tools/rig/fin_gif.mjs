// Finish lane: a moving proof - the rig bot (bot.js, real keys) fights a bout; from the moment the men meet the
// screencast is recorded for --secs. node fin_gif.mjs --port=9334 --bout=v1 --secs=10 --out=shots/finish/gif_v1
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "v1"), secs = +arg("secs", 10), out = path.join(HERE, arg("out", `shots/finish/gif_${bout}`));
fs.mkdirSync(out, { recursive: true });
const p = await page(port);
await p.send("Page.enable");
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
for (let i = 0; i < 150; i++) { if ((await p.eval("__FFG3D__.match ? __FFG3D__.match.state : ''")) === "fight") break; await sleep(100); }
await p.eval("__FFG3D__.__test.menu('none'); __BOT__.start(); 1");
const near = `(() => { const m = __FFG3D__.match; if (!m || m.state !== "fight" || !m.player) return 99; let d = 99; for (const f of m.combat.hostilesTo(m.player.team)) if (f.alive) d = Math.min(d, Math.hypot(f.x - m.player.x, f.z - m.player.z)); return d; })()`;
for (let i = 0; i < 300; i++) { if ((await p.eval(near)) < 3.0) break; await sleep(100); }
const frames = [];
p.on("Page.screencastFrame", (e) => { frames.push({ data: e.data, ts: e.metadata.timestamp }); p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); });
await p.send("Page.startScreencast", { format: "jpeg", quality: 80, everyNthFrame: 1 });
await sleep(secs * 1000);
await p.send("Page.stopScreencast");
await p.eval("__BOT__.stop(); 1");
frames.forEach((f, i) => fs.writeFileSync(path.join(out, `f_${String(i).padStart(3, "0")}.jpg`), Buffer.from(f.data, "base64")));
fs.writeFileSync(path.join(out, "f_meta.json"), JSON.stringify(frames.map((f, i) => ({ k: i, ts: f.ts, name: `f_${String(i).padStart(3, "0")}.jpg` }))));
console.log(JSON.stringify({ out: path.relative(HERE, out), frames: frames.length, span: frames.length ? +(frames[frames.length - 1].ts - frames[0].ts).toFixed(2) : 0 }));
p.close(); process.exit(0);
