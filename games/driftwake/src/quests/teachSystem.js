/**
 * TEACHING BY DOING (lane STORY).
 *
 * A lesson appears when it is useful and goes away the moment it is done. Doing
 * the thing first means never seeing the lesson. Nothing here pauses the game.
 *
 *   move, run, surf, bolt, arc        as the first quest steps need them
 *   spell.<action>                    in the first fight after it is learned
 *   lock                              with a foe in sight
 *   dodge                             at the first blow that is wound up
 *   leap                              riding fast with no foe near [M9 PEOPLE]
 *   climb                             when a ride has stalled on a slope
 *   rest                              badly hurt, the fight over, a stone lit
 *   map, journal                      in a calm moment, once there is a reason
 *
 * `now` is the lesson on offer ({id, urgent, done}); ui/storyCards.js draws it
 * when the stage lets it. A lesson nobody follows leaves after SHOW_S and comes
 * back twice at most.
 *
 * SAVE: section "teach" {done: {id: 1}, shows: {id: n}}. A save from before the
 * section keeps its skills: what that rider must have done is marked done; the
 * lock and the dodge are newer than those saves and are still taught once. A
 * new run keeps what the player's hands already know.
 *
 * update(dt) must run before input.endFrame() (it reads the press edges).
 * dt 0 = nothing. No allocation in a steady frame.
 */

import { bus as coreBus } from "./events.js";
import { input as coreInput } from "../core/input.js";
import { SPELL_ACTION } from "../ui/teachKeys.js";

/** A lesson leaves after this long on screen, s, and rests before it returns. */
export const SHOW_S = 12;
const REST_S = 22;
const MAX_SHOWS = 3;
/** The tick stays up this long after it is done. */
const DONE_S = 0.7;
/** Quiet between two lessons. */
const BETWEEN_S = 1.6;
/** Enemy state: the blow is being wound up (combat/enemies.js ST_WINDUP). */
const ST_WINDUP = 3;

const IDS = ["dodge", "climb", "rest", "move", "surf", "leap", "run", "bolt", "arc", "wave", "bloom", "spikes", "vortex", "lock", "map", "journal"];
const LATER_SPELLS = { 1: "wave", 3: "bloom", 4: "spikes", 5: "vortex" };
const SPELL_IDS = [1, 3, 4, 5];
/** Engine hints (questData HINTS) a lesson replaces. */
const HINTS = { "hint.surf": 1, "hint.bolt": 1, "hint.arc": 1, "hint.journal": 1 };

export class TeachSystem {
    /** @param {any} ctx progression, quests, character, registry, enemies, input, stage */
    constructor(ctx) {
        this.ctx = ctx;
        this.bus = ctx.bus || coreBus;
        this.input = ctx.input || coreInput;
        /** @type {Record<string, number>} */
        this.done = {};
        /** @type {Record<string, number>} */
        this.shows = {};
        /** Seconds each has been on screen in showings that were cut short. @type {Record<string, number>} */
        this._cut = {};
        /** The lesson on offer. */
        this.now = { id: "", urgent: false, done: false };
        this._onT = 0;         // seconds the present one has been SEEN
        this._doneT = 0;
        this._gap = 1;
        this._rest = {};
        for (const id of IDS) this._rest[id] = 0;
        this._near = Infinity;
        this._scanT = 0;
        this._walked = 0; this._walkT = 0; this._runT = 0; this._surfT = 0; this._airT = 0;
        this._windT = 0;
        this._mapWait = 0;
        this._stallT = 0;
        this._hp = 1;
        this._t = 0;
        this.stats = { shown: 0, done: 0, timedOut: 0 };
        ctx.teach = this;
        const P = ctx.progression;
        this._unreg = P && P.registerSaveSection ? P.registerSaveSection("teach", {
            serialize: () => ({ v: 1, done: Object.assign({}, this.done), shows: Object.assign({}, this.shows) }),
            deserialize: (v, info) => this._load(v, info),
        }) : null;
    }

    dispose() { if (this._unreg) this._unreg(); }

    /** Is this engine hint taught here? @param {string} hintId */
    covers(hintId) { return HINTS[hintId] === 1; }

    /** @param {any} v @param {any} info */
    _load(v, info) {
        const reason = info && info.reason ? info.reason : "load";
        this._clear();
        if (v && typeof v === "object" && v.done && typeof v.done === "object") {
            this.done = {}; this.shows = {};
            for (const id of IDS) {
                if (v.done[id]) this.done[id] = 1;
                if (id === "leap" && this.ctx.progression && this.ctx.progression.level > 3) this.done.leap = 1;     // newer than this save
                if (v.shows && v.shows[id] > 0) this.shows[id] = Math.min(MAX_SHOWS, v.shows[id] | 0);
            }
            return;
        }
        // A new run: the hands remember.
        if (reason === "new") { this.shows = {}; return; }
        this.done = {}; this.shows = {};
        const P = this.ctx.progression, Q = this.ctx.quests;
        const cold = Q && Q.main ? Q.main.cold : 0;
        if ((P.level | 0) > 1 || cold >= 3) {
            for (const id of ["move", "run", "surf", "leap", "bolt", "arc"]) this.done[id] = 1;
            for (const k of SPELL_IDS) if (P.level > P.unlockLevelOf(k)) this.done[LATER_SPELLS[k]] = 1;
        }
        if (cold >= 5 || (P.level | 0) >= 6) { this.done.map = 1; this.done.journal = 1; }
    }

    _clear() {
        this.now.id = ""; this.now.done = false; this.now.urgent = false;
        this._onT = 0; this._doneT = 0; this._gap = 1;
        this._walked = 0; this._walkT = 0; this._runT = 0; this._surfT = 0; this._airT = 0; this._windT = 0; this._mapWait = 0; this._stallT = 0;
        for (const id of IDS) this._rest[id] = 0;
    }

    /** @param {number} dt */
    update(dt) {
        if (!(dt > 0)) return;
        const shell = globalThis.FFG ? globalThis.FFG.shell : null;
        if (shell && shell.phase !== "playing") return;
        this._t += dt;
        this._watch(dt);

        const n = this.now;
        if (n.id !== "") {
            if (n.done) {
                this._doneT -= dt;
                if (this._doneT <= 0) { n.id = ""; n.done = false; this._gap = BETWEEN_S; }
                return;
            }
            const B = this.ctx.bosses;
            if (n.id !== "dodge" && B && B.state === "live") {   // a Warden stepped in
                this._rest[n.id] = this._t + REST_S;
                n.id = ""; this._onT = 0; this._gap = BETWEEN_S;
                return;
            }
            const st = this.ctx.stage;
            const seen = !st || st.on("lesson");
            if (seen) this._onT += dt;
            const gone = n.id === "dodge" ? this._windT <= 0 && this._onT > 3.5 : !this._wants(n.id) && this._onT > 2.5;
            if (gone || this._onT > SHOW_S) {
                // Many short looks are a long one: a lesson whose moment keeps
                // passing would otherwise come back for the whole game.
                const cut = gone && n.id !== "dodge" ? (this._cut[n.id] || 0) + this._onT : 0;
                if (this._onT > SHOW_S || cut >= SHOW_S) {
                    this.stats.timedOut++; this.shows[n.id] = (this.shows[n.id] | 0) + 1; this._cut[n.id] = 0;
                } else this._cut[n.id] = cut;
                this._rest[n.id] = this._t + (gone ? 4 : REST_S);
                n.id = ""; this._onT = 0; this._gap = BETWEEN_S;
            } else if (!seen && this._onT === 0 && !this._wants(n.id)) {
                n.id = "";                     // the moment passed unseen
            } else if (n.id !== "dodge" && this._wants("dodge")) {
                this._offer("dodge");
            }
            return;
        }
        if (this._wants("dodge")) { this._offer("dodge"); return; }
        if (this._gap > 0) { this._gap -= dt; return; }
        for (let i = 1; i < IDS.length; i++) if (this._wants(IDS[i])) { this._offer(IDS[i]); return; }
    }

    _offer(id) {
        const n = this.now;
        n.id = id; n.done = false; n.urgent = id === "dodge";
        this._onT = 0;
        this.stats.shown++;
    }

    /** Is `id` worth showing at this moment? */
    _wants(id) {
        if (this.done[id] || (this.shows[id] | 0) >= MAX_SHOWS || this._t < this._rest[id]) return false;
        const Q = this.ctx.quests, D = this.done;
        const cold = Q && Q.main ? Q.main.cold : 99;
        // A Warden's fight has its own instructions; only the dodge may cut in.
        const B = this.ctx.bosses;
        if (id !== "dodge" && B && B.state === "live") return false;
        const c0 = this.ctx.character;
        const calm = !(this.ctx.stage && this.ctx.stage.combat);
        switch (id) {
            case "dodge": return this._windT > 0;
            case "climb": return this._stallT > 1.6;
            case "rest": return calm && this._hp01() < 0.4 && cold >= 1;
            case "move": return this._t > 0.6;
            case "run": return !!D.move && this._walkT > 2.2 && this._near > 25 && !(this.ctx.character && this.ctx.character.surfActive);
            case "surf": return !!D.move && cold >= 1 && this._near > 12;
            case "leap": return !!D.surf && cold >= 1 && !!c0 && c0.surfActive && !c0.airborne && c0.speed > 7 && this._near > 38;
            case "bolt": return this._near < 42;
            case "arc": return this._over("bolt") && this._near < 26 && this._can(7);
            case "wave": return this._over("arc") && this._near < 22 && this._can(1);
            case "bloom": return this._over("arc") && this._near < 24 && this._can(3);
            case "spikes": return this._over("arc") && this._near < 24 && this._can(4);
            case "vortex": return this._over("arc") && this._near < 16 && this._can(5);
            case "lock": return this._over("bolt") && this._over("arc") && this._near < 34;
            case "map": return cold >= 3 && calm && this._mapWait > 5;
            case "journal": return !!D.map && cold >= 4 && calm && this._mapWait > 30;
            default: return false;
        }
    }

    /** Learned, or shown often enough: the next lesson does not wait for it. */
    _over(id) { return !!this.done[id] || (this.shows[id] | 0) >= MAX_SHOWS; }

    _hp01() {
        const c = this.ctx.character;
        return c && c.healthMax > 0 ? c.health / c.healthMax : 1;
    }

    /** Bolt (6) and the first arc (7) are the rider's from the start and are
     *  never in the unlock set. @param {number} id */
    _can(id) { return id > 5 || this.ctx.progression.unlocked.has(id); }

    /** See what the rider does, whether or not it was asked for. */
    _watch(dt) {
        const c = this.ctx.character, I = this.input, D = this.done;
        const v = c ? c.speed : 0;
        if (c && !D.move) { this._walked += v * dt; if (this._walked > 3) this._did("move"); }
        if (c && v > 0.6 && !c.surfActive && !I.sprint) this._walkT += dt;
        if (!D.run && I.sprint && v > 1) { this._runT += dt; if (this._runT > 0.4) this._did("run"); }
        if (c && !D.surf && c.surfActive) { this._surfT += dt; if (this._surfT > 1) this._did("surf"); }
        if (c && !D.leap && c.airborne && c.speed > 6) { this._airT += dt; if (this._airT > 0.55) this._did("leap"); } else this._airT = 0;
        // Stopped by a landmark or by the storm is not stopped by a slope.
        // (asked last: it is a look at the ground, and most frames need none)
        if (c && c.surfActive && I.moving && v < 1.2 && !c.airborne && !this._stone(c.position)) this._stallT += dt;
        else {
            // Off the ride and moving again: that is the lesson.
            if (this.now.id === "climb" && !this.now.done && !c.surfActive && v > 1) this._did("climb");
            this._stallT = 0;
        }
        const hp = this._hp01();
        if (this.now.id === "rest" && !this.now.done && hp > this._hp + 0.2) this._did("rest");
        this._hp = hp;
        const sp = I.spellPressed;
        if (sp) {
            const a = SPELL_ACTION[sp];
            if (a && !D[a] && this._can(sp)) this._did(a);
            // [M10 CLEAR] who casts anything knows that the number keys cast: the first spell is not explained to him for minutes
            if (a && sp !== 6 && !D.arc && this._can(sp)) this._did("arc");
        }
        if (!D.bolt && I.boltHeld) this._did("bolt");      // held through a hit stop
        if (!D.lock && (I.lockPressed || I.targetCycle)) this._did("lock");
        if (!D.dodge && (I.dodgePressed || (c && c.dodged))) this._did("dodge");
        if (!D.map && I.mapPressed) this._did("map");
        if (!D.journal && I.journalPressed) this._did("journal");

        const Q = this.ctx.quests;
        if ((!D.map || !D.journal) && Q && Q.main && Q.main.cold >= 3) this._mapWait += dt;

        if (this._windT > 0) this._windT -= dt;
        this._scanT -= dt;
        if (this._scanT <= 0) { this._scanT = 0.2; this._scan(); }
    }

    /** Is it a landmark or the storm that stops him? @param {any} at */
    _stone(at) {
        const T = this.ctx.terrain, L = this.ctx.landmarks;
        return !!(L && L.touching) || !!(at && T && T.edge01 && T.edge01(at.x, at.z) > 0);
    }

    _did(id) {
        this.done[id] = 1;
        this.stats.done++;
        if (this.now.id === id) { this.now.done = true; this._doneT = DONE_S; this._onT = 0; }
        else this._gap = Math.max(this._gap, 0.8);
        this.bus.emit("lesson:done", { id });
    }

    /** Nearest living foe; is one of them winding up at the rider? */
    _scan() {
        const r = this.ctx.registry, c = this.ctx.character, E = this.ctx.enemies;
        this._near = Infinity;
        if (!r || !c) return;
        const px = c.position.x, pz = c.position.z;
        let near = Infinity;                 // a field written per foe would be a new number each time
        for (let i = 0; i < r.count; i++) {
            if (!r.alive[i] || r.hp[i] <= 0 || r.kind[i] !== "enemy") continue;
            const d = Math.hypot(r.x[i] - px, r.z[i] - pz);
            if (d < near) near = d;
        }
        this._near = near;
        if (this.done.dodge || !E || !E.state || this._near > 24) return;
        for (let i = 0; i < E.state.length; i++) {
            if (!E.alive[i] || E.state[i] !== ST_WINDUP) continue;
            const d = Math.hypot(E.x[i] - px, E.z[i] - pz);
            if (d < 7) { this._windT = 2; return; }
        }
    }
}
