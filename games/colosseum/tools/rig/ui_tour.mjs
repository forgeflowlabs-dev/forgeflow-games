// node ui_tour.mjs --port=9334 --w=1920 --h=1080 --label=before [--phone] [--only=title,hub,...]
//                  [--fixture=<save.json>] [--dump=<save.json>]
//
// Photographs every interface screen of the game at ONE viewport size (the UI
// lane, 2026-12-01). The viewport is pinned with Emulation.setDeviceMetricsOverride
// so the capture is exactly W x H CSS px whatever the window chrome takes;
// --phone adds mobile emulation, touch and ?ffg_touch=1 (the shell's touch layer).
// Menus are driven by real clicks on button text (click.mjs); bouts that the
// player cannot reach at a fresh rank are started with the game's own test hook.
// Pictures go to shots/ui_<label>_<W>x<H>/NN_<name>.jpg. Console errors and
// exceptions are listed in the same folder (errors.json). Pictures only: this
// script takes no frame timings.
import fs from "node:fs";
import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
import { clickText } from "./click.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const port = +arg("port", 9334), W = +arg("w", 1920), H = +arg("h", 1080), label = arg("label", "ui");
const phone = !!arg("phone");
const only = arg("only") ? String(arg("only")).split(",") : null;
const base = arg("url", "http://localhost:8788/games/colosseum/index.html");
const outDir = path.join(HERE, "shots", `ui_${label}_${W}x${H}`);
fs.mkdirSync(outDir, { recursive: true });

const p = await page(port);
await p.send("Runtime.enable");
await p.send("Page.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 400)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push("ERR " + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });

await p.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: phone, screenWidth: W, screenHeight: H });
if (phone) await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

// A save fixture (from a run before the change) goes in before the game boots.
const fixture = arg("fixture");
const url = base + (phone ? "?ffg_touch=1" : "");
if (fixture) {
  await p.send("Page.navigate", { url: base.replace(/index\.html.*$/, "CREDITS.md") });
  await sleep(800);
  const fx = JSON.parse(fs.readFileSync(fixture, "utf8"));
  await p.eval(`(() => { localStorage.clear(); const fx = ${JSON.stringify(fx)}; for (const k in fx) localStorage.setItem(k, fx[k]); return Object.keys(fx).length; })()`);
}
await p.send("Page.navigate", { url });

let n = 0;
async function shot(name) {
  n++;
  const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 82 });
  const f = path.join(outDir, `${String(n).padStart(2, "0")}_${name}.jpg`);
  fs.writeFileSync(f, Buffer.from(r.data, "base64"));
  console.log("shot", path.basename(f));
  return f;
}
async function until(expr, ms = 20000, step = 150) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const v = await p.eval(expr); if (v) return v; } catch (e) { /* page not ready */ }
    await sleep(step);
  }
  return null;
}
async function click(text, wait = 700) {
  let r = null;
  for (let i = 0; i < 15; i++) { r = await clickText(p, text); if (!r.miss) break; await sleep(250); }
  if (r.miss) console.log("MISS", text, JSON.stringify(r.miss.slice(0, 12)));
  await sleep(wait);
  return r;
}
const want = (name) => !only || only.includes(name);
const screen = () => p.eval(`(() => { const t = __FFG3D__ && __FFG3D__.__test; return t ? t.menu === undefined ? null : document.getElementById("menu") && document.getElementById("menu").style.display : null; })()`);

await until("!!(window.__FFG3D__ && window.__FFG3D__.__test && document.getElementById('menu') && document.getElementById('menu').style.display === 'block' && document.querySelectorAll('#menu button').length)", 90000);
await sleep(2500);       // the title camera settles

if (arg("dump")) {
  const ls = await p.eval(`(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; })()`);
  fs.writeFileSync(arg("dump"), JSON.stringify(ls, null, 1));
  console.log("dumped", Object.keys(ls));
}

if (want("title")) await shot("title");
if (want("settings")) {
  await click("Settings"); await shot("settings");
  await p.eval(`(() => { const m = document.getElementById("menu"); m.scrollTop = m.scrollHeight; const s = m.querySelector(".cl-scroll"); if (s) s.scrollTop = s.scrollHeight; return true; })()`);
  await sleep(200); await shot("settings_end");
  await click("Back");
}
if (want("credits")) { await click("Credits"); await shot("credits"); await click("Back"); }

await click("Continue/Begin", 1200);
if (want("hub")) await shot("hub");
if (want("armoury")) {
  await click("Armoury", 900); await shot("armoury");
  // hover the first shop item for its tooltip
  const r = await p.eval(`(() => { const el = document.querySelector("#armoury [data-item]") || [...document.querySelectorAll("#am-body > div")].find((d) => d.onmouseenter); if (!el) return null; const q = el.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; })()`);
  if (r) { await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: r.x, y: r.y }); await sleep(300); await shot("armoury_tip"); await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 }); }
  await p.eval(`(() => { const b = document.getElementById("am-close"); if (b) b.click(); return true; })()`);
  await sleep(600);
}
if (want("smith")) { await click("Blacksmith", 900); await shot("blacksmith"); await p.eval(`document.getElementById("am-close").click()`); await sleep(600); }
if (want("training")) { await click("Training Ground", 900); await shot("training"); await p.eval(`document.getElementById("am-close").click()`); await sleep(600); }

if (want("card")) {
  await click("Enter the Arena", 900); await shot("card");
  await p.eval(`(() => { const m = document.getElementById("menu"); m.scrollTop = m.scrollHeight; const s = m.querySelector(".cl-scroll"); if (s) s.scrollTop = s.scrollHeight; return true; })()`);
  await sleep(250); await shot("card_end");
  await p.eval(`(() => { const m = document.getElementById("menu"); m.scrollTop = 0; const s = m.querySelector(".cl-scroll"); if (s) s.scrollTop = 0; return true; })()`);
}

const stateIs = (s) => `(() => { const m = __FFG3D__.match; return !!(m && m.state === ${JSON.stringify(s)}); })()`;
if (want("tutorial")) {
  if (!(await p.eval(`!!document.querySelector("#menu button")`)) || !(await p.eval(`[...document.querySelectorAll("#menu button")].some((b) => /Wooden Swords/.test(b.textContent))`))) {
    await click("Enter the Arena", 900);
  }
  await click("Wooden Swords", 300);
  await until(stateIs("entry"), 30000);
  await sleep(1400); await shot("entry");
  await until(stateIs("salute"), 30000); await sleep(600); await shot("salute_card");
  await until(stateIs("fight"), 30000); await sleep(150); await shot("begin");
  await sleep(2500); await shot("tutorial_prompt");
  // real fighting so the HUD shows hits, ghosts and numbers
  try { await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8")); await p.eval("__BOT__.start()"); } catch (e) { console.log("bot", e.message); }
  await sleep(6000); await shot("tutorial_fight");
  try { await p.eval("__BOT__.stop && __BOT__.stop()"); } catch (e) { /* */ }
}
if (want("pause")) {
  if (!(await p.eval("!!__FFG3D__.match"))) { await p.eval(`(() => { __FFG3D__.__test.menu("none"); __FFG3D__.__test.startMatch("t2"); return true; })()`); await until(stateIs("fight"), 40000); }
  await p.eval("window.__PAUSE__.pause()"); await sleep(500); await shot("pause");
  await click("Resume", 500);
}
async function verdict(won, spared, name) {
  await p.eval(`(() => { const m = __FFG3D__.match; m._decide(${won}); m.verdict.spared = ${spared}; return true; })()`);
  await sleep(900); await shot(name + "_banner");
  await until(`document.getElementById("menu").style.display === "block" && [...document.querySelectorAll("#menu button")].some((b) => /Fight It Again/.test(b.textContent))`, 90000);
  await sleep(900); await shot(name);
}
if (want("results")) {
  if (!(await p.eval("!!__FFG3D__.match"))) { await p.eval(`(() => { __FFG3D__.__test.menu("none"); __FFG3D__.__test.startMatch("t2"); return true; })()`); await until(stateIs("fight"), 40000); }
  await verdict(true, true, "victoria");
  await click("Fight It Again", 300);
  await until(stateIs("fight"), 90000); await sleep(500);
  await verdict(false, false, "defeat");
  await click("Fight It Again", 300);
  await until(stateIs("fight"), 90000); await sleep(500);
  await verdict(false, true, "missio");
  await click("Return to the Ludus", 900);
  if (want("hub")) await shot("hub_after");
}
if (want("duel")) {
  await p.eval(`(() => { __FFG3D__.__test.menu("none"); __FFG3D__.__test.startMatch("g1"); return true; })()`);
  await until(stateIs("salute"), 40000); await sleep(500); await shot("duel_intro");
  await until(stateIs("fight"), 40000);
  try { await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8")); await p.eval("__BOT__.start()"); } catch (e) { console.log("bot", e.message); }
  await sleep(5000); await shot("duel_hud");
  await sleep(3000); await shot("duel_hud2");
  try { await p.eval("__BOT__.stop && __BOT__.stop()"); } catch (e) { /* */ }
  await p.eval("__FFG3D__.__test.endMatch()");
}
if (want("group")) {
  await p.eval(`(() => { __FFG3D__.__test.menu("none"); __FFG3D__.__test.startMatch("c3"); return true; })()`);
  await until(stateIs("fight"), 60000);
  try { await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8")); await p.eval("__BOT__.start()"); } catch (e) { console.log("bot", e.message); }
  await sleep(6000); await shot("group_hud");
  await sleep(4000); await shot("group_hud2");
  try { await p.eval("__BOT__.stop && __BOT__.stop()"); } catch (e) { /* */ }
  await p.eval("__FFG3D__.__test.endMatch()");
}
if (want("venatio")) {
  await p.eval(`(() => { __FFG3D__.__test.menu("none"); __FFG3D__.__test.startMatch("t3"); return true; })()`);
  await until(stateIs("salute"), 60000); await sleep(500); await shot("venatio_intro");
  await until(stateIs("fight"), 60000); await sleep(3000); await shot("venatio_hud");
  await p.eval("__FFG3D__.__test.endMatch()");
}
fs.writeFileSync(path.join(outDir, "errors.json"), JSON.stringify(errs, null, 1));
console.log("errors:", errs.length, errs.slice(0, 8));
p.close();
process.exit(0);
