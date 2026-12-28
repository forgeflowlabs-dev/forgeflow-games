/**
 * THE FRAME A SCENE IS SHOWN IN [M8 SCENES]: bars, subtitles with the
 * speaker's name, a title, a place name, and the fade between places.
 * DOM only; every write is an edge, so a steady frame touches nothing.
 */

import { device } from "../core/bindings.js";

const FONT = '"Segoe UI", system-ui, sans-serif';
const CSS = `
#dw-scene { position: fixed; inset: 0; z-index: 94; display: none; pointer-events: none; color: #f2f8fc; font-family: ${FONT}; }
#dw-scene.open { display: block; }
#dw-scene .sc-bar { position: absolute; left: 0; right: 0; height: var(--bar, 11vh); background: #020406;
  transition: transform 620ms cubic-bezier(.2,.7,.2,1); }
#dw-scene .sc-bar.t { top: 0; transform: translateY(-101%); }
#dw-scene .sc-bar.b { bottom: 0; height: var(--low, 16vh); transform: translateY(101%); }
#dw-scene.letter .sc-bar { transform: none; }
body.dw-cinematic #dw-boss .bi-say, body.dw-cinematic .st-card { visibility: hidden; }
#dw-scene .sc-black { position: absolute; inset: 0; background: #020406; opacity: 0; }
#dw-scene .sc-sub { position: absolute; left: 50%; top: calc(100% - var(--low, 16vh) + 1.7vh); transform: translateX(-50%);
  width: max-content; max-width: min(1080px, 74vw); text-align: center; opacity: 0; transition: opacity 320ms ease; }
#dw-scene .sc-sub.on { opacity: 1; }
#dw-scene .sc-who { font: 600 13px/1 ${FONT}; letter-spacing: .08em; margin-bottom: 7px; color: var(--tint, #bfe6ff);
  text-shadow: 0 1px 6px rgba(0,0,0,.95), 0 0 2px rgba(0,0,0,.9); }
#dw-scene .sc-who:empty { display: none; }
#dw-scene .sc-text { font: 400 clamp(17px, 1.8vw, 25px)/1.34 ${FONT}; text-wrap: balance;
  text-shadow: 0 1px 3px rgba(0,0,0,.95), 0 2px 16px rgba(0,0,0,.85); }
#dw-scene .sc-title { position: absolute; left: 0; right: 0; top: 17%; text-align: center; opacity: 0;
  font: 400 clamp(40px, 9.4vw, 132px)/1 var(--f-book, ${FONT}); letter-spacing: .20em; text-indent: .20em; color: #f8fcff;
  text-shadow: 0 0 46px rgba(130, 210, 250, .55), 0 3px 22px rgba(3, 12, 22, .75);
  transition: opacity 1300ms ease, letter-spacing 5200ms cubic-bezier(.1,.6,.2,1); }
#dw-scene .sc-title.on { opacity: 1; letter-spacing: .27em; }
#dw-scene .sc-place { position: absolute; left: 7vw; bottom: calc(var(--low, 16vh) + 6vh); opacity: 0; transition: opacity 800ms ease; }
#dw-scene .sc-place.on { opacity: 1; }
#dw-scene .sc-place b { display: block; font: 400 clamp(28px, 4.8vw, 62px)/1.05 var(--f-book, ${FONT}); text-shadow: 0 2px 20px rgba(0,0,0,.8); }
#dw-scene .sc-place i { display: block; margin-top: 8px; font: 400 clamp(14px, 1.4vw, 18px)/1.2 ${FONT}; color: var(--tint, #bfe6ff);
  text-shadow: 0 1px 8px rgba(0,0,0,.95); }
#dw-scene .sc-skip { position: absolute; left: calc(22px + env(safe-area-inset-left)); bottom: 14px;
  font: 500 12px/1 ${FONT}; color: rgba(214, 232, 244, .62); opacity: 0; transition: opacity 600ms ease; }
#dw-scene .sc-skip.on { opacity: 1; }
@media (max-height: 460px) { #dw-scene { --bar: 8vh; --low: 19vh; } #dw-scene .sc-who { font-size: 12px; margin-bottom: 5px; }
  #dw-scene .sc-text { font-size: 16px; } #dw-scene .sc-place { bottom: calc(var(--low) + 6vh); } }
@media (max-aspect-ratio: 1/1) { #dw-scene { --low: 19vh; } #dw-scene .sc-sub { max-width: 90vw; } }
@media (prefers-reduced-motion: reduce) { #dw-scene .sc-bar { transition: none; } #dw-scene .sc-title { transition: opacity 600ms ease; letter-spacing: .24em; } }
`;

const css = (c) => "rgb(" + c.map((v) => Math.round(Math.min(1, 0.45 + 0.55 * Math.sqrt(Math.max(0, v))) * 255)).join(",") + ")";

export class SceneStage {
    constructor() {
        const st = document.createElement("style");
        st.textContent = CSS;
        document.head.appendChild(st);
        const el = document.createElement("div");
        el.id = "dw-scene";
        el.innerHTML = '<div class="sc-black"></div><div class="sc-title"></div>' +
            '<div class="sc-place"><b></b><i></i></div><div class="sc-bar t"></div><div class="sc-bar b"></div>' +
            '<div class="sc-sub" role="status" aria-live="polite"><div class="sc-who"></div><div class="sc-text"></div></div>' +
            '<div class="sc-skip">Any key: skip</div>';
        document.body.appendChild(el);
        this.el = el;
        const q = (s) => el.querySelector(s);
        this._black = q(".sc-black"); this._title = q(".sc-title"); this._place = q(".sc-place");
        this._sub = q(".sc-sub"); this._who = q(".sc-who"); this._text = q(".sc-text"); this._skip = q(".sc-skip");
        this._b = -1;
        /** Told when somebody in a scene speaks: (name). */
        this.onLine = null;
    }

    open(letter) {
        this.el.classList.add("open");
        void this.el.offsetWidth;          // so the bars travel instead of appearing
        this.el.classList.toggle("letter", letter !== false);
        document.body.classList.add("dw-cinematic");
        const touch = device.kind === "touch" || (globalThis.matchMedia && matchMedia("(pointer: coarse)").matches);
        this._skip.textContent = touch ? "Tap: skip" : device.kind === "pad" ? "Any button: skip" : "Any key: skip";
    }

    /** Bars out; the box itself goes when they have left. */
    close(now) {
        this.sub(null); this.title(""); this.place(null); this.skip(false);
        this.el.classList.remove("letter");
        document.body.classList.remove("dw-cinematic");
        if (now) this.hide();
    }

    hide() { this.el.classList.remove("open"); this.black(0); }

    /** @param {string|null} text */
    sub(text, who, tint) {
        if (!text) { this._sub.classList.remove("on"); return; }
        if (this.onLine && who && text !== this._text.textContent) this.onLine(who);
        this._who.textContent = who || "";
        this._text.textContent = text;
        if (tint) this._sub.style.setProperty("--tint", css(tint));
        this._sub.classList.add("on");
    }

    title(text) { if (text) this._title.textContent = text; this._title.classList.toggle("on", !!text); }

    place(name, under, tint) {
        if (name) {
            this._place.firstChild.textContent = name;
            this._place.lastChild.textContent = under || "";
            if (tint) this._place.style.setProperty("--tint", css(tint));
        }
        this._place.classList.toggle("on", !!name);
    }

    skip(on) { this._skip.classList.toggle("on", !!on); }

    /** @param {number} k 0..1 */
    black(k) {
        const v = Math.round(k * 50) / 50;
        if (v === this._b) return;
        this._b = v;
        this._black.style.opacity = String(v);
    }

    dispose() { this.el.remove(); }
}
