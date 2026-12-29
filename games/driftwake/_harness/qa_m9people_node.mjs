// qa_m9people_node.mjs -- lane PEOPLE (M9): riders, lessons, late rewards, hints,
// the music's seams, blows by size, one-press pad, the phone's layout and swipe.
//   node --import ./_harness/node_three_register.mjs ./_harness/qa_m9people_node.mjs
// DW_ROOT=<another copy of the game> runs the same checks on that source.
import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { installDom } from "./node_dom_shim.mjs";

const ROOT = process.env.DW_ROOT || join(dirname(fileURLToPath(import.meta.url)), "..");
installDom();
globalThis.innerWidth = 1280; globalThis.innerHeight = 720; globalThis.devicePixelRatio = 1;
const store = new Map();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } });
const get = (p) => import(pathToFileURL(join(ROOT, "src", p)).href);
const text = (p) => readFileSync(join(ROOT, p), "utf8");
let bad = 0;
async function check(name, fn) {
    let ok = false, d;
    try { [ok, d] = await fn(); } catch (e) { d = "threw: " + String(e && e.message).slice(0, 160); }
    if (!ok) bad++;
    console.log((ok ? "PASS " : "FAIL ") + name + "  " + JSON.stringify(d === undefined ? "" : d));
}
const mkBus = () => { const H = {}; return { on: (n, f) => { (H[n] = H[n] || []).push(f); return () => {}; }, emit: (n, p) => { for (const f of H[n] || []) f(p); } }; };
const WHO = ["echo", "sera", "idris", "maren"];

// ---------------------------------------------------------------- the riders
await check("A1 four riders have a body of their own, and all of it is under 1 MB", () => {
    let sum = 0; const seen = new Set();
    for (const w of WHO) for (const f of ["assets/char/people/" + w + ".glb", "assets/ui/people/" + w + ".webp"]) {
        const n = statSync(join(ROOT, f)).size; sum += n; seen.add(n);
    }
    return [sum < 1048576 && seen.size === 8, { bytes: sum }];
});
await check("A2 each body carries the bones the game moves", () => {
    const need = ["Hips", "Spine", "Neck", "Head", "LeftArm", "RightForeArm", "LeftUpLeg", "RightLeg", "RightFoot"], miss = [];
    for (const w of WHO) {
        const b = readFileSync(join(ROOT, "assets/char/people/" + w + ".glb"));
        const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8"));
        const names = (j.nodes || []).map((n) => (n.name || "").replace(/^mixamorig:?/, ""));
        for (const n of need) if (names.indexOf(n) < 0) miss.push(w + "." + n);
        if (!(j.skins && j.skins.length)) miss.push(w + ".skin");
    }
    return [!miss.length, miss];
});
await check("A3 the makers are named in CREDITS and in the game", () => {
    const c = /Quaternius/.test(text("CREDITS.md")), g = /Quaternius/.test(text("src/quests/storyText.js"));
    return [c && g, { credits: c, game: g }];
});

// ---------------------------------------------------------------- the opening
await check("B1 the opening names all three and asks for help", async () => {
    const T = JSON.stringify(Object.values(await get("cinema/sceneText.js")));
    return [/Sera/.test(T) && /Idris/.test(T) && /Maren/.test(T) && /Help me find them/.test(T), ""];
});

// ---------------------------------------------------------------- lessons
const teachWorld = async (o) => {
    const { TeachSystem } = await get("quests/teachSystem.js");
    const reg = { count: 0, alive: [], hp: [], kind: [], x: [], z: [] };
    let sec = null;
    const ctx = { bus: mkBus(), input: { moving: true }, character: { speed: 10, surfActive: true, airborne: false, health: 10, healthMax: 10, position: { x: 0, z: 0 } },
        registry: reg, enemies: { state: [], alive: [], x: [], z: [] }, stage: { on: () => true, combat: false }, quests: { main: { cold: o.cold } },
        progression: { level: o.level || 1, unlocked: new Set(), unlockLevelOf: () => 99, registerSaveSection: (n, s) => { sec = s; return () => {}; } } };
    const t = new TeachSystem(ctx);
    return { t, ctx, reg, sec, run: (s) => { const seen = new Set(); for (let k = 0; k < s * 60; k++) { t.update(1 / 60); if (t.now.id) seen.add(t.now.id); } return seen; } };
};
await check("C1 a rider at speed with no foe near is told to leap, and one leap ends it", async () => {
    const w = await teachWorld({ cold: 1 }); w.t.done.move = 1; w.t.done.surf = 1; w.t.done.run = 1;
    const a = w.run(4).has("leap"); w.ctx.character.airborne = true; w.run(1);
    return [a && w.t.done.leap === 1, { offered: a, done: w.t.done.leap }];
});
await check("C2 the leap waits while a foe is near", async () => {
    const w = await teachWorld({ cold: 1 }); Object.assign(w.t.done, { move: 1, surf: 1, run: 1, bolt: 1, arc: 1, lock: 1 });
    w.reg.count = 1; w.reg.alive[0] = 1; w.reg.hp[0] = 9; w.reg.kind[0] = "enemy"; w.reg.x[0] = 20; w.reg.z[0] = 0;
    const near = w.run(4).has("leap"); w.reg.x[0] = 90; const far = w.run(6).has("leap");
    return [!near && far, { near, far }];
});
await check("C3 an old save that is past it is not taught to leap; a young one is", async () => {
    const old = await teachWorld({ cold: 5, level: 7 }); old.sec.deserialize({ v: 1, done: { move: 1, surf: 1 }, shows: {} }, { reason: "load" });
    const young = await teachWorld({ cold: 1, level: 1 }); young.sec.deserialize({ v: 1, done: { move: 1, surf: 1 }, shows: {} }, { reason: "load" });
    return [old.t.done.leap === 1 && !young.t.done.leap && young.run(4).has("leap") && old.t.done.surf === 1, { old: old.t.done.leap, young: young.t.done.leap }];
});

// ---------------------------------------------------------------- rewards on time
const reward = async (fight) => {
    const { StoryStage } = await get("ui/storyStage.js"), { Toasts } = await get("ui/toasts.js");
    const bus = mkBus(), character = { health: 100, speed: 0 }, registry = { eventCount: 0 };
    const ctx = { bus, input: { locked: true, panel: null }, getRealm: () => "cold", character, registry, bosses: { state: "idle" } };
    const st = new StoryStage(ctx), to = new Toasts(ctx);
    st.add({ name: "dialogue", rank: 5, long: false, wants: () => fight });      // something else holds the stage
    let told = -1, shown = 0;
    for (let t = 0; t < 12; t += 1 / 60) {
        if (Math.abs(t - 2) < 1 / 120) bus.emit("quest:complete", { id: "cold.1", realm: "cold", title: "Carve Your Wake", xp: 20, rewards: [] });
        st.update(1 / 60); to.update(1 / 60);
        if (told < 0 && (to.stats.flashes > 0 || st.on("banner"))) told = +(t - 2).toFixed(1);
        if (st.on("banner")) shown += 1 / 60;
    }
    return { told, shown: +shown.toFixed(1), flashes: to.stats.flashes, queued: to._bq.length };
};
await check("D1 a reward kept off the stage is told within a second, and does not come back later", async () => {
    const r = await reward(true); return [r.told >= 0 && r.told <= 1 && r.queued === 0, r];
});
await check("D2 on a free stage the banner itself is shown and nothing is said twice", async () => {
    const r = await reward(false); return [r.told >= 0 && r.told <= 1 && r.shown > 2 && r.flashes === 0, r];
});

// ---------------------------------------------------------------- the pages
await check("E1 a page never answers with ???; it says where and what", async () => {
    const j = text("src/ui/journal.js"), m = text("src/ui/shrineMenu.js"), H = await get("ui/hints.js"), { STORY } = await get("quests/storyText.js");
    const ctx = { character: { position: { x: 0, y: 0, z: 0 } }, getRealm: () => "cold", caches: { list: () => [
        { kind: "lore", opened: false, x: 0, z: -300, landmark: "The Lost Keel" }, { kind: "lore", opened: false, x: 100, z: 0, landmark: "Rime Circle" }] } };
    const rows = H.loreHints(ctx, "cold", [STORY.lore.cold[0].id]);
    const q = /["'`>]\?\?\?/.test(j) || /["'`>]\?\?\?/.test(m);
    return [!q && rows.length === STORY.lore.cold.length - 1 && /100 m east/.test(rows[0].where) && /300 m north\./.test(rows[1].where), { q, first: rows[0].where }];
});

// ---------------------------------------------------------------- sound
await check("F1 blows sound by size: one a frame, the biggest; ticks of the bolt are silent", async () => {
    const { Watch } = await get("audio/watch.js");
    const said = [], reg = { eventCount: 0, evType: [], evTier: [], evTag: [], evX: [], evY: [], evZ: [], isHeavy: () => false };
    const w = Object.create(Watch.prototype);
    w.g = { registry: reg }; w.sfx = { trigger: (n) => said.push(n) }; w._blowT = 0; w._blowRank = 0; w.cues = { play: (n) => said.push(n) }; w._place = () => ({ rate: 1 });
    const frame = (evs, dt) => { said.length = 0; reg.eventCount = evs.length; evs.forEach((e, i) => { reg.evType[i] = e[0]; reg.evTier[i] = e[1]; reg.evTag[i] = e[2]; reg.evX[i] = reg.evY[i] = reg.evZ[i] = 0; }); w.blows(dt); return said.join(); };
    const r = [frame([[0, 1, "arc"], [0, 5, "arc"], [0, 3, "arc"]], 1), frame([[0, 3, "arc"]], 1), frame([[0, 1, "arc"]], 1), frame([[0, 1, "bolt"]], 1),
        frame([[2, 4, "arc"]], 1), frame([[3, 0, "guarded"]], 1), frame([[3, 0, "open"]], 1), frame([[0, 5, "arc"]], 0)];
    return [r.join("|") === "blow_w|blow_l|blow_s||armour_l|guard_clank|guard_open|", r];
});
await check("F2 every sound file the new blows ask for is there", () => {
    const miss = []; for (const m of text("src/audio/sfx.js").matchAll(/["'](\w+_\d)(?:\.ogg)?["']/g)) if (!existsSync(join(ROOT, "assets/sfx", m[1] + ".ogg"))) miss.push(m[1]);
    return [!miss.length && existsSync(join(ROOT, "assets/sfx/armour_0.ogg")), miss];
});
await check("F3 victory, death and ending stop where the music stops", async () => {
    const { TRACKS } = await get("audio/score.js"), L = {};
    for (const n of ["victory", "death", "ending"]) L[n] = TRACKS[n].len || TRACKS[n].dur || JSON.stringify(TRACKS[n]);
    const S = JSON.stringify(L); return [/7\.55/.test(S) && /6\.9/.test(S) && /55\.35/.test(S), L];
});

// ---------------------------------------------------------------- the pad
const B = await get("core/bindings.js");
await check("G1 the bolt and the four main spells are one press each, on different buttons", () => {
    const on = {}; for (let i = 0; i < 16; i++) { const a = B.padAction(i, false); if (a) on[a] = i; }
    const five = ["bolt", "spell1", "spell2", "spell3", "spell4"].map((a) => on[a]);
    return [five.every((i) => i >= 0) && new Set(five).size === 5 && B.padAction(2, true) === "interact" && B.padAction(2, false) === "spell4", on];
});
await check("G2 a button can be moved, swaps cleanly, is kept, and comes back", () => {
    const n = (id) => B.PAD_LABELS[id];
    const r = B.setPadBinding("spell1", 0), a = [n("spell1"), n("jump"), r.from];
    B.load(); const kept = [n("spell1"), n("jump")];
    B.setPadBinding("jump", 2); const u = [n("jump"), n("interact"), n("spell4")];
    const all = []; for (let i = 0; i < 16; i++) { const x = B.padAction(i, false); if (x) all.push(x); }
    B.resetBindings(); const back = [n("spell1"), n("jump"), n("interact")];
    return [a.join() === "A,Y,jump" && kept.join() === "A,Y" && u.join() === "X,Y,Y" && new Set(all).size === all.length && all.length >= 13 && back.join() === "Y,A,X", { a, kept, u, all: all.length, back }];
});
await check("G3 controls saved before this keep their keys and get the new buttons", () => {
    store.set("driftwake_controls", JSON.stringify({ v: 1, bind: { dodge: ["KeyV", ""] }, opt: { mouseSens: 1.5 } })); B.load();
    const r = [B.codesOf("dodge")[0], B.options.mouseSens, B.PAD_LABELS.spell2, B.touchLayout()[0]];
    store.set("driftwake_controls", JSON.stringify({ v: 1, pad: { jump: 99 }, touch: ["bolt", "bolt"] })); B.load();
    r.push(B.PAD_LABELS.jump, B.touchLayout().length); B.resetBindings();
    return [r.join() === "KeyV,1.5,RB,bolt,A,6", r];
});

// ---------------------------------------------------------------- the phone
await check("H1 two buttons of the phone change places, and it is kept", () => {
    B.swapTouch(0, 3); const a = B.touchLayout().slice(); B.load(); const b = B.touchLayout().slice(); B.resetBindings();
    return [a[0] === "surf" && a[3] === "bolt" && b.join() === a.join() && B.touchLayout()[0] === "bolt", { a, after: B.touchLayout() }];
});
await check("H2 while a foe is locked a sideways swipe is one step that way, and does not turn the view", async () => {
    const { TouchControls } = await get("core/touch.js"), { input } = await get("core/input.js");
    // The shim has no innerHTML selectors, so the wiring runs over a small stand-in for the panel.
    const el = (act) => ({ dataset: { act }, h: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} }, setPointerCapture() {}, addEventListener(n, f) { this.h[n] = f; } });
    const look = el(null), move = el(null), lock = el("lock"), menu = el(null);
    const root = { querySelector: (q) => (/look/.test(q) ? look : /move/.test(q) ? move : menu), querySelectorAll: () => [lock], addEventListener() {} };
    const t = Object.create(TouchControls.prototype); let on = true;
    Object.assign(t, { hooks: { locked: () => on, pause() {} }, root, _stick: { id: -1 }, shown: false }); t._wire();
    const ev = (x, type) => ({ pointerId: 1, clientX: x, clientY: 100, type, preventDefault() {} });
    const swipe = (e, xs) => { input.lookX = 0; input.lockPressed = false; e.h.pointerdown(ev(xs[0], "pointerdown")); const early = !!input.lockPressed; for (const x of xs.slice(1)) e.h.pointermove(ev(x, "pointermove")); e.h.pointerup(ev(xs[xs.length - 1], "pointerup")); return [+input.lookX.toFixed(2), early]; };
    const small = swipe(look, [100, 120]), right = swipe(look, [100, 130, 145]), left = swipe(lock, [100, 55]);
    on = false; const free = swipe(look, [100, 150]);
    return [small[0] === 0 && right[0] === 0.2 && left[0] === -0.2 && !left[1] && Math.abs(free[0] - 0.26) < 0.2 && free[0] !== 0.2, { small, right, left, free }];
});
await check("H3 every place of the layout has a spot on the screen, and Use and Lock come only when called for", () => {
    const h = text("index.html"), miss = B.TOUCH_PLACES.map((_, i) => i).filter((i) => !h.includes('#dw-touch [data-at="' + i + '"]'));
    return [!miss.length && /:not\(\.has-use\)/.test(h) && /:not\(\.has-foe\)/.test(h), miss];
});
console.log(bad ? "FAILED " + bad : "ALL PASS"); process.exit(bad ? 1 : 0);
