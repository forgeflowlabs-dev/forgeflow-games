/**
 * Keep Crusher — Touch / Mobile Controls
 *
 * One finger (handled by the normal pointer handlers in main.js):
 *   drag over the castle to aim, lift to fire; keep the finger still ~0.2 s to start charging.
 *   Tap during flight = payload ability (or the ⚡ button).
 * Two fingers (handled here): pinch = zoom, drag midpoint = orbit. Starting a two-finger gesture
 * cancels any charge in progress, so a pinch never fires a shot.
 */

export class TouchControls {
  constructor(app) {
    this.app = app;
    this.canvas = app.canvas;
    this.touches = new Map(); // pointerId -> {x, y}
    this.gesture = null; // { dist, midX, midY }
    this.isTouchDevice =
      (typeof window !== 'undefined' &&
        (window.matchMedia?.('(pointer: coarse)')?.matches || 'ontouchstart' in window)) ||
      false;
    if (this.isTouchDevice) document.body.classList.add('touch-ui');

    // Capture phase so we see the 2nd finger before main.js treats it as a new aim press.
    this.canvas.addEventListener('pointerdown', (e) => this._down(e), true);
    window.addEventListener('pointermove', (e) => this._move(e), true);
    window.addEventListener('pointerup', (e) => this._up(e), true);
    window.addEventListener('pointercancel', (e) => this._cancel(e), true);
  }

  _isTouch(e) {
    return e.pointerType === 'touch' || e.pointerType === 'pen';
  }

  _down(e) {
    if (!this._isTouch(e)) return;
    if (!this.isTouchDevice) {
      this.isTouchDevice = true;
      document.body.classList.add('touch-ui');
    }
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    if (this.touches.size >= 2) {
      // Second finger: switch to camera gesture; swallow so main.js does not start a new aim.
      e.stopImmediatePropagation();
      this.app._cancelCharge?.();
      this.app.input.isOrbitDragging = false;
      this.app.input.gestureActive = true;
      this.gesture = this._measure();
    }
  }

  _move(e) {
    if (!this._isTouch(e) || !this.touches.has(e.pointerId)) return;
    const t = this.touches.get(e.pointerId);
    const moved = Math.hypot(e.clientX - t.x, e.clientY - t.y);
    t.x = e.clientX;
    t.y = e.clientY;

    if (this.touches.size >= 2 && this.gesture) {
      e.stopImmediatePropagation();
      const g = this._measure();
      const rig = this.app.sceneRenderer.cameraRig;
      if (this.gesture.dist > 10 && g.dist > 10) rig.pinchZoom(g.dist / this.gesture.dist);
      rig.orbitByDrag((g.midX - this.gesture.midX) * 1.2, (g.midY - this.gesture.midY) * 1.0);
      this.gesture = g;
      return;
    }

    // Single finger aiming: while the finger is still moving, postpone hold-to-charge so dragging
    // to aim never accidentally sweeps the power bar.
    const cs = this.app.chargeState;
    if (cs.lmbDown && !cs.isCharging && moved > 2.5) {
      cs.downAtMs = performance.now();
    }
  }

  _up(e) {
    if (!this._isTouch(e)) return;
    this.touches.delete(e.pointerId);
    if (this.app.input.gestureActive) {
      // Swallow the lift that ends a gesture so it never fires.
      e.stopImmediatePropagation();
      if (this.touches.size === 0) {
        this.app.input.gestureActive = false;
        this.gesture = null;
      } else {
        this.gesture = this._measure();
      }
    }
  }

  _cancel(e) {
    if (!this._isTouch(e)) return;
    this.touches.delete(e.pointerId);
    // OS took the touch (notification, palm rejection...): never fire on a cancelled touch.
    this.app._cancelCharge?.();
    if (this.touches.size === 0) {
      this.app.input.gestureActive = false;
      this.app.input.isOrbitDragging = false;
      this.gesture = null;
    }
  }

  _measure() {
    const pts = Array.from(this.touches.values()).slice(0, 2);
    if (pts.length < 2) return { dist: 0, midX: pts[0]?.x || 0, midY: pts[0]?.y || 0 };
    return {
      dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
      midX: (pts[0].x + pts[1].x) / 2,
      midY: (pts[0].y + pts[1].y) / 2
    };
  }
}
