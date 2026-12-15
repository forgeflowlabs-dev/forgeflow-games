/* Grid Rush — input.js
 * Unified analogue input: mouse (cursor-position or pointer-lock "virtual wheel"),
 * gamepad (standard mapping), touch (on-screen wheel + buttons, optional tilt).
 * Keyboard keys stay in game.keys (game.js) and are ramped in the fixed-step sim.
 * Every source is always live — the last one used becomes the "active device"
 * shown on the HUD chip, so players switch just by touching another control.
 */
import { shapeAxis, approach } from './drive.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const DEVICE_LABEL = {
  keyboard: 'KEYBOARD',
  mouse: 'MOUSE',
  gamepad: 'GAMEPAD',
  touch: 'TOUCH',
};

export class InputManager {
  constructor(game) {
    this.game = game;
    this.device = 'keyboard';
    this.onDeviceChange = null;
    this.mouse = { x: (globalThis.innerWidth || 1280) / 2, rel: 0, steer: 0, locked: false, gas: false, brake: false };
    this.pad = {
      index: -1,
      steer: 0,
      throttle: 0,
      brake: 0,
      drift: false,
      boost: false,
      prev: [],
      id: '',
    };
    this.touch = { enabled: false, steer: 0, target: 0, gas: false, brake: false, drift: false, boost: false, pointer: null, x0: 0 };
    this.tilt = { value: 0, have: false };
    this._bind();
  }

  get s() {
    return this.game.settings || {};
  }

  setDevice(d) {
    if (this.device === d) return;
    this.device = d;
    this.onDeviceChange?.(d);
  }

  // ── mouse ────────────────────────────────────────────────────────────────
  _bind() {
    if (typeof window === 'undefined') return;
    window.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      if (this.mouse.locked) {
        const sens = this.s.mouseSens || 1;
        this.mouse.rel = clamp(this.mouse.rel + (e.movementX || 0) * 0.0028 * sens, -1, 1);
      }
      if (this.s.mouseSteer && this.game.playing && (Math.abs(e.movementX || 0) > 2 || this.mouse.locked)) this.setDevice('mouse');
    });
    document.addEventListener('pointerlockchange', () => {
      this.mouse.locked = document.pointerLockElement === this.game.canvas;
      if (!this.mouse.locked) this.mouse.rel = 0;
    });
    window.addEventListener('gamepadconnected', (e) => {
      this.pad.index = e.gamepad.index;
      this.pad.id = e.gamepad.id || '';
      this.game.flashToast?.('GAMEPAD CONNECTED');
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad.index === this.pad.index) this.pad.index = -1;
      if (this.device === 'gamepad') this.setDevice('keyboard');
    });
    window.addEventListener('keydown', () => {
      if (this.device !== 'keyboard' && this.device !== 'mouse') this.setDevice('keyboard');
    });
    window.addEventListener(
      'touchstart',
      () => {
        if (!this.touch.enabled) this.enableTouch(true);
        this.setDevice('touch');
      },
      { passive: true }
    );
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      this.enableTouch(true);
      this.device = 'touch'; // a phone/tablet starts in touch mode (first-race hint, chip)
    }
  }

  /** Mouse steer value for this sim step (+ = left), 0 when mouse steering is off. */
  mouseSteer(h) {
    const s = this.s;
    if (!s.mouseSteer) {
      this.mouse.steer = 0;
      return 0;
    }
    let raw;
    if (s.mouseMode === 'relative' && this.mouse.locked) {
      // virtual wheel: accumulated movement, self-centres at mouseCentre /s
      this.mouse.rel = approach(this.mouse.rel, 0, (s.mouseCentre ?? 1.2) * 0.9, h);
      raw = this.mouse.rel;
      raw = shapeAxis(raw, (s.mouseDeadzone ?? 0.04) * 0.5, 1.1);
    } else {
      const w = globalThis.innerWidth || 1280;
      // full lock at 70% of the way from centre to the screen edge
      const n = (this.mouse.x - w / 2) / (w * 0.5 * 0.7);
      raw = shapeAxis(clamp(n, -1, 1), s.mouseDeadzone ?? 0.04, 1.25) * (s.mouseSens || 1);
    }
    let v = -clamp(raw, -1, 1); // cursor/motion right → steer right (−)
    if (s.mouseInvert) v = -v;
    // light 40 ms smoothing removes mouse-event quantisation without adding lag
    this.mouse.steer = approach(this.mouse.steer, v, 25, h);
    return this.mouse.steer;
  }

  requestPointerLock() {
    const c = this.game.canvas;
    if (c?.requestPointerLock && !this.mouse.locked) {
      try {
        const p = c.requestPointerLock();
        if (p && p.catch) p.catch(() => {});
      } catch {
        /* not allowed here */
      }
    }
  }

  releasePointerLock() {
    if (this.mouse.locked && document.exitPointerLock) document.exitPointerLock();
  }

  // ── gamepad (polled once per rendered frame) ─────────────────────────────
  pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = this.pad.index >= 0 ? pads[this.pad.index] : null;
    if (!gp) {
      for (const p of pads) {
        if (p && p.connected) {
          gp = p;
          this.pad.index = p.index;
          break;
        }
      }
    }
    const P = this.pad;
    if (!gp) {
      P.steer = P.throttle = P.brake = 0;
      P.drift = P.boost = false;
      return null;
    }
    const s = this.s;
    const dz = s.padDeadzone ?? 0.15;
    const b = (i) => (gp.buttons[i] ? gp.buttons[i].value || (gp.buttons[i].pressed ? 1 : 0) : 0);
    let steer = -shapeAxis(gp.axes[0] || 0, dz, 1.35);
    if (b(14) > 0.5) steer = 1;
    if (b(15) > 0.5) steer = -1;
    P.steer = steer;
    P.throttle = Math.max(b(7), b(12) > 0.5 ? 1 : 0);
    P.brake = Math.max(b(6), b(13) > 0.5 ? 1 : 0);
    P.drift = b(0) > 0.5 || b(4) > 0.5;
    P.boost = b(5) > 0.5;
    const edges = {};
    const names = { 0: 'jump', 1: 'item', 2: 'item', 3: 'respawn', 9: 'pause', 8: 'mouse' };
    for (const i in names) {
      const down = b(+i) > 0.5;
      if (down && !P.prev[i]) edges[names[i]] = true;
      P.prev[i] = down;
    }
    if (Math.abs(steer) > 0.05 || P.throttle > 0.1 || P.brake > 0.1 || Object.keys(edges).length) this.setDevice('gamepad');
    return edges;
  }

  // ── touch ────────────────────────────────────────────────────────────────
  enableTouch(on) {
    this.touch.enabled = on;
    if (on) this._buildTouchUI();
    this.refreshTouchUI();
  }

  refreshTouchUI() {
    const el = document.getElementById('touch-ui');
    if (!el) return;
    const show = this.touch.enabled && this.game.playing && !this.game.paused && this.game.phase !== 'finished';
    el.classList.toggle('show', show);
    el.classList.toggle('auto-gas', this.s.touchAutoThrottle !== false);
  }

  _buildTouchUI() {
    if (document.getElementById('touch-ui')) return;
    const ui = document.createElement('div');
    ui.id = 'touch-ui';
    ui.innerHTML = `
      <div class="t-wheel" data-zone="steer"><div class="t-wheel-base"><div class="t-wheel-knob"></div></div><span>DRAG TO STEER</span></div>
      <div class="t-buttons">
        <button class="t-btn t-item" data-k="item" type="button">ITEM</button>
        <button class="t-btn t-boost" data-k="boost" type="button">BOOST</button>
        <button class="t-btn t-drift" data-k="drift" type="button">HOP<br/>DRIFT</button>
        <button class="t-btn t-brake" data-k="brake" type="button">BRAKE</button>
        <button class="t-btn t-gas" data-k="gas" type="button">GAS</button>
      </div>`;
    (document.getElementById('app') || document.body).appendChild(ui);
    const T = this.touch;
    const wheel = ui.querySelector('.t-wheel');
    const knob = ui.querySelector('.t-wheel-knob');
    const RANGE = 70;
    wheel.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      T.pointer = e.pointerId;
      T.x0 = e.clientX;
      wheel.setPointerCapture?.(e.pointerId);
      this.setDevice('touch');
    });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== T.pointer) return;
      const dx = clamp((e.clientX - T.x0) / RANGE, -1, 1);
      T.target = -shapeAxis(dx, 0.06, 1.2) * (this.s.mouseSens || 1);
      knob.style.transform = `translateX(${dx * 34}px)`;
    });
    const end = (e) => {
      if (e.pointerId !== T.pointer) return;
      T.pointer = null;
      T.target = 0;
      knob.style.transform = 'translateX(0)';
    };
    wheel.addEventListener('pointerup', end);
    wheel.addEventListener('pointercancel', end);
    for (const btn of ui.querySelectorAll('.t-btn')) {
      const k = btn.dataset.k;
      const down = (e) => {
        e.preventDefault();
        btn.classList.add('on');
        this.setDevice('touch');
        if (k === 'item') this.game.tryUseItem?.(this.game.player);
        else if (k === 'drift') {
          T.drift = true;
          T.jumpEdge = true;
        } else T[k] = true;
      };
      const up = (e) => {
        e.preventDefault();
        btn.classList.remove('on');
        if (k === 'drift') T.drift = false;
        else if (k !== 'item') T[k] = false;
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    }
    window.addEventListener('deviceorientation', (e) => {
      if (e.gamma == null) return;
      // landscape: device tilt left/right is beta; portrait: gamma
      const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
      let v = Math.abs(ang) === 90 ? e.beta * (ang === 90 ? 1 : -1) : e.gamma;
      this.tilt.value = clamp(v / 28, -1, 1);
      this.tilt.have = true;
    });
  }

  /** Touch steer for this sim step. */
  touchSteer(h) {
    if (!this.touch.enabled) return 0;
    let target = this.touch.target;
    if (this.s.tiltSteer && this.tilt.have && this.touch.pointer == null) {
      target = -shapeAxis(this.tilt.value, 0.08, 1.2) * (this.s.mouseSens || 1);
    }
    this.touch.steer = approach(this.touch.steer, target, 18, h);
    return this.touch.steer;
  }

  /** iOS needs an explicit permission prompt for tilt — call from a click. */
  async requestTilt() {
    try {
      const D = globalThis.DeviceOrientationEvent;
      if (D && typeof D.requestPermission === 'function') {
        const r = await D.requestPermission();
        return r === 'granted';
      }
      return true;
    } catch {
      return false;
    }
  }
}
