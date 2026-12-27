/**
 * PHONE CONTROLS. Built only on a touch device. A floating stick on the left,
 * the rest of the screen turns the view, and buttons under the right thumb.
 * Buttons drive the same named actions the keyboard does.
 */

import { input, analog, press, release } from "./input.js";
import { options, setDevice } from "./bindings.js";

const LOOK_PER_PX = 0.0052;
const STICK_R = 56;
/** Past this many radii the rider runs. */
const RUN_AT = 1.35;

export function isTouchDevice() {
    const w = /** @type {any} */ (globalThis);
    if (!w.matchMedia || !w.navigator) return false;
    return w.navigator.maxTouchPoints > 0 && w.matchMedia("(pointer: coarse)").matches;
}

/** [action, label, class] */
const BUTTONS = [
    ["bolt", "Bolt", "big bolt"], ["jump", "Jump", "jump"], ["dodge", "Dodge", "dodge"],
    ["surf", "Surf", "surf"], ["lock", "Lock", "lock"], ["interact", "Use", "use"],
];
/** Spellbar slot (internal spell id) -> action. The bar itself is the spell
 *  buttons on a phone: it already shows cooldowns and locks. */
const SLOT_ACTION = { 6: "bolt", 7: "spell1", 1: "spell2", 3: "spell3", 4: "spell4", 5: "spell5" };

export class TouchControls {
    /** @param {{pause:()=>void, look?:()=>void}} hooks */
    constructor(hooks) {
        this.hooks = hooks;
        this.shown = false;
        this._stick = { id: -1, x: 0, y: 0 };
        this._ran = false;
        const root = document.createElement("div");
        root.id = "dw-touch";
        root.innerHTML =
            '<div class="tc-look"></div><div class="tc-move"></div>' +
            '<div class="tc-stick"><i></i></div>' +
            '<div class="tc-top"><button data-ui="pause">Menu</button>' +
            '<button data-act="map">Map</button><button data-act="journal">Journal</button></div>' +
            BUTTONS.map((b) => '<button class="tc-btn ' + b[2] + '" data-act="' + b[0] + '">' + b[1] + "</button>").join("");
        document.body.appendChild(root);
        this.root = root;
        this._ring = root.querySelector(".tc-stick");
        this._nub = this._ring.firstElementChild;
        this._wire();
    }

    _wire() {
        const move = this.root.querySelector(".tc-move");
        const look = this.root.querySelector(".tc-look");
        const st = this._stick;
        const grab = (el, e) => {
            e.preventDefault();
            setDevice("touch");
            try { el.setPointerCapture(e.pointerId); } catch (x) { /* synthetic */ }
        };

        move.addEventListener("pointerdown", (e) => {
            if (st.id >= 0) return;
            grab(move, e);
            st.id = e.pointerId; st.x = e.clientX; st.y = e.clientY;
            this._ring.style.transform = "translate(" + st.x + "px," + st.y + "px)";
            this._ring.classList.add("on");
            this._nub.style.transform = "";
        });
        move.addEventListener("pointermove", (e) => {
            if (e.pointerId !== st.id) return;
            const dx = e.clientX - st.x, dy = e.clientY - st.y;
            const d = Math.hypot(dx, dy);
            const k = d > STICK_R ? STICK_R / d : 1;
            this._nub.style.transform = "translate(" + dx * k + "px," + dy * k + "px)";
            const n = d < 8 ? 0 : Math.min(1, d / STICK_R) / d;
            analog.x = dx * n;
            analog.z = -dy * n;
            const run = d > STICK_R * RUN_AT;
            if (run !== this._ran) { this._ran = run; input.sprintOn = run; }
        });
        const endMove = (e) => { if (e.pointerId === st.id) this._dropStick(); };
        move.addEventListener("pointerup", endMove);
        move.addEventListener("pointercancel", endMove);

        // Turning the view: on open ground, and by dragging on a held button.
        const drag = (el, act) => {
            let id = -1, x = 0, y = 0;
            el.addEventListener("pointerdown", (e) => {
                if (id >= 0) return;
                grab(el, e);
                id = e.pointerId; x = e.clientX; y = e.clientY;
                if (act) { press(act, "touch"); el.classList.add("down"); }
            });
            el.addEventListener("pointermove", (e) => {
                if (e.pointerId !== id) return;
                const k = LOOK_PER_PX * options.mouseSens;
                input.lookX += (e.clientX - x) * k;
                input.lookY += (e.clientY - y) * k * (options.invertY ? -1 : 1);
                x = e.clientX; y = e.clientY;
            });
            const end = (e) => {
                if (e.pointerId !== id) return;
                id = -1;
                if (act) { release(act, "touch"); el.classList.remove("down"); }
            };
            el.addEventListener("pointerup", end);
            el.addEventListener("pointercancel", end);
        };
        drag(look, null);
        for (const b of this.root.querySelectorAll("button[data-act]")) drag(b, b.dataset.act);
        this.root.querySelector('[data-ui="pause"]').addEventListener("pointerdown", (e) => {
            e.preventDefault();
            this.hooks.pause();
        });
        this.root.addEventListener("contextmenu", (e) => e.preventDefault());

        const slot = (e) => {
            const s = e.target && e.target.closest ? e.target.closest("#spellbar .sb-slot") : null;
            return s ? SLOT_ACTION[s.dataset.spell] : null;
        };
        document.addEventListener("pointerdown", (e) => {
            const act = this.shown ? slot(e) : null;
            if (!act) return;
            e.preventDefault();
            press(act, "bar");
            const up = () => {
                release(act, "bar");
                window.removeEventListener("pointerup", up);
                window.removeEventListener("pointercancel", up);
            };
            window.addEventListener("pointerup", up);
            window.addEventListener("pointercancel", up);
        });
    }

    _dropStick() {
        this._stick.id = -1;
        this._ring.classList.remove("on");
        analog.x = analog.z = 0;
        if (this._ran) { this._ran = false; input.sprintOn = false; }
    }

    /** @param {boolean} on only while the game itself is taking input */
    show(on) {
        if (on === this.shown) return;
        this.shown = on;
        this.root.classList.toggle("on", on);
        if (on) return;
        this._dropStick();
        for (const b of this.root.querySelectorAll("button[data-act]")) {
            release(b.dataset.act, "touch");
            b.classList.remove("down");
        }
    }
}
