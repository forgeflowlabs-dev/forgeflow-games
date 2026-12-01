// node la_errs.mjs --port=9333 --bouts=t2,t4,g4 [--seconds=14]
// Lane A (2026-11-30): plays each bout with the rig bot for --seconds of fight and collects every page
// exception and console error / warning raised meanwhile (CDP Runtime events). Prints one line per bout.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9333), bouts = String(arg("bouts", "t2")).split(","), seconds = +arg("seconds", 14);
const p = await page(port);
await p.send("Runtime.enable");
let errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 240)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "warning") errs.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 240)); });
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
const mode = await p.eval("__FFG3D__.cast.mode");
for (const b of bouts) {
  errs = [];
  if (await p.eval("!!__FFG3D__.match")) {
    await p.eval("__FFG3D__.__test.endMatch()");
    for (let i = 0; i < 40; i++) { await sleep(250); if (await p.eval("!__FFG3D__.match && !__FFG3D__.bout")) break; }
    await sleep(1200);
  }
  await p.eval(`(async () => { __FFG3D__.__test.menu('none'); await __FFG3D__.__test.startMatch(${JSON.stringify(b)}); __BOT__.start(); return 1; })()`);
  let fightT = 0, last = null;
  for (let i = 0; i < 400 && fightT < seconds; i++) {
    await sleep(250);
    last = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'");
    if (last === "fight") fightT += 0.25;
    if (last === "done" || last === "none") break;
  }
  await p.eval("__BOT__.stop()");
  const cast = await p.eval("JSON.stringify({errors: __FFG3D__.cast.errors, kitMissing: __FFG3D__.cast.kitMissing, fallbacks: __FFG3D__.cast.fallbacks})");
  console.log(JSON.stringify({ mode, bout: b, fightSeconds: fightT, lastState: last, pageErrors: errs, cast: JSON.parse(cast) }));
}
p.close(); process.exit(0);
