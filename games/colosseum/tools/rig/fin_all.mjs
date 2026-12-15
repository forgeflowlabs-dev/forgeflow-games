// Finish lane copy (port 9334, output shots/finish) of the critic own_all.mjs: (1) every ladder bout starts: startMatch(id) by the rig hook, wait for 'fight' (or a
// joust charge), record exceptions; (2) --bot=a,b,c: 60 s of the rig audit bot (bot.js, real keys) per bout.
// node own_all.mjs --port=9335 [--bot=v1,v3,p1,k1,p3,m1] [--botsecs=60] [--skipstart]
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334);
const p = await page(port);
const errs = [];
await p.send("Runtime.enable");
p.on("Runtime.exceptionThrown", (e) => errs.push({ at: cur, exc: (e.exceptionDetails && (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text) || "").slice(0, 300) }));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push({ at: cur, console: (e.args || []).map((x) => x.value || x.description).join(" ").slice(0, 300) }); });
let cur = "-";
const ids = await p.eval("(async () => (await import('./runtime/data/roster.js')).LADDER.map((d) => d.id))()");
const out = { start: [], bot: [] };
if (!process.argv.includes("--skipstart")) for (const id of ids) {
  cur = id; const n0 = errs.length; const t0 = Date.now();
  await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(id)}), 1)`);
  let st = "none";
  for (let i = 0; i < 300; i++) { st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'"); if (st === "fight") break; await sleep(100); }
  await sleep(1500);
  const info = await p.eval(`(() => { const m = __FFG3D__.match; if (!m) return null; const C = m.combat; return { st: m.state, foes: m.joust ? 1 : C.fighters.filter((f) => f.team !== 0 && f.alive).length, t: +m.time.toFixed(1) }; })()`);
  out.start.push({ id, reachedFight: st === "fight", ms: Date.now() - t0, info, newErrs: errs.length - n0 });
  console.log(id, st, Date.now() - t0, "ms", JSON.stringify(info), "errs", errs.length - n0);
}
if (arg("bot", null)) {
  await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
  for (const id of arg("bot").split(",")) {
    cur = "bot:" + id; const n0 = errs.length;
    await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(id)}), 1)`);
    for (let i = 0; i < 300; i++) { if ((await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'")) === "fight") break; await sleep(100); }
    await p.eval("__BOT__.start()");
    const t0 = Date.now(); let last = null, frozen = 0, prevT = -1;
    while (Date.now() - t0 < +arg("botsecs", 60) * 1000) {
      last = await p.eval(`(() => { const m = __FFG3D__.match; return m ? { st: m.state, t: +m.time.toFixed(2), php: m.player ? +m.player.hp.toFixed(0) : null, v: m.verdict ? !!m.verdict.playerWon : null } : { st: 'none' }; })()`);
      if (last.st === "fight" && last.t === prevT) frozen++; prevT = last.t;
      if (last.st !== "fight" && last.st !== "salute" && last.st !== "entry" && last.st !== "intro") break;
      await sleep(1000);
    }
    await p.eval("__BOT__.stop()");
    out.bot.push({ id, secs: (Date.now() - t0) / 1000, last, frozenSamples: frozen, newErrs: errs.length - n0 });
    console.log("bot", id, JSON.stringify(last), "frozen", frozen, "errs", errs.length - n0);
  }
}
const uniq = {}; for (const e of errs) { const k = (e.exc || e.console || "").slice(0, 160); uniq[k] = uniq[k] || { n: 0, first: e.at }; uniq[k].n++; }
out.errors = uniq;
fs.writeFileSync(path.join(HERE, "shots", "finish", `all_${Date.now()}.json`), JSON.stringify(out, null, 1));
console.log(JSON.stringify(uniq, null, 1));
p.close(); process.exit(0);
