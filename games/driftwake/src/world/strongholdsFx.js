/**
 * WHAT STANDS IN A STRONGHOLD'S YARD [M10 MISSION]: ice with people in it,
 * burrows, engines, falling embers; and what stands about when it is free, the
 * people who came back to their anchor. Also the start posts of the races.
 *
 * Sculpted and drawn by quests/journeysProps.js (two more of its instances, one
 * draw each, hidden when empty). Lights go through the eight live slots of the
 * open ride, which quests/journeysFx.js lends when no activity runs.
 *
 * Walls, gate, chains, bell, bowls and storm are world/strongholdForms.js.
 */
import { ActProps } from "../quests/journeysProps.js";
import { MARKS, MK } from "../quests/journeysMore.js";
import { SIEGE } from "./strongholds.js";
import { REALM_ORDER } from "../quests/questData.js";
import { rngSeed } from "../core/rng.js";

const PEOPLE_R = 120, FALL_S = 1.7, FALL_M = 70;
const FORMED = { cages: 1, nests: 1, engines: 1, embers: 1 };

export class StrongholdsFx {
    /** @param {Record<string, any>} ctx strongholds, trials, crystals, landmarks, terrain, character */
    constructor(ctx) {
        this.ctx = ctx; this.S = ctx.strongholds;
        this.yard = new ActProps(ctx); this.about = new ActProps(ctx);
        this._y = { on: false, kind: "", realm: "", marks: new Float32Array(MARKS * MK) };
        this._p = { on: true, kind: "yard", realm: "", marks: new Float32Array(MARKS * MK) };
        this._phase = null; this._look = 0; this._home = ""; this.t = 0; this.lit = false;
        this._folk = [];        // they stop the rider, and only him
        ctx.strongholdsFx = this;
    }

    registerPrepass(depth) { this.yard.registerPrepass(depth); this.about.registerPrepass(depth); }

    dispose() { this.yard.dispose(); this.about.dispose(); }

    /** @param {number} dt */
    update(dt) {
        if (!(dt > 0)) return;
        this.t += dt;
        const S = this.S, L = S.live, r = S.realm;
        if (this._p.realm !== r && r) { this._p.realm = r; this._p.marks.fill(0); this._home = null; this._look = 0; this.about.begin(this._p); this.yard.hide(); this._y.on = false; this._phase = null; }
        const ph = L ? S.phase : null, Y = this._y, M = Y.marks;
        if (ph !== this._phase) {
            this._phase = ph;
            const f = ph && ph.op && FORMED[ph.op] ? ph.op : "";
            if (f) { Y.kind = f; Y.realm = r; Y.on = true; M.fill(0); this._put(M, f); this.yard.begin(Y); } else Y.on = false;
        }
        if (Y.on && L) this._put(M, Y.kind);
        this.yard.update(dt, Y);
        if ((this._look -= dt) <= 0) { this._look = 0.6; this._around(r); }
        this.about.update(dt, this._p);
        this.lit = S.won.t > 0 || (L !== null && S._in && !S._acting);
    }

    _put(M, kind) {
        const S = this.S;
        for (let i = 0; i < SIEGE.THINGS; i++) {
            const t = S.things[i], o = i * MK;
            if (!t.on || (kind !== "embers" && i >= S.need && t.kind === "")) { if (kind === "embers") { M[o] = 0; M[o + 1] = 0; } continue; }
            M[o] = t.x; M[o + 1] = t.z; M[o + 2] = t.st; M[o + 3] = t.v; M[o + 4] = t.yaw;
            if (kind === "embers") { const age = (1 - t.v) * SIEGE.EMBER_S; M[o + 5] = age < FALL_S ? (1 - age / FALL_S) * FALL_M : 0; }
            if (kind === "cages" && i < 5) { const q = (i + 5) * MK; M[q] = t.x; M[q + 1] = t.z; M[q + 2] = t.st; M[q + 4] = t.yaw; }
        }
    }

    /** The people of the nearest free anchor, and the posts of the races. */
    _around(r) {
        const S = this.S, M = this._p.marks, c = this.ctx.character.position, sh = this.ctx.shrine && this.ctx.shrine.positions, T = this.ctx.trials;
        let b = null, bd = PEOPLE_R * PEOPLE_R;
        if (sh) for (let i = 1; i < sh.length; i++) {
            const dx = sh[i].x - c.x, dz = sh[i].z - c.z, d = dx * dx + dz * dz;
            if (d < bd && S.free(r, sh[i].id)) { bd = d; b = sh[i]; }
        }
        const id = b ? b.id : "";
        if (id !== this._home) {
            this._home = id;
            const Z = this.ctx.solids, G = this.ctx.terrain;
            if (Z) for (const q of this._folk) Z.remove(q);
            this._folk.length = 0;
            for (let i = 0; i < 5; i++) {
                const o = i * MK;
                if (!b) { M[o + 2] = 0; continue; }
                const h = rngSeed(REALM_ORDER.indexOf(r) + 1, Math.round(b.x), i + 1, 5) / 4294967296, a = i * 1.257 + h * 0.8, q = 6.8 + h * 3;
                M[o] = b.x + Math.sin(a) * q; M[o + 1] = b.z - Math.cos(a) * q;
                M[o + 2] = 1; this.about._k[i] = 0;
                M[o + 4] = Math.PI - a + (h - 0.5) * 0.7;        // looking at the anchor
                const y = G.heightAt(M[o], M[o + 1]), hx = M[o] - c.x, hz = M[o + 1] - c.z;
                if (Z && hx * hx + hz * hz > 1.2) this._folk.push(Z.add({ x: M[o], z: M[o + 1], r: 0.36, y0: y - 1, top: y + 1.8, tag: "folk", mat: "wood", rider: true }));
            }
        }
        const know = T && T.known && T.readyRealm === r;
        for (let k = 0; k < 3; k++) {
            const o = (5 + k) * MK, q = know ? T.trials[k] : null;
            if (!q) { M[o + 2] = 0; continue; }
            M[o] = q.px; M[o + 1] = q.pz; M[o + 2] = 1; M[o + 4] = -q.heading[0];
        }
    }

    /** @param {any} F the live slots @param {string} col the land's own light */
    lights(F, col) {
        const S = this.S, T = this.ctx.terrain, W = S.won, t = this.t;
        const none = (i) => F.live(i, col, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0);
        if (W.t > 0) {
            // a wave of light goes out over the ground from the freed stone
            const u = SIEGE.WON_S - W.t, k = Math.min(1, W.t * 0.6), y = T.heightAt(W.x, W.z);
            F.live(0, "gold", 1, W.x, y + 1.0, W.z, 3 + u * 16, 0, 2.4, 0, 1.2, 0.34 + u * 0.08, 1.2, 0.4, 2.0 * k);
            F.live(1, col, 1, W.x, y + 0.6, W.z, Math.max(1, u * 16 - 9), 0, 3.4, 0, 1.8, 0.26 + u * 0.05, 1.4, 0.5, 1.6 * k);
            F.live(2, "gold", 1, W.x, y + 3, W.z, 1.3, 0, 17, 0, 2.6, 0.42, 3, 0.5, 1.8 * k);
            F.live(3, col, 1, W.x, y + 8, W.z, 2.6, 0, 22, 0, 2.8, 0.34, 4, 0.8, 1.4 * k);
            for (let i = 4; i < 8; i++) none(i);
            return;
        }
        const p = S.phase, op = p && !S._opDone ? p.op : "", L = S.live;
        if (!L) { for (let i = 0; i < 8; i++) none(i); return; }
        if (!p) {                                             // it will take the light now
            const y = T.heightAt(L.x, L.z), g = 1 + 0.3 * Math.sin(t * 4);
            F.live(0, "gold", 1, L.x, y + 1, L.z, 1.7, 0, 3.4, 0, 1.6, 0.26, 1.2, 0.3, 1.5 * g);
            F.live(1, "gold", 1, L.x, y + 3, L.z, 0.3, 0, 11, 0, 3.0, 0.30, 1.5, 0.2, 1.3);
            for (let i = 2; i < 8; i++) none(i);
            return;
        }
        if (op === "torches" || op === "keep") {
            for (let i = 0; i < 4; i++) {
                const o = S.things[i], k = o.v;
                if (k > 0) {
                    F.live(i * 2, "gold", 1, o.x, o.y + 0.5, o.z, 0.42, 0, 2.2 + k * 1.6, 0, 0.9, 0.22 + 0.36 * k, 1.1, 0.35, 0.8 + k);
                    F.live(i * 2 + 1, "gold", 1, o.x, o.y + 0.9, o.z, 0.30, 0, 5 * k, 0, 1.6, 0.12 + 0.12 * k, 1.4, 0.5, 0.6 + 0.6 * k);
                } else { F.live(i * 2, col, 1, o.x, o.y + 0.7, o.z, 0.5, 0, 1.2, 0, 1.6, 0.12, 0.9, 0.3, 0.6 + 0.4 * Math.sin(t * 5)); none(i * 2 + 1); }
            }
            return;
        }
        if (op === "hold") {
            const y = T.heightAt(L.x, L.z), k = S.bar;
            F.live(0, col, 1, L.x, y + 0.7, L.z, SIEGE.HOLD_R, 0, 0.9, 0, 2.4, 0.16, 0.7, 0.4, S.bad ? 1.6 : 1.0);
            F.live(1, "gold", 1, L.x, y + 1, L.z, 1.8, 0, 2.5 + 7 * k, 0, 2.2, 0.2 + 0.2 * k, 1.4, 0.4, 0.5 + k);
            for (let i = 2; i < 8; i++) none(i);
            return;
        }
        if (op === "embers") {
            let n = 0;
            for (let i = 0; i < SIEGE.THINGS && n < 4; i++) {
                const o = S.things[i];
                if (!o.on || o.st === 2) continue;
                const age = (1 - o.v) * SIEGE.EMBER_S, up = age < FALL_S ? (1 - age / FALL_S) * FALL_M : 0, y = T.heightAt(o.x, o.z);
                F.live(n * 2, "ember", 1, o.x, y + 0.9 + up, o.z, 0.4, 0, up > 0 ? 9 : 1.6, 0, up > 0 ? 1.0 : 1.2, 0.2 + 0.34 * o.v, 1, 0.4, 0.6 + o.v);
                F.live(n * 2 + 1, "ember", 1, o.x, y + 1 + up, o.z, 0.14, 0, 14, 0, 2.0, 0.2, 2, 0.2, 0.5 + o.v * 0.7);
                n++;
            }
            for (let i = n * 2; i < 8; i++) none(i);
            return;
        }
        if (op) {
            // a thread of light over each thing still to be done
            let n = 0;
            for (let i = 0; i < SIEGE.THINGS && n < 8; i++) {
                const o = S.things[i];
                if (!o.on || o.st === 2) continue;
                const hot = op === "bell" ? o.t > 0 : op === "engines" ? o.st === 1 : false;
                F.live(n++, hot ? "gold" : col, 1, o.x, o.y + (op === "chains" ? 6 : op === "gate" ? 5 : op === "rite" ? 3 : 2.6), o.z, 0.14, 0, 5.5, 0, 1.5, 0.2, 0.8, 0.12, hot ? 1.8 : 0.95);
            }
            for (let i = n; i < 8; i++) none(i);
            return;
        }
        for (let i = 0; i < 8; i++) none(i);
    }
}
