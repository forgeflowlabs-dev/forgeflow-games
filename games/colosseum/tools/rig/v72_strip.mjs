// v72 (2026-12-08): FRAME STRIPS OF EACH MOMENT, drawn by the shipped pipeline. The v72 driver plays the bout
// in real time; the instant drama.log gets a new moment of a wanted kind, the world is HELD (the rig hook
// __test.hold, as duel_strip.mjs) and advanced `every` sim ticks per drawn frame, each frame a screenshot.
// (A held frame runs the same stepSim; the moment's real-time slow-down is measured separately, v72_play.mjs.)
//   node v72_strip.mjs --port=9334 --bout=t2 --kinds=closecall,perfect,riposte,nearmiss,boo --n=16 --every=3 --label=<name> [--seconds=90]
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "t2"), label = arg("label", `strip_${bout}`), N = +arg("n", 16), every = +arg("every", 3);
const kinds = new Set(String(arg("kinds", "closecall,perfect,riposte,nearmiss,boo")).split(","));
const secs = +arg("seconds", 90);
const DIR = path.join(HERE, "shots", "v72cc", label); fs.mkdirSync(DIR, { recursive: true });
const p = await page(port);
const errs = [];
await p.send("Runtime.enable");
// the viewport (and touch) in THIS session, then a fresh load so the game boots with them (--nav=<url>)
if (arg("size", null)) {
  const [w, h] = arg("size").split("x").map(Number), mobile = process.argv.includes("--touch");
  await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
  await p.send("Emulation.setTouchEmulationEnabled", { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
}
if (arg("nav", null)) {
  await p.send("Page.navigate", { url: arg("nav") });
  for (let i = 0; i < 600; i++) { await sleep(200); try { if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test && __FFG3D__.stats().frames > 30)")) break; } catch (e) { /* loading */ } }
  await sleep(1500);
}
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails && e.exceptionDetails.text || "").slice(0, 200)));
await p.eval(`(window.__V72OPT__ = { late: ${+arg("late", 0.09)}, runAt: ${+arg("runAt", 18)}, runS: ${+arg("runS", 9)}, touch: ${process.argv.includes("--touch")} }, 1)`);
await p.eval(`(__FFG3D__.__test.menu('none'), window.__V72P__ = __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
await p.eval("Promise.resolve(window.__V72P__).then(() => 1)");
await sleep(800);
await p.eval(`(window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', key: 'j' })), setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyJ', key: 'j' })), 60), 1)`);
await p.eval(fs.readFileSync(path.join(HERE, "v72_driver.js"), "utf8"));
const got = {}; const meta = [];
let seen = 0; const t0 = Date.now();
while (Date.now() - t0 < secs * 1000) {
  const L = await p.eval("__FFG3D__.drama.log.length");
  const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'");
  if (st !== "fight" && st !== "entry" && st !== "salute") break;
  if (L > seen) {
    const mo = await p.eval(`__FFG3D__.drama.log[${L - 1}]`);
    seen = L;
    if (kinds.has(mo.kind) && !got[mo.kind]) {
      got[mo.kind] = true;
      await p.eval("(__FFG3D__.__test.hold.on = true, 1)");
      const frames = [];
      for (let i = 0; i < N; i++) {
        const d0 = await p.eval(`(__FFG3D__.__test.hold.steps = ${i === 0 ? 0 : every}, __FFG3D__.__test.hold.drawn)`);
        if (i > 0) for (let k = 0; k < 400; k++) { if (await p.eval(`__FFG3D__.__test.hold.drawn !== ${d0}`)) break; await sleep(5); }
        else await sleep(120);
        const shot = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80 });
        const name = `${mo.kind}_${String(i).padStart(2, "0")}.jpg`;
        fs.writeFileSync(path.join(DIR, name), Buffer.from(shot.data, "base64"));
        frames.push({ name, sim: await p.eval("+__FFG3D__.match.combat.time.toFixed(4)") });
      }
      await p.eval("(__FFG3D__.__test.hold.on = false, 1)");
      meta.push({ moment: mo, frames });
      console.log("strip", mo.kind, frames.length);
    }
  }
  if ([...kinds].every((k) => got[k])) break;
  await sleep(40);
}
await p.eval("(__FFG3D__.__test.hold.on = false, __FFG3D__.__test.hold.onFrame = null, ['KeyW','KeyS','KeyA','ShiftLeft','Space','KeyJ'].forEach((c) => window.dispatchEvent(new KeyboardEvent('keyup', { code: c }))), 1)");
fs.writeFileSync(path.join(DIR, "strips.json"), JSON.stringify({ bout, every, N, meta, errs, missing: [...kinds].filter((k) => !got[k]) }, null, 1));
console.log(JSON.stringify({ got: Object.keys(got), missing: [...kinds].filter((k) => !got[k]), errs }));
p.close(); process.exit(0);
