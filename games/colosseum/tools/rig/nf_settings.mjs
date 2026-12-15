// node nf_settings.mjs --port=9334 [--phone] [--w=1536 --h=798]
// New-fight lane (2026-12-01): THE TWO SETTINGS ROWS by real clicks, on a NEW save and on an OLD one.
//  1. a new save (no save in storage): Settings shows "Tiro — forgiving" chosen (the default) and
//     "Blow markers: On"; a bout started now gets difficulty 'easy' and draws its hostile fans.
//  2. click "Gladiator — harder" and "Blow markers Off": the save's settings hold 'normal' and
//     markers:false; a bout started now gets 'normal' and draws NO fan for the foe's blows.
//  3. back to Tiro and On. Each row's buttons are checked for clipping, and the rows for the view.
// Out: shots/new_fight/settings_<desk|phone>/*.jpg + settings.json.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const port = +arg("port", 9334), phone = !!arg("phone");
const W = +arg("w", phone ? 844 : 1536), H = +arg("h", phone ? 390 : 798);
const out = path.join(HERE, "shots", "new_fight", phone ? "settings_phone" : "settings_desk"); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push("[error] " + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: phone ? 2 : 1, mobile: phone, screenWidth: W, screenHeight: H });
if (phone) await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
const url = "http://localhost:8788/games/colosseum/index.html" + (phone ? "?ffg_touch=1" : "");
await p.send("Page.navigate", { url });
const until = async (expr, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await p.eval(expr); if (v) return v; } catch (e) { /* loading */ } await sleep(150); } return null; };
await until("!!(window.__FFG3D__ && __FFG3D__.__test && document.querySelectorAll('#menu button').length)", 90000);
// a NEW save: nothing in storage (the rig profile's own), then reload
await p.eval("(localStorage.removeItem('colosseum_save_v1'), 1)");
await p.send("Page.navigate", { url });
await until("!!(window.__FFG3D__ && __FFG3D__.__test && document.querySelectorAll('#menu button').length)", 90000);
await sleep(2500);
let n = 0;
const shot = async (name) => { n++; const s = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 84 }); fs.writeFileSync(path.join(out, `${String(n).padStart(2, "0")}_${name}.jpg`), Buffer.from(s.data, "base64")); };
const click = async (t, wait = 800) => { let r = null; for (let i = 0; i < 12; i++) { r = await clickText(p, t); if (!r.miss) break; await sleep(250); } await sleep(wait); return r && !r.miss; };
const saved = () => p.eval("(() => { try { const s = JSON.parse(localStorage.getItem('colosseum_save_v1') || 'null'); return s ? { difficulty: s.settings && s.settings.difficulty, markers: s.settings && s.settings.markers } : null; } catch (e) { return 'ERR ' + e.message; } })()");
const rows = () => p.eval(`(() => ["Difficulty", "Blow markers"].map((name) => { const lab = [...document.querySelectorAll('#menu .cl-field .lab')].find((e) => e.textContent.trim().startsWith(name)); if (!lab) return { name, missing: true }; const row = lab.parentElement; const q = row.getBoundingClientRect(); return { name, label: lab.textContent.trim(), inView: q.y >= 0 && q.y + q.height <= innerHeight, btns: [...row.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), on: b.classList.contains('is-on') || b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true', clipped: b.scrollWidth > b.clientWidth + 1 || r.right > innerWidth + 1, w: Math.round(r.width) }; }) }; }))()`);
const scrollTo = (name) => p.eval(`(() => { const lab = [...document.querySelectorAll('#menu .cl-field .lab')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(name)})); if (lab) lab.scrollIntoView({ block: 'center' }); return !!lab; })()`);
// a bout's own difficulty and markers, and whether the foe's blow drew a fan, over a few seconds of fight
const boutCheck = async () => {
  await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('t2'), 1)`);
  await until("__FFG3D__.match && __FFG3D__.match.state === 'fight'", 60000);
  const r = { opts: await p.eval("__FFG3D__.__test.boutOpts()"), matchDifficulty: await p.eval("__FFG3D__.match.difficulty"), markers: await p.eval("__FFG3D__.bout.markers") };
  // watch the foe's swings and the fans the view drew for them (vfx.teleState) for up to 12 s of play
  r.fans = await p.eval(`new Promise((res) => { const G = __FFG3D__, vfx = G.bout.deps.vfx; let swings = 0, drawn = 0; const C = G.match.combat; const em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); if (t === 'swing' && d && d.id !== 'player') { swings++; setTimeout(() => { const s = vfx.teleState && vfx.teleState(d.id); if (s && s.state) drawn++; }, 60); } return e; }; setTimeout(() => res({ swings, drawn }), 12000); })`);
  await p.eval("__FFG3D__.__test.endMatch()"); await sleep(600);
  return r;
};
const res = { errs, W, H };
res.storageBefore = await saved();
res.clickSettings = await click("Settings");
await scrollTo("Difficulty"); await sleep(300);
await shot("settings_new_save");
res.newSave = { rows: await rows(), inv: await p.eval("({ difficulty: __FFG3D__.inventory.difficulty(), markers: __FFG3D__.inventory.blowMarkers() })") };
await click("Back", 700);
res.newSaveBout = await boutCheck();
// 2. Gladiator + markers off
await p.eval("__FFG3D__.__test.menu('settings')").catch(() => null); await sleep(600);
res.clickGladiator = await click("Difficulty Gladiator", 600);
res.clickMarkersOff = await click("Blow markers Off", 600);
await scrollTo("Blow markers"); await sleep(300);
await shot("settings_gladiator_markers_off");
res.changed = { rows: await rows(), saved: await saved() };
await click("Back", 700);
res.changedBout = await boutCheck();
// 3. back
await p.eval("__FFG3D__.__test.menu('settings')").catch(() => null); await sleep(600);
res.clickTiro = await click("Difficulty Tiro", 600);
res.clickMarkersOn = await click("Blow markers On", 600);
res.restored = { saved: await saved(), rows: await rows() };
await shot("settings_restored");
await p.eval("__FFG3D__.__test.menu('title')").catch(() => null);
await p.send("Emulation.clearDeviceMetricsOverride");
if (phone) await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
fs.writeFileSync(path.join(out, "settings.json"), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res));
p.close(); process.exit(0);
