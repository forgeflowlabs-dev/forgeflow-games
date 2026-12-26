// hunt_hud_alloc.mjs -- lane HUNT repro for lead 3: hud.update() allocates on
// every steady frame (the HP / mana readout strings are BUILT before they are
// compared), measured against the empty-loop floor; minimap.update() whole and
// its performance.now() read alone for the second half of the lead.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/hunt_hud_alloc.mjs
//
// REAL: ui/hud.js (Hud.update), ui/minimap.js (Minimap.update).
// STUB: the DOM (node_dom_shim -- its canvas 2D context is a shim, so minimap
// numbers include shim cost and are indicative only), a still controller.
// Method = lane Q/U's: new-space bytes over 50k-call windows after V8 tier-up,
// best window minus the empty-loop floor.
import { installDom, Element } from "./node_dom_shim.mjs";
const dom = installDom();
globalThis.innerWidth = 1280; globalThis.innerHeight = 720; globalThis.devicePixelRatio = 1;
// lane U's shim extensions (qa_ui_node.mjs:40-71): descendant selectors and a
// 2D context whose draw calls only count (no allocation of their own).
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
    let calls = 0;
    const make2d = () => ({
        fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "",
        clearRect() { calls++; }, beginPath() { calls++; }, closePath() { calls++; },
        moveTo() { calls++; }, lineTo() { calls++; }, arc() { calls++; }, ellipse() { calls++; },
        fill() { calls++; }, stroke() { calls++; }, save() {}, restore() {}, translate() {}, rotate() {},
        fillText() { calls++; }, putImageData() { calls++; }, drawImage() { calls++; }, setTransform() {},
        createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    });
    Element.prototype.getContext = function () { return this._g2d || (this._g2d = make2d()); };
}
const v8 = await import("node:v8");
const { Hud } = await import("../src/ui/hud.js");
const { Minimap } = await import("../src/ui/minimap.js");
const { input } = await import("../src/core/input.js");

if (typeof globalThis.gc !== "function") { console.log("NOT RUN: needs --expose-gc"); process.exit(3); }
const c = { health: 87.4, healthMax: 100, mana: 63.2, manaMax: 100,
    position: { x: 12, y: 0, z: -7 }, facing: 0.3, velocity: { x: 0, y: 0, z: 0 } };
const hud = new Hud(c);
input.locked = true;          // the HUD shows only under lock
const terrain = { heightAt() { return 0; }, normalAt(x, z, o) { return o; } };
let mm = null;
try { mm = new Minimap(c, terrain); } catch (e) { console.log("minimap construct failed: " + e.message); }

const newSpace = () => v8.getHeapSpaceStatistics().find((s) => s.space_name === "new_space").space_used_size;
const N = 10000, SLICES = 10;   // smaller than lane U's 50k: hud.update scavenged every 50k window
function win(fn) {
    globalThis.gc();
    const h0 = newSpace();
    let prev = h0;
    for (let s = 0; s < SLICES; s++) {
        for (let k = 0; k < N / SLICES; k++) fn(k);
        const h = newSpace();
        if (h < prev) return Infinity;          // a scavenge landed inside: invalid
        prev = h;
    }
    return prev - h0;
}
function best(fn, reps) {
    let b = Infinity;
    for (let r = 0; r < reps; r++) { const v = win(fn); if (v < b) b = v; }
    return b;
}
const nop = () => {};
win(nop); win(nop);
const floor = Math.max(win(nop), win(nop));
// Warm everything to tier-up first (Lane Q: interpreter tiers box doubles).
for (let i = 0; i < 6; i++) { win(() => hud.update()); if (mm) win(() => mm.update()); }

// The two lines of hud.update() that build the readouts, verbatim
// (hud.js:215 and :220), alone.
let sink = "";
const last = { h: "", m: "" };
const twoStrings = () => {
    // used exactly as hud.js uses them: compared against the last string
    const hTxt = `${Math.round(c.health)} / ${c.healthMax}`;
    if (hTxt !== last.h) last.h = hTxt;
    const mTxt = `${Math.round(c.mana)} / ${c.manaMax}`;
    if (mTxt !== last.m) last.m = mTxt;
};
// The same comparison done on integers (what a fix would compare) — control.
let lastH = -1, lastHM = -1, lastM = -1, lastMM = -1;
const intCompare = () => {
    const h = Math.round(c.health), hm = c.healthMax, m = Math.round(c.mana), mmx = c.manaMax;
    if (h !== lastH || hm !== lastHM) { lastH = h; lastHM = hm; }
    if (m !== lastM || mmx !== lastMM) { lastM = m; lastMM = mmx; }
};
const tbuf = new Float64Array(1);
const perfNow = () => { tbuf[0] = performance.now(); };

const per = (b) => b === Infinity ? "scavenged" : Math.max(0, Math.round((b - floor) / N * 10) / 10);
const out = {
    floorBytesPerWindow: floor,
    hudUpdate_B_per_call: per(best(() => hud.update(), 8)),
    hudReadoutTemplateStrings_B_per_call: per(best(twoStrings, 8)),
    integerCompareControl_B_per_call: per(best(intCompare, 8)),
    minimapUpdate_B_per_call: mm ? per(best(() => mm.update(), 8)) : "not constructed",
    performanceNowAlone_B_per_call: per(best(perfNow, 8)),
};
console.log(JSON.stringify(out));
console.log("VERDICT " + (out.hudUpdate_B_per_call > 1 && out.hudReadoutTemplateStrings_B_per_call > 1
    ? "hud.update ALLOCATES every steady frame; the two readout template strings alone account for " +
      out.hudReadoutTemplateStrings_B_per_call + " of " + out.hudUpdate_B_per_call + " B/call"
    : "hud.update at floor") + (sink ? "" : ""));
process.exit(0);
