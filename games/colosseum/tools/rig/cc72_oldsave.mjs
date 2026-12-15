// v72 critic: load a save WRITTEN BY THE LIVE v70 CODE (git HEAD inventory.toJSON, no settings.drama) into the
// working tree and report what loaded. node cc72_oldsave.mjs <save.json>
import fs from "node:fs";
import { page, sleep } from "./cdp.mjs";
const save = fs.readFileSync(process.argv[2], "utf8").trim();
const p = await page(9334);
await p.send("Runtime.enable"); await p.send("Page.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push("[error] " + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
const src = `if (!sessionStorage.getItem('cc72_once')) { sessionStorage.setItem('cc72_once', '1'); localStorage.setItem('colosseum_save_v1', ${JSON.stringify(save)}); }`;
const { identifier } = await p.send("Page.addScriptToEvaluateOnNewDocument", { source: src });
await p.eval("sessionStorage.removeItem('cc72_once')");
await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/index.html" });
for (let i = 0; i < 300; i++) { await sleep(250); if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test && document.querySelectorAll('button').length > 2)").catch(() => false)) break; }
await sleep(3000);
await p.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
console.log(JSON.stringify({ errs, state: await p.eval("({ gold: __FFG3D__.inventory.gold, wins: __FFG3D__.inventory.wins, settings: __FFG3D__.inventory.settings, drama: __FFG3D__.inventory.dramaticMoments(), difficulty: __FFG3D__.inventory.difficulty(), buttons: [...document.querySelectorAll('button')].filter(b=>b.offsetParent).map(b=>b.innerText.trim().replace(/\s+/g,' ').slice(0,40)).slice(0,4) })") }, null, 1));
p.close(); process.exit(0);
