// v71 view lane: real clicks to a bout; time from the last click to FIGHT; screencast of the opening.
// node v71_flow.mjs --clicks="Begin|Enter the Arena|Wooden Swords" --out=shots/v71/view/intro/x [--seconds=12] [--skipAt=ms] [--nofr]
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs"; import { clickText } from "./click.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const p = await page(+arg("port", 9335)); await p.send("Page.enable"); await p.send("Runtime.enable");
const errs = []; p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text || "").slice(0, 200)));
const out = arg("out", null); const secs = +arg("seconds", 12); const skipAt = +arg("skipAt", 0);
if (out) fs.mkdirSync(path.join(HERE, out), { recursive: true });
const clicks = arg("clicks", "").split("|").filter(Boolean);
for (let i = 0; i < clicks.length - 1; i++) { const r = await clickText(p, clicks[i]); if (r.miss) { console.log("miss", clicks[i], r.miss); process.exit(1); } await sleep(1300); }
const frames = [];
if (out && !process.argv.includes("--nofr")) { p.on("Page.screencastFrame", (e) => { frames.push({ data: e.data, ts: e.metadata.timestamp }); p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); }); await p.send("Page.startScreencast", { format: "jpeg", quality: 70, everyNthFrame: 2 }); }
const last = clicks[clicks.length - 1];
const t0 = Date.now(); const r = await clickText(p, last); if (r.miss) { console.log("miss", last, r.miss); process.exit(1); }
const log = []; let fightMs = null, skipped = false;
while (Date.now() - t0 < secs * 1000) {
  const ms = Date.now() - t0;
  if (skipAt && !skipped && ms >= skipAt) { skipped = true; await p.send("Input.dispatchKeyEvent", { type: "keyDown", code: "KeyF", key: "f" }); await p.send("Input.dispatchKeyEvent", { type: "keyUp", code: "KeyF", key: "f" }); log.push({ ms, skip: 1 }); }
  let s = null; try { s = await p.eval("(()=>{const m=__FFG3D__.match; if(!m) return null; return {st:m.state, t:+m.stateT.toFixed(2), foe:(document.querySelector('#hd-foe')||{}).innerText, intro:document.querySelector('#combat-hud')?.classList.contains('is-intro')}})()"); } catch (e) {}
  log.push({ ms, s: s && s.st, t: s && s.t, intro: s && s.intro });
  if (s && s.st === "fight" && fightMs == null) { fightMs = ms; log.foe = s.foe; }
  await sleep(50);
}
if (frames.length) { await p.send("Page.stopScreencast"); frames.forEach((f, i) => fs.writeFileSync(path.join(HERE, out, `f_${String(i).padStart(3, "0")}.jpg`), Buffer.from(f.data, "base64"))); fs.writeFileSync(path.join(HERE, out, "f_meta.json"), JSON.stringify(frames.map((f, i) => ({ i, t: +(f.ts * 1000 - t0).toFixed(0) })))); }
const states = []; for (const l of log) if (l.s && (!states.length || states[states.length - 1].s !== l.s)) states.push({ s: l.s, ms: l.ms });
const res = { clickToFightMs: fightMs, states, foe: log.foe, frames: frames.length, errs };
if (out) fs.writeFileSync(path.join(HERE, out, "flow.json"), JSON.stringify({ ...res, log }, null, 1));
console.log(JSON.stringify(res));
p.close(); process.exit(0);
