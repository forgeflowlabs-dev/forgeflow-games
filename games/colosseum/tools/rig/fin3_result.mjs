// Finish-3: play a bout with the rig bot to its result card; print the card's TIME tile and the sim's times.
// node fin3_result.mjs --bout=t3 --out=shots/finish/fin3_result_t3.jpg
import fs from "node:fs"; import { page, sleep } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const p = await page(9334); const bout = arg("bout", "t3");
await p.eval(fs.readFileSync(new URL("./bot.js", import.meta.url), "utf8"));
await p.eval(`(window.__R__ = null, __FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('${bout}'), 1)`);
await p.eval(`(() => { const t = setInterval(() => { const m = __FFG3D__.match; if (m && m.result) { window.__R__ = { duration: m.result.duration, fightTime: m.result.fightTime }; clearInterval(t); } }, 50); return 1; })()`);
let introCard = null;
for (let i = 0; i < 400; i++) { const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'"); if (!introCard && st === 'intro') introCard = await p.eval("(document.getElementById('hd-intro') || {}).innerText"); if (st === "fight") break; await sleep(100); }
await p.eval("__BOT__.start()");
for (let i = 0; i < 240; i++) { const r = await p.eval("window.__R__"); if (r) break; await sleep(1000); }
await p.eval("__BOT__.stop()"); await sleep(6000);
const tile = await p.eval(`[...document.querySelectorAll('.cl-tile')].map((t) => t.innerText.replace(/\s+/g, ' ')).join(' | ')`);
const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 70 }); fs.writeFileSync(arg("out", `shots/finish/fin3_result_${bout}.jpg`), Buffer.from(r.data, "base64"));
console.log(JSON.stringify({ sim: await p.eval("window.__R__"), tiles: tile, introCard: introCard && introCard.replace(/\s+/g, " ").slice(0, 200) }));
p.close(); process.exit(0);
