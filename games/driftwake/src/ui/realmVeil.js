/**
 * REALM VEIL: what you see while one shard becomes another.
 *
 * A crossing re-bakes the ground, the sky and thirty bodies, and part of that
 * holds the page for seconds. A held frame of the old realm reads as a crash.
 * This closes a storm of the NEXT realm's colour over the picture first, says
 * where you are going, and opens again only once the new world has really been
 * drawn for a few frames.
 *
 * The drift is a CSS transform animation, which the browser runs off the main
 * thread, so it keeps moving while the page is held.
 */

const LOOK = {
    cold: { a: "#dfeaf4", b: "#8fb0cb", ink: "#10222f", line: "The Cold remembers every step." },
    sand: { a: "#e8cf9f", b: "#a9793f", ink: "#2d1a08", line: "The Sand keeps what the wind forgets." },
    ash: { a: "#5a3a30", b: "#180d0b", ink: "#ffd9b8", line: "The Ash is still warm underneath." },
};
const CLOSE_MS = 420;
const OPEN_MS = 900;
/** New-world frames that must land before the veil lifts. */
const SETTLE_FRAMES = 6;

const CSS = `
#dw-veil { position: fixed; inset: 0; z-index: 88; pointer-events: none; opacity: 0;
  visibility: hidden; overflow: hidden; transition: opacity ${OPEN_MS}ms ease-in, visibility 0s ${OPEN_MS}ms;
  background: radial-gradient(ellipse at 50% 60%, var(--va), var(--vb)); }
#dw-veil.on { opacity: 1; visibility: visible; transition: opacity ${CLOSE_MS}ms ease-out, visibility 0s; }
#dw-veil i { position: absolute; inset: -40% -60%; opacity: .34; will-change: transform;
  background: repeating-linear-gradient(101deg, transparent 0 46px, var(--va) 74px, transparent 120px 190px);
  filter: blur(14px); animation: dw-veil-a 5s linear infinite; }
#dw-veil i + i { opacity: .22; animation-duration: 3.1s;
  background: repeating-linear-gradient(97deg, transparent 0 90px, var(--va) 128px, transparent 170px 310px); }
#dw-veil div { position: absolute; left: 0; right: 0; top: 42%; text-align: center; color: var(--vi);
  font-family: "Segoe UI", system-ui, sans-serif; }
#dw-veil b { display: block; font-weight: 300; font-size: clamp(26px, 4.4vw, 58px); letter-spacing: .16em; }
#dw-veil span { display: block; margin-top: 14px; font-size: clamp(14px, 1.4vw, 19px); opacity: .85; }
@keyframes dw-veil-a { from { transform: translate3d(-20%, 0, 0); } to { transform: translate3d(20%, 0, 0); } }
@media (prefers-reduced-motion: reduce) { #dw-veil i { animation: none; } }
`;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** A painted frame, or 250 ms when the tab is hidden and paints none. */
const frame = () => new Promise((r) => {
    let done = false;
    const go = () => { if (!done) { done = true; r(); } };
    requestAnimationFrame(go);
    setTimeout(go, 250);
});

export class RealmVeil {
    constructor() {
        const st = document.createElement("style");
        st.textContent = CSS;
        document.head.appendChild(st);
        const el = document.createElement("div");
        el.id = "dw-veil";
        el.innerHTML = "<i></i><i></i><div><b></b><span></span></div>";
        document.body.appendChild(el);
        this.el = el;
        this._name = el.querySelector("b");
        this._line = el.querySelector("span");
        /** Crossings in flight: a second one keeps the veil shut. */
        this._holds = 0;
        this.crossings = 0;
    }

    /**
     * Close, run the crossing behind it, open on the new world.
     * @template T
     * @param {string} token @param {string} label @param {() => Promise<T>} work
     * @returns {Promise<T>}
     */
    async cover(token, label, work) {
        const L = LOOK[token] || LOOK.cold;
        const s = this.el.style;
        s.setProperty("--va", L.a); s.setProperty("--vb", L.b); s.setProperty("--vi", L.ink);
        this._name.textContent = label;
        this._line.textContent = L.line;
        this._holds++;
        this.crossings++;
        this.el.classList.add("on");
        try {
            await wait(CLOSE_MS + 40);
            return await work();
        } finally {
            for (let i = 0; i < SETTLE_FRAMES; i++) await frame();
            if (--this._holds === 0) this.el.classList.remove("on");
        }
    }
}
