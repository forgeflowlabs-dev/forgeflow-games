// node ui_loop.mjs [--port=9334] [--fixture=save.json] [--keys]
// The whole menu loop by REAL clicks on visible button text (click.mjs):
//   title -> Continue/Begin -> ludus -> Armoury -> Close -> Enter the Arena -> <bout> ->
//   pause (Esc key) -> Resume -> verdict -> Fight It Again -> verdict -> Return to the Ludus
// The verdict itself is forced with the match's own _decide (a bout is not played
// out here). With --fixture the save is written into localStorage before the game
// boots and then checked (rank, gold, equipment). With --keys the same loop is walked
// with the keyboard only (arrows / Enter / Esc / Tab), no mouse.
// Prints one line per step and every console error / exception.
import fs from "node:fs";
import { page, sleep } from "./cdp.mjs";
import { clickText } from "./click.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const port = +arg("port", 9334);
const keys = !!arg("keys");
const url = "http://localhost:8788/games/colosseum/index.html";
const p = await page(port);
await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push("ERR " + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
const fx = arg("fixture");
if (fx) {
  await p.send("Page.navigate", { url: url.replace("index.html", "CREDITS.md") });
  await sleep(700);
  const data = JSON.parse(fs.readFileSync(fx, "utf8"));
  await p.eval(`(() => { localStorage.clear(); const fx = ${JSON.stringify(data)}; for (const k in fx) localStorage.setItem(k, fx[k]); return true; })()`);
}
await p.send("Page.navigate", { url });
const until = async (expr, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await p.eval(expr); if (v) return v; } catch (e) { /* */ } await sleep(200); } return null; };
const scr = () => p.eval("({ menu: document.getElementById('menu').style.display === 'block' ? (document.querySelector('#menu .cl-h, #menu .cl-logo, #menu .cl-word') || {}).textContent : null, armoury: !!(window.__FFG3D__ && __FFG3D__.armoury.open), match: __FFG3D__.match ? __FFG3D__.match.state : null, paused: __PAUSE__.paused })");
let failed = 0;
const log = async (step, ok) => { const s = await scr(); if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${step.padEnd(28)} ${JSON.stringify(s)}`); };
async function key(code, keyName = code) {
  const vk = { Enter: 13, Escape: 27, Tab: 9, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 }[code] || 0;
  await p.send("Input.dispatchKeyEvent", { type: "rawKeyDown", code, key: keyName, windowsVirtualKeyCode: vk });
  await p.send("Input.dispatchKeyEvent", { type: "keyUp", code, key: keyName, windowsVirtualKeyCode: vk });
  await sleep(160);
}
/** keyboard: move focus with arrows until the focused button starts with `label`, then Enter */
async function press(label) {
  // steer like a player: an arrow toward the wanted button, one press at a time
  for (let i = 0; i < 30; i++) {
    const g = await p.eval(`(() => {
      const norm = (b) => b.textContent.trim().replace(/\\s+/g, " ");
      const alts = ${JSON.stringify(label.toLowerCase().split("/"))};
      const vis = [...document.querySelectorAll("button")].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 4 && r.height > 4 && !b.disabled; });
      const t = vis.find((b) => alts.some((a) => norm(b).toLowerCase().startsWith(a)));
      const a = document.activeElement;
      if (!t) return { miss: true };
      if (a === t) return { on: true };
      const r = t.getBoundingClientRect(), q = (a && a !== document.body) ? a.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
      return { dx: (r.left + r.width / 2) - (q.left + q.width / 2), dy: (r.top + r.height / 2) - (q.top + q.height / 2) };
    })()`);
    if (process.env.DBG) console.log("  steer", label, JSON.stringify(g));
    if (g.on) { await key("Enter"); return true; }
    if (g.miss) return false;
    await key(Math.abs(g.dy) > 8 ? (g.dy > 0 ? "ArrowDown" : "ArrowUp") : (g.dx > 0 ? "ArrowRight" : "ArrowLeft"));
  }
  return false;
}
const act = async (label) => keys ? press(label) : !(await clickText(p, label)).miss;

await until("!!(window.__FFG3D__ && document.querySelector('#menu .cl-btn'))", 120000);
await sleep(1500);
await log("title", !!(await p.eval("!!document.querySelector('#menu .cl-logo')")));
if (fx) {
  const inv = await p.eval("__FFG3D__.__test.inv()");
  const want = { gold: 208, rank: "Gregarius", weapon: "gladius", shield: "parmula", arm: "manica" };
  const ok = inv.gold === want.gold && inv.rank === want.rank && inv.equipped.weapon === want.weapon && inv.equipped.shield === want.shield && inv.equipped.arm === want.arm;
  console.log(`${ok ? "ok  " : "FAIL"} old save loads             ${JSON.stringify({ gold: inv.gold, rank: inv.rank, equipped: inv.equipped })}`);
  if (!ok) failed++;
}
await act("Continue/Begin"); await sleep(1000); await log("-> ludus", (await scr()).menu === "The Ludus");
if (keys) { await press("Armoury"); await sleep(900); await log("-> armoury (Enter)", (await scr()).armoury); await key("Escape"); }
else { await act("Armoury"); await sleep(900); await log("-> armoury", (await scr()).armoury); await act("Close"); }
await sleep(900); await log("armoury closed -> ludus", (await scr()).menu === "The Ludus");
await act("Enter the Arena"); await sleep(900); await log("-> the card", (await scr()).menu === "The Card");
const bout = await p.eval(`(() => { const b = [...document.querySelectorAll("#menu .cl-bout:not([disabled])")][0]; return b ? b.querySelector(".cl-lab").textContent : null; })()`);
const pressed = await act(bout); console.log("pressed", bout, pressed, await p.eval("document.activeElement && document.activeElement.textContent.trim().slice(0,30)")); await sleep(500);
await log(`-> bout "${bout}"`, !!(await until("!!__FFG3D__.match", 30000)));
await until("__FFG3D__.match && __FFG3D__.match.state === 'fight'", 90000);
await key("Escape"); await sleep(700);
await log("Esc -> pause", (await scr()).paused);
await act("Resume"); await sleep(700);
const s1 = await scr(); await log("Resume", !s1.paused);
// Resume asks for pointer lock; a refused lock pauses again — take that pause off too
if ((await scr()).paused) { await act("Resume"); await sleep(500); }
const verdict = async (won) => {
  await p.eval(`(() => { const m = __FFG3D__.match; if (m.state !== "fight") return false; m._decide(${won}); return true; })()`);
  return until(`document.getElementById('menu').style.display === 'block' && !!document.querySelector('#menu .cl-word')`, 90000);
};
await log("verdict -> result", !!(await verdict(true)));
await act("Fight It Again"); await sleep(500);
await log("Fight It Again", !!(await until("__FFG3D__.match && __FFG3D__.match.state === 'fight'", 90000)));
await log("verdict -> result", !!(await verdict(false)));
await act("Return to the Ludus"); await sleep(900);
await log("Return to the Ludus", (await scr()).menu === "The Ludus");
await act("Settings"); await sleep(700); await log("-> settings", (await scr()).menu === "Settings");
if (keys) await key("Escape"); else await act("Back");
await sleep(700); await log("settings back -> ludus", (await scr()).menu === "The Ludus");
await act("Abandon the Ludus"); await sleep(700); await log("-> title", !!(await p.eval("!!document.querySelector('#menu .cl-logo')")));
await act("Credits"); await sleep(700); await log("-> credits", (await scr()).menu === "Credits");
if (keys) await key("Escape"); else await act("Back");
await sleep(600); await log("credits back -> title", !!(await p.eval("!!document.querySelector('#menu .cl-logo')")));
console.log(`errors: ${errs.length}`, errs.slice(0, 10));
console.log(failed ? `LOOP: ${failed} FAILED` : "LOOP: PASS");
p.close(); process.exit(0);
