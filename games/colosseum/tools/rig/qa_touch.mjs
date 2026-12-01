// node qa_touch.mjs --port=9335 [--bout=t1]
// QA lane (2026-12-01): phone emulation 844x390 with touch; starts the tutorial bout from the
// title screen BY TAPS, photographs the fight HUD, then presses the on-screen duel buttons with
// real CDP touch events and reports the sim events each produced; pause blocks them.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9335);
const out = path.join(HERE, "shots", "qa_duel", "phone"); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push("[error] " + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
const W = 844, H = 390;
await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: true, screenWidth: W, screenHeight: H });
await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/index.html?ffg_touch=1" });
for (let i = 0; i < 200; i++) { await sleep(250); if (await p.eval("!!(window.__FFG3D__ && __FFG3D__.__test)").catch(() => false)) break; }
await sleep(2500);
const shot = async (name) => { const s = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 75 }); fs.writeFileSync(path.join(out, name), Buffer.from(s.data, "base64")); };
const tap = async (x, y, ms = 60) => {
  await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
  await sleep(ms);
  await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
const tapText = async (t) => {
  const r = await p.eval(`(() => { const b = [...document.querySelectorAll('button')].find(b => { const q = b.getBoundingClientRect(); return q.width > 4 && b.textContent.trim().replace(/\\s+/g,' ').toLowerCase().startsWith(${JSON.stringify(t.toLowerCase())}); }); if (!b) return null; b.scrollIntoView({block:'center'}); const q = b.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; })()`);
  if (!r) return false; await tap(r.x, r.y); await sleep(1200); return true;
};
await shot("t00_title.jpg");
console.log("tap Begin/Continue", (await tapText("Continue")) || (await tapText("Begin")));
console.log("tap Enter", await tapText("Enter the Arena"));
await shot("t01_card.jpg");
console.log("tap Wooden", await tapText("Wooden Swords"));
for (let i = 0; i < 300; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state === 'fight'")) break; await sleep(100); }
await sleep(800);
await shot("t02_fight.jpg");
const info = await p.eval(`(() => { const I = __FFG3D__.input; const pr = document.getElementById('hd-prompt'); const bs = [...document.querySelectorAll('[data-tb], .tb, [class*=touch] button, [class*=tb-]')].filter(e => { const q = e.getBoundingClientRect(); return q.width > 10 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'; }).map(e => { const q = e.getBoundingClientRect(); return { t: (e.textContent || '').trim().slice(0, 12), cls: String(e.className).slice(0, 40), x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.width), h: Math.round(q.height) }; }); return { touchUI: I.isTouchUI(), prompt: pr && pr.textContent, tb: I._tb ? Object.fromEntries(Object.entries(I._tb).filter(([k, v]) => v && v.el).map(([k, v]) => { const q = v.el.getBoundingClientRect(); return [k, { x: Math.round(q.x + q.width / 2), y: Math.round(q.y + q.height / 2), w: Math.round(q.width), vis: getComputedStyle(v.el).display !== 'none' && q.width > 0 }]; })) : null, els: bs }; })()`);
console.log(JSON.stringify(info, null, 1));
await p.eval(`(() => { const C = __FFG3D__.match.combat; window.__QEV__ = []; const em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __QEV__.push(e); return e; }; return 1; })()`);
const drain = () => p.eval(`__QEV__.splice(0).filter(e => (e.id || e.attacker) === 'player').map(e => e.type + (e.move ? ':' + e.move : '') + (e.step ? ':' + e.step : '') + (e.upgrade ? ':UPG' : ''))`);
const rest = async () => { for (let i = 0; i < 40; i++) { const s = await p.eval("({ph: __FFG3D__.match.player.phase, st: __FFG3D__.match.player.stamina})"); if (s.ph === 'idle' && s.st > 60) break; await sleep(150); } };
const B = info.tb || {};
const res = {};
const T = async (name, fn) => { await rest(); await drain(); await fn(); await sleep(900); res[name] = await drain(); console.log(name.padEnd(26), JSON.stringify(res[name])); };
if (B.attack) {
  await T("ATTACK tap", () => tap(B.attack.x, B.attack.y, 70));
  await T("ATTACK hold 450ms", () => tap(B.attack.x, B.attack.y, 450));
  if (B.kick) await T("KICK tap", () => tap(B.kick.x, B.kick.y, 70));
  if (B.guard) await T("GUARD tap", () => tap(B.guard.x, B.guard.y, 90));
  if (B.guard) await T("GUARD hold 800", async () => { await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: B.guard.x, y: B.guard.y, id: 1 }] }); await sleep(400); res.guardBlocking = await p.eval("__FFG3D__.match.player.blocking"); await sleep(400); await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); });
  if (B.step) await T("STEP tap", () => tap(B.step.x, B.step.y, 70));
  // stick held left + STEP (two thumbs)
  if (B.step) await T("stick left + STEP", async () => {
    const sx = 120, sy = H - 110;
    await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: sx, y: sy, id: 2 }] });
    await sleep(50);
    await p.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: sx - 60, y: sy, id: 2 }] });
    await sleep(120);
    await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: sx - 60, y: sy, id: 2 }, { x: B.step.x, y: B.step.y, id: 3 }] });
    await sleep(70);
    await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [{ x: sx - 60, y: sy, id: 2 }] });
    await sleep(100);
    await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  });
  await shot("t03_after_buttons.jpg");
  // pause via the shell, then tap where the buttons were
  await p.eval("__PAUSE__.pause()"); await sleep(500);
  await shot("t04_paused.jpg");
  await drain();
  for (const k of ["attack", "kick", "guard", "step"]) if (B[k]) await tap(B[k].x, B[k].y, 80);
  await sleep(300);
  res.whilePaused = await drain();
  res.pausedStill = await p.eval("__PAUSE__.paused");
  await p.eval("__PAUSE__.resume()"); await sleep(800);
  res.afterResume = await drain();
  console.log("paused taps:", JSON.stringify(res.whilePaused), "still paused:", res.pausedStill, "after resume:", JSON.stringify(res.afterResume));
}
await sleep(1500);
await shot("t05_prompt.jpg");
console.log("prompt now:", await p.eval("(document.getElementById('hd-prompt')||{}).textContent"));
console.log("errors", JSON.stringify(errs));
await p.send("Emulation.clearDeviceMetricsOverride"); await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
p.close(); process.exit(0);
