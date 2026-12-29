/**
 * THE STRONGHOLDS [M10 MISSION]: the six ring anchors of a land, each held, each
 * taken in its own way (quests/strongholdData.js). This file is the siege: when
 * it starts, what the present job is, when it is won, what is kept when the
 * rider falls. It draws nothing and puts no text on the screen: the walls and
 * the storm are world/strongholdForms.js (PLACE), the foes are combat/garrisons.js
 * (WAR), what stands in the yard is world/strongholdsFx.js, and every word goes
 * out through quests/mission.js.
 *
 * An anchor is FREE when progression says its shrine is lit, so an old save's
 * lit shrines are free anchors. Until the last job is done a touch does not
 * light the stone; then the same touch as ever lights it, and the chain of steps
 * goes on as it always did.
 *
 * A job done stays done: leave, or fall, and the siege goes on from the job it
 * was at (saved under "strongholds").
 *
 * Emits 'stronghold:near' 'stronghold:start' 'stronghold:object' 'stronghold:freed' 'stronghold:lost'.
 * dt 0 changes nothing. A steady frame allocates nothing.
 */
import { HOLDS, UNITS, wave } from "../quests/strongholdData.js";
import { REALM_ORDER } from "../quests/questData.js";
import { SHRINE_TOUCH_R, xpToNext } from "../progression/progression.js";
import { enemyLevelFor } from "../combat/combatData.js";
import { TIER } from "../combat/damageable.js";
import { rngNext, rngSeed } from "../core/rng.js";
import { PlainGarrisons } from "./strongholdsGarrison.js";

const len2 = (x, z) => Math.sqrt(x * x + z * z);
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export const SIEGE = Object.freeze({
    /** The first wave takes its post at START (at PASS round an anchor the mission did not name) and the jobs run from IN; it is called near at NEAR and left behind at FAR. */
    START: 112, PASS: 74, IN: 58, NEAR: 150, FAR: 150, FAR_S: 5,
    YARD: 24, OUT: 30,
    GATE_V: 9.5, GATE_R: 5.5, GATE_MERCY: 3,
    RAM_V: 7.5, RAM_R: 3.4,
    BELL_S: 13, BELL_N: 3, BELL_MOST: 9,
    RITE_S: 48, RITE_BACK: 0.45,
    BOWL_R: 6.5,
    LOOK_S: 3.4, LOOK_R: 3.6,
    KEEP_S: 24,
    EMBER_S: 9, EMBER_R: 4.2, EMBER_GAP: 2.2,
    HOLD_R: 17,
    /** Fall inside and you wake this far out: past START, so the ride in begins again. */
    CAMP: 124,
    WON_S: 7,
    THINGS: 8,
});
const S = SIEGE;
/** Bodies a bolt can hit: health in plain foes' worth. */
const TOUGH = { chain: 3.2, bell: 4.5, look: 2.4 };
/** What leaves a mote of life behind when it is done. */
const GIVES = { cage: 1, nest: 1, chain: 1, look: 1, singer: 1, engine: 1, ember: 1, bell: 1 };
/** XP of a freed anchor, as a share of the level it is won at. */
const FREE_XP = 0.5, GLASS = 25;
/** Each brother's share of a captain's health, and of its blows. */
const TWIN_HP = 0.55, TWIN_HIT = 0.7;

export class Strongholds {
    /** @param {Record<string, any>} ctx progression, character, registry, enemies, shrine, bus, terrain, quests, journeys */
    constructor(ctx) {
        this.ctx = ctx;
        this.bus = ctx.bus;
        this.P = ctx.progression;
        this.c = ctx.character;
        /** Jobs done at anchors not yet free: {realm: {id: phase}}. */
        this.done = { cold: {}, sand: {}, ash: {} };
        this.realm = "";
        /** The anchor the mission is about (quests/mission.js), "" for none. */
        this.wanted = ""; this._in = false;
        /** The siege under way, or null. */
        this.live = null;
        this._siege = { realm: "", id: "", def: null, x: 0, y: 0, z: 0, yaw: 0, n: 0, form: null };
        /** Where the present job is, what is said of it, how far along it is. */
        this.goal = { x: 0, z: 0 };
        this.what = ""; this.ph = "fight"; this.have = 0; this.need = 0; this.bar = -1; this.clock = -1; this.bad = false;
        this.handle = null;
        this.phase = null; this._opDone = true; this._acting = false;
        /** What stands in the yard: x z y yaw state(0 whole, 1 lit or live, 2 done) value. */
        this.things = [];
        for (let i = 0; i < S.THINGS; i++) this.things.push({ on: false, kind: "", x: 0, y: 0, z: 0, yaw: 0, st: 0, v: 0, id: -1, solid: -1, t: 0 });
        this.tn = 0;
        this.t = 0; this._a = 0; this._b = 0; this._c = 0; this._far = 0; this._miss = 0; this._n = 0; this._fails = 0;
        /** The anchor whose stone will take the light now. */
        this.open = "";
        /** The last freed: id and seconds left of the moment. */
        this.won = { id: "", realm: "", t: 0, x: 0, z: 0 };
        this.near = "";
        this.forms = {}; this._formsFor = "";
        this._foes = new Int32Array(24).fill(-1);
        this._rng = new Uint32Array(1);
        this._plain = new PlainGarrisons(ctx);
        this._fell = false; this._camp = { realm: "", x: 0, z: 0 };
        this._sx = 0; this._sz = 0; this._own = false; this._G = null;
        this.stats = { started: 0, freed: 0, lost: 0, phases: 0 };
        ctx.strongholds = this;
        this._wrapTouch(); this._wrapMods(); this._wrapSpawns();
        this._offs = [
            this.bus.on("shrine:activated", (p) => { if (p && p.first) this._freed(p); }),
            this.bus.on("run:loaded", () => { this._fell = false; this._leave(true); }),
            this.bus.on("player:died", () => this._fall()),
        ];
        this._offSave = this.P.registerSaveSection("strongholds", {
            serialize: () => ({ v: 1, done: { cold: { ...this.done.cold }, sand: { ...this.done.sand }, ash: { ...this.done.ash } } }),
            deserialize: (v) => this._load(v),
        });
    }

    dispose() { this._leave(true); for (const o of this._offs) o(); if (this._offSave) this._offSave(); }

    _load(v) {
        this._leave(true);
        const d = v && typeof v === "object" && v.done && typeof v.done === "object" ? v.done : {};
        for (const r of REALM_ORDER) {
            this.done[r] = {};
            for (const id of HOLDS[r].order) {
                const n = d[r] && Number.isInteger(d[r][id]) ? d[r][id] : 0;
                if (n > 0) this.done[r][id] = Math.min(n, HOLDS[r][id].phases.length);
            }
        }
        this._formsFor = "";
        const m = this.ctx.mods;
        if (m && m.recompute) m.recompute();
    }

    /* -------------------------------------------------------------- facts */

    free(r, id) { return this.P.isShrineLit(r, id); }
    freed(r) { let n = 0; for (const id of HOLDS[r].order) if (this.P.isShrineLit(r, id)) n++; return n; }
    get freedAll() { return this.freed("cold") + this.freed("sand") + this.freed("ash"); }
    state(r, id) { return this.live && this.live.realm === r && this.live.id === id ? "live" : this.free(r, id) ? "free" : "held"; }

    pos(id) {
        const A = this.ctx.shrine && this.ctx.shrine.positions;
        if (A) for (let i = 1; i < A.length; i++) if (A[i].id === id) return A[i];
        return null;
    }

    /** The anchor the mission proposes: the one under siege, else the next in the land's order. */
    next(r) {
        if (this.live) return this.live.id;
        const O = HOLDS[r].order;
        for (let i = 0; i < O.length; i++) if (!this.P.isShrineLit(r, O[i])) return O[i];
        return "";
    }

    /** For the map. Allocates. */
    list(r) {
        return HOLDS[r].order.map((id, i) => {
            const h = HOLDS[r][id], p = this.pos(id);
            return { id, order: i, name: h.name, title: h.title, why: h.why, twist: h.twist, x: p ? p.x : NaN, z: p ? p.z : NaN,
                state: this.state(r, id), reward: h.gift.name + ": " + h.gift.desc };
        });
    }

    /* ------------------------------------------------------- hooks on others */

    /** The nearest anchor still held within `m` metres. */
    heldNear(m) {
        const A = this.ctx.shrine && this.ctx.shrine.positions, p = this.c.position, r = this.P.realm;
        if (!A) return null;
        let b = null, bd = m * m;
        for (let i = 1; i < A.length; i++) {
            const dx = A[i].x - p.x, dz = A[i].z - p.z, d = dx * dx + dz * dz;
            if (d < bd && !this.P.isShrineLit(r, A[i].id)) { bd = d; b = A[i]; }
        }
        return b;
    }

    _wrapTouch() {
        const P = this.P, was = P._touchShrines;
        P._touchShrines = () => {
            const s = this.heldNear(SHRINE_TOUCH_R);
            if (s && this.open !== s.id) return;
            was.call(P);
        };
    }

    _wrapMods() {
        const m = this.ctx.mods;
        if (!m || typeof m.recompute !== "function") return;
        const was = m.recompute, c = this.c;
        m.recompute = () => {
            const top = c ? c.healthMax : 0, hp = c ? c.health : 0;
            was.call(m);
            for (const r of REALM_ORDER) for (const id of HOLDS[r].order) if (this.P.isShrineLit(r, id)) { const f = HOLDS[r][id].gift.fx; for (const k in f) m[k] *= f[k]; }
            if (c && hp > 0) c.health = Math.min(c.healthMax, hp + Math.max(0, c.healthMax - top));
        };
    }

    /** The roaming packs keep out of a siege, and off the walls of every stronghold still held. */
    _wrapSpawns() {
        const N = this.ctx.encounters;
        if (!N || typeof N._shrineNear !== "function") return;
        const was = N._shrineNear;
        N._shrineNear = (x, z, r) => {
            if (was.call(N, x, z, r)) return true;
            const L = this._G === this.ctx.garrisons && this.handle ? null : this.live;      // garrisons.js keeps its own ground while one stands
            if (L) { const dx = L.x - x, dz = L.z - z, q = r + 60; if (dx * dx + dz * dz < q * q) return true; }
            // "It stays free": nobody stands up inside the walls of one already taken.
            const A = this.ctx.shrine && this.ctx.shrine.positions;
            if (A) for (let i = 1; i < A.length; i++) {
                const dx = A[i].x - x, dz = A[i].z - z, q = r + 14;
                if (dx * dx + dz * dz < q * q && this.P.isShrineLit(this.P.realm, A[i].id)) return true;
            }
            return false;
        };
    }

    /* -------------------------------------------------------------- frame */

    /** Something else has the floor. */
    get blocked() {
        const B = this.ctx.bosses, T = this.ctx.trials, C = this.ctx.scenes, J = this.ctx.journeys;
        return !!((B && (B.state === "live" || B.state === "intro")) || (T && T.activeIdx >= 0) || (C && C.active) || (J && J.busy));
    }

    /** @param {number} dt */
    update(dt) {
        if (!(dt > 0)) return;
        const r = this.ctx.quests.realm;
        if (r !== this.realm) { this._leave(true); this.realm = r; this.near = ""; this._formsFor = ""; this.won.t = 0; }
        this._build(r);
        if (this.won.t > 0) this.won.t -= dt;
        if (this._own) this._plain.update(dt);
        if (this._fell && !this.P.dead) { this._fell = false; this._leave(false); }
        const L = this.live, p = this.c.position;
        if (!L) {
            if (this.P.dead || this.blocked) return;
            const s = this.heldNear(S.NEAR);
            if (!s) {
                this.near = "";
                // a fire that has to be fetched is fetched first, from wherever the rider is
                const id = this.wanted, q = id && this._fetch(r, id) && this._ready(r) ? this.pos(id) : null;
                if (q) this._begin(r, q);
                return;
            }
            if (this.near !== s.id) { this.near = s.id; this.bus.emit("stronghold:near", { realm: r, id: s.id, name: HOLDS[r][s.id].name }); }
            const dx = s.x - p.x, dz = s.z - p.z;
            // the one the rider is sent to is awake from afar; another one only when he goes to it
            const M = this.ctx.mission, q = !M || !M.target || M.target === s.id ? S.START : S.PASS;
            if (dx * dx + dz * dz < q * q && this._ready(r)) this._begin(r, s);
            return;
        }
        // a Warden has the floor: the garrison goes back behind its walls, the jobs done stay done
        const B = this.ctx.bosses;
        if (B && (B.state === "live" || B.state === "intro")) { this._leave(true); return; }
        this.t += dt;
        if (!this._in) {
            const q = len2(p.x - L.x, p.z - L.z);
            if (q < S.IN || (this.handle !== null && this.handle.state !== "idle") || this._acting) this._in = true;
            // on the way to fetch a fire, another anchor may be taken first
        }
        if (this._acting && this.phase.op === "carry" && !this.ctx.journeys.acts.it.held) {
            const s = this.heldNear(S.IN);
            if (s && s.id !== L.id) { this._leave(true); this._begin(r, s); return; }
        }
        // a stronghold is left by riding away, or by falling
        const d = len2(p.x - L.x, p.z - L.z), act = this._acting && this.phase.op !== "vents" && this.phase.op !== "loop";
        this._far = (d > S.FAR && !act) || this.P.dead ? this._far + dt : 0;
        if (this._far > (this.P.dead ? 1.5 : S.FAR_S)) { this._leave(false); return; }
        this._step(dt, L);
    }

    /**
     * The rider fell in the yard. He gets up outside the walls, on the side the
     * gate looks to: the fight is lost, the jobs done are kept, and the way back
     * is a short ride. (It was the last anchor touched, up to 350 m away with
     * two roaming packs between.)
     */
    _fall() {
        const L = this.live, p = this.c.position, T = this.ctx.terrain, Z = this.ctx.solids;
        if (!L || len2(p.x - L.x, p.z - L.z) > S.IN + 12) return;
        let bs = Infinity;
        for (let k = 0; k < 22; k++) {
            const a = L.yaw + ((k + 1) >> 1) * (k & 1 ? 0.14 : -0.14), x = L.x + Math.sin(a) * S.CAMP, z = L.z - Math.cos(a) * S.CAMP, y = T.heightAt(x, z);
            let s = k * 0.12 + Math.abs(T.heightAt(x + 3, z) - y) + Math.abs(T.heightAt(x, z + 3) - y);
            if (len2(x, z) > 520 || (Z && Z.free && !Z.free(x, z, y + 0.4, 2.2))) s += 40;
            if (s < bs) { bs = s; this._sx = x; this._sz = z; }
        }
        this._fell = true;
        if (bs >= 40) return;                                  // nowhere to stand: the last anchor, as ever
        const c = this._camp; c.realm = L.realm; c.x = this._sx; c.z = this._sz;
        this.P.camp = c;
    }

    /** The land has to be standing before anything is built on it. */
    _ready(r) {
        const M = this.ctx.landmarks;
        return !M || M._settled === undefined || (M.realm === r && M._settled !== false);
    }

    _build(r) {
        const F = this.ctx.strongholdForms;
        if (this._formsFor === r || !F || !this._ready(r) || !this.pos("shrine_e")) return;
        this._formsFor = r; this.forms = {};
        if (F.clear) F.clear();                   // another run in the same land: not a second set on top of the first
        HOLDS[r].order.forEach((id, i) => {
            const p = this.pos(id);
            this.forms[id] = F.build(r, i, { id, x: p.x, z: p.z, yaw: this._way(p), free: this.free(r, id) });
        });
    }

    /** The way the main gate looks: toward the middle of the land, or the leveller side of it. */
    _way(p) {
        const T = this.ctx.terrain, home = Math.atan2(-p.x, p.z);
        let b = home, bs = Infinity;
        for (let k = -3; k <= 3; k++) {
            const a = home + k * 0.28;
            let s = Math.abs(k) * 0.5;
            for (let m = 26; m <= 58; m += 8) s += Math.abs(T.heightAt(p.x + Math.sin(a) * m, p.z - Math.cos(a) * m) - T.heightAt(p.x + Math.sin(a) * (m - 8), p.z - Math.cos(a) * (m - 8)));
            if (s < bs) { bs = s; b = a; }
        }
        return b;
    }

    /** Is the next job at `id` a fire that has to be brought? */
    // Never a lit one: the mission still names the stone in the frame it is freed, and the
    // whole siege of Last Light began again round an anchor that could not be lit twice.
    _fetch(r, id) { if (this.P.isShrineLit(r, id)) return false; const p = HOLDS[r][id].phases[this.done[r][id] || 0]; return !!p && p.op === "carry"; }

    /* -------------------------------------------------------------- siege */

    _begin(r, s) {
        if (this.P.isShrineLit(r, s.id)) return;
        const L = this._siege, def = HOLDS[r][s.id];
        L.realm = r; L.id = s.id; L.def = def; L.x = s.x; L.z = s.z; L.y = this.ctx.terrain.heightAt(s.x, s.z);
        L.form = this.forms[s.id] || null; L.yaw = L.form ? L.form.yaw : this._way(s);
        L.n = Math.min(this.done[r][s.id] || 0, def.phases.length);
        this._rng[0] = rngSeed(REALM_ORDER.indexOf(r) + 1, HOLDS[r].order.indexOf(s.id), 77, 10);
        this.live = L; this.t = 0; this._far = 0; this._in = false; this.open = ""; this._foes.fill(-1);
        // what was done before is still done
        if (L.form) for (let i = 0; i < L.n; i++) this._again(def.phases[i].op, L.form);
        this.stats.started++;
        this.bus.emit("stronghold:start", { realm: r, id: s.id, twist: def.twist, name: def.name, line: def.why, again: L.n > 0 });
        this._enter();
    }

    _again(op, F) {
        if (op === "gate") F.openGate(0);
        if (op === "chains") for (let i = 0; i < F.pillars.length; i++) F.breakPillar(i);
        if (op === "torches" || op === "keep") for (let i = 0; i < 4; i++) F.lightTorch(i);
    }

    /** The next job, or the anchor itself. */
    _enter() {
        const L = this.live, p = this.phase = L.def.phases[L.n] || null;
        this._clearThings();
        this.t = 0; this._a = this._b = this._c = 0; this._n = 0; this._miss = 0; this._fails = 0;
        this.have = 0; this.need = 0; this.bar = -1; this.clock = -1; this.bad = false; this.handle = null; this._acting = false;
        this.goal.x = L.x; this.goal.z = L.z;
        if (!p) { this.open = L.id; this._opDone = true; return; }
        const O = p.op ? OPS[p.op] : null;
        this._opDone = !O;
        if (O) O.start(this, L, p);
        if (p.waves || p.captain) this._garrison(L, p);
    }

    _garrison(L, p) {
        const G = this.ctx.garrisons && this.ctx.garrisons.start ? this.ctx.garrisons : this._plain;
        this._own = G === this._plain;
        this._G = G;
        const o = { id: L.id, x: L.x, z: L.z, realm: L.realm, level: enemyLevelFor(L.realm, this.P.level || 1, 0.5, "regular"), r: S.YARD, yaw: L.yaw, exact: true,
            waves: (p.waves || []).map((w) => wave(L.realm, w)), captain: p.captain || null, name: L.def.chief, twist: p.duel ? "duel" : L.def.twist };
        this.handle = G.start(o);
    }

    _stopGarrison() { if (this._G && this.live) this._G.stop(this.live.id); this.handle = null; }

    _step(dt, L) {
        const p = this.phase;
        if (!p) {                                             // it only has to be touched
            this.ph = "anchor"; this.what = "Ride to the anchor and light it"; this.need = 0; this.bar = -1; this.clock = -1;
            return;
        }
        if (!this._in) { this.ph = "ride"; this.what = "Ride to the anchor. They are waiting for you"; this.goal.x = L.x; this.goal.z = L.z; if (p.op === "gate") { this.goal.x = this.things[0].x; this.goal.z = this.things[0].z; } return; }
        if (!this._opDone) OPS[p.op].step(this, L, p, dt);
        if (this.live !== L || this.phase !== p) return;
        const h = this.handle, up = h !== null && h.state !== "won";
        if (!this._opDone) { this.ph = "task"; this.what = p.more && this._acting && this.ctx.journeys.acts.wave > 0 ? p.more : p.what; }
        else if (up) {
            this.goal.x = L.x; this.goal.z = L.z; this.bar = -1; this.clock = -1; this.bad = false;
            const cap = h.state === "captain";
            this.ph = cap ? "captain" : "fight";
            this.what = cap && p.duel ? p.what : cap ? "Bring down their captain" : p.what && !p.op ? p.what : "Defeat the garrison";
            const all = h.total - (p.captain ? 1 : 0);
            this.need = cap ? 0 : all; this.have = Math.min(all, h.killed);
        }
        if (this._opDone && !up) this._next();
    }

    _next() {
        const L = this.live;
        this._stopGarrison();
        L.n++; this.stats.phases++;
        this.done[L.realm][L.id] = L.n;
        this.P.save();
        this._enter();
    }

    /** The op of this phase is over. */
    _did() {
        this._opDone = true; this._acting = false; this.bar = -1; this.clock = -1; this.bad = false;
        this.have = 0; this.need = 0;
    }

    _object(kind, x, z, left) {
        // [M10 CLEAR] in a siege the job itself is the way to stay alive: each thing done leaves a mote
        if (GIVES[kind] && this.ctx.motes) this.ctx.motes.spawnAt(x, z, 1);
        this.bus.emit("stronghold:object", { realm: this.live.realm, id: this.live.id, kind, x, z, left });
    }

    /** @param {boolean} quiet a new land or another run, not a retreat */
    _leave(quiet) {
        const L = this.live;
        if (!L) return;
        this._stopGarrison();
        this._clearThings(); this._sendHome();
        if (this._acting && this.ctx.journeys && this.ctx.journeys.siegeOff) this.ctx.journeys.siegeOff();
        this._acting = false; this.live = null; this.open = ""; this.phase = null; this._far = 0; this.near = L.id;
        if (quiet) return;
        this.stats.lost++;
        this.bus.emit("stronghold:lost", { realm: L.realm, id: L.id, name: L.def.name });
    }

    /** Its stone is lit: progression has said so. */
    _freed(p) {
        if (!HOLDS[p.realm] || !HOLDS[p.realm][p.id]) return;
        const def = HOLDS[p.realm][p.id], P = this.P, F = this.forms[p.id];
        if (this.live && this.live.id === p.id) { this._stopGarrison(); this._clearThings(); this._sendHome(); this.live = null; this.phase = null; }
        this.open = "";
        delete this.done[p.realm][p.id];
        if (F && F.release && this._formsFor === p.realm) F.release(false);
        const w = this.won; w.id = p.id; w.realm = p.realm; w.t = S.WON_S; w.x = p.x; w.z = p.z;
        this.stats.freed++;
        const m = this.ctx.mods;
        if (m && m.recompute) m.recompute();
        const xp = this._worth(p.realm);
        P.addXP(xp, "quest");
        this.bus.emit("reward", { kind: "glass", id: "glass", name: "Wake Glass", desc: def.name, amount: GLASS, source: "stronghold" });
        const L = this.ctx.living;
        if (L && L.moods && L.moods.set) L.moods.set(0, 90);          // the storm over it goes, and the sky with it
        this.bus.emit("stronghold:freed", { realm: p.realm, id: p.id, x: p.x, z: p.z, name: def.name, gift: def.gift, xp, freed: this.freed(p.realm) });
        P.save();
    }

    /**
     * What an anchor is worth: half a level, and never so little that a Warden's
     * door would still be shut when its anchors are free. (He used to wait behind
     * a level, and the rider was sent to look for odd jobs.)
     */
    _worth(r) {
        const P = this.P, B = this.ctx.bosses, n = this.freed(r);
        const base = Math.round(P.xpNeed * FREE_XP * (P.slow ? P.slow() : 1));
        if (!B || typeof B.levelFloor !== "function" || r !== this.ctx.quests.realm) return base;
        const left = n <= 3 ? 3 - n : 6 - n, floor = B.levelFloor(n <= 3 ? "mini" : "realm");
        let miss = -P.xp;
        for (let l = P.level; l < floor; l++) miss += xpToNext(l, P.data);
        return Math.max(base, Math.ceil(miss / (left + 1)));
    }

    /* -------------------------------------------------------- the ops' kit */

    _thing(kind, x, z, y, yaw) {
        const o = this.things[this.tn++];
        o.on = true; o.kind = kind; o.x = x; o.z = z; o.y = y === undefined ? this.ctx.terrain.heightAt(x, z) : y; o.yaw = yaw || 0;
        o.st = 0; o.v = 0; o.t = 0; o.id = -1; o.solid = -1;
        return o;
    }

    /** Give a thing a body that bolts can hit. */
    _body(o, tough, radius, height) {
        const R = this.ctx.registry, lv = enemyLevelFor(this.live.realm, this.P.level || 1, 0.5, "regular");
        // "dummy": it pays nothing, is never locked on, and no foe's rules apply to it
        o.id = R.register({ x: o.x, y: o.y, z: o.z, radius, height, tier: TIER.MEDIUM, level: lv, hp: 34 * tough * Math.pow(1.1, lv - 10), poiseMax: 0, name: "", kind: "dummy" });
        o.v = 1;
    }

    /** Share of a thing's health left; 0 = broken. */
    _hp(o) {
        const R = this.ctx.registry, s = o.id >= 0 ? R.slot(o.id) : -1;
        return s < 0 ? 0 : Math.max(0, R.hp[s] / R.hpMax[s]);
    }

    _drop(o) { if (o.id >= 0) { this.ctx.registry.remove(o.id); o.id = -1; } if (o.solid >= 0 && this.ctx.solids) { this.ctx.solids.remove(o.solid); o.solid = -1; } }
    _clearThings() { for (let i = 0; i < S.THINGS; i++) { const o = this.things[i]; if (o.on) this._drop(o); o.on = false; } this.tn = 0; }

    /** Open ground `r` metres from the anchor at about angle `a`; into _sx, _sz. */
    _spot(a, r) {
        const L = this.live, T = this.ctx.terrain, J = this.ctx.journeys, Z = this.ctx.solids;
        let bs = Infinity;
        for (let k = 0; k < 15; k++) {
            const t = a + ((k % 5) - 2) * 0.13, q = r + ((k / 5) | 0) * 2 - 2, x = L.x + Math.sin(t) * q, z = L.z - Math.cos(t) * q, y = T.heightAt(x, z);
            let s = Math.abs((k % 5) - 2) * 0.3 + Math.abs(T.heightAt(x + 3, z) - y) + Math.abs(T.heightAt(x, z + 3) - y) + Math.abs(y - L.y) * 0.15;
            if (Z && Z.free ? !Z.free(x, z, y + 0.4, 2.2) : J && J.acts.route.solid(x, z, 2)) s += 40;
            if (s < bs) { bs = s; this._sx = x; this._sz = z; }
        }
    }

    _foe(key, x, z, kind, share) {
        const E = this.ctx.enemies, id = E.spawn(key, x, z, enemyLevelFor(this.live.realm, this.P.level || 1, 0.5, kind || "regular"), share || 1);
        if (!(id > 0)) return -1;
        for (let k = 0; k < this._foes.length; k++) if (this._foes[k] < 0) { this._foes[k] = id; break; }
        return id;
    }
    /** Help comes: with the garrison while it fights, on its own when that is beaten. */
    _help(n, a) {
        const f = UNITS[this.live.realm].f, h = this.handle;
        if (h && h.call && h.state === "fight") { if (h.alive < 14) h.call([[f, n]]); return; }
        for (let i = 0; i < n; i++) { this._spot(a + i * 2.1, 22); this._foe(f, this._sx, this._sz); }
    }
    _alive(id) { const R = this.ctx.registry, s = id >= 0 ? R.slot(id) : -1; return s >= 0 && R.hp[s] > 0; }
    _count() { let n = 0; for (let k = 0; k < this._foes.length; k++) if (this._foes[k] >= 0) { if (this._alive(this._foes[k])) n++; else this._foes[k] = -1; } return n; }
    _sendHome() { for (let k = 0; k < this._foes.length; k++) { if (this._foes[k] >= 0 && this._alive(this._foes[k])) this.ctx.enemies.despawn(this._foes[k]); this._foes[k] = -1; } }

    /** One of two brothers at _sx, _sz: a captain when WAR has them, else a strong one of his kind. */
    _brother(key, i, share) {
        const C = this.ctx.garrisons && this.ctx.garrisons.captains, L = this.live, R = this.ctx.registry;
        const lv = enemyLevelFor(L.realm, this.P.level || 1, 0.5, "regular") + 1;
        const got = C && C.rise ? C.rise(key, this._sx, this._sz, lv, { ax: L.x, az: L.z, r: S.YARD + 4, seed: i * 3 + 5, name: L.def.chief }) : null;
        if (!got || !(got.id > 0)) return this._foe(key, this._sx, this._sz, "elite", 0.6 * share);
        const s = R.slot(got.id);
        // Two full captains at once took five falls and got nowhere: together they are
        // one and a bit, and neither hits as hard as one who stands alone.
        if (s >= 0) { R.hpMax[s] *= TWIN_HP; R.hp[s] = R.hpMax[s] * share; }
        const E = this.ctx.enemies || (this.ctx.garrisons && this.ctx.garrisons.e), n = E && E.id ? E.id.indexOf(got.id) : -1;
        if (n >= 0) E.dmgScale[n] *= TWIN_HIT;
        for (let k = 0; k < this._foes.length; k++) if (this._foes[k] < 0) { this._foes[k] = got.id; break; }
        return got.id;
    }

    _aim(o) { this.goal.x = o.x; this.goal.z = o.z; }
    /** The nearest thing not yet done is where to go. */
    _aimNearest() {
        const p = this.c.position;
        let b = null, bd = Infinity;
        for (let i = 0; i < this.tn; i++) { const o = this.things[i]; if (!o.on || o.st === 2) continue; const dx = o.x - p.x, dz = o.z - p.z, d = dx * dx + dz * dz; if (d < bd) { bd = d; b = o; } }
        if (b) this._aim(b);
        return b;
    }
    /** Metres from the rider to a thing, on the ground. */
    _to(o) { return len2(o.x - this.c.position.x, o.z - this.c.position.z); }
}

/* ------------------------------------------------------------------ the ops */

/** `n` things shot to pieces. */
function shot(H, o, kind, left) {
    const hp = H._hp(o);
    o.v = hp;
    if (hp > 0) return false;
    o.st = 2; H._drop(o); H.have++;
    H._object(kind, o.x, o.z, left);
    return true;
}
/** Everything rammed: true on the frame it breaks. */
function rammed(H, o, v, r) {
    const d = H._to(o);
    if (o.t > 0) return false;
    if (d > r || H.P.dead) return false;
    if (H.c.speed >= v) return true;
    if (H.c.surfActive || H.c.speed > 3) H.bad = true;
    return false;
}

export const OPS = {
    gate: {
        start(H, L) {
            const g = L.form ? L.form.gates[0] : null;
            const x = g ? g.x : L.x + Math.sin(L.yaw) * S.OUT, z = g ? g.z : L.z - Math.cos(L.yaw) * S.OUT;
            H._thing("gate", x, z, g ? g.y : undefined, g ? g.yaw : L.yaw);
        },
        step(H, L, p, dt) {
            const o = H.things[0], d = H._to(o), v = H._miss >= S.GATE_MERCY ? 4 : S.GATE_V;
            // aim beyond it, whichever side the rider came by, so that the way there is through it
            const nx = Math.sin(o.yaw), nz = -Math.cos(o.yaw);
            if (d > 12 || H._c === 0) H._c = (H.c.position.x - o.x) * nx + (H.c.position.z - o.z) * nz < 0 ? -1 : 1;
            const m = d < 14 ? -8 * H._c : 0;
            H.goal.x = o.x + nx * m; H.goal.z = o.z + nz * m;
            H.need = 0; H.bad = d < 18 && H._a < S.GATE_V;
            // the wall may have stopped the board already, so what counts is how fast it came
            H._a = Math.max(H.c.speed, H._a - dt * 14);
            if (d > 9) { H._b = 0; return; }
            if (d < S.GATE_R && H._a >= v) {
                o.st = 2;
                if (L.form) L.form.openGate(0);
                H._object("gate", o.x, o.z, 0); H._did();
                return;
            }
            if (d < S.GATE_R && H._b === 0) { H._b = 1; H._miss++; H._object("slow", o.x, o.z, 1); }
        },
    },
    chains: {
        start(H, L) {
            const A = L.form && L.form.pillars.length ? L.form.pillars : null;
            H.need = A ? A.length : 3;
            for (let i = 0; i < H.need; i++) {
                if (A) H._thing("chain", A[i].x, A[i].z, A[i].y); else { H._spot(L.yaw + 1 + i * 2.1, 17); H._thing("chain", H._sx, H._sz); }
                H._body(H.things[i], TOUGH.chain, 1.7, 5.5);
            }
        },
        step(H, L) {
            for (let i = 0; i < H.need; i++) { const o = H.things[i]; if (o.st !== 2 && shot(H, o, "chain", H.need - H.have) && L.form) L.form.breakPillar(i); }
            H._aimNearest();
            if (H.have >= H.need) H._did();
        },
    },
    bell: {
        start(H, L) {
            const b = L.form ? L.form.bell : null;
            if (b) H._thing("bell", b.x, b.z, b.y - 1.5); else { H._spot(L.yaw + Math.PI, 16); H._thing("bell", H._sx, H._sz); H.things[0].y += 3; }
            H._body(H.things[0], TOUGH.bell, 1.6, 3.2);
            H._a = S.BELL_S * 0.6;
        },
        step(H, L, p, dt) {
            const o = H.things[0];
            H.clock = H._a; H._aim(o);
            if (shot(H, o, "bell", 0)) { H._did(); return; }
            H._a -= dt; o.t = Math.max(0, o.t - dt);
            if (H._a > 0) return;
            H._a = S.BELL_S; o.t = 1.2;
            if (L.form) L.form.ringBell();
            H._object("ring", o.x, o.z, 1);
            if (H._count() < S.BELL_MOST) H._help(S.BELL_N, L.yaw + 0.5 + H._n);
            H._n++;
        },
    },
    rite: {
        start(H, L) {
            H.need = 4;
            for (let i = 0; i < 4; i++) {
                H._spot(L.yaw + 0.8 + i * Math.PI / 2, 9);
                H._thing("singer", H._sx, H._sz);
                H.things[i].id = -1; H.things[i].v = H._foe(UNITS[L.realm].c, H._sx, H._sz);
            }
        },
        step(H, L, p, dt) {
            let up = 0;
            for (let i = 0; i < 4; i++) {
                const o = H.things[i];
                if (o.st === 2) continue;
                if (!H._alive(o.v)) { o.st = 2; H.have++; H._object("singer", o.x, o.z, 4 - H.have); continue; }
                const s = H.ctx.registry.slot(o.v); o.x = H.ctx.registry.x[s]; o.z = H.ctx.registry.z[s]; up++;
            }
            if (!up) { H._did(); return; }
            H._aimNearest();
            H._a += dt / S.RITE_S * (0.4 + up * 0.15);
            H.bar = H._a; H.bad = H._a > 0.7;
            if (H._a < 1) return;
            // the verse is sung: something answers, and they start again
            H._a = S.RITE_BACK; H._object("verse", L.x, L.z, up);
            if (H._count() < 12) H._help(4, L.yaw + H._b++);
        },
    },
    cages: {
        start(H, L) { H.need = 5; for (let i = 0; i < 5; i++) { H._spot(L.yaw + 0.55 + i * 1.257, i % 2 ? 19 : 14); H._thing("cage", H._sx, H._sz, undefined, i * 1.3); } },
        step(H, L, p, dt) { breakAll(H, dt, "cage", S.RAM_V); },
    },
    nests: {
        start(H, L) { H.need = 5; for (let i = 0; i < 5; i++) { H._spot(L.yaw + 0.3 + i * 1.257, i % 2 ? 23 : 15); H._thing("nest", H._sx, H._sz, undefined, i); H.things[i].v = 3 + i * 2.6; } },
        step(H, L, p, dt) {
            for (let i = 0; i < H.need; i++) {
                const o = H.things[i];
                if (o.st === 2 || (o.v -= dt) > 0) continue;
                o.v = 12; if (H._count() < 9) { H._foe(UNITS[L.realm].f, o.x, o.z); H._foe(UNITS[L.realm].f, o.x + 1.5, o.z); }
            }
            breakAll(H, dt, "nest", 6);
        },
    },
    engines: {
        start(H, L) { H.need = 3; for (let i = 0; i < 3; i++) { H._spot(L.yaw + 0.9 + i * 2.1, 19); H._thing("engine", H._sx, H._sz, undefined, i * 2.1); H.things[i].v = 0; } H._n = -1; },
        step(H, L, p, dt) {
            // one crew at a time: the nearest engine's
            const o = H._n >= 0 && H.things[H._n].st !== 2 ? H.things[H._n] : null;
            if (!o) {
                const b = H._aimNearest();
                if (!b) { H._did(); return; }
                if (H._to(b) > 34) return;
                H._n = H.things.indexOf(b);
                const U = UNITS[L.realm], a = H.have;
                for (let i = 0; i < 4 + a; i++) H._foe(i === 0 ? U.r : i < 3 + a ? U.s : U.f, b.x + Math.sin(i * 1.4) * 6, b.z - Math.cos(i * 1.4) * 6);
                b.st = 0; H._c = 0;
                return;
            }
            H._aim(o); H._c += dt;
            if (o.st === 0 && (H._count() === 0 || H._c > 70)) { o.st = 1; H._object("crew", o.x, o.z, H.need - H.have); }
            if (o.st === 1 && rammed(H, o, S.RAM_V, S.RAM_R + 0.6)) { o.st = 2; H.have++; H._object("engine", o.x, o.z, H.need - H.have); if (H.have >= H.need) H._did(); }
        },
    },
    torches: {
        start(H, L) { bowls(H, L); },
        step(H, L, p, dt) {
            let lit = 0;
            for (let i = 0; i < 4; i++) {
                const o = H.things[i];
                if (o.v > 0 && (o.v -= dt / (p.need + H._fails * 6)) <= 0) { o.v = 0; o.st = 0; H._fails++; H._object("dark", o.x, o.z, 4); }
                if (H._to(o) < S.BOWL_R && !H.P.dead) { if (o.v <= 0) H._object("torch", o.x, o.z, 4 - lit); o.v = 1; o.st = 1; }
                if (o.v > 0) lit++;
            }
            H.have = lit; H.need = 4; coldest(H, true);
            if (lit === 4) { if (L.form) for (let i = 0; i < 4; i++) L.form.lightTorch(i); H._did(); }
        },
    },
    keep: {
        start(H, L) { bowls(H, L); for (let i = 0; i < 4; i++) { H.things[i].v = 0.55 + i * 0.15; H.things[i].st = 1; } },
        step(H, L, p, dt) {
            let lit = 0;
            for (let i = 0; i < 4; i++) {
                const o = H.things[i];
                if (o.v > 0) { o.v -= dt / S.KEEP_S; if (o.v <= 0) { o.v = 0; o.st = 0; H._object("dark", o.x, o.z, 4); } }
                if (H._to(o) < S.BOWL_R && !H.P.dead) { if (o.v < 0.7) H._object("torch", o.x, o.z, 0); o.v = 1; o.st = 1; }
                if (o.v > 0) lit++;
            }
            H.have = lit; H.need = 4; H.bad = lit < 4;
            H._a += dt * (lit === 4 ? 1 : lit * 0.15);
            H.bar = Math.min(1, H._a / p.need);
            coldest(H, false);
            if (H._a >= p.need) { if (L.form) for (let i = 0; i < 4; i++) L.form.lightTorch(i); H._did(); }
        },
    },
    ledges: {
        start(H, L) {
            const A = L.form && L.form.ledges.length ? L.form.ledges : null;
            H.need = A ? Math.min(4, A.length) : 3;
            for (let i = 0; i < H.need; i++) {
                if (A) H._thing("look", A[i].x, A[i].z, A[i].y); else { H._spot(L.yaw + 0.8 + i * 1.8, 25); H._thing("look", H._sx, H._sz); H.things[i].y += 3; }
                H._body(H.things[i], TOUGH.look, 1.5, 2.6);
            }
            H._a = 2.5;
        },
        step(H, L, p, dt) {
            for (let i = 0; i < H.need; i++) { const o = H.things[i]; if (o.st !== 2) shot(H, o, "look", H.need - H.have); }
            if (H.have >= H.need) { H._did(); return; }
            H._aimNearest();
            // one shot after another, where the rider is about to be: standing still is what gets hit
            const Z = H.ctx.hazards, c = H.c;
            H._a -= dt;
            if (H._a > 0 || !Z || H.P.dead || len2(c.position.x - L.x, c.position.z - L.z) > 48) return;
            H._a = S.LOOK_S / (H.need - H.have) + 0.9;
            const v = c.velocity, k = 0.55;
            const x = c.position.x + (v ? v.x : 0) * k, z = c.position.z + (v ? v.z : 0) * k;
            Z.addDisc(x, z, S.LOOK_R, 1.25, c.healthMax * 0.11, L.realm === "cold" ? 0 : L.realm === "sand" ? 1 : 2);
        },
    },
    embers: {
        start(H) { H._a = 0.8; H._n = 0; },
        step(H, L, p, dt) {
            H.need = p.need;
            let up = 0, b = null, bv = 2;
            for (let i = 0; i < H.tn; i++) {
                const o = H.things[i];
                if (!o.on) continue;
                if (o.st === 2) { if ((o.t -= dt) <= 0) o.on = false; continue; }
                o.v -= dt / S.EMBER_S;
                if (o.v <= 0) { o.on = false; H._object("cold", o.x, o.z, H.need - H.have); continue; }
                if (H._to(o) < S.EMBER_R && !H.P.dead) {
                    o.st = 2; o.t = 0.8; H.have++; H._object("ember", o.x, o.z, H.need - H.have);
                    if (H.have >= H.need) { H._did(); return; }
                    continue;
                }
                up++; if (o.v < bv) { bv = o.v; b = o; }
            }
            H.clock = b ? b.v * S.EMBER_S : -1;
            if (b) H._aim(b);
            H._a -= dt;
            if (H._a > 0 || up >= 2) return;
            H._a = S.EMBER_GAP;
            H._spot(H._n * 2.4 + rngNext(H._rng, 0) * 1.2, 16 + rngNext(H._rng, 0) * 18);
            let i = 0; while (i < S.THINGS && H.things[i].on) i++;
            if (i >= S.THINGS) return;
            const keep = H.tn; H.tn = i; H._thing("ember", H._sx, H._sz).v = 1; H.tn = Math.max(keep, i + 1);
            H._n++;
        },
    },
    twins: {
        start(H, L, p) {
            H.need = 2;
            for (let i = 0; i < 2; i++) { H._spot(L.yaw + (i ? -0.7 : 0.7), 11); H._thing("brother", H._sx, H._sz); H.things[i].id = -1; H.things[i].v = H._brother(p.unit, i, 1); }
        },
        step(H, L, p, dt) {
            const R = H.ctx.registry;
            let down = 0;
            for (let i = 0; i < 2; i++) {
                const o = H.things[i];
                if (o.st !== 2 && H._alive(o.v)) { const s = R.slot(o.v); o.x = R.x[s]; o.z = R.z[s]; continue; }
                if (o.st !== 2) { o.st = 2; o.t = p.need; H._object("brother", o.x, o.z, 1); }
                down++;
            }
            H.have = down; H._aimNearest();
            if (down === 2) { H._did(); return; }
            H.clock = -1;
            for (let i = 0; i < 2; i++) {
                const o = H.things[i];
                if (o.st !== 2) continue;
                o.t -= dt; H.clock = Math.max(0, o.t); H.bad = o.t < 5;
                if (o.t > 0) continue;
                H._sx = o.x; H._sz = o.z;
                const id = H._brother(p.unit, i, 0.35);
                if (id > 0) { o.v = id; o.st = 0; H._object("rises", o.x, o.z, 2); } else o.t = 0.5;
            }
        },
    },
    hold: {
        start(H) { H.bar = 0; },
        step(H, L, p, dt) {
            const d = len2(H.c.position.x - L.x, H.c.position.z - L.z), inside = d < S.HOLD_R && !H.P.dead;
            H._a = Math.max(0, H._a + (inside ? dt : -dt * 0.35));
            H.bar = Math.min(1, H._a / p.need); H.clock = Math.max(0, p.need - H._a); H.bad = !inside;
            if (H._a >= p.need) H._did();
        },
    },
};
for (const k of ["chase", "carry", "vents", "loop"]) OPS[k] = {
    start(H, L, p) {
        const J = H.ctx.journeys;
        H._acting = !!(J && J.siege && J.siege(k, L, p.act || {}, () => { if (H.live === L && H.phase === p) H._did(); }));
        if (!H._acting) H._did();
    },
    step(H) {
        const A = H.ctx.journeys.acts;
        if (!H._acting) { H._did(); return; }
        H.goal.x = A.goal.x; H.goal.z = A.goal.z; H.have = A.have; H.need = A.need > 1 ? A.need : 0; H.bar = A.kind === "chase" ? -1 : A.meter; H.bad = A.bad;
    },
};

function breakAll(H, dt, kind, v) {
    H.bad = false;
    for (let i = 0; i < H.need; i++) {
        const o = H.things[i];
        if (o.st === 2) continue;
        if (o.t > 0) { o.t -= dt; continue; }
        if (rammed(H, o, v, S.RAM_R)) { o.st = 2; H.have++; H._object(kind, o.x, o.z, H.need - H.have); }
        else if (H.bad && H._to(o) < S.RAM_R - 1) { o.t = 1.2; H._object("slow", o.x, o.z, 1); }
    }
    H._aimNearest();
    if (H.have >= H.need) H._did();
}
function bowls(H, L) {
    const A = L.form && L.form.torches.length >= 4 ? L.form.torches : null;
    for (let i = 0; i < 4; i++) if (A) H._thing("bowl", A[i].x, A[i].z, A[i].y); else { H._spot(L.yaw + 0.78 + i * Math.PI / 2, 20); H._thing("bowl", H._sx, H._sz); }
}
/** Point at the bowl that needs the rider: a dark one near by, else the lowest. */
function coldest(H, near) {
    let b = null, bs = Infinity;
    for (let i = 0; i < 4; i++) { const o = H.things[i], s = near ? (o.v > 0 ? 1e4 : 0) + H._to(o) : o.v * 100 + H._to(o) * 0.3; if (s < bs) { bs = s; b = o; } }
    H._aim(b);
    if (near) { let low = 2; for (let i = 0; i < 4; i++) if (H.things[i].v > 0 && H.things[i].v < low) low = H.things[i].v; H.clock = low < 2 ? low * H.phase.need : -1; H.bad = low < 0.3; }
}
