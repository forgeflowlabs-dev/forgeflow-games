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
    try { ls.setItem(STORE_KEY, JSON.stringify({ v: 1, bind: binds, opt: options })); } catch (e) { /* full */ }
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
    save();
    emit("bind");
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

/** Controller buttons (standard mapping). Fixed, not rebindable. */
export const PAD_LABELS = {
    forward: "Left stick", back: "Left stick", left: "Left stick", right: "Left stick",
    run: "L3", jump: "A", surf: "LT", dodge: "B", bolt: "RT", spell1: "Y",
    spell2: "RB+A", spell3: "RB+B", spell4: "RB+X", spell5: "RB+Y",
    lock: "LB", target: "Flick right stick", interact: "X", journal: "D-pad up", map: "View",
};

export const TOUCH_LABELS = {
    forward: "Left stick", back: "Left stick", left: "Left stick", right: "Left stick",
    run: "Push far", jump: "Jump", surf: "Surf", dodge: "Dodge", bolt: "Bolt", spell1: "1",
    spell2: "2", spell3: "3", spell4: "4", spell5: "5", lock: "Lock", target: "Lock",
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
    return String(text).replace(/\bRMB\b/g, labelFor("surf")).replace(/\bLMB\b/g, labelFor("bolt"))
        .replace("Surf to surf", "the Surf button");
}

load();
