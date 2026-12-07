// Gamepad support (standard mapping). Like touch.js it only emits the keyboard/mouse events the game already reads.
//   Left stick / D-pad   move (A/D), push up = jump         A (south)   jump / confirm in menus
//   Right stick          aim cursor around the player       RT / R2     use item (mine, swing, place)
//   LT / L2              interact (door, chest, NPC)        RB / LB     next / previous hotbar slot
//   Y (north)            inventory                          Start       pause menu     Back/Select  map
// In inventory/chest/shop screens the left stick drives a pointer: A = click/pick up/place, X = right-click (split), B = close.

const DEAD = 0.28;

export class GamepadControls {
  constructor(game) {
    this.game = game;
    this.pad = null;
    this.keys = {};
    this.prev = {};
    this.aim = { x: 0, y: 0, active: 0 };      // offset from player centre in CSS px
    this.ptr = { x: innerWidth / 2, y: innerHeight / 2 };
    this.mouseDown = [false, false];
    this.cursorEl = document.createElement('div');
    this.cursorEl.style.cssText = 'position:fixed;width:22px;height:22px;margin:-11px 0 0 -11px;border:2px solid #e8d9a0;border-radius:50%;z-index:230;pointer-events:none;display:none;box-shadow:0 0 6px #000;';
    this.cursorEl.innerHTML = '<div style="position:absolute;left:9px;top:9px;width:4px;height:4px;background:#e8d9a0;border-radius:50%"></div>';
    document.body.appendChild(this.cursorEl);
    window.addEventListener('gamepadconnected', (e) => { this.game.announce?.(`Controller connected: ${e.gamepad.id.slice(0, 28)}`); });
    window.addEventListener('gamepaddisconnected', () => { this.release(); this.cursorEl.style.display = 'none'; });
  }

  key(code, down) {
    if (!!this.keys[code] === down) return;
    this.keys[code] = down;
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true, cancelable: true }));
  }
  tap(code) { window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true })); }
  mouse(type, x, y, button = 0) {
    const ev = new MouseEvent(type, { clientX: x, clientY: y, button, buttons: type === 'mouseup' ? 0 : 1 << button, bubbles: true, cancelable: true });
    (type === 'mouseup' ? window : this.game.canvas).dispatchEvent(ev);
  }
  release() {
    for (const k of Object.keys(this.keys)) this.key(k, false);
    for (let b = 0; b < 2; b++) if (this.mouseDown[b]) { this.mouse('mouseup', 0, 0, b === 0 ? 0 : 2); this.mouseDown[b] = false; }
  }

  // called once per rendered frame
  poll() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) if (p && p.connected && p.mapping !== undefined) { pad = p; break; }
    if (!pad) { if (this.pad) { this.release(); this.pad = null; } return; }
    this.pad = pad;
    const b = (i) => !!pad.buttons[i]?.pressed;
    const edge = (name, now) => { const e = now && !this.prev[name]; this.prev[name] = now; return e; };
    const g = this.game, hud = g.hud;
    const lx = pad.axes[0] ?? 0, ly = pad.axes[1] ?? 0, rx = pad.axes[2] ?? 0, ry = pad.axes[3] ?? 0;
    const rt = (pad.buttons[7]?.value ?? 0) > 0.4 || b(7), lt = (pad.buttons[6]?.value ?? 0) > 0.4 || b(6);

    if (edge('start', b(9))) { if (g.hud?.open) hud.toggle(false); else this.tap('Escape'); }
    if (edge('back', b(8))) g.map?.toggleFull(!g.map.full);
    if (g.map?.full) { this.release(); return; }

    // ---------- menu / inventory pointer mode ----------
    if (hud?.open) {
      this.release();
      const sp = 14;
      const mx = Math.abs(lx) > DEAD ? lx : (Math.abs(rx) > DEAD ? rx : 0), my = Math.abs(ly) > DEAD ? ly : (Math.abs(ry) > DEAD ? ry : 0);
      this.ptr.x = Math.max(0, Math.min(innerWidth - 1, this.ptr.x + mx * sp));
      this.ptr.y = Math.max(0, Math.min(innerHeight - 1, this.ptr.y + my * sp));
      this.cursorEl.style.display = 'block';
      this.cursorEl.style.left = this.ptr.x + 'px'; this.cursorEl.style.top = this.ptr.y + 'px';
      const el = document.elementFromPoint(this.ptr.x, this.ptr.y);
      if (mx || my) window.dispatchEvent(new PointerEvent('pointermove', { clientX: this.ptr.x, clientY: this.ptr.y, bubbles: true }));
      if (el && (mx || my)) el.dispatchEvent(new PointerEvent('pointerenter', { clientX: this.ptr.x, clientY: this.ptr.y }));
      const click = (button) => {
        if (!el) return;
        const o = { clientX: this.ptr.x, clientY: this.ptr.y, button, bubbles: true, cancelable: true, pointerType: 'mouse' };
        el.dispatchEvent(new PointerEvent('pointerdown', o));
        el.dispatchEvent(new MouseEvent('mousedown', o));
        window.dispatchEvent(new PointerEvent('pointerup', o));
        if (button === 0) el.click?.();
      };
      if (edge('a', b(0))) click(0);
      if (edge('x', b(2))) click(2);
      if (edge('b', b(1)) || edge('y', b(3))) hud.toggle(false);
      return;
    }
    this.cursorEl.style.display = 'none';
    if (edge('y', b(3))) hud?.toggle(true);

    // ---------- gameplay ----------
    const left = lx < -DEAD || b(14), right = lx > DEAD || b(15);
    this.key('KeyA', left); this.key('KeyD', right);
    this.key('Space', b(0) || ly < -0.7 || b(12));
    this.key('KeyS', ly > 0.75 || b(13));
    this.key('ShiftLeft', b(10));       // L3 = crouch
    if (edge('rb', b(5))) this.hot(1);
    if (edge('lb', b(4))) this.hot(-1);

    // aim: right stick around the player; idle → straight ahead
    const p = g.player, cam = g.camera;
    const k = g.canvas.clientWidth / g.canvas.width;
    const mag = Math.hypot(rx, ry);
    if (mag > DEAD) { this.aim.x = rx / mag * Math.min(1, mag) * 5 * 16; this.aim.y = ry / mag * Math.min(1, mag) * 4 * 16; this.aim.active = 90; }
    else if (this.aim.active > 0) this.aim.active--;
    else { this.aim.x = p.facing * 3.2 * 16; this.aim.y = 4; }
    const [ox, oy] = cam.frameOrigin(1);
    const sx = (p.x + this.aim.x - ox) * cam.zoom * k, sy = (p.py + p.h * 0.45 + this.aim.y - oy) * cam.zoom * k;
    if (rt || lt || mag > DEAD) this.mouse('mousemove', sx, sy);
    this.cursorEl.style.display = mag > DEAD || rt ? 'block' : 'none';
    this.cursorEl.style.left = sx + 'px'; this.cursorEl.style.top = sy + 'px';
    if (rt !== this.mouseDown[0]) { this.mouse(rt ? 'mousedown' : 'mouseup', sx, sy, 0); this.mouseDown[0] = rt; }
    if (lt && !this.mouseDown[1]) { this.mouse('mousedown', sx, sy, 2); this.mouseDown[1] = true; setTimeout(() => { this.mouse('mouseup', sx, sy, 2); }, 60); }
    if (!lt) this.mouseDown[1] = false;
  }

  hot(dir) {
    const inv = this.game.inventory;
    inv.selected = (inv.selected + dir + 10) % 10; inv.changed();
  }
}
