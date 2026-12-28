/**
 * AUTO QUALITY: picks the preset for this machine, then keeps the frame rate.
 *
 * Two levers, cheapest look first. The resolution scaler in main.js moves the
 * render scale down to this preset's `floor`; only when it is AT the floor and
 * still slow does this step the preset itself down one rung. It never steps a
 * preset back up while playing (that rebuilds the snow field and is seen), so
 * it cannot flap. What it settled on is remembered for this graphics chip and
 * forgotten after a week, so one busy afternoon does not downgrade a machine
 * for good.
 *
 * Choosing any named quality in Settings switches it off.
 */

import { S, set, applyPreset, PRESETS } from "./settings.js";

const KEY = "driftwake_auto_quality";
const KEEP_MS = 7 * 24 * 3600 * 1000;
const RUNGS = ["performance", "balanced", "high", "ultra"];
/** Lowest render scale the scaler may use before the preset gives way. */
const FLOOR = { performance: 0.5, balanced: 0.7, high: 0.8, ultra: 0.8 };
/** Chosen by hand, `performance` stays at half size. On auto it may climb to this:
 *  an Intel laptop chip holds 48 fps there, and half size is a blur on it. */
const AUTO_TOP = { performance: 0.8 };
const AUTO_START = 0.7;
/** Over 48 so a 50 Hz screen running perfectly is not read as slow. */
const TARGET_FPS = 48;
const OVER = 1.15;
const BAD_WINDOWS = 2;

/** First guess from the graphics chip's name. @param {string} gpu @param {boolean} touch */
export function guessPreset(gpu, touch) {
    const g = String(gpu || "");
    if (/SwiftShader|llvmpipe|Software|Basic Render/i.test(g)) return "performance";
    if (touch || /Mali|Adreno|PowerVR/i.test(g)) return "performance";
    if (/Intel/i.test(g) && !/\bArc\b/i.test(g)) return "balanced";
    if (/Radeon(\(TM\))? (Vega \d+ )?Graphics|Vega \d\b/i.test(g)) return "balanced";
    if (/RTX|Radeon RX [67]|\bM[1-9] (Pro|Max|Ultra)/i.test(g)) return "ultra";
    return "high";
}

export class AutoQuality {
    /** @param {WebGL2RenderingContext} gl */
    constructor(gl) {
        let gpu = "";
        try {
            const x = gl.getExtension("WEBGL_debug_renderer_info");
            gpu = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || "");
        } catch (e) { /* a hidden name is guessed as an average machine */ }
        this.gpu = gpu;
        this.on = false;
        this.touch = false;
        this.floor = 0.5;
        this._bad = 0;
        this.steps = 0;
    }

    /** The player's choice: "auto" or a preset name. @param {string} q */
    choose(q) {
        if (q !== "auto") {
            if (this.on) { set("dynamicResolution", false); this.on = false; }
            this.floor = 0.5;
            if (PRESETS[q]) applyPreset(q);
            return;
        }
        this.on = true;
        this._bad = 0;
        const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
        this.touch = touch;
        this._use(this._remembered() || guessPreset(this.gpu, touch));
        set("dynamicTargetFps", TARGET_FPS);
        set("dynamicResolution", true);
    }

    /**
     * One measured window from the resolution scaler.
     * @param {number} med median frame, ms @param {number} budget ms
     * @returns {boolean} true when the preset changed (the window is spent)
     */
    window(med, budget) {
        if (!this.on) return false;
        const slow = med > budget * OVER && S.resolutionScale <= this.floor + 0.001;
        this._bad = slow ? this._bad + 1 : 0;
        const at = RUNGS.indexOf(S.preset);
        if (this._bad < BAD_WINDOWS || at <= 0) return false;
        this._bad = 0;
        this.steps++;
        this._use(RUNGS[at - 1]);
        try {
            localStorage.setItem(KEY, JSON.stringify({ gpu: this.gpu, preset: S.preset, at: Date.now() }));
        } catch (e) { /* storage denied: it settles again next time */ }
        return true;
    }

    /** The scale the scaler may climb back to: the preset's own. */
    top() {
        const p = PRESETS[S.preset];
        if (!this.on || !p) return 1;
        return AUTO_TOP[S.preset] || (p.resolutionScale === undefined ? 1 : p.resolutionScale);
    }

    /** Canvas scale while the picture size is being tuned: the ladder's rung (tenths)
     *  at or above `top()`, which is as high as the scaler climbs. */
    canvasScale() {
        return Math.min(1, Math.ceil(this.top() * 10 - 0.001) / 10);
    }

    /** @param {string} name */
    _use(name) {
        this.floor = FLOOR[name];
        if (S.preset !== name) applyPreset(name);
        if (name === "performance") {
            set("sharpen", true);          // 0.3 ms, and the picture is upscaled
            // A phone starts at half size and earns more.
            if (!this.touch) set("resolutionScale", AUTO_START);
        }
    }

    /** @returns {string|null} */
    _remembered() {
        try {
            const b = JSON.parse(localStorage.getItem(KEY) || "null");
            if (b && b.gpu === this.gpu && RUNGS.indexOf(b.preset) >= 0 && Date.now() - b.at < KEEP_MS) return b.preset;
        } catch (e) { /* unreadable: guess again */ }
        return null;
    }
}
