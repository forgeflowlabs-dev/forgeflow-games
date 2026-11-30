// node _fx_ev.mjs --port=9888 <file.js | "expr">  : evaluate in the page (awaits promises), print JSON
import fs from "node:fs";
import { page } from "./cdp.mjs";
const args = process.argv.slice(2);
const port = +(args.find((a) => a.startsWith("--port=")) || "--port=9888").slice(7);
const src = args.filter((a) => !a.startsWith("--"))[0];
const code = fs.existsSync(src) ? fs.readFileSync(src, "utf8") : src;
const p = await page(port);
try { const r = await p.eval(code); console.log(typeof r === "string" ? r : JSON.stringify(r, null, 1)); } catch (e) { console.log("EVAL ERROR", String(e && e.message || e).slice(0, 2000)); }
p.close(); process.exit(0);
