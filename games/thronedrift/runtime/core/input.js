// Thronedrift — unified keyboard / mouse / touch input.
// Physical key codes are used so WASD positions also serve ZQSD (AZERTY) users.
// HUD pipes virtual joystick + touch ability buttons into this same object.

import { save } from "./util.js";

// action -> physical key codes. Index 0 is the REBINDABLE primary; the rest are fixed alternates
// (arrows for movement, Digit/UIO for abilities, ...). Saved under "set_binds" (new key).
export const BIND_DEFAULTS = {
  up: ["KeyW", "ArrowUp"], down: ["KeyS", "ArrowDown"], left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"],
  basic: ["KeyJ"], a1: ["Digit1", "KeyU"], a2: ["Digit2", "KeyI"], a3: ["Digit3", "KeyO"],
  swap: ["Tab", "KeyF"], dash: ["ShiftLeft", "ShiftRight"], jump: ["Space"], pause: ["Escape", "KeyP"],
};
export const BIND_LABELS = {
  up: "Move up", down: "Move down", left: "Move left", right: "Move right", basic: "Basic attack",
  a1: "Ability 1", a2: "Ability 2", a3: "Ability 3", swap: "Weapon swap", dash: "Movement skill", jump: "Jump", pause: "Pause",
};
export const keyName = (code) => String(code || "").replace(/^Key/, "").replace(/^Digit/, "").replace("ArrowUp", "\u2191").replace("ArrowDown", "\u2193").replace("ArrowLeft", "\u2190").replace("ArrowRight", "\u2192").replace("ShiftLeft", "L-Shift").replace("ShiftRight", "R-Shift").replace("Escape", "Esc") || "-";

export class Input {
  constructor() {
    this.binds = {};
    this.loadBinds();
    this.stat = { moved: 0, basic: 0, abil: [0, 0, 0], dash: 0, swap: 0, jump: 0 };
    this.pad = null; this.padActive = false; this._padPrev = {};
    this.keys = new Set();
    // virtual joystick vector (-1..1), zero when inactive
    this.joyX = 0; this.joyZ = 0;
    this.basicHeld = false;        // spam attack (J / left mouse / touch)
    this._abilityEdges = [false, false, false];
    this.abilityHeld = [false, false, false];  // held state (Bulwark block = hold)
    this._toggleEdge = false;      // warrior weapon-mode swap (TAB / F / touch)
    this._pauseEdge = false;
    this.pointer = { x: 0, y: 0, down: false }; // NDC coords for aim raycast
    this.enabled = false;
    // camera controls: wheel/pinch zoom + right-drag orbit (yaw) and pitch
    this.camZoom = 0.98; this.camYaw = 0; this.camPitch = 1;   // start pulled back (owner)
    this.invertX = false; this.invertY = false;   // camera orbit inversion (settings)
    this._rightDrag = null;
    this._pinch = new Map();

    window.addEventListener("keydown", (e) => {
      if (e.repeat) return;
      if (this.capture) { e.preventDefault(); const cb = this.capture; this.capture = null; cb(e.code); return; }
      if (e.code === "Tab") e.preventDefault();
      this.keys.add(e.code);
      // held-attack latch is NOT gated on enabled: holding through an
      // input-disabled window (round countdown, level panel, pause) used to
      // leave the button permanently silent. The sim gates actual firing.
      if (this.is(e.code, "basic")) { this.basicHeld = true; this.stat.basic++; }
      if (!this.enabled) return;
      if (this.is(e.code, "jump")) { e.preventDefault(); this._jumpEdge = true; this.stat.jump++; }
      if (this.is(e.code, "a1")) this._press(0, true);
      if (this.is(e.code, "a2")) this._press(1, true);
      if (this.is(e.code, "a3")) this._press(2, true);
      if (this.is(e.code, "swap")) { this._toggleEdge = true; this.stat.swap++; }
      if (this.is(e.code, "pause")) this._pauseEdge = true;
      if (this.is(e.code, "dash")) { this._dashEdge = true; this.stat.dash++; }
    });
    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
      if (this.is(e.code, "basic")) this.basicHeld = false;
      if (this.is(e.code, "a1")) this._press(0, false);
      if (this.is(e.code, "a2")) this._press(1, false);
      if (this.is(e.code, "a3")) this._press(2, false);
    });
    window.addEventListener("blur", () => { this.keys.clear(); this.basicHeld = false; this.abilityHeld = [false, false, false]; });
  }

  bindCanvas(canvas) {
    canvas.addEventListener("contextmenu", (e) => e.preventDefault()); // right-drag orbits
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.camZoom = Math.min(1.9, Math.max(0.5, this.camZoom * (1 + e.deltaY * 0.0011)));
    }, { passive: false });
    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") {
        // two-finger pinch on the canvas = zoom (joystick/buttons live on HUD)
        this._pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
        return;
      }
      if (e.button === 2) { this._rightDrag = { x: e.clientX, y: e.clientY }; return; }
      if (e.button !== 0) return;   // middle/side buttons are camera-neutral
      this.pointer.down = true;
      this.basicHeld = true;        // see keydown note — sim gates firing
      this._updPointer(e, canvas);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch" && this._pinch.has(e.pointerId)) {
        const pts = this._pinch;
        if (pts.size === 2) {
          const [a, b] = [...pts.values()];
          const before = Math.hypot(a.x - b.x, a.y - b.y);
          pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const [a2, b2] = [...pts.values()];
          const after = Math.hypot(a2.x - b2.x, a2.y - b2.y);
          if (before > 0) this.camZoom = Math.min(1.6, Math.max(0.55, this.camZoom * (before / after)));
        } else pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        return;
      }
      if (this._rightDrag) {
        // default = drag right pans view right, drag down tilts down (owner
        // reported prior mapping as inverted); settings can flip either axis
        const sx = this.invertX ? 1 : -1, sy = this.invertY ? 1 : -1;
        this.camYaw += (e.clientX - this._rightDrag.x) * 0.006 * sx;
        this.camPitch = Math.min(1.6, Math.max(0.45, this.camPitch + (e.clientY - this._rightDrag.y) * 0.004 * sy));
        this._rightDrag = { x: e.clientX, y: e.clientY };
        return;
      }
      this._updPointer(e, canvas);
    });
    window.addEventListener("pointerup", (e) => {
      this._pinch.delete(e.pointerId);
      if (e.button === 2) { this._rightDrag = null; return; }
      if (e.pointerType === "touch") return;
      if (e.button !== 0) return;   // only a real LMB release ends the held attack
      this.pointer.down = false; this.basicHeld = this._keyHeld("basic");
    });
    window.addEventListener("pointercancel", (e) => this._pinch.delete(e.pointerId));
  }

  _updPointer(e, canvas) {
    const r = canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    this.pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  }

  _press(i, down) {
    if (down && !this.abilityHeld[i]) { this._abilityEdges[i] = true; this.stat.abil[i]++; }
    this.abilityHeld[i] = down;
  }

  // ── bindings ──────────────────────────────────────────────────────────────
  loadBinds() {
    const saved = save.get("set_binds", {}) || {};
    for (const k of Object.keys(BIND_DEFAULTS)) {
      const list = BIND_DEFAULTS[k].slice();
      if (saved[k] && typeof saved[k] === "string") { list[0] = saved[k]; }
      this.binds[k] = list;
    }
  }
  is(code, action) { return this.binds[action].includes(code); }
  _keyHeld(action) { return this.binds[action].some((c) => this.keys.has(c)); }
  /** rebind the primary key of an action; a key already used by another action's primary is swapped */
  rebind(action, code) {
    const saved = save.get("set_binds", {}) || {};
    const old = this.binds[action][0];
    for (const k of Object.keys(this.binds)) if (k !== action && this.binds[k][0] === code) { this.binds[k][0] = old; saved[k] = old; }
    this.binds[action][0] = code; saved[action] = code;
    save.set("set_binds", saved);
  }
  resetBinds() { save.set("set_binds", {}); this.loadBinds(); }
  /** next keydown is delivered to cb instead of the game (used by the rebind screen) */
  captureNextKey(cb) { this.capture = cb; }

  // ── gamepad (standard mapping): left stick move, right stick camera ───────
  pollPad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let p = null; for (const x of pads) if (x && x.connected) { p = x; break; }
    if (!p) { if (this.padActive) { this.padActive = false; this.joyX = 0; this.joyZ = 0; this.basicHeld = this._keyHeld("basic"); } return; }
    this.pad = p;
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    const lx = dz(p.axes[0] || 0), ly = dz(p.axes[1] || 0), rx = dz(p.axes[2] || 0), ry = dz(p.axes[3] || 0);
    const b = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
    const prev = this._padPrev;
    const edge = (i) => { const now = b(i), was = !!prev[i]; prev[i] = now; return now && !was; };
    const anyIn = lx || ly || rx || ry || p.buttons.some((x) => x && x.pressed);
    if (anyIn) this.padActive = true;
    if (!this.padActive) return;
    this.padMenuEdges = { up: edge(12), down: edge(13), left: edge(14), right: edge(15), ok: edge(0), back: edge(1), start: edge(9) };
    if (!this.enabled) { this.joyX = 0; this.joyZ = 0; return; }
    this.joyX = lx; this.joyZ = ly;
    if (rx || ry) {
      const sx = this.invertX ? 1 : -1, sy = this.invertY ? 1 : -1;
      this.camYaw += rx * 2.2 * dt * sx; this.camPitch = Math.min(1.6, Math.max(0.45, this.camPitch + ry * 1.4 * dt * sy));
    }
    const basic = b(7) || b(0);
    if (basic !== this._padBasic) { this._padBasic = basic; this.basicHeld = basic || this._keyHeld("basic") || this.pointer.down; if (basic) this.stat.basic++; }
    const held = [b(2), b(3), b(1)];
    for (let i = 0; i < 3; i++) if (held[i] !== !!this._padAb?.[i]) { if (!this._padAb) this._padAb = [false, false, false]; this._padAb[i] = held[i]; this._press(i, held[i] || this._keyHeld("a" + (i + 1))); }
    if (edge(4)) { this._toggleEdge = true; this.stat.swap++; }
    if (edge(5)) { this._dashEdge = true; this.stat.dash++; }
    if (edge(6)) { this._jumpEdge = true; this.stat.jump++; }
    if (this.padMenuEdges.start) this._pauseEdge = true;
  }

  // called by HUD touch controls
  setJoystick(x, z) { this.joyX = x; this.joyZ = z; }
  touchBasic(down) { if (this.enabled || !down) this.basicHeld = down; }
  touchAbility(i, down) { if (this.enabled || !down) this._press(i, down); }
  touchToggle() { if (this.enabled) this._toggleEdge = true; }

  // movement vector from keys + joystick, normalized
  moveVec() {
    let x = 0, z = 0;
    if (this._keyHeld("up")) z -= 1;
    if (this._keyHeld("down")) z += 1;
    if (this._keyHeld("left")) x -= 1;
    if (this._keyHeld("right")) x += 1;
    x += this.joyX; z += this.joyZ;
    const m = Math.hypot(x, z);
    if (m > 1) { x /= m; z /= m; }
    if (m > 0.1) this.stat.moved += m * 0.016;
    return { x, z, mag: Math.min(m, 1) };
  }

  // edge-triggered reads (consume)
  abilityPressed(i) { const v = this._abilityEdges[i]; this._abilityEdges[i] = false; return v; }
  togglePressed() { const v = this._toggleEdge; this._toggleEdge = false; return v; }
  dashPressed() { const v = this._dashEdge; this._dashEdge = false; return v; }
  jumpPressed() { const v = this._jumpEdge; this._jumpEdge = false; return v; }
  touchDash() { if (this.enabled) this._dashEdge = true; }
  pausePressed() { const v = this._pauseEdge; this._pauseEdge = false; return v; }
  clearEdges() { this._abilityEdges = [false, false, false]; this._toggleEdge = false; this._pauseEdge = false; }
}
