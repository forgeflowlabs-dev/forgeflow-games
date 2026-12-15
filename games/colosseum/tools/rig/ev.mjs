// node ev.mjs [--port=N] "<js expression>"   |   node ev.mjs [--port=N] @file.js
// One-shot evaluate in the audit Chrome's game tab; prints the JSON result.
import fs from "node:fs";
import { page } from "./cdp.mjs";
const a = process.argv.slice(2);
const port = +(a.find((x) => x.startsWith("--port="))?.split("=")[1] || 9333);
let src = a.filter((x) => !x.startsWith("--port=")).join(" ");
if (src.startsWith("@")) src = fs.readFileSync(src.slice(1), "utf8");
const p = await page(port);
try {
  const v = await p.eval(src);
  console.log(typeof v === "string" ? v : JSON.stringify(v, null, 1));
} catch (e) { console.log("ERR " + e.message); }
p.close();
