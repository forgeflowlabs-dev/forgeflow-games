// v72 FIXER (2026-12-09): the critic's cc72_live.mjs, writing under shots/v72cc/fix/live/, with:
//   --atkHold=<ms>   how long the lateatk cut is held (default 60: a tap; 300-450 = a hold for the heavy)
//   mode runroll     run away AND roll away every ~0.45 s (a real run-away; 'run' only walks back)
//   mode guardoff    stand 1.5-2.2 m off him holding the guard, never attack (the critic's honest novice)
// The rest is the critic's driver unchanged.
// v72 CRITIC (2026-12-09): one bout played by REAL input (CDP Input key / touch events) that PROVOKES the
// moments on purpose, plus a per-frame record (real time, sim time, drama scale), every sim event with its real
// stamp, the drama log, the stands' cues, the crowd sounds (audio.sfxLog), the moment tags' screen rects and what
// they overlap, page errors, and a screencast kept around each moment.
// node cc72_live.mjs --port=9334 --tag=<name> --plan=<phase list> [--touch] [--seconds=120]
// plan: comma list of <mode>:<seconds of fight>; modes: late (roll late through his blows), parry (time a
// parry, riposte), stand (stand 4-5 m off, never attack), run (run away), spam (one blow over and over),
// fight (close in, cut, guard what comes). Last phase runs to the end.
// Out: shots/v72cc/critic/<tag>/ (frames m<i>_<kind>_NN.jpg) + <tag>.json
import fs from "node:fs"; import path from "node:path";
import { page, sleep, HERE } from "./cdp.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const port = +arg("port", 9334), tag = arg("tag", "cc"), secs = +arg("seconds", 120), TOUCH = process.argv.includes("--touch");
const plan = arg("plan", "late:30,parry:30,stand:14,fight:8,run:12,spam:15,fight:200").split(",").map((s) => { const [m, t] = s.split(":"); return { m, t: +t }; });
const OUT = path.join(HERE, "shots", "v72cc", "fix", "live"); const DIR = path.join(OUT, tag); fs.mkdirSync(DIR, { recursive: true });
const p = await page(port);
await p.send("Runtime.enable"); await p.send("Page.enable");
const errs = [];
if (arg("size", null)) {
  const [w, h] = arg("size").split("x").map(Number);
  await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: TOUCH });
  await p.send("Emulation.setTouchEmulationEnabled", { enabled: TOUCH, maxTouchPoints: TOUCH ? 5 : 1 });
}
if (arg("nav", null)) {
  await p.send("Page.navigate", { url: arg("nav") });
  for (let i = 0; i < 400; i++) { await sleep(250); try { if (await p.eval("!!(window.__FFG3D__ && document.querySelectorAll('button').length > 2)")) break; } catch (e) { /* loading */ } }
  await sleep(3500);
}
async function tapText(txt) {
  const r = await p.eval(`(() => { const norm = (x) => x.toLowerCase().split(String.fromCharCode(10)).join('').split(' ').join(''); const want = norm(${JSON.stringify(txt)});
    const bs = [...document.querySelectorAll('button')].filter((b) => b.offsetParent && !b.disabled);
    const b = bs.find((b) => norm(b.innerText).startsWith(want));
    if (!b) return { miss: bs.map((b) => b.innerText.trim().slice(0, 24)) };
    b.scrollIntoView({ block: 'center' }); const q = b.getBoundingClientRect();
    return { x: q.x + q.width / 2, y: q.y + q.height / 2, label: b.innerText.trim().replace(/\s+/g, ' ').slice(0, 40) }; })()`);
  if (r.x != null) {
    if (TOUCH) { await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r.x, y: r.y, id: 9 }] }); await sleep(60); await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
    else { for (const t of ["mousePressed", "mouseReleased"]) await p.send("Input.dispatchMouseEvent", { type: t, x: r.x, y: r.y, button: "left", clickCount: 1 }); }
  }
  return r;
}
const tapLog = [];
for (const t of (arg("taps", "") || "").split("|").filter(Boolean)) { tapLog.push(await tapText(t)); await sleep(1600); }
p.on("Runtime.exceptionThrown", (e) => errs.push((e.exceptionDetails && (e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text) || "").slice(0, 300)));
p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") errs.push("console.error " + (e.args || []).map((x) => x.value || x.description).join(" ").slice(0, 300)); });
let seed = +arg("seed", Date.now() % 9973); const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// ---- in-page recorder ----
await p.eval(`(() => { const G = __FFG3D__; if (window.__CC__) return 1;
  const R = window.__CC__ = { frames: [], ev: [], tags: [], cues: [], err: [], hooked: null };
  addEventListener('error', (e) => R.err.push(String(e.message) + ' @' + (e.filename||'') + ':' + e.lineno));
  addEventListener('unhandledrejection', (e) => R.err.push('rej ' + String(e.reason && (e.reason.stack || e.reason)).slice(0, 300)));
  const hook = () => { const m = G.match; if (!m || !m.combat || R.hooked === m.combat) return; const C = m.combat; R.hooked = C; const em = C.emit.bind(C);
    C.emit = (t, d) => { const r = em(t, d); const x = { real: +performance.now().toFixed(1), t: +C.time.toFixed(3), type: t };
      for (const k of ['id','attacker','target','move','since','lead','gap','how','rolled','held','window','windupT','elapsed','upgrade','guarded','damage','rule','beast','hp']) if (d && d[k] !== undefined) x[k] = typeof d[k] === 'number' ? +d[k].toFixed(3) : d[k];
      R.ev.push(x); if (R.ev.length > 6000) R.ev.shift(); return r; }; };
  R.hook = hook; R.hints = [];
  { const h = G.hud; const o = h.hint.bind(h); h.hint = (t, x) => { R.hints.push({ t: G.match && G.match.combat ? +G.match.combat.time.toFixed(2) : -1, hint: String(t).slice(0, 120) }); return o(t, x); };
    if (h.prompt) { const q = h.prompt.bind(h); h.prompt = (t, x) => { if (R._lp !== t) { R._lp = t; R.hints.push({ t: G.match && G.match.combat ? +G.match.combat.time.toFixed(2) : -1, prompt: String(t).slice(0, 120) }); } return q(t, x); }; } }
  const MOM = ['closecall','perfect','riposte','nearmiss','parry','parried','evaded','dealt','taken','block','opened'];
  const visRects = () => { const out = []; const add = (name, el) => { if (!el) return; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return; const q = el.getBoundingClientRect(); if (q.width < 2 || q.height < 2) return; out.push({ name, r: [q.left, q.top, q.right, q.bottom] }); };
    for (const id of ['hd-foe','hd-me','hd-prompt','hd-banner','hd-thumb']) add(id, document.getElementById(id));
    document.querySelectorAll('.hd-hint').forEach((e) => add('hint:' + e.innerText.slice(0, 30), e));
    document.querySelectorAll('#cl-touch .clt-btn').forEach((e) => add('btn:' + e.className.replace(/.*clt-(\\w+).*/, '$1'), e));
    document.querySelectorAll('.hd-dmg').forEach((e) => { const k = (e.className.match(/hd-dmg--(\\w+)/) || [])[1]; if (!['closecall','perfect','riposte','nearmiss'].includes(k)) add('dmg:' + k, e); });
    document.querySelectorAll('.hd-thr, .hd-lock').forEach((e) => add(e.className.split(' ')[0], e));
    return out; };
  let last = performance.now();
  const f = (now) => { requestAnimationFrame(f); hook(); const m = G.match;
    R.frames.push([+now.toFixed(1), m && m.combat ? +m.combat.time.toFixed(4) : -1, +(G.drama.lastScale ?? 1).toFixed(3), m ? m.state : 'none']);
    if (R.frames.length > 20000) R.frames.shift();
    // the moment tags on screen this frame: rect and what they overlap
    document.querySelectorAll('.hd-dmg--closecall,.hd-dmg--perfect,.hd-dmg--riposte,.hd-dmg--nearmiss').forEach((e) => {
      if (+e.style.opacity < 0.3) return; const q = e.getBoundingClientRect(); const r = [q.left, q.top, q.right, q.bottom];
      if (!e.__ccid) e.__ccid = R.tags.length + 1, R.tags.push({ id: e.__ccid, kind: (e.className.match(/hd-dmg--(\\w+)/) || [])[1], first: +now.toFixed(1), n: 0, off: 0, hits: {}, minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9 });
      const T = R.tags[e.__ccid - 1]; T.n++; T.last = +now.toFixed(1);
      T.minX = Math.min(T.minX, r[0]); T.maxX = Math.max(T.maxX, r[2]); T.minY = Math.min(T.minY, r[1]); T.maxY = Math.max(T.maxY, r[3]);
      if (r[0] < 0 || r[2] > innerWidth || r[1] < 0 || r[3] > innerHeight) T.off++;
      for (const o of visRects()) { const a = o.r; if (a[0] < r[2] && a[2] > r[0] && a[1] < r[3] && a[3] > r[1]) T.hits[o.name] = (T.hits[o.name] || 0) + 1; }
    }); };
  requestAnimationFrame(f); return 1; })()`);
const timeOrigin = await p.eval("performance.timeOrigin");

// ---- film (kept in memory, cut around moments afterwards) ----
const frames = []; let filming = true;
p.on("Page.screencastFrame", (e) => {
  if (filming) frames.push({ ts: e.metadata.timestamp * 1000 - timeOrigin, data: e.data });
  if (frames.length > 6000) frames.splice(0, frames.length - 6000);
  p.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {});
});
await p.send("Page.startScreencast", { format: "jpeg", quality: 70, everyNthFrame: 1, maxWidth: 960, maxHeight: 540 });

// ---- real input ----
const VK = { KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, KeyJ: 74, KeyK: 75, KeyE: 69, ShiftLeft: 16, Space: 32 };
const held = new Set();
const keyOf = (c) => c === "Space" ? " " : c === "ShiftLeft" ? "Shift" : c.slice(3).toLowerCase();
async function kd(c) { if (held.has(c)) return; held.add(c); await p.send("Input.dispatchKeyEvent", { type: c === "ShiftLeft" ? "rawKeyDown" : "keyDown", code: c, key: keyOf(c), windowsVirtualKeyCode: VK[c] }); }
async function ku(c) { if (!held.has(c)) return; held.delete(c); await p.send("Input.dispatchKeyEvent", { type: "keyUp", code: c, key: keyOf(c), windowsVirtualKeyCode: VK[c] }); }
const timers = []; const later = (ms, fn) => timers.push({ at: Date.now() + ms, fn });
const presses = [];
// touch: the stick (finger 1, lower left) and one button finger (2)
const SX = 140, SY = 290; let stickOn = false, btn = null;
async function stick(mx, mz) { if (btn) return; const x = SX + mx * 48, y = SY - mz * 48;
  if (!stickOn) { await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: SX, y: SY, id: 1 }] }); stickOn = true; }
  await p.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, id: 1 }] }); }
async function lift() { if (stickOn || btn) await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); stickOn = false; btn = null; }
async function verb(v, ms, xy) {   // v: attack | guard | roll | heavy
  presses.push({ v, real: Date.now() - timeOrigin - 0, wall: Date.now() });
  if (TOUCH) { await lift(); if (!xy) return; await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: xy[0], y: xy[1], id: 2 }] }); btn = { until: Date.now() + ms }; return; }
  const c = v === "attack" ? "KeyJ" : v === "guard" ? "ShiftLeft" : v === "roll" ? "Space" : "KeyK";
  await kd(c); later(ms, () => ku(c));
}
async function moveKeys(mx, mz) {   // camera-relative: +z forward
  if (TOUCH) { if (Math.hypot(mx, mz) < 0.1) { if (stickOn) await lift(); return; } return stick(mx, mz); }
  const want = { KeyW: mz > 0.35, KeyS: mz < -0.35, KeyA: mx < -0.35, KeyD: mx > 0.35 };
  for (const [c, on] of Object.entries(want)) await (on ? kd(c) : ku(c));
}
const STATE = `(() => { const G = __FFG3D__, m = G.match, R = __CC__; R.hook(); if (!m) return { st: 'none' };
  const C = m.combat, p = m.player; const btn = {};
  for (const k of ['attack','guard','step','kick']) { const e = document.querySelector('#cl-touch .clt-' + k); if (e && e.offsetParent !== null) { const q = e.getBoundingClientRect(); if (q.width) btn[k] = [q.x + q.width / 2, q.y + q.height / 2]; } }
  if (!p || !C) return { st: m.state, btn, joust: !!m.joust };
  const foes = C.hostilesTo(p.team).filter((f) => f.alive); let f = null, bd = 1e9; for (const x of foes) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
  return { st: m.state, joust: !!m.joust, t: C.time, now: performance.now(), yaw: G.combatCam ? G.combatCam.lookYaw : 0, inv: !!G.input.invertStrafe, btn,
    p: { x: p.x, z: p.z, ph: p.phase, alive: p.alive, st: p.stamina, riposte: (p._riposteT || 0) > 0 },
    f: f ? { x: f.x, z: f.z, ph: f.phase, pt: f.phaseT, wt: f.phase === 'windup' && C._windup ? C._windup(f) : null, beast: !!f.isBeast } : null, d: bd }; })()`;

const log = { tag, plan, touch: TOUCH, taps: tapLog, view: await p.eval("[innerWidth, innerHeight]"), acts: [], phases: [] };
const t0 = Date.now(); let fightT0 = null, last = null, swingSeen = null, phaseI = 0, phaseStart = null, spamNext = 0, atkNext = 0, endedAt = null;
while (Date.now() - t0 < secs * 1000) {
  const now = Date.now();
  for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= now) { const t = timers.splice(i, 1)[0]; await t.fn(); }
  if (btn && now >= btn.until) await lift();
  let s; try { s = await p.eval(STATE); } catch (e) { log.err = String(e); break; }
  if (s.st !== "fight") {
    if (fightT0) { endedAt = endedAt || now; if (now - endedAt > 4500) break; }
    // the entry: a press skips it (v71)
    if ((s.st === "entry" || s.st === "salute") && !log.skipAt && now - t0 > 1500) { log.skipAt = now - t0; if (TOUCH) { await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 620, y: 150, id: 9 }] }); await sleep(60); await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); } else { await kd("KeyJ"); await sleep(60); await ku("KeyJ"); } }
    last = s; await sleep(40); continue;
  }
  if (!fightT0) { fightT0 = now; phaseStart = now; log.fightWall = now - t0; }
  last = s;
  if (s.joust) {   // the joust: couch the lance when near (touch: the lance button = attack)
    log.joustBtn = log.joustBtn || []; if (log.joustBtn.length < 400) log.joustBtn.push(s.btn.attack ? 1 : 0);
    if (now >= atkNext && (TOUCH ? s.btn.attack : true)) { await verb("attack", 120, s.btn.attack); atkNext = now + 1200; if (!log.joustShot) { log.joustShot = 1; const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 75 }); fs.writeFileSync(path.join(DIR, "joust_couch.jpg"), Buffer.from(r.data, "base64")); } }
    await sleep(30); continue;
  }
  if (!s.f || !s.p.alive) { await moveKeys(0, 0); await sleep(40); continue; }
  while (phaseI < plan.length - 1 && (now - phaseStart) / 1000 >= plan[phaseI].t) { phaseI++; phaseStart = now; log.phases.push({ m: plan[phaseI].m, wall: now - t0, fight: s.t }); for (const c of [...held]) await ku(c); await lift(); }
  const mode = plan[phaseI].m;
  // camera-relative direction to the foe
  const wx = s.f.x - s.p.x, wz = s.f.z - s.p.z, L = Math.hypot(wx, wz) || 1;
  const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw), vx = wx / L, vz = wz / L;
  // the camera-relative stick for the world direction (vx, vz) (own2_live.mjs keysFor)
  const rgt = -(cy * vx - sy * vz) * (s.inv ? -1 : 1), fwd = sy * vx + cy * vz;
  const foeWind = s.f.ph === "windup" && s.f.wt;
  const left = foeWind ? (s.f.wt - s.f.pt) : null;   // sim s until his blade arrives
  const newSwing = foeWind && (!swingSeen || !swingSeen.wind || s.f.pt < swingSeen.pt - 1e-6);
  if (newSwing) swingSeen = { pt: s.f.pt, done: false, aim: null, wind: true };
  if (foeWind && swingSeen) swingSeen.pt = s.f.pt;
  if (!foeWind && swingSeen) swingSeen.wind = false;
  if (mode === "late" || mode === "lateatk" || mode === "parry" || mode === "fight") {
    // close in (stop at ~1.6 m), cut when in reach and he is not winding
    if (s.d > 1.7) await moveKeys(rgt, fwd); else await moveKeys(0, 0);
    if (foeWind && s.d < 4 && !swingSeen.done) {
      if (mode === "late" || mode === "lateatk") {
        // aim the roll to start `aim` sim s before the blade arrives (0.02..0.16: the late end of the i-frames)
        if (swingSeen.aim === null) swingSeen.aim = +arg('lateLo', 0.03) + rnd() * +arg('lateSpread', 0.13);
        if (left <= swingSeen.aim + 0.03) { swingSeen.done = true; await moveKeys(-rgt * 0.3, -fwd); await verb("roll", 90, s.btn.step); log.acts.push({ a: "roll", left: +left.toFixed(3), aim: +swingSeen.aim.toFixed(3), t: +s.t.toFixed(3) });
          if (mode === "lateatk") { const dl = +arg("dlLo", 120) + rnd() * +arg("dlSpread", 200); later(dl, async () => { const hold = +arg("atkHold", 60); await verb("attack", hold, last && last.btn ? last.btn.attack : null); log.acts.push({ a: "atk-in-slow", dl: Math.round(dl), hold, real: +(await p.eval("performance.now()")).toFixed(1), slowNow: await p.eval("__FFG3D__.drama.lastScale"), at: await p.eval("(() => { const q = __FFG3D__.match && __FFG3D__.match.player; return q ? { ph: q.phase, pt: +q.phaseT.toFixed(3), st: Math.round(q.stamina), can: q.canAttack(), stretch: +__FFG3D__.drama.stretch.toFixed(3) } : null; })()") }); }); } }
      } else if (mode === "parry") {
        if (swingSeen.aim === null) swingSeen.aim = +arg('parryLo', -0.01) + rnd() * +arg('parrySpread', 0.12);
        if (left <= swingSeen.aim + 0.03) { swingSeen.done = true; await verb("guard", 380, s.btn.guard); log.acts.push({ a: "guard", left: +left.toFixed(3), aim: +swingSeen.aim.toFixed(3), t: +s.t.toFixed(3) });
          later(420, async () => { await verb("attack", 70, last && last.btn ? last.btn.attack : null); log.acts.push({ a: "riposte-try" }); }); }
      } else if (left < 0.45) { swingSeen.done = true; await verb("guard", 420, s.btn.guard); }
    } else if (mode === "fight" && !foeWind && s.d < 2.3 && now >= atkNext && !held.has("ShiftLeft") && !btn) { await verb("attack", 70, s.btn.attack); atkNext = now + 700 + rnd() * 500; }
  } else if (mode === "stand") {
    // keep 4.5-5.5 m off; never attack (guard when he swings near)
    if (s.d < 4.5) await moveKeys(-rgt, -fwd); else if (s.d > 5.5) await moveKeys(rgt, fwd); else await moveKeys(0, 0);
  } else if (mode === "run") {
    await moveKeys(-rgt + 0.4 * fwd * 0, -fwd);
  } else if (mode === "runroll" && TOUCH) {
    // two fingers: the stick held back (finger 1) and the step button tapped (finger 2); CDP takes the whole
    // set of fingers down each event, so finger 2 is lifted by leaving it out
    const L2 = Math.hypot(rgt, fwd) || 1, sx = SX + (-rgt / L2) * 48, sy = SY - (-fwd / L2) * 48;
    if (!stickOn) { await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: SX, y: SY, id: 1 }] }); stickOn = true; }
    if (now >= spamNext && s.btn.step) {
      presses.push({ v: "roll", wall: Date.now() });
      await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: sx, y: sy, id: 1 }, { x: s.btn.step[0], y: s.btn.step[1], id: 2 }] });
      later(80, () => p.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: sx, y: sy, id: 1 }] }));
      spamNext = now + 420 + rnd() * 120;
    } else await p.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: sx, y: sy, id: 1 }] });
  } else if (mode === "runroll") {
    await moveKeys(-rgt, -fwd);
    if (now >= spamNext) { await verb("roll", 80, s.btn.step); spamNext = now + 420 + rnd() * 120; }
  } else if (mode === "guardoff") {
    if (s.d < 1.5) await moveKeys(-rgt, -fwd); else if (s.d > 2.2) await moveKeys(rgt, fwd); else await moveKeys(0, 0);
    if (!held.has("ShiftLeft") && !TOUCH) await kd("ShiftLeft");
    if (TOUCH && !btn && s.btn.guard) await verb("guard", 1500, s.btn.guard);
  } else if (mode === "spam") {
    if (s.d > 1.7) await moveKeys(rgt, fwd); else await moveKeys(0, 0);
    if (now >= spamNext) { await verb("attack", 60, s.btn.attack); spamNext = now + 160; }
  }
  await sleep(foeWind && left !== null && left < 0.35 ? 4 : 25);
}
for (const c of [...held]) await ku(c); await lift();
filming = false; await p.send("Page.stopScreencast").catch(() => {});
const R = await p.eval(`(() => { const G = __FFG3D__, m = G.match, R = __CC__, A = G.audio;
  return { hints: R.hints, frames: R.frames, ev: R.ev, tags: R.tags, err: R.err, drama: G.drama.log, enabled: G.drama.enabled,
    mood: m && m.mood ? m.mood.snapshot() : null, result: m && m.result ? { won: m.result.playerWon, crowdGift: m.result.crowdGift, crowdMood: m.result.crowdMood, purse: m.result.purse } : null,
    state: m ? m.state : null, crowd: (A.sfxLog || []).filter((x) => /crowd/.test(x.cue)).slice(-200), view: [innerWidth, innerHeight] }; })()`);
await p.eval("(__CC__.frames.length = 0, __CC__.ev.length = 0, __CC__.tags.length = 0, 1)");
// ---- measure each slowed / frozen moment on the frame record ----
const F = R.frames;
const mom = (R.drama || []).filter((d) => d.real0 >= (F[0] ? F[0][0] : 0));
for (const d of mom) {
  if (d.real1 != null) d.realLen = +((d.real1 - d.real0) / 1000).toFixed(3);
  if (d.real1 != null && d.sim1 != null) d.simLen = +(d.sim1 - d.sim).toFixed(3);
  // frame gaps inside the moment (a stall?)
  const fr = F.filter((f) => f[0] >= d.real0 - 1 && f[0] <= (d.real1 || d.real0 + 500));
  let worst = 0; for (let i = 1; i < fr.length; i++) worst = Math.max(worst, fr[i][0] - fr[i - 1][0]);
  d.worstFrameMs = +worst.toFixed(1); d.frames = fr.length;
}
// stalls over the whole fight: frames > 100 ms
const fightF = F.filter((f) => f[3] === "fight");
const gaps = []; for (let i = 1; i < fightF.length; i++) { const g = fightF[i][0] - fightF[i - 1][0]; if (g > 100) gaps.push({ at: fightF[i][0], ms: +g.toFixed(0), scale: fightF[i][2] }); }
const med = (a) => { const v = a.slice().sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
const ft = []; for (let i = 1; i < fightF.length; i++) ft.push(fightF[i][0] - fightF[i - 1][0]);
// strips: frames from -0.35 s to +0.9 s around each moment
let si = 0;
for (const d of mom) {
  if (!/closecall|perfect|riposte|nearmiss|boo|murmur|chant|swell/.test(d.kind)) continue;
  const span = /boo|murmur|chant/.test(d.kind) ? [-500, 2500] : [-350, 900];
  const fr = frames.filter((f) => f.ts >= d.real0 + span[0] && f.ts <= d.real0 + span[1]);
  const step = Math.max(1, Math.ceil(fr.length / 12));
  const pick = fr.filter((_, i) => i % step === 0);
  pick.forEach((f, k) => fs.writeFileSync(path.join(DIR, `m${String(si).padStart(2, "0")}_${d.kind}_${String(k).padStart(2, "0")}_${Math.round(f.ts - d.real0)}.jpg`), Buffer.from(f.data, "base64")));
  d.strip = `m${String(si).padStart(2, "0")}_${d.kind}`; d.stripFrames = pick.length; si++;
}
const slowFrames = fightF.filter((f) => f[2] < 0.999).length;
const out = { ...log, slowFrames, hints: R.hints, wallS: (Date.now() - t0) / 1000, presses: presses.length, moments: mom, tags: R.tags, crowd: R.crowd, mood: R.mood, result: R.result, enabled: R.enabled,
  errs: [...errs, ...(R.err || [])], fightFrames: fightF.length, frameMedMs: med(ft), frameP95: ft.length ? ft.slice().sort((a, b) => a - b)[Math.floor(ft.length * 0.95)] : null, stalls: gaps.slice(0, 40),
  evCounts: R.ev.reduce((a, e) => (a[e.type] = (a[e.type] || 0) + 1, a), {}),
  playerDodged: R.ev.filter((e) => e.type === "dodged" && e.target === "player").map((e) => ({ t: e.t, since: e.since, move: e.move })),
  playerParry: R.ev.filter((e) => e.type === "parry" && e.target === "player").map((e) => ({ t: e.t, held: e.held, move: e.move })),
  nearMiss: R.ev.filter((e) => e.type === "near_miss").map((e) => ({ t: e.t, a: e.attacker, tg: e.target, how: e.how, gap: e.gap, rolled: e.rolled, lead: e.lead })),
  ripostes: R.ev.filter((e) => e.type === "hit" && e.move === "riposte").map((e) => ({ t: e.t, a: e.attacker })),
  ev: R.ev };
fs.writeFileSync(path.join(OUT, `${tag}.json`), JSON.stringify(out));
const brief = { tag, taps: tapLog.map((t) => t.label || t.miss), slowFrames, wallS: out.wallS, state: R.state, result: R.result, enabled: R.enabled, errs: out.errs, frameMedMs: out.frameMedMs, frameP95: out.frameP95, stalls: gaps.length,
  moments: mom.map((d) => `${d.kind}@${d.sim}${d.realLen != null ? ` real ${d.realLen}s sim ${d.simLen}s worst ${d.worstFrameMs}ms` : ""}${d.why ? " " + d.why : ""}${d.since != null ? " since " + d.since : ""}${d.held != null ? " held " + d.held : ""}`),
  dodged: out.playerDodged.map((x) => x.since), parry: out.playerParry.map((x) => x.held), near: out.nearMiss.length, ripostes: out.ripostes.length,
  tags: R.tags.map((t) => `${t.kind} n${t.n} off${t.off} x${Math.round(t.minX)}-${Math.round(t.maxX)} y${Math.round(t.minY)}-${Math.round(t.maxY)} ${JSON.stringify(t.hits)}`),
  mood: R.mood, acts: log.acts.length };
console.log(JSON.stringify(brief, null, 1));
p.close(); process.exit(0);
