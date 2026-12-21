// feel_selftest.cjs - r7 FEEL gate (owner 2026-12-16: turning "clunky, not smooth"; the parachute "barely even allows me to direct where
// i will land"). NO browser, NO server, NO file of the game tree edited (plants patch a COPY of runtime/ in the OS temp dir).
//
//   node _harness/p23/node/feel_selftest.cjs                    # the working copy + both planted faults (each MUST FAIL)
//   node _harness/p23/node/feel_selftest.cjs --before 219a1d205 # also measure that revision's player.js (information: the "before" numbers)
//   node _harness/p23/node/feel_selftest.cjs --json out.json
//
// It runs the REAL runtime/3d/royale/player.js in Node (world_env.mjs: the "three" resolve hook, a fake DOM) on a flat fake map (ground
// y = 0, no colliders, no water): the real installHumanInput (keydown / mousedown listeners, the per-frame input pass), the real tick
// (stepActor -> glideStep) and the real frame (updateCamera). Nothing is replicated except the REFERENCE the camera is judged against
// (the rigid boom: eye - camDir * 4.2 + right * 0.7 + up 0.25, player.js's own hip boom constants) and the measurement maths.
//
// CAMERA rows (no walls, a standing / sprinting human, pitch 0, frames at 50 Hz and 144 Hz):
//   view-yaw   the rendered view yaw minus (input yaw + the constant shoulder offset measured at rest) <= 0.05 deg during a 360 deg/s turn
//              and on the first frame after it stops                                                              (live 219a1d205: ~3.6)
//   lens       steady lens error vs the rigid boom <= 0.01 m at 180 and 720 deg/s                                  (was 0.39 / 1.42)
//   body       the body's drift across the screen <= 0.5 deg at 180 deg/s                                           (was 3.4)
//   trail      the steady trail behind an 8 m/s sprint (no turn) <= 0.35 m                                          (pivot follow, unchanged)
//   lock       a click asks for pointer lock with { unadjustedMovement: true }; a forced NotSupportedError rejection, a synchronous throw and
//              an options-ignoring browser all still end in a lock (the plain request), and after a NotSupportedError the next click asks
//              plainly at once; with the "Raw mouse input" setting OFF a click asks plainly
//   regrab     hud.js regrabCursor (closing the big map) goes through the same W.lockMouse: raw, a refusal retried plainly, locked,
//              the suppressed shot re-armed, no hint; OFF asks plainly
// GLIDE rows (60 Hz, flat ground, the human starts 245 m above it with vel (0, -2, 0), REAL keys through the input pass):
//   reach-W    W held: reach >= 340 m, landing in 20-27 s                                                         (was 268 m, 26.3 s)
//   reach-dive W + sprint (the latch): reach >= the W-only reach - 5 %                                               (was 220 vs 268)
//   reach-max  Space at the jump + W: >= 500 m                                                                     (was 375)
//   afk        no input: <= 40 m of drift
//   brake      S under the canopy (after 3 s of W): forward <= 2 m/s within 1.5 s
//   bank       A held 1 s in freefall turns the heading 60-80 deg                                                   (was 0: A only slid)
//   mouse90    a 90 deg mouse turn in freefall with W held: the velocity heading is within 0.1 rad of it <= 1.2 s
//   canopy-v   the canopy's steady forward speed with W held > 8.0 m/s                                              (was 8.5 -> must stay above)
//   air brake  S held in freefall: forward 7.5-9.0 m/s at 3 s (0.4 x 22 = 8.8), never a backslide
// SETTINGS rows (ffg_royale3d.js loadSettings extracted by brace matching and run in a vm with a fake matchMedia / localStorage):
//   a new mouse player gets sensitivity 0.35 / ADS 0.28 (adsSensitivity REPLACES sensitivity while aiming: it is not a multiplier),
//   0.35 sits on the Mouse-sensitivity slider (value / 2 >= its min, on its step); a stored choice is untouched; a touch-first device
//   ((pointer: coarse) + touch points: touch look multiplies by the same setting) keeps 1.0 / 0.8
// PLANTS (each run on a patched copy; the listed rows MUST FAIL, else the gate fails):
//   old-lens-lerp  the camera filters the LENS position again (cam.position.lerp(camPos, 1 - exp(-26 dt)), look at the raw eye): view-yaw, lens, body
//   old-glide      the old glide constants (15 / 15 / 8.5 m/s, auto-open 110 m, no brake sink, no air brake, no bank turn): reach-W, reach-max, bank
//   no-raw         W.lockMouse without { unadjustedMovement: true }: lock, regrab
//   regrab-plain   regrabCursor back on its own plain request: regrab
//   node _harness/p23/node/feel_selftest.cjs --plant NAME   judges one plant alone (gate.py NODE_NEGATIVE: exit 1 = caught)
// Exit 0 pass / 1 fail / 2 could not judge (the worker crashed).
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync, execFileSync } = require("child_process");
const { pathToFileURL } = require("url");

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); const n = process.argv[i + 1]; if (n === undefined || n.startsWith("--")) args[k] = true; else { args[k] = n; i++; } }
}
const HARNESS = path.resolve(__dirname, "..", "..");
const GAME = path.resolve(args.root || path.join(HARNESS, ".."));
const VENDOR = path.resolve(args.vendor || path.join(GAME, "assets", "vendor", "three"));
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// ───────────────────────────────────────────── worker: one player.js, every measurement ─────────────────────────────────────────────
async function worker(root) {
  const { makeEnv } = await import(pathToFileURL(path.join(HARNESS, "world_env.mjs")).href);
  const E = await makeEnv({ root, vendor: VENDOR });
  const THREE = E.THREE;
  // listeners the real installHumanInput registers (window keydown / keyup, the canvas mousedown / mousemove)
  const winL = {}, docL = {}, domL = {};
  const on = (tbl) => (n, f) => { (tbl[n] = tbl[n] || []).push(f); };
  globalThis.addEventListener = on(winL); globalThis.removeEventListener = () => {};
  const lock = { calls: [], mode: "ok", events: false };
  // lock.events (the regrab cases only): the browser's document pointerlockchange / pointerlockerror events, a task later (Chrome also
  // fires pointerlockerror for a refused raw request, AFTER the promise's rejection has run)
  const fire = (n) => { if (lock.events) setTimeout(() => { for (const f of (docL[n] || []).slice()) f({}); }, 0); };
  const dom = {
    style: {}, tagName: "CANVAS", clientWidth: 1280, clientHeight: 720,
    addEventListener: on(domL), removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    requestPointerLock(opts) {
      lock.calls.push(opts === undefined ? "plain" : JSON.stringify(opts));
      const raw = !!(opts && opts.unadjustedMovement);
      if (raw && lock.mode === "reject") { const e = new Error("unadjustedMovement not supported"); e.name = "NotSupportedError"; fire("pointerlockerror"); return Promise.reject(e); }
      if (raw && lock.mode === "throw") throw new TypeError("requestPointerLock takes no arguments");
      globalThis.document.pointerLockElement = dom;
      fire("pointerlockchange");
      return lock.mode === "legacy" ? undefined : Promise.resolve();
    },
  };
  const rm = (tbl) => (n, f) => { const L = tbl[n]; if (L) { const i = L.indexOf(f); if (i >= 0) L.splice(i, 1); } };
  Object.assign(globalThis.document, { addEventListener: on(docL), removeEventListener: rm(docL), pointerLockElement: null, body: dom, documentElement: dom,
    getElementById: () => null, querySelector: () => null, exitPointerLock() { globalThis.document.pointerLockElement = null; } });
  const flat = {
    id: "flat", half: 4000, size: 8000, waterY: -1000, water: null, pois: [], lootPoints: [], colliders: [],
    heightAt: () => 0,
    queryColliders: (x, z, r, out) => { if (out) { out.length = 0; return out; } return []; },
    randomGroundPos: () => ({ x: 0, y: 0, z: 0 }),
  };
  const Pmod = await import(pathToFileURL(path.join(root, "runtime", "3d", "royale", "player.js")).href);
  const W = E.makeW(7);
  W.map = flat; W.actors = []; W.kernel.renderer = { domElement: dom }; W.mapId = "flat";
  W.settings = { keys: {}, remap: {}, sprintToggle: true, adsToggle: false, fov: 57, shake: 1, sensitivity: 0.35, adsSensitivity: 0.28 };
  W.camera = new THREE.PerspectiveCamera(57, 16 / 9, 0.1, 4000);
  W.camShake = 0; W.fovPunch = 0; W.paused = false; W.phase = "match";
  Pmod.init(W);
  const K = W.SIM;
  let nActor = 0;
  function mkActor(x, y, z) {
    const a = {
      id: "me" + (++nActor), alive: true, isBot: false, netRemote: false, isDummy: false, team: 0,
      pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), _pp: new THREE.Vector3(x, y, z), obj: new THREE.Object3D(),
      yaw: 0, pitch: 0, _pyaw: 0, _ppT: -1, _vmode: 0, rig: null, clips: {}, weapon: { id: "ar", cd: 0, reloadT: 0, burstLeft: 0 },
      input: { yaw: 0, pitch: 0, mx: 0, mz: 0, sprint: false, ads: false, crouch: false, jump: false, fire: false, reload: false, interact: false, interactDown: false, slot: -1, emote: null },
      onGround: true, gliding: false, chute: null, chuteToggled: false, swimming: false, inWater: false, downed: false, crouching: false, healing: null, emoting: null, mantleT: null,
      _portalBoost: false, _portalT: 0, _adsT: 0, _agl: 0, sprinting: false, lastDamageT: -999, _eyeY: 0, _hasEyeY: false, _swimOff: 0, _stepAcc: 0,
      _airT: 0, _airPeakY: 0, _jumped: false, _slideT: -1, _glPrevYaw: 0, _glYawRate: 0, hp: 100, shield: 0, inventory: { active: 0, slots: [] },
    };
    a.obj.position.copy(a.pos);
    W.actors = [a]; W.player = a;
    return a;
  }
  const key = (code, down) => { for (const f of winL[down ? "keydown" : "keyup"] || []) f({ code, repeat: false, preventDefault() {}, target: null }); };
  const inputPass = (dt) => { for (const f of W.kernel._updaters) f(dt); };
  const out = { camera: {}, glide: {}, lock: {} };

  // ── camera ──
  const _v = new THREE.Vector3();
  const BOOM = 4.2, SH = 0.7, UP = 0.25;
  function rigid(a, yaw) {           // the reference lens: eye - camDir * 4.2 + right * 0.7 + up 0.25 (pitch 0)
    const s = Math.sin(yaw), c = Math.cos(yaw), ey = a.pos.y + a._eyeY;
    return { x: a.pos.x + s * BOOM + c * SH, y: ey + UP, z: a.pos.z + c * BOOM - s * SH };
  }
  const viewYaw = () => { W.camera.getWorldDirection(_v); return Math.atan2(-_v.x, -_v.z); };
  const bodyAng = (a) => {           // horizontal angle of the eye point from the view centre
    W.camera.getWorldDirection(_v);
    const cp = W.camera.position, bx = a.pos.x - cp.x, bz = a.pos.z - cp.z;
    return wrap(Math.atan2(-bx, -bz) - Math.atan2(-_v.x, -_v.z));
  };
  let camN = 0;
  function camRun(hz, omegaDeg, turnS, sprintV) {
    const dt = 1 / hz;
    const a = mkActor(1000 * (++camN), 0, 0);       // a new subject 1 km away: every camera state starts fresh (focus change AND > 4 m)
    a.input.yaw = 0; a.input.pitch = 0;
    for (let i = 0; i < hz; i++) Pmod.frame(W, dt, 1);   // settle at rest (1 s)
    const off0 = wrap(viewYaw() - a.input.yaw), body0 = bodyAng(a);
    let maxView = 0, maxLensSteady = 0, maxBody = 0, viewAfterStop = null, trailSteady = 0, t = 0;
    const frames = Math.round((turnS + 0.1) * hz);
    for (let f = 0; f < frames; f++) {
      t += dt;
      const turning = t <= turnS + 1e-9;
      if (turning) a.input.yaw += omegaDeg * D2R * dt;
      if (sprintV) { a.pos.x += -Math.sin(a.input.yaw) * sprintV * dt; a.pos.z += -Math.cos(a.input.yaw) * sprintV * dt; a.obj.position.copy(a.pos); }
      W.camShake = 0;
      Pmod.frame(W, dt, 1);
      const ve = Math.abs(wrap(viewYaw() - a.input.yaw - off0)) * R2D;
      const r = rigid(a, a.input.yaw), cp = W.camera.position;
      const lens = Math.hypot(cp.x - r.x, cp.y - r.y, cp.z - r.z);
      const bd = Math.abs(wrap(bodyAng(a) - body0)) * R2D;
      if (turning) {
        maxView = Math.max(maxView, ve);
        if (t >= 0.2) maxLensSteady = Math.max(maxLensSteady, lens);
        maxBody = Math.max(maxBody, bd);
        if (sprintV && t >= 1.0) trailSteady = Math.max(trailSteady, lens);
      } else if (viewAfterStop === null) viewAfterStop = ve;
    }
    return { hz, omegaDeg, sprintV: sprintV || 0, viewYawErrDeg: +maxView.toFixed(4), viewYawErr1FrameAfterStopDeg: viewAfterStop == null ? null : +viewAfterStop.toFixed(4),
             lensErrSteadyM: +maxLensSteady.toFixed(4), bodyDriftDeg: +maxBody.toFixed(4), trailM: +trailSteady.toFixed(4), shoulderOffsetDeg: +(off0 * R2D).toFixed(3) };
  }
  out.camera.turn = [];
  for (const hz of [50, 144]) for (const w of [180, 360, 720]) out.camera.turn.push(camRun(hz, w, 0.5, 0));
  out.camera.sprint = [];
  for (const hz of [50, 144]) out.camera.sprint.push(camRun(hz, 0, 2.0, 8));

  // ── pointer lock (the real mousedown -> tryLock) ──
  const click = () => { for (const f of domL.mousedown || []) f({ button: 0, clientX: 640, clientY: 360, preventDefault() {} }); };
  const tick0 = () => new Promise((r) => setTimeout(r, 0));
  async function lockCase(mode, clicks) {
    lock.mode = mode; lock.calls = [];
    const per = [];
    for (let i = 0; i < clicks; i++) {
      globalThis.document.pointerLockElement = null;
      const n0 = lock.calls.length;
      click(); await tick0(); await tick0();
      per.push({ calls: lock.calls.slice(n0), locked: globalThis.document.pointerLockElement === dom });
    }
    return per;
  }
  mkActor(-5000, 0, 0);
  W._lmbDown = false;
  out.lock.ok = await lockCase("ok", 1);
  out.lock.reject = await lockCase("reject", 2);     // a fresh install would be needed to reset the latch: this one is per page, so "reject" runs on its own W below
  // a second W for the throw / legacy cases (the raw latch lives in installHumanInput's closure: one per W)
  function freshW(settings) {
    const W2 = E.makeW(8); W2.map = flat; W2.actors = []; W2.kernel.renderer = { domElement: dom }; W2.settings = settings || W.settings; W2.camera = W.camera; W2.phase = "match"; W2.paused = false;
    domL.mousedown = []; Pmod.init(W2); W2.player = W.player; W2.actors = [W.player];
    return W2;
  }
  async function freshInput(mode, settings) { freshW(settings); return lockCase(mode, 1); }
  out.lock.throwSync = await freshInput("throw");
  out.lock.legacy = await freshInput("legacy");
  // the "Raw mouse input" setting OFF: a click asks plainly
  out.lock.rawOff = await freshInput("ok", Object.assign({}, W.settings, { rawMouse: false }));

  // ── the big map's regrab (hud.js regrabCursor, extracted by brace matching, run in a vm against the real W.lockMouse) ──
  out.regrab = {};
  {
    const vm = require("vm");
    const hsrc = fs.readFileSync(path.join(root, "runtime", "3d", "royale", "hud.js"), "utf8");
    const i0 = hsrc.indexOf("function regrabCursor(W) {");
    if (i0 < 0) out.regrab.error = "regrabCursor not found";
    else {
      let d = 0, i = hsrc.indexOf("{", i0);
      for (; i < hsrc.length; i++) { if (hsrc[i] === "{") d++; else if (hsrc[i] === "}") { d--; if (!d) break; } }
      const fn = hsrc.slice(i0, i + 1);
      const hint = { style: { display: "none" } };
      const ctx = { R: { lookHint: hint }, touchOn: false, document: globalThis.document, setTimeout, clearTimeout };
      vm.createContext(ctx);
      vm.runInContext(fn + "\n;globalThis.__regrab = regrabCursor;", ctx);
      const regrab = ctx.__regrab;
      async function regrabCase(mode, settings) {
        const W2 = freshW(settings);
        W2._suppressNextShot = true; hint.style.display = "none";
        lock.mode = mode; lock.calls = []; lock.events = true;
        globalThis.document.pointerLockElement = null;
        regrab(W2);
        await new Promise((r) => setTimeout(r, 450));     // past the 300 ms pointerlockerror judgement
        lock.events = false;
        return { calls: lock.calls.slice(), locked: globalThis.document.pointerLockElement === dom, state: W2._mapRegrab, suppressCleared: W2._suppressNextShot === false, hint: hint.style.display };
      }
      out.regrab.ok = await regrabCase("ok");
      out.regrab.reject = await regrabCase("reject");
      out.regrab.rawOff = await regrabCase("ok", Object.assign({}, W.settings, { rawMouse: false }));
    }
  }
  // restore W's own mousedown handler set is no longer needed below

  // ── glide (W2-free: the first W's input pass and the tick) ──
  // the mousedown table was replaced: the glide uses keys only (window listeners of the LAST init, W2's, are on winL too: both input
  // passes are registered there, each reading its OWN W.player; W2.player === W.player, so the keys are read twice harmlessly? No: the
  // keydown listener of W2 writes W2.player.input (the same object) and W2's onUpdate runs in W2.kernel, which nobody steps. Only
  // W.kernel._updaters run here.)
  let gN = 0;
  function glideRun(o) {
    const dt = 1 / 60;
    for (const c of ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft", "Space"]) key(c, false);
    W.resetInputState();
    const x0 = -3600 + 700 * (++gN);                  // inside the map half (4000): clampToMap must never touch the run
    const a = mkActor(x0, 245, 0);
    a.gliding = true; a.onGround = false; a.vel.set(0, -2, 0);
    a.input.yaw = 0; a.yaw = 0;
    let t = 0, tOpen = null, landed = false, turnT = null, yawAtA = null, yawAfterA = null, fwdAfterBrake = null, sinkAfterBrake = null, canopyV = null, vAt = [];
    const held = new Set();
    const press = (c) => { if (!held.has(c)) { held.add(c); key(c, true); } };
    const release = (c) => { if (held.has(c)) { held.delete(c); key(c, false); } };
    for (let step = 0; step < 60 * 120 && !landed; step++) {
      o.drive(t, a, press, release);
      inputPass(dt);
      if (o.mouseTurnAt != null && t >= o.mouseTurnAt && !o._turned) { a.input.yaw += Math.PI / 2; o._turned = true; o._turnYaw = a.input.yaw; }
      Pmod.tick(W, dt);
      t += dt;
      if (a.chute && tOpen == null) tOpen = t;
      if (o._turned && turnT == null) {
        const hv = Math.atan2(-a.vel.x, -a.vel.z);      // heading of the horizontal velocity (forward = -sin / -cos yaw)
        if (Math.hypot(a.vel.x, a.vel.z) > 1 && Math.abs(wrap(hv - o._turnYaw)) < 0.1) turnT = t - o.mouseTurnAt;
      }
      if (o.bankFrom != null) {
        if (yawAtA == null && t >= o.bankFrom) yawAtA = a.input.yaw;
        if (yawAfterA == null && t >= o.bankFrom + 1.0) yawAfterA = a.input.yaw;
      }
      if (o.brakeAt != null && fwdAfterBrake == null && t >= o.brakeAt + 1.5) {
        fwdAfterBrake = -(a.vel.x * Math.sin(a.yaw) + a.vel.z * Math.cos(a.yaw));   // forward component
        sinkAfterBrake = a.vel.y;
      }
      if (o.canopyVAt != null && canopyV == null && t >= o.canopyVAt) canopyV = Math.hypot(a.vel.x, a.vel.z);
      if (o.fwdAt != null && o._fwd == null && t >= o.fwdAt) o._fwd = -(a.vel.x * Math.sin(a.yaw) + a.vel.z * Math.cos(a.yaw));   // signed forward speed
      if (!a.gliding) landed = true;
    }
    for (const c of [...held]) release(c);
    return { name: o.name, landed, timeS: +t.toFixed(2), reachM: +Math.hypot(a.pos.x - x0, a.pos.z).toFixed(1), canopyOpenAtS: tOpen == null ? null : +tOpen.toFixed(2),
             turn90S: turnT == null ? undefined : +turnT.toFixed(2), bankDeg: yawAtA == null || yawAfterA == null ? undefined : +(Math.abs(wrap(yawAfterA - yawAtA)) * R2D).toFixed(2),
             fwdAfterBrake: fwdAfterBrake == null ? undefined : +fwdAfterBrake.toFixed(3), sinkAfterBrake: sinkAfterBrake == null ? undefined : +sinkAfterBrake.toFixed(3),
             canopyV: canopyV == null ? undefined : +canopyV.toFixed(3), fwdAtS: o._fwd == null ? undefined : +o._fwd.toFixed(3) };
  }
  const G = out.glide;
  G.W = glideRun({ name: "W held", drive: (t, a, p) => p("KeyW") });
  G.dive = glideRun({ name: "W + sprint latch", drive: (t, a, p) => { p("KeyW"); if (t > 0.05) p("ShiftLeft"); } });
  G.max = glideRun({ name: "Space at the jump + W", drive: (t, a, p) => { if (t === 0) p("Space"); else p("KeyW"); } });
  G.afk = glideRun({ name: "no input", drive: () => {} });
  G.brake = glideRun({ name: "Space, W 3 s, then S (canopy brake)", brakeAt: 3, drive: (t, a, p, r) => { if (t === 0) p("Space"); else if (t < 3) p("KeyW"); else { r("KeyW"); p("KeyS"); } } });
  G.bank = glideRun({ name: "A held 1 s in freefall (t 1-2 s)", bankFrom: 1, drive: (t, a, p, r) => { if (t >= 1 && t < 2) p("KeyA"); else r("KeyA"); } });
  G.mouse90 = glideRun({ name: "W held, 90 deg mouse turn at t 3 s (freefall)", mouseTurnAt: 3, drive: (t, a, p) => p("KeyW") });
  G.canopyV = glideRun({ name: "Space at the jump + W, canopy speed at 6 s", canopyVAt: 6, drive: (t, a, p) => { if (t === 0) p("Space"); else p("KeyW"); } });
  G.airBrake = glideRun({ name: "S held in freefall (air brake), forward speed at 3 s", fwdAt: 3, drive: (t, a, p) => p("KeyS") });
  return out;
}

// ───────────────────────────────────────────── settings default (ffg_royale3d.js loadSettings, extracted, run in a vm) ─────────────────
function settingsRun(root) {
  const vm = require("vm");
  const src = fs.readFileSync(path.join(root, "runtime", "3d", "ffg_royale3d.js"), "utf8");
  const i0 = src.indexOf("function loadSettings() {");
  if (i0 < 0) return { error: "loadSettings not found" };
  let d = 0, i = src.indexOf("{", i0);
  for (; i < src.length; i++) { if (src[i] === "{") d++; else if (src[i] === "}") { d--; if (!d) break; } }
  const fn = src.slice(i0, i + 1);
  const hud = fs.readFileSync(path.join(root, "runtime", "3d", "royale", "hud.js"), "utf8");
  const m = hud.match(/slider\([^,]+, "Mouse sensitivity", W\.settings\.sensitivity \/ 2, [^\n]*?\{ min: ([0-9.]+) \}\)/);
  const st = hud.match(/inp\.step = ([0-9.]+)/);
  const run = (coarse, touchPts, stored) => {
    const ctx = { window: { matchMedia: (q) => ({ matches: q === "(pointer: coarse)" ? coarse : false }) }, navigator: { maxTouchPoints: touchPts },
      localStorage: { getItem: () => (stored == null ? null : JSON.stringify(stored)) }, JSON, Math, Object, isFinite };
    vm.createContext(ctx);
    vm.runInContext(fn + "\n;globalThis.__r = loadSettings();", ctx);
    return { sensitivity: ctx.__r.sensitivity, adsSensitivity: ctx.__r.adsSensitivity, rawMouse: ctx.__r.rawMouse };
  };
  // the "Raw mouse input" row: the existing optRow pattern in the CONTROLS tab, writing W.settings.rawMouse and saving
  const rawRow = /kbd\(optRow\(C2, "Raw mouse input", \[\["OFF", false\], \["ON", true\]\], W\.settings\.rawMouse !== false, \(v\) => \{ W\.settings\.rawMouse = v; save\(W\); rerender\(\); \}, "rawmouse"\)\);/.test(hud);
  return { mouseNew: run(false, 0, null), touchNew: run(true, 5, null), hybridLaptop: run(false, 10, null), storedOne: run(false, 0, { sensitivity: 1, adsSensitivity: 0.8 }),
           storedZero: run(false, 0, { sensitivity: 0 }), storedRawOff: run(false, 0, { rawMouse: false }), rawRow,
           sliderMin: m ? +m[1] : null, sliderStep: st ? +st[1] : null };
}

// ───────────────────────────────────────────── judge ─────────────────────────────────────────────
function judge(R) {
  const rows = [];
  const row = (id, ok, detail) => rows.push({ id, ok: !!ok, detail });
  const T = R.camera.turn, S = R.camera.sprint;
  const t360 = T.filter((x) => x.omegaDeg === 360);
  row("camera view-yaw (360 deg/s, 50 + 144 Hz, during + 1 frame after stop) <= 0.05 deg",
    t360.every((x) => x.viewYawErrDeg <= 0.05 && x.viewYawErr1FrameAfterStopDeg <= 0.05), t360.map((x) => [x.hz, x.viewYawErrDeg, x.viewYawErr1FrameAfterStopDeg]));
  const tl = T.filter((x) => x.omegaDeg === 180 || x.omegaDeg === 720);
  row("camera lens vs rigid boom (180 + 720 deg/s) <= 0.01 m", tl.every((x) => x.lensErrSteadyM <= 0.01), tl.map((x) => [x.hz, x.omegaDeg, x.lensErrSteadyM]));
  const t180 = T.filter((x) => x.omegaDeg === 180);
  row("camera body drift on screen (180 deg/s) <= 0.5 deg", t180.every((x) => x.bodyDriftDeg <= 0.5), t180.map((x) => [x.hz, x.bodyDriftDeg]));
  row("camera steady trail behind an 8 m/s sprint <= 0.35 m", S.every((x) => x.trailM > 0 && x.trailM <= 0.35), S.map((x) => [x.hz, x.trailM]));
  const L = R.lock;
  const okL = L.ok[0].calls.length === 1 && L.ok[0].calls[0] === '{"unadjustedMovement":true}' && L.ok[0].locked;
  const rej = L.reject[0].calls.join(",") === '{"unadjustedMovement":true},plain' && L.reject[0].locked && L.reject[1].calls.join(",") === "plain" && L.reject[1].locked;
  const thr = L.throwSync[0].calls.join(",") === '{"unadjustedMovement":true},plain' && L.throwSync[0].locked;
  const leg = L.legacy[0].locked;
  row("lock: raw request { unadjustedMovement: true }; rejection / throw / legacy all end locked (plain retry)", okL && rej && thr && leg, L);
  row("lock: Raw mouse input OFF -> a click asks plainly", !!L.rawOff && L.rawOff[0].calls.join(",") === "plain" && L.rawOff[0].locked, L.rawOff);
  const RG = R.regrab || {};
  const rgDone = (c) => c && c.locked && c.state === "locked" && c.suppressCleared && c.hint === "none";
  row("regrab: closing the big map asks { unadjustedMovement: true } (refused -> plain retry), ends locked, shot un-suppressed, no hint; OFF asks plainly",
    !RG.error && rgDone(RG.ok) && RG.ok.calls.join(",") === '{"unadjustedMovement":true}' &&
    rgDone(RG.reject) && RG.reject.calls.join(",") === '{"unadjustedMovement":true},plain' &&
    rgDone(RG.rawOff) && RG.rawOff.calls.join(",") === "plain", RG);
  const G = R.glide;
  row("glide reach-W >= 340 m, landing 20-27 s", G.W.landed && G.W.reachM >= 340 && G.W.timeS >= 20 && G.W.timeS <= 27, G.W);
  row("glide reach-dive >= reach-W - 5 %", G.dive.landed && G.dive.reachM >= G.W.reachM * 0.95, { dive: G.dive.reachM, W: G.W.reachM, need: +(G.W.reachM * 0.95).toFixed(1) });
  row("glide reach-max (Space at the jump + W) >= 500 m", G.max.landed && G.max.reachM >= 500, G.max);
  row("glide afk drift <= 40 m", G.afk.landed && G.afk.reachM <= 40, G.afk);
  row("glide S under canopy: forward <= 2 m/s within 1.5 s", G.brake.fwdAfterBrake != null && G.brake.fwdAfterBrake <= 2, G.brake);
  row("glide A held 1 s in freefall turns 60-80 deg", G.bank.bankDeg != null && G.bank.bankDeg >= 60 && G.bank.bankDeg <= 80, G.bank);
  row("glide 90 deg mouse turn settles <= 1.2 s", G.mouse90.turn90S != null && G.mouse90.turn90S <= 1.2, G.mouse90);
  row("glide canopy forward (W held) > 8.0 m/s", G.canopyV.canopyV != null && G.canopyV.canopyV > 8.0, G.canopyV);
  row("glide S in freefall = air brake: forward 7.5-9.0 m/s at 3 s (0.4 x 22), never backward",
    G.airBrake.fwdAtS != null && G.airBrake.fwdAtS >= 7.5 && G.airBrake.fwdAtS <= 9.0 && G.airBrake.canopyOpenAtS > 3, G.airBrake);
  const St = R.settings;
  if (St) {
    const onGrid = (v) => St.sliderMin != null && St.sliderStep && v / 2 >= St.sliderMin - 1e-9 && Math.abs(((v / 2 - St.sliderMin) / St.sliderStep) - Math.round((v / 2 - St.sliderMin) / St.sliderStep)) < 1e-6;
    row("settings: a new mouse player gets sensitivity 0.35 (ADS 0.28 = the old 0.8 ratio), on the slider (>= min, on its step)",
      !St.error && St.mouseNew.sensitivity === 0.35 && St.mouseNew.adsSensitivity === 0.28 && St.hybridLaptop.sensitivity === 0.35 && onGrid(0.35), St);
    row("settings: a stored choice is untouched; a touch-first device keeps 1.0 / 0.8", !St.error && St.storedOne.sensitivity === 1 && St.storedOne.adsSensitivity === 0.8 &&
      St.touchNew.sensitivity === 1 && St.touchNew.adsSensitivity === 0.8, St);
    row("settings: Raw mouse input defaults ON, a stored OFF stays OFF, the CONTROLS row writes and saves it",
      !St.error && St.mouseNew.rawMouse === true && St.touchNew.rawMouse === true && St.storedRawOff.rawMouse === false && St.rawRow, St);
  }
  return rows;
}

// ───────────────────────────────────────────── plants (a patched COPY of runtime/) ─────────────────────────────────────────────
const PLANTS = {
  "old-lens-lerp": {
    must: ["camera view-yaw", "camera lens", "camera body"],
    edits: [
      ["  cam.position.copy(camPos).sub(camTarget).add(_camPiv);", "  if (camSnapped || firstPerson) cam.position.copy(camPos); else cam.position.lerp(camPos, Math.min(1, camK));"],
      ["  cam.lookAt(_camPiv.x + camDir.x * 8 + _camWallOff.x, _camPiv.y + camDir.y * 8 + _camWallOff.y, _camPiv.z + camDir.z * 8 + _camWallOff.z);",
       "  cam.lookAt(camTarget.x + camDir.x * 8 + _camWallOff.x, camTarget.y + camDir.y * 8 + _camWallOff.y, camTarget.z + camDir.z * 8 + _camWallOff.z);"],
    ],
  },
  "old-glide": {
    must: ["glide reach-W", "glide reach-max", "glide A held"],
    edits: [
      ["const GLIDE_FF_V = 22;", "const GLIDE_FF_V = 15;"],
      ["const GLIDE_DIVE_V = 28;", "const GLIDE_DIVE_V = 15;"],
      ["const GLIDE_CANOPY_V = 12;", "const GLIDE_CANOPY_V = 8.5;"],
      ["const GLIDE_BRAKE_FALL = -7;", "const GLIDE_BRAKE_FALL = -5.5;"],
      ["const GLIDE_FF_BRAKE = 0.4;", "const GLIDE_FF_BRAKE = 0;"],
      ["const GLIDE_AUTO_OPEN = 80;", "const GLIDE_AUTO_OPEN = 110;"],
      ["const GLIDE_BANK_RATE = 70 * Math.PI / 180;", "const GLIDE_BANK_RATE = 0;"],
    ],
  },
  // the shared lock helper without the raw request (every lock plain): the click row AND the map regrab must fail
  "no-raw": {
    must: ["lock: raw request", "regrab"],
    edits: [["try { p = dom.requestPointerLock({ unadjustedMovement: true }); }", "try { p = dom.requestPointerLock(); }"]],
  },
  // the big map's regrab back on its own plain request (the r7 review finding): the regrab row must fail
  "regrab-plain": {
    must: ["regrab"],
    file: "hud.js",
    edits: [["  if (W.lockMouse) W.lockMouse(onErr);\n", "  if (false) W.lockMouse(onErr);\n"]],
  },
};
// one planted copy: apply the edits (each anchor exactly once) and judge it. Returns { rows } or { error }
function runPlant(name) {
  const P = PLANTS[name];
  const dir = copyRuntime(name);
  try {
    const f = path.join(dir, "runtime", "3d", "royale", P.file || "player.js");
    let s = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
    for (const [a, b] of P.edits) {
      if (s.split(a).length !== 2) return { error: "the anchor is not in " + (P.file || "player.js") + " exactly once: " + a };
      s = s.replace(a, b);
    }
    fs.writeFileSync(f, s);
    const res = runWorker(dir);
    if (res.error) return { error: res.error, cnj: true };
    return { res, rows: judge(res) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
function copyRuntime(tag) {
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), "lc_feel_" + tag + "_"));
  fs.cpSync(path.join(GAME, "runtime"), path.join(dst, "runtime"), { recursive: true });
  return dst;
}
function runWorker(root) {
  const r = spawnSync(process.execPath, [__filename, "--worker", "--root", root, "--vendor", VENDOR], { encoding: "utf8", maxBuffer: 64 << 20, timeout: 300000 });
  const line = (r.stdout || "").split(/\r?\n/).find((l) => l.startsWith("@@FEEL "));
  if (r.status !== 0 || !line) return { error: "worker exit " + r.status + ": " + String(r.stderr || "").slice(-2000) };
  return JSON.parse(line.slice(6));
}

(async () => {
  if (args.worker) {
    try { const res = await worker(GAME); process.stdout.write("@@FEEL " + JSON.stringify(res) + "\n"); process.exit(0); }
    catch (e) { console.error(e && e.stack || e); process.exit(3); }
  }
  let failed = 0, cnj = 0;
  const report = { root: GAME, runs: {} };
  const show = (label, rows) => { for (const r of rows) console.log("  " + (r.ok ? "PASS" : "FAIL") + "  [" + label + "] " + r.id + "  " + JSON.stringify(r.detail)); };
  // --plant NAME (gate.py NODE_NEGATIVE): judge ONLY that planted copy, as if it were the tree: exit 1 when a row it names fails (the
  // plant is caught - the pass for a negative control), 0 when every named row still passes, 2 when it could not be judged
  if (args.plant) {
    const P = PLANTS[args.plant];
    if (!P) { console.error("unknown plant " + args.plant + " (known: " + Object.keys(PLANTS).join(", ") + ")"); process.exit(2); }
    const pr = runPlant(args.plant);
    if (pr.error) { console.error("could not judge plant " + args.plant + ": " + pr.error); process.exit(2); }
    show("plant " + args.plant, pr.rows);
    const named = pr.rows.filter((r) => P.must.some((m) => r.id.startsWith(m)));
    const caught = P.must.every((m) => { const hit = pr.rows.filter((r) => r.id.startsWith(m)); return hit.length > 0 && hit.every((r) => !r.ok); });
    console.log((caught ? "FAIL" : "PASS") + ": plant " + args.plant + " - " + named.filter((r) => !r.ok).length + "/" + named.length + " named rows fail" + (caught ? " (caught)" : " (NOT caught)"));
    process.exit(caught ? 1 : 0);
  }
  // the working copy
  const live = runWorker(GAME);
  if (live.error) { console.error("could not judge: " + live.error); process.exit(2); }
  live.settings = settingsRun(GAME);
  const rows = judge(live);
  report.runs.live = { result: live, rows };
  show("tree", rows);
  failed += rows.filter((r) => !r.ok).length;
  console.log("  info  [tree] S held in freefall (air brake): " + JSON.stringify(live.glide.airBrake) + "; W+sprint: " + JSON.stringify(live.glide.dive) +
              "; canopy brake sink " + live.glide.brake.sinkAfterBrake + " m/s; shoulder offset " + live.camera.turn[0].shoulderOffsetDeg + " deg");
  // the plants: every row they name must FAIL
  for (const [name, P] of Object.entries(PLANTS)) {
    const pr = runPlant(name);
    if (pr.error) { console.error("  " + (pr.cnj ? "CNJ " : "FAIL") + "  [plant " + name + "] " + pr.error); if (pr.cnj) cnj++; else failed++; continue; }
    report.runs["plant:" + name] = { result: pr.res, rows: pr.rows };
    for (const m of P.must) {
      const hit = pr.rows.filter((r) => r.id.startsWith(m));
      const caught = hit.length > 0 && hit.every((r) => !r.ok);
      console.log("  " + (caught ? "PASS" : "FAIL") + "  [plant " + name + "] '" + m + "' must FAIL: " + (hit.length ? hit.map((r) => (r.ok ? "passed " : "failed ") + JSON.stringify(r.detail)).join(" | ") : "row missing"));
      if (!caught) failed++;
    }
  }
  // information: a revision's player.js (the "before" numbers)
  if (args.before) {
    const dir = copyRuntime("before");
    try {
      const rel = "games/last-circle/runtime/3d/royale/player.js";
      const src = execFileSync("git", ["-C", GAME, "show", args.before + ":" + rel], { encoding: "utf8", maxBuffer: 64 << 20 });
      fs.writeFileSync(path.join(dir, "runtime", "3d", "royale", "player.js"), src);
      const res = runWorker(dir);
      if (res.error) console.log("  info  [before " + args.before + "] could not run: " + res.error.slice(0, 400));
      else { const br = judge(res); report.runs["before:" + args.before] = { result: res, rows: br }; for (const r of br) console.log("  info  [before " + args.before + "] " + (r.ok ? "would pass" : "would fail") + "  " + r.id + "  " + JSON.stringify(r.detail)); }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  if (args.json) fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 1));
  const total = rows.length;
  console.log((failed ? "FAIL" : cnj ? "COULD NOT JUDGE" : "PASS") + ": " + (total - rows.filter((r) => !r.ok).length) + "/" + total + " rows on the tree, plants " +
              (failed - rows.filter((r) => !r.ok).length ? "NOT all caught" : "all caught") + (cnj ? ", " + cnj + " plant run(s) could not judge" : ""));
  process.exit(failed ? 1 : cnj ? 2 : 0);
})();
