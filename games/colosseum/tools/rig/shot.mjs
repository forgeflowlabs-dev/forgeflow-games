// node shot.mjs <out.jpg> [--port=N] [--q=70]  — screenshot of the audit Chrome tab.
import fs from "node:fs";
import path from "node:path";
import { page, HERE } from "./cdp.mjs";
const a = process.argv.slice(2);
const port = +(a.find((x) => x.startsWith("--port="))?.split("=")[1] || 9333);
const q = +(a.find((x) => x.startsWith("--q="))?.split("=")[1] || 72);
const out = path.join(HERE, "shots", a.find((x) => !x.startsWith("--")) || "shot.jpg");
fs.mkdirSync(path.dirname(out), { recursive: true });
const p = await page(port);
const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: q });
fs.writeFileSync(out, Buffer.from(r.data, "base64"));
console.log(out);
p.close();
