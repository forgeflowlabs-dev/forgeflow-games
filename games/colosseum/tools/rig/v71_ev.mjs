import fs from "node:fs"; import { page } from "./cdp.mjs";
const a = process.argv.slice(2); const port = +(a.find((x) => x.startsWith("--port="))?.split("=")[1] || 9335);
let js = a.filter((x) => !x.startsWith("--port="))[0]; if (js.startsWith("@")) js = fs.readFileSync(js.slice(1), "utf8");
const p = await page(port); try { console.log(JSON.stringify(await p.eval(js), null, 1)); } catch (e) { console.log("ERR", e.message); } p.close(); process.exit(0);
