// Touch controls for phones/tablets. Translates fingers into the SAME keyboard/mouse events the desktop
// game already reads (core/input.js is untouched), so every system keeps one input path.
//
//   bottom-left   floating thumb-stick: left/right = A/D, push up = jump, push down = S (drop through platforms)
//   right         JUMP (big) + INTERACT + INV + MAP buttons
//   anywhere else on the world: touch = aim + use the held item (hold to keep mining/swinging, drag to re-aim);
//                 tapping a door / chest / bed / NPC interacts instead (right-click equivalent)
//   two fingers   pinch to zoom
//
// The shared vendored overlay (game_controls.js "sidescroller" profile) is switched off in index.html
// (GAME_CONFIG.touch=false): its full-screen look zone swallowed the hotbar/inventory and could not tap-to-mine.

export const INTERACTIVE = new Set(['door', 'doorOpen', 'chest', 'bed', 'spawnPoint']);

export class TouchControls {
  constructor(game) {
    this.game = game;
    this.canvas = game.canvas;
    this.enabled = false;
    this.pref = 'auto';                 // 'auto' | 'on' | 'off'
    this.keys = { KeyA: false, KeyD: false, Space: false, KeyS: false };
    this.stick = null;                  // {id, cx, cy, dx, dy}
    this.useTouch = null;               // {id, startT, moved}
    this.pinch = null;                  // {d0, z0}
    this.btnJump = false;
    this.root = document.createElement('div');
    this.root.id = 'us-touch';
    this.root.innerHTML = `
      <div class="ut-stick"><div class="ut-ring"><div class="ut-knob"></div></div></div>
      <div class="ut-btn ut-jump" data-k="jump">JUMP</div>
      <div class="ut-btn ut-act" data-k="act">E</div>
      <div class="ut-btn ut-inv" data-k="inv">BAG</div>
      <div class="ut-btn ut-map" data-k="map">MAP</div>`;
    const css = document.createElement('style');
    css.textContent = `
      #us-touch { position: fixed; inset: 0; z-index: 55; pointer-events: none; display: none; touch-action: none;
        --b: clamp(54px, 13vmin, 84px); padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
      #us-touch.on { display: block; }
      #us-touch .ut-stick { position: absolute; left: 4vmin; bottom: calc(clamp(70px, 17vmin, 120px) + 4vmin); width: 34vmin; height: 34vmin; max-width: 190px; max-height: 190px; pointer-events: auto; touch-action: none; }
      #us-touch .ut-ring { position: absolute; left: 50%; top: 50%; width: 78%; height: 78%; margin: -39% 0 0 -39%; border-radius: 50%;
        border: 2px solid rgba(255,255,255,.28); background: rgba(20,24,40,.28); }
      #us-touch .ut-knob { position: absolute; left: 50%; top: 50%; width: 42%; height: 42%; margin: -21% 0 0 -21%; border-radius: 50%;
        background: rgba(232,217,160,.55); border: 2px solid rgba(255,255,255,.55); transition: transform .04s linear; }
      #us-touch .ut-btn { position: absolute; width: var(--b); height: var(--b); border-radius: 50%; pointer-events: auto; touch-action: none;
        display: flex; align-items: center; justify-content: center; font: 700 clamp(10px, 2.6vmin, 14px) 'Segoe UI', sans-serif; color: #f2ecd0;
        background: rgba(20,24,40,.5); border: 2px solid rgba(232,217,160,.55); text-shadow: 0 1px 2px #000; user-select: none; -webkit-tap-highlight-color: transparent; }
      #us-touch .ut-btn.down { background: rgba(232,217,160,.5); color: #101018; }
      #us-touch .ut-jump { right: 4vmin; bottom: calc(clamp(70px, 17vmin, 120px) + 3vmin); width: calc(var(--b) * 1.25); height: calc(var(--b) * 1.25); }
      #us-touch .ut-act { right: calc(4vmin + var(--b) * 1.4); bottom: calc(clamp(70px, 17vmin, 120px) + 2vmin); }
      #us-touch .ut-inv { right: 4vmin; bottom: calc(clamp(70px, 17vmin, 120px) + 3vmin + var(--b) * 1.4); }
      #us-touch .ut-map { right: calc(4vmin + var(--b) * 1.4); bottom: calc(clamp(70px, 17vmin, 120px) + 2vmin + var(--b) * 1.2); width: calc(var(--b) * .8); height: calc(var(--b) * .8); }
      html.us-hud-open #us-touch { display: none !important; }`;
    document.head.appendChild(css);
    document.body.appendChild(this.root);
    this.knob = this.root.querySelector('.ut-knob');
    this.stickEl = this.root.querySelector('.ut-stick');
    this.bind();
    this.setPref('auto');
    // a hybrid/laptop device becomes "touch" the first time a real finger lands
    window.addEventListener('touchstart', () => { if (this.pref === 'auto' && !this.enabled) this.enable(true); }, { passive: true, once: true });
  }

  static looksTouch() {
    try { if (window.FFG_DEVICE) return !!window.FFG_DEVICE.touch; } catch (_) { /* ignore */ }
    return !!(window.matchMedia && matchMedia('(pointer: coarse)').matches) && (navigator.maxTouchPoints || 0) > 0;
  }
  setPref(p) {
    this.pref = p;
    this.enable(p === 'on' || (p === 'auto' && TouchControls.looksTouch()));
  }
  enable(on) {
    this.enabled = on;
    this.root.classList.toggle('on', on);
    document.documentElement.classList.toggle('us-touch', on);
    if (!on) this.releaseAll();
  }

  // ---- synthetic input ---------------------------------------------------------
  key(code, down) {
    if (this.keys[code] === down) return;
    this.keys[code] = down;
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true, cancelable: true }));
  }
  tap(code) { window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true })); setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true })), 40); }
  mouse(type, x, y, button = 0) {
    const ev = new MouseEvent(type, { clientX: x, clientY: y, button, buttons: type === 'mouseup' ? 0 : (button === 2 ? 2 : 1), bubbles: true, cancelable: true });
    (type === 'mouseup' ? window : this.canvas).dispatchEvent(ev);
  }
  releaseAll() {
    for (const k of Object.keys(this.keys)) this.key(k, false);
    if (this.useTouch) { this.mouse('mouseup', 0, 0, this.useTouch.button); this.useTouch = null; }
    this.stick = null; this.pinch = null; this.btnJump = false;
    if (this.knob) this.knob.style.transform = '';
  }

  // is this canvas point something the player should INTERACT with (door/chest/bed/NPC) rather than swing at?
  interactiveAt(cx, cy) {
    const g = this.game;
    const k = this.canvas.width / Math.max(1, this.canvas.clientWidth);
    const [wx, wy] = g.camera.screenToWorld(cx * k, cy * k, 1);
    const tx = Math.floor(wx / 16), ty = Math.floor(wy / 16);
    const id = g.world.inBounds(tx, ty) ? g.world.tileAt(tx, ty) : 0;
    if (INTERACTIVE.has(g.TILES[id]?.name)) return true;
    for (const n of g.npcs?.npcs ?? []) if (wx > n.x - 8 && wx < n.x + n.w + 8 && wy > n.y - 8 && wy < n.y + n.h + 8) return true;
    return false;
  }

  // ---- gestures ----------------------------------------------------------------
  bind() {
    const g = this.game;
    const rect = () => this.stickEl.getBoundingClientRect();
    // stick (floating origin = where the thumb lands inside the zone)
    this.stickEl.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      if (this.stick) return;
      const r = rect();
      this.stick = { id: t.identifier, cx: r.left + r.width / 2, cy: r.top + r.height / 2, dx: 0, dy: 0 };
      this.moveStick(t);
    }, { passive: false });
    const sm = (e) => { for (const t of e.changedTouches) if (this.stick && t.identifier === this.stick.id) { e.preventDefault(); this.moveStick(t); } };
    const se = (e) => { for (const t of e.changedTouches) if (this.stick && t.identifier === this.stick.id) { this.stick = null; this.applyStick(0, 0); this.knob.style.transform = ''; } };
    this.stickEl.addEventListener('touchmove', sm, { passive: false });
    this.stickEl.addEventListener('touchend', se); this.stickEl.addEventListener('touchcancel', se);

    // buttons
    for (const b of this.root.querySelectorAll('.ut-btn')) {
      const k = b.dataset.k;
      b.addEventListener('touchstart', (e) => {
        e.preventDefault(); b.classList.add('down');
        if (k === 'jump') { this.btnJump = true; this.key('Space', true); }
        else if (k === 'act') { this.actInteract(); }
        else if (k === 'inv') g.hud?.toggle();
        else if (k === 'map') g.map?.toggleFull(!g.map.full);
        g.audio?.play('uiClick', { volume: 0.3 });
      }, { passive: false });
      const up = () => { b.classList.remove('down'); if (k === 'jump') { this.btnJump = false; this.key('Space', this.stick?.dy < -0.62); } };
      b.addEventListener('touchend', up); b.addEventListener('touchcancel', up);
    }

    // world touches (canvas). Anything on top (HUD, panels, our buttons) receives its own events instead.
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener('touchstart', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (this.pinch === null && this.useTouch && !this.pinch2 && e.touches.length >= 2) {
          // second finger: switch from "use" to pinch-zoom
          this.mouse('mouseup', 0, 0, this.useTouch.button); this.useTouch.cancelled = true;
          const [a, b] = [e.touches[0], e.touches[1]];
          this.pinch = { d0: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z0: g.getZoom?.() ?? 2 };
          continue;
        }
        if (this.useTouch || this.pinch) continue;
        const interact = this.interactiveAt(t.clientX, t.clientY);
        this.useTouch = { id: t.identifier, button: interact ? 2 : 0, cancelled: false };
        this.mouse('mousemove', t.clientX, t.clientY);
        this.mouse('mousedown', t.clientX, t.clientY, this.useTouch.button);
        if (interact) setTimeout(() => this.mouse('mouseup', t.clientX, t.clientY, 2), 60);
      }
    }, { passive: false });
    c.addEventListener('touchmove', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      if (this.pinch && e.touches.length >= 2) {
        const [a, b] = [e.touches[0], e.touches[1]];
        const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        g.setZoom?.(this.pinch.z0 * d / Math.max(10, this.pinch.d0));
        return;
      }
      for (const t of e.changedTouches) if (this.useTouch && !this.useTouch.cancelled && t.identifier === this.useTouch.id) this.mouse('mousemove', t.clientX, t.clientY);
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (this.useTouch && t.identifier === this.useTouch.id) {
          if (!this.useTouch.cancelled && this.useTouch.button === 0) this.mouse('mouseup', t.clientX, t.clientY, 0);
          this.useTouch = null;
        }
      }
      if (e.touches.length < 2) this.pinch = null;
    };
    c.addEventListener('touchend', end); c.addEventListener('touchcancel', end);

    // keep the stick/jump in sync with the inventory etc.
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.releaseAll(); });
  }

  // E button: interact with whatever is nearest the player (door, chest, bed, NPC) — no aiming needed
  actInteract() {
    const g = this.game, p = g.player;
    let best = null, bd = 1e9;
    const px = p.x, py = p.py + p.h / 2;
    const w = g.world;
    const R = 5;
    const tx0 = Math.floor(px / 16), ty0 = Math.floor(py / 16);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const tx = tx0 + dx, ty = ty0 + dy;
      if (!w.inBounds(tx, ty)) continue;
      if (!INTERACTIVE.has(g.TILES[w.tileAt(tx, ty)]?.name)) continue;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = [tx * 16 + 8, ty * 16 + 8]; }
    }
    for (const n of g.npcs?.npcs ?? []) {
      const d = ((n.x + n.w / 2 - px) / 16) ** 2 + ((n.y + n.h / 2 - py) / 16) ** 2;
      if (d < bd && d < 49) { bd = d; best = [n.x + n.w / 2, n.y + n.h / 2]; }
    }
    if (!best) { g.floatText?.(p.x, p.py - 10, 'nothing to use here', '#a8a8b8'); return; }
    // aim the (virtual) cursor at it, then right-click
    const [ox, oy] = g.camera.frameOrigin(1);
    const k = this.canvas.clientWidth / this.canvas.width;
    const sx = (best[0] - ox) * g.camera.zoom * k, sy = (best[1] - oy) * g.camera.zoom * k;
    this.mouse('mousemove', sx, sy);
    this.mouse('mousedown', sx, sy, 2);
    setTimeout(() => this.mouse('mouseup', sx, sy, 2), 60);
  }

  moveStick(t) {
    const s = this.stick;
    const R = Math.min(70, rectR(this.stickEl) * 0.5);
    let dx = (t.clientX - s.cx) / R, dy = (t.clientY - s.cy) / R;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    s.dx = dx; s.dy = dy;
    this.knob.style.transform = `translate(${dx * R * 0.9}px, ${dy * R * 0.9}px)`;
    this.applyStick(dx, dy);
  }
  applyStick(dx, dy) {
    this.key('KeyA', dx < -0.28);
    this.key('KeyD', dx > 0.28);
    this.key('Space', dy < -0.62 || this.btnJump);
    this.key('KeyS', dy > 0.7);
  }
}
const rectR = (el) => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); };
