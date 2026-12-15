// Unified input: keyboard + mouse (rebindable), gamepad (with rumble) and a native touch scheme (virtual stick, buttons, optional gyro).
import { emptyFlightInput } from '../sim/flight';
import type { WeaponId } from '../sim/config';
import type { Settings } from '../sim/save';
import type { PlayerControls } from '../sim/types';

export interface Frame extends PlayerControls {
  pause: boolean; camera: boolean; mute: boolean; scoreboard: boolean; fps: boolean; anyPress: boolean; aimX: number; aimY: number;
}
const W_KEYS: [string, WeaponId][] = [['w1', 'cannon'], ['w2', 'rocket'], ['w3', 'rail'], ['w4', 'flak'], ['w5', 'emp'], ['w6', 'mine']];
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class Input {
  keys = new Set<string>();
  private pressed = new Set<string>();
  settings: Settings;
  // mouse aim
  aimX = 0; aimY = 0; locked = false; cursorX = 0; cursorY = 0; engaged = false; lockError = '';
  private lastMove = 0;
  // gamepad
  padConnected = false; padName = '';
  private padPrev: boolean[] = [];
  // touch
  touchOn = false; touchUi: HTMLElement | null = null;
  private tStick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
  private tBtn = new Set<string>(); private tPressed = new Set<string>();
  private gyro = { on: false, p: 0, y: 0, base: null as null | { b: number; g: number } };
  private capture: ((code: string | null) => void) | null = null;
  playing = false;
  lastDevice: 'kbm' | 'pad' | 'touch' = 'kbm';

  constructor(private canvas: HTMLCanvasElement, settings: Settings) {
    this.settings = settings;
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('mousedown', this.onMouseDown, true);
    window.addEventListener('mouseup', this.onMouseUp, true);
    window.addEventListener('mousemove', this.onMouseMove, true);
    window.addEventListener('blur', () => { this.keys.clear(); this.tBtn.clear(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; if (!this.locked) this.lockError = ''; });
    document.addEventListener('pointerlockerror', () => { this.lockError = 'Pointer lock unavailable - using cursor aim'; });
    window.addEventListener('gamepadconnected', (e) => { this.padConnected = true; this.padName = (e as GamepadEvent).gamepad.id; });
    window.addEventListener('gamepaddisconnected', () => { this.padConnected = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => { if (this.playing) { this.wheel += Math.sign(e.deltaY); } }, { passive: true });
    const fp = window as unknown as { FFG_DEVICE?: { touch?: boolean } };
    const force = /[?&](touch|ffg_touch)=1/.test(location.search);
    if (force || fp.FFG_DEVICE?.touch || matchMedia('(pointer:coarse)').matches) this.enableTouch();
    window.addEventListener('touchstart', () => { if (!this.touchOn) this.enableTouch(); this.lastDevice = 'touch'; }, { passive: true, once: true });
  }
  wheel = 0;

  // ------------------------------------------------------------------ keyboard / mouse
  private onKey = (e: KeyboardEvent) => {
    if (this.capture) { e.preventDefault(); e.stopPropagation(); const cb = this.capture; this.capture = null; cb(e.code === 'Escape' ? null : e.code); return; }
    if (e.code === 'Tab' || e.code === 'F3' || (this.playing && (e.code.startsWith('Arrow') || e.code === 'Space'))) e.preventDefault();
    if (!e.repeat) this.pressed.add(e.code);
    this.keys.add(e.code); this.lastDevice = 'kbm';
  };
  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.code); };
  private onMouseDown = (e: MouseEvent) => {
    const code = 'Mouse' + e.button;
    if (this.capture && (e.target as HTMLElement)?.closest?.('[data-capture]')) { /* handled by capture button click */ }
    if (this.capture && !(e.target as HTMLElement)?.closest?.('[data-capture]')) { const cb = this.capture; this.capture = null; cb(code); e.preventDefault(); return; }
    if (this.playing && (e.target === this.canvas || (e.target as HTMLElement)?.closest?.('#hud'))) {
      this.keys.add(code); this.pressed.add(code); this.lastDevice = 'kbm';
      if (!this.locked && !this.touchOn) this.requestLock();
      this.engaged = true;
    }
  };
  private onMouseUp = (e: MouseEvent) => { this.keys.delete('Mouse' + e.button); };
  private onMouseMove = (e: MouseEvent) => {
    this.cursorX = e.clientX; this.cursorY = e.clientY;
    if (!this.playing || this.touchOn && this.lastDevice === 'touch') return;
    this.lastDevice = 'kbm';
    if (this.locked) {
      const k = 0.0021 * this.settings.mouseSens;
      this.aimX = clamp(this.aimX + e.movementX * k, -1, 1); this.aimY = clamp(this.aimY + e.movementY * k, -1, 1);
      const r = Math.hypot(this.aimX, this.aimY); if (r > 1) { this.aimX /= r; this.aimY /= r; }
      this.lastMove = performance.now();
    } else if (this.engaged) {
      const r = this.canvas.getBoundingClientRect(), s = Math.min(r.width, r.height) * 0.42;
      this.aimX = clamp((e.clientX - (r.left + r.width / 2)) / s * this.settings.mouseSens, -1, 1);
      this.aimY = clamp((e.clientY - (r.top + r.height / 2)) / s * this.settings.mouseSens, -1, 1);
    }
  };
  requestLock() {
    const c = this.canvas as HTMLCanvasElement & { requestPointerLock?: () => Promise<void> | void };
    try { const r = c.requestPointerLock?.() as unknown as Promise<void> | undefined; if (r && typeof r.catch === 'function') r.catch(() => { this.lockError = 'Pointer lock unavailable - using cursor aim'; }); } catch { this.lockError = 'Pointer lock unavailable - using cursor aim'; }
  }
  releaseLock() { if (document.pointerLockElement) document.exitPointerLock(); this.engaged = false; }
  resetAim() { this.aimX = 0; this.aimY = 0; }
  isBound(action: string) { return (this.settings.binds[action] ?? []).some((c) => this.keys.has(c) || this.tBtn.has(c)); }
  private wasPressed(action: string) { return (this.settings.binds[action] ?? []).some((c) => this.pressed.has(c)); }
  captureNext(cb: (code: string | null) => void) { this.capture = cb; }
  cancelCapture() { this.capture = null; }
  get capturing() { return !!this.capture; }

  // ------------------------------------------------------------------ gamepad
  rumble(strong: number, weak: number, ms: number) {
    if (!this.settings.vibration || !this.padConnected) return;
    const gp = [...(navigator.getGamepads?.() ?? [])].find((g) => g && g.connected) as (Gamepad & { vibrationActuator?: { playEffect: (t: string, p: object) => Promise<unknown> } }) | undefined;
    try { void gp?.vibrationActuator?.playEffect('dual-rumble', { startDelay: 0, duration: ms, weakMagnitude: weak, strongMagnitude: strong }); } catch { /* unsupported */ }
    if (this.touchOn && navigator.vibrate && this.lastDevice === 'touch') navigator.vibrate(Math.min(60, ms));
  }
  vibrateTouch(ms: number) { if (this.settings.vibration && this.touchOn && navigator.vibrate) navigator.vibrate(ms); }
  private readPad() {
    const pads = navigator.getGamepads?.();
    const gp = pads ? [...pads].find((g) => g && g.connected) : undefined;
    if (!gp) { this.padConnected = false; return null; }
    this.padConnected = true; this.padName = gp.id;
    const dz = Math.max(0.05, this.settings.deadzone);
    const ax = (i: number) => gp.axes[i] ?? 0;
    const rad = (x: number, y: number) => { const m = Math.hypot(x, y); if (m < dz) return [0, 0]; const s = (m - dz) / (1 - dz) / m; return [x * s, y * s]; };
    const [lx, ly] = rad(ax(0), ax(1)), [rx, ry] = rad(ax(2), ax(3));
    const b = (i: number) => !!gp.buttons[i]?.pressed;
    const down = gp.buttons.map((x) => x.pressed);
    const edge = (i: number) => down[i] && !this.padPrev[i];
    const any = down.some((d, i) => d && !this.padPrev[i]);
    const out = { lx, ly, rx, ry, fire: (gp.buttons[7]?.value ?? 0) > 0.3 || b(7), brake: (gp.buttons[6]?.value ?? 0) > 0.3, boost: b(0) || b(10), shield: edge(2), decoy: edge(1), next: edge(5) || edge(15), prev: edge(4) || edge(14), cycle: edge(3), pause: edge(9), score: b(8), any, thr: b(12) ? 1 : b(13) ? -1 : 0 };
    this.padPrev = down;
    if (any || Math.abs(lx) + Math.abs(ly) + Math.abs(rx) > 0.3) this.lastDevice = 'pad';
    return out;
  }
  padNav() { // edge-triggered d-pad / stick navigation for menus
    const pads = navigator.getGamepads?.(); const gp = pads ? [...pads].find((g) => g && g.connected) : undefined;
    if (!gp) return null;
    const d = gp.buttons.map((x) => x.pressed);
    const e = (i: number) => d[i] && !this.navPrev[i];
    const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0;
    const r = { up: e(12) || (ay < -0.6 && !this.navStick.up), down: e(13) || (ay > 0.6 && !this.navStick.down), left: e(14) || (ax < -0.6 && !this.navStick.left), right: e(15) || (ax > 0.6 && !this.navStick.right), ok: e(0), back: e(1) };
    this.navStick = { up: ay < -0.6, down: ay > 0.6, left: ax < -0.6, right: ax > 0.6 }; this.navPrev = d;
    return r;
  }
  private navPrev: boolean[] = []; private navStick = { up: false, down: false, left: false, right: false };

  // ------------------------------------------------------------------ touch
  enableTouch() {
    if (this.touchOn) return;
    this.touchOn = true; document.documentElement.classList.add('nv-touch');
    const ui = document.createElement('div'); ui.id = 'touch-ui'; ui.className = 'tc';
    ui.innerHTML = `
      <div class="tc-zone" id="tc-zone"><div class="tc-base" id="tc-base"><div class="tc-knob" id="tc-knob"></div></div><div class="tc-hint">DRAG TO STEER</div></div>
      <div class="tc-right">
        <button class="tc-btn tc-fire" data-k="Mouse0" aria-label="Fire">FIRE</button>
        <button class="tc-btn tc-boost" data-k="TBoost" aria-label="Afterburner">BOOST</button>
        <button class="tc-btn tc-wpn" data-k="TWpn" aria-label="Next weapon"><span id="tc-wpn-name">CANNON</span></button>
        <button class="tc-btn tc-shield" data-k="KeyF" aria-label="Shield">SHLD</button>
        <button class="tc-btn tc-decoy" data-k="KeyG" aria-label="Decoy">DECOY</button>
        <button class="tc-btn tc-brake" data-k="TBrake" aria-label="Air brake">BRAKE</button>
      </div>
      <button class="tc-pause" id="tc-pause" aria-label="Pause">II</button>`;
    document.body.appendChild(ui); this.touchUi = ui;
    ui.style.display = 'none';
    const zone = ui.querySelector('#tc-zone') as HTMLElement, base = ui.querySelector('#tc-base') as HTMLElement, knob = ui.querySelector('#tc-knob') as HTMLElement;
    zone.addEventListener('pointerdown', (e) => {
      if (this.tStick.id !== -1) return; zone.setPointerCapture(e.pointerId); this.lastDevice = 'touch';
      this.tStick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
      base.style.display = 'block'; base.style.left = e.clientX + 'px'; base.style.top = e.clientY + 'px'; knob.style.transform = 'translate(0,0)';
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.tStick.id) return;
      const R = 62 * this.settings.touchScale;
      let dx = e.clientX - this.tStick.ox, dy = e.clientY - this.tStick.oy; const m = Math.hypot(dx, dy);
      if (m > R) { dx = dx / m * R; dy = dy / m * R; }
      this.tStick.x = dx / R; this.tStick.y = dy / R; knob.style.transform = `translate(${dx}px,${dy}px)`;
    });
    const end = (e: PointerEvent) => { if (e.pointerId !== this.tStick.id) return; this.tStick.id = -1; this.tStick.x = this.tStick.y = 0; base.style.display = 'none'; };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    ui.querySelectorAll<HTMLElement>('.tc-btn').forEach((b) => {
      const k = b.dataset.k!;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); this.tBtn.add(k); this.tPressed.add(k); this.lastDevice = 'touch'; b.classList.add('on'); this.vibrateTouch(8); });
      const up = () => { this.tBtn.delete(k); b.classList.remove('on'); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    });
    (ui.querySelector('#tc-pause') as HTMLElement).addEventListener('pointerdown', (e) => { e.preventDefault(); this.tPressed.add('TPause'); });
    ui.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  showTouch(on: boolean) { const v = on && this.touchOn; if (this.touchUi) this.touchUi.style.display = v ? '' : 'none'; document.body.classList.toggle('tplay', v); }
  setTouchWeapon(name: string) { const el = document.getElementById('tc-wpn-name'); if (el && el.textContent !== name) el.textContent = name; }
  async enableGyro(on: boolean): Promise<boolean> {
    if (!on) { this.gyro.on = false; return true; }
    const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    try { if (D.requestPermission) { const r = await D.requestPermission(); if (r !== 'granted') return false; } } catch { return false; }
    this.gyro.on = true; this.gyro.base = null;
    window.addEventListener('deviceorientation', (e) => {
      if (!this.gyro.on || e.beta == null || e.gamma == null) return;
      if (!this.gyro.base) this.gyro.base = { b: e.beta, g: e.gamma };
      const land = window.innerWidth > window.innerHeight;
      const db = (land ? (e.gamma - this.gyro.base.g) * (screen.orientation?.angle === 270 ? -1 : 1) : e.beta - this.gyro.base.b);
      const dg = land ? e.beta - this.gyro.base.b : e.gamma - this.gyro.base.g;
      this.gyro.p = clamp(db / 30, -1, 1); this.gyro.y = clamp(dg / 30, -1, 1);
    });
    return true;
  }

  // ------------------------------------------------------------------ per-frame poll
  poll(dt: number): Frame {
    const s = this.settings;
    const f = emptyFlightInput();
    const pad = this.readPad();
    const inv = s.invertY ? -1 : 1;
    // mouse: auto-centre the virtual stick when idle (only in locked mode)
    if (this.locked && performance.now() - this.lastMove > 250) { const k = Math.exp(-0.7 * dt); this.aimX *= k; this.aimY *= k; }
    const dzA = 0.035;
    const ax = Math.abs(this.aimX) < dzA ? 0 : this.aimX, ay = Math.abs(this.aimY) < dzA ? 0 : this.aimY;
    let pitch = this.lastDevice === 'kbm' || !pad ? -ay * inv : 0;
    let yaw = this.lastDevice === 'kbm' || !pad ? ax : 0;
    let roll = 0, thr = 0;
    if (this.isBound('rollLeft')) roll -= 1; if (this.isBound('rollRight')) roll += 1;
    if (this.isBound('yawLeft')) yaw -= 1; if (this.isBound('yawRight')) yaw += 1;
    if (this.isBound('pitchUp')) pitch += 1; if (this.isBound('pitchDown')) pitch -= 1;
    if (this.isBound('throttleUp')) thr += 1; if (this.isBound('throttleDown')) thr -= 1;
    let boost = this.isBound('boost'), brake = this.isBound('brake'), fire = this.isBound('fire');
    let shield = this.wasPressed('shield'), decoy = this.wasPressed('decoy'), cycle = this.wasPressed('nextWeapon') ? 1 : 0, select: WeaponId | null = null;
    for (const [k, w] of W_KEYS) if (this.wasPressed(k)) select = w;
    if (this.wheel) { cycle = this.wheel > 0 ? 1 : -1; this.wheel = 0; }
    let pause = this.wasPressed('pause');
    let aimX = ax, aimY = ay;
    if (pad && this.lastDevice === 'pad') {
      yaw = pad.lx; pitch = -pad.ly * inv; roll = pad.rx; thr = -pad.ry * 0.9 + pad.thr;
      fire = fire || pad.fire; brake = brake || pad.brake; boost = boost || pad.boost; shield = shield || pad.shield; decoy = decoy || pad.decoy;
      if (pad.next) cycle = 1; if (pad.prev) cycle = -1; if (pad.cycle) cycle = 1; pause = pause || pad.pause;
      aimX = yaw; aimY = -pitch * inv;
    }
    if (this.touchOn) {
      if (this.lastDevice === 'touch' || this.tStick.id !== -1 || this.tBtn.size) {
        yaw += this.tStick.x; pitch += -this.tStick.y * inv;
        if (this.gyro.on) { pitch += -this.gyro.p * inv; yaw += this.gyro.y; }
        fire = fire || this.tBtn.has('Mouse0'); boost = boost || this.tBtn.has('TBoost'); brake = brake || this.tBtn.has('TBrake');
        shield = shield || this.tPressed.has('KeyF'); decoy = decoy || this.tPressed.has('KeyG'); if (this.tPressed.has('TWpn')) cycle = 1;
        if (this.tPressed.has('TPause')) pause = true;
        if (this.tStick.id !== -1 || this.tBtn.size || this.tPressed.size) { aimX = this.tStick.x; aimY = this.tStick.y; }
        if (!this.keys.size && !pad) thr = (f.throttleDelta = 0);
      }
    }
    f.pitch = clamp(pitch, -1, 1); f.yaw = clamp(yaw, -1, 1); f.roll = clamp(roll, -1, 1); f.throttleDelta = clamp(thr, -1, 1);
    f.boost = boost; f.brake = brake;
    const fr: Frame = {
      flight: f, fire, select, cycle, shield, decoy, assist: s.assist, pause, camera: this.wasPressed('camera'), mute: this.wasPressed('mute'), scoreboard: this.isBound('scoreboard') || !!pad?.score, fps: this.wasPressed('fps'),
      anyPress: this.pressed.size > 0 || !!pad?.any || this.tPressed.size > 0, aimX, aimY,
    };
    this.pressed.clear(); this.tPressed.clear();
    return fr;
  }
  endFrame() { this.pressed.clear(); }
  /** Aim assist: gentle pull of the aim stick toward a target direction (applied by the app). */
  describe(action: string): string {
    return (this.settings.binds[action] ?? []).map(keyName).join(' / ');
  }
}
export function keyName(code: string): string {
  if (code.startsWith('Mouse')) return ['LMB', 'MMB', 'RMB'][+code.slice(5)] ?? code;
  return code.replace('Key', '').replace('Digit', '').replace('Arrow', '').replace('ShiftLeft', 'Shift').replace('ControlLeft', 'Ctrl').replace('Escape', 'Esc');
}
