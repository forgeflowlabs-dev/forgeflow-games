// node ship_ui.mjs --port=9334 [--phone] [--w=1536 --h=798]
// Ship-screen lane (2026-12-01): the difficulty row and the mercy lines, by real clicks.
//  1. Settings from the title: photograph; click "Tiro — easier" (real click); the save's
//     settings.difficulty is "easy" in localStorage; a bout started now is given difficulty
//     "easy" (__test.boutOpts); click "Gladiator — normal" back.
//  2. Mercy: the save's mercy for t2 is set to 1 (as after one loss); t2 is started; the intro card
//     is photographed with its mercy line; the bout is lost (the verdict path a defeat takes); the
//     defeat screen is photographed with its "easier" line; mercy is now 2; "Fight It Again" (real
//     click) shows the intro with mercy 2; this time it is won; mercy for t2 is gone.
// Out: shots/ship_screen/ui_<desk|phone>/*.jpg + ui.json. Exceptions / console errors collected.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const port = +arg("port", 9334), phone = !!arg("phone");
const W = +arg("w", phone ? 844 : 1536), H = +arg("h", phone ? 390 : 798);
const out = path.join(HERE, "shots", "ship_screen", phone ? "ui_phone" : "ui_desk"); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push("[error] " + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: phone ? 2 : 1, mobile: phone, screenWidth: W, screenHeight: H });
if (phone) await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await p.send("Page.navigate", { url: "http://localhost:8788/games/colosseum/index.html" + (phone ? "?ffg_touch=1" : "") });
const until = async (expr, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await p.eval(expr); if (v) return v; } catch (e) { /* loading */ } await sleep(150); } return null; };
await until("!!(window.__FFG3D__ && __FFG3D__.__test && document.querySelectorAll('#menu button').length)", 90000);
await sleep(2500);
let n = 0;
const shot = async (name) => { n++; const s = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 84 }); fs.writeFileSync(path.join(out, `${String(n).padStart(2, "0")}_${name}.jpg`), Buffer.from(s.data, "base64")); };
const click = async (t, wait = 800) => { let r = null; for (let i = 0; i < 12; i++) { r = await clickText(p, t); if (!r.miss) break; await sleep(250); } await sleep(wait); return r && !r.miss; };
const res = { errs };
const lsDiff = () => p.eval("(() => { try { const s = JSON.parse(localStorage.getItem('colosseum_save_v1') || 'null'); return s ? { difficulty: s.settings && s.settings.difficulty, mercy: s.mercy } : null; } catch (e) { return 'ERR ' + e.message; } })()");
// --- 1. settings ---
res.clickSettings = await click("Settings");
await shot("settings");
// the row on screen: its box, and whether its text is clipped
res.row = await p.eval(`(() => { const lab = [...document.querySelectorAll('#menu .cl-field .lab')].find((e) => /Difficulty/.test(e.textContent)); if (!lab) return null; const row = lab.parentElement; const q = row.getBoundingClientRect(); const btns = [...row.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), on: b.classList.contains('is-on'), w: Math.round(r.width), clipped: b.scrollWidth > b.clientWidth + 1, x: Math.round(r.x), y: Math.round(r.y) }; }); return { x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.width), h: Math.round(q.height), inView: q.y >= 0 && q.y + q.height <= innerHeight, btns }; })()`);
if (res.row && !res.row.inView) { await p.eval(`(() => { const lab = [...document.querySelectorAll('#menu .cl-field .lab')].find((e) => /Difficulty/.test(e.textContent)); lab.scrollIntoView({ block: 'center' }); return 1; })()`); await sleep(300); await shot("settings_row"); }
res.clickTiro = await click("Difficulty Tiro", 600);
await shot("settings_tiro");
res.afterTiro = { inv: await p.eval("__FFG3D__.inventory.difficulty()"), saved: await lsDiff() };
res.clickBack = await click("Back", 900);
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('t2'), 1)`);
await until("__FFG3D__.match && __FFG3D__.match.state === 'entry'", 60000);
res.boutOptsTiro = await p.eval("__FFG3D__.__test.boutOpts()");
await p.eval("__FFG3D__.__test.endMatch()"); await sleep(800);
await p.eval("__FFG3D__.__test.menu('settings')").catch(() => null);
await sleep(600);
if (!(await p.eval("[...document.querySelectorAll('#menu button')].some((b) => /Gladiator/.test(b.textContent))"))) { await p.eval("__FFG3D__.__test.menu('title')").catch(() => null); await sleep(600); await click("Settings"); }
res.clickGladiator = await click("Difficulty Gladiator", 600);
res.afterGladiator = { inv: await p.eval("__FFG3D__.inventory.difficulty()"), saved: await lsDiff() };
await click("Back", 700);
// --- 2. mercy ---
await p.eval("(() => { const I = __FFG3D__.inventory; I.mercy = I.mercy || {}; I.mercy.t2 = 1; I.save(); return 1; })()");
await p.eval(`(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('t2'), 1)`);
await until("__FFG3D__.match && __FFG3D__.match.state === 'entry'", 60000);
await sleep(2200);
await shot("intro_mercy1");
res.intro1 = await p.eval("(() => { const e = document.querySelector('#hud .hd-mercy'); if (!e) return null; const q = e.getBoundingClientRect(); return { t: e.textContent, x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.width), h: Math.round(q.height), clipped: e.scrollWidth > e.clientWidth + 1 }; })()");
res.opts1 = await p.eval("__FFG3D__.__test.boutOpts()");
await until("__FFG3D__.match && __FFG3D__.match.state === 'fight'", 60000);
await p.eval("(() => { __FFG3D__.match._decide(false); __FFG3D__.match.verdict.spared = false; return 1; })()");
await until(`document.getElementById("menu").style.display === "block" && [...document.querySelectorAll("#menu button")].some((b) => /Fight It Again/.test(b.textContent))`, 90000);
await sleep(1200);
await shot("defeat_easier");
res.defeat = await p.eval("(() => { const e = document.querySelector('#menu .cl-mercy'); if (!e) return null; const q = e.getBoundingClientRect(); return { t: e.textContent, x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.width), h: Math.round(q.height) }; })()");
res.mercyAfterLoss = await p.eval("__FFG3D__.inventory.mercyFor('t2')");
res.savedAfterLoss = await lsDiff();
res.clickAgain = await click("Fight It Again", 300);
await until("__FFG3D__.match && __FFG3D__.match.state === 'entry'", 60000);
await sleep(2200);
await shot("intro_mercy2");
res.intro2 = await p.eval("(() => { const e = document.querySelector('#hud .hd-mercy'); return e ? e.textContent : null; })()");
await until("__FFG3D__.match && __FFG3D__.match.state === 'fight'", 60000);
await p.eval("(() => { __FFG3D__.match._decide(true); return 1; })()");
await until(`document.getElementById("menu").style.display === "block" && [...document.querySelectorAll("#menu button")].some((b) => /Fight It Again/.test(b.textContent))`, 90000);
await sleep(1200);
await shot("victoria_no_line");
res.victoryLine = await p.eval("!!document.querySelector('#menu .cl-mercy')");
res.mercyAfterWin = await p.eval("__FFG3D__.inventory.mercyFor('t2')");
res.savedAfterWin = await lsDiff();
await click("Return to the Ludus", 900);
await p.send("Emulation.clearDeviceMetricsOverride");
if (phone) await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
fs.writeFileSync(path.join(out, "ui.json"), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
p.close(); process.exit(0);
