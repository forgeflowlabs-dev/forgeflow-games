/**
 * LINES SPOKEN WHILE RIDING [M9 PEOPLE]: ctx.talk. The words go through
 * ui/dialogue.js (one voice at a time, the stage's rules), the speaker's face
 * is in the box, and the ride never stops.
 *
 *   ctx.talk.say(who, lines, opts)   who "echo" | "sera" | "idris" | "maren"
 *   ctx.talk.play(turns, opts)       [["idris", "text"], ["echo", "text"], ...]
 *     -> true: taken; false: already said, or nothing to say
 *   opts: id    said once in a run (saved)
 *         now   one short line at once, even in a fight
 *         keep  seconds it may wait for a free moment (default 40)
 *         body  the speaker rides at the player's shoulder while they talk
 *         done  called once: done(said)
 *   ctx.talk.busy, ctx.talk.said(id), ctx.talk.stop()
 *   bus 'talk:end' {id, said}
 */

import { CAST } from "./cast.js";
import { SPEAKER } from "./sceneText.js";

export const KEEP_S = 40;
const MAX_TURNS = 8;
/** A body that came for a talk stays a little after the last word. */
const LINGER_S = 1.6;
const hex = (t) => "#" + t.map((v) => Math.round((0.42 + 0.58 * v) * 255).toString(16).padStart(2, "0")).join("");
export const VOICE_TINT = Object.fromEntries(Object.keys(CAST).map((k) => [k, hex(CAST[k].tint)]));

export class Talk {
    /** @param {any} ctx */
    constructor(ctx) {
        this.ctx = ctx;
        this._said = {};
        /** Taken and not yet over. */
        this._open = [];
        /** Bodies this file called up: id -> seconds left once the talk is over. */
        this._guests = {};
        this._n = 0;
        this.stats = { taken: 0, refused: 0, said: 0, dropped: 0 };
        ctx.talk = this;
        const P = ctx.progression;
        if (P && P.registerSaveSection) {
            P.registerSaveSection("talk", {
                serialize: () => ({ v: 1, said: Object.assign({}, this._said) }),
                deserialize: (v) => {
                    this._said = {};
                    const s = v && typeof v === "object" ? v.said : null;
                    if (s && typeof s === "object") for (const k in s) if (s[k]) this._said[k] = 1;
                },
            });
        }
        if (ctx.bus && ctx.bus.on) ctx.bus.on("run:loaded", () => this.stop());
    }

    get busy() { return this._open.length > 0; }
    said(id) { return !!this._said[id]; }

    say(who, lines, opts) {
        const l = typeof lines === "string" ? [lines] : Array.isArray(lines) ? lines : [];
        return this.play(l.map((t) => [who, t]), opts);
    }

    play(turns, opts) {
        const o = opts || {}, D = this.ctx.dialogue;
        const t = (Array.isArray(turns) ? turns : []).filter((q) => q && CAST[q[0]] && typeof q[1] === "string" && q[1]).slice(0, MAX_TURNS);
        if (!t.length || !D || (o.id && (this._said[o.id] || this._open.some((q) => q.id === o.id)))) { this.stats.refused++; return false; }
        const e = { id: o.id || "", key: "talk." + (o.id || ++this._n), done: o.done || null, over: false, body: "" };
        this._open.push(e);
        const ok = D.say({
            speaker: SPEAKER[t[0][0]], lines: t.map((q) => q[1]), who: t.map((q) => SPEAKER[q[0]]), tints: t.map((q) => VOICE_TINT[q[0]]),
            id: e.key, ride: true, bark: !!o.now, keep: o.keep === undefined ? KEEP_S : o.keep,
            began: () => { if (o.body) this._call(t[0][0], e); },
            over: (said) => this._over(e, said),
        });
        if (!ok) { this._over(e, false, true); this.stats.refused++; return false; }
        this.stats.taken++;
        return true;
    }

    /** Everything waiting, and what is being said. */
    stop() {
        const D = this.ctx.dialogue;
        if (D && D.dropRide) D.dropRide();
        while (this._open.length) this._over(this._open[0], false);
    }

    _call(id, e) {
        const C = this.ctx.cast;
        if (!C || !C.available || C.near(id) !== Infinity) return;
        if (C.ride(id)) { e.body = id; this._guests[id] = Infinity; }
    }

    _over(e, said, quiet) {
        if (e.over) return;
        e.over = true;
        const i = this._open.indexOf(e);
        if (i >= 0) this._open.splice(i, 1);
        if (e.body) this._guests[e.body] = LINGER_S;
        if (said) { this.stats.said++; if (e.id) this._said[e.id] = 1; } else if (!quiet) this.stats.dropped++;
        if (quiet) return;
        if (this.ctx.bus) this.ctx.bus.emit("talk:end", { id: e.id, said: !!said });
        if (e.done) e.done(!!said);
    }

    /** @param {number} dt */
    update(dt) {
        if (!(dt > 0)) return;
        for (const id in this._guests) {
            if (this._guests[id] === Infinity) continue;
            this._guests[id] -= dt;
            if (this._guests[id] > 0) continue;
            delete this._guests[id];
            const C = this.ctx.cast, a = C && C.actors[id];
            if (a && a.mode === "ride" && !a.path) C.remove(id);
        }
    }
}
