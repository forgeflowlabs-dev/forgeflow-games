/**
 * royale/uinav.js - keyboard + controller navigation for every menu-style screen (UI layer only).
 *
 * The main menu, settings, pause, career, how-to-play, lobby, drop select, post-match and the friends
 * lobby are plain DOM. This file moves focus between their controls the way a console menu does:
 *   - Arrow keys (and a gamepad D-pad / left stick) jump to the nearest control in that direction.
 *   - A / Enter presses the focused control, B / Esc goes back (Esc is the game's own handler; B just
 *     sends the same key), LB / RB cycle the outfit on the main menu (shoulder handler, set by hud.js).
 *   - html[data-lc-input="kb|pad|mouse"] tells the stylesheet which hint set to show and whether the
 *     focus ring is drawn (a mouse click never draws one).
 * It does nothing during play: a scope exists only while one of the screens above is up, and the match
 * HUD is never a scope. Text fields and sliders keep their own arrow keys.
 */

const DEAD = 0.55, REPEAT_FIRST = 380, REPEAT_NEXT = 130;

const state = {
  input: "mouse",
  padSeen: false,
  shoulder: null,       // (dir) => void, set by the main menu while it is up
  getScope: null,       // () => Element | null, set by hud.js
  emit: null,           // (name) => void, plays UI sounds
};

function setInput(kind) {
  if (state.input === kind) return;
  state.input = kind;
  try { document.documentElement.setAttribute("data-lc-input", kind); } catch (e) {}
}

const SEL = 'button:not([disabled]), [role="button"], [tabindex="0"], a[href], input:not([type="hidden"]):not([disabled]), select:not([disabled])';

function visible(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.display === "none" || s.visibility === "hidden") return false;
    if (n.hasAttribute("inert") || n.getAttribute("aria-hidden") === "true") return false;
  }
  return true;
}

function candidates(scope) {
  return [...scope.querySelectorAll(SEL)].filter((e) => e.dataset.nav !== "skip" && visible(e));
}

function centre(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, r };
}

function pickNext(from, list, dir) {
  const c = centre(from);
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === from) continue;
    const t = centre(el);
    const dx = t.x - c.x, dy = t.y - c.y;
    let along, across;
    if (dir === "right") { along = dx; across = Math.abs(dy); if (t.r.left < c.r.right - 6 && Math.abs(dx) < 6) continue; }
    else if (dir === "left") { along = -dx; across = Math.abs(dy); }
    else if (dir === "down") { along = dy; across = Math.abs(dx); }
    else { along = -dy; across = Math.abs(dx); }
    if (along < 6) continue;
    // a control that overlaps the current one on the cross axis wins over a nearer one that does not
    const overlap = (dir === "left" || dir === "right")
      ? Math.min(c.r.bottom, t.r.bottom) - Math.max(c.r.top, t.r.top)
      : Math.min(c.r.right, t.r.right) - Math.max(c.r.left, t.r.left);
    const score = along + across * (overlap > 0 ? 1.1 : 3.2);
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

function focusEl(el, quiet) {
  if (!el) return false;
  try { el.focus({ preventScroll: false }); } catch (e) { try { el.focus(); } catch (e2) {} }
  try { el.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) {}
  if (!quiet && state.emit) state.emit("uiHover");
  return document.activeElement === el;
}

function move(dir) {
  const scope = state.getScope && state.getScope();
  if (!scope) return false;
  const list = candidates(scope);
  if (!list.length) return false;
  const cur = document.activeElement;
  if (!cur || !scope.contains(cur) || !list.includes(cur)) {
    const first = list.find((e) => e.dataset.navFirst === "1") || list[0];
    return focusEl(first);
  }
  const nx = pickNext(cur, list, dir);
  if (nx) return focusEl(nx);
  return true;     // at the edge: swallow the key so the page does not scroll
}

function textual(t) {
  if (!t || t.nodeType !== 1) return false;
  const tag = t.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag === "SELECT") return true;
  if (tag === "INPUT") {
    const ty = (t.type || "text").toLowerCase();
    return ty !== "range" && ty !== "checkbox" && ty !== "radio" && ty !== "button";
  }
  return false;
}

const KEYDIR = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

function onKey(e) {
  if (e.isTrusted === false && e.__lcnav) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const dir = KEYDIR[e.key];
  if (!dir) {
    if (e.key === "Tab") setInput("kb");
    return;
  }
  const t = e.target;
  if (textual(t)) return;
  if (t && t.tagName === "INPUT" && (t.type || "").toLowerCase() === "range" && (dir === "left" || dir === "right")) return;
  if (window.__LC__ && window.__LC__.W && window.__LC__.W.captureKey) return;   // a key rebind is armed
  const scope = state.getScope && state.getScope();
  if (!scope) return;
  setInput("kb");
  if (move(dir)) { e.preventDefault(); e.stopPropagation(); }
}

// ---- gamepad ---------------------------------------------------------------------------------
let _raf = 0, _held = {}, _prevBtn = [];

function press(el) {
  if (!el) return;
  if (el.tagName === "INPUT" && (el.type || "").toLowerCase() === "range") return;
  try { el.click(); } catch (e) {}
}

function padStep() {
  _raf = 0;
  const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
  let pad = null;
  for (const p of pads) { if (p && p.connected) { pad = p; break; } }
  if (!pad) return;                     // loop ends; 'gamepadconnected' restarts it
  _raf = requestAnimationFrame(padStep);
  const now = performance.now();
  const b = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
  const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
  const dirs = {
    up: b(12) || ay < -DEAD, down: b(13) || ay > DEAD,
    left: b(14) || ax < -DEAD, right: b(15) || ax > DEAD,
  };
  let any = dirs.up || dirs.down || dirs.left || dirs.right;
  for (let i = 0; i < pad.buttons.length; i++) if (b(i)) any = true;
  const scope = state.getScope && state.getScope();
  if (any) { state.padSeen = true; setInput("pad"); }
  if (!scope) { _prevBtn = pad.buttons.map((x) => !!x.pressed); _held = {}; return; }
  for (const d of ["up", "down", "left", "right"]) {
    if (dirs[d]) {
      const h = _held[d];
      if (!h) { _held[d] = { t: now, n: 0 }; move(d); }
      else if (now - h.t > (h.n ? REPEAT_NEXT : REPEAT_FIRST)) { h.t = now; h.n++; move(d); }
    } else delete _held[d];
  }
  const edge = (i) => b(i) && !_prevBtn[i];
  if (edge(0)) {                           // A
    const cur = document.activeElement;
    if (cur && scope.contains(cur)) press(cur);
    else move("down");
  }
  if (edge(1)) {                           // B = back (the game's own Esc handler)
    if (scope.dataset && scope.dataset.lcnavRoot === "menu") { /* nothing to go back to */ }
    else {
      const ev = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true });
      ev.__lcnav = true;
      window.dispatchEvent(ev);
    }
  }
  if (edge(4) && state.shoulder) state.shoulder(-1);   // LB
  if (edge(5) && state.shoulder) state.shoulder(1);    // RB
  _prevBtn = pad.buttons.map((x) => !!x.pressed);
}

function startPad() { if (!_raf) _raf = requestAnimationFrame(padStep); }

let _installed = false;
/** Install once. `getScope` returns the topmost navigable screen element (or null), `emit` plays UI sounds. */
export function installUINav({ getScope, emit }) {
  state.getScope = getScope; state.emit = emit;
  if (_installed || typeof window === "undefined") return state;
  _installed = true;
  try { document.documentElement.setAttribute("data-lc-input", "mouse"); } catch (e) {}
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("mousemove", () => setInput("mouse"), { passive: true });
  window.addEventListener("mousedown", () => setInput("mouse"), true);
  window.addEventListener("touchstart", () => setInput("mouse"), { passive: true });
  window.addEventListener("gamepadconnected", () => { state.padSeen = true; startPad(); });
  window.addEventListener("gamepaddisconnected", () => { if (state.input === "pad") setInput("mouse"); });
  try { if (navigator.getGamepads && [...navigator.getGamepads()].some((p) => p && p.connected)) startPad(); } catch (e) {}
  return state;
}

/** Put focus on the screen's first control (used when a screen opens from the keyboard / pad). */
export function focusFirst(scope) {
  if (!scope) return false;
  const list = candidates(scope);
  const first = list.find((e) => e.dataset.navFirst === "1") || list[0];
  return focusEl(first, true);
}

export const uiNav = state;
