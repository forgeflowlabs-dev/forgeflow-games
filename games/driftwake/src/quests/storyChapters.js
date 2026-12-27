/**
 * THE WAITS (lane STORY). A Warden will not rise until the rider has reached
 * its level floor. That wait used to read "Grow stronger" and was spent in
 * packs, nine minutes of it before the first Warden. It is a chapter now.
 *
 *   - Three DEEDS, picked as a route from where the rider stands: unopened
 *     relic caches, unlit shrines, a trial never ridden, a living bounty.
 *   - The third deed always wakes the Warden. A deed pays
 *     (XP still missing to the floor) / (deeds still open), so nobody has to
 *     fill a bar with kills, and whoever fights on the way simply needs less.
 *   - Any such deed in the realm counts, on the list or not: it takes the
 *     place of the farthest open one.
 *
 * Owned by questSystem.js, which asks `tick()` four times a second while a gate
 * waits, reads `view()` for the tracker and `target` for the waypoint, and
 * saves `serialize()` under quest.chapter. Words: STORY.chapters, .deedNames.
 * No RNG. Allocates on events only.
 */

import { STORY } from "./storyText.js";
import { xpToNext } from "../progression/progression.js";

export const DEEDS = 3;
/** Metres a deed is "worth" of extra travel, so quick ones come first. */
const WORK_M = { cache: 0, shrine: 10, trial: 150, bounty: 170 };
/** Each deed of a kind already picked pushes the next of that kind away. */
const REPEAT_M = 130;
/** A new target must be this much nearer before the waypoint moves to it. */
const SWITCH_M = 80;
/** Wait this long for the realm's caches and trials to stand, s. */
const READY_S = 10;

const words = (id) => (STORY.chapters && STORY.chapters[id]) || null;
const inscribed = (tpl, name) => String(tpl).replace("{name}", name);

export class Chapters {
    /** @param {any} quests the QuestSystem (ctx, progression, bosses, character) */
    constructor(quests) {
        this.q = quests;
        /** step id -> {deeds: [{kind, ref, done}], xp} */
        this.byStep = {};
        /** The chapter in force, or null. */
        this.cur = null;
        this.stepId = "";
        /** Bumped whenever what the tracker shows changed. */
        this.rev = 0;
        /** False while a save is being read: look, touch nothing. */
        this.live = true;
        /** The best open deed: kind "" = none. */
        this.target = { kind: "", x: 0, z: 0, label: "", i: -1 };
        this._waited = 0;
        /** Deeds done since the last tick: {kind, ref, better}. */
        this._news = [];
        this._p = { x: 0, z: 0, ok: false };
        this.stats = { opened: 0, deeds: 0, closed: 0, xp: 0 };
        const B = quests.bus;
        this._offs = [
            B.on("cache:opened", (p) => p && this._note(p.realm, "cache", p.site, true)),
            B.on("shrine:activated", (p) => p && p.first && this._note(p.realm, "shrine", p.id, true)),
            B.on("bounty:killed", (p) => p && this._note(p.realm, "bounty", p.id, true)),
            B.on("trial:finished", (p) => p && this._note(quests.realm, "trial", p.id,
                (p.medal | 0) > (p.prevMedal | 0))),
        ];
    }

    dispose() { for (const o of this._offs) o(); this._offs.length = 0; }

    _note(realm, kind, ref, better) {
        if (!this.cur || realm !== this.q.realm) return;
        this._news.push({ kind, ref, better });
    }

    /**
     * The gate of `step` is waiting for `floor`. Called every 0.25 s of play.
     * @param {any} step @param {number} floor @param {number} dt
     * @returns {boolean} true while a chapter stands (deeds to do)
     */
    tick(step, floor, dt) {
        if (this.stepId !== step.id) {
            this.stepId = step.id;
            this.cur = this.byStep[step.id] || null;
            this._waited = 0;
            this._news.length = 0;
            this.target.kind = "";
            this.rev++;
        }
        if (!this.live) return false;
        if (!this.cur) {
            if (!words(step.id) || !this._ready(dt)) return false;
            const deeds = this._choose();
            if (deeds.length === 0) return false;
            this.cur = this.byStep[step.id] = { deeds, xp: 0 };
            this.stats.opened++;
            this.rev++;
            this._say("chapter." + step.id + ".open", words(step.id).open);
        }
        this._settle(floor);
        this._aim();
        return this._open() > 0;
    }

    /** The gate opened (or was never closed): end the chapter, once.
     *  @param {any} step */
    close(step) {
        const c = this.byStep[step.id];
        if (!c) return;
        delete this.byStep[step.id];
        if (this.stepId === step.id) { this.cur = null; this.stepId = ""; this.target.kind = ""; }
        this.stats.closed++;
        this.rev++;
        const w = words(step.id);
        if (w) this._say("chapter." + step.id + ".close", w.close);
    }

    /** What the tracker shows. Event-rate. @param {number} floor */
    view(floor) {
        const w = words(this.stepId);
        if (!this.cur || !w) return null;
        let have = 0;
        const deeds = this.cur.deeds.map((d) => {
            if (d.done) have++;
            return { text: this.nameOf(d), kind: d.kind, done: !!d.done };
        });
        return { id: w.id, title: w.title, tracker: w.tracker.replace("{level}", String(floor)),
            have, need: deeds.length, deeds };
    }

    // -------------------------------------------------------------- internals

    _say(id, lines) {
        this.q.bus.emit("dialogue", { speaker: STORY.ui.speaker, lines, id });
    }

    _open() {
        let n = 0;
        if (this.cur) for (let i = 0; i < this.cur.deeds.length; i++) if (!this.cur.deeds[i].done) n++;
        return n;
    }

    /** Are the realm's things standing yet? */
    _ready(dt) {
        const c = this.q.ctx, r = this.q.realm;
        const ok = (s) => !s || s.readyRealm === undefined || s.readyRealm === r;
        if (ok(c.caches) && ok(c.trials) && ok(c.bounties)) return true;
        this._waited += dt;
        return this._waited > READY_S;
    }

    /** XP from here to `floor`. */
    _missing(floor) {
        const P = this.q.progression;
        let n = -P.xp;
        for (let L = P.level; L < floor; L++) n += L === P.level ? P.xpNeed : xpToNext(L, P.data);
        return n > 0 ? n : 0;
    }

    /** Fold in what was done; pay for it. */
    _settle(floor) {
        const D = this.cur.deeds;
        for (let i = 0; i < D.length; i++) {
            const d = D[i];
            if (!d.done && d.kind !== "trial" && this._isDone(d.kind, d.ref)) this._finish(d, floor);
        }
        while (this._news.length > 0) {
            const n = this._news.shift();
            const row = D.find((d) => d.kind === n.kind && d.ref === n.ref);
            if (row) { if (!row.done) this._finish(row, floor); continue; }
            if (!n.better) continue;
            // Not on the list, still a deed: it stands in for the farthest one.
            let far = null, fd = -1;
            for (const d of D) {
                if (d.done || !this._where(d.kind, d.ref)) continue;
                const m = this._dist();
                if (m > fd) { fd = m; far = d; }
            }
            if (!far) continue;
            far.kind = n.kind; far.ref = n.ref;
            this._finish(far, floor);
        }
    }

    _finish(d, floor) {
        const left = this._open();
        d.done = 1;
        const xp = Math.ceil(this._missing(floor) / Math.max(1, left));
        this.stats.deeds++;
        this.stats.xp += xp;
        this.rev++;
        this.target.kind = "";
        const D = this.cur.deeds;
        const ev = { stepId: this.stepId, realm: this.q.realm, kind: d.kind, ref: d.ref,
            name: this.nameOf(d), have: D.length - left + 1, need: D.length, xp };
        if (xp > 0) this.q.progression.addXP(xp, "deed");
        this.q.bus.emit("deed:done", ev);
        this.q.progression.save();
    }

    _isDone(kind, ref) {
        const c = this.q.ctx, r = this.q.realm;
        if (kind === "cache") return !!(c.caches && c.caches.isOpened(r, ref));
        if (kind === "shrine") return this.q.progression.isShrineLit(r, ref);
        if (kind === "bounty") return !!(c.bounties && c.bounties.isKilled(ref));
        const rec = c.trials && c.trials.records ? c.trials.records[ref] : null;
        return !!(rec && rec.medal > 0);
    }

    /** Position of a deed into `_p`. @returns {boolean} */
    _where(kind, ref) {
        const c = this.q.ctx, p = this._p, r = this.q.realm;
        p.ok = false;
        if (kind === "cache") {
            const C = c.caches;
            if (C && C.x && C.readyRealm === r) { p.x = C.x[ref]; p.z = C.z[ref]; p.ok = true; }
        } else if (kind === "shrine") {
            const S = this.q.shrine && this.q.shrine.positions;
            if (S) for (let i = 0; i < S.length; i++) if (S[i].id === ref) { p.x = S[i].x; p.z = S[i].z; p.ok = true; }
        } else if (kind === "trial") {
            const T = c.trials && c.trials.readyRealm === r ? c.trials.trials : null;
            if (T) for (let i = 0; i < T.length; i++) if (T[i].id === ref) { p.x = T[i].gx[0]; p.z = T[i].gz[0]; p.ok = true; }
        } else if (kind === "bounty") {
            const B = c.bounties, defs = STORY.bounties[r];
            if (B && B.sx && B.readyRealm === r && defs) {
                for (let i = 0; i < defs.length; i++) if (defs[i].id === ref) { p.x = B.sx[i]; p.z = B.sz[i]; p.ok = true; }
            }
        }
        if (p.ok && !(Number.isFinite(p.x) && Number.isFinite(p.z))) p.ok = false;
        return p.ok;
    }

    /** Metres from the rider to `_p`. */
    _dist() {
        const c = this.q.character;
        return c ? Math.hypot(this._p.x - c.position.x, this._p.z - c.position.z) : 0;
    }

    /** Three deeds as a route: each picked nearest to the one before. */
    _choose() {
        const c = this.q.ctx, r = this.q.realm, pool = [];
        const add = (kind, ref) => {
            if (!this._isDone(kind, ref) && this._where(kind, ref)) pool.push({ kind, ref, x: this._p.x, z: this._p.z });
        };
        if (c.caches && c.caches.x) for (let i = 0; i < c.caches.x.length; i++) add("cache", i);
        const S = this.q.shrine && this.q.shrine.positions;
        if (S) for (let i = 0; i < S.length; i++) add("shrine", S[i].id);
        if (c.trials && c.trials.trials) for (const t of c.trials.trials) add("trial", t.id);
        if (c.bounties) for (const b of STORY.bounties[r] || []) add("bounty", b.id);
        const me = this.q.character;
        let x = me ? me.position.x : 0, z = me ? me.position.z : 0;
        const out = [], used = { cache: 0, shrine: 0, trial: 0, bounty: 0 };
        while (out.length < DEEDS && pool.length > 0) {
            let bi = 0, bc = Infinity;
            for (let i = 0; i < pool.length; i++) {
                const p = pool[i];
                const cost = Math.hypot(p.x - x, p.z - z) + WORK_M[p.kind] + used[p.kind] * REPEAT_M;
                if (cost < bc) { bc = cost; bi = i; }
            }
            const p = pool.splice(bi, 1)[0];
            used[p.kind]++;
            x = p.x; z = p.z;
            out.push({ kind: p.kind, ref: p.ref, done: 0 });
        }
        return out;
    }

    /** Point at the nearest open deed; hold it unless another is much nearer. */
    _aim() {
        const T = this.target, D = this.cur ? this.cur.deeds : null;
        if (!D) { T.kind = ""; return; }
        let bi = -1, bd = Infinity, held = Infinity;
        for (let i = 0; i < D.length; i++) {
            const d = D[i];
            if (d.done || !this._where(d.kind, d.ref)) continue;
            const m = this._dist();
            if (T.kind && T.i === i) held = m;
            const cost = m + WORK_M[d.kind] * 0.5;
            if (cost < bd) { bd = cost; bi = i; }
        }
        if (bi < 0) { T.kind = ""; return; }
        if (T.kind && T.i !== bi && held < bd + SWITCH_M) bi = T.i;
        const d = D[bi];
        this._where(d.kind, d.ref);
        if (T.i !== bi || T.kind !== d.kind) T.label = this.labelOf(d);
        T.i = bi; T.kind = d.kind; T.x = this._p.x; T.z = this._p.z;
    }

    /** The place or person a deed is about. @param {any} d */
    _subject(d) {
        const c = this.q.ctx, r = this.q.realm;
        if (d.kind === "cache") {
            const row = c.caches && c.caches.list ? c.caches.list(r)[d.ref] : null;
            return (row && row.landmark) || "";
        }
        if (d.kind === "shrine") { const e = STORY.shrines[r] && STORY.shrines[r][d.ref]; return e ? e.name : ""; }
        const L = d.kind === "trial" ? STORY.trials[r] : STORY.bounties[r];
        const e = L ? L.find((q) => q.id === d.ref) : null;
        return e ? e.name : "";
    }

    /** "Wake the Rimefast Anchor". @param {any} d */
    nameOf(d) { return inscribed(STORY.deedNames[d.kind], this._subject(d)); }

    /** The compass word. */
    labelOf(d) { return d.kind === "cache" ? STORY.deedNames.cacheLabel : this._subject(d); }

    // ------------------------------------------------------------------ save

    serialize() {
        const o = {};
        for (const k in this.byStep) {
            o[k] = this.byStep[k].deeds.map((d) => [d.kind, d.ref, d.done ? 1 : 0]);
        }
        return o;
    }

    /** @param {any} v anything a save may hold */
    deserialize(v) {
        this.byStep = {};
        this.cur = null;
        this.stepId = "";
        this.target.kind = "";
        this._news.length = 0;
        this._waited = 0;
        this.rev++;
        if (!v || typeof v !== "object") return;
        for (const k in v) {
            if (!words(k) || !Array.isArray(v[k])) continue;
            const deeds = v[k].filter((d) => Array.isArray(d) && d[0] in WORK_M &&
                (typeof d[1] === "string" || Number.isInteger(d[1])))
                .slice(0, DEEDS).map((d) => ({ kind: d[0], ref: d[1], done: d[2] ? 1 : 0 }));
            if (deeds.length > 0) this.byStep[k] = { deeds, xp: 0 };
        }
    }
}
