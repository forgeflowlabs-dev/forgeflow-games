// node qa_oldsave.mjs --port=9335  QA lane: write the old save + binds fixture at document start
// (before the game's scripts run), boot, and report what loaded; then open armoury/smith/training.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const p = await page(9334);
await p.send("Runtime.enable"); await p.send("Page.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "warning") errs.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
const fx = JSON.parse(fs.readFileSync(path.join(HERE, "fixtures", "old_binds_armoured_save.json"), "utf8"));
const src = `if (!sessionStorage.getItem('qa_once')) { sessionStorage.setItem('qa_once', '1'); localStorage.setItem('colosseum_save_v1', ${JSON.stringify(typeof fx.colosseum_save_v1 === "string" ? fx.colosseum_save_v1 : JSON.stringify(fx.colosseum_save_v1))}); localStorage.setItem('colosseum_binds', ${JSON.stringify(typeof fx.colosseum_binds === "string" ? fx.colosseum_binds : JSON.stringify(fx.colosseum_binds))}); }`;
const { identifier } = await p.send("Page.addScriptToEvaluateOnNewDocument", { source: src });
await p.eval("sessionStorage.removeItem('qa_once')");
await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/index.html" });
for (let i = 0; i < 200; i++) { await sleep(250); if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test)").catch(() => false)) break; }
await sleep(3000);
await p.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
console.log(JSON.stringify(await p.eval("({inv: JSON.stringify(__FFG3D__.__test.inv()).slice(0, 300), kick: __FFG3D__.input.binds.kick, buttons: __FFG3D__.__test.menuButtons().slice(0, 2)})")));
const out = path.join(HERE, "shots", "qa_duel", "gcheck");
const shot = async (n) => { const s = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 70, clip: { x: 0, y: 0, width: 2560, height: 1330, scale: 0.45 } }); fs.writeFileSync(path.join(out, n), Buffer.from(s.data, "base64")); };
const r = [];
for (const [label, c] of [["continue", "Continue"], ["armoury", "Armoury"], ["back1", "Back/Return/Close/Done/Leave"], ["smith", "Blacksmith"], ["back2", "Back/Return/Close/Done/Leave"], ["training", "Training"]]) {
  const x = await clickText(p, c); r.push([label, x && (x.label || (x.miss && "MISS " + x.miss.slice(0, 8).join("|")))]); await sleep(1600); await shot(`o_${label}.jpg`);
}
console.log(JSON.stringify(r, null, 0));
console.log("errors", JSON.stringify(errs));
p.close(); process.exit(0);
