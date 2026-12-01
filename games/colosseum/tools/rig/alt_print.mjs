// node alt_print.mjs — prints window.__ALT_RES__ (last alt.js run) as a table
import { page } from "./cdp.mjs";
const p = await page(+(process.argv.find((x) => x.startsWith("--port="))?.split("=")[1] || 9333));
const r = await p.eval("window.__ALT_RES__ || []");
for (const x of r) console.log(x.name.padEnd(20), "frame med", x.frames?.med, "mean", x.frames?.mean, "p90", x.frames?.p90, "p99", x.frames?.p99, ">50", x.frames?.over50, ">100", x.frames?.over100, "| win-med med", x.winMedians?.med, "p10..p90", x.winMedians && `${x.winMedians.p90}`, "n", x.winMedians?.n, "| gpu", x.gpu?.med);
p.close(); process.exit(0);
