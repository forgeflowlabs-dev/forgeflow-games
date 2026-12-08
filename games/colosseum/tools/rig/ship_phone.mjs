// node ship_phone.mjs --port=9334 [--bout=v1] [--seconds=20]
// Ship-screen lane (2026-12-01): the phone pass of the fight. 844x390 mobile emulation with touch
// and ?ffg_touch=1. Starts the tutorial bout from the title BY TAPS (its prompts must name the real
// on-screen buttons), then a duel (--bout, test hook), and:
//  1. layout: every duel button's rectangle, the shell's bar (#__ff_controls__), and every visible
//     HUD text box; reports any overlap between a button and the shell bar or a HUD text box,
//     and any button off screen;
//  2. presses each duel button with real CDP touch events and reports the sim events it made;
//  3. photographs the fight while a scripted thumb plays it (taps ATTACK / GUARD / KICK / STEP on
//     the real buttons, the stick held toward the foe), one frame every ~0.4 s;
//  4. the prompt texts on screen.
// Out: shots/ship_screen/phone/*.jpg and phone.json. Exceptions and console errors are collected.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "v1"), secs = +arg("seconds", 20);
const out = path.join(HERE, "shots", "ship_screen", "phone"); fs.mkdirSync(out, { recursive: true });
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
const shot = async (name) => { const s = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 78 }); fs.writeFileSync(path.join(out, name), Buffer.from(s.data, "base64")); };
const touch = (type, pts) => p.send("Input.dispatchTouchEvent", { type, touchPoints: pts });
const tap = async (x, y, ms = 60) => { await touch("touchStart", [{ x, y, id: 1 }]); await sleep(ms); await touch("touchEnd", []); };
const tapText = async (t) => {
  const r = await p.eval(`(() => { const b = [...document.querySelectorAll('button')].find(b => { const q = b.getBoundingClientRect(); return q.width > 4 && b.textContent.trim().replace(/\\s+/g,' ').toLowerCase().startsWith(${JSON.stringify(t.toLowerCase())}); }); if (!b) return null; b.scrollIntoView({block:'center'}); const q = b.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; })()`);
  if (!r) return false; await tap(r.x, r.y); await sleep(1200); return true;
};
const LAYOUT = `(() => {
  const R = (el) => { const q = el.getBoundingClientRect(); return { x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.width), h: Math.round(q.height) }; };
  const vis = (el) => { const cs = getComputedStyle(el); const q = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05 && q.width > 2 && q.height > 2; };
  const btns = [...document.querySelectorAll('#cl-touch .clt-btn')].filter(vis).map((e) => ({ k: e.className.replace(/.*clt-(\\w+).*/, '$1'), label: e.textContent.trim(), ...R(e) }));
  const bar = document.getElementById('__ff_controls__');
  const shell = bar && vis(bar) ? R(bar) : null;
  // HUD text boxes that carry words (leaf-ish elements with text)
  const hud = [...document.querySelectorAll('#hud *')].filter((e) => vis(e) && e.children.length === 0 && (e.textContent || '').trim().length > 1 && !e.closest('#cl-touch')).map((e) => ({ t: e.textContent.trim().slice(0, 40), id: e.id || e.className.toString().slice(0, 30), ...R(e) }));
  const ov = (a, b) => !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
  const issues = [];
  for (const b of btns) {
    if (b.x < 0 || b.y < 0 || b.x + b.w > innerWidth || b.y + b.h > innerHeight) issues.push('off-screen ' + b.k);
    if (shell && ov(b, shell)) issues.push('button ' + b.k + ' under the shell bar');
    for (const h of hud) if (ov(b, h)) issues.push('button ' + b.k + ' over HUD text "' + h.t + '"');
    for (const c of btns) if (c !== b && c.k < b.k && ov(b, c)) issues.push('buttons ' + b.k + '/' + c.k + ' overlap');
  }
  for (const h of hud) if (shell && ov(h, shell)) issues.push('HUD text "' + h.t + '" under the shell bar');
  const prompt = document.getElementById('hd-prompt'), hint = document.getElementById('hd-hint');
  return { vw: innerWidth, vh: innerHeight, btns, shell, hudN: hud.length, hud, issues, prompt: prompt && prompt.textContent, hint: hint && hint.textContent };
})()`;
const res = { errs };
await shot("p00_title.jpg");
res.tapBegin = (await tapText("Continue")) || (await tapText("Begin"));
res.tapEnter = await tapText("Enter the Arena");
await shot("p01_card.jpg");
res.tapWooden = await tapText("Wooden Swords");
for (let i = 0; i < 300; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state === 'fight'")) break; await sleep(100); }
await sleep(900);
await shot("p02_tutorial.jpg");
res.tutorial = await p.eval(LAYOUT);
// the tutorial's prompts over its first lessons: walk in with the stick, tap ATTACK
const prompts = new Set();
const grabPrompt = async () => { const t = await p.eval("(document.getElementById('hd-prompt')||{}).textContent || ''"); if (t) prompts.add(t); };
await grabPrompt();
const B0 = Object.fromEntries(res.tutorial.btns.map((b) => [b.k, { x: b.x + b.w / 2, y: b.y + b.h / 2 }]));
const sx = 120, sy = H - 110;
await touch("touchStart", [{ x: sx, y: sy, id: 2 }]);
for (let i = 0; i < 30; i++) { await touch("touchMove", [{ x: sx, y: sy - 55, id: 2 }]); await sleep(100); if (i % 6 === 5) await grabPrompt(); }
await touch("touchEnd", []);
for (let i = 0; i < 6; i++) { if (B0.attack) await tap(B0.attack.x, B0.attack.y, 70); await sleep(450); await grabPrompt(); }
await shot("p03_tutorial_lessons.jpg");
res.tutorialPrompts = [...prompts];
// --- a duel ---
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch(${JSON.stringify(bout)}), 1)`);
for (let i = 0; i < 400; i++) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state === 'fight'")) break; await sleep(100); }
await sleep(700);
await shot("p10_duel_start.jpg");
res.duel = await p.eval(LAYOUT);
const B = Object.fromEntries(res.duel.btns.map((b) => [b.k, { x: b.x + b.w / 2, y: b.y + b.h / 2 }]));
await p.eval(`(() => { const C = __FFG3D__.match.combat; window.__QEV__ = []; const em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __QEV__.push({ ...e, st: C.time }); return e; }; return 1; })()`);
const drain = () => p.eval(`__QEV__.splice(0).filter(e => (e.id || e.attacker) === 'player').map(e => e.type + (e.move ? ':' + e.move : '') + (e.step ? ':' + e.step : '') + (e.upgrade ? ':UPG' : ''))`);
const rest = async () => { for (let i = 0; i < 40; i++) { const s = await p.eval("({ph: __FFG3D__.match.player.phase, st: __FFG3D__.match.player.stamina})"); if (s.ph === 'idle' && s.st > 50) break; await sleep(150); } };
res.press = {};
const T = async (name, fn) => { await rest(); await drain(); await fn(); await sleep(800); res.press[name] = await drain(); };
if (B.attack) await T("ATTACK tap", () => tap(B.attack.x, B.attack.y, 70));
if (B.attack) await T("ATTACK hold 450 ms", () => tap(B.attack.x, B.attack.y, 450));
if (B.kick) await T("KICK tap", () => tap(B.kick.x, B.kick.y, 70));
if (B.guard) await T("GUARD tap", () => tap(B.guard.x, B.guard.y, 90));
if (B.step) await T("stick left + STEP", async () => {
  await touch("touchStart", [{ x: sx, y: sy, id: 2 }]); await sleep(50);
  await touch("touchMove", [{ x: sx - 60, y: sy, id: 2 }]); await sleep(120);
  await touch("touchStart", [{ x: sx - 60, y: sy, id: 2 }, { x: B.step.x, y: B.step.y, id: 3 }]); await sleep(70);
  await touch("touchEnd", [{ x: sx - 60, y: sy, id: 2 }]); await sleep(100);
  await touch("touchEnd", []);
});
// --- the scripted thumb plays the duel; a frame every ~0.4 s ---
const t0 = Date.now(); let k = 0; const hints = new Set();
const pressSeq = ["attack", "attack", "guard", "kick", "attack", "step", "guard", "attack"];
while (Date.now() - t0 < secs * 1000) {
  const st = await p.eval("(() => { const m = __FFG3D__.match; if (!m || !m.player) return null; const p = m.player, f = m.combat.hostilesTo(p.team)[0]; return { state: m.state, d: f ? Math.hypot(f.x - p.x, f.z - p.z) : 9, hint: (document.getElementById('hd-hint')||{}).textContent || '' }; })()");
  if (!st || st.state !== "fight") break;
  if (st.hint) hints.add(st.hint);
  const want = pressSeq[k % pressSeq.length];
  if (st.d > 2.2) {           // walk in: the stick pushed up
    await touch("touchStart", [{ x: sx, y: sy, id: 2 }]); await touch("touchMove", [{ x: sx, y: sy - 55, id: 2 }]); await sleep(250); await touch("touchEnd", []);
  } else if (B[want]) await tap(B[want].x, B[want].y, want === "guard" ? 380 : 70);
  if (k % 1 === 0) await shot(`p2${String(k).padStart(2, "0")}_fight.jpg`);
  k++;
  await sleep(150);
}
res.fightFrames = k;
res.fightHints = [...hints];
res.duelEnd = await p.eval(LAYOUT);
await shot("p90_end.jpg");
await p.send("Emulation.clearDeviceMetricsOverride"); await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
fs.writeFileSync(path.join(out, "phone.json"), JSON.stringify(res, null, 1));
console.log(JSON.stringify({ issuesTut: res.tutorial.issues, issuesDuel: res.duel.issues, btns: res.duel.btns, shell: res.duel.shell, press: res.press, tutorialPrompts: res.tutorialPrompts, fightHints: res.fightHints, frames: k, errs }, null, 1));
p.close(); process.exit(0);
