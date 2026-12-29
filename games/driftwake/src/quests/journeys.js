/**
 * THE JOURNEYS (lane CAMPAIGN): three fallen Wakecasters, one per realm, and
 * the ways the ring stones wake. Words in journeysText.js, rules of play in
 * journeysActs.js, light in journeysFx.js, screen parts in journeysUi.js.
 *
 * A JOURNEY opens when its realm's first Warden is down. Six parts: meet, four
 * activities, a choice. Nothing in the main chain waits for it; it can be put
 * aside in the journal and taken up again, also after the ending. The choice
 * leaves a small lasting gift and a line and a light in the ending.
 *
 * A SECOND ACT (journeysText2.js) opens when the sixth stone is lit: the same
 * rider, a problem the first half made, seven parts and a choice. The land's
 * last Warden will not come until it is over. A save that was already past that
 * point owes nothing: there the act is `late`, waits quietly at its place, never
 * holds the Warden back and never takes the tracker unless it is taken up.
 * Books are keyed by land: "cold" the journey, "cold2" the act.
 *
 * AFTER THE ENDING each land has a Deep Call on the map: its act's great ride,
 * harder, and then its last Warden risen again (progression/undertow.js keeps
 * the win). Three to a land; each leaves a small lasting mark.
 *
 * Whoever the act ended with sends help into the fight with that land's last
 * Warden: a light to ride through, for health or for mana as was chosen.
 *
 * Nobody stands and listens: what is said between two parts is said on the
 * ride, with the speaker at the rider's shoulder.
 *
 * A WAY is what a dark ring stone asks for before it can be lit: the kind
 * depends on how many stones of that land are lit already, so a save from the
 * middle of a chain simply goes on. The step ids, counts and XP of the main
 * chain are untouched: the stone is still lit by progression's own touch, which
 * is only held back until the way is done. A rider who goes straight to a stone
 * whose fire waits elsewhere holds its ring instead; nobody is sent back.
 *
 * Constructed after the quest engine; hangs itself on `quests.journeys`, which
 * calls `update(dt)`. Save section "journeys". dt 0 changes nothing but what is
 * shown. Emits:
 *   'journey:open'   {realm, id, name}
 *   'journey:part'   {realm, id, name, part, of, title}
 *   'journey:choice' {realm, id, choice}
 *   'activity:start' {kind, realm, x, z, journey}   'activity:touch' {kind, realm, x, z, have, need}
 *   'activity:trouble' {kind, realm}                'activity:done' {kind, realm, x, z, journey}
 */
import { bus as sharedBus } from "./events.js";
import { STORY } from "./storyText.js";
import { MAIN, RULE, STEP_BY_ID, REALM_ORDER } from "./questData.js";
import { SHRINE_TOUCH_R } from "../progression/progression.js";
import { JOURNEYS, WAY_TEXT, JOURNEY_ALL } from "./journeysText.js";
import { ACTS2, DEEP, AID } from "./journeysText2.js";
import { HOME, VOICE } from "./journeysHome.js";
import { Acts, ACT } from "./journeysActs.js";
import { KINDS } from "./journeysMore.js";
import { rngNext } from "../core/rng.js";
import { ActFx } from "./journeysFx.js";
import { Wayside } from "./wayside.js";

const len2 = (x, z) => Math.sqrt(x * x + z * z);
const CLOSE = /^journey\..*\.close$/;
/** Their last words: they stay until these are said, but not for ever. */
const AFTER = /^journey\..*\.after\d*$/, BYE_MAX_S = 45;
const put = (s, name) => String(s).replace("{name}", name);

/** The way of the n-th stone of a land. */
export const WAYS = Object.freeze({
    cold: ["touch", "carry", "chase", "hold", "ride", "cut"],
    sand: ["carry", "cut", "touch", "chase", "hold", "ride"],
    ash: ["cut", "chase", "hold", "touch", "carry", "hold"],
});
const CORDS = { cold: 3, sand: 4, ash: 4 };
const PART_XP = 0.06, END_XP = 0.3, PART2_XP = 0.045, AID_FIRST_S = 14, AID_S = 27, AID_LAST_S = 13, AID_R = 2.8, AID_HP = 0.14, AID_MANA = 0.45, DEEP_GLASS = 60, END2_XP = 0.2, WAY_XP = 0.03, PART_GLASS = 8, END_GLASS = 60;
const MEET_R = 15, START_R = 22, LOST_R = 170, LATE_R = 40, LOOK_S = 0.4, TRUCE_R = 26;
/** Main step done -> the shard whose rider sends word. */
const NEWS = { "sand.1": "cold", "sand.3": "cold2", "ash.1": "sand", "ash.3": "sand2", "ash.4": "ash" };
/** The sky takes part: a mood set in as an activity starts. */
const SKY = { "sera.2": "wind", "sera.4": "storm", "idris.2": "wind", "idris.3": "haze", "maren.3": "ashfall", "maren.5": "embers",
    "sera2.3": "wind", "sera2.5": "wind", "sera2.6": "storm", "idris2.3": "wind", "idris2.4": "haze", "idris2.6": "haze", "maren2.4": "embers", "maren2.6": "embers", "home.2": "wind", "home.5": "storm" };
/** Every book by key: the journeys, the second acts, and the way home. */
export const BOOKS = Object.freeze({ ...JOURNEYS, ...ACTS2, ...HOME });
export const BOOK_KEYS = Object.freeze(Object.keys(BOOKS));
export const SECOND = Object.freeze({ cold: "cold2", sand: "sand2", ash: "ash2" });
const landOf = (k) => BOOKS[k].realm || k;

export class Journeys {
    /**
     * @param {Record<string, any>} ctx progression, quests, character, terrain, landmarks, shrine; the rest optional
     * @param {any} [ui] the module journeysUi.js; none = a run without a screen
     */
    constructor(ctx, ui) {
        this.ctx = ctx;
        this.quests = ctx.quests;
        this.bus = ctx.bus || sharedBus;
        this.progression = ctx.progression;
        this.character = ctx.character;
        this.acts = new Acts(ctx, (w, n) => this._told(w, n));
        this.fx = new ActFx(ctx);
        this.panel = ui ? new ui.ActPanel(ctx) : null;
        this.pick = ui ? new ui.ChoicePick(ctx) : null;
        this.farewell = ui ? new ui.FarewellLine() : null;
        /** With no screen (a simulated run) the choice is taken from here. */
        this.auto = "";
        this.rev = 0;
        this.realm = "";
        /** The open book of the land underfoot. */
        this.book = "cold";
        this.who = { x: 0, z: 0, on: false, cast: false };
        this.way = null; this._open = ""; this._openN = 0;
        this._part = null; this._ph = ""; this._t = 0; this._stops = null; this._later = 0; this._look = 0; this.peace = false; this._truceT = 0; this._beam = this.who; this._held = false;
        this._owner = "";
        this._spots = {};
        this.deep = { cold: 0, sand: 0, ash: 0 };
        /** The Deep Call under way: "" none, "go", "act", "rise" (its Warden is due), "boss". */
        this._call = ""; this._callT = 0; this._callAt = null;
        this.aid = { on: false, x: 0, z: 0, t: 0, next: AID_FIRST_S, n: 0, heal: false };
        this._lead = { x: 0, z: 0, d: 0 };
        this._body = ""; this._mode = ""; this._bx = 0; this._bz = 0; this._wait = 0; this._with = false; this._played = false; this._by = ""; this._crowd = false;
        /** The companion's path, for the cast. */
        this._along = (t, out) => { out.x = this.acts.it.x; out.z = this.acts.it.z; return this.acts.on && this.acts.kind === "ride"; };
        this._offs = [
            this.bus.on("ending:begin", () => this._ending()),
            this.bus.on("run:loaded", () => this._reset()),
            this.bus.on("enemy:killed", (p) => { if (p) this.acts.felled(p.x, p.z); }),
            this.bus.on("boss:killed", (p) => {
                if (p && p.recall && this._call === "boss") this._deepWon();
                if (!p || p.kind !== "realm" || p.recall || !JOURNEYS[p.realm]) return;
                for (const k of [p.realm, SECOND[p.realm]]) {
                    const o = this.option(k);
                    if (o) this._line(o.later.who, o.later.warden, "journey." + BOOKS[k].id + ".warden", BOOKS[k].tint, true);
                }
            }),
            this.bus.on("quest:complete", (p) => {
                const from = NEWS[p && p.stepId], o = from ? this.option(from) : null;
                if (o) this._line(o.later.who, o.later.on, "journey." + BOOKS[from].id + ".on", BOOKS[from].tint, true);
            }),
        ];
        this._wrapTouch(); this._wrapMods(); this._wrapSpawns();
        // riding through a trial's first gate on an errand is not taking the trial
        const T = ctx.trials, go = T && T._start;
        if (go) T._start = (k, over) => { if (!(this.acts.on && this._owner && this.acts.phase === "live")) go.call(T, k, over); };
        this.quests.journeys = this;
        ctx.journeys = this;
        /** Small things between two places. */
        this.wayside = new Wayside(ctx, this);
        this._offSave = this.progression.registerSaveSection("journeys", {
            serialize: () => this._save(), deserialize: (v) => this._load(v),
        });
    }

    dispose() {
        for (const o of this._offs) o();
        if (this._offSave) this._offSave();
        this.fx.dispose(); this.wayside.dispose();
        this.quests.journeys = null;
    }

    /* ------------------------------------------------------------- saving */

    _save() {
        const o = { v: 1 };
        for (const k of BOOK_KEYS) {
            const s = this.st[k];
            // an act nobody has judged yet (a save from before it) is written as not there
            if (s.late === undefined) continue;
            o[k] = { part: s.part, choice: s.choice, met: s.met, off: s.off };
            if (s.late) o[k].late = true;
        }
        if (this.deep.cold + this.deep.sand + this.deep.ash > 0) o.deep = { cold: this.deep.cold, sand: this.deep.sand, ash: this.deep.ash };
        return o;
    }

    _load(v) {
        const D = v && typeof v === "object" && v.deep && typeof v.deep === "object" ? v.deep : null;
        for (const r of REALM_ORDER) this.deep[r] = D && Number.isInteger(D[r]) ? Math.max(0, Math.min(DEEP.of, D[r])) : 0;
        this.st = {};
        for (const r of BOOK_KEYS) {
            const s = v && typeof v === "object" ? v[r] : null, J = BOOKS[r], end = J.parts.length;
            const o = J.parts[end - 1].options, choice = s && o.some((q) => q.id === s.choice) ? s.choice : "";
            let part = s && Number.isInteger(s.part) ? Math.max(0, Math.min(end, s.part)) : 0;
            // finished means chosen, and the other way round
            if (choice) part = end; else if (part >= end) part = end - 1;
            this.st[r] = { part, choice, met: !!(s && s.met) || part > 0, off: !!(s && s.off),
                late: !J.second ? false : s && typeof s === "object" ? !!s.late : undefined };
        }
        this._reset();
        const m = this.ctx.mods;
        if (m && m.recompute) m.recompute();
    }

    _reset() {
        this.acts.forget(); this.acts._kept.m = 0;            // warmth belongs to its own run
        this.way = null; this._open = ""; this._openN = 0; this._owner = ""; this._part = null; this._ph = ""; this.who.on = false; this._with = false;
        this.realm = ""; this._body = ""; this._mode = ""; this._call = ""; this._callAt = null; this.aid.on = false;
        this._touch();
    }

    /** What the tracker or the waypoint shows has changed. */
    _touch() { this.rev++; if (this.quests) { this.quests._dirty = true; this.quests._wpT = 0; } }

    /* -------------------------------------------------------------- facts */

    /** (`r` here and below: a book key; a land's own name is its first journey) */
    opened(r) { const J = BOOKS[r]; return this.quests.main[J.from || landOf(r)] > STEP_BY_ID[J.after].index && !(J.last && this.quests.endingSeen); }
    finished(r) { return !!this.st[r].choice; }
    /** Is the tracker on the open book of the realm underfoot? */
    get following() {
        const k = this._pickBook(this.quests.realm);
        return this.opened(k) && !this.finished(k) && !this.st[k].off;
    }

    /** May this land's last Warden come? Asked by the quest engine. Allocation-free. */
    wardenFree(r) {
        const s = this.st[SECOND[r]];
        // (not judged yet: a save that stood before the Warden keeps its Warden)
        return !!s.choice || s.late !== false;
    }

    /** May the ending begin? Not before the way home is done, nor over their last words. */
    endingFree() {
        const s = this.st.home;
        return (!!s.choice || s.late !== false || !this.opened("home")) && !(this._ph === "bye" && this._talking(AFTER));
    }

    /** Which book is open in a land: the act once it is due, else the journey;
     *  what is only on offer comes last. */
    _pickBook(r) {
        const a = SECOND[r], s = this.st[a], h = this.st.home, home = r === "cold" && !h.choice && this.opened("home");
        if (home && !h.off) return "home";
        if (this.opened(a) && !s.choice && !s.off) return a;
        if (!this.finished(r) && !(this.st[r].off && this.opened(a) && !s.choice)) return r;
        return home && s.choice ? "home" : this.opened(a) ? a : r;
    }

    /** A save from before the acts: one already at a Warden or past it owes nothing. */
    _judge() {
        for (const k of BOOK_KEYS) {
            const s = this.st[k];
            if (s.late === undefined) { s.late = this.opened(k) || (k === "home" && this.quests.endingSeen); s.off = s.late; }
        }
    }

    /** @param {string} r @param {boolean} on */
    follow(r, on) {
        const a = BOOKS[r].second;
        if (a && !on && !this.st[r].late) return;              // the Warden waits for it: it cannot be put aside
        this.st[r].off = !on;
        // Another land's journey: nothing here is touched by it.
        if (landOf(r) === this.quests.realm) {
            // A stone's light nobody has picked up yet gives way to the journey.
            const idle = on && this._owner === "way" && this.acts.phase === "wait";
            if (idle) this.way = null;
            if (idle || (!on && this._owner === "part")) { this.acts.stop(); this._owner = ""; }
            if (this._owner !== "part") { this._part = null; this.who.on = false; }
        }
        this._touch();
    }

    option(r) { return BOOKS[r].parts[BOOKS[r].parts.length - 1].options.find((o) => o.id === this.st[r].choice) || null; }

    /** For the journal. Allocates. */
    journal() {
        // an act is listed once it is known of, after the three journeys
        return BOOK_KEYS.filter((k) => !BOOKS[k].second || this.opened(k) || this.st[k].met || this.st[k].choice).map((r) => {
            const J = BOOKS[r], s = this.st[r], o = this.option(r), open = this.opened(r) || s.met;
            return {
                realm: landOf(r), book: r, second: !!J.second, id: J.id, name: J.name, title: J.title, who: J.who, tint: J.tint,
                state: o ? "done" : !open ? "locked" : J.second && !s.late ? "main" : "open", following: open && !o && !s.off,
                parts: J.parts.map((p, i) => ({ title: p.title, tracker: p.tracker, status: i < s.part || o ? "done" : i === s.part && open ? "current" : "locked" })),
                choice: o ? { name: o.name, outcome: o.outcome, reward: o.reward, effect: o.effect } : null,
            };
        });
    }

    get doneCount() { let n = 0; for (const r of REALM_ORDER) if (this.finished(r)) n++; return n; }

    /* ------------------------------------------------- hooks on others */

    /** A dark ring stone is not lit by a touch until its way is done. */
    _wrapTouch() {
        const P = this.progression, was = P._touchShrines;
        P._touchShrines = () => {
            const s = this.ctx.strongholds ? null : this._stoneNear(SHRINE_TOUCH_R);   // [M10 MISSION] a held anchor has rules of its own
            if (s && this._kind(s.id) !== "touch" && this._open !== this.quests.realm) return;
            was.call(P);
        };
    }

    /** The gifts of finished journeys, on top of boons, relics and the shop. */
    _wrapMods() {
        const m = this.ctx.mods;
        if (!m || typeof m.recompute !== "function") return;
        const was = m.recompute, c = this.character;
        m.recompute = () => {
            const top = c ? c.healthMax : 0, hp = c ? c.health : 0;
            was.call(m);
            if (!this.st) return;
            for (const r of BOOK_KEYS) { const o = this.option(r); if (o) for (const k in o.fx) m[k] *= o.fx[k]; }
            for (const r of REALM_ORDER) m[DEEP[r].fx[0]] *= Math.pow(DEEP[r].fx[1], this.deep[r]);
            if (c && hp > 0) c.health = Math.min(c.healthMax, hp + Math.max(0, c.healthMax - top));
        };
    }

    /** The unlit ring stone within `m` metres. */
    _stoneNear(m) {
        const A = this.ctx.shrine && this.ctx.shrine.positions, c = this.character, r = this.quests.realm;
        if (!A) return null;
        let b = null, bd = m * m;
        for (let i = 1; i < A.length; i++) {
            const dx = A[i].x - c.position.x, dz = A[i].z - c.position.z, d = dx * dx + dz * dz;
            if (d < bd && !this.progression.isShrineLit(r, A[i].id)) { bd = d; b = A[i]; }
        }
        return b;
    }

    /** What stone `id` asks for. A way under way keeps its kind. */
    _kind(id) {
        if (this.way && this.way.id === id) return this.way.kind;
        const r = this.quests.realm;
        return WAYS[r][Math.min(5, this.quests.ringLit(r))];
    }

    _name(id) {
        const s = STORY.shrines[this.quests.realm][id];
        return s ? s.name.replace(/^The /, "") : "stone";
    }

    /* -------------------------------------------------------------- frame */

    /** @param {number} dt */
    update(dt) {
        if (dt > 0) this._step(dt);
        if (this.panel) this.panel.update(dt, this._held || this._owner === "siege" ? IDLE : this.acts, this._tint());
    }

    /* [M10 MISSION] an activity lent to a stronghold (world/strongholds.js) */

    /** A part of somebody's journey is under way. */
    get busy() { return this._owner === "part" || this._owner === "deep"; }

    /** @param {string} k chase carry vents loop @param {any} at the anchor @param {any} o its settings @param {() => void} done */
    siege(k, at, o, done) {
        if (this._owner) return false;
        let stops = [{ x: at.x, z: at.z }];
        if (k === "carry") {
            const from = this._lastLit(), dx = at.x - from.x, dz = at.z - from.z, l = len2(dx, dz) || 1;
            stops = [this._clear(from.x + dx / l * 11, from.z + dz / l * 11), stops[0]];
        }
        this._owner = "siege"; this._siegeDone = done; this.who.on = false;
        this.acts.start({ kind: k, realm: this.quests.realm, stops, from: k === "chase" ? this._aside(at, 14) : null, arrive: SHRINE_TOUCH_R + 2, cords: 3, touches: o.touches || 1, n: o.n || 0, field: o.field || 0, hard: o.hard || 0, ease: 1 });
        this.fx.begin(this.acts);
        this._touch();
        return true;
    }

    siegeOff() { if (this._owner !== "siege") return; this.acts.stop(); this._owner = ""; this._siegeDone = null; this._touch(); }
    /* [/M10 MISSION] */

    /** The Drift keeps its distance while someone is speaking: nothing new comes
     *  up out of the ground there, and what is near turns for home. */
    _truce(dt) {
        const w = this.who, c = this.character.position, k = this._part ? this._part.kind : "";
        this.peace = w.on && !this._owner && (k === "meet" || k === "choice") && len2(w.x - c.x, w.z - c.z) < TRUCE_R;
        if (!this.peace || (this._truceT -= dt) > 0) return;
        this._truceT = 0.5;
        const E = this.ctx.enemies;
        if (!E || !E.homeX || !E.leashT) return;
        for (let i = 0; i < E.alive.length; i++) {
            if (!E.alive[i]) continue;
            const dx = E.x[i] - w.x, dz = E.z[i] - w.z, d = len2(dx, dz) || 1;
            if (d > TRUCE_R + 10 || len2(E.homeX[i] - w.x, E.homeZ[i] - w.z) > 80) continue;
            E.homeX[i] = w.x + dx / d * 85; E.homeZ[i] = w.z + dz / d * 85; E.leashT[i] = 60;
        }
    }

    _wrapSpawns() {
        const N = this.ctx.encounters;
        if (!N || typeof N._shrineNear !== "function") return;
        const was = N._shrineNear;
        N._shrineNear = (x, z, r) => was.call(N, x, z, r) || (this.peace && len2(this.who.x - x, this.who.z - z) < r + 15);
    }

    _tint() {
        if (this._owner === "part") return BOOKS[this.book].tint;
        if (this._owner === "deep") return DEEP[this.quests.realm].tint;
        return this.ctx.realms && this.ctx.realms.realm ? this.ctx.realms.realm(this.quests.realm).accent.edge : "#a8dcf5";
    }

    _step(dt) {
        const r = this.quests.realm;
        if (r !== this.realm) {
            this.realm = r;
            this.acts.forget(); this.way = null; this._open = ""; this._openN = 0; this._owner = ""; this._part = null; this.who.on = false; this._spots = {}; this._body = ""; this._mode = "";
            this.fx.setRealm(r); this._with = false; this._call = ""; this._callAt = null;
        }
        this._judge();
        // a book is only laid down between two parts
        if (this._owner !== "part") {
            const k = this._pickBook(r);
            if (k !== this.book) { this.book = k; if (this._ph !== "bye") { this._part = null; this._ph = ""; this.who.on = false; } this._touch(); }
        }
        const B = this.ctx.bosses, T = this.ctx.trials, C = this.ctx.scenes;
        // a Warden or a trial has the floor: everything here waits
        this._held = !!((B && (B.state === "live" || B.state === "intro")) || (T && T.activeIdx >= 0) || (C && C.active));
        if (!this._held) {
            this._t += dt;
            this.acts.update(dt);
            if (this._owner && this._owner !== "siege" && this.acts.on && this._reach() > LOST_R) this._drop();
            this._journey(dt, r);
            this._ways(dt, r);
            this._deep(dt, r);
            this._truce(dt);
        }
        this._help(dt, r, B);
        this.fx.aid(this.aid);
        this.fx.update(dt, this._held ? IDLE : this.acts, this._held ? NOBODY : this.who);
        this.wayside.update(dt, r);
        this._figure();
    }

    /* --------------------------------------------- help, and what is after */

    /** The light a rider sends into the last fight of their land. */
    _help(dt, r, B) {
        const a = this.aid, o = this.option(SECOND[r]), c = this.character;
        if (!o || !B || B.state !== "live" || B.kind !== "realm" || this.progression.dead) { a.on = false; a.next = AID_FIRST_S; a.n = 0; return; }
        if (!a.on) {
            if ((a.next -= dt) > 0) return;
            // off to the side, inside the ring, where it is worth a turn
            const q = c.position, h = this.acts._rng, t = rngNext(h, 0) * Math.PI * 2;
            for (let k = 0; k < 8; k++) {
                const x = q.x + Math.sin(t + k * 0.8) * 13, z = q.z - Math.cos(t + k * 0.8) * 13;
                if (len2(x - B.ax, z - B.az) > 21 || this.acts.route.solid(x, z, 1.5)) continue;
                a.x = x; a.z = z; a.on = true; a.t = 0; a.heal = o.aid === "heal";
                if (a.n++ < 2) this._bark(BOOKS[r].name, AID[r][o.aid], BOOKS[r].tint);
                break;
            }
            a.next = 2;
            return;
        }
        a.t += dt;
        if (len2(c.position.x - a.x, c.position.z - a.z) < AID_R) {
            if (a.heal) c.health = Math.min(c.healthMax, c.health + c.healthMax * AID_HP); else c.mana = Math.min(c.manaMax, c.mana + c.manaMax * AID_MANA);
            this.bus.emit("journey:aid", { realm: r, kind: a.heal ? "heal" : "mana", x: a.x, z: a.z });
            a.on = false; a.next = AID_S;
        } else if (a.t > AID_LAST_S) { a.on = false; a.next = AID_S * 0.6; }
    }

    /** Is a Deep Call on offer in this land now? */
    get calling() { const r = this.quests.realm; return !!this.quests.endingSeen && this.deep[r] < DEEP.of && !this.following; }

    _deep(dt, r) {
        if (!this.calling) { if (this._call && this._owner !== "deep") { this._call = ""; this._touch(); } return; }
        const D = DEEP[r], n = this.deep[r], c = this.character, B = this.ctx.bosses;
        if (this._call === "") {
            const L = this.ctx.landmarks;
            if (this._owner || !L || !L.instances || !L.instances.length || L.realm !== r || L._settled === false) return;
            this._callAt = this.places(SECOND[r])[5]; this._call = "go"; this._touch();
            return;
        }
        if (this._call === "go") {
            const a = this._callAt[0];
            if (this._owner || len2(c.position.x - a.x, c.position.z - a.z) > START_R) return;
            this._line(D.who, [D.open[n]], "journey.deep." + r + n + ".open", D.tint);
            this._owner = "deep"; this._call = "act"; this.who.on = false; this._with = false;
            this.acts.start({ kind: D.kind, realm: r, stops: this._callAt, n: 0, ease: 1 + n * 0.15, hard: n + 1 });
            this.fx.begin(this.acts);
            this._sky(SKY[ACTS2[SECOND[r]].parts[5].id]);
            this._touch();
            return;
        }
        if (this._call === "act") { if (this._owner !== "deep") { this._call = "go"; this._touch(); } return; }
        if (!B) return;
        this._callT -= dt;
        if (this._call === "rise" && this._callT <= 0 && B.state === "idle") {
            this._callT = 3;
            if (typeof B.recall !== "function" || !B.recall("realm", (n + 1) * 2)) return;
            const U = this.ctx.undertow;
            if (U && !U.live) { U.live = r + ".realm"; U.liveTier = n + 1; this.bus.emit("undertow:recall", { key: U.live, tier: n + 1 }); }
            this._call = "boss"; this._touch();
        } else if (this._call === "boss" && B.state === "idle") { this._call = "rise"; this._callT = 3; this._touch(); }   // it went back down: call it again
    }

    _deepWon() {
        const r = this.quests.realm, D = DEEP[r], n = this.deep[r]++, P = this.progression;
        this._call = "";
        if (this.ctx.mods && this.ctx.mods.recompute) this.ctx.mods.recompute();
        this.bus.emit("reward", { kind: "glass", id: "glass", name: "Wake Glass", desc: D.part, amount: DEEP_GLASS * (n + 1), source: "deep" });
        this.bus.emit("quest:complete", { realm: r, stepId: "deep." + r + (n + 1), title: DEEP.title + ", " + (n + 1) + " of " + DEEP.of, xp: 0, journey: "deep",
            rewards: [{ kind: "journey", id: "deep." + r, name: D.effect, amount: 1 }] });
        this._line(D.who, [D.after[n]], "journey.deep." + r + n + ".after", D.tint);
        P.save();
        this._touch();
    }

    /** How far the rider is from what is going on. */
    _reach() {
        const a = this.acts, c = this.character;
        if (a.it.held) return 0;
        if (KINDS[a.kind]) {
            // the next thing may lie far off: only riding away from it counts
            const g = a.goal, q = this._lead, d = len2(c.position.x - g.x, c.position.z - g.z);
            if (len2(g.x - q.x, g.z - q.z) > 25) q.d = d; else if (d < q.d) q.d = d;
            q.x = g.x; q.z = g.z;
            return d - Math.max(0, q.d - 60);
        }
        const p = a.it.on ? a.it : a.stops[0];
        return len2(c.position.x - p.x, c.position.z - p.z);
    }

    /** Walked away from it: it can be begun again from its first stop. */
    _drop() {
        this.acts.stop();
        if (this._owner === "deep") this._call = "go"; else if (this._owner === "way") this.way = null; else { this._ph = "go"; this._place(); }
        this._owner = "";
        this._touch();
    }

    /* ------------------------------------------------------------ journey */

    _journey(dt, r) {
        const b = this.book, s = this.st[b], J = BOOKS[b];
        if (this._ph === "bye") {                              // they stay until their last words are said
            if (this._t > 14 && (this._t > BYE_MAX_S || !this._talking(AFTER))) { this._ph = ""; this.who.on = false; }
            return;
        }
        if (this.finished(b) || !this.opened(b)) { this.who.on = false; return; }
        if (!s.met && !s.late) {
            s.met = true;
            this._say(null, J.call, "call");
            this.bus.emit("journey:open", { realm: r, id: J.id, name: J.name });
            this._touch();
        }
        if (s.off) { if (s.late) this._offer(J, s); return; }
        if (this._part !== J.parts[s.part]) { this._enter(J.parts[s.part]); return; }
        if (this._ph === "act" || !this._stops) { if (!this._stops) this._place(); return; }
        if (this._owner === "way" || this._owner === "siege") return;                    // the stone first
        if (this.ctx.strongholds && this.ctx.strongholds.live) return;
        const a = this._stops[0], c = this.character, d = len2(c.position.x - a.x, c.position.z - a.z), k = this._part.kind;
        if (this._with && d < WITH_R) this._with = false;      // they ride on ahead and wait there
        if (k === "choice") { this._ask(dt, d, J); return; }
        if (k === "meet") {
            if (d < MEET_R) this._meet(dt, J);
            return;
        }
        if (d < (k === "cut" ? ACT.CUT_NEAR : START_R)) this._start(k, a, J);
    }

    /** An act nobody owes: its rider waits at the place, and it begins when met. */
    _offer(J, s) {
        if (this._part !== J.parts[s.part]) { this._enter(J.parts[s.part]); return; }
        if (!this._stops) { this._place(); return; }
        const a = this._stops[0], c = this.character.position;
        if (this._owner || len2(c.x - a.x, c.z - a.z) > LATE_R) return;
        s.off = false; s.met = true;
        this._touch();
    }

    _start(k, a, J) {
        const p = this._part, r = this.realm, from = p.whenOf || r, w = p.when && this.st[from].choice ? p.when[this.st[from].choice] : null;
        J = this._voice(J, p);
        this._say(J, p.open, p.id + ".open");
        // what was decided in the first journey comes back here
        if (w) this._line(J.name, [w.line], "journey." + p.id + ".when", J.tint, true);
        this._owner = "part"; this._ph = "act"; this._during = 0; this._bad = 0; this.who.on = false; this._with = false;
        this.acts.start({ kind: k, realm: r, stops: this._stops, arrive: ACT.ARRIVE_R, cords: 3,
            touches: 4, rounds: 3, from: k === "chase" ? this._aside(a, 9) : null, seconds: k === "hold" ? 58 : 0,
            n: p.n || 0, hard: p.hard || 0, less: w && w.less || 0, ease: w && w.ease || 1 });
        // begun again with part of it done: those lines have been said
        while (p.during && this.acts.meter >= (this._during + 0.6) / (p.during.length + 0.4) && this._during < p.during.length) this._during++;
        this.fx.begin(this.acts);
        this._sky(SKY[p.id]);
        this._touch();
    }

    /** The meeting is a staged scene when there is one; if the fight will not
     *  let it start, or there is none, the words are said on the ride. */
    _meet(dt, J) {
        // the second time they know you; one who was never met says who they are
        if (J.last) { this._finishPart(this._part.close); return; }
        if (J.second) { const s = this.st[this.realm]; this._finishPart(s.part > 0 || s.choice ? this._part.close : this._part.strange); return; }
        const C = this.ctx.scenes, id = "meet." + J.id;
        if (C && C.available && !(C.seen && C.seen(id)) && !this._played) {
            this._wait += dt;
            if ((!C.calm || C.calm(20)) && C.play(id)) { this._played = true; return; }
            if (this._wait < 14) return;
            this._finishPart(this._part.alone);
            return;
        }
        this._finishPart(C && C.available && C.seen && C.seen(id) ? this._part.close : this._part.alone);
    }

    _enter(p) {
        this._wait = 0; this._played = false;
        this._part = p; this._ph = "go"; this._t = 0; this._stops = null;
        this._place();
        this._touch();
    }

    /** Where the part happens, and whoever waits there. */
    _place() {
        const L = this.ctx.landmarks;
        // (a land lays its stones out again on its own ground after the crossing)
        if (!L || !L.instances || L.instances.length === 0 || L.realm !== this.realm || L._settled === false) return;
        this._stops = this.places(this.book)[this.st[this.book].part];
        const a = this._stops[0];
        this.who.x = a.x; this.who.z = a.z; this.who.on = true;
        // whoever waits stands clear of a ring's middle and a knot's stone
        if (this._part.kind === "hold" || this._part.kind === "cut") { const b = this._aside(a, 7); this.who.x = b.x; this.who.z = b.z; this._beam = a; }
        else this._beam = this._aside(a, 7);                  // the beacon stands behind them, not on them
        this._touch();
    }

    _talking(re = CLOSE) {
        const D = this.ctx.dialogue;
        if (!D) return false;
        if (D.current && re.test(D.current.id)) return true;
        for (let i = 0; i < D.queue.length; i++) if (re.test(D.queue[i].id)) return true;
        return false;
    }

    _finishPart(words) {
        const r = this.quests.realm, s = this.st[this.book], J = BOOKS[this.book], p = this._part, P = this.progression;
        const xp = Math.round(P.xpNeed * (J.second ? PART2_XP : PART_XP) * (P.slow ? P.slow() : 1));
        s.part++;
        this._say(this._voice(J, p), words || p.close, p.id + ".close");
        P.addXP(xp, "quest");
        this.bus.emit("reward", { kind: "glass", id: "glass", name: "Wake Glass", desc: p.title, amount: PART_GLASS, source: "journey" });
        this.bus.emit("deed:done", { stepId: p.id, realm: r, kind: "journey", ref: J.id, name: p.title, have: s.part, need: J.parts.length, xp });
        this.bus.emit("journey:part", { realm: r, id: J.id, name: J.name, part: s.part, of: J.parts.length, title: p.title });
        this._ph = ""; this._t = 0; this._owner = "";
        // the rest is said on the way, from beside you
        this._with = true; this._by = p.by || "";
        P.save();
        this._touch();
    }

    /** The question is put to a rider who has stopped to hear it. */
    _ask(dt, d, J) {
        if (this._later > 0) { this._later -= dt; if (d > 16) this._later = 0; return; }
        const c = this.character, st = this.ctx.stage;
        if (d > 11 || c.speed > 3.2 || (st && st.combat) || this._talking() || this.progression.dead) return;
        if (!this.pick) { if (this.auto) this.choose(this.book, this._part.options[this.auto === "b" ? 1 : 0].id); return; }
        if (!this.pick.free()) return;
        const r = this.book;
        this.pick.open(J, this._part, (id) => { if (id) this.choose(r, id); else this._later = 20; });
    }

    /** @param {string} r @param {string} id */
    choose(r, id) {
        const J = BOOKS[r], s = this.st[r], p = J.parts[J.parts.length - 1], land = landOf(r), o = p.options.find((q) => q.id === id), P = this.progression;
        if (!o || s.choice || s.part !== J.parts.length - 1) return false;
        s.choice = id; s.part = J.parts.length;
        if (this.ctx.mods && this.ctx.mods.recompute) this.ctx.mods.recompute();
        const xp = Math.round(P.xpNeed * (J.second ? END2_XP : END_XP) * (P.slow ? P.slow() : 1));
        P.addXP(xp, "quest");
        this.bus.emit("reward", { kind: "glass", id: "glass", name: "Wake Glass", desc: J.title, amount: END_GLASS, source: "journey" });
        this.bus.emit("quest:complete", { realm: land, stepId: p.id, title: J.title, xp, journey: J.id,
            rewards: [{ kind: "xp", id: p.id, amount: xp }, { kind: "journey", id: o.id, name: o.reward + ", " + o.effect.toLowerCase(), amount: 1 }] });
        this.bus.emit("journey:choice", { realm: land, id: J.id, choice: id });
        if (o.afterWho) o.after.forEach((l, i) => this._line(o.afterWho[i], [l], "journey." + p.id + ".after" + i, o.afterWho[i] === J.name ? J.tint : ""));
        else this._say(J, o.after, p.id + ".after");
        this._line(STORY.ui.speaker, [o.echo], "journey." + p.id + ".echo", "");
        if (!J.second && this.doneCount === 3) this._line(STORY.ui.speaker, JOURNEY_ALL.lines, JOURNEY_ALL.id, "");
        this._ph = "bye"; this._t = 0; this._part = null; this._owner = "";
        P.save();
        this._touch();
        return true;
    }

    /* --------------------------------------------------------------- ways */

    _ways(dt, r) {
        if (this.ctx.strongholds || this._owner === "part" || this._owner === "deep") return;
        // a way done lights one stone: that one, or the one the rider ended up at
        if (this._open && this.quests.ringLit(r) !== this._openN) { this._open = ""; this.way = null; this._touch(); }
        const w = this.way, step = MAIN[r][this.quests.main[r]], ring = !!step && step.rule.type === RULE.RING;
        if (w && this.progression.isShrineLit(r, w.id)) { this.way = null; if (this._owner === "way") { this.acts.stop(); this._owner = ""; } this._touch(); return; }
        if (this._owner === "way") {
            // the carried light will do for any dark stone on the way
            if (this.acts.kind === "carry" && this.acts.it.held) {
                const s = this._stoneNear(SHRINE_TOUCH_R - 0.5);
                if (s && s.id !== w.id) { w.id = s.id; w.x = s.x; w.z = s.z; w.name = this._name(s.id); this.acts._done(); }
            }
            return;
        }
        this._look -= dt;
        if (this._look > 0) return;
        this._look = LOOK_S;
        if (this._open) {                                     // done: it only has to be touched
            if (w && this.following && len2(w.x - this.character.position.x, w.z - this.character.position.z) > LOST_R) { this.way = null; this._touch(); }
            return;
        }
        const near = this._stoneNear(ACT.CUT_NEAR + 14);
        if (near) {
            let k = this._kind(near.id);
            const d = len2(near.x - this.character.position.x, near.z - this.character.position.z);
            // straight to a stone whose fire waits elsewhere: hold it instead
            if ((k === "carry" || k === "ride") && d < SHRINE_TOUCH_R + 1) k = "hold";
            if ((k === "hold" && d < ACT.HOLD_R) || (k === "cut" && d < ACT.CUT_NEAR) || (k === "chase" && d < ACT.CUT_NEAR + 14)) this._begin(k, near, null);
            if (this._owner) return;
        }
        if (!ring || this.following) { if (w) { this.way = null; this._touch(); } return; }
        const t = this._stoneNear(1e4);
        if (!t) return;
        const k = this._kind(t.id);
        if (k === "carry" || k === "ride") this._begin(k, t, this._lastLit(t));
        else if (!w || w.id !== t.id) { this.way = { id: t.id, kind: k, x: t.x, z: t.z, name: this._name(t.id), said: false }; this._touch(); }
    }

    /** The lit stone nearest the rider. */
    _lastLit() {
        const A = this.ctx.shrine.positions, c = this.character, r = this.quests.realm;
        let b = A[0], bd = Infinity;
        for (let i = 0; i < A.length; i++) {
            const d = len2(A[i].x - c.position.x, A[i].z - c.position.z);
            if (d < bd && (i === 0 || this.progression.isShrineLit(r, A[i].id))) { bd = d; b = A[i]; }
        }
        return b;
    }

    _begin(k, t, from) {
        const r = this.quests.realm;
        this.way = { id: t.id, kind: k, x: t.x, z: t.z, name: this._name(t.id), said: false };
        this._owner = "way"; this.who.on = false;
        let stops = [{ x: t.x, z: t.z }], at = null;
        if (from) {
            // beside the lit stone, on the side the way leaves by
            const dx = t.x - from.x, dz = t.z - from.z, l = len2(dx, dz) || 1;
            stops = [this._clear(from.x + dx / l * 11, from.z + dz / l * 11), stops[0]];
        }
        if (k === "chase") at = this._aside(t, 14);
        this.acts.start({ kind: k, realm: r, stops, from: at, arrive: SHRINE_TOUCH_R - 0.5, cords: CORDS[r], touches: 1 });
        this.fx.begin(this.acts);
        this._touch();
    }

    /* ------------------------------------------------------- the activity */

    _told(what, n) {
        const a = this.acts, r = this.quests.realm, mine = this._owner === "part", p = this._part, deep = this._owner === "deep";
        const W = this.way ? WAY_TEXT[this.way.kind] : null, x = a.goal.x, z = a.goal.z;
        switch (what) {
            case "start":
                this.bus.emit("activity:start", { kind: a.kind, realm: r, x, z, journey: mine });
                if (!mine && !deep && this.way && !this.way.said) { this.way.said = true; this._line(STORY.ui.speaker, [W[r]], "way." + a.kind + "." + r, "", true); }
                this._touch();
                break;
            case "at":
                if (mine) while (p.during && this._during < p.during.length && n >= (this._during + 0.6) / (p.during.length + 0.4)) {
                    const l = p.during[this._during], V = Array.isArray(l) ? VOICE[l[0]] : this._voice(BOOKS[this.book], p);
                    this._line(V.name, [Array.isArray(l) ? l[1] : l], "journey." + p.id + ".d" + this._during, V.tint, true);
                    this._during++;
                }
                break;
            case "stop": case "touch":
                this.fx.flash();
                this.bus.emit("activity:touch", { kind: a.kind, realm: r, x, z, have: a.have || n, need: a.need || a.stops.length - 1 });
                this._touch();
                break;
            case "trouble":
                this.bus.emit("activity:trouble", { kind: a.kind, realm: r });
                if (mine) { const V = this._voice(BOOKS[this.book], p); this._bark(V.name, p.trouble[this._bad++ % p.trouble.length], V.tint); }
                else if (W && !deep) this._bark(STORY.ui.speaker, W.lost, "");
                this._touch();
                break;
            case "again": if (a.kind === "cut") this.fx.begin(a); this.fx.flash(); this._touch(); break;
            case "done": this._over(mine, n); break;
        }
    }

    _over(mine, share) {
        const a = this.acts, r = this.quests.realm, P = this.progression, kind = a.kind;
        this.fx.flash();
        this.bus.emit("activity:done", { kind, realm: r, x: a.goal.x, z: a.goal.z, journey: mine });
        if (kind === "ride" && share > 0.4) {
            this.bus.emit("reward", { kind: "glass", id: "glass", name: "Wake Glass", desc: "Side by side", amount: Math.round(share * 10), source: "ride" });
        }
        if (this._owner === "siege") { const f = this._siegeDone; this._owner = ""; this._siegeDone = null; this._touch(); if (f) f(); return; }
        if (this._owner === "deep") { this._owner = ""; this._call = "rise"; this._callT = 4; P.addXP(Math.round(P.xpNeed * PART_XP), "quest"); this._touch(); return; }
        if (mine) {
            const s = this._stops[this._stops.length - 1], q = kind === "ride" ? a.it : KINDS[kind] ? this._aside(this.character.position, 7) : kind === "chase" ? this._aside(this.character.position, 7) : this._aside(s, kind === "carry" ? 3 : 7);
            this.who.x = q.x; this.who.z = q.z; this.who.on = true;
            this._beam = this._aside(q, 7);
            this._finishPart();
            return;
        }
        P.addXP(Math.round(P.xpNeed * WAY_XP), "quest");
        this._open = r; this._openN = this.quests.ringLit(r);
        this._owner = "";
        this._touch();
    }

    /* ------------------------------------------------- tracker and beacon */

    /** What the tracker says in place of the main step's line, or null. */
    view(step) {
        const r = this.quests.realm;
        // (a stone just woken has the marker, so it has the words too)
        if (this._owner !== "way" && !(this._open && this.way) && this.following) {
            const J = BOOKS[this.book], s = this.st[this.book], p = J.parts[Math.min(s.part, J.parts.length - 1)];
            return { journey: { realm: r, id: J.id, name: J.name, title: J.title, tint: J.tint, n: s.part + 1, of: J.parts.length, part: p.title, tracker: p.tracker } };
        }
        if (this._call && this.calling) {
            const D = DEEP[r], up = this._call === "rise" || this._call === "boss";
            return { journey: { realm: r, id: "deep" + this._call, name: D.who, title: DEEP.title, tint: D.tint, n: this.deep[r] + 1, of: DEEP.of, part: D.part, tracker: up ? DEEP.warden : D.tracker } };
        }
        const w = this.way;
        if (!w || !step || (step.rule.type !== RULE.RING && this._owner !== "way" && !this._open)) return null;
        const T = WAY_TEXT[w.kind];
        if (w.kind === "touch") return null;
        if (this._open) return { tracker: put(T.back || T.live, w.name) };
        return { tracker: put(this._owner === "way" && this.acts.phase === "live" ? T.live : T.go, w.name) };
    }

    /** Fills waypoint `w`. @returns {boolean} whether it did */
    point(w) {
        const a = this.acts, r = this.quests.realm;
        if (this._held) return false;
        w.realm = r;
        if (a.on && this._owner) {
            w.valid = true; w.x = a.goal.x; w.z = a.goal.z; w.kind = "journey"; w.stepId = this._owner === "part" ? this._part.id : this._owner;
            // let go of, the light is what the metres are counted to
            const loose = a.kind === "carry" && a.phase === "live" && !a.it.held;
            if (loose) w.label = "The light";
            else if (this._owner === "deep") w.label = DEEP.title;
            else if (this._owner === "part") w.label = (BOOKS[this.book] || BOOKS[r]).title;
            else w.label = a.phase === "wait" || a.kind === "chase" || !this.way ? "The light" : this.way.name;
            return true;
        }
        if (this._open && this.way) {
            w.valid = true; w.x = this.way.x; w.z = this.way.z; w.kind = "shrine"; w.stepId = "way"; w.label = STORY.shrines[r][this.way.id].name;
            return true;
        }
        if (this.following && this._part && this._stops) {
            const s = this._beam;
            w.valid = true; w.x = s.x; w.z = s.z; w.kind = "journey"; w.stepId = this._part.id; w.label = this._voice(BOOKS[this.book], this._part).name;
            return true;
        }
        if (this._call && this.calling) {
            const B = this.ctx.bosses, up = this._call === "boss" && B && B.state === "pending";
            const s = this._callAt[0];
            if (this._call !== "go" && !up) return false;
            w.valid = true; w.x = up ? B.ax : s.x; w.z = up ? B.az : s.z; w.kind = up ? "bossArena" : "journey"; w.stepId = "deep"; w.label = DEEP.title;
            return true;
        }
        return false;
    }

    /* ------------------------------------------------------------- speech */

    /** Who speaks for a part: its own leader, or the book's. */
    _voice(J, p) { return p && p.by ? VOICE[p.by] : J; }

    _say(J, lines, id) { if (lines) this._line(J ? J.name : STORY.ui.speaker, lines, "journey." + id, J ? J.tint : ""); }

    _line(speaker, lines, id, tint, aside) {
        this.bus.emit("dialogue", { speaker, lines, id, tint, aside: !!aside, journey: true });
    }

    _bark(speaker, line, tint) { this.bus.emit("dialogue", { speaker, lines: [line], id: "journey.bark", bark: true, tint }); }

    _sky(mood) { const L = this.ctx.living; if (mood && L && L.moods && L.moods.set) L.moods.set(mood, 110); }

    /** A body for whoever waits or rides, when the cast has one (cinema/cast.js). */
    _figure() {
        const C = this.ctx.cast, a = this.acts, w = this.who;
        if (!C || !C.available) { w.cast = false; return; }
        if (this.ctx.scenes && this.ctx.scenes.hosts) this.ctx.scenes.hosts = false;
        const riding = a.on && a.kind === "ride" && !this._held;
        const id = riding && this._owner === "way" ? "echo" : riding || w.on ? (this._with ? this._by : this._part ? this._part.by : this._by) || JOURNEYS[this.realm].id : "";
        const p = this.character.position, along = !riding && w.on && this._with && !this._held && !this.progression.dead;
        const live = (riding && a.phase === "live") || along;
        const x = riding ? a.it.x : along ? p.x : w.x, z = riding ? a.it.z : along ? p.z : w.z;
        const near = id !== "" && len2(x - p.x, z - p.z) < (this._body ? 135 : 105);
        const mode = !near ? "" : along ? "with" : live ? "ride" : "place";
        if (this._body && (this._body !== id || mode === "")) { C.remove(this._body); this._body = ""; this._mode = ""; }
        w.cast = near;
        if (!near) { if (this._crowd) { for (const k of CROWD) C.remove(k); this._crowd = false; } return; }
        // (the ending and a land crossed clear the cast under us)
        if (C.near(id) === Infinity || (mode !== "place" ? this._mode !== mode : this._mode !== "place" || this._bx !== x || this._bz !== z)) {
            if (mode === "with") C.ride(id); else if (mode === "ride") C.ride(id, this._along);
            else C.place(id, x, z, { pose: this._part && this._part.kind === "choice" ? "offer" : this._part && this._part.kind === "hold" ? "kneel" : "look", face: "player" });
        }
        // at the very end they are all there
        const all = mode === "place" && (this.book === "home" && this._part && this._part.kind === "choice" || this._ph === "bye" && this._crowd);
        if (all && !this._crowd) for (let i = 0; i < 3; i++) { const a = 0.9 + i * 0.75, q = this._clear(x + Math.sin(a) * 3.4, z + Math.cos(a) * 3.4); C.place(CROWD[i], q.x, q.z, { pose: "look", face: "player" }); }
        else if (!all && this._crowd) for (const k of CROWD) if (k !== id) C.remove(k);
        this._crowd = all;
        this._body = id; this._mode = mode; this._bx = x; this._bz = z;
    }

    /* -------------------------------------------------------------- places */

    /** `m` metres to one side of a place, on open ground. */
    _aside(a, m) {
        const c = this.character.position, dx = a.x - c.x, dz = a.z - c.z, l = len2(dx, dz) || 1;
        return this._clear(a.x + dx / l * m, a.z + dz / l * m);
    }

    /** (x, z), or the nearest point to it with nothing standing there. */
    _clear(x, z) {
        const R = this.acts.route;
        for (let r = 0; r <= 12; r += 3) for (let k = 0; k < (r ? 8 : 1); k++) {
            const a = k * Math.PI / 4, px = x + Math.sin(a) * r, pz = z - Math.cos(a) * r;
            if (!R.solid(px, pz, 2)) return { x: px, z: pz };
        }
        return { x, z };
    }

    /** Every part's stops, found once per visit to the realm. */
    places(r) {
        if (this._spots[r]) return this._spots[r];
        // one place serves every part that ends there, so it needs the room of the widest
        const room = {};
        for (const p of BOOKS[r].parts) { const q = p.at[p.at.length - 1]; room[q] = Math.max(room[q] || 0, ROOM[p.kind] || 9); }
        let type = "", last = { x: 0, z: 0 }, was = "";
        return (this._spots[r] = BOOKS[r].parts.map((p, n) => {
            const out = p.at.map((q) => {
                if (q !== type) { last = this._spot(q, last, type === "" ? 0 : 110, room[q] || 9); type = q; }
                return last;
            });
            // On the same ground as the last part: its beginning lies a short ride on,
            // so what is said between the two is said on the board. A ring is held where it is.
            if (n > 0 && p.kind !== "hold" && p.at[0] === was) {
                out[0] = this._onward(out[0], out[1], ROOM[p.kind] || 12);
                if (out.length === 1) last = out[0];
            }
            // those to be led home lie round the ring, not half a land away from it
            if (p.kind === "gather") {
                const h = out[out.length - 1], a = out[0], d = len2(a.x - h.x, a.z - h.z);
                if (d > 230) out[0] = this._clear(h.x + (a.x - h.x) / d * 190, h.z + (a.z - h.z) / d * 190);
            }
            was = p.at[p.at.length - 1];
            return out;
        }));
    }

    /** Open ground a short ride from `from`, on the side of `to` when there is one. */
    _onward(from, to, room) {
        const T = this.ctx.terrain, R = this.acts.route;
        const A = this.ctx.shrine && this.ctx.shrine.positions;
        let best = from, bs = Infinity;
        for (let q = 105; q <= 165; q += 15) for (let k = 0; k < 24; k++) {
            const a = k * Math.PI / 12, x = from.x + Math.sin(a) * q, z = from.z - Math.cos(a) * q;
            if (len2(x, z) > 480 || R.solid(x, z, 9)) continue;
            const y = T.heightAt(x, z);
            let rough = 0, shut = 0;
            for (let j = 0; j < 8; j++) { const b = j * Math.PI / 4; rough = Math.max(rough, Math.abs(T.heightAt(x + Math.sin(b) * 13, z - Math.cos(b) * 13) - y)); }
            for (let m = 10; m <= room; m += 5) for (let j = 0; j < 12; j++) { const b = j * Math.PI / 6; if (R.solid(x + Math.sin(b) * m, z - Math.cos(b) * m, 2)) shut++; }
            // not beside a ring stone: a dark one would ask for its own thing there
            for (let j = 0; A && j < A.length; j++) if (len2(A[j].x - x, A[j].z - z) < 65) shut += 8;
            const score = Math.abs(q - 120) * 0.2 + rough * 7 + shut * 5 + len2(x, z) * 0.02 + (to ? len2(to.x - x, to.z - z) * 0.06 : 0);
            if (score < bs) { bs = score; best = { x, z }; }
        }
        return best;
    }

    /** Level, open ground by the nearest landmark of `type` at least `min` metres from `from`. */
    _spot(type, from, min, room) {
        const L = this.ctx.landmarks.instances, T = this.ctx.terrain, R = this.acts.route, r = this.quests.realm;
        let s = null, bd = Infinity;
        for (let i = 0; i < L.length; i++) {
            if (L[i].realm !== r || L[i].type !== type) continue;
            let d = len2(L[i].x - from.x, L[i].z - from.z);
            if (d < min) d += 1e4;
            if (d < bd) { bd = d; s = L[i]; }
        }
        const cx = s ? s.x : from.x, cz = s ? s.z : from.z;
        let best = { x: cx, z: cz }, bs = Infinity;
        for (let q = 12; q <= 96; q += 6) for (let k = 0; k < 20; k++) {
            const a = k * Math.PI / 10, px = cx + Math.sin(a) * q, pz = cz - Math.cos(a) * q;
            if (len2(px, pz) > 500 || R.solid(px, pz, 9)) continue;
            const y = T.heightAt(px, pz);
            let rough = 0;
            for (let j = 0; j < 8; j++) { const b = j * Math.PI / 4; rough = Math.max(rough, Math.abs(T.heightAt(px + Math.sin(b) * 13, pz - Math.cos(b) * 13) - y)); }
            let shut = 0;
            for (let m = 10; m <= room; m += 5) for (let j = 0; j < 12; j++) { const b = j * Math.PI / 6; if (R.solid(px + Math.sin(b) * m, pz - Math.cos(b) * m, 2)) shut++; }
            const score = q + rough * 7 + shut * 5 + len2(px, pz) * 0.02;
            if (score < bs) { bs = score; best = { x: px, z: pz }; }
        }
        return best;
    }

    /* -------------------------------------------------------------- ending */

    /** Each finished journey: who, their last line, and how their light goes. */
    farewells() {
        const out = [];
        REALM_ORDER.forEach((r, i) => { const o = this.option(r); if (o) out.push({ i, realm: r, id: JOURNEYS[r].id, name: JOURNEYS[r].name, tint: JOURNEYS[r].tint, choice: o.id, line: o.ending, ahead: o.moment === "ahead" }); });
        return out;
    }

    _ending() {
        const list = this.farewells(), E = this.ctx.ending;
        if (!list.length || !E || !this.farewell || typeof requestAnimationFrame === "undefined") return;
        const first = 3.5, each = Math.min(8.4, 25 / list.length);
        let t0 = 0;
        const tick = () => {
            if (!E.active) { this.farewell.say(null); this.fx.farewellEnd(); return; }
            requestAnimationFrame(tick);
            if (E.phase === "echo") return;
            const now = performance.now();
            if (!t0) t0 = now;
            const t = (now - t0) / 1000;
            let k = -1;
            for (let i = 0; i < list.length; i++) {
                const u = t - first - i * each;
                if (u <= 0) continue;
                this.fx.farewell(list[i].i, u, list[i].ahead, E._pose);
                if (u < each - 0.9) k = i;
            }
            if (E.phase === "flyover" && k >= 0) this.farewell.say(list[k].name, list[k].line, list[k].tint); else this.farewell.say(null);
        };
        requestAnimationFrame(tick);
    }
}

/** Open ground an activity is played on, metres round its middle. */
const ROOM = { loop: 40, cut: 30, hold: 20, chase: 20, search: 40, spin: 32, vents: 45, gather: 16, raid: 18, turn: 16 };
/** Someone riding beside you goes ahead when the next place is this near. */
const WITH_R = 34;
const CROWD = ["sera", "idris", "maren"];
const NOBODY = { x: 0, z: 0, on: false, cast: false };
const IDLE = { on: false, phase: "wait", kind: "", meter: 0, need: 0, have: 0, clock: -1, bad: false, mn: 0, it: { on: false, held: false }, stops: [], cords: new Float32Array(15), _along: 0, route: { ready: false, n: 0 } };
