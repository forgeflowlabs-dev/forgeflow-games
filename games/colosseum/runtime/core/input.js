// Colosseum — input.
//
// Produces the SAME command struct the AI's Brain produces, so the combat sim
// cannot tell a human from a bot. That is not tidiness for its own sake: it is
// what lets a networked client send the identical payload, and what lets a
// replay or a demo drive the player slot with recorded commands.
//
// DIRECTIONAL ATTACKS: the brief calls for directional attack and block, so the
// direction has to come from somewhere the player controls WITHOUT a menu. The
// convention used here is the one fighting games settled on — direction is read
// from the movement stick/keys at the moment of the input:
//     forward + attack  -> thrust
//     left / right      -> the matching side cut
//     neutral or back   -> high cut
// It is discoverable in one bout and needs no extra buttons.

import { clamp } from "./util.js";
import { DIR } from "../data/weapons.js";

const DEFAULT_BINDS = {
  forward: ["KeyW", "ArrowUp"],
  back: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  // MOUSE SCHEME: LEFT CLICK is the attack and it fires on mouse-DOWN, the
  // same frame a J press would (2026-11-30, audit fix 5). It used to wait for
  // the release so it could tell a tap from a 300 ms "charge"; that added the
  // whole click (117-171 ms measured) to every swing, and the sim never treated
  // the charge as anything but a high cut. `MouseCharge` stays in this table
  // so saved binds keep their shape; the mouse no longer emits it, and K is
  // still the heavy key. The real hold-to-heavy arrives with W05/W06.
  // RIGHT CLICK is the guard (Shift stays as the keyboard fallback).
  block: ["ShiftLeft", "ShiftRight", "Mouse2"],
  dodge: ["Space"],
  attack: ["Mouse0", "KeyJ"],
  heavy: ["MouseCharge", "KeyK"],
  // Soft-lock target cycling (W03). Only does anything with 2+ hostiles.
  // Mouse1 is the wheel click.
  target: ["KeyR", "Mouse1"],
  // `armoury` and `pause` are declared so the rebinding store knows the key
  // names, but boot.js handles Tab and Escape as raw key events because they
  // must work while the sim is paused and emitting no commands.
  armoury: ["Tab"],
  pause: ["Escape"],
  // The retiarius's cast — only does anything with a trident kit equipped.
  net: ["KeyQ"],
  // KICK / SHIELD BASH (W05, COMBAT_DIRECTION 3.2): opens a raised guard.
  // A new action, so an old `colosseum_binds` save merges over it and keeps
  // loading; no existing key moved.
  kick: ["KeyE"],
};
// Removed: `swap` (KeyQ) and `interact` (KeyE) — E is now the kick (W05). Both were declared here and
// read by nothing — command() never emitted them and no consumer looked. A
// loadout has one weapon and the arena has nothing to interact with, so there
// was no verb behind either key; they only ever appeared in the store page.

export class Input {
  constructor({ binds = null, storage = null } = {}) {
    this.binds = { ...DEFAULT_BINDS, ...(binds || {}) };
    this.loadBinds(storage);

    this.down = new Set();
    this.pressed = new Set();     // edge-triggered, cleared each consume()
    this.mouse = { x: 0, y: 0, dx: 0, dy: 0 };
    this.pointerLocked = false;
    this.gamepadIndex = null;
    this.enabled = true;

    // Camera-relative movement needs the camera's yaw; the owner writes it.
    this.cameraYaw = 0;
    // Strafe handedness, persisted through Settings. false = the fixed default.
    this.invertStrafe = false;
    try {
      const v = localStorage.getItem("colosseum_invert_strafe");
      if (v !== null) this.invertStrafe = JSON.parse(v);
    } catch (e) { /* first run */ }

    this._onKeyDown = (e) => {
      if (!this.enabled) return;
      if (e.code === "Tab") e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
    };
    this._onKeyUp = (e) => { this.down.delete(e.code); };
    // Losing focus clears EVERYTHING, edges included: a key or click that was
    // pressed as the window lost focus is not an intent for the fight.
    this._onBlur = () => { this.clear(); this.down.clear(); };   // never leave a key stuck

    // ------------------------------------------------------------------
    // CAMERA LOOK (W03). Mouse movement is read ONLY under pointer lock (an
    // unlocked cursor is for menus), accumulated here and drained once per
    // rendered frame by takeLook(). Settings use new keys; nothing is renamed.
    // ------------------------------------------------------------------
    this._look = { dx: 0, dy: 0 };
    this.lastLookAt = 0;          // performance.now() of the last real look input
    this.camSens = 1.0;           // 0.3 - 3.0; 0.0022 rad per count at 1.0
    this.camInvertY = false;
    this.camAssistSaved = null;   // null = never chosen: strong on touch, normal otherwise
    try {
      const s = localStorage.getItem("colosseum_cam_sens");
      if (s !== null) this.camSens = clamp(+JSON.parse(s) || 1, 0.3, 3.0);
      const iv = localStorage.getItem("colosseum_cam_invert_y");
      if (iv !== null) this.camInvertY = !!JSON.parse(iv);
      const a = localStorage.getItem("colosseum_cam_assist");
      if (a !== null && ["off", "normal", "strong"].includes(JSON.parse(a))) this.camAssistSaved = JSON.parse(a);
    } catch (e) { /* first run / private mode */ }
    this.touchSeen = false;

    // POINTER LOCK state. attachPointerLock() binds it to the game canvas.
    this.canvas = null;
    this.lockFails = 0;           // consecutive refusals
    this.lockBlocked = false;     // refused twice: carry on without capture
    this._swallow = new Set();    // buttons whose press was the lock request

    this._onMouseDown = (e) => {
      if (!this.enabled) return;
      // The wheel click is the target-switch button; never let it start the
      // browser's auto-scroll.
      if (e.button === 1) e.preventDefault();
      // NO CLICK-THROUGH. With the cursor free, only a press ON THE GAME
      // CANVAS is a game input. A click on Resume, a menu button or the
      // shell's overlay used to land in `pressed` as Mouse0 and swing the
      // moment the sim resumed (audit T3: idle -> wind-up, stamina 99 -> 89).
      if (!this._isGameClick(e)) return;
      // The first click on the canvas in a bout asks for the mouse. That
      // click is the REQUEST, not an attack.
      if (this._wantsLock(e)) {
        this.requestLock();
        this._swallow.add(e.button);
        return;
      }
      // Capture was refused twice: clicks attack as normal, and every so
      // often a click also asks again (the hint says "click the game").
      if (this.lockBlocked && this._lockWanted() && performance.now() - (this._lastRetry || 0) > 1500) {
        this._lastRetry = performance.now();
        this.requestLock();
      }
      const c = `Mouse${e.button}`;
      // EDGE ON PRESS for every button, LMB included (fix 5). The hold time
      // is still tracked (attackHeldMs) for the later hold-to-heavy item.
      if (e.button === 0) this._m0DownAt = performance.now();
      if (!this.down.has(c)) this.pressed.add(c);
      this.down.add(c);
    };
    this._onMouseUp = (e) => {
      this.down.delete(`Mouse${e.button}`);
      this._swallow.delete(e.button);
      if (e.button === 0) this._m0DownAt = 0;
    };

    // ------------------------------------------------------------------
    // TOUCH: the game was flatly unplayable on phones — zero touch input
    // existed. Industry-standard mobile melee mapping:
    //   left half   = virtual stick (move)
    //   right half  = tap: attack · hold >=220 ms: block · flick: dodge
    // The stick is analog into moveX/moveZ; verbs feed the same edge/held
    // sets the keyboard uses, so the sim sees one command shape.
    // ------------------------------------------------------------------
    this._touch = { stick: null, sx: 0, sy: 0, mx: 0, mz: 0,
                    act: null, ax: 0, ay: 0, at: 0, holding: false,
                    attack: false, dodge: false };
    this._onTouchStart = (e) => {
      if (!this.enabled) return;
      this.touchSeen = true;
      // A tap on a menu button (Resume, a bout card) is not a right-half
      // attack tap; leave it to the button. Same rule as the mouse.
      if (e.target && e.target.closest && e.target.closest("button, input, select, textarea, a, #menu")) return;
      for (const t of e.changedTouches) {
        const half = t.clientX < window.innerWidth / 2;
        const T = this._touch;
        if (half && T.stick === null) {
          T.stick = t.identifier; T.sx = t.clientX; T.sy = t.clientY;
          this._stickUI(true, t.clientX, t.clientY);
        } else if (!half && T.act === null) {
          T.act = t.identifier; T.ax = t.clientX; T.ay = t.clientY;
          T.at = performance.now(); T.holding = false;
        }
      }
      if (e.cancelable) e.preventDefault();
    };
    this._onTouchMove = (e) => {
      const T = this._touch;
      for (const t of e.changedTouches) {
        if (t.identifier === T.stick) {
          const dx = (t.clientX - T.sx) / 52, dy = (t.clientY - T.sy) / 52;
          const m = Math.hypot(dx, dy) || 1;
          const k = Math.min(1, m);
          T.mx = (dx / m) * k; T.mz = -(dy / m) * k;
          this._stickUI(true, T.sx, T.sy, t.clientX, t.clientY);
        }
      }
      if (e.cancelable) e.preventDefault();
    };
    this._onTouchEnd = (e) => {
      const T = this._touch;
      for (const t of e.changedTouches) {
        if (t.identifier === T.stick) {
          T.stick = null; T.mx = 0; T.mz = 0; this._stickUI(false);
        } else if (t.identifier === T.act) {
          const dt = performance.now() - T.at;
          const dist = Math.hypot(t.clientX - T.ax, t.clientY - T.ay);
          if (dist > 60) T.dodge = true;            // flick
          else if (dt < 220 && !T.holding) T.attack = true;  // tap
          T.act = null; T.holding = false;
        }
      }
    };
    this._onMouseMove = (e) => {
      this.mouse.dx += e.movementX || 0;
      this.mouse.dy += e.movementY || 0;
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      // Look counts only while the pointer is captured. The first 60 ms after
      // capture are skipped: Chrome on Windows can report one large bogus
      // movement as the lock engages, which would whip the camera.
      if (this.pointerLocked && this.enabled && performance.now() - (this._lockedAt || 0) > 60) {
        const mx = e.movementX || 0, my = e.movementY || 0;
        if (mx || my) {
          this._look.dx += mx; this._look.dy += my;
          this.lastLookAt = performance.now();
        }
      }
    };

    // RMB is the guard now — the browser context menu would eat every block.
    this._onCtx = (e) => { if (this.enabled) e.preventDefault(); };

    window.addEventListener("keydown", this._onKeyDown);
    window.addEventListener("keyup", this._onKeyUp);
    window.addEventListener("blur", this._onBlur);
    window.addEventListener("mousedown", this._onMouseDown);
    window.addEventListener("mouseup", this._onMouseUp);
    window.addEventListener("contextmenu", this._onCtx);
    window.addEventListener("mousemove", this._onMouseMove);
    window.addEventListener("touchstart", this._onTouchStart, { passive: false });
    window.addEventListener("touchmove", this._onTouchMove, { passive: false });
    window.addEventListener("touchend", this._onTouchEnd);
    window.addEventListener("touchcancel", this._onTouchEnd);
    window.addEventListener("gamepadconnected", (e) => { this.gamepadIndex = e.gamepad.index; });
    window.addEventListener("gamepaddisconnected", () => { this.gamepadIndex = null; });
  }

  // -- binding ------------------------------------------------------------

  loadBinds(storage) {
    try {
      const s = storage || (typeof localStorage !== "undefined" ? localStorage : null);
      const raw = s && s.getItem("colosseum_binds");
      if (raw) this.binds = { ...this.binds, ...JSON.parse(raw) };
    } catch (e) { /* defaults are fine */ }
  }

  saveBinds(storage) {
    try {
      const s = storage || (typeof localStorage !== "undefined" ? localStorage : null);
      if (s) s.setItem("colosseum_binds", JSON.stringify(this.binds));
      return true;
    } catch (e) { return false; }
  }

  rebind(action, code) {
    if (!this.binds[action]) return false;
    this.binds[action] = [code];
    this.saveBinds();
    return true;
  }

  isDown(action) {
    const codes = this.binds[action] || [];
    for (const c of codes) if (this.down.has(c)) return true;
    return false;
  }

  wasPressed(action) {
    const codes = this.binds[action] || [];
    for (const c of codes) if (this.pressed.has(c)) return true;
    return false;
  }

  /** How long LMB has been held, ms (0 when up). For the later hold-to-heavy. */
  attackHeldMs() { return this._m0DownAt ? performance.now() - this._m0DownAt : 0; }

  // -- input hygiene --------------------------------------------------------

  /**
   * Forget every pending intent: pressed edges, mouse buttons, touch
   * one-shots, look deltas, and gamepad buttons already held (so a held
   * button is not read as a fresh press afterwards). Called on pause,
   * resume, every menu change, lock loss and focus loss — the click that
   * closes a menu must never reach the fighter (fix 5). Held KEYS stay held:
   * W still walks after Resume if it is still down.
   */
  clear() {
    this.pressed.clear();
    for (const c of [...this.down]) if (c.startsWith("Mouse")) this.down.delete(c);
    this._m0DownAt = 0;
    this._look.dx = 0; this._look.dy = 0;
    this.mouse.dx = 0; this.mouse.dy = 0;
    const T = this._touch;
    if (T) { T.attack = false; T.dodge = false; T.act = null; T.holding = false; }
    this._padPrev = {};
    const pad = this._pad();
    if (pad) pad.buttons.forEach((b, i) => { if (b && b.pressed) this._padPrev[i] = true; });
  }

  // -- pointer lock ---------------------------------------------------------

  /**
   * Bind pointer lock to the game canvas.
   * @param {HTMLElement} canvas
   * @param {object} hooks
   *   wanted():   true while a bout is live and nothing covers it
   *   onChange(locked, { self }): lock gained/lost; self = we released it
   *   onBlocked(): refused twice — the owner shows a hint and leans on assist
   */
  attachPointerLock(canvas, hooks = {}) {
    this.canvas = canvas;
    this._lockHooks = hooks;
    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === canvas;
      const was = this.pointerLocked;
      this.pointerLocked = locked;
      this._look.dx = 0; this._look.dy = 0;
      if (locked) {
        this._lockedAt = performance.now();
        this.lockFails = 0;
        this.lockBlocked = false;
      }
      const self = !!this._selfUnlock;
      if (!locked) this._selfUnlock = false;
      if (locked !== was && this._lockHooks.onChange) this._lockHooks.onChange(locked, { self });
    });
    document.addEventListener("pointerlockerror", () => this._lockFailed());
  }

  _lockWanted() { return !!(this._lockHooks && this._lockHooks.wanted && this._lockHooks.wanted()); }

  _isGameClick(e) {
    if (this.pointerLocked || !this.canvas) return true;   // no canvas bound: old behaviour
    return e.target === this.canvas;
  }

  _wantsLock(e) {
    if (this.pointerLocked || this.lockBlocked || !this.canvas) return false;
    // A tap's compatibility mouse event is not a mouse: touch has no lock.
    if (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) return false;
    return this._lockWanted();
  }

  /** Ask for the mouse. Must run inside a user gesture (a click handler). */
  requestLock() {
    const c = this.canvas;
    if (!c || !c.requestPointerLock || this.pointerLocked) return false;
    const req = this._lockReq = { failed: false };
    try {
      const r = c.requestPointerLock();
      if (r && typeof r.then === "function") r.then(null, () => this._lockFailed(req));
    } catch (err) { this._lockFailed(req); }
    return true;
  }

  /** Give the mouse back (menus need a cursor). */
  releaseLock() {
    if (typeof document !== "undefined" && document.pointerLockElement) {
      this._selfUnlock = true;
      try { document.exitPointerLock(); } catch (e) { /* already gone */ }
    }
  }

  _lockFailed(req = this._lockReq) {
    // Chrome reports one refusal twice (the promise AND pointerlockerror).
    if (req) { if (req.failed) return; req.failed = true; }
    this.lockFails++;
    if (this.lockFails >= 2 && !this.lockBlocked) {
      this.lockBlocked = true;
      if (this._lockHooks && this._lockHooks.onBlocked) this._lockHooks.onBlocked();
    }
  }

  // -- camera settings + look ----------------------------------------------

  /** The assist level in force: the saved choice, else strong on touch. */
  get camAssist() {
    if (this.camAssistSaved) {
      // Capture refused: the mouse cannot look, so assist does the looking
      // unless the player explicitly turned it off.
      if (this.lockBlocked && this.camAssistSaved === "normal") return "strong";
      return this.camAssistSaved;
    }
    const touch = this.touchSeen ||
      (typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches) ||
      (typeof document !== "undefined" && document.documentElement.classList.contains("ffg-touch"));
    return touch || this.lockBlocked ? "strong" : "normal";
  }

  setCamSens(v) {
    this.camSens = clamp(+v || 1, 0.3, 3.0);
    try { localStorage.setItem("colosseum_cam_sens", JSON.stringify(+this.camSens.toFixed(2))); } catch (e) {}
  }
  setCamInvertY(on) {
    this.camInvertY = !!on;
    try { localStorage.setItem("colosseum_cam_invert_y", JSON.stringify(this.camInvertY)); } catch (e) {}
  }
  setCamAssist(level) {
    if (!["off", "normal", "strong"].includes(level)) return;
    this.camAssistSaved = level;
    try { localStorage.setItem("colosseum_cam_assist", JSON.stringify(level)); } catch (e) {}
  }

  /**
   * Drain this frame's look input as camera angles (radians): mouse counts
   * under pointer lock plus the gamepad's right stick. yaw follows the
   * CombatCamera convention (yaw = where the rig sits, so mouse-right
   * DECREASES it); pitch + = look down.
   */
  takeLook(dt = 0) {
    const k = 0.0022 * this.camSens;
    const inv = this.camInvertY ? -1 : 1;
    let yaw = -this._look.dx * k;
    let pitch = this._look.dy * k * inv;
    this._look.dx = 0; this._look.dy = 0;
    const pad = this._pad();
    if (pad && pad.axes.length >= 4 && dt > 0) {
      let x = pad.axes[2], y = pad.axes[3];
      const m = Math.hypot(x, y);
      if (m > 0.18) {
        const s = (m - 0.18) / 0.82 / m;
        x *= s; y *= s;
        yaw -= x * 3.0 * this.camSens * dt;
        pitch += y * 1.8 * this.camSens * dt * inv;
        this.lastLookAt = performance.now();
      }
    }
    return { yaw, pitch };
  }

  /** Seconds since the player last moved the camera by hand. */
  lookIdle() { return this.lastLookAt ? (performance.now() - this.lastLookAt) / 1000 : 1e9; }

  // -- gamepad --------------------------------------------------------------

  _pad() {
    if (this.gamepadIndex === null || !navigator.getGamepads) return null;
    return navigator.getGamepads()[this.gamepadIndex] || null;
  }

  /** Deadzoned left stick, or null when no pad. */
  _stick(pad) {
    if (!pad || pad.axes.length < 2) return null;
    const x = pad.axes[0], y = pad.axes[1];
    const m = Math.hypot(x, y);
    if (m < 0.22) return { x: 0, y: 0 };
    // Rescale past the deadzone so slow walking is still available.
    const s = (m - 0.22) / 0.78 / m;
    return { x: x * s, y: y * s };
  }

  // -- the command ----------------------------------------------------------

  /**
   * Build one tick's command for the combat sim.
   * @param {object} ctx { cameraYaw, targetAngle }
   * @returns {object} the same shape Brain.update() returns
   */
  /** Faint stick indicator so a thumb knows where its anchor is. */
  _stickUI(show, x = 0, y = 0, tx = null, ty = null) {
    if (!this._stickEl) {
      const mk = (size, alpha) => {
        const d = document.createElement("div");
        d.style.cssText = `position:fixed;width:${size}px;height:${size}px;border-radius:50%;` +
          `border:2px solid rgba(232,220,192,${alpha});pointer-events:none;z-index:60;display:none;` +
          `transform:translate(-50%,-50%)`;
        document.body.appendChild(d);
        return d;
      };
      this._stickEl = mk(104, 0.35);
      this._nubEl = mk(44, 0.6);
    }
    this._stickEl.style.display = show ? "block" : "none";
    this._nubEl.style.display = show ? "block" : "none";
    if (show) {
      this._stickEl.style.left = `${x}px`; this._stickEl.style.top = `${y}px`;
      this._nubEl.style.left = `${tx ?? x}px`; this._nubEl.style.top = `${ty ?? y}px`;
    }
  }

  command({ cameraYaw = this.cameraYaw, targetAngle = null } = {}) {
    if (!this.enabled) return {};
    const pad = this._pad();

    // --- movement, in camera space ---------------------------------------
    let mx = 0, mz = 0;
    if (this.isDown("right")) mx += 1;
    if (this.isDown("left")) mx -= 1;
    if (this.isDown("forward")) mz += 1;
    if (this.isDown("back")) mz -= 1;
    const st = this._stick(pad);
    if (st && (st.x || st.y)) { mx += st.x; mz -= st.y; }
    // virtual stick (touch)
    const T = this._touch;
    if (T && T.stick !== null) { mx += T.mx; mz += T.mz; }
    // a right-side hold >=220 ms is a held guard
    if (T && T.act !== null && !T.holding && performance.now() - T.at >= 220) T.holding = true;

    // STRAFE WAS MIRRORED: A walked right and D walked left.
    //
    // Same class of bug as the forward/back inversion — the lateral basis
    // vector derived from cameraYaw comes out as the player's LEFT under this
    // atan2(x, z) convention, not their right. Reported from play, which beats
    // deriving it from the trigonometry a second time and getting the same
    // sign wrong.
    //
    // `invertStrafe` exposes it in Settings anyway, because handedness
    // preference is real and some players will want it the other way round
    // regardless of which one is "correct".
    mx = this.invertStrafe ? mx : -mx;

    // Rotate the input into world space so "forward" means "away from camera".
    const cos = Math.cos(cameraYaw), sin = Math.sin(cameraYaw);
    const wx = mx * cos + mz * sin;
    const wz = -mx * sin + mz * cos;
    const mag = Math.hypot(wx, wz);
    const moveX = mag > 1 ? wx / mag : wx;
    const moveZ = mag > 1 ? wz / mag : wz;

    // --- buttons -----------------------------------------------------------
    // GAMEPAD EDGES. buttons[i].pressed is HELD state — using it raw meant a
    // held B chain-dodged the whole stamina bar in one press and a held X
    // machine-gunned attack intents. One-shot verbs fire on the rising edge;
    // block stays held because a guard IS a held stance.
    this._padPrev = this._padPrev || {};
    const padHeld = (i) => !!(pad && pad.buttons[i] && pad.buttons[i].pressed);
    const padEdge = (i) => {
      const now = padHeld(i);
      const was = !!this._padPrev[i];
      this._padPrev[i] = now;
      return now && !was;
    };
    const attack = this.wasPressed("attack") || padEdge(2) || !!(T && T.attack);
    const heavy = this.wasPressed("heavy") || padEdge(3);        // Y / triangle
    const block = this.isDown("block") || padHeld(6) || (pad && pad.buttons[6] && pad.buttons[6].value > 0.4) ||
                  !!(T && T.holding);
    const dodge = this.wasPressed("dodge") || padEdge(1) || !!(T && T.dodge);
    const net = this.wasPressed("net");
    // W05: E / gamepad RB kicks; the attack button still DOWN is what turns a
    // light into the heavy after 160 ms (the sim times it: see combat.js
    // HOLD TO HEAVY). Touch keeps its own layer until the controls lane.
    const kick = this.wasPressed("kick") || padEdge(5);
    const attackHeld = this.isDown("attack") || padHeld(2);
    // R / wheel click / R3: cycle the soft-lock target (boot.js owns the lock).
    const switchTarget = this.wasPressed("target") || padEdge(11);
    if (T) { T.attack = false; T.dodge = false; }   // one-shot touch verbs

    // --- attack direction from movement intent -----------------------------
    let attackDir = DIR.HIGH;
    if (attack || heavy) {
      // Compare movement to facing: pushing toward the enemy is a thrust,
      // pushing sideways is the matching cut.
      if (mag > 0.35) {
        const moveAngle = Math.atan2(moveX, moveZ);
        const ref = targetAngle !== null ? targetAngle : moveAngle;
        let rel = moveAngle - ref;
        rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        if (Math.abs(rel) < Math.PI / 4) attackDir = DIR.THRUST;
        else if (rel > 0) attackDir = DIR.RIGHT;
        else attackDir = DIR.LEFT;
      }
      // A heavy input always swings high — the big committed overhead.
      if (heavy) attackDir = DIR.HIGH;
    }

    // Blocking uses the same read, so you guard the side you lean toward.
    let blockDir = DIR.HIGH;
    if (block && mag > 0.35) {
      const moveAngle = Math.atan2(moveX, moveZ);
      const ref = targetAngle !== null ? targetAngle : moveAngle;
      let rel = moveAngle - ref;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      if (Math.abs(rel) > (3 * Math.PI) / 4) blockDir = DIR.HIGH;
      else if (rel > Math.PI / 4) blockDir = DIR.RIGHT;
      else if (rel < -Math.PI / 4) blockDir = DIR.LEFT;
      else blockDir = DIR.THRUST;
    }

    return {
      moveX, moveZ,
      face: targetAngle,          // the sim turns toward this
      attack: attack || heavy,
      attackDir, block, blockDir, dodge,
      heavy, net, kick, attackHeld,
      switchTarget,               // read by boot.js, ignored by the sim
    };
  }

  /** Clear edge-triggered state. Call once per frame AFTER command(). */
  /** Persisted so the choice survives a reload. */
  setInvertStrafe(on) {
    this.invertStrafe = !!on;
    try { localStorage.setItem("colosseum_invert_strafe", JSON.stringify(this.invertStrafe)); } catch (e) {}
  }

  consume() {
    this.pressed.clear();
    this.mouse.dx = 0;
    this.mouse.dy = 0;
  }

  dispose() {
    window.removeEventListener("keydown", this._onKeyDown);
    window.removeEventListener("keyup", this._onKeyUp);
    window.removeEventListener("blur", this._onBlur);
    window.removeEventListener("mousedown", this._onMouseDown);
    window.removeEventListener("mouseup", this._onMouseUp);
    window.removeEventListener("contextmenu", this._onCtx);
    window.removeEventListener("mousemove", this._onMouseMove);
  }
}
