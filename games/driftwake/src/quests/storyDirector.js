/**
 * WHO SPEAKS WHEN (lane STORY). Words only: every line is STORY's, shown by
 * ui/dialogue.js on the stage.
 *
 *   The six Wardens   before (nearing the arena), at the turn of the fight,
 *                     and as they fall. Short, in their own colour, allowed in
 *                     a fight; they wait for the fight's own mechanics line.
 *   The Echo          on a deed done, on a long quiet ride, after a fall.
 *                     Asides: they never hold anything up, and each is said
 *                     once in a run.
 *
 * Emits 'boss:phase' {realm, kind, phase} when a live Warden's phase changes.
 * SAVE: section "story" {said: {id: 1}}. No RNG; dt 0 = nothing.
 */

import { bus as coreBus } from "./events.js";
import { STORY } from "./storyText.js";
import { Scenes } from "../cinema/scenes.js";

/** The Warden is heard from this far out, m. */
export const HAIL_M = 105;
/** A Warden's line that found no quiet in this long is lost, s. */
const BARK_WAIT_S = 7;
/** Quiet riding before the Echo muses, and the least time between musings. */
const RIDE_S = 13;
const RIDE_GAP_S = 80;
const FALL_GAP_S = 140;

const TINT = { cold: "#bfe6ff", sand: "#ffd08a", ash: "#ff9a6e" };

export class StoryDirector {
    /** @param {any} ctx bosses, character, stage, getRealm, progression, bus */
    constructor(ctx) {
        this.ctx = ctx;
        this.bus = ctx.bus || coreBus;
        /** @type {Record<string, number>} */
        this.said = {};
        /** Warden words already used at this arena (session). */
        this._hailed = "";
        this._phase = 1;
        this._live = false;
        /** The Warden line waiting for a gap: key "" = none. */
        this._b = { key: "", part: "", t: 0, wait: 0 };
        this._quiet = 0;
        this._sinceRide = 40;
        this._fallT = 0;
        this._sinceFall = FALL_GAP_S;
        this._poll = 0;
        this._sayEl = null;
        this.stats = { barks: 0, lost: 0, asides: 0 };
        ctx.storyDirector = this;
        /** Staged scenes and the figures in them (cinema/): ctx.scenes, ctx.cast. */
        this.scenes = new Scenes(ctx);
        const B = this.bus;
        this._offs = [
            B.on("boss:intro", (p) => {
                if (!p) return;
                this._phase = 1; this._live = true;
                const key = p.realm + "." + p.kind;
                if (this._hailed !== key && p.first) { this._hailed = key; this._bark(key, "before", 0.6); }
            }),
            B.on("boss:reset", () => { this._live = false; this._b.key = ""; this._phase = 1; }),
            B.on("boss:killed", (p) => {
                this._live = false; this._b.key = "";
                // A first fall is staged, and the scene has his last words.
                if (this.scenes.warden(p)) return;
                if (p && !p.recall) this._bark(p.realm + "." + p.kind, "fall", 0.4);
            }),
            B.on("bounty:killed", (p) => { if (p) this._aside("deed." + p.id, STORY.deeds.bounty[p.id]); }),
            B.on("trial:finished", (p) => {
                if (p && p.medal > 0) this._aside("deed." + p.id, STORY.deeds.trial[p.id]);
            }),
            B.on("cache:opened", (p) => {
                if (!p || p.kind === "lore") return;      // a shard speaks for itself
                const L = STORY.deeds.cache[p.realm] || [];
                for (let i = 0; i < L.length; i++) {
                    const id = "cache." + p.realm + "." + i;
                    if (!this.said[id]) { this._aside(id, L[i]); return; }
                }
            }),
            B.on("player:died", () => { if (this._sinceFall >= FALL_GAP_S) this._fallT = 5; }),
            B.on("realm:entered", () => { this._live = false; this._b.key = ""; this._hailed = ""; this._quiet = 0; }),
            B.on("run:loaded", () => { this._live = false; this._b.key = ""; this._hailed = ""; this._quiet = 0; this._fallT = 0; }),
        ];
        const P = ctx.progression;
        if (P && P.registerSaveSection) {
            this._offs.push(P.registerSaveSection("story", {
                serialize: () => ({ v: 1, said: Object.assign({}, this.said) }),
                deserialize: (v) => {
                    this.said = {};
                    const s = v && typeof v === "object" ? v.said : null;
                    if (s && typeof s === "object") for (const k in s) if (s[k]) this.said[k] = 1;
                },
            }));
        }
    }

    dispose() { for (const o of this._offs) if (o) o(); this._offs.length = 0; this.scenes.dispose(); }

    /** @param {number} dt */
    update(dt) {
        if (!(dt > 0)) return;
        const B = this.ctx.bosses;
        if (B && B.state === "live" && this._live && B.phase !== this._phase) {
            this._phase = B.phase;
            const realm = this.ctx.getRealm();
            this.bus.emit("boss:phase", { realm, kind: B.kind, phase: B.phase });
            if (B.phase === 2) this._bark(realm + "." + B.kind, "phase", 0.8);
        }
        if (this._b.key !== "") this._tryBark(dt);
        this._poll -= dt;
        if (this._poll <= 0) { this._poll = 0.25; this._look(); }

        this._sinceRide += dt;
        this._sinceFall += dt;
        const st = this.ctx.stage, c = this.ctx.character;
        if (this._fallT > 0) {
            this._fallT -= dt;
            if (this._fallT <= 0) this._after();
        }
        const free = st && st.open && st.holder === null && !st.combat && (!B || B.state !== "live");
        if (free && c && c.surfActive && c.speed > 7) this._quiet += dt;
        else if (this._quiet > 0) this._quiet = Math.max(0, this._quiet - dt * 2);
        if (this._quiet > RIDE_S && this._sinceRide > RIDE_GAP_S) this._ride();
    }

    /** Is a Warden within hail? */
    _look() {
        const B = this.ctx.bosses, c = this.ctx.character;
        if (!B || !c || B.state !== "pending" || !B.kind || B._recall > 0) return;
        const key = this.ctx.getRealm() + "." + B.kind;
        if (this._hailed === key) return;
        const dx = B.ax - c.position.x, dz = B.az - c.position.z;
        if (dx * dx + dz * dz > HAIL_M * HAIL_M) return;
        this._hailed = key;
        this._bark(key, "before", 0.5);
    }

    _bark(key, part, wait) {
        if (!STORY.wardens[key]) return;
        const b = this._b;
        b.key = key; b.part = part; b.wait = wait; b.t = 0;
    }

    _tryBark(dt) {
        const b = this._b;
        b.t += dt;
        if (b.t < b.wait) return;
        if (b.t > BARK_WAIT_S + b.wait && b.part !== "before") { b.key = ""; this.stats.lost++; return; }
        if (!this._sayEl) this._sayEl = document.querySelector("#dw-boss .bi-say");
        const st = this.ctx.stage;
        if (this._sayEl && this._sayEl.classList.contains("on")) return;
        if (st && !st.open) return;
        // Nearing the arena he waits for the Echo to finish; in the fight he does not.
        if (b.part === "before" && !this._live && st && st.holder !== null && st.holder.name === "dialogue") return;
        const w = STORY.wardens[b.key];
        this.stats.barks++;
        this.bus.emit("dialogue", { speaker: w.name, lines: [w[b.part]], id: w.id + "." + b.part,
            bark: true, tint: TINT[b.key.split(".")[0]] });
        b.key = "";
    }

    _aside(id, line) {
        if (!line || this.said[id]) return;
        this.said[id] = 1;
        this.stats.asides++;
        this.bus.emit("dialogue", { speaker: STORY.ui.speaker, lines: [line], id, aside: true });
    }

    _ride() {
        this._quiet = 0;
        const realm = this.ctx.getRealm(), L = STORY.rides[realm] || [];
        for (let i = 0; i < L.length; i++) {
            const id = "ride." + realm + "." + i;
            if (this.said[id]) continue;
            this._sinceRide = 0;
            this._aside(id, L[i]);
            return;
        }
        this._sinceRide = -1e6;      // nothing left to say on this shard's rides
    }

    _after() {
        this._sinceFall = 0;
        for (let i = 0; i < STORY.returns.length; i++) {
            const id = "return." + i;
            if (!this.said[id]) { this._aside(id, STORY.returns[i]); return; }
        }
    }
}
