// Input: keyboard + mouse, gamepad (standard mapping + rumble) and a real twin-stick touch UI.
// The game reads: mx,my (move), ax,ay (aim), fire, and latched edges (bomb, ability, pause, skip).
import { clamp } from "./util.js";
import { KEYS } from "./data.js";

export const DEFAULT_BINDINGS = {
  up: ["KeyW"], down: ["KeyS"], left: ["KeyA"], right: ["KeyD"],
  aimUp: ["ArrowUp"], aimDown: ["ArrowDown"], aimLeft: ["ArrowLeft"], aimRight: ["ArrowRight"],
  fire: ["Mouse0", "KeyJ"], bomb: ["Space", "KeyB"], ability: ["ShiftLeft", "Mouse2"], pause: ["Escape", "KeyP"], skip: ["KeyN"],
};
export const ACTION_LABELS = { up: "Move up", down: "Move down", left: "Move left", right: "Move right", aimUp: "Aim up", aimDown: "Aim down", aimLeft: "Aim left", aimRight: "Aim right", fire: "Fire", bomb: "Bomb", ability: "Ship ability", pause: "Pause", skip: "Skip wave (N)" };
export function keyLabel(code) {
  if (!code) return "-";
  if (code.startsWith("Key")) return code.slice(3); if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Mouse")) return ["Left click", "Middle click", "Right click"][+code.slice(5)] || code;
  return ({ Space: "Space", ShiftLeft: "L-Shift", ShiftRight: "R-Shift", ControlLeft: "L-Ctrl", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Escape: "Esc", Enter: "Enter", Tab: "Tab", Backquote: "`" })[code] || code;
}

export class Input {
  constructor(view, settings, storage) {
    this.view = view; this.settings = settings; this.storage = storage;
    this.bind = JSON.parse(JSON.stringify(DEFAULT_BINDINGS));
    try { const s = JSON.parse(storage.getItem(KEYS.bindings) || "null"); if (s && typeof s === "object") for (const k in DEFAULT_BINDINGS) if (Array.isArray(s[k])) this.bind[k] = s[k].slice(0, 2); } catch (e) { /* defaults */ }
    this.down = new Set(); this.tapped = new Set(); this.mouse = { x: 0, y: 0, in: false, btn: 0, moved: false };
    this.edge = { bomb: false, ability: false, pause: false, skip: false };
    this.pad = { idx: -1, prev: [], connected: false, id: "" };
    this.stick = { l: null, r: null };      // touch sticks
    this.touchBtn = { bomb: false, ability: false };
    this.device = "kbm"; this.uiMode = true; this.ui = null; this.rebinding = null;
    this.mx = 0; this.my = 0; this.ax = 0; this.ay = 0; this.fire = false; this.aimSource = "none";
    this.padNav = { t: 0, dir: "" }; this.lastRumble = 0; this.hasTouch = false;
    this.isTouchPrimary = (() => { try { return window.matchMedia("(pointer:coarse)").matches && !window.matchMedia("(pointer:fine)").matches; } catch (e) { return false; } })() || (window.FFG_DEVICE && window.FFG_DEVICE.touch);
    if (this.isTouchPrimary) this.device = "touch";
    this.attach();
  }
  saveBindings() { try { this.storage.setItem(KEYS.bindings, JSON.stringify(this.bind)); } catch (e) { /* private mode */ } }
  resetBindings() { this.bind = JSON.parse(JSON.stringify(DEFAULT_BINDINGS)); this.saveBindings(); }
  isDown(action) { for (const c of this.bind[action]) if (this.down.has(c) || this.tapped.has(c)) return true; return false; }
  has(action, code) { return this.bind[action].includes(code); }

  attach() {
    const cv = this.view.canvas, root = this.view.container;
    window.addEventListener("keydown", (e) => this.onKey(e, true), { passive: false });
    window.addEventListener("keyup", (e) => this.onKey(e, false));
    window.addEventListener("blur", () => { this.down.clear(); this.mouse.btn = 0; this.stick.l = this.stick.r = null; this.hideSticks(); });
    document.addEventListener("visibilitychange", () => { if (document.hidden) { this.down.clear(); this.mouse.btn = 0; } });
    root.addEventListener("pointermove", (e) => this.onPointer(e, "move"), { passive: false });
    root.addEventListener("pointerdown", (e) => this.onPointer(e, "down"), { passive: false });
    window.addEventListener("pointerup", (e) => this.onPointer(e, "up"));
    window.addEventListener("pointercancel", (e) => this.onPointer(e, "up"));
    root.addEventListener("pointerleave", () => { this.mouse.in = false; });
    window.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("gamepadconnected", (e) => { this.pad.connected = true; this.pad.idx = e.gamepad.index; this.pad.id = e.gamepad.id; if (this.onPadChange) this.onPadChange(true); });
    window.addEventListener("gamepaddisconnected", () => { this.pad.connected = false; this.pad.idx = -1; if (this.onPadChange) this.onPadChange(false); });
    this.buildTouch(root);
  }

  // ------------------------------------------------------------------ keyboard
  onKey(e, isDown) {
    const code = e.code;
    if (this.rebinding && isDown) { e.preventDefault(); e.stopPropagation(); this.finishRebind(code); return; }
    if (isDown) { if (!e.repeat) this.setDevice("kbm"); }
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(code) && (!this.uiMode || this.rebinding || e.target === document.body)) e.preventDefault();
    if (isDown) {
      if (e.repeat && this.uiMode === false) { this.down.add(code); return; }
      this.down.add(code); this.tapped.add(code);   // a tap shorter than one frame still counts for that frame
      if (this.uiMode && this.ui) {
        let dir = null; if (code === "ArrowUp" || code === "KeyW") dir = "up"; else if (code === "ArrowDown" || code === "KeyS") dir = "down"; else if (code === "ArrowLeft" || code === "KeyA") dir = "left"; else if (code === "ArrowRight" || code === "KeyD") dir = "right";
        if (dir) { e.preventDefault(); this.ui.nav(dir); return; }
        if (code === "Enter" || code === "Space") { if (document.activeElement && document.activeElement.tagName === "BUTTON") return; e.preventDefault(); this.ui.accept(); return; }
        if (code === "Escape" || code === "Backspace") { e.preventDefault(); this.ui.back(); return; }
        return;
      }
      if (this.has("bomb", code)) this.edge.bomb = true;
      if (this.has("ability", code)) this.edge.ability = true;
      if (this.has("pause", code)) this.edge.pause = true;
      if (this.has("skip", code)) this.edge.skip = true;
    } else this.down.delete(code);
  }
  // ------------------------------------------------------------------ mouse / pointer
  onPointer(e, kind) {
    if (e.pointerType === "touch" || e.pointerType === "pen" && false) return this.onTouch(e, kind);
    if (this.uiMode && kind === "down" && !this.ui) return;
    const r = this.view.canvas.getBoundingClientRect();
    this.mouse.x = e.clientX - r.left; this.mouse.y = e.clientY - r.top; this.mouse.in = true;
    if (kind === "move") { this.mouse.moved = true; if (!this.hasTouch) this.setDevice("kbm"); return; }
    if (kind === "down") {
      this.setDevice("kbm"); this.down.add("Mouse" + e.button); this.tapped.add("Mouse" + e.button);
      if (!this.uiMode) { const c = "Mouse" + e.button; if (this.has("bomb", c)) this.edge.bomb = true; if (this.has("ability", c)) this.edge.ability = true; if (this.has("pause", c)) this.edge.pause = true; }
      if (this.rebinding) { this.finishRebind("Mouse" + e.button); }
    } else if (kind === "up") this.down.delete("Mouse" + e.button);
  }
  // ------------------------------------------------------------------ touch twin-stick
  buildTouch(root) {
    const wrap = this.touchRoot = document.createElement("div");
    wrap.id = "vs-touch"; wrap.setAttribute("aria-hidden", "true");
    wrap.style.cssText = "position:absolute;inset:0;z-index:20;pointer-events:none;display:none;touch-action:none";
    const mk = (cls, css) => { const d = document.createElement("div"); d.className = cls; d.style.cssText = css; return d; };
    const base = "position:absolute;border-radius:50%;pointer-events:none;opacity:0;transition:opacity .12s;";
    this.sBase = { l: mk("sb", base + "width:120px;height:120px;border:2px solid rgba(25,242,255,.55);background:radial-gradient(circle,rgba(25,242,255,.10),rgba(25,242,255,.02));box-shadow:0 0 22px rgba(25,242,255,.25)"), r: mk("sb", base + "width:120px;height:120px;border:2px solid rgba(255,77,210,.55);background:radial-gradient(circle,rgba(255,77,210,.10),rgba(255,77,210,.02));box-shadow:0 0 22px rgba(255,77,210,.25)") };
    this.sKnob = { l: mk("sk", base + "width:56px;height:56px;background:rgba(25,242,255,.35);border:2px solid #19f2ff;box-shadow:0 0 16px #19f2ff"), r: mk("sk", base + "width:56px;height:56px;background:rgba(255,77,210,.35);border:2px solid #ff4dd2;box-shadow:0 0 16px #ff4dd2") };
    this.hint = { l: mk("hint", "position:absolute;width:120px;height:120px;border-radius:50%;border:2px dashed rgba(25,242,255,.28);display:flex;align-items:center;justify-content:center;font:700 11px 'Segoe UI',sans-serif;letter-spacing:.18em;color:rgba(25,242,255,.5);pointer-events:none"), r: mk("hint", "position:absolute;width:120px;height:120px;border-radius:50%;border:2px dashed rgba(255,77,210,.28);display:flex;align-items:center;justify-content:center;font:700 11px 'Segoe UI',sans-serif;letter-spacing:.18em;color:rgba(255,77,210,.5);pointer-events:none") };
    this.hint.l.textContent = "MOVE"; this.hint.r.textContent = "AIM + FIRE";
    for (const k of ["l", "r"]) { wrap.appendChild(this.hint[k]); wrap.appendChild(this.sBase[k]); wrap.appendChild(this.sKnob[k]); }
    const btn = (label, sub, color) => { const b = document.createElement("button"); b.type = "button"; b.setAttribute("aria-label", label); b.style.cssText = `position:absolute;width:68px;height:68px;border-radius:50%;pointer-events:auto;touch-action:none;border:2px solid ${color};background:rgba(8,12,24,.62);color:${color};font:800 12px 'Segoe UI',sans-serif;letter-spacing:.08em;box-shadow:0 0 18px ${color}55,inset 0 0 14px ${color}22;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;-webkit-tap-highlight-color:transparent;padding:0`; b.innerHTML = `<span style="font-size:13px">${label}</span><span class="n" style="font-size:10px;opacity:.8">${sub}</span>`; return b; };
    this.btnBomb = btn("BOMB", "x3", "#ffd24a"); this.btnAbil = btn("SKILL", "", "#5dffb0");
    wrap.appendChild(this.btnBomb); wrap.appendChild(this.btnAbil);
    for (const [b, key] of [[this.btnBomb, "bomb"], [this.btnAbil, "ability"]]) {
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); this.setDevice("touch"); this.hasTouch = true; this.edge[key] = true; b.style.transform = "scale(.92)"; try { b.setPointerCapture(e.pointerId); } catch (x) { /* */ } if (navigator.vibrate) try { navigator.vibrate(12); } catch (x) { /* */ } });
      const up = () => { b.style.transform = ""; }; b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
    }
    root.appendChild(wrap);
    this.layoutTouch();
    window.addEventListener("resize", () => this.layoutTouch());
  }
  layoutTouch() {
    const w = innerWidth, h = innerHeight, left = this.settings.leftHanded, land = w > h;
    const safe = "env(safe-area-inset-";
    const bs = Math.min(76, Math.max(60, Math.min(w, h) * 0.17)); this.btnBomb.style.width = this.btnBomb.style.height = this.btnAbil.style.width = this.btnAbil.style.height = bs + "px";
    const side = left ? "left" : "right", bottom = land ? 78 : 92;
    this.btnBomb.style.cssText += `;${left ? "right" : "left"}:auto;${side}:calc(${safe}${side},0px) + ${land ? 24 : 18}px);bottom:calc(${safe}bottom,0px) + ${bottom + (land ? 56 : 80)}px)`;
    this.btnAbil.style.cssText += `;${left ? "right" : "left"}:auto;${side}:calc(${safe}${side},0px) + ${land ? 24 + bs + 14 : 18 + bs + 14}px);bottom:calc(${safe}bottom,0px) + ${bottom + (land ? 0 : 32)}px)`;
    this.hint.l.style.cssText += `;left:${left ? "auto" : "calc(" + safe + "left,0px) + 26px)"};right:${left ? "calc(" + safe + "right,0px) + 26px)" : "auto"};bottom:calc(${safe}bottom,0px) + ${land ? 70 : 110}px)`;
    this.hint.r.style.cssText += `;right:${left ? "auto" : "calc(" + safe + "right,0px) + 26px)"};left:${left ? "calc(" + safe + "left,0px) + 26px)" : "auto"};bottom:calc(${safe}bottom,0px) + ${land ? 70 : 110}px)`;
    // the hint for AIM sits where the right thumb rests; the bomb buttons sit above it
    this.hint.r.style.opacity = this.hint.l.style.opacity = this.hasTouch ? "0" : "1";
  }
  setTouchVisible(on, bombs) { this.touchRoot.style.display = on ? "block" : "none"; if (bombs != null) this.btnBomb.querySelector(".n").textContent = "x" + bombs; }
  setAbilityLabel(txt) { this.btnAbil.querySelector("span").textContent = txt; }
  hideSticks() { for (const k of ["l", "r"]) { this.sBase[k].style.opacity = "0"; this.sKnob[k].style.opacity = "0"; } }
  onTouch(e, kind) {
    this.setDevice("touch"); this.hasTouch = true;
    if (kind !== "down" && kind !== "move" && kind !== "up") return;
    e.preventDefault();
    const left = this.settings.leftHanded;
    if (kind === "down") {
      if (this.uiMode) return;
      const isMoveSide = left ? e.clientX > innerWidth / 2 : e.clientX < innerWidth / 2, k = isMoveSide ? "l" : "r";
      if (this.stick[k]) return;
      this.stick[k] = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, mag: 0 };
      this.sBase[k].style.left = e.clientX - 60 + "px"; this.sBase[k].style.top = e.clientY - 60 + "px"; this.sKnob[k].style.left = e.clientX - 28 + "px"; this.sKnob[k].style.top = e.clientY - 28 + "px";
      this.sBase[k].style.opacity = "1"; this.sKnob[k].style.opacity = "1";
      this.hint.l.style.opacity = this.hint.r.style.opacity = "0";
      try { this.view.container.setPointerCapture(e.pointerId); } catch (x) { /* */ }
    } else {
      for (const k of ["l", "r"]) {
        const s = this.stick[k]; if (!s || s.id !== e.pointerId) continue;
        if (kind === "up") { this.stick[k] = null; this.sBase[k].style.opacity = "0"; this.sKnob[k].style.opacity = "0"; continue; }
        let dx = e.clientX - s.x0, dy = e.clientY - s.y0; const R = 56, l = Math.hypot(dx, dy);
        if (l > R) { // drag the stick base along so a thumb never runs out of travel
          const ex = l - R; s.x0 += (dx / l) * ex * 0.6; s.y0 += (dy / l) * ex * 0.6; dx = e.clientX - s.x0; dy = e.clientY - s.y0; this.sBase[k].style.left = s.x0 - 60 + "px"; this.sBase[k].style.top = s.y0 - 60 + "px";
        }
        const l2 = Math.hypot(dx, dy), cl = Math.min(R, l2);
        s.dx = l2 ? dx / l2 : 0; s.dy = l2 ? dy / l2 : 0; s.mag = cl / R;
        this.sKnob[k].style.left = s.x0 + s.dx * cl - 28 + "px"; this.sKnob[k].style.top = s.y0 + s.dy * cl - 28 + "px";
      }
    }
  }
  setDevice(d) { if (this.device !== d) { this.device = d; if (this.onDevice) this.onDevice(d); } }

  // ------------------------------------------------------------------ gamepad
  pollPad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads(); let gp = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    if (!gp) { if (this.pad.connected) { this.pad.connected = false; } return null; }
    if (!this.pad.connected) { this.pad.connected = true; this.pad.id = gp.id; if (this.onPadChange) this.onPadChange(true); }
    this.pad.idx = gp.index; return gp;
  }
  rumble(strong, weak, ms) {
    if (this.settings.reduceMotion || this.settings.flashSafe) return;
    const gp = this.pollPad(); if (!gp) return;
    const now = performance.now(); if (now - this.lastRumble < 60) return; this.lastRumble = now;
    try { const a = gp.vibrationActuator; if (a && a.playEffect) a.playEffect("dual-rumble", { startDelay: 0, duration: ms, strongMagnitude: strong, weakMagnitude: weak }); } catch (e) { /* unsupported */ }
    if (this.device === "touch" && navigator.vibrate) try { navigator.vibrate(Math.min(60, ms)); } catch (e) { /* */ }
  }

  /** compute axes for this frame. P = sim.player (for mouse aim). */
  update(P) {
    const gp = this.pollPad(); const pb = (i) => !!(gp && gp.buttons[i] && gp.buttons[i].pressed); const pv = (i) => (gp && gp.buttons[i] ? gp.buttons[i].value : 0);
    // pad button edges
    if (gp) {
      const prev = this.pad.prev, now = gp.buttons.map((b) => b.pressed);
      const pressed = (i) => now[i] && !prev[i];
      if (pressed(0) || pressed(1) || pressed(2) || pressed(3) || pressed(4) || pressed(5) || pressed(6) || pressed(7) || pressed(9) || pressed(12) || pressed(13) || pressed(14) || pressed(15)) this.setDevice("pad");
      if (!this.uiMode) { if (pressed(1) || pressed(6)) this.edge.bomb = true; if (pressed(0) || pressed(4) || pressed(5)) this.edge.ability = true; if (pressed(9)) this.edge.pause = true; if (pressed(8)) this.edge.skip = true; }
      else if (this.ui) {
        if (pressed(0)) this.ui.accept(); if (pressed(1) || pressed(9)) this.ui.back();
        const t = performance.now(); let dir = pressed(12) ? "up" : pressed(13) ? "down" : pressed(14) ? "left" : pressed(15) ? "right" : "";
        const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0; let sd = ""; if (Math.abs(ax) > 0.6 || Math.abs(ay) > 0.6) sd = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? "right" : "left") : (ay > 0 ? "down" : "up");
        if (!dir && sd && (sd !== this.padNav.dir || t - this.padNav.t > 220)) { dir = sd; }
        this.padNav.dir = sd; if (dir) { this.padNav.t = t; this.ui.nav(dir); }
      }
      this.pad.prev = now;
    }
    // MOVE
    let mx = 0, my = 0;
    if (this.isDown("left")) mx -= 1; if (this.isDown("right")) mx += 1; if (this.isDown("up")) my -= 1; if (this.isDown("down")) my += 1;
    if (mx && my) { mx *= 0.7071; my *= 0.7071; }
    const dz = this.settings.deadzone != null ? this.settings.deadzone : 0.15;
    if (gp) { let x = gp.axes[0] || 0, y = gp.axes[1] || 0; const l = Math.hypot(x, y); if (l > dz) { const s = (l - dz) / (1 - dz) / l; x *= s; y *= s; if (!mx && !my) { mx = clamp(x, -1, 1); my = clamp(y, -1, 1); } } }
    const sl = this.stick.l; if (sl && sl.mag > 0.12) { const m = Math.min(1, (sl.mag - 0.12) / 0.7); mx = sl.dx * m; my = sl.dy * m; }
    // AIM
    let ax = 0, ay = 0, fire = false, src = "none";
    if (this.isDown("aimLeft")) ax -= 1; if (this.isDown("aimRight")) ax += 1; if (this.isDown("aimUp")) ay -= 1; if (this.isDown("aimDown")) ay += 1;
    if (ax || ay) { src = "keys"; fire = true; }
    if (gp) { let x = gp.axes[2] || 0, y = gp.axes[3] || 0; const l = Math.hypot(x, y); if (l > 0.28) { ax = x / l; ay = y / l; fire = fire || l > 0.38; src = "pad"; } if (pv(7) > 0.25) fire = true; if (pb(5) && false) fire = true; }
    const sr = this.stick.r; if (sr && sr.mag > 0.18) { ax = sr.dx; ay = sr.dy; fire = true; src = "touch"; }
    if (!ax && !ay && this.device === "kbm" && this.mouse.in && P && !this.uiMode) {
      const w = this.view.unproject(this.mouse.x, this.mouse.y, this._w || (this._w = {})); const dx = w.x - P.x, dy = w.y - P.y, l = Math.hypot(dx, dy);
      if (l > 6) { ax = dx / l; ay = dy / l; src = "mouse"; }
    }
    if (this.isDown("fire")) fire = true;
    if (this.stick.r === null && this.device === "touch" && src === "touch") fire = false;
    if (!ax && !ay && P && (fire || src === "none")) { /* keep last aim in sim */ }
    this.mx = mx; this.my = my; this.ax = ax; this.ay = ay; this.fire = fire; this.aimSource = src;
    this.tapped.clear();
    return this;
  }
  consume() { const e = this.edge; const o = { bomb: e.bomb, ability: e.ability, pause: e.pause, skip: e.skip }; e.bomb = e.ability = e.pause = e.skip = false; return o; }
  clearEdges() { this.edge.bomb = this.edge.ability = this.edge.pause = this.edge.skip = false; }

  // ------------------------------------------------------------------ rebinding
  startRebind(action, slot, cb) { this.rebinding = { action, slot, cb }; }
  cancelRebind() { this.rebinding = null; }
  finishRebind(code) {
    const r = this.rebinding; this.rebinding = null; if (!r) return;
    if (code === "Escape") { if (r.cb) r.cb(false); return; }
    for (const a in this.bind) { const i = this.bind[a].indexOf(code); if (i >= 0 && !(a === r.action && i === r.slot)) this.bind[a][i] = this.bind[r.action][r.slot] || ""; }
    this.bind[r.action][r.slot] = code; this.bind[r.action] = this.bind[r.action].filter((x, i) => x || i === 0);
    this.saveBindings(); if (r.cb) r.cb(true);
  }
}
