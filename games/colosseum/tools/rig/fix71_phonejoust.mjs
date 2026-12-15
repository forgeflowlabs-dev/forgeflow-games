// v71 fixer: the joust on a phone (844x390, real touch). Starts j1 (test hook), taps the on-screen LANCE button
// (by its place on screen, a real touchStart/touchEnd) about 0.3 s before the riders meet on each pass, photographs
// the screen every ~0.8 s and logs the prompt line, the button's label/box and the result.
// node fix71_phonejoust.mjs --port=9334 [--tag=p_j1] [--seconds=70]
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), secs = +arg("seconds", 70), tag = arg("tag", "p_j1");
const out = path.join(HERE, "shots", "v71", "fixer", tag); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
await p.send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await sleep(800);
await p.eval(`(async () => { const t = __FFG3D__.__test; t.endMatch(); await t.startMatch('j1'); t.menu('none'); return 1 })()`);
let n = 0; const shot = async () => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 72 }); fs.writeFileSync(path.join(out, `s_${String(n++).padStart(3, "0")}.jpg`), Buffer.from(r.data, "base64")); };
const log = { taps: [], states: [], prompts: [] };
const t0 = Date.now(); let lastShot = 0, tappedPass = -1, lastPrompt = null;
while (Date.now() - t0 < secs * 1000) {
  const s = await p.eval(`(() => { const m = __FFG3D__.match; if (!m) return null; const J = m.joust; const P = J && J.riders.player, O = J && J.riders.opponent;
    const b = document.querySelector('#cl-touch .clt-attack'); const q = b && b.offsetParent !== null ? b.getBoundingClientRect() : null;
    const pr = document.getElementById('hd-prompt');
    return { st: m.state, js: J && J.state, pass: J && J.pass, gap: P && O ? Math.abs(P.x - O.x) : null, v: P ? (P.speed + O.speed) : 0,
      btn: q ? { x: q.x + q.width / 2, y: q.y + q.height / 2, w: q.width, label: b.innerText.trim() } : null,
      shown: [...document.querySelectorAll('#cl-touch .clt-btn')].filter((e) => getComputedStyle(e).display !== 'none' && e.offsetParent !== null).map((e) => e.className.replace('clt-btn ', '')),
      prompt: pr ? pr.innerText.trim() : '', res: m.result ? { won: m.result.playerWon ?? m.verdict?.playerWon } : null } })()`);
  if (!s) break;
  if (s.prompt !== lastPrompt) { log.prompts.push({ ms: Date.now() - t0, prompt: s.prompt }); lastPrompt = s.prompt; }
  if (s.js === "charge" && s.btn && s.gap !== null && s.v > 0 && tappedPass !== s.pass && (s.gap - 3.2) / s.v < 0.32) {
    await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: s.btn.x, y: s.btn.y, id: 3 }] });
    await sleep(90);
    await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    tappedPass = s.pass; log.taps.push({ ms: Date.now() - t0, pass: s.pass, gap: +s.gap.toFixed(2), btn: s.btn });
    await shot();
  }
  if (Date.now() - lastShot > 800) { lastShot = Date.now(); log.states.push({ ms: Date.now() - t0, st: s.st, js: s.js, pass: s.pass, shown: s.shown, label: s.btn && s.btn.label }); await shot(); }
  if (s.st === "exit" || s.st === "done") break;
  await sleep(30);
}
log.result = await p.eval(`(() => { const m = __FFG3D__.match; return m ? { st: m.state, joust: m.joust && m.joust.result, errs: window.__OWNERR__ || null } : null })()`);
log.cues = await p.eval("(__FFG3D__.__test.cues() || []).slice(-30)");
fs.writeFileSync(path.join(out, "live.json"), JSON.stringify(log, null, 1));
console.log(JSON.stringify({ taps: log.taps, prompts: log.prompts, result: log.result, shots: n, statesShown: [...new Set(log.states.map((x) => (x.shown || []).join("+") + ":" + x.label))] }, null, 1));
await p.send("Emulation.clearDeviceMetricsOverride"); await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
process.exit(0);
