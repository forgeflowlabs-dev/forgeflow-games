/**
 * The COMFORT and CONTROLS pages of the settings screen. runtime/ffg_shell.js
 * calls `FFG.accessPanel(page, box)`; every change applies at once and is saved.
 */

import { difficultyToggle } from "./difficulty.js";
import {
    ACTIONS, SLOTS, options, optionRange, setOption, codesOf, codeLabel, actionLabel,
    setBinding, clearBinding, resetBindings, isReserved, PAD_LABELS,
    PAD_NAMES, canPad, setPadBinding, padCapture, TOUCH_PLACES, touchLayout, swapTouch, device,
} from "../core/bindings.js";

function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
}

function slider(box, label, key) {
    const r = optionRange(key);
    const wrap = el("label", "ac-slide");
    const head = el("span", "ac-row");
    const val = el("span", "ac-val", Math.round(options[key] * 100) + "%");
    head.append(el("span", "", label), val);
    const s = el("input");
    s.type = "range";
    s.min = String(Math.round(r[1] * 100));
    s.max = String(Math.round(r[2] * 100));
    s.step = "5";
    s.value = String(Math.round(options[key] * 100));
    s.dataset.opt = key;
    // The HUD size waits for the drag to end, so the page does not move under it.
    const fill = () => s.style.setProperty("--v", 100 * (s.value - s.min) / (s.max - s.min) + "%");
    fill();
    s.oninput = () => { val.textContent = s.value + "%"; fill(); setOption(key, s.value / 100); };
    wrap.append(head, s);
    box.appendChild(wrap);
}

function toggle(box, label, key, on, off) {
    const b = el("button", "ac-toggle");
    b.type = "button";
    b.dataset.opt = key;
    const paint = () => {
        b.textContent = "";
        b.append(el("span", "", label), el("b", "", options[key] ? on || "On" : off || "Off"));
        b.classList.toggle("set", !!options[key]);
    };
    b.onclick = () => { setOption(key, !options[key]); paint(); };
    paint();
    box.appendChild(b);
}

function comfort(box) {
    const a = el("div", "ac-grid");
    slider(a, "Look speed (mouse and touch)", "mouseSens");
    slider(a, "Look speed (controller)", "stickSens");
    slider(a, "Camera shake", "shake");
    slider(a, "Screen and text size", "uiScale");
    difficultyToggle(a);   // [M9 FIGHT]
    toggle(a, "Flip up and down look", "invertY");
    toggle(a, "Snow-surf button", "surfToggle", "Press on, press off", "Hold");
    toggle(a, "Softer screen flashes", "lowFlash");
    toggle(a, "High contrast screen text", "contrast");
    toggle(a, "Colour-safe attack warnings", "colourSafe");
    toggle(a, "Controller rumble", "rumble");
    toggle(a, "Controller aim help", "aimHelp");
    box.appendChild(a);
}

/** The slot waiting for a key, or null. */
let waiting = null;

function stopWaiting() {
    padCapture.fn = null;
    if (!waiting) return;
    window.removeEventListener("keydown", waiting.key, true);
    window.removeEventListener("mousedown", waiting.mouse, true);
    waiting.btn.classList.remove("wait");
    waiting = null;
}

/** The click that follows a bound mouse button must not press anything. */
function eatClick() {
    const eat = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const types = ["click", "auxclick", "contextmenu"];
    for (const t of types) window.addEventListener(t, eat, true);
    window.addEventListener("mouseup", () => setTimeout(() => {
        for (const t of types) window.removeEventListener(t, eat, true);
    }, 30), { capture: true, once: true });
}

function controls(box) {
    const note = el("div", "ac-note", "Pick a box, then press a key or mouse button. Esc cancels, Delete empties it.");
    const table = el("div", "ac-binds");
    const cells = [];
    const paint = () => {
        for (const c of cells) c.btn.textContent = c.pad ? PAD_LABELS[c.id] : codeLabel(codesOf(c.id)[c.slot]);
    };

    const listen = (btn, id, slot) => {
        stopWaiting();
        const take = (code) => {
            const r = setBinding(id, slot, code);
            stopWaiting();
            if (!r.ok) note.textContent = codeLabel(code) + " has its own job. Pick another.";
            else if (r.from) {
                note.textContent = codeLabel(code) + " now does " + actionLabel(id) + ". " +
                    actionLabel(r.from) + (r.gave ? " moved to " + codeLabel(r.gave) + "." : " has no key in that box now.");
            } else note.textContent = actionLabel(id) + " is set to " + codeLabel(code) + ".";
            paint();
        };
        const key = (e) => {
            if (!btn.isConnected) { stopWaiting(); return; }
            e.preventDefault();
            e.stopImmediatePropagation();
            if (e.repeat) return;
            if (e.code === "Escape") { stopWaiting(); note.textContent = "Nothing changed."; }
            else if (e.code === "Delete" || e.code === "Backspace") {
                clearBinding(id, slot);
                stopWaiting();
                note.textContent = actionLabel(id) + " box emptied.";
                paint();
            } else if (isReserved(e.code)) note.textContent = "That key has its own job. Pick another.";
            else take(e.code);
        };
        const mouse = (e) => {
            if (!btn.isConnected) { stopWaiting(); return; }
            const other = e.target && e.target.closest ? e.target.closest("button") : null;
            // A plain click on another button means "never mind".
            if (e.button === 0 && other && other !== btn) { stopWaiting(); return; }
            e.preventDefault();
            e.stopImmediatePropagation();
            eatClick();
            take("Mouse" + e.button);
        };
        waiting = { btn, key, mouse };
        window.addEventListener("keydown", key, true);
        window.addEventListener("mousedown", mouse, true);
        btn.classList.add("wait");
        btn.textContent = "Press...";
        note.textContent = "Press a key or mouse button for " + actionLabel(id) + ".";
    };

    /** Wait for a controller button. Start or Esc: never mind. */
    const listenPad = (btn, id) => {
        stopWaiting();
        const end = (text) => { stopWaiting(); note.textContent = text; paint(); };
        const key = (e) => { if (e.code === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); end("Nothing changed."); } };
        const mouse = (e) => { if (!e.target || !e.target.closest || !e.target.closest("button")) return; end("Nothing changed."); };
        waiting = { btn, key, mouse };
        window.addEventListener("keydown", key, true);
        setTimeout(() => { if (waiting && waiting.btn === btn) window.addEventListener("mousedown", mouse, true); }, 60);
        btn.classList.add("wait");
        btn.textContent = "Press...";
        note.textContent = "Press a controller button for " + actionLabel(id) + ". Start cancels.";
        padCapture.fn = (i) => {
            if (!btn.isConnected || !PAD_NAMES[i]) { end("Nothing changed."); return; }
            const r = setPadBinding(id, i);
            end(actionLabel(id) + " is on " + PAD_NAMES[i] + "." + (r.from ? " " + actionLabel(r.from) + " moved to " + PAD_LABELS[r.from] + "." : ""));
        };
    };

    if (device.kind === "touch") { touchPage(box); return; }

    for (const a of ACTIONS) {
        const row = el("div", "ac-bind");
        row.appendChild(el("span", "ac-name", a.label));
        for (let slot = 0; slot < SLOTS; slot++) {
            const btn = el("button", "ac-key");
            btn.type = "button";
            btn.dataset.bind = a.id;
            btn.dataset.slot = String(slot);
            btn.onclick = () => listen(btn, a.id, slot);
            cells.push({ btn, id: a.id, slot });
            row.appendChild(btn);
        }
        if (canPad(a.id)) {
            const btn = el("button", "ac-key ac-padkey");
            btn.type = "button";
            btn.dataset.pad = a.id;
            btn.onclick = () => listenPad(btn, a.id);
            cells.push({ btn, id: a.id, slot: 0, pad: true });
            row.appendChild(btn);
        } else row.appendChild(el("span", "ac-pad", PAD_LABELS[a.id]));
        table.appendChild(row);
    }
    paint();
    const reset = el("button", "ac-toggle ac-reset", "Put everything back");
    reset.type = "button";
    reset.onclick = () => { stopWaiting(); resetBindings(); paint(); note.textContent = "All keys and buttons are back to how they started."; };
    const head = el("div", "ac-bind ac-head");
    head.append(el("span", "ac-name", "Action"), el("span", "", "Key"), el("span", "", "Second key"), el("span", "ac-pad", "Controller"));
    box.append(note, head, table, reset,
        el("div", "ac-note", "Controller: left stick moves, right stick looks, flick it to switch a locked target. Start pauses. " +
            "Interact may share a button with a spell: it uses what is in reach, and casts when nothing is."));
}

/** A phone: tap two places and their buttons change over. */
function touchPage(box) {
    const note = el("div", "ac-note", "Tap two buttons to swap their places.");
    const table = el("div", "ac-binds"), btns = [];
    let first = -1;
    const paint = () => btns.forEach((b, i) => {
        b.textContent = actionLabel(touchLayout()[i]);
        b.classList.toggle("wait", i === first);
    });
    TOUCH_PLACES.forEach((name, i) => {
        const row = el("div", "ac-bind"), b = el("button", "ac-key");
        b.type = "button";
        b.dataset.place = String(i);
        b.onclick = () => {
            if (first < 0) first = i;
            else {
                if (first !== i) { swapTouch(first, i); note.textContent = actionLabel(touchLayout()[i]) + " and " + actionLabel(touchLayout()[first]).toLowerCase() + " changed places."; }
                first = -1;
            }
            paint();
        };
        row.append(el("span", "ac-name", name), b);
        btns.push(b);
        table.appendChild(row);
    });
    paint();
    const reset = el("button", "ac-toggle ac-reset", "Put everything back");
    reset.type = "button";
    reset.onclick = () => { first = -1; resetBindings(); paint(); note.textContent = "The buttons are back to how they started."; };
    box.append(note, table, reset, el("div", "ac-note",
        "The left side moves you. Drag the right side to look. While a foe is locked, swipe sideways to pick another. The small squares at the bottom cast."));
}

/** @param {"comfort"|"controls"} page @param {HTMLElement} box */
export function accessPanel(page, box) {
    stopWaiting();
    if (page === "controls") controls(box);
    else comfort(box);
}

export function cancelRebind() { stopWaiting(); }
