/**
 * "Click to ride on": what the player sees when the mouse has got loose.
 *
 * A browser refuses the pointer lock right after Esc, so closing the journal,
 * the map or a shrine with Esc used to leave the game running with no mouse
 * look, no HUD and no word about it. Now time holds and one line says what to
 * do; any click on the scene takes the mouse back (input.js) and time runs.
 *
 * It speaks once the lock has been held, or once the browser has refused it: a
 * slow machine can stall so long after PLAY that the click no longer counts,
 * and then surf, aim and bolt were dead with no word about it. A page under
 * automation never asks for the lock, so it never sees this.
 *
 * Where the lock is never granted at all (an embedding page that forbids it),
 * holding time would lock the player out for good, so after REFUSALS clicks
 * that never once worked the prompt gives up and the game runs on.
 */
const REFUSALS = 3;
const GRACE_S = 0.3;   // a panel that re-locks by itself needs a few frames

export class Relock {
    /** @param {{S:object, input:object, playing:()=>boolean, busy:()=>boolean, open:(panel:string)=>void}} ctx */
    constructor(ctx) {
        this.ctx = ctx;
        this.held = false;       // is it this file that froze time?
        this._had = false;       // has the lock ever been held?
        this._refused = 0;       // refusals before it was ever held
        this._t = 0;
        const el = document.createElement("div");
        el.id = "dw-relock";
        el.innerHTML = "<b>Click to ride on</b><span>Esc for the menu</span>";
        const css = document.createElement("style");
        css.textContent = `#dw-relock{position:fixed;inset:0;z-index:57;display:none;flex-direction:column;
align-items:center;justify-content:center;gap:8px;background:rgba(6,10,16,.5);color:var(--bone);cursor:pointer;
font-family:var(--f-read);text-align:center}
#dw-relock.on{display:flex}
#dw-relock b{font:400 44px/1.1 var(--f-cut)}
#dw-relock span{font-size:18px;color:var(--bone-2)}`;
        document.head.appendChild(css);
        document.body.appendChild(el);
        el.addEventListener("click", () => {
            const cv = document.getElementById("view");
            try {
                const p = /** @type {any} */ (cv && cv.requestPointerLock());
                if (p && p.catch) p.catch(() => {});   // too soon after Esc: the next click takes
            } catch (e) { /* no gesture */ }
        });
        document.addEventListener("pointerlockchange", () => {
            if (document.pointerLockElement) { this._had = true; this._let(); }
        });
        document.addEventListener("pointerlockerror", () => {
            if (this._had) return;   // too soon after Esc: the next click takes
            this._refused++;
            if (this._refused > REFUSALS) this._let();
        });
        this.el = el;
    }

    /** Once per frame, on real time: game time may be held. @param {number} dt */
    update(dt) {
        const { S, input, playing, busy } = this.ctx;
        const asked = this._had || (this._refused > 0 && this._refused <= REFUSALS);
        const loose = asked && playing() && !busy() && !input.panel && !document.pointerLockElement;
        if (!loose) { this._t = 0; if (this.held) this._let(); return; }
        if (this.held) {
            // Held time drops the panel keys, so J and M are answered here: the
            // prompt steps aside and the panel opens.
            const want = input.mapPressed ? "map" : input.journalPressed ? "journal" : "";
            if (want) { this._let(); this._t = 0; this.ctx.open(want); }
            return;
        }
        this._t += dt;
        if (this._t < GRACE_S || S.freezeTime) return;
        this.held = true;
        S.freezeTime = true;
        this.el.classList.add("on"); document.body.classList.add("dw-away");
    }

    _let() {
        if (!this.held) return;
        this.held = false;
        this.el.classList.remove("on"); document.body.classList.remove("dw-away");
        // A pause or a modal that opened meanwhile owns the freeze now.
        if (this.ctx.playing() && !this.ctx.busy()) this.ctx.S.freezeTime = false;
    }
}
