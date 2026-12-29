// THE FACE OF THE GAME [M10 FACE]: the interface says what to do, reads at any size, and never lies.
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_m10face_node.mjs
//   GAME=<folder of another copy> runs the same checks there (they fail on the release before M10).
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { installDom, Element } from "./node_dom_shim.mjs";
const HERE = dirname(fileURLToPath(import.meta.url)), GAME = process.env.GAME ? resolve(process.env.GAME) : join(HERE, "..");
installDom(); globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
{   const qsa = Element.prototype.querySelectorAll;
    Element.prototype.querySelectorAll = function (sel) {
        const out = [];
        for (const g of sel.split(",").map((s) => s.trim())) { let set = [this]; for (const p of g.split(/\s+/)) { const next = []; for (const el of set) for (const c of qsa.call(el, p)) if (!next.includes(c)) next.push(c); set = next; } for (const el of set) if (!out.includes(el)) out.push(el); }
        return out; };
    Element.prototype.querySelector = function (s) { return this.querySelectorAll(s)[0] || null; }; }
const imp = (p) => import(pathToFileURL(join(GAME, "src", p)).href).catch((e) => ({ err: String(e.message).slice(0, 120) }));
const text = (p) => { try { return readFileSync(join(GAME, p), "utf8"); } catch (e) { return ""; } };
let pass = 0; const bad = [];
const check = async (n, f) => { let ok = false, d = ""; try { [ok, d] = await f(); } catch (e) { d = String(e && e.message || e).slice(0, 200); }
    if (ok) pass++; else bad.push(n); console.log((ok ? "  ok   " : "  FAIL ") + n + (ok ? "" : "  <- " + (typeof d === "string" ? d : JSON.stringify(d)))); };
const bus = () => { const m = new Map(); return { on(k, f) { (m.get(k) || m.set(k, []).get(k)).push(f); return () => {}; }, emit(k, p) { (m.get(k) || []).slice().forEach((f) => f(p)); } }; };

const { input: INPUT } = await imp("core/input.js");
const html = text("index.html"), css = text("src/ui/face/face.css");
const door = await imp("ui/face/frontDoor.js"), goal = await imp("ui/face/goalMarker.js"), cards = await imp("ui/face/missionCards.js"),
    title = await imp("ui/face/titleScene.js"), pics = await imp("ui/face/pictures.js"), track = await imp("ui/questTracker.js"), flt = await imp("ui/floaters.js");

// ---------------------------------------------------------------- the page
await check("no line of keys along the bottom of the screen", () => [html.length > 0 && !/id="hint"/.test(html), "the strip is there"]);
await check("the look is linked, and every picture and font it names is on disk", () => {
    const urls = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => m[1]).filter((u) => !u.startsWith("data:"));
    const lost = urls.filter((u) => !existsSync(join(GAME, "src/ui/face", u)));
    return [html.includes("src/ui/face/face.css") && urls.length > 12 && !lost.length, { urls: urls.length, lost }]; });
await check("no letter in the look is set under 13 px", () => {
    const small = [...css.matchAll(/font(?:-size)?:\s*([^;}]*)/g)].map((m) => m[1]).flatMap((v) => [...v.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)px/g)].slice(0, 1).map((q) => +q[1])).filter((v) => v < 13);
    return [css.length > 0 && !small.length, small]; });
await check("contrast, softer flashes and less movement still change the look", () => [/dw-contrast/.test(css) && /dw-lowflash/.test(css) && /prefers-reduced-motion/.test(css), "missing"]);

// ---------------------------------------------------------------- Continue
await check("Continue says chapter, place, anchors, level and time; an old thin save still reads", () => {
    const name = (r, i) => ({ shrine_e: "Rimefast" })[i], c = door.saveCard({ level: 12, playTime: 7505, pos: { x: 0, z: 0, realm: "sand" }, shrinesLit: { cold: [], sand: ["cold_spawn", "shrine_e"] } }, name), o = door.saveCard({ level: 3 }, name);
    return [c.chapter === 2 && c.free === 2 && c.place === "Rimefast" && c.level === 12 && c.time === "2 h 05 min" && o.chapter === 1 && o.free === 0 && door.saveCard(null, name) === null, { c, o }]; });

// ---------------------------------------------------------------- the title
await check("the title holds the clock still for the game, moves only what is seen, and gives the rider back", async () => {
    const pos = { x: 5, y: 1, z: 7, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, rig = { yaw: 0.4 }, ch = { position: pos, facing: 1.2 };
    let built = 0, cleared = 0; const went = [];
    const d = { character: ch, rig, terrain: { heightAt: () => 1 }, meaning: { strongholds: { _formsFor: "", _build() { built++; } }, strongholdForms: { clear() { cleared++; } } }, reduced: () => true, savedLand: () => "sand", land: "cold", getRealm() { return this.land; }, enterRealm(r) { went.push(r); this.land = r; return Promise.resolve(); } };
    const t = new title.TitleScene(d), before = t.vis(0.016); t.enter(); const busy = t.vis(0.016); await Promise.resolve(); await new Promise((r) => setTimeout(r, 5)); const on = t.vis(0.016);
    pos.set(90, 3, 90); ch.facing = 9; rig.yaw = 9; await t.leave(false);
    return [before === 0 && busy === 0 && on > 0 && t.vis(0.016) === 0 && pos.x === 5 && pos.z === 7 && ch.facing === 1.2 && rig.yaw === 0.4 && went.join() === "sand,cold" && cleared > 0, { before, busy, on, pos, went }]; });

// ---------------------------------------------------------------- the goal mark
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], P = [1, 0, 0, 0, 0, 1.78], pad = { x: 100, t: 100, b: 180 };
await check("the goal mark is on the place, or at the border on the side it lies", () => {
    const at = (x, y, z) => ({ ...goal.placeGoal(I, P, x, y, z, 1280, 720, pad, {}) }), a = at(0, 0, -50), r = at(80, 0, -10), l = at(-80, 0, -10), back = at(3, 0, 40), up = at(0, 500, -50);
    const inside = [a, r, l, back, up].every((o) => o.x >= 100 && o.x <= 1180 && o.y >= 100 && o.y <= 540);
    return [a.x === 640 && a.y === 360 && !a.edge && r.edge && r.side === 1 && r.x === 1180 && l.side === -1 && l.x === 100 && back.edge && back.side === 1 && inside, { a, r, l, back, up }]; });

// ---------------------------------------------------------------- the cards
const stageOf = (combat) => { const st = { combat, part: null, add(p) { this.part = p; return p; }, on() { return !!this.part && this.part.wants() && this.part.may(this.combat); } }; return st; };
await check("a stronghold, its captain and its fall each get a card; a chapter waits for the fight to end; held time holds the card", () => {
    const B = bus(), st = stageOf(true), c = new cards.MissionCards({ bus: B, stage: st }), up = () => c.el.classList.contains("up"), run = (s) => { for (let t = 0; t < s; t += 0.05) c.update(0.05); };
    B.emit("mission:chapter", { chapter: 2, title: "The Sand", line: "x" }); run(1); const waits = !up(); st.combat = false; c.update(0.05); const t1 = c._t.textContent, shown = up();
    const left = c.left; for (let i = 0; i < 100; i++) c.update(0); const held = c.left === left; run(6); const gone = !up(); st.combat = true;
    const seen = []; for (const [e, p] of [["stronghold:start", { name: "Rimefast", line: "Break the gate" }], ["garrison:captain", { name: "Old Hoar" }], ["mission:done", { kind: "anchor", title: "Rimefast is free", line: "", reward: "+1" }]]) { B.emit(e, p); c.update(0.05); seen.push(c._t.textContent); run(6); }
    B.emit("mission:done", { title: "old" }); B.emit("run:loaded", {}); c.update(0.05);
    return [waits && shown && t1 === "The Sand" && held && gone && seen.join("|") === "Rimefast|Old Hoar|Rimefast is free" && !up(), { waits, shown, t1, held, gone, seen }]; });

// ---------------------------------------------------------------- the mission panel
await check("the panel says what to do, where, why and how far along, and writes nothing while nothing changes", () => {
    const B = bus(), V = { chapter: 1, chapterTitle: "The Cold", title: "Break the gate", why: "It is the weakest hold", what: "Ride to Rimefast", where: "Rimefast", done: 2, total: 7, state: "ride", id: "anchor.cold.shrine_e", step: { have: 0, need: 0 }, bar: -1, clock: -1, wave: 0, waves: 0, rev: 1, realm: "cold" };
    const t = new track.QuestTracker({ bus: B, getRealm: () => "cold", input: { locked: true }, overlay: null, character: { position: { x: 0, z: 0 } }, mission: { view: V } });
    B.emit("quest:step", { id: "cold.2", index: 1, n: 1, realm: "cold", title: "old words", text: "old words", tracker: "old words" }); t.update(0.016);
    const w = t.el.textContent, all = ["Break the gate", "Ride to Rimefast", "It is the weakest hold", "Chapter 1"].every((s) => w.includes(s)), lit = t.el.querySelectorAll(".qt-pips i").filter((i) => i.classList.contains("lit")).length;
    V.waves = 3; V.wave = 2; V.bar = 0.5; V.step.have = 4; V.step.need = 12; V.rev++; t.update(0.016); const f = t.el.textContent;
    return [all && !w.includes("old words") && lit === 2 && f.includes("wave 2 of 3") && f.includes("4 / 12"), { w, lit, f }]; });

// ---------------------------------------------------------------- pictures
await check("every relic, boon and Art has its own picture on the sheet", async () => {
    const R = await imp("progression/relics.js"), src = text("src/progression/boons.js") + text("src/quests/storyText.js"), S = ["cold", "sand", "ash"].flatMap((r) => R.RELICS_BY_REALM[r]);
    const own = new Set(S.map(pics.relicPic)); const boons = [...new Set([...src.matchAll(/"(boon\.[a-zA-Z]+)": \{/g)].map((m) => m[1]))], tab = text("src/ui/face/pictures.js");
    const miss = boons.filter((b) => !new RegExp("\\b" + b.slice(5) + ":").test(tab));
    return [S.length === 12 && own.size === 12 && boons.length >= 12 && !miss.length && pics.artPic("vortex", "ash") === "background-position:100% 50%", { own: own.size, boons: boons.length, miss }]; });

// ---------------------------------------------------------------- one run, one word
await check("riding through a crowd says 'pass' once or twice, not over every head", () => {
    const reg = { eventCount: 0, evType: [], evId: [], evTag: [], evAmt: [], evX: [], evY: [], evZ: [], time: 0 }, f = new flt.Floaters(reg, { camera: { matrixWorldInverse: { elements: I }, projectionMatrix: { elements: I } } });
    let n = 0; f._spawn = (x, y, z, t) => { if (/PASS/.test(t)) n++; }; inputOn(); const sh = globalThis.FFG; globalThis.FFG = null;
    for (let k = 0; k < 12; k++) { reg.eventCount = 1; reg.evType[0] = 3; reg.evId[0] = k + 1; reg.evTag[0] = k < 4 ? "pass x" + (k + 2) : "pass x5"; reg.evAmt[0] = 0; reg.evX[0] = reg.evY[0] = 0; reg.evZ[0] = -9; f.update(0.016); reg.time += 0.1; }
    globalThis.FFG = sh; return [n >= 1 && n <= 4, n]; });
function inputOn() { INPUT.locked = true; }

// ---------------------------------------------------------------- the strip
await check("the goal's mark on the compass is dead centre when the goal is dead ahead, and moves with the letters", async () => {
    const { Compass } = await imp("ui/compass.js"); INPUT.locked = true; const sh = globalThis.FFG; globalThis.FFG = null;
    const t = { valid: true, realm: "cold", x: 0, z: -100 }, cam = { fov: 55, aspect: 1.78, matrixWorld: { elements: I } };
    const c = new Compass({ input: { locked: true }, getRealm: () => "cold", questTracker: { target: t }, rig: { camera: cam }, character: { position: { x: 0, z: 0 } } });
    const at = (x, z) => { t.x = x; t.z = z; c.update(0.016); return +(/-?[\d.]+/.exec(c._tick.style.transform) || [NaN])[0]; };
    const out = [at(100, 0), at(0, -100), at(100, -100), at(-100, 100)]; globalThis.FFG = sh;
    return [out[0] === 150 && out[1] === 0 && out[2] === 99 && out[3] === -150, out]; });

// ---------------------------------------------------------------- reading
await check("the map and the journal hold the world while they are open, and never lift another hold", async () => {
    const F = await imp("ui/face/face.js"), B = bus(), S = { freezeTime: false }, sh = globalThis.FFG, out = [];
    if (!F.Face || !F.Face.prototype._pages) return [false, "nothing holds it"];
    F.Face.prototype._pages.call({ ctx: { bus: B, S } });
    globalThis.FFG = { shell: { phase: "playing" } };
    B.emit("ui:open", { panel: "map" }); out.push(S.freezeTime); B.emit("ui:close", { panel: "map" }); out.push(!S.freezeTime);
    B.emit("ui:open", { panel: "journal" }); globalThis.FFG.shell.phase = "paused"; B.emit("ui:close", { panel: "journal" }); out.push(S.freezeTime);
    globalThis.FFG.shell.phase = "playing"; B.emit("ui:open", { panel: "map" }); B.emit("ui:close", { panel: "map" }); out.push(S.freezeTime);
    globalThis.FFG = sh; return [out.every(Boolean), out]; });

// ---------------------------------------------------------------- house rules
await check("no dice, no backticks in shader strings, and every event the face hears is in the catalogue", () => {
    const files = ["face", "frontDoor", "goalMarker", "missionCards", "titleScene", "uiSound", "pictures"].map((n) => [n, text("src/ui/face/" + n + ".js")]), cat = text("src/quests/events.js");
    const dice = files.filter(([, s]) => /Math\.random/.test(s) || !s).map(([n]) => n), ev = files.flatMap(([, s]) => [...s.matchAll(/\.on\("([a-z]+:[a-zA-Z]+)"/g)].map((m) => m[1])), lost = ev.filter((e) => !cat.includes("'" + e + "'"));
    return [!dice.length && ev.length >= 5 && !lost.length, { dice, lost }]; });

console.log("m10face: " + pass + " passed, " + bad.length + " failed");
process.exit(bad.length ? 1 : 0);
