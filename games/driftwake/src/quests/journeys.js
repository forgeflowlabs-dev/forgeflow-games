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
import { Acts, ACT } from "./journeysActs.js";
import { ActFx } from "./journeysFx.js";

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
const PART_XP = 0.06, END_XP = 0.3, WAY_XP = 0.03, PART_GLASS = 8, END_GLASS = 60;
const MEET_R = 15, START_R = 22, LOST_R = 170, TALK_MAX_S = 30, LOOK_S = 0.4, TRUCE_R = 26;
/** Main step done -> the shard whose rider sends word. */
const NEWS = { "sand.1": "cold", "ash.1": "sand", "ash.4": "ash" };
/** The sky takes part: a mood set in as an activity starts. */
const SKY = { "sera.2": "wind", "sera.4": "storm", "idris.2": "wind", "idris.3": "haze", "maren.3": "ashfall", "maren.5": "embers" };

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
        this.who = { x: 0, z: 0, on: false, cast: false };
        this.way = null; this._open = ""; this._openN = 0;
        this._part = null; this._ph = ""; this._t = 0; this._stops = null; this._later = 0; this._look = 0; this.peace = false; this._truceT = 0; this._beam = this.who; this._held = false;
        this._owner = "";
        this._spots = {};
        this._body = ""; this._mode = ""; this._bx = 0; this._bz = 0; this._wait = 0; this._played = false;
        /** The companion's path, for the cast. */
        this._along = (t, out) => { out.x = this.acts.it.x; out.z = this.acts.it.z; return this.acts.on && this.acts.kind === "ride"; };
        this._offs = [
            this.bus.on("ending:begin", () => this._ending()),
            this.bus.on("run:loaded", () => this._reset()),
            this.bus.on("boss:killed", (p) => {
                const o = p && p.kind === "realm" && !p.recall && JOURNEYS[p.realm] ? this.option(p.realm) : null;
                if (o) this._line(o.later.who, o.later.warden, "journey." + JOURNEYS[p.realm].id + ".warden", JOURNEYS[p.realm].tint, true);
            }),
            this.bus.on("quest:complete", (p) => {
                const from = NEWS[p && p.stepId], o = from ? this.option(from) : null;
                if (o) this._line(o.later.who, o.later.on, "journey." + JOURNEYS[from].id + ".on", JOURNEYS[from].tint, true);
            }),
        ];
        this._wrapTouch(); this._wrapMods(); this._wrapSpawns();
        // riding through a trial's first gate on an errand is not taking the trial
        const T = ctx.trials, go = T && T._start;
        if (go) T._start = (k, over) => { if (!(this.acts.on && this._owner && this.acts.phase === "live")) go.call(T, k, over); };
        this.quests.journeys = this;
        ctx.journeys = this;
        this._offSave = this.progression.registerSaveSection("journeys", {
            serialize: () => this._save(), deserialize: (v) => this._load(v),
        });
    }

    dispose() {
        for (const o of this._offs) o();
        if (this._offSave) this._offSave();
        this.fx.dispose();
        this.quests.journeys = null;
    }

    /* ------------------------------------------------------------- saving */

    _save() {
        const o = { v: 1 };
        for (const r of REALM_ORDER) { const s = this.st[r]; o[r] = { part: s.part, choice: s.choice, met: s.met, off: s.off }; }
        return o;
    }

    _load(v) {
        this.st = {};
        for (const r of REALM_ORDER) {
            const s = v && typeof v === "object" ? v[r] : null, J = JOURNEYS[r], end = J.parts.length;
            const o = J.parts[end - 1].options, choice = s && o.some((q) => q.id === s.choice) ? s.choice : "";
            let part = s && Number.isInteger(s.part) ? Math.max(0, Math.min(end, s.part)) : 0;
            // finished means chosen, and the other way round
            if (choice) part = end; else if (part >= end) part = end - 1;
            this.st[r] = { part, choice, met: !!(s && s.met) || part > 0, off: !!(s && s.off) };
        }
        this._reset();
        const m = this.ctx.mods;
        if (m && m.recompute) m.recompute();
    }

    _reset() {
        this.acts.forget(); this.acts._kept.m = 0;            // warmth belongs to its own run
        this.way = null; this._open = ""; this._openN = 0; this._owner = ""; this._part = null; this._ph = ""; this.who.on = false;
        this.realm = ""; this._body = ""; this._mode = "";
        this._touch();
    }

    /** What the tracker or the waypoint shows has changed. */
    _touch() { this.rev++; if (this.quests) { this.quests._dirty = true; this.quests._wpT = 0; } }

    /* -------------------------------------------------------------- facts */

    opened(r) { return this.quests.main[r] > STEP_BY_ID[JOURNEYS[r].after].index; }
    finished(r) { return !!this.st[r].choice; }
    /** Is the tracker on the journey of the realm underfoot? */
    get following() {
        const r = this.quests.realm;
        return this.opened(r) && !this.finished(r) && !this.st[r].off;
    }

    /** @param {string} r @param {boolean} on */
    follow(r, on) {
        this.st[r].off = !on;
        // Another land's journey: nothing here is touched by it.
        if (r === this.quests.realm) {
            // A stone's light nobody has picked up yet gives way to the journey.
            const idle = on && this._owner === "way" && this.acts.phase === "wait";
            if (idle) this.way = null;
            if (idle || (!on && this._owner === "part")) { this.acts.stop(); this._owner = ""; }
            if (this._owner !== "part") { this._part = null; this.who.on = false; }
        }
        this._touch();
    }

    option(r) { return JOURNEYS[r].parts[JOURNEYS[r].parts.length - 1].options.find((o) => o.id === this.st[r].choice) || null; }

    /** For the journal. Allocates. */
    journal() {
        return REALM_ORDER.map((r) => {
            const J = JOURNEYS[r], s = this.st[r], o = this.option(r), open = this.opened(r) || s.met;
            return {
                realm: r, id: J.id, name: J.name, title: J.title, who: J.who, tint: J.tint,
                state: o ? "done" : open ? "open" : "locked", following: open && !o && !s.off,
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
            const s = this._stoneNear(SHRINE_TOUCH_R);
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
            for (const r of REALM_ORDER) { const o = this.option(r); if (o) for (const k in o.fx) m[k] *= o.fx[k]; }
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
        if (this.panel) this.panel.update(dt, this._held ? IDLE : this.acts, this._tint());
    }

    /** The Drift keeps its distance while someone is speaking: nothing new comes
     *  up out of the ground there, and what is near turns for home. */
    _truce(dt) {
        const w = this.who, c = this.character.position, k = this._part ? this._part.kind : "";
        this.peace = w.on && !this._owner && (this._ph === "talk" || k === "meet" || k === "choice") && len2(w.x - c.x, w.z - c.z) < TRUCE_R;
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
        if (this._owner === "part") return JOURNEYS[this.quests.realm].tint;
        return this.ctx.realms && this.ctx.realms.realm ? this.ctx.realms.realm(this.quests.realm).accent.edge : "#a8dcf5";
    }

    _step(dt) {
        const r = this.quests.realm;
        if (r !== this.realm) {
            this.realm = r;
            this.acts.forget(); this.way = null; this._open = ""; this._openN = 0; this._owner = ""; this._part = null; this.who.on = false; this._spots = {}; this._body = ""; this._mode = "";
            this.fx.setRealm(r);
        }
        const B = this.ctx.bosses, T = this.ctx.trials, C = this.ctx.scenes;
        // a Warden or a trial has the floor: everything here waits
        this._held = !!((B && (B.state === "live" || B.state === "intro")) || (T && T.activeIdx >= 0) || (C && C.active));
        if (!this._held) {
            this._t += dt;
            this.acts.update(dt);
            if (this._owner && this.acts.on && this._reach() > LOST_R) this._drop();
            this._journey(dt, r);
            this._ways(dt, r);
            this._truce(dt);
        }
        this.fx.update(dt, this._held ? IDLE : this.acts, this._held ? NOBODY : this.who);
        this._figure();
    }

    /** How far the rider is from what is going on. */
    _reach() {
        const a = this.acts, c = this.character;
        if (a.it.held) return 0;
        const p = a.it.on ? a.it : a.stops[0];
        return len2(c.position.x - p.x, c.position.z - p.z);
    }

    /** Walked away from it: it can be begun again from its first stop. */
    _drop() {
        this.acts.stop();
        if (this._owner === "way") this.way = null; else { this._ph = "go"; this._place(); }
        this._owner = "";
        this._touch();
    }

    /* ------------------------------------------------------------ journey */

    _journey(dt, r) {
        const s = this.st[r], J = JOURNEYS[r];
        if (this.finished(r) || !this.opened(r)) { if (this._ph !== "bye") this.who.on = false; else if (this._t > 14 && (this._t > BYE_MAX_S || !this._talking(AFTER))) { this._ph = ""; this.who.on = false; } return; }
        if (!s.met) {
            s.met = true;
            this._say(null, J.call, "call");
            this.bus.emit("journey:open", { realm: r, id: J.id, name: J.name });
            this._touch();
        }
        if (s.off) return;
        if (this._part !== J.parts[s.part]) {
            if (this._ph === "talk" && this._part) return this._talk();
            this._enter(J.parts[s.part]);
            return;
        }
        if (this._ph === "act" || !this._stops) { if (!this._stops) this._place(); return; }
        if (this._owner === "way") return;                    // the stone first
        const a = this._stops[0], c = this.character, d = len2(c.position.x - a.x, c.position.z - a.z), k = this._part.kind;
        if (k === "choice") { this._ask(dt, d, J); return; }
        if (k === "meet") {
            if (d < MEET_R) this._meet(dt, J);
            return;
        }
        if (d < (k === "cut" ? ACT.CUT_NEAR : START_R)) {
            const p = this._part;
            this._say(J, p.open, p.id + ".open");
            this._owner = "part"; this._ph = "act"; this._during = 0; this._bad = 0; this.who.on = false;
            this.acts.start({ kind: k, realm: r, stops: this._stops, arrive: ACT.ARRIVE_R, cords: 3,
                touches: 4, rounds: 3, from: k === "chase" ? this._aside(a, 9) : null, seconds: k === "hold" ? 58 : 0 });
            // begun again with part of it done: those lines have been said
            while (p.during && this.acts.meter >= (this._during + 0.6) / (p.during.length + 0.4) && this._during < p.during.length) this._during++;
            this.fx.begin(this.acts);
            this._sky(SKY[p.id]);
            this._touch();
        }
    }

    /** The meeting is a staged scene when there is one; if the fight will not
     *  let it start, or there is none, the words are said on the ride. */
    _meet(dt, J) {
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
        this._stops = this.places(this.realm)[this.st[this.realm].part];
        const a = this._stops[0];
        this.who.x = a.x; this.who.z = a.z; this.who.on = true;
        // whoever waits stands clear of a ring's middle and a knot's stone
        if (this._part.kind === "hold" || this._part.kind === "cut") { const b = this._aside(a, 7); this.who.x = b.x; this.who.z = b.z; this._beam = a; }
        else this._beam = this._aside(a, 7);                  // the beacon stands behind them, not on them
        this._touch();
    }

    _talk() {
        // riding off ends it: the rest is heard on the way
        const c = this.character.position, gone = len2(this.who.x - c.x, this.who.z - c.z) > 24;
        if (this._t < 1.2 || (!gone && this._t < TALK_MAX_S && this._talking())) return;
        this._ph = ""; this._part = null;
    }

    _talking(re = CLOSE) {
        const D = this.ctx.dialogue;
        if (!D) return false;
        if (D.current && re.test(D.current.id)) return true;
        for (let i = 0; i < D.queue.length; i++) if (re.test(D.queue[i].id)) return true;
        return false;
    }

    _finishPart(words) {
        const r = this.quests.realm, s = this.st[r], J = JOURNEYS[r], p = this._part, P = this.progression;
        const xp = Math.round(P.xpNeed * PART_XP);
        s.part++;
        this._say(J, words || p.close, p.id + ".close");
        P.addXP(xp, "quest");
        this.bus.emit("reward", { kind: "glass", id: "glass", name: "Wake Glass", desc: p.title, amount: PART_GLASS, source: "journey" });
        this.bus.emit("deed:done", { stepId: p.id, realm: r, kind: "journey", ref: J.id, name: p.title, have: s.part, need: J.parts.length, xp });
        this.bus.emit("journey:part", { realm: r, id: J.id, name: J.name, part: s.part, of: J.parts.length, title: p.title });
        this._ph = "talk"; this._t = 0; this._owner = "";
        P.save();
        this._touch();
    }

    /** The question is put to a rider who has stopped to hear it. */
    _ask(dt, d, J) {
        if (this._later > 0) { this._later -= dt; if (d > 16) this._later = 0; return; }
        const c = this.character, st = this.ctx.stage;
        if (d > 11 || c.speed > 3.2 || (st && st.combat) || this._talking() || this.progression.dead) return;
        if (!this.pick) { if (this.auto) this.choose(this.quests.realm, this._part.options[this.auto === "b" ? 1 : 0].id); return; }
        if (!this.pick.free()) return;
        const r = this.quests.realm;
        this.pick.open(J, this._part, (id) => { if (id) this.choose(r, id); else this._later = 20; });
    }

    /** @param {string} r @param {string} id */
    choose(r, id) {
        const J = JOURNEYS[r], s = this.st[r], p = J.parts[J.parts.length - 1], o = p.options.find((q) => q.id === id), P = this.progression;
        if (!o || s.choice || s.part !== J.parts.length - 1) return false;
        s.choice = id; s.part = J.parts.length;
        if (this.ctx.mods && this.ctx.mods.recompute) this.ctx.mods.recompute();
        const xp = Math.round(P.xpNeed * END_XP);
        P.addXP(xp, "quest");
        this.bus.emit("reward", { kind: "glass", id: "glass", name: "Wake Glass", desc: J.title, amount: END_GLASS, source: "journey" });
        this.bus.emit("quest:complete", { realm: r, stepId: p.id, title: J.title, xp, journey: J.id,
            rewards: [{ kind: "xp", id: p.id, amount: xp }, { kind: "journey", id: o.id, name: o.reward + ", " + o.effect.toLowerCase(), amount: 1 }] });
        this.bus.emit("journey:choice", { realm: r, id: J.id, choice: id });
        if (o.afterWho) o.after.forEach((l, i) => this._line(o.afterWho[i], [l], "journey." + p.id + ".after" + i, o.afterWho[i] === J.name ? J.tint : ""));
        else this._say(J, o.after, p.id + ".after");
        this._line(STORY.ui.speaker, [o.echo], "journey." + p.id + ".echo", "");
        if (this.doneCount === 3) this._line(STORY.ui.speaker, JOURNEY_ALL.lines, JOURNEY_ALL.id, "");
        this._ph = "bye"; this._t = 0; this._part = null; this._owner = "";
        P.save();
        this._touch();
        return true;
    }

    /* --------------------------------------------------------------- ways */

    _ways(dt, r) {
        if (this._owner === "part") return;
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
        const a = this.acts, r = this.quests.realm, mine = this._owner === "part", p = this._part;
        const W = this.way ? WAY_TEXT[this.way.kind] : null, x = a.goal.x, z = a.goal.z;
        switch (what) {
            case "start":
                this.bus.emit("activity:start", { kind: a.kind, realm: r, x, z, journey: mine });
                if (!mine && this.way && !this.way.said) { this.way.said = true; this._line(STORY.ui.speaker, [W[r]], "way." + a.kind + "." + r, "", true); }
                this._touch();
                break;
            case "at":
                if (mine) while (p.during && this._during < p.during.length && n >= (this._during + 0.6) / (p.during.length + 0.4)) {
                    this._line(JOURNEYS[r].name, [p.during[this._during]], "journey." + p.id + ".d" + this._during, JOURNEYS[r].tint, true);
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
                if (mine) this._bark(JOURNEYS[r].name, p.trouble[this._bad++ % p.trouble.length], JOURNEYS[r].tint);
                else if (W) this._bark(STORY.ui.speaker, W.lost, "");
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
        if (mine) {
            const s = this._stops[this._stops.length - 1], q = kind === "ride" ? a.it : kind === "chase" ? this._aside(this.character.position, 7) : this._aside(s, kind === "carry" ? 3 : 7);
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
            const J = JOURNEYS[r], s = this.st[r], p = J.parts[Math.min(s.part, J.parts.length - 1)];
            return { journey: { realm: r, id: J.id, name: J.name, title: J.title, tint: J.tint, n: s.part + 1, of: J.parts.length, part: p.title, tracker: p.tracker } };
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
            w.valid = true; w.x = a.goal.x; w.z = a.goal.z; w.kind = "journey"; w.stepId = this._owner === "part" ? this._part.id : "way";
            // let go of, the light is what the metres are counted to
            const loose = a.kind === "carry" && a.phase === "live" && !a.it.held;
            if (loose) w.label = "The light";
            else if (this._owner === "part") w.label = JOURNEYS[r].title;
            else w.label = a.phase === "wait" || a.kind === "chase" ? "The light" : this.way.name;
            return true;
        }
        if (this._open && this.way) {
            w.valid = true; w.x = this.way.x; w.z = this.way.z; w.kind = "shrine"; w.stepId = "way"; w.label = STORY.shrines[r][this.way.id].name;
            return true;
        }
        if (this.following && this._part && this._stops) {
            const s = this._beam;
            w.valid = true; w.x = s.x; w.z = s.z; w.kind = "journey"; w.stepId = this._part.id; w.label = JOURNEYS[r].name;
            return true;
        }
        return false;
    }

    /* ------------------------------------------------------------- speech */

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
        const id = riding && this._owner === "way" ? "echo" : riding || w.on ? JOURNEYS[this.realm].id : "";
        const live = riding && a.phase === "live";
        const x = riding ? a.it.x : w.x, z = riding ? a.it.z : w.z, p = this.character.position;
        const near = id !== "" && len2(x - p.x, z - p.z) < (this._body ? 135 : 105);
        const mode = !near ? "" : live ? "ride" : "place";
        if (this._body && (this._body !== id || mode === "")) { C.remove(this._body); this._body = ""; this._mode = ""; }
        w.cast = near;
        if (!near) return;
        // (the ending and a land crossed clear the cast under us)
        if (C.near(id) === Infinity || (mode === "ride" ? this._mode !== "ride" : this._mode !== "place" || this._bx !== x || this._bz !== z)) {
            if (mode === "ride") C.ride(id, this._along);
            else C.place(id, x, z, { pose: this._part && this._part.kind === "choice" ? "offer" : this._part && this._part.kind === "hold" ? "kneel" : "look", face: "player" });
        }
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
        for (const p of JOURNEYS[r].parts) { const q = p.at[p.at.length - 1]; room[q] = Math.max(room[q] || 0, ROOM[p.kind] || 9); }
        let type = "", last = { x: 0, z: 0 };
        return (this._spots[r] = JOURNEYS[r].parts.map((p) => p.at.map((q) => {
            if (q !== type) { last = this._spot(q, last, type === "" ? 0 : 110, room[q] || 9); type = q; }
            return last;
        })));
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
const ROOM = { cut: 30, hold: 20, chase: 20 };
const NOBODY = { x: 0, z: 0, on: false, cast: false };
const IDLE = { on: false, phase: "wait", kind: "", meter: 0, need: 0, have: 0, clock: -1, bad: false, it: { on: false, held: false }, stops: [], cords: new Float32Array(15), _along: 0, route: { ready: false, n: 0 } };
