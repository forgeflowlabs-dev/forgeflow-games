/**
 * ARTS — seven pick-one-of-two choices that change how a spell BEHAVES.
 *
 * One slot per spell plus Flow and the Capstone, reached at levels 9, 12, 15,
 * 18, 20, 25 and 30. Option A of every slot is the RIDE side (fight from the
 * board), option B the STAND side.
 *
 * WHERE EACH ONE BECOMES REAL
 *   carving, shard      spellSystem `_fireShards`, spellHits `_bolt`
 *   breaker, riptide    spellSystem `manaCost` + sweep.reachMul, `_waveApply`
 *   shatter, anchor     crystallize.arm/shatter, spellHits `_spikes`/`_shatter`
 *   throttle, still     here (`_flow`), modifiers `stillMul`
 *   updraft, cluster    here (`launch`/`_landing`), spellSystem `blooms`
 *   eye, maelstrom      vortex.pin, `vortexClock`, spellHits `_vortex`
 *   frozenWake, point   here (`_wake`), modifiers `brittleMul`
 *
 * OFFERS ARE DERIVED, NEVER STORED: a slot is owed when its level is reached
 * and nothing is picked. So a save from before Arts existed is owed every slot
 * it has passed, and they are offered ONE AT A TIME ('art:offer', the next
 * only after the last is taken). Esc defers; any lit shrine still has it.
 *
 * SAVE: section "arts" = {v: 1, picks: {bolt: 0|1, ...}}.
 * MODULE SHAPE: constructor(ctx) after `Modifiers` (shop.js builds it), and
 * `update(dt)` from Modifiers.update, right after the frame's spell hits.
 * Allocation: none in update().
 */

import { STORY } from "../quests/storyText.js";
import { combatData } from "../combat/combatData.js";
import { rand } from "../spells/bending.js";
import { registerSection } from "./modifiers.js";

/** Slot order = level order. */
export const ART_SLOTS = Object.freeze([
    { key: "bolt", level: 9, name: "lmb", fb: "Bolt" },
    { key: "wave", level: 12, name: "wave", fb: "Wave" },
    { key: "spikes", level: 15, name: "spikes", fb: "Spikes" },
    { key: "flow", level: 18, name: null, fb: "Flow" },
    { key: "bloom", level: 20, name: "bloom", fb: "Bloom" },
    { key: "vortex", level: 25, name: "vortex", fb: "Vortex" },
    { key: "capstone", level: 30, name: null, fb: "Mastery" },
].map(Object.freeze));

/** Slot -> [ride option, stand option]; the flag each one raises. */
const FLAGS = Object.freeze({
    bolt: ["carving", "shard"], wave: ["breaker", "riptide"],
    spikes: ["shatter", "anchor"], flow: ["throttle", "still"],
    bloom: ["updraft", "cluster"], vortex: ["eye", "maelstrom"],
    capstone: ["frozenWake", "point"],
});

/** Every number the fourteen options use. Damage is at the level-10 anchor. */
export const ART_FX = Object.freeze({
    carveMul: 1.3,
    shardEvery: 4, shardFrac: 0.4,
    breakerMana: 8, breakerReach: 2,
    riptidePull: 4, riptideChills: 2,
    shatterStand: 8, shatterDmg: 30, shatterR: 3, shatterTouch: 1.7, shatterMax: 4,
    anchorPoise: 1.5, anchorRefund: 4,
    throttleSpeed: 10, throttleRate: 0.5,
    stillSpeed: 1, stillAfter: 1, stillHold: 2, stillMul: 1.12,
    updraftVel: 11.5, updraftDmg: 45, updraftR: 4,
    clusterFrac: 0.45, clusterR: 1.0,
    eyeRadius: 0.75, eyeHold: 7, eyeStrike: 34, eyeEvery: 1,
    maelstromReach: 14,
    wakeDps: 14, wakeLife: 2, wakeR: 2, wakeMinSpeed: 7, wakeStep: 1.2,
    pointMul: 1.35 / 1.2,
});

const WAKE_N = 32;
const WAKE_TICK = 0.25;
const RIDE = 0.5;
const OPT_WAKE = Object.freeze({ tag: "wake" });
const OPT_LAND = Object.freeze({ tag: "bloom", poise: 20 });

/** @param {string} id @returns {{id:string,name:string,effect:string,flavor:string}} */
export function artInfo(id) {
    const s = STORY.arts ? STORY.arts[id] : null;
    return { id, name: s ? s.name : id, effect: s ? s.effect : "", flavor: s ? s.flavor : "" };
}

export class Arts {
    /** @param {any} ctx */
    constructor(ctx) {
        this.ctx = ctx;
        this.bus = ctx.bus || null;
        this.mods = ctx.mods || null;
        this.progression = ctx.progression || null;
        this.character = ctx.character || null;
        this.registry = ctx.registry || null;
        this.spells = ctx.spells || null;
        this.spellHits = ctx.spellHits ||
            (ctx.spells && ctx.spells.bolt && ctx.spells.bolt.assist) || null;

        /** Slot key -> 0 | 1. @type {Record<string, number>} */
        this.picks = {};
        for (const k in FLAGS) { this[FLAGS[k][0]] = false; this[FLAGS[k][1]] = false; }

        this._stillT = 0;
        this._stillUntil = -1;
        this._rising = false;
        this._wx = new Float32Array(WAKE_N);
        this._wz = new Float32Array(WAKE_N);
        this._wt = new Float32Array(WAKE_N).fill(-1e9);
        this._wn = 0;
        this._wakeOwed = 0;
        this._landCb = (slot, id) => this._landHit(slot, id);
        /** Probe counters, never read by the game. */
        this.counters = { launches: 0, landHits: 0, wakeTicks: 0, refunds: 0 };

        ctx.arts = this;
        if (this.mods) this.mods.arts = this;
        if (this.spells) this.spells.arts = this;
        if (this.spellHits) this.spellHits.arts = this;

        this._offs = [];
        if (this.bus) {
            this._offs.push(this.bus.on("player:levelup", (p) => {
                if (p && ART_SLOTS.some((s) => s.level === p.level)) this.offerNext();
            }));
            this._offs.push(this.bus.on("realm:entered", () => this._clearLive()));
        }
        this._offSave = registerSection(this.progression, "arts", {
            serialize: () => ({ v: 1, picks: Object.assign({}, this.picks) }),
            deserialize: (v, info) => {
                this.picks = {};
                const p = v && typeof v === "object" ? v.picks : null;
                if (p && typeof p === "object") {
                    for (const k in FLAGS) if (p[k] === 0 || p[k] === 1) this.picks[k] = p[k];
                }
                this._clearLive();
                this._apply();
                if (info && info.reason === "load") this.offerNext();
            },
        });
        this._apply();
    }

    // ------------------------------------------------------------- choices

    /** @param {string} key @returns {ReturnType<typeof artInfo>[]|null} */
    pair(key) {
        return FLAGS[key] ? [artInfo("art." + key + ".a"), artInfo("art." + key + ".b")] : null;
    }

    /** @param {string} key @returns {"chosen"|"pending"|"locked"} */
    stateOf(key) {
        if (this.picks[key] === 0 || this.picks[key] === 1) return "chosen";
        const s = ART_SLOTS.find((q) => q.key === key);
        const L = this.progression ? this.progression.level : 1;
        return s && L >= s.level ? "pending" : "locked";
    }

    /** Slots owed a pick, lowest level first. @returns {string[]} */
    pendingKeys() {
        return ART_SLOTS.filter((s) => this.stateOf(s.key) === "pending").map((s) => s.key);
    }

    /** The taken option of a slot, or null. @param {string} key */
    chosen(key) {
        const p = this.picks[key];
        return p === 0 || p === 1 ? this.pair(key)[p] : null;
    }

    /** What the live realm calls the thing this slot changes. @param {string} key */
    slotLabel(key) {
        const s = ART_SLOTS.find((q) => q.key === key);
        if (!s) return key;
        const R = this.spells && this.spells.ctx ? this.spells.ctx.realm : null;
        return (s.name && R && R.names && R.names[s.name]) || s.fb;
    }

    /** Announce the first owed slot; the rest wait their turn. */
    offerNext() {
        const k = this.pendingKeys()[0];
        if (k && this.bus) this.bus.emit("art:offer", { slot: k, pair: this.pair(k) });
    }

    /** Take the owed pick of a slot. @param {string} key @param {number} pick */
    choose(key, pick) {
        if ((pick !== 0 && pick !== 1) || this.stateOf(key) !== "pending") return false;
        this._set(key, pick, false);
        this.offerNext();
        return true;
    }

    /** Change a taken pick. Free, at a shrine only. */
    swap(key, pick, opt) {
        if ((pick !== 0 && pick !== 1) || this.stateOf(key) !== "chosen") {
            return { ok: false, reason: "not reached yet" };
        }
        if (!(opt && opt.atShrine)) return { ok: false, reason: "only at a shrine" };
        if (this.picks[key] !== pick) this._set(key, pick, true);
        return { ok: true };
    }

    _set(key, pick, swap) {
        this.picks[key] = pick;
        this._clearLive();
        this._apply();
        const P = this.progression;
        if (P && typeof P.save === "function") P.save();
        if (this.bus) this.bus.emit("art:chosen", { slot: key, art: this.pair(key)[pick], swap });
    }

    _apply() {
        this.rev = (this.rev | 0) + 1;      // the spell bar re-reads its tooltips on this
        for (const k in FLAGS) {
            this[FLAGS[k][0]] = this.picks[k] === 0;
            this[FLAGS[k][1]] = this.picks[k] === 1;
        }
        if (this.mods) {
            this.mods.brittleMul = this.point ? ART_FX.pointMul : 1;
            this.mods.stillMul = 1;
        }
        const cr = this.spells ? this.spells.crystallize : null;
        if (cr && !this.shatter) cr.armed = 0;
    }

    /** Trails, launches and still-time never cross a realm, a load or a swap. */
    _clearLive() {
        this._stillT = 0;
        this._stillUntil = -1;
        this._rising = false;
        this._wt.fill(-1e9);
        this._wakeOwed = 0;
        if (this.mods) this.mods.stillMul = 1;
    }

    // --------------------------------------------------------- spell reads

    /** On the board right now? */
    get riding() { return this.character !== null && this.character.surf > RIDE; }

    /** Fast enough for the ride options that ask for speed? */
    get carvingFast() { return this.riding && this.character.speed >= ART_FX.throttleSpeed; }

    /** Vortex radius factor. */
    get vortexScale() { return this.eye ? ART_FX.eyeRadius : 1; }

    /** Eye of the Storm: the hold runs slow while riding, so it lasts. */
    vortexClock(t) {
        const V = combatData.vortex;
        if (!this.eye || !this.riding || t < V.ramp || t >= V.ramp + V.hold) return 1;
        return V.hold / ART_FX.eyeHold;
    }

    /** Updraft: throw the rider into a surf jump. Called at the bloom's strike. */
    launch() {
        const c = this.character;
        if (!this.updraft || !this.riding || c.airborne) return;
        c.vertVel = ART_FX.updraftVel;
        c.airborne = true;
        c.airTime = 0;
        c._jumpCut = true;          // SPACE is not held: the rise must not be clipped
        this._rising = true;
        this.counters.launches++;
        this._puff(c.position.x, c.position.y, c.position.z, 2.4, 40);
    }

    // --------------------------------------------------------------- frame

    /** @param {number} dt @returns {void} */
    update(dt) {
        if (dt === 0 || this.character === null || this.registry === null) return;
        this._flow(dt);
        this._landing();
        this._refund();
        this._wake(dt);
    }

    _flow(dt) {
        const c = this.character;
        if (this.throttle && this.spells !== null && this.carvingFast) {
            const cd = this.spells._cdUntil, now = this.spells._time;
            const cut = dt * ART_FX.throttleRate;
            for (let k = 1; k < 8; k++) if (cd[k] > now) cd[k] -= cut;
        }
        if (!this.still || this.mods === null) return;
        const now = this.registry.time;
        this._stillT = c.speed < ART_FX.stillSpeed && !c.airborne ? this._stillT + dt : 0;
        if (this._stillT >= ART_FX.stillAfter) this._stillUntil = now + ART_FX.stillHold;
        this.mods.stillMul = now < this._stillUntil ? ART_FX.stillMul : 1;
    }

    _landing() {
        const c = this.character;
        if (!this._rising || c.airborne) return;
        this._rising = false;
        const p = c.position;
        this._puff(p.x, p.y, p.z, ART_FX.updraftR, 90);
        const f = this.spells ? this.spells.ctx.deform : null;
        if (f) f.brush(p.x, p.z, 1.3, 0.34, 0.30, 0.6, 0.3 * this.spells.ctx.realm.ice, 0, 1.1, 1);
        this.registry.forEachInSphere(p.x, p.y, p.z, ART_FX.updraftR, this._landCb);
    }

    _landHit(slot, id) {
        if (this.registry.hp[slot] <= 0 || this.spellHits === null) return;
        this.counters.landHits++;
        this.registry.damage(id, ART_FX.updraftDmg * this.spellHits.damageMult *
            this.spellHits._rm(slot, 0), OPT_LAND);
    }

    /** Anchor: a broken stance hands back spike cooldown, once per frame. */
    _refund() {
        if (!this.anchor || this.spells === null) return;
        const r = this.registry;
        for (let e = 0; e < r.eventCount; e++) {
            if (r.evType[e] !== 2) continue;
            this.spells._cdUntil[4] -= ART_FX.anchorRefund;
            this.counters.refunds++;
            return;
        }
    }

    /** Frozen Wake: the line just ridden bites whatever stands in it. */
    _wake(dt) {
        if (!this.frozenWake) return;
        const c = this.character, r = this.registry, now = r.time;
        if (this.riding && !c.airborne && c.speed >= ART_FX.wakeMinSpeed) {
            const l = (this._wn + WAKE_N - 1) % WAKE_N;
            const dx = c.position.x - this._wx[l], dz = c.position.z - this._wz[l];
            if (now - this._wt[l] > ART_FX.wakeLife ||
                dx * dx + dz * dz >= ART_FX.wakeStep * ART_FX.wakeStep) {
                const i = this._wn;
                this._wx[i] = c.position.x; this._wz[i] = c.position.z; this._wt[i] = now;
                this._wn = (i + 1) % WAKE_N;
                this._frost(c.position.x, c.position.y, c.position.z);
            }
        }
        this._wakeOwed += dt;
        if (this._wakeOwed < WAKE_TICK || this.spellHits === null) return;
        const k = Math.min(this._wakeOwed, 2 * WAKE_TICK);
        this._wakeOwed = 0;
        for (let i = 0; i < r.count; i++) {
            if (r.hp[i] <= 0) continue;
            const rr = ART_FX.wakeR + r.radius[i];
            for (let j = 0; j < WAKE_N; j++) {
                if (now - this._wt[j] > ART_FX.wakeLife) continue;
                const dx = r.x[i] - this._wx[j], dz = r.z[i] - this._wz[j];
                if (dx * dx + dz * dz > rr * rr) continue;
                r.damage(r.idOf[i], ART_FX.wakeDps * k * this.spellHits.damageMult *
                    this.spellHits._rm(i, 0), OPT_WAKE);
                this.counters.wakeTicks++;
                break;
            }
        }
    }

    // ------------------------------------------------------------------ fx

    _puff(x, y, z, r, n) {
        const sp = this.spells;
        if (sp === null) return;
        const ctx = sp.ctx;
        if (ctx.fx) ctx.fx.burst.spawn(x, y + 0.3, z, r, 0.6, 0.5, ctx.realm);
        if (!ctx.spray) return;
        const S = ctx.realm.spray;
        const count = (n * ctx.sprayScale) | 0;
        for (let k = 0; k < count; k++) {
            const a = rand() * Math.PI * 2, out = r * (1 + rand());
            ctx.spray.emit(x + Math.cos(a) * 0.6, y + 0.1, z + Math.sin(a) * 0.6,
                Math.cos(a) * out, 2 + rand() * 4, Math.sin(a) * out,
                (0.05 + rand() * 0.08) * S.sizeMul, (0.6 + rand() * 0.7) * S.lifeMul,
                rand() < S.clodBias ? 1 : 0, 1.5 * S.dustDragMul);
        }
    }

    _frost(x, y, z) {
        const ctx = this.spells ? this.spells.ctx : null;
        if (ctx === null) return;
        if (ctx.deform) ctx.deform.brush(x, z, 0.9, 0.02, 0.06, 0.5, 0.9 * ctx.realm.ice,
            this.character.facing, 1.6, 0.8);
        if (!ctx.spray) return;
        const S = ctx.realm.spray;
        for (let k = 0; k < 6; k++) {
            ctx.spray.emit(x + (rand() - 0.5) * 2, y + 0.08, z + (rand() - 0.5) * 2,
                (rand() - 0.5) * 0.6, 0.6 + rand() * 1.6, (rand() - 0.5) * 0.6,
                (0.03 + rand() * 0.04) * S.sizeMul, ART_FX.wakeLife * (0.5 + 0.5 * rand()),
                0, 3 * S.dustDragMul);
        }
    }

    dispose() {
        for (let i = 0; i < this._offs.length; i++) this._offs[i]();
        if (this._offSave) this._offSave();
        if (this.mods && this.mods.arts === this) {
            this.mods.arts = null; this.mods.stillMul = this.mods.brittleMul = 1;
        }
        if (this.spells && this.spells.arts === this) this.spells.arts = null;
        if (this.spellHits && this.spellHits.arts === this) this.spellHits.arts = null;
    }
}
