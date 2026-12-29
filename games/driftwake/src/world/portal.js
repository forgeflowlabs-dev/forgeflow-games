/**
 * The REALM PORTAL — the gate that rises where a realm boss died (owner
 * 2026-08-16: "once the realm boss dies, a portal opens for the next realm").
 *
 * THE LOOK [M10 PLACE]: the gate is built of the land it STANDS in
 * (world/placeForms.js PORTAL: tusks of ice, sandstone pylons with brass lamps,
 * a forged ring between basalt posts), and the sheet in it shows the colours of
 * the land it LEADS to. Its posts are solid. `attach(ctx)` once the landmark look
 * exists; before that the gate is logic only (the node suites).
 *
 * WALKING IN: `update(dt, px, pz)` tests the player against ENTER_M (2.5 m,
 * owner) and fires `onEnter(token)` ONCE, latched — the realm change it
 * triggers is async, and a portal that fired twice would race the roster.
 *
 * AND IT MUST BE WALKED INTO. A gate ARMS only once the player has been seen
 * OUTSIDE ENTER_M; a gate that rises with the player already inside the ring
 * waits for them to step out before it will take them anywhere. Two ways that
 * happens, both real: the boss dies under the player's feet and the gate goes
 * up around them, and — since the arena director learned to re-raise a cleared
 * realm's gate on re-entry (`combat/bossEncounters.js` `_restoreGate`) — a
 * player arriving back in a cleared realm near its old arena. Without the arm
 * latch the first is an instant teleport nobody asked for and the second is a
 * bounce straight back out of the realm they just entered.
 *
 * A third way: a run closed soon after a crossing loads INSIDE the ring, with
 * the tracker saying "Portal 0 m". Walking about in there (WALK_M) is asking
 * for it as clearly as walking in, and arms the gate too.
 *
 * Steady-frame allocation: none. A closed gate is a strict no-op.
 */

import * as THREE from "three";

import { S } from "../core/settings.js";
import { shader } from "../core/glsl.js";
import { emissionGain } from "../shaders/worldact.glsl.js";
import { veilVertex, veilFragment } from "../shaders/forms.glsl.js";
import { FormMesh, FormSculpt } from "./formMesh.js";
import { PORTAL, GATE } from "./placeForms.js";
// [LANE Q] the meaning layer's bus: 'portal:entered' {from, to} on the walk-in.
import { bus } from "../quests/events.js";

/** Rise time when the gate opens, seconds. */
const GROW_S = 1.6;

/** The sheet: what the next land looks like through it (display units: low, high). */
const VEIL = {
    cold: [[0.06, 0.24, 0.48], [0.62, 0.95, 1.15]],
    sand: [[0.46, 0.20, 0.05], [1.20, 0.86, 0.42]],
    ash: [[0.32, 0.035, 0.008], [1.35, 0.46, 0.10]],
};

/** The sheet breathes once in this many seconds. */
const PULSE_S = 2.6;

/** Walking within this enters the realm (owner 2026-08-16). */
const ENTER_M = 2.5;
/** Metres walked inside an unarmed gate that arm it. */
const WALK_M = 4;

export class RealmPortal {
    /**
     * Construct alongside the shrine (after the spell system, before the
     * warm-up block) so the gate's pipeline compiles behind the loading
     * screen with everyone else's. The mesh starts hidden.
     *
     * @param {import("../terrain/terrain.js").Terrain} terrain ground heights
     * @param {import("../spells/crystals.js").CrystalField} crystals the spell
     *   ice — supplies scene, shadow system and the live shading uniforms
     */
    constructor(terrain, crystals) {
        this.terrain = terrain;

        /** Gate centre and the realm it leads to. */
        this.x = 0;
        this.z = 0;
        this.y = 0;
        /** @type {string|null} */
        this.token = null;
        /** [LANE Q] The realm the gate STANDS in (open()'s 4th arg) — the
         *  `from` of 'portal:entered'. @type {string|null} */
        this.from = null;
        /** @type {((token:string)=>void)|null} fired once, on entry. */
        this.onEnter = null;

        this._open = false;
        this._entered = false;
        /** Armed = the player has been seen outside ENTER_M since the gate
         *  rose. An unarmed gate never fires — see the header. */
        this._armed = false;
        /** Metres walked inside while unarmed, and where from. */
        this._walked = 0; this._lx = NaN; this._lz = NaN;
        /** Growth 0..1 while the gate rises. */
        this._g = 0;
        this._pulseT = 0;

        this.yaw = 0;
        this.form = null; this.veil = null; this.mesh = null;
    }

    /** @param {Record<string, any>} ctx crystals, landmarks, solids, character @param {any} [depth] the prepass */
    attach(ctx, depth) {
        this.ctx = ctx;
        this._sculpt = new FormSculpt();
        this.form = new FormMesh(Object.assign({ terrain: this.terrain }, ctx), { name: "realmPortal" });
        this.mesh = this.form.mesh;      // hidden: a closed gate costs nothing
        if (depth) this.form.registerPrepass(depth);
        const g = new THREE.BufferGeometry(), pos = [0, 0, 0], idx = [], n = 40;
        for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; pos.push(Math.cos(a), Math.sin(a), 0); if (i) idx.push(0, i, i + 1); }
        g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx);
        const base = ctx.crystals.material.uniforms;
        this._veil = { uVeilAt: { value: new THREE.Vector4() }, uVeilLo: { value: new THREE.Vector3() }, uVeilHi: { value: new THREE.Vector3() }, uVeilG: { value: 0 }, uVeilR: { value: new THREE.Vector2(GATE.HALF, GATE.MID) } };
        this.veilMaterial = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: shader(veilVertex), fragmentShader: shader(veilFragment),
            uniforms: Object.assign({}, base, this._veil), side: THREE.DoubleSide, transparent: true, depthWrite: false,
        });
        this.veil = new THREE.Mesh(g, this.veilMaterial);
        this.veil.name = "realmPortalVeil"; this.veil.frustumCulled = false; this.veil.matrixAutoUpdate = false; this.veil.visible = false; this.veil.renderOrder = 3;
        ctx.crystals.scene.add(this.veil);
        if (this._open) this._stand();
        return this;
    }

    /** Build the gate of this land, its open side toward the rider. */
    _stand() {
        const F = this.form;
        if (!F) return;
        const land = PORTAL[this.from] ? this.from : (this.ctx.landmarks && PORTAL[this.ctx.landmarks.realm] ? this.ctx.landmarks.realm : "cold");
        const S0 = this._sculpt, c = this.ctx.character && this.ctx.character.position;
        let dx = 0, dz = 1;
        if (c && Math.hypot(c.x - this.x, c.z - this.z) > 0.5) { dx = c.x - this.x; dz = c.z - this.z; }
        this.yaw = Math.atan2(dx, -dz); this.land = land;
        S0.reset(); S0.seed = 77; PORTAL[land](S0);
        F.reset().stand(S0, this.x, this.z, this.yaw, { tag: "portal" });
        F.upload();
        this._veil.uVeilAt.value.set(this.x, this.y + GATE.MID + 0.1, this.z, this.yaw);
        this._pose();
        F.mesh.visible = true; this.veil.visible = true;
    }

    /** The posts come up out of the ground, then what joins them, then the sheet. */
    _pose() {
        const F = this.form, up = (a, b) => { const t = Math.min(1, Math.max(0, (this._g - a) / (b - a))); return t * t * (3 - 2 * t); };
        F.pose(1, 0, 1, 0, -8 * (1 - up(0, 0.6)), 1); F.pose(2, 0, 1, 0, -8 * (1 - up(0.1, 0.7)), 1); F.pose(3, 0, 1, 0, -10 * (1 - up(0.35, 0.95)), 1);
        const q = VEIL[this.token] || VEIL.cold, k = emissionGain(0.62 * (0.88 + 0.12 * Math.sin(this._pulseT * Math.PI * 2 / PULSE_S)), S), V = this._veil;
        V.uVeilLo.value.set(q[0][0] * k, q[0][1] * k, q[0][2] * k); V.uVeilHi.value.set(q[1][0] * k, q[1][1] * k, q[1][2] * k);
        V.uVeilG.value = up(0.6, 1);
    }

    /** Is the gate up? @returns {boolean} */
    get isOpen() { return this._open; }

    /**
     * Raise the gate at (x, z), tinted with the palette of the realm it leads
     * to. Re-opening moves it and restarts the rise.
     * @param {number} x @param {number} z
     * @param {"cold"|"sand"|"ash"} token the NEXT realm
     * @param {string} [from] [LANE Q] the realm the gate stands in
     * @returns {void}
     */
    open(x, z, token, from) {
        this.x = x;
        this.z = z;
        this.y = this.terrain.heightAt(x, z);
        this.token = token;
        this.from = typeof from === "string" ? from : null;
        this._open = true;
        this._entered = false;
        this._armed = false;      // must be walked into, not stood in
        this._walked = 0; this._lx = NaN; this._lz = NaN;
        this._g = 0;
        this._pulseT = 0;

        this._stand();
    }

    /** Drop the gate. @returns {void} */
    close() {
        this._open = false;
        this._entered = false;
        if (this.form) { this.form.reset(); this.veil.visible = false; }
        this.token = null;
        this.from = null;
    }

    /**
     * One frame: rise, breathe, and test the player. A closed gate is a
     * strict no-op and allocates nothing when up.
     * @param {number} dt seconds
     * @param {number} px @param {number} pz player position
     * @returns {void}
     */
    update(dt, px, pz) {
        if (!this._open || dt <= 0) return;

        // Keep the shared shading knobs live (the spell ice only pushes them
        // while its own mesh draws) — the shrine's rule, same reason.
        if (this._g < 1) this._g = Math.min(1, this._g + dt / GROW_S);
        this._pulseT += dt;
        if (this.form) this._pose();

        if (!this._entered) {
            const dx = px - this.x, dz = pz - this.z;
            const inside = dx * dx + dz * dz <= ENTER_M * ENTER_M;
            // Arm on the first frame the player is outside the ring; only an
            // armed gate can be walked into.
            if (!this._armed) {
                const step = Math.sqrt((px - this._lx) ** 2 + (pz - this._lz) ** 2);
                if (step < 1) this._walked += step;      // (a jump in place is not a walk)
                this._lx = px; this._lz = pz;
                if (!inside || this._walked > WALK_M) this._armed = true;
            } else if (inside) {
                this._entered = true;
                const t = this.token;
                // [LANE Q] BEFORE onEnter: the realm change it starts is async,
                // and listeners must see the world as it was at the step-in.
                bus.emit("portal:entered", { from: this.from, to: t });
                if (this.onEnter && t) this.onEnter(t);
            }
        }
    }

    /** Triangles drawn while the gate is up, for the overlay's accounting. */
    get triangles() { return this._open && this.form ? this.form.count / 3 : 0; }

    /** Probe surface. */
    get stats() {
        return {
            open: this._open, token: this.token, from: this.from, entered: this._entered, armed: this._armed,
            x: this.x, z: this.z, y: this.y, yaw: this.yaw, grow: this._g, land: this.land || "", enterM: ENTER_M,
        };
    }

    dispose() {
        if (!this.form) return;
        this.form.dispose();
        if (this.veil.parent) this.veil.parent.remove(this.veil);
        this.veil.geometry.dispose(); this.veilMaterial.dispose();
    }
}
