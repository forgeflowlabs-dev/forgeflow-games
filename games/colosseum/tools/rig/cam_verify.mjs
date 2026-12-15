// node cam_verify.mjs --port=9555 [--only=lat,t3,a6,d4,mouse,wall,group,esc,refuse] [--label=cam]
//
// Acceptance checks for the camera + input lane (audit fixes 4-camera and 5;
// COMBAT_DIRECTION W03 / 3.4 / 3.5; audit tests T1, T3, A6; rig test D4/D5),
// in the rig's own Chrome. Every input is a REAL (trusted) CDP mouse/key event
// unless a step says otherwise; the page is only read, except where a step
// teleports the player (A6, wall) exactly as verify.mjs does.
//   lat    T1/D5: press -> wind-up for LMB held 90 / 150 ms, J, Space -> dodge,
//          RMB / Shift -> guard. Pointer lock is taken first (the first canvas
//          click is the lock request, never an attack).
//   t3     pause (Esc) in a fight, click Resume, read the player 250 ms later;
//          again with Space pressed while paused; lock re-taken by Resume.
//   esc    Esc releases the lock and pauses; a browser-side lock loss
//          (exitPointerLock from the page = what Chrome does on Esc/alt-tab)
//          pauses too, and the same Esc never also resumes.
//   a6     camera travel vs shortest arc when the target bearing crosses
//          +/-180 deg (verify.mjs geometry, then a 40 deg crossing after six
//          accumulated mouse turns so yaw is far from [-PI, PI]).
//   mouse  D4 part 2: synthetic mouse bursts under lock; per frame, yaw change
//          vs counts x 0.0022 x sensitivity (no assist while the hand moves).
//   d4     D4 part 1: a whole duel (t2) played by bot.js, mouse untouched;
//          per frame the locked target's screen x, and both fighters' head/feet.
//   wall   player held against the podium wall, camera orbited 360 deg by
//          synthetic mouse at three pitches: rig inside the floor ellipse,
//          never below 0.6 m; photographs.
//   group  c3 (seven fighters): target changes per frame without input, then
//          R presses switching; photographs.
//   refuse lock refused twice (requestPointerLock patched to reject): hint,
//          assist strong, clicks attack.
// Writes runs/<label>_verify.json and shots/<label>_verify/*.jpg.
import fs from "node:fs";
import path from "node:path";
import { page, browser, sleep, HERE, stats } from "./cdp.mjs";
import { clickText } from "./click.mjs";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d); };
const port = +arg("port", 9555), label = arg("label", "cam");
const only = arg("only") ? String(arg("only")).split(",") : ["lat", "t3", "esc", "a6", "mouse", "d4", "wall", "group", "refuse"];
const p = await page(port);
// The rig window can get minimized by the desktop; a hidden page has no frames
// (every timing void, CDP input stalls). Restore it before each section.
const brw = await browser(port);
const ensureVisible = async () => {
  const t = await brw.send("Target.getTargets");
  const id = t.targetInfos.find((x) => x.type === "page").targetId;
  const w = await brw.send("Browser.getWindowForTarget", { targetId: id });
  if (w.bounds.windowState !== "normal") await brw.send("Browser.setWindowBounds", { windowId: w.windowId, bounds: { windowState: "normal" } });
  await p.send("Page.bringToFront");
  for (let i = 0; i < 20 && await p.eval("document.hidden"); i++) await sleep(150);
};
await ensureVisible();
const J = JSON.stringify;
const out = {};
const shotDir = path.join(HERE, "shots", `${label}_verify`); fs.mkdirSync(shotDir, { recursive: true });
const shot = async (name) => { const r = await p.send("Page.captureScreenshot", { format: "jpeg", quality: 78 }); fs.writeFileSync(path.join(shotDir, name), Buffer.from(r.data, "base64")); };
const W = await p.eval("innerWidth"), H = await p.eval("innerHeight");
const CX = Math.round(W / 2), CY = Math.round(H / 2);

const key = async (code, vk, holdMs = 60) => {
  await p.send("Input.dispatchKeyEvent", { type: "keyDown", key: code === "Space" ? " " : code, code, windowsVirtualKeyCode: vk });
  await sleep(holdMs);
  await p.send("Input.dispatchKeyEvent", { type: "keyUp", key: code === "Space" ? " " : code, code, windowsVirtualKeyCode: vk });
};
const mouse = async (button, holdMs, x = CX, y = CY) => {
  const b = ["left", "middle", "right"][button];
  await p.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: b, clickCount: 1 });
  await sleep(holdMs);
  await p.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: b, clickCount: 1 });
};
// Under pointer lock only the DELTAS between CDP positions matter, and
// positions past the window edge still produce them (checked), so the
// position simply accumulates. It is re-centred while unlocked (takeLock).
let mx = CX, my = CY;
const moveMouse = async (dx, dy = 0) => { mx += dx; my += dy; await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(mx), y: Math.round(my) }); };
const ST = `({ state: __FFG3D__.match && __FFG3D__.match.state, lock: !!document.pointerLockElement, paused: __PAUSE__.paused, phase: __FFG3D__.match && __FFG3D__.match.player.phase, stamina: __FFG3D__.match && Math.round(__FFG3D__.match.player.stamina), blocking: __FFG3D__.match && !!__FFG3D__.match.player.blocking, menu: [...document.querySelectorAll("#menu button")].filter((b) => b.getBoundingClientRect().width > 4).map((b) => b.textContent.trim().split(/\\n/)[0].slice(0, 20)) })`;
const st = () => p.eval(ST);
const waitState = async (s, ms = 45000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.eval("__FFG3D__.match && __FFG3D__.match.state") === s) return true; await sleep(150); } return false; };
const startBout = async (id) => {
  await p.eval(`(() => { const T = __FFG3D__.__test; if (__FFG3D__.match) T.endMatch(); T.menu('none'); return 1; })()`);
  await sleep(300);
  await p.eval(`__FFG3D__.__test.startMatch(${J(id)})`);
  await p.eval(`__FFG3D__.__test.menu('none')`);
  return waitState("fight");
};
const takeLock = async () => {
  for (let i = 0; i < 4; i++) {
    if (await p.eval("!!document.pointerLockElement")) return true;
    mx = CX; my = CY;
    await p.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: CX, y: CY });
    await mouse(0, 50);
    await sleep(350);
  }
  return p.eval("!!document.pointerLockElement");
};
const keepAlive = `(() => { const m = __FFG3D__.match; if (m && m.player) { m.player.hp = m.player.maxHp; } })()`;

// ------------------------------------------------------------------ T1 / D5
if (only.includes("lat")) {
  await ensureVisible();
  await startBout("t1"); await sleep(600);
  const locked = await takeLock();
  const afterLockClick = await st();
  console.log("LOCK on first canvas click:", locked, "player after that click:", J({ phase: afterLockClick.phase }));
  await p.eval(`(() => { const L = window.__LAT__ = { ev: [], st: [], last: "" };
    for (const t of ["keydown", "mousedown", "mouseup"]) window.addEventListener(t, (e) => L.ev.push([t, e.code || ("b" + e.button), performance.now()]), true);
    (function loop() { const m = __FFG3D__.match, q = m && m.player; if (q) { const s = q.phase + "|" + (q.blocking ? 1 : 0); if (s !== L.last) { L.st.push([s, performance.now()]); L.last = s; } } requestAnimationFrame(loop); })(); })()`);
  const idle = async () => { for (let i = 0; i < 80; i++) { await p.eval(keepAlive); const s = await p.eval("(() => { const q = __FFG3D__.match && __FFG3D__.match.player; return q ? (q.phase === 'idle' && q.canAttack() && q.stamina > 40) : false; })()"); if (s) return true; await sleep(120); } return false; };
  const TESTS = [
    ["J (keyboard attack)", () => key("KeyJ", 74, 60), "keydown", "KeyJ", (s) => s.startsWith("windup")],
    ["LMB held 90 ms", () => mouse(0, 90), "mousedown", "b0", (s) => s.startsWith("windup")],
    ["LMB held 150 ms", () => mouse(0, 150), "mousedown", "b0", (s) => s.startsWith("windup")],
    ["Space (dodge)", () => key("Space", 32, 60), "keydown", "Space", (s) => s.startsWith("dodge")],
    ["RMB (guard)", () => mouse(2, 260), "mousedown", "b2", (s) => s.endsWith("|1")],
    ["Shift (guard)", () => key("ShiftLeft", 16, 260), "keydown", "ShiftLeft", (s) => s.endsWith("|1")],
  ];
  out.latency = { locked, lockClickPhase: afterLockClick.phase };
  for (const [name, act, evType, evCode, hit] of TESTS) {
    const lat = [];
    for (let i = 0; i < 9; i++) {
      if (!(await idle())) break;
      if (!(await p.eval("!!document.pointerLockElement"))) await takeLock();
      await sleep(330 + ((i * 137) % 90));
      const mark = await p.eval("performance.now()");
      await act();
      await sleep(650);
      const L = await p.eval(`(() => { const L = __LAT__; return { ev: L.ev.filter((e) => e[2] >= ${mark}), st: L.st.filter((s) => s[1] >= ${mark}) }; })()`);
      const e = L.ev.find((x) => x[0] === evType && x[1] === evCode);
      const s = e && L.st.find((x) => x[1] >= e[2] && hit(x[0]));
      if (e && s) lat.push(+(s[1] - e[2]).toFixed(1));
      await sleep(700);
    }
    out.latency[name] = { samples: lat, ...(stats(lat) || {}) };
    console.log(`T1/D5 ${name.padEnd(22)} n=${lat.length} median=${out.latency[name].median} max=${out.latency[name].max}  [${lat.join(", ")}]`);
  }
}

// ------------------------------------------------------------------ T3
if (only.includes("t3")) {
  await ensureVisible();
  await startBout("t1"); await sleep(600);
  await takeLock();
  const runT3 = async (tag, whilePaused) => {
    await p.eval(keepAlive);
    for (let i = 0; i < 40; i++) { if (await p.eval("__FFG3D__.match.player.phase === 'idle'")) break; await sleep(100); }
    const pre = await st();
    await key("Escape", 27, 40); await sleep(500);
    let s1 = await st();
    if (!s1.paused) { await key("Escape", 27, 40); await sleep(500); s1 = await st(); }
    // park the player out of reach so nothing but the input can change him
    await p.eval(`(() => { const m = __FFG3D__.match, pl = m.player, f = m.combat.hostilesTo(pl.team)[0]; pl.x = f.x; pl.z = f.z - 8; pl.stamina = pl.maxStamina; })()`);
    if (whilePaused) await whilePaused();
    const before = await st();
    const okR = await clickText(p, "Resume");
    await sleep(250);
    const after = await st();
    await sleep(350);
    const later = await st();
    const r = { tag, lockBeforeEsc: pre.lock, escPaused: s1.paused, lockAfterEsc: s1.lock, clickedResume: !okR.miss,
      before: { phase: before.phase, stamina: before.stamina }, after250ms: { phase: after.phase, stamina: after.stamina, paused: after.paused },
      lockAfterResume: later.lock,
      pass: !after.paused && after.phase === "idle" && after.stamina >= before.stamina };
    console.log("T3", J(r));
    return r;
  };
  out.t3 = [];
  out.t3.push(await runT3("click Resume"));
  out.t3.push(await runT3("Space pressed while paused, then click Resume", async () => { await key("Space", 32, 60); await sleep(120); await key("KeyJ", 74, 60); await sleep(120); }));
  out.t3.push(await runT3("LMB on the pause card (not a button), then click Resume", async () => { await mouse(0, 80, 60, 60); await sleep(150); }));
}

// ------------------------------------------------------------------ Esc / lock loss
if (only.includes("esc")) {
  await ensureVisible();
  await startBout("t1"); await sleep(600);
  const l0 = await takeLock();
  await key("Escape", 27, 40); await sleep(500);
  const a = await st();
  await clickText(p, "Resume"); await sleep(500);
  const b = await st();
  // browser-side release (what Chrome itself does on Esc or alt-tab)
  await p.eval("document.exitPointerLock()"); await sleep(400);
  const c = await st();
  await key("Escape", 27, 40); await sleep(400);     // a later Esc on the pause card resumes, as before
  const d = await st();
  out.esc = { lockTaken: l0, afterEsc: { paused: a.paused, lock: a.lock }, afterResume: { paused: b.paused, lock: b.lock },
    afterBrowserRelease: { paused: c.paused, lock: c.lock, menu: c.menu }, afterSecondEsc: { paused: d.paused } };
  console.log("ESC", J(out.esc));
}

// ------------------------------------------------------------------ A6
if (only.includes("a6")) {
  await ensureVisible();
  await startBout("t1"); await sleep(800);
  const r = await p.eval(`(async () => { const G = __FFG3D__, m = G.match, pl = m.player, cc = G.combatCam;
    const f = m.combat.get(cc.targetId) || m.combat.hostilesTo(pl.team)[0];
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const shortest = (a, b) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
    const seg = async (place, ms) => { const log = []; const t0 = performance.now(); while (performance.now() - t0 < ms) { place(); log.push(cc.yaw); await wait(30); } return log; };
    const travel = (log) => { let t = 0; for (let i = 1; i < log.length; i++) t += Math.abs(log[i] - log[i - 1]); return t; };
    const res = {};
    // (1) verify.mjs geometry: 0.4 m either side of the foe at 3 m
    await seg(() => { pl.x = f.x + 0.4; pl.z = f.z - 3; }, 2200);
    let L = await seg(() => { pl.x = f.x - 0.4; pl.z = f.z - 3; }, 2600);
    res.verifyGeometry = { shortestDeg: +(shortest(L[0], L[L.length - 1]) * 57.3).toFixed(1), travelDeg: +(travel(L) * 57.3).toFixed(1) };
    // (2) six accumulated mouse turns (unwrapped yaw), then the bearing crosses +/-180 by 100 deg
    //     (130 -> -130 through 180; a smaller swing leaves the target inside the 25 deg trigger)
    cc.addLook(12 * Math.PI, 0);
    const at = (deg) => () => { const a = deg * Math.PI / 180; pl.x = f.x - Math.sin(a) * 3; pl.z = f.z - Math.cos(a) * 3; };
    await seg(at(130), 3000);
    const y0 = cc.yaw;
    L = await seg(at(-130), 3000);
    res.cross100 = { yawStart: +y0.toFixed(3), yawEnd: +L[L.length - 1].toFixed(3), shortestDeg: +(shortest(y0, L[L.length - 1]) * 57.3).toFixed(1), travelDeg: +(travel([y0, ...L]) * 57.3).toFixed(1), targetDegEnd: cc.info.targetDeg };
    L = await seg(at(130), 3000);
    res.crossBack = { shortestDeg: +(shortest(L[0], L[L.length - 1]) * 57.3).toFixed(1), travelDeg: +(travel(L) * 57.3).toFixed(1), targetDegEnd: cc.info.targetDeg };
    return res; })()`);
  for (const k of ["verifyGeometry", "cross100", "crossBack"]) { const v = r[k]; v.pass = v.shortestDeg < 1 ? v.travelDeg < 2 : v.travelDeg <= v.shortestDeg * 1.1; }
  out.a6 = r; console.log("A6", J(r));
}

// ------------------------------------------------------------------ D4 mouse: no assist while the hand moves
if (only.includes("mouse")) {
  await ensureVisible();
  await startBout("t1"); await sleep(800);
  await takeLock();
  await p.eval(`(() => { const S = window.__MS__ = { counts: 0, rows: [] }; const G = __FFG3D__;
    window.addEventListener("mousemove", (e) => { if (document.pointerLockElement) S.counts += e.movementX || 0; }, true);
    (function loop() { if (!S.stop) requestAnimationFrame(loop); S.rows.push([performance.now(), G.combatCam.yaw, S.counts, G.input.lastLookAt, G.combatCam.assisting]); })(); })()`);
  // burst 1: turn ~100 deg right in 20 px steps, continuous; burst 2: back and forth
  for (let i = 0; i < 40; i++) { await moveMouse(20); await sleep(16); }
  await sleep(120);
  for (let i = 0; i < 60; i++) { await moveMouse(i % 20 < 10 ? 25 : -25, (i % 7) - 3); await sleep(16); }
  await sleep(100);
  const m = await p.eval(`(() => { const S = __MS__; S.stop = true; const sens = __FFG3D__.input.camSens; const k = 0.0022 * sens;
    let maxRes = 0, frames = 0, assistFrames = 0;
    for (let i = 1; i < S.rows.length; i++) { const [t, y, c, la, as] = S.rows[i]; const [, y0, c0] = S.rows[i - 1];
      if (t - la > 500) continue;                 // only frames inside the bursts
      frames++; if (as) assistFrames++;
      const res = Math.abs((y - y0) + (c - c0) * k); if (res > maxRes) maxRes = res; }
    const first = S.rows.find((r) => r[2] !== 0) || S.rows[0], last = S.rows[S.rows.length - 1];
    return { sens, frames, assistFramesWhileMoving: assistFrames, totalCounts: last[2], yawChange: +(last[1] - S.rows[0][1]).toFixed(4), expected: +(-last[2] * k).toFixed(4), maxPerFrameResidualRad: +maxRes.toExponential(2) }; })()`);
  m.pass = m.assistFramesWhileMoving === 0 && m.maxPerFrameResidualRad < 1e-3;
  out.mouse = m; console.log("D4-mouse", J(m));
}

// ------------------------------------------------------------------ D4: a whole duel, mouse untouched
if (only.includes("d4")) {
  await ensureVisible();
  await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
  await startBout("t2"); await sleep(300);
  await p.eval(`(() => { const G = __FFG3D__, cam = G.camera; const S = window.__D4__ = { n: 0, inMid: 0, both: 0, feet: 0, occl: 0, px: [], ox: [], ph: [], oh: [], dt: [], last: 0 };
    const proj = (x, y, z) => { const e = cam.matrixWorldInverse.elements, pe = cam.projectionMatrix.elements;
      const vx = e[0]*x + e[4]*y + e[8]*z + e[12], vy = e[1]*x + e[5]*y + e[9]*z + e[13], vz = e[2]*x + e[6]*y + e[10]*z + e[14], vw = e[3]*x + e[7]*y + e[11]*z + e[15];
      const cx = pe[0]*vx + pe[4]*vy + pe[8]*vz + pe[12]*vw, cy = pe[1]*vx + pe[5]*vy + pe[9]*vz + pe[13]*vw, cw = pe[3]*vx + pe[7]*vy + pe[11]*vz + pe[15]*vw;
      return [cx / cw * 0.5 + 0.5, 1 - (cy / cw * 0.5 + 0.5), cw]; };
    (function loop() { if (S.stop) return; requestAnimationFrame(loop); const m = G.match; if (!m || m.state !== "fight") return;
      const pl = m.player, t = m.combat.get(G.combatCam.targetId); if (!pl || !t || !pl.alive || !t.alive) return;
      const now = performance.now(); if (S.last) S.dt.push(now - S.last); S.last = now;
      S.n++; if (G.combatCam.assisting) S.assist = (S.assist || 0) + 1; const tc = proj(t.x, 1.0, t.z); if (tc[2] > 0 && tc[0] >= 0.2 && tc[0] <= 0.8) S.inMid++;
      const pf = proj(pl.x, 0, pl.z), ph = proj(pl.x, 1.85, pl.z), of = proj(t.x, 0, t.z), oh = proj(t.x, 1.85, t.z), pc = proj(pl.x, 1.0, pl.z);
      const inside = (q) => q[2] > 0 && q[0] >= 0 && q[0] <= 1 && q[1] >= 0 && q[1] <= 1;
      if (inside(pf) && inside(ph) && inside(of) && inside(oh)) S.both++;
      if (inside(pf) && inside(of)) S.feet++;
      // opponent's head inside the player's screen rectangle (0.5 m half-width at the player's depth)
      const hw = Math.abs(proj(pl.x + 0.25, 1.0, pl.z)[0] - pc[0]) + Math.abs(proj(pl.x, 1.0, pl.z + 0.25)[0] - pc[0]);
      if (oh[2] > pc[2] && Math.abs(oh[0] - pc[0]) < hw && oh[1] > ph[1] && oh[1] < pf[1]) S.occl++;
      if (S.n % 4 === 0) { S.px.push(+pc[0].toFixed(3)); S.ox.push(+tc[0].toFixed(3)); S.ph.push(+(pf[1] - ph[1]).toFixed(3)); S.oh.push(+(of[1] - oh[1]).toFixed(3)); } })(); })()`);
  await p.eval("__BOT__.start()");
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) { const s = await p.eval("__FFG3D__.match ? __FFG3D__.match.state : 'gone'"); if (s !== "fight") break; await sleep(500); }
  await p.eval("__BOT__.stop()");
  const d = await p.eval(`(() => { const S = __D4__; S.stop = true; const q = (a, f) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(f * (s.length - 1))] : null; };
    return { frames: S.n, assistActivePct: +(100 * (S.assist || 0) / S.n).toFixed(1), targetRightOfPlayerPct: +(100 * S.ox.filter((x, i) => x > S.px[i]).length / Math.max(1, S.ox.length)).toFixed(1), targetInMiddle60pct: +(100 * S.inMid / S.n).toFixed(1), bothFullyInFrame: +(100 * S.both / S.n).toFixed(1), bothFeetInFrame: +(100 * S.feet / S.n).toFixed(1), oppHeadInsidePlayer: +(100 * S.occl / S.n).toFixed(1),
      playerX: { p10: q(S.px, .1), med: q(S.px, .5), p90: q(S.px, .9) }, targetX: { p10: q(S.ox, .1), med: q(S.ox, .5), p90: q(S.ox, .9) },
      playerHeightFrac: { p10: q(S.ph, .1), med: q(S.ph, .5), p90: q(S.ph, .9) }, oppHeightFrac: { p10: q(S.oh, .1), med: q(S.oh, .5), p90: q(S.oh, .9) },
      frameMs: { med: q(S.dt, .5), p95: q(S.dt, .95), p99: q(S.dt, .99) } }; })()`);
  d.pass = d.targetInMiddle60pct >= 95;
  out.d4 = d; console.log("D4", J(d));
}

// ------------------------------------------------------------------ wall
if (only.includes("wall")) {
  await ensureVisible();
  await startBout("t1"); await sleep(800);
  await takeLock();
  await p.eval(`(() => { const G = __FFG3D__, m = G.match, pl = m.player; window.__WALL__ = setInterval(() => { pl.x = 41.6; pl.z = 0.4; pl.hp = pl.maxHp; }, 25); })()`);
  await sleep(700);
  const rows = [];
  const pitches = [["default", 0], ["down55", 400], ["up", -900]];
  for (const [pname, dyCounts] of pitches) {
    // pitch by synthetic mouse (dy counts); invert-Y off
    for (let i = 0; i < 10; i++) { await moveMouse(0, Math.round(dyCounts / 10)); await sleep(16); }
    for (let step = 0; step < 12; step++) {
      for (let i = 0; i < 12; i++) { await moveMouse(20); await sleep(14); }   // 240 counts = 30.3 deg
      await sleep(260);
      const r = await p.eval(`(() => { const G = __FFG3D__, c = G.camera.position, cc = G.combatCam; const a = 43.5, b = 27.5;
        return { pitchDeg: +(cc.pitch * 57.3).toFixed(1), lookYawDeg: +(((cc.lookYaw * 57.3) % 360 + 540) % 360 - 180).toFixed(0), cam: [+c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2)],
          floorNorm: +Math.sqrt(c.x * c.x / (a * a) + c.z * c.z / (b * b)).toFixed(4), wallClamped: cc.info.wallClamped, dist: cc.info.dist }; })()`);
      r.pitch = pname; r.step = step; rows.push(r);
      if (pname === "default" && step % 3 === 0) await shot(`wall_${pname}_${String(step).padStart(2, "0")}.jpg`);
      if (pname !== "default" && step % 6 === 0) await shot(`wall_${pname}_${String(step).padStart(2, "0")}.jpg`);
    }
    // back to the default pitch for the next set (the clamp makes a mouse
    // return asymmetric, so set it directly)
    await p.eval("__FFG3D__.combatCam.pitch = 8 * Math.PI / 180");
  }
  await p.eval("clearInterval(window.__WALL__)");
  const worst = rows.reduce((a, r) => (r.floorNorm > a.floorNorm ? r : a), rows[0]);
  const lowest = rows.reduce((a, r) => (r.cam[1] < a.cam[1] ? r : a), rows[0]);
  out.wall = { samples: rows.length, maxFloorNorm: worst.floorNorm, worst, minCamY: lowest.cam[1], lowest, clampedSamples: rows.filter((r) => r.wallClamped).length,
    pass: worst.floorNorm < 1 && lowest.cam[1] >= 0.6, rows };
  console.log("WALL", J({ samples: rows.length, maxFloorNorm: worst.floorNorm, minCamY: lowest.cam[1], clampedSamples: out.wall.clampedSamples, pitches: [...new Set(rows.map((r) => r.pitchDeg))] }));
}

// ------------------------------------------------------------------ group c3
if (only.includes("group")) {
  await ensureVisible();
  await p.eval(fs.readFileSync(path.join(HERE, "bot.js"), "utf8"));
  const okStart = await startBout("c3");
  await takeLock();
  // HARNESS: the player is kept alive (hp topped up) so a seven-man melee does
  // not end the check before it has been seen; switching only acts for a live player.
  await p.eval(`window.__KA__ = setInterval(() => { const m = __FFG3D__.match; if (m && m.player && m.player.alive) m.player.hp = m.player.maxHp; }, 200)`);
  // switching first, while every hostile is still up: R and the wheel click
  const sw = [];
  for (const [name, act] of [["R", () => key("KeyR", 82, 50)], ["R", () => key("KeyR", 82, 50)], ["wheel click", () => mouse(1, 50)], ["R", () => key("KeyR", 82, 50)]]) {
    const b = await p.eval("({ id: __FFG3D__.combatCam.targetId, foes: __FFG3D__.match ? __FFG3D__.match.combat.hostilesTo(__FFG3D__.match.player.team).length : 0 })");
    await act(); await sleep(450);
    const a = await p.eval("({ id: __FFG3D__.combatCam.targetId, lock: !!document.pointerLockElement })");
    sw.push({ input: name, foes: b.foes, before: b.id, after: a.id, switched: a.id !== b.id, lockKept: a.lock });
    if (sw.length === 2) await shot("group_after_switch.jpg");
  }
  // then the bot plays; count target changes per frame with no switch input
  await p.eval(`(() => { const G = __FFG3D__; const S = window.__GR__ = { frames: 0, changes: [], last: G.combatCam.targetId, camUs: [] };
    const cc = G.combatCam, orig = cc.update.bind(cc);
    cc.update = (...a) => { const t0 = performance.now(); orig(...a); S.camUs.push((performance.now() - t0) * 1000); };
    (function loop() { if (S.stop) { cc.update = orig; return; } requestAnimationFrame(loop); const m = G.match; if (!m || m.state !== "fight") return; S.frames++;
      const id = cc.targetId; if (id !== S.last) { const prev = S.last && m.combat.get(S.last);
        S.changes.push({ t: +m.time.toFixed(2), from: S.last, to: id, prevAlive: prev ? prev.alive : null, prevDist: prev && m.player ? +Math.hypot(prev.x - m.player.x, prev.z - m.player.z).toFixed(1) : null }); S.last = id; } })(); })()`);
  await p.eval("__BOT__.start()");
  for (let i = 0; i < 3; i++) { await sleep(4000); await shot(`group_${i}.jpg`); }
  await sleep(8000);
  const passive = await p.eval(`(() => { const S = __GR__; S.stop = true; const u = S.camUs.slice().sort((a, b) => a - b); return { frames: S.frames, changes: S.changes.slice(), camUpdateUs: { n: u.length, med: +(u[u.length >> 1] || 0).toFixed(1), p99: +(u[Math.floor(u.length * 0.99)] || 0).toFixed(1) } }; })()`);
  await p.eval("__BOT__.stop(); clearInterval(window.__KA__)");
  const unexplained = passive.changes.filter((c) => c.from && c.prevAlive !== false && !(c.prevDist > 9));
  out.group = { started: okStart, switches: sw, passiveFrames: passive.frames, passiveChanges: passive.changes, unexplainedChanges: unexplained.length, camUpdateUs: passive.camUpdateUs,
    pass: sw.filter((x) => x.foes > 1).every((x) => x.switched) && unexplained.length === 0 };
  console.log("GROUP", J(out.group));
}

// ------------------------------------------------------------------ lock refused twice
if (only.includes("refuse")) {
  await ensureVisible();
  await startBout("t1"); await sleep(600);
  await p.eval("document.exitPointerLock()"); await sleep(300);
  if (await p.eval("__PAUSE__.paused")) { await clickText(p, "Resume"); await sleep(300); await p.eval("document.exitPointerLock()"); await sleep(300); if (await p.eval("__PAUSE__.paused")) { await key("Escape", 27, 40); await sleep(300); } }
  await p.eval(`(() => { const c = __FFG3D__.renderer.domElement; c.__rpl = c.requestPointerLock; c.requestPointerLock = () => Promise.reject(new DOMException("refused by test", "NotAllowedError")); const i = __FFG3D__.input; i.lockFails = 0; i.lockBlocked = false; })()`);
  const s0 = await st();
  await mouse(0, 50); await sleep(400);
  const s1 = await p.eval(`({ fails: __FFG3D__.input.lockFails, blocked: __FFG3D__.input.lockBlocked, phase: __FFG3D__.match.player.phase })`);
  await sleep(900);
  await mouse(0, 50); await sleep(400);
  const s2 = await p.eval(`({ fails: __FFG3D__.input.lockFails, blocked: __FFG3D__.input.lockBlocked, phase: __FFG3D__.match.player.phase, assist: __FFG3D__.input.camAssist, hint: (__FFG3D__.hud._hintEl || {}).textContent })`);
  for (let i = 0; i < 30; i++) { if (await p.eval("__FFG3D__.match.player.phase === 'idle' && __FFG3D__.match.player.canAttack()")) break; await sleep(100); }
  await mouse(0, 50); await sleep(120);
  const s3 = await p.eval(`({ phase: __FFG3D__.match.player.phase })`);
  await p.eval(`(() => { const c = __FFG3D__.renderer.domElement; c.requestPointerLock = c.__rpl; delete c.__rpl; })()`);
  out.refuse = { before: { paused: s0.paused, lock: s0.lock }, afterFirstRefusal: s1, afterSecondRefusal: s2, clickAfterBlocked: s3,
    pass: s1.phase === "idle" && s2.blocked && s2.assist === "strong" && /blocked/i.test(s2.hint || "") && /windup|active/.test(s3.phase) };
  console.log("REFUSE", J(out.refuse));
}

await p.eval(`(() => { const T = __FFG3D__.__test; if (__FFG3D__.match) T.endMatch(); return 1; })()`).catch(() => {});
fs.writeFileSync(path.join(HERE, "runs", `${label}_verify.json`), JSON.stringify(out, null, 1));
p.close(); process.exit(0);
