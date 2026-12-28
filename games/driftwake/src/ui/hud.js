/**
 * Health + mana — top-left, the first piece of the combat HUD (owner
 * 2026-08-05: "prepare this game for BATTLE").
 *
 * Reads `controller.health / healthMax / mana / manaMax` every frame and
 * writes two bar fills via scaleX transforms — no layout, no text churn,
 * allocation-free steady frames, same polling contract as `ui/crosshair.js`.
 * Colour language: health is EMBER (the character's trim), mana is FROST
 * (the realm). A denied cast (not enough mana) flashes the mana bar via
 * `flashMana()`, wired from the spell system's cost gate.
 *
 * '#hud' is chrome-hidden by the harness (`_harness/shoot.py`), and like the
 * rest of the play HUD it shows only under pointer lock.
 *
 * WAKE GLASS (lane U, _spec/QUEST_DESIGN.md §4.3 "the HUD shows current Wake
 * Glass beside mana"): a small pill directly under the mana bar, inside
 * '#hud' so it shares the HUD's show/hide and never drifts from the bars.
 * Hidden until `attach({ shop, bus })` hands it the wallet; written on the
 * 'glass:changed' EVENT only (a bump on gains), never polled per frame.
 * (Lane R's `GlassCounter` in ui/shrineMenu.js is the same readout as a
 * standalone element: the integrator constructs ONE of the two.)
 */

import { ensureTheme } from "./theme.js";
import { input } from "../core/input.js";

/** Bar fill quantum: 1/1000 of the ~274 px bar (0.27 px, below a device
 *  pixel), so the transform string is picked from a table instead of built
 *  per frame — mana regen moves the bar every frame. */
const FILL_Q = 1000;
/** `scaleX(q/1000)` strings, built once each on first use. @type {(string|null)[]} */
const FILL_STR = new Array(FILL_Q + 1).fill(null);
/** @param {number} q 0..FILL_Q @returns {string} */
function fillStr(q) {
    let s = FILL_STR[q];
    if (s === null) s = FILL_STR[q] = "scaleX(" + (q / FILL_Q).toFixed(3) + ")";
    return s;
}
/** Integer readout strings 0..NUM_CACHE-1, built once each on first use: the
 *  readouts are compared and written as INTEGERS (lane HUNT
 *  hunt_hud_alloc: the old per-frame `${hp} / ${max}` templates were the
 *  whole 95 B/call of hud.update). @type {(string|null)[]} */
const NUM_CACHE = 4096;
const NUM_STR = new Array(NUM_CACHE).fill(null);
/** @param {number} n integer @returns {string} */
function numStr(n) {
    if (n >= 0 && n < NUM_CACHE) {
        let s = NUM_STR[n];
        if (s === null) s = NUM_STR[n] = String(n);
        return s;
    }
    return String(n);
}

const CSS = `
#hud {
  position: fixed; left: 18px; top: 16px;
  width: 276px;
  z-index: 55;
  pointer-events: none;
  opacity: 0;
  transition: opacity 200ms ease;
}
#hud.show { opacity: 0.95; }

.hud-bar {
  position: relative;
  height: 19px;
  border-radius: 9px;
  margin-bottom: 8px;
  background: linear-gradient(180deg, rgba(10, 16, 22, 0.62), rgba(6, 10, 15, 0.75));
  border: 1px solid rgba(160, 205, 235, 0.26);
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.45), inset 0 1px 3px rgba(0, 0, 0, 0.5);
  overflow: hidden;
}
.hud-fill {
  position: absolute; inset: 1px;
  border-radius: 8px;
  transform-origin: left center;
  transition: transform 120ms ease-out;
}
#hud .hud-health .hud-fill {
  background: linear-gradient(180deg, #e89a66, #b35c33 60%, #8a4426);
  box-shadow: inset 0 1px 2px rgba(255, 220, 190, 0.35);
}
#hud .hud-mana .hud-fill {
  background: linear-gradient(180deg, #a8dcf5, #5d9fc7 60%, #3d7396);
  box-shadow: inset 0 1px 2px rgba(220, 245, 255, 0.4);
}
.hud-val {
  position: absolute; right: 9px; top: 50%;
  transform: translateY(-50%);
  font: 600 12px/1 "Segoe UI", system-ui, sans-serif;
  letter-spacing: 0.03em;
  color: rgba(240, 248, 253, 0.94);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
}

/* A thin frost sheen along the top of each bar sells the glass. */
.hud-bar::after {
  content: "";
  position: absolute; left: 6px; right: 6px; top: 1px; height: 1px;
  background: rgba(230, 245, 255, 0.28);
  border-radius: 1px;
}
.hud-glass {
  display: none; align-items: center; gap: 6px;
  width: max-content; height: 20px; box-sizing: border-box;
  padding: 0 10px 0 8px; margin-top: -1px;
  border-radius: 10px;
  background: linear-gradient(180deg, rgba(10, 16, 22, 0.62), rgba(6, 10, 15, 0.75));
  border: 1px solid rgba(160, 205, 235, 0.26);
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.45);
  font: 600 12px/1 "Segoe UI", system-ui, sans-serif; letter-spacing: 0.03em;
  color: rgba(240, 248, 253, 0.94); text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
  font-variant-numeric: tabular-nums;
}
#hud.glass .hud-glass { display: flex; }
.hud-glass svg {
  width: 11px; height: 13px; fill: rgba(168, 220, 245, 0.18);
  stroke: var(--hud-accent, #a8dcf5); stroke-width: 1.5;
}
.hud-glass .hud-glass-l { color: rgba(205, 228, 244, 0.6); font-weight: 500; }
@keyframes hud-glass-bump { 0% { transform: scale(1.14); border-color: rgba(234, 250, 255, 0.9); } 100% { transform: scale(1); } }
.hud-glass.bump { animation: hud-glass-bump 280ms ease-out; transform-origin: left center; }
@keyframes hud-deny {
  0%, 100% { border-color: rgba(160, 205, 235, 0.26); }
  30%      { border-color: rgba(255, 120, 90, 0.9);
             box-shadow: 0 0 10px rgba(255, 120, 90, 0.4); }
}
#hud .hud-mana.deny { animation: hud-deny 320ms ease; }
`;

export class Hud {
    /** @param {import("../character/controller.js").CharacterController} controller */
    constructor(controller) {
        ensureTheme();
        const style = document.createElement("style");
        style.textContent = CSS;
        document.head.appendChild(style);

        const el = document.createElement("div");
        el.id = "hud";
        el.innerHTML =
            // Readout = "<cur> / <max>" as two text spans, so each half is
            // written from the integer string cache, never concatenated.
            '<div class="hud-bar hud-health"><div class="hud-fill"></div>' +
            '<span class="hud-val"><span class="hud-cur"></span> / <span class="hud-max"></span></span></div>' +
            '<div class="hud-bar hud-mana"><div class="hud-fill"></div>' +
            '<span class="hud-val"><span class="hud-cur"></span> / <span class="hud-max"></span></span></div>' +
            // Lane U: the Wake Glass pill (hidden until a shop is attached).
            '<div class="hud-glass"><svg viewBox="0 0 12 14" aria-hidden="true">' +
            '<path d="M6 1l4.4 2.6v6.8L6 13 1.6 10.4V3.6z"/>' +
            '<path d="M1.6 3.6L6 6.2l4.4-2.6M6 6.2V13" fill="none"/></svg>' +
            '<span class="hud-glass-n">0</span><span class="hud-glass-l">Wake Glass</span></div>';
        document.body.appendChild(el);
        this.el = el;
        this.controller = controller;

        this._healthFill = el.querySelector(".hud-health .hud-fill");
        this._manaFill = el.querySelector(".hud-mana .hud-fill");
        this._manaBar = el.querySelector(".hud-mana");
        this._healthCur = el.querySelector(".hud-health .hud-cur");
        this._healthMax = el.querySelector(".hud-health .hud-max");
        this._manaCur = el.querySelector(".hud-mana .hud-cur");
        this._manaMax = el.querySelector(".hud-mana .hud-max");
        /** Last written integers (-1 = never written). */
        this._hCur = -1; this._hMax = -1;
        this._mCur = -1; this._mMax = -1;

        this.overlay = null;
        this._glassEl = el.querySelector(".hud-glass");
        this._glassN = el.querySelector(".hud-glass-n");
        /** @type {any} lane R's Shop (ctx.shop) once attached. */
        this.shop = null;
        this._glass = -1;
        this._offGlass = null;
        this._show = false;
        /** Last written fill quanta (0..FILL_Q; -1 = never written). */
        this._h = -1;
        this._m = -1;
        // The deny flash clears itself when its CSS animation ends — no
        // per-frame clock read in update().
        this._manaBar.addEventListener("animationend", () => {
            this._manaBar.classList.remove("deny");
        });
    }

    /**
     * @param {{ overlay?: any, shop?: any, bus?: any, accent?: string }} refs
     *   `shop` + `bus` switch the Wake Glass pill on (lane U).
     * @returns {void}
     */
    attach(refs) {
        if (refs.overlay) this.overlay = refs.overlay;
        if (refs.accent) this.el.style.setProperty("--hud-accent", refs.accent);
        if (refs.shop) {
            this.shop = refs.shop;
            this.el.classList.add("glass");
            this._writeGlass(false);
            if (refs.bus && !this._offGlass) {
                this._offGlass = refs.bus.on("glass:changed", (p) => {
                    this._writeGlass(!!(p && p.delta > 0));
                });
            }
        }
    }

    /** The Wake Glass readout, written on the event only.
     *  @param {boolean} bump @returns {void} */
    _writeGlass(bump) {
        const n = this.shop ? this.shop.glass | 0 : 0;
        if (n !== this._glass) {
            this._glass = n;
            this._glassN.textContent = String(n);
        }
        if (bump) {
            this._glassEl.classList.remove("bump");
            void this._glassEl.offsetWidth;
            this._glassEl.classList.add("bump");
        }
    }

    /** Not-enough-mana feedback; called from the spell system's gate. */
    flashMana() {
        this._manaBar.classList.remove("deny");
        void this._manaBar.offsetWidth;
        this._manaBar.classList.add("deny");
    }

    /** One frame. Pure poll; allocates nothing. @returns {void} */
    update() {
        const shell = globalThis.FFG ? globalThis.FFG.shell : null;
        const shellUp = !!(shell && shell.phase !== "playing");
        const panelUp = !!(this.overlay && this.overlay.visible);
        const show = input.locked && !shellUp && !panelUp;
        if (show !== this._show) {
            this._show = show;
            this.el.classList.toggle("show", show);
        }

        // Every compare below is on INTEGERS; a string is only ever picked
        // from a cache, so steady AND regen frames allocate nothing.
        const c = this.controller;
        const hf = c.health / c.healthMax;            // NaN-safe: !(x > 0) -> 0
        const h = hf > 0 ? (hf < 1 ? Math.round(hf * FILL_Q) : FILL_Q) : 0;
        if (h !== this._h) {
            this._h = h;
            this._healthFill.style.transform = fillStr(h);
        }
        const mf = c.mana / c.manaMax;
        const m = mf > 0 ? (mf < 1 ? Math.round(mf * FILL_Q) : FILL_Q) : 0;
        if (m !== this._m) {
            this._m = m;
            this._manaFill.style.transform = fillStr(m);
        }
        // Numeric readouts, written only when the ROUNDED value moves.
        const hc = Math.round(c.health), hm = Math.round(c.healthMax);
        if (hc !== this._hCur) { this._hCur = hc; this._healthCur.textContent = numStr(hc); }
        if (hm !== this._hMax) { this._hMax = hm; this._healthMax.textContent = numStr(hm); }
        const mc = Math.round(c.mana), mm = Math.round(c.manaMax);
        if (mc !== this._mCur) { this._mCur = mc; this._manaCur.textContent = numStr(mc); }
        if (mm !== this._mMax) { this._mMax = mm; this._manaMax.textContent = numStr(mm); }
        // Wake Glass: the event writes it; this integer compare catches a
        // wallet restored by a save load / NEW RUN that emitted no event.
        if (this.shop !== null && (this.shop.glass | 0) !== this._glass) this._writeGlass(false);
    }
}
