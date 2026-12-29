/**
 * The shrine NETWORK — seven crystal monuments across the playable field
 * (owner 2026-08-14: "respawn points spread across the world — within a
 * range, spaced evenly, not TOO many"; the monument matches the realm).
 *
 * LAYOUT, DETERMINISTIC BY CONSTRUCTION (no RNG anywhere):
 *   shrine 0  the spawn monument, at the authored (x, z) the constructor is
 *             handed (5.0, 5.5 in main.js) — the game still starts on one,
 *             and `progression.lastShrineId = "cold_spawn"` still names it.
 *   1..6      a hexagon of ring shrines at RING_RADIUS (350 m) around the
 *             spawn, each NUDGED to the flattest spot within ±NUDGE_SPAN m
 *             by a build-time `terrain.heightAt` grade scan (min |∇h|, ties
 *             broken by scan order — a pure function of the heightfield).
 *             Hexagon side = radius, so adjacent ring shrines sit 350 m
 *             apart before the nudge and ≥ 270 m after it; the build
 *             asserts the >250 m spacing loudly rather than shipping a
 *             cluster.
 *
 * THE LOOK [M10 PLACE]: each land has its own anchor stone (world/placeForms.js
 * SHRINE): ice in pale metal, a sandstone stele with brass lamps, basalt round a
 * fire. All seven are one FormMesh, sculpted when a land has settled
 * (`_reground`). A stone somebody holds is dark; `setFree` wakes it. They are
 * solid (ctx.solids). `attach(ctx)` once the landmark look exists.
 *
 * STAND POINTS (owner 2026-08-19). Each entry in `positions` carries an
 * anchor (x, z) AND a stand point (sx, sz, sy): the flattest point on a
 * STAND_R ring around the anchor, by the same `gradeAt` scan the ring layout
 * uses. `progression._respawn()` drops the player on the STAND POINT, because
 * the anchor is the monolith's own axis — `_buildFormation` puts a 0.34 m
 * radius, 3.6 m prism exactly there, so respawning on the anchor materialised
 * the player inside the ice. The anchors are FROZEN for the run (they are the
 * respawn identity and must not move mid-run); the stand points are re-chosen
 * per realm inside `_reground()` and re-published to progression from there,
 * so a landform swap cannot leave a respawn on a wall.
 *
 * Steady-frame allocation: none. A settled, un-swapped network uploads
 * nothing and writes no uniforms.
 */

import { HOLDS } from "../quests/strongholdData.js";
import { FormMesh, FormSculpt } from "./formMesh.js";
import { SHRINE } from "./placeForms.js";

/** Shrines in the network: the spawn + a hexagon of six. */
export const SHRINE_COUNT = 7;

/** Ring radius, m — the hexagon the six respawn shrines stand on. */
const RING_RADIUS = 350;

/** Flat-spot nudge: scan ±span at step, pick the min-grade point. */
const NUDGE_SPAN = 40;
const NUDGE_STEP = 8;

/**
 * STAND POINT ring radius, m (owner 2026-08-19). The respawn may NOT be the
 * anchor: the stone stands at exactly (x, z). 4.5 m clears it in every land
 * (the widest, the sandstone steps with their lamps, ends at 1.95 m).
 */
const STAND_R = 4.5;

/** Samples around the stand ring, 15° apart. The flattest wins; ties break to
 *  the first scanned (angle 0, +x) — deterministic, no RNG, same rule the
 *  layout nudge uses. */
const STAND_SAMPLES = 24;

/** Grade sample half-width, m (central differences). */
const GRADE_E = 2;

/** The build-time spacing floor the layout must clear, m. */
const MIN_SPACING = 250;

/** Boot growth: monument-slow against the spell ice's snap. */
const GROW_S = 1.6;

/** The ending pulse brightens the stones by up to (1 + this). */
export const PULSE_MAX = 1.5;

/** Frames to wait after a realm swap before re-grounding (the realm
 *  heightfield re-bake happens inside the next terrain.update()). */
const REGROUND_FRAMES = 3;

/** Shrine ids, index-aligned. 0 must stay "cold_spawn" — it is
 *  progression.js's never-null default. */
export const SHRINE_IDS = [
    "cold_spawn", "shrine_e", "shrine_ne", "shrine_nw",
    "shrine_w", "shrine_sw", "shrine_se",
];

/** Terrain grade |∇h| at a point — the quantity the flat-spot scan and the
 *  worldnet probe both use, central differences over 2·GRADE_E m.
 *  @param {{heightAt:(x:number,z:number)=>number}} terrain
 *  @param {number} x @param {number} z @returns {number} */
export function gradeAt(terrain, x, z) {
    const gx = (terrain.heightAt(x + GRADE_E, z) - terrain.heightAt(x - GRADE_E, z))
        / (2 * GRADE_E);
    const gz = (terrain.heightAt(x, z + GRADE_E) - terrain.heightAt(x, z - GRADE_E))
        / (2 * GRADE_E);
    return Math.hypot(gx, gz);
}

/** How far to the side of the First Stone a journey begins, rad. The stone is
 *  solid: a rider who faced it square rode into it with his first key press. */
const START_ASIDE = 0.64;

/**
 * The way a rider looks at (0, 0) when a land begins: the First Stone in the
 * frame, the open way beside it, on the side of the land's first stronghold.
 * @param {{id:string,x:number,z:number}[]} positions @param {string} realm
 */
export function startYaw(positions, realm) {
    const s = positions[0], h = HOLDS[realm], g = h && positions.find((p) => p.id === h.order[0]);
    const at = Math.atan2(s.x, -s.z);
    if (!g) return at + START_ASIDE;
    const d = Math.atan2(g.x, -g.z) - at;
    return at + (Math.sin(d) < 0 ? -START_ASIDE : START_ASIDE);
}

export class SpawnShrine {
    /**
     * Construct AFTER the spell system (the crystal material must exist) and
     * before the warm-up block, so the shared pipelines bind with everyone
     * else's behind the boot screen. Signature unchanged from the single
     * spawn shrine — main.js's construction line did not move.
     *
     * @param {import("../terrain/terrain.js").Terrain} terrain ground heights
     * @param {import("../spells/crystals.js").CrystalField} crystals the spell
     *   ice — supplies scene, shadow system and the live shading uniforms
     * @param {number} x world x of the SPAWN monolith (network center)
     * @param {number} z world z of the SPAWN monolith
     */
    constructor(terrain, crystals, x, z) {
        this.terrain = terrain;

        /** The exclusion anchor `encounters._shrineNear` reads (the spawn). */
        this.x = x;
        this.z = z;
        this.y = terrain.heightAt(x, z);

        /** Progression, once `register()` has been called — held so the
         *  post-swap re-ground can re-publish the stand points. */
        this._progression = null;

        /**
         * The network, world positions — read-only for consumers: progression
         * (respawn targets), the minimap (blips via SNOWFLOW.shrine.positions)
         * and the worldnet probe. y refreshes on re-ground.
         *
         * `x, z` is the ANCHOR: the monolith's axis, frozen for the run.
         * `sx, sz, sy` is the STAND POINT — where a respawn puts the player,
         * STAND_R out on the flattest bearing, re-chosen per realm inside
         * `_reground()`. `sgrade` is that point's |∇h|, for probes.
         * @type {{id:string, x:number, z:number, y:number,
         *         sx:number, sz:number, sy:number, sgrade:number}[]}
         */
        this.positions = this._layout(terrain, x, z);

        /** Re-ground countdown after a realm swap; 0 = idle. */
        this._regroundIn = 0;
        this.realm = "cold";
        /** The seven stones, once `attach` has been called. */
        this.form = null; this.mesh = null;
        this._sculpt = new FormSculpt();
        /** Awake 0..1 per stone, and where it is going. */
        this._lit = new Float32Array(SHRINE_COUNT); this._want = new Float32Array(SHRINE_COUNT).fill(1);
        this._rise = 0; this._pulse = 0; this._moving = true;
    }

    /** @param {Record<string, any>} ctx crystals, landmarks (built), solids @param {any} [depth] the prepass */
    attach(ctx, depth) {
        this.form = new FormMesh(Object.assign({ terrain: this.terrain }, ctx), { name: "shrineNetwork" });
        this.mesh = this.form.mesh;
        if (depth) this.form.registerPrepass(depth);
        this._stand();
        return this;
    }

    /** Is stone i free? A held one sleeps. @param {number} i @param {boolean} on @param {boolean} [now] no fade */
    setFree(i, on, now) {
        if (!(i >= 0 && i < SHRINE_COUNT)) return;
        this._want[i] = on ? 1 : 0;
        if (now) this._lit[i] = this._want[i];
        this._moving = true;
    }

    /** Sculpt the land's seven stones on the live ground. */
    _stand() {
        const F = this.form;
        if (!F) return;
        F.reset();
        for (let i = 0; i < SHRINE_COUNT; i++) {
            const s = this.positions[i], S0 = this._sculpt;
            S0.reset(); S0.seed = 40 + i;
            SHRINE[this.realm](S0);
            F.stand(S0, s.x, s.z, i * 1.1, { row: i * 2, tag: "shrine" });
        }
        F.upload(); F.mesh.visible = true;
        this._moving = true;
        this._pose();
    }

    _pose() {
        const F = this.form, up = this._rise * this._rise * (3 - 2 * this._rise);
        for (let i = 0; i < SHRINE_COUNT; i++) {
            const k = this._lit[i], g = (0.10 + 0.90 * k) * (1 + this._pulse);
            F.pose(1 + i * 2, 0, 1, 0, -6 * (1 - up), g);
            F.pose(2 + i * 2, 0, 1, 0, -6 * (1 - up) - 0.85 * (1 - k), g);
        }
    }

    /**
     * Deterministic network layout: authored spawn + flat-nudged hexagon.
     * Pure function of the heightfield — rebuilds identical.
     * @param {import("../terrain/terrain.js").Terrain} terrain
     * @param {number} cx @param {number} cz spawn
     * @returns {{id:string, x:number, z:number, y:number}[]}
     */
    _layout(terrain, cx, cz) {
        const out = [{ id: SHRINE_IDS[0], x: cx, z: cz, y: terrain.heightAt(cx, cz) }];
        for (let k = 0; k < 6; k++) {
            const a = k * (Math.PI / 3);
            const nx = cx + Math.cos(a) * RING_RADIUS;
            const nz = cz + Math.sin(a) * RING_RADIUS;
            // Flat-spot nudge: min grade over the scan grid, ties to the
            // first-scanned cell — deterministic, no RNG.
            let bx = nx, bz = nz, bg = Infinity;
            for (let dz = -NUDGE_SPAN; dz <= NUDGE_SPAN; dz += NUDGE_STEP) {
                for (let dx = -NUDGE_SPAN; dx <= NUDGE_SPAN; dx += NUDGE_STEP) {
                    const g = gradeAt(terrain, nx + dx, nz + dz);
                    if (g < bg) { bg = g; bx = nx + dx; bz = nz + dz; }
                }
            }
            out.push({
                id: SHRINE_IDS[k + 1], x: bx, z: bz,
                y: terrain.heightAt(bx, bz),
            });
        }
        // Every anchor gets its stand point. Done here AND in `_reground` —
        // the anchors are frozen for the run (they are respawn targets), the
        // stand points follow the landform.
        for (let i = 0; i < out.length; i++) this._setStand(terrain, out[i]);
        // The spacing floor is structural (radius 350, nudge ±40) — assert it
        // rather than trust it, so a future radius edit fails the boot.
        for (let i = 0; i < out.length; i++) {
            for (let j = i + 1; j < out.length; j++) {
                const d = Math.hypot(out[i].x - out[j].x, out[i].z - out[j].z);
                if (d < MIN_SPACING) {
                    throw new Error("shrine.js: shrines " + out[i].id + "/" +
                        out[j].id + " only " + d.toFixed(0) + " m apart");
                }
            }
        }
        return out;
    }

    /**
     * Choose (or re-choose) one shrine's STAND POINT and write it onto the
     * entry as `sx / sz / sy / sgrade`.
     *
     * The stand point is where a respawn actually puts the player — the
     * flattest point on a STAND_R ring around the anchor, picked with the
     * same `gradeAt` scan the ring layout uses. It is deliberately NOT the
     * anchor and deliberately NOT persisted: the anchor is the respawn
     * IDENTITY (frozen for the run, saved by id), the stand point is a
     * per-realm rendering of "where the ground is walkable next to it", so it
     * is recomputed from the live heightfield inside `_reground()` and
     * re-published to progression from there.
     *
     * @param {{heightAt:(x:number,z:number)=>number}} terrain
     * @param {{x:number, z:number}} e a `positions` entry, mutated in place
     * @returns {void}
     */
    _setStand(terrain, e) {
        let bx = e.x + STAND_R, bz = e.z, bg = Infinity;
        for (let k = 0; k < STAND_SAMPLES; k++) {
            const a = k * (Math.PI * 2 / STAND_SAMPLES);
            const px = e.x + Math.cos(a) * STAND_R;
            const pz = e.z + Math.sin(a) * STAND_R;
            const g = gradeAt(terrain, px, pz);
            if (g < bg) { bg = g; bx = px; bz = pz; }
        }
        e.sx = bx;
        e.sz = bz;
        e.sy = terrain.heightAt(bx, bz);
        e.sgrade = bg;
    }

    /**
     * Hand the network to progression: registers all seven as respawn
     * targets WITHOUT touching `lastShrineId` (that stays the spawn until a
     * touch activates another). main.js calls this once, after Progression
     * is constructed.
     * @param {import("../progression/progression.js").Progression} progression
     * @returns {void}
     */
    register(progression) {
        // Held so `_reground()` can re-publish the STAND POINTS after a realm
        // swap. Anchors never move, so the ids and (x, z) it hands over are
        // written once; the stand points are the half that follows the
        // landform, and progression reads them on the next death. No main.js
        // hook is needed for that — main.js already calls this once (line
        // ~733) and already drives `setRealm` + `update`, which is the whole
        // chain the refresh rides on.
        this._progression = progression;
        this._publish();
    }

    /** Push the network — anchors AND stand points — into progression.
     *  Idempotent; called on `register()` and after every re-ground.
     *  @returns {void} */
    _publish() {
        const P = this._progression;
        if (!P || !P.registerShrine) return;
        for (let i = 0; i < this.positions.length; i++) {
            const p = this.positions[i];
            P.registerShrine(p.id, p.x, p.z, p.sx, p.sz);
        }
    }

    /**
     * Re-tint for a realm (enterRealm hook) and schedule the re-ground.
     * Tint rows: REALM_PALETTE[token].arcInk (hue, luma-normalised) scaled
     * by the light row's mult. Cold keeps amount 0 — the shipped frost look.
     * @param {"cold"|"sand"|"ash"} token
     * @returns {void}
     */
    setRealm(token) {
        this.realm = SHRINE[token] ? token : "cold";
        if (this.mesh) this.mesh.visible = false;
        this._regroundIn = REGROUND_FRAMES;
    }

    /**
     * [F1] Pulse every shrine of the network at once (QUEST §9.2, "all
     * shrines pulsing" under the ending flyover). One uniform write — the
     * whole network is one draw — so it is free to call every frame;
     * allocation-free. 0 restores the shipped look exactly.
     * @param {number} v pulse drive, clamped to [0, PULSE_MAX]
     * @returns {void}
     */
    setPulse(v) {
        this._pulse = v > 0 ? (v < PULSE_MAX ? v : PULSE_MAX) : 0;
        this._moving = true;
    }

    /** The current pulse drive (probes). @returns {number} */
    get pulse() { return this._pulse; }

    /** Re-sample every prism base against the CURRENT heightfield and upload
     *  once — the post-swap re-seat. Event-scoped. @returns {void} */
    _reground() {
        const terrain = this.terrain;
        for (let i = 0; i < this.positions.length; i++) {
            const s = this.positions[i];
            s.y = terrain.heightAt(s.x, s.z);
            // The ANCHOR stays put across realms — it is the respawn identity
            // and must not move mid-run — but the STAND POINT is re-chosen
            // against this realm's landform, so a dune or a basin that moved
            // under the monument cannot leave the respawn on a wall.
            this._setStand(terrain, s);
        }
        this.y = this.positions[0].y;
        this._publish();
        this._stand();
    }

    /**
     * Boot growth + the post-swap re-ground countdown. A settled, un-swapped
     * network is a strict no-op (no uploads, no uniform writes).
     * @param {number} dt seconds
     * @returns {void}
     */
    update(dt) {
        // Counted in FRAMES, not seconds: the re-bake this waits out runs
        // inside terrain.update() whether or not time is frozen.
        if (this._regroundIn > 0 && --this._regroundIn === 0) this._reground();

        if (!this._moving || !(dt > 0) || !this.form) return;
        let busy = this._pulse > 0;
        if (this._rise < 1) { this._rise = Math.min(1, this._rise + dt / GROW_S); busy = busy || this._rise < 1; }
        for (let i = 0; i < SHRINE_COUNT; i++) {
            const d = this._want[i] - this._lit[i];
            if (d !== 0) { this._lit[i] = Math.abs(d) < 0.004 ? this._want[i] : this._lit[i] + d * Math.min(1, dt * 1.4); busy = true; }
        }
        this._pose();
        this._moving = busy;
    }

    /** Triangles drawn, for the overlay's accounting. */
    get triangles() { return this.form ? this.form.count / 3 : 0; }

    dispose() { if (this.form) this.form.dispose(); }
}
