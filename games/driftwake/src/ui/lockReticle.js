/**
 * The lock reticle: four frost brackets that sit ON the held body, and a
 * fainter pair of ticks on the body soft aim has chosen. World-anchored DOM,
 * the `enemybars.js` precedent. Hides with the rest of the HUD.
 */

import * as THREE from "three";
import { input } from "../core/input.js";

const _v = new THREE.Vector3();
const _pt = new Float32Array(3);

const CSS = `
#lockret { position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 58;
  pointer-events: none; opacity: 0; transition: opacity 120ms ease; will-change: transform; }
#lockret.on { opacity: 1; }
#lockret.soft { opacity: .5; }
#lockret i { position: absolute; width: 11px; height: 11px; box-sizing: border-box;
  border: 2px solid var(--accent, #9fd8f5);
  filter: drop-shadow(0 0 2px rgba(0,0,0,.95)) drop-shadow(0 0 5px rgba(140,215,255,.55));
  transition: transform 140ms cubic-bezier(.3,0,.2,1); }
#lockret i:nth-child(1) { left: -11px; top: -11px; border-right: 0; border-bottom: 0;
  transform: translate(calc(var(--s) * -1px), calc(var(--s) * -1px)); }
#lockret i:nth-child(2) { left: 0; top: -11px; border-left: 0; border-bottom: 0;
  transform: translate(calc(var(--s) * 1px), calc(var(--s) * -1px)); }
#lockret i:nth-child(3) { left: -11px; top: 0; border-right: 0; border-top: 0;
  transform: translate(calc(var(--s) * -1px), calc(var(--s) * 1px)); }
#lockret i:nth-child(4) { left: 0; top: 0; border-left: 0; border-top: 0;
  transform: translate(calc(var(--s) * 1px), calc(var(--s) * 1px)); }
#lockret.soft i:nth-child(1), #lockret.soft i:nth-child(4) { display: none; }
#lockret.weak i { border-color: #ffd27a;
  filter: drop-shadow(0 0 2px rgba(0,0,0,.95)) drop-shadow(0 0 7px rgba(255,190,90,.8)); }
`;

export class LockReticle {
    /** @param {any} lockOn @param {any} rig @param {any} registry */
    constructor(lockOn, rig, registry) {
        this.lockOn = lockOn;
        this.rig = rig;
        this.registry = registry;
        this._cls = "";
        this._s = -1;
        this.overlay = null;
        if (typeof document === "undefined") { this.el = null; return; }
        const st = document.createElement("style");
        st.textContent = CSS;
        document.head.appendChild(st);
        this.el = document.createElement("div");
        this.el.id = "lockret";
        this.el.setAttribute("aria-hidden", "true");
        for (let i = 0; i < 4; i++) this.el.appendChild(document.createElement("i"));
        document.body.appendChild(this.el);
    }

    /** @param {{overlay?:any}} o */
    attach(o) { this.overlay = o.overlay || null; }

    _class(c) {
        if (c === this._cls) return;
        this._cls = c;
        this.el.className = c;
    }

    /** After `drawFrame()`: the camera matrices are this frame's. */
    update() {
        if (!this.el) return;
        const L = this.lockOn;
        const id = L.aimId;
        const shell = globalThis.FFG ? globalThis.FFG.shell : null;
        const s = id >= 0 ? this.registry.slot(id) : -1;
        // (a staged scene or a card has the screen: the marks are not in the picture)
        if (s < 0 || input.panel || !L.pointOf(id, _pt) || (this.overlay && this.overlay.visible) ||
            (shell && shell.phase !== "playing")) { this._class(""); return; }
        const cam = this.rig.camera;
        _v.set(_pt[0], _pt[1], _pt[2]).project(cam);
        if (_v.z > 1 || Math.abs(_v.x) > 1.05 || Math.abs(_v.y) > 1.05) {
            this._class(""); return;
        }
        const w = innerWidth, h = innerHeight;
        const x = (_v.x * 0.5 + 0.5) * w, y = (0.5 - _v.y * 0.5) * h;
        // Bracket gap from the body's own size on screen.
        const d = Math.hypot(_pt[0] - cam.position.x, _pt[1] - cam.position.y,
            _pt[2] - cam.position.z) || 1;
        const weak = L.focus.has(id);
        const m = weak ? 0.5 : Math.max(this.registry.radius[s], this.registry.height[s] * 0.3);
        const px = m / d / Math.tan(cam.fov * Math.PI / 360) * h * 0.5;
        const g = Math.round(Math.min(90, Math.max(9, px)));
        if (g !== this._s) { this._s = g; this.el.style.setProperty("--s", String(g)); }
        this.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        this._class(L.active ? (weak ? "on weak" : "on") : "soft");
    }
}
