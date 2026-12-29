/**
 * THE ONE MISSION [M10 MISSION]: what the rider is here to do, right now.
 *
 * Every system that used to speak for itself (the chain of steps, the riders'
 * journeys, the Wardens, the strongholds) is read here and one of them is given
 * the floor. The result is `ctx.mission.view`, one object that never changes
 * identity; the contract stands in notes/m10/MISSION.md.
 *
 * Who has the floor, first match: a Warden being fought, a stronghold under
 * siege, an anchor just freed (six seconds), a rider's journey, the current step.
 *
 * Words are only put together when something happens. A steady frame writes numbers.
 */
import { HOLDS, LANDS } from "./strongholdData.js";
import { MAIN, RULE } from "./questData.js";
import { STORY } from "./storyText.js";
import { CHAPTER_SAY, START, WARDEN, SAY, OFFERS } from "./missionText.js";

const len2 = (x, z) => Math.sqrt(x * x + z * z);
const WON_S = 6, SWITCH_M = 72;
/** Whom each Warden step was about: "Break the Icewall" is an order, not news of a win. */
const WARDEN_NAME = {};
for (const r in MAIN) for (const s of MAIN[r]) if (s.rule.type === RULE.BOSS) WARDEN_NAME[s.id] = STORY.undertow.wardens[r + "." + s.rule.kind];

export class Mission {
    /** @param {Record<string, any>} ctx quests, strongholds, journeys, bosses, progression, character, bus */
    constructor(ctx) {
        this.ctx = ctx; this.bus = ctx.bus; this.q = ctx.quests; this.S = ctx.strongholds; this.P = ctx.progression;
        this.view = {
            chapter: 1, chapterTitle: "", title: "", why: "", what: "", where: "", dist: -1, done: 0, total: 7, state: "ride",
            id: "", realm: "cold", x: NaN, z: NaN, kind: "start", step: { have: 0, need: 0 },
            bar: -1, clock: -1, wave: 0, waves: 0, down: 0, foes: 0, tint: "", rev: 0,
        };
        /** The anchor proposed in this land. Another one is only proposed when the rider goes to it. */
        this.target = ""; this._land = ""; this._key = ""; this._what = ""; this._state = ""; this._have = -1; this._need = -1;
        this._won = 0; this._wonTitle = ""; this._wonWhat = ""; this._told = null; this._look = 0; this._chapter = ""; this._shown = -1;
        this._saidChapter = { cold: false, sand: false, ash: false };
        this._offs = [
            this.bus.on("stronghold:freed", (p) => this._freed(p)),
            this.bus.on("stronghold:start", (p) => { this.target = p.id; const h = HOLDS[p.realm][p.id]; if (!p.again) this._say([h.say], "hold." + p.realm + "." + p.id, true); this._poke(); }),
            // the first anchor's own words (echo.<land>.1) state the mission; it is not said twice
            this.bus.on("quest:complete", (p) => { if (p) { if (/\.1$/.test(p.stepId || "")) this._saidChapter[p.stepId.slice(0, -2)] = true; this._finished(p); } }),
            this.bus.on("quest:step", () => this._poke()),
            this.bus.on("run:loaded", () => { this.target = ""; this._land = ""; this._won = 0; this._poke(); }),
        ];
        ctx.mission = this;
        this.q.mission = this;
    }

    dispose() { for (const o of this._offs) o(); }

    /** Has the rider been told of these? trials, lines, caches, bounties. */
    known(k) { const o = OFFERS[k]; return !o || this.S.freedAll >= o.at; }

    /** The step of the land underfoot. The last one of all is the Ash's, but it is done in
     *  the Cold: its card said "The world holds. Ride where you like" before the ending. */
    get step() {
        const r = this.q.realm, s = MAIN[r][this.q.main[r]];
        if (s || r !== "cold") return s || null;
        const e = MAIN.ash[this.q.main.ash];
        return e && e.rule.type === RULE.ENDING ? e : null;
    }

    _poke() { this._key = ""; this._look = 0; this.q._wpT = 0; }

    _say(lines, id, aside) { this.bus.emit("dialogue", { speaker: STORY.ui.speaker, lines, id: "mission." + id, aside: !!aside }); }

    /* ---------------------------------------------------------- happenings */

    _freed(p) {
        const h = HOLDS[p.realm][p.id];
        this._won = WON_S; this._wonTitle = h.name + SAY.free; this._wonWhat = h.gift.name + ": " + h.gift.desc;
        this.target = "";
        this.bus.emit("mission:done", { id: "anchor." + p.realm + "." + p.id, kind: "anchor", title: this._wonTitle, line: this.S.freed(p.realm) + 1 + " of 7 anchors free", reward: this._wonWhat });
        const n = this.S.freedAll;
        for (const k in OFFERS) if (OFFERS[k].at === n) { this._say([OFFERS[k].say], "offer." + k); this.bus.emit("mission:offer", { what: k }); }
        this._poke();
    }

    _finished(p) {
        const v = this.view;
        if (v.kind === "warden" || p.journey) this.bus.emit("mission:done", { id: p.stepId, kind: p.journey ? "story" : "warden", title: (!p.journey && WARDEN_NAME[p.stepId]) || p.title, line: "", reward: "" });
        this._poke();
    }

    /** A land's chapter opens when its first anchor is lit. */
    _open(r) {
        const P = this.P;
        if (this._chapter === r || !P.isShrineLit(r, "cold_spawn")) return;
        const s = this.step;
        if (s && s.rule.type === RULE.SHRINE) return;       // the chain of steps closes it first
        this._chapter = r;
        const L = LANDS[r], n = this.S.freed(r);             // back in a land: what is true of it now
        this.bus.emit("mission:chapter", { chapter: L.chapter, title: L.title, line: n === 0 ? L.line : n >= 6 ? "All seven anchors are awake." : n + 1 + " of 7 anchors are awake." });
        // said in full to whoever has freed nothing here yet
        if (this.S.freed(r) === 0 && !this._saidChapter[r]) { this._saidChapter[r] = true; this._say(CHAPTER_SAY[r], "chapter." + r); }
    }

    /* --------------------------------------------------------------- frame */

    /** @param {number} dt */
    update(dt) {
        if (!(dt > 0)) return;
        const r = this.q.realm, v = this.view, S = this.S, c = this.ctx.character.position;
        if (r !== this._land) { this._land = r; this.target = ""; this._won = 0; this._poke(); }
        if (this._won > 0 && (this._won -= dt) <= 0) this._poke();
        this._look -= dt;
        if (this._look <= 0) { this._look = 0.5; this._open(r); this._aim(r); }
        this._choose(r);
        // the engine's own line under the title says the same thing at the same moment
        if (v.rev !== this._shown) { this._shown = v.rev; this.q._announce("mission"); }
        // numbers
        const L = S.live, W = this.q.waypoint;
        if (this._won > 0) { v.x = NaN; v.z = NaN; }
        else if (L && v.kind === "anchor") { v.x = S.goal.x; v.z = S.goal.z; }
        else if (v.kind === "anchor" && this._tx === this._tx) { v.x = this._tx; v.z = this._tz; }
        else if (W && W.realm === r) { v.x = W.x; v.z = W.z; } else { v.x = NaN; v.z = NaN; }
        v.dist = v.x === v.x ? len2(v.x - c.x, v.z - c.z) : -1;
        v.bar = L && v.kind === "anchor" ? S.bar : -1;
        v.clock = L && v.kind === "anchor" ? S.clock : -1;
        const h = L ? S.handle : null;
        const many = !!h && h.waves > 1;                                      // "wave 1 of 1" says nothing
        v.wave = many ? h.wave : 0; v.waves = many ? h.waves : 0;
        // while something else is counted (burrows, chains), the foes beaten meanwhile count too
        const part = !!h && S.ph === "task" && h.total > 1 && h.state !== "won";
        v.foes = part ? h.total : 0; v.down = part ? Math.min(h.total, h.killed) : 0;
    }

    /** Which anchor: the one the rider is taking, or has gone to; else the next in order. */
    _aim(r) {
        const S = this.S;
        let t = this.target;
        if (S.live) t = S.live.id;
        else {
            if (t && S.free(r, t)) t = "";
            const n = S.heldNear(SWITCH_M);
            if (n) t = n.id;
            if (!t) t = S.next(r);
        }
        if (t !== this.target) { this.target = t; this._poke(); }
        const p = t ? S.pos(t) : null;
        this._tx = p ? p.x : NaN; this._tz = p ? p.z : NaN;
        const st = this.step;
        S.wanted = t && st && st.rule.type === RULE.RING && !(this.ctx.journeys && this.ctx.journeys.following) ? t : "";
    }

    /** Give the floor to one of them, and put its words down if they are new. */
    _choose(r) {
        const v = this.view, S = this.S, B = this.ctx.bosses, J = this.ctx.journeys, s = this.step;
        const boss = !!B && (B.state === "live" || B.state === "intro");
        let key, state, what, have = 0, need = 0;
        if (boss) { key = "boss"; state = "warden"; what = WARDEN.realm.fight; }
        else if (S.live) { key = S.live.id; state = S.phase && S.phase.op === "hold" && S.ph === "task" ? "hold" : S.ph; what = S.what; if (S.ph !== "ride") { have = S.have; need = S.need; } }
        else if (this._won > 0) { key = "won"; state = "won"; what = this._wonWhat; }
        else if (J && (J.following || J.calling)) { key = "story"; state = "story"; what = ""; const T = this.q.tracked; if (T && T.journey) { what = T.journey.tracker; } }
        else if (!s) { key = "free"; state = "free"; what = SAY.done.what; }
        else {
            const t = s.rule.type;
            key = s.id; state = "ride"; what = "";
            if (t === RULE.SURF) { need = s.rule.meters; have = Math.floor(Math.min(need, this.q.surfM) / 10) * 10; }
            else if (t === RULE.KILLS) { need = s.rule.count; have = Math.min(need, this.q.killsForOnboarding); }
            else if (t === RULE.BOSS) { state = this._short(s) ? "ride" : "warden"; if (state === "ride") key = "short";
                // no anchor left and still not strong enough: say what the marker points at
                else if (this._weak(s) && this.q.tracked) { state = "ride"; what = this.q.tracked.tracker; } }
            else if (t === RULE.PORTAL || t === RULE.ENDING) state = "portal";
        }
        if (key !== this._key) { this._key = key; this._write(r, key, s, boss); this._what = what; if (what) v.what = what; v.state = state; v.rev++; }
        else if (what && what !== this._what) { this._what = what; v.what = what; v.rev++; this._step(v); }
        if (state !== this._state) { this._state = state; v.state = state; v.rev++; }
        if (have !== this._have || need !== this._need) {
            const less = need !== this._need;
            this._have = have; this._need = need; v.step.have = have; v.step.need = need;
            if (!less) this._step(v);
        }
    }

    _step(v) { this.bus.emit("mission:step", { id: v.id, what: v.what, have: v.step.have, need: v.step.need }); }

    /** A Warden who will not come up yet: another anchor is the way to be strong enough. */
    _short(s) { return this._weak(s) && this.target !== ""; }

    _weak(s) { const B = this.ctx.bosses; return !!B && typeof B.meetsFloor === "function" && !B.meetsFloor(s.rule.kind); }

    _write(r, key, s, boss) {
        const v = this.view, L = LANDS[r], S = this.S, was = v.id;
        v.realm = r; v.chapter = s || key !== "free" ? L.chapter : 0; v.chapterTitle = L.title; v.tint = L.tint;
        v.done = S.freed(r) + (this.P.isShrineLit(r, "cold_spawn") ? 1 : 0); v.total = 7; v.where = "";
        const T = this.q.tracked, t = s ? s.rule.type : "";
        const anchor = (id) => {
            const h = HOLDS[r][id];
            v.id = "anchor." + r + "." + id; v.kind = "anchor"; v.title = h.title; v.why = h.why; v.where = h.name; v.what = SAY.ride + h.name;
        };
        if (boss || (t === RULE.BOSS && key === s.id)) {
            const w = WARDEN[s && s.rule.kind === "realm" ? "realm" : "mini"], B = this.ctx.bosses;
            v.id = s ? s.id : "warden"; v.kind = "warden"; v.title = s && t === RULE.BOSS ? s.title : (B.row && B.row.name) || "The Warden"; v.why = w.why; v.what = boss ? w.fight : w.ride;
        } else if (S.live) anchor(S.live.id);
        else if (key === "won") { v.kind = "anchor"; v.title = this._wonTitle; v.why = ""; v.what = this._wonWhat; v.id = "won"; }
        else if (key === "story") {
            const j = T && T.journey;
            v.kind = "story"; v.id = j ? "story." + j.id + j.n : "story"; v.title = j ? j.part : ""; v.why = j ? j.title + ", with " + j.name : SAY.story; v.where = j ? j.name : ""; v.what = j ? j.tracker : "";
        } else if (key === "free") {
            v.kind = "free"; v.id = "free"; v.title = SAY.done.title; v.why = SAY.done.why; v.what = T && T.stepId === "post" ? T.tracker : SAY.done.what;
        } else if (key === "short") { anchor(this.target); v.why = SAY.more; }
        else if (t === RULE.SHRINE) { const q = START[r]; v.kind = "start"; v.id = "start." + r; v.title = q.title; v.why = q.why; v.what = q.what; }
        else if (t === RULE.PORTAL) { v.kind = "portal"; v.id = s.id; v.title = s.title; v.why = SAY.portal.why; v.what = SAY.portal.what; }
        else if (t === RULE.ENDING) { v.kind = "end"; v.id = s.id; v.title = s.title; v.why = SAY.end.why; v.what = r === "cold" ? SAY.end.what : s.tracker; }
        else {
            anchor(this.target || S.next(r) || HOLDS[r].order[0]);
            if (t === RULE.SURF) v.what = SAY.surf + v.where;
            if (t === RULE.KILLS) v.what = SAY.kills;
        }
        if (v.id !== was && key !== "won") this.bus.emit("mission:start", { id: v.id, kind: v.kind, title: v.title, line: v.why, realm: r });
    }

    /* ------------------------------------------------- the quest engine's */

    /** The tracker line for the engine's own 'quest:step', or "" to leave it. */
    tracker() { const v = this.view; return v.kind === "anchor" || v.kind === "start" ? v.what : ""; }

    /** Fills waypoint `w`; false leaves what the engine had. */
    point(w) {
        const S = this.S, s = this.step, r = this.q.realm, J = this.ctx.journeys;
        if (S.live) {
            const c = this.ctx.character.position, x = S.goal.x, z = S.goal.z;
            // in a fight the foes are the way on: no column in the middle of the yard
            w.valid = !((S.ph === "fight" || S.ph === "captain") && len2(x - c.x, z - c.z) < 40);
            w.x = x; w.z = z; w.realm = r; w.kind = S.ph === "task" ? "journey" : "shrine"; w.stepId = "hold"; w.label = S.live.def.name;
            return true;
        }
        if (J && (J.following || J.calling || J.busy)) return false;
        if (!s || !this.target) return false;
        const t = s.rule.type;
        if (t !== RULE.RING && t !== RULE.SURF && t !== RULE.KILLS && !(t === RULE.BOSS && this._short(s))) return false;
        const p = S.pos(this.target);
        if (!p) return false;
        w.valid = true; w.x = p.x; w.z = p.z; w.realm = r; w.kind = "shrine"; w.stepId = s.id; w.label = HOLDS[r][this.target].name;
        return true;
    }
}
