// node duel_sweep.mjs --port=9334 [--bouts=all|t1,g4,...] [--play=0] [--url=...] [--label=name]
// Duel-onscreen lane, check G. For each bout: start it by the test hook, wait
// for the fight (or the joust's first pass), let the rig bot (bot.js) play for
// --play seconds of real time (0 = start only, a few seconds of the fight), and
// collect every page exception and console error / warning. Also counts the
// cast's own error list and the move / react logs, per bout.
// Out: runs/<label>_sweep.json and one line per bout.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), play = +arg("play", 0), label = arg("label", "sweep");
const url = arg("url", null);
const p = await page(port);
await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + ((e.exceptionDetails.exception && e.exceptionDetails.exception.description) || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "assert") errs.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
if (url) {
  await p.send("Page.navigate", { url });
  for (let i = 0; i < 300; i++) { await sleep(200); try { if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test)")) break; } catch (e) { /* loading */ } }
  await sleep(1500);
}
const bootErrs = errs.splice(0);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
let ids = arg("bouts", "all");
if (ids === "all") ids = (await p.eval("__FFG3D__.__test.ladder().map(m => m.id)"));
else ids = ids.split(",");
const out = { label, url, bootErrs, bouts: [] };
for (const id of ids) {
  errs.length = 0;
  const t0 = Date.now();
  let st = null;
  try {
    await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.clearCues(), (window.__CASTMARK__ = (__FFG3D__.cast.moveLog||[]).length), __FFG3D__.__test.startMatch(${JSON.stringify(id)}).then(() => 1))`);
  } catch (e) { errs.push("startMatch threw: " + e.message); }
  for (let i = 0; i < 160; i++) {
    st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'");
    if (st === "fight" || st === "done" || st === "verdict") break;
    await sleep(100);
  }
  if (play > 0) {
    await p.eval("__BOT__.start()");
    const tEnd = Date.now() + play * 1000;
    while (Date.now() < tEnd) { await sleep(500); const s = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'"); if (s === "done" || s === "none") break; }
    await p.eval("__BOT__.stop()");
  } else await sleep(2500);
  const info = await p.eval(`(() => { const m = __FFG3D__.match; const c = __FFG3D__.cast; const ml = (c.moveLog || []).slice(window.__CASTMARK__ || 0);
    return { state: m ? m.state : 'none', t: m ? +m.time.toFixed(1) : 0, castErrors: (c.errors || []).length, moves: ml.length,
      moveKinds: [...new Set(ml.map((x) => x.move + ':' + x.clip))].slice(0, 12), hp: m && m.player ? Math.round(m.player.hp) : null,
      fighters: m ? m.combat.fighters.length : 0, fallbacks: (c.fallbacks || []).length }; })()`);
  const row = { id, ms: Date.now() - t0, ...info, errors: errs.slice(0, 8), nErrors: errs.length };
  out.bouts.push(row);
  console.log(`${id.padEnd(4)} state=${row.state} t=${row.t} moves=${row.moves} errs=${row.nErrors} ${row.errors.slice(0, 2).join(" | ").slice(0, 200)}`);
}
try { await p.eval("(__FFG3D__.__test.endMatch(), 1)"); } catch (e) { /* */ }
fs.writeFileSync(path.join(HERE, "runs", `${label}_sweep.json`), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ bouts: out.bouts.length, withErrors: out.bouts.filter((b) => b.nErrors).length, bootErrs: bootErrs.length }));
p.close(); process.exit(0);
