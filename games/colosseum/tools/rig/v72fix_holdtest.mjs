// v72 FIXER (2026-12-09): the input buffer and hold-to-heavy IN A SLOW-DOWN, by real input (CDP key / touch
// events on the live page), A/B in one page.
//   buffer trial: press roll; as the roll starts a CLOSE CALL slow-down is started (the real one's shape,
//     DRAMA.slow, as a late roll's close call does a few frames in); the cut is pressed `dl` ms of REAL time
//     after the roll press (300-550). Did the cut come out?
//   hold trial: a slow-down is started (held long enough to cover the wind-up: 1.0 s at 0.4x), then the cut
//     is pressed and held `hold` ms of REAL time (300-550; the heavy needs 220 ms at normal speed). Light or heavy?
// Conditions per trial (rotated): fixed = the game as it is; old = drama.stretch pinned to 0 (the buffer and
// hold exactly as before this fix: fight time only); none = no slow-down (control).
// The foe's brain is removed and the player stands 8 m off him, so no blow interrupts a trial (test set-up).
// node v72fix_holdtest.mjs --port=9334 --bout=t2 --n=8 [--touch --size=844x390] --tag=<name>
// Out: shots/v72cc/fix/live/hold_<tag>.json
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), bout = arg("bout", "t2"), N = +arg("n", 8), tag = arg("tag", bout), TOUCH = process.argv.includes("--touch");
const OUT = path.join(HERE, "shots", "v72cc", "fix", "live"); fs.mkdirSync(OUT, { recursive: true });
const p = await page(port); await p.send("Runtime.enable");
const errs = [];
p.on("Runtime.exceptionThrown", (e) => errs.push(String(e.exceptionDetails && (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text)).slice(0, 200)));
if (arg("size", null)) {
  const [w, h] = arg("size").split("x").map(Number);
  await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: TOUCH });
  await p.send("Emulation.setTouchEmulationEnabled", { enabled: TOUCH, maxTouchPoints: TOUCH ? 5 : 1 });
  await sleep(800);
}
let seed = +arg("seed", 7); const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
await p.eval(`(async () => { __FFG3D__.__test.menu('none'); await __FFG3D__.__test.startMatch(${JSON.stringify(bout)}); return 1; })()`);
// skip the entry with a press
for (let i = 0; i < 200; i++) {
  const st = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'none'");
  if (st === "fight") break;
  if (i % 10 === 5) { if (TOUCH) { await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 420, y: 150, id: 9 }] }); await sleep(60); await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); } else await tapAttack(60); }
  await sleep(150);
}
await sleep(400);
await p.eval(`(() => { const G = __FFG3D__, m = G.match, C = m.combat, pl = m.player; m.brains.clear();
  const f = C.fighters.find((x) => x.team !== pl.team && x.alive); pl.x = f.x + 8; pl.z = f.z;
  window.__HT__ = { sw: [] }; const em = C.emit.bind(C);
  C.emit = (t, d) => { const r = em(t, d); if (t === 'swing' && d && d.id === 'player') __HT__.sw.push({ real: performance.now(), move: d.move, upgrade: !!d.upgrade }); return r; };
  return 1; })()`);
async function btnXY(k) { return p.eval(`(() => { const e = document.querySelector('#cl-touch .clt-${k}'); if (!e || e.offsetParent === null) return null; const q = e.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; })()`); }
async function press(kind, ms) {   // kind: attack | roll
  if (TOUCH) {
    const xy = await btnXY(kind === "attack" ? "attack" : "step"); if (!xy) return false;
    await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: xy[0], y: xy[1], id: 4 }] });
    setTimeout(() => p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }).catch(() => {}), ms);
    return true;
  }
  const c = kind === "attack" ? "KeyJ" : "Space", key = kind === "attack" ? "j" : " ", vk = kind === "attack" ? 74 : 32;
  await p.send("Input.dispatchKeyEvent", { type: "keyDown", code: c, key, windowsVirtualKeyCode: vk });
  setTimeout(() => p.send("Input.dispatchKeyEvent", { type: "keyUp", code: c, key, windowsVirtualKeyCode: vk }).catch(() => {}), ms);
  return true;
}
async function tapAttack(ms) { return press("attack", ms); }
const setCond = (cond) => p.eval(`(() => { const D = __FFG3D__.drama; const s = D.__realStretch ?? D.stretch;
  if (${JSON.stringify(cond)} === 'old') { D.__realStretch = s; Object.defineProperty(D, 'stretch', { get() { return 0; }, set(v) { D.__realStretch = v; }, configurable: true }); }
  else { delete D.stretch; D.stretch = s; delete D.__realStretch; } return 1; })()`);
const slow = (holdS) => p.eval(`(() => { const D = __FFG3D__.drama; D._slow = { real0: D.now(), entry: { kind: 'test', sim: __FFG3D__.match.combat.time }, D: { scale: 0.4, inS: 0.05, holdS: ${holdS}, outS: 0.08 } }; return 1; })()`);
const ready = () => p.eval(`(() => { const pl = __FFG3D__.match.player; pl.stamina = pl.maxStamina || 100; return pl.alive && pl.phase === 'idle' && pl.canAct() && !__FFG3D__.drama.active; })()`);
const now = () => p.eval("performance.now()");
const rows = [];
const conds = ["fixed", "old", "none"];
for (let i = 0; i < N * 3 * 2; i++) {
  const trial = i % 2 ? "hold" : "buffer", cond = conds[Math.floor(i / 2) % 3];
  for (let k = 0; k < 80 && !(await ready()); k++) await sleep(50);
  await sleep(300);
  await setCond(cond === "old" ? "old" : "fixed");
  const t0 = await now();
  if (trial === "buffer") {
    const dl = Math.round(300 + rnd() * 250);
    const w0 = Date.now();
    await press("roll", 80);
    for (let k = 0; k < 40; k++) { if (await p.eval("__FFG3D__.match.player.phase === 'dodge'")) break; await sleep(4); }
    if (cond !== "none") await slow(0.20);
    const wait = dl - (Date.now() - w0); if (wait > 0) await sleep(wait);
    const tp = await now(); await press("attack", 60);
    await sleep(1600);
    const sw = await p.eval(`__HT__.sw.filter((s) => s.real >= ${tp} - 5 && !s.upgrade)`);
    rows.push({ trial, cond, dl, swung: sw.length > 0, lagMs: sw.length ? Math.round(sw[0].real - tp) : null, move: sw.length ? sw[0].move : null });
  } else {
    const hold = Math.round(300 + rnd() * 250);
    if (cond !== "none") await slow(1.0);
    await sleep(60);
    const tp = await now(); await press("attack", hold);
    await sleep(hold + 1400);
    const sw = await p.eval(`__HT__.sw.filter((s) => s.real >= ${tp} - 5)`);
    rows.push({ trial, cond, hold, swung: sw.some((s) => !s.upgrade), heavy: sw.some((s) => s.move === "heavy"), moves: sw.map((s) => s.move + (s.upgrade ? "^" : "")).join(" ") });
  }
  await setCond("fixed");
  await sleep(250);
}
const sum = {};
for (const r of rows) { const k = `${r.trial}/${r.cond}`; sum[k] = sum[k] || { n: 0, swung: 0, heavy: 0 }; sum[k].n++; if (r.swung) sum[k].swung++; if (r.heavy) sum[k].heavy++; }
const out = { tag, bout, touch: TOUCH, view: await p.eval("[innerWidth, innerHeight]"), summary: sum, rows, errs };
fs.writeFileSync(path.join(OUT, `hold_${tag}.json`), JSON.stringify(out, null, 1));
if (arg("size", null)) { await p.send("Emulation.clearDeviceMetricsOverride"); await p.send("Emulation.setTouchEmulationEnabled", { enabled: false }); }
console.log(JSON.stringify({ tag, view: out.view, summary: sum, errs }, null, 1));
p.close(); process.exit(0);
