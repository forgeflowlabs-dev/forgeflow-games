// Finish lane copy of own_open.mjs (critic): the opening shot of a bout at a given viewport, in ONE CDP session (so the emulated
// size holds): node own_open.mjs --bout=t2 --size=844x390 [--mobile] [--seconds=14]
// Starts the bout with the rig test hook (menu hidden first), records the screencast from the
// first frame, and logs the match state per frame. Frames: shots/finish/open/<bout>_<size>/.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "t2"), size = arg("size", "1536x798"), secs = +arg("seconds", 14);
const [w, h] = size.split("x").map(Number);
const mobile = process.argv.includes("--mobile");
const p = await page(port);
await p.send("Page.enable");
await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
if (mobile) await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
// (finish lane: for a real phone load the page with fin_drive.mjs nav <url> WxH mobile first - touch at load)
await sleep(800);
const dir = path.join(HERE, "shots", "finish", "open", `${bout}_${size}${mobile ? "_m" : ""}`);
fs.mkdirSync(dir, { recursive: true });
const frames = [];
p.on("Page.screencastFrame", (e) => { frames.push({ data: e.data, ts: e.metadata.timestamp }); p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); });
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
await p.send("Page.startScreencast", { format: "jpeg", quality: 75, everyNthFrame: 1, maxWidth: w, maxHeight: h });
const states = [];
const t0 = Date.now();
while (Date.now() - t0 < secs * 1000) { try { states.push({ w: Date.now() / 1000, s: await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'") }); } catch (e) { /* loading */ } await sleep(200); }
await p.send("Page.stopScreencast");
frames.forEach((f, i) => fs.writeFileSync(path.join(dir, `f_${String(i).padStart(3, "0")}.jpg`), Buffer.from(f.data, "base64")));
fs.writeFileSync(path.join(dir, "f_meta.json"), JSON.stringify(frames.map((f, i) => ({ k: i, ts: f.ts, name: `f_${String(i).padStart(3, "0")}.jpg` }))));
const firstFight = states.find((s) => s.s === "fight");
const errs = await p.eval("(window.__OWNERR__ || []).filter((e) => e.exc || e.rej).slice(-5)");
console.log(JSON.stringify({ dir: path.relative(HERE, dir), frames: frames.length, fightAtFrame: firstFight ? frames.findIndex((f) => f.ts >= firstFight.w) : null, statesSeen: [...new Set(states.map((s) => s.s))], errs }));
if (process.argv.includes("--keep")) { p.close(); process.exit(0); }
if (!process.argv.includes("--keepsize")) { await p.send("Emulation.clearDeviceMetricsOverride"); if (mobile) await p.send("Emulation.setTouchEmulationEnabled", { enabled: false }); }
p.close(); process.exit(0);
