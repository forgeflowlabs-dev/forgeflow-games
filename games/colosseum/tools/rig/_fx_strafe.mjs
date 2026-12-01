// node _fx_strafe.mjs --port=9888 --bout=g1 --label=fx   -> shots/strafe_<label>.json (rows of critic_strafe.js)
// Fix lane: starts a bout, waits for FIGHT, runs the critic's deterministic footwork probe.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9888), bout = arg("bout", "g1"), label = arg("label", "fx");
const p = await page(port);
try { await p.eval(`__FFG3D__.__test.menu('none')`); } catch {}
console.log("start", JSON.stringify(await p.eval(`__FFG3D__.__test.startMatch(${JSON.stringify(bout)})`)));
for (let i = 0; i < 200; i++) { const s = await p.eval("__FFG3D__.match && __FFG3D__.match.state"); if (s === "fight") break; await sleep(100); }
const r = await p.eval(fs.readFileSync(path.join(HERE, "critic_strafe.js"), "utf8"));
console.log(JSON.stringify(r));
const rows = await p.eval("JSON.stringify(window.__CRIT_STRAFE__ || [])");
const out = path.join(HERE, "shots", `strafe_${label}.json`);
fs.writeFileSync(out, rows);
const stats = await p.eval("JSON.stringify(__FFG3D__.cast.actors().map(a => ({ id: a.id, stats: a.stats })))");
console.log(stats);
try { await p.eval("window.__PAUSE__ && __PAUSE__.resume && __PAUSE__.resume(); __FFG3D__.__test.endMatch && __FFG3D__.__test.endMatch()"); } catch {}
console.log(out);
p.close(); process.exit(0);
