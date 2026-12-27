/**
 * FLOW: a slim line over the spell bar, there only while the rider has speed
 * stored (character/controller.js FLOW_DV). It flares on a clean landing.
 */
const CSS = `
#dw-flow { position: fixed; left: 50%; bottom: 112px; width: 168px; height: 3px; margin-left: -84px;
  z-index: 21; opacity: 0; transition: opacity 260ms ease; pointer-events: none; border-radius: 2px;
  background: rgba(8, 16, 26, 0.5); }
#dw-flow.on { opacity: 1; }
body.dw-hud-off #dw-flow { opacity: 0; }
#dw-flow i { display: block; height: 100%; border-radius: 2px; transform-origin: 50% 50%; transform: scaleX(0);
  background: linear-gradient(90deg, rgba(160, 220, 250, 0.35), #eafaff 50%, rgba(160, 220, 250, 0.35)); }
#dw-flow.hit i { animation: dw-flow-hit 520ms ease-out; }
@keyframes dw-flow-hit { 0% { filter: brightness(2.2); box-shadow: 0 0 18px 3px rgba(190, 236, 255, 0.95); }
  100% { filter: none; box-shadow: 0 0 0 0 rgba(190, 236, 255, 0); } }
@media (prefers-reduced-motion: reduce) { #dw-flow.hit i { animation: none; } }
`;

export class FlowMeter {
    /** @param {any} ctx */
    constructor(ctx) {
        this.c = ctx.character;
        const s = document.createElement("style");
        s.textContent = CSS;
        document.head.appendChild(s);
        const el = document.createElement("div");
        el.id = "dw-flow";
        this.bar = document.createElement("i");
        el.appendChild(this.bar);
        document.body.appendChild(el);
        this.el = el;
        this._on = false;
        this._q = 0;
        this._hit = 0;
    }

    /** @param {number} dt game clock: 0 while paused, and a paused game shows no bar */
    update(dt) {
        const f = this.c.flow;
        const on = dt > 0 && this.c.surf > 0.5 && f > 0.04;
        if (on !== this._on) { this._on = on; this.el.classList.toggle("on", on); }
        const q = Math.round(f * 60);
        if (q !== this._q) { this._q = q; this.bar.style.transform = "scaleX(" + q / 60 + ")"; }
        if (this._hit > 0) { this._hit -= dt; if (this._hit <= 0) this.el.classList.remove("hit"); }
        if (this.c.cleanLand && dt > 0) { this._hit = 0.55; this.el.classList.add("hit"); }
    }
}
