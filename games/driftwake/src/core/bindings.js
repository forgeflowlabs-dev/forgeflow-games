/**
 * NAMED ACTIONS, KEY BINDINGS and the player's comfort options.
 *
 * One small store (localStorage "driftwake_controls") holds both. No DOM is
 * needed to import this file, so Node checks can use it. Other modules ask
 * `labelFor("interact")` for the name of whatever the player is holding now:
 * a key, a mouse button, a controller button or a touch button.
 */

export const STORE_KEY = "driftwake_controls";

/** `def` is exactly the keyboard and mouse the game shipped with. */
export const ACTIONS = [
    { id: "forward", label: "Move forward", def: ["KeyW", "ArrowUp"] },
    { id: "back", label: "Move back", def: ["KeyS", "ArrowDown"] },
    { id: "left", label: "Move left", def: ["KeyA", "ArrowLeft"] },
    { id: "right", label: "Move right", def: ["KeyD", "ArrowRight"] },
    { id: "run", label: "Run on or off", def: ["ShiftLeft", "ShiftRight"] },
    { id: "jump", label: "Jump", def: ["Space"] },
    { id: "surf", label: "Snow-surf", def: ["Mouse2"] },
    { id: "dodge", label: "Dodge", def: ["KeyQ"] },
    { id: "bolt", label: "Bolt", def: ["Mouse0"] },
    { id: "spell1", label: "Spell 1", def: ["Digit1"] },
    { id: "spell2", label: "Spell 2", def: ["Digit2"] },
    { id: "spell3", label: "Spell 3", def: ["Digit3"] },
    { id: "spell4", label: "Spell 4", def: ["Digit4"] },
    { id: "spell5", label: "Spell 5", def: ["Digit5"] },
    { id: "lock", label: "Lock on", def: ["KeyF", "Mouse1"] },
    { id: "target", label: "Next target", def: ["Tab"] },
    { id: "interact", label: "Interact", def: ["KeyE"] },
    { id: "journal", label: "Journal", def: ["KeyJ"] },
    { id: "map", label: "Map", def: ["KeyM"] },
];

export const SLOTS = 2;

/** Keys that keep one job for good: pause, settings panels, browser keys. */
const RESERVED = /^(Escape|F\d+|Backquote|Digit6|Digit7|Control(Left|Right)|Meta(Left|Right)|OS(Left|Right))$/;
export function isReserved(code) { return !code || RESERVED.test(code); }

/** Options: [default, min, max] for numbers, a plain default for switches. */
const OPTION_SPEC = {
    mouseSens: [1, 0.2, 3],
    stickSens: [1, 0.3, 2.5],
    invertY: false,
    shake: [1, 0, 1.5],
    lowFlash: false,
    uiScale: [1, 0.85, 1.5],
    contrast: false,
    surfToggle: false,
    colourSafe: false,
    master: [1, 0, 1],
    rumble: true,
    aimHelp: true,
};

/** Live values, read directly by systems every frame. */
export const options = {};
for (const k in OPTION_SPEC) {
    const s = OPTION_SPEC[k];
    options[k] = Array.isArray(s) ? s[0] : s;
}

/** action id -> array of SLOTS codes ("" = empty). */
const binds = {};
/** code -> action id */
const byCode = new Map();

// ------------------------------------------------- controller and touch [M9]

/** Buttons of a controller (standard mapping) an action may sit on. Start pauses, always. */
export const PAD_NAMES = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "", "L3", "R3",
    "D-pad up", "D-pad down", "D-pad left", "D-pad right"];
/** Every spell is one press. X uses what is in reach, and casts when nothing is. */
const PAD_DEF = {
    jump: 0, dodge: 1, interact: 2, spell4: 2, spell1: 3, spell3: 4, spell2: 5, surf: 6, bolt: 7,
    map: 8, run: 10, lock: 11, journal: 12, spell5: 15,
};
const padOf = Object.assign({}, PAD_DEF);
/** button -> action, and the button that also means "use". */
const padAct = new Array(16).fill(null);
let padUse = 2;

/** Places on a phone, the biggest first, and what sits on each. */
export const TOUCH_PLACES = ["Big button", "Next to it, low", "Next to it, high", "Above it", "Far corner", "Middle"];
const TOUCH_DEF = ["bolt", "jump", "dodge", "surf", "lock", "interact"];
const touchAt = TOUCH_DEF.slice();

const shares = (a, b) => (a === "interact" && /^spell/.test(b)) || (b === "interact" && /^spell/.test(a));

function indexPad() {
    padAct.fill(null);
    for (const id in padOf) if (id !== "interact") padAct[padOf[id]] = id;
    padUse = padOf.interact;
    if (padAct[padUse] === null) padAct[padUse] = "interact";
    for (const id in PAD_DEF) PAD_LABELS[id] = PAD_NAMES[padOf[id]];
}

/** What button `i` does. @param {number} i @param {boolean} use something can be used now */
export function padAction(i, use) { return use && i === padUse ? "interact" : padAct[i]; }
export function canPad(id) { return id in PAD_DEF; }

/** Put an action on a button; whatever was there takes the button it leaves. */
export function setPadBinding(id, button) {
    if (!(id in padOf) || !PAD_NAMES[button]) return { ok: false };
    const old = padOf[id];
    if (old === button) return { ok: true };
    let from = null;
    for (const k in padOf) if (k !== id && padOf[k] === button && !shares(k, id)) { padOf[k] = old; from = k; }
    padOf[id] = button;
    // Use and a spell on one button travel together when the swap needs the place.
    if (from) for (const k in padOf) if (k !== from && padOf[k] === old && !shares(k, from)) padOf[k] = button;
    indexPad(); save(); emit("bind");
    return from ? { ok: true, from, gave: old } : { ok: true };
}

/** The settings page waits here for the next controller button. */
export const padCapture = { fn: null };

export function touchLayout() { return touchAt; }
/** Two buttons of the phone layout change places. */
export function swapTouch(a, b) {
    const t = touchAt[a]; touchAt[a] = touchAt[b]; touchAt[b] = t;
    save(); emit("touch");
}

const listeners = new Set();
/** Called with "bind", "device" or an option name. @returns {() => void} */
export function onControlsChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}
function emit(what) { for (const fn of listeners) fn(what); }

function defaultsOf(a) {
    const out = [];
    for (let i = 0; i < SLOTS; i++) out.push(a.def[i] || "");
    return out;
}

function index() {
    byCode.clear();
    for (const a of ACTIONS) {
        for (const c of binds[a.id]) if (c) byCode.set(c, a.id);
    }
}

function storage() {
    try { return globalThis.localStorage || null; } catch (e) { return null; }
}

export function load() {
    let data = null;
    const ls = storage();
    if (ls) {
        try { data = JSON.parse(ls.getItem(STORE_KEY)); } catch (e) { data = null; }
    }
    const saved = data && data.bind ? data.bind : {};
    // Saved actions first; an action the save does not know takes its
    // default only where the player has not put that key on something else.
    const taken = new Set();
    for (const a of ACTIONS) {
        if (!Array.isArray(saved[a.id])) continue;
        const row = [];
        for (let i = 0; i < SLOTS; i++) {
            let c = typeof saved[a.id][i] === "string" ? saved[a.id][i] : "";
            if (c && (isReserved(c) || taken.has(c))) c = "";
            if (c) taken.add(c);
            row.push(c);
        }
        binds[a.id] = row;
    }
    for (const a of ACTIONS) {
        if (Array.isArray(saved[a.id])) continue;
        binds[a.id] = defaultsOf(a).map((c) => (taken.has(c) ? "" : c));
    }
    index();
    Object.assign(padOf, PAD_DEF);
    if (data && data.pad) {
        const was = {}, seen = {};
        let good = true;
        for (const id in PAD_DEF) {
            const n = data.pad[id];
            if (!Number.isInteger(n) || !PAD_NAMES[n]) { good = false; break; }
            if (seen[n] && !shares(seen[n], id)) { good = false; break; }
            seen[n] = id; was[id] = n;
        }
        if (good) Object.assign(padOf, was);
    }
    indexPad();
    const ta = data && Array.isArray(data.touch) ? data.touch : null;
    const fit = ta && ta.length === TOUCH_DEF.length && TOUCH_DEF.every((a) => ta.indexOf(a) >= 0);
    for (let i = 0; i < TOUCH_DEF.length; i++) touchAt[i] = fit ? ta[i] : TOUCH_DEF[i];
    const o = data && data.opt ? data.opt : {};
    for (const k in OPTION_SPEC) {
        const s = OPTION_SPEC[k];
        options[k] = Array.isArray(s) ? s[0] : s;
        if (o[k] !== undefined) options[k] = clean(k, o[k]);
    }
}

function save() {
    const ls = storage();
    if (!ls) return;
    try { ls.setItem(STORE_KEY, JSON.stringify({ v: 1, bind: binds, opt: options, pad: padOf, touch: touchAt })); } catch (e) { /* full */ }
}

function clean(k, v) {
    const s = OPTION_SPEC[k];
    if (!Array.isArray(s)) return !!v;
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(s[2], Math.max(s[1], n)) : s[0];
}

export function optionRange(k) { const s = OPTION_SPEC[k]; return Array.isArray(s) ? s : null; }

export function setOption(k, v) {
    if (!(k in OPTION_SPEC)) return;
    const n = clean(k, v);
    if (options[k] === n) return;
    options[k] = n;
    save();
    emit(k);
}

export function actionFor(code) { return byCode.get(code) || null; }
export function codesOf(id) { return binds[id] || []; }
export function actionLabel(id) {
    const a = ACTIONS.find((x) => x.id === id);
    return a ? a.label : id;
}

/**
 * Put `code` in one slot of an action. A code does one thing only: whatever
 * had it gets the key that was in this slot (a swap), so nothing is lost
 * without the player being told.
 * @returns {{ok:boolean, from?:string, gave?:string}}
 */
export function setBinding(id, slot, code) {
    if (!binds[id] || slot < 0 || slot >= SLOTS || isReserved(code)) return { ok: false };
    const old = binds[id][slot];
    if (old === code) return { ok: true };
    let from = null;
    for (const a of ACTIONS) {
        const i = binds[a.id].indexOf(code);
        if (i < 0) continue;
        binds[a.id][i] = old;
        if (a.id !== id) from = a.id;
    }
    binds[id][slot] = code;
    index();
    save();
    emit("bind");
    return from ? { ok: true, from, gave: old } : { ok: true };
}

export function clearBinding(id, slot) {
    if (!binds[id] || !binds[id][slot]) return;
    binds[id][slot] = "";
    index();
    save();
    emit("bind");
}

export function resetBindings() {
    for (const a of ACTIONS) binds[a.id] = defaultsOf(a);
    index();
    Object.assign(padOf, PAD_DEF);
    indexPad();
    for (let i = 0; i < TOUCH_DEF.length; i++) touchAt[i] = TOUCH_DEF[i];
    save();
    emit("bind");
    emit("touch");
}

// ------------------------------------------------------------------- labels

/** "kbm" | "pad" | "touch": the last thing the player used. */
export const device = { kind: "kbm" };
export function setDevice(kind) {
    if (device.kind === kind) return;
    device.kind = kind;
    emit("device");
}

const NAMES = {
    Mouse0: "LMB", Mouse1: "MMB", Mouse2: "RMB", Mouse3: "Mouse 4", Mouse4: "Mouse 5",
    Space: "Space", ShiftLeft: "Shift", ShiftRight: "Right Shift", Tab: "Tab",
    ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
    AltLeft: "Alt", AltRight: "Right Alt", Enter: "Enter", Backspace: "Backspace",
    CapsLock: "Caps", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]",
    Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\",
};

export function codeLabel(code) {
    if (!code) return "-";
    if (NAMES[code]) return NAMES[code];
    if (code.startsWith("Key")) return code.slice(3);
    if (code.startsWith("Digit")) return code.slice(5);
    if (code.startsWith("Numpad")) return "Num " + code.slice(6);
    return code;
}

/** Controller names; the buttons are filled in from the player's own layout. */
export const PAD_LABELS = {
    forward: "Left stick", back: "Left stick", left: "Left stick", right: "Left stick",
    target: "Flick right stick",
};

export const TOUCH_LABELS = {
    forward: "Left stick", back: "Left stick", left: "Left stick", right: "Left stick",
    run: "Push far", jump: "Jump", surf: "Surf", dodge: "Dodge", bolt: "Bolt", spell1: "1",
    spell2: "2", spell3: "3", spell4: "4", spell5: "5", lock: "Lock", target: "Swipe",
    interact: "Use", journal: "Journal", map: "Map",
};

/** The keyboard or mouse name of an action, whatever the player is holding. */
export function keyboardLabel(id) {
    const c = binds[id];
    if (!c) return "";
    return codeLabel(c[0] || c[1]);
}

/** The name to print in a prompt right now. @param {string} id */
export function labelFor(id) {
    if (device.kind === "pad") return PAD_LABELS[id] || "";
    if (device.kind === "touch") return TOUCH_LABELS[id] || "";
    return keyboardLabel(id);
}
export const keyName = labelFor;

/** A story line written for the shipped mouse, said for what is in use now. */
export function sayKeys(text) {
    const s = labelFor("surf");
    return String(text).replace("the right mouse button", s === "RMB" ? "the right mouse button" : device.kind === "touch" ? "the " + s + " button" : s)
        .replace(/\bRMB\b/g, labelFor("surf")).replace(/\bLMB\b/g, labelFor("bolt"))
        .replace("Surf to surf", "the Surf button");
}

load();
