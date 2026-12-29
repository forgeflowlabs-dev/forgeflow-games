/**
 * THE GOAL, IN THE WORLD [M10 FACE]: one mark over the place the mission points
 * at, with its distance; at the edge of the screen when it is behind you.
 * Reads questTracker.target, the same goal the compass, both maps and the beam
 * use. Steps aside at the place itself and while a fight is on there.
 * Writes the page only when a whole pixel or a whole metre changes.
 */
import { hudShown } from "../questTracker.js";
import { HUD, pushOut } from "./hudRects.js";

/** Closer than this the place speaks for itself. */
const NEAR_M = 34, NAME_M = 420, LIFT = 9;

/**
 * Where on the screen (pure; `out` is reused). edge = held at the border.
 * @param {ArrayLike<number>} v view matrix elements @param {ArrayLike<number>} p projection elements
 */
export function placeGoal(v, p, x, y, z, w, h, pad, out) {
    const cx = v[0] * x + v[4] * y + v[8] * z + v[12], cy = v[1] * x + v[5] * y + v[9] * z + v[13], cz = v[2] * x + v[6] * y + v[10] * z + v[14];
    const front = cz < -0.5, d = front ? -cz : Math.max(0.5, Math.abs(cz));
    let nx = p[0] * cx / d, ny = p[5] * cy / d;
    const mx = 1 - 2 * pad.x / w, top = 1 - 2 * pad.t / h, bot = 1 - 2 * pad.b / h;
    out.edge = !front || nx < -mx || nx > mx;
    if (out.edge) {
        nx = (cx < 0 ? -1 : 1) * mx;
        ny = Math.max(-0.35, Math.min(0.12, front ? ny : -0.05));   // clear of the mission above and the map below
    }
    ny = Math.max(-bot, Math.min(top, ny));
    out.x = Math.round((nx * 0.5 + 0.5) * w); out.y = Math.round((0.5 - ny * 0.5) * h); out.side = nx < 0 ? -1 : 1;
    return out;
}

export class GoalMarker {
    constructor(ctx) {
        this.ctx = ctx;
        const el = this.el = document.createElement("div");
        el.id = "dw-goal";
        el.innerHTML = '<div class="gm"><svg class="gm-d" viewBox="0 0 34 42" aria-hidden="true"><path d="M17 1 32 15 25 40H9L2 15Z" fill="#10161c"/>' +
            '<path d="M17 5 28 16 22.5 36h-11L6 16Z" fill="var(--land)"/><path d="M17 5 28 16 17 20 6 16Z" fill="#fff" opacity=".55"/></svg>' +
            '<svg class="gm-a" viewBox="0 0 20 20"><path d="M3 2l14 8-14 8 4-8z" fill="var(--land)" stroke="#10161c" stroke-width="1.5"/></svg>' +
            '<div class="gm-n"></div><div class="gm-l"></div></div>';
        document.body.appendChild(el);
        this._n = el.querySelector(".gm-n"); this._l = el.querySelector(".gm-l"); this._a = el.querySelector(".gm-a");
        this._o = { x: 0, y: 0, edge: false, side: 1 }; this._pad = { x: 90, t: 110, b: 190 };
        this._px = 1e9; this._py = 1e9; this._m = -1; this._name = null; this._show = false; this._edge = null; this._dim = false; this._side = 0; this._y = NaN; this._key = 0;
    }

    update(dt) {
        const C = this.ctx, tr = C.questTracker, t = tr && tr.target, c = C.character, cam = C.rig && C.rig.camera;
        this._touch = document.body.classList.contains("dw-touch");
        const realm = C.getRealm ? C.getRealm() : "cold";
        let show = hudShown(C.input, C.overlay) && !!t && t.valid && t.realm === realm && !!c && !!cam && !document.body.classList.contains("dw-boss") && !(C.face && C.face.tasks && C.face.tasks.up);
        if (show) {
            const dx = t.x - c.position.x, dz = t.z - c.position.z, m = Math.round(Math.sqrt(dx * dx + dz * dz));
            show = m > NEAR_M;
            if (show) {
                const key = t.x * 7919 + t.z;
                if (key !== this._key || this._y !== this._y || dt > 0 && m % 40 === 0) { this._key = key; this._y = C.terrain ? C.terrain.heightAt(t.x, t.z) + LIFT : c.position.y + LIFT; }
                const w = innerWidth, h = innerHeight, k = Math.max(0.6, h / 1000), P = this._pad;
                // a phone keeps lamps, map and stick at the side
                P.x = this._touch ? 160 : 90 * k + (w < 760 ? 0 : 20); P.t = 120 * k; P.b = 250 * k;
                const o = placeGoal(cam.matrixWorldInverse.elements, cam.projectionMatrix.elements, t.x, this._y, t.z, w, h, P, this._o);
                pushOut(o, HUD.r, HUD.n, 60 * HUD.ui, 44 * HUD.ui, 46 * HUD.ui, w, h);        // never under the panel, the strip of the compass or the bars
                if (o.x !== this._px || o.y !== this._py) { this._px = o.x; this._py = o.y; this.el.style.transform = "translate(" + o.x + "px," + o.y + "px)"; }
                if (o.edge !== this._edge) { this._edge = o.edge; this.el.classList.toggle("edge", o.edge); }
                if (o.side !== this._side) { this._side = o.side; this._a.style.transform = "translateX(" + o.side * 30 + "px) translateY(-16px)" + (o.side < 0 ? " scaleX(-1)" : ""); }
                if (m !== this._m) { this._m = m; this._n.textContent = m + " m"; }
                const name = m < NAME_M || t.pinned ? t.label : "";
                if (name !== this._name) { this._name = name; this._l.textContent = name; }
                const dim = !!(C.stage && C.stage.combat);
                if (dim !== this._dim) { this._dim = dim; this.el.classList.toggle("dim", dim); }
            }
        }
        if (show !== this._show) { this._show = show; this.el.classList.toggle("show", show); }
    }
}
