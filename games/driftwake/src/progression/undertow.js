/**
 * THE UNDERTOW — the endgame. Opens once the Drift is mended.
 *
 * Five tiers, chosen at any shrine. Every creature comes up to the player's
 * level and then two levels deeper a tier (HP x1.21, damage x1.14 each), and a
 * fallen Warden can be called back from the first shrine of its realm:
 *   - a recall costs ENTRY_GLASS, handed back if the Warden cannot come;
 *   - a win pays 10% of the current level (or Driftmark), and keeps the best
 *     time for that Warden and tier; the first win at a tier pays glass;
 *   - three different Wardens at the deepest open tier open the next one;
 *   - reaching a tier for the first time brings the nine bounties back, and
 *     lets each Wake Trial pay glass once more for a gold run.
 *
 * READS `quests.endingSeen`, `bosses.recall(kind, extraLevels)`, and
 * 'boss:killed' {realm, kind, recall, seconds}. Without `recall` the menu says
 * so and takes nothing.
 *
 * SAVE section "undertow": {v, tier, open, reached, best, claimed, trials}.
 * Built by shop.js beside the Arts; `Modifiers.update` drives it.
 */

import { TIER } from "../combat/damageable.js";
import { registerSection } from "./modifiers.js";

export const UNDERTOW = Object.freeze({
    tiers: 5,
    levelsPerTier: 2,
    entryGlass: 40,
    /** Share of the current XP need a recalled Warden pays. */
    xpFrac: 0.10,
    /** First win over a Warden at a tier, and a gold trial at a tier. */
    firstWinGlass: 60,
    trialGlass: 30,
    /** Different Wardens that must fall at a tier to open the next. */
    toOpen: 3,
});
/** progression §6 per-level growth (combatData SCALING). */
const HP_LV = 1.10, DMG_LV = 1.07;
const MAX_LEVEL = 40;
export const WARDEN_KEYS = Object.freeze([
    "cold.mini", "cold.realm", "sand.mini", "sand.realm", "ash.mini", "ash.realm"]);

const clampTier = (v) => Math.max(0, Math.min(UNDERTOW.tiers, Math.floor(+v || 0)));

export class Undertow {
    /** @param {any} ctx */
    constructor(ctx) {
        this.ctx = ctx;
        this.bus = ctx.bus || null;
        this._reset();
        /** The recall in flight: Warden key and tier, or null / 0. */
        this.live = null;
        this.liveTier = 0;
        /** Registry ids already pulled deeper, by enemy slot. */
        this._seen = new Int32Array(64).fill(-1);
        ctx.undertow = this;
        if (ctx.mods) ctx.mods.undertow = this;
        this._offs = [];
        if (this.bus) {
            this._offs.push(this.bus.on("boss:killed", (p) => this._onBoss(p)));
            this._offs.push(this.bus.on("trial:finished", (p) => this._onTrial(p)));
            this._offs.push(this.bus.on("realm:entered", () => this._drop()));
        }
        this._offSave = registerSection(ctx.progression, "undertow", {
            serialize: () => ({ v: 1, tier: this.tier, open: this.open, reached: this.reached,
                best: Object.assign({}, this.best), claimed: Object.keys(this.claimed),
                trials: Object.keys(this.trials) }),
            deserialize: (v) => {
                this._reset();
                this._drop();
                if (!v || typeof v !== "object") return;
                this.open = Math.max(1, clampTier(v.open));
                this.tier = Math.min(this.open, clampTier(v.tier));
                this.reached = Math.min(this.open, clampTier(v.reached));
                if (v.best && typeof v.best === "object") {
                    for (const k in v.best) if (+v.best[k] > 0) this.best[k] = +v.best[k];
                }
                if (Array.isArray(v.claimed)) for (const id of v.claimed) if (typeof id === "string") this.claimed[id] = true;
                if (Array.isArray(v.trials)) for (const id of v.trials) if (typeof id === "string") this.trials[id] = true;
            },
        });
    }

    _reset() {
        /** Tier in force; 0 = calm water. */
        this.tier = 0;
        /** Deepest tier that may be chosen. */
        this.open = 1;
        /** Deepest tier ever chosen. */
        this.reached = 0;
        /** "<tier>:<realm>.<kind>" -> best seconds. @type {Record<string, number>} */
        this.best = {};
        /** Bounties claimed before a tier brought them back. */
        this.claimed = {};
        /** "<tier>:<trialId>" already paid. */
        this.trials = {};
    }

    _drop() {
        const was = this.live;
        this.live = null;
        this.liveTier = 0;
        // `progression.recallId` stays: the kill itself is read after this, on
        // the same frame, and registry ids are never used twice.
        if (was && this.bus) this.bus.emit("undertow:recall", { key: null, tier: 0 });
    }

    /** Has the story ended? */
    get unlocked() { return !!(this.ctx.quests && this.ctx.quests.endingSeen); }

    get canRecall() {
        const B = this.ctx.bosses;
        return !!(B && typeof B.recall === "function");
    }

    /** Wardens beaten at a tier. @param {number} tier */
    wins(tier) {
        let n = 0;
        for (const k of WARDEN_KEYS) if (this.best[tier + ":" + k] > 0) n++;
        return n;
    }

    /** @param {string} key @param {number} [tier] @returns {number} seconds, 0 = none */
    bestTime(key, tier) { return this.best[(tier || this.tier) + ":" + key] || 0; }

    /** Choose a tier (0 = calm). @param {number} t @returns {{ok:boolean, reason?:string}} */
    setTier(t) {
        t = clampTier(t);
        if (!this.unlocked) return { ok: false, reason: "mend the Drift first" };
        if (this.live) return { ok: false, reason: "a Warden is still out there" };
        if (t > this.open) return { ok: false, reason: "beat three Wardens a tier above" };
        this.tier = t;
        const first = t > this.reached;
        if (first) {
            this.reached = t;
            const B = this.ctx.bounties;
            if (B && B.killed) {
                for (const id in B.killed) if (B.killed[id]) this.claimed[id] = true;
                B.killed = {};
            }
        }
        this._save();
        if (this.bus) this.bus.emit("undertow:tier", { tier: t, first });
        return { ok: true };
    }

    /**
     * Call a fallen Warden back. @param {"mini"|"realm"} kind
     * @returns {{ok:boolean, reason?:string}}
     */
    recall(kind) {
        const ctx = this.ctx, shop = ctx.shop, B = ctx.bosses;
        if (!this.unlocked) return { ok: false, reason: "mend the Drift first" };
        if (this.tier < 1) return { ok: false, reason: "choose a tier first" };
        if (this.live) return { ok: false, reason: "a Warden is still out there" };
        if (!this.canRecall) return { ok: false, reason: "the Wardens do not answer" };
        if (!shop || !shop.spend(UNDERTOW.entryGlass, "undertow")) {
            return { ok: false, reason: "not enough Wake Glass" };
        }
        if (!B.recall(kind, this.tier * UNDERTOW.levelsPerTier)) {
            shop.grant(UNDERTOW.entryGlass, "undertow-refund");
            return { ok: false, reason: "no open ground here. Your glass is returned" };
        }
        this.live = (ctx.getRealm ? ctx.getRealm() : "cold") + "." + kind;
        this.liveTier = this.tier;
        if (this.bus) this.bus.emit("undertow:recall", { key: this.live, tier: this.tier });
        return { ok: true };
    }

    _onBoss(p) {
        if (!p || !p.recall) return;
        const key = p.realm + "." + p.kind, tier = this.liveTier || this.tier;
        const k = tier + ":" + key, was = this.best[k] || 0, t = +p.seconds || 0;
        this._claimXP();
        const newBest = t > 0 && (was === 0 || t < was);
        if (newBest) this.best[k] = Math.round(t * 100) / 100;
        else if (was === 0) this.best[k] = 9999;
        if (was === 0) this._pay(UNDERTOW.firstWinGlass);
        const opened = tier === this.open && this.open < UNDERTOW.tiers && this.wins(tier) >= UNDERTOW.toOpen;
        if (opened) this.open++;
        this._drop();
        this._save();
        if (this.bus) this.bus.emit("undertow:won", { key, tier, seconds: t, best: this.best[k], newBest, opened: opened ? this.open : 0 });
    }

    _claimXP() {
        const P = this.ctx.progression;
        if (P) P.addXP(Math.max(1, Math.round(P.xpNeed * UNDERTOW.xpFrac)), "undertow");
    }

    _onTrial(p) {
        if (!p || p.medal !== 3 || this.tier < 1 || !this.unlocked) return;
        const k = this.tier + ":" + p.id;
        if (this.trials[k]) return;
        this.trials[k] = true;
        this._pay(UNDERTOW.trialGlass);
    }

    _pay(n) {
        const shop = this.ctx.shop;
        if (shop) shop.grant(n, "undertow");
    }

    _save() {
        const P = this.ctx.progression;
        if (P && typeof P.save === "function") P.save();
    }

    /** Pull each newly risen creature deeper. Wardens carry their own levels.
     *  @param {number} dt */
    update(dt) {
        if (dt === 0) return;
        const B = this.ctx.bosses, P = this.ctx.progression;
        if (this.live !== null) {
            if (P) P.recallId = B.bossId;
            if (B.state === "idle" && B.bossId < 0) this._drop();
        }
        const E = this.ctx.enemies;
        if (!E || !E.alive || (this.tier < 1)) return;
        const r = this.ctx.registry, up = this.tier * UNDERTOW.levelsPerTier;
        for (let i = 0; i < E.alive.length && i < this._seen.length; i++) {
            const id = E.alive[i] ? E.id[i] : -1;
            if (id === this._seen[i]) continue;
            this._seen[i] = id;
            if (id < 0) continue;
            const s = r.slot(id);
            if (s < 0 || r.tier[s] === TIER.BOSS || r.hp[s] <= 0) continue;
            // The old shards' creatures stop at level 10 and 20: the deep
            // first brings them up to the player, then past.
            const to = Math.min(MAX_LEVEL, Math.max(E.level[i], P ? P.level : 1) + up);
            const d = to - E.level[i];
            const m = Math.pow(HP_LV, d);
            r.hp[s] *= m;
            r.hpMax[s] *= m;
            E.dmgScale[i] *= Math.pow(DMG_LV, d);
            E.level[i] = to;
            r.level[s] = E.level[i];
        }
    }

    dispose() {
        for (const off of this._offs) if (typeof off === "function") off();
        if (typeof this._offSave === "function") this._offSave();
    }
}
