// (ship-screen lane copy of qa_tut.mjs, own output folder)
// node ship_tut.mjs --port=9335 [--seconds=150]
// QA lane (2026-12-01): plays the tutorial bout already on screen with REAL CDP key
// events (Input.dispatchKeyEvent), following the prompt line, and logs the prompt
// text, the sim events and a screenshot each time the prompt changes.
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9335), secs = +arg("seconds", 150);
const out = path.join(HERE, "shots", "ship_screen", "tutorial"); fs.mkdirSync(out, { recursive: true });
const p = await page(port);
await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push("EXC " + (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error" || e.type === "warning") errs.push(`[${e.type}] ` + e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
const KEYS = { KeyW: ["w", 87], KeyA: ["a", 65], KeyS: ["s", 83], KeyD: ["d", 68], KeyJ: ["j", 74], KeyK: ["k", 75], KeyE: ["e", 69], ShiftLeft: ["Shift", 16], Space: [" ", 32] };
const kd = (c) => p.send("Input.dispatchKeyEvent", { type: "keyDown", code: c, key: KEYS[c][0], windowsVirtualKeyCode: KEYS[c][1] });
const ku = (c) => p.send("Input.dispatchKeyEvent", { type: "keyUp", code: c, key: KEYS[c][0], windowsVirtualKeyCode: KEYS[c][1] });
const tap = async (c, ms = 60) => { await kd(c); await sleep(ms); await ku(c); };
await p.eval(`(() => { const m = __FFG3D__.match; window.__QEV__ = []; const C = m.combat; if (!C.__q) { const em = C.emit.bind(C); C.emit = (t, d) => { const e = em(t, d); __QEV__.push({ st: +C.time.toFixed(3), ...e }); return e; }; C.__q = 1; } return 1; })()`);
const st = () => p.eval(`(() => { const m = __FFG3D__.match; if (!m) return null; const pl = m.player, f = m.combat.fighters.find((x) => x !== pl); const pr = document.querySelector('[class*=prompt], #hd-prompt'); return { s: m.state, t: +m.combat.time.toFixed(2), prompt: (__FFG3D__.hud && __FFG3D__.hud._promptText) || (pr && pr.textContent) || '', d: f ? +Math.hypot(f.x - pl.x, f.z - pl.z).toFixed(2) : null, fph: f && f.phase, fmv: f && f._move && f._move.id, fwu: f && f._move && f._move.windupT, fpt: f && +f.phaseT.toFixed(2), pst: +pl.stamina.toFixed(0), php: +pl.hp.toFixed(0), ev: __QEV__.splice(0).map((e) => e.type + (e.move ? ':' + e.move : '') + (e.kind ? ':' + e.kind : '') + '@' + (e.id || e.attacker || '') + '>' + (e.target || '')) }; })()`);
let lastPrompt = null, n = 0; const log = [];
const t0 = Date.now();
while ((Date.now() - t0) / 1000 < secs) {
  const s = await st();
  if (!s || s.s !== "fight") { log.push({ end: s }); break; }
  if (s.ev.length) log.push({ t: s.t, ev: s.ev });
  if (s.prompt !== lastPrompt) {
    lastPrompt = s.prompt; n++;
    const shot = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 70, clip: { x: 0, y: 0, width: 2560, height: 1330, scale: 0.5 } });
    fs.writeFileSync(path.join(out, `p${String(n).padStart(2, "0")}.jpg`), Buffer.from(shot.data, "base64"));
    log.push({ t: s.t, prompt: s.prompt, shot: n });
    console.log(s.t, JSON.stringify(s.prompt));
  }
  const P = (s.prompt || "").toUpperCase();
  // close to about 2.2 m first, then act per lesson
  if (P.includes("WALK")) { await kd("KeyW"); await sleep(900); await ku("KeyW"); await kd("KeyS"); await sleep(500); await ku("KeyS"); await kd("KeyW"); await sleep(700); await ku("KeyW"); continue; }
  if (s.d > 2.6) { await kd("KeyW"); await sleep(150); await ku("KeyW"); }
  if (P.includes("CHAIN") || P.includes("AGAIN")) { await tap("KeyJ"); await sleep(520); await tap("KeyJ"); await sleep(520); await tap("KeyJ"); await sleep(700); }
  else if (P.includes("A CUT")) { await tap("KeyJ"); await sleep(700); }
  else if (P.includes("HOLD SHIFT")) { await kd("ShiftLeft"); await sleep(1600); await ku("ShiftLeft"); await sleep(100); }
  else if (P.includes("PARRY")) {
    // wait for his wind-up, tap shift timed to its end
    if ((s.fph === "windup") && s.fwu) { const left = Math.max(0, (s.fwu - s.fpt) * 1000 - 120); await sleep(left); await tap("ShiftLeft", 80); await sleep(150); await tap("KeyJ"); await sleep(600); }
    else await sleep(30);
  }
  else if (P.includes("KICK") || P.startsWith("E ")) { await tap("KeyE"); await sleep(900); }
  else if (P.includes("STEP ASIDE")) { if (s.fph === "windup") { await kd("KeyA"); await tap("Space", 60); await ku("KeyA"); await sleep(500); } else await sleep(30); }
  else if (P.includes("HEAVY")) { await kd("KeyJ"); await sleep(420); await ku("KeyJ"); await sleep(1400); }
  else await sleep(200);
}
fs.writeFileSync(path.join(out, "log.json"), JSON.stringify({ log, errs }, null, 1));
console.log("errors", JSON.stringify(errs));
p.close(); process.exit(0);
