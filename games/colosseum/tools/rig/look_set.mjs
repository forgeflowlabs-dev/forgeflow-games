// node look_set.mjs --label=<dir> [--port=9333] [--bouts=t1,g1,v1,c1] [--fightSec=5] [--extra="<js run before each capture>"]
// PD-00 reference set: the title screen, then one gameplay-camera frame from
// each ladder bout (default: t1 morning, g1 midday, v1 afternoon, c1 golden
// hour), each measured by look.mjs. Bouts are started through the test hook
// with the menu hidden and the rig bot fighting; the capture is taken
// --fightSec seconds into the FIGHT state. Load the page with boot.mjs first.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const label = arg("label", "lookset"), port = +arg("port", 9333);
const bouts = String(arg("bouts", "t1,g1,v1,c1")).split(",");
const fightSec = +arg("fightSec", 5);
const extra = arg("extra", null);
const look = (tag) => {
  const out = execFileSync("node", [path.join(HERE, "look.mjs"), `--label=${label}`, `--tag=${tag}`, `--port=${port}`], { encoding: "utf8" });
  process.stdout.write(out);
};

// The rig window has been found minimized mid-run (page hidden, rAF stopped,
// the bout frozen in ENTRY). Restore it whenever the page reports hidden.
const front = async () => {
  const v = await p.eval("document.visibilityState");
  if (v !== "visible") { execFileSync("node", [path.join(HERE, "front.mjs"), `--port=${port}`]); await sleep(800); console.log("(rig window was " + v + "; restored)"); }
};
const p = await page(port);
await front();
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
if (arg("title") !== "no") {
  if (extra) await p.eval(extra);
  await sleep(1500);
  look("title");
}
for (const id of bouts) {
  await front();
  await p.eval(`__FFG3D__.__test.menu('none')`);
  const r = await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(id)})`);
  await p.eval(`__FFG3D__.__test.menu('none')`);
  await p.eval("__BOT__.start()");
  let t0 = null;
  for (let i = 0; i < 400; i++) {
    const s = await p.eval(`(() => { const m = __FFG3D__.match; return m ? { st: m.state, t: m.stateT } : null; })()`);
    if (s && s.st === "fight") { if (t0 == null) t0 = Date.now(); if (Date.now() - t0 > fightSec * 1000) break; }
    if (i % 10 === 0) await front();
    await sleep(150);
  }
  await front();
  if (extra) await p.eval(extra);
  look(`${id}_${r && r.name ? r.name.replace(/[^A-Za-z0-9]+/g, "_") : "bout"}`);
  await p.eval("__BOT__.stop()");
  await p.eval(`__FFG3D__.__test.endMatch()`);
  await sleep(500);
}
p.close();
process.exit(0);
