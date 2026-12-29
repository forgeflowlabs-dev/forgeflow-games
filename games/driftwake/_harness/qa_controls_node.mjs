// Controls lane: bindings, the action layer, the controller and the helpers.
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_controls_node.mjs
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
};
const listeners = {};
const on = (type, fn) => (listeners[type] || (listeners[type] = [])).push(fn);
globalThis.window = { addEventListener: on };
globalThis.document = { addEventListener: on, pointerLockElement: null, getElementById: () => null };
let fakePad = null;
Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => [fakePad] }, configurable: true });

const B = await import("../src/core/bindings.js");
const I = await import("../src/core/input.js");
const G = await import("../src/core/gamepad.js");
const { nextInDirection } = await import("../src/ui/accessNav.js");
const { input } = I;

let n = 0;
const test = (name, fn) => { fn(); n++; console.log("ok  " + name); };
const canvas = { addEventListener() {}, requestPointerLock() {} };
I.initInput(canvas, {});
const fire = (type, ev) => {
    const e = { repeat: false, isTrusted: true, preventDefault() {}, stopImmediatePropagation() {}, ...ev };
    for (const fn of listeners[type] || []) fn(e);
};
const down = (code) => fire("keydown", { code });
const up = (code) => fire("keyup", { code });

test("defaults are the shipped keys", () => {
    const want = {
        forward: ["KeyW", "ArrowUp"], jump: ["Space", ""], surf: ["Mouse2", ""], bolt: ["Mouse0", ""],
        dodge: ["KeyQ", ""], spell1: ["Digit1", ""], spell5: ["Digit5", ""], lock: ["KeyF", "Mouse1"],
        target: ["Tab", ""], interact: ["KeyE", ""], journal: ["KeyJ", ""], map: ["KeyM", ""],
        run: ["ShiftLeft", "ShiftRight"],
    };
    for (const k in want) assert.deepEqual(B.codesOf(k), want[k], k);
});

test("keys and mouse drive the same input fields as before", () => {
    down("KeyW"); down("KeyD"); I.pollInput();
    assert.ok(Math.abs(Math.hypot(input.moveX, input.moveZ) - 1) < 1e-9);
    up("KeyW"); up("KeyD"); I.pollInput();
    assert.equal(input.moving, false);
    const spells = { Digit1: 7, Digit2: 1, Digit3: 3, Digit4: 4, Digit5: 5 };
    for (const c in spells) { down(c); assert.equal(input.spellPressed, spells[c], c); up(c); I.endFrame(); }
    down("Space"); assert.equal(input.jumpPressed, true); assert.equal(input.jump, true);
    up("Space"); assert.equal(input.jump, false);
    down("ShiftLeft"); up("ShiftLeft"); I.pollInput(); assert.equal(input.sprint, true);
    down("ShiftRight"); up("ShiftRight"); I.pollInput(); assert.equal(input.sprint, false);
    fire("mousedown", { button: 2 }); assert.equal(input.surf, false, "unlocked clicks do nothing");
    input.locked = true;
    fire("mousedown", { button: 2 }); assert.equal(input.surf, true);
    fire("mouseup", { button: 2 }); assert.equal(input.surf, false);
    fire("mousedown", { button: 0 }); assert.equal(input.boltHeld, true); assert.equal(input.spellPressed, 6);
    fire("mouseup", { button: 0 }); assert.equal(input.boltHeld, false);
    input.locked = false; I.endFrame();
});

test("rebinding swaps on conflict, saves, reloads and resets", () => {
    const r = B.setBinding("dodge", 0, "KeyE");
    assert.equal(r.from, "interact");
    assert.deepEqual(B.codesOf("interact"), ["KeyQ", ""]);
    assert.equal(B.actionFor("KeyE"), "dodge");
    down("KeyE"); assert.equal(input.dodgePressed, true); assert.equal(input.interactPressed, false);
    up("KeyE"); I.endFrame();
    B.load();
    assert.equal(B.actionFor("KeyE"), "dodge", "saved");
    assert.equal(B.setBinding("jump", 0, "Escape").ok, false);
    assert.equal(B.setBinding("jump", 0, "Digit6").ok, false);
    B.clearBinding("lock", 1);
    assert.deepEqual(B.codesOf("lock"), ["KeyF", ""]);
    B.resetBindings();
    assert.equal(B.actionFor("KeyE"), "interact");
    assert.equal(B.actionFor("Mouse1"), "lock");
});

test("a moved map key reaches panels as the shipped M", () => {
    B.setBinding("map", 0, "KeyN");
    let got = "";
    I.openPanel("map", (e) => { got = e.code; });
    down("KeyN"); assert.equal(got, "KeyM");
    down("KeyM"); assert.notEqual(got, "KeyM", "the old key no longer closes the map");
    I.closePanel("map");
    B.resetBindings();
});

test("options clamp, save and survive junk", () => {
    B.setOption("uiScale", 9); assert.equal(B.options.uiScale, 1.5);
    B.setOption("uiScale", 0); assert.equal(B.options.uiScale, 0.85);
    B.setOption("surfToggle", true);
    down("KeyZ"); up("KeyZ");
    I.press("surf", "t"); I.release("surf", "t"); assert.equal(input.surf, true, "toggle stays on");
    I.press("surf", "t"); I.release("surf", "t"); assert.equal(input.surf, false);
    store.set(B.STORE_KEY, "{not json"); B.load();
    assert.equal(B.options.uiScale, 1); assert.equal(B.options.surfToggle, false);
    assert.equal(B.actionFor("KeyW"), "forward");
});

test("dead zone and look curve", () => {
    const o = [0, 0, 0];
    G.deadZone(0.1, 0.05, 0.12, o); assert.equal(o[2], 0);
    G.deadZone(0, -1, 0.12, o); assert.equal(o[2], 1); assert.equal(o[1], -1);
    assert.equal(G.lookCurve(0), 0); assert.equal(G.lookCurve(1), 1);
    for (let i = 1; i <= 20; i++) assert.ok(G.lookCurve(i / 20) > G.lookCurve((i - 1) / 20));
    assert.ok(G.lookCurve(0.5) < 0.3);
});

const button = () => ({ pressed: false, value: 0 });
const mkPad = () => ({ connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, button) });
const set = (i, v) => { fakePad.buttons[i] = { pressed: v > 0.5, value: v }; };
let clock = 0, mode = "game";
const navs = [];
let paused = 0;
const pads = new G.Gamepads({ mode: () => mode, nav: (x) => navs.push(x), pause: () => paused++, now: () => (clock += 16) });
pads.present = true;
pads.start();

test("controller: move, look, buttons, each spell in one press", () => {
    fakePad = mkPad(); I.endFrame();
    fakePad.axes = [0, -1, 1, 0]; I.pollInput();
    assert.equal(B.device.kind, "pad");
    assert.ok(input.moveZ > 0.99, "stick forward");
    assert.ok(input.lookX > 0, "stick right turns right");
    fakePad.axes = [0, 0, 0, 0]; I.endFrame(); I.pollInput(); assert.equal(input.moving, false);
    set(0, 1); I.pollInput(); assert.equal(input.jumpPressed, true); set(0, 0); I.pollInput(); assert.equal(input.jump, false);
    set(6, 1); I.pollInput(); assert.equal(input.surf, true); set(6, 0); I.pollInput(); assert.equal(input.surf, false);
    set(7, 1); I.pollInput(); assert.equal(input.boltHeld, true); set(7, 0); I.pollInput(); assert.equal(input.boltHeld, false);
    // [M9 PEOPLE] every spell is one press now (was RB + a face button; LB was lock, R3 still is)
    for (const [i, id] of [[3, 7], [5, 1], [4, 3], [15, 5]]) {
        I.endFrame(); set(i, 1); I.pollInput(); assert.equal(input.spellPressed, id); set(i, 0); I.pollInput();
    }
    pads.hooks.use = () => false; I.endFrame(); set(2, 1); I.pollInput(); assert.equal(input.spellPressed, 4, "X casts when nothing is in reach");
    assert.equal(!!input.interactPressed, false); set(2, 0); I.pollInput(); pads.hooks.use = null;
    for (const [i, key] of [[1, "dodgePressed"], [2, "interactPressed"], [8, "mapPressed"], [11, "lockPressed"], [12, "journalPressed"]]) {
        I.endFrame(); set(i, 1); I.pollInput(); assert.equal(input[key], true, key); set(i, 0); I.pollInput();
    }
    set(9, 1); I.pollInput(); set(9, 0); I.pollInput(); assert.equal(paused, 1);
});

test("controller: menus navigate and nothing stays held", () => {
    set(7, 1); I.pollInput(); assert.equal(input.boltHeld, true);
    mode = "menu"; I.pollInput(); assert.equal(input.boltHeld, false);
    set(7, 0); navs.length = 0; I.endFrame();
    set(0, 1); I.pollInput(); set(0, 0); set(13, 1); I.pollInput(); set(13, 0); set(1, 1); I.pollInput(); set(1, 0); I.pollInput();
    assert.deepEqual(navs, ["ok", "down", "back"]);
    assert.equal(input.jumpPressed, false);
    navs.length = 0; fakePad.axes = [0, 1, 0, 0];
    for (let i = 0; i < 60; i++) I.pollInput();
    assert.ok(navs.length >= 4 && navs.every((x) => x === "down"), "held stick repeats");
    fakePad = null; mode = "game"; I.pollInput();
    assert.equal(B.device.kind, "kbm");
});

test("labels follow the device", () => {
    B.setDevice("kbm"); assert.equal(B.labelFor("interact"), "E"); assert.equal(B.labelFor("surf"), "RMB");
    B.setDevice("pad"); assert.equal(B.labelFor("interact"), "X"); assert.equal(B.keyName("surf"), "LT");
    B.setDevice("touch"); assert.equal(B.labelFor("interact"), "Use");
    B.setDevice("kbm");
});

test("menu focus picks the neighbour in the direction pressed", () => {
    const pts = [{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 80, y: 0 }, { x: 0, y: 100 }];
    assert.equal(nextInDirection(pts, 0, "down"), 1);
    assert.equal(nextInDirection(pts, 0, "right"), 2);
    assert.equal(nextInDirection(pts, 3, "up"), 1);
    assert.equal(nextInDirection(pts, 0, "up"), -1);
});

const { hudScale } = await import("../src/ui/access.js");
test("HUD size: authored at 1280x720, grows with the window, then the player's choice", () => {
    assert.equal(hudScale(1280, 720, 1), 1);
    assert.equal(hudScale(1920, 1080, 1), 1.5);
    assert.equal(hudScale(844, 390, 1), 1, "never below 12 px on a phone");
    assert.equal(hudScale(3840, 2160, 1), 2);
    assert.equal(hudScale(1280, 720, 0.85), 0.85);
});

test("a steady frame of play allocates nothing", () => {
    fakePad = mkPad(); mode = "game";
    for (let i = 0; i < 2000; i++) I.pollInput();
    global.gc(); const a = process.memoryUsage().heapUsed;
    for (let i = 0; i < 100000; i++) I.pollInput();
    global.gc(); const kept = (process.memoryUsage().heapUsed - a) / 1024;
    assert.ok(kept < 200, "kept " + kept.toFixed(0) + " KB");
});

console.log(n + " controls checks passed");
