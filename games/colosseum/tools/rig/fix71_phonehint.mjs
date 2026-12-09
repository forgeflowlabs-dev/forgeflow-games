// v71 fixer: the 'uncovered' hint at 844x390 with touch, in ONE CDP session (the emulated size holds only while it is
// open). Starts t2 (test hook), waits for the fight, sends the sim event through the real handler, photographs.
// node fix71_phonehint.mjs --port=9334 --out=shots/v71/fixer/p_uncovered_hint_844.jpg
import fs from "node:fs";
import { page, sleep } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const p = await page(+arg("port", 9334));
await p.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await sleep(800);
await p.eval(`(async () => { const t = __FFG3D__.__test; t.endMatch(); await t.startMatch(${JSON.stringify(arg("bout", "t2"))}); t.menu('none'); return 1 })()`);
for (let i = 0; i < 200; i++) { const s = await p.eval("(() => { const m = __FFG3D__.match; return m.state === 'fight' && m.stateT > 3 })()"); if (s) break; await sleep(100); }
await p.eval("(() => { __FFG3D__.match.combat.emit('uncovered', { id: 'player', by: 'x', window: 8 }); return 1 })()");
await sleep(500);
const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 80 });
fs.writeFileSync(arg("out", "p_hint.jpg"), Buffer.from(r.data, "base64"));
console.log(JSON.stringify(await p.eval("(() => { const h = document.querySelector('.hd-hint'); const q = h.getBoundingClientRect(); return { text: h.innerText, w: Math.round(q.width), h: Math.round(q.height), top: Math.round(q.top), vw: innerWidth, vh: innerHeight } })()")));
await p.send("Emulation.clearDeviceMetricsOverride"); await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
process.exit(0);
