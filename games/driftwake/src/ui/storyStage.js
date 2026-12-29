/**
 * THE STAGE (lane STORY) -- one thing at a time.
 *
 * The quest banner, the level card, the reward toasts, a lore shard, the Echo,
 * a shrine's prompt and a lesson used to appear on top of each other. Each of
 * them now asks this arbiter, and exactly ONE holds the stage.
 *
 * A PART is { name, rank, long, wants(), may?(combat), cut? }:
 *   rank   smaller goes first (a number, or a function read each pick)
 *   long   something to read. Held back while blows are landing, and until
 *          CALM_S after the last one; hidden and kept if a fight starts.
 *   wants  has it something to show?
 *   cut    may take the stage from a part of larger rank at once (a prompt
 *          for the thing in reach, a Warden's words, a lesson that is urgent)
 * Parts are never told; they look: `stage.on("dialogue")` is true while they
 * hold it, and their clocks run only then.
 *
 * COMBAT is read off the registry's event ring (any blow, either way), the
 * rider's health, and a live Warden.
 *
 * It must update once a frame BEFORE the parts and before registry.endFrame().
 * dt 0 changes nothing. No allocation in update().
 *
 * The SKIP key (teachKeys "skip") belongs to the holder: `part.skip()`.
 *
 * Also owns WHERE: `place()` measures the tracker and the top of the screen
 * and publishes --st-top / --st-w / --st-x / --st-side on the root, so nothing
 * lands on the rider, the tracker or the clock of a trial, at any window size.
 */

import { input as coreInput } from "../core/input.js";
import { onControlsChange } from "../core/bindings.js";
import { hudShown } from "./questTracker.js";
import { anyModalOpen } from "./boonPick.js";
import { skipCode } from "./teachKeys.js";

/** Seconds without a blow before long things may speak. */
export const CALM_S = 3;
/** Breath between two parts. */
export const GAP_S = 0.3;

export class StoryStage {
    /** @param {any} ctx */
    constructor(ctx) {
        this.ctx = ctx;
        this.input = ctx.input || coreInput;
        /** @type {any[]} sorted by nothing: ranks are read live */
        this.parts = [];
        this.holder = null;
        this._gap = 0;
        this._calm = CALM_S;
        this._hp = -1;
        this.combat = false;
        /** Is the play screen up (no menu, modal, panel or cutscene)? */
        this.open = false;
        /** Seconds the present holder has had the stage. */
        this.held = 0;
        this._w = 0; this._h = 0;
        this._bottom = -1;
        this.stats = { grants: 0, cuts: 0, suspends: 0, last: "" };
        ctx.stage = this;
        this._onKey = (e) => {
            if (e.repeat || !e.code || e.code !== skipCode() || this.input.panel) return;
            this.skip();
        };
        this._onSize = () => this.place();
        if (typeof window !== "undefined") {
            window.addEventListener("keydown", this._onKey);
            window.addEventListener("resize", this._onSize);
            onControlsChange(this._onSize);   // the text size moves everything
        }
        if (ctx.bus && ctx.bus.on) {
            ctx.bus.on("run:loaded", () => { this.holder = null; this._calm = CALM_S; this._gap = 0; });
        }
    }

    /** @param {any} part */
    add(part) {
        if (part && part.name && this.parts.indexOf(part) < 0) this.parts.push(part);
        return part;
    }

    /** Does `name` hold the stage, on a screen that shows it? @param {string} name */
    on(name) { return this.open && this.holder !== null && this.holder.name === name; }

    /** The skip key: move whatever holds the stage along. @returns {boolean} */
    skip() {
        const h = this.holder;
        return !!(this.open && h !== null && h.skip && h.skip());
    }

    dispose() {
        if (typeof window === "undefined") return;
        window.removeEventListener("keydown", this._onKey);
        window.removeEventListener("resize", this._onSize);
    }

    /** Seconds since the last blow. */
    get calm() { return this._calm; }

    /** @param {number} dt */
    update(dt) {
        const cine = !!(document.body && document.body.classList.contains("dw-cinematic"));
        this.open = hudShown(this.input, this.ctx.overlay) && !anyModalOpen() && !cine;
        if (!(dt > 0)) return;
        this._readCombat(dt);
        if (!this.open) return;

        const h = this.holder;
        if (h !== null) {
            this.held += dt;
            if (!h.wants()) { this._drop(); return; }
            if (!this._may(h)) {
                this.stats.suspends++;
                if (h.broken) h.broken();        // a fight cut it off
                this._drop();
                return;
            }
            const n = this._best(!h.yields, rankOf(h));
            if (n !== null && n !== h) {
                this.stats.cuts++;
                if (h.broken) h.broken();
                this._take(n);
            }
            return;
        }
        if (this._gap > 0) {
            this._gap -= dt;
            // Something that may cut in does not wait for the breath.
            const n = this._best(true, Infinity);
            if (n !== null) this._take(n);
            return;
        }
        const n = this._best(false, Infinity);
        if (n !== null) this._take(n);
    }

    _drop() { this.holder = null; this._gap = GAP_S; }

    _take(p) {
        this.holder = p;
        this.held = 0;
        this._gap = 0;
        this.stats.grants++;
        this.stats.last = p.name;
        this.place();
        if (p.granted) p.granted();
    }

    _may(p) {
        if (p.may) return p.may(this.combat);
        return !(this.combat && p.long);
    }

    /** Best waiting part of a rank under `than`. @param {boolean} cutOnly */
    _best(cutOnly, than) {
        let best = null, br = than;
        for (let i = 0; i < this.parts.length; i++) {
            const p = this.parts[i];
            if (p === this.holder) continue;
            const r = rankOf(p);
            if (!(r < br)) continue;
            if (cutOnly && !(typeof p.cut === "function" ? p.cut() : p.cut)) continue;
            if (!p.wants() || !this._may(p)) continue;
            best = p; br = r;
        }
        return best;
    }

    _readCombat(dt) {
        const reg = this.ctx.registry, c = this.ctx.character, B = this.ctx.bosses;
        let hit = false;
        if (reg && reg.eventCount > 0) {
            for (let i = 0; i < reg.eventCount; i++) if (reg.evType[i] === 0 || reg.evType[i] === 1) { hit = true; break; }
        }
        if (c && Number.isFinite(c.health)) {
            if (this._hp >= 0 && c.health < this._hp - 0.01) hit = true;
            this._hp = c.health;
        }
        if (B && B.state === "live") hit = true;
        if (hit) this._calm = 0; else if (this._calm < 1e6) this._calm += dt;
        this.combat = this._calm < CALM_S;
    }

    /**
     * Find the clear strip of sky: under the compass, left of the tracker,
     * right of the health bars, above the rider. Event-rate (a grant).
     */
    place() {
        const root = document.documentElement;
        if (!root || !root.style || typeof innerWidth === "undefined") return;
        const W = innerWidth, H = innerHeight;
        const box = (id) => {
            const e = document.getElementById(id);
            const r = e && e.getBoundingClientRect ? e.getBoundingClientRect() : null;
            return r && r.width > 0 && r.height > 0 ? r : null;
        };
        const tr = box("dw-tracker"), hud = box("hud"), cp = box("dw-compass");
        const trial = document.getElementById("wa-trial");
        const boss = !!(document.body && document.body.classList.contains("dw-boss"));
        const running = boss || !!(trial && trial.classList.contains("show"));
        // [M10 FACE] mission top left, life and mana under the rider; on a touch screen the other way round.
        const touch = !!(document.body && document.body.classList.contains("dw-touch"));
        const inL = touch ? hud : tr, inR = touch ? tr : null;
        const left = (inL ? inL.right : 0) + 14;
        const right = (inR ? inR.left : W) - 14;
        let x = W / 2, w = Math.min(560, W - 24), top;
        const under = cp ? cp.bottom + 10 : 40;
        const half = Math.min(W / 2 - left, right - W / 2);
        if (half * 2 >= 420) {
            // Room between the two corners, centred on the screen.
            w = Math.min(560, half * 2);
            top = Math.max(running ? 150 : 84, under);
            if (H < 560) top = Math.max(running ? 100 : 44, under);
        } else if (H >= 560) {
            // A tall narrow window: a full-width strip under both corners.
            top = Math.max(tr ? tr.bottom : 0, touch && hud ? hud.bottom : 0, under) + 10;
        } else {
            // A short window (a phone on its side): the gap between the corners.
            const span = Math.max(240, right - left);
            w = Math.min(560, span);
            x = left + (right - left) / 2;
            top = Math.max(under, 30);
        }
        root.style.setProperty("--st-hud", Math.round((inL ? inL.bottom : 82) + 14) + "px");
        root.style.setProperty("--st-top", Math.round(top) + "px");
        root.style.setProperty("--st-w", Math.round(w) + "px");
        root.style.setProperty("--st-x", Math.round(x) + "px");
        root.style.setProperty("--st-side", Math.round(inR ? inR.bottom + 12 : 22) + "px");
    }
}

function rankOf(p) { return typeof p.rank === "function" ? p.rank() : p.rank; }

/** The frost-glass card every stage part shares. */
export const STAGE_CARD_CSS = `
.st-card {
  position: fixed; left: var(--st-x, 50%); top: var(--st-top, 84px);
  transform: translate(-50%, -6px); box-sizing: border-box;
  max-width: calc(min(var(--st-w, 560px), 100vw - 24px) / var(--dw-ui, 1));
  width: max-content; scale: var(--dw-ui, 1); transform-origin: 0 0;
  z-index: 57; pointer-events: none; text-align: center;
  padding: 11px 24px 13px; border-radius: 10px;
  background: linear-gradient(180deg, rgba(14, 23, 32, 0.80), rgba(8, 13, 19, 0.88));
  border: 1px solid var(--sc-accent, rgba(160, 205, 235, 0.45));
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.45), 0 0 22px rgba(150, 215, 255, 0.12);
  font-family: var(--f-read); color: rgba(240, 248, 253, 0.96);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
  opacity: 0; transition: opacity 90ms ease, transform 90ms ease;
}
.st-card.show { opacity: 1; transition-duration: 220ms; transform: translate(-50%, 0); }
.st-kick { font: 600 12px/1.1 var(--f-read); letter-spacing: 0.2em;
  text-transform: uppercase; color: var(--sc-accent, #a8dcf5); }
.st-title { font: 600 19px/1.25 var(--f-read); margin-top: 6px; text-wrap: balance; }
.st-text { font: 500 13.5px/1.42 var(--f-read); margin-top: 5px;
  color: rgba(220, 237, 247, 0.92); text-wrap: pretty; }
.st-key { display: inline-block; min-width: 14px; padding: 3px 7px; margin: 0 5px 0 2px; border-radius: 5px;
  text-align: center; font: 700 12px/1.1 var(--f-read); color: #e2f5ff;
  border: 1px solid rgba(174, 232, 255, 0.65); background: rgba(120, 190, 230, 0.16);
  box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.35); }
/* The stage's places win over the size rules of index.html, and keep its scale. */
html body #dw-dialogue.staged {
  top: var(--st-top, 84px) !important; bottom: auto !important; transform-origin: 0 0;
  width: calc(min(var(--st-w, 560px), 100vw - 24px) / var(--dw-ui, 1)) !important; }
html body #dw-banner.staged { top: var(--st-top, 84px) !important;
  max-width: calc(min(var(--st-w, 560px), 100vw - 24px) / var(--dw-ui, 1)); }
html body #dw-toasts.staged { top: var(--st-side, 196px) !important; }
html body #dw-banner.staged:not(.show), html body #dw-dialogue.staged:not(.show) { transition-duration: 90ms; }
/* on a phone the thumb's buttons fill the right side: toasts take the middle strip */
html body.dw-touch #dw-toasts.staged { top: var(--st-top, 84px) !important; right: auto; left: var(--st-x, 50%); width: 244px; translate: -50% 0; }
body.dw-contrast .st-card { background: #000; border: 2px solid #fff; }
body.dw-contrast .st-card * { color: #fff; }
@media (max-height: 480px) {
  .st-card { padding: 7px 14px 8px; }
  .st-title { font-size: 15px; margin-top: 4px; }
  .st-text { font-size: 12px; margin-top: 3px; }
}
`;

let _css = false;
export function ensureStageCss() {
    if (_css || typeof document === "undefined") return;
    _css = true;
    const s = document.createElement("style");
    s.id = "dw-stage-css";
    s.textContent = STAGE_CARD_CSS;
    document.head.appendChild(s);
}

/** Put "[key] rest" text into `el`: {name} tokens are filled, `[..]` becomes a
 *  key cap. Event-rate. @param {any} el @param {string} text */
export function writeKeys(el, text) {
    el.textContent = "";
    const parts = String(text).split(/(\[[^\]]+\])/);
    for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (!p) continue;
        if (p[0] === "[" && p.length > 2) {
            const b = document.createElement("span");
            b.className = "st-key";
            b.textContent = p.slice(1, -1);
            el.appendChild(b);
        } else el.appendChild(document.createTextNode(p));
    }
}
