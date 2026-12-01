// node trace_win.mjs --label=<name> [--seconds=5] [--port=9333]
// Chrome trace of whatever the rig page is doing now (no navigation), for
// trace_summary.py. Tracing slows frames: never time a run that is traced.
import path from "node:path";
import { browser, sleep, HERE } from "./cdp.mjs";
import { traceStart, traceStop } from "./boot.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const b = await browser(+arg("port", 9333));
await traceStart(b);
await sleep(+arg("seconds", 5) * 1000);
const f = path.join(HERE, "traces", `${arg("label", "win")}_win.json`);
console.log(f, await traceStop(b, f));
b.close(); process.exit(0);
