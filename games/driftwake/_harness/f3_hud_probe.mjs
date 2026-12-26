// f3_hud_probe.mjs -- lane F3 before/after proof for hud.update and
// minimap.update allocation, plus the correctness the fix must keep.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/f3_hud_probe.mjs
//
// REAL: ui/hud.js and ui/minimap.js from the working tree (AFTER) and the
// same two files as committed at HEAD (BEFORE, extracted with `git show` into
// <tmp>/driftwake_f3_before, their one import rewritten to the live
// core/input.js so both share the same input singleton).
// STUB: the DOM (node_dom_shim + hunt_hud_alloc's descendant-selector and
// counting-2D-context extensions). Method = hunt_hud_alloc's: new-space bytes
// per call over 10k-call windows after tier-up, best of 8 minus the floor.
// Scenarios: STEADY (values fixed) and REGEN (mana and health move EVERY call,
// the common in-play case: bar fill and readout change many frames a second).
import { installDom, Element } from "./node_dom_shim.mjs";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
installDom();
globalThis.innerWidth = 1280; globalThis.innerHeight = 720; globalThis.devicePixelRatio = 1;
{
    const qsa = Element.prototype.querySelectorAll;
    Element.prototype.querySelectorAll = function (sel) {
        const groups = sel.split(",").map((x) => x.trim());
        const out = [];
        for (const g of groups) {
            const parts = g.split(/\s+/);
            let set = qsa.call(this, parts[0]);
            for (let i = 1; i < parts.length; i++) {
                const next = [];
                for (const el of set) for (const ch of qsa.call(el, parts[i])) if (next.indexOf(ch) < 0) next.push(ch);
                set = next;
            }
            for (const el of set) if (out.indexOf(el) < 0) out.push(el);
        }
        return out;
    };
    Element.prototype.querySelector = function (sel) { return this.querySelectorAll(sel)[0] || null; };
    const make2d = () => ({
        fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "",
        clearRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {},
        fill() {}, stroke() {}, save() {}, restore() {}, translate() {}, rotate() {},
        fillText() {}, putImageData() {}, drawImage() {}, setTransform() {},
        createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    });
    Element.prototype.getContext = function () { return this._g2d || (this._g2d = make2d()); };
}
if (typeof globalThis.gc !== "function") { console.log("NOT RUN: needs --expose-gc"); process.exit(3); }

const HERE = dirname(fileURLToPath(import.meta.url));
const GAME = join(HERE, "..");
const inputUrl = pathToFileURL(join(GAME, "src", "core", "input.js")).href;
const beforeDir = join(tmpdir(), "driftwake_f3_before");
mkdirSync(beforeDir, { recursive: true });
for (const f of ["hud.js", "minimap.js"]) {
    const src = execFileSync("git", ["show", "HEAD:./src/ui/" + f], { cwd: GAME, encoding: "utf8" });
    writeFileSync(join(beforeDir, f), src.replace('"../core/input.js"', JSON.stringify(inputUrl)));
}
const v8 = await import("node:v8");
const { input } = await import("../src/core/input.js");
const AFTER = { ...(await import("../src/ui/hud.js")), ...(await import("../src/ui/minimap.js")) };
const BEFORE = {
    ...(await import(pathToFileURL(join(beforeDir, "hud.js")).href)),
    ...(await import(pathToFileURL(join(beforeDir, "minimap.js")).href)),
};
input.locked = true;

const newSpace = () => v8.getHeapSpaceStatistics().find((s) => s.space_name === "new_space").space_used_size;
const N = 10000, SLICES = 10;
function win(fn) {
    globalThis.gc();
    const h0 = newSpace();
    let prev = h0;
    for (let s = 0; s < SLICES; s++) {
        for (let k = 0; k < N / SLICES; k++) fn(k);
        const h = newSpace();
        if (h < prev) return Infinity;
        prev = h;
    }
    return prev - h0;
}
function best(fn, reps) { let b = Infinity; for (let r = 0; r < reps; r++) { const v = win(fn); if (v < b) b = v; } return b; }
const nop = () => {};
win(nop); win(nop);
const floor = Math.max(win(nop), win(nop));
const per = (b) => b === Infinity ? "scavenged" : Math.max(0, Math.round((b - floor) / N * 10) / 10);

const terrain = { heightAt(x, z) { return Math.sin(x * 0.05) + Math.cos(z * 0.07); }, normalAt(x, z, o) { return o; } };
// The shim's own DOM writes allocate (textContent builds a TextNode + child
// array in JS); a browser does that in C++, off the V8 heap. So the alloc
// windows run on a second Hud whose bar/readout element refs are swapped for
// plain sinks (a string pointer store, 0 B) -- what is left is the GAME code's
// own allocation. Correctness is read off a Hud with the real shim elements.
function sinkDom(hud) {
    for (const k of Object.keys(hud)) {
        if (!(hud[k] instanceof Element)) continue;
        if (!/^_(health|mana)(Fill|Val|Cur|Max)$/.test(k)) continue;
        hud[k] = { textContent: "", style: { transform: "" } };
    }
}
function measure(M) {
    const c = { health: 87.4, healthMax: 100, mana: 63.2, manaMax: 100,
        position: { x: 12, y: 0, z: -7 }, facing: 0.3, velocity: { x: 0, y: 0, z: 0 } };
    const hudReal = new M.Hud(c);
    const hud = new M.Hud(c);
    sinkDom(hud);
    const mm = new M.Minimap(c, terrain);
    const steadyH = () => hud.update();
    // REGEN: mana climbs 0 -> 100 in 0.07 steps (wraps), health 0.013 a call;
    // the warm-up passes below visit every value first (cache fill = 1x).
    let k = 0;
    const regenH = () => {
        k++;
        c.mana = (k * 0.07) % 100;
        c.health = 50 + ((k * 0.013) % 50);
        hud.update();
    };
    const steadyM = () => mm.update();
    for (let i = 0; i < 6; i++) { win(steadyH); win(regenH); win(steadyM); }
    const out = {
        hudSteady_B: per(best(steadyH, 8)),
        hudRegen_B: per(best(regenH, 8)),
        minimapSteady_B: per(best(steadyM, 8)),
    };
    // correctness snapshot at a fixed state
    c.health = 87.4; c.healthMax = 100; c.mana = 63.2; c.manaMax = 100;
    hudReal.update();
    const vals = hudReal.el.querySelectorAll(".hud-val").map((e) => e.textContent);
    const fills = hudReal.el.querySelectorAll(".hud-fill").map((e) => e.style.transform);
    out.readouts = vals; out.fills = fills;
    c.healthMax = 143; c.health = 0;
    hudReal.update();
    out.afterLevelUpAndDeath = hudReal.el.querySelectorAll(".hud-val").map((e) => e.textContent);
    return { out, hud, mm, c };
}
const before = measure(BEFORE).out;
const A = measure(AFTER);
const after = A.out;

// Minimap cadence (AFTER): redraws counted over 120 still frames (60 Hz
// = 2 s; the old 200 ms clock = 10), and a 50 m jump redraws on that frame.
let redraws = 0;
const orig = A.mm._redrawTerrain.bind(A.mm);
A.mm._redrawTerrain = (x, z) => { redraws++; orig(x, z); };
A.mm._sinceRedraw = 0;
for (let i = 0; i < 120; i++) A.mm.update();
const still120 = redraws;
redraws = 0;
A.c.position.x += 50;
A.mm.update();
const jumpFrame = redraws;
const drawnAt = Array.from(A.mm._drawnAt);

console.log("BEFORE " + JSON.stringify(before));
console.log("AFTER  " + JSON.stringify(after));
console.log("minimap AFTER: terrain redraws in 120 still frames = " + still120 +
    " (old 200 ms clock at 60 Hz = 10); redraw on the 50 m jump frame = " + jumpFrame +
    "; drawn around " + JSON.stringify(drawnAt));
const same = JSON.stringify(before.readouts) === JSON.stringify(after.readouts) &&
    JSON.stringify(before.afterLevelUpAndDeath) === JSON.stringify(after.afterLevelUpAndDeath);
const ok = after.hudSteady_B === 0 && after.hudRegen_B === 0 && after.minimapSteady_B === 0 &&
    same && still120 === 10 && jumpFrame === 1;
console.log("VERDICT " + (ok
    ? "PASS: hud.update 0 B/call steady AND regen (before " + before.hudSteady_B + " / " + before.hudRegen_B +
      "), minimap.update 0 B/call (before " + before.minimapSteady_B + "); readouts identical to before; cadence 10/120 + jump redraw"
    : "FAIL " + JSON.stringify({ same, still120, jumpFrame })));
process.exit(0);
