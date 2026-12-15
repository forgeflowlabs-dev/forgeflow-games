// node duel_events.mjs --port=9334 --bout=v1 [--seconds=40] [--label=name]
// Plays one bout in real time with the rig bot (bot.js) as the player and dumps
// the sim's event stream (match.combat.events) with the sim time of each event,
// plus a count per type. Output: runs/<label>_events.json.
// Duel-onscreen lane, 2026-12-01: "know exactly what arrives and when".
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "v1"), secs = +arg("seconds", 40), label = arg("label", `events_${bout}`);
const p = await page(port);
await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
await p.eval(`(window.__EVDUMP__ = [], __FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
// hook the bus: every event the sim emits, with the sim clock and the frame
await p.eval(`(() => { const m = __FFG3D__.match; const C = m.combat; const em = C.emit.bind(C);
  C.emit = (type, data) => { window.__EVDUMP__.push({ t: +C.time.toFixed(4), type, ...data }); return em(type, data); }; return 1; })()`);
await p.eval("__BOT__.start()");
const t0 = Date.now();
while (Date.now() - t0 < secs * 1000) {
  await sleep(500);
  const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'");
  if (st === "done" || st === "none") break;
}
await p.eval("__BOT__.stop()");
const ev = await p.eval("window.__EVDUMP__");
const errs = await p.eval("(window.__ERRS__ || []).slice(-10)");
const count = {};
for (const e of ev) count[e.type] = (count[e.type] || 0) + 1;
fs.mkdirSync(path.join(HERE, "runs"), { recursive: true });
fs.writeFileSync(path.join(HERE, "runs", `${label}_events.json`), JSON.stringify({ bout, count, events: ev }, null, 1));
console.log(JSON.stringify({ bout, n: ev.length, count, errs }));
p.close(); process.exit(0);
