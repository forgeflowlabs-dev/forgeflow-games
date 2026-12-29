/**
 * WHAT IS STILL TO BE DONE HERE, MARKED [M10 CLEAR]: one small mark over every
 * burrow, chain, bowl, vent or brother the mission names, with the picture of
 * what is done to it (ride, shoot, strike, light). The one the panel's distance
 * speaks of is larger and says the verb in words; off the screen it waits at the
 * border with an arrow. Under each: how much is left of it, or of its time.
 *
 * It only reads: ctx.strongholds (things, goal, handle) and ctx.journeys.acts
 * (marks). `gather` is pure of the page and is what the node check asks.
 * A steady frame writes nothing but a transform that moved a whole pixel.
 */
import { hudShown } from "../questTracker.js";
import { placeGoal } from "./goalMarker.js";
import { HUD, pushOut } from "./hudRects.js";
import { MK } from "../../quests/journeysMore.js";

export const MOST = 9;
/** What is done to it: the picture, and the word under the nearest. */
export const VERB = { ride: 0, shoot: 1, strike: 2, light: 3, stand: 4, wait: 5 };
const ICON = [
    '<path d="M4 15l8-9 8 9M4 21l8-9 8 9" fill="none" stroke="#10161c" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"/>',
    '<circle cx="12" cy="13" r="5.6" fill="none" stroke="#10161c" stroke-width="2.8"/><path d="M12 3v6M12 17v6M2 13h6M16 13h6" stroke="#10161c" stroke-width="2.8"/>',
    '<path d="M5 21L19 5M5 5l14 16" stroke="#10161c" stroke-width="3.4" stroke-linecap="round"/>',
    '<path d="M12 2c1 5 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 2 3 4 1-3 1-6 1-9z" fill="#10161c"/>',
    '<circle cx="12" cy="13" r="7.6" fill="none" stroke="#10161c" stroke-width="3"/><circle cx="12" cy="13" r="2.6" fill="#10161c"/>',
    '<path d="M6 4h12L6 22h12z" fill="none" stroke="#10161c" stroke-width="2.8" stroke-linejoin="round"/>',
];
const WORD = {
    gate: "Hit it at full speed", chain: "Shoot", bell: "Shoot the bell", look: "Shoot", singer: "Strike down", cage: "Ride through",
    nest: "Ride over", crew: "Beat its crew", engine: "Ram it", torch: "Ride past", ember: "Ride to it", brother: "Strike down",
    rises: "Fell the other", vent: "Ride over", loop: "Ride a ring around", thief: "Catch", flame: "Take the flame", bring: "Bring the flame", stone: "Ride to the stone",
    stand: "Stay in the ring", last: "Still standing", captain: "Captain",
};

/** @returns {any[]} the marks, made once */
export function makeMarks() { const A = []; for (let i = 0; i < MOST; i++) A.push({ on: false, x: 0, y: 0, z: 0, verb: 0, word: "", bar: -1, hot: false, d: 0 }); return A; }

let N = 0;
function put(A, x, y, z, verb, word, bar, hot) {
    if (N >= MOST) return;
    const m = A[N++];
    m.on = true; m.x = x; m.y = y; m.z = z; m.verb = verb; m.word = word; m.bar = bar; m.hot = hot;
}

/**
 * Everything the present job still asks for.
 * @param {any} S strongholds @param {any} T terrain @param {any} J journeys @param {any} R registry @param {any[]} A from makeMarks
 * @returns {number} how many
 */
export function gather(S, T, J, R, c, A) {
    N = 0;
    const L = S && S.live;
    if (L && S.ph !== "ride") {
        const p = S.phase, op = p && !S._opDone ? p.op : "";
        if (!p) { if (S._to(L) > 9) put(A, L.x, L.y + 7, L.z, VERB.stand, WORD.stone, -1, false); }
        else if (op && !S._acting) things(S, T, R, op, L, A);
        else if (S._acting && J && J.acts) acts(J.acts, T, p.op, A);
        else if (!op) fighters(S, R, A);
    }
    for (let i = N; i < MOST; i++) A[i].on = false;
    return N;
}

function things(S, T, R, op, L, A) {
    if (op === "hold") { if (S.bad) put(A, L.x, L.y + 6, L.z, VERB.stand, WORD.stand, -1, true); return; }
    const n = op === "embers" ? S.things.length : S.tn;
    for (let i = 0; i < n; i++) {
        const o = S.things[i];
        if (!o.on || op !== "torches" && op !== "keep" && op !== "twins" && o.st === 2) continue;
        const y = o.y;
        if (op === "gate") put(A, o.x, y + 4.5, o.z, VERB.ride, WORD.gate, -1, false);
        else if (op === "chains") put(A, o.x, y + 6.2, o.z, VERB.shoot, WORD.chain, o.v, false);
        else if (op === "bell") put(A, o.x, y + 4.4, o.z, VERB.shoot, WORD.bell, o.v, false);
        else if (op === "ledges") put(A, o.x, y + 3.4, o.z, VERB.shoot, WORD.look, o.v, false);
        else if (op === "rite") put(A, o.x, T.heightAt(o.x, o.z) + 3.1, o.z, VERB.strike, WORD.singer, share(R, o.v), false);
        else if (op === "cages") put(A, o.x, y + 3.4, o.z, VERB.ride, WORD.cage, -1, false);
        else if (op === "nests") put(A, o.x, y + 3.0, o.z, VERB.ride, WORD.nest, -1, false);
        else if (op === "engines") put(A, o.x, y + 5.0, o.z, o.st === 1 ? VERB.ride : VERB.strike, o.st === 1 ? WORD.engine : WORD.crew, -1, o.st === 1);
        else if (op === "torches" || op === "keep") put(A, o.x, y + 3.2, o.z, VERB.light, WORD.torch, o.v, op === "keep" && o.v < 0.35);
        else if (op === "embers") put(A, o.x, T.heightAt(o.x, o.z) + 3, o.z, VERB.ride, WORD.ember, o.v, o.v < 0.35);
        else if (op === "twins") {
            if (o.st === 2) put(A, o.x, T.heightAt(o.x, o.z) + 2, o.z, VERB.wait, WORD.rises, o.t / Math.max(1, S.phase.need), true);
            else put(A, o.x, T.heightAt(o.x, o.z) + 4, o.z, VERB.strike, WORD.brother, share(R, o.v), false);
        }
    }
}

function acts(a, T, op, A) {
    const M = a.marks;
    if (op === "vents") { for (let i = 0; i < a.mn; i++) { const o = i * MK; if (M[o + 2] !== 2) put(A, M[o], T.heightAt(M[o], M[o + 1]) + 3, M[o + 1], VERB.ride, WORD.vent, M[o + 3], M[o + 3] > 0.7); } }
    else if (op === "loop") { for (let i = 0; i < a.need; i++) { const o = i * MK; if (M[o + 2] !== 2) put(A, M[o], T.heightAt(M[o], M[o + 1]) + 3.2, M[o + 1], VERB.stand, WORD.loop, -1, false); } }
    else if (op === "chase") put(A, a.goal.x, T.heightAt(a.goal.x, a.goal.z) + 3.4, a.goal.z, VERB.ride, WORD.thief, -1, false);
    else put(A, a.goal.x, T.heightAt(a.goal.x, a.goal.z) + 5, a.goal.z, a.it.held ? VERB.ride : VERB.light, a.it.held ? WORD.bring : WORD.flame, a.it.held ? a.meter : -1, a.it.held && a.bad);
}

/** The last few of a garrison, wherever they stand, and the captain. */
function fighters(S, R, A) {
    const h = S.handle;
    if (!h || h.state === "won" || h.state === "idle") return;
    if (h._cap && h._cap.length) { for (let i = 0; i < h._cap.length; i++) body(R, h._cap[i], WORD.captain, A); return; }
    if (!h._ids || h.alive > 3 || h._q && h._q.length) return;
    for (let i = 0; i < h._ids.length; i++) if (h._ids[i] > 0) body(R, h._ids[i], WORD.last, A);
}
function body(R, id, word, A) { const s = R.slot(id); if (s >= 0 && R.hp[s] > 0) put(A, R.x[s], R.y[s] + 3.4, R.z[s], VERB.strike, word, -1, false); }
function share(R, id) { const s = id > 0 ? R.slot(id) : -1; return s < 0 ? 0 : Math.max(0, R.hp[s] / R.hpMax[s]); }

export class TaskMarks {
    constructor(ctx) {
        this.ctx = ctx; this.marks = makeMarks(); this.n = 0; this.main = -1;
        const el = this.el = document.createElement("div");
        el.id = "dw-tasks"; el.setAttribute("aria-hidden", "true");
        this._e = [];
        for (let i = 0; i < MOST; i++) {
            const d = document.createElement("div");
            d.className = "tm";
            d.innerHTML = '<div class="tm-s"><svg class="tm-p" viewBox="0 0 34 42"><path d="M17 1 32 15 25 40H9L2 15Z" fill="#10161c"/><path class="tm-c" d="M17 4.6 28.4 15.8 22.8 36.4H11.2L5.6 15.8Z"/></svg>' +
                '<svg class="tm-i" viewBox="0 0 24 26"></svg><div class="tm-b"><i></i></div><svg class="tm-a" viewBox="0 0 20 20"><path d="M3 2l14 8-14 8 4-8z" fill="#fff3d6" stroke="#10161c" stroke-width="1.8"/></svg><div class="tm-w"></div></div>';
            el.appendChild(d);
            this._e.push({ d, i: d.querySelector(".tm-i"), b: d.querySelector(".tm-b"), f: d.querySelector(".tm-b i"), w: d.querySelector(".tm-w"), a: d.querySelector(".tm-a"),
                on: false, x: 1e9, y: 1e9, verb: -1, word: "", m: -1, q: -2, hot: false, main: false, edge: false, side: 0 });
        }
        document.body.appendChild(el);
        this._o = { x: 0, y: 0, edge: false, side: 1 }; this._pad = { x: 70, t: 60, b: 120 }; this._show = false;
    }

    /** Something is marked: the goal mark steps aside for it. */
    get up() { return this._show && this.n > 0; }

    update(dt) {
        const C = this.ctx, S = C.strongholds, c = C.character, cam = C.rig && C.rig.camera, B = document.body.classList;
        const show = hudShown(C.input, C.overlay) && !!S && !!S.live && !!c && !!cam && !B.contains("dw-boss") && !B.contains("dw-cinematic");
        if (show !== this._show) { this._show = show; this.el.classList.toggle("show", show); }
        if (!show) { this.n = 0; return; }
        if (dt > 0) this.n = gather(S, C.terrain, C.journeys, C.registry, c, this.marks);
        const A = this.marks, n = this.n, p = c.position, w = innerWidth, h = innerHeight, touch = B.contains("dw-touch");
        // the one the panel means: nearest to its goal
        let main = -1, bd = Infinity;
        for (let i = 0; i < n; i++) { const m = A[i], x = m.x - S.goal.x, z = m.z - S.goal.z, d = x * x + z * z; if (d < bd) { bd = d; main = i; } m.d = Math.sqrt((m.x - p.x) * (m.x - p.x) + (m.z - p.z) * (m.z - p.z)); }
        if (n > 0 && (S.ph === "fight" || S.ph === "captain")) { main = 0; for (let i = 1; i < n; i++) if (A[i].d < A[main].d) main = i; }
        this.main = main;
        const P = this._pad, k = Math.max(0.6, h / 1000);
        const u = HUD.ui;
        P.x = touch ? 160 : Math.max(96 * u, 100 * k); P.t = Math.max(48 * u, 70 * k); P.b = touch ? 190 * k : 150 * k;
        for (let i = 0; i < MOST; i++) this._one(this._e[i], i < n ? A[i] : null, i === main, cam, w, h, P);
    }

    _one(e, m, main, cam, w, h, P) {
        let on = m !== null;
        const o = this._o;
        if (on) {
            placeGoal(cam.matrixWorldInverse.elements, cam.projectionMatrix.elements, m.x, m.y, m.z, w, h, P, o);
            if (o.edge && !main) on = false;            // one arrow is a direction, eight are noise
            else pushOut(o, HUD.r, HUD.n, (main ? 74 : 16) * HUD.ui, (main ? 44 : 34) * HUD.ui, (main ? 40 : 14) * HUD.ui, w, h);
        }
        if (on !== e.on) { e.on = on; e.d.classList.toggle("on", on); }
        if (!on) return;
        if (o.x !== e.x || o.y !== e.y) { e.x = o.x; e.y = o.y; e.d.style.transform = "translate(" + o.x + "px," + o.y + "px)"; }
        if (main !== e.main) { e.main = main; e.d.classList.toggle("main", main); e.word = "?"; }
        if (m.hot !== e.hot) { e.hot = m.hot; e.d.classList.toggle("hot", m.hot); }
        if (m.verb !== e.verb) { e.verb = m.verb; e.i.innerHTML = ICON[m.verb]; }
        const edge = main && o.edge;
        if (edge !== e.edge) { e.edge = edge; e.d.classList.toggle("edge", edge); }
        if (edge && o.side !== e.side) { e.side = o.side; e.a.style.transform = "translateX(" + o.side * 30 + "px)" + (o.side < 0 ? " scaleX(-1)" : ""); }
        const q = m.bar < 0 ? -1 : Math.round(Math.min(1, m.bar) * 24);
        if (q !== e.q) { if ((q < 0) !== (e.q < 0) || e.q === -2) e.b.classList.toggle("on", q >= 0); e.q = q; if (q >= 0) e.f.style.transform = "scaleX(" + (q / 24).toFixed(3) + ")"; }
        if (main) {
            const d = Math.round(m.d);
            if (m.word !== e.word || d !== e.m) { e.word = m.word; e.m = d; e.w.textContent = d > 6 ? m.word + "  " + d + " m" : m.word; }
        }
    }
}
