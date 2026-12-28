/**
 * THE JOURNEYS ON SCREEN (lane CAMPAIGN): the small panel over the spell bar
 * while an activity runs, the two-card choice at a journey's end, and the lines
 * that pass during the ending's flight. The tracker and the journal draw the
 * rest from `quests.journeys`.
 */
import { S as CoreS } from "../core/settings.js";
import { ACT_PANEL, JOURNEY_UI } from "./journeysText.js";
import { hudShown, fill } from "../ui/questTracker.js";
import { ensureRewardsCss, modalOpen, modalClose, anyModalOpen, esc } from "../ui/boonPick.js";

const CSS = `
#dw-act { position: fixed; left: 50%; bottom: 128px; transform: translate(-50%, 6px); scale: var(--dw-ui, 1);
  transform-origin: 0 100%; z-index: 55; pointer-events: none; width: 330px; max-width: calc(100vw - 24px); box-sizing: border-box;
  padding: 9px 16px 11px; border-radius: 10px; text-align: center; opacity: 0; transition: opacity 200ms ease, transform 200ms ease;
  background: linear-gradient(180deg, rgba(14,22,30,.66), rgba(8,13,19,.78)); border: 1px solid rgba(160,205,235,.24);
  box-shadow: 0 6px 20px rgba(0,0,0,.4); color: rgba(240,248,253,.95); text-shadow: 0 1px 2px rgba(0,0,0,.95);
  font-family: "Segoe UI", system-ui, sans-serif; --ja: #a8dcf5; }
#dw-act.show { opacity: 1; transform: translate(-50%, 0); }
#dw-act .ja-top { display: flex; justify-content: space-between; align-items: baseline; }
#dw-act .ja-name { font: 600 12px/1.2 "Segoe UI", system-ui, sans-serif; letter-spacing: .14em; text-transform: uppercase; color: var(--ja); }
#dw-act .ja-num { font: 700 15px/1.2 "Segoe UI", system-ui, sans-serif; font-variant-numeric: tabular-nums; }
#dw-act .ja-bar { height: 7px; margin: 7px 0 6px; border-radius: 4px; background: rgba(120,170,205,.2); overflow: hidden; }
#dw-act .ja-fill { height: 100%; width: 100%; transform-origin: 0 50%; transform: scaleX(0); border-radius: 4px; background: var(--ja); }
#dw-act .ja-help { font: 500 13.5px/1.3 "Segoe UI", system-ui, sans-serif; }
#dw-act.bad { border-color: rgba(255,168,120,.75); }
#dw-act.bad .ja-fill { background: #ffab78; }
#dw-act.bad .ja-help { color: #ffd0ae; font-weight: 600; }
body.dw-contrast #dw-act { background: #000; border: 2px solid #fff; }
body.dw-contrast #dw-act * { color: #fff; }
@media (max-height: 520px) { #dw-act { bottom: 84px; width: 270px; padding: 6px 12px 7px; } #dw-act .ja-help { font-size: 12px; } }
#dw-journeypick .dwr-panel { max-width: 680px; max-height: calc(100vh - 24px); overflow-y: auto; box-sizing: border-box; }
#dw-journeypick .dwr-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
#dw-journeypick .dwr-card { width: auto; min-width: 0; min-height: 0; }
@media (max-width: 520px) { #dw-journeypick .dwr-cards { grid-template-columns: 1fr; } }
@media (max-height: 600px) { #dw-journeypick .dwr-panel { padding-top: 16px; padding-bottom: 14px; } }
#dw-journeypick .dwr-title { margin-bottom: 6px; }
#dw-journeypick .jp-ask { font: 400 14px/1.45 "Segoe UI", system-ui, sans-serif; color: rgba(220,237,247,.86); margin: 0 0 16px; }
#dw-journeypick .dwr-cflav { font-style: normal; font-size: 13.5px; color: rgba(225,240,250,.88); }
#dw-journeypick .dwr-ceff { margin: 12px 0 0; font-size: 13px; }
#dw-jend { position: fixed; left: 50%; top: 85.7vh; transform: translateX(-50%); z-index: 96; pointer-events: none;
  width: min(760px, 92vw); text-align: center; opacity: 0; transition: opacity 900ms ease; font-family: "Segoe UI", system-ui, sans-serif;
  color: #f3f9fd; text-shadow: 0 1px 3px rgba(0,0,0,.95), 0 0 16px rgba(0,0,0,.6); }
#dw-jend.show { opacity: 1; }
#dw-jend b { display: block; font: 600 12px/1 "Segoe UI", system-ui, sans-serif; letter-spacing: .08em; margin-bottom: 7px; }
#dw-jend span { font: 400 clamp(16px, 1.8vw, 25px)/1.34 "Segoe UI", system-ui, sans-serif; }
`;
let _css = false;
function ensureCss() {
    if (_css || typeof document === "undefined") return;
    _css = true;
    const s = document.createElement("style");
    s.id = "dw-journeys-css"; s.textContent = CSS;
    document.head.appendChild(s);
}

export class ActPanel {
    constructor(ctx) {
        ensureCss();
        this.ctx = ctx;
        const el = this.el = document.createElement("div");
        el.id = "dw-act";
        el.innerHTML = '<div class="ja-top"><span class="ja-name"></span><span class="ja-num"></span></div>' +
            '<div class="ja-bar"><div class="ja-fill"></div></div><div class="ja-help"></div>';
        document.body.appendChild(el);
        this._name = el.querySelector(".ja-name"); this._num = el.querySelector(".ja-num");
        this._fill = el.querySelector(".ja-fill"); this._help = el.querySelector(".ja-help");
        this._show = false; this._bad = false; this._m = -1; this._n = ""; this._h = ""; this._c = -1; this._hv = -1;
        this._last = 0;
    }

    /** @param {number} dt @param {any} acts @param {string} tint */
    update(dt, acts, tint) {
        const show = acts.on && acts.phase === "live" && hudShown(this.ctx.input, this.ctx.overlay);
        if (show !== this._show) { this._show = show; this.el.classList.toggle("show", show); }
        if (!show) return;
        const P = ACT_PANEL[acts.kind], down = acts.kind === "carry" && !acts.it.held;
        if (this._n !== P.name) { this._n = P.name; this._name.textContent = P.name; this.el.style.setProperty("--ja", tint); }
        const h = down ? ACT_PANEL.fetch : acts.bad ? P.bad : P.help;
        if (h !== this._h) { this._h = h; this._help.textContent = h; }
        const bad = acts.bad || down;
        if (bad !== this._bad) { this._bad = bad; this.el.classList.toggle("bad", bad); }
        const m = Math.round(acts.meter * 200);
        if (m !== this._m) { this._m = m; this._fill.style.transform = "scaleX(" + m / 200 + ")"; }
        const sec = acts.clock >= 0 ? Math.ceil(acts.clock) : -1, have = acts.need > 1 ? acts.have * 10 + acts.need : -1;
        if (sec !== this._c || have !== this._hv) {
            this._c = sec; this._hv = have;
            this._num.textContent = (have >= 0 ? acts.have + " / " + acts.need : "") + (have >= 0 && sec >= 0 ? " \u00b7 " : "") + (sec >= 0 ? sec + " s" : "");
        }
    }
}

export class ChoicePick {
    constructor(ctx) {
        ensureCss(); ensureRewardsCss();
        this.ctx = ctx; this.S = ctx.S || CoreS;
        const el = this.el = document.createElement("div");
        el.id = "dw-journeypick"; el.className = "dwr-modal";
        el.innerHTML = '<div class="dwr-scrim"></div><div class="dwr-panel"><div class="dwr-kicker"></div><div class="dwr-title"></div>' +
            '<div class="jp-ask"></div><div class="dwr-cards"></div><div class="dwr-foot"></div></div>';
        document.body.appendChild(el);
        this.isOpen = false; this.sel = 0; this._opts = []; this._then = null;
        this._onKey = (e) => this._key(e);
        el.addEventListener("click", (e) => {
            const c = e.target && e.target.closest ? e.target.closest(".dwr-card") : null;
            if (c) this.take(+c.dataset.pick);
        });
        el.addEventListener("mousemove", (e) => {
            const c = e.target && e.target.closest ? e.target.closest(".dwr-card") : null;
            if (c) this._select(+c.dataset.pick);
        });
    }

    /** May a question be put now? */
    free() {
        const sh = globalThis.FFG ? globalThis.FFG.shell : null, ov = this.ctx.overlay, inp = this.ctx.input;
        return !this.isOpen && !anyModalOpen() && !(sh && sh.phase !== "playing") && !(ov && ov.visible) && !(inp && inp.panel);
    }

    /** @param {any} j the journey @param {any} part its choice part @param {(id:string|null)=>void} then */
    open(j, part, then) {
        if (!this.free()) return false;
        this._opts = part.options; this._then = then; this.sel = 0; this.isOpen = true;
        const q = (s) => this.el.querySelector(s);
        this.el.style.setProperty("--dwr-accent", j.tint);
        q(".dwr-kicker").textContent = j.name + " · " + j.title;
        q(".dwr-title").textContent = part.ask;
        q(".jp-ask").textContent = JOURNEY_UI.choosing;
        q(".dwr-cards").innerHTML = part.options.map((o, i) => '<button class="dwr-card" data-pick="' + i + '"><span class="dwr-key">' + (i + 1) + "</span>" +
            '<div class="dwr-cname">' + esc(o.name) + '</div><div class="dwr-cflav" style="margin-top:9px">' + esc(o.say) + "</div>" +
            '<div class="dwr-ceff">' + esc(o.reward) + "<br>" + esc(o.effect) + "</div></button>").join("");
        q(".dwr-foot").textContent = JOURNEY_UI.pick + " · " + JOURNEY_UI.later;
        this._cards = this.el.querySelectorAll(".dwr-card");
        this._select(0, true);
        this.el.classList.add("open");
        modalOpen(this.S);
        window.addEventListener("keydown", this._onKey, true);
        return true;
    }

    _select(i, force) {
        if (i === this.sel && !force) return;
        this.sel = i;
        for (let k = 0; k < this._cards.length; k++) this._cards[k].classList.toggle("sel", k === i);
    }

    _key(e) {
        const c = e.code;
        if (/^F\d+$/.test(c) || c === "Backquote") return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.repeat) return;
        if (c === "ArrowLeft" || c === "KeyA") this._select(0);
        else if (c === "ArrowRight" || c === "KeyD") this._select(1);
        else if (c === "Digit1" || c === "Numpad1") this._select(0);
        else if (c === "Digit2" || c === "Numpad2") this._select(1);
        else if (c === "Enter" || c === "NumpadEnter") this.take(this.sel);
        else if (c === "Escape") this.take(-1);
    }

    /** @param {number} i -1 = later */
    take(i) {
        if (!this.isOpen) return;
        this.isOpen = false;
        this.el.classList.remove("open");
        window.removeEventListener("keydown", this._onKey, true);
        modalClose(this.S);
        const f = this._then; this._then = null;
        if (f) f(i < 0 ? null : this._opts[i].id);
    }
}

/** One sentence at a time under the ending's flight. */
export class FarewellLine {
    constructor() {
        ensureCss();
        const el = this.el = document.createElement("div");
        el.id = "dw-jend";
        el.innerHTML = "<b></b><span></span>";
        document.body.appendChild(el);
        this._k = null;
    }

    /** @param {string|null} who @param {string} [line] @param {string} [tint] */
    say(who, line, tint) {
        if (who === this._k) return;
        this._k = who;
        this.el.classList.toggle("show", !!who);
        if (!who) return;
        this.el.querySelector("b").textContent = who; this.el.querySelector("b").style.color = tint;
        this.el.querySelector("span").textContent = line;
    }
}

export { fill };
